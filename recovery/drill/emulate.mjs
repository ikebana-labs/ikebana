import {host} from '../../.build-tools/wedgie-dev/tools/rp2040/chip.mjs';
import {firmware,image} from '../../.build-tools/wedgie-dev/tools/rp2040/image.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read = name => readFileSync(new URL(name, import.meta.url));
const app = JSON.parse(read('wedgie.json')).apps[0];
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script = execFileSync('../../.build-tools/recovery-env/bin/python',
    ['-c','from test_drill import *;print("".join(sequence(w) for w in app.PROMPTS))'],
    {cwd:fileURLToPath(new URL('.',import.meta.url))}).toString().trim();
const fw = firmware();
const files = Object.fromEntries(app.files.map(n => [n,read(n)]));
fw.app(app, files);
// Use the compiled state machine for all 66 words in a separate emulator.
const main = Buffer.from(`import time,ikdrill as m
time.sleep_ms(1200)
s=m.Drill()
s.key("A",0)
for k in "${script}":
    s.key(m.KEYS[int(k)],time.ticks_ms())
print("RESULT",s.index,s.actions,s.errors)
`);
const test = host({fs:image(fw,null,{...files,'main.py':main},['boot.py'])});
assert.ok(test.until(s=>s.includes('RESULT 66 908 0'),15000,20),test.out);
console.log('Compiled logic passed 66 words, 908 steps including movement');
// Instrument a separate emulator build to check the physical controls.
const source = read('ikdrill.py').toString().replace('draw(d,s,old)',
    'draw(d,s,old)\n                    print("STATE",s.index,s.prefix,s.cursor,s.cancel)');
const e = host({fs:image(fw,app.mod,{'ikdrill.py':Buffer.from(source)}),drive:false});

const pins = [2,20,18,16,15,17,19,21,3].map(p=>e.chip.mcu.gpio[p]);
pins.forEach(p=>p.setInputValue(true));
pins[4].setInputValue(false);
assert.ok(e.until(s=>s.includes('IKDRILL READY'),12000,10),e.out);
console.log('Booted, holding A');
e.chip.run(100);
pins[4].setInputValue(true);
e.chip.run(100);
function press(p) {
    pins[p].setInputValue(false);
    e.chip.run(90);
    pins[p].setInputValue(true);
    e.chip.run(260);
}
press(4);
for (const k of script.slice(0,10)) press(+k);
assert.match(e.out,/STATE 1  0 False/,e.out);
press(8);
press(6);
press(7);
press(7);
assert.match(e.out,/STATE 1 a 0 False[\s\S]*STATE 1  0 False[\s\S]*STATE 1  0 True[\s\S]*STATE 1  0 False[\s\S]*IKDRILL PARTIAL 1 /,e.out);
console.log('GPIO practice, first word, X and Y passed. Emulator only.');

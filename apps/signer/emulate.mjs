import {host} from '../../.build-tools/wedgie-dev/tools/rp2040/chip.mjs';
import {firmware,image} from '../../.build-tools/wedgie-dev/tools/rp2040/image.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const folder = process.env.IKEBANA_SMOOTH==='1'?'ikebana-signer-smooth':'ikebana-signer';
const read = name => readFileSync(new URL('../../dist/'+folder+'/'+name,import.meta.url));
const app = JSON.parse(read('wedgie.json')).apps[0];
const fw=firmware();
fw.app(app,Object.fromEntries(app.files.map(n=>[n,read(n)])));
const e=host({fs:image(fw,app.mod),drive:false});
const pins=e.chip.mcu.gpio;
for (const p of [2,20,18,16,15,17,19,21,3]) pins[p].setInputValue(true);
pins[15].setInputValue(false);
assert.ok(e.until(s=>s.includes('BONSAI_SCREEN READY'),12000,20),e.out);
e.chip.run(150);
assert.doesNotMatch(e.out,/M1_BEGIN|SIGNING FIXTURE/);
pins[15].setInputValue(true);
e.chip.run(200);
pins[2].setInputValue(false);
e.chip.run(350)
pins[2].setInputValue(true)
e.chip.run(200)
assert.doesNotMatch(e.out,/M1_|SIGNING FIXTURE|DEMO KEY START|Traceback/)
function tap(pin){
  pins[pin].setInputValue(false)
  e.chip.run(220)
  pins[pin].setInputValue(true)
  e.chip.run(170)
}
tap(16)
assert.match(e.out,/BONSAI_SCREEN PRACTICE/,e.out.slice(-400))
for(const pin of [20,20,3,19,21,15,21,21])tap(pin)
assert.equal(e.out.match(/BONSAI_SCREEN READY/g)?.length,2,e.out.slice(-400))
assert.doesNotMatch(e.out,/SIGNING FIXTURE|DEMO KEY START|Traceback/)
pins[15].setInputValue(false)
assert.ok(e.until(s=>s.includes('BONSAI_SCREEN SIGNING FIXTURE'),1500,20),e.out)
pins[15].setInputValue(true)
assert.doesNotMatch(e.out,/M1_/)
console.log('Emulator only. Held A ignored, Up ignored, practice cancellation returned home, fresh A starts one public test.')

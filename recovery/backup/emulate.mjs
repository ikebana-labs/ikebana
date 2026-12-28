// Exercise the compiled app on virtual GPIO. Substitute only the expensive
// Feistel rounds with known answers. Test the full rounds on host and board.
import {host} from '../../.build-tools/wedgie-dev/tools/rp2040/chip.mjs'
import {firmware,image} from '../../.build-tools/wedgie-dev/tools/rp2040/image.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const full = process.argv.includes('--full')
const read = name => readFileSync(new URL('../target/backup-drill/'+name,import.meta.url))
const app = JSON.parse(read('wedgie.json')).apps[0]
const files = Object.fromEntries(app.files.map(n=>[n,read(n)]))
files['probe.py'] = Buffer.from(`
import ikbackup as app, ikbackup_cards as cards
def short(data,reverse,poll):
    poll(0)
    cards.mac(cards.pads(b'x'),b'y')
    return cards.PUBLIC if reverse else cards.EXPECTED
${full ? '' : 'cards.crypt = short'}
original = app.screen
def report(d,title,lines):
    original(d,title,lines)
    print('PAGE', title)
app.screen = report
copy = app.paper
def paper(*args):
    print('PAPER')
    copy(*args)
app.paper = paper
run = app.run
`)
const fw = firmware()
fw.app({...app,mod:'probe',files:Object.keys(files)},files)
const e = host({fs:image(fw,'probe'),drive:false})
const pins = e.chip.mcu.gpio
for(const p of [2,20,18,16,15,17,19,21,3])pins[p].setInputValue(true)
function wait(marker, timeout=10000){
  assert.ok(e.until(s=>s.includes(marker)||s.includes('Test failed')||s.includes('Traceback'),timeout,20) &&
            e.out.includes(marker),e.out.slice(-550))
}
function tap(p){
  pins[p].setInputValue(false)
  e.chip.run(150)
  pins[p].setInputValue(true)
  e.chip.run(180)
}
pins[15].setInputValue(false)
wait('PAGE Backup drill')
e.chip.run(180)
assert.ok(!e.out.includes('Generating'))
pins[15].setInputValue(true)
e.chip.run(180)
tap(15)
wait('PAGE 3 pairs OK',full ? 120000 : 10000)
tap(15)
wait('PAPER')
tap(21)
wait('PAGE Discarded')
tap(15)
assert.equal(e.out.match(/PAGE Backup drill/g).length,2)
console.log('Compiled UI passed held A, split, three pairs, paper entry, discard and home.',full ? 'Full KDF.' : 'KDF stubbed.')

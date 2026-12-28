import {host} from '../../../.build-tools/wedgie-dev/tools/rp2040/chip.mjs'
import {firmware,image} from '../../../.build-tools/wedgie-dev/tools/rp2040/image.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {exampleAddress} from '../../../apps/web/review.mjs'

const read = name => readFileSync(new URL(name, import.meta.url))
const vectors = read('../../pczt-vectors.txt').toString().trim().split('\n')
const driver = Buffer.from(`
from lcd import LCD, Keys
from binascii import unhexlify
from preview import preview
import review_native, time

class Screen:
    def __init__(self):
        self.d = LCD()
    def fill(self, color):
        self.rows = []
        self.d.fill(color)
    def text(self, s, x, y, color):
        assert x + 8 * len(s) <= 240 and y + 8 <= 240
        self.d.text(s, x, y, color)
        self.rows.append(s)
    def show(self):
        self.d.show()
        print("LCD|" + "|".join(self.rows) + "|END")

def run():
    d = Screen()
    keys = Keys(physical=True)
    a, b = [unhexlify(x) for x in ${JSON.stringify(vectors)}]
    class BrokenScreen(Screen):
        def __init__(self):
            self.d = d.d
        def show(self):
            raise OSError("display unavailable")
    try:
        preview(BrokenScreen(), keys, a, 0)
        raise AssertionError("ignored LCD failure")
    except OSError:
        print("LCD failure stopped review")
    for frame, case in ((a[:-1],0), (b+b'x',1), (bytes(385),0), (a,1), (b,2)):
        assert review_native.check(frame, case) is None
    bad = bytearray(b)
    bad[-1] ^= 1
    preview(d, keys, bad, 1)
    for frame, case in ((a,0), (b,1), (a,0), (b,1)):
        while keys.held("Y"):
            time.sleep_ms(20)
        preview(d, keys, frame, case)
    print("DONE")
`)
const files = {'drill.py':driver,'preview.py':read('preview.py'),'review_native.mpy':read('review_native.mpy')}
const fw = firmware()
fw.app({mod:'drill',name:'Review',entry:'run',usb:true,files:Object.keys(files)},files)
const e = host({fs:image(fw,'drill'),drive:false})
const pins = e.chip.mcu.gpio
for (const p of [2,20,18,16,15,17,19,21,3]) pins[p].setInputValue(true)
const A = 15, Y = 21
const wait = marker => assert.ok(e.until(s=>s.includes(marker),12000,20),e.out.slice(-700))
const screens = () => [...e.out.matchAll(/LCD\|([^\r\n]+)\|END/g)].map(m=>m[1])
const press = p => {
  pins[p].setInputValue(false)
  e.chip.run(350)
  pins[p].setInputValue(true)
  e.chip.run(150)
}
pins[A].setInputValue(false)
wait('A Next')
e.chip.run(400)
assert.equal(screens().length,2,e.out.slice(-500))
pins[A].setInputValue(true)
e.chip.run(150)
for (const p of [A,A,A,A,Y,A,Y]) press(p)
wait('DONE')
assert.match(e.out,/LCD failure stopped review/)
assert.doesNotMatch(e.out,/Traceback/)
const recipient = ['1/2 Recipient',...exampleAddress.match(/.{1,24}/g),'A Next    Y Cancel'].join('|')
const amounts = (send,change) => `2/2 Amounts in zatoshis|Input   100000|Send    ${send}|Fee     10000|Change  ${change}|Expiry  4800020|A Finish  Y Cancel`
const done = 'Review complete|Nothing signed|', cancel = 'Cancelled|Nothing signed|'
assert.deepEqual(screens(),['Request rejected|Nothing signed|',recipient,amounts(90000,0),done,
  recipient,amounts(50000,40000),done,recipient,cancel,recipient,amounts(50000,40000),cancel]
  .map(row=>'TESTNET / FIXTURE|'+row))
console.log('Wedgie emulator: LCD failure, both reviews, held A, both cancellations and six invalid inputs passed.')

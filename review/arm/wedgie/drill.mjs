import {host} from '../../../.build-tools/wedgie-dev/tools/rp2040/chip.mjs'
import {firmware,image} from '../../../.build-tools/wedgie-dev/tools/rp2040/image.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const read = n => readFileSync(new URL('../target/review-drill/'+n,import.meta.url))
const app = JSON.parse(read('wedgie.json')).apps[0]
const fw = firmware()
fw.app(app,Object.fromEntries(app.files.map(n=>[n,read(n)])))
const e = host({fs:image(fw,app.mod),drive:false})
const pins = e.chip.mcu.gpio
for (const p of [2,20,18,16,15,17,19,21,3]) pins[p].setInputValue(true)
const [A,B,X,Y] = [15,17,19,21]
pins[A].setInputValue(false)
assert.ok(e.until(s=>s.includes('REVIEW_COUNTS'),12000,20),e.out.slice(-600))
e.chip.run(200)
assert.doesNotMatch(e.out,/REVIEW_START/)
pins[A].setInputValue(true)
e.chip.run(160)
for (const p of [A,A,A,Y,B,A,A,Y,A,Y,Y,B,A,Y,Y,X,Y]) {
  pins[p].setInputValue(false)
  e.chip.run(450)
  pins[p].setInputValue(true)
  e.chip.run(160)
}
assert.match(e.out,/REVIEW_COUNTS \[1, 1, 2, 1\]/,e.out.slice(-900))
assert.doesNotMatch(e.out,/Traceback/)
console.log('Packaged drill passed both reviews, two cancellations and rejection.')

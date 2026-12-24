// Instruction-level measurement on a blank, virtual RP2040. No boot ROM,
// USB, keys, interrupts, hardware, or MicroPython in this measurement.
import {readFileSync} from 'node:fs'
import {Simulator} from '../../.build-tools/node_modules/rp2040js/dist/esm/index.js'
import assert from 'node:assert/strict'

const image=readFileSync(process.argv[2])
const entry=parseInt(process.argv[3],16)
assert.ok(entry>=0x10000000 && entry<0x10000000+image.length)
const vectors=readFileSync('../pczt-vectors.txt','utf8').trim().split('\n')
const expected=readFileSync('../vectors.txt','utf8').trim().split('\n').map(line=>line.split(' ')[2])
assert.equal(vectors.length,2)
const m=new Simulator().rp2040
m.flash.set(image)
const top=0x20010000, back=0x100f0000
function probe(bytes,index,accepted) {
  const c=m.core
  m.sram.fill(0)
  m.sram.set(bytes)
  c.SP=top
  c.LR=back|1
  c.PC=entry
  c.registers.set([0x20000000, bytes.length,index,0x20000200])
  let low=top, steps=0
  while(c.PC!==back) {
    assert.ok(c.PC>=0x10000000 && c.PC<0x10000000+image.length)
    assert.ok(++steps<5000000)
    c.executeInstruction()
    low=Math.min(low,c.SP)
  }
  assert.equal(c.SP,top)
  assert.equal(c.registers[0],accepted ? [131,173][index] : 0)
  const digest=Buffer.from(m.sram.slice(512,544)).toString('hex')
  assert.equal(digest,accepted ? expected[index] : '00'.repeat(32))
  console.log('emulator',bytes.length,'bytes',accepted?'accepted':'rejected','peak stack',top-low,'bytes')
}
for (const [i,hex] of vectors.entries()) {
  const b=Buffer.from(hex,'hex')
  probe(b,i,true)
  probe(b.subarray(0,-1),i,false)
  b[0]^=1
  probe(b,i,false)
}
probe(Buffer.alloc(385),0,false)

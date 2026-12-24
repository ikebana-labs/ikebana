import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {makeThrottle,opsPerMs,createFixture,expectedHash} from '../apps/web/fixture.mjs'
import encoded from '../apps/web/bonsai-wasm.mjs'

const binary=Buffer.from(encoded,'base64')
const fixture=JSON.parse(readFileSync(new URL('./fixture.json',import.meta.url)))
test('Wasm signs the fixed ZcashT message, matches every reference byte and rejects a changed signature',async()=>{
  const {instance:{exports:w}}=await WebAssembly.instantiate(binary,{env:{throttle(){}}})
  assert.equal(w.sign(),0)
  assert.equal(w.setup(),1)
  assert.equal(w.sign(),7812)
  assert.equal(w.verify_signature(),1)
  const signature=Buffer.from(w.memory.buffer,w.signature_bytes(),7812)
  assert.equal(signature.toString('hex'),fixture.signature)
  assert.equal(createHash('sha256').update(signature).digest('hex'),expectedHash)
  signature[100]^=1
  assert.equal(w.verify_signature(),0)
  assert.notEqual(Buffer.from(w.memory.buffer,w.signature_hash(),32).toString('hex'),expectedHash)
})
test('independent worker instances run all four stages without cached results',async()=>{
  for(let i=0;i<2;i++) {
    const ops=await createFixture(binary,()=>{})
    assert.deepEqual(ops.map(op=>op()),[true,true,true,expectedHash])
  }
  await assert.rejects(createFixture(binary.subarray(0,20)))
})
test('work is throttled inside every Wasm call, with no recorded stage delays',async()=>{
  let ms=0, units=0, waits=0
  const reports=[]
  const limit=makeThrottle(()=>ms,delay=>{ms+=delay; waits++},count=>reports.push(count))
  const ops=await createFixture(binary,count=>{units+=count; limit(count)})
  for(const op of ops) {
    const before=waits
    assert.ok(op())
    assert.ok(waits>before)
    assert.ok(Math.abs(ms-units/opsPerMs)<4.01)
  }
  assert.ok(reports.length>100)
  assert.ok(reports.every((n,i)=>!i || n>reports[i-1]))
})

test('a metering interruption prevents key setup from completing',async()=>{
  let calls=0
  const ops=await createFixture(binary,()=>{if(++calls===1) throw Error('interrupted')})
  assert.throws(ops[0],/interrupted/)
  assert.equal(ops[1](),false)
})

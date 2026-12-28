// Emulate ARM instructions only. No USB or hardware access.
import {Simulator} from '../../.build-tools/node_modules/rp2040js/dist/esm/index.js'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const base='../target/pair/probe'
const image=readFileSync(base+'.bin')
const symbols=execFileSync('arm-none-eabi-nm',[base+'.elf'],{encoding:'utf8'})
const addr=name=>parseInt(symbols.match(new RegExp('^([0-9a-f]+) . '+name+'$','m'))[1],16)
const start=addr('pair_start'),done=addr('pair_result'),halt=addr('offline_halted')
const seed=Buffer.from(Array.from({length:32},(_,i)=>i))
const expected=execFileSync('../target/release/bonsai-recovery-check',[],{input:seed,encoding:'utf8'}).split('\n')[0]
assert.equal(expected,'tutest1ux9j4cfx3agm4mttq5hrlphzctgqra5du9r560amh0cn6asxz9rnru9e9q0dzq93pva8x0smerkvq3qx7g7awj36')
assert.ok(!image.includes(seed) && !image.includes(Buffer.from(expected)))
assert.doesNotMatch(symbols,/\b(native_drill|fixture|encode_card|expected)\b/)
const {cards,wrongId,digest,checksum}=JSON.parse(execFileSync(process.env.PYTHON||'python3',['-B','actions.py'],{encoding:'utf8'}).trim().split('\n').at(-1))
function probe(label,keys,accept){
  const m=new Simulator().rp2040
  m.flash.set(image)
  m.sram.fill(0)
  assert.ok(keys.length<=4096)
  m.sram.set(Buffer.from(keys))
  const c=m.core, top=0x20042000
  c.SP=top
  c.PC=start
  c.registers.set([0x20000000,keys.length,0x20001000])
  let steps=0, low=top, result=null,derived=false
  const derive=addr('derive_address'), failed=addr('probe_failed')
  while((c.PC&~1)!==halt){
    if((c.PC&~1)===failed) throw Error('ARM panic')
    if((c.PC&~1)===derive) derived=true
    if((c.PC&~1)===done){
      const n=c.registers[0]
      assert.ok(n<=128)
      result=Buffer.from(m.sram.subarray(4096,4096+n)).toString('ascii')
    }
    if(++steps>4000000000 || c.PC<0x10000000 || c.PC>=0x10000000+image.length || c.SP<0x20030000)
      throw Error('Unexpected PC '+c.PC.toString(16)+' SP '+c.SP.toString(16)+' after '+steps)
    c.executeInstruction()
    low=Math.min(low,c.SP)
  }
  assert.ok(m.sram.every(x=>!x))
  assert.equal(derived,accept)
  assert.equal(result,accept?expected:'')
  console.log(label,accept?result:'rejected','stack',top-low,'SRAM zero')
}
const which=process.argv[2]||'AB'
if(which==='negative'){
  const [a,b]=cards
  probe('different backup ID',a+wrongId,false)
  probe('altered share with valid checksum',a+digest,false)
  probe('bad checksum',a+checksum,false)
  probe('one card',a,false)
  probe('duplicate',a+a,false)
  probe('cancel',a+'Y',false)
  probe('unknown prefix',a+'PPPPA'+b,false)
  probe('truncated',a+b.slice(0,-1),false)
  probe('extra input',a+b+'A',false)
}else{
  assert.match(which,/^(AB|BA|AC|CA|BC|CB)$/)
  // Include a corrected typo on reversed runs.
  const correction=which[0]>which[1]?'PX':''
  probe(which,correction+cards[which.charCodeAt(0)-65]+cards[which.charCodeAt(1)-65],true)
}

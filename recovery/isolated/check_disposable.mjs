// Emulator only. Never save frames, seed bytes or mnemonic text.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {start, wait, stopped, halt, address, build, flash} from './board.mjs'
import {mockTrust} from './mock_trust.mjs'

import {commandsFor,seed as slotSeed} from './slot_fixture.mjs'
const persistent=process.env.PERSISTENT_TESTNET==='1'
const extra=persistent?['slot8']:[]
assert.ok(persistent || process.env.DISPOSABLE_TESTNET==='1')
const qr=persistent || process.env.DISPOSABLE_QR==='1'
assert.ok(flash.length<=(persistent?0x62000:0x61000))
const mode=process.argv[2]||'full'
const faults={occupied:4,partial:2,changed:10,unprotected:12,inconsistent:17,short:7}
assert.ok((persistent && (Object.hasOwn(faults,mode)||mode==='restart')) || ['full','corrupt','cancel','repeat','deny','power','wrong-address','discard','timeout'].includes(mode))
const b=start(true),m=b.mcu,{stats}=mockTrust(b,mode,true,persistent?commandsFor(mode):null)
const lcd=Buffer.alloc(240*240*2)
const spi=m.spi[1], send=spi.onTransmit
let cmd,off=0,frames=0
spi.onTransmit=v=>{
  if(!m.gpio[8].value){cmd=v;off=0}
  else if(cmd===0x2c){
    lcd[off++]=v
    if(off===lcd.length)frames++
  }
  send(v)
}
const header=readFileSync(build+'../mp/extmod/font_petme128_8x8.h','utf8')
const font=header.split('font_petme128_8x8[] = {')[1].split('};')[0].replace(/\/\/[^\n]*/g,'').match(/0x[0-9a-f]{2}/gi).map(Number)
function line(text,y,scale=1){
  const x=120-4*text.length*scale
  for(let i=0;i<text.length*8;i++)for(let j=0;j<8;j++){
    const ink=font[(text.charCodeAt(i>>3)-32)*8+(i&7)]&(1<<j)
    assert.ok(lcd.readUInt16BE(2*((y+j*scale)*240+x+i*scale))===(ink?0x0328:0xffff),'LCD mismatch at row '+y)
  }
}
wait(b,()=>m.gpio[25].value===1)
b.run(100)
assert.ok(!stats().active)
const bottom=address('__StackBottom'),top=address('__StackTop')
const derive=address('derive_address'), check=address('check_pair'), keyboard=address('next_key')
const at=name=>address(name)-0x20000000
const cards=at('cards'), original=at('original'), pool=at('pool'), rng=at('rng_work')
const reference=persistent?execFileSync('python3',['-B','-c',
  'from test_devices import identity;import sys;print(identity(bytearray(sys.stdin.buffer.read(32)))[1])'],
  {cwd:build+'../../../',input:slotSeed,encoding:'utf8'}).trim():execFileSync(build+'../../release/bonsai-recovery-check',[],{
  input:Buffer.from(Array.from({length:32},(_,i)=>i)),encoding:'utf8'
}).split('\n')[0]
assert.match(reference,/^tutest1[a-z0-9]{88}$/)
let low=top, deriving=0, pairs=0, reviewing=false, signal=false, words
const stoppedNow=()=>[halt,halt+2].includes(m.core.PC&~1)
const step=m.core.executeInstruction.bind(m.core)
m.core.executeInstruction=()=>{
  const pc=m.core.PC&~1
  if(pc===derive){
    assert.equal(stats().seq,persistent?(mode==="restart"?5:deriving===4?17:7):3)
    assert.ok(m.sram.subarray(rng,rng+(persistent?84:78)).every(v=>!v))
    assert.ok(m.sram.subarray(pool,pool+65536).every(v=>!v))
    const seed=m.core.registers[0]-0x20000000
    assert.ok(m.sram.subarray(seed,seed+32).every((v,i)=>v===(persistent?slotSeed[i]:i)))
    console.log('derivation',++deriving)
    if(deriving===1 && mode!=="restart"){
      words=execFileSync('python3',['-B',build+'../../../isolated/check_disposable.py',...extra],{
        input:m.sram.slice(cards,cards+198),encoding:'utf8'
      }).trim().split(' ')
      assert.equal(words.length,99)
      console.log('Independent SLIP-0039 check passed for all three pairs')
      if(mode==='corrupt')m.sram[cards+18]^=1
      if(mode==='cancel')m.gpio[21].setInputValue(false)
      if(mode==='power')m.gpio[24].setInputValue(false)
    }
  }
  if(pc===check){
    if(++pairs===1 && mode==='wrong-address')m.sram[original+12]^=1
  }
  if(pc===keyboard)reviewing=true
  const cycles=step()
  low=Math.min(low,m.core.SP)
  return cycles
}
m.gpio[25].addListener(v=>{
  if(v===1){assert.ok(m.sram.every(x=>!x));signal=true}
})
function tap(pin){
  m.gpio[pin].setInputValue(false)
  b.run(45)
  m.gpio[pin].setInputValue(true)
  b.run(115)
}
b.allowRng=mode!=='deny'
tap(mode==='deny'?21:15)
for(let i=0;i<15000 && !stoppedNow() && !reviewing;i++) b.run(20)
const success=persistent ? ['full','restart'].includes(mode) : ['full','discard'].includes(mode)
if(mode==='restart'){
  line('Existing slot 8',45)
  b.run(80)
  tap(17)
  wait(b,stoppedNow,120000)
  assert.equal(deriving,1)
} else
if(success || ['timeout','discard','changed','unprotected','inconsistent','short'].includes(mode)){
  assert.ok(reviewing && !signal)
  assert.equal(deriving,4)
  assert.equal(pairs,3)
  line('3 pairs OK',50,2)
  b.run(80)
  if(mode==='discard')tap(19)
  else {
    tap(15)
    if(mode==='timeout')m.clock.tick(121e9)
    else if(qr) {
      const expected=execFileSync('python3',['-B',build+'../../../isolated/qr_fixture.py',...extra],{
        input:m.sram.slice(cards,cards+198)
      })
      assert.equal(expected.length,3*29*29)
      for(let pos=0;pos<3;pos++){
        line('CARD '+('ABC'[pos])+' / 3   PRIVATE',0)
        for(let y=0;y<29;y++)for(let x=0;x<29;x++){
          const pixel=lcd.readUInt16BE(2*((36+y*6)*240+36+x*6))
          assert.ok(pixel===(expected[pos*841+y*29+x]?0x0328:0xffff),'QR mismatch')
        }
        if(pos===1){tap(17);line('CARD A / 3   PRIVATE',0);tap(15)}
        tap(15)
      }
      if(persistent){
        for(let i=0;i<4;i++)line(reference.slice(i*24,i*24+24),43+i*18)
        b.run(80)
        m.gpio[15].setInputValue(false)
        b.run(mode==='short'?1000:3200)
        m.gpio[15].setInputValue(true)
        wait(b,stoppedNow,120000)
      }
    } else for(let pos=0;pos<99;pos++){
      line('CARD '+('ABC'[Math.floor(pos/33)])+'   WORD '+String(pos%33+1).padStart(2,'0')+'/33',40)
      line(words[pos],84,3)
      if(pos===33){tap(17);line(words[32],84,3);tap(15);line(words[33],84,3)}
      tap(15)
    }
  }
}else{
  assert.ok(!reviewing)
  if(mode==='corrupt')assert.equal(deriving,1)
  if(mode==='wrong-address')assert.equal(deriving,2)
}
if(persistent)assert.equal(stats().seq,faults[mode]??(success?commandsFor(mode).length:mode==='deny'?0:mode==='repeat'?6:7))
stopped(b,success)
assert.equal(signal,success)
if(success)for(let i=0;i<4;i++)line(reference.slice(i*24,i*24+24),90+i*20)
assert.ok(low>=bottom)
console.log(mode,'PASS, SRAM zero, no USB or flash change, frames',frames,'stack',top-low)

// Drive the complete isolated image with GPIO only. Read the final address
// from the actual RGB565 transfers instead of trusting a status flag.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {address, build, flash, halt, start, wait, stopped} from './board.mjs'

assert.equal(process.env.PAIR_DRILL,'1')
const mode=process.argv[2] || 'AB'
const cases=['AB','BA','AC','CA','BC','CB']
const success=cases.includes(mode)
const replay=process.env.PAIR_REPLAY==='1'
if(replay) assert.ok(['AB','cancel','mismatch'].includes(mode))
else assert.ok(success || ['cancel','timeout','power','bad','duplicate','derive-cancel','unlisted','fault','residual'].includes(mode))
const reference=execFileSync(build+'../../release/bonsai-recovery-check',[],{
  input:Buffer.from(Array.from({length:32},(_,i)=>i)),encoding:'utf8'
}).split('\n')[0]
assert.match(reference,/^tutest1[a-z0-9]{88}$/)
assert.ok(!flash.includes(Buffer.from(reference)))
const {cards,checksum,digest}=JSON.parse(execFileSync(process.env.PYTHON||'python3',
  ['-B',build+'../../../pair/actions.py'],{encoding:'utf8'}))
if(replay){
  const events=cards[0]+cards[1]
  const packed=Buffer.alloc(Math.ceil(events.length/2))
  for(let i=0;i<events.length;i++) packed[i>>1]|='LRUDPA'.indexOf(events[i])<<((i%2)*4)
  assert.ok(flash.includes(packed))
  assert.ok(flash.length<=0x61000)
  const pin=createHash('sha256').update(reference).digest()
  const offset=flash.indexOf(pin)
  assert.ok(offset>=0)
  // Corrupt the expected digest only in the emulator's image before boot.
  if(mode==='mismatch') flash[offset]^=1
}
const b=start(true),m=b.mcu
const bottom=address('__StackBottom'), top=address('__StackTop')
const halted=()=>[halt,halt+2].includes(m.core.PC&~1)
wait(b,()=>m.gpio[25].value===1 || halted())
assert.equal(m.gpio[25].value,1,'boot failed')
b.run(90)
let low=top, peak=0, deriving=false, scans=0
const readback=address("offline_readback")
const derive=address('derive_address'), used=address('bonsai_peak_bytes')
const execute=m.core.executeInstruction.bind(m.core)
m.core.executeInstruction=()=>{
  const pc=m.core.PC&~1
  if(pc===derive) deriving=true
  if(pc===readback && mode==='residual' && ++scans===1) m.sram[0x41ffc]=1
  const cycles=execute()
  if(m.core.SP<low) low=m.core.SP
  return cycles
}
const spi=m.spi[1],send=spi.onTransmit
let cmd,params=[],x0=0,y0=0,x1=239,y1=239,offset=0,frames=0
const lcd=Buffer.alloc(240*240*2)
spi.onTransmit=v=>{
  if(!m.gpio[8].value){
    cmd=v;params=[];offset=0
  } else if(cmd===0x2a || cmd===0x2b){
    params.push(v)
    if(params.length===4){
      const lo=params[0]*256+params[1],hi=params[2]*256+params[3]
      assert.ok(lo<=hi && hi<240)
      if(cmd===0x2a){x0=lo;x1=hi}else{y0=lo;y1=hi}
    }
  } else if(cmd===0x2c){
    const stride=2*(x1-x0+1)
    lcd[480*(y0+Math.floor(offset/stride))+2*x0+offset%stride]=v
    if(++offset===stride*(y1-y0+1)) frames++
  }
  send(v)
}
const pins={A:15,B:17,X:19,Y:21,U:2,R:20,D:18,L:16,P:3}
function tap(key){
  const pin=m.gpio[pins[key]]
  pin.setInputValue(false)
  b.run(35)
  pin.setInputValue(true)
  b.run(65)
}
tap('A')
wait(b,()=>frames>0 || halted())
b.run(90)
assert.ok(!halted() && frames>0,'keyboard did not start')
let revealed=false
m.gpio[25].addListener(value=>{
  if(value===1){
    assert.ok(m.sram.every(v=>!v),'result signaled before RAM cleared')
    revealed=true
  }
})
console.log(mode,'boot and keyboard ready')
function enter(keys){
  let count=0
  for(const key of keys){
    const before=frames
    tap(key)
    if(halted()) break
    assert.ok(frames>before,'missed event '+count+' at frame '+frames)
    if(++count%300===0) console.log(mode,count,'input events')
  }
}
if(replay){
  if(mode==='cancel') tap('Y')
  // Otherwise A was the only input. The firmware must finish on its own.
} else if(mode==='fault'||mode==='residual'){
  enter('P')
  m.core.waiting=false
  m.core.exceptionEntry(3)
} else if(mode==='cancel'||mode==='timeout'||mode==='power'){
  enter('PXA')
  if(mode==='cancel') tap('Y')
  if(mode==='timeout') m.clock.tick(121e9)
  if(mode==='power') m.gpio[24].setInputValue(false)
} else if(mode==='bad') enter(checksum)
else if(mode==='unlisted') enter(digest)
else {
  const order=success?mode:mode==='duplicate'?'AA':'AB'
  // Test an incomplete prefix, deletion and stepping back a word.
  if(success && order[0]>order[1]){
    enter('PAX')
    enter(cards[order.charCodeAt(0)-65].split('A')[0]+'AB')
  }
  enter(cards[order.charCodeAt(0)-65])
  assert.ok(!halted(),'first card rejected')
  console.log(mode,'first card accepted')
  enter(cards[order.charCodeAt(1)-65])
  if(mode==='derive-cancel'){
    wait(b,()=>deriving||halted(),60000)
    assert.ok(deriving)
    tap('Y')
  }
}
for(let t=0;t<90000 && !halted();t+=20){
  b.run(20)
  peak=Math.max(peak,m.readUint32(used))
}
assert.ok(halted(),'did not halt')
assert.ok(low>=bottom,'stack overflow')
assert.equal(deriving,success||mode==='derive-cancel'||mode==='mismatch')
if(replay && deriving) assert.ok(frames>=cards[0].length+cards[1].length)
stopped(b,success)
assert.equal(revealed,success)
if(mode==='residual') assert.equal(scans,2)
if(success){
  const header=readFileSync(build+'../mp/extmod/font_petme128_8x8.h','utf8')
  const font=header.split('font_petme128_8x8[] = {')[1].split('};')[0].replace(/\/\/[^\n]*/g,'').match(/0x[0-9a-f]{2}/gi).map(Number)
  let decoded=''
  for(let line=0;line<4;line++){
    const width=line===3?23:24
    for(let col=0;col<width;col++){
      const x=120-width*4+8*col,y=98+20*line
      const glyph=Array(8).fill(0)
      for(let i=0;i<8;i++)for(let j=0;j<8;j++){
        const pixel=lcd.readUInt16BE(2*((y+j)*240+x+i))
        assert.ok(pixel===0xffff||pixel===0x0328)
        if(pixel!==0xffff)glyph[i]|=1<<j
      }
      const c=[...'abcdefghijklmnopqrstuvwxyz0123456789'].find(ch=>
        glyph.every((v,k)=>v===font[(ch.charCodeAt(0)-32)*8+k]))
      assert.ok(c,'unrecognized LCD glyph')
      decoded+=c
    }
  }
  assert.equal(decoded,reference)
  // Only save the verified public result, never a word or keyboard frame.
  if(process.env.SAVE_RESULT==='1') writeFileSync(build+'result.rgb565',lcd)
  console.log('LCD matches',decoded)
  assert.ok(peak>0 && peak<=65536)
}
console.log(mode,'SRAM zero, no USB or flash changes, stack',top-low,'of',top-bottom,'peak allocation',peak)

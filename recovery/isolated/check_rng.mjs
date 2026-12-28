// No host randomness. The emulator supplies deterministic, disposable test bytes.
import assert from 'node:assert/strict'
import {halt as addressHalt, start, wait, stopped, flash, address} from './board.mjs'

assert.equal(process.env.RNG_DRILL,'1')
assert.ok(flash.length <= 0x54000)
function frame(data) {
  let c=0
  for(const v of data){
    c^=v
    for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0x8408:0)
  }
  return [...data,c>>>8,c&255]
}

const cases=['ok','wake','startup','pending','deny','absent','busy','constant','repeat','crc','length','status','sequence','cancel','power','fault','residual']
for(const mode of process.argv.length>2 ? process.argv.slice(2) : cases){
  assert.ok(cases.includes(mode))
  const b=start(true), m=b.mcu, bus=m.i2c[0]
  const commands=['70000010d27600000447656e417574684170706c','0c0000020020','0c0000020020']
  let connections=0, seq=0, tx=[], rx=[], reg, frameData, ack=false, reads=0, active=false
  m.i2c[1].onStart=()=>assert.fail('unexpected I2C1')
  bus.onConnect=(addr,read)=>{
    assert.ok(b.allowRng && m.gpio[25].value===0)
    assert.equal(addr,0x30)
    active=true
    tx=[]
    if(read){
      assert.ok(reg)
      if(reg===0x82){
        const n=mode==='length'?255:ack?5:frameData?.length
        const state=mode==='pending'?0x48:mode==='startup' && connections<6?0x88:8
        rx=!frameData ? [state,128,0,0] : [mode==='busy'?0x88:0x48,0,0,n]
      }else{
        assert.equal(reg,0x80)
        rx=ack?frame([0x80|seq,0,0]):frameData.slice()
        if(!ack) reads++
        ack=false
      }
      reg=undefined
    }
    ++connections
    bus.completeConnect(mode!=='absent' && !(mode==='wake' && connections<=2))
    // rp2040js abort() empties the TX FIFO without raising TX_EMPTY.
    // Model that interrupt for retry testing only. Absent uses the raw timeout.
    if(mode==="wake" && connections<=2) bus.setInterrupts(1<<4)
  }
  bus.onReadByte=()=>{
    assert.ok(rx.length)
    bus.completeRead(rx.shift())
  }
  bus.onWriteByte=v=>{tx.push(v);bus.completeWrite(true)}
  bus.onStop=()=>{
    assert.equal(rx.length,0)
    if(tx.length===1){
      assert.ok([0x80,0x82].includes(tx[0]))
      reg=tx[0]
    }else if(tx.length===6){
      assert.deepEqual(tx,[0x80,...frame([0x80|seq,0,0])])
      assert.equal(reads,seq+1)
      seq++
      frameData=null
    }else if(tx.length){
      assert.ok(seq<3 && !frameData)
      const apdu=Buffer.from(commands[seq],'hex')
      assert.deepEqual(tx,[0x80,...frame([seq*4+((seq+3)&3),0,apdu.length+1,0,...apdu])])
      const n=seq ? 32 : 0
      const data=Array.from({length:n},(_,i)=>mode==='constant'?42:i+(mode==='repeat'?0:seq))
      frameData=frame([mode==='sequence'?15:seq*5,0,n+5,0,mode==='status'?1:0,0,0,n,...data])
      if(mode==='crc') frameData[4]^=1
      ack=true
    }
    bus.completeStop()
  }
  wait(b,()=>m.gpio[25].value===1)
  b.run(70)
  assert.ok(!active)
  const pass=['ok','wake','startup'].includes(mode)
  let revealed=false, injected=false
  m.gpio[25].addListener(value=>{
    if(value===1){
      assert.ok(pass && m.sram.every(x=>!x))
      revealed=true
    }
  })
  b.allowRng=mode!=='deny'
  const pin=m.gpio[mode==='deny'?21:15]
  pin.setInputValue(false)
  b.run(45)
  pin.setInputValue(true)
  if(mode==='residual'){
    const step=m.core.executeInstruction.bind(m.core), scan=address('offline_readback')
    m.core.executeInstruction=()=>{
      if(!injected && m.core.PC===scan){
        injected=true
        m.sram[0x41ffc]=1
      }
      return step()
    }
  }
  let errorFrame=false
  const spi=m.spi[1], transmit=spi.onTransmit
  spi.onTransmit=value=>{
    if(active && !pass && m.gpio[13].value===1 && !m.gpio[8].value && value===0x2c){
      assert.equal(m.readUint32(0x4000c000)&0x01c00018,0x01c00018)
      const offset=address('rng_work')-0x20000000
      assert.ok(m.sram.subarray(offset,offset+78).every(v=>v===0))
      errorFrame=true
    }
    transmit(value)
  }
  for(let i=0;i<12500 && ![addressHalt,addressHalt+2].includes(m.core.PC&~1);i++){
    b.run(1)
    if(seq===2 && !injected && ['cancel','power','fault'].includes(mode)){
      injected=true
      if(mode==='fault'){m.core.waiting=false;m.core.exceptionEntry(3)}
      else m.gpio[mode==='cancel'?21:24].setInputValue(false)
    }
  }
  console.log(mode,'connections',connections,'commands acknowledged',seq)
  stopped(b,pass)
  assert.equal(active,mode!=='deny')
  assert.equal(revealed,pass)
  assert.equal(errorFrame,['pending','absent','busy','constant','repeat','crc','length','status','sequence'].includes(mode))
  assert.equal(injected,['cancel','power','fault','residual'].includes(mode))
  if(pass || mode==='repeat' || mode==='residual') assert.equal(seq,3)
  if(mode==='constant') assert.equal(seq,2)
  console.log(mode,'PASS, SRAM zero, buses reset and flash unchanged')
}

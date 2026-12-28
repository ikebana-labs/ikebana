// No host randomness. The emulator supplies deterministic, disposable test bytes.
import assert from 'node:assert/strict'
import {halt as addressHalt, start, wait, stopped, flash, address} from './board.mjs'

assert.equal(process.env.RNG_DRILL,'1')
assert.ok(flash.length <= 0x54000)
import {mockTrust} from './mock_trust.mjs'
const cases=['ok','wake','startup','pending','deny','absent','busy','constant','repeat','crc','length','status','sequence','cancel','power','fault','residual']
for(const mode of process.argv.length>2 ? process.argv.slice(2) : cases){
  assert.ok(cases.includes(mode))
  const b=start(true), m=b.mcu
  const {stats}=mockTrust(b,mode)
  wait(b,()=>m.gpio[25].value===1)
  b.run(70)
  assert.ok(!stats().active)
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
    if(stats().active && !pass && m.gpio[13].value===1 && !m.gpio[8].value && value===0x2c){
      assert.equal(m.readUint32(0x4000c000)&0x01c00018,0x01c00018)
      const offset=address('rng_work')-0x20000000
      assert.ok(m.sram.subarray(offset,offset+78).every(v=>v===0))
      errorFrame=true
    }
    transmit(value)
  }
  for(let i=0;i<12500 && ![addressHalt,addressHalt+2].includes(m.core.PC&~1);i++){
    b.run(1)
    if(stats().seq===2 && !injected && ['cancel','power','fault'].includes(mode)){
      injected=true
      if(mode==='fault'){m.core.waiting=false;m.core.exceptionEntry(3)}
      else m.gpio[mode==='cancel'?21:24].setInputValue(false)
    }
  }
  const {connections,seq,active}=stats()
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

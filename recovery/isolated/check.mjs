// Exercise the actual firmware image, including reset, with no simulated host approvals.
import {boot} from '../../.build-tools/wedgie-dev/tools/rp2040/chip.mjs'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const native = process.env.NATIVE_DRILL === '1'
const target = native ? 'native-drill' : 'isolated'
const build = fileURLToPath(new URL('../target/'+target+'/build/',import.meta.url))
const flash = readFileSync(build+'isolated.bin')
const symbols = execFileSync('arm-none-eabi-nm',[build+'firmware.elf'],{encoding:'utf8'})
const address = name => parseInt(symbols.match(new RegExp('^([a-f0-9]+) [a-zA-Z] '+name+'$','m'))[1],16)
const halt = address('offline_halted')
for(const name of ['offline_start','offline_stop','offline_halted']){
  assert.ok(address(name)>=0x10000000 && address(name)<0x10000000+flash.length)
}
for(const vector of [2,3]){
  assert.equal(flash.readUInt32LE(0x100+4*vector), address('offline_stop')+1)
}
assert.ok(flash.length < 0xa0000)
assert.doesNotMatch(symbols,/\b(?:mp_usbd_init|tud_init|pyexec_(?:raw|friendly)_repl|mp_uart_init)\b/)

function start(power) {
  const board = boot({flash,onData:()=>assert.fail('unexpected USB output')})
  const m = board.mcu
  m.sram.fill(0xa5)
  for(const pin of [2,3,15,16,17,18,19,20,21]) m.gpio[pin].setInputValue(true)
  m.gpio[24].setInputValue(power)
  m.usbCtrl.onUSBEnabled=()=>assert.fail('USB enabled')
  // rp2040js models the reset register but does not enforce peripheral reset.
  const resets=m.peripherals[0x4000c]
  const write=resets.writeUint32.bind(resets)
  let guarded=false
  resets.writeUint32=(offset,value)=>{
    write(offset,value)
    if(offset!==0) return
    if((resets.reset&0x01c00018)===0x01c00018) guarded=true
    if(guarded) assert.equal(resets.reset&0x01c00018,0x01c00018)
  }
  const initialFlash = m.flash.slice()
  board.unchanged = () => assert.deepEqual(m.flash,initialFlash)
  return board
}
function wait(board, predicate, limit=3000) {
  const m = board.mcu
  for(let i=0;i<limit && !predicate();i+=10)board.run(10)
  assert.ok(predicate(),'unexpected PC 0x'+m.core.PC.toString(16)+' at '+board.ms+' ms')
  assert.equal(board.connected,false)
  assert.equal(m.readUint32(0x4000c000)&0x01c00018,0x01c00018)
  assert.equal(m.usbCtrl.mainCtrl&1,0)
}
function stopped(board,success=false) {
  const m = board.mcu
  wait(board,()=>(m.core.PC&~1)===halt || (m.core.PC&~1)===halt+2)
  board.run(20)
  assert.ok(m.sram.every(v=>v===0),'residual SRAM at '+m.sram.findIndex(v=>v!==0)+' pc '+m.core.PC.toString(16))
  for(const pin of [12,13,25])assert.equal(m.gpio[pin].value,success?1:0)
  board.unchanged()
}
stopped(start(false))
console.log('VBUS absent at boot: halted and erased')
for (const mode of ['power-loss','in-session','cancel','timeout','held','fault','nmi']) {
  const b=start(true), m=b.mcu
  if(mode==='held') m.gpio[15].setInputValue(false)
  wait(b,()=>m.gpio[25].value===1)
  b.run(80)
  if(mode==='power-loss' || mode==='in-session'){
    m.gpio[15].setInputValue(false)
    b.run(100)
    m.gpio[15].setInputValue(true)
    assert.equal(m.gpio[25].value,0)
    b.run(200)
    assert.notEqual(m.core.PC&~1,halt)
    assert.notEqual(m.core.PC&~1,halt+2)
    m.gpio[mode==='power-loss'?24:21].setInputValue(false)
  } else if(mode==='timeout'){
    m.clock.tick(121e9)
  } else if(mode==='cancel' || mode==='held'){
    if(mode==='held'){
      assert.equal(m.gpio[25].value,1)
      m.gpio[15].setInputValue(true)
      b.run(80)
    }
    m.gpio[21].setInputValue(false)
  } else {
    m.core.waiting=false
    m.core.exceptionEntry(mode==='fault'?3:2)
    assert.equal(m.core.PC & ~1,address('offline_stop'))
  }
  const before=b.ms
  stopped(b)
  if(!native && ['cancel','held','timeout','in-session'].includes(mode)) assert.ok(b.ms-before>=500)
  console.log(mode+': display reset, SRAM erased, no USB or flash changes')
}

if(native) {
  // Inject a residual word at the start of the stackless verification pass.
  // Exercise both ends of SRAM without ever handling private data.
  for(const offset of [0,0x41ffc]){
    const b=start(true), m=b.mcu
    wait(b,()=>m.gpio[25].value===1)
    m.core.waiting=false
    m.core.PC=address('offline_readback')
    m.core.registers[7]=1
    m.sram.fill(0)
    m.sram[offset]=1
    stopped(b)
    console.log('Residual word rejected at '+offset)
  }
  const b=start(true), m=b.mcu
  wait(b,()=>m.gpio[25].value===1)
  b.run(100)
  m.gpio[15].setInputValue(false)
  b.run(120)
  m.gpio[15].setInputValue(true)
  assert.equal(m.gpio[25].value,0)
  wait(b,()=>((m.core.PC&~1)===halt || (m.core.PC&~1)===halt+2),60000)
  stopped(b,true)
  console.log('Native drill passed, SRAM zero, backlight and LED enabled')
}

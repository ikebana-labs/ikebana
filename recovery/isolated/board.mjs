// Exercise the actual firmware image, including reset, with no simulated host approvals.
import {boot} from '../../.build-tools/wedgie-dev/tools/rp2040/chip.mjs'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const native = process.env.NATIVE_DRILL === '1'
const link = process.env.PAYMENT_LINK === '1'
if (link) {
  assert.equal(process.env.PAYMENT_DRILL, '1')
  for (const flag of ['PAIR_REPLAY', 'DISPOSABLE_TESTNET', 'DISPOSABLE_QR', 'PERSISTENT_TESTNET', 'RNG_DRILL'])
    assert.notEqual(process.env[flag], '1')
}
const target = process.env.PAYMENT_LABEL === '1' ? 'payment-label' : process.env.PAYMENT_DYNAMIC === '1' ? 'payment-dynamic' : link ? 'payment-link' : process.env.PAYMENT_DRILL === '1' ? 'payment-drill' : process.env.PAIR_REPLAY === '1' ? 'pair-replay' : process.env.PAIR_DRILL === '1' ? 'pair-drill' : native ? 'native-drill' : 'isolated'
const persistent = process.env.PERSISTENT_TESTNET === '1'
const disposable = persistent || process.env.DISPOSABLE_TESTNET === '1'
const portable = persistent ? 'persistent-testnet' : process.env.DISPOSABLE_QR === '1' ? 'disposable-qr' : 'disposable'
const rng = disposable || process.env.RNG_DRILL === '1'
const build = fileURLToPath(new URL('../target/'+(disposable ? portable : rng ? 'rng-drill' : target)+'/build/',import.meta.url))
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
assert.doesNotMatch(symbols,/\b(?:mp_usbd_init|pyexec_(?:raw|friendly)_repl|mp_uart_init)\b/)

if (!link) assert.doesNotMatch(symbols,/\b(?:tud_init|tusb_rhport_init)\b/)

function start(power, receive) {
  if (link) assert.equal(typeof receive, 'function')
  const board = boot({flash,onData:link ? receive : ()=>assert.fail('unexpected USB output')})
  const m = board.mcu
  m.sram.fill(0xa5)
  for(const pin of [2,3,15,16,17,18,19,20,21]) m.gpio[pin].setInputValue(true)
  m.gpio[24].setInputValue(power)
  if(!link) m.usbCtrl.onUSBEnabled=()=>assert.fail('USB enabled')
  // rp2040js models the reset register but does not enforce peripheral reset.
  const resets=m.peripherals[0x4000c]
  const write=resets.writeUint32.bind(resets)
  let guarded=false
  resets.writeUint32=(offset,value)=>{
    write(offset,value)
    if(offset!==0) return
    if((resets.reset&0x01c00018)===0x01c00018) guarded=true
    const mask=link && board.allowLink ? 0x00c00018 : rng && board.allowRng ? 0x01c00010 : 0x01c00018
    if(guarded) assert.equal(resets.reset&mask,mask)
  }
  const initialFlash = m.flash.slice()
  board.unchanged = () => assert.deepEqual(m.flash,initialFlash)
  return board
}
function wait(board, predicate, limit=3000) {
  const m = board.mcu
  for(let i=0;i<limit && !predicate();i+=10)board.run(10)
  assert.ok(predicate(),'unexpected PC 0x'+m.core.PC.toString(16)+' at '+board.ms+' ms')
  if(link && board.allowLink) {
    assert.equal(m.readUint32(0x4000c000)&0x00c00018,0x00c00018)
    return
  }
  assert.equal(board.connected,false)
  assert.equal(m.readUint32(0x4000c000)&0x01c00018,0x01c00018)
  assert.equal(m.usbCtrl.mainCtrl&1,0)
}
function stopped(board,success=false) {
  const m = board.mcu
  wait(board,()=>(m.core.PC&~1)===halt || (m.core.PC&~1)===halt+2)
  board.run(20)
  assert.equal(m.readUint32(0x4000c000)&0x01c00018,0x01c00018)
  if(link && board.allowLink) {
    assert.equal(m.usbCtrl.mainCtrl&1,0)
    assert.ok(m.usbDPRAM.every(v=>v===0),'residual USB DPRAM')
  }
  assert.ok(m.sram.every(v=>v===0),'residual SRAM at '+m.sram.findIndex(v=>v!==0)+' pc '+m.core.PC.toString(16))
  for(const pin of [12,13,25])assert.equal(m.gpio[pin].value,success?1:0)
  board.unchanged()
}

export {address, build, flash, halt, native, start, wait, stopped}

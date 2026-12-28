import assert from 'node:assert/strict'
function frame(data) {
  let c=0
  for(const v of data){
    c^=v
    for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0x8408:0)
  }
  return [...data,c>>>8,c&255]
}

export function mockTrust(b,mode,fixture=false, trace=null) {
  const m=b.mcu, bus=m.i2c[0]
  const commands=['70000010d27600000447656e417574684170706c','0c0000020020','0c0000020020']
  let offset=0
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
        rx=ack?frame([0x80|(seq&3),0,0]):frameData.slice()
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
    }else if(trace && tx.length===3){
      assert.deepEqual(tx,[0x88,0,0])
      assert.equal(seq,7)
      offset=seq
      seq=reads=0
    }else if(tx.length===6){
      assert.deepEqual(tx,[0x80,...frame([0x80|(seq&3),0,0])])
      assert.equal(reads,seq+1)
      seq++
      frameData=null
    }else if(tx.length){
      assert.ok((trace || seq<3) && !frameData)
      const apdu=Buffer.from(trace?trace[offset+seq][0]:commands[seq],'hex')
      assert.deepEqual(tx,[0x80,...frame([(seq&3)*4+((seq+3)&3),0,apdu.length+1,0,...apdu])])
      const n=trace?trace[offset+seq][1].length/2:seq ? 32 : 0
      const data=trace?Buffer.from(trace[offset+seq][1],'hex'):Array.from({length:n},(_,i)=>mode==='constant'?42:
        fixture ? i+(seq===1 || mode==='repeat'?0:160) : i+(mode==='repeat'?0:seq))
      frameData=frame([mode==='sequence'?15:(seq&3)*5,0,n+5,0,mode==='status'?1:0,0,0,n,...data])
      if(mode==='crc') frameData[4]^=1
      ack=true
    }
    bus.completeStop()
  }
  return {stats:()=>({connections,seq:offset+seq,active})}
}

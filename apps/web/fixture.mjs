// Public zcash-digest-regular.
export const expectedHash='931e54a3d21747cf6140cc5e88a3a07c2d11c09f8d81a971aa60acd850f530c3'
// Approximate throughput, not an ARM instruction simulator. A Wasm operation
// has no fixed Cortex-M0+ cost. Budget ~2.5 cycles per operation at 125 MHz.
export const opsPerMs=50000
export const estimatedOps=1_300_000_000

export function makeThrottle(now,sleep,report) {
  let deadline=now(), last=deadline, units=0
  return count=>{
    units+=count
    const current=now()
    // Limit catch-up after suspension. Batch short waits to reduce timer overhead.
    deadline=Math.max(current-8,deadline)+count/opsPerMs
    if(deadline-current>=4) sleep(deadline-current)
    if(current-last>=80) {
      report(units)
      last=current
    }
  }
}

export function browserTime(ms) {
  if(ms<0.1) return '<0.1 ms'
  return ms>=1000?(ms/1000).toFixed(3)+' s':ms.toFixed(1)+' ms'
}

// Only the worker imports the binary. Each test gets a new, private Wasm instance.
export async function createFixture(binary,throttle) {
  const {instance:{exports:w}}=await WebAssembly.instantiate(binary,{env:{throttle}})
  return [
    ()=>w.setup()===1,
    ()=>w.sign()===7812,
    ()=>w.verify_signature()===1,
    ()=>{
      const ptr=w.signature_hash()
      const digest=new Uint8Array(w.memory.buffer,ptr,32)
      return Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')
    }
  ]
}

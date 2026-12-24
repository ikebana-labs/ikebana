import binary from './bonsai-wasm.mjs'
import {createFixture,expectedHash,makeThrottle} from './fixture.mjs'

let ops, throttle, start
let next=0
self.onmessage=async({data:index})=>{
  try {
    if(index!==next++) throw Error()
    if(index===0) {
      // Private to this worker. Timed waits park the worker inside the Wasm call.
      const gate=new Int32Array(new WebAssembly.Memory({initial:1,maximum:1,shared:true}).buffer)
      ops=await createFixture(Uint8Array.from(atob(binary),c=>c.charCodeAt(0)),count=>throttle(count))
      throttle=makeThrottle(()=>performance.now(),ms=>Atomics.wait(gate,0,0,ms),
        units=>self.postMessage({index:next-1,units,elapsed:performance.now()-start}))
    }
    start=performance.now()
    const result=ops[index]()
    const ok=index===3?result===expectedHash:result===true
    const ms=performance.now()-start
    self.postMessage({index,ok,ms,hash:index===3?result:undefined})
    if(!ok || index===3) self.close()
  } catch {
    self.postMessage({index,ok:false,unavailable:true})
    self.close()
  }
}

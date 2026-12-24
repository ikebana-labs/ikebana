// Local, deterministic inputs. No USB, network or signing API.
import binary from './review-wasm.mjs'
const {instance:{exports:wasm}}=await WebAssembly.instantiate(Uint8Array.from(atob(binary),c=>c.charCodeAt(0)))
const encoder=new TextEncoder(),decoder=new TextDecoder()
function call(text,...params){
  const bytes=encoder.encode(text)
  if(bytes.length>4096) throw Error('The request exceeds the lab input limit.')
  new Uint8Array(wasm.memory.buffer,wasm.input(),bytes.length).set(bytes)
  const n=wasm.run(bytes.length,...params)
  return decoder.decode(new Uint8Array(wasm.memory.buffer,wasm.output(),n))
}
export const exampleAddress=call('')
const messages={
  InvalidRecipient:'Use a different Testnet recipient and send at least 57 zatoshis.',
  InsufficientFunds:'The amount and 10,000 zatoshi fee exceed the input.',
  DustChange:'Return at least 57 zatoshis as change or spend the exact balance after fees.',
  Network:'The Testnet tip must be at least 4,726,000.',
  Expiry:'The expiry height must be below 500,000,000.'
}
export function review({address=exampleAddress,amount=50000,value=100000,tip=4799900,transparent=false},request=null){
  if(![amount,value,tip].every(v=>Number.isSafeInteger(v)&&v>0&&v<=4294967295)) throw Error('Use positive whole numbers up to 4,294,967,295.')
  if(!/^tutest1[a-z0-9]+$/i.test(address))throw Error('Enter a full tutest1 Testnet address.')
  if(request!==null){
    if(request.length>768)throw Error('Request exceeds 384 bytes.')
    if(!/^(?:[a-f0-9]{2})+$/i.test(request))throw Error('Enter complete hexadecimal bytes.')
  }
  const [status,canonical,fee,change,expiry,prefix,pczt,digest,txid]=call(address+'\n'+(request??''),amount,value,tip,Math.floor(Date.now()/1000),+transparent).split('\n')
  if(status!=="OK")throw Error(messages[status.slice(7)]||status)
  return {network:'Zcash Testnet',synthetic:true,address:canonical,value,amount,tip,fee:+fee,change:+change,expiry:+expiry,prefix,pczt,digest,txid}
}

import {version} from "../apps/web/setup.mjs"
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {monitor,protocol} from '../apps/web/serial.mjs'
const read = path => readFileSync(new URL('../fixtures/'+path,import.meta.url),'utf8')
const hello = JSON.parse(read('installed-demo-verification.json')).hello
hello.carts[0].v = version // Replay the same fixture protocol on the target release.
const recorded = read('physical-demo-20261218T085436Z.log').trim().split(/\r?\n/)
const events = () => {
  const log = []
  const receive = protocol(hello.id, e=>log.push(e))
  receive(JSON.stringify(hello))
  return {log,receive}
}
test('real USB trace, only public fixture fields',()=>{
  const {log,receive} = events()
  recorded.forEach(receive)
  assert.deepEqual(log.map(e=>e.state),['ready','busy','busy','busy','busy','busy','verified','key'])
  assert.deepEqual(log.at(-1),{state:'key',unavailable:true})
  assert.deepEqual(log.at(-2),{state:'verified',times:[13428,11181,47,9],total:24692,wall:25114})
})
test('wrong board, unlocked or unexpected app fails closed',()=>{
  for(const change of [{board:'other'},{open:true},{sealed:false},{version:'old'}]){
    assert.throws(()=>protocol(hello.id,()=>{})(JSON.stringify({...hello,...change})),/locked RP2040/)
  }
  for(const change of [{running:'safe'},{carts:[]}]) {
    assert.throws(()=>protocol(hello.id,()=>{})(JSON.stringify({...hello,...change})),/status|single app/)
  }
})
test('stale, incomplete, malformed or failed traces never verify',()=>{
  for(const trace of [
    recorded.filter(l=>!l.includes('SIGNING FIXTURE')),
    recorded.filter(l=>!l.includes('STAGE 2')),
    recorded.filter(l=>!l.includes('SIGNATURE VERIFIED')),
    recorded.map(l=>l.replace('7812','123')),
    recorded.map(l=>l.replace('true','false')),
    recorded.map(l=>l.replace('BONSAI_RESULT ','BONSAI_DEMO_RESULT ')),
    recorded.map(l=>l.replace('BONSAI_RESULT ','BONSAI_RESULT ???'))
  ]){
    const {log,receive} = events()
    trace.forEach(receive)
    assert.ok(!log.some(e=>e.state==='verified'))
  }
})
test('serial session sends only hello, handles fragmented input and releases port',async()=>{
  const ac = new AbortController()
  let stream,closed=false,count=0
  const port = {
    getInfo:()=>({usbVendorId:0x2e8a,usbProductId:5}),
    open:async options=>assert.equal(options.baudRate,115200),
    close:async()=>{closed=true},
    readable:new ReadableStream({start(c){stream=c}}),
    writable:new WritableStream({write(data){
      count++
      const req=JSON.parse(new TextDecoder().decode(data))
      assert.deepEqual(req,{type:'hello',id:req.id})
      const raw = [JSON.stringify({...hello,id:req.id}),...recorded,''].join('\r\n')
      for (let i=0;i<raw.length;i+=17) stream.enqueue(new TextEncoder().encode(raw.slice(i,i+17)))
    }})
  }
  let result
  await monitor({requestPort:async()=>port},event=>{
    result=event
    if (event.state==='verified') ac.abort()
  },ac.signal)
  assert.equal(count,1)
  assert.equal(result.total,24692)
  assert.ok(closed && !port.readable.locked && !port.writable.locked)
})
test('only a single connected, authorized RP2040 port is reused without a prompt', async()=>{
  const {grantedPort}=await import('../apps/web/serial.mjs')
  const port={getInfo:()=>({usbVendorId:0x2e8a,usbProductId:5})}
  const old={...port,connected:false}
  const other={getInfo:()=>({usbVendorId:0x2e8a,usbProductId:6})}
  const pick=(...ports)=>grantedPort({getPorts:async()=>ports})
  assert.equal(await pick(),null)
  assert.equal(await pick(other,old),null)
  assert.equal(await pick(port,{...port,connected:true}),null)
  assert.equal(await pick(port,other,old),port)
  assert.equal(await grantedPort({getPorts:async()=>{throw Error('blocked')}}),null)
  assert.equal(await grantedPort(undefined),null)
})
test('ready uses a short public board ID and treats missing chip information as unknown',()=>{
  for(const [chip,status] of [[null,'Not checked'],['none','Not detected'],['OPTIGA Trust M','Detected'],['ATECC608','ATECC608 instead'],['<img>','Not checked']]){
    const log=[]
    const take=protocol(42,e=>log.push(e))
    take(JSON.stringify({...hello,id:42,uid:'1234567890abcd12',chip}))
    assert.deepEqual(log,[{state:'ready',boardId:'ABCD12',chip:status}])
  }
})
test('manual chip check is scoped to the ready session and does not publish certificate data',async()=>{
  const ac=new AbortController(),requests=[],shown=[]
  let stream
  const port={getInfo:()=>({usbVendorId:0x2e8a,usbProductId:5}),open:async()=>{},close:async()=>{},
    readable:new ReadableStream({start(c){stream=c}}),
    writable:new WritableStream({write(bytes){
      const req=JSON.parse(new TextDecoder().decode(bytes))
      requests.push(req)
      const send=data=>stream.enqueue(new TextEncoder().encode(JSON.stringify(data)+'\n'))
      if(req.type==='hello') send({...hello,id:req.id,chip:null})
      else {
        send({type:'chip',id:req.id-1,error:'stale'})
        send({type:'chip',id:req.id,kind:'trustm',chip:'OPTIGA Trust M',cert:'private-to-this-session'})
      }
    }})}
  await monitor({},event=>{
    shown.push(event)
    if(event.chip==='Not checked') {event.checkChip();event.checkChip()}
    if(event.chip==='Detected'||event.chip==='Unavailable') ac.abort()
  },ac.signal,port)
  assert.deepEqual(requests.map(r=>r.type),['hello','chip'])
  assert.match(requests[1].nonce,/^[0-9a-f]{64}$/)
  assert.deepEqual(shown.slice(1).map(e=>e.chip),['Not checked','Checking…','Detected'])
  assert.ok(!JSON.stringify(shown).includes('private-to-this-session'))
})

test('device key flow invalidates a previous success without displaying key data',()=>{
  const {log,receive}=events()
  recorded.slice(0,7).forEach(receive)
  assert.equal(log.at(-1).state,'verified')
  for(const line of ['BONSAI_SCREEN DEMO KEY START','BONSAI_SCREEN ONE TIME Slot 8 in use',
      'BONSAI_SCREEN CREATE DEMO KEY','BONSAI_DEMO_RESULT {"fingerprint":"dummy"}',
      'BONSAI_SCREEN DEMO KEY VERIFIED']) {
    receive(line)
    assert.deepEqual(log.at(-1),{state:'key',unavailable:false})
  }
  receive('BONSAI_SCREEN READY')
  assert.equal(log.at(-1).state,'ready')
  recorded.slice(0,7).forEach(receive)
  assert.equal(log.at(-1).state,'verified')
})

test('negative public result, unavailable test and incomplete data are distinct',()=>{
  for(const [reason,lines] of [
    ['failed',[recorded[5].replace(/"ok":\s*true/,'"ok":false'),'BONSAI_SCREEN CHECK FAILED']],
    ['unavailable',['BONSAI_SCREEN TEST UNAVAILABLE']],
    ['incomplete',['BONSAI_RESULT ???','BONSAI_SCREEN SIGNATURE VERIFIED']]
  ]){
    const {log,receive}=events()
    recorded.slice(0,5).forEach(receive)
    lines.forEach(receive)
    assert.deepEqual(log.at(-1),{state:'failed',reason})
  }
})

test('USB parser preserves stage and wall times from the physical run',()=>{
  const reference={times:[13428,11181,47,9],total:24692,wall:25114}
  const {log,receive}=events()
  recorded.slice(0,7).forEach(receive)
  assert.deepEqual({state:'verified',...reference},log.at(-1))
  assert.equal(reference.wall-reference.total,422)
})

test('per-stage USB times arrive before final acceptance and must match the final report',()=>{
  const trace=recorded.slice(0,7)
  trace.splice(4,0,'BONSAI_TIME 3 47')
  trace.splice(3,0,'BONSAI_TIME 2 11181')
  trace.splice(2,0,'BONSAI_TIME 1 13428')
  const {log,receive}=events()
  trace.forEach(receive)
  assert.deepEqual(log.filter(e=>e.step>0).map(e=>e.times),[[],[13428],[13428,11181],[13428,11181,47]])
  assert.equal(log.at(-1).state,'verified')
  for(const mark of ['BONSAI_TIME 1 13429','BONSAI_TIME 2 13428','BONSAI_TIME 1 NaN','BONSAI_TIME 1 -7']) {
    const test=events()
    trace.map(line=>line.startsWith('BONSAI_TIME 1 ')?mark:line).forEach(test.receive)
    assert.equal(test.log.at(-1).state,'failed')
  }
})

test('Y after a verified result restores ready and the next test uses the same connection',()=>{
  const {log,receive}=events()
  const run=recorded.slice(0,7)
  run.forEach(receive)
  assert.equal(log.at(-1).state,'verified')
  receive('BONSAI_SCREEN READY')
  assert.deepEqual(log.at(-1),{state:'ready'})
  run.forEach(receive)
  assert.equal(log.filter(e=>e.state==='verified').length,2)
})

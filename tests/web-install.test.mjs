import test from 'node:test'
import assert from 'node:assert/strict'
import {packageCheck,preflight,install} from '../apps/web/install.mjs'
import {classify,filter,version} from '../apps/web/setup.mjs'
import {barWidth,draw} from '../apps/web/lcd.mjs'
import bundle from '../apps/web/release.mjs'
import {readFileSync} from 'node:fs'
const sample=JSON.parse(readFileSync(new URL('../fixtures/installed-demo-verification.json',import.meta.url))).hello
const empty={...sample,carts:[],apps:[],running:null}
function setup(h) {
  const previous=h.carts[0]?.v
  return {action:classify(h),uid:h.uid,previous}
}
const mock=(h,alter={})=>async (type,{names,exists}={})=>{
  if(type==='hello') return h
  assert.equal(type,'sums')
  const hashes={...bundle.core,...bundle.older[h.carts[0]?.v],...alter}
  return {type,sums:Object.fromEntries((names||exists).map(k=>[k,hashes[k]??null]))}
}
test('package and fresh install cover exactly the expected six files',async()=>{
  await packageCheck()
  assert.equal(classify(empty),'install')
  assert.deepEqual((await preflight(setup(empty),mock(empty))).todo,bundle.entry.files)
})
test('all recognized updates and unchanged release',async()=>{
  for(const v of Object.keys(bundle.older)) {
    const board={...sample,carts:[{mod:'bonsai',v}]}
    assert.equal(classify(board),'update')
    const plan=await preflight(setup(board),mock(board))
    const changed=['bonsai.mpy','bonsai_chip.mpy','bonsai_key.mpy','bonsai_view.mpy']
    if(['0111985ea595','3ce4564b75b7','47c38aa63532'].includes(v))
      assert.deepEqual(plan,{todo:[...changed,'bonsai_native.mpy'].sort(),remove:[]})
    if(['6b42476ff9fd','316f502f0813','fcd7647e4fc7','693beb55b6c1','4a9d9bd867b4','263c08f9071d'].includes(v)) assert.deepEqual(plan,{todo:['bonsai.mpy','bonsai_view.mpy'],remove:[]})
    if(v==='c157b6d5e22f') assert.deepEqual(plan,{todo:['bonsai.mpy','bonsai_native.mpy','bonsai_view.mpy'],remove:[]})
    if(['87af154cdcb7','120a20cd5207','3da8b3ceca94'].includes(v)) assert.deepEqual(plan,{todo:['bonsai.mpy','bonsai_view.mpy'],remove:[]})
    if(['5796e1966151','b693c93c74be','14e27889dc5e','1ce77b0465e0','74703cdabd94'].includes(v))
      assert.deepEqual(plan,{todo:[...changed,'bonsai_native.mpy'].sort(),remove:[]})
  }
  assert.equal(classify({...sample,carts:[{mod:'bonsai',v:version}]}),'ready')
})
test('inconsistent app, unknown Bonsai version and not running',()=>{
  assert.throws(()=>classify({...sample,apps:['safe'],carts:[{mod:'safe'}]}))
  assert.throws(()=>classify({...sample,carts:[{mod:'bonsai',v:'other'}]}))
  assert.throws(()=>classify({...sample,carts:[{mod:'bonsai',v:version}],running:null}),/Start it/)
})
test('preflight refuses device swap, low flash, changed hashes and interrupted transfer',async()=>{
  for(const bad of [{uid:'different'},{free:1024}])
    await assert.rejects(()=>preflight(setup(sample),mock({...sample,...bad})))
  for(const name of ['_bonsai_lab_0.tmp','bonsai_view.mpy','main.py','bonsai.py'])
    await assert.rejects(()=>preflight(setup(sample),mock(sample,{[name]:'changed'})))
})
test('refusal never enters transfer and always releases port',async()=>{
  let stream,closed=false
  const sent=[]
  const port={getInfo:()=>filter,open:async()=>{},close:async()=>{closed=true},
    readable:new ReadableStream({start(c){stream=c}}),
    writable:new WritableStream({async write(data){
      const request=JSON.parse(new TextDecoder().decode(data))
      sent.push(request.type)
      const r=request.type==='open'?{type:'refused'}:await mock(sample)(request.type,request)
      stream.enqueue(new TextEncoder().encode(JSON.stringify({...r,id:request.id})+'\n'))
    }})}
  await assert.rejects(()=>install({...setup(sample),port},()=>{}),/declined/)
  assert.equal(sent.at(-1),'open')
  assert.ok(closed && !port.readable.locked && !port.writable.locked)
})
test('LCD fits 240px and time estimate never implies completion',()=>{
  assert.equal(barWidth(12500),102)
  assert.ok(barWidth(24000)>barWidth(23000))
  assert.ok(barWidth(25000)<204)
  assert.equal(barWidth(40000),barWidth(25000))
  const c={setAttribute(){},getContext:()=>({fillRect(x,y,w,h){assert.ok(x>=0&&y>=0&&x+w<=240&&y+h<=240)}})}
  for(const state of ['ready','busy','verified','unavailable','failed'])
    draw(c,{state,step:4,elapsed:23000,times:[13429,11181,47,9],total:24691})
})
test('released app triggers update offer and empty board triggers install without approval writes',async()=>{
  const {monitor}=await import('../apps/web/serial.mjs')
  for(const device of [empty,sample,{...sample,carts:[{mod:'bonsai',v:'1ce77b0465e0'}]}]){
    let stream,closed=false,commands=[]
    const port={getInfo:()=>filter,open:async()=>{},close:async()=>{closed=true},
      readable:new ReadableStream({start(c){stream=c}}),
      writable:new WritableStream({write(data){
        const req=JSON.parse(new TextDecoder().decode(data))
        commands.push(req.type)
        stream.enqueue(new TextEncoder().encode(JSON.stringify({...device,id:req.id})+'\n'))
      }})}
    const result=await monitor({requestPort:()=>assert.fail('unexpected chooser')},()=>{},new AbortController().signal,port)
    assert.equal(result.action,device===empty?'install':'update')
    assert.equal(result.port,port)
    assert.ok(closed)
    assert.deepEqual(commands,['hello'])
  }
})
test('LCD leaves nine clear rows below stripes and uses the Ikebana bloom',()=>{
  for(const state of ['ready','busy','verified']){
    let top=240, bloom=false
    const ctx={fillRect(x,y,w,h) {
      if(this.fillStyle==='#1a1b1a') top=Math.min(top,y)
      if(this.fillStyle==='#f3522c') bloom=true
    }}
    draw({setAttribute(){},getContext:()=>ctx},{state,step:2,times:[1,1,1,1],total:4})
    assert.ok(top>=42 && top<48,state)
    if(state==='ready') assert.ok(bloom)
  }
})

const other={...sample,apps:['pqsafe'],running:'pqsafe',carts:[{mod:'pqsafe',v:'123456abcdef'}]}
const replaceOffer={...setup(other),previousApp:'pqsafe',confirmedApp:'pqsafe'}
const listingHash='b'.repeat(64)
const replaceMock=(h=other,alter={},app=h.carts[0])=>async(type,fields)=>{
  if(fields?.names?.includes('apps.json'))
    return {type:'sums',apps:[app],sums:{'apps.json':listingHash}}
  return mock(h,alter)(type,fields)
}
test('replacement requires explicit consent for the same board, module and version',async()=>{
  assert.equal(classify(other),'replace')
  assert.equal(classify({...other,running:null}),'replace')
  await assert.rejects(preflight({...replaceOffer,confirmedApp:undefined},()=>assert.fail('USB before consent')),/Confirm which/)
  for(const change of [{uid:'ffffffffffffffff'},{apps:['safe'],running:'safe',carts:[{...other.carts[0],mod:'safe'}]},
    {carts:[{mod:'pqsafe',v:'new'}]}])
    await assert.rejects(preflight(replaceOffer,replaceMock({...other,...change})),/changed/)
  for(const mod of ['../bad','<img>','',null,123])
    assert.throws(()=>classify({...other,apps:[mod],running:mod,carts:[{mod}]}))
  assert.throws(()=>classify({...other,apps:['safe','pqsafe'],carts:[{mod:'safe'},...other.carts]}))
  await assert.rejects(preflight(replaceOffer,replaceMock(other,{},{mod:'safe'})),/listing changed/)
  await assert.rejects(preflight(replaceOffer,replaceMock(other,{},{...other.carts[0],files:['bonsai.mpy']})),/uses files/)
})
test('replacement preserves the existing files and refuses unknown Bonsai collisions',async()=>{
  const fresh=await preflight(replaceOffer,replaceMock())
  assert.deepEqual(fresh,{todo:bundle.entry.files,remove:[],listingHash})
  const current=Object.fromEntries(bundle.entry.files.map(n=>[n,bundle.files[n].hash]))
  assert.deepEqual(await preflight(replaceOffer,replaceMock(other,current)),{todo:[],remove:[],listingHash})
  for(const name of ['bonsai.mpy','bonsai.py','bonsai_fixture.mpy','main.py','_bonsai_lab_2.tmp'])
    await assert.rejects(preflight(replaceOffer,replaceMock(other,{[name]:'unexpected'})))
})
test('refusing replacement on the Wedgie stops before any transfer or app stop',async()=>{
  const sent=[]
  let stream
  const port={getInfo:()=>filter,open:async()=>{},close:async()=>{},
    readable:new ReadableStream({start(c){stream=c}}),
    writable:new WritableStream({async write(data){
      const req=JSON.parse(new TextDecoder().decode(data))
      sent.push(req.type)
      const reply=req.type==='open'?{type:'refused'}:await replaceMock()(req.type,req)
      stream.enqueue(new TextEncoder().encode(JSON.stringify({...reply,id:req.id})+'\n'))
    }})}
  await assert.rejects(install({...replaceOffer,port},()=>{}),/declined/)
  assert.equal(sent.at(-1),'open')
  assert.ok(sent.slice(0,-1).every(t=>t==='hello'||t==='sums'))
  assert.ok(!port.readable.locked && !port.writable.locked)
})

test('approved replacement switches the listing last, retaining the previous app and saves',async()=>{
  // Model the stock USB responses and stage files only in this in-memory map.
  const disk=new Map([['pqsafe.mpy',Buffer.from('original app')],['saves/pqsafe/example',Buffer.from('saved data')]])
  const encoder=new TextEncoder()
  const decoder=new TextDecoder()
  let out,raw=false,source='',path,committed=false,approved=false
  const send=s=>out.enqueue(encoder.encode(s))
  async function handle(s){
    if(s.startsWith('_f=open(')){
      path=JSON.parse(s.split('(')[1].split(',')[0])
      assert.match(path,/^_bonsai_lab_[0-6]\.tmp$/)
      disk.set(path,Buffer.alloc(0))
    }else if(s.startsWith('_f.write(')){
      disk.set(path,Buffer.concat([disk.get(path),Buffer.from(s.split('"')[1],'base64')]))
    }else if(s.startsWith('print(_sum(')){
      const name=s.split('"')[1]
      if(name==='apps.json' && !committed) return listingHash
      return Buffer.from(await crypto.subtle.digest('SHA-256',disk.get(name))).toString('hex')
    }else if(s.startsWith('os.rename(')){
      const commits=s.split('\n').filter(line=>line.startsWith('os.rename('))
      assert.equal(s.includes('os.remove('),false)
      assert.deepEqual(commits.map(line=>line.split('"')[3]),[...bundle.entry.files,'apps.json'])
      for(const line of commits){
        const [,from,,to]=line.split('"')
        disk.set(to,disk.get(from))
        disk.delete(from)
      }
      committed=true
    }
    return ''
  }
  const port={getInfo:()=>filter,open:async()=>{},close:async()=>{},
    readable:new ReadableStream({start(c){out=c}}),
    writable:new WritableStream({async write(data){
      const s=decoder.decode(data)
      if(raw){
        if(s==='\x02'){raw=false;return}
        if(s!=='\x04'){source+=s;return}
        send('OK'+await handle(source)+'\x04\x04>')
        source=''
      }else if(s.startsWith('{')){
        const req=JSON.parse(s)
        if(req.type==='open')approved=true
        if(req.type==='stop')assert.ok(approved)
        const reply=req.type==='open'?{type:'open'}:req.type==='stop'?{type:'ok'}:await replaceMock()(req.type,req)
        send(JSON.stringify({...reply,id:req.id})+'\n')
      }else if(s==='\x01'){
        assert.ok(approved)
        raw=true
        send('raw REPL; CTRL-B to exit\r\n>')
      }
    }})}
  await install({...replaceOffer,port},()=>{})
  assert.deepEqual(JSON.parse(disk.get('apps.json').toString()),[bundle.entry])
  assert.equal(disk.get('pqsafe.mpy').toString(),'original app')
  assert.equal(disk.get('saves/pqsafe/example').toString(),'saved data')
  assert.equal(disk.size,bundle.entry.files.length+3)
})

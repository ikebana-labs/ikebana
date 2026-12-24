// Custom app installation using Wedgie's documented one-job approval (tools/wedgie.py).
// Only this release is writable. No path, code or binary is accepted from the UI or serial data.
import {classify,filter,version} from './setup.mjs'
import release from './release.mjs'

const names=['bonsai.mpy','bonsai_chip.mpy','bonsai_fixture.py','bonsai_key.mpy','bonsai_native.mpy','bonsai_view.mpy']
const twins=names.map(n=>n.endsWith('.mpy')?n.slice(0,-4)+'.py':n.slice(0,-3)+'.mpy')
const {files,entry,core}=release
const encode=s=>new TextEncoder().encode(s)
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const check=(ok,msg)=>{if(!ok) throw Error(msg)}
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
const temp=i=>'_bonsai_lab_'+i+'.tmp'
const metadata='apps.json'
const all=[...names,metadata]
const quote=JSON.stringify
export async function packageCheck() {
  check(entry.v===version && entry.mod==='bonsai' && entry.entry==='run' && entry.usb===true &&
    quote(entry.files)===quote(names) && Object.keys(core).length===31,'Incompatible app package.')
  for(const name of names) {
    const bytes=Uint8Array.from(atob(files[name].data),c=>c.charCodeAt(0))
    check(await digest(bytes)===files[name].hash,'Package checksum failed. No changes made.')
  }
  check((await digest(encode(names.map(n=>files[n].hash).join('\n')))).slice(0,12)===version,'Unexpected app version.')
}

export async function preflight(offer,request) {
  const replacing=offer.action==='replace'
  if(replacing) check(offer.previousApp && offer.confirmedApp===offer.previousApp,
    'Confirm which app to replace before continuing.')
  const h=await request('hello')
  check(h.uid===offer.uid && /^[a-f0-9]{16}$/i.test(h.uid) && classify(h)===offer.action &&
    (!replacing || h.carts[0]?.mod===offer.previousApp) && h.carts[0]?.v===offer.previous && h.micropython==='1.29.0','Device or application changed. Reconnect and check again.')
  check(Number.isInteger(h.free) && h.free>=131072,'At least 128 KiB of free flash is required. Nothing was removed.')
  // Only a Bonsai update can authorize removal of a legacy .py twin.
  // An unrelated app's version must never select a Bonsai update plan.
  let old=offer.action==='update' ? release.older[offer.previous] : {}
  const local=[...names,...twins]
  const paths=[...Object.keys(core),...local]
  const seen={}
  let listingHash
  if(replacing) {
    const listing=await request('sums',{names:[metadata]})
    const app=listing.apps?.[0]
    listingHash=listing.sums?.[metadata]
    check(listing.type==='sums' && Array.isArray(listing.apps) && listing.apps.length===1 &&
      app?.mod===offer.previousApp && (app.v??null)===(offer.previous??null) &&
      typeof listingHash==='string' && /^[a-f0-9]{64}$/.test(listingHash),
      'The app listing changed. Reconnect and confirm the current app.')
    check(!local.some(n=>n===app.mod+'.mpy'||n===app.mod+'.py') &&
      (app.files==null || (Array.isArray(app.files) && app.files.every(n=>typeof n==='string' &&
        ![...local,metadata,...all.map((_,i)=>temp(i))].includes(n.split('/').pop())))),
      'The installed app uses files needed by Ikebana Signer. Nothing was changed.')
  }
  for(let i=0;i<paths.length;i+=6) {
    const subset=paths.slice(i,i+6)
    const reply=await request('sums',{names:subset})
    check(reply.type==='sums' && subset.every(n=>Object.hasOwn(reply.sums??{},n)),
      'Missing file checksums. Reconnect Wedgie.')
    for(const n of subset) seen[n]=reply.sums[n]
  }
  if(replacing && local.some(n=>seen[n]!==null)) {
    // A previous Bonsai installation can remain on flash after a slot change.
    // Reuse only an intact known set, never delete or overwrite unknown files.
    const current=Object.fromEntries(names.map(n=>[n,files[n].hash]))
    old=[current,...Object.values(release.older)].find(set=>local.every(n=>seen[n]===(set[n]??null)))
    check(old && twins.every(n=>seen[n]===null),'Conflicting Bonsai files on Wedgie. Nothing was changed.')
  }
  check(paths.every(n=>seen[n]===(core[n]??old[n]??null)),
    'Firmware or app checksum differs. Installation stopped before writing.')
  const missing=await request('sums',{exists:all.map((_,i)=>temp(i))})
  check(missing.type==='sums' && all.every((_,i)=>missing.sums?.[temp(i)]===null),'An earlier installation left temporary files. Check the device before retrying.')
  return {...(replacing?{listingHash}:{}),todo:names.filter(n=>old[n]!==files[n].hash),remove:twins.filter(n=>old[n])}
}

function channel(reader,writer) {
  const decoder=new TextDecoder()
  let buffer='', id=100
  const send=s=>writer.write(encode(s))
  async function until(marker,ms=8000) {
    const deadline=Date.now()+ms
    while(!buffer.includes(marker)) {
      let timer
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Wedgie did not answer in time.')),Math.max(0,deadline-Date.now()))})
      try {
        const part=await Promise.race([reader.read(),timeout])
        check(!part.done,'USB disconnected.')
        buffer+=decoder.decode(part.value,{stream:true})
        check(buffer.length<16384,'Unexpected serial output.')
      } finally { clearTimeout(timer) }
    }
    const end=buffer.indexOf(marker), out=buffer.slice(0,end)
    buffer=buffer.slice(end+marker.length)
    return out
  }
  async function request(type,fields={},timeout=10000) {
    const message={type,...fields,id:++id}
    await send(quote(message)+'\n')
    const deadline=Date.now()+timeout
    while(Date.now()<deadline) {
      const line=await until('\n',deadline-Date.now())
      let r
      try {r=JSON.parse(line)} catch {continue}
      if(r?.id===message.id) return r
    }
    throw Error('No matching reply from Wedgie.')
  }
  async function run(source) {
    for(let i=0;i<source.length;i+=256) {
      await send(source.slice(i,i+256))
      await delay(5)
    }
    await send('\x04')
    await until('OK')
    const out=await until('\x04')
    const error=await until('\x04>')
    check(!error.trim(),'Wedgie rejected a setup step.')
    return out.trim()
  }
  return {request,run,send,until}
}
const hashFunction=`import binascii, hashlib, os
def _sum(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        while True:
            b=f.read(1024)
            if not b: break
            h.update(b)
    return binascii.hexlify(h.digest()).decode()`
async function transfer(run,plan,emit) {
  await run(release.FREE_PY)
  await run(release.BUSY_PY)
  await run('_ins("Installing Ikebana","Checking files",0.0)')
  await run(hashFunction)
  if(plan.listingHash) check(await run('print(_sum("apps.json"))')===plan.listingHash,
    'App listing changed before transfer.')
  const manifest=encode(quote([entry]))
  const payload={...files,[metadata]:{data:btoa(String.fromCharCode(...manifest)),hash:await digest(manifest)}}
  const todo=[...plan.todo,metadata]
  // Stage all changed files and check every hash before replacing any live file.
  for(const [i,name] of todo.entries()) {
    const path=quote(temp(all.indexOf(name)))
    emit('Copying '+(i+1)+' of '+todo.length, 'Keep Wedgie plugged in and this tab open.')
    await run('_ins("Installing Ikebana",'+quote(name)+','+(i/todo.length).toFixed(3)+')')
    await run('_f=open('+path+',"wb")')
    const data=payload[name].data
    try {
      for(let j=0;j<data.length;j+=1024)
        await run('_f.write(binascii.a2b_base64('+quote(data.slice(j,j+1024))+'))')
    } finally { await run('_f.close()') }
    check(await run('print(_sum('+path+'))')===payload[name].hash,'Staged file checksum mismatch.')
  }
  emit('Verifying installation','Checking the app files and listing. Keep Wedgie plugged in.')
  // LittleFS supports replacement by rename. The app index is committed last.
  const replace=n=>'os.rename('+quote(temp(all.indexOf(n)))+','+quote(n)+')'
  await run([...plan.todo.map(replace),...plan.remove.map(n=>'os.remove('+quote(n)+')'),replace(metadata),'if hasattr(os, "sync"): os.sync()'].join('\n'))
  for(const n of all) check(await run('print(_sum('+quote(n)+'))')===payload[n].hash,'Installed file checksum mismatch.')
  await run('_ins("Installing Ikebana","Verified",1.0)')
}

export async function install(offer,emit) {
  const {port}=offer
  const info=port.getInfo()
  check(info.usbVendorId===filter.usbVendorId && info.usbProductId===filter.usbProductId,'Unexpected USB device.')
  emit('Checking device','Checking the package, firmware and existing app before any writes.')
  await packageCheck()
  await port.open({baudRate:115200})
  let reader,writer,approved=false,raw=false,complete=false
  try {
    reader=port.readable.getReader()
    writer=port.writable.getWriter()
    const {request,send,until,run}=channel(reader,writer)
    const plan=await preflight(offer,request)
    const title=offer.action==='replace'?'Replace app with Ikebana Signer':offer.action==='install'?'Install Ikebana Signer':'Update Ikebana Signer'
    emit('Confirm on Wedgie','When you see “FULL CONTROL?” hold green A for 3 seconds, then release. Press red to decline. Only approve on a spare Wedgie with no funds.')
    const permission=await request('open',{for:title},70000)
    check(permission.type==='open','Installation declined or timed out. Nothing installed. Unplug and reconnect before retrying.')
    approved=true
    check((await request('stop')).type==='ok','Could not pause the app.')
    await send('\r\x03\x03')
    await delay(180)
    await send('\x01')
    await until('raw REPL; CTRL-B to exit\r\n>')
    raw=true
    await transfer(run,plan,emit)
    complete=true
    emit('Starting Ikebana Signer','Files verified. Waiting for the app to start.')
    await send('\x02')
    await delay(80)
    await send('\x04')
    raw=false
    await delay(2200)
  } catch(error) {
    if(approved) {
      if(raw) await writer.write(encode('\x02')).catch(()=>{})
      throw Error(complete ? 'Files verified. Reconnect to confirm startup.' :
        'Setup interrupted. Unplug Wedgie to end full access. Reconnect and check the app before retrying.')
    }
    throw error
  } finally {
    await reader?.cancel().catch(()=>{})
    reader?.releaseLock()
    writer?.releaseLock()
    await port.close().catch(()=>{})
  }
}

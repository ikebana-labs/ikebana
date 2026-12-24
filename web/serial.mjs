// Auto-connect sends only hello. The optional public chip diagnostic requires a click.
// Only a physical button can start the fixture.
import {classify, filter} from './setup.mjs'
const stages = ['Key setup', 'Signing', 'Verifying', 'Fixture hash']
const parse = line => { try { return JSON.parse(line) } catch { return null } }
const validTime = n => Number.isSafeInteger(n) && n >= 0 && n <= 600000

function chipStatus(name) {
  if(name==='OPTIGA Trust M') return 'Detected'
  if(name==='none') return 'Not detected'
  if(name==='ATECC608') return 'ATECC608 instead'
  return 'Not checked'
}
export function protocol(id, emit) {
  let ready = false, running = false, step = 0, pending, measured=[]
  const fail = (reason='incomplete') => {
    running = false
    pending = null
    emit({state:'failed',reason})
  }
  return line => {
    if (!ready) {
      const h = parse(line)
      if (h?.id !== id) return
      const action = classify(h)
      if (action !== 'ready') {
        if (typeof h.uid!=='string' || !/^[a-f0-9]{16}$/i.test(h.uid) || h.micropython!=='1.29.0')
          throw Error('Check the board identifier and MicroPython version. No changes made.')
        emit({state:'offer',action,uid:h.uid,previous:h.carts[0]?.v,
          ...(action==='replace'?{previousApp:h.carts[0].mod}:{})})
        return
      }
      ready = true
      // Expose only the launcher short ID, never interpolate raw USB strings.
      const short = /^[a-f0-9]{16}$/i.test(h.uid) ? h.uid.slice(-6) : h.short
      const boardId = typeof short==='string' && /^[a-f0-9]{6}$/i.test(short) ? short.toUpperCase() : 'Unavailable'
      emit({state:'ready',boardId,chip:chipStatus(h.chip)})
      return
    }
    if (line === 'BONSAI_SCREEN SIGNING FIXTURE') {
      running = true
      step = 0
      measured = []
      pending = null
      emit({state:'busy',step})
      return
    }
    if (line==='BONSAI_SCREEN READY') {
      running=false
      emit({state:'ready'})
      return
    }
    // A key test is a separate device-only flow. Invalidate the last public
    // result immediately, without parsing demo output or exposing key material.
    if (line.startsWith('BONSAI_SCREEN DEMO KEY ') || line.startsWith('BONSAI_SCREEN ONE TIME') ||
        line==='BONSAI_SCREEN CREATE DEMO KEY' || line.startsWith('BONSAI_DEMO_RESULT ')) {
      running=false
      pending=null
      emit({state:'key',unavailable:line==='BONSAI_SCREEN DEMO KEY UNAVAILABLE'})
      return
    }
    if (!running) return
    if (line==='BONSAI_SCREEN TEST UNAVAILABLE') return fail('unavailable')
    if (line==='BONSAI_SCREEN CHECK FAILED') return fail('failed')
    if (line.startsWith('BONSAI_TIME ')) {
      const mark=/^BONSAI_TIME ([1-3]) (\d{1,6})$/.exec(line)
      if(!mark || +mark[1]!==step || measured.length!==step-1 || !validTime(+mark[2])) return fail()
      measured.push(+mark[2])
    } else if (line.startsWith('BONSAI_STAGE ')) {
      if (step >= 4 || line !== 'BONSAI_STAGE '+(step+1)+'/4 '+stages[step]) return fail()
      if(measured.length && measured.length!==step) return fail()
      emit({state:'busy',step:++step,times:measured.slice()})
    } else if (line.startsWith('BONSAI_RESULT ')) {
      const r = parse(line.slice('BONSAI_RESULT '.length))
      if (r?.app==='bonsai-demo-key-1' && r.ok===false) return fail('failed')
      if (step !== 4 || pending || r?.app !== 'bonsai-demo-key-1' || r.ok !== true ||
          r.sig_bytes !== 7812 || !validTime(r.total_ms) || !r.total_ms) return fail()
      const times = [r.key_ms,r.sign_ms,r.verify_ms,r.hash_ms]
      if (measured.some((value,i)=>times[i]!==value) || !times.every(validTime) || times.reduce((a,b)=>a+b,0) > r.total_ms) return fail()
      pending = {state:'verified',times,total:r.total_ms}
      if(validTime(r.wall_ms) && r.wall_ms>=r.total_ms) pending.wall=r.wall_ms
    } else if (line === 'BONSAI_SCREEN SIGNATURE VERIFIED' && pending) {
      running = false
      emit(pending)
    } else if (line.startsWith('BONSAI_SCREEN ')) fail()
  }
}

function matches(port) {
  const info = port.getInfo()
  return info.usbVendorId === filter.usbVendorId && info.usbProductId === filter.usbProductId
}

// Only reuse a grant for this origin. A matching USB ID alone does not identify a Wedgie.
export async function grantedPort(serial) {
  try {
    const candidates = (await serial.getPorts()).filter(p=>p.connected !== false && matches(p))
    return candidates.length === 1 ? candidates[0] : null
  } catch {
    return null
  }
}

export async function monitor(serial, emit, signal, approvedPort) {
  const port = approvedPort || await serial.requestPort({filters:[filter]})
  if (signal.aborted) return
  if (!matches(port))
    throw Error('Select the Wedgie USB port.')
  await port.open({baudRate:115200})
  let reader, timer, expired, offer, chipTimer, chipId, device, state
  function stop() { reader?.cancel().catch(()=>{}) }
  try {
    if (signal.aborted) return
    reader = port.readable.getReader()
    signal.addEventListener('abort',stop)
    const id = 1 + Math.floor(Math.random()*100000)
    async function send(request) {
      const writer = port.writable.getWriter()
      try { await writer.write(new TextEncoder().encode(JSON.stringify(request)+'\n')) }
      finally { writer.releaseLock() }
    }
    function reportChip(status) {
      if(signal.aborted || state!=='ready') return
      clearTimeout(chipTimer)
      chipId=null
      device.chip=status
      emit({...device})
    }
    // Firmware checks the factory chip, with a fresh nonce. Discard the
    // certificate and signature. Presence here is a device report, not attestation.
    let nextId=id
    async function checkChip() {
      if(signal.aborted || state!=='ready' || chipId || device.chip==='Detected') return
      const nonce=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
      const current=chipId=++nextId
      emit({...device,chip:'Checking…'})
      chipTimer=setTimeout(()=>reportChip('Unavailable'),15000)
      try { await send({type:'chip',id:current,nonce}) }
      catch { if(chipId===current) reportChip('Unavailable') }
    }
    const receive = protocol(id,event => {
      state=event.state
      if(state!=='ready') {
        clearTimeout(chipTimer)
        chipId=null
      } else {
        if(event.boardId) device={...event,checkChip}
        event={...device}
      }
      clearTimeout(timer)
      if (event.state === 'busy') armTimeout(60000,'Result not received. Check Wedgie, then reconnect before retrying.')
      if (event.state==='offer') offer=event
      else emit(event)
    })
    function armTimeout(ms,reason) {
      timer = setTimeout(()=>{ expired = reason; stop() }, ms)
    }
    emit({state:'checking'})
    armTimeout(6000,'No reply. Open Ikebana Signer on Wedgie, then reconnect.')
    await send({type:'hello',id})

    const decoder = new TextDecoder()
    let buffer = ''
    while (!signal.aborted) {
      const {value,done} = await reader.read()
      if (done) break
      buffer += decoder.decode(value,{stream:true})
      const lines = buffer.split('\n')
      buffer = lines.pop()
      if (buffer.length > 4096) throw Error('Unexpected USB data. Reconnect Wedgie.')
      for (const line of lines) {
        if (line.length > 4096) throw Error('Unexpected USB data. Reconnect Wedgie.')
        if(chipId && line.startsWith('{')) {
          const reply=parse(line)
          if(reply?.id===chipId && reply.type==='chip') {
            if(reply.busy || reply.error) reportChip('Unavailable')
            else if(reply.kind==='trustm' && reply.chip==='OPTIGA Trust M') reportChip('Detected')
            else if(reply.kind==='atecc' && reply.chip==='ATECC608') reportChip('ATECC608 instead')
            else reportChip(reply.kind===null && reply.chip===null?'Not detected':'Unavailable')
            continue
          }
        }
        receive(line.trim())
        if (offer) return {...offer,port}
      }
    }
    if (!signal.aborted) throw Error(expired || 'USB disconnected. Reconnect Wedgie to try again.')
  } finally {
    clearTimeout(chipTimer)
    signal.removeEventListener('abort',stop)
    clearTimeout(timer)
    reader?.releaseLock()
    await port.close().catch(()=>{})
  }
}

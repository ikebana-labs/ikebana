import {cases,checkSlot} from './slot-demo.mjs'
import {estimatedOps,browserTime,expectedHash} from './fixture.mjs'
import {paintMark} from './brand.mjs'
import {initLab} from './lab.mjs'
import {draw,labels,seconds,barWidth} from './lcd.mjs'
import {version} from './setup.mjs'
import {grantedPort,monitor} from './serial.mjs'

const $ = id => document.getElementById(id)
const guide = $('guide')
const disconnectDialog = $('disconnectDialog')
$('about').onclick = () => {
  for(const item of guide.querySelectorAll('details')) item.open=false
  guide.showModal()
  $('guideBody').scrollTop = 0
}
const coin = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="var(--coin)" stroke="var(--text)" stroke-width="3"/><path fill="var(--text)" d="M22 8h5v5h8v4L21 30h14v5h-8v5h-5v-5h-9v-4l14-13H14v-5h8z"/></svg>'
const sample = {recipient:'tutest1demo00000wedgie0000bonsai', input:1250, amount:500, fee:1}
const recipient = sample.recipient.slice(0,16)+'<br>'+sample.recipient.slice(16)
const total = sample.amount + sample.fee
const money = n => (n/10000).toFixed(4)+' TAZ'
const change = money(sample.input-total)
const amount = money(sample.amount)
const row = (k,v) => '<div class="row"><span>'+k+'</span><code>'+v+'</code></div>'
const sum = (k,v) => '<div class="row total"><span>'+k+'</span><span>'+v+'</span></div>'
const times = (values,ms) => labels.map((label,i)=>row(label,seconds(values[i]))).join('')+sum('Total',seconds(ms))
const info = $('infoDialog')
const disclosure=(title,body)=>'<button class="more" aria-haspopup="dialog">'+title+'</button><template>'+body+'</template>'
$('summary').addEventListener('click',event=>{
  const button=event.target.closest('button.more')
  if(!button) return
  $('infoTitle').textContent=button.textContent
  $('infoBody').replaceChildren(button.nextElementSibling.content.cloneNode(true))
  info.showModal()
  $('infoBody').scrollTop=0
})
const timingDetails=disclosure('Timing details','<p>Browser times include throttling during each WebAssembly call. The total excludes loading. This is an approximate speed simulation.</p>')
const estimateRow=sum('Estimate','~25 s')
const simulationNotice = $('notice').textContent
let mode = 'demo', screen = 'start', frame, run, controller
let latest, offer, installing=false, stayInDemo=false, usbStart, usbStageStart, playingFixture=false
const lcd=$('lcd').querySelector('canvas')
const paymentScreen={input:money(sample.input),amount,recipient:sample.recipient,fee:money(sample.fee),change,debit:money(total)}
let lastFrame=''
function panel(data) {
  const key=[data.state,data.step,data.timer,data.times?.length,barWidth(data.elapsed||0,data.expected)].join(':')
  if (key===lastFrame) return
  lastFrame=key
  draw(lcd,data)
}
function layout(status, display, hint, name, body, action, alt='') {
  const home=mode==='demo' && screen==='fixture'
  $('reset').hidden=mode!=='demo'||home
  $('details').classList.toggle('home',home)
  $('details').classList.toggle('signatureDemo',mode==='demo' && playingFixture && screen!=='slot')
  $('previous').hidden=true
  $('status').parentElement.dataset.kind=status==='Attention'?'error':mode==='demo'?'demo':status==='Device test'?'live':'neutral'
  $('status').textContent = status
  lastFrame=''
  if(display) panel(typeof display==='string'?{state:display}:display)
  $('hint').textContent = hint
  if(info.open) info.close()
  if(mode==='demo')$('notice').textContent=home?'Throttled to approximate RP2040 speed. No payment is sent.':simulationNotice
  $('summary').innerHTML = '<h1 id="heading">'+name+'</h1>'+body
  $('actions').hidden = !action && !alt
  $('primary').firstElementChild.textContent = action
  $('primary').disabled = !action
  $('primary').hidden = !action
  $('back').textContent = alt
  $('back').hidden = !alt
}
// The selected view and the serial session have independent lifetimes.
function updateIndicator() {
  const connected=!!(latest || offer || installing)
  const menu=connected && mode==='usb' && !installing
  $('usbLabel').textContent=connected?'Wedgie connected':'Connect Wedgie'
  $('usbMode').disabled=installing
  $('usbMode').title=menu?'Manage USB connection':connected?'Show Wedgie':''
  if(menu) $('usbMode').setAttribute('aria-haspopup','dialog')
  else {
    $('usbMode').removeAttribute('aria-haspopup')
    if(disconnectDialog.open) disconnectDialog.close()
  }
}
function setMode(next) {
  stopTest()
  cancelAnimationFrame(frame)
  mode = next
  updateIndicator()
  const demo = next === 'demo'
  $('demo').setAttribute('aria-pressed',String(demo))
  $('usbMode').setAttribute('aria-pressed',String(!demo))
  $('examples').hidden = !demo
  $('notice').textContent = demo ? simulationNotice : 'No payment data is sent to Wedgie.'
  if (!demo) { keys({}); finishIntro() }
}
function keys(mapping) {
  for (const key of 'abxy') {
    const button = $(key)
    button.disabled = !mapping[key]
    button.title = mapping[key] || ''
    button.setAttribute('aria-label',key.toUpperCase()+(button.title ? ' · '+button.title : ''))
  }
}
function paymentDetails(step) {
  const recipientInfo=row('Recipient',recipient)
  const breakdown=row('Network fee',money(sample.fee))+row('Change returned to you',change)
  const debit=sum('Total debit',money(total))
  const value='<div class="amount">'+coin+amount+'</div>'
  if(step==='recipient') return value+recipientInfo+'<p>Check the address and amount on the display.</p>'
  if(step==='fees') return row('Input',money(sample.input))+row('To recipient',amount)+breakdown+debit
  if(step==='confirm') return value+row('Network fee',money(sample.fee))+debit+'<p>This total includes the fee.</p>'
  return '<p>Review a fictional payment on Zcash Testnet. TAZ is the test currency.</p>'+value+recipientInfo
}

let slotCase=0, slotStep=0
function showSlot() {
  const first=slotStep ? checkSlot(slotCase) : 'Pending'
  const second=slotStep===2 ? checkSlot(slotCase,true) : slotStep && first!=='All zero' ? 'Skipped' : 'Pending'
  const stopped=slotStep>0 && first!=='All zero' || slotStep===2 && second!=='All zero'
  const done=stopped || slotStep===2
  const title=stopped?'Stopped':done?'Checks passed':slotStep?'Confirm setup?':'Check slot 8'
  const action=done?'Try again':slotStep?'Simulate hold':'Check slot'
  const reason=slotStep===2?second:first
  const copy=stopped ? (reason==='Nonzero'?'Data detected. Setup stopped before writing.':'The simulated chip did not answer. Setup stopped safely.')
    : done?'Both checks passed. The simulation stops before key creation or locking.'
    : slotStep?'A real Wedgie requires a 3-second hold and checks again before permanently locking slot 8.':'Choose a sample slot. The browser simulates both checks without using a device.'
  keys({a:action,x:'Next scenario',y:'Back to demo'})
  layout('Trust M simulation',{state:'slot',title,scenario:cases[slotCase],first,second,stopped},
    'X next scenario · Y home',title,'<p>'+copy+'</p>'+row('Scenario',cases[slotCase])+row('First check',first)+row('Recheck',second),
    action,'Back to demo')
  $('previous').textContent='Next scenario'
  $('previous').hidden=false
}
function show(next) {
  if(next!=='running') stopTest()
  cancelAnimationFrame(frame)
  screen=next
  $('previous').textContent='Back'
  if(screen==='slot') return showSlot()
  const review=['recipient','fees','confirm'].indexOf(screen)
  const render=(display,hint,title,body,action,secondary='',status='Sample payment')=>
    layout(status,display,hint,title,body,action,secondary)
  const details={state:screen,...paymentScreen}
  if(screen==='fixture') {
    playingFixture=true
    keys({a:'Run test',x:'Simulate Trust M'})
    render({state:'ready',simulated:true},'A to run the test','Bonsai on Wedgie',selfTestBody('demo'),
      'Run test','','Demo')
  } else if(screen==='start') {
    playingFixture=false
    keys({a:'Review sample',y:'Back to demo'})
    render(details,'A to review · Y to go back','Sample payment',paymentDetails(screen),'Review sample','Back to demo')
  } else if(review>=0) {
    const action=['Check fee and change','Review total','Finish review'][review]
    keys({a:action,b:'Back',y:'Cancel review'})
    render(details,'A '+(review===2?'finish':'next')+' · B back · Y cancel',
      ['1 of 3 · Recipient','2 of 3 · Fee and change','3 of 3 · Review total'][review],
      paymentDetails(screen),action,'Cancel')
    $('previous').hidden=false
  } else if(screen==='reviewed') {
    keys({a:'Back to demo',y:'Exit'})
    render(details,'A to return to the demo','Review complete',
      '<p>Nothing was signed or sent.</p>'+row('To recipient',amount)+row('Network fee',money(sample.fee))+sum('Total debit',money(total)),
      'Back to demo','Run signature test')
  } else if(screen==='running') {
    keys({y:'Stop test'})
    render(null,'Y to stop','Bonsai signature test',
      '<p>Browser times include throttling to approximate RP2040 speed.</p>'+bench()+timingDetails,
      null,'Stop test','RP2040 simulation')
    busy()
  } else if(screen==='finished') {
    keys({a:'Run again',y:'Back to demo'})
    render({state:'verified',browser:true,times:run.times,total:run.total},'A to run again · Y to go back',
      'Signature verified','<p>7,812 bytes matched. Browser times include throttling to approximate RP2040 speed.</p>'+bench()+
      disclosure('Test details','<p>Signature SHA-256</p><code class="digest">'+run.hash+'</code>'+
      '<p>Browser total includes throttling and excludes loading.</p>'),
      'Run again','Back to demo','RP2040 simulation')
  } else if(screen==='error') {
    keys({a:'Try again',y:'Back to demo'})
    render(run.error?'failed':'unavailable','A to retry · Y to go back','Test stopped',
      run.error?'<p>'+run.error+' failed. No signature was accepted.</p>':
      '<p>Couldn’t run WebAssembly. Reload the page or try a browser with WebAssembly and workers enabled.</p>',
      'Try again','Back to demo','Attention')
  } else {
    const action=playingFixture?'Run test':'Review again'
    keys({a:action,y:'Back to demo'})
    render({state:'cancelled',playingFixture},'A to try again · Y to go back',
      playingFixture?'Test stopped':'Review cancelled',playingFixture?'':'<p>Nothing was sent.</p>',
      action,'Back to demo',playingFixture?'Bonsai test':'Sample payment')
  }
}

function progressRows(step,measured=[]) {
  return labels.map((label,i)=>row(label,i+1<step?(measured[i]==null?'Done':seconds(measured[i])):i+1===step?'Running':'Waiting')).join('')
}

function bench() {
  const cells=labels.map((label,i)=>{
    const active=i===run.index
    const value=run.times[i]!=null?browserTime(run.times[i]):active?'Running':'—'
    return '<tr'+(active?' aria-current="step"':'')+'><th scope="row">'+label+'</th><td>'+value+'</td></tr>'
  })
  return '<table class="bench"><thead><tr><th>Stage</th><th>Browser</th></tr></thead><tbody>'+
    cells.join('')+'</tbody><tfoot><tr><th scope="row">Total</th><td>'+(run.total==null?'—':browserTime(run.total))+
    '</td></tr></tfoot></table>'
}

function stopTest() {
  if(!run?.worker) return
  run.worker.terminate()
  run.worker=null
  clearTimeout(run.timeout)
}
function requestStage() {
  run.timeout=setTimeout(()=>show('error'),30000)
  run.worker.postMessage(run.index)
}
function busy(units=0,ms=0) {
  const timer=(Math.floor(ms/100)/10).toFixed(1)+' s'
  panel({state:'busy',browser:true,step:run.index+1,elapsed:units,expected:estimatedOps,timer,times:run.times})
  document.querySelector('.bench [aria-current] td').textContent=timer
}
function startTest() {
  stopTest()
  playingFixture=true
  run={times:[],index:0}
  try {
    const worker=new Worker(new URL('./fixture-worker.mjs',import.meta.url),{type:'module'})
    run.worker=worker
    worker.onerror=()=>{if(run.worker===worker) show('error')}
    worker.onmessage=({data})=>{
      if(run.worker!==worker) return
      if(data.units!=null && data.index===run.index) {
        busy(data.units,data.elapsed)
        return
      }
      clearTimeout(run.timeout)
      if(!data.ok || data.index!==run.index || data.index!==run.times.length ||
        !Number.isFinite(data.ms) || data.ms<0 || (data.index===3 && data.hash!==expectedHash)) {
        if(!data.unavailable) run.error=labels[run.index]
        return show('error')
      }
      run.times.push(data.ms)
      run.hash=data.hash
      if(++run.index===labels.length) {
        run.total=run.times.reduce((sum,ms)=>sum+ms,0)
        return show('finished')
      }
      requestStage()
      document.querySelector('.bench').outerHTML=bench()
    }
    requestStage()
    show('running')
  } catch { show('error') }
}
function press(key) {
  if(mode!=='demo'||$(key).disabled) return
  stayInDemo=true
  if(screen==='fixture'&&key==='x') {
    slotCase=slotStep=0
    return show('slot')
  }
  if(screen==='slot') {
    if(key==='y') return show('fixture')
    if(key==='x') { slotCase=(slotCase+1)%cases.length; slotStep=0 }
    else if(key==='a') slotStep=slotStep===0 ? 1 : slotStep===1 && checkSlot(slotCase)==='All zero' ? 2 : 0
    return show('slot')
  }
  if(key==='y') return show(['finished','cancelled','reviewed','start','error'].includes(screen)?'fixture':'cancelled')
  if(key==='b') return show({recipient:'start',fees:'recipient',confirm:'fees'}[screen])
  if(screen==='fixture'||screen==='finished'||screen==='error'||(screen==='cancelled'&&playingFixture)) return startTest()
  show({cancelled:'start',start:'recipient',recipient:'fees',fees:'confirm',confirm:'reviewed',reviewed:'fixture'}[screen])
}
for (const key of 'abxy') $(key).onclick = () => press(key)
document.addEventListener('keydown',event=>{
  if ($('toolMenu').open || $('signer').hidden || document.querySelector('dialog[open]') || mode !== 'demo' || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
  const key = event.key.toLowerCase()
  if (!/^[abxy]$/.test(key) || $(key).disabled) return
  $(key).classList.add('press')
  setTimeout(()=>$(key).classList.remove('press'),150)
  press(key)
})
let discovery=0, autoUSB=true
const pauseKey='bonsai.pauseUSB'
try { autoUSB=localStorage.getItem(pauseKey)!=='1' } catch {}
function preferUSB(enabled) {
  discovery++
  autoUSB=enabled
  try {
    if(enabled) localStorage.removeItem(pauseKey)
    else localStorage.setItem(pauseKey,'1')
  } catch {}
}
async function reconnect() {
  if(!autoUSB || !navigator.serial || controller || installing || offer || document.hidden) return
  const ticket=++discovery
  const port=await grantedPort(navigator.serial)
  if(ticket!==discovery || !port || controller || installing || offer || document.hidden) return
  // Avoid taking over an idle demo if another tab already owns the port.
  connect(port)
}
function reset() {
  setMode('demo')
  show('fixture')
}
function selectDemo() {
  if (installing) return
  stayInDemo=true
  reset()
}
const tools=$('toolMenu')
function closeTools(){
  if(!tools.open)return
  tools.open=false
  tools.querySelector('summary').focus({preventScroll:true})
}
document.addEventListener('click',event=>{
  if(!tools.contains(event.target))tools.open=false
  else if(event.target.closest('nav a,nav button'))closeTools()
},true)
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeTools()})
function openExample(next){
  if(installing||mode!=='demo')return
  selectDemo()
  if(next==='slot')press('x')
  else show('start')
  location.hash='signer'
}
$('paymentDemo').onclick=()=>openExample('start')
$('slotDemo').onclick=()=>openExample('slot')
$('demo').onclick = selectDemo
$('reset').onclick = selectDemo
$('previous').onclick=()=>press(screen==='slot'?'x':'b')
$('back').onclick=()=>{
  if(mode!=='demo') return selectDemo()
  stayInDemo=true
  if(screen==='reviewed') return startTest()
  press('y')
}
$('primary').onclick = () => {
  if (mode === 'demo') return press('a')
  if (offer) return startSetup()
  if (!controller) {
    preferUSB(true)
    connect()
  }
}
$('disconnect').onclick=()=>{
  if(!disconnectDialog.open || installing || !(latest || offer)) return
  disconnectDialog.close()
  preferUSB(false)
  controller?.abort()
  controller=null
  endSession('Disconnected. You can reconnect at any time.')
}
function endSession(message,title) {
  latest=null
  offer=null
  if(mode==='usb') hardware(message,title)
  else updateIndicator()
}
const fixture=row('Test vector','zcash-digest-regular')+row('Signature','7,812 bytes')+row('Board','RP2040 Pico')
const usb=layout
const demoCopy='<span>Ikebana brings Zcash post-quantum signing to Wedgie, a hardware wallet you can build yourself from three off-the-shelf parts. With the original device unavailable, we used two backup cards and the saved signing history to <a href="https://testnet.zecblock.com/tx/5b2ef61778b293121924443d1dd8e87c8030883a95381501cad4e1e02ffc43fc" target="_blank" rel="noreferrer">move the Testnet balance between two emulated Wedgies ↗</a>.</span>'
const usbCopy=navigator.serial
  ? 'Plug in a spare Wedgie with no funds. Choose its USB port to check the installed app.'
  : 'Open '+(window.isSecureContext?'this page':'the <a href="https://ikebana-lab.vercel.app/">secure site</a>')+' in Chrome or Edge on a computer to connect a Wedgie.'
function selfTestBody(view) {
  const demo=view==='demo'
  const requirements=row('Board','RP2040 Pico')+row('Wedgie firmware','0.3.92')+row('MicroPython','1.29.0')
  const wedgie=disclosure('What is Wedgie?',
    '<p>Wedgie is a pocket-sized hardware wallet you build from three off-the-shelf parts.</p>'+
    '<h3>Why is that important?</h3>'+
    '<p>When you build Wedgie yourself, you can inspect each part before you close the case, so you know that you will not be a victim of a <a href="https://bitcoinmagazine.com/news/ledger-tampered-wallets-berlin-dubai" target="_blank" rel="noreferrer">supply chain attack.</a></p>'+
    '<p>It is also easy to make. Buy the parts, 3D-print the case, and build it. The instructions, hardware, and software are open source.</p>'+
    '<p class="wedgieLinks"><a href="https://wedgie.dev/" target="_blank" rel="noreferrer">Visit wedgie.dev ↗</a></p>')
  return '<p class="testCopy" id="message">'+(demo?demoCopy:usbCopy)+'</p>'+wedgie+(demo?'':disclosure('Device requirements',requirements))
}
function hardware(message='',title='') {
  cancelAnimationFrame(frame)
  setMode('usb')
  const available=!!navigator.serial
  if(title) {
    usb('Attention','problem','Check your device before retrying.',title,'<p id="message"></p>',
      available?'Choose USB port':'',available?'':'Try Demo')
    $('message').textContent=message
    return
  }
  usb('USB',available?'offline':'unsupported',
    available?'Keep Wedgie locked and plugged in.':'You can still try the demo.',
    available?'Connect your Wedgie':'USB isn’t available here',
    selfTestBody('usb'),available?'Choose USB port':'',available?'':'Try Demo')
  if(message) $('message').textContent=message
}
function handleDevice(event) {
  const {state,step,times:measured,total}=event
  cancelAnimationFrame(frame)
  const active=(hint,title,body,display=event)=>usb('Device test',display,hint,title,body,'')
  if(state==='checking') {
    usb('USB','checking','Keep Wedgie plugged in.','Checking Wedgie','<p>Checking the app and firmware.</p>','')
  } else if(state==='ready') {
    const canCheck=['Not checked','Unavailable','Not detected'].includes(event.chip)
    const chip='<div class="row chip"><span>OPTIGA Trust M</span><code>'+event.chip+'</code>'+
      (canCheck?'<button id="checkChip">'+(event.chip==='Not checked'?'Check chip':'Try again')+'</button>':'')+'</div>'
    active('The public test takes about 25 seconds.','Ready for the public test',
      '<p>Press A on Wedgie to run the signature test.</p>'+row('Wedgie ID',event.boardId)+chip+
      disclosure('Device details',row('Firmware','0.3.92')+row('Ikebana Signer',version)+fixture+
      '<p>The chip check reports presence only. It doesn’t verify the certificate.</p>'))
    if(canCheck) $('checkChip').onclick=event.checkChip
  } else if(state==='busy') {
    active('Keep Wedgie plugged in.','Testing on Wedgie',
      '<p>Wedgie reports each stage. Progress is estimated.</p>'+progressRows(step,measured)+estimateRow,null)
    function animate() {
      const now=performance.now()
      panel({...event,elapsed:now-usbStart,timer:(Math.floor((now-usbStageStart)/100)/10).toFixed(1)+' s'})
      frame=requestAnimationFrame(animate)
    }
    animate()
  } else if(state==='verified') {
    active('On Wedgie, press A to repeat or Y to go home.','Public test passed',
      '<p>Wedgie matched the reference signature. Times exclude screen updates.</p>'+times(measured,total))
  } else if(state==='key') {
    const title=event.unavailable?'Key test unavailable':'Trust M demo key'
    usb(event.unavailable?'Attention':'Demo key',event.unavailable?'keyError':'key','Testnet only · No payments',
      title,event.unavailable?'<p>Wedgie couldn’t complete the key test. Check the device screen before retrying.</p>':
      '<p>Check Wedgie for the demo key result. This page only shows public test results.</p>','')
  } else {
    const failures={
      failed:['Public test failed','Wedgie rejected the test result. Check its screen before retrying.'],
      unavailable:['Test unavailable','Wedgie couldn’t complete the test. Check the device screen before retrying.'],
      incomplete:['Result not received','Check the result on Wedgie. Reconnect before starting another test.']
    }
    const [title,detail]=failures[event.reason]
    usb('Attention',event.reason,'No verified result for this run.',title,'<p>'+detail+'</p>','')
  }
}
const appNames=new Map([
  ['m1bench','Bonsai Bench'],['ikdrill','Ikebana Drill'],['pqsafe','PQ Safe Signer'],['safe','Safe Signer'],['slhdsasafe','SLH-DSA Safe'],
  ['starproof','StarProof'],['welcome','Welcome'],['clearsign','Clear Signing']
])
function showOffer(info) {
  if(info.action==='replace') {
    const name=appNames.get(info.previousApp)??info.previousApp
    usb('Setup','replace','Use a spare Wedgie with no funds.','Replace current app?',
      row('Wedgie',info.uid.slice(-6).toUpperCase())+
      row('Current app','<span id="currentApp"></span><small id="previousVersion"></small>')+
      row('New app','Ikebana Signer<small>'+version+'</small>')+
      '<p>To use the current app again, reinstall it. This installer leaves its files and saves in place.</p>'+
      '<label><input type="checkbox" id="replaceApp"><span>Replace <strong id="replaceName"></strong> with Ikebana Signer.</span></label>'+
      '<label><input type="checkbox" id="spare">I trust this unsigned build with full control of my spare Wedgie. It holds no real funds.</label>',
      'Continue to Wedgie','Cancel')
    $('currentApp').textContent=name
    $('previousVersion').textContent=info.previous||''
    $('replaceName').textContent=name
    $('notice').textContent='Confirm on Wedgie to install. Firmware stays the same.'
    $('primary').disabled=true
    $('replaceApp').onchange=$('spare').onchange=()=>{
      $('primary').disabled=!$('replaceApp').checked || !$('spare').checked
    }
    return
  }
  const update=info.action==='update'
  const action=(update?'Update':'Install')+' Ikebana Signer'
  usb('Setup',update?'update':'install',
    'Use a spare Wedgie with no funds.',action+'?',
    row('Wedgie',info.uid.slice(-6).toUpperCase())+row('Installed',info.previous||'No app')+row('New version',version)+
    '<p>This unsigned app needs temporary <strong>full control</strong> of Wedgie to install. Only the app and its listing will change. Firmware stays the same.</p>'+
    '<label><input type="checkbox" id="spare">I trust this build and this is a spare Wedgie with no real funds.</label>','Continue to Wedgie','Back to demo')
  $('notice').textContent='Review the device and version. Installation requires physical approval.'
  $('primary').disabled=true
  $('spare').onchange=()=>{$('primary').disabled=!$('spare').checked}
}
async function startSetup() {
  if(installing || !offer || !$('spare')?.checked) return
  const target={...offer}
  if(target.action==='replace') {
    if(!$('replaceApp')?.checked) return
    target.confirmedApp=target.previousApp
  }
  offer=null
  installing=true
  updateIndicator()
  $('demo').disabled=true
  $('notice').textContent='Keep the cable connected and leave this tab open.'
  function status(title,detail) {
    usb('Setup','setup',title==='Confirm on Wedgie'?'Use the buttons on your Wedgie.':'Keep Wedgie connected.',
      title,'<p id="instruction"></p>'+row('Target',version)+row('Device',target.uid.slice(-6).toUpperCase()),'')
    $('instruction').textContent=detail
  }
  try {
    status('Preparing installation','Loading the Ikebana Signer package.')
    const {install}=await import('./install.mjs')
    await install(target,status)
    $('notice').textContent='No payment data is sent to Wedgie.'
    await connect(target.port,true)
  } catch(err) {
    const message=err instanceof DOMException ? 'Unplug and reconnect Wedgie to check the installation.' : err.message
    hardware(message, message.startsWith('Files verified')?'Reconnect Wedgie':
      message.includes('declined')?'Installation cancelled':'Setup interrupted')
  } finally {
    installing=false
    updateIndicator()
    $('demo').disabled=false
  }
}
async function connect(approvedPort,afterInstall=false) {
  if(controller || !navigator.serial) return
  const session=new AbortController()
  controller=session
  if (!approvedPort) usb('USB','select','Choose Wedgie in your browser.','Select a USB port','<p>Choose the port named wedgie, then select Connect.</p>','')
  try {
    const result=await monitor(navigator.serial,event=>{
      if(session!==controller) return
      if(event.state==='ready') {
        installing=false
        afterInstall=false
        $('demo').disabled=false
      }
      if(event.state!=='checking') {
        if(!stayInDemo && mode==='demo') setMode('usb')
        latest=event
        if(event.state==='busy') {
          usbStageStart=performance.now()
          if(!event.step) usbStart=usbStageStart
        }
        updateIndicator()
      }
      if(mode==='usb') handleDevice(event)
    },session.signal,approvedPort)
    if (session===controller && result?.state==='offer') {
      controller=null
      offer=result
      if(!stayInDemo && mode==='demo') setMode('usb')
      updateIndicator()
      if(mode==='usb') showOffer(result)
    }
  } catch(error) {
    if(controller!==session) return
    controller=null
    if(afterInstall) return endSession('Files verified. Reconnect to check that Ikebana Signer started.','Reconnect Wedgie')
    if(error.name==='NotFoundError') return endSession('No port selected.')
    const unavailable=error instanceof DOMException
    if(!unavailable && !stayInDemo && mode==='demo') setMode('usb')
    const message=unavailable?'Another tab or app may be using Wedgie. Close that connection, check the cable and try again.':error.message
    const title=unavailable?'USB port unavailable':message.startsWith('Result not received')?'Result not received':
      message.includes('locked RP2040')||message.includes('updated here')?'Can’t use this Wedgie':'Check the USB connection'
    endSession(message.replace(/^Result not received\. /,''),title)
  }
}
$('usbMode').onclick=()=>{
  if(installing) return
  if(mode==='usb' && (latest || offer)) return disconnectDialog.showModal()
  stayInDemo=false
  if(latest || offer || controller) {
    setMode('usb')
    if(offer) return showOffer(offer)
    return handleDevice(latest || {state:'checking'})
  }
  preferUSB(true)
  hardware()
  reconnect()
}
navigator.serial?.addEventListener('connect',reconnect)
navigator.serial?.addEventListener('disconnect',event=>{
  if(offer?.port===event.target) endSession('Reconnect to check the device again.','Wedgie disconnected')
})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden) reconnect()
})
window.addEventListener('beforeunload',e=>{if(installing){e.preventDefault();e.returnValue=true}})
window.addEventListener('pagehide',()=>{
  stopTest()
  discovery++
  controller?.abort()
  controller=null
  offer=latest=null
})
window.addEventListener('pageshow',e=>{if(e.persisted){reset(); reconnect()}})
// Rotate the complete case around a fixed hit area. Extruded sides are behind
// the LCD so keyboard focus and virtual button hit-testing follow the face.
const area=document.querySelector('.caseArea')
const device=area.querySelector('.device')
function fallback() {
area.classList.add('fallback')
if(!splash.hidden){
  const ctx=area.querySelector('.boot canvas').getContext('2d')
  const start=performance.now()
  ctx.scale(2,2)
  function grow(now) {
    if(splash.hidden) return
    ctx.clearRect(0,0,480,190)
    paintMark(ctx,now-start)
    if(now-start<1010) requestAnimationFrame(grow)
  }
  grow(start)
}
for(let i=1;i<=14;i++) {
  const rim=document.createElement('div')
  rim.className='rim'
  rim.style.transform='translateZ(-'+(i*.72)+'cqw)'
  rim.setAttribute('aria-hidden','true')
  device.appendChild(rim)
}
const motion=matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)')
const restX=12,restY=-3
let tx=restX,ty=restY,rx=tx,ry=ty,tilting=0
function tilt() {
  rx+=(tx-rx)*.13
  ry+=(ty-ry)*.13
  const settled=Math.abs(rx-tx)+Math.abs(ry-ty)<.04
  if(settled){rx=tx;ry=ty}
  device.style.setProperty('--rx',rx+'deg')
  device.style.setProperty('--ry',ry+'deg')
  device.style.setProperty('--light',(145+ry*3)+'deg')
  tilting=settled?0:requestAnimationFrame(tilt)
}
function aim(x=0,y=0) {
  tx=restX+x
  ty=restY+y
  if(!tilting) tilting=requestAnimationFrame(tilt)
}
tilt()
area.addEventListener('pointermove',e=>{
  if(!motion.matches || e.pointerType!=='mouse') return
  const r=area.getBoundingClientRect()
  aim((.5-(e.clientY-r.top)/r.height)*14,((e.clientX-r.left)/r.width-.5)*14)
})
for(const type of ['pointerleave','pointercancel']) area.addEventListener(type,()=>aim())
window.addEventListener('blur',()=>aim())
motion.addEventListener('change',()=>aim())
}
// Show the rest of the page immediately. Only the display area has an intro.
const splash=$('intro')
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let revealModel
function finishIntro(animate=false) {
  if(splash.hidden) return
  splash.hidden=true
  if(revealModel) revealModel(animate)
  else if(animate) area.classList.add('turning')
  area.classList.remove('opening')
}
splash.addEventListener('animationend',event=>{
  if(event.animationName==='rearFallback') finishIntro(!reduce.matches)
})
area.addEventListener('animationend',event=>{
  if(event.animationName==='caseTurn') area.classList.remove('turning')
})
$('skip').onclick=()=>finishIntro()
window.addEventListener('keydown',e=>{
  if(e.key==='Escape' || /^[abxy]$/i.test(e.key)) finishIntro()
})
if(reduce.matches) finishIntro()
else setTimeout(()=>finishIntro(),3000)
import('./model.mjs').then(({mount})=>{
  revealModel=mount(area,device,paintMark)
  if(!revealModel) fallback()
  else if(!splash.hidden) setTimeout(()=>finishIntro(!reduce.matches),1130)
}).catch(()=>{area.classList.remove('modeled');fallback()})

reset()
reconnect()

initLab(()=>installing)

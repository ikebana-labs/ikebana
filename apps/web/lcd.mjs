import {browserTime} from './fixture.mjs'
import {brand,lcd,palette,spans} from './mark.mjs'
// 240×240 layout from bonsai_view.py and Wedgie's firmware/ui.py.
// See fonts/wedgie-LICENSE.txt and fonts/petme.mjs.
import {font} from './fonts/petme.mjs'
const {white,ink,muted,grey,red}=lcd
const {pine}=brand
export const labels=['Key setup','Sign','Verify','Hash check']
const stages=['Key setup','Signing','Verifying','Hash check']
export const seconds = n => (n/1000).toFixed(3)+' s'
export const estimateMs=25000
export function barWidth(elapsed,expected=estimateMs) {
  const fraction=Math.min(143/144,Math.max(0,elapsed)/expected)
  return Math.floor(204*Math.floor(144*fraction)/144)
}

// Web-only connection states use the same geometry as firmware ui.page.
// They carry no approval controls. Only Wedgie can authorize installation.
const notices={
  key:['Demo key','Check your Wedgie','Testnet only'],
  keyError:['Key test','Test unavailable','Check your Wedgie'],
  problem:['USB','Check the browser','for details'],
  offline:['USB','Not connected','Choose a USB port'],
  unsupported:['USB','Unavailable','Try Demo without USB'],
  select:['Select Wedgie','Choose the USB port','in your browser'],
  checking:['Checking','Reading device status','Keep USB connected'],
  incomplete:['Incomplete','No verified result','Check your Wedgie'],
  install:['Install','Ikebana','Review setup in browser'],
  replace:['Replace app','Ikebana','Review setup in browser'],
  update:['Update','Ikebana','Review setup in browser'],
  setup:['Setup','Ikebana','Follow prompts on Wedgie']
}

export function draw(canvas,data) {
  const {state,step=0,elapsed=0,expected=estimateMs,times,total}=data
  const ctx=canvas.getContext('2d')
  const words=[]
  function fill(x,y,w,h,c) {
    ctx.fillStyle=c
    ctx.fillRect(x,y,w,h)
  }
  function box(x,y,w,h,c) {
    fill(x,y,w,h,c)
    fill(x+1,y+1,w-2,h-2,white)
  }
  function text(s,x,y,c=ink,scale=1) {
    words.push(s)
    for (const ch of s) {
      const offset=(ch.charCodeAt(0)-32)*8
      for (let col=0;col<8;col++) {
        const bits=font[offset+col]
        for (let row=0;row<8;row++) {
          if (bits & (1<<row)) fill(x+col*scale,y+row*scale,scale,scale,c)
        }
      }
      x+=8*scale
    }
  }
  function check(x,y) {
    for(let i=0;i<5;i++) fill(x+i,y+5+i,3,3,pine)
    for(let i=0;i<11;i++) fill(x+4+i,y+9-i,3,3,pine)
  }
  function center(s,y,c=ink,scale=1) {
    text(s,120-4*scale*s.length,y,c,scale)
  }
  function buttons(first,y,second='home') {
    // ui.say("{g} ...   {r} ...") counts each color square as one glyph.
    let x=120-4*(first.length+second.length+7)
    for(const [label,color] of [[first,pine],[second,red]]) {
      fill(x,y-1,8,8,ink)
      fill(x+1,y,6,6,color)
      text(' '+label,x+8,y,muted)
      x+=8*(label.length+5)
    }
  }
  function bonsai() {
    for(let i=0;i<spans.length;i+=4)fill(192+spans[i],43+spans[i+1],spans[i+2],1,'#'+palette[spans[i+3]])
  }
  function valueRow(label,value,y) {
    text(label,16,y,muted)
    text(value,224-8*value.length,y)
  }
  fill(0,0,240,240,white)
  ;[pine,brand.stripe,brand.poppy].forEach((c,i)=>fill(0,10+9*i,240,5,c))
  if (state==='ready') {
    text('Ikebana',16,44,ink,2)
    text('SIGNER / ZCASH',16,68,muted)
    bonsai()
    box(16,100,208,68,grey)
    text(data.simulated?'Public test vector':'A   Bonsai test',28,114)
    text('7812 bytes / ZcashT',28,136,muted)
    text(data.simulated?'X: Simulate Trust M':'X: Slot 8 / Down: one-time',16,182,pine)
    text('Test keys. Never fund.',16,199,muted)

  } else if (state==='slot') {
    center('TRUST M / SIMULATION',46,muted)
    center(data.title,67,data.stopped?red:ink,2)
    center('Slot 8 / '+data.scenario,99,muted)
    valueRow('First',data.first,123)
    valueRow('Recheck',data.second,146)
    center('No keys or writes',183,pine)
    buttons('next',220,'home')
  } else if (Object.hasOwn(notices,state)) {
    const [title,line,hint]=notices[state]
    center(title,72,ink,2)
    center(line,108,state==='incomplete'?red:ink)
    center(hint,122,muted)
  } else if (state==='start') {
    text('Payment',16,42,ink,2)
    text('DEMO / TESTNET',16,72,muted)
    bonsai()
    box(16,100,208,68,grey)
    center(data.amount,114,pine,2)
    center('Ready for review',144,muted)
    center('No funds will move',186,muted)
    buttons('review',220,'cancel')
  } else if (state==='recipient' || state==='fees' || state==='confirm') {
    const [number,title]={recipient:[1,'Recipient'],fees:[2,'Fee & change'],confirm:[3,'Review total']}[state]
    text(title,16,42,ink,2)
    text(number+'/3  DEMO / TESTNET',16,69,muted)
    if (state==='recipient') {
      box(16,88,208,58,grey)
      center(data.recipient.slice(0,16),101)
      center(data.recipient.slice(16),123)
      center(data.amount,165,pine,2)
    } else if (state==='fees') {
      valueRow('Input',data.input,90)
      valueRow('Send',data.amount,111)
      valueRow('Fee',data.fee,132)
      valueRow('Back to you',data.change,153)
      fill(16,172,208,1,grey)
      valueRow('Total debit',data.debit,184)
    } else {
      center(data.amount,96,pine,2)
      valueRow('Fee',data.fee,130)
      valueRow('Total debit',data.debit,151)
      center('Simulation only',181,muted)
    }
    buttons(state==='confirm'?'finish':'next',220,'cancel')
  } else if (state==='reviewed') {
    center('Review',52,ink,2)
    center('complete',76,ink,2)
    center('DEMO / TESTNET',105,muted)
    center(data.debit,129,pine,2)
    center('Nothing was signed',166)
    center('or sent.',180)
    buttons('done',220,'home')
  } else if (state==='cancelled') {
    center('Cancelled',72,ink,2)
    center(data.playingFixture?'Test stopped':'No payment sent',108,muted)
    fill(72,219,8,8,ink)
    fill(73,220,6,6,pine)
    text(data.playingFixture?' Run test':' Review again',80,220,muted)
  } else if (state==='busy' || state==='verified') {
    // One checklist for playback and USB. A completed estimate never implies success.
    const verified=state==='verified'
    if (verified) check(16,44)
    text(verified?'Verified':'Ikebana',verified?40:16,42,ink,2)
    const caption=data.browser?'RP2040 SIM / THROTTLED':'ESTIMATE / ~'+Math.round(expected/1000)+' SECONDS'
    text(verified?'7812 bytes / matched':caption,16,64,muted)
    if (step || verified) {
      labels.forEach((label,i)=>{
        const y=83+i*20
        if(verified || i<step-1) check(16,y-2)
        else box(18,y-1,10,10,i===step-1 ? pine : grey)
        const active=!verified && i===step-1 && (data.browser || data.timer)
        text(label,40,y,active?pine:verified || i<step?ink:muted)
        if(verified || (i<step && times?.[i]!=null)) {
          const value=data.browser?browserTime(times[i]):seconds(times[i])
          text(value,224-8*value.length,y,active?pine:ink)
        } else if(active) {
          const value=data.timer || '...'
          text(value,224-8*value.length,y,pine)
        }
      })
    }
    if (verified) {
      text(data.browser?'SIM TOTAL':'TOTAL',16,179,muted)
      const value=data.browser?browserTime(total):seconds(total)
      const size=value.length>9?1:2
      text(value,224-8*size*value.length,size===1?179:175,pine,size)
      buttons('again',214)
    } else {
      box(16,174,208,18,grey)
      fill(18,176,barWidth(elapsed,expected),14,pine)
      if(step) center(step+'/4 '+stages[step-1],214,muted)
    }
  } else if (state==='failed' || state==='unavailable') {
    const unavailable=state==='unavailable'
    const lines=unavailable ? ['Test','unavailable'] : ['Check failed']
    lines.forEach((s,i)=>text(s,120-8*s.length,72+i*24,ink,2))
    const y=84+lines.length*24
    text('No signature accepted',36,y,red)
    const reason=unavailable ? 'Try again when ready' : 'Public test failed'
    text(reason,120-4*reason.length,y+14,muted)
    buttons('retry',222)
  } else throw Error('Unknown LCD state')
  canvas.setAttribute('aria-label',words.join(' · '))
}

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {draw} from '../apps/web/lcd.mjs'

import {brand,lcd} from '../apps/web/mark.mjs'

const sample={
  input:'0.1250 TAZ', amount:'0.0500 TAZ', fee:'0.0001 TAZ', change:'0.0749 TAZ', debit:'0.0501 TAZ',
  recipient:'tutest1demo00000wedgie0000bonsai'
}
const stripes=[brand.pine,brand.stripe,brand.poppy]
function render(state,extra={}) {
  let label
  const pixels=[]
  const context={fillRect(x,y,w,h) {
    assert.ok([x,y,w,h].every(Number.isInteger),state)
    assert.ok(x>=0 && y>=0 && x+w<=240 && y+h<=240,state)
    pixels.push([x,y,w,h,this.fillStyle])
  }}
  draw({getContext:()=>context,setAttribute:(k,v)=>{if(k==='aria-label')label=v}},
    {state,...sample,...extra})
  assert.deepEqual(pixels[0],[0,0,240,240,lcd.white])
  stripes.forEach((c,i)=>assert.deepEqual(pixels[i+1],[0,10+9*i,240,5,c]))
  assert.ok(pixels.slice(4).every(([x,y])=>y>=(state==="start" || (state==="ready" && x>=164) ? 38 : 42)),state)
  assert.match(label,/^[ -~·]+$/)
  if(state==='ready'){
    const shortcut=pixels.filter(([,y])=>y>=182 && y<190)
    assert.deepEqual([...new Set(shortcut.map(pixel=>pixel[4]))],[stripes[0]])
    const heading=pixels.slice(4).filter(([,y])=>y<90)
    const bounds=rects=>[Math.min(...rects.map(([,y])=>y)),Math.max(...rects.map(([,y,,h])=>y+h-1))]
    assert.deepEqual(bounds(heading.filter(([x])=>x>=164)),bounds(heading.filter(([x])=>x<164)))
  }
  return label
}

test('Payment preview uses the Wedgie screen and shows the entire example address and amounts',()=>{
  for(const state of ['start','recipient','fees','confirm']) {
    const label=render(state)
    assert.ok(label.includes('DEMO / TESTNET') && label.includes(sample.amount))
    if(state==='recipient') assert.ok(label.replaceAll(' · ','').includes(sample.recipient))
    if(state==='fees') {
      assert.ok(label.includes('Input · '+sample.input))
      assert.ok(label.includes('Back to you · '+sample.change))
      assert.ok(label.indexOf('Input') < label.indexOf('Send'))
    }
    if(state==='fees'||state==='confirm') assert.ok(label.includes(sample.fee)&&label.includes(sample.debit))
  }
  assert.match(render('cancelled'),/No payment sent/)
  assert.match(render('cancelled',{playingFixture:true}),/Test stopped/)
})

test('USB and installer pages use the firmware palette and stay inside the LCD',()=>{
  for(const state of ['offline','unsupported','select','checking','incomplete','install','update','setup'])
    render(state)
})

test('Review ends without claiming a signature and the progress estimate is 25 seconds',()=>{
  const result=render('reviewed')
  assert.ok(result.includes(sample.debit))
  assert.match(result,/Nothing was signed/)
  assert.doesNotMatch(result,/Verified|matched|7812/)
  assert.match(render('busy',{step:4,elapsed:24999}),/~25 SECONDS.*Hash check/)
  for(const state of ['key','keyError','problem']) render(state)
})

test('verified keeps the checklist in place and puts total in the bar footprint',()=>{
  const display=data=>{
    const pixels=new Array(240*240).fill('')
    const ctx={fillRect(x,y,w,h){
      for(let row=y;row<y+h;row++) pixels.fill(this.fillStyle,row*240+x,row*240+x+w)
    }}
    draw({setAttribute(){},getContext:()=>ctx},data)
    return (x,y,w,h)=>Array.from({length:h},(_,i)=>pixels.slice((y+i)*240+x,(y+i)*240+x+w)).flat()
  }
  const step=display({state:'busy',step:1,browser:true,timer:'4.5 s',elapsed:4500})
  for(const area of [[16,81,16,13],[40,83,80,8],[144,83,80,8],[18,176,30,14]]){
    assert.deepEqual([...new Set(step(...area).filter(c=>c!==lcd.white))],[brand.pine])
  }
  const running=display({state:'busy',step:4,elapsed:24800})
  const done=display({state:'verified',times:[13428,11181,47,9],total:24692})
  for(let i=0;i<4;i++){
    const y=83+20*i
    assert.deepEqual(done(40,y,80,8),running(40,y,80,8))
    assert.deepEqual(done(16,y-2,16,13),running(16,81,16,13))
    assert.ok(done(16,y-2,16,13).includes(brand.pine))
    assert.ok(done(144,y,80,8).includes(lcd.ink))
  }
  assert.ok(running(16,174,208,18).includes(lcd.grey))
  assert.ok(!done(16,174,208,18).includes(lcd.grey))
  assert.ok(done(16,174,40,18).includes(lcd.muted))
  assert.ok(done(80,174,144,18).includes(brand.pine))
})

test('USB stage time stays on the active row, with no timer in the footer',()=>{
  const at=render('busy',{step:2,elapsed:14629,timer:'1.2 s',times:[13429]})
  assert.match(at,/Key setup · 13\.429 s · Sign · 1\.2 s · Verify · Hash check · 2\/4 Signing$/)
})

test('browser LCD labels throttling and shows the active stage timer',()=>{
  const at=render('busy',{browser:true,step:2,elapsed:14000,timer:'1.2 s',times:[17.3]})
  assert.match(at,/Key setup · 17\.3 ms · Sign · 1\.2 s · Verify · Hash check · 2\/4 Signing$/)
  assert.match(at,/RP2040 SIM \/ THROTTLED/)
  assert.doesNotMatch(at,/13\.428|11\.181|Verified|TOTAL/)
  assert.doesNotMatch(render('busy',{step:2,elapsed:15000}),/\d+\.\d+ s/)
  const result=render('verified',{browser:true,times:[17.3,14.1,.2,0],total:31.6})
  assert.match(result,/Hash check · <0\.1 ms · SIM TOTAL · 31\.6 ms/)
})

test('home and result screens keep the app open',()=>{
  const ready=render('ready')
  assert.match(ready,/A +Bonsai test · 7812 bytes \/ ZcashT/)
  assert.match(ready,/X: Slot 8 \/ Down: one-time · Test keys\. Never fund\.$/)
  for(const state of ['verified','failed','unavailable']){
    const lcd=render(state,{times:[1,2,3,4],total:10})
    assert.match(lcd,/home$/)
    assert.doesNotMatch(lcd,/exit/)
  }
})

test('Trust M demo keeps both slot checks visible and identifies the simulation',async()=>{
  const {cases,checkSlot}=await import('../apps/web/slot-demo.mjs')
  assert.match(render('ready',{simulated:true}),/Simulate Trust M/)
  assert.deepEqual(cases.map((_,i)=>[checkSlot(i),checkSlot(i,true)]),[
    ['All zero','All zero'],['Nonzero','Nonzero'],['All zero','Nonzero'],['Check failed','Check failed']])
  assert.equal(checkSlot(99),'Check failed')
  for(const [i,scenario] of cases.entries()){
    const first=checkSlot(i)
    const second=first==='All zero'?checkSlot(i,true):'Skipped'
    const title=i===0?'Checks passed':'Stopped'
    const label=render('slot',{scenario,first,second,title,stopped:i!==0})
    for(const word of ['SIMULATION',title,scenario,first,second,'No keys or writes']) assert.ok(label.includes(word))
  }
})

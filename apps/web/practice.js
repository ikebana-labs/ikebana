const $ = id => document.getElementById(id)
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
let phase = 'ready', index = 0, depth = 0, cursor = 0, start, split, elapsed = 0
const active = () => phase === 'typing'
const duration = ms => Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')
function tick() {
  if (active() || phase === 'cancel') elapsed = performance.now()-start
  $('timer').textContent = duration(elapsed)
}
function render(note='') {
  tick()
  const running = active(), paused = phase === 'cancel'
  const [word, needed] = prompts[index] || ['',0]
  $('count').textContent = running ? 'Card '+(1+Math.floor(index/33))+' / 2 · Word '+(1+index%33)+' / 33' : index+' / 66 words'
  document.querySelector('progress').value = index
  $('prompt').textContent = running ? 'Copy '+word : {ready:'Two sample cards',cancel:'Cancel practice?',done:'Practice complete',stopped:'Practice stopped'}[phase]
  $('guess').textContent = running ? (depth>=needed ? word : word.slice(0,depth)+'_') : ''
  $('enter').textContent = running ? 'Confirm' : paused ? 'Resume' : phase==='ready' ? 'Start' : 'Retry'
  $('cancel').disabled = !running && !paused
  $('undo').disabled = !running
  for (const [i,button] of Array.from($('grid').children).entries()) {
    button.disabled = !running
    button.classList.toggle('selected',running && cursor===i)
  }
  $('note').textContent = note || (running ? (depth>=needed ? 'Enter to confirm' : 'Type the sample word') :
    paused ? 'Esc to stop · Enter to resume' : phase==='done' ?
    'Card 1 '+duration(split)+' · Card 2 '+duration(elapsed-split) : 'Press Enter to start')
}
function input(key) {
  if (key==='Escape') {
    if (phase==='cancel') { tick(); phase='stopped'; depth=0 }
    else if (active()) phase='cancel'
  } else if (key==='Enter') {
    if (phase==='cancel') phase='typing'
    else if (!active()) {
      phase='typing'
      start=performance.now()
      index=depth=cursor=0
    } else {
      if (depth<prompts[index][1]) return render('Keep typing')
      index++
      depth=cursor=0
      tick()
      if (index===33) split=elapsed
      if (index===66) phase='done'
    }
  } else if (!active()) return
  else if (key==='Backspace') depth=Math.max(0,depth-1)
  else if (key.startsWith('Arrow')) {
    const col=cursor%7, row=Math.floor(cursor/7)
    const width=row===3?5:7, height=col>=5?3:4
    cursor = key==='ArrowLeft'||key==='ArrowRight' ?
      row*7+(col+width+(key==='ArrowLeft'?-1:1))%width :
      col+7*((row+height+(key==='ArrowUp'?-1:1))%height)
  } else {
    if (key!==' ') cursor=letters.indexOf(key.toUpperCase())
    if (letters[cursor].toLowerCase()!==prompts[index][0][depth]) return render('Check the next letter')
    depth++
  }
  render()
}
function bind(button,key) {
  button.onclick=()=>{button.blur();input(key)}
}
for (const letter of letters) {
  const button=document.createElement('button')
  button.textContent=letter
  bind(button,letter)
  $('grid').append(button)
}
bind($('enter'),'Enter')
bind($('cancel'),'Escape')
bind($('undo'),'Backspace')
document.addEventListener('keydown',e=>{
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
  if (!/^(?:[a-zA-Z]|Enter|Escape|Backspace| |Arrow(?:Left|Right|Up|Down))$/.test(e.key)) return
  if (e.target.tagName==='BUTTON' && ['Enter',' '].includes(e.key)) return
  e.preventDefault()
  if (!e.repeat || e.key.startsWith('Arrow')) input(e.key)
})
setInterval(tick,250)
render()

import {expectedHash} from '../../apps/web/fixture.mjs'
export const fields=['key_ms','sign_ms','verify_ms','hash_ms','total_ms','wall_ms','ui_ms','arena_used_bytes','heap_min','stack_max']
export function stats(rows,key) {
  const values=rows.map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b)
  const n=values.length
  if(!n)return null
  return {median:(values[(n-1)>>1]+values[n>>1])/2,p90:values[Math.ceil(n*.9)-1]}
}
export function batchReader(emit){
  let rows=null,stage=0
  function send(status){
    emit({state:'batch',status,rows:rows?.slice()||[],stage})
    if(status!=='running'){rows=null;stage=0}
  }
  function receive(line){
    if(line==='M1_READY'){rows=null;send('armed');return}
    if(line==='M1_BEGIN '+expectedHash&&!rows){rows=[];stage=0;send('running');return}
    if(!rows)return send('failed')
    if(line==='M1_STAGE '+stage&&stage<4&&rows.length<30){stage++;return send('running')}
    if(stage===4&&line.startsWith('M1_ROW ')){
      let r
      try{r=JSON.parse(line.slice(7))}catch{return send('failed')}
      const keys=[...fields,'run','samples','polls','heap_before','heap_after_gc','cpu_hz','sig_bytes']
      if(!r||r.ok!==true||r.run!==rows.length+1||r.cpu_hz!==125000000||r.sig_bytes!==7812||
         !keys.every(k=>Number.isSafeInteger(r[k])&&r[k]>0&&r[k]<=125000000)||
         r.stack_max>=7936||r.heap_min>r.heap_before||r.samples!==r.polls+6||r.arena_used_bytes>29696||
         r.wall_ms>600000||r.total_ms+r.ui_ms>r.wall_ms||r.wall_ms-r.total_ms-r.ui_ms>1||
         r.key_ms+r.sign_ms+r.verify_ms+r.hash_ms>r.total_ms)return send('failed')
      rows.push(Object.fromEntries(keys.map(k=>[k,r[k]])))
      stage=0
      return send('running')
    }
    if(line==='M1_DONE 30'&&rows.length===30&&!stage)return send('verified')
    if(rows.length&&!stage&&line==='M1_STOPPED '+rows.length)return send('stopped')
    send('failed')
  }
  receive.reset=()=>{if(rows)send('interrupted')}
  return receive
}

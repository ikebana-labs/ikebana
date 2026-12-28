import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {review,exampleAddress} from '../apps/web/review.mjs'
import {vectors} from '../apps/web/examples.mjs'
import {batchReader,stats} from '../benchmark/web/measurements.mjs'
import {recorded} from '../benchmark/web/measured.mjs'
import {protocol} from '../apps/web/serial.mjs'
import {version} from '../apps/web/setup.mjs'
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
test('Browser review reproduces the independent v7 and PCZT fixtures',()=>{
  const pczt=read('review/pczt-vectors.txt').trim().split('\n')
  for(const [i,v] of vectors.entries()){
    assert.equal(v.request,pczt[i])
    const r=review(v,pczt[i])
    assert.equal(r.digest,v.digest)
    assert.equal(r.txid,Buffer.from(v.txidWire,'hex').reverse().toString('hex'))
    assert.equal(r.prefix,v.prefix)
    assert.equal(r.change,90000-v.amount)
    assert.equal(r.fee,10000)
    assert.equal(r.expiry,4800020)
    assert.throws(()=>review(v,pczt[i].slice(2)))
    assert.throws(()=>review(v,'00'+pczt[i].slice(2)))
    assert.throws(()=>review({...v,amount:v.amount-100},pczt[i]))
  }
})
test('Builder rejects invalid addresses, mixed receivers without consent, invalid heights, dust and oversize',()=>{
  const address='tutest1y5hkfrcph5e9dxv32w9w7la3dp4xq4fykxeefdhlrum05sgul2dte28cyzf8zfs7yj4kh7ju7af63eryf48u57ppdlkq38rxcvnf2kpnf6xyau9pt8rw8jlvl3sd8sgx8zt4e9ffwlmmum55vk0c9kk3qy0htura'
  for(const input of [{address},{address:exampleAddress.slice(0,-2)},{address:'u1mainnet'},{tip:4725999},{tip:499999999},{amount:0},{amount:56},{amount:89999},{amount:90001},{value:2**32+100000},{amount:1.01}])assert.throws(()=>review(input))
  assert.equal(review({address,transparent:true}).address,address)
  for(const r of ['','00'.repeat(385),'xyz','0'])assert.throws(()=>review({},r))
})
test('USB replay matches physical summary and limits the exported columns',()=>{
  const lines=read('benchmark/physical/serial.log').trim().split('\n')
  const h=JSON.parse(read('fixtures/installed-demo-verification.json')).hello
  h.carts[0].v=version
  const output=[]
  const receive=protocol(h.id,e=>output.push(e))
  receive(JSON.stringify(h))
  const markers=lines.filter(l=>l.startsWith('M1_'))
  const count=output.length
  markers.forEach(receive)
  assert.equal(output.length,count)
  assert(!existsSync('apps/web/measured.mjs')&&!existsSync('apps/web/measurements.mjs'))
  assert(!read('apps/web/index.html').includes('#results'))
  const replay=batchReader(e=>output.push(e))
  for(const l of markers)replay(l.replace('"ok": true','"untrusted":"ignored","ok": true'))
  const end=output.at(-1)
  assert.equal(end.status,'verified')
  assert.equal(end.rows.length,30)
  assert(!('untrusted' in end.rows[0]))
  assert.deepEqual(stats(end.rows,'total_ms'),{median:24689,p90:24690})
  assert.deepEqual(stats(end.rows,'total_ms'),stats(recorded,'total_ms'))
})
test('Batch reader rejects skipped stages, early success, duplicate rows and incomplete batches',()=>{
  const lines=read('benchmark/physical/serial.log').trim().split('\n').filter(l=>l.startsWith('M1_'))
  for(const corrupt of [lines.slice(0,6).concat('M1_DONE 30'),lines.filter((_,i)=>i!==2),lines.map(l=>l.replace('"run": 2,','"run": 1,')),lines.map(l=>l.replace('"stack_max": 7116','"stack_max": 7936'))]){
    const events=[]
    corrupt.forEach(batchReader(e=>events.push(e)))
    assert.equal(events.at(-1).status,'failed')
    assert(!events.some(e=>e.status==='verified'))
  }
  let event
  const handler=batchReader(e=>event=e)
  lines.slice(0,6).forEach(handler)
  handler('M1_STOPPED 1')
  assert.equal(event.status,'stopped')
  handler(lines[0]);handler.reset();assert.equal(event.status,'interrupted')
})
test('Practice offers only the 66 fixed prompts and no USB or share import',()=>{
  assert.match(read('apps/web/index.html'),/href="practice.html">Recovery practice/)
  const page=read('apps/web/practice.html')
  assert.match(page,/Never type a real backup/)
  assert.doesNotMatch(page,/<(?:input|textarea|form)\b/i)
  const prompts=JSON.parse(read('apps/web/practice-prompts.js').split(' = ')[1])
  assert.equal(prompts.length,66)
  assert.ok(prompts.every(([word,n])=>/^[a-z]+$/.test(word)&&n>=1&&n<=4))
  assert.doesNotMatch(read('apps/web/practice.js'),/serial|fetch\(|localStorage|clipboard|indexedDB/i)
  for(const file of ['practice.mjs','practice-words.mjs','WORDLIST-LICENSE.txt']){
    assert.equal(existsSync(new URL('../apps/web/'+file,import.meta.url)),false)
  }
})

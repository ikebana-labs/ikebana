import {expectedHash} from './fixture.mjs'
import {version} from './setup.mjs'
import {vectors,matrix} from './examples.mjs'

const $=id=>document.getElementById(id)
const root=$('workspace')
const views=['signer','builder','developers']
let page='',revision=0
const fmt=v=>v.toLocaleString('en-US',{maximumFractionDigits:3})
const title=(name,copy='')=>'<div class="labTitle"><h1>'+name+'</h1>'+(copy?'<p>'+copy+'</p>':'')+'</div>'
const btn=(id,text,kind='solid')=>'<button class="'+kind+'" id="'+id+'">'+text+'</button>'
const nav=(id,text)=>'<a href="#'+id+'" class="outline">'+text+' →</a>'
const table=(head,rows)=>'<div class="scrollTable" tabindex="0"><table><thead><tr>'+head.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function download(file,data){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}))
  a.download=file+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

async function builder(id){
  root.innerHTML=title('Testnet builder','Build an unsigned request with a simulated input. Nothing is sent.')
  const {exampleAddress,review}=await import('./review.mjs')
  if(id!==revision)return
  root.insertAdjacentHTML('beforeend',`<div class="split builder">
    <section><h2>Payment details</h2>
    <label>Testnet recipient<textarea spellcheck="false" id="recipientAddress" rows="3" maxlength="3000"></textarea></label>
    <label class="tick"><input type="checkbox" id="publicChoice">Allow a transparent payment if the address includes Orchard</label>
    <div class="numbers"><label>Input · zatoshis<input id="funds" inputmode="numeric" value="100000"></label><label>Send · zatoshis<input id="sendAmount" inputmode="numeric" value="50000"></label></div>
    <label>Simulated Testnet height<input id="tip" inputmode="numeric" value="4799900"></label>
    <p>Never fund these test addresses.</p>
    <div class="labActions">${btn('build','Build request →')}${btn('example','Reset sample','outline')}</div></section>
    <section><h2>Unsigned request</h2><div id="reviewOutput" aria-live="polite"></div></section></div>
    <details class="validator"><summary>Check a PCZT request</summary><p>Compare up to 384 bytes with this payment. The test uses input 22…22 / 2 and key 33…33. It cannot verify ownership or spendability.</p>
    <label>Unsigned PCZT v3 · hex<textarea id="request" spellcheck="false" rows="4"></textarea></label>
    <div class="labActions">${btn('validate','Check request')}${btn('damage','Alter one byte','outline')}${btn('oversize','Try 385 bytes','outline')}</div>
    <p role="status" id="verdict"></p></details>`)
  const number=k=>/^\d+$/.test($(k).value)?Number($(k).value):NaN
  const payment=()=>({address:$('recipientAddress').value.trim(),tip:number('tip'),value:number('funds'),amount:number('sendAmount'),transparent:$('publicChoice').checked})
  const verdict=(text='',bad=false)=>{$('verdict').textContent=text;$('verdict').classList.toggle('bad',bad)}
  const output=$('reviewOutput')
  const bytes=$('request')
  function build(){
    verdict()
    try{
      const r=review(payment())
      output.classList.remove('bad')
      output.innerHTML=[['Recipient amount',r.amount],['Network fee',r.fee],['Change',r.change],['Expiry height',r.expiry]].map(([k,v])=>'<div class="row">'+k+'<code>'+fmt(v)+'</code></div>').join('')+
        '<p>PCZT '+r.pczt.length/2+' bytes · v7 prefix '+r.prefix.length/2+' bytes</p>'+
        [['Computed transaction ID',r.txid],['Bonsai signing digest',r.digest],['Unsigned prefix',r.prefix]].map(([k,v])=>'<details><summary>'+k+'</summary><code>'+v+'</code></details>').join('')+btn('downloadRequest','Save unsigned JSON ↓','outline')
      bytes.value=r.pczt
      $('downloadRequest').onclick=()=>download('ikebana-testnet-unsigned',r)
    }catch(e){output.textContent=e.message;output.classList.add('bad');bytes.value=''}
  }
  function validate(){
    try{review(payment(),bytes.value.trim());verdict('Matched · canonical Testnet request for this payment.')}
    catch(e){verdict('Rejected · '+e.message,true)}
  }
  function reset(i=1){
    $('recipientAddress').value=exampleAddress
    $('publicChoice').checked=false
    $('funds').value='100000'
    $('sendAmount').value=vectors[i].amount
    $('tip').value='4799900'
    build()
  }
  root.querySelector('.builder').oninput=()=>{output.textContent='Details changed. Rebuild to update the request.';verdict()}
  bytes.oninput=()=>verdict()
  $('validate').onclick=validate
  $('build').onclick=build
  $('example').onclick=()=>reset()
  $('damage').onclick=()=>{build();if(bytes.value){bytes.value='00'+bytes.value.slice(2);validate()}}
  $('oversize').onclick=()=>{bytes.value='00'.repeat(385);validate()}
  reset(selectedVector)
  selectedVector=1
}
let selectedVector=1
function developers(){
  root.innerHTML=title('Developer reference')+
  '<div class="labActions"><a href="https://github.com/ikebana-labs/ikebana" target="_blank" rel="noreferrer">GitHub repository ↗</a><a href="https://github.com/ikebana-labs/ikebana/blob/main/CONTRIBUTING.md" target="_blank" rel="noreferrer">Build instructions ↗</a></div>'+
  '<div class="split"><section><h2>Reference vectors</h2><p>Fixed Testnet payment, 100,000 zatoshis in. Both cases were checked against pczt 0.11.0 and an independent v7 oracle.</p><div class="labActions">'+btn('exact','No change · 281 B','outline')+btn('withChange','With change · 322 B','outline')+'</div>'+btn('vectors','Save both vectors ↓')+'</section>'+
  '<section><h2>Bonsai public fixture</h2><p>Regular mode · 7,812-byte signature · SHA-256</p><code>'+expectedHash+'</code>'+nav('signer','Run the fixture')+'</section></div>'+
  '<details class="matrix"><summary>PCZT v3 compatibility</summary><p>ZIP 374 draft · build limited to one Bonsai input, one recipient and optional change. The checker reconstructs a canonical request from expected facts.</p>'+table(['Field','Bytes','Location','Lab support and gaps'],matrix.map(r=>r.map(escape)))+'</details>'+
  '<details><summary>Implementation and limits</summary><p>Ikebana Signer '+version+' runs the public fixture on Wedgie. The browser demo throttles WebAssembly. A separate Rust module builds unsigned Testnet requests locally. USB reports public results. Only physical controls start a device test.</p><p>Use an unfunded spare. Testnet key creation can permanently lock DATA[8]. There is no backup for that demo key.</p><a href="https://zips.z.cash/zip-0374" rel="noreferrer" target="_blank">ZIP 374 specification ↗</a><a href="dependencies.txt" target="_blank" rel="noopener">Component licenses ↗</a></details>'
  $('vectors').onclick=()=>download('ikebana-pczt-vectors',vectors)
  for(const [i,key] of ['exact','withChange'].entries())$(key).onclick=()=>{selectedVector=i;location.hash='builder'}
}
export function initLab(installing){
  function route(){
    const requested=location.hash.slice(1)
    if(installing()&&requested!=='signer')history.replaceState(null,'','#signer')
    page=!installing()&&views.includes(requested)?requested:'signer'
    const id=++revision
    for(const link of document.querySelectorAll('nav a')){
      if(link.hash==='#'+page)link.setAttribute('aria-current','page')
      else link.removeAttribute('aria-current')
    }
    $('toolMenu').open=false
    root.dataset.page=page
    $('home').hidden=page==='signer'
    $('signer').hidden=page!=='signer'
    root.hidden=page==='signer'
    root.replaceChildren()
    if(page==='developers')developers()
    if(page==='builder')builder(id).catch(error=>{console.error(error);if(id===revision)root.textContent='Unable to load the local Testnet builder. Reload and try again.'})
    window.scrollTo(0,0)
  }
  window.addEventListener('hashchange',route)
  route()
}

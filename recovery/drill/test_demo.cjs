const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROMIUM})
try{
const page=await b.newPage({viewport:{width:1140,height:800}})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const site=process.env.PRACTICE_SITE
page.on('request',r=>{
 if(site ? new URL(r.url()).origin!==new URL(site).origin : !r.url().startsWith('file:'))errors.push(r.url())
})
await page.goto(site || require('node:url').pathToFileURL(process.cwd()+'/dist/recovery-demo.html').href)
const key=k=>page.keyboard.press(k), text=id=>page.locator('#'+id).innerText()
await key('Enter')
await key('ArrowRight')
assert.equal(await page.locator('.selected').innerText(),'B')
await key('ArrowLeft')
await key('Space')
await key('Backspace')
for(const letter of 'abxy') {
 await key(letter)
 assert.equal(await page.locator('.selected').innerText(),letter.toUpperCase())
 await key('Backspace')
}
await key('Escape')
await key('Enter')
await key('Escape')
await key('Escape')
assert.equal(await text('prompt'),'Practice stopped')
await key('Enter')
for(let i=0;i<66;i++){
 const word=(await text('prompt')).slice(5)
 assert.ok(word.length>3)
 assert.equal(await text('count'),'Card '+(1+Math.floor(i/33))+' / 2 · Word '+(1+i%33)+' / 33')
 if(!i){
 await key(word[0]==='z'?'q':'z')
 await key('Enter')
 assert.equal(await text('note'),'Keep typing')
 }
 await page.keyboard.type(i%2?word:word.slice(0,4))
 assert.equal(await text('guess'),word)
 await key('Enter')
}
assert.equal(await text('prompt'),'Practice complete')
await key('Enter')
await page.setViewportSize({width:320,height:780})
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
assert.deepEqual(errors,[])
console.log('66 prompts passed, full words and prefixes, ABXY, arrows, correction, cancellation, retry, mobile and offline checks')
}finally{await b.close()}})()

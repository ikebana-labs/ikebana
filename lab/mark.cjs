// Build-only. Rasterize the identity at native LCD resolution, keeping UI colors free.
const fs=require('node:fs'), sharp=require('sharp')
const {brand,lcd,web,model,fallback}=require('./theme.json')
const template=name=>fs.readFileSync('lab/'+name+'.svg.in','utf8')
  .replaceAll('{pine}',brand.pine).replaceAll('{poppy}',brand.poppy)
const svg=template('mark')
const mark=svg.slice(svg.indexOf('<g '),svg.indexOf('</svg>')).trim()
const hex=c=>c.slice(1)
const rgb=c=>[0,2,4].map(i=>parseInt(c.slice(i,i+2),16))
const blend=(color,t)=>rgb(hex(color)).map((v,i)=>
  Math.round(v*(1-t)+rgb(hex(lcd.white))[i]*t).toString(16).padStart(2,'0')).join('')
const palette={2:hex(brand.pine),3:blend(brand.pine,.2),5:blend(brand.pine,.4),
  7:blend(brand.pine,.6),9:blend(brand.pine,.8),8:hex(brand.poppy),
  14:blend(brand.poppy,1/3),15:blend(brand.poppy,2/3),10:hex(lcd.white)}
async function build(){
  const size=32 // Visible rows 1–31 match both lines of the signer heading.
  const pixels=await sharp(Buffer.from(svg),{density:576}).resize(size,size).flatten({background:lcd.white}).raw().toBuffer()
  const colors=Object.entries(palette).map(([index,h])=>[+index,rgb(h)])
  const spans=[]
  for(let y=0;y<size;y++){
    let prev=10,start=0
    for(let x=0;x<=size;x++){
      let best=Infinity,id=10
      if(x<size) for(const [i,channels] of colors){
        const d=channels.reduce((sum,c,n)=>sum+(c-pixels[(y*size+x)*3+n])**2,0)
        if(d<best){best=d;id=i}
      }
      if(id!==prev){
        if(prev!==10)spans.push(start,y,x-start,prev)
        prev=id;start=x
      }
    }
  }
  const paths=[...svg.matchAll(/<path d="([^"]+)"/g)].map(m=>m[1])
  // Compact 100 px scanlines for the startup animation. No SVG parser on device.
  const leaves=[]
  for(const [i,x,delay,duration] of [[2,45,460,330],[1,39,510,275],[3,53,555,255]]){
    const layer=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path d="${paths[i]}"/></svg>`)
    const alpha=await sharp(layer).extractChannel(3).raw().toBuffer()
    const rows=[]
    for(let y=0;y<100;y++){
      const row=alpha.subarray(100*y,100*y+100)
      const start=row.findIndex(a=>a>=128)
      if(start>=0)rows.push(start,y,row.findLastIndex(a=>a>=128)-start+1)
    }
    leaves.push([rows,x,delay,duration])
  }
  fs.writeFileSync('lab/signer/leaves.json',JSON.stringify(leaves)+'\n')
  fs.writeFileSync('identity/assets/lcd-mark.json',JSON.stringify({palette,spans,paths})+'\n')
  const data={brand,lcd,palette,spans,paths}
  fs.writeFileSync('web/mark.mjs',Object.entries(data).map(([k,v])=>'export const '+k+'='+JSON.stringify(v)+'\n').join(''))
  const favicon=svg.replace('viewBox="0 0 100 100"','viewBox="-9 -9 118 118"')
    .replace(`<g fill="${brand.pine}">`,`<rect x="-9" y="-9" width="118" height="118" rx="25" fill="${brand.pine}"/><g fill="${brand.cream}">`)
  fs.writeFileSync('web/ikebana-primary.svg',template('header').replace('{mark}',mark))
  for(const dir of ['web','identity/assets'])fs.writeFileSync(dir+'/mark-primary.svg',svg)
  const vars={...brand,...web,...model,...fallback,'lcd-white':lcd.white}
  const css=Object.entries(vars).map(([k,v])=>'  --'+k+': '+v+';').join('\n')
  fs.writeFileSync('web/theme.css','/* Generated from lab/theme.json */\n:root {\n'+css+'\n}\n')
  for(const file of ['web/favicon.svg','identity/assets/favicon.svg'])fs.writeFileSync(file,favicon)
  await sharp(Buffer.from(favicon),{density:576}).resize(32,32).png().toFile('identity/assets/favicon.png')
}
build().catch(e=>{console.error(e);process.exitCode=1})

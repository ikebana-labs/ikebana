import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {brand,lcd,palette} from '../apps/web/mark.mjs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const theme=JSON.parse(read('apps/shared/theme.json'))
test('LCD, artwork and CSS use the shared theme',()=>{
  assert.deepEqual(brand,theme.brand)
  assert.deepEqual(lcd,theme.lcd)
  assert.equal('#'+palette[2],brand.pine)
  assert.equal('#'+palette[8],brand.poppy)
  for(const file of ['ikebana-primary.svg','mark-primary.svg','favicon.svg']){
    const svg=read('apps/web/'+file)
    assert.ok(svg.includes(brand.pine) && svg.includes(brand.poppy),file)
  }
  const css=read('apps/web/theme.css')
  for(const group of [theme.brand,theme.web,theme.model,theme.fallback]){
    for(const [key,color] of Object.entries(group))assert.ok(css.includes('--'+key+': '+color+';'),key)
  }
  const ui=read('apps/web/style.css')+read('apps/web/lab.css')
  const model=read('model/device.js')
  assert.doesNotMatch(ui,/--[\w-]+var\(/)
  for(const [,key] of ui.matchAll(/var\((--[\w-]+)\)/g))assert.ok((css+ui).includes(key+':')||model.includes(`setProperty('${key}'`),key)
})

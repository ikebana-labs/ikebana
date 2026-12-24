import {test} from 'node:test'
import assert from 'node:assert/strict'
import {paths} from '../apps/web/mark.mjs'

test('Ikebana grows from the center square and finishes before the case turns',async()=>{
  globalThis.Path2D=class {constructor(path){this.id=paths.indexOf(path)}}
  const {paintMark}=await import('../apps/web/brand.mjs')
  delete globalThis.Path2D
  function at(ms){
    const drawn=[]
    const ctx=new Proxy({
      fillRect(){drawn.push('square')},fill(p){if(p)drawn.push(p.id)},
      stroke(){drawn.push('trace')},arc(){drawn.push('bloom')},
    },{get:(target,key)=>target[key]??(()=>{})})
    paintMark(ctx,ms)
    return drawn
  }
  assert.deepEqual(at(120),['square'])
  assert.deepEqual(at(260),['square',0])
  assert.deepEqual(at(460),[0])
  assert.equal(at(600).filter(x=>x==='trace').length,12)
  assert.deepEqual(at(810).filter(x=>x!=='trace'),[0,2,1,3])
  assert.deepEqual(at(1010),[0,2,1,3,'bloom'])
  assert.deepEqual(at(1010),at(3000))
})

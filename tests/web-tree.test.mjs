import {test} from 'node:test'
import assert from 'node:assert/strict'
import {paintTree, sprite, colors} from '../apps/web/tree.mjs'

function frame(ms) {
  const lines=[], blocks=[]
  let path
  paintTree({
    save(){}, restore(){}, translate(){}, scale(){}, setLineDash(){}, rect(){}, clip(){},
    beginPath(){path=[]}, moveTo(){}, lineTo(x,y){path.push([x,y])}, stroke(){lines.push(path)},
    fillRect(x,y,w,h){if(w && h) blocks.push([x,y,w,h,this.fillStyle])}
  },ms)
  return {lines,blocks}
}

test('Every trace meets the outer edge of a contact at its vertical center',()=>{
  const {lines}=frame(500)
  const pins=sprite.filter(r=>r[4]===5)
  assert.equal(lines.length,6)
  pins.forEach(([x,y,w,h],i)=>{
    const path=lines[i]
    assert.deepEqual(path.at(-1),[x<18?x:x+w,y+h/2])
    assert.equal(path.at(-2)[1],y+h/2)
  })
})

test('The trunk starts at the middle of the rim, then branches appear before leaves',()=>{
  const early=frame(130).blocks
  const [x,y,w]=early.find(r=>r[4]===colors[8])
  const wood=blocks=>blocks.filter(r=>r[4]===colors[3] && r[1]<y)
  const crown=blocks=>blocks.filter(r=>r[4]===colors[11] && r[1]<y)
  assert.equal(wood(early).length,1)
  const [tx,ty,tw,th]=wood(early)[0]
  assert.equal(tx+tw/2,x+w/2)
  assert.equal(ty+th,y)
  const branches=frame(360).blocks
  assert.equal(wood(branches).length,4)
  assert.equal(crown(branches).length,0)
  assert.ok(crown(frame(700).blocks).length>0)
})

test('Fully grown tree matches the LCD sprite pixel for pixel',()=>{
  function raster(blocks){
    const pixels=Array(36*32).fill('')
    for(const [x,y,w,h,color] of blocks)
      for(let j=y;j<y+h;j++) pixels.fill(color,j*36+x,j*36+x+w)
    return pixels
  }
  assert.deepEqual(raster(frame(730).blocks),raster(sprite.map(([x,y,w,h,c])=>[x,y,w,h,colors[c]])))
})

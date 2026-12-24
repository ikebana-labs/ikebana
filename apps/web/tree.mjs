export const colors={2: '#a75735', 8: '#e58748', 3: '#5a5b5a', 5: '#949596', 10: '#fefefe', 11: '#22c452', 12: '#168c34'}
export const sprite=[[15, 15, 5, 2, 3], [17, 13, 2, 11, 3], [19, 10, 2, 6, 3], [19, 16, 5, 2, 3], [15, 22, 6, 2, 3], [11, 7, 16, 3, 12], [14, 5, 11, 3, 11], [17, 3, 7, 4, 11], [19, 1, 4, 3, 11], [21, 7, 4, 2, 11], [1, 14, 14, 4, 12], [4, 12, 9, 4, 11], [7, 10, 4, 3, 11], [1, 15, 5, 2, 11], [9, 15, 4, 1, 11], [21, 14, 13, 3, 12], [23, 12, 8, 3, 11], [25, 10, 4, 3, 11], [28, 13, 5, 2, 11], [25, 17, 3, 2, 12], [17, 22, 2, 2, 3], [8, 22, 4, 2, 5], [24, 22, 4, 2, 5], [8, 25, 4, 2, 5], [24, 25, 4, 2, 5], [8, 28, 4, 2, 5], [24, 28, 4, 2, 5], [11, 21, 14, 10, 2], [11, 21, 14, 2, 8], [15, 23, 6, 6, 12], [16, 24, 4, 4, 11], [12, 22, 1, 1, 10]]

// Both the 3D back cover and the plain canvas use the same 480-unit artwork.
const leads=sprite.filter(rect=>rect[4]===5)
const phase=(ms,start,duration)=>Math.min(1,Math.max(0,(ms-start)/duration))

export function paintTree(ctx,ms) {
  ctx.save()
  ctx.translate(150,0)
  ctx.scale(5,5)
  const flow=phase(ms,0,420)
  ctx.strokeStyle='#45cf70'
  ctx.lineWidth=.48
  ctx.globalAlpha=1-phase(ms,650,230)
  ctx.setLineDash([44,44])
  ctx.lineDashOffset=22*(1+Math.cos(Math.PI*flow))
  // End each trace exactly halfway up its pin, at the outer edge.
  for(const [x,y,w,h] of leads){
    const left=x<18, end=left?x:x+w, mid=y+h/2
    const bend=mid<26?-8:mid>26?8:0
    ctx.beginPath()
    ctx.moveTo(left?-30:66,mid+bend)
    ctx.lineTo(left?-12:48,mid+bend)
    ctx.lineTo(left?-4:40,mid)
    ctx.lineTo(end,mid)
    ctx.stroke()
  }
  ctx.globalAlpha=1
  const rect=([x,y,w,h,color])=>{
    ctx.fillStyle=colors[color]
    ctx.fillRect(x,y,w,h)
  }
  // Pot, upright trunk, then three branches growing from the trunk.
  for(let i=20;i<sprite.length;i++) rect(sprite[i])
  const trunk=Math.ceil(8*phase(ms,0,175))
  rect([17,21-trunk,2,trunk,3])
  const left=Math.ceil(6*phase(ms,175,155))
  const right=Math.ceil(5*phase(ms,200,150))
  const tip=Math.ceil(4*phase(ms,220,150))
  rect([17-left,15,left,2,3])
  rect([19,16,right,2,3])
  if(tip) rect([19,14-tip,2,tip+2,3])
  // Reveal each crown from the branch tip outward in whole sprite pixels.
  function leaves(first,anchor,base,start,duration) {
    const progress=phase(ms,start,duration)
    if(!progress) return
    const radius=Math.ceil(progress*11)
    ctx.save()
    ctx.beginPath()
    ctx.rect(anchor-radius,base-Math.ceil(10*progress),radius*2,Math.ceil(10*progress)+Math.ceil(3*progress))
    ctx.clip()
    for(let i=first;i<first+5;i++) rect(sprite[i])
    ctx.restore()
  }
  leaves(10,11,16,370,235)
  leaves(15,25,17,405,245)
  leaves(5,20,10,440,285)
  ctx.restore()
}

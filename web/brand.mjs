import {brand,paths} from './mark.mjs'

const [board,left,center,right]=paths.map(d=>new Path2D(d))
const phase=(ms,start,duration)=>Math.min(1,Math.max(0,(ms-start)/duration))
const ease=t=>.5-.5*Math.cos(Math.PI*t)

// Coordinates are in the same 100-unit square as the LCD and favicon.
const contacts=[[7,79,-24],[12,87,0],[22,95,24]]
function traces(ctx,ms){
  if(ms<=460 || ms>=960)return
  ctx.save()
  ctx.lineWidth=1.2
  ctx.globalAlpha=1-ease(phase(ms,720,240))
  for(const side of [-1,1]){
    ctx.save()
    ctx.translate(50,0)
    ctx.scale(side,1)
    for(const [inset,y,bend] of contacts){
      const end=50-inset
      const length=170-end+Math.hypot(24,bend)-24
      const reach=ease(phase(ms,460,360))*length
      ctx.beginPath()
      ctx.moveTo(end,y)
      ctx.lineTo(81,y)
      ctx.lineTo(105,y+bend)
      ctx.lineTo(170,y+bend)
      ctx.strokeStyle=brand.trace
      ctx.setLineDash([reach,length+1])
      ctx.stroke()
      if(reach>0 && reach<length){
        ctx.strokeStyle=brand.poppy
        ctx.setLineDash([0,Math.max(0,reach-11),Math.min(11,reach),length+1])
        ctx.stroke()
      }
    }
    ctx.restore()
  }
  ctx.restore()
}

// Unfold along each leaf's own axis, keeping its base fixed above the board.
function grow(ctx,path,x,y,angle,t){
  if(!t)return
  if(t===1){ctx.fill(path);return}
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(angle)
  ctx.scale(1-(1-t)**3,ease(t))
  ctx.rotate(-angle)
  ctx.translate(-x,-y)
  ctx.fill(path)
  ctx.restore()
}

// Grow the board out of the center square, then extend all six contacts.
function assemble(ctx,ms){
  const size=11*ease(phase(ms,0,140))
  if(ms<460){
    ctx.save()
    ctx.fillStyle=brand.poppy
    ctx.globalAlpha=1-ease(phase(ms,310,150))
    ctx.fillRect(50-size/2,87-size/2,size,size)
    ctx.restore()
  }
  if(ms<=170)return
  if(ms>=460){ctx.fill(board);return}
  const body=ease(phase(ms,170,180))
  const w=11+33*body+42*ease(phase(ms,350,110))
  const h=11+11*body
  ctx.save()
  ctx.beginPath()
  ctx.rect(50-w/2,87-h/2,w,h)
  ctx.clip()
  ctx.fill(board)
  ctx.restore()
}

export function paintMark(ctx,ms){
  ctx.save()
  ctx.translate(168,4)
  ctx.scale(1.44,1.44)
  ctx.fillStyle=brand.cream
  assemble(ctx,ms)
  traces(ctx,ms)
  grow(ctx,center,45,70,Math.atan2(-67,18),phase(ms,460,330))
  grow(ctx,left,39,70,Math.atan2(-38,-36),phase(ms,510,275))
  grow(ctx,right,53,70,Math.atan2(-25,45),phase(ms,555,255))
  const bloom=ease(phase(ms,810,200))
  if(bloom){
    ctx.fillStyle=brand.poppy
    ctx.beginPath()
    ctx.arc(84,23,13*bloom,0,Math.PI*2)
    ctx.fill()
  }
  ctx.restore()
}

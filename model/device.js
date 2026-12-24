import {brand,model} from '../apps/shared/theme.json'
import {Vector3,CanvasTexture,MeshBasicMaterial,PlaneGeometry,SRGBColorSpace,WebGLRenderer,PerspectiveCamera,Scene,Group,Mesh,MeshStandardMaterial,DirectionalLight,HemisphereLight,BufferGeometry,BufferAttribute,DoubleSide,Shape,ExtrudeGeometry,CylinderGeometry} from 'three'
import description from './wedgie.json'
import data from './wedgie.bin'
const thin=.65
const controls=['A','B','X','Y']
const shade={lid:model.lid,base:model.base,joystick:model.joystick,A:brand.pine,B:model.keycap,X:model.keycap,Y:brand.poppy,hat:model.hat,pico:model.pico}
export function mount(area,face,paintMark) {
  const gl=document.createElement('canvas')
  const context=gl.getContext('webgl2',{alpha:true,antialias:true})
  if(!context) return false
  const renderer=new WebGLRenderer({canvas:gl,context,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const camera=new PerspectiveCamera(30,1,50,250)
  const scene=new Scene(),body=new Group(),parts={}
  scene.add(body,new HemisphereLight(model.sky,model.ground,1.68))
  for(const [x,y,z,power] of [[-4,6,6,1.95],[5,1,4,.65],[-2,1,-3,.65]]) {
    const light=new DirectionalLight(model.light,power)
    light.position.set(x,y,z)
    scene.add(light)
  }
  // Rounded shells, an inset LCD and enlarged caps use the board's actual proportions.
  function shell(w,h,r,z,d,bevel,color,cutout=false) {
    function outline(w,h,r){
      const a=w/2,b=h/2
      const path=new Shape()
      path.moveTo(-a+r,-b)
      path.lineTo(a-r,-b);path.absarc(a-r,-b+r,r,-Math.PI/2,0)
      path.lineTo(a,b-r);path.absarc(a-r,b-r,r,0,Math.PI/2)
      path.lineTo(-a+r,b);path.absarc(-a+r,b-r,r,Math.PI/2,Math.PI)
      path.lineTo(-a,-b+r);path.absarc(-a+r,-b+r,r,Math.PI,Math.PI*1.5)
      return path
    }
    const shape=outline(w-2*bevel,h-2*bevel,r-bevel)
    if(cutout)shape.holes.push(outline(25.5+bevel*2,25.5+bevel*2,1.4+bevel))
    const geometry=new ExtrudeGeometry(shape,{depth:d-2*bevel,bevelEnabled:true,bevelSize:bevel,bevelThickness:bevel,bevelSegments:8,curveSegments:12})
    geometry.translate(0,0,z+bevel)
    const mesh=new Mesh(geometry,new MeshStandardMaterial({color,roughness:.56}))
    body.add(mesh)
    return mesh
  }
  parts.lid=shell(58.6,33.04,5.25,-9.2,10.9,1.38,model.lid,true)
  parts.base=shell(57.8,32.3,5.05,-13.8,4.64,1.05,model.bottom)
  const bezel=shell(26.6,26.6,1.4,-.75,.7,.23,model.bezel)
  const socket=new Mesh(new CylinderGeometry(5.86,5.96,.32,64),new MeshStandardMaterial({color:model.socket}))
  socket.rotation.x=Math.PI/2
  socket.position.set(-21,0,1.78)
  parts.lid.add(socket)
  for(const [i,name] of controls.entries()){
    const cap=shell(6.45,5.66,1.27,1.21,2.92,.78,shade[name])
    cap.position.set(21.14,9.99-i*6.66,0)
    parts[name]=cap
    const button=document.getElementById(name.toLowerCase())
    button.style.left='80.5%'
    button.style.top=(11.2+i*20.16)+'%'
    button.style.width='11.1%'
    button.style.height='17.4%'
  }
  // Keep all visible surfaces in one WebGL frame during the entrance.
  // The accessible live DOM takes over once the rotation has slowed down.
  const decals=[]
  function decal(parent,size,z,height=size,widthPx=240,heightPx=240) {
    const canvas=document.createElement('canvas')
    canvas.width=widthPx
    canvas.height=heightPx
    const map=new CanvasTexture(canvas)
    map.colorSpace=SRGBColorSpace
    const mesh=new Mesh(new PlaneGeometry(size,height),new MeshBasicMaterial({map,transparent:true}))
    mesh.position.z=z
    parent.add(mesh)
    decals.push(mesh)
    return canvas.getContext('2d')
  }
  const display=decal(body,25.4,.18)
  for(const name of controls) {
    const label=decal(parts[name],4.2,4.22)
    label.font='800 150px DM, sans-serif'
    label.textAlign='center'
    label.textBaseline='middle'
    label.fillStyle='AY'.includes(name)?model.light:model.legend
    label.fillText(name,120,126)
  }
  // The rear artwork is fixed to the actual black shell. Its outward normal
  // points away from the display, so the same depth buffer hides it on the turn.
  const rear=decal(parts.base,55,-13.86,29.7,1000,540)
  const rearMesh=decals.at(-1)
  rearMesh.rotation.y=Math.PI
  const clamp=v=>Math.max(0,Math.min(1,v))
  function paintBack(ms) {
    rear.clearRect(0,0,1000,540)
    // Four recessed fasteners on the back cover.
    for(const u of [51,949]) for(const v of [51,489]) {
      rear.fillStyle=model.rear
      rear.beginPath()
      rear.arc(u,v,13,0,Math.PI*2)
      rear.fill()
      rear.fillStyle=model.groove
      rear.beginPath()
      rear.arc(u,v-1,11,0,Math.PI*2)
      rear.fill()
      rear.fillStyle=model.rim
      rear.fillRect(u-6,v-2,12,2)
      rear.fillRect(u-1,v-7,2,12)
    }
    rear.save()
    rear.translate(68,59)
    rear.scale(1.8,1.8)
    paintMark(rear,ms)
    rear.fillStyle=model.decal
    rear.textAlign='center'
    rear.font='600 39px DM, sans-serif'
    // Keep the opening square isolated until the board takes shape.
    rear.globalAlpha=(1-Math.cos(Math.PI*clamp((ms-350)/240)))/2
    const offset=9*(1-clamp((ms-350)/300))**3
    rear.fillText('Ikebana',240,206+offset)
    rear.restore()
    rearMesh.material.map.needsUpdate=true
  }
  function paintDisplay(){
    const lcd=face.querySelector('#lcd')
    const source=lcd.querySelector('canvas')
    display.clearRect(0,0,240,240)
    display.save()
    display.beginPath()
    display.roundRect(0,0,240,240,10)
    display.clip()
    display.drawImage(source,0,0,240,240)
    display.restore()
    decals[0].material.map.needsUpdate=true
  }
  function releaseDecals() {
    for(const mesh of decals){
      mesh.removeFromParent()
      mesh.material.map.dispose()
      mesh.material.dispose()
      mesh.geometry.dispose()
    }
    decals.length=0
    face.style.removeProperty('--live')
  }
  // Rotate the LCD board's Y axis to the viewer's left. Re-center at the glass.
  const {glass}=description
  for(const {name,lo,hi,verts,tris,pos,idx,wide} of description.parts) {
    if (!['pico','hat','joystick'].includes(name)) continue
    const packed=new Uint16Array(data.buffer,data.byteOffset+pos,verts*3)
    const positions=new Float32Array(verts*3)
    for(let i=0;i<packed.length;i+=3) {
      const at=j=>lo[j]+packed[i+j]*(hi[j]-lo[j])/65535
      positions[i]=26-at(1)
      positions[i+1]=at(0)-13.22
      positions[i+2]=(at(2)-glass.z)*thin
      if(name==='joystick'){
        positions[i]=(positions[i]+20.13)*1.48-21
        positions[i+1]*=1.48; positions[i+2]=positions[i+2]*1.1+.12
      }
    }
    const geometry=new BufferGeometry()
    geometry.setAttribute('position',new BufferAttribute(positions,3))
    geometry.setIndex(new BufferAttribute(new (wide?Uint32Array:Uint16Array)(data.buffer,data.byteOffset+idx,tris*3),1))
    geometry.computeVertexNormals()
    const mat=new MeshStandardMaterial({color:shade[name],roughness:name==='lid'?.62:.48,side:DoubleSide})
    const mesh=new Mesh(geometry,mat)
    body.add(mesh)
    parts[name]=mesh
  }
  const motion=matchMedia('(prefers-reduced-motion: no-preference)')
  const degree=Math.PI/180
  const restX=-12*degree,restY=-3*degree,tiltRange=14*degree
  let x=restX,y=restY,targetX=x,targetY=y,scale,raf,start=0,turning=false
  const bootStart=performance.now()
  const pivot=new Vector3()
  let backComplete=false
  let onBack=area.classList.contains('opening')
  const schedule=()=>{if(!raf) raf=requestAnimationFrame(render)}
  function size(){
    const w=area.clientWidth,h=area.clientHeight
    if(!w||!h) return
    scale=Math.min(w/70,h/45)
    camera.position.z=148
    camera.aspect=w/h
    camera.fov=360/Math.PI*Math.atan(h/(2*scale*148))
    camera.updateProjectionMatrix()
    renderer.setSize(w,h,false)
    area.style.perspective=(148*scale)+'px'
    face.style.width=58.6*scale+'px'
    face.style.height=33.04*scale+'px'
    face.style.setProperty('--rise',scale*4.2+'px')
    schedule()
  }
  function render(now) {
    raf=0
    x+=(targetX-x)*.13
    y+=(targetY-y)*.13
    const settled=Math.abs(x-targetX)+Math.abs(y-targetY)<=.0001
    if(settled){x=targetX;y=targetY}
    // Rotate the assembled object around the center of its depth. The LCD,
    // button labels and meshes share the pivot and the same perspective.
    const t=onBack?0:turning&&motion.matches?clamp((now-start)/1100):1
    // Finish the flower before the rear cover turns away.
    if((onBack || turning) && !backComplete && decals.length) {
      const ms=now-bootStart
      paintBack(ms)
      backComplete=ms>=1010
    }
    if(turning && decals.length) {
      // Bring in the live display and its bezel while both faces still align.
      if(t>=.96) releaseDecals()
      else face.style.setProperty('--live',String(clamp((t-.77)/.19)))
    }
    const front=(1-Math.cos(Math.PI*t))/2
    const back=1-front
    const arc=Math.sin(Math.PI*front),bank=arc*arc
    // The rear artwork turns toward the upper right (+X, +Y in WebGL).
    // Keep the whole case on the same short arc, centered again at rest.
    const drift=4.6*bank, rise=2.8*bank
    const az=.51*bank,ax=(x*front-.105*back)*(1-bank),ay=y*front+(-Math.PI+.085)*back
    body.rotation.set(ax,ay,az,'ZXY')
    pivot.set(0,0,6).applyQuaternion(body.quaternion)
    const shift=drift+pivot.x-6*front*Math.sin(y)
    const lift=rise+pivot.y+6*front*Math.sin(x)*Math.cos(y)
    const depth=pivot.z-6-6*front*(Math.cos(x)*Math.cos(y)-1)-34*arc
    body.position.set(shift,lift,depth)
    face.style.transform='translate3d('+shift*scale+'px,'+(-lift*scale)+'px,'+depth*scale+'px) rotateZ('+(-az)+'rad) rotateX('+(-ax)+'rad) rotateY('+ay+'rad)'
    area.style.setProperty('--shadowAngle',(-az)+'rad')
    area.style.setProperty('--shadowScale',String(.28+.72*Math.abs(Math.cos(ay))))
    for (const name of controls) {
      const b=document.getElementById(name.toLowerCase())
      parts[name].position.z=b.matches(':active,.press')?-1.1:0
    }
    area.style.setProperty('--shadowX',(drift*scale-y*22+4)+'px')
    area.style.setProperty('--shadowY',(7-35*ax-rise*scale)+'px')
    renderer.render(scene,camera)
    if(t<1||!settled) schedule()
    else turning=false
  }
  function center(){
    targetX=restX
    targetY=restY
    if(!motion.matches){x=restX;y=restY}
    schedule()
  }
  area.addEventListener('pointermove',e=>{
    if(!motion.matches||e.pointerType!=='mouse')return
    const r=area.getBoundingClientRect()
    targetX=restX+(clamp((e.clientY-r.top)/r.height)-.5)*tiltRange
    targetY=restY+(clamp((e.clientX-r.left)/r.width)-.5)*tiltRange
    schedule()
  })
  area.addEventListener('pointerleave',center)
  area.addEventListener('pointercancel',center)
  motion.addEventListener('change',center)
  window.addEventListener('blur',center)
  for(const e of ['pointerdown','pointerup','pointercancel','keydown','keyup']) window.addEventListener(e,schedule)
  gl.className='scene3d'
  gl.setAttribute('aria-hidden','true')
  area.prepend(gl)
  area.classList.add('modeled')
  if(!area.classList.contains('opening')) releaseDecals()
  size()
  new ResizeObserver(size).observe(area)
  return function reveal(animate) {
    onBack=false
    turning=animate && motion.matches
    if(turning) {
      paintDisplay()
      face.style.setProperty('--live','0')
    } else releaseDecals()
    start=performance.now()
    if(raf) cancelAnimationFrame(raf)
    render(start)
  }
}

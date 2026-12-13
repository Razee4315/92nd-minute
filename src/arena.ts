import * as T from 'three'
import {Vector3 as V} from 'three'
import {athlete} from './athlete'
import {players,position,smooth,clamp} from './play'
import {strike} from './strike'
import {matchBall} from './equipment'
import {camera,scene,shadow,renderer,moveLights,canvas,mesh,lights} from './stage'
import {render,quality,level} from './lens'
import {net} from './stadium'
import {origin,wall,jump,trace,sampleShot,type Setup,type Aim,type Shot} from './freekick'

const [striker,keeper,...line]=await Promise.all([10,-1,-8,-6,-2,-16,-19].map((id,i)=>athlete(players.find(p=>p.id===id)!,['m301','m021','m019','m007','m010','m026','m001'][i],i===3?0x935f49:0xffffff)))
const shade=shadow(.52)
const zero=new V(),up=new V(0,1,0)
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const mix=T.MathUtils.lerp
const plane=new T.Plane(new V(-1,0,0),105)
const pointer=new T.Raycaster()
export function pitchPoint(x:number,y:number){
  pointer.setFromCamera(new T.Vector2(x/innerWidth*2-1,1-y/innerHeight*2),camera)
  return pointer.ray.intersectPlane(plane,new V())
}
export function screen(v:V){
 const u=v.clone().project(camera)
 return {x:(u.x+1)*innerWidth/2,y:(1-u.y)*innerHeight/2}
}

// A ribbon between the lower stand and the pitch, with light banks
// aimed down the pitch and a cooler rim on the players.
const ribbon=canvas(2048,96)
const ctx=ribbon.ctx
ctx.fillStyle='#122354';ctx.fillRect(0,0,2048,96)
for(let i=0;i<4;i++){
 ctx.save();ctx.translate(i*512,0)
 ctx.fillStyle='#a6bdec';ctx.font='italic 900 52px Arial';ctx.fillText('92ND MINUTE',28,68)
 for(let j=0;j<5;j++){
   ctx.fillStyle=j%2?'#236bfb':'#e52258'
   ctx.beginPath();ctx.moveTo(405+j*22,0);ctx.lineTo(422+j*22,0);ctx.lineTo(369+j*22,96);ctx.lineTo(352+j*22,96);ctx.fill()
 }
 ctx.restore()
}
ribbon.tex.wrapS=T.RepeatWrapping;ribbon.tex.repeat.x=3
ctx.fillStyle='#0a1c3c'
ctx.fillRect(650,0,748,96)
const boards=mesh(new T.PlaneGeometry(80,.87),new T.MeshBasicMaterial({map:ribbon.tex}),111.94,.47,0)
boards.rotation.y=-Math.PI/2
const bank=canvas(1024,384),c=bank.ctx
for(let row=0;row<3;row++)for(let j=0;j<14;j++){
 const x=97+j*64,y=145+row*46
 const glow=c.createRadialGradient(x,y,5,x,y,82)
 glow.addColorStop(0,'#efffff');glow.addColorStop(.28,'#bddfff9a');glow.addColorStop(1,'#429aff00')
 c.fillStyle=glow;c.fillRect(x-82,y-82,164,164)
 c.fillStyle='#fff';c.fillRect(x-19,y-12,38,24)
}
for(const side of [-1,1]){
 const array=new T.Sprite(new T.SpriteMaterial({map:bank.tex,transparent:true,depthWrite:false,blending:T.AdditiveBlending,fog:false}))
 array.scale.set(6.8,1.98,1);array.position.set(114.7,5.65,side*8.36);scene.add(array)
 const flare=canvas(256,128)
 const g=flare.ctx.createRadialGradient(128,64,0,128,64,116)
 g.addColorStop(0,'#deffffaf');g.addColorStop(.3,'#78bdff48');g.addColorStop(1,'#3283ff00')
 flare.ctx.fillStyle=g;flare.ctx.fillRect(0,0,256,128)
 const halo=new T.Sprite(new T.SpriteMaterial({map:flare.tex,blending:T.AdditiveBlending,depthWrite:false,transparent:true}))
 halo.position.copy(array.position);halo.scale.set(16,9.1,1);scene.add(halo)
}
lights[1].color.setHex(0xbfdeff);lights[1].intensity=1.94
lights[2].intensity=.87
scene.fog=new T.FogExp2(0x213459,.0055)
const rim=new T.DirectionalLight(0x94ceff,.86)
rim.position.set(25,9,1);scene.add(rim)
const dotMat=new T.MeshBasicMaterial({color:0xfffbe1,transparent:true,opacity:.89})
const guide=new T.InstancedMesh(new T.SphereGeometry(1,8,6),dotMat,28)
guide.frustumCulled=false
scene.add(guide)
const marker=new T.Object3D()
let guideKey=''
function trajectory(s:Setup,a:Aim,power:number){
 const key=[s.distance,a.y,a.z,a.curl,power].join()
 if(key===guideKey)return
 guideKey=key
 const path=trace(s,a,power)
 let n=0
 for(let i=1;i<=22;i++){
  const f=(.023+i*.041)*(path.length-1)
  marker.position.lerpVectors(path[Math.floor(f)],path[Math.ceil(f)],f%1)
  marker.scale.setScalar(.021+.00115*i)
  marker.updateMatrix()
  guide.setMatrixAt(n++,marker.matrix)
 }
 guide.count=n
 guide.instanceMatrix.needsUpdate=true
}

export function resize(){
 const cap=[620000,1250000,2350000][quality]
 renderer.setPixelRatio(Math.min(devicePixelRatio,Math.sqrt(cap/(innerWidth*innerHeight)),2))
 renderer.setSize(innerWidth,innerHeight)
 camera.aspect=innerWidth/innerHeight
}
export function graphics(q:number){level(q);resize()}
resize()

function footballers(s:Setup,clock:number,t:number,shot:Shot|null,spot:V,angle:number){
 const idle=1-smooth((t+.87)/.31)
 const phone=clamp((1.27-camera.aspect)/.74)
 const lane=mix(-.95,-.48,phone)
 for(const rig of [striker,keeper,...line]){
  rig.group.position.setScalar(0)
  rig.group.rotation.set(0,0,0)
  rig.group.scale.setScalar(1)
  rig.group.updateMatrix()
  rig.group.updateMatrixWorld()
 }
 const local=position(players[3],Math.max(-.87,t))
 local.lerp(strike.clone().add(new V(-3.29,-.11,lane)),idle)
 // Ease into the approach and align the strike frame with the ball.
 const step=smooth((t+.85)/.53)
 local.z=mix(strike.z+lane,local.z,step)
 const bodyYaw=Math.PI/2-.29*idle
 striker(Math.min(t,1.75), t<-.49?{at:local,heading:bodyYaw,clock,idle}:t>.53?{at:local.lerp(position(players[3],.93),smooth((t-.53)/.8)),heading:Math.PI/2,clock,idle:smooth((t-.55)/.7)}:undefined)
 const group=striker.group
 group.rotation.y=-angle
 group.position.copy(spot).sub(strike.clone().applyAxisAngle(up,-angle))
 group.position.y=0
 const barrier=wall(s)
 line.forEach((fn,i)=>{
   fn.group.visible=i<s.count
   if(!fn.group.visible)return
   const at=barrier[i]
   const facing=Math.atan2(spot.x-at.x,spot.z-at.z)
   fn(-.86+.04*Math.sin(clock*1.13+i),{at,heading:facing,clock,idle:1,wall:true})
   fn.group.position.y=jump(t,i)
 })
 const side=(shot?.reach??0)>0?-1:1
 const far=Math.abs(shot?.reach??0)
 const delay=shot?.meet?shot.meet-.635:1
 const dive=shot&&far>.55?T.MathUtils.clamp(t-delay,-.03,1.65):-.04+.032*Math.sin(clock*2)
 keeper(dive)
 const move=smooth((dive-.17)/.47)
 const shift=(1.76-far)*move
 keeper.group.scale.z=side
 keeper.group.position.set(0,T.MathUtils.clamp((shot?.height??1)-.92,-.51,.87)*move*(1-smooth((dive-.65)/.23)),s.keeper+side*(1.15+shift)+.07*Math.sin(clock*2)*(1-move))
}

export function drawGame(s:Setup,a:Aim,power:number,clock:number,t:number,shot:Shot|null,replay:boolean){
 const spot=origin(s)
 const state=shot?sampleShot(shot,t):{p:spot,q:new T.Quaternion().setFromAxisAngle(up,.65),v:zero}
 const {p,q,v}=state
 const angle=Math.atan2(-s.offset,s.distance)
 const forward=new V(Math.cos(angle),0,Math.sin(angle))
 const right=new V(-forward.z,0,forward.x)
 const aspect=camera.aspect,phone=clamp((1.35-aspect)/.8)
 const chase=shot&&!reduced.matches?smooth((t+.37)/(shot.event+.68)):0
 const look=new V(105,1.05,0)
 const eye=camera.position
 eye.copy(spot).addScaledVector(forward,-8.35-1.45*phone+chase*(s.distance-4-8.5*phone))
 eye.addScaledVector(right,.38-.24*phone)
 eye.y=mix(1.25+phone*.81,2.91,chase)
 look.y=mix(-.27-.86*phone,1.42,chase)
 camera.fov=28+phone*11-4*chase
 if(replay&&shot){
    const blend=smooth((t+.005)/.41)
    eye.copy(spot).addScaledVector(forward,1.8).addScaledVector(right,4.35).setY(.84)
    eye.lerp(new V(97,2.55,shot.reach>0?-8:8),blend)
    look.copy(spot).addScaledVector(forward,mix(-2.34,-.42,smooth((t+.72)/.68))).setY(.83).lerp(p,smooth((t+.115)/.19))
    camera.fov=31+phone*26+blend*12
 }
 camera.lookAt(look)
 camera.updateProjectionMatrix();camera.updateMatrixWorld()
 footballers(s,clock,t,shot,spot,angle)
 matchBall(p,q,t)
 shade.position.copy(p).y=.013
 shade.material.opacity=1/(1+Math.max(0,p.y-.11)*1.7)
 guide.visible=!shot
 if(!shot)trajectory(s,a,power)
 moveLights(spot.clone().lerp(new V(105,0,0),.52))
 const age=shot?.netTime?t-shot.netTime:-1
 const hit=shot?.netTime?sampleShot(shot,shot.netTime).p:p
 const focus=shot?p:spot.clone().addScaledVector(forward,1)
 render(clock,focus,zero,{bars:0,fade:1,aperture:replay?5:1.25,hit:{age,y:hit.y,z:hit.z,depth:Math.max(0,p.x-106.68)}})
 net.material.opacity=.43
}

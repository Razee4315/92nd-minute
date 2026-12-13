import * as T from 'three'
import {Vector3 as V} from 'three'
import {canvas,mesh,scene} from './stage'
import {upper,section,crush} from './strike'
import {R} from './play'

const tau=2*Math.PI
const leather=canvas(512,512),knit=canvas(256,256)
let seed=987
export const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
leather.ctx.fillStyle='#babeae';leather.ctx.fillRect(0,0,512,512)
for(let y=0;y<512;y+=3)for(let x=0;x<512;x+=3){
 const c=leather.ctx
 c.fillStyle='hsl(0 0% '+(49+random()*43)+'%)'
 c.fillRect(x,y,2,2)
}
for(let x=0;x<256;x+=8)for(let y=0;y<256;y+=8){
 const c=knit.ctx
 c.fillStyle='#999';c.fillRect(x,y,8,8)
 c.strokeStyle='#d9d9d9';c.lineWidth=3
 c.beginPath();c.moveTo(x,y);c.lineTo(x+4,y+6);c.lineTo(x+8,y);c.stroke()
}
for(const {tex} of [leather,knit]){
 tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=8;tex.colorSpace=T.NoColorSpace
}
knit.tex.repeat.set(3,5)
function material(color:number,texture=leather.tex,bumpScale=.00055){
 return new T.MeshStandardMaterial({color,roughness:.55,bumpMap:texture,bumpScale,side:T.DoubleSide})
}
const dark=material(0x15202a),upperMat=material(0xe5ed32),trim=material(0xafbc18),thread=material(0x323d24,knit.tex)
const sock=material(0x103899,knit.tex,.0014),cuff=material(0x17377c,knit.tex)
sock.map=knit.tex;cuff.map=knit.tex
upperMat.map=leather.tex
upperMat.color.multiplyScalar(1.07)
thread.map=knit.tex
function surface(parent:T.Object3D,mat:T.Material,u:number,v:number,point:(i:number,j:number)=>V){
 const pts:number[]=[],uv:number[]=[],ids:number[]=[]
 for(let j=0;j<=v;j++)for(let i=0;i<=u;i++){
   const k=pts.length/3
   pts.push(...point(i,j).toArray());uv.push(i/u,j/v)
   if(i&&j)ids.push(k-u-2,k-u-1,k,k-u-2,k,k-1)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ids);g.computeVertexNormals()
 const o=mesh(g,mat,0,0,0,parent);o.castShadow=true;o.receiveShadow=true
 return o
}
function line(parent:T.Object3D,pts:number[][],r:number,mat:T.Material){
 const curve=new T.CatmullRomCurve3(pts.map(p=>new V(...p)))
 return mesh(new T.TubeGeometry(curve,Math.max(10,pts.length*3),r,6),mat,0,0,0,parent)
}
export function shoes(bones:T.Bone[]){
 const parts:T.Group[]=[]
 for(const b of [4,10]){
   const foot=new T.Group(),calf=new T.Group()
   bones[b].add(foot);bones[b-1].add(calf);parts.push(foot,calf)
   surface(foot,upperMat,48,upper.length-1,(i,j)=>section(j,i*tau/48))
   surface(foot,dark,40,upper.length-1,(i,j)=>{
     const [z,w]=upper[j],a=i*tau/40
     return new V(Math.cos(a)*w*1.016,-.061+.009*Math.sin(a)+.014*Math.max(0,(z-.166)/.046),.99*z)
   })
   for(let i=0;i<26;i++){
     const y=.047-(i%2)*.003
     const a=i*tau/26
     mesh(new T.SphereGeometry(.004,6,4),cuff,.041*Math.cos(a),y,.047*Math.sin(a)-.012,foot)
   }
   const collar=mesh(new T.TorusGeometry(.041,.006,8,40),dark,0,.048,-.012,foot)
   collar.rotation.x=Math.PI/2;collar.scale.y=1.19
   for(const side of [-1,1]){
     for(const z of [-.046,-.015,.088,.123,.159]){
       const stud=mesh(new T.CylinderGeometry(.009,.006,.016,7),trim,.028*side,-.074,z,foot)
       stud.rotation.x=-.11
     }
     for(let l=0;l<4;l++){
       const z=.01+l*.017
       line(foot,[[side*.042,.003,z],[side*.044,-.016,z-.025],[side*.041,-.038,z-.047],[side*.04,-.055,z-.05]],.00084,trim)
     }
     line(foot,[[side*.04,.014,-.04],[side*.045,-.01,.006],[side*.04,-.009,.069],[side*.046,-.017,.12],[side*.049,-.026,.158],[side*.025,-.036,.201]],.0013,trim)
     for(let i=0;i<7;i++){
       const z=.043+i*.013,h=.064-z*.59
       line(foot,[[.021*side,h-.004,z],[0,h+.001,z+.006],[-.021*side,h-.012,z+.013]],.00205,thread)
       const eye=mesh(new T.TorusGeometry(.0031,.0009,5,12),dark,.021*side,h-.005,z,foot)
       eye.rotation.x=1
     }
     line(foot,[[0,.042,.042],[side*.029,.055,.013],[side*.036,.045,.023],[0,.043,.043],[side*.031,.03,.064],[side*.044,.004,.095]],.0019,thread)
   }
   for(let i=0;i<5;i++){
     const z=.135+i*.011
     line(foot,[[-.042,-.017,z],[0,-.003-i*.002,z+.003],[.042,-.017,z]],.00072,trim)
   }
   surface(calf,sock,64,105,(i,j)=>{
      const a=i*tau/64,u=j/105
      const w=.038+.033*Math.sin(Math.max(0,u-.19)*2.28)+.001*Math.sin(73*u+1.3*Math.cos(3*a))+.0006*Math.cos(32*a)
      return new V(w*Math.sin(a),-.443+.349*u,w*1.08*Math.cos(a)-u*.007)
   })
   for(const [y,r,color] of [[-.111,.075,0x132760],[-.124,.075,0xfed333],[-.14,.075,0xb01230]]){
     const ring=mesh(new T.CylinderGeometry(r,r,.012,40),material(color,knit.tex),0,y,-.007,calf);ring.scale.z=1.083
   }
 }
 return (visible:boolean)=>parts.forEach(g=>g.visible=visible)
}
// Project the faces of a truncated icosahedron onto the ball. Recess
// each rim to leave a real channel for stitching between the panels.
const bladder=new T.Group(),panels=new T.Group()
scene.add(bladder);bladder.add(panels)
mesh(new T.SphereGeometry(R-.0011,80,48),material(0x48454a),0,0,0,panels)
const base=new T.IcosahedronGeometry(1,0).getAttribute('position')
const points:V[]=[],faces:V[][]=[]
for(let i=0;i<base.count;i+=3){
 const tri=[0,1,2].map(j=>{
   const a=new V().fromBufferAttribute(base,i+j)
   const p=points.find(b=>b.equals(a));if(!p)points.push(a)
   return p||a
 })
 const hex:V[]=[]
 tri.forEach((p,j)=>{const q=tri[(j+1)%3];hex.push(p.clone().lerp(q,1/3),p.clone().lerp(q,2/3))})
 faces.push(hex)
}
for(const p of points){
 const u=new V(0,1,0).cross(p).normalize(),v=p.clone().cross(u)
 const angle=(q:V)=>Math.atan2(q.dot(v),q.dot(u))
 faces.push(points.filter(q=>q!==p&&q.distanceTo(p)<1.1).sort((a,b)=>angle(a)-angle(b)).map(q=>p.clone().lerp(q,1/3)))
}
const white=material(0xe7e8dc),navy=material(0x172338),red=material(0xce4028)
for(const mat of [white,navy,red]){
 mat.onBeforeCompile=shader=>{
   shader.vertexShader='varying vec3 localP;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlocalP=position;')
   shader.fragmentShader='varying vec3 localP;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
     #include <color_fragment>
     vec3 d=sin(localP*3150.);
     diffuseColor.rgb*=.93+.062*(d.x*d.y+d.z*d.y);
   `)
 }
}
faces.forEach((face,k)=>{
 const center=face.reduce((a,b)=>a.add(b),new V()).divideScalar(face.length)
 const radius=[0,.18,.36,.54,.72,.87,.95,.976,.986]
 surface(panels,k<20?white:k%4===0?red:navy,face.length*10,radius.length-1,(i,j)=>{
   const a=Math.floor(i/10)%face.length
   const edge=face[a].clone().lerp(face[(a+1)%face.length],(i%10)/10)
   return center.clone().lerp(edge,radius[j]).normalize().multiplyScalar(R-[0,0,0,0,0,0,.00006,.00028,.00085][j])
 })
})
export function matchBall(show:boolean,p:V,q:T.Quaternion,t:number){
 bladder.visible=show
 if(!show)return
 bladder.position.copy(p);panels.quaternion.copy(q)
 const c=crush(t)
 bladder.scale.set(1-c,1,1+c*.58)
}

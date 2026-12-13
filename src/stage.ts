import * as T from 'three'
export const scene=new T.Scene()
export const camera=new T.PerspectiveCamera(36,1,.05,300)
export const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true})
document.body.append(renderer.domElement)
scene.background=new T.Color(0x0c1621)
scene.add(new T.HemisphereLight(0xfffaff,0x839382,1.75))
const sun=new T.DirectionalLight(0xfffaff,2)
sun.position.set(40,70,50);scene.add(sun)
export function mesh(g:T.BufferGeometry,m:T.Material,x=0,y=0,z=0,parent:T.Object3D=scene){
 const o=new T.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o
}
export function box(x:number,y:number,z:number,w:number,h:number,d:number,color:number){
 return mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color}),x,y,z)
}
export function canvas(w:number,h:number){
 const c=document.createElement('canvas');c.width=w;c.height=h
 const ctx=c.getContext('2d')!,tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace
 return {ctx,tex}
}
const {ctx:c,tex}=canvas(4096,2560)
c.scale(4096/120,2560/75);c.translate(7.5,37.5)
c.fillStyle='#367736';c.fillRect(-8,-38,121,76)
for(let i=0;i<20;i++){
 c.fillStyle=i%2?'#478c3e':'#3b7e38';c.fillRect(i*5.25,-34,5.26,68)
}
c.strokeStyle=c.fillStyle='#ecf4e5';c.lineWidth=.115
function arc(x:number,y:number,r:number,a=0,b=Math.PI*2){
 c.beginPath();c.arc(x,y,r,a,b);c.stroke()
}
c.strokeRect(0,-34,105,68);c.beginPath();c.moveTo(52.5,-34);c.lineTo(52.5,34);c.stroke()
arc(52.5,0,9.15);arc(52.5,0,.1)
for(let i=0;i<2;i++){
 c.strokeRect(0,-20.16,16.5,40.32);c.strokeRect(0,-9.16,5.5,18.32)
 arc(11,0,.1);arc(11,0,9.15,-.925,.925);arc(0,-34,1,0,Math.PI/2);arc(0,34,1,-Math.PI/2,0)
 c.translate(105,0);c.scale(-1,1)
}
tex.anisotropy=8
mesh(new T.PlaneGeometry(120,75),new T.MeshStandardMaterial({map:tex}),52.5).rotation.x=-Math.PI/2
for(const x of [0,105]){
 for(const z of [-3.66,3.66])box(x,1.22,z,.12,2.44,.12,0xffffff)
 box(x,2.5,0,.12,.12,7.44,0xffffff)
}
const net=new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1.9,2.44,7.32)),new T.LineBasicMaterial({color:0xffffff}))
net.position.set(105.95,1.22,0);scene.add(net)
export const football=mesh(new T.IcosahedronGeometry(.11,3),new T.MeshStandardMaterial({color:0xffffff}))
export function shadow(size:number){
 const {ctx,tex}=canvas(64,64), gradient=ctx.createRadialGradient(32,32,0,32,32,32)
 gradient.addColorStop(0,'#000b');gradient.addColorStop(1,'#0000');ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64)
 const o=mesh(new T.PlaneGeometry(size,size*.6),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}))
 o.rotation.x=-Math.PI/2;return o
}


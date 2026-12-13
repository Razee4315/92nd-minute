import * as T from 'three'
import {players,position,velocity} from './play'
import {mesh,scene,shadow} from './stage'
export const team=players.map(p=>{
 const root=new T.Group();scene.add(root)
 const kit=new T.MeshStandardMaterial({color:Math.abs(p.id)===1?0xeaae28:p.id>0?0x173288:0xffffff})
 const shade=shadow(1.6)
 mesh(new T.CapsuleGeometry(.17,.36),kit,0,1.16,0,root)
 mesh(new T.SphereGeometry(.135),new T.MeshStandardMaterial({color:0x995436}),0,1.61,0,root)
 const legs=[1,-1].map(s=>{
   const l=new T.Group();l.position.set(.1*s,.89,0);root.add(l)
   mesh(new T.CapsuleGeometry(.075,.72),kit,0,-.43,0,l)
   mesh(new T.CapsuleGeometry(.06,.5),kit,.23*s,1.16,0,root)
   return l
 })
 return (t:number)=>{
   const v=velocity(p,t);root.position.copy(position(p,t));root.rotation.y=Math.atan2(v.x,v.z)
   shade.position.copy(root.position).y=.01
   legs[0].rotation.x=-(legs[1].rotation.x=Math.sin(t*12+p.id)*Math.min(.68,.1*v.length()))
 }
})

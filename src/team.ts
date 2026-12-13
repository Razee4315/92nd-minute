import * as T from 'three'
import {Vector3 as V} from 'three'
import {players,position,velocity,smooth,clamp,hits,ball,flights,type Player} from './play'
import {model} from './model'
import {scene,shadow} from './stage'
import gait from '../data/gait.json'

const floor=new V(0,-1,0),up=new V(0,1,0)
function gaitSample(phase:number){
 const f=((phase%1)+1)%1*gait.length,i=Math.floor(f)%gait.length
 return gait[i].map((v,j)=>T.MathUtils.lerp(v,gait[(i+1)%gait.length][j],f%1))
}
// Integrate cadence once so seeking in either direction gives identical feet.
function cadence(p:Player){
 const cycles=[p.id*.137]
 for(let i=1;i<=1800;i++){
   const speed=velocity(p,i/100-15).length()
   cycles.push(cycles[i-1]+Math.min(2.14,.44+Math.sqrt(speed)*.565)/100)
 }
 return (t:number)=>{
   const f=(t+15)*100,i=Math.floor(f)
   return T.MathUtils.lerp(cycles[i],cycles[i+1],f-i)
 }
}
export const team=players.map(p=>{
 const {root,bones}=model(p);scene.add(root);root.castShadow=true;root.receiveShadow=true
 const size=root.scale.x,phaseAt=cadence(p)
 const shade=shadow(1.25),keeper=p.id===-1
 const contacts=hits.filter(h=>h.id===p.id)
 function limb(i:number,a:V,b:V,length:number){
   const v=b.clone().sub(a)
   bones[i].position.copy(a)
   bones[i].scale.y=v.length()/length
   bones[i].quaternion.setFromUnitVectors(floor,v.normalize())
 }
 return (t:number)=>{
   const v=velocity(p,t),speed=v.length(),run=clamp(speed/6),loc=position(p,t)
   const dive=keeper?smooth((t-.255)/.565):0
   const lift=keeper?Math.sin(clamp((t-.25)/.64)*Math.PI):0
   const celebrate=p.id>1?smooth((t-.67-(p.id%5)*.13)/.6)*(p.id===10?1:.56+.35*Math.sin(p.id*4)):0
   const target=ball(t).p.sub(loc)
   const heading=keeper?(-Math.PI/2+Math.atan2(-target.z,Math.max(5,-target.x))*.65):Math.atan2(v.x,v.z)
   const local=(vec:V)=>vec.applyAxisAngle(up,-heading)
   const look=local(target.clone())
   let phase=phaseAt(t)
   const kick=contacts.find(k=>Math.abs(k.t-t)<.42)
   const delta=kick?t-kick.t:1
   const blend=1-smooth((Math.abs(delta)-.08)/.26)
   if(kick){
     const shift=(kick.side===1?0:.5)-phaseAt(kick.t)
     phase+=(shift-Math.round(shift))*(1-smooth((Math.abs(delta)-.1)/.31))
   }
   const sample=gaitSample(phase)
   const height=.877+(sample[0]-17.45)*.052*run-.065*blend-(keeper?.13:0)
   const hip=new V(0,height,0)
   root.position.copy(loc);root.rotation.set(0,heading,dive*1.47,'YXZ')
   root.position.y=dive*(.267-height*Math.cos(dive*1.47))*size+.14*lift
   shade.position.copy(loc).y=.008
   const body=bones[0]
   body.position.copy(hip)
   body.rotation.set(.06+run*.16+blend*.12,(sample[10]||0)*1.8+blend*(kick?.side??0)*.23,-sample[10]*run,'YXZ')
   const point=(x:number,y:number,z:number)=>new V(x,y,z).applyQuaternion(body.quaternion).add(hip)
   bones[1].position.copy(point(0,.674,.053))
   bones[1].rotation.set(.07+clamp(1-look.length()/5)*.33,T.MathUtils.clamp(Math.atan2(look.x,look.z),-.97,.97),0,'YXZ')
   const rate=(phaseAt(t+.005)-phaseAt(t-.005))*100
   for(const j of [0,1]){
     const dir=j? -1:1,leg=2+j*6,arm=leg+3
     const cycle=phase+j*.5,age=cycle-Math.round(cycle),m=gaitSample(cycle)
     const stance=Math.min(.23,.31*size*rate/Math.max(speed,1))
     const swing=smooth((Math.abs(age)-stance)/.13)
     const plant=position(p,t-age/rate).sub(loc).divideScalar(size)
     const ankle=local(plant).add(new V(dir*(keeper?.24:.105),.085,0))
     const air=Math.max(0,(m[2]+15.95)*.046)*(.27+run*.8)
     ankle.lerp(new V(dir*.115,.085+air,Math.max(-.695,m[3]*.069)*(.32+.78*run)),swing)
     let toe=clamp(air*3)*.78*swing,twist=0
     if(kick&&kick.side===-dir){
       const out=flights[hits.indexOf(kick)].initial.clone().setY(0).normalize()
       const aim=local(out)
       twist=Math.atan2(aim.x,aim.z)*blend
       const contact=local(kick.p.clone().sub(loc)).divideScalar(size)
       contact.addScaledVector(aim,-(.191+.105/size))
       const wind=Math.sin(Math.PI*.5*clamp(-delta/.165))
       const follow=Math.sin(Math.PI*.5*clamp(delta/.165))
       contact.y=.089+(kick.t===0?.48:.24)*wind+(kick.t===0?.39:.19)*follow
       contact.addScaledVector(aim,follow*.96-wind*1.27)
       ankle.lerp(contact,blend);toe*=1-blend
     }
     if(dive)ankle.lerp(new V(dir*.18,.03,dir*.31),dive)
     const a=hip.clone().add(new V(dir*.092,0,0))
     const diff=ankle.clone().sub(a),len=diff.length()
     if(len>.922)ankle.copy(a).addScaledVector(diff,.922/len)
     const axis=diff.normalize()
     const bend=new V(dir*.12,0,1)
     bend.addScaledVector(axis,-bend.dot(axis)).normalize()
     const knee=a.clone().lerp(ankle,.5).addScaledVector(bend,Math.sqrt(Math.max(.001,.425**2-len*len*.25)))
     limb(leg,a,knee,.425);limb(leg+1,knee,ankle,.425)
     bones[leg+2].position.copy(ankle)
     bones[leg+2].rotation.set(toe,twist,0,'YXZ')
     const shoulder=point(dir*.209,.462,0)
     const reach=keeper?1:Math.max(blend*.75,celebrate)
     const upper=new V(dir*(Math.abs(m[4])+.12),m[5],m[6]*run)
     const lower=new V(dir*m[7]*run,m[8]*run-.57*(1-run),m[9])
     upper.lerp(keeper?new V(dir*(.76-.68*dive),-.7+dive*1.7,.25):new V(dir,-.24+celebrate*(.61+dir*.25),.08),reach)
     lower.lerp(keeper?new V(dir*(.24-.28*dive),-.31+dive*1.3,.68):new V(dir,.02+celebrate*.27,.29),reach)
     const elbow=shoulder.clone().addScaledVector(upper.normalize(),.302)
     const hand=elbow.clone().addScaledVector(lower.normalize(),.264)
     limb(arm,shoulder,elbow,.302);limb(arm+1,elbow,hand,.264)
     bones[arm+2].position.copy(hand);bones[arm+2].quaternion.copy(bones[arm+1].quaternion)
   }
 }
})

import {Vector3 as V} from 'three'
import {ball,clamp,smooth,R} from './play'
// Longitudinal sections of the upper. Each row is z, half-width, bottom, top.
export const upper=[
 [-.077,.004,-.045,.024],[-.072,.025,-.061,.042],[-.056,.04,-.064,.056],
 [-.025,.045,-.065,.057],[.002,.044,-.066,.052],[.035,.042,-.065,.042],
 [.069,.044,-.064,.025],[.105,.05,-.064,.006],[.135,.054,-.064,-.003],
 [.165,.051,-.063,-.008],[.187,.042,-.059,-.012],[.202,.029,-.054,-.017],
 [.21,.014,-.047,-.023],[.212,0,-.035,-.035]
]
export const tilt=-.17
const forward=new V(0,0,1),side=new V(1,0,0)
export function section(row:number,angle:number){
 const [z,w,b,h]=upper[row]
 const a=Math.sin(angle)
 return new V(Math.cos(angle)*w,(h+b)*.5+(h-b)*.5*Math.sign(a)*Math.abs(a)**.74,z)
}
export const tip=new V()
for(let j=0;j<upper.length;j++)for(let i=0;i<48;i++){
 const v=section(j,i*Math.PI/24).applyAxisAngle(side,tilt)
 if(v.z>tip.z)tip.copy(v)
}
export const crush=(t:number)=>.067*(1-smooth(Math.abs(t)/.009))
export const strike=ball(0).p
// Place the supporting plane of the toe exactly on the ball at t=0.
// World X backswing and follow-through remain independent of playback rate.
export function leftAnkle(t:number,scale:number){
 const s=t<0?.066:.081
 const travel=s*15.4*Math.tanh(t/s)
 const lift=(t<0?.37:.29)*Math.sin(clamp(Math.abs(t)/.133)*Math.PI/2)**2
 return strike.clone().add(new V(-R*(1-crush(t))-tip.z*scale+travel,lift-tip.y*scale,tip.x*scale-.45*t))
}

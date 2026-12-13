import {Vector3 as V,MathUtils} from 'three'
import {camera} from './stage'
import {players,position,ball,clamp,smooth} from './play'
import {sample,type Cut} from './cut'
import {strike} from './strike'

export const orbit={yaw:.235,pitch:.205,radius:.87}
export function shoot(c:Cut,p:V,frozen=false){
 const {s,t,shot}=c,phone=clamp((1.29-camera.aspect)/.7)
 const look=p.clone(),eye=camera.position
 let fov=37,focus=p.clone(),aperture=7
 if(shot===1){
   const runner=position(players[0],t)
   const rise=smooth(s/4.3)
   eye.copy(runner).add(new V(2.22-3.6*rise,.24+.65*rise,4.9+1.35*rise))
   look.copy(runner).lerp(p,.49).add(new V(.4,.82,0));focus.copy(look)
   fov=36+phone*15
 }else if(shot===2){
   const u=smooth((s-4.3)/6.2)
   const center=ball(t-.35).p.lerp(ball(t+.35).p,.5)
   eye.set(28+u*39,3.4+u*15,14.3+u*2)
   look.copy(center).add(new V(2.6,1.3,0))
   look.lerp(p,phone*.65)
   fov=37+phone*9
   aperture=2.8
 }else if(shot===3){
   const u=smooth((s-11.45)/5.6)
   const offset=1.32+6.2*(1-u)
   eye.copy(p).add(new V(.88-1.75*(1-u),.13+.12*(1-u),offset))
   look.y=.22+.41*(1-u)
   fov=29+phone*11
   aperture=12
 }else if(shot===4){
   const distance=clamp(Math.abs(t)/.078)
   const close=1-smooth(distance)
   const a=frozen?orbit.yaw:.235-(s-18.8)*.20
   const h=frozen?orbit.pitch:.205-.047*(s-18.8)
   const d=(frozen?orbit.radius:.97+distance*.78)*(1+phone*.11)
   look.x-=.113+.16*distance
   look.y+=.011
   eye.setFromSphericalCoords(d,Math.PI/2-h,a).add(look)
   focus.copy(p).add(new V(-.105,.002,.017))
   fov=27+phone*22+distance*12
   aperture=18+close*5
 }else if(shot===5){
   const u=smooth((s-19.5)/2.31)
   eye.copy(p).add(new V(-.72-.85*smooth((s-19.53)/.93),.12+u*.23,.055+(.13-.17*phone)*u))
   look.y+=.003+.05*u
   fov=34+phone*14;aperture=10-4*u
 }else if(shot===6){
   const u=smooth((s-21.81)/1.11)
   eye.set(103.1+u*1.7,1.71-.39*u,-.45)
   look.copy(p).lerp(new V(104.4,1,-2.45),.19*(1-phone))
   fov=35+phone*22;aperture=8
 }else if(shot===7){
   const u=smooth((s-22.92)/2.25)
   eye.set(106.25-u*.4,.51+u*.03,-1.7)
   look.copy(p).lerp(new V(106.95,.65,-3.1),.15*(1-phone))
   fov=38+phone*13
   aperture=10
 }else{
   const u=smooth((s-25.17)/1.08)
   const hero=position(players[3],t)
   look.copy(hero).add(new V(.47,1.36,0));focus.copy(look)
   eye.copy(hero).add(new V(3.2-u*2.9,.55+u*.64,6.1+u*3))
   fov=40+phone*12
   aperture=4
 }
 const sway=frozen||matchMedia('(prefers-reduced-motion: reduce)').matches?0:Math.min(1,eye.distanceTo(look)/5)
 eye.y+=sway*(.015*Math.sin(6.5*s)+.006*Math.cos(17*s))
 eye.x+=sway*.02*Math.sin(s*5)
 camera.fov=fov*(1+.0035*Math.sin(s*2.24)*sway)
 camera.lookAt(look);camera.rotateZ(.002*sway*Math.sin(s*5))
 camera.updateProjectionMatrix()
 return {focus,aperture,fade:1-smooth((s-25.86)/.39),bars:camera.aspect>1.2?Math.max(0,.5-camera.aspect/4.78):.026}
}

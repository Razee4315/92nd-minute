import * as T from 'three'
import {start,ball,clamp,smooth} from './play'
import {renderer,camera,scene,football,shadow} from './stage'
import {moveLights} from './stage'
import {render} from './lens'
import {team} from './team'
const shade=shadow(.5)
function resize(){
 renderer.setSize(innerWidth,innerHeight)
 camera.aspect=innerWidth/innerHeight
}
resize();window.onresize=resize
function broadcast(t:number,p:T.Vector3){
 const focus=ball(Math.min(1.8,t+.24)).p.clone().lerp(ball(t-.24<start?start:t-.24).p,.5)
 if(t< -5.1){
   camera.position.set(focus.x*.74+9,14,focus.z*.58+29)
   camera.lookAt(focus.x+2,0,focus.z-1)
   camera.fov=35
 }else if(t< -1.43){
   camera.position.set(focus.x-6,1.6,focus.z+9)
   camera.lookAt(focus.x+1.7,.9,focus.z)
   camera.fov=29
 }else{
   const u=smooth((t+1.45)/1.5),s=smooth((t+.1)/1.05)
   camera.position.set(82+u*1+s*5,5.2,9.5-s*4)
   camera.lookAt(94+u*2+s*8,1.05,-9+u*6.6)
   camera.fov=39-u*5-s*15
 }
 camera.updateProjectionMatrix()
}
function draw(t:number){
 const {p,q}=ball(t);football.position.copy(p);football.quaternion.copy(q)
 shade.position.copy(p).y=.011
 team.forEach(update=>update(t))
 broadcast(t,p)
 moveLights(p);render(t,p,ball(t).v)
}
const query=new URLSearchParams(location.search)
let time=Number(query.get('t')??start)
const zero=performance.now()
function frame(now:number){
 if(!query.has('t'))time=start+((now-zero)/1000)%15
 draw(time)
 if(!query.has('t'))requestAnimationFrame(frame)
}
Object.assign(window,{draw})
frame(zero)

import {ball,position,players} from './play'
import {renderer,camera,football,shadow,moveLights} from './stage'
import {render,quality,level} from './lens'
import {team} from './team'
import {direct} from './cameras'
import {state,select,update} from './ui'
const shade=shadow(.5)
const query=new URLSearchParams(location.search)
const fixed=query.has('t')
function resize(){
 const ratio=fixed?1:Math.min([.74,1,1.5][quality],devicePixelRatio,Math.sqrt([750000,1320000,2200000][quality]/(innerWidth*innerHeight)))
 renderer.setPixelRatio(ratio);renderer.setSize(innerWidth,innerHeight)
 camera.aspect=innerWidth/innerHeight
}
resize();window.onresize=resize
function draw(t:number,view=state.view){
 const {p,q,v}=ball(t)
 football.position.copy(p);football.quaternion.copy(q)
 shade.position.copy(p).y=.011
 team.forEach(fn=>fn(t))
 direct(t,p,view);moveLights(p);render(t,view===0&&t>1.09||view===2?position(players[3],t).setY(1):p,v)
}
function seek(t:number,view=0){
 state.playing=false;state.t=t;select(view);update(0);draw(t,view)
}
if(fixed){
 Object.assign(window,{draw:seek})
 state.playing=false;state.t=Number(query.get('t'))
 select(Number(query.get('view')??0))
}
let last=0,slow=0,previous=''
async function startMatch(){
 await Promise.all(['/crowd.webp','/grass.webp'].map(url=>{
   const image=new Image();image.src=url;return image.decode()
 }))
 await document.fonts.ready
 update(0);draw(state.t)
 requestAnimationFrame(frame)
}
function frame(now:number){
 const dt=last?(now-last)*.001:0
 last=now
 if(!fixed&&quality>0&&state.playing&&dt<.4){
   slow=Math.max(0,slow+(dt>.023?1:-.6))
   if(slow>28){level(quality-1);resize();slow=0}
 }
 update(document.hidden&&!fixed?0:Math.min(dt,.25))
 const key=[state.view,state.t,innerWidth,innerHeight,quality].join()
 if(key!==previous||state.view===4&&!fixed){draw(state.t);previous=key}
 requestAnimationFrame(frame)
}
void startMatch()

import assert from 'node:assert/strict'
import {ball,passes,hits,pitch,players,position,velocity,shot,flights} from './src/play'
for(const [i,e] of passes.entries()){
 const pair=[6,9,10][i]
 for(const j of [0,1]){
   const t=e.t+j*e.duration!, h=hits[pair+j],target=pitch(j?e.end!:e.start)
   const error=ball(h.t).p.distanceTo(target)
   console.log('pass',i+1,t,'delta',Math.abs(h.t-t),'s',error,'m')
   assert.ok(Math.abs(h.t-t)<.05&&error<=.5)
 }
}
for(const [i,f] of flights.entries()){
 const delta=f.frames[Math.ceil(f.duration*240)].p.distanceTo(hits[i+1].p)
 assert.ok(delta<.005,'kick '+i+' '+delta)
}
assert.ok(ball(shot.duration).p.distanceTo(pitch(shot.end))<.001)
for(const f of shot.freeze_frame)assert.ok(players.some(p=>position(p,0).distanceTo(pitch(f.location).setY(0))<.001&&f.teammate===(p.id>0)))
for(const p of players){
 let max=0,acc=0
 for(let t=-13.2;t<1.8;t+=.01){
   max=Math.max(max,velocity(p,t).length())
   acc=Math.max(acc,velocity(p,t+.01).distanceTo(velocity(p,t))*100)
 }
 assert.ok(max<=9.5); console.log(p.id,max.toFixed(2),acc.toFixed(2))
}
console.log('shot km/h',flights.at(-1)!.initial.length()*3.6,ball(shot.duration).v.length()*3.6)


// Run with node --import tsx tools/high-pass.mjs
// Reconstruct Ibrahim’s high pass to Saqlain from the rainy night match.
// Observed launch and contact coordinates, times and speed are rounded to 0.001.
// Velocity, facing, cycle and stride are fitted, not the original runner history.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match } from '../src/match.ts'
import { loadRig } from './pose-lab-rig.mjs'
import { replayCases } from './pose-lab-replay.mjs'

function nightClaim() {
  const m = new Match(2,0,'4-3-3',true,false,4.19515326366049)
  const spot = new V(42.813,.11,1.087)
  const contact = new V(13.410,1.339,-4.952)
  const end = new V(13.099,0,-5.016)
  const face = contact.clone().sub(end).setY(0).normalize()
  const passSpot = spot.clone().addScaledVector(contact.clone().sub(spot).setY(0).normalize(),31.73563957)
  const h = 1/60
  Object.assign(m,{
    time:140.451-121*h,half:2,phase:'play',surface:'wet grass',scenes:true,
    owner:-1,lastTouch:6,kickerTeam:0,possession:0,target:9,control:9,
    flight:0,strikeAt:138.434,shot:false,pending:null,passSpot,
    intendedPass:true,lastDelivery:'through',prevPasser:6,setTaker:-1,
  })
  m.offside.clear()
  for(const q of m.players) q.pos.set(65+q.i,0,12)
  m.ball.p.copy(spot)
  m.ball.v.set(-18.204951599870334,10.729899191203895,-3.739064133306697)
  Object.assign(m.ballSpin,{side:0,top:-.95,rate:1,roll:-2.85,knuckle:0})
  const p = m.players[9]
  p.face.copy(face)
  p.vel.set(5.204245517558599,0,1.0709701386615778)
  Object.assign(p,{
    kick:132.751,claimAt:-9,claim:'',wantX:face.x*2.4271946,wantZ:face.z*2.4271946,cycle:.33,
  })
  const trace = []
  // Passive observation only. Neither the claim nor its resolution is forced.
  const meets = m.meets.bind(m)
  let beforeMeet = null
  m.meets = (actor,dt,reach) => {
    if (actor===p) beforeMeet = {part:actor.claim,claimAt:actor.claimAt,height:m.ball.p.y}
    return meets(actor,dt,reach)
  }
  for (let j=1;j<=121;j++) {
    m.time = 140.451+(j-121)*h
    p.pos.copy(end).addScaledVector(p.vel,(j-121)*h)
    beforeMeet=null
    m.fly(h)
    trace.push({
      j,t:m.time,at:p.pos.toArray(),pace:p.vel.length(),vel:p.vel.toArray(),
      heading:Math.atan2(p.face.x,p.face.z),claim:p.claim,claiming:p.claim?m.time-p.claimAt:-9,
      watch:m.ball.p.toArray(),velocity:m.ball.v.toArray(),kicking:m.time-p.kick,
      owner:m.owner,trap:p.trap,trapHeight:p.trapHeight,beforeMeet,
    })
    if(m.owner!==-1) break
  }
  m.meets=meets
  return {m,p,trace}
}

const {m,p,trace}=nightClaim()
const last=trace.at(-1)
assert.equal(last.j,121)
assert.equal(m.owner,9)
assert.equal(last.beforeMeet.part,'thigh')
assert.equal(p.claim,'chest')
assert.equal(last.claiming,0)
assert.ok(m.ball.p.distanceTo(new V(13.410,1.339,-4.952)) < .0005)
assert.ok(Math.abs(m.ball.v.length()-4.868)<.0005)

// The camera did not save the exact cadence or gait phase. Cover all
// possible positions of the contact tick inside a 1, 2, 3 or 4 tick frame.
// Also ask the pose to respond to an earlier warning at thigh height.
function makeTape({hop,offset,yaw,phase,forecast}) {
  const heading=last.heading+yaw*Math.PI/180
  const cycleRate=.62+.536*Math.sqrt(last.pace)
  return trace.slice(-32).filter(f=>{
    const gap=last.j-f.j
    return !gap || (gap>=offset && (gap-offset)%hop===0)
  }).map(f=>{
    const age=last.t-f.t, hit=f.j===last.j
    const early=!hit && forecast && age<=forecast
    return {
      at:new V(...f.at),clock:f.t,watch:new V(...f.watch),velocity:new V(...f.velocity),
      face:new V(Math.sin(heading),0,Math.cos(heading)),heading,pace:f.pace,
      idle:0,cycle:211+phase-age*cycleRate,seed:5.1,bank:0,
      lead:hit,carried:hit,approach:hit?0:1,trap:f.trap,trapHeight:f.trapHeight,
      claim:early?'thigh':f.claim,claiming:early?-age-1/60:f.claiming,
      kicking:f.kicking,tap:hit?0:undefined,header:-9,blocking:-9,blockSide:0,
    }
  })
}
const small=process.argv.includes('--quick')
const phases=small?[.459,.75]:[.01,.125,.25,.375,.459,.5,.625,.75,.875]
const angles=small?[0,45]:[-65,-45,-20,0,20,45,65]
const spans=small?[4]:[1,2,3,4]
const rig=await loadRig([10])
const results=[], severe=[]
for (const forecast of [0,.315]) for (const hop of spans) for(let offset=1;offset<=hop;offset++)
 for (const yaw of angles) for(const phase of phases) {
  const spec={hop,offset,yaw,phase,forecast}
  const input={seed:results.length+1,n:10,i:9,mm:0,at:last.t,name:'Chest',tape:makeTape(spec)}
  const [row]=replayCases(rig,[input],{tail:1})
  const sample=row.samples.at(-1)
  const output={...spec,n:input.seed,mm:row.gap,part:row.part,turf:sample.turf,joint:row.joint,step:row.max}
  results.push(output)
  severe.push({input:{...input,mm:row.gap},output})
  severe.sort((a,b)=>Math.abs(b.output.mm)-Math.abs(a.output.mm))
  severe.length=Math.min(severe.length,8)
 }
const dir=process.env.HIGH_PASS_DIR
if(dir) {
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'trials.json'),JSON.stringify(results))
  writeFileSync(join(dir,'cases-high.json'),JSON.stringify(severe.map(v=>v.input)))
}
for(const forecast of [0,.315]){
  const cases=results.filter(row=>row.forecast===forecast)
  console.log(forecast?'Early thigh preparation':'Engine estimates',cases.length,
    'outside 15 mm',cases.filter(row=>Math.abs(row.mm)>15).length,
    'by region',Object.fromEntries([...new Set(cases.map(v=>v.part))].map(name=>[name,cases.filter(v=>v.part===name).length])),
    'largest',cases.sort((a,b)=>Math.abs(b.mm)-Math.abs(a.mm)).slice(0,2))
}
if(process.argv.includes('--strict')){
  assert.ok(results.every(r=>Math.abs(r.mm)<=15 && /Spine|Clavicle/.test(r.part)),'missed the shirt on a high pass')
  assert.ok(results.every(r=>r.step<44 && r.turf>=-2),'check ankle, sole and joint limits')
}

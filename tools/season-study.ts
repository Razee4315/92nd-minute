// Trace every scoring chance. The trace only reads simulation state.
//   node_modules/.bin/tsx tools/season-study.ts 94,92,93 90 endurance
// Match length, pacing and source root are CLI inputs so older snapshots
// can be measured in separate processes with the same test script.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const [digits='94,92,93',length='90',cadence='endurance',src='src',out='.capture/season'] = process.argv.slice(2)
const seedList=digits.split(',').map(Number)
const minutes=Number(length)
assert.ok([2,4,6,10,90].includes(minutes))
assert.ok(cadence==='endurance'||Number(cadence)>=15)
const mod=(name:string)=>import(pathToFileURL(resolve(src,name+'.ts')).href)
const {Match,neutral}=await mod('match')
const {stepPicture}=await mod('matchStep')
mkdirSync(out,{recursive:true})
const round=(x:number)=>Math.round(x*1000)/1000
const shapes=['4-3-3','4-4-2','3-5-2']
const len=(x:number,z:number)=>Math.hypot(x,z)
for(const seed of seedList) {
  const shape=process.env.SHAPE??shapes[Math.floor(seed)%3],difficulty=+(process.env.LEVEL??Math.floor(seed)%3)
  const m=new Match(minutes,difficulty,shape,true,!!(seed%2),seed)
  m.scenes=true
  if(process.env.SOIL==='1')m.surface='soil'
  const start=performance.now(), shots:any[]=[], goals:any[]=[], restarts:Record<string,number>={}
  const timers={play:0,held:0,unclaimed:0,stoppage:0,keeper:0}
  let frames=0, ticks=0, step=0,owed=0,prevT=0,prevOwner=-1,ownerSince=0,prevShot=m.lastShot
  let preceding='start',prevPass=-1,lastChange=-100,prevTeam=-1,lastPhase='',priorEvent=-99
  let live:any,delivery:any
  let shotInPlay=false
  const deliveries:any[]=[]
  let lastKick=-100, lastSave=-100, lastGoals=0, lastXg=0
  const attack=(d:number,x:number)=>d>0?105-x:x
  const after=()=>{
    ticks++
    step=m.time-prevT;prevT=m.time
    if(m.phase==='restart'&&m.phase!==lastPhase)restarts[m.restart]=(restarts[m.restart]??0)+1
    lastPhase=m.phase
    if(m.live){
      timers.play+=step
      if(m.owner>=0){timers.held+=step;if(!m.holder.role)timers.keeper+=step}
      else timers.unclaimed+=step
    }else timers.stoppage+=step
    if(m.owner!==prevOwner){
      if(m.owner>=0){
        if(m.holder.team!==prevTeam){lastChange=m.time;prevTeam=m.holder.team}
        ownerSince=m.time
      }
      prevOwner=m.owner
    }
    if(prevShot!==m.lastShot&&m.lastShot.by>=0) {
      prevShot=m.lastShot
      const p=m.players[prevShot.by],d=m.dir(p.team),g=m.players[(1-p.team)*11],b=m.shotOrigin
      const x=attack(d,b.x),z=b.z
      const rivals=m.players.filter((q:any)=>q.team!==p.team && q.role && !q.sentOff)
      const near=Math.min(50,...rivals.map((q:any)=>q.pos.distanceTo(p.pos)))
      const between=rivals.filter((q:any)=>attack(d,q.pos.x)<x&&Math.abs(q.pos.z)<10).length
      const xg=m.stats[0].xg+m.stats[1].xg
      live={id:shots.length,at:round(m.time),minute:round(m.clock/60),team:p.team,i:p.i,type:m.shotType,
        set:m.shotFromSet,dist:round(len(x,z)),x:round(x),z:round(z),height:round(b.y),
        angle:round(Math.abs(Math.atan2(z,x))),pressure:round(near),between,
        speed:round(m.ball.v.length()),vx:round(d*m.ball.v.x),vy:round(m.ball.v.y),vz:round(m.ball.v.z),
        aim:round(m.aim),xg:round(xg-lastXg),gk:[attack(d,g.pos.x),g.pos.z,g.recovery,g.dive].map(round),
        control:round(m.time-ownerSince),possession:round(m.time-lastChange),prev:preceding,passer:prevPass,
        since:round(m.time-lastKick),sinceSave:round(m.time-lastSave),source:priorEvent,
        delivery:delivery?.id,origin:delivery?.spot,outcome:'live'}
      if(delivery&&m.time-lastKick<5) delivery.shot=live.id
      lastXg=xg
      shots.push(live)
    }
    if(m.strikeAt>lastKick) {
      lastKick=m.strikeAt
      preceding=m.lastDelivery
      prevPass=m.lastTouch
      priorEvent=round(m.time)
      if(!m.shot&&m.lastTouch>=0) {
        const q=m.players[m.lastTouch], d=m.dir(q.team), b=m.ball.p
        const opp=m.players.filter((p:any)=>p.team!==q.team && p.role&&!p.sentOff)
        const near=Math.min(50,...opp.map((p:any)=>p.pos.distanceTo(q.pos)))
        const to=m.passSpot
        delivery={id:deliveries.length,t:priorEvent,team:q.team,i:q.i,kind:preceding,target:m.target,
          set:m.direct,spot:[attack(d,b.x),b.z].map(round),pressure:round(near),held:round(m.time-ownerSince),
          to:to?[attack(d,to.x),to.z].map(round):null}
        deliveries.push(delivery)
      } else delivery=null
    }
    if(delivery&&delivery.first===undefined&&m.time>lastKick+.01&&
       (m.owner>=0||m.headerAt>lastKick||m.impactAt>lastKick||m.savedAt>lastKick||m.phase!=='play')){
      delivery.first=m.owner>=0?m.owner:m.lastTouch
      delivery.result=m.headerAt>lastKick?'header':m.savedAt>lastKick?'keeper':m.impactAt>lastKick?'block':
        m.owner>=0?(m.holder.team===delivery.team?'team':'turnover'):'dead'
    }
    if(m.savedAt>lastSave){
      lastSave=m.savedAt
      if(live)live.saveKind=m.saveKind
    }
    const goal=m.scoreLog.length>lastGoals
    // A previous goal can still be the last logged shot when a pass
    // crosses the line. Only a flight ending this tick is a direct goal.
    const activeAtGoal=goal && !!live
    if(live){
      const b=m.ball.p,d=m.dir(live.team),g=m.players[11*(1-live.team)]
      if(!live.cross && (attack(d,b.x)-attack(d,g.pos.x)<.49 || m.lastShot.end==='save')) {
        live.cross=[attack(d,b.x),b.y,b.z,g.pos.z,g.dive,g.height,g.recovery].map(round)
      }
      if(goal||m.lastShot.end||m.owner>=0||m.dead||m.incident||m.phase!=='play'||(!m.shot&&m.time-live.at>.1)){
        live.outcome=goal?'goal':m.lastShot.end||(m.dead?.cause??(m.owner>=0?'control':'other'))
        live.elapsed=round(m.time-live.at)
        live.end=[attack(d,b.x),b.y,b.z].map(round)
        live.last=m.lastTouch
        live=null
      }
    }
    if(goal){
      lastGoals=m.scoreLog.length
      const b=m.ball.p,q=m.scoreLog.at(-1),s=shots.at(-1)
      const p=m.players[m.lastTouch],d=m.dir(q.team),g=m.players[(1-q.team)*11]
      const source=s && (activeAtGoal || shotInPlay) && s.i===m.scoredBy && s.team===q.team ? s : undefined
      goals.push({...q,at:round(m.time),team:q.team,i:m.lastTouch,shot:source?.id,fromShot:!!m.shot,
        direct:activeAtGoal && !!source,lastShot:s?round(m.time-s.at):null,lastStrike:m.lastDelivery,
        lastSave:round(m.time-lastSave),owner:m.owner,scorerTeam:p.team,
        position:[b.y,b.z,attack(d,g.pos.x),g.pos.z,g.dive,g.recovery].map(round)})
    }
    // Launch metadata survives a post or deflection. A new possession
    // clears it, as does scoring, so retain its state before crossing.
    shotInPlay=m.shotSpeedMps>0
    if(!Number.isFinite(m.ball.p.y+m.ball.v.x))throw Error('Invalid ball')
  }
  while(m.phase!=='full'&&m.time<minutes*130+600){
    if(m.phase==='interval')m.secondHalf()
    if(m.phase==='goal'&&m.timer>=3.12){m.resumeGoal();continue}
    if(cadence==='endurance'){
      const hz=[60,30,45,90][Math.floor(m.clock/300)%4]
      for(let left=1/hz;left>0;left-=1/90){m.tick(Math.min(left,1/90));after()}
    }else owed=stepPicture(m,owed,1/Number(cadence),neutral,after)
    m.tickSounds.length=0
    frames++
    if(frames%600===0)assert.ok(m.players.every((p:any)=>Number.isFinite(p.pos.lengthSq()+p.vel.lengthSq()+p.energy)))
  }
  assert.equal(m.phase,'full')
  assert.equal(m.stats[0].goals+m.stats[1].goals,goals.length)
  // Includes seed 810 at ten minutes. Its second goal comes from a pass
  // long after the first, with no intervening shot.
  for(const goal of goals) if(goal.direct){
    const launch=shots[goal.shot]
    assert.equal(launch.outcome,'goal')
    assert.ok(Math.abs(launch.at+launch.elapsed-goal.at)<.002, 'Goal linked to an earlier shot')
  }
  assert.equal(m.clock,5400)
  const total=(k:string)=>m.stats[0][k]+m.stats[1][k]
  const summary={seed,minutes,difficulty,shape,cadence,surface:m.surface,frames,ticks,score:m.stats.map((s:any)=>s.goals).join('-'),
    goals:total('goals'),shots:total('shots'),recorded:shots.length,target:total('target'),saves:total('saves'),xg:round(total('xg')),
    passes:total('passes'),complete:total('completed'),fouls:total('fouls'),secs:round((performance.now()-start)/1000)}
  console.log(JSON.stringify(summary))
  writeFileSync(resolve(out,seed+'.json'),JSON.stringify({summary,timers,restarts,stats:m.stats,shots,goals,deliveries}))
}

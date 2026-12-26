// A continuous game at real rendering speed. The only match input is to
// let the engine play both teams. Never move a player, ball or clock here.
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { choose } from './choose.mjs'

const folder = process.env.REVIEW_DIR
if (folder) mkdirSync(folder,{recursive:true})
const ground = process.env.MATCH_GROUND ?? 'skardu'
const weather = process.env.MATCH_WEATHER ?? 'sunny'
const duration = process.env.MINUTES ?? '2'
const ci = process.env.CI === 'true' || process.env.CI === '1'
const viewport = ci ? {width:640,height:360} : {width:1366,height:768}
// Each half needs 30 seconds of live play per match minute. At 2 fps the
// 15 Hz cap stretches that to 225 seconds. Allow as much again for stops and replays.
const halfTimeout = Math.max(220_000, Number(duration) * (ci ? 450_000 : 76_000))
const browser=await chromium.launch({channel:'chrome',args:[...gpu,'--enable-precise-memory-info']})
const errors = []
try {
  const p = await browser.newPage({viewport})
  p.setDefaultTimeout(130000)
  p.on('pageerror',e=>{errors.push(e.message); console.error(e.stack?.slice(0,600))})
  p.on('console',m=>{
    if(m.type()==='error'){errors.push(m.text().slice(0,400)); console.error(m.text().slice(0,400))}
    if(m.text().startsWith('AUDIT '))console.log(m.text())
  })
  await p.route('**/src/matchGame.ts*',async route=>{
    const response=await route.fetch()
    const code=(await response.text()).replace(/if\s*\(frames\.at\(-1\) === s\)\s*pitch\.recordPoses\(s\)/,
      'window.inspectSquad?.(m,s); if (frames.at(-1) === s) pitch.recordPoses(s)')
    assert.ok(code.includes('window.inspectSquad'))
    await route.fulfill({response,body:code+'\nwindow.fixture=()=>({m,review,summary,pitch,wiping,wipeTimer});\n'})
  })
  // Inspect the actual input after positioning and visibility decisions.
  // Calling keepApart twice would change the next frame of the game.
  await p.route('**/src/matchView.ts*',async route=>{
    const response=await route.fetch()
    const code=(await response.text()).replace(/actor\(-1\.3,\s*livePose,\s*replay\)/,
      'if (!replay) window.recordLiveInput?.(r.number, livePose, s); $&')
    assert.ok(code.includes('window.recordLiveInput'))
    await route.fulfill({response,body:code})
  })
  await p.addInitScript(tier=>{
    localStorage.setItem('92.quality',tier)
    localStorage.setItem('92.sound','on')
  },process.env.TIER??'-1')
  const el=id=>p.locator('#'+id)
  const shot = async label=>{
    if (folder) await p.screenshot({path:folder+'/'+label+'.jpg',quality:94,timeout:12000})
  }
  await p.goto(process.env.MATCH_URL??'http://127.0.0.1:4339/',{waitUntil:'domcontentloaded'})
  await el('playMatch').click()
  for(const [id,value] of Object.entries({duration,ground,weather})) await choose(p,id,value)
  await el('next').click()
  await el('start').click()
  await el('skip').waitFor()
  await p.evaluate(async()=>{
    const paths=performance.getEntriesByType('resource').map(x=>x.name)
    const load=name=>import(paths.find(file=>file.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
    const {byNumber}=await load('arena')
    const {camera,scene,renderer}=await load('stage')
    const {crush}=await load('strike')
    const {surfaceProbe}=await import('/tools/surface-probe.mjs')
    const {m}=fixture()
    m.auto=true
    const data=window.results={version:3,variation:m.variation,events:[],players:{},steps:[],leaders:{},frames:0,screen:0,out:0,
      lineup:m.players.map(p=>({number:p.number,skill:p.skill})),
      roster:{},missing:0,hiddenInView:0,inView:0,duplicateOrMissingShirts:0,
      visible:0,pairs:0,invalid:0,skeletons:0,skirts:0,over60:0,over90:0,teleports:[],phaseCounts:{},memory:[],bones:0}
    const probes=new Map(), previous=new Map(), inputs=new Map()
    window.liveCases=[]
    window.recordLiveInput=(number,a,s)=>{
      if(a.watch!==s.ball || a.at.distanceToSquared(s.ball)>(a.goalkeeping?625:400))return
      // The renderer reuses one pose, vectors and goalkeeper object across
      // the squad. Keep copies for the last 1.5 s, outside the app bundle.
      const history=inputs.get(number)??[]
      const t=history.at(-1)?.clock
      if(t!=null && (a.clock<t || a.clock-t>.25))history.length=0
      if(t===a.clock)history.pop()
      history.push({...a,at:a.at.clone(),vel:a.vel?.clone(),watch:a.watch.clone(),rival:a.rival?.clone(),
        ballTarget:a.ballTarget?.clone(),velocity:s.velocity.clone(),carried:!a.velocity,
        face:a.at.clone().set(Math.sin(a.heading),0,Math.cos(a.heading)),
        goalkeeping:a.goalkeeping&&{...a.goalkeeping},strikePlan:a.strikePlan&&{...a.strikePlan}})
      while(history.length>1 && a.clock-history[0].clock>1.5)history.shift()
      inputs.set(number,history)
    }
    const place=camera.position.clone()
    const pose=(r,f)=>r.fall>0?'down':r.slide>0?'slide':r.holding?'hold':r.recovery>=0?'recover'
      :Math.abs(r.dive)>.04?'dive':r.header>0?'head':Math.abs(r.kicking)<.35?'kick':Math.abs(r.throwing)<.68?'throw'
      :Math.abs(r.distribute)<.58?'delivery':r.claiming>-.4&&r.claiming<.4?r.claim:r.tackle?'tackle'
      :r.stagger>.01?'stun':r.pace>4?'run':r.pace>.6?'walk':'idle'
    const round=n=>Math.round(n*1000)/1000
    const largest=(list,item,n)=>{
      if(list.length===n && list[n-1].rate>=item.rate) return
      list.push(item);list.sort((x,y)=>y.rate-x.rate);if(list.length>n)list.pop()
    }
    let nextClock=0
    window.inspectSquad=(m,s)=>{
      data.frames++
      const phase=m.incident?'incident':m.dead?'dead':m.phase
      data.phaseCounts[phase]=(data.phaseCounts[phase]??0)+1
      if(s.time>=nextClock) {
        nextClock=s.time+15
        const memory=Math.round(performance.memory.usedJSHeapSize/1048576)
        data.memory.push(memory)
        console.log('AUDIT '+JSON.stringify({half:m.half,t:round(s.time),clock:round(m.clock),frames:data.frames,events:data.events.length,MB:memory}))
      }
      if(phase==='play') {
        const pt=place.copy(s.ball).project(camera)
        data.screen++
        if(Math.max(Math.abs(pt.x),Math.abs(pt.y))>1 || Math.abs(pt.z)>1)data.out++
      }
      if(!Number.isFinite(s.time+s.ball.x+s.ball.y+s.ball.z+s.velocity.length()+s.spin.length())) data.invalid++
      // A keeper can spend an entire half outside the camera frustum.
      // Check every shirt and skeleton whether drawn or not. A player in
      // view must also be visible, independently of ball position.
      if(s.runners.length!==22 || new Set(s.runners.map(r=>r.number)).size!==22)data.duplicateOrMissingShirts++
      for(const r of s.runners) {
        const a=byNumber.get(r.number)
        if(!a){data.missing++;continue}
        const {bones}=a.pose
        if(bones.length!==81)data.skeletons++
        if(!Number.isFinite(r.at.x+r.at.y+r.at.z+r.heading))data.invalid++
        const track=data.roster[r.number]??={frames:0,inView:0,drawn:0}
        track.frames++
        if(!r.sentOff){
          const pt=place.set(r.at.x,1,r.at.z).project(camera)
          if(Math.max(Math.abs(pt.x),Math.abs(pt.y),Math.abs(pt.z))<=1){
            track.inView++
            data.inView++
            if(!a.group.visible)data.hiddenInView++
          }
        }
        if(!a.group.visible)continue
        data.visible++
        track.drawn++
        const state=pose(r,s)
        const player=data.players[r.number]??={frames:0,here:{},head:a.headId(),worst:0}
        player.frames++;player.here[state]=(player.here[state]??0)+1
        let last=previous.get(r.number)
        if(!last) {
          last={quats:new Float64Array(4*bones.length),at:r.at.clone(),t:-5}
          previous.set(r.number,last)
        }
        const dt=s.time-last.t, dist=last.at.distanceTo(r.at)
        // capture uses m.time in seconds. Allow roundoff at stepPicture's 15 Hz
        // cap, but skip longer frames repaying time held back for a contact.
        const near=dt>=.006 && dt<=1/15+1e-6 && last.phase===phase && last.frame===data.frames-1
        if(near && phase==='play' && dist>1.25) data.teleports.push({shirt:r.number,at:s.time,state,dist})
        const compare=near && dist<=1.25
        const q=last.quats
        let min=1, worst=-1
        for(let j=0;j<bones.length;j++) {
          const b=bones[j], u=b.quaternion
          if(!Number.isFinite(u.x+u.y+u.z+u.w+b.position.x+b.position.y+b.position.z))data.invalid++
          const k=j*4
          if(compare){
            const dot=Math.abs(u.x*q[k]+u.y*q[k+1]+u.z*q[k+2]+u.w*q[k+3])
            if(dot<min){min=dot;worst=j}
          }
          q[k]=u.x;q[k+1]=u.y;q[k+2]=u.z;q[k+3]=u.w
        }
        data.bones+=bones.length
        if(compare) {
          data.pairs++
          if(worst>=0) {
            const angle=2*Math.acos(min)*180/Math.PI
            const rate=angle/(60*dt)
            player.worst=Math.max(player.worst,round(rate))
            if(angle>60)data.over60++
            if(angle>90)data.over90++
            if(rate>12) {
              const entry={rate:round(rate),angle:round(angle),joint:bones[worst].name,at:round(s.time),dt:round(dt),phase,shirt:r.number,previous:last.state,state,owner:s.owner,
                speed:round(r.pace),k:round(r.kicking),claim:round(r.claiming),x:round(r.at.x),z:round(r.at.z),ball:round(r.at.distanceTo(s.ball))}
              largest(data.steps,entry,60)
              largest(data.leaders[state]??=[],entry,3)
            }
          }
        }
        last.at.copy(r.at);last.frame=data.frames;last.phase=phase;last.state=state;last.t=s.time
      }
      const c=s.cue
      if(!c)return
      const r=s.runners[c.by]
      const event={at:round(s.time),half:m.half,kind:c.kind,name:c.name,player:c.player,index:c.by,number:r?.number,position:s.ball.toArray().map(round),speed:round(s.velocity.length())}
      if(r && ['play','touch','shot','save'].includes(c.kind)){
        const actor=byNumber.get(r.number)
        if(actor?.group.visible){
          if(!probes.has(r.number))probes.set(r.number,surfaceProbe(actor,r.number,scene))
          const face=place.set(Math.sin(r.heading),0,Math.cos(r.heading))
          const power=Math.max(.18,Math.min(1,s.velocity.length()/24))
          const hit=probes.get(r.number)(s.ball,face,r.at,s.velocity,crush(Math.abs(r.kicking))*power)
          event.gapMM=round(hit.gap*1000)
          event.contact=hit.nearest
          event.tick=round(r.kicking)
          event.claim=round(r.claiming)
          event.hold=r.holding
          event.mode=pose(r,s)
          event.xy=[r.at.x,r.at.z].map(round)
          const tape=inputs.get(r.number)
          if(tape?.at(-1)?.clock===s.time){
            event.poseCount=tape.length
            if(Math.abs(event.gapMM)>=6 || ['Chest','Thigh','Slide','Block'].includes(c.name))
              liveCases.push({seed:m.variation,at:event.at,name:c.name,mm:event.gapMM,i:c.by,n:r.number,tape:[...tape]})
          }
        }
      }
      data.events.push(event)
      if(c.kind==='shot'||c.kind==='goal'||Math.abs(event.gapMM)>25) console.log('AUDIT '+JSON.stringify(event))
    }
    window.auditSnapshot=()=>{
      const {m}=fixture()
      return {...data,stats:m.stats,score:m.scoreLog,phase:m.phase,half:m.half,elapsed:m.elapsed,clock:m.clock,contextLost:renderer.getContext().isContextLost()}
    }
  })
  await el('skip').click()
  await el('scorebug').waitFor()
  const check=async label=>{
    const data=await p.evaluate(()=>auditSnapshot())
    if(folder)writeFileSync(folder+'/'+label+'.json',JSON.stringify({ground,weather,duration,...data},null,2))
    if(folder)writeFileSync(folder+'/cases-live.json',await p.evaluate(()=>JSON.stringify(liveCases)))
    const contacts=data.events.filter(e=>e.gapMM!=null)
    console.log('Probed, captured, beyond 15 mm',contacts.length,contacts.filter(e=>e.poseCount).length,
      contacts.filter(e=>Math.abs(e.gapMM)>15).length)
    assert.ok(contacts.length>0 && contacts.every(e=>e.poseCount>0),'missing contact input')
    console.log(label,data.phase,data.frames,data.pairs,data.bones,data.invalid,data.teleports.length,data.events.length,JSON.stringify(data.stats))
    console.log('Largest',JSON.stringify(data.steps.slice(0,3)))
    return data
  }
  await p.waitForFunction(()=>results.frames>120)
  await shot('opening')
  for(const half of ['interval','full']){
    if(half==='full') {
      await el('continue').click()
      await el('summary').waitFor({state:'hidden'})
      await p.waitForFunction(()=>fixture().m.half===2 && fixture().m.phase==='play' && !fixture().wipeTimer)
      await shot('second-half')
    }
    await p.waitForFunction(phase=>{
      const f=fixture()
      return f.summary && f.m.phase===phase && !f.wiping && !f.wipeTimer
    },half,{timeout:halfTimeout})
    await el('summary').waitFor({state:'visible'})
    // The result sheet fades in independently of the replay wipe. The
    // summary is visible to the DOM even while its CSS opacity is zero.
    await p.waitForFunction(()=>{
      const sheet=document.getElementById('summary')
      const style=getComputedStyle(sheet)
      return +style.opacity===1 && style.transform==='none'
        && !document.getElementById('resultPhoto')?.getAnimations().some(a=>a.playState==='running')
    })
    await shot(half)
    const r=await check(half)
    const finalStats=await el('report').textContent()
    assert.ok(finalStats.includes('Possession') && finalStats.includes('Pass accuracy'), 'incomplete match summary')
    assert.equal(r.stats[0].goals+r.stats[1].goals,r.score.length)
    const first=await p.evaluate(()=>Number(fixture().m.away))
    for(const i of [0,1]){
      assert.equal(r.stats[i].goals,r.score.filter(g=>g.team===i).length, 'credited goals')
    }
    assert.equal(await el('finalScore').textContent(),r.stats[first].goals+' – '+r.stats[1-first].goals,'displayed score')
    await el(half==='full'?'exit':'continue').waitFor({state:'visible'})
    assert.equal(r.invalid,0)
    assert.equal(r.skeletons,0)
    assert.equal(r.contextLost,false)
    console.log('Squad loaded, drawn, in frame, hidden in frame',Object.keys(r.roster).length,Object.keys(r.players).length,r.inView,r.hiddenInView)
    assert.equal(r.missing,0)
    assert.equal(r.duplicateOrMissingShirts,0)
    assert.equal(r.hiddenInView,0)
    assert.ok(r.pairs>2000 && r.inView>2000 && Object.keys(r.roster).length>=22)
    assert.equal(Object.values(r.roster).reduce((n,t)=>n+t.frames,0),22*r.frames)
    assert.ok(r.events.length>2)
    assert.equal(r.teleports.length,0)
  }
  await el('exit').click()
  await el('playMatch').waitFor()
  assert.deepEqual(errors,[])
  console.log('Both halves and return to home passed.')
} finally {
  await browser.close()
}

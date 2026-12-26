// Inspect the shipped venues at pitch level and in the main broadcast view.
// Advance the stadium independently of the players to compare identical
// goal sequences for opposite teams. No changes to production camera code.
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const folder=process.env.REVIEW_DIR
if (folder) mkdirSync(folder,{recursive:true})
const tier=Number(process.env.TIER??2)
const film=process.env.STAND_CLIP==='yes'
const browser=await chromium.launch({channel:'chrome',args:gpu})
const problems=[]
try {
  const p=await browser.newPage({viewport:film?{width:960,height:540}:{width:1360,height:765}})
  p.setDefaultTimeout(120000)
  p.on('pageerror',e=>{console.error(e.stack);problems.push(e.message)})
  p.on('console',m=>{if (m.type()==='error'||m.text().includes('Art not used')) {
    console.error(m.text().slice(0,1600));problems.push(m.text().slice(0,140))
  }})
  p.on('response',r=>{if(r.status()>=400)problems.push(r.status()+' '+r.url())})
  await p.addInitScript(q=>{
    localStorage.setItem('92.quality',String(q))
    localStorage.setItem('92.sound','off')
  },tier)
  await p.goto(process.env.MATCH_URL??'http://127.0.0.1:4339/',{waitUntil:'domcontentloaded'})
  for(const name of ['playMatch','next','start','skip']) await p.locator('#'+name).click()
  await p.locator('#scorebug').waitFor()
  await p.evaluate(async()=>{
    const paths=performance.getEntriesByType('resource').map(x=>x.name)
    const mod=name=>import(paths.find(file=>file.includes('/src/'+name+'.ts'))??('/src/'+name+'.ts'))
    const [stage,lens,ground,looks,atmo,monitors]=await Promise.all(['stage','lens','ground','looks','stadiumAtmosphere','stadiumDetails'].map(mod))
    const {scene,camera,renderer}=stage
    const blades=(await mod('grass')).cutGrass()
    const {football}=await mod('equipment')
    const {stadiumUniforms:u,stadiumMood:m,stepAtmosphere:step}=atmo
    await looks.artReady(25000)
    window.requestAnimationFrame=()=>0
    const aim=camera.position.clone(), zero=aim.clone().set(0,0,0)
    const delay=ms=>new Promise(r=>setTimeout(r,ms))
    window.getGround=async (name,weather)=>{
      ground.setGround(name,weather)
      await looks.artReady(25000)
      await delay(350)
      const crowds=[]
      let screens=0
      scene.traverseVisible(o=>{if(o.name==='Scoreboards')screens+=o.geometry.index.count/6})
      scene.traverseVisible(o=>{if(o.name.match(/crowd|upport|valley|standard|ribbon/i))
        crowds.push([o.name,o.geometry?.instanceCount,o.material?.defines])})
      const cost={draws:1,triangles:0,flags:0}
      const root=name==='skardu'?scene.getObjectByName('Skardu'):stage.nightStands
      root.traverse(o=>{
        if (!o.isMesh&&!o.isLine&&!o.isPoints) return
        cost.draws++
        if (!o.isMesh)return
        const g=o.geometry, count=(g.index?.count??g.attributes.position.count)/3*(g.isInstancedBufferGeometry?g.instanceCount:1)
        cost.triangles+=count
        if (o.name==='Supporter flags')cost.flags+=count
      })
      const boards=root.getObjectByName(name==='skardu'?'Hussain General Store Nangsoq':'Perimeter boards')
      const art=boards?.material.uniforms.art.value
      return {name,weather,crowds,soil:stage.soil.value,screens,cost,
        shop:name==='skardu'?art?.name:art?.userData.advertiser,panels:boards?.geometry.index.count/6}
    }
    window.testView=([from,to,fov=40],action,age,team)=>{
      if(action==='store')m.ledScroll=.13
      if(action==='home' || action==='away'){
        atmo.setStadiumClubs(team,(team+1)%6)
        m.ledScroll=action==='home'?.55:1.55
      }
      camera.position.set(...from)
      aim.set(...to)
      camera.lookAt(aim)
      camera.near=.05
      camera.far=300
      camera.fov=fov
      camera.aspect=16/9
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      blades(football.position)
      const hit=action==='goal'?{y:1.35,z:-2,depth:.24,age:0,scoringTeam:team,end:1}:undefined
      Object.assign(m,{lastClock:17.96,roar:0,surge:0,tension:.14,ledGoal:0,flashBurst:0,walkoutScarf:0,cardPulse:0,
        goalWave:0,gaspPulse:0,gaspHold:0,ballX:52.5,ballZ:0,ballSpeed:0,ballVx:0,ballVz:0,ballHeld:true})
      u.ballSpot.value.set(52.5,0)
      atmo.setScoringClub(team)
      monitors.updateJumbotron('SKD','SHG',1+Number(!!hit&&team===0),1+Number(!!hit&&team===1),'74:30',
        hit&&age<4?'Goal, '+(team===0?'Saqlain':'Saqib'):undefined)
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
      if (action==='miss')atmo.gasp(.95,102)
      for(let i=0;i<age*60;i++) {
        if(hit)hit.age=i/60
        if(action==='arrival')atmo.setWalkoutAtmosphere(.7,1,1)
        step(18+i/60,hit,false,reduced,camera.position)
      }
      if (hit) hit.age=age
      if (action==='arrival')atmo.setWalkoutAtmosphere(.7,1,1)
      lens.render(18+age,aim,zero,{hit,bars:0,fade:1,aperture:0})
      const canvas=renderer.domElement
      const copy=document.createElement('canvas')
      copy.width=240
      copy.height=135
      const ctx=copy.getContext('2d')
      ctx.drawImage(canvas,0,0,240,135)
      const colors=ctx.getImageData(0,0,240,135).data
      let delta=0
      if(window.lastColors)for(let i=0;i<colors.length;i+=4) if(Math.abs(colors[i]-lastColors[i])>12)delta++
      window.lastColors=colors
      return {roar:u.roar.value,surge:u.surge.value,side:u.scoringClubSide.value,wave:u.goalWave.value,
        delta:delta/32400,width:canvas.width,height:canvas.height,image:canvas.toDataURL('image/jpeg',.935)}
    }
  })
  const views={
    stand:[[52.5,1.35,-9],[52.5,6.6,-46],32],
    far:[[87.5,2.3,-25],[82,5.35,-45],31],
    away:[[11,2.8,-24],[17,5.7,-44],33],
    gate:[[50,1.62,-27],[52.5,3.25,-39],32],
    overview:[[52.5,14.8,38],[52.5,3,-12],36],
    play:[[66,18,31],[71,0,0],37],
    corner:[[109,1.25,31],[74,1.25,1],51],
    goal:[[80,.89,9],[106,2,0],35],
    turf:[[50,.39,3.4],[52.5,.1,0],36],
    detail:[[52.9,.145,1.05],[52.5,.112,0],30],
    boards:[[86,1.12,-31],[86,1.39,-41],51],
    store:[[83.7,1.45,-24],[83.7,1.18,-38.2],38],
    shopLeft:[[20.5,1.75,-23],[22.5,1.23,-38.2],39],
    shopNight:[[83.55,1.4,-25],[83.55,.67,-40.7],42],
    shopWide:[[84,13,9],[84,1,-24],37],
    shopAngle:[[70,2.7,-20],[84,.97,-38.4],32],
    bench:[[64,1.39,-30],[64,1.41,-39.1],37],
    end:[[97.5,3.5,-9],[118,6,-8],27],
  }
  const cases=process.env.VENUES??'skardu:sunny,night:sunny'
  const requested=(process.env.VIEWS??'stand,far,away,gate,overview,play,corner,goal,turf,end').split(',')
  const metrics={}
  for(const pair of cases.split(',')){
    const [ground,weather]=pair.split(':')
    const info=await p.evaluate(([name,w])=>getGround(name,w),[ground,weather])
    assert.equal(info.soil,ground==='skardu')
    assert.equal(info.screens,ground==='skardu'?1:2)
    assert.equal(info.shop,'Hussain General Store Nangsoq')
    assert.equal(info.panels,ground==='skardu'?2:5)
    assert(info.crowds.length>=2)
    assert(info.crowds.some(([name,n])=>name==='Supporter flags'&&n>20))
    console.log('Ground',JSON.stringify(info))
    assert(info.cost.draws<=20&&info.cost.triangles<=60000,'Scenery over budget')
    if(film) {
      // Visiting Shigar fans in Skardu, home end under the floodlights.
      // Render the live shader at fixed times so the playback speed remains
      // the same on a GPU or on a software-only Actions runner.
      assert(folder && cases.split(',').length===1)
      const [view,club]=ground==='skardu'?['away',1]:['end',0]
      let moving=0,peak=0
      for(let f=0;f<144;f++){
        const key=String(f).padStart(3,'0')
        const {image,...s}=await p.evaluate(a=>testView(...a),[views[view],'goal',f/24,club])
        writeFileSync(folder+'/'+key+'.jpg',Buffer.from(image.split(',')[1],'base64'))
        metrics[key]={...s,time:f/24,club,ground,view}
        if(f>0 && s.delta>.001)moving++
        peak=Math.max(s.roar,peak)
        if(f%24===0)console.log('Supporters',ground,key,s.width,s.height,s.roar,s.delta)
      }
      console.log('Reaction',ground,view,club,moving,peak,metrics['143'].roar)
      assert(moving>72 && peak>.9 && metrics['143'].roar<.1)
      assert.equal(metrics['029'].side,club===1?-1:1)
      continue
    }
    const save=async(view,action='quiet',time=1.15,team=0)=>{
      const {image,...s}=await p.evaluate(args=>testView(...args),[views[view],action,time,team])
      const key=[ground,weather,view,action,team,Math.round(time*100)].join('-')
      if(folder)writeFileSync(folder+'/'+key+'.jpg',Buffer.from(image.split(',')[1],'base64'))
      metrics[key]=s
      return s
    }
    for(const view of requested)await save(view,view.startsWith('shop')||view==='store'?'store':'quiet')
    if(ground==='night'&&weather==='sunny'&&requested.includes('boards')) {
      for(let club=0;club<6;club++) {
        await save('boards','home',1,club)
        const next=await save('boards','away',1,club)
        assert(next.delta>.012,'Perimeter display did not change with the fixture')
      }
      await save('boards','home',1,0)
      await save('boards','goal',1)
      await save('bench','quiet',1)
      await save('bench','goal',1,1)
    }
    if(process.env.SKIP_GOALS)continue
    const view=ground==='skardu'?'far':'end'
    const atRest=await save(view,'quiet')
    const focus=await save(view,'miss',.35)
    const peak=await save(view,'goal',1.15)
    const reverse=await save(view,'goal',1.15,1)
    const fall=await save(view,'goal',5.6)
    await save('stand','arrival')
    if(ground==='skardu') {
      await save('away','goal',1.15,0)
      const travellers=await save('away','goal',1.15,1)
      assert(travellers.delta>.06,'No away response')
    }
    console.log('Reactions',JSON.stringify({atRest,focus,peak,reverse,fall}))
    assert(atRest.roar<.01 && focus.surge>.5)
    assert(peak.roar>.9 && peak.side===1 && reverse.side===-1 && fall.roar<.1)
    assert(peak.delta>.012,'No visible crowd response')
    assert(reverse.delta>.06,'Different scorers must trigger different reactions')
  }
  if(folder)writeFileSync(folder+'/venue.json',JSON.stringify(metrics,null,2))
  assert.deepEqual(problems,[])
} finally {
  await browser.close()
}

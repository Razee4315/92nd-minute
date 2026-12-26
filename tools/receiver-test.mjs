// Human controls through the real browser. Arrange space and then let the
// game own both players from key down to the first touch. Advance one display
// frame at a time to inspect the exact control transfer even on a slow PC.
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const folder=process.env.REVIEW_DIR
if(folder)mkdirSync(folder,{recursive:true})
const browser=await chromium.launch({channel:'chrome',args:gpu})
const errors=[]
const rows=[]
try {
  const p=await browser.newPage({viewport:{width:1120,height:630}})
  p.setDefaultTimeout(120000)
  if(folder)await p.exposeFunction('captureStar',async name=>{
    await p.screenshot({path:folder+'/'+name+'-star.jpg',quality:95,timeout:15000})
  })
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack?.slice(0,600))})
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,900))})
  await p.route('**/src/matchGame.ts*', async route=>{
    const response=await route.fetch()
    await route.fulfill({response,body:(await response.text())+
      '\nwindow.passFixture=()=>({m,play,pitch,input,clear,frames,angle,freeze(){cancelAnimationFrame(rafId);rafId=0;owed=0}})\n'})
  })
  await p.addInitScript(()=>{
    localStorage.setItem('92.quality','1')
    localStorage.setItem('92.sound','off')
  })
  await p.goto(process.env.MATCH_URL??'http://127.0.0.1:4339/',{waitUntil:'domcontentloaded'})
  for(const id of ['playMatch','next','start'])await p.locator('#'+id).click()
  // On a software renderer the entrance can end between browser paints.
  await p.locator('#skip:visible, #scorebug:visible').first().waitFor()
  if (await p.locator('#skip').isVisible()) {
    try { await p.locator('#skip').click({timeout:10000}) }
    catch (err) { if (!(await p.locator('#scorebug').isVisible()) || await p.locator('#skip').isVisible()) throw err }
  }
  await p.locator('#scorebug').waitFor()
  await p.evaluate(async()=>{
    const {pitch,freeze}=passFixture()
    freeze()
    const name=performance.getEntriesByType('resource').map(r=>r.name).find(n=>n.includes('/src/stage.ts'))
    const {scene,camera,renderer}=await import(name)
    const {probeDraw}=await import('/tools/probe-render.mjs')
    const step=(play,dt,paint)=>probeDraw(renderer,()=>play(dt),paint)
    const circle=scene.getObjectByName('Controlled player direction')
    const marker=document.querySelector('#marker')
    window.inspectPass=async({hz,yard,x,z,angle,run,shot,star})=>{
      const {m,play}=passFixture()
      const r=m.players[9], giver=m.players[6]
      const dx=Math.cos(angle),dz=Math.sin(angle)
      const start=r.pos.clone(), forward=r.pos.clone().set(dx,0,dz)
      const original=giver.pos.clone()
      const to=forward.clone()
      let release=-1,lastControl=m.control,active=0,minAim=1,held=0,switched=0
      let maxBall=0,initial=0,peak=0,onSwitch=0,slow=.0,offCamera=0,checked=0,absent=0,worstScreen=0
      const trace=[],stills={},path=[]
      const record=()=>path.push([m.time-release,m.ball.p.x,m.ball.p.z,r.pos.x,r.pos.z,giver.pos.x,giver.pos.z]
        .map(value=>Math.round(value*1000)))
      for(let frame=0;frame<hz*3.5;frame++) {
        // The first flight, mid-run and receipt stills all use real
        // WebGL. Decide at render time, after this frame's physics.
        const capture=()=>shot && (m.owner<0
          ? active===0 || (m.time-release>.29 && !stills.run)
          : release>=0)
        step(play,1/hz,capture)
        if(m.phase!=='play'||m.dead||m.incident)break
        const fromStart=r.pos.clone().sub(start).dot(forward)
        if(m.control!==lastControl)switched++
        lastControl=m.control
        if(m.owner<0) {
          if(release<0) {
            release=m.time
            initial=fromStart
            onSwitch=m.control
          }
          if(m.control!==r.i)absent++
          const gap=r.pos.distanceTo(m.ball.p)
          const into=r.vel.dot(forward)
          const uv=m.ball.p.clone().project(camera)
          const nr=r.pos.clone().setY(1).project(camera)
          const screen=Math.max(Math.abs(uv.x),Math.abs(uv.y),Math.abs(nr.x),Math.abs(nr.y))
          if(screen>1)offCamera++
          worstScreen=Math.max(screen,worstScreen)
          active++
          peak=Math.max(peak,fromStart-initial)
          if(m.time-release<.48)slow=fromStart-initial
          if(m.checkingToBall) {
            held++
            if(circle.visible&&circle.material.uniforms.uCheck.value===1&&!marker.hidden&&marker.classList.contains('checking')){
              checked++
              to.copy(m.ball.p).sub(r.pos).setY(0).normalize()
              const yaw=circle.rotation.y
              if(gap>.28)minAim=Math.min(minAim,Math.sin(yaw)*to.x+Math.cos(yaw)*to.z)
            }
          }
          maxBall=Math.max(maxBall,m.ball.p.y)
          if(shot&&(active===1||(m.time-release>.29&&!stills.run))){
            stills[active===1?'switch':'run']=renderer.domElement.toDataURL('image/jpeg',.93)
            if(star&&active>1)await captureStar(star)
          }
          record()
          trace.push([frame,Math.round(gap*1000),Math.round(into*1000),Math.round(fromStart*1000),m.control])
        } else if(release>=0) {
          record()
          if(shot)stills.touch=renderer.domElement.toDataURL('image/jpeg',.93)
          break
        } else if(frame>hz)break
      }
      return {from:[x,z],to:[x+dx*yard,z+dz*yard],run,initial,onSwitch,switched,active,absent,held,checked,
        worstScreen,offCamera,minAim,firstStep:slow,maxAway:peak,received:m.owner,dead:m.dead?.kind??null,
        shotSpeed:m.lastStrikePower,travel:Math.hypot(original.x-r.pos.x,original.z-r.pos.z),maxBall,trace,stills,path}
    }
    window.organise=({x,z,angle,yard,run,surface})=>{
      const {m,frames,clear,play,freeze}=passFixture()
      freeze()
      clear()
      m.resetKick(0)
      m.phase='play'
      m.time+=3
      m.timer=0
      m.held=1
      m.surface=surface
      m.variation=0
      m.scenes=true
      m.cancelInput()
      frames.length=0
      for(const p of m.players) {
        p.pos.set(p.team?99:3,0,-28+2.6*p.i)
        if(p.role)p.stun=50
        p.vel.setScalar(0)
      }
      const passer=m.players[6],r=m.players[9]
      m.owner=m.control=m.lastTouch=passer.i
      m.possession=0
      m.switchTime=1
      const place=()=>{
        const dx=Math.cos(angle),dz=Math.sin(angle)
        passer.stun=r.stun=0
        passer.pos.set(x,0,z)
        passer.face.set(dx,0,dz)
        passer.vel.setScalar(0)
        r.pos.set(x+dx*yard,0,z+dz*yard)
        r.face.copy(passer.face)
        r.vel.copy(passer.face).multiplyScalar(run)
        m.ball.p.copy(passer.pos).addScaledVector(passer.face,.52).setY(.11)
        m.ball.v.setScalar(0)
      }
      place()
      for(let i=0;i<4;i++)step(play,1/30)
      place()
    }
    // The game reads performance.now() for pass power. A 35 ms tap
    // otherwise becomes a full-power hold if a CI frame takes a second.
    // Advance the input clock with the same manually stepped pictures.
    // Chromium still delivers the real keyboard events and key repeat rules.
    window.beginHold=()=>{
      const start=performance.now(),original=Object.getOwnPropertyDescriptor(performance,'now')
      let elapsed=0
      Object.defineProperty(performance,'now',{configurable:true,value:()=>start+elapsed})
      window.stepHold=({hz,duration})=>{
        const {play}=passFixture()
        const count=Math.round(hz*duration/1000)
        for(let j=1;j<=count;j++) {
          elapsed=duration*j/count
          step(play,1/hz)
        }
        elapsed=duration
      }
      window.endHold=()=>{
        if(original)Object.defineProperty(performance,'now',original)
        else delete performance.now
      }
    }
    window.enterGround=async([g,w])=>{
      pitch.setGround(g,w)
      await pitch.artReady(20000)
    }
  })
  const routes=[
    [13,-18,0,22],[22,9,1,17],[55,-22,2,18],[83,-6,3,13],
    [82,21,4,24],[54,26,5,20],[33,22,6,18],[47,1,7,16],
    [18,27,0,7],[62,2,7,30],[46,22,3,8],[54,-15,2,27],
  ]
  const weatherCases=[
    ['skardu','sunny','soil'],['night','sunny','grass'],
    ['night','rain','wet grass'],['skardu','rain','wet soil'],
    ['skardu','snow','snowy soil'],['night','snow','snowy grass'],
  ]
  const indices=(process.env.CASES??'0,1,2,3,4,5').split(',').map(Number)
  for(const w of indices) {
    const [g,weather,surface]=weatherCases[w]
    await p.evaluate(a=>enterGround(a),[g,weather])
    for(let i=0;i<routes.length;i++) {
      const [x,z,dir,yard]=routes[i]
      const angle=dir*Math.PI/4
      const run=[3,0,5,3][i%4]
      const args={x,z,angle,yard,run,surface,hz:[30,45,60,24][(w+i)%4],shot:!!folder&&[0,2,4,7].includes(i)}
      if(folder&&[0,4].includes(i))args.star=g+'-'+weather+'-'+i
      await p.evaluate(a=>organise(a),args)
      const keys=[]
      if(Math.abs(Math.cos(angle))>.5)keys.push(Math.cos(angle)>0?'ArrowRight':'ArrowLeft')
      if(Math.abs(Math.sin(angle))>.5)keys.push(Math.sin(angle)>0?'ArrowDown':'ArrowUp')
      for(const k of keys)await p.keyboard.down(k)
      const duration=yard>25?325:yard>16?168:35
      await p.evaluate(()=>beginHold())
      try {
        const began=Date.now()
        await p.keyboard.down('s')
        await p.evaluate(a=>stepHold(a),{hz:args.hz,duration})
        await p.waitForTimeout(Math.max(0,duration+began-Date.now()))
        await p.keyboard.up('s')
      } finally {
        await p.evaluate(()=>endHold())
      }
      const {trace,stills,path,...info}=await p.evaluate(a=>inspectPass(a),args)
      for(const k of keys)await p.keyboard.up(k)
      const desc=g+'-'+weather+'-'+i
      const row={desc,hz:args.hz,holdMs:duration,...info}
      rows.push(row)
      console.log(desc,JSON.stringify({step:info.firstStep.toFixed(2),peak:info.maxAway.toFixed(2),minAim:info.minAim.toFixed(4),switch:info.onSwitch,
        got:info.received,checked:info.checked,held:info.held,active:info.active,cropped:info.offCamera,worst:info.worstScreen.toFixed(2),dead:info.dead}))
      if(folder) {
        if(args.shot)for(const key of ['switch','run','touch'])
          assert.ok(stills[key]?.startsWith('data:image/jpeg;base64,'),'Missing '+key+' image for '+desc)
        for(const [key,image] of Object.entries(stills))writeFileSync(folder+'/'+desc+'-'+key+'.jpg',Buffer.from(image.split(',')[1],'base64'))
        writeFileSync(folder+'/'+desc+'.json',JSON.stringify({...row,trace,path}))
      }
    }
  }
  if(folder)writeFileSync(folder+'/play.json',JSON.stringify(rows,null,2))
  assert.deepEqual(errors,[])
  assert.equal(rows.length,indices.length*routes.length,'Incomplete receiver grid')
  for(const r of rows){
    assert(r.onSwitch===9&&r.switched===1&&r.absent===0&&r.received===9,'Bad handover '+r.desc)
    assert(r.firstStep<.05&&r.maxAway<.2,'Ran away '+r.desc)
    assert(r.active>1&&r.checked===r.active&&r.minAim>.96,'Indicator error '+r.desc)
    assert.equal(r.offCamera,0,'Out of frame '+r.desc)
  }
  console.log(rows.length,'passes received with held input in live Chrome')
}finally{await browser.close()}

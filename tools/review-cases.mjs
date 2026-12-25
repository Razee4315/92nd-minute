import assert from 'node:assert/strict'

// Build controlled possession in a running match. Input, physics, camera,
// on-screen graphics, the review and resume all run through normal code.
export async function arrange(page, mode, depth=19, width=0) {
  await page.evaluate(({mode,depth,width})=>{
    const {m,frames}=game()
    frames.length=0
    m.resetKick(0)
    m.phase='play'
    m.time+=2
    m.timer=0
    m.scenes=true
    m.held=1
    m.variation=0
    m.cancelInput()
    for(const p of m.players) {
      p.pos.set(p.team?61:19,0,-31+2.8*p.i)
      if(p.role)p.stun=45
      p.vel.set(0,0,0)
    }
    const front=mode==='foul'?17:9
    const p=m.players[front], gk=m.players[11], mine=m.players[9]
    gk.pos.set(mode==='chip'?100.7:103.4,0,.4)
    m.players[0].pos.set(1,0,0)
    m.owner=m.lastTouch=p.i
    m.possession=p.team
    m.control=9
    m.switchTime=3
    p.stun=mine.stun=0
    p.pos.set(105-depth,0,width)
    p.face.set(depth,0,-width).normalize()
    m.ball.p.copy(p.pos).addScaledVector(p.face,.51).setY(.11)
    if(mode==='offside'){
      m.players[14].pos.set(82,0,-4)
      p.pos.set(69,0,0)
      p.face.set(1,0,0)
      const r=m.players[8]
      r.pos.set(84.5,0,1.15)
      r.stun=0
      r.face.set(-1,0,0)
      m.ball.p.set(69.5,.11,0)
    }
    if(mode==='foul'){
      m.held=0
      m.nextAI=m.time+1
      p.pos.set(45.6,0,3)
      p.face.set(-1,0,0)
      mine.pos.set(47.5,0,3)
      mine.face.set(-1,0,0)
      m.ball.p.set(45,.11,3)
      m.press('lob')
    }
    window.startedCase=m.time
  },{mode,depth,width})
}
export async function reviewChallenges({page,key,shot,wait,el,verify,state,results}) {
  await arrange(page,'offside')
  await page.waitForFunction(()=>game().m.time-startedCase>.42)
  await page.evaluate(()=>{
    const {m}=game()
    const r=m.players[8]
    r.pos.set(84.5,0,1.15)
    r.vel.set(0,0,0)
    m.kick('pass',m.holder.face,.65,false,r.i)
  })
  await page.waitForFunction(()=>game().m.dead?.kind==='Offside',null,{timeout:5000})
  await key('r')
  await el('transport').waitFor()
  const live=await state()
  await key('k')
  await wait()
  const flag=await page.evaluate(()=>{
    const {selectedMark:mark,reviewAngle,reviewView,clip,m}=game()
    const f=clip[mark.index], r=f.runners[m.offsideCall.i]
    return {reviewAngle,name:mark.name,mark:reviewView.flag,runner:r.at.x,side:r.at.z,actual:m.offsideCall.by,marks:game().marks.map(x=>x.name)}
  })
  await shot('offside-check')
  console.log('Flag',JSON.stringify(flag))
  assert.equal(flag.reviewAngle,'TacticalHigh')
  assert.equal(flag.name,'Offside check')
  assert.ok(Math.abs(flag.mark.margin-flag.actual)<.001)
  assert.ok(Math.abs(flag.mark.runner-flag.runner)<.12)
  assert.ok(Math.abs(flag.mark.z-flag.side)<.01)
  results.push(flag)
  await key(']')
  await wait()
  assert.equal(await page.evaluate(()=>game().selectedMark.name),'Offside')
  assert.equal(await page.evaluate(()=>Boolean(game().reviewView.flag)),false)
  await shot('offside-whistle')
  assert.deepEqual(await state(),live)
  await el('skip').click()
  await page.waitForFunction(()=>game().review<0&&!game().wiping)
  await arrange(page,'foul')
  await page.waitForFunction(()=>game().m.incident?.age>.2,null,{timeout:5000})
  await key('r')
  await el('transport').waitFor()
  const foul=await state()
  await key('k')
  await wait()
  const call=await page.evaluate(()=>({name:game().selectedMark.name,angle:game().reviewAngle,player:game().selectedMark.by,incident:game().m.incident.offender,marks:game().marks.map(m=>m.name)}))
  console.log('Foul',JSON.stringify(call))
  assert.equal(call.name,'Foul')
  assert.equal(call.player,call.incident)
  assert.equal(call.angle,'Contact')
  await shot('review-foul')
  await key('.')
  await wait()
  await shot('review-foul-next')
  assert.deepEqual(await state(),foul)
  results.push(call)
  await el('skip').click()
  await page.waitForFunction(()=>game().review<0&&!game().wiping)
  await page.waitForFunction(()=>game().m.incident?.age>1)
  await el('skip').click()
  await page.waitForFunction(()=>game().m.phase==='restart'&&!game().m.incident&&!game().wiping)
}

export async function playFinishes({page,key,shot,wait,el,results}) {
  const views=new Set()
  for (const [mode,modifier,depth,width,w,h] of [
    ['normal','',25,14,1280,720],['finesse','q',21,-14,1280,720],
    ['driven','c',19,6,844,390],['chip','z',13,3,390,844],
  ]) {
    await page.setViewportSize({width:w,height:h})
    await arrange(page,mode,depth,width)
    await page.waitForFunction(()=>game().m.time-startedCase>.65)
    await key('v')
    await wait()
    if(modifier)await page.keyboard.down(modifier)
    await page.keyboard.down('d')
    await page.waitForFunction(()=>game().m.power>.48,null,{timeout:3000})
    const preview=await page.evaluate(()=>{
      const {m,angle}=game(), g=m.shotGuide('normal')
      const target=m.ball.p.clone().set(105,g.y,g.z)
      const box=document.getElementById('strength').getBoundingClientRect()
      const blocked=['notice','scorebug','coach','pitchMap','bull'].filter(id=>{
        const el=document.getElementById(id),b=el.getBoundingClientRect()
        return b.width>0&&b.height>0&&getComputedStyle(el).visibility==='visible'&&
          Math.min(box.right,b.right)>Math.max(box.left,b.left)&&Math.min(box.bottom,b.bottom)>Math.max(box.top,b.top)
      })
      return {style:g.style,power:g.power,y:g.y,angle,player:projection(m.active.pos),aim:projection(target),blocked,
        label:document.querySelector('#strength small').textContent}
    })
    await shot('aim-'+mode)
    await page.keyboard.up('d')
    if(modifier)await page.keyboard.up(modifier)
    await page.waitForFunction(()=>game().frames.some(f=>f.cue?.kind==='shot'),null,{timeout:3500})
    const strike=await page.evaluate(()=>{
      const {m,frames}=game()
      const f=frames.find(f=>f.cue?.kind==='shot')
      const r=f.runners[f.cue.by]
      return {cue:f.cue.name,technique:r.strikePlan?.finish,kmh:f.velocity.length()*3.6,
        vector:f.velocity.toArray(),direction:m.dir(0),time:f.time,shot:m.lastDelivery}
    })
    console.log(mode,JSON.stringify({preview,strike}))
    views.add(preview.angle)
    assert.equal(preview.style,mode)
    assert.deepEqual(preview.blocked,[])
    assert.equal(strike.shot,mode)
    if(mode==='chip'||mode==='driven')assert.equal(strike.technique,mode)
    assert.ok(strike.vector[0]*strike.direction>0)
    assert.ok(Math.max(...preview.aim.slice(0,2).map(Math.abs))<.97 && Math.max(...preview.player.slice(0,2).map(Math.abs))<.95)
    await shot('flight-'+mode)
    await page.waitForFunction(t=>game().m.time-t>.22,strike.time)
    await key('r')
    await el('transport').waitFor()
    await key('k')
    await wait()
    const check=await page.evaluate(()=>checkPose())
    console.log('Contact',mode,check.part,check.gapMM,'mm, replay Δ',check.mm)
    assert.ok(check.mm<.36 && Math.abs(check.gapMM)<10)
    assert.equal(check.name,strike.cue)
    await shot('finish-'+mode)
    results.push({mode,preview,strike,check})
    await el('skip').click()
    await page.waitForFunction(()=>game().review<0&&!game().wiping)
  }
  assert.equal(views.size,3)
}

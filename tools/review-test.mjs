// Drive the running, rendered game. Inject observation points in the test
// response only, never a debug API in the game delivered to users.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { gpu } from './chrome.mjs'
import { reviewChallenges, playFinishes } from './review-cases.mjs'

const folder = process.env.REVIEW_DIR
if (folder) mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel:'chrome', args:gpu })
const errors = [], results = []
const page = await browser.newPage({ viewport:{ width:1280, height:720 } })
const shot = async label => {
  if (folder) await page.screenshot({ path:folder+'/'+label+'.jpg', quality:94 })
}
const el = id => page.locator('#'+id)
const key = value => page.keyboard.press(value)
const wait = async () => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))))
page.setDefaultTimeout(120000)
page.on('pageerror', e => { errors.push(e.message); console.error(e.stack) })
page.on('console', m => { if (m.type() === 'error') {errors.push(m.text());console.error(m.text().slice(0,300))} })
try {
  await page.route('**/src/matchGame.ts*',async route=>{
    const response=await route.fetch()
    const code=(await response.text()).replace('pitch.recordPoses(s)', '(pitch.recordPoses(s), window.readLive?.(s))')
    assert.ok(code.includes('window.readLive'))
    await route.fulfill({response,body:code+
      '\nwindow.game=()=>({m,frames,clip,marks,review,reviewIndex,reviewPaused,reviewAngle,reviewView,replayFrame,reviewDirty,menu,pitch,wiping,selectedMark,angle});\n'})
  })
  await page.addInitScript(q=>localStorage.setItem('92.quality',q), process.env.TIER??'1')
  await page.goto(process.env.MATCH_URL??'http://127.0.0.1:4339/', {waitUntil:'domcontentloaded'})
  await el('playMatch').click()
  await el('next').click()
  await el('start').click()
  console.log('Starting match')
  await el('skip').click()
  await el('scorebug').waitFor()
  await page.evaluate(async()=>{
    const paths=performance.getEntriesByType('resource').map(x=>x.name)
    const load=name=>import(paths.find(file=>file.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
    const {byNumber}=await load('arena')
    const {camera,scene}=await load('stage')
    const {crush}=await load('strike')
    const {surfaceProbe}=await import('/tools/surface-probe.mjs')
    const probes=new Map()
    window.projection=v=>v.clone().project(camera).toArray()
    window.bootGap=f=>{
      const r=f.runners[f.cue.by]
      const actor=byNumber.get(r.number)
      if(!probes.has(r.number))probes.set(r.number,surfaceProbe(actor,r.number,scene))
      const face=f.ball.clone().set(Math.sin(r.heading),0,Math.cos(r.heading))
      const power=Math.max(.18,Math.min(1,f.velocity.length()/24))
      const hit=probes.get(r.number)(f.ball,face,r.at,f.velocity,crush(Math.abs(r.kicking))*power)
      return {gapMM:hit.gap*1000,part:hit.nearest}
    }
    const pose=f=>{
      const actor=byNumber.get(f.runners[f.cue.by].number)
      const {root,bones,morph}=actor.pose
      actor.group.updateMatrixWorld(true)
      return {
        visibility:actor.group.visible,point:f.ball.toArray(),clock:f.time,
        bones:bones.map(b=>b.getWorldPosition(root.position.clone()).toArray()),
        quaternions:bones.map(b=>b.quaternion.toArray()), morph:[...morph],
      }
    }
    window.saved=new WeakMap()
    window.readLive=f=>{if(f.cue && f.cue.by>=0) saved.set(f,pose(f))}
    window.checkPose=()=>{
      const {m,selectedMark,clip,review,reviewAngle,replayFrame}=game()
      const f=clip[selectedMark.index], live=saved.get(f)
      const now=pose(f)
      const diff=(a,b)=>Math.max(...a.map((r,i)=>Math.hypot(...r.map((x,j)=>x-b[i][j]))))
      const projected=replayFrame.ball.clone().project(camera)
      return {name:selectedMark.name,who:selectedMark.player,reviewAngle,live:live.visibility,shown:now.visibility,...bootGap(f),
        bones:live.bones.length,age:review-f.time,mm:1000*diff(live.bones,now.bones),
        quaternion:diff(live.quaternions,now.quaternions),morph:diff([live.morph],[now.morph]),
        ball:1000*diff([live.point],[replayFrame.ball.toArray()]),clock:m.time,
        screen:[projected.x,projected.y,projected.z],eye:camera.position.toArray(),
        recorded:clip.length,marks:game().marks.map(m=>m.name)}
    }
    window.liveState=()=>{
      const {m}=game()
      return [m.time,m.elapsed,m.owner,m.control,m.phase,m.ball.p.toArray(),m.ball.v.toArray(),
        m.players.map(p=>[p.number,p.energy,p.cycle,...p.pos.toArray(),...p.vel.toArray()])]
    }
  })
  const verify = async name=>{
    await wait()
    const result = await page.evaluate(()=>checkPose())
    results.push(result)
    console.log(name,JSON.stringify(result))
    await shot(name)
    assert.equal(result.age,0)
    assert.equal(result.bones,81)
    assert.ok(result.live && result.shown)
    assert.ok(result.mm < .36 && result.quaternion < .0001 && result.morph < .0001,'Joint playback error')
    assert.ok(result.ball<.001,'Ball rewind error')
    if(['Pass','Shot','Control','Offside check'].includes(result.name)){
      assert.ok(Math.abs(result.gapMM)<10, 'Foot gap '+result.gapMM+' mm')
      assert.match(result.part,/Foot|Toe/)
    }
    assert.ok(Math.max(...result.screen.slice(0,2).map(Math.abs))<.93 && result.screen[2]<1,'In view')
    return result
  }
  const state=()=>page.evaluate(()=>liveState())
  await key('s')
  await page.waitForFunction(()=>game().m.stats[0].completed>0)
  await page.waitForFunction(()=>game().frames.some(f=>f.cue?.name==='Control'))
  await key('r')
  await el('transport').waitFor()
  const original=await state()
  await key('k')
  const initial=await verify('pass')
  assert.equal(initial.reviewAngle,'Contact')
  assert.ok(initial.marks.includes('Control'))
  await key('.')
  await wait()
  const t=await page.evaluate(()=>game().review)
  await el('stepBack').click()
  const rewound=await verify('passAgain')
  assert.ok(t>await page.evaluate(()=>game().review))
  assert.deepEqual(rewound.eye,initial.eye)
  await el('stepNext').click()
  await key(',')
  await page.mouse.move(690,350)
  await page.mouse.down()
  await page.mouse.move(800,430,{steps:5})
  await page.mouse.up()
  await page.mouse.wheel(0,-240)
  await page.waitForTimeout(200)
  const orbit=await verify('orbit')
  assert.notDeepEqual(orbit.eye,initial.eye)
  const views=new Set()
  for(let i=0;i<6;i++) {
    await key('v')
    await wait()
    const {reviewAngle,eye,mm}=await page.evaluate(()=>checkPose())
    assert.ok(eye.every(Number.isFinite) && mm < .36)
    views.add(reviewAngle)
    await shot(reviewAngle)
  }
  assert.equal(views.size,6)
  await el('reviewMoment').click()
  const receiver=await verify('receive')
  assert.equal(receiver.name,'Control')
  await key('[')
  await verify('passBack')
  for (const [width,height] of [[1366,768],[1024,768],[844,390],[700,370],[568,320],[390,844],[320,640],[1280,720]]) {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(150)
    await wait()
    const wrong=await page.evaluate(()=>{
      const ids='#stepBack,#stepNext,#freeze,#reviewMoment,#reviewAngle,#reviewRate,#scrub,#skip,#replayDetail,#replayBug'
      const rects=[...document.querySelectorAll(ids)].map(x=>[x.id,x.getBoundingClientRect()])
      const failed=[]
      for (const [id,r] of rects) {
        if (r.width<20||r.left<-.01||r.top<0||r.right>innerWidth+.1||r.bottom>innerHeight+.1) failed.push([id,r.toJSON()])
        for (const [other,s] of rects) if(id<other&&Math.min(r.right,s.right)>Math.max(r.left,s.left)+.1&&Math.min(r.bottom,s.bottom)>Math.max(r.top,s.top)+.1)failed.push([id,other])
      }
      return failed
    })
    await shot(width+'x'+height)
    assert.deepEqual(wrong,[],width+'x'+height+' '+JSON.stringify(wrong))
  }
  assert.deepEqual(await state(),original)
  await el('reviewRate').click()
  await el('reviewRate').click()
  assert.equal(await el('reviewRate').innerText(),'⅛×')
  await el('freeze').click()
  await page.waitForFunction(()=>game().review>game().selectedMark.at)
  assert.ok(await page.evaluate(()=>game().review>game().selectedMark.at))
  await el('skip').click()
  await page.waitForFunction(()=>game().review<0 && !game().wiping)
  await page.waitForFunction(t=>game().m.time>t+.1,original[0])
  console.log('Replay left live state intact, resumed')
  await page.evaluate(()=>game().m.begin('Penalty',0,94,0))
  await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Penalty'))
  await el('lift').fill('11')
  await el('pace').fill('110')
  // Each tap nudges aim by 0.3 degrees. Send taps in one browser task so a
  // slow frame between keydown and keyup cannot add a held-key turn.
  const penalty = await page.evaluate(() => {
    const m = game().m
    for (let i = 0; i < 60 && m.manualAim.z > -0.27; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' }))
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft' }))
    }
    return m.manualAim
  })
  assert.ok(penalty.z < -0.245, 'penalty aim ' + penalty.z)
  await page.keyboard.down('d')
  await page.waitForFunction(()=>game().m.power>.62)
  await page.keyboard.up('d')
  await page.waitForFunction(()=>game().m.phase==='goal')
  await page.waitForFunction(()=>game().review>=0 && !game().wiping)
  await key('k')
  const strike=await verify('strike')
  assert.ok(strike.marks.includes('Goal'))
  await key(']')
  await wait()
  await shot('line')
  assert.equal(await page.evaluate(()=>game().selectedMark.kind),'goal')
  await el('skip').click()
  await page.waitForFunction(()=>game().m.phase==='restart')
  assert.equal(await el('scoreline').innerText(),'1 – 0')
  await page.waitForFunction(()=>game().review<0&&!game().wiping)
  // The shared cases specify 3–5 s deadlines, which override the page default.
  // Give those simulation waits headroom on SwiftShader without changing the cases.
  const casePage = process.env.CI ? {
    keyboard: page.keyboard,
    evaluate: page.evaluate.bind(page),
    setViewportSize: page.setViewportSize.bind(page),
    waitForFunction: (fn, arg, options) => page.waitForFunction(fn, arg,
      options?.timeout ? { ...options, timeout: Math.max(30_000, options.timeout) } : options),
  } : page
  await reviewChallenges({page:casePage,key,shot,wait,el,verify,state,results})
  await playFinishes({page:casePage,key,shot,wait,el,results})
  assert.deepEqual(errors,[])
  console.log('Pass, reception, frame stepping, orbit, six views, eight viewports, slow motion, penalty, goal and restart passed')
} catch(error) {
  await shot('error').catch(()=>{})
  throw error
} finally {
  if(folder) writeFileSync(folder+'/results.json',JSON.stringify({results,errors},null,2)+'\n')
  await browser.close()
}

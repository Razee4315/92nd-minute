// Real touch input, including two simultaneous contacts and interrupted gestures.
// Keep the adapter in the test. No debug state ships in the game.
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const base = process.env.MATCH_URL ?? 'http://127.0.0.1:4339/'
const dir = process.env.REVIEW_DIR
if (dir) mkdirSync(dir, {recursive: true})
const browser = await chromium.launch({channel:'chrome', args:[...gpu, '--mute-audio']})
const errors = [], measurements = []
const sizes = [[320,568],[390,844],[430,932],[568,320],[667,375],[768,1024],[1024,768],[1366,768],[844,390]]
try {
  const p = await browser.newPage({
    viewport:{width:844,height:390}, hasTouch:true, isMobile:true, reducedMotion:'reduce',
    userAgent:'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
  })
  p.setDefaultTimeout(90000)
  const cdp = await p.context().newCDPSession(p)
  const find = id => p.locator('#' + id)
  const tap = async id => find(id).tap({timeout:18000})
  const shot = async name => {
    if (dir) await p.screenshot({path:dir+'/' + name + '.jpg',quality:95,timeout:20000})
  }
  const resize = async (width,height) => {
    await p.setViewportSize({width,height})
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  }
  const point = async (id,key=1) => {
    const r = await find(id).boundingBox()
    assert.ok(r,id)
    return {x:r.x+r.width/2,y:r.y+r.height/2,id:key}
  }
  const touch = (type,...touchPoints) => cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints})
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack?.slice(0,420))})
  p.on('console',m=>{if (m.type()==='error') errors.push(m.text().slice(0,240))})
  await p.addInitScript(() => {
    localStorage.setItem('92.quality','0')
    localStorage.setItem('92.sound','off')
  })
  for (const [name,fixture] of [
    ['matchGame','window.mobileGame=()=>({m,input:input(),pitch,flow,setup})'],
    ['attackGame','window.mobileGame=()=>({attempt,input:{x:stickX,z:stickY,sprint}})'],
  ]) {
    await p.route('**/src/'+name+'.ts*',async route=>{
      const response=await route.fetch()
      await route.fulfill({response,body:(await response.text())+'\n'+fixture+'\n'})
    })
  }
  async function checkTargets(attack=false) {
    const data = await p.evaluate(attack => {
      const el=id=>document.getElementById(id)
      const rect=id=>el(id).getBoundingClientRect()
      const bad=[]
      const names=['stick','pass','lob','shoot',attack?'spin':'through','pause','audio']
      const actions=names.slice(1,5)
      if (el('dash') || el('touch').childElementCount!==4) bad.push('extra action')
      const side=document.querySelector('main').dataset.stick
      const size=Number(el('touchSize').value)
      const fade=Number(el('touchFade').value)
      const r=rect(attack?'match':'scorebug')
      if (r.height>34 || r.right>rect('audio').left) bad.push('score')
      for(const name of names) {
        const b=rect(name)
        const x=b.left+b.width/2, y=b.top+b.height/2
        if(b.left<0 || b.right>innerWidth+.1 || b.bottom>innerHeight+.1 || b.top<0) bad.push(name+' offscreen')
        if(b.width<43.9 || b.height<43.9) bad.push(name+' small')
        if(!el(name).contains(document.elementFromPoint(x,y))) bad.push(name+' blocked by '+document.elementFromPoint(x,y)?.id)
        if(name==='stick' && (side==='left') !== (x<innerWidth/2)) bad.push('wrong side')
        if(actions.includes(name)){
          if((side==='left') !== (x>innerWidth/2)) bad.push(name+' on wrong side')
          const c=getComputedStyle(el(name)).backgroundColor
          if(!c.startsWith('rgba(')) bad.push(name+' opaque')
          if(el(name).scrollWidth>el(name).clientWidth+1) bad.push(name+' overflow')
          for(const other of actions) if(other!==name){
            const z=rect(other)
            const gap=Math.hypot(x-z.x-z.width*.5,y-z.y-z.height*.5)-(b.width+z.width)*.5
            if(gap<-.1)bad.push(name+' overlaps '+other+' by '+(-gap).toFixed(2))
          }
        }
      }
      return {mode:attack?'break':'match',side,size,fade,viewport:[innerWidth,innerHeight],bad,
        score:[r.width,r.height],stick:rect('stick').width,pass:rect('pass').width,shoot:rect('shoot').width,
        fill:getComputedStyle(el('pass')).backgroundColor}
    },attack)
    measurements.push(data)
    assert.deepEqual(data.bad,[],JSON.stringify(data))
  }
  async function pace(twoFingers=false) {
    const centre=await point('stick')
    const width=(await find('stick').boundingBox()).width
    const probe=await find('stick').evaluateHandle(stick=>{
      const read=()=>{
        const {input:i}=mobileGame()
        return {run:i.sprint,lit:stick.classList.contains('sprinting'),power:Math.hypot(i.x,i.z)}
      }
      // CDP can acknowledge touchCancel before Chrome dispatches pointercancel.
      // Sample in that event, after the game's handler, before a later frame
      // or unrelated reset could hide a stuck stick.
      const trace={read,cancelled:null}
      stick.addEventListener('pointercancel',()=>{trace.cancelled=read()},{once:true})
      return trace
    })
    const state=()=>probe.evaluate(t=>t.read())
    await touch('Start',centre)
    for(const [f,run] of [[.02,false],[.21,false],[.35,false],[.51,true],[.42,true],[.34,false],[.52,true]]){
      const v={...centre,y:centre.y-f*width}
      await touch('Move',v)
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>done())))
      const s=await state()
      assert.equal(s.run,run,'speed at '+f+' '+JSON.stringify(s))
      assert.equal(s.lit,run)
      if(f===.02)assert.equal(s.power,0)
      if(f===.21)assert.ok(s.power>.4 && s.power<.7)
      if(f>=.35)assert.ok(s.power>.97,'power at '+f+' '+JSON.stringify({s,width,v,centre}))
      if(f===.51 && twoFingers){
        const b=await point('pass',2)
        await touch('Start',v,b)
        assert.ok(await find('pass').evaluate(e=>e.classList.contains('held')))
        assert.equal((await state()).run,true)
        await shot('sprint-and-pass')
        await touch('End',b)
        assert.equal((await state()).run,true)
      }
    }
    await touch('Cancel')
    const delivered=await p.waitForFunction(t=>t.cancelled,probe,{timeout:8000})
    const idle={run:false,lit:false,power:0}
    assert.deepEqual(await delivered.jsonValue(),idle,'stick must clear during pointercancel')
    assert.deepEqual(await state(),idle)
    await delivered.dispose()
    await probe.dispose()
  }
  const setRange=async (id,n)=>{
    await find(id).evaluate((e,n)=>{
      e.value=String(n)
      e.dispatchEvent(new Event('input',{bubbles:true}))
      e.dispatchEvent(new Event('change',{bubbles:true}))
      e.scrollIntoView({block:'center'})
    },n)
    assert.equal(await p.evaluate(id=>localStorage.getItem('92.'+id),id),String(n))
  }
  await p.goto(base,{waitUntil:'domcontentloaded'})
  await find('boot').waitFor({state:'detached'})
  await p.waitForFunction(()=>window.mobileGame)
  await p.evaluate(()=>document.fonts.ready)
  for(const [width,height] of sizes) {
    await resize(width,height)
    await shot('front-'+width)
    const defects=await p.evaluate(()=>{
      const issues=[]
      for(const s of ['#playMatch','#help','#playKicks','#playBreak','#playLeague','#settings','#audio','#playMatch > svg','#matchTitle','#modes b','#modes small']){
        for(const e of document.querySelectorAll(s)){
          const r=e.getBoundingClientRect()
          if(r.left<-.1||r.top<-.1||r.right>innerWidth+.2||r.bottom>innerHeight+.1)issues.push(s+' outside')
          if(e.closest('#modes') && r.right>e.closest('a,button').getBoundingClientRect().right+1)issues.push(s+' clipped')
          if(e.matches('a,button')&&!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))issues.push(s+' covered')
        }
      }
      return issues
    })
    assert.deepEqual(defects,[],'home '+width+': '+defects)
  }
  for(const [i,name] of ['Saqlain','Saqib','Khurram','Anas','Sami','Ali'].entries()){
    for(const [width,height] of [[390,844],[1366,768]]){
      await resize(width,height)
      const src=await p.evaluate(async i=>{
        mobileGame().setup.choose(i,(i+1)%6,0)
        const bg=getComputedStyle(document.querySelector('main'),'::before').backgroundImage
        const source=bg.match(/url\("([^"]+)"\)/)?.[1]
        if(!source)return bg
        const img=new Image()
        img.src=source
        await img.decode()
        return img.src.split('/').at(-1)
      },i)
      assert.equal(src,'hero'+(i?'-'+i:'')+(height>width?'-p':'')+'.webp')
      assert.equal(await p.locator('#homeBadges .badge').count(),2)
      assert.equal(await p.locator('#coverPlayer b').textContent(),name)
      await shot('front-'+name+'-'+width)
    }
  }
  console.log('Verified 12 covers and nine home layouts')
  await resize(844,390)
  await p.evaluate(()=>mobileGame().setup.choose(0,1,0))
  await tap('playMatch')
  await tap('kickNow')
  // With reduced motion, kick-off follows the team sheet directly.
  await find('scorebug').waitFor()
  for(const [width,height] of sizes) {
    await resize(width,height)
    await shot('kickoff-'+width)
    await checkTargets()
  }
  if(await find('coachOff').isVisible())await tap('coachOff')
  await tap('pass')
  await p.waitForFunction(()=>mobileGame().m.stats[0].completed>0,null,{timeout:8000})
  await shot('receive')
  await pace(true)
  const hold=await point('stick')
  await touch('Start',hold)
  await touch('Move',{...hold,y:hold.y-74})
  await p.waitForFunction(()=>mobileGame().input.sprint,null,{timeout:3000})
  await resize(390,844)
  assert.equal(await p.evaluate(()=>mobileGame().input.sprint),false)
  await touch('Cancel')
  await resize(844,390)
  console.log('Two thumbs, sprint, partial speed, hysteresis and cancellation passed')
  await tap('pause')
  await tap('toGuide')
  await find('page-touch').waitFor()
  await shot('guide')
  await tap('menuBack')
  await tap('toSettings')
  await p.locator('#stickSide + .segments').getByText('Right thumb').tap()
  await setRange('touchSize',120)
  await setRange('touchFade',80)
  const preview=await p.locator('#options .touchSample span').first().evaluate(e=>({
    width:e.clientWidth,fill:getComputedStyle(e).backgroundColor,
  }))
  assert.ok(preview.width>65 && preview.fill.endsWith('0.2)'),JSON.stringify(preview))
  await shot('adjust')
  await tap('menuBack')
  await tap('toGuide')
  const reflected=await p.evaluate(()=>{
    const x=name=>document.querySelector('#page-touch [data-key='+name+']').getBoundingClientRect().x
    return x('run')>x('shoot')
  })
  assert.ok(reflected,'Mirror the control guide for left-handed play')
  await tap('menuBack')
  await tap('resume')
  for(const [width,height] of [[320,568],[568,320],[844,390]]) {
    await resize(width,height)
    await shot('left-'+width)
    await checkTargets()
  }
  await p.evaluate(async()=>{
    const {pitch}=mobileGame()
    document.querySelector('main').dataset.weather='snow'
    pitch.setGround('skardu','snow')
    await pitch.artReady(12000)
  })
  await p.waitForTimeout(200)
  await shot('snow')
  await checkTargets()
  await tap('pause')
  await tap('toSettings')
  await setRange('touchSize',85)
  await setRange('touchFade',20)
  await tap('menuBack')
  await tap('resume')
  await resize(390,844)
  await checkTargets()
  await shot('dense')
  await resize(844,390)
  await p.goto(base+'?break',{waitUntil:'domcontentloaded'})
  await find('start').waitFor()
  await tap('start')
  await p.waitForFunction(()=>window.mobileGame?.().attempt.started)
  await shot('attack')
  await checkTargets(true)
  assert.deepEqual(measurements.at(-1).side,'right')
  assert.equal(measurements.at(-1).size,85)
  assert.equal(measurements.at(-1).fade,20)
  await pace()
  // Screenshots and repeated speed checks take real time. The defender
  // can win the ball during that sequence. Start a fresh attack for
  // the bend and pass input so a finished attempt cannot hide the HUD.
  console.log('After stick test',await p.evaluate(()=>mobileGame().attempt.result || 'still playing'))
  await p.reload({waitUntil:'domcontentloaded'})
  await find('start').waitFor()
  await tap('start')
  await p.waitForFunction(()=>window.mobileGame?.().attempt.started)
  await tap('spin')
  assert.equal(await find('spin').getAttribute('aria-pressed'),'true')
  await tap('pass')
  await p.waitForFunction(()=>mobileGame().attempt.passes>0,null,{timeout:5500})
  await shot('counter')
  await p.goto(base+'?kick',{waitUntil:'domcontentloaded'})
  await find('boot').waitFor({state:'detached'})
  for (const [width,height] of [[320,568],[390,844],[568,320],[844,390]]) {
    await resize(width,height)
    await shot('free-'+width)
    const b=await find('shoot').boundingBox()
    assert.ok(b && b.y>0 && b.y+b.height<=height && b.height>=44)
    if (width<height) assert.ok(await find('modes').evaluate(button=>{
      const r=button.getBoundingClientRect(), h=document.getElementById('hint').getBoundingClientRect()
      return r.bottom<h.top && r.left>document.getElementById('scores').getBoundingClientRect().right
    }),'Keep aim hints out of the mode control')
    assert.ok(await find('shoot').evaluate(e=>{
      const r=e.getBoundingClientRect()
      return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    }))
  }
  await p.touchscreen.tap(471,167)
  await touch('Start',await point('shoot'))
  await p.waitForFunction(()=>document.querySelector('#shoot').classList.contains('charging'),null,{timeout:2500})
  await p.waitForTimeout(430)
  await shot('free-charge')
  assert.ok(await find('shoot').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Fit charge percentage in its button')
  await touch('End')
  await find('next').waitFor({timeout:14000})
  await shot('free-result')
  assert.deepEqual(errors,[])
  console.log('Checked',measurements.length,'touch layouts, sizes, handedness, weather, Counterattack and control preferences')
} finally {
  if(dir)writeFileSync(dir+'/touch.json',JSON.stringify({measurements,errors},null,2))
  await browser.close()
}

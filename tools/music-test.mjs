// Through the actual game controls. This probe is served only from the test server.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
const dir = process.env.REVIEW_DIR, errors = [], report = {}
if (dir) mkdirSync(dir, {recursive:true})
try {
  const p = await browser.newPage({
    viewport: {width:844, height:390}, isMobile:true, hasTouch:true, reducedMotion:'reduce',
  })
  p.setDefaultTimeout(90000)
  p.on('pageerror', e => errors.push(e.message))
  await p.addInitScript(() => localStorage.setItem('92.quality','0'))
  await p.route('**/src/gameAudio.ts*', async r => {
    const response = await r.fetch()
    const hook = `
      let meter, measured
      window.readMusic = () => {
        if (!ac || !musicBus) return null
        if (!meter || measured !== ac) {
          measured=ac
          meter=ac.createAnalyser()
          musicBus.connect(meter)
        }
        const wave=new Float32Array(meter.fftSize)
        meter.getFloatTimeDomainData(wave)
        const voice=beds.get('menu')?.source
        return {
          scene:mode, gain:musicBus.gain.value, level:volume, speech:speechBus.gain.value,
          context:ac.state, enabled:musicInPlay, bed:!!voice, target:bedTargets.get('menu'),
          pad:voice?.loopStart, endPad:voice ? voice.buffer.duration-voice.loopEnd : 0,
          rms:Math.sqrt(wave.reduce((z,s)=>z+s*s,0)/wave.length),
          stands:beds.has('stands'), voices:beds.size
        }
      }`
    await r.fulfill({response,body:await response.text()+'\\n'+hook})
  })
  const el = id => p.locator('#'+id)
  const tap = id => el(id).tap()
  const checkReadout=async(id,value)=>{
    const expected=value+'%'
    assert.equal(await el(id).getAttribute('aria-valuetext'),expected)
    assert.equal(await el(id).evaluate(s=>s.previousElementSibling.textContent),expected)
  }
  const read = async key => { report[key]=await p.evaluate(()=>readMusic()); return report[key] }
  const snap = async name => { if(dir) await p.screenshot({path:join(dir,name+'.jpg'),quality:94}) }
  await p.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/')
  await el('boot').waitFor({state:'detached'})
  await tap('settings')
  assert.equal(await el('musicMix').inputValue(), '55')
  await checkReadout('mix',80)
  await checkReadout('musicMix',55)
  await checkReadout('commentaryMix',85)
  assert.equal(await el('musicInPlay').isChecked(), true)
  await snap('sound-settings')
  await tap('close')
  await p.waitForFunction(()=>window.readMusic?.()?.bed && readMusic().rms>.003)
  const menu=await read('menu')
  assert.equal(menu.scene,'menu')
  assert.ok(Math.abs(menu.pad-.25)<1e-6 && Math.abs(menu.endPad-.25)<1e-6)
  await tap('settings')
  await el('musicMix').press('Home')
  await checkReadout('musicMix',0)
  await tap('close')
  await p.waitForFunction(()=>!readMusic().bed && readMusic().gain<.001 && readMusic().rms<.0001)
  const silent=await read('musicMuted')
  assert.equal(silent.level,menu.level)
  assert.equal(silent.speech,menu.speech)
  await p.reload()
  await el('boot').waitFor({state:'detached'})
  await tap('settings')
  assert.equal(await el('musicMix').inputValue(),'0')
  await el('musicMix').press('End')
  await checkReadout('musicMix',100)
  for (let i=0;i<8;i++) await el('musicMix').press('ArrowLeft')
  await tap('close')
  await p.waitForFunction(()=>window.readMusic?.()?.rms>.003 && Math.abs(readMusic().gain-.6)<.005)
  await read('restoredMusic')
  await tap('playMatch')
  await tap('kickNow')
  await el('scorebug').waitFor()
  if(await el('coachOff').isVisible()) await tap('coachOff')
  await tap('pass')
  await p.waitForFunction(()=>readMusic().scene==='match' && readMusic().rms>.0002 && readMusic().stands)
  const active=await read('liveMatch')
  assert.ok(active.target>0 && active.target<menu.target)
  await tap('pause')
  await tap('toSettings')
  await tap('musicInPlay')
  await tap('close')
  await p.waitForFunction(()=>readMusic().scene==='match' && !readMusic().bed && readMusic().context==='running')
  const field=await read('stadiumOnly')
  assert.equal(field.stands,true)
  assert.equal(field.enabled,false)
  assert.equal(field.speech,menu.speech)
  await p.reload()
  await el('boot').waitFor({state:'detached'})
  await tap('settings')
  assert.equal(await el('musicInPlay').isChecked(),false)
  assert.equal(await el('musicMix').inputValue(),'60')
  await checkReadout('musicMix',60)
  await el('commentaryMix').press('ArrowLeft')
  await checkReadout('commentaryMix',80)
  await el('mix').press('ArrowRight')
  await checkReadout('mix',81)
  for (const [width,height] of [[320,568],[390,844],[568,320],[667,375],[740,360],[844,390],[980,430]]) {
    await p.setViewportSize({width,height})
    const issues=await p.locator('.volumeControl').evaluateAll(labels=>labels.filter(label=>{
      const slider=label.querySelector('input'),readout=label.querySelector('span')
      const {left,right,height}=slider.getBoundingClientRect()
      return label.scrollWidth>label.clientWidth+1 || readout.getBoundingClientRect().right>left ||
        right>label.getBoundingClientRect().right+1 || height<38
    }).map(r=>r.textContent))
    assert.deepEqual(issues,[],'slider layout '+width)
    if([320,568,667].includes(width))await snap('volume-'+width)
  }
  assert.deepEqual(errors,[])
  console.log('Menu loop, independent music mute and volume, in-play background, crowd and saved settings passed.')
} finally {
  if(dir)writeFileSync(join(dir,'music.json'),JSON.stringify({report,errors},null,2))
  await browser.close()
}

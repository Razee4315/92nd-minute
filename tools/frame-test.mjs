import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { choose } from './choose.mjs'

// Opt-in benchmark. This probes Chrome's measured rendered frame intervals,
// including the GPU, without a fixture in the shipped JavaScript.
const browser = await chromium.launch({
  channel: 'chrome',
  args: [...gpu, '--enable-precise-memory-info'],
})
try {
  const desktop = process.env.PROFILE_SCREEN === 'desktop'
  const w = Number(process.env.WIDTH ?? (desktop ? 1366 : 844))
  const h = Number(process.env.HEIGHT ?? (desktop ? 768 : 390))
  const deviceScaleFactor = Number(process.env.DPR ?? (desktop ? 1 : 2))
  const weather = process.env.MATCH_WEATHER ?? 'sunny'
  const p = await browser.newPage({
    viewport: {width: w, height: h}, hasTouch: !desktop, deviceScaleFactor,
    reducedMotion: desktop ? 'no-preference' : 'reduce',
  })
  p.setDefaultTimeout(120000)
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,400)) })
  await p.route('**/src/matchGame.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.getFixture=()=>m;\n' })
  })
  const sound=process.env.MATCH_AUDIO==='1'
  await p.addInitScript(([sound,initial]) => {
    performance.setResourceTimingBufferSize(3000)
    localStorage.setItem('92.quality',initial)
    localStorage.setItem('92.sound',sound?'on':'off')
  },[sound,process.env.MENU_QUALITY??'-1'])
  const start=Date.now()
  await p.goto(process.env.MATCH_URL ?? 'http://localhost:4339/')
  await p.locator('#playMatch').click()
  const ground = process.env.MATCH_GROUND ?? 'night'
  await choose(p, 'ground', ground)
  await choose(p, 'weather', weather)
  await choose(p, 'duration', '2')
  await p.locator('#next').click()
  await p.locator('#start').click()
  await p.locator('#pause').waitFor()
  await p.evaluate(() => { getFixture().auto = true })
  await p.waitForFunction(() => getFixture().phase === 'play')
  const readySeconds=(Date.now()-start)/1000
  const seconds = Number(process.env.SAMPLE_SECONDS ?? 15)
  assert.ok(Number.isFinite(seconds) && seconds >= 1)
  // Script time tells the processor's share from the graphics chip's.
  const cdp = await p.context().newCDPSession(p)
  await cdp.send('Performance.enable')
  const script = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value
  const tiers = (process.env.GRAPHICS_TIERS ?? '0,1,2').split(',')
  for (const tier of tiers) {
    assert.ok(['0','1','2','-1'].includes(tier))
    await p.evaluate(tier => {
      const select = document.querySelector('#quality')
      select.value = tier
      select.dispatchEvent(new Event('change'))
    }, tier)
    await p.waitForTimeout(2500)
    if (process.env.PROFILE) {
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
      await cdp.send('Profiler.start')
    }
    const scriptBefore = await script()
    const sample = await p.evaluate(async seconds => {
      const { renderer, modestGpu, mobileGpu, autoQuality } = await import('/src/stage.ts')
      const gl=renderer.getContext()
      const infoExt=gl.getExtension('WEBGL_debug_renderer_info')
      const adapter = infoExt && gl.getParameter(infoExt.UNMASKED_RENDERER_WEBGL)
      const info = renderer.info
      const data = []
      const start = performance.now()
      const memory = () => Math.round(performance.memory.usedJSHeapSize / 1048576)
      let prev = 0, memoryStart = memory(), restarts = 0, lastSummary = false
      let matches = 0, highWater = 0
      await new Promise(resolve => {
        function tick(now) {
          const m = getFixture()
          m.auto = true
          const summary = !document.querySelector('#summary').hidden
          if (summary && !lastSummary) {
            if (m.phase === 'full') matches++
            document.querySelector('#continue').click()
            restarts++
          }
          lastSummary = summary
          if (prev && !summary) data.push(now-prev)
          prev = now
          if (data.length % 120 === 0) highWater = Math.max(highWater, memory())
          if (now-start >= seconds*1000) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      data.sort((a,b)=>a-b)
      const percentile = f => +data[Math.floor(f * (data.length - 1))].toFixed(1)
      return {
        adapter, modestGpu, mobileGpu, auto: autoQuality(),
        lighting:performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname)
          .filter(path=>/\/looks\/(hd|phone)\/light\/.*webp/.test(path)),
        frames: data.length, fps: +(data.length*1000/(prev-start)).toFixed(1),
        medianMs: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99),
        over100ms: data.filter(t=>t>100).length,
        resolution: [renderer.domElement.width,renderer.domElement.height],
        memoryStart, memoryEnd: memory(), highWater, restarts, matches,
        textures:info.memory.textures, geometries:info.memory.geometries,
        contextLost:renderer.getContext().isContextLost(),
      }
    }, seconds)
    sample.scriptMs = +(((await script()) - scriptBefore) * 1000 / sample.frames).toFixed(2)
    console.log(JSON.stringify({ground,weather,tier,seconds,w,h,deviceScaleFactor,sound,readySeconds,...sample}))
    if(process.env.FRAME_SNAP && process.env.REVIEW_DIR) {
      mkdirSync(process.env.REVIEW_DIR,{recursive:true})
      await p.screenshot({path:process.env.REVIEW_DIR+'/'+ground+'-'+weather+'-'+tier+'.jpg',quality:94})
    }
    if (process.env.PROFILE) {
      // Where the processor's time goes: each function's own share, in microseconds a frame.
      const { profile } = await cdp.send('Profiler.stop')
      const own = new Map()
      const names = new Map(profile.nodes.map((n) => [n.id, n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop().split('?')[0] + ':' + (n.callFrame.lineNumber + 1)]))
      profile.samples.forEach((id, i) => own.set(names.get(id), (own.get(names.get(id)) ?? 0) + profile.timeDeltas[i]))
      for (const [name, us] of [...own].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log('PROFILE', Math.round(us / sample.frames), name)
    }
    assert.equal(sample.contextLost,false)
    assert.ok(sample.frames > 1)
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
}

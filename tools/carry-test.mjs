// Follow one thumb from first acceleration until a real goalkeeper takes the
// ball. Only the starting formation and the display clock are test-controlled.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { arrange } from './review-cases.mjs'

const out = process.env.REVIEW_DIR
if (out) mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
  })
  page.setDefaultTimeout(90000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints })
  const el = id => page.locator('#' + id)
  await page.addInitScript(() => {
    localStorage.setItem('92.quality', '0')
    localStorage.setItem('92.sound', 'off')
  })
  await page.route('**/src/matchGame.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: await response.text() +
      '\nwindow.game=()=>({m,frames,play,input,freeze(){cancelAnimationFrame(rafId);rafId=0;owed=0}})\n' })
  })
  if (out) await page.exposeFunction('captureCarry', async name => {
    await page.screenshot({ path: out + '/carry-' + name + '.jpg', quality: 95 })
  })
  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/', { waitUntil: 'domcontentloaded' })
  for (const id of ['playMatch', 'next', 'start']) await el(id).tap()
  await el('scorebug').waitFor()
  if (await el('coachOff').isVisible()) await el('coachOff').tap()
  await el('stick').waitFor()
  await page.evaluate(() => game().freeze())
  await arrange(page, 'claim', 26)
  const box = await el('stick').boundingBox()
  assert.ok(box && box.width > 0)
  const thumb = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const steer = async travel => {
    await touch('Move', { ...thumb, x: thumb.x + box.width * travel })
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done())))
    return page.evaluate(() => {
      const { sprint, analog, x, z } = game().input()
      return { sprint, analog, x, z, ring: document.getElementById('stick').classList.contains('sprinting') }
    })
  }
  // One play() advances one regular 60 Hz physics step. Keep the entire
  // movement, pose, recording and HUD path, drawing pixels for the stills.
  const advance = async ({ count, running }) => {
    const path = performance.getEntriesByType('resource').find(r => r.name.includes('/src/stage.ts')).name
    const { renderer } = await import(path)
    const { probeDraw } = await import('/tools/probe-render.mjs')
    const { m, play, input } = game()
    const p = m.players[9], keeper = m.players[11], ball = m.ball.p
    const gap = player => Math.hypot(ball.x - player.pos.x, ball.z - player.pos.z)
    const trace = []
    let rolling = false, tapped = false
    for (let i = 0; i < count; ++i) {
      const keys = input(), last = m.touchAt
      const stopped = () => m.owner !== p.i || m.phase !== 'play' || !!m.dead || !!m.incident
      const still = () => {
        if (stopped()) return m.owner === keeper.i && keeper.holding ? 'claim' : 'lost'
        if (!running) return i === count - 1 ? 'jog' : ''
        if (!rolling && p.vel.length() > 6.5 && gap(p) > .8) return 'sprint'
        if (rolling && !tapped && m.touchAt !== last) return 'touch'
        return ''
      }
      probeDraw(renderer, () => play(1 / 60), () => !!still())
      const capture = still()
      trace.push({
        time: m.time - startedCase, phase: m.phase, owner: m.owner, control: m.control,
        x: p.pos.x, z: p.pos.z, speed: p.vel.length(), ballX: ball.x, ballZ: ball.z,
        gap: gap(p), lead: ball.x - p.pos.x, keeperGap: gap(keeper),
        touch: m.owner === p.i && m.touchAt !== last, foot: m.touchFoot, sinceTouch: m.time - m.touchAt,
        sprint: keys.sprint, analog: keys.analog, forward: keys.x,
        action: m.charge >= 0 || !!m.pending || !!m.shot, capture,
      })
      if (capture === 'sprint') rolling = true
      if (capture === 'touch') tapped = true
      if (capture && window.captureCarry) await window.captureCarry(capture)
      if (stopped()) break
    }
    return trace
  }
  await touch('Start', thumb)
  const walk = await steer(.24)
  assert.ok(walk.analog && walk.x > .5 && walk.x < .8 && !walk.sprint && !walk.ring, JSON.stringify(walk))
  const jog = await page.evaluate(advance, { count: 24, running: false })
  assert.equal(jog.at(-1)?.capture, 'jog', 'lost the ball before sprinting')
  const rim = await steer(.54)
  assert.ok(rim.analog && rim.x > .98 && rim.sprint && rim.ring, JSON.stringify(rim))
  const run = await page.evaluate(advance, { count: 300, running: true })
  await touch('End')
  const end = await page.evaluate(() => {
    const { m, input, frames } = game()
    const released = input()
    return {
      released: !released.analog && !released.sprint && !document.getElementById('stick').classList.contains('sprinting'),
      holding: m.players[11].holding, kind: m.saveKind, won: m.playerRatings()[11].tackles,
      recorded: frames.some(f => f.time === m.savedAt && f.runners[11].saveContact),
      shots: m.stats[0].shots, saves: m.stats[1].saves,
    }
  })
  const trace = jog.concat(run), last = run.at(-1)
  const carried = run.slice(0, -1), fast = carried.filter(f => f.speed >= 6.5)
  const fastTouches = fast.filter(f => f.touch)
  const summary = {
    frames: trace.length, jogSpeed: jog.at(-1).speed, peakSpeed: Math.max(...carried.map(f => f.speed)),
    distance: last.x - jog.at(-1).x, touches: carried.filter(f => f.touch).length,
    fastTouches: fastTouches.length, minFastGap: Math.min(...fast.map(f => f.gap)),
    maxFastGap: Math.max(...fast.map(f => f.gap)), maxGap: Math.max(...trace.slice(0, -1).map(f => f.gap)),
    maxTouchAge: Math.max(...fast.map(f => f.sinceTouch)), keeperGap: last.keeperGap,
    owner: last.owner, ...end,
  }
  if (out) writeFileSync(out + '/carry.json', JSON.stringify({ walk, rim, summary, trace, errors }, null, 2))
  console.log('Mobile stick from jog to keeper claim', summary)
  assert.deepEqual(errors, [])
  assert.ok(trace.every((f, i) => Math.abs(f.time - (i + 1) / 60) < 1e-6), 'skipped a physics step')
  assert.ok(trace.every(f => f.phase === 'play' && !f.action), 'unexpected shot, charge or stoppage')
  assert.ok(trace.slice(0, -1).every(f => f.owner === 9 && f.control === 9), 'lost control in open space')
  assert.ok(run.every(f => f.analog && f.sprint && f.forward > .98), 'thumb lost the sprint ring')
  assert.ok(summary.jogSpeed > 1 && summary.jogSpeed < 5 && summary.peakSpeed > 7, 'no distinct acceleration')
  assert.ok(summary.distance > 15 && summary.fastTouches >= 3, 'insufficient touches at speed')
  assert.ok(summary.maxGap <= 1.05 && summary.maxTouchAge < .65, 'ball outran the next touch')
  assert.ok(fast.every(f => f.lead > .15) && summary.maxFastGap - summary.minFastGap > .12, 'missing forward roll')
  assert.ok(carried.some(f => f.capture === 'touch'), 'no return to the boot after a long roll')
  assert.equal(last.capture, 'claim', 'first change of possession should be a goalkeeper claim')
  assert.ok(last.owner === 11 && last.keeperGap <= .8, 'keeper took the ball out of reach')
  assert.deepEqual(end, { released: true, holding: true, kind: 'catch', won: 1, recorded: true, shots: 0, saves: 0 })
} finally {
  await browser.close()
}

// Isolate a one-on-one, then drive Counterattack through its real phone controls.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const dir = process.env.REVIEW_DIR
if (dir) mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 844, height: 390 } })
  page.setDefaultTimeout(process.env.CI ? 120_000 : 45_000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  const el = name => page.locator('#' + name)
  await page.addInitScript(() => localStorage.setItem('92.quality', '0'))
  // Read the actual attempt and replay without adding a shipping debug API.
  await page.route('**/src/attackGame.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: await response.text() +
      '\nwindow.counter = () => ({ attempt, lastReplay });\n' })
  })
  await page.goto((process.env.MATCH_URL ?? 'http://127.0.0.1:4339/') + '?break', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => typeof window.counter === 'function')
  await el('start').waitFor()
  if (!await el('stick').isVisible()) await page.touchscreen.tap(423, 90)
  await el('stick').waitFor()
  await page.evaluate(async () => {
    const paths = performance.getEntriesByType('resource').map(r => r.name)
    const mod = name => import(paths.find(url => url.includes('/src/' + name + '.ts')) ?? '/src/' + name + '.ts')
    const [{ keeper }, { football }, { scene }, { surfaceProbe }] = await Promise.all([
      mod('arena'), mod('equipment'), mod('stage'), import('/tools/surface-probe.mjs'),
    ])
    const { attempt: a } = window.counter()
    // Put both defenders behind the play. The keeper starts on his line.
    a.ball.x += 96 - a.runner.pos.x
    a.runner.pos.x = 96
    a.runners.slice(3).forEach((r, i) => r.pos.set(63, 0, i ? 17 : -17))
    const measure = surfaceProbe(keeper, -1, scene)
    window.sampleScoop = replay => {
      const { attempt, lastReplay } = window.counter()
      const frame = replay ? lastReplay : attempt
      if (!replay && attempt.result && attempt.gatherAge < 0) throw Error('Walk ended in ' + attempt.result)
      if (!frame || frame.gatherAge < 0) return false
      const { keeperX, keeper: z, gatherAge, time, ball } = frame
      const pose = measure(football.position, ball.clone().set(-1, 0, 0), ball.clone().set(keeperX, 0, z))
      return {
        time, gatherAge, keeperX, hipX: pose.spine[0][0], ball: football.position.toArray(),
        reach: Math.hypot(ball.x - keeperX, ball.z - z),
        nearest: pose.nearest, skinGapMM: Math.round(1000 * pose.gap),
        shot: !!attempt.flight, runnerX: attempt.runner.pos.x,
      }
    }
  })

  const thumb = await page.context().newCDPSession(page)
  async function steer(travel) {
    const stick = await el('stick').boundingBox()
    const x = stick.x + stick.width / 2, y = stick.y + stick.height / 2
    await thumb.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await thumb.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x, y: y - travel * stick.width }],
    })
  }
  const release = () => thumb.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const sample = async replay => (await page.waitForFunction(r => window.sampleScoop(r), replay)).jsonValue()
  await steer(.22) // walk at about 60% tilt, inside the sprint ring
  const live = await sample(false)
  await release()
  await el('result').waitFor()
  assert.equal(await el('title').textContent(), 'Saved')
  assert.match(await el('detail').textContent(), /keeper/i)
  assert.equal(await page.locator('#attempts .goal').count(), 0)
  if (dir) await page.screenshot({ path: dir + '/counter-saved.jpg', quality: 92 })
  await page.waitForTimeout(400) // result card guards against a stray thumb for 350 ms
  await el('replay').tap()
  await el('review').waitFor()
  const replay = await sample(true)
  await el('result').waitFor()
  console.log('Counterattack live and replay scoop', { live, replay })
  if (dir) writeFileSync(dir + '/counter-touch.json', JSON.stringify({ live, replay }, null, 2))
  for (const frame of [live, replay]) {
    assert.ok(!frame.shot && frame.runnerX > 98 && frame.runnerX < 101, 'Walk into a claim before reaching the end stop')
    assert.ok(frame.keeperX < 101 && frame.hipX < 101.5 && frame.reach <= 0.64, 'Keeper must leave his line and reach the ball')
    assert.ok(Number.isFinite(frame.skinGapMM), 'Measure the rendered keeper against the ball')
  }
  assert.ok(Math.abs(replay.keeperX - live.keeperX) < .01)
  assert.equal(await page.locator('#attempts .miss').count(), 1, 'Replay must not count the claim twice')
  await page.waitForTimeout(400)
  await el('next').tap()
  await el('stick').waitFor()
  assert.equal(await el('level').textContent(), 'Attack 2 / 5')
  await steer(.54)
  await page.waitForFunction(() => window.counter().attempt.runner.velocity.x > 7)
  await release()
  assert.equal(await el('force').isVisible(), false, 'Resuming movement must not charge a shot')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

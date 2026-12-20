import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11'],
})
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, hasTouch: true })
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.stack?.slice(0, 400))
  })
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  })
  // Local browser-only fixture. Expose the running match for clock jumps and set pieces.
  await p.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text()) + '\nwindow.getFixture=()=>m;\n',
    })
  })
  await p.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (...args) {
      if (args[0] instanceof AudioDestinationNode) {
        const analyser = this.context.createAnalyser()
        window.meter = analyser
        connect.call(this, analyser)
      }
      return connect.apply(this, args)
    }
  })
  const el = (n) => p.locator('#' + n)
  const snap = async (n) => {
    if (process.env.REVIEW) await p.screenshot({ path: '.capture/' + n + '.png' })
  }
  await p.goto(process.env.MATCH_URL ?? 'http://localhost:4339/', { waitUntil: 'networkidle' })
  await p.waitForFunction(() => window.getFixture)
  await p.waitForTimeout(680)
  await snap('menu')
  await el('help').click()
  await el('resume').click()
  assert.equal(await p.locator('canvas').count(), 0)
  await el('playMatch').click()
  await el('duration').selectOption('2')
  await snap('club-selection')
  await el('next').click()
  await p.locator('[data-shape="4-4-2"]').click()
  await p.waitForTimeout(400)
  await snap('formation-selection')
  await el('start').click()
  await el('skip').waitFor()
  await snap('walkout')
  await el('skip').click()
  await el('scorebug').waitFor()
  assert.equal(await p.evaluate(() => window.getFixture().players.length), 22)
  await snap('kickoff')
  await p.keyboard.press('s')
  await p.waitForFunction(() => getFixture().stats[0].completed > 0, null, { timeout: 5000 })
  await p.keyboard.down('ArrowRight')
  await p.keyboard.down('w')
  await p.waitForTimeout(580)
  await snap('drive')
  await p.keyboard.up('w')
  await p.keyboard.up('ArrowRight')
  const rms = () =>
    p.evaluate(() => {
      const a = new Float32Array(meter.fftSize)
      meter.getFloatTimeDomainData(a)
      return Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
    })
  const volume = await rms()
  assert.ok(volume > 0.0001 && volume < 0.8)
  await el('audio').click()
  await p.waitForTimeout(500)
  assert.ok((await rms()) < 0.0001)
  await el('audio').click()
  await p.keyboard.press('v')
  await p.keyboard.press('Escape')
  await el('resume').waitFor()
  const paused = await el('clock').innerText()
  await p.waitForTimeout(300)
  assert.equal(await el('clock').innerText(), paused)
  const moment = await p.evaluate(() => getFixture().time)
  await el('recent').click()
  await el('freeze').click()
  await el('scrub').fill('700')
  await p.waitForTimeout(150)
  assert.equal(await el('scrub').inputValue(), '700')
  await el('scrub').fill('200')
  await p.keyboard.press('ArrowRight')
  assert.equal(await el('scrub').inputValue(), '225')
  await el('scrub').fill('1000')
  await p.keyboard.press('Space')
  await p.waitForFunction(() => {
    const v = document.querySelector('#scrub').valueAsNumber
    return v > 0 && v < 1000
  })
  await el('scrub').fill('200')
  await p.keyboard.press('p')
  await el('resume').click()
  await el('reviewRate').click()
  assert.equal(await el('reviewRate').innerText(), '1×')
  await snap('scrub')
  await el('skip').click()
  await el('resume').waitFor()
  assert.equal(await p.evaluate(() => getFixture().time), moment)
  await el('manage').click()
  await el('shape').selectOption('3-5-2')
  await p.locator('#lineup button').nth(4).click()
  const selectedName = await p.evaluate(() => getFixture().players[5].name)
  const details = await el('playerDetails').innerText()
  assert.ok(details.includes(' ' + selectedName + ' · ') && details.includes('% stamina'), details)
  await el('reserve').selectOption('14')
  const reserveName = await p.evaluate(() => getFixture().bench.find((r) => r.number === 14).name)
  assert.ok((await p.locator('#reserve option:checked').innerText()).endsWith(' ' + reserveName))
  await el('replace').click()
  assert.equal(await p.evaluate(() => getFixture().changes.get(5)), 14)
  await snap('team')
  await el('resume').click()
  await p.evaluate(() => getFixture().begin('Throw-in', 0, 72, -34))
  assert.equal(await p.evaluate(() => getFixture().players[5].number), 14)
  await p.waitForTimeout(240)
  await snap('throw')
  await p.keyboard.press('a')
  await p.waitForFunction(() => getFixture().owner === -1)
  await p.evaluate(() => getFixture().begin('Penalty', 0, 94, 0))
  await p.waitForFunction(() => document.querySelector('#notice').textContent.includes('Penalty'))
  await p.keyboard.down('ArrowUp')
  await p.keyboard.down('d')
  await p.waitForFunction(() => getFixture().power > 0.62)
  await p.keyboard.up('d')
  await p.keyboard.up('ArrowUp')
  await p.waitForFunction(() => getFixture().phase === 'goal', null, { timeout: 5000 })
  await p.waitForTimeout(1140)
  await snap('goal')
  console.log('Crowd RMS', volume, 'Goal RMS', await rms())
  await p.waitForFunction(
    () => document.querySelector('#highlight small').textContent === 'Instant replay',
    null,
    { timeout: 9000 },
  )
  await snap('replay')
  await el('skip').click()
  assert.equal(await el('scoreline').innerText(), '1 – 0')
  const fastForward = () =>
    p.evaluate(() => {
      const m = getFixture()
      m.phase = 'play'
      m.elapsed = m.minutes * 30 - 0.02
    })
  await fastForward()
  await el('summary').waitFor()
  await snap('half')
  await el('halfTeam').click()
  await p.locator('#lineup button').nth(8).click()
  await el('reserve').selectOption('11')
  await el('replace').click()
  assert.equal(await p.evaluate(() => getFixture().players[9].number), 11)
  assert.equal(await el('subToast').evaluate(node => node.hidden), true)
  await el('resume').click()
  await el('continue').click()
  assert.equal(await p.evaluate(() => getFixture().dir(0)), -1)
  await p.waitForFunction(() => getFixture().phase === 'play')
  await fastForward()
  await el('summary').waitFor()
  await el('again').click()
  await el('skip').click()
  await el('summary').waitFor()
  await el('continue').click()
  assert.equal(await p.evaluate(() => getFixture().stats[0].goals), 0)
  assert.equal(await p.evaluate(() => getFixture().players[9].number), 10)
  await el('skip').click()
  await p.setViewportSize({ width: 390, height: 844 })
  await snap('phone-match')
  await el('pass').tap()
  await p.waitForFunction(() => getFixture().stats[0].completed > 0)
  const stick = await el('stick').boundingBox()
  await p.mouse.move(stick.x + stick.width * 0.85, stick.y + stick.height / 2)
  await p.mouse.down()
  await p.waitForFunction(() => getFixture().active.vel.x > 3)
  await p.mouse.up()
  await p.evaluate(() => getFixture().begin('Penalty', 0, 94, 0))
  await el('pass').waitFor({state: 'hidden'})
  const shoot = await el('shoot').boundingBox()
  await p.mouse.move(shoot.x + shoot.width / 2, shoot.y + shoot.height / 2)
  await p.mouse.down()
  await p.mouse.move(shoot.x + shoot.width / 2, shoot.y - 55)
  await p.waitForFunction(() => getFixture().spin !== 0)
  await el('shoot').dispatchEvent('pointercancel', {pointerId: 1})
  await p.mouse.up()
  assert.deepEqual(await p.evaluate(() => {
    const m = getFixture()
    return [m.charge, m.spin, m.stats[0].shots]
  }), [-1, 0, 0])
  await el('pause').tap()
  await el('manage').tap()
  await snap('phone-team')
  await el('resume').tap()
  assert.deepEqual(errors, [])
  console.log(
    'Match, kick-off, pass, movement, audio level, mute, pause, restart, goal, replay, half and full time, substitution, side change, rematch and touch controls passed.',
  )
} finally {
  await browser.close()
}

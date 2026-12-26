import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { choose } from './choose.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: 'chrome',
  args: gpu,
})
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, hasTouch: true })
  // A 5.2 s goal celebration can take 39 s at 2 fps and 1/15 s per frame.
  if (process.env.CI) p.setDefaultTimeout(120_000)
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
  await p.goto(process.env.MATCH_URL ?? 'http://localhost:4339/', { waitUntil: 'networkidle', timeout:120000 })
  await p.waitForFunction(() => window.getFixture)
  await p.waitForTimeout(680)
  await snap('menu')
  await el('help').click()
  await el('resume').click()
  assert.equal(await p.locator('canvas').count(), 0)
  await el('playMatch').click()
  await choose(p, 'duration', '2')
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
  await p.waitForFunction(() => getFixture().stats[0].completed > 0)
  const driveStart = await p.evaluate(() => getFixture().time)
  await p.keyboard.down('ArrowRight')
  await p.keyboard.down('w')
  await p.waitForFunction(start => getFixture().time >= start + 0.58, driveStart)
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
  // There is no last play to watch while a dead ball is being set up. Play on for a moment then.
  for (let i = 0; i < 6; i++) {
    if ((await el('recent').isVisible()) && (await el('recent').isEnabled())) break
    await el('resume').click()
    // A throw-in or free kick of your own waits for you, so take it.
    await p.waitForFunction(() => {
      const m = getFixture()
      return m.live && (m.phase === 'play' || (m.phase === 'restart' && m.holder?.team === 0 && !m.pending))
    })
    if (await p.evaluate(() => getFixture().phase === 'restart')) await p.keyboard.press('s', { delay: 160 })
    await p.waitForFunction(() => getFixture().phase === 'play' && !getFixture().incident && !getFixture().dead)
    const resumed = await p.evaluate(() => getFixture().time)
    await p.waitForFunction(start => getFixture().time >= start + 0.5, resumed)
    await p.keyboard.press('Escape')
    await el('resume').waitFor()
  }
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
  await p.locator('#shape + .segments').getByText('3-5-2').click()
  assert.equal(await p.evaluate(() => getFixture().shape), '3-5-2')
  await p.locator('#lineup button').nth(4).click()
  const selectedName = await p.evaluate(() => getFixture().players[5].name)
  const details = await el('playerDetails').innerText()
  assert.ok(details.includes(' ' + selectedName + ' · ') && details.includes('% stamina'), details)
  await choose(p, 'reserve', '14')
  const reserveName = await p.evaluate(() => getFixture().bench.find((r) => r.number === 14).name)
  assert.ok((await el('reserveName').innerText()).trim().endsWith(' ' + reserveName))
  await el('replace').click()
  assert.equal(await p.evaluate(() => getFixture().changes.get(5)), 14)
  await snap('team')
  await el('resume').click()
  await p.evaluate(() => getFixture().begin('Throw-in', 0, 72, -34))
  assert.equal(await p.evaluate(() => getFixture().players[5].number), 14)
  await p.waitForFunction(() => getFixture().restart === 'Throw-in' && !!getFixture().manualAim)
  await snap('throw')
  await p.keyboard.press('a')
  await p.waitForFunction(() => getFixture().owner === -1)
  await p.evaluate(() => getFixture().begin('Penalty', 0, 94, 0))
  await p.waitForFunction(() => document.querySelector('#notice').textContent.includes('Penalty'))
  // Pick the far side with the horizontal control. Up now changes height.
  await el('lift').fill('11')
  await el('pace').fill('110')
  // Each tap nudges aim by 0.3 degrees. Send taps in one browser task so a
  // slow frame between keydown and keyup cannot add a held-key turn.
  const penalty = await p.evaluate(() => {
    const m = getFixture()
    for (let i = 0; i < 60 && m.manualAim.z > -0.27; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' }))
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft' }))
    }
    return m.manualAim
  })
  assert.ok(penalty.z < -0.245, 'penalty aim ' + penalty.z)
  assert.ok(penalty.z > -0.32 && penalty.z < -0.24, 'penalty aim ' + penalty.z)
  assert.equal(penalty.elevation, 11)
  assert.equal(penalty.speed, 110)
  await p.keyboard.down('d')
  await p.waitForFunction(() => getFixture().power > 0.62)
  await p.keyboard.up('d')
  await p.waitForFunction(() => getFixture().phase === 'goal')
  await p.waitForTimeout(1140)
  await snap('goal')
  // The card with the scorer never lies on the word, on any screen and with the longest of names.
  const size = p.viewportSize()
  for (const [width, height] of [[1366, 768], [1920, 1080], [1024, 768], [844, 390], [568, 320], [390, 844]]) {
    await p.setViewportSize({ width, height })
    const touching = await p.evaluate(() => {
      const card = document.querySelector('.hlCard'), name = card.querySelector('b'), before = name.textContent
      const meta = card.querySelector('#hlMeta'), said = meta.textContent
      name.textContent = 'Muhammad Ibrahim Hussaini 12, 34, 56'
      meta.textContent = 'Star strike from 28 m at 112 km/h. Assist: Muhammad Ibrahim'
      const word = document.createRange()
      word.selectNodeContents(document.querySelector('#goalBurst strong'))
      // The letters themselves, from the line they stand on. The box of a line is a good deal taller.
      const strong = document.querySelector('#goalBurst strong'), foot = document.createElement('i')
      foot.style.cssText = 'display:inline-block;width:0;height:0'
      // It may be on its way out already. Here it stands where it stands while it can be read.
      strong.style.animation = 'none'
      strong.append(foot)
      const size = parseFloat(getComputedStyle(strong).fontSize), base = foot.getBoundingClientRect().bottom
      const wide = word.getBoundingClientRect()
      foot.remove()
      strong.style.removeProperty('animation')
      const b = { left: wide.left, right: wide.right, top: base - 0.75 * size, bottom: base + 0.03 * size }
      const a = card.getBoundingClientRect(), skip = document.querySelector('#skip').getBoundingClientRect()
      name.textContent = before
      meta.textContent = said
      const meet = (c) => c.left < b.right && c.right > b.left && c.top < b.bottom && c.bottom > b.top
      return [meet(a) && 'card', meet(skip) && 'skip'].filter(Boolean)
    })
    assert.deepEqual(touching, [], 'around the word Goal at ' + width + ' by ' + height)
  }
  await p.setViewportSize(size)
  console.log('Crowd RMS', volume, 'Goal RMS', await rms())
  await p.waitForFunction(() => document.querySelector('#highlight small').textContent === 'Instant replay')
  await snap('replay')
  await el('skip').click()
  // The painted boards cross on the way out of a replay, and the kick-off is behind them.
  await p.waitForFunction(() => getFixture().phase === 'restart')
  assert.equal(await el('scoreline').innerText(), '1 – 0')
  // Beyond anything the referee can add, and the wait for an attack to end.
  const fastForward = () =>
    p.evaluate(() => {
      const m = getFixture()
      m.phase = 'play'
      m.elapsed = m.minutes * 34 + 4
    })
  await fastForward()
  await el('summary').waitFor()
  await snap('half')
  // There is a match to lose here, so leaving asks first, and Escape opens the pause list.
  await el('exit').click()
  assert.ok(await el('leave').isVisible())
  await el('resume').click()
  await p.keyboard.press('Escape')
  assert.equal(await el('menuTitle').innerText(), 'Half time')
  await el('close').click()
  assert.ok(await el('summary').isVisible())
  await el('halfTeam').click()
  await p.locator('#lineup button').nth(8).click()
  await choose(p, 'reserve', '11')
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
  // The buttons on the glass come back with the first touch.
  assert.equal(await el('pass').isVisible(), false)
  await p.touchscreen.tap(300, 170)
  await snap('phone-match')
  await el('pass').tap()
  await p.waitForFunction(() => getFixture().stats[0].completed > 0)
  const cdp = await p.context().newCDPSession(p)
  const finger = {
    down: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
    move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }),
    up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    cancel: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }),
  }
  const stick = await el('stick').boundingBox()
  // The stick centres under the thumb wherever it lands; the push is what counts.
  await finger.down(stick.x + stick.width / 2, stick.y + stick.height / 2)
  await finger.move(stick.x + stick.width * 0.85, stick.y + stick.height / 2)
  await p.waitForFunction(() => getFixture().active.vel.x > 3)
  await finger.up()
  const pass = await el('pass').boundingBox()
  assert.ok(Math.abs(pass.width - pass.height) < 1, 'Pass should have a circular hit area')
  await finger.down(pass.x + pass.width / 2, pass.y + pass.height / 2)
  await finger.move(pass.x + pass.width / 2 + 28, pass.y + pass.height / 2 - 63)
  await p.waitForFunction(() => document.querySelector('#strength small').textContent.startsWith('MANUAL PASS'))
    .catch(async error=>{
      console.error('Manual touch pass',await p.evaluate(()=>{
        const m=getFixture(), b=document.getElementById('pass')
        return {phase:m.phase,owner:m.owner,controlled:m.control,button:b.className,
          label:document.querySelector('#strength small').textContent,progress:m.stats[0]}
      }))
      throw error
    })
  await finger.up()
  const flight = await p.evaluate(() => getFixture().pending.velocity.toArray())
  assert.ok(flight[0] > 0 && flight[2] < -1.5 * flight[0], 'Pass follows the thumb off the button')
  await p.evaluate(() => getFixture().begin('Penalty', 0, 94, 0))
  await el('pass').waitFor({state: 'hidden'})
  const shoot = await el('shoot').boundingBox()
  await finger.down(shoot.x + shoot.width / 2, shoot.y + shoot.height / 2)
  // Sliding sideways off the button bends a dead ball, without moving the place it is aimed at.
  const straight = await p.evaluate(() => getFixture().manualAim.curve ?? 0)
  await finger.move(shoot.x + shoot.width / 2 - 48, shoot.y + shoot.height / 2)
  await p.waitForFunction((curve) => Math.abs((getFixture().manualAim.curve ?? 0) - curve) > 0.5, straight)
  await finger.cancel()
  assert.deepEqual(await p.evaluate(() => {
    const m = getFixture()
    return [m.charge, m.spin, m.stats[0].shots]
  }), [-1, 0, 0])
  // A foul is when a change is wanted, so the team can be reached from its scene as well.
  await p.evaluate(async () => {
    const { castFoul } = await import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/foulScene.ts')))
    const m = getFixture()
    m.phase = 'play'
    m.pending = null
    m.owner = -1
    m.restart = 'Free kick'
    m.incident = castFoul({ players: m.players, referee: m.referee, offender: 17, victim: 8, card: null, seed: 1, late: 0.5, margin: 0 })
  })
  await el('pause').tap()
  assert.ok(await el('manage').isEnabled())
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

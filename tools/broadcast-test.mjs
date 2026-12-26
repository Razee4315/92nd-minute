import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { choose } from './choose.mjs'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

const browser = await chromium.launch({ channel: 'chrome', args: gpu })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  // At 2 fps with at most 1/15 s of simulation per frame, the keeper's
  // eight-second distribution alone takes a minute on SwiftShader.
  if (process.env.CI) page.setDefaultTimeout(120_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  const el = (id) => page.locator('#' + id)
  const snap = async (name) => {
    if (process.env.REVIEW_DIR) {
      const dir = process.env.REVIEW_DIR + '/broadcast'
      mkdirSync(dir,{recursive:true})
      await page.screenshot({path:dir + '/' + name + '.jpg',quality:94})
    }
    if (process.env.REVIEW) await page.screenshot({ path: '.capture/' + name + '.png' })
  }
  // Fixtures are injected in the test browser only.
  await page.addInitScript(() => localStorage.setItem('92.quality', '0'))
  await page.route('**/src/arena.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text()) + '\nwindow.keeperRig=squad[0].group;',
    })
  })
  await page.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        '\nwindow.fixture=()=>m; window.seekIntro=t=>{intro=t}; window.introTime=()=>intro;' +
        '\nwindow.reviewing=()=>review>=0; window.inWipe=()=>wiping;',
    })
  })
  await page.goto(process.env.MATCH_URL ?? 'http://localhost:4339/')
  await page.waitForFunction(() => window.fixture && !document.getElementById('boot'))
  async function checkVisible(ids) {
    for (const id of ids) {
      const hit = await el(id).evaluate((node) => {
        const r = node.getBoundingClientRect()
        const centre = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return (
          r.width > 0 &&
          r.left >= 0 &&
          r.right <= innerWidth + 1 &&
          r.top >= 0 &&
          r.bottom <= innerHeight + 1 &&
          node.contains(centre)
        )
      })
      assert.ok(hit, id + ' is not reachable at ' + JSON.stringify(page.viewportSize()))
    }
  }
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => innerWidth), width)
    await checkVisible(['playMatch', 'help'])
    await snap('home-' + width)
    await el('playMatch').tap()
    await page.waitForTimeout(300)
    await checkVisible([
      'club0Name',
      'club1Name',
      'kickNow',
      'next',
      'back',
      'groundChip',
      'weatherChip',
      'durationChip',
      'difficultyChip',
    ])
    await snap('setup-' + width)
    await el('next').tap()
    await page.locator('[data-shape="3-5-2"]').tap()
    await page.waitForTimeout(400)
    await snap('shape-' + width)
    await checkVisible(['start', 'back', 'resetXI'])
    await el('back').tap()
    await el('back').tap()
  }
  await el('playMatch').tap()
  // Your club is always on the left. Picking the opponent's club swaps the two.
  await choose(page, 'club1', '2')
  await choose(page, 'club0', '2')
  assert.equal(await el('club1').inputValue(), '0')
  await el('next').tap()
  const shirts = page.locator('#plan button')
  await shirts.nth(1).tap()
  await shirts.nth(3).tap()
  assert.equal(await shirts.nth(1).locator('span').innerText(), 'Yaqoob')
  await el('start').tap()
  await el('skip').waitFor()
  assert.equal(await page.evaluate(() => fixture().shape), '3-5-2')
  assert.equal(await page.evaluate(() => fixture().players[1].name), 'Yaqoob')
  assert.equal(await page.evaluate(() => fixture().players[1].number), 4)
  await snap('entry-phone')
  assert.equal(await page.evaluate(() => fixture().dir(0)), 1)
  await page.evaluate(() => seekIntro(4))
  await page.waitForFunction(() => introTime() > 4)
  await snap('tunnel')
  await page.evaluate(() => seekIntro(9))
  await page.waitForFunction(() => introTime() > 9)
  await snap('anthem')
  await page.evaluate(() => seekIntro(13.1))
  await el('formationBoard').waitFor()
  await page.waitForTimeout(1100)
  await snap('lineup')
  assert.equal(await el('formationBoard').locator('span').count(), 11)
  await el('skip').tap()
  await el('scorebug').waitFor()
  await page.waitForFunction(() => {
    const m = fixture()
    return m.phase === 'restart' && m.restart === 'Kick-off' && m.holder?.team === 0
  })
  await el('pass').tap()
  await page.waitForFunction(() => fixture().phase === 'play')
  assert.equal(await el('scorebug').locator('span').first().textContent(), 'KPL')
  assert.equal(await el('dash').count(), 0)
  await checkVisible(['pass', 'shoot', 'lob', 'stick', 'pause'])
  await el('pause').tap()
  await el('quit').tap()
  await el('leave').waitFor()
  await el('quit').tap()
  await el('playMatch').tap()
  await el('next').tap()
  // The same club comes back with the changes you made, until you reset them.
  assert.equal(await shirts.nth(1).locator('span').innerText(), 'Yaqoob')
  await el('resetXI').tap()
  assert.notEqual(await shirts.nth(1).locator('span').innerText(), 'Yaqoob')
  await page.locator('[data-shape="4-3-3"]').tap()
  await el('start').tap()
  await el('skip').tap()
  await el('scorebug').waitFor()
  await el('through').waitFor()
  await checkVisible(['pass', 'shoot', 'lob', 'through', 'stick', 'pause'])
  await el('pass').tap()
  await page.waitForFunction(() => fixture().stats[0].completed === 1)
  await page.setViewportSize({ width: 844, height: 390 })
  await checkVisible(['pass', 'shoot', 'lob', 'through', 'stick', 'pause'])
  await snap('landscape')
  await page.evaluate(() => {
    const m = fixture()
    m.owner = 17
    m.held = 0
    m.pending = null
    m.control = 9
    m.possession = 1
    m.holder.pos.set(37, 0, 0)
    m.holder.face.set(-1, 0, 0)
    m.holder.stun = 0.26
    m.ball.p.set(36.47, 0.11, 0)
    m.active.pos.set(39, 0, 0)
    m.active.face.set(-1, 0, 0)
    m.active.vel.setScalar(0)
    m.active.stun = m.active.tackle = 0
    m.press('lob', { x: -1, z: 0, sprint: false, press: false })
  })
  await page.waitForFunction(() => fixture().incident?.age > 0.65)
  await snap('fall')
  await page.waitForFunction(() => fixture().incident?.age > 5.2)
  assert.equal(await el('highlight').getAttribute('data-card'), 'yellow')
  await snap('caution')
  await page.waitForFunction(
    () => fixture().restart === 'Free kick' && fixture().phase === 'restart',
  )
  await page.evaluate(() => {
    const m = fixture()
    m.phase = 'play'
    m.owner = -1
    m.lastTouch = 14
    m.ball.p.set(99, 0.11, 10)
    m.ball.v.set(9, 0, 1)
  })
  // The ball goes dead first: play waits, the notice says why, and the buttons stay under the thumbs.
  await page.waitForFunction(() => fixture().dead?.kind === 'Corner')
  await page.waitForFunction(() => document.querySelector('#notice b').textContent.startsWith('Corner, '))
  assert.equal(await page.evaluate(() => fixture().phase + document.querySelector('#onPitch').hidden), 'playfalse')
  await snap('corner')
  // Any button gets on with it. That press takes nothing, and a harmless corner is not shown again.
  await page.waitForFunction(() => {
    const m = fixture()
    if (!m.dead || m.dead.age < 0.7) return false
    document.querySelector('#pass').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true }))
    return !m.dead && m.phase === 'restart' && m.owner >= 0 && !m.pending
  })
  assert.equal(await page.evaluate(() => fixture().restart), 'Corner')
  assert.equal(await page.evaluate(() => reviewing()), false)
  await el('flightControls').waitFor()
  await page.waitForFunction(() => document.querySelector('#shoot').textContent === 'Cross')
  await checkVisible(['shoot', 'pass', 'stick', 'lift', 'pace'])
  await el('shoot').tap()
  await page.waitForFunction(() => fixture().owner === -1)
  await page.evaluate(() => {
    const m = fixture()
    m.owner = -1
    m.target = -1
    m.possession = 1
    m.lastTouch = 17
    m.players[0].pos.set(2, 0, 0)
    m.ball.p.set(2.6, 1.22, 0)
    m.ball.v.set(-12, 0, 0)
  })
  await page.waitForFunction(() => fixture().holder?.holding)
  // After a catch the keeper is yours to walk, throw and kick.
  assert.equal(await page.evaluate(() => fixture().control), 0)
  await page.waitForFunction(() => fixture().held > 0.65)
  const distances = await page.evaluate(() => {
    const ball = fixture().ball.p
    return ['_L_Hand', '_R_Hand'].map((bone) =>
      keeperRig.getObjectByName(bone).getWorldPosition(ball.clone()).distanceTo(ball),
    )
  })
  assert.ok(
    distances.every((d) => d > 0.08 && d < 0.2),
    'Keeper wrists to ball centre ' + distances,
  )
  await snap('keeper')
  await page.waitForFunction(() => !fixture().holder?.holding)
  // A shot just wide is worth another look, but no more than one chance in two gets it.
  let shown = 0
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => {
      const m = fixture()
      m.phase = 'play'
      m.pending = m.dead = null
      m.owner = m.target = -1
      m.lastTouch = 9
      m.shot = true
      m.lastShot = { by: 9, at: m.time, end: '', other: -1 }
      const right = m.dir(0) > 0
      for (const q of m.players) q.pos.x = right ? Math.min(q.pos.x, 90) : Math.max(q.pos.x, 15)
      m.ball.p.set(right ? 103.4 : 1.6, 1, 4.2)
      m.ball.v.set(right ? 24 : -24, 0, 0.4)
    })
    await page.waitForFunction(() => fixture().dead?.cause === 'near')
    // The restart is set before the boards cross and the replay opens.
    await page.waitForFunction(() => !inWipe() && (reviewing() || fixture().phase === 'restart'))
    if (!(await page.evaluate(() => reviewing()))) continue
    shown++
    assert.equal(await el('highlight').locator('small').textContent(), 'So close')
    assert.equal(await el('reviewRate').textContent(), 'Auto')
    assert.match(await el('replayCamTag').textContent(), /[0-9]×/)
    assert.equal(await page.locator('.hlClub').isVisible(), false)
    await snap('so-close')
    await page.waitForFunction(() => !reviewing() && !inWipe())
    assert.equal(await page.evaluate(() => fixture().restart), 'Goal kick')
  }
  assert.equal(shown, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Mobile fixtures, away kickoff, ceremony, touch targets, discipline, dead balls, chance replay and keeper distribution passed.',
  )
} finally {
  await browser.close()
}

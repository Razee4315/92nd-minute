import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { choose } from './choose.mjs'

const browser = await chromium.launch({
  channel: 'chrome',
  args: gpu,
})
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 675 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 1000))
  })
  await page.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text()) + '\nwindow.fixture=()=>m;window.buttons=input;\n',
    })
  })
  const snap = async (name) => {
    if (process.env.REVIEW) await page.screenshot({ path: '.capture/' + name + '.png' })
  }
  await page.goto(process.env.MATCH_URL ?? 'http://localhost:4339/')
  await page.click('#playMatch')
  await choose(page, 'ground', 'skardu')
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [844, 390],
    [1200, 675],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(220)
    await snap('clubs' + width)
    assert.ok(
      await page.locator('#matchSettings').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
  }
  await page.click('#next')
  await page.click('#start')
  await page.locator('#skip').waitFor({ timeout: 60000 })
  await page.waitForTimeout(650)
  await snap('skardu-walkout')
  await page.click('#skip')
  await page.waitForTimeout(500)
  await snap('soil-start')
  assert.equal(await page.evaluate(() => fixture().surface), 'soil')
  // A disconnected controller must not fire a pass when the key-up edge is lost.
  await page.evaluate(() => {
    fixture().begin('Goal kick', 0, 5.5, 6)
    window.pad = {
      connected: true, mapping: 'standard', axes: [0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 2 })),
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.pad] })
  })
  await page.locator('#strength.passing').waitFor()
  await page.evaluate(() => { window.pad.connected = false })
  await page.locator('#strength.passing').waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => fixture().phase), 'restart')
  await page.evaluate(() => { window.pad.connected = true })
  await page.locator('#strength.passing').waitFor()
  await page.evaluate(() => { window.pad.buttons[2].pressed = false })
  await page.waitForFunction(() => fixture().owner === -1)
  await page.evaluate(() => { window.pad.connected = false })
  // Keyboard nudges, analog steering and dragging should retain the exact
  // same bearing after release. Vary elevation and speed independently.
  await page.evaluate(() => fixture().begin('Corner', 0, 104.8, 33.7))
  await page.locator('#flightControls').waitFor()
  const aim = () => page.evaluate(() => ({ ...fixture().manualAim }))
  // A tap nudges immediately. Held steering and the HUD update on game frames.
  const waitForMatchTime = async (seconds) => {
    const now = await page.evaluate(() => fixture().time)
    await page.waitForFunction((until) => fixture().time >= until, now + seconds, {
      polling: 'raf',
      timeout: 15_000,
    })
  }
  const start = await aim()
  await page.keyboard.press('ArrowRight')
  const nudge = await aim()
  assert.ok(nudge.x > start.x && nudge.x - start.x < 0.08)
  await page.keyboard.down('ArrowLeft')
  const heldAt = await page.evaluate(() => fixture().time)
  await page.waitForFunction(
    ({ time, x }) => fixture().time > time && fixture().manualAim?.x < x,
    { time: heldAt, x: start.x },
    { polling: 'raf', timeout: 15_000 },
  )
  await page.keyboard.up('ArrowLeft')
  const retained = await aim()
  assert.ok(retained.x < start.x)
  await waitForMatchTime(0.1)
  assert.deepEqual(await aim(), retained)
  await page.mouse.move(480, 370)
  await page.mouse.down()
  await page.mouse.move(520, 345, { steps: 6 })
  await page.mouse.up()
  const dragged = await aim()
  // A drag carries the landing target: up the screen is further away, so the
  // same angle needs more pace.
  assert.ok(dragged.x > retained.x && dragged.speed > retained.speed)
  assert.equal(dragged.elevation, retained.elevation)
  await page.locator('#lift').fill('22.5')
  await page.locator('#pace').fill('73')
  await page.keyboard.down('d')
  await waitForMatchTime(0.38)
  const set = await aim()
  assert.equal(set.speed, 73)
  assert.equal(set.elevation, 22.5)
  assert.equal(set.x, dragged.x)
  await page.keyboard.up('d')
  const strike = await page.evaluate(() => fixture().pending.velocity.toArray())
  assert.ok(Math.abs(Math.hypot(...strike) * 3.6 - set.speed) < 1e-5)
  assert.ok(Math.abs(Math.atan2(strike[1], Math.hypot(strike[0], strike[2])) * 180 / Math.PI - 22.5) < 1e-5)
  assert.ok(Math.abs(strike[0] / strike[2] - set.x / set.z) < 1e-5)
  await page.waitForFunction(() => fixture().owner === -1)
  for (const [kind, x, z] of [
    ['Corner', 104.8, 33.7],
    ['Corner', 104.8, -33.7],
    ['Throw-in', 64, -34],
    ['Goal kick', 5.5, 6],
    ['Free kick', 82, -3],
  ]) {
    await page.evaluate(([kind, x, z]) => fixture().begin(kind, 0, x, z), [kind, x, z])
    await page.waitForFunction(
      (k) => document.querySelector('#notice').textContent.includes(k),
      kind,
    )
    await waitForMatchTime(0.31)
    await snap(kind.replace(' ', '-') + Math.sign(z))
    await page.keyboard.down('ArrowRight')
    const alignment = await page.evaluate(async () => {
      const { camera } = await import('/src/stage.ts')
      const { x, z } = buttons()
      return camera.matrixWorld.elements[0] * x + camera.matrixWorld.elements[2] * z
    })
    await page.keyboard.up('ArrowRight')
    assert.ok(alignment > 0.99, kind + ' screen right ' + alignment)
    const key = kind === 'Corner' || kind === 'Goal kick' ? 'd' : 's'
    await page.keyboard.down(key)
    await page.waitForFunction(() => fixture().manualAim?.speed > 0)
    await waitForMatchTime(0.29)
    assert.ok(await page.locator('#strength').isVisible())
    await snap('power-' + kind.replace(' ', '-') + Math.sign(z))
    await page.keyboard.up(key)
    await page.waitForFunction(() => fixture().phase === 'play')
    await page.waitForFunction(() => fixture().owner === -1)
    assert.ok(await page.locator('#strength').isHidden())
  }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  const finger = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  for (const [width, height] of [
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => fixture().begin('Corner', 0, 104.7, 33.67))
    await page.waitForFunction(() => document.querySelector('#shoot').textContent === 'Cross')
    // The buttons on the glass come with the first touch.
    await finger('touchStart', width * 0.6, height * 0.35)
    await finger('touchEnd')
    const stick = await page.locator('#stick').boundingBox()
    const before = await aim()
    await finger('touchStart', stick.x + stick.width / 2, stick.y + stick.height / 2)
    await finger('touchMove', stick.x + stick.width * 0.37, stick.y + stick.height * 0.36)
    // Pushing the stick up sends the target away, so the cross needs more pace.
    await page.waitForFunction(a => fixture().manualAim.speed > a.speed && fixture().manualAim.x < a.x, before)
    await finger('touchEnd')
    const box = await page.locator('#shoot').boundingBox()
    await finger('touchStart', box.x + box.width / 2, box.y + box.height / 2)
    await page.locator('#strength.passing').waitFor()
    await page.waitForTimeout(250)
    await snap('touch-cross' + width)
    await finger('touchEnd')
    await page.waitForFunction(() => fixture().owner === -1)
  }
  await page.setViewportSize({ width: 1200, height: 675 })
  await page.evaluate(() => fixture().begin('Free kick', 0, 82, -3))
  await page.evaluate(async () => {
    const { setGround } = await import('/src/ground.ts')
    const { nightStands, daylight, soil, scene } = await import('/src/stage.ts')
    window.checkVenue = (id) => {
      setGround(id)
      const towns = scene.children.filter((x) => x.name === 'Skardu')
      return [nightStands.visible, daylight.value, soil.value, towns.length, towns[0].visible]
    }
    // What the scenery of one ground costs: one draw per mesh, whether in view or not.
    window.venueCost = (id) => {
      const root = id === 'night' ? nightStands : scene.getObjectByName('Skardu')
      const cost = { draws: 1, triangles: 0, ranges: scene.children.filter((x) => x.name === 'Karakoram').length }
      root.traverse((x) => {
        if (!x.isMesh && !x.isLine && !x.isPoints) return
        cost.draws++
        const g = x.geometry
        const corners = g.index ? g.index.count : g.attributes.position.count
        if (x.isMesh) cost.triangles += (corners / 3) * (g.isInstancedBufferGeometry ? g.instanceCount : 1)
      })
      return cost
    }
  })
  for (const [id, expected] of [
    // An old save may still name Valley Park. It is played in Skardu.
    ['valley', [false, true, true, 1, true]],
    ['night', [true, false, false, 1, false]],
    ['skardu', [false, true, true, 1, true]],
  ]) {
    assert.deepEqual(await page.evaluate((id) => checkVenue(id), id), expected)
    const cost = await page.evaluate((id) => venueCost(id), id)
    console.log(id, JSON.stringify(cost))
    // The budget that keeps a phone cool: 20 draws and 60 000 triangles.
    assert.ok(cost.draws <= 20 && cost.triangles <= 60000, id + ' is over budget')
    assert.equal(cost.ranges, 1)
    await page.waitForTimeout(300)
    await snap(id + '-free-kick')
  }
  assert.deepEqual(errors, [])
  console.log('Both venues, an old save, five deliveries and camera-relative input passed')
} finally {
  await browser.close()
}

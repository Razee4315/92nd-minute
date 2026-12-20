import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11'],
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
  await page.selectOption('#ground', 'skardu')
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
  await snap('valley-walkout')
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
    await page.waitForTimeout(310)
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
    await page.waitForFunction(
      () => Number(document.querySelector('#strength .meter').getAttribute('aria-valuenow')) >= 48,
    )
    assert.ok(await page.locator('#strength').isVisible())
    await snap('power-' + kind.replace(' ', '-') + Math.sign(z))
    await page.keyboard.up(key)
    await page.waitForFunction(() => fixture().phase === 'play')
    await page.waitForFunction(() => fixture().owner === -1)
    assert.ok(await page.locator('#strength').isHidden())
  }
  for (const [width, height] of [
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => fixture().begin('Corner', 0, 104.7, 33.67))
    await page.waitForFunction(() => document.querySelector('#shoot').textContent === 'Cross')
    const box = await page.locator('#shoot').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.locator('#strength.passing').waitFor()
    await page.waitForTimeout(250)
    await snap('touch-cross' + width)
    await page.mouse.up()
    await page.waitForFunction(() => fixture().owner === -1)
  }
  await page.setViewportSize({ width: 1200, height: 675 })
  await page.evaluate(() => fixture().begin('Free kick', 0, 82, -3))
  await page.evaluate(async () => {
    const { setGround } = await import('/src/ground.ts')
    const { nightStands, daylight, soil, scene } = await import('/src/stage.ts')
    window.checkVenue = (id) => {
      setGround(id)
      const valleys = scene.children.filter((x) => x.name === 'Skardu valley')
      return [nightStands.visible, daylight.value, soil.value, valleys.length, valleys[0].visible]
    }
  })
  for (const [id, expected] of [
    ['valley', [false, true, false, 1, true]],
    ['night', [true, false, false, 1, false]],
    ['skardu', [false, true, true, 1, true]],
  ]) {
    assert.deepEqual(await page.evaluate((id) => checkVenue(id), id), expected)
    await page.waitForTimeout(300)
    await snap(id + '-free-kick')
  }
  assert.deepEqual(errors, [])
  console.log('Three venues, five deliveries and camera-relative input passed')
} finally {
  await browser.close()
}

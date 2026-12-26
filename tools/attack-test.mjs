import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: 'chrome',
  args: gpu,
})
const errors = []
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1280, height: 720 } })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message.slice(0, 300))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.log(m.text().slice(0, 380))
      errors.push(m.text().slice(0, 100))
    }
  })
  const el = (name) => page.locator('#' + name)
  // Attack runs at most three 1/60 s steps per frame. At 2 fps even a
  // four-second shot and celebration can take 40 seconds on SwiftShader.
  const resultTimeout = process.env.CI ? 90_000 : 30_000
  const inputTimeout = process.env.CI ? 30_000 : 6000
  // Keep the original observation window and allow at least two animation frames.
  const waitForFrames = (minMs) =>
    page.waitForFunction((ms) => new Promise((resolve) => {
      const until = performance.now() + ms
      const check = (now) => now >= until ? resolve(true) : requestAnimationFrame(check)
      requestAnimationFrame(() => requestAnimationFrame(check))
    }), minMs, { timeout: 15_000 })
  const waitForPass = () =>
    page.waitForFunction(() => document.getElementById('number').textContent !== '10', null, {
      timeout: inputTimeout,
    })
  const shot = async (name) => {
    if (process.env.REVIEW) await page.screenshot({ path: '.capture/' + name + '.png' })
  }
  await page.goto((process.env.MATCH_URL ?? 'http://localhost:4339/') + '?break', { waitUntil: 'networkidle' })
  await el('start').waitFor({ timeout: 14000 })
  await page.waitForTimeout(600)
  await shot('start')
  await page.keyboard.press('p')
  // The pause is a short list. Best scores wait until there are some.
  assert.equal(await el('menuTitle').innerText(), 'Paused')
  assert.equal(await el('records').isVisible(), false)
  await el('controls').click()
  assert.equal(await page.locator('.guideBoard:visible').count(), 1)
  await el('menuBack').click()
  await el('resume').click()
  await page.keyboard.down('d')
  await page.keyboard.down('ArrowLeft')
  await page.waitForFunction(() => parseFloat(document.getElementById('power').style.width) >= 28)
  await page.keyboard.up('ArrowLeft')
  await page.waitForFunction(() => parseFloat(document.getElementById('power').style.width) >= 65)
  await page.keyboard.up('d')
  await el('call').waitFor({ timeout: inputTimeout })
  await shot('strike')
  await el('call').waitFor({ state: 'hidden', timeout: resultTimeout })
  await page.waitForTimeout(670)
  await shot('cheer')
  await el('result').waitFor({ timeout: resultTimeout })
  console.log(await el('title').innerText(), await el('detail').innerText())
  const scored = () => page.locator('#attempts .goal').count()
  assert.equal(await scored(), 1)
  await page.keyboard.press('r')
  await el('review').waitFor()
  await page.waitForTimeout(1210)
  await shot('attackReplay')
  await el('skip').click()
  assert.equal(await scored(), 1)
  await el('next').click()
  await page.keyboard.press('a')
  await waitForPass()
  await page.keyboard.down('w')
  await page.keyboard.down('ArrowUp')
  await waitForFrames(530)
  await shot('dribble')
  await page.keyboard.up('ArrowUp')
  await page.keyboard.up('w')
  await page.keyboard.press('s')
  await waitForFrames(950)
  await el('pause').click()
  await el('restart').click()
  // Keys in his hands: their names stand on the screen and the thumb buttons do not, on a touch screen as well.
  assert.equal(await page.locator('.moveKeys').isVisible(), true)
  assert.equal(await el('touch').isVisible(), false)
  assert.equal(await el('stick').isVisible(), false)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  await page.touchscreen.tap(195, 420)
  assert.equal(await page.locator('.moveKeys').isVisible(), false)
  await shot('small')
  // The start card leaves the goal and the men in view, and what is on it can be read.
  for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390]]) {
    await page.setViewportSize({ width, height })
    await waitForFrames(250)
    const problems = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect()
      const card = box('#intro')
      const out = []
      if (card.left < 0 || card.right > innerWidth || card.top < 0 || card.bottom > innerHeight) out.push('outside')
      for (const other of ['#match', '.attack nav', '#stick', '#shoot', '#pass', '#activeMark', '#recipient']) {
        const b = box(other)
        if (b.width && b.left < card.right && b.right > card.left && b.top < card.bottom && b.bottom > card.top) out.push(other)
      }
      return out
    })
    assert.deepEqual(problems, [], 'the start card at ' + width + ' by ' + height)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await waitForFrames(250)
  await el('pass').tap()
  await waitForPass()
  await el('spin').tap()
  await page.waitForFunction(() => document.getElementById('spin').dataset.curl === '-1')
  const thumb = await page.context().newCDPSession(page)
  const shoot = await el('shoot').boundingBox()
  await thumb.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: shoot.x + shoot.width / 2, y: shoot.y + shoot.height / 2 }],
  })
  await el('force').waitFor()
  await thumb.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await el('call').waitFor({ timeout: inputTimeout })
  await el('result').waitFor({ timeout: resultTimeout })
  // The result card ignores touches for its first 350 ms.
  await waitForFrames(350)
  await el('next').click()
  await el('result').waitFor({ state: 'hidden', timeout: inputTimeout })
  // Exercise the standard Gamepad API with a synthetic left stick and shoulder button.
  await page.evaluate(() => {
    const pad = {
      mapping: 'standard',
      connected: true,
      axes: [0, -1],
      buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 4 || i === 7 })),
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  await page.waitForFunction(
    () =>
      document.getElementById('spin').dataset.curl === '-1' &&
      Number(document.getElementById('remaining').textContent) < 13.8,
  )
  await page.evaluate(() => {
    navigator.getGamepads()[0].buttons[0].pressed = true
  })
  await el('force').waitFor({ timeout: inputTimeout })
  await page.evaluate(() => {
    navigator.getGamepads()[0].buttons[0].pressed = false
  })
  await el('call').waitFor({ timeout: inputTimeout })
  await el('result').waitFor({ timeout: resultTimeout })
  // The press that says Resume is not a shot.
  await page.evaluate(() => { for (const b of navigator.getGamepads()[0].buttons) b.pressed = false })
  await waitForFrames(100)
  await el('next').click()
  await page.evaluate(() => window.minuteBack())
  if (!(await el('menu').isVisible())) await el('pause').click()
  await page.waitForFunction(() => document.activeElement?.id === 'resume')
  await page.evaluate(() => { navigator.getGamepads()[0].buttons[0].pressed = true })
  await el('menu').waitFor({ state: 'hidden' })
  await waitForFrames(300)
  assert.equal(await el('force').isVisible(), false, 'Resume does not start a shot')
  await page.evaluate(() => { navigator.getGamepads()[0].buttons[0].pressed = false })
  await waitForFrames(300)
  assert.equal(await el('call').isVisible(), false, 'letting go of Resume does not shoot')
  assert.deepEqual(errors, [])
  console.log('Attack controls, replay, passing, restart and portrait buttons passed.')
} finally {
  await browser.close()
}

import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: 'chrome',
  args: gpu,
})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 680 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto((process.env.MATCH_URL ?? 'http://localhost:4339/') + '?kick', { waitUntil: 'networkidle' })
  const el = (id) => page.locator('#' + id)
  // The run-up, flight and celebration advance by a capped step per frame.
  const resultTimeout = process.env.CI ? 90_000 : 16_000
  // Keep the original observation window and allow at least two animation frames.
  const waitForFrames = (minMs) =>
    page.waitForFunction((ms) => new Promise((resolve) => {
      const until = performance.now() + ms
      const check = (now) => now >= until ? resolve(true) : requestAnimationFrame(check)
      requestAnimationFrame(() => requestAnimationFrame(check))
    }), minMs, { timeout: 15_000 })
  const snap = async (name) => {
    if (process.env.REVIEW) await page.screenshot({ path: '.capture/' + name + '.png' })
  }
  await el('shoot').waitFor()
  await el('pause').click()
  await el('controls').click()
  assert.ok(await el('instructions').isVisible())
  await el('resume').click()
  await el('audio').click()
  assert.equal(await el('audio').getAttribute('aria-pressed'), 'false')
  await el('audio').click()
  for (const name of ['Duel', 'Sudden death', 'Free kick']) {
    await el('modes').click()
    await page.locator('#formats button').filter({ hasText: name }).click()
    assert.equal(await el('mode').textContent(), name)
  }
  await page.keyboard.press('z')
  assert.equal(await page.locator('[aria-label="Bend left"]').getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('c')
  for (let i = 0; i < 5; i++) {
    await el('shoot').waitFor()
    if (i === 2) await page.getByRole('button', { name: 'Bend right' }).click()
    // The game projects the bonus onto the pitch when it draws the new round.
    await waitForFrames(200)
    await snap('round' + i)
    const bonus = await el('bonus').boundingBox()
    await page.mouse.click(bonus.x + bonus.width / 2, bonus.y + bonus.height / 2)
    if (i % 2 === 0) await page.keyboard.down(i === 0 ? 'd' : 'Space')
    else {
      await el('shoot').hover()
      await page.mouse.down()
    }
    // Free-kick power is measured with performance.now() at release.
    await page.waitForTimeout(660)
    if (i % 2 === 0) await page.keyboard.up(i === 0 ? 'd' : 'Space')
    else await page.mouse.up()
    assert.equal(await page.locator('.kick').getAttribute('data-phase'), 'play')
    if (i === 0 && process.env.REVIEW) {
      await el('skip').waitFor({ timeout: resultTimeout })
      await page.waitForTimeout(570)
      await snap('freeCelebrate')
    }
    await el('result').waitFor({ timeout: resultTimeout })
    await snap('result' + i)
    const score = await el('score').innerText()
    console.log(i, await el('title').innerText(), score, await el('detail').innerText())
    if (i === 0) {
      await el('replay').click()
      await el('skip').waitFor()
      await page.waitForTimeout(1150)
      await snap('replay')
      await el('skip').click()
      assert.equal(await el('score').innerText(), score)
    }
    await el('next').click()
  }
  assert.equal(await el('score').innerText(), '0')
  assert.ok(+(await el('best').innerText()) >= 100)
  // The press that says Resume is not a kick.
  await page.evaluate(() => {
    const pad = { mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
    window.padDown = (on) => { pad.buttons[0].pressed = on }
  })
  await el('pause').click()
  await page.waitForFunction(() => document.activeElement?.id === 'resume')
  await waitForFrames(100)
  await page.evaluate(() => window.padDown(true))
  await el('menu').waitFor({ state: 'hidden' })
  await waitForFrames(300)
  assert.equal(await page.locator('#shoot.charging').count(), 0, 'Resume does not start a kick')
  await page.evaluate(() => window.padDown(false))
  await waitForFrames(300)
  assert.equal(await page.locator('.kick').getAttribute('data-phase'), 'aim')
  assert.deepEqual(errors, [])
  console.log('Five shots, aim, curve, pause, replay, audio and restart passed.')
} finally {
  await browser.close()
}

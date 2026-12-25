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
  await el('call').waitFor({ timeout: 6000 })
  await shot('strike')
  await el('call').waitFor({ state: 'hidden' })
  await page.waitForTimeout(670)
  await shot('cheer')
  await el('result').waitFor()
  console.log(await el('title').innerText(), await el('detail').innerText())
  const goals = await el('goals').innerText()
  assert.equal(goals, '1')
  await page.keyboard.press('r')
  await el('review').waitFor()
  await page.waitForTimeout(1210)
  await shot('attackReplay')
  await el('skip').click()
  assert.equal(await el('goals').innerText(), goals)
  await el('next').click()
  await page.keyboard.press('a')
  await page.waitForFunction(() => document.getElementById('number').textContent !== '10', null, {
    timeout: 6000,
  })
  await page.keyboard.down('w')
  await page.keyboard.down('ArrowUp')
  await page.waitForTimeout(530)
  await shot('dribble')
  await page.keyboard.up('ArrowUp')
  await page.keyboard.up('w')
  await page.keyboard.press('s')
  await page.waitForTimeout(950)
  await el('pause').click()
  await el('restart').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  await shot('small')
  await el('pass').tap()
  await page.waitForFunction(() => document.getElementById('number').textContent !== '10', null, {
    timeout: 6000,
  })
  await el('spin').tap()
  await page.waitForFunction(() => document.getElementById('spin').dataset.curl === '-1')
  await el('shoot').hover()
  await page.mouse.down()
  await el('force').waitFor()
  await page.mouse.up()
  await el('result').waitFor({ timeout: 12000 })
  await el('next').click()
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
  await el('force').waitFor({ timeout: 3200 })
  await page.evaluate(() => {
    navigator.getGamepads()[0].buttons[0].pressed = false
  })
  await el('call').waitFor({ timeout: 4000 })
  assert.deepEqual(errors, [])
  console.log('Attack controls, replay, passing, restart and portrait buttons passed.')
} finally {
  await browser.close()
}

import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const browser = await chromium.launch({ channel: 'chrome', args: gpu })
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 6 Build/TQ3A; wv) AppleWebKit/537.36 Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36',
  })
  const cdp = await page.context().newCDPSession(page)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/')
  await page.locator('#settings').waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const trigger of ['#settings', '#pause']) {
    if (trigger === '#pause') {
      for (const id of ['#playMatch', '#next', '#start']) await page.tap(id)
      await page.locator('#pause').waitFor({ timeout: 60000 })
    }
    for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390]]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--safe-left', innerWidth > 600 ? '42px' : '0px')
        document.documentElement.style.setProperty('--safe-bottom', '12px')
      })
      await page.tap(trigger)
      if (trigger === '#pause') {
        // The way back into the game and the way out of it are both on the first screen, unscrolled.
        for (const id of ['#resume', '#quit', '#manage', '#toGuide', '#toSettings']) {
          const r = await page.locator(id).boundingBox()
          assert.ok(r && r.y >= 0 && r.y + r.height <= height, id + ' is in view at ' + width + ' by ' + height)
        }
        // Leaving asks first, and staying is one tap.
        await page.tap('#quit')
        assert.equal(await page.locator('#leave').isVisible(), true)
        await page.tap('#resume')
        assert.equal(await page.locator('#menu').isVisible(), false)
        await page.tap('#pause')
        await page.tap('#toGuide')
        assert.equal(await page.locator('#page-touch').isVisible(), true)
        assert.equal(await page.locator('.menuBody').evaluate(e => e.scrollWidth - e.clientWidth), 0)
        await page.tap('#menuBack')
        await page.tap('#toSettings')
      }
      const body = page.locator('#menu .menuBody')
      const box = await body.boundingBox()
      assert.ok(box.height > 140)
      assert.equal(await body.evaluate(e => e.scrollWidth - e.clientWidth), 0)
      assert.equal(await body.evaluate(e => e.scrollTop), 0)
      assert.ok((await page.locator('#menu .menuHead').boundingBox()).height <= 56)
      // Sound comes first, and the pictures' own choices are buttons side by side.
      const volume = await page.locator('#mix').boundingBox()
      assert.ok(volume.y + volume.height <= box.y + box.height, JSON.stringify({ trigger, width, box, volume }))
      await page.locator('#quality + .segments').getByText('Fast').tap()
      assert.equal(await page.evaluate(() => localStorage.getItem('92.quality')), '0')
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      await body.evaluate(e => { e.scrollTop = 0 })
      const x = box.x + 20
      for (let i = 0; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x, y: box.y + box.height * (0.9 - i / 8) }],
        })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await page.waitForFunction(() => document.querySelector('.menuBody').scrollTop > 0, null, { timeout: 3000 })
      const image = await page.locator('#options img').boundingBox()
      assert.ok(image.height <= 32 && image.width <= 132)
      await body.evaluate(e => { e.scrollTop = e.scrollHeight })
      assert.equal(await page.locator('#menuBack').isVisible(), trigger === '#pause')
      // On a low screen the page has all the room, and the way out is at the top.
      assert.equal(await page.locator('#resume').isVisible(), height > 560)
      await page.tap(width < 500 && height > 560 ? '#resume' : '#close')
      assert.equal(await page.locator('#menu').isVisible(), false)
      console.log(trigger, width, height, 'passed')
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { choose } from './choose.mjs'

const browser = await chromium.launch({ channel: 'chrome', args: gpu })

/** The whole way to a match without a pointer, and every sheet of choices on the way. */
async function keysAndSheets() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // Allow the first request to compile the development modules on a
  // cold machine. Menu interaction still uses the ordinary timeout.
  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/', {timeout:120000})
  await page.locator('#boot').waitFor({ state: 'detached' })
  const at = () => page.evaluate(() => document.activeElement?.id)
  const key = (name) => page.keyboard.press(name)
  const value = (id) => page.locator('#' + id).inputValue()
  const sheet = page.locator('dialog.choice')
  // Somebody new is told where the buttons are, and starts on the gentle side.
  assert.equal(await page.locator('#help').innerText(), 'How to play')
  assert.equal(await value('difficulty'), '0')
  await key('ArrowDown')
  assert.equal(await at(), 'playMatch')
  await key('ArrowDown')
  assert.equal(await at(), 'help')
  await key('ArrowDown')
  assert.ok(['playLeague', 'playKicks'].includes(await at()))
  await key('ArrowUp')
  await key('ArrowUp')
  await key('Enter')
  assert.equal(await at(), 'kickNow')
  await key('ArrowUp')
  assert.match(await at(), /Chip$/, 'Up from Kick off is a setting')
  for (let i = 0; i < 4; i++) await key('ArrowLeft')
  assert.equal(await at(), 'groundChip')
  await key('ArrowRight')
  assert.equal(await at(), 'weatherChip')
  await key('Enter')
  assert.equal(await sheet.locator('[aria-checked="true"]').getAttribute('data-value'), 'sunny')
  await key('ArrowRight')
  await key('Escape')
  await sheet.waitFor({ state: 'detached' })
  assert.equal(await value('weather'), 'sunny', 'closing chooses nothing')
  assert.equal(await page.locator('#teams').isVisible(), true, 'Esc closed the sheet and nothing else')
  assert.equal(await at(), 'weatherChip')
  await key('Enter')
  await key('ArrowRight')
  await key('ArrowRight')
  await key('Enter')
  await sheet.waitFor({ state: 'detached' })
  assert.equal(await value('weather'), 'snow')
  assert.equal(await page.evaluate(() => localStorage.getItem('92.weather')), 'snow')
  await page.waitForFunction(() => document.querySelector('#place img:last-child').matches('.on[src$="skardu-snow.webp"]'))
  // Back on Android closes the sheet first.
  await page.click('#groundChip')
  assert.equal(await page.evaluate(() => window.minuteBack()), true)
  assert.equal(await sheet.count(), 0)
  assert.equal(await page.locator('#teams').isVisible(), true)
  // Everything on every sheet can be reached without scrolling.
  for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390], [1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    for (const id of ['groundChip', 'weatherChip', 'durationChip', 'difficultyChip', 'club0Name']) {
      await page.click('#' + id)
      const outside = await sheet.evaluate((el) => [...el.querySelectorAll('button')].filter((b) => {
        const r = b.getBoundingClientRect()
        // Five lengths on the lowest screen of all are 43 px each. Everywhere else a thumb gets 44.
        const least = innerHeight < 360 ? 40 : 43.9
        return r.width < least || r.height < least || r.left < 0 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1
      }).map((b) => b.textContent))
      assert.deepEqual(outside, [], id + ' at ' + width + ' by ' + height)
      await page.click('.choiceClose')
    }
  }
  // The longest name of a fixture leaves the arrow inside its button.
  await page.setViewportSize({ width: 568, height: 320 })
  await choose(page, 'ground', 'night')
  await choose(page, 'club0', '2')
  await choose(page, 'club1', '5')
  await key('Escape')
  await page.locator('#playMatch').waitFor()
  assert.ok(await page.evaluate(() =>
    document.querySelector('#playMatch > svg').getBoundingClientRect().right <= document.querySelector('#playMatch').getBoundingClientRect().right - 8))
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.click('#playMatch')
  await key('Enter')
  await page.locator('#pause').waitFor({ timeout: 60000 })
  // A list left open goes with the page under it, and what it covered can be used again.
  await page.evaluate(() => {
    const pad = { mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
    window.padDown = (i, on) => { pad.buttons[i].pressed = on }
  })
  await page.locator('#skip').click({ timeout: 2000 }).catch(() => {})
  await page.locator('#scorebug').waitFor()
  await page.waitForTimeout(600)
  await page.click('#pause')
  await page.click('#manage')
  assert.equal(await page.locator('#replace.gold').count(), 0, 'blue is for going on')
  await page.click('#lineup button:nth-child(4)')
  assert.equal(await page.locator('#replace.gold').count(), 1, 'he chose somebody himself')
  await page.click('#reserveName')
  await sheet.waitFor()
  await page.evaluate(() => window.padDown(9, true))
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  assert.equal(await sheet.count(), 0)
  await page.evaluate(() => window.padDown(9, false))
  await page.waitForTimeout(100)
  await page.click('#pause')
  assert.equal(await page.locator('#menu').isVisible(), true)
  // Back on the menu by keys, the button to go on is lit.
  await page.locator('#quit').focus()
  await key('Enter')
  await page.locator('#quit').focus()
  await key('Enter')
  await page.locator('#playMatch').waitFor()
  assert.equal(await at(), 'playMatch')
  assert.deepEqual(errors, [])
  await page.close()
  console.log('Keys, sheets and the first visit passed')
}
try {
  await keysAndSheets()
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 6 Build/TQ3A; wv) AppleWebKit/537.36 Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36',
  })
  const cdp = await page.context().newCDPSession(page)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/', {timeout:120000})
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
      // Small drawings, but a thumb that lands a little beside them still counts.
      const missed = (ids) => page.evaluate((ids) => ids.flatMap((id) => [...document.querySelectorAll(id)].flatMap((e) => {
        if (!e.getClientRects().length) return []
        if (e.closest('dialog')) e.scrollIntoView({ block: 'center' })
        const r = e.getBoundingClientRect()
        const x = r.left + r.width / 2, y = r.top + r.height / 2
        return [-21, 21].filter((d) => !e.contains(document.elementFromPoint(x, y + d))).map((d) => {
          const hit = document.elementFromPoint(x, y + d)
          return `${e.id || e.textContent} in ${innerWidth}: ${d} px from its middle at ${Math.round(y)} lies ${hit?.id || hit?.className || hit?.tagName}`
        })
      })), ids)
      const body = page.locator('#menu .menuBody')
      assert.deepEqual(await missed(['#options .segments button']), [])
      await body.evaluate(e => { e.scrollTop = 0 })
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
      if (trigger === '#pause') {
        if (process.env.REVIEW) await page.screenshot({ path: `.capture/bar-${width}.png` })
        assert.deepEqual(await missed(['.match nav button']), [])
        await page.tap('#pause')
        await page.tap('#toGuide')
        assert.deepEqual(await missed(['.guideTurn button']), [])
        await page.tap('#close')
      }
      console.log(trigger, width, height, 'passed')
    }
  }
  // The longest tips of a first match stay on their plate, and the plate on the screen.
  await page.tap('#pause')
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [568, 320], [640, 360], [667, 375], [740, 360], [844, 390], [820, 1180], [1024, 768]]) {
    await page.setViewportSize({ width, height })
    const spilled = await page.evaluate(async () => {
      document.documentElement.style.setProperty('--safe-left', innerWidth > 600 ? '42px' : '0px')
      const { lessons } = await import('/src/coach.ts')
      const { say } = await import('/src/hints.ts')
      const { Coach, ready } = await import('/src/coach.ts')
      const tip = document.querySelector('#coach'), words = tip.querySelector('span')
      const out = []
      // Added minutes make the score wider, and Pause still has to be there.
      const added = document.querySelector('#added'), was = [added.hidden, added.textContent]
      added.hidden = false
      added.textContent = '+3\u2032'
      const pause = document.querySelector('#pause').getBoundingClientRect()
      if (pause.right > innerWidth - 8) out.push('Pause leaves the screen, ' + Math.round(pause.right))
      ;[added.hidden, added.textContent] = was
      tip.hidden = false
      for (const device of ['touch', 'keys', 'pad']) for (const lesson of [...lessons, 'done']) {
        const coach = new Coach(true, () => {})
        for (const l of lessons) if (l !== lesson) coach.done.add(l)
        say(words, lesson === 'done' ? ready : coach.step(0.1, device, ['move', 'pass', 'shoot'].includes(lesson), lesson === 'shoot' ? 10 : 60, false))
        const a = words.getBoundingClientRect(), b = tip.getBoundingClientRect()
        if (!a.height || a.top < b.top - 0.5 || a.bottom > b.bottom + 0.5 || a.left < b.left || a.right > b.right + 0.5) out.push(device + ' ' + lesson + ' spills')
        if (b.left < 0 || b.right > innerWidth || b.bottom > innerHeight) out.push(device + ' ' + lesson + ' leaves the screen')
        for (const id of ['#scorebug', '.match nav']) {
          const c = document.querySelector(id).getBoundingClientRect()
          if (c.left < b.right && c.right > b.left && c.top < b.bottom && c.bottom > b.top) out.push(device + ' ' + lesson + ' covers ' + id)
        }
      }
      tip.hidden = true
      return out
    })
    assert.deepEqual(spilled, [], 'tips at ' + width + ' by ' + height)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

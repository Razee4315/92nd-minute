// Walks through the game like a new player and saves a picture of every screen.
//   node tools/tour.mjs <folder> <width> <height> [touch]
// Needs a running server (MATCH_URL). Screens it cannot reach are reported and skipped.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const [out, w = 1366, h = 768, kind] = process.argv.slice(2)
if (!out) throw Error('Usage: node tools/tour.mjs <folder> <width> <height> [touch]')
const touch = kind === 'touch'
mkdirSync(out, { recursive: true })
const base = process.env.MATCH_URL ?? 'http://127.0.0.1:4339/'
const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
let failed = false
try {
  const page = await browser.newPage({
    viewport: { width: +w, height: +h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1,
  })
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => { failed = true; console.log('PAGE ERROR', e.message) })
  page.on('console', (c) => c.type() === 'error' && console.log('console', c.text().slice(0, 200)))
  let n = 0
  const wait = (ms) => page.waitForTimeout(ms)
  const shot = (name) =>
    page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.jpg`, type: 'jpeg', quality: 82 })
  const press = async (s) => (touch ? page.tap(s) : page.click(s))
  const seen = (s) => page.locator(s).first().isVisible()
  const step = async (name, run) => {
    try { await run() } catch (e) { failed = true; console.log('FAILED', name, e.message.split('\n')[0]); await shot('failed-' + name) }
  }
  const end = (s) => page.evaluate((s) => { const e = document.querySelector(s); if (e) e.scrollTop = 99999 }, s)

  await page.goto(base)
  await page.locator('#playMatch').waitFor()
  await wait(1200)
  await shot('home')
  await step('help', async () => {
    await press('#help'); await wait(400); await shot('help')
    await end('.menuBody'); await wait(200); await shot('help-end')
    await press('#close'); await wait(300)
  })
  if (await seen('#settings')) await step('settings', async () => {
    await press('#settings'); await wait(400); await shot('settings'); await press('#close'); await wait(300)
  })
  await step('league', async () => {
    await press('#playLeague'); await wait(600); await shot('league'); await press('#back'); await wait(300)
  })
  await step('teams', async () => { await press('#playMatch'); await wait(800); await shot('teams') })
  await step('formation', async () => { await press('#next'); await wait(700); await shot('formation'); await press('#back'); await wait(300) })
  await step('match', async () => {
    await press('#kickNow')
    await page.locator('#skip').waitFor({ timeout: 120000 })
    await wait(2500); await shot('walkout')
    await page.locator('#skip').click({ force: true })
    await page.locator('#scorebug').waitFor()
    await wait(1500); await shot('kickoff')
    await page.keyboard.press('KeyS'); await wait(2500); await shot('play')
    await page.keyboard.down('ArrowRight'); await wait(4000); await shot('play-run')
    await wait(5000); await shot('play-later'); await page.keyboard.up('ArrowRight')
  })
  await step('pause', async () => {
    await press('#pause'); await wait(500); await shot('pause')
    for (const [id, name] of [['#toGuide', 'pause-guide'], ['#toSettings', 'pause-settings'], ['#manage', 'team-sheet']])
      if (await seen(id)) { await press(id); await wait(500); await shot(name); await press('#menuBack'); await wait(200) }
    await press('#quit'); await wait(300); await shot('leave')
    await press('#quit'); await page.locator('#playMatch').waitFor(); await wait(500); await shot('home-again')
  })
  for (const [name, query] of [['free-kick', '?kick'], ['counterattack', '?break']])
    await step(name, async () => {
      await page.goto(base + query)
      await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 120000 })
      await wait(3000); await shot(name)
      await page.keyboard.press('Escape'); await wait(600); await shot(name + '-pause')
    })
} finally {
  await browser.close()
}
if (failed) process.exitCode = 1

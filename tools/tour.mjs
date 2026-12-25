// Walks through the game like a new player and saves a picture of every screen.
//   node tools/tour.mjs <folder> <width> <height> [touch|mouse] [menus|modes]
// "menus" stops before the match and opens every sheet of choices. "modes" shows only the two side games.
// Needs a running server (MATCH_URL). Screens it cannot reach are reported and skipped.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const [out, w = 1366, h = 768, kind, part] = process.argv.slice(2)
if (!out) throw Error('Usage: node tools/tour.mjs <folder> <width> <height> [touch|mouse] [menus|modes]')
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
    page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.jpg`, type: 'jpeg', quality: 86 })
  const press = async (s) => (touch ? page.tap(s) : page.click(s))
  const seen = (s) => page.locator(s).first().isVisible()
  const step = async (name, run) => {
    try { await run() } catch (e) { failed = true; console.log('FAILED', name, e.message.split('\n')[0]); await shot('failed-' + name) }
  }
  /** Puts a thumb down, slides it if asked, and returns the way to lift it. */
  const thumb = async (from, to) => {
    const cdp = await page.context().newCDPSession(page)
    const send = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) })
    await send('touchStart', from)
    if (to) await send('touchMove', to)
    return () => send('touchEnd')
  }
  const end = (s) => page.evaluate((s) => { const e = document.querySelector(s); if (e) e.scrollTop = 99999 }, s)

  /** Opens a sheet of choices, takes its picture and picks one. */
  const sheet = async (button, name, value) => {
    await press(button)
    await page.locator('dialog.choice[open]').waitFor()
    await page.waitForLoadState('networkidle').catch(() => {})
    await wait(450)
    await shot('choose-' + name)
    await press(value ? `.choice [data-value="${value}"]` : '.choiceClose')
    await page.locator('dialog.choice').waitFor({ state: 'detached' })
  }
  const boot = () => page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 120000 })

  if (part !== 'modes') {
  await page.goto(base)
  await page.locator('#playMatch').waitFor()
  await boot()
  await wait(1200)
  await shot('home')
  await step('help', async () => {
    await press('#help'); await wait(400); await shot('help')
    if (part) {
      await press('.guideBoard:not([hidden]) [data-key="shoot"]'); await wait(200); await shot('help-shoot')
      await press('[data-side="defend"]'); await wait(200); await shot('help-without')
      await press('.guideOther button:not([hidden])'); await wait(200); await shot('help-other')
      await press('.guideOther button:not([hidden]) >> nth=1'); await wait(200); await shot('help-third')
    }
    await end('.menuBody'); await wait(200); await shot('help-end')
    await press('#close'); await wait(300)
  })
  if (await seen('#settings')) await step('settings', async () => {
    await press('#settings'); await wait(400); await shot('settings'); await press('#close'); await wait(300)
  })
  await step('league', async () => {
    await press('#playLeague'); await wait(600); await shot('league')
    if (part) {
      await press('[data-club="3"]')
      await press('#leagueAction'); await wait(500); await shot('season')
    }
    await press('#back'); await wait(300)
  })
  await step('teams', async () => { await press('#playMatch'); await wait(1400); await shot('teams') })
  await step('choices', async () => {
    await sheet('#weatherChip', 'weather', part && 'snow'); await wait(900); if (part) await shot('teams-snow')
    await sheet('#groundChip', 'ground', part && 'night'); await wait(900); if (part) await shot('teams-city')
    await sheet('#durationChip', 'length')
    await sheet('#difficultyChip', 'difficulty')
    await sheet('#club0Name', 'club')
    if (part) {
      await sheet('#weatherChip', 'city-weather', 'rain'); await wait(900); await shot('teams-city-rain')
      await sheet('#groundChip', 'ground-rain', 'skardu'); await wait(900); await shot('teams-rain')
      await page.keyboard.press('ArrowUp'); await wait(200); await page.keyboard.press('ArrowUp'); await wait(300)
      await shot('teams-keys')
    }
  })
  if (part) await step('loading', async () => {
    const show = (on) => page.evaluate((on) => { document.getElementById('loadPitch').hidden = !on }, on)
    await show(true); await wait(200); await shot('loading'); await show(false)
  })
  await step('formation', async () => { await press('#next'); await wait(700); await shot('formation'); await press('#back'); await wait(300) })
  if (!part) {
  await step('match', async () => {
    await press('#kickNow')
    await page.locator('#skip').waitFor({ timeout: 120000 })
    await wait(2500); await shot('walkout')
    // Tapped on a phone: a mouse would bring the keys back.
    await page.locator('#skip')[touch ? 'tap' : 'click']({ force: true })
    await page.locator('#scorebug').waitFor()
    await wait(1500); await shot('kickoff')
    // With his own hands: thumbs on the glass, or the keys.
    if (touch) await press('#pass')
    else await page.keyboard.press('KeyS')
    await wait(2500); await shot('play')
    let letGo = () => page.keyboard.up('ArrowRight')
    if (touch) {
      const { x, y, width, height } = await page.locator('#stick').boundingBox()
      letGo = await thumb([x + width / 2, y + height / 2], [x + width * 0.95, y + height / 2])
    } else await page.keyboard.down('ArrowRight')
    await wait(4000); await shot('play-run')
    await wait(5000); await shot('play-later'); await letGo()
  })
  await step('pause', async () => {
    await press('#pause'); await wait(500); await shot('pause')
    for (const [id, name] of [['#toGuide', 'pause-guide'], ['#toSettings', 'pause-settings'], ['#manage', 'team-sheet']])
      if (await seen(id)) { await press(id); await wait(500); await shot(name); await press('#menuBack'); await wait(200) }
    await press('#quit'); await wait(300); await shot('leave')
    await press('#quit'); await page.locator('#playMatch').waitFor(); await wait(500); await shot('home-again')
  })
  }
  }
  if (part !== 'menus') for (const [name, query] of [['free-kick', '?kick'], ['counterattack', '?break']])
    await step(name, async () => {
      await page.goto(base + query)
      await boot()
      await wait(3000); await shot(name)
      if (part) {
        // Aim, and see that the words move on to the next step.
        if (query === '?kick') {
          const from = { x: +w * 0.5, y: +h * 0.45 }, to = { x: +w * 0.56, y: +h * 0.42 }
          if (touch) await (await thumb([from.x, from.y], [to.x, to.y]))()
          else {
            await page.mouse.move(from.x, from.y); await page.mouse.down()
            await page.mouse.move(to.x, to.y, { steps: 4 }); await page.mouse.up()
          }
        } else await press('#start')
        await wait(500); await shot(name + '-started')
      }
      await press('#pause'); await wait(600); await shot(name + '-pause')
      if (part) {
        await press('#controls'); await wait(500); await shot(name + '-guide')
        await press('#menuBack')
        await press(query === '?kick' ? '#change' : '#toOptions'); await wait(400); await shot(name + '-more')
        await press('#menuBack'); await press('#resume'); await wait(300)
        if (touch) {
          const { x, y, width, height } = await page.locator('#shoot').boundingBox()
          const shoot = await thumb([x + width / 2, y + height / 2])
          await wait(650); await shoot()
        } else { await page.keyboard.down('KeyD'); await wait(650); await page.keyboard.up('KeyD') }
        await page.locator('#result').waitFor({ timeout: 20000 }); await wait(500); await shot(name + '-result')
        await press('#next'); await wait(1200); await shot(name + '-second')
      }
    })
} finally {
  await browser.close()
}
if (failed) process.exitCode = 1

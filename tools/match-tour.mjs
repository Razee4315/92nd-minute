// Pictures of every screen a player meets during a match, with the ball put where that screen appears.
//   node tools/match-tour.mjs <folder> <width> <height> [keys|touch|pad] [only,these,names]
// Needs a running server (MATCH_URL). MATCH_GROUND and MATCH_WEATHER choose where it is played.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const [out, w = 1366, h = 768, hands = 'keys', only] = process.argv.slice(2)
if (!out) throw Error('Usage: node tools/match-tour.mjs <folder> <width> <height> [keys|touch|pad] [names]')
const touch = hands === 'touch'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
let failed = false
try {
  const page = await browser.newPage({
    viewport: { width: +w, height: +h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1,
  })
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => { failed = true; console.log('PAGE ERROR', e.message) })
  page.on('console', (c) => c.type() === 'error' && console.log('console', c.text().slice(0, 200)))
  await page.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.getFixture=()=>m;\n' })
  })
  await page.addInitScript(([ground, weather, pad]) => {
    try {
      if (ground) localStorage.setItem('92.ground', ground)
      if (weather) localStorage.setItem('92.weather', weather)
    } catch { /* Nothing stored. */ }
    if (!pad) return
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const one = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, index: 0, id: 'Standard pad', timestamp: 0 }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [one] })
    window.padDown = (i, on) => { buttons[i].pressed = on; buttons[i].value = Number(on) }
  }, [process.env.MATCH_GROUND, process.env.MATCH_WEATHER, hands === 'pad'])

  let n = 0
  const wait = (ms) => page.waitForTimeout(ms)
  const shot = (name) =>
    page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.jpg`, type: 'jpeg', quality: 86 })
  const press = (s) => (touch ? page.tap(s) : page.click(s))
  const padPress = async (i, ms = 90) => {
    await page.evaluate((i) => window.padDown(i, true), i)
    await wait(ms)
    await page.evaluate((i) => window.padDown(i, false), i)
    await wait(60)
  }
  const seen = (s) => page.locator(s).first().isVisible()
  const wanted = only?.split(',')
  const step = async (name, run) => {
    if (wanted && !wanted.includes(name)) return
    try { await run() } catch (e) { failed = true; console.log('FAILED', name, e.message.split('\n')[0]); await shot('failed-' + name).catch(() => {}) }
  }
  const game = (run, arg) => page.evaluate(run, arg)
  const resume = async () => { if (await page.locator('#menu[open]').count()) await press('#close'); await wait(150) }
  const setPiece = async (kind, team, x, z, name) => {
    await game(([kind, team, x, z]) => {
      const m = getFixture()
      m.dead = m.incident = m.pending = m.duel = null
      const ahead = m.dir(team) > 0
      m.begin(kind, team, ahead ? x : 105 - x, z)
    }, [kind, team, x, z])
    await wait(1700)
    await shot(name)
  }
  /** Gives the ball to somebody at a place, with the rest left where they are. */
  const have = (i, x, z) => game(([i, x, z]) => {
    const m = getFixture(), p = m.players[i]
    m.dead = m.incident = m.pending = m.duel = null
    m.phase = 'play'
    for (const q of m.players) q.stun = q === p || !q.role ? 0 : 1.6
    p.pos.set(m.dir(0) > 0 ? x : 105 - x, 0, z)
    p.vel.set(0, 0, 0)
    m.owner = m.lastTouch = i
    m.possession = p.team
    if (!p.team) m.control = i
    m.ball.p.set(p.pos.x + p.face.x * 0.5, 0.11, z)
    m.ball.v.set(0, 0, 0)
  }, [i, x, z])

  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/')
  await page.waitForFunction(() => window.getFixture)
  await page.locator('#playMatch').waitFor()
  await wait(700)
  await step('home-settings', async () => {
    await press('#settings'); await wait(350); await shot('home-settings'); await press('#close'); await wait(200)
  })
  await press('#playMatch')
  await wait(400)
  await press('#kickNow')
  await page.locator('#skip').waitFor({ timeout: 120000 })
  await wait(900)
  await page.evaluate(() => document.querySelector('#skip').click())
  await page.locator('#scorebug').waitFor()
  await wait(1300)
  if (hands === 'pad') await padPress(15)
  await step('kickoff', () => shot('kickoff'))
  if (touch) await press('#pass')
  else if (hands === 'pad') await padPress(2)
  else await page.keyboard.press('KeyS')
  await step('play', async () => { await wait(1500); await shot('play') })
  await step('chance', async () => { await have(9, 91, 4); await wait(450); await shot('chance') })
  await step('defend', async () => { await have(17, 60, -4); await wait(2100); await shot('defend') })
  await step('corner', () => setPiece('Corner', 0, 105, -34, 'corner'))
  await step('throw', () => setPiece('Throw-in', 0, 66, 34, 'throw'))
  await step('free', () => setPiece('Free kick', 0, 82, 6, 'free-kick'))
  await step('penalty', () => setPiece('Penalty', 0, 94, 0, 'penalty'))
  await step('goalkick', () => setPiece('Goal kick', 0, 5.5, 5, 'goal-kick'))
  await step('theirs', () => setPiece('Corner', 1, 105, 34, 'their-corner'))
  await step('dive', () => setPiece('Penalty', 1, 94, 0, 'dive'))
  await step('hands', async () => {
    await game(() => {
      const m = getFixture(), q = m.players[0], own = m.dir(0) > 0 ? 0 : 105, d = m.dir(0)
      m.dead = m.incident = m.pending = m.duel = null
      m.phase = 'play'
      m.players.forEach((p) => { if (p.team) p.pos.set(own + d * (22 + p.role * 2), 0, (p.role - 5) * 5) })
      q.pos.set(own + d * 7, 0, 0)
      q.face.set(d, 0, 0)
      q.holding = true
      m.owner = m.lastTouch = m.control = m.manualKeeper = 0
      m.possession = m.held = 0
    })
    await wait(900); await shot('keeper-hands')
  })
  await step('pause', async () => {
    await have(8, 50, 0); await wait(2400)
    await press('#pause'); await wait(400); await shot('pause')
    for (const [id, name] of [['#toSettings', 'settings'], ['#toGuide', 'guide'], ['#manage', 'team']])
      if (await seen(id)) {
        await press(id); await wait(350); await shot(name)
        if (name === 'settings') {
          await page.evaluate(() => { document.querySelector('.menuBody').scrollTop = 9999 })
          await wait(150); await shot('settings-end')
        }
        if (name === 'team') {
          await press('#reserveName'); await wait(350); await shot('bench')
          await press('.choiceClose'); await wait(250)
        }
        await press('#menuBack'); await wait(200)
      }
    await resume()
  })
  await step('steer', async () => {
    // Without a pointer: down the list, into Settings, along a row and back out.
    const pads = { ArrowDown: 13, ArrowUp: 12, ArrowLeft: 14, ArrowRight: 15, Enter: 0, Escape: 1 }
    const go = async (...keys) => {
      for (const key of keys) {
        if (hands === 'pad') await padPress(pads[key])
        else await page.keyboard.press(key)
        await wait(120)
      }
    }
    if (hands === 'pad') await padPress(9)
    else await page.keyboard.press('Escape')
    await wait(300)
    await go('ArrowUp'); await shot('steer-list')
    await go('Enter', 'ArrowDown', 'ArrowDown'); await shot('steer-settings')
    await go('Escape'); await shot('steer-back')
    await go('Escape')
    await wait(200)
    if (await page.locator('#menu[open]').count()) throw Error('Going back twice should play on')
  })
  await step('foul', async () => {
    await page.evaluate(async () => {
      const file = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/foulScene.ts'))
      const { castFoul } = await import(file)
      const m = getFixture(), v = m.players[8], o = m.players[17]
      m.dead = m.pending = m.duel = null
      m.phase = 'play'
      o.pos.set(v.pos.x - 1, 0, v.pos.z + 0.3)
      m.owner = -1
      m.restart = 'Free kick'
      m.referee.pos.set(v.pos.x - 8, 0, v.pos.z + 6)
      m.incident = castFoul({ players: m.players, referee: m.referee, offender: 17, victim: 8, card: 'yellow', seed: 3, late: 0.8, margin: 0 })
    })
    await wait(1400)
    await press('#pause'); await wait(350); await shot('foul-pause')
    if (await seen('#manage')) { await press('#manage'); await wait(300); await shot('foul-team') }
    await resume()
    await page.evaluate(() => { getFixture().skipIncident() })
  })
  const whistle = async (score) => {
    await game((score) => {
      const m = getFixture()
      if (score) {
        m.stats[0].goals = score[0]
        m.stats[1].goals = score[1]
        m.scoreLog.length = 0
        const names = [[9, 23], [10, 37], [8, 74]]
        for (let i = 0; i < score[0]; i++)
          m.scoreLog.push({ ...m.scoreLog[0], team: 0, minute: names[i][1], name: m.players[names[i][0]].name })
        for (let i = 0; i < score[1]; i++)
          m.scoreLog.push({ team: 1, minute: 41 + i * 20, name: m.players[20 - i].name })
        m.stats[0].shots = 7; m.stats[0].target = 4; m.stats[1].shots = 5; m.stats[1].target = 2
        m.stats[0].passes = 60; m.stats[0].completed = 47; m.stats[1].passes = 52; m.stats[1].completed = 38
        m.stats[0].xg = 1.32; m.stats[1].xg = 0.71; m.stats[1].saves = 2; m.stats[0].saves = 1
      }
      m.dead = m.incident = m.pending = m.duel = null
      m.phase = 'play'
      m.elapsed = m.minutes * 34 + 4
    }, score)
    // The scene after the whistle runs by itself. A few seconds of it, then on.
    await page.waitForFunction(() => document.querySelector('main').dataset.moment === 'finale', null, { timeout: 20000 })
    await wait(+(process.env.SCENE ?? 5200))
    await page.evaluate(() => document.querySelector('#skip').click())
    await page.locator('#summary').waitFor()
    await wait(900)
  }
  await step('half', async () => {
    await whistle([1, 1])
    await shot('half-time')
    await press('#exit'); await wait(350); await shot('half-leave')
    if (await page.locator('#menu[open]').count()) { await press('#resume'); await wait(250) }
    if (await seen('#halfTeam')) { await press('#halfTeam'); await wait(350); await shot('half-team'); await press('#close'); await wait(250) }
    await press('#continue')
    await wait(800)
    await page.evaluate(() => document.querySelector('#skip').click())
    await wait(800)
  })
  for (const [name, score] of [['win', [3, 1]], ['loss', [0, 2]], ['draw', [1, 1]]])
    await step(name, async () => {
      // Straight into the second half of whatever match is on.
      if (await seen('#summary')) { await press('#continue'); await wait(1200); await page.evaluate(() => document.querySelector('#skip').click()); await wait(700) }
      await game(() => { getFixture().half = 2 })
      await whistle(score)
      await shot('full-' + name)
    })
} finally {
  await browser.close()
}
if (failed) process.exitCode = 1

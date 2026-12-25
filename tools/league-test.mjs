import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { choose } from './choose.mjs'

const browser = await chromium.launch({ channel: 'chrome', args: gpu })
try {
  const p = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce' })
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await p.route('**/src/matchGame.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.getFixture = () => m;\n' })
  })
  const el = id => p.locator('#' + id)
  const snap = async name => {
    if (process.env.REVIEW) await p.screenshot({path: '.capture/league-' + name + '.png'})
  }
  const storage = () => p.evaluate(() => JSON.parse(localStorage.getItem('92.league.v1')))
  const back = () => p.evaluate(() => window.minuteBack())
  await p.goto(process.env.MATCH_URL ?? 'http://localhost:4339/')
  await p.waitForFunction(() => !!window.getFixture)
  await el('boot').waitFor({state: 'detached'})
  for (const [width, height] of [[1366,768],[320,568],[390,844],[568,320],[844,390]]) {
    await p.setViewportSize({width, height})
    await p.waitForTimeout(150)
    await snap('home-' + width)
    await el('playLeague').tap()
    await el('leagueAction').waitFor()
    await snap('setup-' + width)
    const problems = await p.evaluate(() => {
      const elements = ['#leagueAction','#leagueLengthChip','#leagueLevelChip','#leagueClubs button','#back']
      return [...document.querySelectorAll(elements.join(','))].filter(node => {
        const r = node.getBoundingClientRect()
        return r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ||
          !node.contains(document.elementFromPoint(r.x + r.width/2,r.y + r.height/2))
      }).map(node => node.id || node.textContent)
    })
    assert.deepEqual(problems, [], 'league setup at ' + width)
    assert.equal(await back(), true)
  }
  assert.equal(await back(), false)
  await el('playLeague').tap()
  await p.locator('[data-club="3"]').tap()
  await choose(p, 'leagueLevel', '2')
  // One question first: no table until there is something in it.
  assert.equal(await el('leagueBoard').isVisible(), false)
  await el('leagueAction').tap()
  await el('rounds').waitFor()
  assert.equal(await el('leagueBoard').isVisible(), true)
  assert.equal((await storage()).club, 3)
  await el('leagueShape').tap()
  await el('start').waitFor()
  assert.match(await el('tacticsMatch').innerText(), /^Match 1 of 5, (at home to|away at) /)
  await back()
  await snap('schedule')
  await el('leagueReset').tap()
  await el('leagueReset').tap()
  assert.equal(await el('leagueAction').textContent(), 'Play match')
  for (let i = 0; i < 5; i++) {
    await el('leagueAction').tap()
    await el('pause').waitFor({timeout: 60000})
    assert.deepEqual(await p.evaluate(() => {
      const m = window.getFixture()
      return [m.players[0].name,m.difficulty,m.minutes]
    }), ['Baig',2,4])
    if (!i) {
      await p.evaluate(() => window.dispatchEvent(new Event('minute-pause')))
      await el('resume').waitFor()
      await back()
      await el('menu').waitFor({state:'hidden'})
    }
    for (let half = 1; half <= 2; half++) {
      await p.evaluate(() => {
        const m = window.getFixture()
        m.phase = 'play'
        m.stats[0].goals = 2
        m.elapsed = m.minutes * 34 + 4
      })
      await el('summary').waitFor()
      assert.equal((await storage()).results.length, i + Number(half === 2))
      if (i === 0) await snap('summary-' + half)
      await el('continue').tap()
      await el('summary').waitFor({state: 'hidden'})
    }
    await el('league').waitFor()
    assert.equal(await p.locator('.mine td:last-child').innerText(), String(3 * (i + 1)))
    if (i === 1) {
      await p.reload()
      await el('playLeague').tap()
      assert.equal(await p.locator('.mine td:last-child').innerText(), '6')
    }
  }
  // After a reload a new season starts from what he played, not from the built-in answers.
  await p.reload()
  await el('playLeague').tap()
  await el('leagueAction').tap()
  assert.equal(await el('leagueLevel').inputValue(), '2')
  await el('leagueReset').tap()
  await snap('champions')
  assert.match(await el('leagueStatus').innerText(), /are champions/)
  assert.equal(await el('honours').innerText(), '1 of 6 titles won')
  await p.reload()
  await el('playLeague').tap()
  await el('leagueAction').tap()
  assert.match(await el('leagueStake').innerText(), /Best title: Hard/)
  assert.equal(await p.locator('#leagueClubs .winner').count(), 1)
  assert.deepEqual(errors, [])
  console.log('All five league weeks, mobile setup, standings, reload, Back and suspend passed')
} finally {
  await browser.close()
}

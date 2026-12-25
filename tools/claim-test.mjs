// Run a dribble at the keeper in the rendered match. Only the test browser
// sees these readouts. The game owns input, catches, tape, replay and audio.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { arrange } from './review-cases.mjs'

const out = process.env.REVIEW_DIR
if (out) mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } })
  page.setDefaultTimeout(90000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const el = id => page.locator('#' + id)
  await page.addInitScript(() => {
    localStorage.setItem('92.quality', '0')
    window.keeperCalls = []
  })
  await page.route('**/src/gameAudio.ts*', async route => {
    const response = await route.fetch()
    const code = (await response.text())
      .replace(/function glove\([^)]*\)\s*\{/, '$& window.keeperCalls.push(arguments[0] ? "firm" : "soft");')
      .replace(/function save\([^)]*\)\s*\{/, '$& window.keeperCalls.push("save");')
    assert.equal(code.match(/window\.keeperCalls\.push/g)?.length, 2)
    await route.fulfill({ response, body: code })
  })
  await page.route('**/src/matchGame.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: await response.text() +
      '\nwindow.game=()=>({m,frames,marks,clip,selectedMark,review,reviewPaused,replayFrame,chance});\n' })
  })
  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/', { waitUntil: 'domcontentloaded' })
  for (const id of ['playMatch', 'next', 'start', 'skip']) await el(id).click()
  await el('scorebug').waitFor()
  await arrange(page, 'claim', 19)
  await page.keyboard.down('ArrowRight')
  await page.waitForFunction(() => {
    const { m } = game()
    return m.players[11].holding || m.time - startedCase > 4 || m.phase !== 'play'
  })
  await page.keyboard.up('ArrowRight')
  const live = await page.evaluate(() => {
    const { m, frames, chance } = game()
    const framesAtGlove = frames.filter(f => f.runners[11].saveContact)
    return {
      owner: m.owner, holder: m.players[11].holding, shots: m.stats[0].shots, saves: m.stats[1].saves,
      won: m.playerRatings()[11].tackles, contacts: framesAtGlove.length,
      exact: framesAtGlove[0]?.time === m.savedAt, chance: !!chance, audio: window.keeperCalls,
    }
  })
  assert.deepEqual(live, {
    owner: 11, holder: true, shots: 0, saves: 0, won: 1, contacts: 1,
    exact: true, chance: false, audio: ['soft'],
  })
  await page.waitForFunction(() => game().m.time > game().m.savedAt + .18)
  await page.keyboard.press('r')
  await el('transport').waitFor()
  await page.keyboard.press('k')
  await page.waitForFunction(() => game().reviewPaused && document.getElementById('reviewPlay').textContent)
  const replay = await page.evaluate(() => {
    const { m, clip, marks, selectedMark: mark, replayFrame: f, review } = game()
    return {
      label: document.getElementById('reviewPlay').textContent,
      kinds: marks.map(x => x.kind), by: mark.by, clock: m.time,
      contact: f.runners[mark.by].saveContact, exact: review === m.savedAt,
      gapMM: 1000 * f.ball.distanceTo(clip[mark.index].ball),
    }
  })
  assert.match(replay.label, /^Keeper claim/)
  assert.deepEqual(replay.kinds, ['touch'])
  assert.equal(replay.by, 11)
  assert.ok(replay.contact && replay.exact && replay.gapMM < .36)
  if (out) await page.screenshot({ path: out + '/keeper-claim.jpg', quality: 95 })
  await el('stepBack').click()
  await el('freeze').click()
  await page.waitForFunction(t => game().review < 0 && game().m.time > t, replay.clock)
  assert.deepEqual(await page.evaluate(() => window.keeperCalls), ['soft', 'soft'])
  assert.deepEqual(errors, [])
  console.log('Keeper claim, recorded contact and two soft glove calls', { live, replay })
} finally {
  await browser.close()
}

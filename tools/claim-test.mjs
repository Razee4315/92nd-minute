// Run a dribble at the keeper in the rendered match. Only the test browser
// sees these readouts. The game owns input, catches, tape, replay and audio.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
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
    const code = (await response.text()).replace('pitch.recordPoses(s)',
      '(pitch.recordPoses(s), window.measureClaim?.(s))')
    assert.ok(code.includes('window.measureClaim'))
    await route.fulfill({ response, body: code +
      '\nwindow.game=()=>({m,frames,marks,clip,selectedMark,review,reviewPaused,replayFrame,chance});\n' })
  })
  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/', { waitUntil: 'domcontentloaded' })
  for (const id of ['playMatch', 'next', 'start', 'skip']) await el(id).click()
  await el('scorebug').waitFor()
  await page.evaluate(async () => {
    const paths = performance.getEntriesByType('resource').map(x => x.name)
    const load = name => import(paths.find(p => p.includes('/src/' + name + '.ts')) ?? '/src/' + name + '.ts')
    const { byNumber } = await load('arena')
    const { camera, scene } = await load('stage')
    const { surfaceProbe } = await import('/tools/surface-probe.mjs')
    const round = x => Math.round(x * 1000) / 1000
    const mm = x => round(x * 1000)
    let probe
    window.inspectKeeper = f => {
      const r = f.runners[11], actor = byNumber.get(r.number)
      probe ??= surfaceProbe(actor, r.number, scene, { gloves: true })
      const face = f.ball.clone().set(Math.sin(r.heading), 0, Math.cos(r.heading))
      const skin = probe(f.ball, face, r.at)
      const screen = f.ball.clone().project(camera)
      return {
        time: f.time, offsetMS: round(1000 * (f.time - game().m.savedAt)), frameContact: !!r.saveContact,
        visible: actor.group.visible, held: r.holding, dive: round(r.dive), height: round(r.height),
        ball: f.ball.toArray().map(round), origin: r.at.toArray().map(round),
        screen: screen.toArray().map(round),
        nearest: skin.nearest, bodyGapMM: mm(skin.gap),
        leftGloveMM: mm(skin.gloves[0]), rightGloveMM: mm(skin.gloves[1]),
        gloveGapMM: mm(Math.min(...skin.gloves)),
        leftWrist: skin.L.hand.map(round), rightWrist: skin.R.hand.map(round),
      }
    }
    window.measureClaim = f => {
      if (f.runners[11].saveContact) window.liveClaim = window.inspectKeeper(f)
    }
  })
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
  const sample = async (offset, suffix) => {
    await page.waitForFunction(offset => {
      const { reviewPaused, replayFrame, selectedMark, clip } = game()
      return reviewPaused && replayFrame.time === clip[selectedMark.index + offset]?.time
    }, offset)
    const row = await page.evaluate(() => window.inspectKeeper(game().replayFrame))
    if (out) await page.screenshot({ path: out + '/keeper-claim' + suffix + '.jpg', quality: 95 })
    return row
  }
  const contact = await sample(0, '')
  await el('stepBack').click()
  const before = await sample(-1, '-before')
  await el('stepNext').click()
  await el('stepNext').click()
  const after = await sample(1, '-after')
  const inPlay = await page.evaluate(() => window.liveClaim)
  const evidence = { live, replay, inPlay, before, contact, after }
  console.log('Signed skinned-surface clearance in mm, negative inside ball', JSON.stringify(evidence))
  if (out) writeFileSync(out + '/keeper-claim.json', JSON.stringify(evidence, null, 2) + '\n')
  for (const row of [inPlay, before, contact, after]) {
    assert.ok(row.visible && Number.isFinite(row.leftGloveMM) && Number.isFinite(row.rightGloveMM))
  }
  assert.ok(before.offsetMS < 0 && contact.offsetMS === 0 && after.offsetMS > 0)
  assert.deepEqual([before, contact, after].map(r => r.frameContact), [false, true, false])
  assert.ok(Math.abs(inPlay.gloveGapMM - contact.gloveGapMM) < .5, 'Replay changed the glove position')
  assert.ok(Math.abs(inPlay.gloveGapMM) < 15 && Math.abs(contact.gloveGapMM) < 15, 'Keeper missed the ball')
  assert.ok(Math.abs(contact.bodyGapMM) < 15, 'Ball clipping the keeper')
  await el('stepBack').click()
  await el('stepBack').click()
  await el('freeze').click()
  await page.waitForFunction(t => game().review < 0 && game().m.time > t, replay.clock)
  assert.deepEqual(await page.evaluate(() => window.keeperCalls), ['soft', 'soft'])
  assert.deepEqual(errors, [])
  console.log('Keeper claim, recorded contact and two soft glove calls', { live, replay })
} finally {
  await browser.close()
}

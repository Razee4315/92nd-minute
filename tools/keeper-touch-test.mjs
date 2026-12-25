// Real CDP touch verification for goalkeeper rush in live match play:
// tap (0.82s sim-time window), hold, release, cancel, possession changes,
// far-ball feedback, actual keeper movement, and unaffected through passes.
// Keep the adapter in the test. No debug state ships in the game.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const base = process.env.MATCH_URL ?? 'http://127.0.0.1:4339/'
const dir = process.env.REVIEW_DIR
if (dir) mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
const errors = []
const checks = {}

try {
  const p = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
  })
  p.setDefaultTimeout(90000)
  const cdp = await p.context().newCDPSession(p)
  const find = id => p.locator('#' + id)
  const tap = async id => find(id).tap({ timeout: 18000 })
  const shot = async name => {
    if (dir) await p.screenshot({ path: join(dir, name + '.jpg'), quality: 95, timeout: 20000 })
  }
  let touchId = 1
  const point = async (id, key = touchId++) => {
    const r = await find(id).boundingBox()
    assert.ok(r && r.width > 0 && r.height > 0, id + ' bounding box')
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, id: key }
  }
  const touch = (type, ...touchPoints) =>
    cdp.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints })

  p.on('pageerror', e => {
    errors.push(e.message)
    console.log(e.stack?.slice(0, 420))
  })
  p.on('console', m => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 240))
  })
  await p.addInitScript(() => {
    localStorage.setItem('92.quality', '0')
    localStorage.setItem('92.sound', 'off')
  })
  await p.route('**/src/matchGame.ts*', async route => {
    const response = await route.fetch()
    const fixture =
      'window.keeperGame=()=>({m,' +
      'get input(){return input()},' +
      'get keeperCall(){return keeperCall},' +
      'get contacts(){return [...contacts.keys()]},' +
      'get held(){return [...held]},' +
      'get live(){return live()},' +
      'get clock(){return clock},' +
      'get until(){return until},' +
      'get toast(){return toast},' +
      'pitch,flow,setup})'
    await route.fulfill({ response, body: (await response.text()) + '\n' + fixture + '\n' })
  })

  const snapshot = () => p.evaluate(() => {
    const g = keeperGame()
    const el = document.getElementById('through')
    const notice = document.getElementById('notice')
    const gk = g.m.players[0]
    const rush = g.input.rush
    return {
      time: g.m.time,
      phase: g.m.phase,
      live: g.live,
      possession: g.m.possession,
      owner: g.m.owner,
      passes: g.m.stats[0].passes,
      lastDelivery: g.m.lastDelivery,
      pending: g.m.pending?.action ?? null,
      rush,
      keeperCall: g.keeperCall,
      contacts: g.contacts,
      held: el.classList.contains('held'),
      rushing: el.classList.contains('rushing'),
      hidden: el.hidden,
      label: el.textContent,
      art: el.dataset.art,
      gkDist: g.m.distance(1, gk.pos.x),
      gkVelOut: gk.vel.x * g.m.dir(0),
      ballDist: g.m.distance(1, g.m.ball.p.x),
      noticeHidden: notice.hidden,
      noticeLead: notice.querySelector('b').textContent,
    }
  })

  async function setupOpposingDribble(ballDist = 34, keeperDist = 4.0, { resetCall = true } = {}) {
    await p.evaluate(({ ballDist, keeperDist, resetCall }) => {
      const g = keeperGame()
      const { m } = g
      if (resetCall) {
        m.possession = 0
        void g.input
      }
      const d = m.dir(0)
      const ownGoal = d > 0 ? 0 : 105
      const at = dist => ownGoal + d * dist
      const zero = q => {
        q.vel.set(0, 0, 0)
        q.ax = q.az = q.turn = q.wantX = q.wantZ = q.lunge = 0
        q.settled = false
        q.destAt = -9
        q.stun = q.tackle = q.slide = q.dive = q.bank = q.fall = 0
        q.holding = false
        q.height = 1
        q.recovery = -1
        q.kick = q.throwing = q.distribute = q.header = -5
        q.jockey = q.shield = q.shieldSide = q.trap = q.trapHeight = q.kickStyle = q.passRun = 0
        q.strikePlan = undefined
        q.claim = ''
        q.claimAt = -9
      }

      const gk = m.players[0]
      zero(gk)
      gk.pos.set(at(keeperDist), 0, 0)
      gk.face.set(d, 0, 0)

      const carrier =
        m.players.find(q => q.team === 1 && q.role === 9 && !q.sentOff) ??
        m.players.find(q => q.team === 1 && q.role > 0 && !q.sentOff)
      zero(carrier)
      carrier.pos.set(at(ballDist), 0, 0)
      carrier.face.set(-d, 0, 0)
      carrier.vel.set(-d * 2.5, 0, 0)

      let t0 = 0
      let t1 = 0
      for (const q of m.players) {
        if (q === gk || q === carrier || q.sentOff) continue
        zero(q)
        if (!q.role && q.team === 1) {
          q.pos.set(at(102), 0, 0)
          q.face.set(-d, 0, 0)
        } else if (q.team === 0) {
          const row = Math.floor(t0 / 4)
          const col = t0 % 4
          q.pos.set(at(Math.min(96, Math.max(ballDist + 22, 58) + row * 6)), 0, (col - 1.5) * 11)
          q.face.set(-d, 0, 0)
          t0++
        } else {
          const row = Math.floor(t1 / 4)
          const col = t1 % 4
          q.pos.set(at(Math.min(94, Math.max(ballDist + 24, 62) + row * 6)), 0, (col - 1.5) * 12)
          q.face.set(-d, 0, 0)
          t1++
        }
      }

      m.phase = 'play'
      m.dead = null
      m.incident = null
      m.duel = null
      m.pending = null
      m.shot = false
      m.charge = -1
      m.spin = 0
      m.owner = carrier.i
      m.lastTouch = carrier.i
      m.possession = 1
      m.target = -1
      m.held = 0
      m.nextAI = m.time + 30
      m.firstTouch = null
      m.intendedPass = false
      m.tacticalCtx = null
      m.touchTime = 0
      m.touchSettle = 0
      m.touchDrag = 0
      m.touchAt = m.time - 1
      m.blockedUntil = 0
      m.tackleOrder = -1
      m.cornerUntil = -1
      m.manualKeeper = -1
      if (m.high) m.high.at = -1
      m.control = m.players.find(q => q.team === 0 && q.role > 0 && !q.sentOff).i
      m.switchTime = 30
      m.ball.p.set(at(ballDist - 0.5), 0.11, 0)
      m.ball.v.set(-d * 2.5, 0, 0)
      if (m.elapsed > 30) m.elapsed = 15
    }, { ballDist, keeperDist, resetCall })
  }

  async function setupAttackingPlay(carrierDist = 50, { resetCall = true } = {}) {
    await p.evaluate(({ carrierDist, resetCall }) => {
      const g = keeperGame()
      const { m } = g
      if (resetCall) {
        m.possession = 0
        void g.input
      }
      const d = m.dir(0)
      const ownGoal = d > 0 ? 0 : 105
      const at = dist => ownGoal + d * dist
      const zero = q => {
        q.vel.set(0, 0, 0)
        q.ax = q.az = q.turn = q.wantX = q.wantZ = q.lunge = 0
        q.settled = false
        q.destAt = -9
        q.stun = q.tackle = q.slide = q.dive = q.bank = q.fall = 0
        q.holding = false
        q.height = 1
        q.recovery = -1
        q.kick = q.throwing = q.distribute = q.header = -5
        q.jockey = q.shield = q.shieldSide = q.trap = q.trapHeight = q.kickStyle = q.passRun = 0
        q.strikePlan = undefined
        q.claim = ''
        q.claimAt = -9
      }

      const gk = m.players[0]
      zero(gk)
      gk.pos.set(at(4.5), 0, 0)
      gk.face.set(d, 0, 0)

      const passer =
        m.players.find(q => q.team === 0 && q.role === 8 && !q.sentOff) ??
        m.players.find(q => q.team === 0 && q.role > 0 && !q.sentOff)
      const runner =
        m.players.find(q => q.team === 0 && q.role === 9 && q !== passer && !q.sentOff) ??
        m.players.find(q => q.team === 0 && q.role > 0 && q !== passer && !q.sentOff)

      zero(passer)
      passer.pos.set(at(carrierDist), 0, 0)
      passer.face.set(d, 0, 0)

      zero(runner)
      runner.pos.set(at(carrierDist + 14), 0, 2)
      runner.face.set(d, 0, 0)
      runner.vel.set(d * 3.5, 0, 0)

      let t0 = 0
      let t1 = 0
      for (const q of m.players) {
        if (q === gk || q === passer || q === runner || q.sentOff) continue
        zero(q)
        if (!q.role && q.team === 1) {
          q.pos.set(at(102), 0, 0)
          q.face.set(-d, 0, 0)
        } else if (q.team === 0) {
          const row = Math.floor(t0 / 4)
          const col = t0 % 4
          q.pos.set(at(Math.max(18, carrierDist - 12 - row * 7)), 0, (col - 1.5) * 12)
          q.face.set(d, 0, 0)
          t0++
        } else {
          // Keep at least two outfield defenders ahead of runner so the through pass is onside,
          // and wide enough to leave the central lane open.
          const wide = t1 < 2 ? (t1 === 0 ? -12 : 13) : ((t1 - 2) % 4 - 1.5) * 13
          const depth = t1 < 2 ? carrierDist + 19 : Math.min(95, carrierDist + 26 + Math.floor((t1 - 2) / 4) * 6)
          q.pos.set(at(depth), 0, wide)
          q.face.set(-d, 0, 0)
          t1++
        }
      }

      m.phase = 'play'
      m.dead = null
      m.incident = null
      m.duel = null
      m.pending = null
      m.shot = false
      m.charge = -1
      m.spin = 0
      m.owner = passer.i
      m.lastTouch = passer.i
      m.lastDelivery = 'pass'
      m.possession = 0
      m.control = passer.i
      m.target = -1
      m.held = 0
      m.nextAI = m.time + 30
      m.firstTouch = null
      m.intendedPass = false
      m.tacticalCtx = null
      m.touchTime = 0
      m.touchSettle = 0
      m.touchDrag = 0
      m.touchAt = m.time - 1
      m.blockedUntil = 0
      m.tackleOrder = -1
      m.cornerUntil = -1
      m.manualKeeper = -1
      if (m.high) m.high.at = -1
      m.switchTime = 30
      m.ball.p.set(at(carrierDist + 0.45), 0.11, 0)
      m.ball.v.set(0, 0, 0)
      if (m.elapsed > 30) m.elapsed = 15
    }, { carrierDist, resetCall })
  }

  const waitDefenceHud = () =>
    p.waitForFunction(() => {
      const g = keeperGame()
      const el = document.getElementById('through')
      return (
        g.live &&
        g.m.phase === 'play' &&
        g.m.possession === 1 &&
        !el.hidden &&
        el.textContent === 'Keeper' &&
        !el.classList.contains('rushing') &&
        !el.classList.contains('held')
      )
    })

  const waitAttackHud = () =>
    p.waitForFunction(() => {
      const g = keeperGame()
      const el = document.getElementById('through')
      return (
        g.live &&
        g.m.phase === 'play' &&
        g.m.possession === 0 &&
        g.m.holder?.team === 0 &&
        !el.hidden &&
        el.textContent === 'Through' &&
        !el.classList.contains('rushing') &&
        !el.classList.contains('held')
      )
    })

  // Startup and enter real live play via kickNow with reducedMotion.
  await p.goto(base, { waitUntil: 'domcontentloaded' })
  await find('boot').waitFor({ state: 'detached' })
  await p.waitForFunction(() => Boolean(window.keeperGame))
  await p.evaluate(() => document.fonts.ready)
  await p.evaluate(() => keeperGame().setup.choose(0, 1, 0))
  await tap('playMatch')
  await tap('kickNow')
  await find('scorebug').waitFor()
  // The wrapper has no layout box of its own. Its children are individually positioned.
  await p.waitForFunction(() => !document.getElementById('onPitch').hidden)
  await p.waitForFunction(() => {
    const g = keeperGame()
    const pass = document.getElementById('pass')
    return g.live && g.m.phase === 'restart' && pass && !pass.hidden && pass.getBoundingClientRect().width >= 44
  })
  if (await find('coachOff').isVisible()) await tap('coachOff')
  await tap('pass')
  await p.waitForFunction(() => {
    const g = keeperGame()
    return g.live && g.m.phase === 'play' && g.m.stats[0].completed > 0 && !g.m.dead && !g.m.incident
  })
  if (await find('coachOff').isVisible()) await tap('coachOff')

  // 1. Through pass in attack stays unaffected.
  await setupAttackingPlay(50)
  await waitAttackHud()
  const attackBefore = await snapshot()
  assert.equal(attackBefore.label, 'Through')
  assert.equal(attackBefore.rush, false)
  assert.equal(attackBefore.keeperCall, -1)
  {
    const pt = await point('through')
    await touch('Start', pt)
    await touch('End')
  }
  const throughSnap = await (
    await p.waitForFunction(passesBefore => {
      const g = keeperGame()
      const el = document.getElementById('through')
      if (g.m.stats[0].passes <= passesBefore || g.m.pending || g.m.lastDelivery !== 'through') return false
      const rush = g.input.rush
      return {
        time: g.m.time,
        passes: g.m.stats[0].passes,
        lastDelivery: g.m.lastDelivery,
        rush,
        keeperCall: g.keeperCall,
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
      }
    }, attackBefore.passes)
  ).jsonValue()
  assert.equal(throughSnap.lastDelivery, 'through')
  assert.ok(throughSnap.passes > attackBefore.passes, 'through pass count should increment')
  assert.equal(throughSnap.keeperCall, -1)
  assert.equal(throughSnap.rush, false)
  assert.equal(throughSnap.rushing, false)
  assert.equal(throughSnap.label, 'Through')
  await shot('through-pass')
  checks.throughPass = throughSnap

  // 2. Possession change: Attack -> Defence while Through stays held must NOT rush the keeper.
  await setupAttackingPlay(50)
  await waitAttackHud()
  const atkHoldBefore = await snapshot()
  await touch('Start', await point('through'))
  const atkHoldImmediate = await snapshot()
  assert.ok(atkHoldImmediate.contacts.includes('through'))
  assert.equal(atkHoldImmediate.held, true)
  assert.ok(atkHoldImmediate.passes > atkHoldBefore.passes || atkHoldImmediate.pending === 'through')
  assert.equal(atkHoldImmediate.keeperCall, -1)
  assert.equal(atkHoldImmediate.rush, false)

  await setupOpposingDribble(34, 4.0, { resetCall: false })
  const flipTime = (await snapshot()).time
  const heldAcrossTurnover = await (
    await p.waitForFunction(minTime => {
      const g = keeperGame()
      const el = document.getElementById('through')
      if (g.m.time < minTime || el.textContent === 'Through') return false
      const gk = g.m.players[0]
      const rush = g.input.rush
      return {
        time: g.m.time,
        possession: g.m.possession,
        ballDist: g.m.distance(1, g.m.ball.p.x),
        contacts: g.contacts,
        held: el.classList.contains('held'),
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        rush,
        keeperCall: g.keeperCall,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
      }
    }, flipTime + 0.45)
  ).jsonValue()
  assert.equal(heldAcrossTurnover.possession, 1)
  assert.ok(heldAcrossTurnover.ballDist < 42)
  assert.ok(heldAcrossTurnover.contacts.includes('through'))
  assert.equal(heldAcrossTurnover.held, true)
  assert.equal(heldAcrossTurnover.keeperCall, -1)
  assert.equal(heldAcrossTurnover.rush, false)
  assert.equal(heldAcrossTurnover.rushing, false)
  assert.equal(heldAcrossTurnover.label, 'Keeper')
  assert.ok(heldAcrossTurnover.gkDist <= 4.7, 'keeper must not advance when hold began in attack: ' + JSON.stringify(heldAcrossTurnover))
  await touch('End')
  const afterAttackHoldEnd = await snapshot()
  assert.ok(!afterAttackHoldEnd.contacts.includes('through'))
  assert.equal(afterAttackHoldEnd.held, false)
  checks.attackToDefenceHeld = heldAcrossTurnover

  // 3. New tap lasting 0.82s in simulation time (touchStart + immediate touchEnd, safe at 2-5 fps SwiftShader).
  await setupOpposingDribble(34, 4.0)
  await waitDefenceHud()
  const tapBefore = await snapshot()
  {
    const pt = await point('through')
    await touch('Start', pt)
    await touch('End')
  }
  const tapAfter = await snapshot()
  assert.ok(!tapAfter.contacts.includes('through'))
  assert.equal(tapAfter.held, false)
  assert.equal(tapAfter.rush, true)
  assert.ok(
    tapAfter.keeperCall >= tapBefore.time + 0.819 && tapAfter.keeperCall <= tapAfter.time + 0.821,
    'expected 0.82s sim-time keeperCall window: ' + JSON.stringify({ tapBefore, tapAfter }),
  )
  const tapDeadline = tapAfter.keeperCall
  const tapOrigin = tapDeadline - 0.82

  const tapMid = await (
    await p.waitForFunction(minTime => {
      const g = keeperGame()
      if (g.m.time < minTime) return false
      const el = document.getElementById('through')
      const gk = g.m.players[0]
      const rush = g.input.rush
      return {
        time: g.m.time,
        rush,
        keeperCall: g.keeperCall,
        held: el.classList.contains('held'),
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
        ballDist: g.m.distance(1, g.m.ball.p.x),
        possession: g.m.possession,
      }
    }, tapOrigin + 0.45)
  ).jsonValue()
  assert.ok(tapMid.time >= tapOrigin + 0.45 && tapMid.time < tapDeadline, JSON.stringify({ tapMid, tapDeadline }))
  assert.equal(tapMid.possession, 1)
  assert.ok(tapMid.ballDist < 42)
  assert.equal(tapMid.held, false)
  assert.equal(tapMid.rush, true)
  assert.equal(tapMid.rushing, true)
  assert.equal(tapMid.label, 'Rushing')
  assert.ok(tapMid.gkDist > tapBefore.gkDist + 1.0, 'keeper should advance during tap: ' + JSON.stringify({ tapBefore, tapMid }))
  assert.ok(tapMid.gkVelOut > 2.5, 'keeper outward speed during tap: ' + JSON.stringify(tapMid))

  const tapEnd = await (
    await p.waitForFunction(deadline => {
      const g = keeperGame()
      if (g.m.time < deadline + 0.02) return false
      const el = document.getElementById('through')
      const gk = g.m.players[0]
      const rush = g.input.rush
      return {
        time: g.m.time,
        rush,
        keeperCall: g.keeperCall,
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
      }
    }, tapDeadline)
  ).jsonValue()
  assert.ok(tapEnd.time >= tapDeadline && tapEnd.time < tapDeadline + 0.35, JSON.stringify({ tapEnd, tapDeadline }))
  assert.equal(tapEnd.keeperCall, -1)
  assert.equal(tapEnd.rush, false)
  assert.equal(tapEnd.rushing, false)
  assert.equal(tapEnd.label, 'Keeper')
  assert.ok(tapEnd.gkDist > tapBefore.gkDist + 2.5, 'keeper advance across 0.82s tap: ' + JSON.stringify({ tapBefore, tapEnd }))
  checks.tap082 = { before: tapBefore.gkDist, mid: tapMid, end: tapEnd, duration: tapDeadline - tapOrigin }

  if (dir) {
    // Dedicated tap screenshot outside timing assertions so screenshot latency never races the 0.82s check.
    await setupOpposingDribble(34, 4.0)
    await waitDefenceHud()
    const pt = await point('through')
    await touch('Start', pt)
    await touch('End')
    await p.waitForFunction(() => {
      const el = document.getElementById('through')
      return el.classList.contains('rushing') && !el.classList.contains('held') && el.textContent === 'Rushing'
    })
    await shot('keeper-tap-rushing')
  }

  // 4. Hold past 0.82s extends rush; releasing stops rush and keeper reverses & retreats.
  await setupOpposingDribble(38, 4.0)
  await waitDefenceHud()
  const holdBefore = await snapshot()
  await touch('Start', await point('through'))
  const holdStart = await snapshot()
  assert.ok(holdStart.contacts.includes('through'))
  assert.equal(holdStart.held, true)
  assert.equal(holdStart.rush, true)
  assert.ok(
    holdStart.keeperCall >= holdBefore.time + 0.819 && holdStart.keeperCall <= holdStart.time + 0.821,
    JSON.stringify({ holdBefore, holdStart }),
  )
  const holdDeadline = holdStart.keeperCall

  const heldPastTap = await (
    await p.waitForFunction(minTime => {
      const g = keeperGame()
      if (g.m.time < minTime) return false
      const el = document.getElementById('through')
      const gk = g.m.players[0]
      const rush = g.input.rush
      return {
        time: g.m.time,
        possession: g.m.possession,
        ballDist: g.m.distance(1, g.m.ball.p.x),
        contacts: g.contacts,
        held: el.classList.contains('held'),
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        rush,
        keeperCall: g.keeperCall,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
      }
    }, holdDeadline + 0.22)
  ).jsonValue()
  assert.ok(heldPastTap.time >= holdDeadline + 0.22)
  assert.equal(heldPastTap.possession, 1)
  assert.ok(heldPastTap.ballDist < 42 && heldPastTap.ballDist > 16.5, JSON.stringify(heldPastTap))
  assert.ok(heldPastTap.contacts.includes('through'))
  assert.equal(heldPastTap.held, true)
  assert.equal(heldPastTap.rushing, true)
  assert.equal(heldPastTap.label, 'Rushing')
  assert.equal(heldPastTap.rush, true)
  assert.ok(heldPastTap.keeperCall > 0)
  assert.ok(heldPastTap.gkDist > holdBefore.gkDist + 3.5, 'keeper advance during hold: ' + JSON.stringify({ holdBefore, heldPastTap }))
  assert.ok(heldPastTap.gkVelOut > 3.5, 'keeper outward speed during hold: ' + JSON.stringify(heldPastTap))
  await shot('keeper-hold-rushing')

  await touch('End')
  const holdReleasedImmediate = await snapshot()
  assert.ok(!holdReleasedImmediate.contacts.includes('through'))
  assert.equal(holdReleasedImmediate.held, false)
  assert.equal(holdReleasedImmediate.rush, false)
  assert.equal(holdReleasedImmediate.keeperCall, -1)

  const releaseFrame = await (
    await p.waitForFunction(afterTime => {
      const g = keeperGame()
      if (g.m.time <= afterTime) return false
      const el = document.getElementById('through')
      const gk = g.m.players[0]
      const rush = g.input.rush
      return {
        time: g.m.time,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
        rush,
        keeperCall: g.keeperCall,
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
      }
    }, holdReleasedImmediate.time)
  ).jsonValue()
  assert.equal(releaseFrame.rush, false)
  assert.equal(releaseFrame.keeperCall, -1)
  assert.equal(releaseFrame.rushing, false)
  assert.equal(releaseFrame.label, 'Keeper')

  await p.evaluate(initial => { window.__gkPeak = initial }, releaseFrame.gkDist)
  const retreat = await (
    await p.waitForFunction(endTime => {
      const g = keeperGame()
      const gk = g.m.players[0]
      const dist = g.m.distance(1, gk.pos.x)
      window.__gkPeak = Math.max(window.__gkPeak ?? dist, dist)
      if (g.m.time < endTime) return false
      const el = document.getElementById('through')
      return {
        time: g.m.time,
        gkDist: dist,
        peakDist: window.__gkPeak,
        gkVelOut: gk.vel.x * g.m.dir(0),
        ballDist: g.m.distance(1, g.m.ball.p.x),
        possession: g.m.possession,
        rush: g.input.rush,
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
      }
    }, releaseFrame.time + 0.95)
  ).jsonValue()
  assert.equal(retreat.possession, 1)
  assert.equal(retreat.rush, false)
  assert.equal(retreat.rushing, false)
  assert.equal(retreat.label, 'Keeper')
  assert.ok(retreat.gkVelOut < -1.0, 'keeper should retreat after release: ' + JSON.stringify(retreat))
  assert.ok(retreat.gkDist < retreat.peakDist - 0.5, 'keeper should pull back from peak after release: ' + JSON.stringify(retreat))
  await shot('keeper-released')
  checks.holdAndRelease = { start: holdBefore.gkDist, heldPastTap, releaseFrame, retreat }

  // 5. Cancel (touchCancel -> pointercancel) ends keeperCall immediately even before 0.82s.
  await setupOpposingDribble(34, 4.0)
  await waitDefenceHud()
  await touch('Start', await point('through'))
  const beforeCancel = await (
    await p.waitForFunction(() => {
      const g = keeperGame()
      const el = document.getElementById('through')
      if (!el.classList.contains('held') || !el.classList.contains('rushing') || el.textContent !== 'Rushing') return false
      const rush = g.input.rush
      return {
        time: g.m.time,
        rush,
        keeperCall: g.keeperCall,
      }
    })
  ).jsonValue()
  assert.equal(beforeCancel.rush, true)
  assert.ok(beforeCancel.time < beforeCancel.keeperCall - 0.3, 'cancel should occur well inside 0.82s window: ' + JSON.stringify(beforeCancel))

  await touch('Cancel')
  const afterCancel = await snapshot()
  assert.ok(!afterCancel.contacts.includes('through'))
  assert.equal(afterCancel.held, false)
  assert.equal(afterCancel.keeperCall, -1)
  assert.equal(afterCancel.rush, false)

  const afterCancelSettled = await (
    await p.waitForFunction(minTime => {
      const g = keeperGame()
      if (g.m.time < minTime) return false
      const el = document.getElementById('through')
      const gk = g.m.players[0]
      const rush = g.input.rush
      return {
        time: g.m.time,
        rush,
        keeperCall: g.keeperCall,
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
      }
    }, afterCancel.time + 0.45)
  ).jsonValue()
  assert.equal(afterCancelSettled.keeperCall, -1)
  assert.equal(afterCancelSettled.rush, false)
  assert.equal(afterCancelSettled.rushing, false)
  assert.equal(afterCancelSettled.label, 'Keeper')
  assert.ok(afterCancelSettled.gkDist < 5.6 && afterCancelSettled.gkVelOut <= 0.5, JSON.stringify(afterCancelSettled))
  checks.cancel = { beforeCancel, afterCancel, afterCancelSettled }

  // 6. Possession change: Defence -> Attack clears rush while held, and returning to Defence stays off until a new touch.
  await setupOpposingDribble(34, 4.0)
  await waitDefenceHud()
  await touch('Start', await point('through'))
  await p.waitForFunction(() => {
    const g = keeperGame()
    const el = document.getElementById('through')
    return g.input.rush && g.keeperCall > 0 && el.classList.contains('held') && el.classList.contains('rushing') && el.textContent === 'Rushing'
  })

  await setupAttackingPlay(36, { resetCall: false })
  const winTime = (await p.evaluate(() => keeperGame().m.time))
  const wonWhileHeld = await (
    await p.waitForFunction(afterTime => {
      const g = keeperGame()
      if (g.m.time <= afterTime) return false
      const el = document.getElementById('through')
      const rush = g.input.rush
      return {
        time: g.m.time,
        possession: g.m.possession,
        contacts: g.contacts,
        held: el.classList.contains('held'),
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        rush,
        keeperCall: g.keeperCall,
      }
    }, winTime)
  ).jsonValue()
  assert.equal(wonWhileHeld.possession, 0)
  assert.ok(wonWhileHeld.contacts.includes('through'))
  assert.equal(wonWhileHeld.held, true)
  assert.equal(wonWhileHeld.keeperCall, -1)
  assert.equal(wonWhileHeld.rush, false)
  assert.equal(wonWhileHeld.rushing, false)
  assert.equal(wonWhileHeld.label, 'Through')

  // Losing it again while that same touch stays held must NOT resume rushing.
  await setupOpposingDribble(34, 4.0, { resetCall: false })
  const lostAgainTime = (await p.evaluate(() => keeperGame().m.time))
  const lostAgainStillHeld = await (
    await p.waitForFunction(afterTime => {
      const g = keeperGame()
      if (g.m.time <= afterTime) return false
      const el = document.getElementById('through')
      const rush = g.input.rush
      return {
        time: g.m.time,
        possession: g.m.possession,
        contacts: g.contacts,
        held: el.classList.contains('held'),
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        rush,
        keeperCall: g.keeperCall,
      }
    }, lostAgainTime)
  ).jsonValue()
  assert.ok(lostAgainStillHeld.contacts.includes('through'))
  assert.equal(lostAgainStillHeld.held, true)
  assert.equal(lostAgainStillHeld.keeperCall, -1)
  assert.equal(lostAgainStillHeld.rush, false)
  assert.equal(lostAgainStillHeld.rushing, false)
  assert.equal(lostAgainStillHeld.label, 'Keeper')

  await touch('End')
  await waitDefenceHud()

  // A fresh tap after releasing works immediately for 0.82s again.
  const freshBefore = await snapshot()
  {
    const pt = await point('through')
    await touch('Start', pt)
    await touch('End')
  }
  const freshAfter = await snapshot()
  assert.equal(freshAfter.rush, true)
  assert.ok(
    freshAfter.keeperCall >= freshBefore.time + 0.819 && freshAfter.keeperCall <= freshAfter.time + 0.821,
    JSON.stringify({ freshBefore, freshAfter }),
  )
  checks.defenceToAttackHeld = { wonWhileHeld, lostAgainStillHeld, freshTapCall: freshAfter.keeperCall - freshBefore.time }

  // 7. Far ball feedback (>= 42m): toast feedback, no rush, keeper stays back.
  await setupOpposingDribble(58, 6.5)
  await waitDefenceHud()
  const farBefore = await snapshot()
  assert.ok(farBefore.ballDist >= 42, JSON.stringify(farBefore))
  {
    const pt = await point('through')
    await touch('Start', pt)
    await touch('End')
  }
  const farNotice = await (
    await p.waitForFunction(() => {
      const g = keeperGame()
      const el = document.getElementById('through')
      const notice = document.getElementById('notice')
      if (notice.hidden || notice.querySelector('b').textContent !== 'Ball too far for keeper') return false
      const gk = g.m.players[0]
      return {
        time: g.m.time,
        ballDist: g.m.distance(1, g.m.ball.p.x),
        rush: g.input.rush,
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        noticeHidden: notice.hidden,
        noticeLead: notice.querySelector('b').textContent,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
      }
    })
  ).jsonValue()
  assert.ok(farNotice.ballDist >= 42)
  assert.equal(farNotice.rush, false)
  assert.equal(farNotice.rushing, false)
  assert.equal(farNotice.label, 'Keeper')
  assert.equal(farNotice.noticeHidden, false)
  assert.equal(farNotice.noticeLead, 'Ball too far for keeper')
  await shot('keeper-far-ball')

  const farSettled = await (
    await p.waitForFunction(minTime => {
      const g = keeperGame()
      if (g.m.time < minTime) return false
      const el = document.getElementById('through')
      const gk = g.m.players[0]
      return {
        time: g.m.time,
        ballDist: g.m.distance(1, g.m.ball.p.x),
        rush: g.input.rush,
        rushing: el.classList.contains('rushing'),
        label: el.textContent,
        gkDist: g.m.distance(1, gk.pos.x),
        gkVelOut: gk.vel.x * g.m.dir(0),
      }
    }, farNotice.time + 0.35)
  ).jsonValue()
  assert.ok(farSettled.ballDist >= 42)
  assert.equal(farSettled.rush, false)
  assert.equal(farSettled.rushing, false)
  assert.equal(farSettled.label, 'Keeper')
  assert.ok(farSettled.gkDist <= 6.8 && farSettled.gkVelOut < 1.5, 'keeper should stay back on far ball: ' + JSON.stringify(farSettled))
  checks.farBall = { farNotice, farSettled }

  assert.deepEqual(errors, [])
  console.log('Verified Keeper touch tap (0.82s), hold/release movement, cancel, possession changes, far-ball feedback and through pass')
} finally {
  if (dir) writeFileSync(join(dir, 'keeper-touch.json'), JSON.stringify({ checks, errors }, null, 2))
  await browser.close()
}

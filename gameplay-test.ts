import assert from 'node:assert/strict'
import { Quaternion, Vector3 as V } from 'three'
import { chargeSeconds, Match, neutral } from './src/match'
import { R } from './src/play'
import {
  clearSpin,
  resolveWoodworkCollision,
  roleTraits,
  stepBallPhysics,
  type SpinState,
} from './src/matchPhysics'
import {
  drawIdea, intentOf, mindOf, readGame, restartWait, squadCharacters, traitsOf, type Dice, type Line,
} from './src/character'
import { teams } from './src/clubs'
import { chooseAIDecision, difficultyProfile, standOff, tackleCall } from './src/matchAI'
import { clubStarterNames } from './src/rosterIdentities'
import { fullLengthHoldDelay } from './src/fullLength'

// A direct sprint calls for a quick outlet. A runner tracking across the
// defensive line at the same speed should leave time to build from the back.
{
  const m = new Match(90)
  const defender = m.players[13]
  const runner = m.players[9]
  defender.pos.set(80, 0, 0)
  runner.pos.set(77, 0, 0)
  const speed = (level: number) => fullLengthHoldDelay(defender, [defender, runner],
    80, 0, 0, 94, difficultyProfile(level, 1, false).thinkInterval)
  runner.vel.set(0, 0, 8)
  assert.ok(speed(2) > 2)
  runner.vel.set(8, 0, 0)
  assert.ok(speed(2) < 0.55 && speed(2) < speed(1) && speed(1) < speed(0))
  const gk = m.players[11]
  gk.pos.set(83, 0, 0)
  assert.ok(fullLengthHoldDelay(gk, [runner, gk], 83, 0, 0, 94) < 0.6)
  runner.vel.x = -8
  assert.ok(fullLengthHoldDelay(gk, [runner, gk], 83, 0, 0, 94) > 1)
}

function step(m: Match, seconds: number, hz = 90, input = neutral) {
  const n = Math.round(seconds * hz)
  for (let i = 0; i < n; i++) m.tick(1 / hz, input)
}

// 1. Close-control vs sprint momentum, agility, and ball tether
{
  function cutMetric(sprint: boolean) {
    const m = new Match()
    m.phase = 'play'
    m.owner = 9
    m.control = 9
    m.players[9].pos.set(40, 0, 0)
    m.ball.p.set(40.5, R, 0)
    step(m, 1.0, 90, { x: 1, z: 0, sprint, press: false })
    const startSpeed = m.players[9].vel.length()
    const xAtCut = m.players[9].pos.x
    let maxGap = 0
    let maxBank = 0
    for (let i = 0; i < 32; i++) {
      m.tick(1 / 90, { x: 0, z: 1, sprint, press: false })
      maxGap = Math.max(
        maxGap,
        Math.hypot(m.ball.p.x - m.players[9].pos.x, m.ball.p.z - m.players[9].pos.z),
      )
      maxBank = Math.max(maxBank, Math.abs(m.players[9].bank))
    }
    return {
      startSpeed,
      overshootX: m.players[9].pos.x - xAtCut,
      gainZ: m.players[9].pos.z,
      maxGap,
      maxBank,
      energy: m.players[9].energy,
    }
  }
  const close = cutMetric(false)
  const sprint = cutMetric(true)
  assert.ok(sprint.startSpeed > close.startSpeed + 1.8, 'Sprint must exceed close-control pace')
  assert.ok(
    close.overshootX < sprint.overshootX * 0.65,
    'Close control should cut with much less forward momentum overshoot than full sprint',
  )
  assert.ok(close.gainZ > sprint.gainZ, 'Close control should carve laterally quicker on a 90° cut')
  assert.ok(close.maxGap < sprint.maxGap - 0.12, 'Close control should keep ball tighter to boots')
  assert.ok(close.maxBank > 0.15 && sprint.maxBank > 0.2, 'Cuts should produce athletic banking')
  assert.ok(sprint.energy < close.energy, 'Sprinting must drain stamina relative to close control')
}

// A running kick uses the boot position at contact, with no pause in the
// approach or follow-through. Test both attack directions and tick rates.
for (const hz of [90, 120]) {
  for (const action of ['shot', 'pass'] as const) {
    for (const sprint of [false, true]) {
      const m = new Match()
      m.phase = 'play'
      m.time = 2
      m.half = hz === 90 ? 1 : 2
      const d = m.dir(0)
      const input = { ...neutral, x: d, sprint }
      m.owner = m.control = 9
      for (const p of m.players) p.pos.set(d > 0 ? 8 : 97, 0, p.i - 10)
      const runner = m.holder
      runner.pos.set(52.5, 0, 0)
      runner.face.set(d, 0, 0)
      m.ball.p.set(52.5 + 0.5 * d, R, 0)
      step(m, 1, hz, input)
      const pace = d * runner.vel.x
      assert.ok(pace > (sprint ? 6.5 : 4))
      if (action === 'shot') {
        m.press('shot', input)
        step(m, 0.55, hz, input)
        assert.ok(d * runner.vel.x > pace * 0.88, 'Charging should preserve running pace')
        m.release()
      } else {
        m.players[6].pos.set(runner.pos.x + 13 * d, 0, 0)
        m.players[6].vel.set(0, 0, 0)
        m.press('pass', input)
      }
      const kick = m.pending!
      const start = runner.pos.x
      const cycle = runner.cycle
      const duration = kick.at - m.time
      const foot = kick.spot.x
      assert.ok((foot - start) * d > 0.55 + pace * duration * 0.8)
      while (m.time < kick.at + 0.066) {
        const before = runner.pos.x
        m.tick(1 / hz, input)
        assert.ok((runner.pos.x - before) * d * hz > 0.62 * pace, 'Stride stalled during a kick')
        if (m.pending)
          assert.ok(Math.abs(runner.pos.x - m.ball.p.x) < 1.45, 'Ball left boot before impact')
        else if (m.time - kick.at < 1 / hz) {
          // The strike falls on a whole step, so the ball may have gone on with him for half of one.
          assert.ok(Math.abs(kick.spot.x - foot) < (0.51 * pace) / hz + 0.02, 'Ball carried along by the kick')
          assert.ok(Math.abs((kick.spot.x - runner.pos.x) * d - 0.56) < 0.1, 'Contact missed boot')
        }
      }
      assert.ok(runner.cycle > cycle + 0.2)
      assert.equal(m.pending, null)
      assert.ok(m.ball.v.x * d > 8)
    }
  }
}

// 2. Organic shielding tucks the carried ball away from a nearby pressing defender
{
  function carriedBallZ(defenderZ: number) {
    const m = new Match()
    m.phase = 'play'
    m.owner = 9
    m.control = 9
    for (const p of m.players) if (p.i !== 9 && p.i !== 14) p.pos.set(10, 0, p.i - 10)
    m.players[9].pos.set(55, 0, 0)
    m.players[9].face.set(1, 0, 0)
    m.ball.p.set(55.45, R, 0)
    m.players[14].pos.set(55.2, 0, defenderZ)
    m.players[14].stun = 1 // Keep defender in place to isolate carry shielding
    step(m, 0.2, 90, { ...neutral, x: 0.4 })
    return m.ball.p.z - m.players[9].pos.z
  }
  const zOppBelow = carriedBallZ(1.1)
  const zOppAbove = carriedBallZ(-1.1)
  assert.ok(
    zOppBelow < zOppAbove - 0.08,
    `Expected ball to tuck away from defender: below=${zOppBelow}, above=${zOppAbove}`,
  )
}

// 3. Directional first touch opens receiver body into stick input
{
  const m = new Match()
  m.phase = 'play'
  m.time = 2
  for (const p of m.players) if (p.i !== 9 && p.i !== 6) p.pos.set(15, 0, p.i - 10)
  m.owner = 9
  m.control = 9
  m.players[9].pos.set(42, 0, 0)
  m.ball.p.set(42.5, R, 0)
  m.players[6].pos.set(52, 0, 0)
  m.players[6].face.set(1, 0, 0)
  m.press('pass', { ...neutral, x: 1 })
  assert.equal(m.target, 6)
  // Step until pass is launched and received while holding stick down (+Z) + sprint
  step(m, 1.2, 90, { x: 0, z: 1, sprint: true, press: false })
  assert.equal(m.owner, 6)
  assert.ok(m.players[6].face.z > 0.5, 'Receiver should open body toward directional first touch')
  assert.ok(m.ball.p.z > m.players[6].pos.z + 0.15, 'First touch should push ball into new stride')
}

// 4. Ball aerodynamics: perpendicular Magnus curl, topspin dip, backspin bounce check, turf friction
{
  // Backspin lob checks up harder on turf bounce than a shallow topspin drive.
  const backBall = { p: new V(20, 2.2, 0), v: new V(12, -5.5, 0), q: new Quaternion() }
  const backSpin: SpinState = { side: 0, top: -1.1, rate: 1 }
  const topBall = { p: new V(20, 2.2, 0), v: new V(12, -5.5, 0), q: new Quaternion() }
  const topSpin: SpinState = { side: 0, top: 1.8, rate: 1 }
  for (let i = 0; i < 120; i++) {
    stepBallPhysics(backBall, backSpin, 1 / 120)
    stepBallPhysics(topBall, topSpin, 1 / 120)
  }
  assert.ok(
    backBall.v.x < topBall.v.x - 0.25,
    `Backspin bounce should check up harder than topspin skid (${backBall.v.x} vs ${topBall.v.x})`,
  )

  // Rolling ground ball decelerates naturally on grass rather than sliding endlessly.
  const rollBall = { p: new V(30, R, 0), v: new V(6, 0, 0), q: new Quaternion() }
  const zeroSpin: SpinState = { side: 0, top: 0, rate: 0 }
  for (let i = 0; i < 480; i++) stepBallPhysics(rollBall, zeroSpin, 1 / 120)
  assert.ok(rollBall.v.length() < 0.05, 'Slow ground ball should come to rest on grass')

  // Curled diagonal Star Strike bows significantly and finishes accurately in BOTH halves!
  for (const half of [1, 2]) {
    const m = new Match()
    if (half === 2) {
      m.phase = 'interval'
      m.secondHalf()
    }
    const d = m.dir(0)
    m.phase = 'play'
    m.time = 2
    for (const p of m.players) p.pos.set(52.5, 0, p.i - 10)
    m.owner = 9
    m.control = 9
    const startX = d > 0 ? 82 : 23
    m.holder.pos.set(startX, 0, 10)
    m.ball.p.set(startX + d * 0.5, R, 10)
    m.spin = -1 // Curl up (-Z on screen in both halves)
    m.press('shot')
    m.aim = -2.5
    m.charge = m.time - chargeSeconds * 0.72
    m.release()
    const goalX = d > 0 ? 105 : 0
    const sx = startX + d * 0.5
    const sz = 10
    const lx = goalX - sx
    const lz = -2.5 - sz
    const lLen = Math.hypot(lx, lz)
    let maxBow = 0
    let spunYaw = false
    clearSpin(zeroSpin)
    const startQ = m.ball.q.clone()
    for (let i = 0; i < 200 && m.phase === 'play'; i++) {
      m.tick(1 / 90)
      if (m.owner < 0) {
        const bow = Math.abs((m.ball.p.x - sx) * (lz / lLen) - (m.ball.p.z - sz) * (lx / lLen))
        maxBow = Math.max(maxBow, bow)
        if (Math.abs(m.ball.q.y - startQ.y) > 0.15) spunYaw = true
      }
    }
    assert.equal(m.phase, 'goal', `Half ${half} diagonal curled Star Strike should score`)
    assert.equal(m.star, true)
    assert.ok(maxBow > 0.9, `Expected visible Magnus bend > 0.9m, got ${maxBow}`)
    assert.ok(Math.abs(m.hit.z + 2.5) < 0.6, `Expected curved shot near -2.5, got ${m.hit.z}`)
    assert.ok(m.hit.y > 0.95 && m.hit.y < 1.65, `Expected realistic dip height, got ${m.hit.y}`)
    assert.ok(spunYaw, 'Airborne curled shot should visually spin around vertical yaw axis')
  }
}

// 5. Circular woodwork: inside-edge post graze ricochets in for a goal; dead-center rebounds out
{
  const centerHit = { p: new V(104.88, 1.1, 3.66), v: new V(24, 0, 0), q: new Quaternion() }
  assert.equal(resolveWoodworkCollision(centerHit), true)
  assert.ok(centerHit.v.x < -10, 'Dead-center post hit must rebound back into play')

  const insideGraze = { p: new V(104.92, 1.1, 3.53), v: new V(22, 0, 0.8), q: new Quaternion() }
  assert.equal(resolveWoodworkCollision(insideGraze), true)
  assert.ok(
    insideGraze.v.x > 0 && insideGraze.v.z < 0,
    'Inside-edge graze should glance inward into the goal',
  )
}

// 6. Intelligent through ball leads moving runner, stops short of GK, and curves around blocker
{
  const m = new Match()
  m.phase = 'play'
  for (const p of m.players) p.pos.set(20, 0, p.i - 10)
  m.owner = 6
  m.control = 6
  m.players[6].pos.set(55, 0, 0)
  m.ball.p.set(55.5, R, 0)
  m.players[9].pos.set(70, 0, 2)
  m.players[9].vel.set(6.5, 0, -2.5)
  // Place obstructing defender slightly on the +Z side of the corridor
  m.players[13].pos.set(63, 0, 1.4)
  m.players[11].pos.set(102, 0, 0)
  m.press('through', { ...neutral, x: 1 })
  assert.equal(m.target, 9)
  assert.ok(Math.abs(m.pending!.curve) > 1.5, 'Through ball should bend around corridor defender')
  step(m, 0.25)
  assert.ok(m.ball.v.x > 8)
}

// 7. Human-queued aerial header on a whipped cross inside the box
{
  const m = new Match()
  m.phase = 'play'
  m.time = 2
  for (const p of m.players) p.pos.set(35, 0, p.i - 10)
  m.owner = 10
  m.control = 10
  m.players[10].pos.set(88, 0, 22)
  m.ball.p.set(88.2, R, 21.5)
  m.players[9].pos.set(94, 0, 1)
  m.players[13].pos.set(96.5, 0, -5) // Keeps striker 9 legally onside
  m.players[11].pos.set(103.5, 0, -1)
  // Whip a cross from the right wing to striker 9
  m.press('lob', { ...neutral, x: 0.3, z: -1 })
  assert.equal(m.target, 9)
  assert.ok(Math.abs(m.pending!.curve) > 1.5, 'Wide box lob should whip a curled cross')
  step(m, 0.25)
  assert.equal(m.receiving, true)
  // The cross on its last third of a second, coming down to head height, and a shot asked for.
  m.ball.p.set(m.players[9].pos.x - 0.3, 1.95, m.players[9].pos.z + 3.2)
  m.ball.v.set(1, 0.9, -10)
  m.press('shot', { ...neutral, z: 1 })
  m.charge = m.time - 0.5
  m.release()
  const shotsBefore = m.stats[0].shots
  step(m, 0.55)
  assert.equal(m.stats[0].shots, shotsBefore + 1, 'Queued shot on high cross should trigger header')
  assert.ok(m.ball.v.x > 6, 'Header should travel toward opponent goal')
}

// 8. Glancing edge-of-reach deflection on a fierce pass creates a loose ball
{
  // On Pro, where nobody's reach is helped or held back.
  const m = new Match(4, 2)
  m.phase = 'play'
  m.time = 2
  for (const p of m.players) p.pos.set(20, 0, p.i - 10)
  m.owner = 6
  m.control = 6
  m.players[6].pos.set(50, 0, 0)
  m.ball.p.set(50.5, R, 0)
  m.players[9].pos.set(80, 0, 0)
  m.press('pass', { ...neutral, x: 1 })
  step(m, 0.15) // Launch pass cleanly
  m.players[14].pos.set(60, 0, 0.72)
  m.players[14].face.set(-1, 0, 0)
  m.ball.p.set(59.6, R, 0)
  m.ball.v.set(20, 0, 0)
  step(m, 0.08)
  assert.equal(m.lastTouch, 14)
  assert.equal(m.owner, -1, 'Stretched block of fierce pass should ricochet loose, not glue-trap')
}

// 9. Smart human receiver selection, backpass preservation, and goal-side player switching
{
  const m = new Match()
  m.phase = 'play'
  for (const p of m.players) p.pos.set(25, 0, -20 + p.i * 1.5)
  m.owner = 6
  m.control = 6
  m.players[6].pos.set(50, 0, 0)
  m.players[7].pos.set(57, 0, 9) // Closer (~11.4m) but ~52° off pure +X aim
  m.players[9].pos.set(74, 0, 0.5) // Directly ahead along +X aim (24m)
  const picked = m.receiver(m.players[6], new V(1, 0, 0), 'pass', false)
  assert.equal(picked, 9, 'Receiver selection must honor user aim direction over off-axis proximity')

  // Goal-side defensive switching prefers defender between ball and own goal over trailing teammate.
  m.owner = 18
  m.possession = 1
  m.control = 9
  m.players[9].pos.set(75, 0, 0)
  m.players[18].pos.set(60, 0, 0)
  m.ball.p.set(59.5, R, 0)
  for (const p of m.players) if (p.team === 0 && p.role && p.i !== 9 && p.i !== 2 && p.i !== 8) p.pos.set(20, 0, -25)
  m.players[8].pos.set(64.5, 0, 0) // 4.5m behind play (wrong side of attacker)
  m.players[2].pos.set(54.2, 0, 0.5) // 5.8m goal-side (between attacker and own goal!)
  m.switchPlayer()
  assert.equal(m.control, 2, 'Defensive switch should prefer goal-side defender over trailing attacker')
}

// 10. Creative AI off-ball discipline: stays onside, fills crossing slots, role physical variety
{
  const m = new Match()
  m.phase = 'play'
  m.owner = 10
  m.control = 10
  m.possession = 0
  // Put carrier wide in the final third with defenders forming a back line around x = 85
  m.players[10].pos.set(79, 0, 24)
  m.ball.p.set(79.4, R, 24)
  m.players[12].pos.set(85, 0, -10)
  m.players[13].pos.set(85, 0, 0)
  m.players[14].pos.set(85, 0, 9)
  m.players[15].pos.set(87, 0, 16)
  m.players[9].pos.set(74, 0, 0)
  m.players[8].pos.set(73, 0, -14)
  m.players[7].pos.set(70, 0, 4)
  step(m, 1.4, 60, { ...neutral, x: 0.25 })
  assert.equal(m.owner, 10, 'Carrier should still hold the ball wide')
  // Attackers should push toward the box while respecting the opponent's offside line!
  assert.ok(m.players[9].pos.x > 80, `Striker should advance into crossing danger zone, got ${m.players[9].pos.x}`)
  assert.ok(m.players[8].pos.x > 79, `Far winger should attack toward back-post zone, got ${m.players[8].pos.x}`)
  const offsideLine = Math.max(m.players[12].pos.x, m.players[13].pos.x, m.players[14].pos.x, m.players[15].pos.x)
  for (const idx of [7, 8, 9]) {
    assert.ok(
      m.players[idx].pos.x <= offsideLine + 1.2,
      `Attacker ${idx} (${m.players[idx].pos.x}) should stay disciplined near the offside line (${offsideLine})`,
    )
  }

  // Role physical variety across formations
  const winger = roleTraits(10, '4-3-3')
  const cb = roleTraits(2, '4-3-3')
  assert.ok(winger.pace > cb.pace && winger.agility > cb.agility)
  assert.ok(cb.strength > winger.strength)
}

// 11. Intelligent difficulty scaling with fair physical parity (no massive pace cheat)
{
  const rookie = difficultyProfile(0, 1, false)
  const regular = difficultyProfile(1, 1, false)
  const pro = difficultyProfile(2, 1, false)
  assert.ok(rookie.thinkInterval > regular.thinkInterval && regular.thinkInterval > pro.thinkInterval)
  assert.ok(rookie.shotScatter > regular.shotScatter && regular.shotScatter > pro.shotScatter)
  assert.ok(rookie.throughThreshold > regular.throughThreshold && regular.throughThreshold > pro.throughThreshold)
  assert.ok(rookie.pressTightness < regular.pressTightness && regular.pressTightness < pro.pressTightness)
  assert.ok(pro.paceScale <= 1.04, 'Pro should rely on intelligence rather than unfair superhuman speed')
}

// 12. Full 4-minute AI match quality & tactical variety sanity check (Regular + 90-min discipline)
{
  const m = new Match(4, 1, '4-3-3', true, false, 1.23)
  let throughs = 0
  let lobs = 0
  let wideTicks = 0
  let playTicks = 0
  let lastPendingAt = -1
  // Restarts are no longer all taken after the same pause, so the whole match may need a little longer.
  for (let i = 0; i < 8 * 60 * 60 && m.phase !== 'full'; i++) {
    if (m.phase === 'interval') m.secondHalf()
    if (m.phase === 'goal') m.resumeGoal()
    if (m.pending && m.pending.at !== lastPendingAt) {
      lastPendingAt = m.pending.at
      if (m.pending.action === 'through') throughs++
      if (m.pending.action === 'lob') lobs++
    }
    m.tick(1 / 60)
    assert.ok(Number.isFinite(m.ball.p.length()), 'Ball position must remain finite')
    if (m.phase === 'play' && !m.incident) {
      playTicks++
      if (Math.abs(m.ball.p.z) > 18) wideTicks++
    }
  }
  assert.equal(m.phase, 'full')
  assert.ok(throughs >= 2, `Expected AI to play incisive through balls, got ${throughs}`)
  assert.ok(lobs >= 3, `Expected AI to use lobs/crosses/switches, got ${lobs}`)
  assert.ok(wideTicks / Math.max(1, playTicks) > 0.1, 'Expected meaningful wide flank play')
  const totalPasses = m.stats[0].passes + m.stats[1].passes
  const totalComp = m.stats[0].completed + m.stats[1].completed
  assert.ok(totalComp / Math.max(1, totalPasses) > 0.62, 'Expected coherent team passing completion')

  // 90-min discipline: 3 real minutes should have clean flow and <= 3 fouls (no reckless slide spam)
  const longMatch = new Match(90, 1, '4-3-3', true, false, 0.7)
  for (let i = 0; i < 180 * 60; i++) {
    if (longMatch.phase === 'goal') longMatch.resumeGoal()
    longMatch.tick(1 / 60)
  }
  const longFouls = longMatch.stats[0].fouls + longMatch.stats[1].fouls
  assert.ok(longFouls <= 4, `Expected disciplined 90-min foul rate (<=4 in 3 min), got ${longFouls}`)
}

// 13. A computer side with dice does not always do the same thing, and without them it does exactly what it did
const diceOf = (seed: number): Dice => {
  let a = seed * 7919
  const roll = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { roll, bell: () => (roll() + roll() + roll() - 1.5) * 2 }
}
{
  const scene = () => {
    const m = new Match()
    m.phase = 'play'
    return m
  }
  const decide = (m: Match, i: number, dice?: Dice, variation = 1) =>
    chooseAIDecision(m.players[i], null, 1, false, 0.3, m.players, difficultyProfile(1, 1, false), m['contextHelpers'](), -1, 99, 5, 600, variation, dice)

  const front = scene()
  for (const p of front.players) if (p.role) p.pos.set(70, 0, p.i - 10)
  front.players[0].pos.set(1.2, 0, 0)
  front.players[20].pos.set(14, 0, 2)
  assert.deepEqual(decide(front, 20, diceOf(3), 0), decide(front, 20), 'a match without variation ignores the dice')

  let shots = 0, onGoal = 0, left = 0, low = 0, high = 0, styled = 0
  for (let k = 1; k <= 500; k++) {
    const choice = decide(front, 20, diceOf(k))
    if (choice.type !== 'kick' || choice.action !== 'shot') continue
    shots++
    const height = choice.height ?? 1
    if (Math.abs(choice.aim!) < 3.55 && height < 2.33) onGoal++
    if (choice.aim! < 0) left++
    if (height < 0.6) low++
    if (height > 1.4) high++
    if (choice.shotStyle !== 'normal') styled++
  }
  assert.ok(shots > 300, `an open chance is mostly taken: ${shots} of 500`)
  assert.ok(onGoal / shots > 0.6 && onGoal / shots < 0.92, `some of them miss: ${onGoal} of ${shots} on goal`)
  assert.ok(left / shots > 0.3 && left / shots < 0.7, `both corners are used: ${left} of ${shots}`)
  assert.ok(low / shots > 0.15 && high / shots > 0.08, `low ones ${low}, high ones ${high} of ${shots}`)
  assert.ok(styled / shots > 0.05 && styled / shots < 0.5, `${styled} of ${shots} with a flourish`)

  // The same picture in midfield does not always give the same pass.
  const middle = scene()
  middle.players[17].pos.set(62, 0, 0)
  middle.players[9].pos.set(59.6, 0, 0.8)
  const chosen = new Set<number>()
  for (let k = 1; k <= 80; k++) {
    const dice = diceOf(k)
    drawIdea(mindOf(dice), 1, dice)
    const choice = decide(middle, 17, dice)
    if (choice.type === 'kick' && choice.targetId !== undefined) chosen.add(choice.targetId)
  }
  assert.ok(chosen.size >= 3, `the ball goes to different men: ${[...chosen]}`)

  // Possessions differ in their idea, and the men on the ball in what they mean to do.
  const kinds = new Set<string>()
  const routes = new Set<string>()
  for (let k = 1; k <= 80; k++) {
    const dice = diceOf(k)
    const mind = mindOf(dice)
    drawIdea(mind, 1, dice)
    kinds.add(mind.ideas[1].kind)
    const intent = intentOf(mind, middle.players[17], difficultyProfile(1, 1, false), dice)
    routes.add(intent.route)
    assert.ok(intent.shootFrom >= 10 && intent.shootFrom <= 27 && intent.tempo > 0.5 && intent.tempo < 1.7)
    assert.equal(intentOf(mind, middle.players[17], difficultyProfile(1, 1, false), dice), intent, 'he does not change his mind while he has it')
  }
  assert.equal(kinds.size, 5)
  assert.equal(routes.size, 3)

  // A goalkeeper goes long about one time in three, more often for a direct side or one that is losing.
  const keeping = scene()
  keeping.players[11].pos.set(102, 0, 0)
  keeping.players[11].holding = true
  // One centre half has dropped off to ask for it.
  keeping.players[13].pos.set(89, 0, 4)
  const kicked = (direct: number, patience: number, push = 0) => {
    const ways = { long: 0, thrown: 0, rolled: 0 }
    for (let k = 1; k <= 200; k++) {
      const dice = diceOf(k)
      const mind = mindOf(dice)
      Object.assign(mind.style[1], { direct, patience, width: 0.5 })
      mind.push[1] = push
      const choice = decide(keeping, 11, dice)
      assert.equal(choice.type, 'kick')
      if (choice.type === 'kick') ways[choice.action === 'lob' ? 'long' : choice.action === 'through' ? 'rolled' : 'thrown']++
    }
    return ways
  }
  const usual = kicked(0.5, 0.5)
  assert.ok(usual.long > 50 && usual.long < 100 && usual.thrown > 40 && usual.rolled > 8, `long, thrown and rolled: ${JSON.stringify(usual)}`)
  assert.ok(kicked(0.9, 0.2).long > usual.long + 20 && kicked(0.2, 0.9).long < usual.long - 20, 'the style of the side shows')
  assert.ok(kicked(0.5, 0.5, 1).long > usual.long + 20, 'a side that is chasing the game goes long')
}

// 13b. Short matches between computers have a bit of everything
{
  let shots = 0, target = 0, offsides = 0, fouls = 0, goals = 0
  const out: Record<string, number> = {}
  const count = 9
  for (let k = 0; k < count; k++) {
    const m = new Match(4, k % 3, '4-3-3', true, false, 0.4 + k * 0.61)
    m.scenes = true
    let was = ''
    for (let i = 0; i < 60 * 700 && m.phase !== 'full'; i++) {
      if (m.phase === 'interval') m.secondHalf()
      if (m.phase === 'goal' && m.timer > 1) m.resumeGoal()
      m.tick(1 / 60)
      if (m.phase === 'restart' && was !== 'restart') out[m.restart] = (out[m.restart] ?? 0) + 1
      was = m.phase
    }
    assert.equal(m.phase, 'full')
    for (const s of m.stats) { shots += s.shots; target += s.target; offsides += s.offsides; fouls += s.fouls; goals += s.goals }
  }
  const seen = `${shots} shots, ${target} on target, ${goals} goals, ${offsides} offsides, ${fouls} fouls, ${JSON.stringify(out)} in ${count} matches`
  assert.ok(shots > 5 * count && shots < 13 * count && target / shots > 0.35 && target / shots < 0.7, seen)
  assert.ok(offsides >= 2 && offsides < 3 * count && fouls < 5 * count, seen)
  assert.ok(out['Throw-in'] > 1.5 * count && out['Goal kick'] > count && out.Corner >= 4, seen)
}

// 14. Defenders pick their moment, sooner the better they are
{
  const m = new Match()
  const holder = m.players[9], defender = m.players[13]
  holder.pos.set(50, 0, 0)
  defender.pos.set(51.25, 0, 0)
  const ball = new V(50.45, R, 0)
  const waits = [0, 1, 2].map((level) => {
    let total = 0
    for (let k = 1; k <= 60; k++) {
      const dice = diceOf(k)
      const profile = difficultyProfile(level, 1, false)
      let t = 0
      while (tackleCall(defender, holder, ball, 0.9, profile, 10 + t, dice) !== 'stand' && t < 3) t += 1 / 60
      assert.ok(t < 1.5, 'nobody waits for ever')
      total += t
    }
    return total / 60
  })
  assert.ok(waits[0] > waits[1] && waits[1] > waits[2] && waits[2] > 0.1, `waits ${waits.map((t) => t.toFixed(2))}`)
}

// 15. Nobody crowds a goalkeeper who has the ball in his hands
{
  const m = new Match()
  const keeper = m.players[0]
  keeper.pos.set(6, 0, 1)
  for (const p of m.players) {
    if (p.team === 0 || !p.role) continue
    p.pos.set(4 + p.role, 0, p.role * 3 - 16)
    const stay = p.pos.clone()
    const first = standOff(p, keeper, stay, 0.05, 1, m.players)
    if (Math.hypot(p.pos.x - 6, p.pos.z - 1) > 3) assert.ok(first < 0.6 && stay.distanceTo(p.pos) < 0.01, 'it takes him a moment')
    const target = p.pos.clone()
    const urgency = standOff(p, keeper, target, 1, 1, m.players)
    assert.ok(target.x > 20.4, `player ${p.i} leaves the area: ${target.x.toFixed(1)} m from the line`)
    assert.ok(target.distanceTo(keeper.pos) > 9.4 && urgency > 1)
    if (p.i !== 20) assert.ok(target.x > 26.9 || Math.abs(target.z - keeper.pos.z) > 4.9, 'and clears the way for the kick')
  }
}

// 16. Players of a club are different men, clubs are equally good, and a side reads the score
{
  const line = (role: number): Line => (role === 0 ? 'G' : role < 5 ? 'D' : role < 8 ? 'M' : 'F')
  for (const [i, team] of teams.entries()) {
    const men = clubStarterNames(i).map((name, role) => ({ name, number: role + 1, line: line(role) }))
    const squad = squadCharacters(team.name, men)
    assert.deepEqual(squad, squadCharacters(team.name, men), 'the same man every time')
    const field = squad.slice(1)
    for (const gift of ['pace', 'strength', 'technique', 'finishing', 'heading'] as const) {
      const mean = field.reduce((sum, c) => sum + c[gift], 0) / field.length
      assert.ok(Math.abs(mean - 1) < 0.01, `${team.name} ${gift} averages ${mean.toFixed(3)}`)
    }
    assert.ok(field.every((c) => Math.abs(c.pace - 1) <= 0.0351 && c.word && c.flair >= 0 && c.flair <= 1))
    assert.ok(Math.max(...field.map((c) => c.finishing)) - Math.min(...field.map((c) => c.finishing)) > 0.03)
    const quick = field.reduce((a, b) => (a.pace > b.pace ? a : b))
    assert.ok(traitsOf(9, '4-3-3', quick).pace > traitsOf(9, '4-3-3').pace)
    assert.equal(traitsOf(9, '4-3-3', quick), traitsOf(9, '4-3-3', quick), 'worked out once')
  }

  const state = { mine: 0, theirs: 2, clock: 5000, men: 11, rivals: 11, difficulty: 1, now: 'balanced' as const }
  const dice = diceOf(5)
  assert.equal(readGame(1, state), 'balanced', 'without dice nothing changes')
  assert.equal(readGame(1, state, dice), 'press')
  assert.equal(readGame(1, { ...state, now: 'press', theirs: 0, clock: 5200 }, dice), 'press', 'not twice in eight minutes')
  assert.notEqual(readGame(1, { ...state, difficulty: 0 }, diceOf(5)), 'press')
  assert.equal(readGame(1, { ...state, mine: 1, theirs: 0 }, diceOf(5)), 'counter')

  const wait = (mine: number, theirs: number) => {
    let sum = 0
    for (let k = 1; k <= 60; k++) {
      const d = diceOf(k)
      readGame(1, { ...state, mine, theirs, clock: 5300 }, d)
      sum += restartWait('Goal kick', 1, false, d)
    }
    return sum / 60
  }
  assert.equal(restartWait('Kick-off', 1, false), 1.14)
  assert.equal(restartWait('Throw-in', 1, false), 1.55)
  assert.ok(wait(0, 1) < wait(1, 1) && wait(1, 1) < wait(1, 0), 'a side that is losing hurries, one that is winning does not')
}

console.log(
  'Close control, shielding, directional first touch, Magnus spin, circular woodwork, through balls, headers, smart AI runs, difficulty fairness, full match variety, different ideas, different men, a keeper left in peace, long and short goalkeeping and whole matches passed',
)

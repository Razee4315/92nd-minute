import assert from 'node:assert/strict'
import { chargeSeconds, Match, neutral } from './src/match'
import { R } from './src/play'
import { diveStretch, diveThrown } from './src/captured'

function stepUntil(
  m: Match,
  maxSeconds: number,
  stop: () => boolean,
  hz = 90,
  input = neutral,
) {
  const limit = Math.round(maxSeconds * hz)
  for (let i = 0; i < limit; i++) {
    if (stop()) return true
    m.tick(1 / hz, input)
  }
  return stop()
}

function catchSetup(hz: number, variation = 0) {
  const m = new Match(4, 1, '4-3-3', false, false, variation)
  m.phase = 'play'
  m.owner = -1
  m.possession = 1
  m.lastTouch = 17
  m.players[0].pos.set(2.5, 0, 0)
  m.ball.p.set(5, 1.0, 0)
  m.ball.v.set(-10, 0.8, 0)
  assert.ok(stepUntil(m, 1.0, () => m.owner === 0 && m.players[0].holding, hz))
  return m
}

/** Hands the match, and the ball the keeper just caught, to the computer. */
function unattended(m: Match) {
  m.auto = true
  ;(m as unknown as { manualKeeper: number }).manualKeeper = -1
  return m
}

for (const hz of [60, 90, 120]) {
  // 1. Auto keeper handling vs legal manual backpass
  {
    // A match without a human leaves distribution to the keeper, and no button can hijack it.
    const auto = unattended(catchSetup(hz))
    const keeper = auto.players[0]
    assert.equal(auto.keeperAI, true)
    auto.press('pass')
    auto.press('lob')
    auto.press('shot')
    assert.equal(Boolean(auto.pending), false)
    assert.equal(auto.charge, -1)
    assert.ok(
      stepUntil(auto, 1.4, () => keeper.pos.x > 3.2 && Math.abs(auto.ball.p.y - 1.14) < 0.08, hz),
    )
    assert.ok(stepUntil(auto, 3.0, () => auto.owner === -1, hz))
    assert.equal(keeper.holding, false)
    assert.equal(auto.lastTouch, 0)
    assert.ok(auto.ball.v.x > 0)

    // Legal backpass into the box: received with feet under manual control, no auto clear.
    const back = new Match()
    back.phase = 'play'
    back.players[0].pos.set(3, 0, 0)
    back.holder.pos.set(14, 0, 0)
    back.ball.p.set(13.5, R, 0)
    back.press('pass', { ...neutral, x: -1 })
    assert.equal(back.target, 0)
    assert.ok(stepUntil(back, 2.0, () => back.owner === 0, hz))
    const gk = back.players[0]
    assert.ok(gk.pos.x < 16.5 && Math.abs(gk.pos.z) < 20.16)
    assert.equal(gk.holding, false)
    assert.equal(back.keeperAI, false)
    assert.equal(back.control, 0)
    assert.ok(back.ball.p.y < 0.35)

    const startPos = gk.pos.clone()
    stepUntil(back, 0.45, () => false, hz, { ...neutral, x: 1, z: 0.4 })
    assert.ok(gk.pos.x > startPos.x + 1 && gk.pos.z > startPos.z + 0.3)
    assert.equal(back.owner, 0)
    assert.equal(gk.holding, false)
    assert.ok(back.ball.p.y < 0.35)

    // Hold past the auto-keeper release window without auto clearing.
    stepUntil(back, 2.2, () => false, hz)
    assert.equal(back.owner, 0)
    assert.equal(Boolean(back.pending), false)
    assert.equal(back.keeperAI, false)

    back.press('lob', { ...neutral, x: 1 })
    assert.equal(back.pending?.action, 'lob')
    assert.equal(back.pending?.punt, false)
    assert.ok(stepUntil(back, 1.0, () => back.owner === -1, hz))
    assert.equal(back.lastTouch, 0)
    assert.ok(back.ball.v.x > 4)
  }

  // 2. Low save and recovery (low caught save + low diving parry)
  {
    const lowCatch = new Match()
    lowCatch.phase = 'play'
    for (const p of lowCatch.players) if (p.role && p.i !== 9) p.pos.set(45, 0, (p.i - 10) * 2)
    lowCatch.holder.pos.set(86, 0, 0)
    lowCatch.ball.p.set(86.5, R, 0)
    const gk = lowCatch.players[11]
    gk.pos.set(103.4, 0, 0)
    // One firm shot in eight slips out of the gloves; this moment is one of the other seven.
    lowCatch.time = 2.1
    lowCatch.press('shot')
    lowCatch.aim = 1.6
    lowCatch.charge = lowCatch.time - chargeSeconds * 0.17
    lowCatch.release()

    const savesBefore = lowCatch.tickSounds.filter((s) => s === 'save').length
    let minHeight = Infinity
    let peakDive = 0
    assert.ok(
      stepUntil(
        lowCatch,
        2.5,
        () => {
          minHeight = Math.min(minHeight, gk.height)
          peakDive = Math.max(peakDive, Math.abs(gk.dive))
          return lowCatch.owner === 11
        },
        hz,
      ),
    )
    assert.equal(gk.holding, true)
    assert.equal(lowCatch.stats[1].saves, 1)
    assert.equal(lowCatch.stats[0].goals, 0)
    assert.equal(lowCatch.tickSounds.filter((s) => s === 'save').length, savesBefore + 1)
    assert.ok(minHeight < 0.5)
    assert.ok(peakDive > 0.15)
    assert.ok(
      stepUntil(lowCatch, 1.6, () => Math.abs(gk.dive) < 0.02 && lowCatch.ball.p.y > 1.0, hz),
    )
    assert.ok(stepUntil(lowCatch, 3.0, () => !gk.holding && lowCatch.owner !== 11, hz))
    assert.ok(stepUntil(lowCatch, 2.0, () => gk.dive === 0 && gk.height > 0.85, hz))

    const lowParry = new Match()
    lowParry.phase = 'play'
    for (const p of lowParry.players) if (p.role && p.i !== 9) p.pos.set(45, 0, (p.i - 10) * 2)
    lowParry.holder.pos.set(91, 0, 0)
    lowParry.ball.p.set(91.5, R, 0)
    const pgk = lowParry.players[11]
    pgk.pos.set(103.5, 0, 0)
    lowParry.time = 2
    lowParry.press('shot')
    lowParry.aim = 2.1
    lowParry.charge = lowParry.time - chargeSeconds * 0.22
    lowParry.release()

    const parrySavesBefore = lowParry.tickSounds.filter((s) => s === 'save').length
    let parryMinHeight = Infinity
    let parryPeakDive = 0
    assert.ok(
      stepUntil(
        lowParry,
        2.0,
        () => {
          parryMinHeight = Math.min(parryMinHeight, pgk.height)
          parryPeakDive = Math.max(parryPeakDive, Math.abs(pgk.dive))
          return lowParry.stats[1].saves === 1
        },
        hz,
      ),
    )
    assert.equal(lowParry.owner, -1)
    assert.equal(lowParry.lastTouch, 11)
    assert.equal(lowParry.shot, false)
    assert.equal(lowParry.stats[0].goals, 0)
    assert.equal(lowParry.tickSounds.filter((s) => s === 'save').length, parrySavesBefore + 1)
    assert.ok(parryMinHeight < 0.65)
    assert.ok(parryPeakDive > 0.3)
    assert.ok(stepUntil(lowParry, 2.5, () => pgk.dive === 0 && pgk.height > 0.85, hz))
  }

  // 3 & 4. Catch -> punt gravity drop and catch -> short throw
  {
    let puntMatch: Match | null = null
    let throwMatch: Match | null = null
    for (const variation of [0, 0.6, 1.2, 1.8, 2.4, 3.0, 3.6, 4.2, 4.8, 5.4]) {
      const m = unattended(catchSetup(hz, variation))
      assert.ok(stepUntil(m, 3.5, () => m.pending !== null, hz))
      if (m.pending!.punt && !puntMatch) puntMatch = m
      if (!m.pending!.punt && m.pending!.action === 'pass' && !throwMatch) throwMatch = m
      if (puntMatch && throwMatch) break
    }
    assert.ok(puntMatch, 'Expected deterministic catch -> punt case')
    assert.ok(throwMatch, 'Expected deterministic catch -> short throw case')

    // 3. Catch -> punt gravity drop
    {
      const m = puntMatch
      const gk = m.players[0]
      const startY = m.ball.p.y
      assert.equal(gk.holding, true)
      assert.ok(startY > 0.95 && startY < 1.35)

      const dropSamples: { t: number; y: number }[] = []
      let releasedBeforeLaunch = false
      assert.ok(
        stepUntil(
          m,
          2.0,
          () => {
            if (m.pending === null) return true
            if (!gk.holding) {
              releasedBeforeLaunch = true
              dropSamples.push({ t: m.time, y: m.ball.p.y })
            }
            return false
          },
          hz,
        ),
      )
      assert.ok(releasedBeforeLaunch)
      assert.ok(dropSamples.length >= 10)
      for (let i = 1; i < dropSamples.length; i++) {
        assert.ok(dropSamples[i].y <= dropSamples[i - 1].y + 1e-6)
      }
      const first = dropSamples[0]
      const last = dropSamples.at(-1)!
      assert.ok(first.y > 0.95)
      // He meets it at the height of his knee, out of the air and not off the grass.
      assert.ok(last.y > 0.4 && last.y < 0.6, `the ball has fallen to ${last.y.toFixed(2)} m`)

      // Free-fall profile: second half drops much further than first half, implied g ~ 9.81.
      const midTime = (first.t + last.t) / 2
      const mid = dropSamples.reduce((a, b) =>
        Math.abs(b.t - midTime) < Math.abs(a.t - midTime) ? b : a,
      )
      const firstHalfDrop = startY - mid.y
      const secondHalfDrop = mid.y - last.y
      assert.ok(secondHalfDrop > firstHalfDrop * 2)
      const duration = last.t - first.t
      const impliedG = (2 * (startY - last.y)) / (duration * duration)
      assert.ok(impliedG > 7.5 && impliedG < 12.5, `Unexpected punt drop acceleration: ${impliedG}`)

      assert.equal(m.owner, -1)
      assert.equal(m.lastTouch, 0)
      assert.equal(gk.holding, false)
      assert.ok(gk.kick > 0)
      assert.ok(m.ball.v.x > 6 && m.ball.v.y > 4)

      let peakY = m.ball.p.y
      stepUntil(
        m,
        2.5,
        () => {
          peakY = Math.max(peakY, m.ball.p.y)
          return m.owner >= 0
        },
        hz,
      )
      assert.ok(peakY > 2.5)
    }

    // 4. Catch -> short throw
    {
      const m = throwMatch
      const gk = m.players[0]
      assert.equal(gk.holding, true)
      assert.ok(gk.kick < 0)
      assert.ok(m.ball.p.y > 0.95)

      const touchesBefore = m.tickSounds.filter((s) => s === 'touch').length
      let droppedHands = false
      let minWindupY = m.ball.p.y
      assert.ok(
        stepUntil(
          m,
          1.5,
          () => {
            if (m.pending === null) return true
            if (!gk.holding) droppedHands = true
            minWindupY = Math.min(minWindupY, m.ball.p.y)
            return false
          },
          hz,
        ),
      )
      assert.equal(droppedHands, false)
      assert.ok(minWindupY > 0.95)
      assert.ok(gk.kick < 0)
      assert.equal(m.owner, -1)
      assert.equal(m.lastTouch, 0)
      assert.equal(gk.holding, false)
      assert.equal(m.tickSounds.filter((s) => s === 'touch').length, touchesBefore + 1)
      assert.ok(m.ball.p.y > 1.0)
      assert.ok(m.ball.v.x > 3)

      assert.ok(stepUntil(m, 3.5, () => m.owner >= 0, hz))
      assert.ok(m.owner > 0 && m.players[m.owner].team === 0)
      assert.ok(m.stats[0].completed >= 1)
    }
  }
}

// A dive brings the gloves to the ball when the ball gets there: not flat on the ground long before,
// and not a metre past it.
{
  let dives = 0, off = 0, flat = 0
  for (const speed of [20, 25]) for (const far of [13, 18]) for (const z of [-2.6, -1.8, 1.8, 2.6]) for (const y of [0.7, 1.3, 2]) {
    const m = new Match(4, 1, '4-3-3', false, false, z)
    m.phase = 'play'
    m.auto = true
    const d = m.dir(0), goal = d > 0 ? 105 : 0, t = far / speed
    m.players.forEach((p, i) => { p.pos.set(52 + (i % 7), 0, p.team ? -30 : 30); if (p.role) p.stun = 9 })
    const keeper = m.players[11]
    keeper.pos.set(goal - d * 1.2, 0, 0)
    keeper.face.set(-d, 0, 0)
    m.owner = m.target = -1
    m.ball.p.set(goal - d * (1.2 + far), 0.3, 0)
    m.ball.v.set((d * far) / t, (y - 0.3) / t + 4.905 * t, z / t)
    m.shot = true
    m.time = 5
    m.lastTouch = 9
    Object.assign(m, { kickerTeam: 0, possession: 0 })
    ;(m as unknown as { shotOrigin: typeof m.ball.p }).shotOrigin.copy(m.ball.p)
    for (let i = 0; i < 90 && m.phase === 'play'; i++) {
      const v = m.ball.v.clone(), ball = m.ball.p.clone()
      m.tick(1 / 60, neutral)
      if (Math.abs(keeper.dive) > 0.92 && keeper.recovery < 0) flat++
      if (!keeper.holding && !(m.lastTouch === 11 && v.distanceTo(m.ball.v) > 3)) continue
      if (Math.abs(keeper.dive) > 0.3) {
        dives++
        off += Math.abs(keeper.pos.z + d * Math.sign(keeper.dive) * diveStretch(keeper.height) * diveThrown(keeper.dive) - ball.z)
      }
      break
    }
  }
  assert.ok(dives >= 12, `only ${dives} dives`)
  assert.ok(off / dives < 0.35, `gloves ${(off / dives).toFixed(2)} m from the ball`)
  assert.ok(flat / dives < 4, `flat for ${(flat / dives).toFixed(1)} frames before the ball`)
}

console.log('Dive timing, keeper auto handling, backpass, low save recovery, punt drop and short throw passed')

import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match, neutral, chargeSeconds } from './src/match'
import { R } from './src/play'
import { crossLine, headingIn } from './src/goalLine'
import { POST_Z, CROSSBAR_Y } from './src/matchPhysics'

let cases = 0
for (const team of [0, 1]) {
  const d = team === 0 ? 1 : -1
  const x = d === 1 ? 105 : 0
  const from = new V(x - d * 0.65, 1, 0)
  const at = new V()
  const to = new V(x + d * R, 1, 0)
  // Still touching the plane by a fraction of a millimetre.
  assert.equal(crossLine(from, to, at), undefined)
  to.x += d * 0.00001
  assert.equal(crossLine(from, to, at), 'goal')
  assert.ok(Math.abs(at.x - x - d * R) < 1e-7)
  for (const z of [-1, 1]) {
    // These segments leave through two boundaries in one frame.
    from.set(x - d * 0.3, R, z * 34)
    to.set(x + d, R, z * 35)
    assert.equal(crossLine(from, to, at), 'side')
    assert.ok(Math.abs(at.z - z * (34 + R)) < 1e-7)
    to.z = z * 34.15
    assert.equal(crossLine(from, to, at), 'line')
    assert.ok(Math.abs(at.x - x - d * R) < 1e-7)
  }
  const shooter = team * 11 + 9
  const keeper = (1 - team) * 11
  const setup = () => {
    const m = new Match()
    m.phase = 'play'
    m.time = 2
    m.owner = -1
    m.lastTouch = shooter
    m['kickerTeam'] = team
    for (const p of m.players) p.pos.set(52.5, 0, p.i - 10)
    m.ball.p.set(x - d * 0.25, 1, 0)
    m.ball.v.set(26 * d, 0, 0)
    return m
  }
  for (const [y, z, expected] of [[1, 2, true], [1, 4, false], [3, 0, false], [1, POST_Z, false], [CROSSBAR_Y, 0, false]] as const) {
    const m = setup()
    m.ball.p.set(x - d * 0.3, y, z)
    const before = m.ball.p.clone()
    const speed = m.ball.v.clone()
    assert.equal(headingIn(m.ball, m['ballSpin'], m.surface, d), expected)
    assert.deepEqual(m.ball.p, before)
    assert.deepEqual(m.ball.v, speed)
    cases++
  }
  // A long pass rolling in counts, but the distance alone cannot turn
  // that ball into a spectacular strike. Use actual speed at launch.
  for (const [recorded, pace, badge] of [[false, 6.7, ''], [true, 7, ''], [true, 28, 'SCREAMER']] as const) {
    const m = setup()
    m.players[shooter].pos.set(x - d * 25, 0, 0)
    m.ball.v.set(d * 6.7, 0, 0)
    if (recorded) {
      m.lastShot.by = shooter
      m['shotSpeedMps'] = pace
      m['shotOrigin'].copy(m.players[shooter].pos)
      m.stats[team].shots = 1
    } else {
      m['intendedPass'] = true
      m.stats[team].passes = 1
    }
    for (let i = 0; i < 8 && m.phase === 'play'; i++) m.tick(1 / 60)
    assert.equal(m.scoreLog.length, 1)
    assert.equal(m.scoreLog[0].badge, badge)
    assert.equal(m.stats[team].shots, 1)
    assert.equal(m.stats[team].passes, 0)
    cases++
  }
  for (const hz of [30, 60, 90, 120]) {
    for (const z of [-1, 1]) {
      // A running ball must rebound from the post before the next touch.
      const m = setup()
      m.owner = m.control = m.lastTouch = 9
      m.holder.pos.set(x - d * 0.64, 0, z * POST_Z)
      m.holder.face.set(d, 0, 0)
      m.holder.vel.set(5 * d, 0, 0)
      m.ball.p.set(x - d * 0.18, R, z * POST_Z)
      m.ball.v.set(6 * d, 0, 0)
      m.tick(1 / hz, { ...neutral, x: d })
      assert.ok(m.tickSounds.includes('post'), 'carry, team ' + team + ', ' + hz + 'Hz')
      assert.equal(m.owner, -1)
      const offset = m.ball.p.clone().sub(new V(x, m.ball.p.y, z * POST_Z))
      assert.ok(m.ball.v.dot(offset) > 0, 'rebound separates from the upright')
      assert.equal(m.scoreLog.length, 0)
      const n = setup()
      n.players[keeper].pos.set(x - d * 0.4, 0, 0)
      n.players[keeper].dive = d * z
      n.shot = true
      n.ball.p.set(x - d * 0.9, 1, z * 0.85)
      n.ball.v.set(d * 27, 0, 0)
      for (let i = 0; i < hz / 8 && n.lastTouch === shooter; i++) n.tick(1 / hz)
      assert.equal(n.lastTouch, keeper, [team,hz,z,n.phase,n.ball.p.toArray(),n.players[keeper].dive].join(' '))
      assert.ok(n.ball.v.x * d < 0, 'Parried back into play')
      assert.equal(n.stats[team].target, 1)
      assert.equal(n.stats[1 - team].saves, 1)
      cases += 2
    }
    for (const kind of ['open', 'own', 'block', 'palm', 'throw', 'indirect'] as const) {
      const m = setup()
      if (kind === 'own') m.lastTouch = keeper + 2
      if (kind === 'throw' || kind === 'indirect') {
        m['direct'] = kind === 'throw' ? 'Throw-in' : 'Offside'
        m['setTaker'] = shooter
      }
      if (kind === 'palm' || kind === 'block') {
        // Start at the instant an on-target shot was redirected. Let
        // the actual match step adjudicate the last stretch.
        const palm = kind === 'palm'
        m.lastTouch = palm ? keeper : keeper + 2
        m['redirected'] = { by: m.lastTouch, keeper: palm }
        m.lastShot.by = shooter
        m['shotSpeedMps'] = 26
        m.stats[team].shots = 1
        if (palm) {
          m.stats[team].target = m['playerMetrics'][shooter].shotsOnTarget = 1
          m.stats[1 - team].saves = m['playerMetrics'][keeper].saves = 1
        }
      }
      for (let i = 0; i < hz / 10 && m.phase === 'play'; i++) m.tick(1 / hz)
      if (kind === 'indirect' || kind === 'throw') {
        assert.equal(m.scoreLog.length, 0)
        assert.equal(m.restart, 'Goal kick')
      } else {
        assert.equal(m.scoreLog.length, 1)
        assert.equal(m.stats[team].goals, 1)
        const own = kind === 'own'
        assert.equal(m.scoreLog[0].name, own ? m.players[keeper + 2].name + ' (OG)' : m.players[shooter].name)
        assert.equal(m.stats[team].target, own ? 0 : 1)
        assert.equal(m.stats[team].shots, own ? 0 : 1)
        assert.equal(m['playerMetrics'][shooter].goals, own ? 0 : 1)
        assert.equal(m['playerMetrics'][shooter].shotsOnTarget, own ? 0 : 1)
        assert.equal(m.stats[1 - team].saves, 0)
        assert.equal(m['playerMetrics'][keeper].saves, 0)
      }
      cases++
    }
  }
}

// Real input path. An unobstructed, placed shot on either side.
for (const goalZ of [-2.9, 2.9]) for (const z of [-7, 0, 7]) for (const hz of [30, 60, 90, 120]) {
  const m = new Match()
  m.phase = 'play'
  m.time = 2
  for (const p of m.players) p.pos.set(45, 0, p.i - 10)
  m.holder.pos.set(92, 0, z)
  m.holder.face.set(1, 0, 0)
  m.ball.p.set(92.5, R, z)
  m.press('shot')
  m.charge = m.time - chargeSeconds * 0.71
  m.placeShot(goalZ, 1.3)
  m.release()
  for (let i = 0; i < hz * 1.4 && m.phase === 'play'; i++) m.tick(1 / hz)
  assert.equal(m.stats[0].goals, 1)
  assert.ok(Math.abs(m.hit.z - goalZ) < 0.33)
  assert.ok(Math.abs(m.hit.y - 1.3) < 0.33)
  cases++
}
console.log(cases, 'scoring checks passed')

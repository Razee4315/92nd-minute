import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match, neutral, chargeSeconds } from './src/match'
import { R, slideDuration } from './src/play'
import { laneDanger } from './src/matchAI'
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

// The wind-up reserves an attempt. A slide or the end of the half can
// interrupt it. The exact same challenge after release keeps the attempt.
for (const action of ['shot', 'pass'] as const) {
  for (const when of ['ball first', 'foul', 'whistle', 'after release']) {
    const m = new Match()
    m.phase = 'play'
    m.time = 2
    m.addedMinutes = 1
    const carrier = m.holder, defender = m.players[14]
    for (const p of m.players) p.pos.set(45, 0, p.i - 10)
    m.players[8].pos.set(97, 0, 5)
    m.players[11].pos.set(103, 0, 1)
    m.players[12].pos.set(101, 0, 15)
    carrier.pos.set(91, 0, 0)
    carrier.face.set(1, 0, 0)
    m.ball.p.set(91.55, R, 0)
    m.press(action, { ...neutral, x: 1 })
    if (action === 'shot') m.release()
    const team = m.stats[0], xg = team.xg
    const struck = when === 'after release'
    assert.ok(m.pending && team.shots + team.passes === 1)
    assert.equal(xg > 0, action === 'shot')
    if (when === 'whistle') {
      // A reserved first-time receiver hasn't completed the prior pass yet.
      m.pending.free = { lastTouch: 8, possession: 0, intended: true, counted: true }
      m['prevPasser'] = 8
      m['playerMetrics'][8].passesCompleted = 1
      team.passes++
      team.completed++
      m.elapsed = m.halfEnd + 3
      m.tick(1 / 60)
      assert.equal(m.phase, 'interval')
      assert.equal(team.completed, 0)
      assert.equal(m['playerMetrics'][8].passesCompleted, 0)
    } else {
      if (struck) {
        for (let i = 0; i < 60 && m.pending; i++) m.tick(1 / 60)
        assert.ok(m.strikeAt > 2 && !m.pending)
      }
      // At full stretch the toe is 94 cm ahead of the hips. Approach
      // from the front to nick the ball or from behind to clip the man.
      const clean = when === 'ball first'
      const target = clean ? m.ball.p : carrier.pos
      defender.pos.set(target.x + (clean ? 1.04 : -1.04), 0, target.z)
      defender.face.set(clean ? -1 : 1, 0, 0)
      defender.slide = slideDuration - .22
      defender.slideSpeed = 6
      m['slideStep'](defender, 1 / 60)
      assert.ok(defender.connected)
      assert.equal(Boolean(m.incident), !clean)
      if (!clean) assert.equal(m.restart, 'Penalty')
    }
    assert.equal(m.pending, null)
    assert.equal(team.shots, Number(struck && action === 'shot'), when)
    assert.equal(team.passes, Number(when === 'whistle' || (struck && action === 'pass')), when)
    assert.equal(team.xg, struck ? xg : 0, when)
    assert.equal(m.lastShot.by, struck && action === 'shot' ? carrier.i : -1)
    cases++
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
// A grounded final ball struck before time can reach an onside
// forward. Both halves share the same upper limit for the entire move.
for (const half of [1, 2]) {
  const d = half === 1 ? 1 : -1
  const end = half === 1 ? 'interval' : 'full'
  const x = (depth: number) => (d > 0 ? 105 : 0) - d * depth
  const finalBall = () => {
    const m = new Match(2)
    m.half = half
    m.scenes = true
    m.addedMinutes = 1
    m.phase = 'play'
    m.time = 80
    m.elapsed = m.halfEnd - 0.005
    m.owner = -1
    m.lastTouch = 6
    m.possession = m['kickerTeam'] = 0
    m.target = m.control = 9
    m['intendedPass'] = true
    m['prevPasser'] = 6
    m.stats[0].passes = 1
    m['flight'] = 0.24
    m.strikeAt = m['lastPassTime'] = m.time - m['flight']
    m.lastDelivery = 'through'
    for (const q of m.players) q.pos.set(52.5, 0, q.i - 10)
    m.active.pos.set(x(10), 0, 0)
    m.active.face.set(-d, 0, 0)
    m.ball.p.set(x(17), R, 0)
    m.ball.v.set(14 * d, 0, 0)
    m['passSpot'] = new V(x(10), 0, 0)
    return m
  }
  const chance = finalBall()
  for (let i = 0; i < 60 && chance.owner < 0 && chance.phase === 'play'; i++) chance.tick(1 / 60)
  assert.equal(chance.owner, 9)
  assert.equal(chance.phase, 'play')
  assert.equal(chance.stats[0].completed, 1)
  chance.press('shot')
  chance.release()
  for (let i = 0; i < 120 && chance.phase === 'play'; i++) chance.tick(1 / 60)
  assert.equal(chance.stats[0].goals, 1)
  cases++
  const waited = finalBall()
  waited.lastDelivery = 'pass'
  waited.tick(1 / 60)
  assert.equal(waited.phase, 'play')
  for (let i = 0; i < 190 && waited.phase === 'play'; i++) waited.tick(1 / 60)
  assert.equal(waited.phase, end)
  assert.ok(waited.elapsed <= waited.halfEnd + 3.02)
  cases++
  for (const scenario of ['offside', 'midfield', 'lob', 'moving away', 'no runner', 'late', 'expired']) {
    const m = finalBall()
    if (scenario === 'offside') m.offside.add(m.target)
    if (scenario === 'midfield') m['passSpot']!.x = x(21)
    if (scenario === 'lob') m.lastDelivery = 'lob'
    if (scenario === 'moving away') m.ball.v.x *= -1
    if (scenario === 'no runner') m.active.pos.z = -21
    if (scenario === 'late') m.elapsed = m.halfEnd + 0.5
    if (scenario === 'expired') {
      m.elapsed = m.halfEnd + 2.9
      m.strikeAt -= 3
    }
    m.tick(1 / 60)
    assert.equal(m.phase, end, scenario)
    cases++
  }
}

// Controlled shooting at 60 Hz through the same press, placement and
// release path as a human player. Aim at both corners, retain a
// real keeper and optionally add a defender who can also make a block.
// npm run test:scoring -- --range runs all 360 shots.
const fullRange = process.argv.includes('--range')
const finishes = [
  ['tap', 0.05, 0, -1, 'normal'],
  ['placed-low', 0.76, 3.05, 0.5, 'normal'],
  ['placed-high', 0.76, 3.05, 2.02, 'normal'],
  ['driven', 0.8, 3.05, 0.42, 'driven'],
  ['curl', 0.72, 3.05, 1.95, 'finesse'],
] as const
const results = []
for (const screen of fullRange ? [false, true] : [false]) {
  for (const depth of fullRange ? [12, 16, 19, 22, 25, 28] : [19, 22]) {
    for (const z of [0, 7, -7]) for (const side of [1, -1]) {
      for (const [kind, power, az, ay, style] of finishes) {
        if (!fullRange && kind !== 'tap' && kind !== 'driven') continue
        const m = new Match(4, 1, '4-3-3', false, false, 15.412 + z + 0.2 * depth + side)
        m.phase = 'play'
        m.time = 7
        m.owner = m.lastTouch = m.control = 9
        m.possession = 0
        m.held = 0.9
        const p = m.holder, keeper = m.players[11]
        for (const q of m.players) {
          q.pos.set(45, 0, q.team ? 28 : -28)
          q.vel.setScalar(0)
          if (q.role && q !== p) q.stun = 8
        }
        p.pos.set(105 - depth, 0, z)
        p.face.set(depth, 0, -z).normalize()
        keeper.pos.set(103.35, 0, z * 0.2)
        keeper.face.set(-depth, 0, z).normalize()
        keeper.height = 1.2
        m.ball.p.copy(p.pos).addScaledVector(p.face, 0.51).setY(R)
        m.ball.v.setScalar(0)
        if (screen) {
          const q = m.players[15]
          q.pos.set(p.pos.x + depth * 0.38, 0, z * 0.62 + keeper.pos.z * 0.38)
          q.stun = 0
        }
        m.press('shot', neutral, style)
        m.charge = m.time - power * chargeSeconds
        if (az) m.placeShot(az * side, ay)
        m.release()
        for (let i = 0; i < 140 && m.phase === 'play'; i++) {
          m.tick(1 / 60, neutral)
          if (m.lastShot.end === 'save' || m.lastShot.end === 'block') break
        }
        const outcome = m.stats[0].goals ? 'goal' : m.lastShot.end || 'other'
        assert.equal(m.stats[0].shots, 1)
        assert.equal(m.stats[0].goals, m.scoreLog.length)
        assert.ok(Number.isFinite(m.ball.p.lengthSq()))
        results.push({ depth, screen, kind, outcome })
        cases++
      }
    }
  }
}
// A good drive can beat the keeper beyond the box. A routine finish
// from that distance remains a save. No particular score is required.
const edge = results.filter(r => !r.screen && r.depth >= 19 && r.depth <= 22)
assert.ok(edge.some(r => r.kind === 'driven' && r.outcome === 'goal'))
assert.ok(edge.some(r => r.kind === 'tap' && r.outcome === 'save'))
assert.ok(edge.some(r => r.kind === 'driven' && r.outcome === 'save'))
if (fullRange) {
  const table = []
  for (const screen of [false, true]) for (const depth of [12, 16, 19, 22, 25, 28]) {
    const group = results.filter(r => r.screen === screen && r.depth === depth)
    const count = (value: string) => group.filter(r => r.outcome === value).length
    table.push({ screen, depth, shots: group.length, goals: count('goal'), saves: count('save'), blocks: count('block') })
  }
  assert.equal(results.length, 360)
  assert.ok(results.some(r => r.screen && r.outcome === 'block'))
  console.table(table)
}
// Optional kickoff drill. Read the same players and offside indication
// available to the user. Give only movement, pass and shot commands,
// letting the match choose the receiver and advance every charge.
if (process.argv.includes('--controls')) {
  const table = []
  for (const minutes of [2, 4]) for (const surface of ['grass', 'soil'] as const) {
    for (const finish of ['tap', 'driven'] as const) {
      const result = {
        minutes, surface, finish, starts: 0, openings: 0, offers: 0,
        requested: 0, selected: 0, completed: 0, box: 0, shots: 0, saves: 0, goals: 0,
      }
      for (const shape of ['4-3-3', '4-4-2', '3-5-2'] as const) for (let seed = 410; seed < 415; seed++) {
        const m = new Match(minutes, 1, shape, false, false, seed)
        m.scenes = true
        m.surface = surface
        m.press('pass')
        let release = -1, offered = false, box = false
        result.starts++
        for (let frame = 0; frame < 15 * 60; frame++) {
          if (!m.live || m.phase !== 'play' || m.holder?.team === 1 || m.stats[0].goals || m.lastShot.end) break
          const p = m.holder
          const input = { ...neutral }
          if (p && !m.pending && !m.shot && !m.stats[0].shots) {
            const depth = m.distance(0, p.pos.x)
            if (depth < 16.5 && Math.abs(p.pos.z) < 20.16) box = true
            const angle = Math.atan2(-p.pos.z, depth)
            input.x = Math.cos(angle)
            input.z = Math.sin(angle)
            input.sprint = depth > 21
            if (release >= 0) {
              if (m.time >= release) {
                m.release()
                release = -1
              }
            } else if (depth < (finish === 'tap' ? 15 : 18) && Math.abs(p.pos.z) < 12 && m.held > 0.18) {
              m.press('shot', input, finish === 'tap' ? 'normal' : finish)
              if (finish === 'driven') m.placeShot((p.pos.z > 0 ? -1 : 1) * 2.82, 0.5)
              release = m.time + (finish === 'tap' ? 0.06 : chargeSeconds * 0.72)
            } else {
              let best = -Infinity, to = -1, room = Infinity
              for (const q of m.players) {
                if (q.sentOff) continue
                if (q.team === 1) {
                  room = Math.min(room, q.pos.distanceTo(p.pos))
                  continue
                }
                if (q.role < 5 || q.pos.x < p.pos.x + 4 || Math.abs(q.pos.z) > 25 ||
                    q.pos.distanceTo(p.pos) > 30 || m.wouldBeOffside(q.i)) continue
                const { laneBlock, receiverPressure } = laneDanger(p.pos, q.pos, 0, m.players)
                if (laneBlock >= 2.5 || receiverPressure >= 4) continue
                const score = q.pos.x - 0.45 * Math.abs(q.pos.z) - 2 * receiverPressure - 1.8 * laneBlock
                if (score > best) { best = score; to = q.i }
              }
              if (to >= 0) {
                offered = true
                const mate = m.players[to]
                if (m.held > 0.32 && (room < 3.2 || mate.pos.x > p.pos.x + 11 || m.held > 1.4)) {
                  const dir = mate.pos.clone().sub(p.pos).normalize()
                  const action = mate.vel.x > 2.5 && mate.pos.x < 82 ? 'through' : 'pass'
                  m.press(action, { ...neutral, x: dir.x, z: dir.z }, 'normal', 0.72)
                  result.requested++
                  if (m.target === to) result.selected++
                }
              }
            }
          }
          m.tick(1 / 60, input)
        }
        const stats = m.stats[0]
        if (stats.completed) result.openings++
        if (offered) result.offers++
        if (box) result.box++
        result.completed += Math.max(0, stats.completed - 1)
        result.shots += stats.shots
        result.goals += stats.goals
        if (m.lastShot.end === 'save') result.saves++
        assert.equal(stats.goals, m.scoreLog.length)
        assert.ok(stats.completed <= stats.passes)
        assert.ok(Number.isFinite(m.ball.p.lengthSq()))
      }
      table.push(result)
    }
  }
  console.table(table)
  assert.ok(table.every(row => row.openings && row.shots && row.selected))
  assert.ok(table.some(row => row.finish === 'tap' && row.goals))
  assert.ok(table.some(row => row.finish === 'driven' && row.goals))
}
console.log(cases, 'scoring checks passed')

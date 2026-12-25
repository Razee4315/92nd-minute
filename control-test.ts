import assert from 'node:assert/strict'
import { Match, neutral, type Input } from './src/match'
import { R } from './src/play'

const H = 1 / 60
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

/** Everybody parked out of the way except the players a scene puts back. */
function scene(difficulty = 1) {
  const m = new Match(4, difficulty)
  m.phase = 'play'
  m.time = 2
  m.switchTime = 99
  for (const p of m.players) {
    p.pos.set(p.team ? 100 : 6, 0, p.i * 2.6 - 28)
    if (p.role) p.stun = 1e9
  }
  return m
}
function put(m: Match, i: number, x: number, z = 0) {
  const p = m.players[i]
  p.pos.set(x, 0, z)
  p.vel.setScalar(0)
  p.stun = 0
  return p
}
function give(m: Match, i: number) {
  const p = m.players[i]
  m.owner = m.lastTouch = i
  m.possession = p.team
  p.face.set(m.dir(p.team), 0, 0)
  m.ball.p.set(p.pos.x + m.dir(p.team) * 0.5, R, p.pos.z)
  if (!p.team) m.control = i
}
const run = (m: Match, seconds: number, input: Input = neutral, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / H); i++) {
    m.tick(H, input)
    each?.()
  }
}

// Sprinting with nobody near never costs the ball, however wildly the stick is thrown about.
for (const surface of ['grass', 'soil'] as const) {
  let seed = 11, far = 0
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let game = 0; game < 12; game++) {
    const m = scene()
    m.surface = surface
    const p = put(m, 9, 52)
    give(m, 9)
    for (let turn = 0; turn < 30; turn++) {
      const home = Math.hypot(p.pos.x - 52, p.pos.z) > 15
      const angle = home ? Math.atan2(-p.pos.z, 52 - p.pos.x) : random() * Math.PI * 2
      run(m, 0.15 + 0.4 * random(), { ...neutral, x: Math.cos(angle), z: Math.sin(angle), sprint: true }, () => {
        assert.equal(m.owner, 9, 'the ball stays with a runner nobody is challenging')
        far = Math.max(far, gap(m.ball.p, p.pos))
      })
    }
  }
  assert.ok(far < 1.9, `the ball stays close enough to play on ${surface}: ${far.toFixed(2)} m`)
}

// A pass is met without help. Fresh stick movement takes over; the passer's own stick does not.
{
  const pass = (after: Input) => {
    const m = scene()
    put(m, 6, 36)
    const r = put(m, 9, 58)
    give(m, 6)
    const held = { ...neutral, x: 1 }
    m.press('pass', held)
    while (m.owner >= 0) m.tick(H, held)
    assert.equal(m.control, 9)
    const from = r.pos.clone()
    run(m, 0.5, after)
    return { m, moved: r.pos.clone().sub(from) }
  }
  const left = pass(neutral)
  run(left.m, 2)
  assert.equal(left.m.owner, 9, 'hands off, the receiver meets the ball')
  const carried = pass({ ...neutral, x: 1 })
  assert.ok(carried.moved.x < 0.8, 'the stick that aimed the pass does not send the receiver away from it')
  const turned = pass({ ...neutral, z: 1 })
  assert.ok(turned.moved.z > 1, `a new direction is obeyed at once: ${turned.moved.z.toFixed(2)} m`)
}

// Holding Tackle runs to the carrier and stays there. On Pro it never dives in, and a tap wins the ball.
{
  const m = scene(2)
  const me = put(m, 5, 40, 14)
  const carrier = put(m, 20, 62)
  carrier.stun = 1e9
  give(m, 20)
  m.control = 5
  const chase = { ...neutral, chase: true }
  m.press('shot')
  run(m, 4, chase)
  assert.equal(m.owner, 20, 'holding contains without lunging')
  assert.ok(gap(me.pos, carrier.pos) < 2, `and arrives: ${gap(me.pos, carrier.pos).toFixed(2)} m`)
  assert.ok((carrier.pos.x - me.pos.x) * m.dir(0) > 0.4, 'on the goal side')
  m.press('shot')
  run(m, 0.6)
  assert.equal(m.lastTouch, 5, 'the tap makes the tackle')
}

// Below Pro, containing long enough wins an open ball without a tap: sooner on Rookie than on Regular.
{
  const time = (difficulty: number) => {
    const m = scene(difficulty)
    put(m, 5, 59.5)
    put(m, 20, 62).stun = 1e9
    give(m, 20)
    m.control = 5
    let t = 0
    while (m.lastTouch !== 5 && t < 4) {
      m.tick(H, { ...neutral, chase: true })
      t += H
    }
    return t
  }
  const rookie = time(0), regular = time(1), pro = time(2)
  assert.ok(rookie < regular && regular < 2.5 && pro >= 4, `help fades with difficulty: ${[rookie, regular, pro].map((t) => t.toFixed(1))}`)
}

// Pressed while their pass is still on its way to the man you are marking: it is a tackle, not a shot into the air.
{
  const m = scene()
  const me = put(m, 5, 61.6, 1), man = put(m, 20, 62)
  me.face.set(0, 0, -1)
  man.face.set(-1, 0, 0)
  m.control = 5
  m.owner = -1
  m.target = 20
  m.possession = 1
  m.lastTouch = 16
  Object.assign(m, { kickerTeam: 1, flight: 0.3, intendedPass: true })
  m.ball.p.set(52, R, 0)
  m.ball.v.set(12, 0, 0)
  let took = -1, won = -1, pressed = false
  run(m, 2, neutral, () => {
    if (!pressed) me.pos.set(61.6, 0, 1)
    if (!pressed && m.ball.p.x > 56) {
      pressed = true
      m.press('shot')
      assert.ok(m.charge >= 0, 'the ball might still come to you, so it begins as a shot')
    }
    if (took < 0 && m.owner === 20) took = m.time
    if (won < 0 && (me.lunge > 0 || m.lastTouch === 5)) won = m.time
  })
  assert.ok(took > 0, 'their man gets it')
  assert.ok(won > 0 && won - took < 0.6, 'and your tackle comes at once')
}

// From two or three strides a tap closes the distance and tackles.
{
  let won = 0
  for (const x of [58.6, 58, 57.4]) {
    const m = scene()
    put(m, 5, x)
    put(m, 20, 62).stun = 1e9
    give(m, 20)
    m.control = 5
    m.press('shot')
    run(m, 1.2)
    won += Number(m.lastTouch === 5)
  }
  assert.equal(won, 3, 'a tap carries the tackler to the ball')
}

// After a catch the keeper is yours: walk, stay in the area, and choose the delivery.
{
  const caught = () => {
    const m = new Match()
    m.phase = 'play'
    m.owner = -1
    m.possession = 1
    m.lastTouch = 17
    m.players[0].pos.set(2.5, 0, 0)
    m.ball.p.set(5, 1, 0)
    m.ball.v.set(-10, 0.8, 0)
    while (m.owner !== 0) m.tick(H)
    run(m, 0.9)
    assert.equal(m.keeperAI, false)
    assert.equal(m.control, 0)
    return m
  }
  const walk = caught()
  const x = walk.players[0].pos.x
  run(walk, 1, { ...neutral, x: 1 })
  assert.ok(walk.players[0].pos.x > x + 2, 'the stick walks the keeper out')
  run(walk, 4, { ...neutral, x: 1, sprint: true })
  assert.ok(walk.players[0].pos.x < 16.5 && walk.players[0].holding, 'never out of the area with the ball in hand')
  run(walk, 5)
  assert.equal(walk.players[0].holding, false, 'an idle keeper clears it in the end')

  const deliver = (action: 'pass' | 'through' | 'lob' | 'shot') => {
    const m = caught()
    m.press(action, { ...neutral, x: 1 })
    let peak = 0
    run(m, 0.75)
    assert.equal(m.lastTouch, 0)
    const pace = Math.hypot(m.ball.v.x, m.ball.v.z)
    run(m, 0.8, neutral, () => { if (m.owner < 0) peak = Math.max(peak, m.ball.p.y) })
    return { peak, pace }
  }
  const roll = deliver('through'), thrown = deliver('pass'), kick = deliver('lob'), long = deliver('shot')
  assert.ok(roll.peak < 0.8, `a roll stays on the floor: ${roll.peak.toFixed(2)} m`)
  assert.ok(thrown.peak > 1.2, `a throw does not: ${thrown.peak.toFixed(2)} m`)
  assert.ok(kick.peak > 2 && long.peak > 2, 'kicks go up')
}

// While the keeper has it, the side moves toward the other goal and stays onside.
{
  const m = new Match()
  m.phase = 'play'
  for (const p of m.players) if (p.role) p.pos.set(p.team ? 40 + p.role * 3 : 12 + p.role * 2, 0, p.role * 5 - 27)
  m.players[0].pos.set(4, 0, 0)
  m.players[0].holding = true
  m.owner = m.lastTouch = m.control = 0
  m.possession = 0
  ;(m as unknown as { manualKeeper: number }).manualKeeper = 0
  const line = () => m.players.filter((p) => !p.team && p.role > 4).reduce((sum, p) => sum + p.pos.x, 0) / 6
  const before = line()
  run(m, 3.5)
  assert.ok(line() > before + 9, `midfield and attack go forward: ${(line() - before).toFixed(1)} m`)
}

// Holding the keeper button brings them out to a runner. Letting go sends them home.
{
  const out = (rush: boolean) => {
    const m = scene()
    m.players[0].pos.set(2, 0, 0)
    put(m, 20, 24, 2).stun = 1e9
    give(m, 20)
    m.control = 5
    run(m, 1.4, { ...neutral, rush })
    return m
  }
  const rushed = out(true)
  assert.ok(rushed.players[0].pos.x > out(false).players[0].pos.x + 4, 'the keeper comes when called')
  assert.ok(rushed.players[0].pos.x < 16.5, 'but not outside the area for a player')
  run(rushed, 2.5)
  assert.ok(rushed.players[0].pos.x < 6, 'and goes back')
}
// At every dead ball the players look at the ball, not up the pitch.
for (const team of [0, 1])
  for (const [kind, x, z] of [['Free kick', 40, 12], ['Free kick', 84, -6], ['Corner', 105, 34], ['Throw-in', 60, 34], ['Goal kick', 5.5, 5], ['Penalty', 94, 0], ['Kick-off', 52.5, 0]] as const) {
    const m = new Match()
    ;(m as unknown as { begin(kind: string, team: number, x: number, z: number, reason?: string): void }).begin(kind, team, x, z, 'Foul')
    for (const p of m.players) {
      if (p === m.holder || gap(p.pos, m.ball.p) < 1) continue
      const away = gap(m.ball.p, p.pos)
      const facing = ((m.ball.p.x - p.pos.x) * p.face.x + (m.ball.p.z - p.pos.z) * p.face.z) / away
      assert.ok(facing > 0.9, `${kind}: player ${p.i} faces the ball, got ${facing.toFixed(2)}`)
    }
  }
console.log('Unopposed dribbling, receiving, chasing, keeper delivery and keeper rush passed')

import assert from 'node:assert/strict'
import { Match, neutral, type Input } from './src/match'
import { stepPicture } from './src/matchStep'
import { R } from './src/play'
import { feel, type Surface } from './src/weather'

// Exercise the actual match tick and the display-rate adapter used by the
// touch controls. Start well inside the field with a clear lane to run in.
function lane(direction = 0, role = 9, cycle = 0, energy = 1) {
  const m = new Match(4, 2)
  m.phase = 'play'
  m.scenes = true
  m.owner = m.control = m.lastTouch = role
  m.time = 2
  m.held = .5
  for (const q of m.players) {
    q.pos.set(q.team ? 98 : 5, 0, q.i * 2.9 - 31)
    q.stun = 99
    q.vel.setScalar(0)
  }
  const p = m.active
  p.stun = 0
  p.pos.set(52.5, 0, 0)
  p.face.set(Math.cos(direction), 0, Math.sin(direction))
  p.cycle = cycle
  p.energy = energy
  p.wantX = p.wantZ = p.ax = p.az = p.turn = 0
  m.ball.p.copy(p.pos).addScaledVector(p.face, .49).setY(R)
  m.ball.v.setScalar(0)
  return m
}

const go = (angle: number, sprint = true): Input => ({
  ...neutral, x: Math.cos(angle), z: Math.sin(angle), sprint, analog: true,
})
const routes = {
  sprint: () => go(0),
  build: (t: number) => go(0, t > .84),
  rim: (t: number) => go(.12 * Math.sin(4 * t), t % .7 < .46),
  cut: (t: number) => go(t < 1.56 ? 0 : Math.PI / 2),
  reverse: (t: number) => go(t < 1.56 ? 0 : Math.PI),
  slalom: (t: number) => go(.68 * Math.sin(5 * t)),
  brake: (t: number) => t > 1.45 && t < 2.05 ? neutral : go(0),
}
const rates = [15, 24, 30, 45, 60, 90, 120]
const surfaces = Object.keys(feel) as Surface[]
let runs = 0, taps = 0, maxGap = 0, maxStraight = 0, maxReach = 0, maxBehind = 0, maxAge = 0, maxSpeed = 0
const errors: string[] = []

for (const [i, surface] of surfaces.entries()) {
  for (const [j, [route, stick]] of Object.entries(routes).entries()) {
    const hz = rates[(i + 3 * j) % rates.length]
    const angle = (i * 7 + j) * Math.PI / 8
    const c = Math.cos(angle), s = Math.sin(angle)
    const m = lane(angle, [1, 4, 6, 8, 9, 10][i], (i * .17 + j * .23) % 1, i === 5 ? .64 : 1)
    const p = m.active
    const tag = route + ' on ' + surface + ' at ' + hz + ' Hz'
    m.surface = surface
    let owed = 0, peak = 0, gap = 0, reach = 0, missed = 0, idle = 0, maxHop = 0
    let touches = 0, first = Infinity, last = 0, longest = 0, top = 0
    let prior = m.touchAt, before = m.time, bx = m.ball.p.x, bz = m.ball.p.z, distance = .49
    for (let frame = 0; frame < hz * 3.55; frame++) {
      const k = stick(frame / hz)
      const keys = { ...k, x: k.x * c - k.z * s, z: k.x * s + k.z * c }
      m.tickSounds.length = 0
      owed = stepPicture(m, owed, 1 / hz, keys, () => {
        assert.equal(m.owner, p.i, tag + ' unforced loss')
        assert.equal(m.control, p.i, tag + ' unforced switch')
        if (m.touchAt !== prior) {
          reach = Math.max(reach, distance)
          touches++
          prior = m.touchAt
        }
        const dt = m.time - before, b = m.ball.p
        top = Math.max(top, Math.hypot(b.x - bx, b.z - bz) / dt)
        distance = Math.hypot(b.x - p.pos.x, b.z - p.pos.z)
        assert.ok(Number.isFinite(distance) && distance >= .299 && b.y >= R, tag + ' invalid ball position')
        gap = Math.max(gap, distance)
        peak = Math.max(peak, p.vel.length())
        const ahead = (b.x - p.pos.x) * keys.x + (b.z - p.pos.z) * keys.z
        if (keys.sprint && p.vel.length() > 6.1) {
          first = Math.min(first, distance)
          last = Math.max(last, distance)
          longest = Math.max(longest, m.time - m.touchAt)
        }
        missed = ahead < -.1 ? missed + dt : 0
        idle = Math.max(idle, missed)
        maxHop = Math.max(maxHop, Math.abs(b.y - R))
        bx = b.x
        bz = b.z
        before = m.time
      })
    }
    const straight = route === 'sprint' || route === 'build'
    if (straight) maxStraight = Math.max(maxStraight, gap)
    const good = touches >= 5 && peak > 5.7 && reach < .89 && idle < .45 && longest < .68 &&
      gap < (straight ? 1.04 : 1.42) && top < 16 && maxHop < .10 &&
      (route !== 'sprint' || last - first > .09) // rolling ball, not glued to the player
    if (!good) errors.push(tag + ' ' + JSON.stringify({ touches, peak, reach, idle, longest, gap, first, last, top, maxHop }))
    taps += touches
    maxBehind = Math.max(maxBehind, idle)
    maxGap = Math.max(maxGap, gap)
    maxReach = Math.max(maxReach, reach)
    maxAge = Math.max(maxAge, longest)
    maxSpeed = Math.max(maxSpeed, peak)
    runs++
  }
}
console.log('Sprints', { runs, taps, maxGap, maxStraight, maxReach, maxBehind, maxAge, maxSpeed })
assert.deepEqual(errors, [])

// Place an alert CPU defender in the lane. It still has to decide to
// challenge and actually reach the ball while the sprint input stays down.
const sprint = go(0)
let won = 0
for (const id of [12, 13, 14, 15, 16]) {
  const m = lane()
  m.surface = surfaces[id % surfaces.length]
  for (let i = 0; i < 76; i++) m.tick(1 / 60, sprint)
  const p = m.active, d = m.players[id]
  d.stun = 0
  d.pos.copy(m.ball.p).setY(0).addScaledVector(p.face, 4)
  d.face.copy(p.face).negate()
  d.vel.copy(d.face).multiplyScalar(2)
  let committed = false
  for (let i = 0; i < 50 && m.owner === p.i; i++) {
    m.tick(1 / 60, sprint)
    committed ||= d.tackle > 0
  }
  if (committed && m.owner === d.i && p.stun > 0) won++
}
assert.ok(won > 0, 'Sprint blocked a clean tackle')
console.log(won, 'of 5 direct challenges won by a defender')

// A dribble is over once the boot releases the ball. A pass must still
// transfer control and the new carrier must be able to sprint on receipt.
for (const action of ['shot', 'pass'] as const) for (const hz of [48, 60, 90]) {
  const m = lane()
  const p = m.active
  for (let i = 0; i < hz * 1.33; i++) m.tick(1 / hz, sprint)
  const mate = m.players[8]
  if (action === 'pass') {
    mate.pos.copy(p.pos).addScaledVector(p.face, 12)
    mate.stun = 0
    mate.face.copy(p.face).negate()
  }
  m.press(action, sprint)
  if (action === 'shot') {
    for (let i = 0; i < hz * .24; i++) m.tick(1 / hz, sprint)
    m.release()
  }
  for (let i = 0; i < hz * .5 && m.owner === p.i; i++) m.tick(1 / hz, sprint)
  assert.equal(m.owner, -1)
  assert.equal(m.lastTouch, p.i)
  assert.equal(m.shot, action === 'shot')
  assert.ok(m.ball.v.x > 6 && m.strikeAt > 0)
  if (action === 'shot') {
    assert.equal(m.stats[0].shots, 1)
    continue
  }
  assert.equal(m.control, mate.i)
  for (let i = 0; i < hz * 2 && m.owner < 0; i++) m.tick(1 / hz, sprint)
  assert.equal(m.owner, mate.i)
  assert.equal(m.stats[0].completed, 1)
  for (let i = 0; i < hz * 1.8; i++) {
    m.tick(1 / hz, sprint)
    assert.equal(m.owner, mate.i, 'Lost an unchallenged first touch while sprinting')
  }
  assert.ok(mate.vel.x > 5.5 && m.ball.p.x > mate.pos.x)
}
console.log('Sprint shots and sprint pass handovers at 48, 60 and 90 Hz')

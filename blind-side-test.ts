import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match, neutral } from './src/match'
import { playerHeight } from './src/play'

// A runner looking back upfield can catch a slower ball with his back.
// Exercise the full movement, airborne ball and possession update together.
const rates = [40, 60, 90, 120]
function approach(hz: number, index: number, yaw: number, heading: number, height: number) {
  const m = new Match(4, 1, '4-3-3', false, false, 4)
  m.phase = 'play'
  m.players.forEach((p, i) => p.pos.set(4 + (i % 11) * 2, 0, p.team ? -30 : 30))
  const p = m.players[index]
  m.owner = -1
  m.lastTouch = 5
  m['kickerTeam'] = m.possession = 0
  m['flight'] = .3
  m['intendedPass'] = true
  m.control = m.target = p.i
  const h = 1 / hz
  const direction = new V(Math.sin(heading), 0, Math.cos(heading))
  const normal = new V(Math.sin(heading + yaw), 0, Math.cos(heading + yaw))
  p.pos.set(53, 0, 0)
  p.vel.copy(direction).multiplyScalar(5.74)
  p.face.copy(direction).negate()
  const radius = .255 * playerHeight(p.number) / 1.821
  // Arrange impact partway through a step. A world-space interpolation
  // against the end-of-step player would put the ball inside the shirt.
  const closing = (5.74 - 4.231) * Math.cos(yaw)
  m.ball.p.copy(p.pos).addScaledVector(normal, radius + closing * h * .4).setY(height)
  m.ball.v.copy(direction).multiplyScalar(4.231).setY(-.1)
  const sprint = { ...neutral, x: direction.x, z: direction.z, sprint: true }
  const offset = () => m.ball.p.clone().sub(p.pos).setY(0)
  const tick = (input = neutral) => {
    m.tickSounds.length = 0
    m.tick(h, input)
  }
  return { m, p, radius, sprint, offset, tick }
}

let count = 0, slowest = Infinity, fastest = 0, worst = 0
for (const hz of rates) for (const yaw of [0, .25, -.25, .52, -.52, .75, -.75]) {
  for (const index of [7, 9]) for (const height of [.98, 1.38]) for (const heading of [0, 2.1]) {
    const { m, p, radius, sprint, offset, tick } = approach(hz, index, yaw, heading, height)
    const label = `${hz} Hz, yaw ${yaw}, heading ${heading}, #${p.number}, height ${height}`
    const incoming = m.ball.v.clone()
    tick(sprint)
    assert.equal(m.owner, -1, `Unexpected control on the blind side, ${label}`)
    assert.equal(m.lastTouch, p.i, `Missed the first crossing, ${label}`)
    assert.equal(p.blockAt, m.time, label)
    assert.ok(m.tickSounds.includes('touch'), label)
    const normal = offset()
    const error = Math.abs(normal.length() - radius)
    normal.normalize()
    assert.ok(normal.dot(p.face) < 0, `Not behind the runner, ${label}`)
    assert.ok(error < .001, `Impact off the body by ${error} m, ${label}`)
    const before = incoming.sub(p.vel).dot(normal)
    const after = m.ball.v.clone().sub(p.vel).dot(normal)
    assert.ok(before < 0 && after > 0 && after < -before,
      `Expected a damped outward rebound, got ${before} to ${after} m/s, ${label}`)
    for (let i = 0; i < Math.ceil(hz * .05); i++) {
      tick()
      assert.equal(m.owner, -1, label)
      assert.ok(!m.tickSounds.includes('touch'), `Repeated deflection, ${label}`)
      assert.ok(offset().length() > radius, `Runner passed through the rebound, ${label}`)
    }
    worst = Math.max(worst, error)
    slowest = Math.min(slowest, after)
    fastest = Math.max(fastest, after)
    count++
  }
}

// Longer lead-in from the recorded #21 incident. The ball was only 32 mm
// from the player's axis at 42.875 s and then went through his pelvis.
let closest = Infinity
for (const hz of rates) {
  const { m, p, radius, sprint, offset, tick } = approach(hz, 7, 0, 0, 1.372)
  m.ball.p.set(p.pos.x - .058, 1.372, p.pos.z + .365)
  m.ball.v.set(0, .616, 4.251)
  let contacts = 0
  for (let i = 0; i < Math.ceil(hz * .25); i++) {
    tick(contacts ? neutral : sprint)
    if (m.tickSounds.includes('touch')) contacts++
    assert.equal(m.owner, -1)
    const distance = offset().length()
    assert.ok(distance >= radius - .001, `#21 crossed the ball at ${hz} Hz after ${m.time} s`)
    closest = Math.min(closest, distance)
  }
  assert.equal(contacts, 1, `Expected one deflection at ${hz} Hz`)
  assert.equal(m.lastTouch, p.i)
}

// A nearby ball already moving away must be left alone.
for (const hz of rates) {
  const { m, radius, offset, tick, sprint } = approach(hz, 7, 0, 0, 1.2)
  m.ball.v.z = 7
  tick(sprint)
  assert.ok(offset().length() > radius)
  assert.equal(m.lastTouch, 5)
  assert.equal(m.owner, -1)
  assert.ok(!m.tickSounds.includes('touch'))
}
console.log(`${count} blind-side deflections, max radius error ${(1000 * worst).toFixed(3)} mm, ` +
  `outward speed ${slowest.toFixed(3)}–${fastest.toFixed(3)} m/s. ` +
  `#21 stayed at least ${(1000 * closest).toFixed(1)} mm from the ball centre across ${rates.length} rates.`)

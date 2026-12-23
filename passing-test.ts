import assert from 'node:assert/strict'
import { Match, neutral } from './src/match'
import { R } from './src/play'
import { stepBallPhysics } from './src/matchPhysics'
import { restartVelocity } from './src/restartStrike'

function setup(difficulty = 1) {
  const m = new Match(4, difficulty)
  m.phase = 'play'
  m.time = 2
  m.owner = m.control = 9
  for (const p of m.players) p.pos.set(12, 0, p.i - 10)
  m.holder.pos.set(40, 0, 0)
  m.holder.face.set(1, 0, 0)
  m.players[6].pos.set(55, 0, 0)
  m.ball.p.set(40.5, R, 0)
  return m
}

function delivery(power: number, z = 0, run = 0, pressure = false, difficulty = 1) {
  const m = setup(difficulty)
  m.holder.vel.z = run
  if (pressure) m.players[12].pos.set(40, 0, -1)
  m.press('pass', { ...neutral, x: 1, z }, 'normal', power)
  return m.pending!.velocity
}

const clean = delivery(0.65)
assert.ok(Math.abs(clean.z) < 0.001)
for (const z of [-0.27, -0.08, 0.12, 0.33]) {
  const m = setup()
  m.press('pass', { ...neutral, x: 1, z, freePass: true })
  const v = m.pending!.velocity
  assert.ok(Math.abs(v.z / v.x - z) < 1e-6, 'Manual passes must not bend toward a receiver')
}
assert.ok(delivery(1).x > delivery(0.25).x + 4)
assert.ok(delivery(0.65, 1).z > 4, 'Wide aim should play into space')
// Unassisted on Pro, a pass carries the passer's sideways run.
assert.ok(delivery(0.65, 0, 8, false, 2).z > 0.5)
assert.ok(delivery(0.65, 0, -8, false, 2).z < -0.5)
// Aimed 25 degrees off a teammate, it is pulled to that teammate on Rookie, partly on Regular, barely on Pro.
{
  const off = [0, 1, 2].map((difficulty) => {
    const v = delivery(0.65, Math.tan(0.44), 0, false, difficulty)
    return Math.abs(Math.atan2(v.z, v.x))
  })
  assert.ok(off[0] < 0.05 && off[0] < off[1] && off[1] < off[2], `pass help fades with difficulty: ${off.map((a) => a.toFixed(2))}`)
}
assert.ok(delivery(0.65, 0, 0, true).x < clean.x)
for (const power of [0.25, 1]) {
  const m = setup()
  m.players[7].pos.set(46, 0, 1)
  m.players[6].pos.set(65, 0, 0)
  m.players[12].pos.x = m.players[13].pos.x = 85
  m.press('pass', { ...neutral, x: 1 }, 'normal', power)
  assert.equal(m.target, power === 1 ? 6 : 7)
}

function throwRange(power: number, side: number) {
  const m = setup()
  m.owner = -1
  m.lastTouch = 12
  m.ball.p.set(57, R, side * 34.14)
  m.tick(1 / 90)
  assert.equal(m.restart, 'Throw-in')
  for (const p of m.players) {
    if (p !== m.holder && !p.team) p.pos.set(57, 0, side * 14)
  }
  m.press('pass', { ...neutral, z: -side }, 'normal', power)
  assert.ok(m.pending!.velocity.z * side < 0)
  return Math.abs(m.aerialSpot!.z - m.holder.pos.z)
}
for (const side of [-1, 1]) assert.ok(throwRange(1, side) > throwRange(0.25, side) + 5)

// A player can poke an exposed sprint touch from the front, but cannot
// tackle through the carrier to win a shielded ball.
for (const behind of [false, true]) {
  const m = setup()
  m.owner = 17
  m.possession = 1
  m.holder.pos.set(42, 0, 0)
  m.holder.face.set(-1, 0, 0)
  m.active.pos.x = behind ? 42.45 : 40
  m.ball.p.set(behind ? 41.45 : 41.26, R, 0)
  m.press('shot', { ...neutral, x: behind ? -1 : 1 })
  // Beyond arm's length the tackler steps in first, and has to arrive within the lunge.
  for (let i = 0; i < 18; i++) m.tick(1 / 90)
  assert.equal(m.owner, behind ? 17 : 9)
}

// Being the nominated receiver alone cannot claim a ball a metre off the boot.
{
  const m = setup()
  m.press('pass', { ...neutral, x: 1 })
  for (let i = 0; i < 16; i++) m.tick(1 / 90)
  assert.equal(m.target, 6)
  m.players[6].pos.copy(m.ball.p).setY(0).z += 1.27
  m.tick(1 / 90)
  assert.equal(m.owner, -1)
}

console.log('Pass direction, power, pressure, momentum, throw range and contested touches passed')

function loft(kind: 'Corner' | 'Goal kick' | 'play', power: number, x: number, z: number) {
  const m = kind === 'play' ? setup() : new Match()
  if (kind !== 'play') {
    m.phase = 'play'
    m.owner = -1
    m.lastTouch = 12
    m.ball.p.set(kind === 'Corner' ? 105.2 : -0.2, R, 15)
    m.tick(1 / 90)
    assert.equal(m.restart, kind)
  }
  m.press('lob', { ...neutral, x, z }, 'normal', power)
  return m
}

for (const kind of ['Corner', 'Goal kick', 'play'] as const) {
  const [x, z] = kind === 'Corner' ? [-0.35, -1] : [1, 0]
  const short = loft(kind, 0.25, x, z)
  const long = loft(kind, 1, x, z)
  const distance = (m: Match) => m.aerialSpot!.distanceTo(m.holder.pos)
  assert.ok(distance(long) > distance(short) + 7, kind)
  const aim = loft(kind, 1, x, kind === 'Corner' ? -0.2 : 1)
  assert.ok(aim.aerialSpot!.distanceTo(long.aerialSpot!) > 6, kind)
}
const defaultCorner = loft('Corner', 0.65, 0, 0)
assert.ok(defaultCorner.aerialSpot!.x > 85 && Math.abs(defaultCorner.aerialSpot!.z) < 12)

const wide = loft('play', 0.65, 0, 1)
assert.equal(wide.target, -1)
for (let i = 0; i < 24; i++) wide.tick(1 / 90)
wide.ball.p.set(44, R, 7)
wide.ball.v.set(0, 0, 3)
wide.players[8].pos.set(44, 0, 7.4)
wide.tick(1 / 90)
assert.equal(wide.owner, 8)
console.log('Lob weight, restart aim, default corner and loose-ball recovery passed')

for (const kind of ['Corner', 'Goal kick'] as const) {
  const m = loft(kind, 0.65, 0, 0)
  const atRest = m.ball.p.clone()
  const from = m.holder.pos.clone()
  for (let i = 0; i < 20; i++) {
    m.tick(1 / 90)
    assert.ok(m.ball.p.distanceTo(atRest) < 1e-6, 'Ball moved before contact')
  }
  assert.ok(from.distanceTo(m.holder.pos) > 0.25, 'Taker must step into the delivery')
  for (let i = 0; i < 25; i++) m.tick(1 / 90)
  assert.ok(m.ball.v.length() > 5)
}

function surfaceBall(surface: Match['surface'], vertical: number) {
  const ball = setup().ball
  ball.v.set(8, vertical, 0)
  const spin = { side: 0, top: 0, rate: 0 }
  for (let i = 0; i < 24; i++) stepBallPhysics(ball, spin, 1 / 90, false, surface)
  return ball.p
}
// Dust holds a rolling ball up; a dropped one kicks off the packed earth.
assert.ok(surfaceBall('soil', 0).x < surfaceBall('grass', 0).x)
assert.ok(surfaceBall('soil', -6).y > surfaceBall('grass', -6).y)

const manual = { x: 0.6, z: -0.8, speed: 72, elevation: 30 }
const launch = restartVelocity(manual)
assert.ok(Math.abs(launch.x - 6 * Math.sqrt(3)) < 1e-10)
assert.ok(Math.abs(launch.y - 10) < 1e-10)
assert.ok(Math.abs(launch.z + 8 * Math.sqrt(3)) < 1e-10)
for (const [kind, action, x, z] of [
  ['Corner', 'lob', 105, 34],
  ['Goal kick', 'pass', 5.5, 9],
  ['Free kick', 'shot', 83, 0],
  ['Free kick', 'through', 60, 0],
  ['Penalty', 'shot', 94, 0],
  ['Throw-in', 'pass', 52, 34],
] as const) {
  const m = setup()
  m.manualAim = manual
  m['begin'](kind, 0, x, z)
  assert.equal(m.manualAim, null)
  const aim = { ...manual, x: kind === 'Corner' ? -0.6 : 0.6 }
  m.manualAim = aim
  m.timer = 10
  m.tick(1 / 90)
  assert.equal(m.phase, 'restart')
  m.press(action, { ...neutral, z: 1 }, 'finesse', 0.1)
  if (action === 'shot') m.release()
  const k = m.pending!
  assert.ok(k.velocity.distanceTo(restartVelocity(aim)) < 1e-10, kind)
  assert.equal(k.curve, 0)
  assert.equal(m.manualAim, null)
  assert.ok(Math.abs(m.holder.face.x - aim.x) < 1e-10)
  assert.ok(Math.abs(m.holder.face.z - aim.z) < 1e-10)
  assert.equal(k.throwIn, kind === 'Throw-in')
  if (k.throwIn) assert.ok(k.spot.y > 1.5)
  if (k.approach) {
    m.tick(1 / 90)
    assert.ok(m.ball.p.distanceTo(k.spot) < 1e-8)
  }
}
const cpuRestart = setup()
cpuRestart['begin']('Penalty', 1, 11, 0)
cpuRestart.manualAim = manual
cpuRestart.timer = 10
cpuRestart.tick(1 / 90)
assert.ok(cpuRestart.pending!.velocity.x < 0)
console.log('Manual restart velocity, facing, timeout and CPU isolation passed')

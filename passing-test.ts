import assert from 'node:assert/strict'
import { Match, neutral } from './src/match'
import { R } from './src/play'

function setup() {
  const m = new Match()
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

function delivery(power: number, z = 0, run = 0, pressure = false) {
  const m = setup()
  m.holder.vel.z = run
  if (pressure) m.players[12].pos.set(40, 0, -1)
  m.press('pass', { ...neutral, x: 1, z }, 'normal', power)
  return m.pending!.velocity
}

const clean = delivery(0.65)
assert.ok(Math.abs(clean.z) < 0.001)
assert.ok(delivery(1).x > delivery(0.25).x + 4)
assert.ok(delivery(0.65, 1).z > 4, 'Wide aim should play into space')
assert.ok(delivery(0.65, 0, 8).z > 0.5)
assert.ok(delivery(0.65, 0, -8).z < -0.5)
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

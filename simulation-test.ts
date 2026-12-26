import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match, neutral } from './src/match'
import { foulCues } from './src/foulScene'
import { R, playerHeight, throwCenter } from './src/play'

function advance(m: Match, seconds: number, hz = 90) {
  for (let frame = 0; frame < Math.round(seconds * hz); frame++) m.tick(1 / hz)
}

function duel(rear: boolean, pace = 0, location = 37) {
  const m = new Match()
  m.phase = 'play'
  m.owner = 17
  m.possession = 1
  m.holder.pos.set(location, 0, 0)
  m.holder.face.set(-1, 0, 0)
  m.holder.stun = 0.23 // Isolate contact order from the CPU evasive run.
  m.ball.p.set(location - 0.53, R, 0)
  m.active.pos.set(location + (rear ? 2 : -2), 0, 0)
  m.active.face.set(rear ? -1 : 1, 0, 0)
  m.active.vel.copy(m.active.face).multiplyScalar(pace)
  return m
}

for (const hz of [30, 60, 90, 120]) {
  const clean = duel(false)
  const defender = clean.active
  clean.press('lob')
  assert.ok(clean.tickSounds.includes('slide'))
  assert.equal(clean.owner, 17)
  advance(clean, 0.18, hz)
  assert.equal(clean.lastTouch, defender.i)
  assert.ok(defender.slide > 0 && defender.pos.x > 35.5)
  assert.equal(clean.stats[0].fouls, 0)
  assert.equal(clean.owner, -1)

  const late = duel(true)
  const start = late.referee.pos.clone()
  late.press('lob')
  assert.equal(Boolean(late.incident), false)
  advance(late, 0.28, hz)
  assert.equal(late.incident?.card, 'yellow')
  assert.equal(late.restart, 'Free kick')
  assert.equal(late.live, false)
  assert.ok(late.holder.fall > 0 && late.holder.fall < 1)
  assert.ok(late.tickSounds.includes('impact'))
  const clock = late.clock
  advance(late, foulCues('yellow').card + 0.2, hz)
  assert.equal(late.clock, clock)
  assert.equal(late.tickSounds.filter((s) => s === 'card').length, 1)
  assert.ok(late.referee.pos.distanceTo(start) > 1)
  advance(late, foulCues('yellow').end - foulCues('yellow').card, hz)
  assert.equal(Boolean(late.incident), false)
  assert.equal(late.phase, 'restart')
  assert.equal(late.holder.team, 1)
  assert.equal(late.players[9].yellows, 1)
  assert.equal(late.players[17].fall, 0)
}

const miss = duel(true)
miss.press('lob', { ...neutral, z: 1 })
advance(miss, 0.65)
assert.equal(miss.stats[0].fouls, 0)
assert.equal(miss.players[9].slide, 0)

// A fifth dismissal ends the fixture even in the first half.
const depleted = duel(true, 8, 10)
for (const i of [1, 2, 3, 4]) depleted.players[i].sentOff = true
depleted.stats[0].reds = 4
depleted.press('lob')
advance(depleted, foulCues('red').end + 0.6)
assert.equal(depleted.forfeitedBy, 0)
assert.equal(depleted.phase, 'full')
assert.equal(depleted.incident, null)
assert.ok(depleted.tickSounds.includes('end'))
const ended = depleted.clock
advance(depleted, 1)
assert.equal(depleted.clock, ended)

for (const card of ['red', 'second'] as const) {
  const m = duel(true, card === 'red' ? 8 : 0, 10)
  const defender = m.active
  if (card === 'second') defender.yellows = 1
  m.substitute(9, 14)
  m.press('lob')
  advance(m, 0.4)
  assert.equal(m.incident?.card, card)
  assert.ok(defender.sentOff)
  assert.notEqual(m.control, defender.i)
  assert.equal(m.restart, 'Penalty')
  advance(m, foulCues(card).end)
  assert.equal(m.tickSounds.filter((s) => s === 'card').length, card === 'second' ? 2 : 1)
  assert.equal(m.ball.p.x, 11)
  assert.equal(m.ball.p.z, 0)
  assert.ok(m.bench.some((sub) => sub.number === 14))
  // The player gets time to pick a dive before the run-up.
  assert.ok(m.duel)
  advance(m, 3.9)
  assert.equal(m.stats[1].shots, 1)
  m.resetKick(0)
  assert.notEqual(m.owner, 9)
  m.substitute(9, 14)
  assert.equal(defender.number, 10)
  const before = defender.pos.clone()
  m.press('pass')
  advance(m, 0.6)
  assert.ok(before.equals(defender.pos))
}

const shield = duel(true)
shield.active.pos.x = 37.55
shield.press('shot')
assert.equal(shield.owner, 17)
const passive = duel(false)
passive.active.pos.x = 36.32
passive.held = 1
advance(passive, 0.1)
assert.equal(passive.owner, 17)

for (const y of [0.2, 1.82, 2.12]) {
  const m = new Match()
  m.phase = 'play'
  m.owner = -1
  m.possession = 1
  m.lastTouch = 17
  const keeper = m.players[0]
  keeper.pos.set(2, 0, 0)
  m.ball.p.set(2.6, y, 0)
  m.ball.v.set(-12, 0, 0)
  advance(m, 0.02)
  assert.equal(m.owner, 0)
  assert.equal(keeper.holding, true)
  assert.equal(m.control, 0, 'your keeper answers to you after a catch')
  assert.ok(Math.abs(keeper.height - y) < 0.05)
  advance(m, 1)
  assert.ok(Math.abs(m.ball.p.y - 1.14) < 0.05)
  m.press('pass')
  assert.equal(m.pending?.action, 'pass')
  advance(m, 0.6)
  assert.equal(keeper.holding, false)
  assert.equal(m.lastTouch, 0)
  assert.ok(m.ball.v.x > 0)
}

const back = new Match()
back.phase = 'play'
back.holder.pos.set(13, 0, 0)
back.ball.p.set(12.5, R, 0)
back.press('pass', { ...neutral, x: -1 })
assert.equal(back.target, 0)
advance(back, 1)
assert.equal(back.owner, 0)
assert.equal(back.control, 0)
assert.equal(back.holder.holding, false)
back.press('lob')
assert.equal(back.pending?.action, 'lob')

// Force a CPU chase from behind and let the human take the resulting restart.
for (const x of [65, 93]) {
  const m = new Match()
  m.phase = 'play'
  m.time = (12.5 * Math.PI - 12 * 3) / 2.3
  m.held = 1
  m.holder.pos.set(x, 0, 0)
  m.ball.p.set(x + 0.5, R, 0)
  const opponent = m.players[12]
  opponent.pos.set(x - 2.2, 0, 0)
  opponent.vel.set(5.5, 0, 0)
  opponent.face.set(1, 0, 0)
  advance(m, 0.4)
  assert.equal(m.incident?.offender, opponent.i)
  // Skipping the scene leaves the same restart, card and places as watching it.
  m.skipIncident()
  assert.equal(m.incident, null)
  assert.equal(m.phase, 'restart')
  assert.equal(m.restart, x > 90 ? 'Penalty' : 'Free kick')
  assert.equal(m.control, m.owner)
  if (x > 90) {
    m.press('shot', { ...neutral, z: -1 })
    advance(m, 0.5)
    m.release()
    advance(m, 0.5)
    assert.ok(m.shot && m.ball.v.z < 0 && m.ball.v.x > 0)
  } else {
    const spot = m.ball.p.clone()
    const start = m.holder.pos.distanceTo(spot)
    m.press('pass')
    advance(m, 0.15)
    assert.ok(m.holder.pos.distanceTo(spot) < start)
    assert.ok(m.ball.p.distanceTo(spot) < 0.001, 'ball stays on the mark during the run-up')
    advance(m, 0.3)
    assert.ok(m.ball.v.length() > 0)
  }
}

// Mirror the match without changing the human team index.
const away = new Match(2, 1, '4-4-2', false, true)
assert.equal(away.dir(0), -1)
assert.equal(away.holder.team, 1)
advance(away, 1.35)
assert.equal(away.lastTouch, 20)
away.phase = 'interval'
away.secondHalf()
assert.equal(away.dir(0), 1)
assert.equal(away.holder.team, 0)

const direct = duel(true, 0, 19.5)
direct.press('lob')
advance(direct, 0.4)
direct.skipIncident()
advance(direct, 0.05)
const wall = direct.players.filter((p) => p.wall)
assert.equal(wall.length, 4)
assert.ok(wall.every((p) => p.team === 0 && p.pos.distanceTo(direct.ball.p) >= 9.15))
advance(direct, 1.16)
assert.ok(direct.wallJump > direct.time, 'wall waits for the taker to finish approaching')
advance(direct, direct.wallJump - direct.time + 0.19)
assert.ok(wall.some((p) => p.pos.y > 0.18))
advance(direct, 0.65)
assert.ok(wall.every((p) => !p.wall && p.pos.y === 0))

// Exercise both an immediate shot and a shot across the body. Make the
// facing direction explicit so these do not depend on the kickoff routine.
for (const forward of [true, false]) {
  const block = new Match()
  block.phase = 'play'
  block.time = 1
  block.holder.pos.set(91, 0, 0)
  block.holder.face.set(forward ? 1 : -1, 0, 0)
  block.ball.p.set(91.5, R, 0)
  block.players[17].pos.set(91.91, 0, 0.12)
  block.players[17].stun = 0.12
  block.press('shot')
  block.charge = 0.35
  block.release()
  advance(block, 0.18)
  if (!forward) {
    assert.equal(block.owner, 9, 'turn around before striking')
    advance(block, .15)
  }
  assert.equal(block.lastTouch, 17)
  assert.equal(block.owner, -1)
  assert.ok(block.ball.v.x < 0)
}

// Kick-off after the usual striker is sent off must pass to another teammate, never self-pass.
const tenMan = new Match()
tenMan.players[9].sentOff = true
tenMan.resetKick(0)
assert.equal(tenMan.owner, 6)
assert.notEqual(tenMan.kickoffTarget(tenMan.holder), 6)
assert.ok(tenMan.kickoffTarget(tenMan.holder) >= 0)
tenMan.press('pass')
assert.notEqual(tenMan.target, tenMan.owner)
advance(tenMan, 0.25)
assert.ok(tenMan.ball.v.length() > 1)
for (const team of [0, 1]) for (const half of [1, 2]) for (const missing of [[9], [6], [9,6]]) {
  const m = new Match()
  m.half = half
  for (const role of missing) m.players[11 * team + role].sentOff = true
  m.resetKick(team)
  const mate = m.kickoffTarget(m.holder)
  const aim = m.players[mate].pos.clone().sub(m.ball.p).setY(0)
  assert.ok(mate !== m.owner && !m.players[mate].sentOff && aim.length() < 7)
  assert.ok(m.holder.face.dot(aim.normalize()) > .999)
  if (team === 0) {
    m.press('pass')
    assert.equal(m.target, mate)
    advance(m, .6)
    assert.equal(m.owner, mate)
  }
}

// Substituting the current throw-in taker immediately realigns the stationary ball to the sub's height.
const throwSub = new Match()
throwSub.phase = 'play'
throwSub.time = 1
throwSub.lastTouch = 11
throwSub.owner = -1
throwSub.ball.p.set(52, R, 34.4)
throwSub.ball.v.set(0, 0, 5)
throwSub.tick(1 / 60)
assert.equal(throwSub.restart, 'Throw-in')
const taker = throwSub.owner
const sub = throwSub.bench.find(
  (r) => Math.abs(playerHeight(r.number) - playerHeight(throwSub.players[taker].number)) > 0.02,
)!
assert.ok(sub)
const beforeY = throwSub.ball.p.y
throwSub.substitute(taker, sub.number)
const expected = throwCenter(
  new V(),
  throwSub.holder.pos,
  throwSub.holder.face,
  playerHeight(sub.number) / 1.821,
  -0.3,
)
assert.notEqual(throwSub.ball.p.y, beforeY)
assert.ok(throwSub.ball.p.distanceTo(expected) < 1e-6)

console.log('Slide contact, shielding, discipline, restarts, blocks and goalkeeper simulation passed')

import assert from 'node:assert/strict'
import { chargeSeconds, Match, neutral, formations } from './src/match'
import { R } from './src/play'

function tick(m: Match, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 90); i++) m.tick(1 / 90)
}
function movingBall(x: number, z: number, lastTouch: number) {
  const m = new Match()
  m.phase = 'play'
  m.owner = -1
  m.lastTouch = lastTouch
  m.ball.p.set(x, R, z)
  m.ball.v.set(0, 0, 0)
  tick(m, 1 / 90)
  return m
}
for (const shape of Object.keys(formations) as (keyof typeof formations)[]) {
  const m = new Match(2, 1, shape)
  assert.equal(m.players.length, 22)
  assert.equal(new Set(m.players.map((p) => p.number)).size, 22)
  assert.deepEqual(
    m.players.filter((p) => !p.role).map((p) => p.number),
    [1, -1],
  )
  // The taker alone may stand beyond halfway, facing the short option.
  assert.ok(m.players.every((p) => p === m.holder || (p.team ? p.pos.x >= 52.5 : p.pos.x <= 52.5)))
  assert.ok(Math.abs(m.holder.pos.distanceTo(m.ball.p.clone().setY(0)) - 0.56) < 0.001)
  assert.ok(m.holder.face.dot(m.players[6].pos.clone().sub(m.holder.pos).normalize()) > 0.999)
  const start = m.holder.pos.clone()
  m.press('pass')
  assert.ok(m.holder.pos.distanceTo(start) < 0.001, 'no jump when the pass is pressed')
  tick(m, 0.5)
  assert.equal(m.stats[0].completed, 1)
  assert.equal(m.control, 6)
  assert.equal(m.owner, 6)
  m.press('through', { ...neutral, x: 1 })
  tick(m, 0.18)
  assert.ok(m.ball.v.x > 0)
}
const throwIn = movingBall(57, 34.14, 12)
for (const action of ['shot', 'pass'] as const) {
  const quick = new Match()
  quick.press('pass')
  tick(quick, 0.2)
  assert.ok(quick.receiving)
  quick.press(action, { ...neutral, x: 1 })
  tick(quick, 0.05)
  quick.release()
  tick(quick, 0.14)
  assert.equal(quick.active.tackle, 0)
  assert.equal(quick.stats[0].completed, 1)
  assert.equal(quick.pending?.action, action)
}
assert.equal(throwIn.restart, 'Throw-in')
assert.equal(throwIn.holder.team, 0)
throwIn.press('lob')
tick(throwIn, 0.51)
assert.equal(throwIn.phase, 'play')
assert.ok(throwIn.ball.p.z < 34)
assert.equal(movingBall(-0.13, 7, 3).restart, 'Corner')
assert.equal(movingBall(105.13, 8, 8).restart, 'Goal kick')
const bench = new Match()
bench.press('pass')
bench.players[5].energy = 0.2
bench.substitute(5, 14)
bench.substitute(6, 14)
bench.substitute(0, 17)
assert.equal(bench.changes.size, 1)
assert.equal(bench.players[5].number, 8)
bench.resetKick(1)
assert.equal(bench.players[5].number, 14)
assert.equal(bench.players[5].energy, 1)
assert.equal(bench.bench.length, 4)
assert.equal(bench.changes.size, 0)
bench.substitute(7, 14)
assert.equal(bench.players[7].number, 21)

// At a corner the receiver can be ahead of the defence. The ball must come down
// inside the box and be contestable by both teams.
const corner = movingBall(105.13, 7, 12)
assert.equal(corner.stats[0].corners, 1)
corner.press('lob')
tick(corner, 0.7)
assert.equal(corner.offside.size, 0)
assert.ok(corner.ball.p.y > 1.8)
const met = corner.lastTouch
let where = -1
for (let i = 0; i < 540 && corner.owner < 0 && corner.phase === 'play'; i++) {
  corner.tick(1 / 90)
  if (where < 0 && corner.lastTouch !== met) where = corner.distance(0, corner.ball.p.x)
}
assert.ok(where > 0 && where < 20, 'somebody meets the corner in the box: ' + where)
assert.ok(corner.owner >= 0 || corner.phase !== 'play', 'the second ball is picked up')

// A hard, straight finish is parried into play. The same keeper holds a soft one.
for (const speed of [12, 29]) {
  const m = new Match()
  m.phase = 'play'
  m.owner = -1
  m.shot = true
  m.players[11].pos.set(104, 0, 0)
  m.ball.p.set(103.36, 1.1, 0)
  m.ball.v.set(speed, 0, 0)
  tick(m, 1 / 90)
  if (speed === 12) {
    // It has travelled only 13 cm. The soft shot is still in front
    // of the gloves, whereas the hard one has crossed their plane.
    assert.equal(m.stats[1].saves, 0)
    assert.equal(m.owner, -1)
    tick(m, 1 / 90)
  }
  assert.ok(Math.abs(m.players[11].pos.x - m.ball.p.x - .41) < .002)
  assert.equal(m.stats[1].saves, 1)
  assert.equal(m.stats[0].target, 1)
  if (speed > 20) {
    assert.equal(m.owner, -1)
    assert.equal(m.lastTouch, 11)
    assert.ok(m.ball.v.x < 0)
  } else assert.equal(m.owner, 11)
}
function finishFrom(x: number, z: number, aim: number, power: number, minutes = 4, free = false) {
  const m = new Match(minutes)
  m.phase = 'play'
  for (const p of m.players) p.pos.set(40, 0, p.i - 10)
  m.holder.pos.set(x, 0, z)
  m.ball.p.set(x + (free ? 0 : 0.5), R, z + (free ? 0.7 : 0))
  if (free) m.holder.face.set(0, 0, 1)
  else m.players[11].pos.set(z ? 103.6 : 103.236, 0, z ? 2.47 : 0)
  m.time = 2
  m.press('shot')
  m.aim = aim
  m.charge = m.time - chargeSeconds * power
  m.release()
  for (let i = 0; i < 135 && m.phase === 'play'; i++) m.tick(1 / 90)
  return m
}
const across = finishFrom(93, 8, 0.5, 0.8)
assert.equal(across.stats[1].saves, 1)
assert.equal(across.scoreLog.length, 0)
const lateral = finishFrom(93, 8, -3, 0.65, 4, true)
assert.equal(lateral.stats[0].goals, 1)
assert.ok(Math.abs(lateral.hit.z + 3) < 0.25)
assert.ok(!lateral.tickSounds.includes('post'))
for (const minutes of [4, 90]) {
  for (const side of [-1, 1]) {
    const weak = finishFrom(91, 0, side * 3.24, 0.2, minutes)
    const hard = finishFrom(91, 0, side * 2.5, 0.75, minutes)
    assert.equal(weak.stats[1].saves, 1)
    assert.equal(weak.stats[0].goals, 0)
    assert.equal(hard.stats[0].goals, 1)
    assert.equal(hard.stats[1].saves, 0)
  }
}
// A stretched save too close to the line to tip around the post must come out.
for (const team of [0, 1]) {
  const m = new Match()
  const d = m.dir(team)
  const line = d > 0 ? 0 : 105
  m.phase = 'play'
  m.owner = -1
  m.shot = true
  const gk = m.players[team * 11]
  gk.pos.set(line + d * 0.4, 0, 0)
  gk.dive = -d
  m.ball.p.set(line + d * 0.72, 1, 0.85)
  m.ball.v.set(-d * 27, 0, 0)
  tick(m, 1 / 90)
  assert.equal(m.lastTouch, gk.i)
  assert.ok(m.ball.v.x * d > 0)
}
const dead = new Match()
dead.phase = 'play'
dead.owner = -1
dead.ball.p.set(101.5, R, 1.5)
dead.players[11].pos.set(103.5, 0, 0)
tick(dead, 0.6)
assert.equal(dead.owner, 11)
const rolling = new Match()
rolling.phase = 'play'
rolling.owner = -1
rolling.ball.p.set(62, R, 0)
rolling.ball.v.set(7.5, 0, 4.5)
rolling.players[8].pos.set(60, 0, 0)
rolling.players[19].pos.set(61, 0, 1)
tick(rolling, 1 / 90)
assert.equal(rolling.control, 8)
for (let i = 0; i < 150 && rolling.owner < 0; i++) rolling.tick(1 / 90)
assert.ok(rolling.owner >= 0)

const rebound = new Match(2)
rebound.phase = 'play'
rebound.owner = -1
rebound.shot = true
rebound.elapsed = 59.999
rebound.ball.p.set(104.61, 1, 3.66)
rebound.ball.v.set(28, 0, 0)
tick(rebound, 0.15)
assert.ok(rebound.tickSounds.includes('post'))
assert.ok(rebound.ball.v.x < 0)
assert.equal(rebound.phase, 'play')
tick(rebound, 0.5)
assert.equal(rebound.phase, 'interval')
for (const x of [-0.13, 105.13]) {
  const side = x > 0 ? 0 : 1
  const goal = movingBall(x, 2, side === 0 ? 9 : 20)
  assert.equal(goal.phase, 'goal')
  assert.equal(goal.stats[side].goals, 1)
  const keeper = goal.players[(1 - side) * 11]
  keeper.dive = 0.9
  keeper.height = 2
  const scorer = goal.players[goal.scoredBy],
    start = scorer.pos.clone()
  tick(goal, 3)
  assert.ok(scorer.pos.distanceTo(start) > 10)
  assert.ok(Math.abs(keeper.dive) < 0.01 && keeper.height < 0.4)
  assert.equal(goal.scoreLog.length, 1)
  goal.resumeGoal()
  assert.equal(goal.restart, 'Kick-off')
  assert.equal(goal.possession, 1 - side)
}
const tackle = new Match()
tackle.phase = 'play'
tackle.owner = 16
tackle.possession = 1
tackle.holder.pos.set(52.68, 0, 0)
tackle.active.pos.set(51.96, 0, 0)
tackle.active.face.set(1, 0, 0)
tackle.press('shot')
tick(tackle, 0.12)
assert.equal(tackle.owner, tackle.control)
const penalty = new Match()
penalty.phase = 'play'
penalty.owner = 17
penalty.possession = 1
penalty.ball.p.set(9, R, 3)
penalty.holder.pos.set(9.6, 0, 3)
penalty.active.pos.set(11.5, 0, 3)
penalty.active.face.set(-1, 0, 0)
penalty.press('lob')
assert.equal(penalty.stats[0].fouls, 0)
tick(penalty, 0.4)
assert.equal(penalty.restart, 'Penalty')
assert.equal(penalty.stats[0].fouls, 1)
for (const charging of [true, false]) {
  const spot = new Match()
  spot['begin']('Penalty', 0, 94, 0)
  spot.timer = 8.95
  spot.press('pass')
  spot.press('through')
  spot.press('lob')
  if (charging) spot.press('shot')
  tick(spot, 0.1)
  assert.equal(spot.stats[0].passes, 0)
  assert.equal(spot.stats[0].shots, charging ? 0 : 1)
  if (charging) spot.release()
  tick(spot, 0.5)
  assert.equal(spot.stats[0].shots, 1)
  assert.ok(spot.ball.v.x > 0, 'a penalty travels toward goal')
}
const offside = new Match()
offside.phase = 'play'
offside.holder.pos.set(51.96, 0, 0)
offside.holder.face.set(1, 0, 0)
offside.players[8].pos.set(98, 0, 0)
offside.press('pass', { ...neutral, x: 1 })
assert.equal(offside.offside.size, 0)
tick(offside, 0.13)
assert.ok(offside.offside.has(8))
offside.ball.p.copy(offside.players[8].pos).setY(R)
offside.ball.v.setScalar(0)
tick(offside, 0.02)
assert.equal(offside.restart, 'Offside')
assert.equal(offside.possession, 1)
// The full-length AI works the ball around a crowded box, then shoots when clear.
for (const blocked of [true,false]) {
  const attack = new Match(90,1,'4-3-3',true)
  attack.phase='play'
  attack.held=1
  attack.holder.pos.set(92,0,0)
  attack.holder.face.set(1,0,0)
  attack.ball.p.set(92.5,R,0)
  attack.players[13].pos.set(95,0,blocked?0:6)
  tick(attack,1/90)
  assert.equal(attack.pending?.action,blocked?'pass':'shot')
}
const sim = new Match(2, 1, '4-3-3', true)
for (let i = 0; i < 180 * 60 && sim.phase !== 'full'; i++) {
  if (sim.phase === 'interval') {
    assert.equal(sim.clock, 2700)
    sim.secondHalf()
    assert.equal(sim.dir(0), -1)
    assert.equal(sim.possession, 1)
  }
  if (sim.phase === 'goal') sim.resumeGoal()
  sim.tick(1 / 60)
  assert.ok(Number.isFinite(sim.ball.p.length()))
}
assert.equal(sim.phase, 'full')
assert.equal(sim.clock, 5400)
for (const team of sim.stats) {
  assert.ok(team.passes > 0 && team.completed <= team.passes)
  assert.ok(team.seconds > 0)
}
assert.equal(sim.stats[0].goals + sim.stats[1].goals, sim.scoreLog.length)
console.log(
  '11v11 formations, restarts, possession, offside, tackles, penalty, both goals and full AI match passed',
)

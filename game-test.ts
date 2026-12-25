import assert from 'node:assert/strict'
import { Attack } from './src/attack'
import { Contest } from './src/contest'
import { chargeAt, simulate, stages, sampleShot, sweet } from './src/freekick'
import { R } from './src/play'

assert.ok(sweet(chargeAt(0.7)))
assert.ok(!sweet(chargeAt(1)))
const duel = new Contest('Duel')
for (const [i, s] of stages.entries()) {
  const shot = simulate(s, { z: s.bonus, y: s.high, curl: i === 2 ? 1 : 0 }, 0.7)
  assert.equal(shot.result, 'Bullseye')
  assert.equal(shot.points, 275)
  assert.ok(shot.netTime > shot.event)
  const hit = sampleShot(shot, shot.event)
  assert.ok(hit.p.x >= 105 + R - 0.0001)
  assert.ok(hit.q.angleTo(sampleShot(shot, 0.1).q) > 0.01)
  for (const side of [0, 1]) {
    assert.equal(duel.player, side)
    assert.equal(duel.setup, s)
    duel.record(shot)
    duel.record(shot)
    assert.equal(duel.score, 275 * (i + 1))
    duel.next()
  }
}
assert.equal(duel.winner, 'Draw')
assert.ok(duel.over)
const sudden = new Contest('Sudden death', () => 0.42)
sudden.record({ scored: true, points: 100 })
sudden.next()
assert.equal(sudden.round, 1)
sudden.record({ scored: false, points: 0 })
assert.ok(sudden.over)
console.log('All five bonus shots, net entry, shot rotation, scoring, duel and sudden death passed')

function run(a: Attack, n: number, right = 0, forward = 0, sprint = false) {
  for (let i = 0; i < n; i++) a.tick(1 / 120, { forward, right, sprint })
}
for (const loft of [false, true]) {
  const a = new Attack()
  const target = a.passTarget
  a.pass(loft)
  a.startCharge()
  assert.equal(a.charging, null)
  run(a, 43)
  assert.equal(a.ball.y > 1, loft)
  run(a, 60)
  assert.equal(a.active, target)
  assert.equal(a.passes, 1)
  assert.ok(a.ball.distanceTo(a.runner.pos) < 1.2)
  assert.ok(Math.abs(a.spin.length() - 1) < 0.00001)
}
// A touch on Shoot immediately after the active shirt changes used to be
// ignored all the way to a tackle. Press, release and keep steering while
// the ball is still on its way. Preserve the power and aim from release.
for (const loft of [false, true]) for (let level = 0; level < 5; level++) {
  const a = new Attack(level)
  const target = a.passTarget
  a.pass(loft)
  run(a, 19)
  assert.equal(a.active, target)
  assert.ok(a.transfer)
  a.startCharge()
  run(a, 11, 1)
  const power = a.power, aim = a.aim.z
  assert.ok(power > 0)
  a.shoot()
  assert.equal(a.charging, null)
  assert.ok(a.transfer && !a.flight)
  a.pass()
  run(a, 118, -1)
  assert.equal(a.active, target)
  assert.equal(a.passes, 1)
  assert.equal(a.aim.z, aim)
  assert.equal((a as Attack).flight?.power, power)
}
{
  const a = new Attack()
  a.pass()
  run(a, 21)
  a.startCharge()
  run(a, 9)
  a.shoot()
  a.cancelInput()
  run(a, 70)
  assert.ok(a.ready && !a.flight)
  const b = new Attack()
  b.pass()
  run(b, 28)
  b.pass()
  run(b, 70)
  assert.ok(b.passes === 1 && b.transfer?.passer === a.active)
  const c = new Attack()
  c.pass(true)
  run(c, 32)
  c.startCharge()
  c.shoot()
  c.runners[3].pos.copy(c.transfer!.to).setY(0)
  run(c, 118)
  assert.ok(!c.flight && c.result === 'Intercepted')
}
const idle = new Attack()
run(idle, 100)
assert.equal(idle.left, 14)
idle.started = true
run(idle, 640)
assert.equal(idle.result, 'Tackled')
const fast = new Attack()
fast.started = true
run(fast, 65, 0, 1, true)
assert.ok(fast.runner.pos.x > 78)
assert.ok(fast.runner.velocity.length() > 8)
for (let level = 0; level < 5; level++) {
  const a = new Attack(level)
  a.startCharge()
  run(a, 36, Math.sign(a.aim.z))
  run(a, 46)
  a.shoot()
  assert.equal(a.flight?.scored, true)
  const left = a.left
  run(a, 700)
  assert.equal(a.left, left)
  assert.ok(a.celebration > 2)
  assert.ok(a.result)
}
const blocked = new Attack()
blocked.startCharge()
run(blocked, 80)
blocked.shoot()
assert.equal(blocked.flight?.result, 'Saved')
console.log('Passing, lobs, sprint, tackles, goalkeeper, timer, goals and celebrations passed')

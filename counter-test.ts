import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Attack, type Controls } from './src/attack'
import { createChallengeKeeperState, solveChallengeKeeper } from './src/challengeKeeper'
import { sampleShot } from './src/freekick'
import { breakCoachingTip } from './src/challenge'

const dt = 1 / 60
const still = { forward: 0, right: 0, sprint: false }
const sprint = { forward: 1, right: 0, sprint: true }
const walk = { forward: 0.6, right: 0, sprint: false }

// Set up a break behind both defenders. Their normal AI still runs.
function isolated(x: number, z: number) {
  const attack = new Attack()
  attack.started = true
  attack.runner.pos.set(x, 0, z)
  attack.runners.slice(3).forEach((r, i) => r.pos.set(63, 0, i ? 17 : -17))
  attack.tick(dt, still)
  return attack
}
function advance(a: Attack, frames: number, controls: Controls = still) {
  for (let f = 0; f < frames; f++) a.tick(dt, controls)
}

let maxSpeed = 0, maxReach = 0, maxJump = 0
for (const mode of ['straight', 'cut', 'brake', 'wide']) {
  const a = mode === 'wide' ? isolated(96, 6) : isolated(75, 0)
  const last = new Vector3()
  let taps = 0
  for (let i = 0; i < 166; i++) {
    const old = a.ball.clone()
    const step = Math.floor(a.touchStep)
    a.tick(dt, i < 50 ? sprint : mode === 'brake' ? still :
      mode === 'cut' ? { forward: 0, right: 1, sprint: true } : sprint)
    const v = a.ball.clone().sub(old).multiplyScalar(1 / dt)
    maxReach = Math.max(maxReach, a.runner.pos.distanceTo(a.ball))
    maxSpeed = Math.max(maxSpeed, v.length())
    maxJump = Math.max(maxJump, v.distanceTo(last))
    last.copy(v)
    if (Math.floor(a.touchStep) > step && a.runner.velocity.length() > 5) {
      assert.ok(a.tap !== undefined && a.tap >= 0 && a.tap < dt + 0.001)
      taps++
    }
  }
  assert.ok(taps >= 2)
  assert.ok(a.ready && !a.result)
  if (mode === 'straight') assert.ok(a.runner.pos.x > 96 && a.runner.velocity.x > 8.5)
  if (mode === 'cut') assert.ok(a.runner.pos.z > 13)
  if (mode === 'wide') assert.ok(a.keeperX > 102 && a.runner.pos.x === 101)
  if (mode === 'brake') assert.equal(a.runner.velocity.length(), 0)
}
assert.ok(maxReach < 0.70 && maxSpeed < 10.5 && maxJump < 2, JSON.stringify({ maxReach, maxSpeed, maxJump }))

for (const z of [-2, 0, 2]) {
  for (const input of [walk, sprint]) {
    const a = isolated(90, z)
    const state = createChallengeKeeperState()
    let claims = 0
    for (let i = 0; i < 240 && !a.result; i++) {
      const x = a.keeperX, side = a.keeper
      a.tick(dt, input)
      assert.ok(Math.hypot(a.keeperX - x, a.keeper - side) <= 5.101 * dt)
      const pose = solveChallengeKeeper(state, a.keeper, a.time, a.elapsed, a.flight, 1,
        { ball: a.ball, keeperX: a.keeperX, gatherAge: a.gatherAge })
      assert.equal(pose.at.x, a.keeperX)
      assert.equal(pose.at.z, a.keeper)
      if (a.gatherAge === 0) {
        claims++
        assert.ok(a.keeperX < 101 && a.runner.pos.x < 101)
        assert.ok(Math.hypot(a.keeperX - a.ball.x, a.keeper - a.ball.z) <= 0.63)
        assert.ok(pose.holding && pose.saveContact && pose.goalkeeping!.height < 0.25)
        assert.ok(!a.canAct && !a.ready)
        a.startCharge()
        a.shoot()
        a.pass()
      }
    }
    assert.equal(claims, 1)
    assert.equal(a.result, 'Saved')
    assert.equal(a.flight, null)
    assert.equal(a.transfer, null)
    assert.ok(a.left > 0 && a.ball.y > 0.9)
  }
}
assert.match(breakCoachingTip('Saved', 0, 0, false), /keeper/)
const retreat = isolated(97, 0)
advance(retreat, 60)
const advanced = retreat.keeperX
advance(retreat, 90, { ...still, forward: -0.8 })
assert.ok(advanced < 101 && retreat.keeperX > 103)

// Same square pass across an advanced keeper. The ground ball is
// intercepted and the loft goes over the low scoop to its receiver.
for (const loft of [false, true]) {
  const a = isolated(100, -4)
  a.keeperX = 100.92
  a.runner.face.set(0, 0, 1)
  a.runners[1].pos.set(100, 0, 4)
  a.runners[2].pos.set(80, 0, -10)
  a.pass(loft)
  let closest = Infinity, height = 0
  for (let f = 0; f < 80 && !a.passes && !a.result; f++) {
    a.tick(dt, still)
    const d = Math.hypot(a.keeperX - a.ball.x, a.keeper - a.ball.z)
    if (d < closest && a.gatherAge <= 0) {
      closest = d
      height = a.ball.y
    }
  }
  assert.ok(closest < 0.63 && (loft ? height > 0.8 : height < 0.2))
  assert.equal(a.passes, +loft)
  assert.equal(a.result, loft ? '' : 'Saved')
}

// The keeper should set and dive from the same advanced position as the
// physics plane. A well-aimed corner is still available from close range.
for (const target of [0, 3.26]) {
  const a = isolated(97, 0)
  advance(a, 60)
  a.startCharge()
  advance(a, 41)
  a.aim.z = target
  a.aim.y = 1.33
  a.shoot()
  const shot = a.flight!
  assert.equal(shot.result, target ? 'Goal' : 'Saved')
  assert.ok(shot.meet > 0 && a.keeperX < 101)
  const meet = sampleShot(shot, shot.meet).p
  assert.ok(meet.x >= a.keeperX - 0.26 && meet.x < a.keeperX - 0.1)
  const state = createChallengeKeeperState()
  for (const t of [-0.10, shot.meet, shot.meet + 0.04, shot.meet + 0.65]) {
    const pose = solveChallengeKeeper(state, a.keeper, a.time + t, t, shot, 1, { keeperX: a.keeperX })
    assert.ok(Math.abs(pose.at.x - a.keeperX) < 0.15)
  }
}
console.log('Counterattack carry, cuts, keeper approach, scoop, retreat, passes and close shots passed.',
  { maxReach, maxSpeed, maxJump })

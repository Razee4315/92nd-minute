import assert from 'node:assert/strict'
import { ball, passes, hits, pitch, players, position, velocity, shot, flights } from './src/play'
for (const [i, e] of passes.entries()) {
  const pair = [6, 9, 10][i]
  for (const j of [0, 1]) {
    const t = e.t + j * e.duration!,
      h = hits[pair + j],
      target = pitch(j ? e.end! : e.start)
    const error = ball(h.t).p.distanceTo(target)
    console.log('pass', i + 1, t, 'delta', Math.abs(h.t - t), 's', error, 'm')
    assert.ok(Math.abs(h.t - t) < 0.05 && error <= 0.5)
  }
}
for (const [i, f] of flights.entries()) {
  const delta = f.frames[Math.ceil(f.duration * 240)].p.distanceTo(hits[i + 1].p)
  assert.ok(delta < 0.005, 'kick ' + i + ' ' + delta)
}
assert.ok(ball(shot.duration).p.distanceTo(pitch(shot.end)) < 0.001)
for (const f of shot.freeze_frame)
  assert.ok(
    players.some(
      (p) => position(p, 0).distanceTo(pitch(f.location).setY(0)) < 0.001 && f.teammate === p.id > 0,
    ),
  )
for (const p of players) {
  let max = 0,
    acc = 0
  for (let t = -13.2; t < 1.8; t += 0.01) {
    max = Math.max(max, velocity(p, t).length())
    acc = Math.max(acc, velocity(p, t + 0.01).distanceTo(velocity(p, t)) * 100)
  }
  assert.ok(max <= 9.5)
  console.log(p.id, max.toFixed(2), acc.toFixed(2))
}
console.log('shot km/h', flights.at(-1)!.initial.length() * 3.6, ball(shot.duration).v.length() * 3.6)

const ids = [-1, -12, -16, -2, -6, -8, -19, 3, 4, 9, 20, 18]
shot.freeze_frame.forEach((f, i) => {
  const player = players.find((p) => p.id === ids[i])!
  assert.ok(position(player, 0).distanceTo(pitch(f.location).setY(0)) < 0.001)
})
assert.equal(players.length, 21)
assert.ok(ball(0).p.distanceTo(pitch(shot.start)) < 0.001)
for (const hit of hits.slice(0, -1)) {
  const actor = players.find((player) => player.id === hit.id)!
  assert.ok(position(actor, hit.t).distanceTo(hit.p) < 0.65)
}
for (let frame = 899; frame >= 0; frame--) {
  const time = (frame - 792) / 60
  const sample = ball(time)
  assert.ok(sample.p.y >= 0.10999)
  assert.ok(Math.abs(sample.q.length() - 1) < 0.00001)
  assert.ok(sample.v.length() < 23)
  const again = ball(time)
  assert.deepEqual(sample, again)
}

import { duration, impact, sample, screenFor } from './src/cut'
import { crush } from './src/strike'
assert.equal(sample(impact).t, 0)
assert.equal(sample(impact).rate, 0.05)
assert.equal(sample(duration).t, 1.8)
for (let frame = 0; frame < duration * 60; frame++) {
  const c = sample(frame / 60),
    next = sample((frame + 1) / 60)
  assert.ok(next.t > c.t)
  assert.ok(Math.abs(screenFor(c.t) - c.s) < 1e-8)
  assert.ok(Math.abs(next.rate - c.rate) < 0.061)
}
assert.equal(crush(0), 0.067)
assert.equal(crush(0.009), 0)
console.log('Verified film clock, 1575 distinct samples and compression timing')

import { finishPose } from './src/finish'
import { keeperPose } from './src/keeper'
import { reaction } from './src/play'

const contactX = -0.264
const plant = finishPose(0, contactX, 0.11).feet[1].goal
assert.ok(Math.abs(plant.z - ball(0).p.z - 0.25) < 1e-8)
for (let i = -60; i <= 60; i++) {
  const pose = finishPose(i / 1000, contactX, 0.11)
  assert.equal(pose.weight, 1)
  assert.ok(pose.feet[1].goal.distanceTo(plant) < 1e-8)
}
assert.ok(finishPose(-0.12, contactX, 0.11).feet[0].goal.y > 0.55)
assert.ok(finishPose(0.12, contactX, 0.11).feet[0].goal.z > plant.z)
const keeper = players.find((p) => p.id === -1)!
assert.ok(keeperPose(keeper, 0.3).height < keeperPose(keeper, 0).height)
assert.ok(keeperPose(keeper, 0.63).roll > 1.25)
assert.ok(keeperPose(keeper, 1.1).height < 0.26)
for (const actor of players.filter((p) => p.id < -1)) {
  assert.ok(velocity(actor, 1.79).length() < 0.001)
  assert.ok(reaction(actor.id) > shot.duration)
}
assert.ok(
  velocity(
    players.find((p) => p.id === 10)!,
    1.78,
  ).z > 6,
)
console.log('Plant, follow-through, keeper load, landing and post-goal routes verified')

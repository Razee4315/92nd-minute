import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Match, neutral } from './src/match'
import { stepPicture, recordPicture } from './src/matchStep'
import { createEmptyFrame, cloneFrame, interpolateFrame } from './src/replayMotion'
import { createKickKinematics, evaluateKick } from './src/motionHelpers'

let count = 0, fastest = 0, maxDebt = 0, peak = ''
for (const hz of [15, 24, 30, 40, 50, 60, 90, 120, 144]) {
  for (const action of ['pass', 'through', 'lob', 'shot'] as const) {
    for (const deg of [0, 45, -88, 93, -134, 168, 180]) {
      const m = new Match(4, 1)
      m.phase = 'play'
      m.time = 2
      m.owner = m.lastTouch = m.control = 9
      m.possession = 0
      m.held = 1
      const p = m.holder
      const theta = Math.PI * deg / 180
      for (const player of m.players) {
        player.pos.set(player.team ? 100 : 3, 0, 2 * player.i - 20)
        player.stun = 19
      }
      p.stun = m.players[8].stun = 0
      p.face.set(Math.cos(theta), 0, Math.sin(theta))
      p.vel.copy(p.face).multiplyScalar(6.65)
      p.pos.set(65, 0, 0)
      m.players[8].pos.set(81, 0, 0)
      m.ball.p.copy(p.pos).addScaledVector(p.face, .68).setY(.11)
      m.ball.v.copy(p.vel).multiplyScalar(1.18)
      m['kick'](action, new Vector3(1, 0, 0), .68, false, action === 'shot' ? -1 : 8)
      const plan = p.strikePlan!
      assert.ok(plan)
      const message = `${action} from ${deg} at ${hz} Hz`
      let elapsed = 0, owed = 0, shown = 0, saved = 0, last = m.time
      const prev = p.pos.clone()
      for (let i = 0; i < hz * .8; i++) {
        const dt = 1 / hz
        elapsed += dt
        let time = m.time
        owed = stepPicture(m, owed, dt, neutral, () => {
          if (m.time <= m.strikeAt || m.pending) {
            const speed = p.pos.distanceTo(prev) / (m.time - time)
            if (speed > fastest) {
              fastest = speed
              peak = message + ' at ' + (m.time - 2).toFixed(3)
            }
          }
          prev.copy(p.pos)
          time = m.time
        })
        maxDebt = Math.max(maxDebt, owed)
        if (m.strikeAt === m.time) {
          shown++
          const at = p.pos.clone().addScaledVector(p.face, plan.reach)
          at.x += p.face.z * plan.width
          at.z -= p.face.x * plan.width
          at.y = p.strikeHeight
          assert.ok(at.distanceTo(m.ball.p) < .012, 'Lost the ball at ' + message + ' by ' + at.distanceTo(m.ball.p))
        }
        if (recordPicture(m, last)) {
          if (m.strikeAt === m.time) saved++
          last = m.time
        }
        assert.ok(Math.abs(m.time + owed - 2 - elapsed) < 1e-6, 'Clock drift ' + message)
      }
      assert.equal(shown, 1, 'Missing live contact ' + message)
      assert.equal(saved, 1, 'Missing taped contact ' + message)
      assert.ok(owed < 1e-5, 'Did not settle ' + message)
      count++
    }
  }
}
assert.ok(fastest < 11.2, 'Unreachable root speed ' + fastest + ' ' + peak)
assert.ok(maxDebt <= .051)
const start = createEmptyFrame(1)
start.time = 8
const hit = cloneFrame(start)
hit.time += .02
const p = hit.runners[0]
p.kicking = 0
p.strikePlan = { x: 28, z: -4, yaw: -.1, reach: .61, width: -.123, run: .35, speed: 21, up: .4, duration: .16 }
const stored = cloneFrame(hit)
p.strikePlan = undefined
assert.equal(stored.runners[0].strikePlan?.width, -.123)
assert.equal(interpolateFrame(start, stored, 8.012).runners[0].strikePlan?.width, -.123)
assert.ok(!interpolateFrame(start, start, 8, stored).runners[0].strikePlan, 'Reused an old foot anchor')

for (let style = 0; style < 5; style++) {
  const sample = (t: number) => {
    const o = createKickKinematics()
    evaluateKick(t, false, 1, 1, o, style, .95)
    return o.swingFwd
  }
  const h = .0001, left = (sample(0) - sample(-h)) / h, right = (sample(h) - sample(0)) / h
  assert.ok(Math.abs(right - left) < .01 && left > 7, `Style ${style} changed speed at impact from ${left} to ${right}`)
}
console.log(count, 'kicks displayed and saved on the exact contact tick. Maximum root speed', fastest.toFixed(2), 'm/s, display time carried forward', Math.round(maxDebt * 1000), 'ms')

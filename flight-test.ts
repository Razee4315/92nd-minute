import assert from 'node:assert/strict'
import { Vector3 as V, Quaternion } from 'three'
import { flightLaunch } from './src/flight'
import { dragFlightTime, stepBallPhysics, type SpinState } from './src/matchPhysics'
import { R } from './src/play'
import { tryPass } from './tools/pass-grid'
import { feel, type Surface } from './src/weather'

const miss: number[] = []
let square = 0
for (const hz of [60, 90, 120]) for (const speed of [12, 23, 30]) {
  for (const curve of [-11.2, -2.6, 0, 4, 12.2]) for (const top of [-1.65, -0.8, 0, 1.9, 2.8]) {
    for (const angle of [0, 0.44, Math.PI, Math.PI - 0.7, 1.565, -1.59]) for (const range of [6, 13, 22, 32]) {
      const t = dragFlightTime(range, speed)
      if (t > 1.75 || Math.abs(curve) > 6 && speed < 15) continue
      const from = new V(53, R, -4)
      const goal = new V(range * Math.cos(angle), top < 0 ? 0 : 1.46, range * Math.sin(angle))
      const body = { p: from.clone(), v: new V(), q: new Quaternion() }
      const way = flightLaunch(body.v, goal.x, goal.y, goal.z, speed, curve, top)
      assert.ok(way !== undefined)
      const spin: SpinState = { side: curve, top, rate: 1, way }
      if (body.v.x * way < 0) square++
      for (let elapsed = 0; elapsed + 1e-8 < t; elapsed += 1/hz)
        stepBallPhysics(body, spin, Math.min(1/hz, t - elapsed))
      const error = goal.add(from).distanceTo(body.p)
      assert.ok(error < 0.16, `flight miss ${error} at ${angle} ${speed} ${top} ${curve} ${hz} Hz`)
      miss.push(error)
    }
  }
}
assert.ok(square > 100, 'exercise crosses curling through the centre line')
miss.sort((a,b) => a-b)
const cm = (q: number) => (100 * miss[Math.floor(q * (miss.length - 1))]).toFixed(2)
console.log(miss.length, 'free flights including', square, 'crosses reversing X. Median, p95 and max cm', cm(0.5), cm(0.95), cm(1))
const plain = new V(19, 7, 2)
assert.equal(flightLaunch(plain, 73, 0, 0, 12, 10, 1), undefined)
assert.deepEqual(plain.toArray(), [19, 7, 2])

// Hold the aim through the switch. A receiver who was running away should
// brake and check back, even in a sprint. E still means a ball into space.
let n = 0
for (const pitch of Object.keys(feel) as Surface[]) {
  for (let i = 0; i < 8; i++) for (const type of ['pass', 'lob', 'through'] as const) {
    const dist = [8, 18, 24, 13][i % 4]
    const initial = i % 3 === 0 ? 6 : 3
    const power = [0.4, 0.75, 0.94][i % 3]
    const hz = [60, 90, 120][i % 3]
    const pass = tryPass(dist, i * Math.PI / 4, initial, i % 2 ? 2 : 0, true, pitch, power, type, hz)
    const info = `${type} ${pitch} ${dist}m angle ${i * 45}° ${hz}Hz ${JSON.stringify(pass)}`
    assert.ok(pass.aimed && pass.caught && pass.switchAway === 0, info)
    if (type === 'pass') {
      assert.ok(pass.far < 0.8 && pass.speed < 0, info)
      const free = tryPass(dist, i * Math.PI / 4, initial, i % 2 ? 2 : 0, false, pitch, power, type, hz)
      assert.ok(Math.abs(pass.step - free.step) < 0.1, info)
      n++
    } else if (type === 'through' && dist > 15) assert.ok(pass.far > 1.25, info)
    n++
  }
}
console.log(n, 'passes with active receiver, held and released aim, every surface and eight bearings')

// The goal net: how it hangs, where a ball is held by it, and which hit it answers to, at both ends.
//   node --import tsx net-test.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Vector3 as V } from 'three'
import { Match, neutral } from './src/match'
import { WOODWORK_RADIUS } from './src/matchPhysics'
import { catchBall, cells, codedNet, conditionOf, decodeNet, halfCount, halfIndex, halfSide, knotAt, knotCells, knotCount, lean, netDepth, netHalf, netHeight, NetMotion, ringing } from './src/netShape'

const [NX, NY, NZ] = cells
const coded = codedNet()
const packed = (name: string) => {
  const file = fs.readFileSync(`public/net/net-${name}.bin`)
  return decodeNet(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)
}
const dt = 1 / 60

{
  // Every knot sits on the box of the goal, and its mirror image is itself on the other side.
  assert.equal(knotCount, 2796)
  for (let i = 0; i < knotCount; i++) {
    const [a, b, c] = knotCells.subarray(i * 3, i * 3 + 3)
    assert.equal(knotAt(a, b, c), i)
    const twin: number = halfIndex[i] + knotCount - halfCount
    assert.ok(halfIndex[i] >= 0 && halfIndex[i] < halfCount)
    assert.equal(knotCells[twin * 3 + 2], halfSide[i] > 0 ? c : NZ - c)
  }
}

{
  // The hanging net is tied to posts, crossbar, ground and rear corners, and sags in between.
  for (const [k, rest] of coded.rest.entries()) {
    assert.ok(rest.every(Number.isFinite))
    const at = (a: number, b: number, c: number) => new V().fromArray(rest, knotAt(a, b, c) * 3)
    for (let c = 0; c <= NZ; c++) assert.ok(at(0, NY, c).distanceTo(new V(0, netHeight, (c / NZ - 0.5) * 2 * netHalf)) < 1e-6)
    for (const c of [0, NZ]) {
      const z = c ? netHalf : -netHalf
      for (let b = 0; b <= NY; b++) assert.ok(Math.abs(at(0, b, c).z - z) < 1e-6 && at(0, b, c).x === 0)
      assert.ok(at(NX, NY, c).distanceTo(new V(netDepth, netHeight, z)) < 1e-6)
    }
    for (let c = 0; c <= NZ; c++) assert.ok(Math.abs(at(NX, 0, c).x - netDepth) < 1e-6 && at(NX, 0, c).y === 0)
    const middle = at(8, NY, NZ / 2).y
    assert.ok(middle < 2.32 && middle > 1.95, 'roof hangs at ' + middle)
    if (k) assert.ok(middle < coded.rest[0][knotAt(8, NY, NZ / 2) * 3 + 1], 'a wet or snowy net hangs lower')
    for (let i = 0; i < knotCount; i++) if (knotCells[i * 3 + 2] > NZ / 2) {
      const twin = knotAt(knotCells[i * 3], knotCells[i * 3 + 1], NZ - knotCells[i * 3 + 2])
      assert.ok(Math.abs(rest[i * 3 + 2] + rest[twin * 3 + 2]) < 1e-6)
    }
  }
}

{
  // A pocket forms only where the ball leans, on the right panel and side.
  const d = new Float32Array(4), rest = coded.rest[0]
  assert.ok(lean(rest, 1, 1, 0, d).every((x) => x === 0))
  assert.ok(lean(rest, 2.2, 1.1, 0, d)[0] > 0.4 && d[1] === 0 && d[2] === 0 && d[3] === 0)
  assert.ok(lean(rest, 1, 2.5, 1, d)[1] > 0.2 && d[0] === 0)
  assert.ok(lean(rest, 1, 1, 3.8, d)[2] > 0.15 && d[3] === 0)
  assert.ok(lean(rest, 1, 1, -3.8, d)[3] > 0.15 && d[2] === 0)
}

/** Fly a ball along a straight line into the goal at one end, as the game would draw it. */
function fly(m: NetMotion, end: 1 | -1, from: V, velocity: V, seconds: number, stop = true) {
  const p = from.clone(), v = velocity.clone()
  for (let t = 0; t < seconds; t += dt) {
    m.step(20 + t, end > 0 ? 105 + p.x : -p.x, p.y, p.z, 0)
    p.addScaledVector(v, dt)
    if (stop && (p.x > 1.9 || p.y > 2.5 || Math.abs(p.z) > 3.75)) v.multiplyScalar(0.3)
  }
}
{
  // Both ends give the same answer, and a shot at the other side is its mirror image.
  const run = (end: 1 | -1, side: 1 | -1, y = 1.2, z = 1.5, v = new V(24, 0, 3)) => {
    const m = new NetMotion(codedNet())
    fly(m, end, new V(-1.2, y, z * side), new V(v.x, v.y, v.z * side), 0.36)
    return m
  }
  const right = run(1, 1), left = run(-1, 1), mirrored = run(1, -1)
  assert.equal(right.end, 1)
  assert.equal(left.end, -1)
  assert.equal(left.hit?.panel, 'back')
  for (const key of ['a', 'b', 'speed', 'angle'] as const) assert.ok(Math.abs(left.hit![key] - right.hit![key]) < 1e-6)
  assert.ok(left.amounts.every((x, k) => Math.abs(x - right.amounts[k]) < 1e-6))
  assert.ok(right.amounts.some((x) => Math.abs(x) > 0.02), 'the net swings')
  assert.equal(mirrored.hit?.mirrored, true)
  assert.ok(Math.abs(mirrored.hit!.a - right.hit!.a) < 1e-6 && Math.abs(mirrored.hit!.angle - right.hit!.angle) < 1e-4)
  assert.ok(mirrored.amounts.every((x, k) => Math.abs(x - right.amounts[k] * coded.parity[k]) < 1e-6))
  assert.equal(right.hit?.panel, 'back')
  assert.ok(Math.abs(right.hit!.a - 1.88) < 0.12 && Math.abs(right.hit!.b - 1.2) < 0.02)
  assert.ok(Math.abs(right.hit!.speed - 24.2) < 0.6 && Math.abs(right.hit!.angle - 7.1) < 1)
  assert.equal(run(1, 1, 1.5, 0.5, new V(14, 6, 0)).hit?.panel, 'roof')
  assert.equal(run(-1, -1, 0.8, 2.4, new V(14, 0, 10)).hit?.panel, 'side')
}

{
  // Balls that miss do not move the net: over the bar, wide, and rolling about in front.
  for (const [from, v] of [[new V(-1, 3, 0), new V(24, 3, 0)], [new V(-1, 1, 4.4), new V(24, 0, 1)], [new V(-3, 0.11, 0), new V(3, 0, 1)]]) {
    const m = new NetMotion(codedNet())
    fly(m, 1, from, v, 0.5, false)
    assert.equal(m.hit, undefined)
    assert.ok(!m.moving)
  }
  // A replay that jumps back in time starts from a net at rest.
  const m = new NetMotion(codedNet())
  fly(m, 1, new V(-1.2, 1, 0), new V(25, 0, 0), 0.4)
  assert.ok(m.hit)
  m.step(3, 80, 0.11, 0, 0)
  assert.equal(m.hit, undefined)
  assert.ok(!m.moving)
  // Everything dies away within a few seconds.
  const swing = new Float32Array(coded.shapes)
  coded.swing({ panel: 'back', a: 0.5, b: 1, speed: 30, angle: 0, mirrored: false }, 0, coded.lasts, swing)
  assert.ok(swing.every((x) => Math.abs(x) < 0.004))
}

{
  // Woodwork is only rung by a ball that was on its way to it and left another way.
  const strike = (p: V, before: V, after: V) => {
    const m = new NetMotion(codedNet())
    const at = p.clone().addScaledVector(before, -4 * dt)
    for (let i = 0; i < 8; i++) {
      m.step(5 + i * dt, 105 + at.x, at.y, at.z, 0)
      at.addScaledVector(i < 4 ? before : after, dt)
    }
    return m.knock
  }
  const post = strike(new V(-WOODWORK_RADIUS, 1, 3.6), new V(26, 0, 1), new V(-14, 0, -6))
  assert.ok(post.age < 0.2 && post.strength > 0.5 && Math.abs(post.z - netHalf) < 1e-6 && Math.abs(post.y - 1) < 0.1)
  const bar = strike(new V(-WOODWORK_RADIUS, 2.45, 1), new V(24, 1, 0), new V(-12, -6, 0))
  assert.ok(bar.age < 0.2 && bar.y === 2.5 && Math.abs(bar.z - 1) < 0.1)
  assert.ok(strike(new V(-0.3, 1, 0), new V(24, 0, 0), new V(-10, 2, 4)).age > 1, 'a save in the middle is not woodwork')
  assert.ok(strike(new V(-9, 1, 3.6), new V(24, 0, 0), new V(-10, 2, 4)).age > 1, 'nor is a block far out')
  assert.ok(Math.abs(ringing(1.2)) < 1e-3 && ringing(0.01) > 0.5)
}

{
  // Watching a goal changes nothing in it, and the drawn ball stays inside its net.
  const play = (watch: boolean) => {
    const m = new Match()
    const net = new NetMotion(codedNet())
    m.phase = 'play'
    m.owner = -1
    m.ball.p.set(100, 1, 0.4)
    m.ball.v.set(24, 1, 2)
    for (const p of m.players) p.pos.x = 60
    const path: number[] = []
    for (let i = 0; i < 180; i++) {
      m.tick(1 / 90, neutral)
      if (watch) net.step(m.time, m.ball.p.x, m.ball.p.y, m.ball.p.z, conditionOf('sunny'))
      path.push(...m.ball.p.toArray())
    }
    return { m, net, path }
  }
  const seen = play(true), unseen = play(false)
  assert.equal(seen.m.phase, 'goal')
  assert.equal(seen.net.hit?.panel, 'back')
  assert.deepEqual(seen.path, unseen.path)
  assert.equal(seen.m.ball.v.length() < 6, true)
}

{
  // The simulated nets: small enough to ship, tied where they should be, and mirrored like the coded one.
  assert.ok(fs.statSync('public/net/net-phone.bin').size < 400_000 && fs.statSync('public/net/net-hd.bin').size < 1_500_000)
  assert.throws(() => decodeNet(new ArrayBuffer(64)))
  for (const name of ['phone', 'hd']) {
    const net = packed(name)
    const out = new Float32Array(net.shapes), other = new Float32Array(net.shapes)
    const move = (amounts: Float32Array, i: number) => {
      const v = new V(), first = halfIndex[i]
      for (let k = 0; k < net.shapes; k++) {
        const at = (k * halfCount + first) * 3, p = halfSide[i] > 0 ? 1 : net.parity[k]
        v.x += amounts[k] * net.half[at] * p
        v.y += amounts[k] * net.half[at + 1] * p
        v.z += amounts[k] * net.half[at + 2] * p * halfSide[i]
      }
      return v
    }
    for (const rest of net.rest) {
      const corner = knotAt(NX, NY, NZ) * 3
      assert.ok(new V().fromArray(rest, corner).distanceTo(new V(netDepth, netHeight, netHalf)) < 0.002)
      const roof = rest[knotAt(8, NY, NZ / 2) * 3 + 1]
      assert.ok(roof > 1.95 && roof < 2.35)
    }
    let largest = 0
    for (const panel of ['back', 'roof', 'side'] as const)
      for (const condition of [0, 1, 2])
        for (const mirrored of [false, true]) {
          const hit = { panel, a: 1.3, b: 1.1, speed: 26, angle: 12, mirrored }
          for (const age of [0, 0.05, 0.13, 0.4, 1, 2]) {
            net.swing(hit, condition, age, out)
            net.swing({ ...hit, mirrored: !mirrored }, condition, age, other)
            assert.ok(out.every((x, k) => Number.isFinite(x) && Math.abs(x - other[k] * net.parity[k]) < 1e-6))
            for (let i = 0; i < knotCount; i += 7) {
              const d = move(out, i)
              largest = Math.max(largest, d.length())
              if (knotCells[i * 3] === 0) assert.ok(d.length() < 0.06, 'tied at the front')
              const twin = knotAt(knotCells[i * 3], knotCells[i * 3 + 1], NZ - knotCells[i * 3 + 2])
              assert.ok(d.distanceTo(move(other, twin).multiply(new V(1, 1, -1))) < 1e-4)
            }
          }
          net.swing(hit, condition, net.lasts, out)
          assert.ok(out.every((x) => Math.abs(x) < 0.02), 'at rest again')
        }
    assert.ok(largest > 0.1 && largest < 1.2, 'largest movement ' + largest)
    // The breeze repeats without a jump.
    net.breeze(0, 12.79, 1, out)
    net.breeze(0, 12.81, 1, other)
    assert.ok(out.every((x, k) => Math.abs(x - other[k]) < 0.25))
  }
}

{
  // The net holds every scored ball: none gets through it, all end low, still and close by.
  for (const end of [1, -1] as const)
    for (const speed of [4, 9, 16, 24, 34, 42])
      for (const [y, z, vy, vz] of [[0.11, 0, 0, 0], [1.2, 0, 0, 0], [2.3, 3.5, 0.1, 0.35], [2.3, 0, 0.35, 0], [0.4, -3.5, 0, -0.5], [1.5, 3.4, 0, 0.7], [2.2, -3.4, 0.3, -0.3]]) {
        const p = new V(end > 0 ? 105.05 : -0.05, y, z), v = new V(end * speed, vy * speed, vz * speed)
        for (let i = 0; i < 270; i++) {
          catchBall(p, v, end, 1 / 90)
          const x = end > 0 ? p.x - 105 : -p.x
          assert.ok(x < 2.5 && (x < 0 || (p.y < 3 && Math.abs(p.z) < 4.3)), `${speed} m/s from ${y}, ${z}: ${p.toArray()}`)
        }
        assert.ok(p.y < 0.5 && v.length() < 3, 'it drops and settles')
      }
}
console.log('net tests passed')

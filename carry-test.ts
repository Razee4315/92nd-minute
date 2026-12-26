import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Match, neutral } from './src/match'
import { distributeBall, releasePoint } from './src/keeperDelivery'
import { rollWind, throwWind } from './src/moments'
import { tapPhase } from './src/dribble'
import { R } from './src/play'

let runs = 0, touches = 0, matched = 0, worst = 0
for (const hz of [30, 60, 90, 120]) for (const surface of ['grass','soil'] as const) {
  for (const turn of [-1, 0, 1]) for (const sprint of [false, true]) {
    const m = new Match()
    m.phase = 'play'
    m.surface = surface
    m.time = 2
    m.owner = m.control = m.lastTouch = 9
    const p = m.players[9]
    for (const q of m.players) {
      q.pos.set(q.team ? 96 : 4, 0, 31)
      if (q.team) q.stun = 99
    }
    p.pos.set(36, 0, 0)
    p.vel.setScalar(0)
    p.face.set(1,0,0)
    m.ball.p.set(36.5, R, 0.1)
    let count = 0
    for (let i = 0; i < 3.4 * hz; i++) {
      const a = i * turn / hz
      const prior = m.touchAt
      m.tick(1/hz, { ...neutral, sprint, x: Math.cos(a), z: Math.sin(a) })
      assert.equal(m.owner,p.i)
      if (m.touchAt === prior || i < hz * .82) continue
      const distance = Math.hypot(m.ball.p.x - p.pos.x, m.ball.p.z - p.pos.z)
      const delta = p.cycle - tapPhase(p.vel.length())
      const phase = Math.abs(delta - Math.round(delta * 2) / 2)
      if (phase < .073) matched++
      worst = Math.max(worst,distance)
      count++
      touches++
    }
    assert.ok(count>1, 'Ball did not receive any further taps')
    runs++
  }
}
console.log(runs, 'controlled carries,', matched,'of',touches,'settled touches on the swing, longest',worst.toFixed(3),'m')
assert.ok(matched > .94*touches)
assert.ok(worst < .94, 'A push from beyond a running step')

{
  // The runner may be braking hard enough for the next footfall to
  // lie behind the chest. Match the height and pace of a head-on trap,
  // then check the actual trajectory as he brakes, turns or accelerates.
  let traps = 0, closest = Infinity, farthest = 0
  for (const hz of [15, 24, 30, 60, 90]) for (const sign of [-1, 1])
    for (const pace of [2.3, 5.32, 7.8]) for (const turn of [-1, 0, 1]) {
      const m = new Match()
      m.time = 2
      m.phase = 'play'
      m.owner = m.control = m.lastTouch = 9
      const p = m.players[9]
      for (const q of m.players) {
        q.pos.set(q.team ? 100 : 4, 0, 31)
        if (q.team) q.stun = 20
      }
      p.pos.set(44, 0, 0)
      p.vel.set(sign * pace, 0, 0)
      p.face.set(sign, 0, 0)
      p.claim = 'chest'
      p.claimAt = m.time
      p.trapHeight = 1.42
      p.trap = 1
      m.ball.p.set(p.pos.x + sign * .258, p.trapHeight, 0)
      m.ball.v.set(-sign * .7, .8, .2)
      for (let i = 0; i < .25 * hz; i++) {
        const old = m.ball.p.clone()
        const vy = m.ball.v.y
        m.tick(1/hz, { ...neutral, x: sign * turn, z: turn ? 0 : 1, sprint: true })
        const r = Math.hypot(m.ball.p.x - p.pos.x, m.ball.p.z - p.pos.z)
        closest = Math.min(closest, r)
        farthest = Math.max(farthest, r)
        assert.equal(m.owner, p.i)
        assert.ok(Number.isFinite(r) && r >= .256, 'The falling ball went through the shirt')
        assert.ok(Math.abs(m.ball.v.y - (vy - 9.81/hz)) < .00001, 'Restitution changed gravity')
        assert.ok(old.distanceTo(m.ball.p) < 11/hz, 'Unphysical step after a high control')
      }
      if (turn === 1) {
        for (let i = 0; i < 2 * hz; i++) {
          m.tick(1/hz, { ...neutral, x: sign, sprint: true })
          assert.equal(m.owner, p.i, 'Lost a high pass while sprinting into space')
        }
      }
      traps++
    }
  console.log(traps, 'chest rebounds, horizontal distances', closest.toFixed(3), 'to', farthest.toFixed(3), 'm')
}

// Vary height, heading and frame rate. Each curve ends on the release
// point and still has pace at release, ready for the physical flight.
let deliveries = 0
for (const size of [.94,1,1.03,1.08]) for (const angle of [-2.4,-1.2,0,1.6,2.8]) {
  const pos = new Vector3(4,0,5), dir = new Vector3(Math.sin(angle),0,Math.cos(angle))
  for (const [roll,wind] of [[true,rollWind],[false,throwWind],[false,rollWind]] as const) {
    for (const hz of [30,60,120]) {
      const from = pos.clone().addScaledVector(dir,.36).setY(1.14)
      const to = new Vector3(), result = new Vector3(), previous = from.clone()
      releasePoint(to,pos,dir,size,roll)
      const n = Math.ceil(hz*wind)
      for(let i=0;i<=n;i++){
        distributeBall(result,from,to,pos,dir,size,wind*(i/n-1),wind)
        assert.ok(result.y>=R && Number.isFinite(result.lengthSq()))
        if (i===0) assert.ok(result.distanceTo(from)<1e-8)
        if(i===n) {
          assert.ok(result.distanceTo(to)<1e-7)
          assert.ok(result.clone().sub(previous).dot(dir)*n/wind>4)
        }
        previous.copy(result)
      }
      deliveries++
    }
  }
}
console.log(deliveries,'keeper delivery paths')

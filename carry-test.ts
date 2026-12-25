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

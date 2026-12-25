/** Run with npx tsx tools/pass-grid.ts. No renderer, real Match, no position changes after kick. */
import assert from 'node:assert/strict'
import { Match, neutral } from '../src/match'
import { R } from '../src/play'
import type { Surface } from '../src/weather'
import { Vector3 } from 'three'

export function tryPass(
  dist: number, angle: number, initial: number, sideways: number, keep: boolean,
  surface: Surface, power: number, type: 'pass' | 'lob' | 'through' = 'pass', hz = 90,
) {
  const m = new Match(4, 1)
  const h = 1 / hz
  m.phase = 'play'
  m.surface = surface
  m.time = 2
  m.owner = m.control = m.lastTouch = 6
  m.possession = 0
  const dir = new Vector3(Math.cos(angle), 0, Math.sin(angle))
  const perp = new Vector3(-dir.z, 0, dir.x)
  for (const p of m.players) {
    p.pos.set(p.team ? 100 : 4, 0, p.i * 2.6 - 28)
    if (p.role) p.stun = 1e9
  }
  const r = m.players[9], p = m.holder
  r.stun = p.stun = 0
  p.pos.set(51, 0, 0).addScaledVector(dir, -dist / 2)
  r.pos.copy(p.pos).addScaledVector(dir, dist)
  p.face.copy(dir)
  r.vel.copy(dir).multiplyScalar(initial).addScaledVector(perp, sideways)
  r.face.copy(r.vel.lengthSq() > 0.01 ? r.vel : dir).normalize()
  m.ball.p.copy(p.pos).addScaledVector(dir, 0.5).setY(R)
  const input = { ...neutral, x: dir.x, z: dir.z }
  m.press(type, input, 'normal', power)
  const aimed = m.target === r.i
  while (m.owner >= 0 && m.time < 3) m.tick(h, input)
  const start = r.pos.clone(), time = m.time
  let step = 0, far = 0, face = 0, speed = 0, switchAway = 0, frames = 0
  while (m.owner < 0 && m.time - time < 4 && m.phase === 'play') {
    m.tick(h, keep ? input : neutral)
    if (m.control !== r.i && m.owner < 0) switchAway++
    const moved = (r.pos.x - start.x) * dir.x + (r.pos.z - start.z) * dir.z
    if (m.time - time < 0.48) step = moved
    far = Math.max(far, moved)
    face = r.face.dot(dir)
    speed = r.vel.dot(dir)
    frames++
  }
  return { aimed, caught: m.owner === r.i, step, far, face, speed, switchAway, frames }
}

if (process.argv[1]?.endsWith('pass-grid.ts')) {
  for (const type of ['pass','lob','through'] as const) for (const [start, side] of [[0,0],[3,0],[6,0],[0,5],[-3,0]]) {
    for (const keep of [true,false]) {
      const trials = []
      for (const dist of [6,12,19,29]) for (let deg = 0; deg < 360; deg += 45)
        for (const pitch of ['grass','soil'] as const) for (const power of [0.35,0.65,0.95])
          trials.push(tryPass(dist, deg*Math.PI/180, start, side, keep, pitch, power, type))
      const aimed = trials.filter(t => t.aimed)
      const label = [type,start,side,keep?'held':'free'].join(' ')
      assert.equal(aimed.length,trials.length,'Wrong outlet '+label)
      assert(aimed.every(t=>t.caught && !t.switchAway),'Failed transfer '+label)
      if(type==='pass') assert(aimed.every(t=>t.step<.08 && t.far<.52),'Failed to come short '+label)
      console.log(type,start,side,keep?'held':'free', 'aim',aimed.length,'caught',aimed.filter(t=>t.caught).length,
        'continued forward',aimed.filter(t=>t.step>0.08).length, 'mean step', (aimed.reduce((s,t)=>s+t.step,0)/aimed.length).toFixed(2),
        'worst', Math.max(...aimed.map(t=>t.far)).toFixed(2),'switched',aimed.filter(t=>t.switchAway).length)
    }
  }
}

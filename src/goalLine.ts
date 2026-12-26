import { Quaternion, Vector3 as V } from 'three'
import { R } from './play'
import { clearSpin, POST_Z, resolveWoodworkCollision, stepBallPhysics, type BallBody, type SpinState } from './matchPhysics'
import type { Surface } from './weather'

/** Locate the first boundary crossed by the entire ball during this tick.
 * Keep the integrated position for the net. Use the crossing point for
 * the decision, the restart location and the replay marker. */
export function crossLine(from: V, to: V, at: V): 'goal' | 'line' | 'side' | undefined {
  const right = to.x > 105 + R
  const end = right || to.x < -R
  const side = Math.abs(to.z) > 34 + R
  if (!end && !side) return
  const x = right ? 105 + R : -R
  const z = Math.sign(to.z) * (34 + R)
  const tx = end ? fraction(from.x, to.x, x) : Infinity
  const tz = side ? fraction(from.z, to.z, z) : Infinity
  at.lerpVectors(from, to, Math.min(tx, tz))
  if (tz < tx) return 'side'
  return Math.abs(at.z) < POST_Z - R && at.y <= 2.44 - R ? 'goal' : 'line'
}

function fraction(a: number, b: number, plane: number) {
  if (Math.abs(b - a) < 1e-9) return 1
  return Math.min(1, Math.max(0, (plane - a) / (b - a)))
}

const path: BallBody = { p: new V(), v: new V(), q: new Quaternion() }
const previous = new V(), crossing = new V()

/** At a glove or defender contact only, follow an independent copy of
 * the incoming shot. This affects its statistical attribution only. The
 * live ball is still free to miss, rebound or cross either line. */
export function headingIn(ball: BallBody, spin: SpinState, surface: Surface, attack: number) {
  path.p.copy(ball.p)
  path.v.copy(ball.v)
  path.q.copy(ball.q)
  const turns = { ...spin }
  for (let i = 0; i < 360 && attack * path.v.x > 0.05; i++) {
    previous.copy(path.p)
    stepBallPhysics(path, turns, 1 / 90, false, surface)
    // A grazing shot can still go in off the inside of the frame.
    if (resolveWoodworkCollision(path, previous)) clearSpin(turns)
    const result = crossLine(previous, path.p, crossing)
    if (result) return result === 'goal' && (path.p.x - 52.5) * attack > 0
  }
  return false
}

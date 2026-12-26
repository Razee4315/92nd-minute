import type { Vector3 } from 'three'
import { DRAG_K, GRAVITY } from './matchPhysics'
import weights from './calibration/flight.json'

// A compact inverse of the airborne integration step. Trained only on our
// integrator (tools/gpu/valley/flight.py). No runtime ML library or network.
// This estimates one initial impulse. The forward simulation, collisions,
// wind-up, spin decay and any knuckle are entirely independent of the aim.
const inputs = new Float64Array(5)
const first = new Float64Array(32)
const second = new Float64Array(32)
const output = new Float64Array(3)

function layer(k: number, x: Float64Array, y: Float64Array) {
  const [w, bias] = weights[k]
  let o = 0
  for (let i = 0; i < y.length; i++) {
    let v = bias[i]
    for (let j = 0; j < x.length; j++) v += x[j] * w[o++]
    y[i] = k < 2 ? Math.tanh(v) : v
  }
}

/**
 * Refine the launch velocity for a chord (dx,dy,dz) in metres. The return
 * value is the sign to use for the Magnus axis, fixed even if a square
 * cross initially travels backwards. Outside the fit's range, retain the
 * ordinary ballistic kick in out and let it fall short naturally.
 */
export function flightLaunch(
  out: Vector3, dx: number, dy: number, dz: number, speed: number, curve: number, top: number,
  liftLimit = 15,
): number | undefined {
  const distance = Math.hypot(dx, dz)
  if (distance < 1.5 || speed < 6 || speed > 36 || Math.abs(curve) > 12.5 ||
      top < -1.8 || top > 3.1 || dy < -2.2 || dy > 4.2) return
  const t = Math.expm1(DRAG_K * distance) / (DRAG_K * speed)
  const slope = dy * speed / distance
  if (t < 0.1 || t > 3 || Math.abs(slope) > 12) return
  inputs[0] = (speed - 21) / 15
  inputs[1] = (t - 1.55) / 1.45
  inputs[2] = (top - 0.65) / 2.45
  inputs[3] = (curve / 12.5) ** 2
  inputs[4] = slope / 12
  layer(0, inputs, first)
  layer(1, first, second)
  layer(2, second, output)
  const way = dx < -1e-4 ? -1 : 1
  const forward = speed + t * output[0]
  const up = slope + (GRAVITY * 0.5 + output[1]) * t
  const across = curve * t * output[2] * way
  if (forward < 4 || up > liftLimit || Math.hypot(forward, across, up) > 38) return
  out.set((dx * forward - dz * across) / distance, up, (dz * forward + dx * across) / distance)
  return way
}

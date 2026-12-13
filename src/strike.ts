import { Vector3 as V } from 'three'
import { ball, clamp, smooth, R } from './play'
// Longitudinal sections of the upper. Each row is z, half-width, bottom, top.
export const upper = [
  [-0.077, 0.004, -0.045, 0.024],
  [-0.072, 0.025, -0.061, 0.042],
  [-0.056, 0.04, -0.064, 0.056],
  [-0.025, 0.045, -0.065, 0.057],
  [0.002, 0.044, -0.066, 0.052],
  [0.035, 0.042, -0.065, 0.042],
  [0.069, 0.044, -0.064, 0.025],
  [0.105, 0.05, -0.064, 0.006],
  [0.135, 0.054, -0.064, -0.003],
  [0.165, 0.051, -0.063, -0.008],
  [0.187, 0.042, -0.059, -0.012],
  [0.202, 0.029, -0.054, -0.017],
  [0.21, 0.014, -0.047, -0.023],
  [0.212, 0, -0.035, -0.035],
]
export const tilt = -0.17
const side = new V(1, 0, 0)
export function section(row: number, angle: number) {
  const [z, w, b, h] = upper[row]
  const a = Math.sin(angle)
  return new V(Math.cos(angle) * w, (h + b) * 0.5 + (h - b) * 0.5 * Math.sign(a) * Math.abs(a) ** 0.74, z)
}
export const tip = new V()
for (let j = 0; j < upper.length; j++)
  for (let i = 0; i < 48; i++) {
    const v = section(j, (i * Math.PI) / 24).applyAxisAngle(side, tilt)
    if (v.z > tip.z) tip.copy(v)
  }
export const crush = (t: number) => 0.067 * (1 - smooth(Math.abs(t) / 0.009))
export const strike = ball(0).p
// Place the supporting plane of the toe exactly on the ball at t=0.
// World X backswing and follow-through remain independent of playback rate.
export function leftAnkle(t: number, scale: number) {
  const s = t < 0 ? 0.066 : 0.081
  const travel = s * 15.4 * Math.tanh(t / s)
  const lift = (t < 0 ? 0.37 : 0.29) * Math.sin((clamp(Math.abs(t) / 0.133) * Math.PI) / 2) ** 2
  return strike
    .clone()
    .add(
      new V(-R * (1 - crush(t)) - tip.z * scale + travel, lift - tip.y * scale, tip.x * scale - 0.45 * t),
    )
}

import { Vector3 } from 'three'
import { R, smooth } from './play'

// Seconds before release, forward, height and distance to the right.
// Measured in the keeper's turning frame. The last tangent is deliberately
// nonzero so the ball is already moving in the direction of distribution.
const overhead = [
  [-0.5, 0.36, 1.13, 0],
  [-0.405, 0.43, 1.22, 0.08],
  [-0.345, 0.30, 1.29, 0.35],
  [-0.285, -0.09, 1.32, 0.7],
  [-0.235, -0.35, 1.27, 0.73],
  [-0.185, -0.32, 1.36, 0.64],
  [-0.12, -0.21, 1.61, 0.53],
  [-0.065, -0.055, 1.82, 0.42],
  [-0.032, 0.135, 1.93, 0.355],
  [0, 0.45, 2.01, 0.305],
]
const underarm = [
  [-0.28, 0.36, 1.13, 0],
  [-0.222, 0.43, 0.88, 0.21],
  [-0.17, 0.295, 0.51, 0.49],
  [-0.13, 0.21, 0.33, 0.54],
  [-0.08, 0.285, 0.225, 0.415],
  [-0.04, 0.415, 0.145, 0.30],
  [0, 0.66, R, 0.16],
]
const end = (roll: boolean) => (roll ? underarm : overhead).at(-1)!

export function releasePoint(out: Vector3, position: Vector3, forward: Vector3, scale: number, roll: boolean) {
  const [, ahead, height, right] = end(roll)
  out.copy(position).addScaledVector(forward, ahead * scale)
  out.x -= forward.z * right * scale
  out.z += forward.x * right * scale
  out.y = roll ? R : height * scale
}

function sample(path: number[][], i: number, c: number, t: number) {
  const a = path[Math.max(0, i - 1)], b = path[i], d = path[i + 1], e = path[Math.min(path.length - 1, i + 2)]
  const span = d[0] - b[0]
  const u = (t - b[0]) / span, v = 1 - u
  const before = span * (d[c] - a[c]) / (d[0] - a[0]), after = span * (e[c] - b[c]) / (e[0] - b[0])
  return b[c] * v * v * (1 + 2 * u) + d[c] * u * u * (1 + 2 * v) + u * v * (v * before - u * after)
}

/** Follow the hand round the outside of the body, including on a replay. */
export function distributeBall(out: Vector3, from: Vector3, to: Vector3, position: Vector3, forward: Vector3,
  scale: number, time: number, wind: number) {
  const roll = to.y < 0.4
  const path = roll ? underarm : overhead
  const t = Math.max(path[0][0], Math.min(0, time * (-path[0][0] / wind)))
  let i = 0
  while (i < path.length - 2 && path[i + 1][0] < t) i++
  const right = sample(path, i, 3, t) * scale
  out.copy(position).addScaledVector(forward, sample(path, i, 1, t) * scale)
  out.x -= forward.z * right
  out.z += forward.x * right
  out.y = sample(path, i, 2, t) * scale
  out.lerp(from, 1 - smooth((time + wind) / 0.08))
  // Correct any remaining difference between face and aim without
  // stopping at the release point or rolling through the ground.
  const [, x, y, z] = end(roll)
  const w = smooth((time + 0.08) / 0.08)
  out.x += (to.x - position.x - (forward.x * x - forward.z * z) * scale) * w
  out.z += (to.z - position.z - (forward.z * x + forward.x * z) * scale) * w
  out.y = Math.max(R, out.y + (to.y - y * scale) * w)
}

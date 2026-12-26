import { Euler, MathUtils, Vector3 as V, Quaternion as Q } from 'three'
import { smooth, R } from './play'
import { strike, crush } from './strike'

// Time in seconds. Monotone Hermite tangents keep a planted interval flat
// while allowing a fast, continuous swing through the contact sample.
export function pose(t: number, keys: number[][]) {
  let i = 0
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++
  const a = keys[i],
    b = keys[i + 1],
    d = b[0] - a[0]
  const u = MathUtils.clamp((t - a[0]) / d, 0, 1)
  function tangent(j: number, k: number) {
    const l = keys[j - 1],
      m = keys[j],
      r = keys[j + 1]
    if (!l || !r) return 0
    const x = (m[k] - l[k]) / (m[0] - l[0]),
      y = (r[k] - m[k]) / (r[0] - m[0])
    return x * y <= 0 ? 0 : (2 * x * y) / (x + y)
  }
  return a
    .slice(1)
    .map(
      (v, k) =>
        MathUtils.lerp(v, b[k + 1], smooth(u)) +
        d * u * (1 - u) * ((1 - u) * tangent(i, k + 1) - u * tangent(i + 1, k + 1)),
    )
}

// Project the open instep onto the compressed surface of the ball.
// Foot vertices are relative to the ankle in the unposed skeleton.
export function contact(
  points: V[],
  scale: number,
  side: number,
  yaw: number,
  pitch: number,
  height: number,
  lateral: number,
  compression = 0,
  upFraction = 0,
) {
  const q = new Q().setFromEuler(new Euler(pitch, yaw * side, 0, 'YXZ'))
  // The contact normal follows the outgoing impulse. Transform the same
  // volume-preserving ellipsoid that matchBall draws into the striker's
  // coordinate frame, including the elevation of a lifted ball.
  const ix = 1 / (1 - compression) ** 2, iz = 1 - compression
  const sin = upFraction, cos = Math.sqrt(Math.max(0, 1 - sin * sin))
  const a = ix * cos * cos + iz * sin * sin
  const cross = (ix - iz) * sin * cos
  const v = new V()
  let reach = 0
  for (const point of points) {
    v.copy(point).multiplyScalar(scale).applyQuaternion(q)
    const x = v.x + side * lateral
    const y = v.y + height - R
    const d = a * (R * R - iz * x * x) - ix * iz * y * y
    if (d >= 0) reach = Math.max(reach, v.z + (cross * y + Math.sqrt(d)) / a)
  }
  return -reach
}
export const finishCrush = crush(0)
export function finishPose(t: number, contactX: number, sole: number) {
  // Offsets in pitch coordinates, measured from the shot point.
  // Pelvis X, Z, height, opening, chest turn, forward flexion, side lean.
  const [x, z, h, hips, chest, bend, bank] = pose(t, [
    [-0.68, -3.44, 0.25, 0.82, 0, 0, 0.23, 0],
    [-0.45, -2.46, 0.2, 0.79, -0.1, 0.14, 0.21, -0.04],
    [-0.29, -1.78, 0.12, 0.75, -0.17, 0.26, 0.26, 0.04],
    [-0.19, -1.28, 0.16, 0.81, 0.18, 0.38, 0.22, 0.08],
    [-0.12, -0.94, 0.19, 0.78, 0.42, 0.53, 0.23, 0.13],
    [-0.055, -0.747, 0.18, 0.708, 0.23, 0.49, 0.33, 0.18],
    [0, -0.56, 0.155, 0.764, -0.18, 0.3, 0.43, 0.17],
    [0.055, -0.328, 0.165, 0.775, -0.53, 0.02, 0.42, 0.12],
    [0.12, -0.058, 0.195, 0.8, -0.68, -0.34, 0.34, 0.02],
    [0.24, 0.46, 0.24, 0.782, -0.32, -0.44, 0.22, -0.08],
    [0.35, 0.88, 0.41, 0.735, 0.04, -0.22, 0.27, -0.08],
    [0.54, 1.55, 0.65, 0.82, 0.14, 0.14, 0.21, 0.04],
  ])
  const [lx, lz, ly, lp, open] = pose(t, [
    [-0.68, -3.51, 0.09, 0.22, 0.64, 0],
    [-0.45, -2.59, 0.02, 0.31, 0.75, 0.02],
    [-0.335, -1.73, 0.045, sole, 0, 0],
    [-0.245, -1.73, 0.045, sole, 0, 0],
    [-0.185, -1.71, 0.017, 0.28, 0.99, 0.155],
    [-0.12, -1.53, -0.045, 0.616, 1.36, 0.28],
    [-0.09, -1.36, -0.068, 0.655, 1.33, 0.32],
    [-0.055, -1.04, -0.06, 0.434, 0.89, 0.37],
    [-0.023, contactX - 0.36, -0.015, 0.215, 0.22, 0.4],
    [0, contactX, 0.045, 0.143, -0.09, 0.4],
    [0.024, contactX + 0.367, 0.109, 0.178, -0.16, 0.31],
    [0.065, 0.276, 0.221, 0.37, -0.25, 0.12],
    [0.12, 0.59, 0.3, 0.65, -0.21, -0.19],
    [0.18, 0.787, 0.242, 0.518, 0.05, -0.23],
    [0.285, 0.94, 0.198, sole, 0, -0.06],
    [0.36, 0.94, 0.198, sole, 0, -0.06],
    [0.48, 1.025, 0.322, 0.427, 1.17, 0],
    [0.55, 1.2, 0.55, 0.49, 1.17, 0],
  ])
  const [rx, rz, ry, rp] = pose(t, [
    [-0.68, -3.52, 0.29, 0.32, 0.38],
    [-0.5, -2.53, 0.297, sole, 0],
    [-0.415, -2.53, 0.297, sole, 0],
    [-0.31, -2.285, 0.29, 0.42, 1.08],
    [-0.25, -1.697, 0.32, 0.334, 0.61],
    [-0.12, -0.645, 0.277, 0.235, -0.24],
    [-0.062, -0.353, 0.25, sole, 0],
    [0.064, -0.353, 0.25, sole, 0],
    [0.166, -0.259, 0.263, 0.268, 0.78],
    [0.26, 0.06, 0.427, 0.491, 1.35],
    [0.35, 0.531, 0.61, 0.395, 0.85],
    [0.48, 1.53, 0.727, sole, 0],
    [0.55, 1.53, 0.727, sole, 0],
  ])
  // Upper arm drive, elbow lift and forearm recovery alternate on the approach.
  const [drive, lift, curl] = pose(t, [
    [-0.65, 0.54, 0.2, 0.4],
    [-0.46, -0.59, 0.08, 0.86],
    [-0.295, 0.67, 0.18, 0.76],
    [-0.18, 0.89, 0.48, 0.22],
    [-0.08, 0.86, 0.69, 0.08],
    [0, 0.72, 0.55, 0.18],
    [0.105, -0.28, 0.31, 0.29],
    [0.21, -0.87, 0.14, 0.8],
    [0.36, -0.48, 0.06, 0.87],
    [0.53, 0.54, 0.2, 0.4],
  ])
  const point = (a: number, b: number, c: number) => new V(strike.x + a, c, strike.z + b)
  return {
    weight: smooth((t + 0.65) / 0.18) * (1 - smooth((t - 0.35) / 0.18)),
    root: point(x, z, 0),
    h,
    hips,
    chest,
    bend: bend + 0.11,
    bank,
    drive,
    lift,
    curl,
    feet: [
      { goal: point(lx, lz, ly), pitch: lp, yaw: open },
      { goal: point(rx, rz, ry), pitch: rp, yaw: 0.12 },
    ],
    release: smooth((t + 0.016) / 0.26),
    spread: smooth((t + 0.36) / 0.19) * (1 - smooth((t - 0.12) / 0.24)),
  }
}

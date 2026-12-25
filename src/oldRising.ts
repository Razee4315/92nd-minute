// How a man gets up out of a slide: he sits up over the hand beside his hip, sets the front boot down close to
// him, lifts his hips on those two, brings the folded leg back underneath him and comes up off the front boot.
// Lengths are for a body of standard height, seen from his feet, with the side of the folded leg counted outwards.

export type Rising = {
  /** Height of the hips and how far they are ahead. */
  hips: number
  ahead: number
  /** Trunk forward, and over towards the hand he leans on. */
  bow: number
  tip: number
  /** The front boot, then the folded one: ahead, outwards and up. */
  front: number
  back: number
  backOut: number
  backUp: number
  /** The knee of the folded leg: ahead and outwards. */
  knee: number
  kneeOut: number
  /** The hand on the turf. */
  hand: number
}
/** Seconds after his hips have come to rest at which each of them is put down for good. */
export const frontDown = 0.1, handDown = 0.12, backDown = 0.38

//     time   hips  ahead    bow    tip  front   back backOut backUp knee kneeOut hand
const keys = [
  [0.00, 0.115, 0.02, -0.50, 0.32, 0.80, 0.30, -0.02, 0.12, 0.20, 0.41, -0.62],
  [0.06, 0.140, 0.02, -0.28, 0.44, 0.62, 0.30, -0.04, 0.12, 0.27, 0.39, -0.36],
  [0.12, 0.215, 0.03, -0.06, 0.66, 0.42, 0.29, -0.05, 0.12, 0.30, 0.37, -0.12],
  [0.19, 0.345, 0.07, 0.12, 0.74, 0.36, 0.27, -0.05, 0.12, 0.30, 0.36, -0.12],
  [0.24, 0.465, 0.11, 0.36, 0.42, 0.34, 0.19, -0.04, 0.12, 0.30, 0.34, -0.12],
  [0.28, 0.550, 0.13, 0.50, 0.22, 0.34, 0.03, 0.02, 0.13, 0.29, 0.29, -0.10],
  [0.32, 0.610, 0.15, 0.56, 0.10, 0.34, -0.14, 0.09, 0.14, 0.22, 0.22, -0.08],
  [0.37, 0.670, 0.15, 0.52, 0.02, 0.34, -0.26, 0.13, 0.13, 0.15, 0.18, -0.04],
  [0.46, 0.780, 0.12, 0.34, 0.00, 0.32, -0.28, 0.12, 0.13, 0.10, 0.16, 0.00],
  [0.58, 0.870, 0.05, 0.14, 0.00, 0.28, -0.20, 0.12, 0.12, 0.10, 0.15, 0.00],
  [0.75, 0.900, 0.00, 0.06, 0.00, 0.24, -0.10, 0.12, 0.11, 0.10, 0.15, 0.00],
]
const slope = (c: number, i: number) => i <= 0 || i >= keys.length - 1 ? 0 : (keys[i + 1][c] - keys[i - 1][c]) / (keys[i + 1][0] - keys[i - 1][0])
/** One curve through the keys without a corner in it. */
function at(c: number, t: number) {
  if (t <= keys[0][0]) return keys[0][c]
  let i = 0
  while (i < keys.length - 2 && t >= keys[i + 1][0]) i++
  const span = keys[i + 1][0] - keys[i][0], u = (t - keys[i][0]) / span
  if (u >= 1) return keys[i + 1][c]
  const u2 = u * u, u3 = u2 * u
  return keys[i][c] * (2 * u3 - 3 * u2 + 1) + slope(c, i) * span * (u3 - 2 * u2 + u) +
    keys[i + 1][c] * (3 * u2 - 2 * u3) + slope(c, i + 1) * span * (u3 - u2)
}
export function rising(t: number, out: Rising) {
  out.hips = at(1, t)
  out.ahead = at(2, t)
  out.bow = at(3, t)
  out.tip = at(4, t)
  out.front = at(5, t)
  out.back = at(6, t)
  out.backOut = at(7, t)
  out.backUp = at(8, t)
  out.knee = at(9, t)
  out.kneeOut = at(10, t)
  out.hand = at(11, t)
}

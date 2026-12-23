import { Vector3 as V, Quaternion, MathUtils } from 'three'
import match from '../data/goal.json'
export const start = -13.2,
  finish = 1.8,
  R = 0.11
export const slideDuration = 0.58
export const pitch = ([x, z, h = 0]: number[], mirror = false) =>
  new V(
    (mirror ? 120 - x : x) * 0.875,
    h ? (h * 2.44) / 2.67 : R,
    (mirror ? 40 - z : z - 40) * 0.85,
  )
export const clamp = (n: number) => MathUtils.clamp(n, 0, 1)
export const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n))
export const passes = match.events.filter((e) => e.type === 'Pass' && e.t >= start)
export const shot = match.shot
const middle = pitch(passes[1].end!).lerp(pitch(passes[2].start), 0.5)
// Coalesce receipt and release annotations for both first-time contacts.
export const hits = [
  { t: -13.204, p: pitch([22.4, 67.4]), id: 20, side: 1 },
  { t: -12.274, p: pitch([27.1, 60.6]), id: 20, side: -1 },
  { t: -9.761, p: pitch([43.4, 48]), id: 20, side: 1 },
  { t: passes[0].t, p: pitch(passes[0].start), id: 20, side: 1 },
  { t: passes[0].t + passes[0].duration!, p: pitch(passes[0].end!), id: 21, side: 1 },
  { t: passes[1].t, p: pitch(passes[1].start), id: 21, side: 1 },
  { t: -1.498, p: middle, id: 18, side: -1 },
  { t: 0, p: pitch(shot.start), id: 10, side: -1 },
  { t: shot.duration, p: pitch(shot.end), id: 0, side: 0 },
]
type State = { p: V; v: V; q: Quaternion }
const dt = 1 / 240,
  up = new V(0, 1, 0)
export function advance(s: State, h: number, spin: number, net = false, sideways = 0) {
  const { p, v, q } = s
  const ground = p.y <= R + 0.000001 && v.y <= 0
  const a = v.clone().multiplyScalar(-0.013 * v.length())
  if (ground) a.addScaledVector(v.clone().normalize(), -Math.min(0.95, v.length() / h))
  else {
    a.y -= 9.81
    a.z += sideways
  }
  if (net && p.x > 106.68) {
    a.x -= 310 * (p.x - 106.68) + 19 * v.x
    a.z -= 12 * v.z
    a.y -= 7 * v.y
  }
  p.addScaledVector(v, h).addScaledVector(a, h * h * 0.5)
  v.addScaledVector(a, h)
  if (p.y < R) {
    p.y = R
    v.y = v.y < -0.85 ? -v.y * 0.48 : 0
    v.x *= 0.965
    v.z *= 0.965
  }
  const axis = up.clone().cross(v)
  const angle = ((axis.length() * h) / R) * (ground ? 1 : spin)
  q.premultiply(new Quaternion().setFromAxisAngle(axis.normalize(), angle))
}
function flight(i: number, loft: number) {
  const { p, t } = hits[i],
    next = hits[i + 1],
    duration = next.t - t
  const initial = next.p.clone().sub(p).divideScalar(duration)
  initial.y = loft
  function integrate(v: V, save?: State[]) {
    const s = { p: p.clone(), v: v.clone(), q: rotation.clone() }
    for (let j = 0; j * dt < duration - 1e-9; j++) {
      if (save) save.push({ p: s.p.clone(), v: s.v.clone(), q: s.q.clone() })
      advance(s, Math.min(dt, duration - j * dt), 0.24)
    }
    return s
  }
  for (let j = 0; j < 12; j++) {
    const error = next.p.clone().sub(integrate(initial).p)
    if (t !== 0) error.y = 0
    initial.addScaledVector(error, 1 / duration)
  }
  const frames: State[] = [],
    end = integrate(initial, frames)
  rotation = end.q
  frames.push(end)
  if (hits[i].t === 0) {
    for (let j = 0; j < 280; j++) {
      const s = frames.at(-1)!
      const copy = { p: s.p.clone(), v: s.v.clone(), q: s.q.clone() }
      advance(copy, dt, 0.24, true)
      frames.push(copy)
    }
  }
  return { frames, initial, duration }
}
let rotation = new Quaternion()

export function ball(t: number) {
  let i = 0
  while (i < flights.length - 1 && hits[i + 1].t <= t) i++
  const { frames, duration } = flights[i]
  let f = Math.max(0, t - hits[i].t) / dt
  if (hits[i].t === 0 && f >= duration / dt) f = Math.ceil(duration / dt) + (t - duration) / dt
  else if (f > Math.floor(duration / dt)) f = Math.floor(f) + (f % 1) / ((duration / dt) % 1)
  const a = frames[Math.floor(f)],
    b = frames[Math.ceil(f)]
  return {
    p: a.p.clone().lerp(b.p, f % 1),
    v: a.v.clone().lerp(b.v, f % 1),
    q: a.q.clone().slerp(b.q, f % 1),
  }
}
// Routes are ground coordinates in metres, +X attacking, +Z right.
type Key = [number, number, number]
export type Player = { id: number; height: number; path: Key[] }
export const players: Player[] = []
export function playerHeight(number: number) {
  return players.find((p) => p.id === number)?.height ?? 1.8 + 0.05 * Math.sin(number)
}

// One overhead arc for the simulation and both wrists. Time zero is release.
export function throwCenter(out: V, at: V, facing: V, scale: number, time: number) {
  const u = smooth((time + 0.16) / 0.31)
  return out
    .copy(at)
    .addScaledVector(facing, (-0.19 + u * 0.85) * scale)
    .setY((1.99 + 0.07 * Math.sin(Math.PI * u) - 0.23 * u) * scale)
}
/** Before a throw the ball waits behind the head, on bent elbows. Only drawn: the match releases it as above. */
export function throwLoad(out: V, facing: V, scale: number, time: number) {
  const w = 1 - smooth((time + 0.25) / 0.2)
  out.y -= 0.17 * scale * w
  return out.addScaledVector(facing, -0.13 * scale * w)
}
function route(id: number, height: number, index: number, path: Key[], end: Key) {
  if (index >= 0) {
    const p = pitch(shot.freeze_frame[index].location)
    path.push([0, p.x, p.z])
  }
  path.push(end)
  players.push({ id, height, path })
}
route(
  20,
  1.78,
  10,
  [
    [-13.204, 19.22, 23.45],
    [-12.274, 23.3, 17.8],
    [-9.761, 37.55, 7],
    [-6.623, 60.43, -2.42],
    [-4, 75, -1],
  ],
  [2, 98, 1],
)
route(
  21,
  1.88,
  -1,
  [
    [-13.2, 31, -7],
    [-8, 63, -16],
    [-5.097, 79.52, -20.35],
    [-2.727, 84.51, -15.98],
    [0, 89, -14],
  ],
  [2, 92, -12],
)
route(
  18,
  1.7,
  11,
  [
    [-13.2, 18, -18],
    [-7, 57, -24],
    [-3, 86, -20],
    [-1.498, 95.42, -17.42],
  ],
  [2, 103, -20],
)
route(
  10,
  1.69,
  -1,
  [
    [-13.2, 26, 8],
    [-8, 54, 6],
    [-4, 73, 3],
    [-1.6, 84, -1],
    [0, 91.15, -2.08],
    [0.8, 94, -1],
  ],
  [2, 98, 3],
)
route(
  3,
  1.94,
  7,
  [
    [-13.2, 13, 26],
    [-7, 53, 16],
    [-3, 81, 8.5],
  ],
  [2, 103, 2],
)
route(
  4,
  1.84,
  8,
  [
    [-13.2, 25, 28],
    [-6, 61, 16.6],
  ],
  [2, 99, 8],
)
route(
  9,
  1.82,
  9,
  [
    [-13.2, 48, -2],
    [-6, 76, -8],
    [-2, 90, -6.9],
  ],
  [2, 101, -6],
)
route(
  5,
  1.89,
  -1,
  [
    [-13.2, 16, 29],
    [-6, 43, 9],
    [0, 66, 4],
  ],
  [2, 69, 4],
)
route(
  8,
  1.71,
  -1,
  [
    [-13.2, 21, -3],
    [-7, 45, -6],
    [0, 73, -9],
  ],
  [2, 78, -9],
)
route(
  23,
  1.82,
  -1,
  [
    [-13.2, 10, -7],
    [0, 49, -4],
  ],
  [2, 53, -4],
)
route(
  1,
  1.87,
  -1,
  [
    [-13.2, 3, 1],
    [0, 19, 1],
  ],
  [2, 18, 1],
)
route(
  -1,
  1.85,
  0,
  [
    [-13.2, 97, 2],
    [-7, 101, -1],
    [-2, 103, -3],
  ],
  [0.22, 104.23, -1.15],
)
players.at(-1)!.path.push([0.94, 104.65, -2.45], [2, 104.7, -2.68])
route(
  -12,
  1.74,
  1,
  [
    [-13.2, 32, 21],
    [-11.294, 36.58, 16.58],
    [-9.761, 37.95, 8.28],
    [-6, 61, -4],
    [-3.032, 83.56, -14.03],
  ],
  [2, 95, -8],
)
route(
  -16,
  1.78,
  2,
  [
    [-13.2, 28, 26],
    [-8, 42, 10.5],
    [-4, 68, 1],
  ],
  [2, 91, 0],
)
route(
  -2,
  1.73,
  3,
  [
    [-13.2, 46, -17],
    [-7, 69, -14],
    [-3, 89, -12],
  ],
  [2, 101, -7],
)
route(
  -6,
  1.8,
  4,
  [
    [-13.2, 48, -6],
    [-6, 75, -5],
    [-2, 90, -4.6],
  ],
  [2, 99, -1],
)
route(
  -8,
  1.83,
  5,
  [
    [-13.2, 37, 1],
    [-7, 66, 3],
    [-2, 90, 0],
  ],
  [2, 99, 0],
)
route(
  -19,
  1.72,
  6,
  [
    [-13.253, 23.19, 16.92],
    [-12.274, 24.5, 17.58],
    [-10, 35, 14],
    [-5, 70, 6],
  ],
  [2, 101, 3],
)
route(
  -7,
  1.87,
  -1,
  [
    [-13.2, 12, 9],
    [0, 52, 10],
  ],
  [2, 54, 11],
)
route(
  -10,
  1.8,
  -1,
  [
    [-13.2, 20, -15],
    [0, 67, -15],
  ],
  [2, 70, -16],
)
route(
  -20,
  1.82,
  -1,
  [
    [-13.2, 10, 24],
    [0, 62, 16],
  ],
  [2, 66, 16],
)
function slope(a: Key, b: Key, k: number) {
  return (b[k] - a[k]) / (b[0] - a[0])
}
function track({ path }: Player, t: number) {
  let i = 0
  while (i < path.length - 2 && path[i + 1][0] < t) i++
  const a = path[i],
    b = path[i + 1],
    d = b[0] - a[0],
    u = (t - a[0]) / d
  function component(k: number) {
    const m = slope(a, b, k)
    const s = i ? (slope(path[i - 1], a, k) + m) * 0.5 : m
    const e = i + 2 < path.length ? (slope(b, path[i + 2], k) + m) * 0.5 : m
    return a[k] + u * d * (s + u * (3 * m - 2 * s - e + u * (s + e - 2 * m)))
  }
  return new V(component(1), 0, component(2))
}
// Integrate a smooth change of velocity from each individual reaction
// time. This preserves every route through the freeze frame.
export const reaction = (id: number) =>
  id === 10 ? 0.56 : id === 20 ? 0.81 : 0.73 + 0.046 * (Math.abs(id * 7) % 6)
export function position(p: Player, t: number) {
  const start = reaction(p.id),
    elapsed = t - start
  if (elapsed <= 0 || Math.abs(p.id) === 1) return track(p, t)
  const origin = track(p, start)
  const initial = track(p, start + 0.001)
    .sub(track(p, start - 0.001))
    .multiplyScalar(500)
  const target = new V()
  if (p.id === 10) target.set(1.08, 0, 6.78)
  else if (p.id > 0) {
    const meet =
      p.id === 4 ? new V(96.4, 0, 4.3) : p.id === 20 ? new V(95.5, 0, 5.8) : new V(95, 0, 3.6)
    target
      .copy(meet)
      .sub(origin)
      .setLength(4.1 + 0.37 * (p.id % 6))
  }
  const ramp =
    p.id < 0
      ? 0.54 + 0.03 * (-p.id % 4)
      : p.id === 10
        ? 0.96
        : Math.max(0.85, initial.distanceTo(target) / 6.5)
  const u = clamp(elapsed / ramp)
  const blend = ramp * u ** 3 * (1 - 0.5 * u) + Math.max(0, elapsed - ramp)
  return origin.addScaledVector(initial, elapsed - blend).addScaledVector(target, blend)
}
export const velocity = (p: Player, t: number) =>
  position(p, t + 0.01)
    .sub(position(p, t - 0.01))
    .multiplyScalar(50)

// Estimated dribble touches follow the ground track between event tags.
for (const [t, id, side] of [
  [-11.08, 20, 1],
  [-8.72, 20, -1],
  [-7.66, 20, 1],
  [-3.96, 21, 1],
]) {
  const player = players.find((p) => p.id === id)!
  const dir = velocity(player, t).normalize()
  const p = position(player, t)
    .addScaledVector(dir, 0.48)
    .addScaledVector(dir.clone().cross(up), side * 0.105)
    .setY(R)
  hits.push({ t, id, p, side })
}
hits.sort((a, b) => a.t - b.t)
export const flights = hits
  .slice(0, -1)
  .map(({ t }, i) =>
    flight(
      i,
      t === 0 ? 4.8 : t === passes[0].t ? 0.87 : t === passes[1].t ? 0.46 : t === -1.498 ? 0.68 : 0,
    ),
  )

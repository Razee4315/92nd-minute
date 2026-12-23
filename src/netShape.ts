import type { Weather } from './weather'

// How the goal net hangs and moves, free of three.js so the tests can share it. src/goalNet.ts
// draws it. Goal space, in metres: x is the depth behind the goal line, y is up, z runs from post
// to post. Both goals use the same space; the one at x = 0 is simply turned to face the other way.
//
// Movement has three parts. The pocket is wherever the ball leans on the net, worked out from the
// ball itself, so the two always meet. The swing is a sum of a few fixed shapes whose amounts
// change with time after a hit. The breeze uses the same shapes. Shapes and amounts come from a
// cloth simulation (tools/gpu/net) when its file is there, and from plain sines when it is not.

export const netDepth = 1.8
export const netHeight = 2.44
export const netHalf = 3.66
/** Squares of about 12 cm: depth, height, width. */
export const cells = [15, 20, 60] as const
/** From the middle of the ball to the middle of a cord it touches. */
const reach = 0.112
const [NX, NY, NZ] = cells
const clamp = (n: number, a = 0, b = 1) => (n < a ? a : n > b ? b : n)
const conditions = { sunny: 0, rain: 1, snow: 2 } as const
export const conditionOf = (weather: Weather) => conditions[weather]

// ---- knots
const cellList: number[] = []
const lookup = new Int32Array((NX + 1) * (NY + 1) * (NZ + 1)).fill(-1)
const place = (a: number, b: number, c: number) => a + (NX + 1) * (b + (NY + 1) * c)
for (let c = 0; c <= NZ; c++)
  for (let b = 0; b <= NY; b++)
    for (let a = 0; a <= NX; a++)
      if (a === NX || b === NY || c === 0 || c === NZ) {
        lookup[place(a, b, c)] = cellList.length / 3
        cellList.push(a, b, c)
      }
/** Depth, height and width step of every knot, in the order the simulation writes them. */
export const knotCells = Int16Array.from(cellList)
export const knotCount = knotCells.length / 3
/** Index of the knot at a step, or -1. */
export const knotAt = (a: number, b: number, c: number) => lookup[place(a, b, c)]
/** Knots at z >= 0. Shapes are stored for these; the others mirror them. */
export const halfCount = (() => {
  let n = 0
  for (let i = 0; i < knotCount; i++) if (knotCells[i * 3 + 2] >= NZ / 2) n++
  return n
})()
/** Knots are ordered across the goal, so the right half is the last `halfCount` of them. */
export const halfIndex = new Int16Array(knotCount)
export const halfSide = new Int8Array(knotCount)
for (let i = 0; i < knotCount; i++) {
  const c = knotCells[i * 3 + 2]
  const right = c >= NZ / 2
  halfSide[i] = right ? 1 : -1
  halfIndex[i] = (right ? i : knotAt(knotCells[i * 3], knotCells[i * 3 + 1], NZ - c)) - (knotCount - halfCount)
}
/** 0 where the net is tied, 1 about 40 cm away. The same sum as in analyse.py. */
export const slackness = new Float32Array(knotCount)
for (let i = 0; i < knotCount; i++) {
  const x = (knotCells[i * 3] / NX) * netDepth
  const y = (knotCells[i * 3 + 1] / NY) * netHeight
  const z = Math.abs(knotCells[i * 3 + 2] / NZ - 0.5) * 2 * netHalf
  const ground = knotCells[i * 3 + 1] === NY ? 9 : y
  slackness[i] = 1 - Math.exp(-Math.min(x, ground, Math.hypot(netDepth - x, netHeight - y) + netHalf - z) / 0.16)
}

export type Hit = {
  panel: 'back' | 'roof' | 'side'
  /** Place on the panel: z and height, z and depth, or depth and height. z is never negative here. */
  a: number
  b: number
  speed: number
  /** Degrees off the straight way in: across for the back, off the side net, or upward. */
  angle: number
  /** The hit was at negative z, so left and right change places. */
  mirrored: boolean
}
export type NetData = {
  shapes: number
  /** Movement of the right half for one unit of each shape: shapes x halfCount x 3. */
  half: Float32Array
  /** 1 when a shape is the same on both sides, -1 when it is opposite. */
  parity: Int8Array
  /** Where every knot hangs: dry, wet, under snow. */
  rest: Float32Array[]
  /** Width and roundness of the pocket round the ball. */
  fall: [width: number, power: number]
  /** Seconds after which a hit has died away. */
  lasts: number
  swing(hit: Hit, condition: number, age: number, out: Float32Array): void
  breeze(condition: number, time: number, wind: number, out: Float32Array): void
}

// ---- without the simulation
function hang(sag: number) {
  const out = new Float32Array(knotCount * 3)
  for (let i = 0; i < knotCount; i++) {
    const a = knotCells[i * 3], b = knotCells[i * 3 + 1], c = knotCells[i * 3 + 2]
    const u = a / NX, v = b / NY, side = (c / NZ) * 2 - 1
    const middle = 1 - side * side
    const loose = Math.sin(Math.PI * u)
    const eave = 0.03 * sag * loose
    const low = Math.min(1, v / 0.08)
    const rope = netHeight - 0.08 * sag * middle
    let x = u * (netDepth - 0.06 * sag * middle), y: number, z = side * netHalf
    if (b === NY) {
      const span = clamp((1 - Math.abs(side)) / 0.18)
      y = netHeight - (netHeight - rope) * u - eave - 0.17 * sag * loose * span * (2 - span)
      z = side * (netHalf - eave)
    } else if (a === NX) {
      x = netDepth - 0.06 * sag * middle * low
      y = v * rope
    } else {
      y = v * (netHeight - eave)
      z = side * (netHalf - eave * low)
    }
    out.set([x, y, z], i * 3)
  }
  return out
}

type Panel = Hit['panel']
/** [panel, parity, waves across, waves the other way, swings a second] */
const sines: [Panel, 1 | -1, number, number, number][] = [
  ['back', 1, 0.5, 1, 1.7], ['back', -1, 1, 1, 2.1], ['back', 1, 1.5, 1, 2.6], ['back', -1, 2, 1, 3.1], ['back', 1, 2.5, 1, 3.7], ['back', -1, 3, 1, 4.3],
  ['back', 1, 0.5, 2, 3.3], ['back', -1, 1, 2, 3.6], ['back', 1, 1.5, 2, 4.1],
  ['roof', 1, 0.5, 1, 2.3], ['roof', -1, 1, 1, 2.8], ['roof', 1, 1.5, 1, 3.4],
  ['side', 1, 1, 1, 2.5], ['side', -1, 1, 1, 2.7],
]
/** Height profile of the back net. Its top rope gives a little, so it does not come back to 0. */
const upright = (v: number, waves: number) => (waves === 1 ? Math.sin(Math.PI * 0.87 * v) : Math.sin(Math.PI * 2 * v))
function profile([panel, parity, across, other]: (typeof sines)[number], a: number, b: number) {
  const wave = (z: number) => (parity > 0 ? Math.cos(Math.PI * across * z) : Math.sin(Math.PI * across * z))
  if (panel === 'back') return wave(a / netHalf) * upright(b / netHeight, other)
  if (panel === 'roof') return wave(a / netHalf) * Math.sin((Math.PI * b) / netDepth)
  return Math.sin((Math.PI * a) / netDepth) * Math.sin(Math.PI * 0.9 * (b / netHeight))
}

export function codedNet(): NetData {
  const half = new Float32Array(sines.length * halfCount * 3)
  const first = knotCount - halfCount
  sines.forEach((shape, k) => {
    const [panel] = shape
    for (let h = 0; h < halfCount; h++) {
      const i = first + h
      const a = knotCells[i * 3], b = knotCells[i * 3 + 1], c = knotCells[i * 3 + 2]
      const x = (a / NX) * netDepth, y = (b / NY) * netHeight, z = ((c / NZ) * 2 - 1) * netHalf
      const at = (k * halfCount + h) * 3
      if (panel === 'back') {
        if (a === NX) half[at] = profile(shape, z, y)
        // The roof is tied to the same rope and is drawn back with it.
        else if (b === NY) {
          const pull = profile(shape, z, netHeight) * (a / NX)
          half[at] = pull
          half[at + 1] = 0.5 * pull * Math.sin((Math.PI * a) / NX)
        }
      } else if (panel === 'roof') {
        if (b === NY) half[at + 1] = profile(shape, z, x)
      } else if (c === NZ && a < NX) half[at + 2] = profile(shape, x, y)
    }
  })
  return {
    shapes: sines.length,
    half,
    parity: Int8Array.from(sines, (s) => s[1]),
    rest: [hang(1), hang(1.22), hang(1.5)],
    fall: [0.62, 1.1],
    lasts: 3,
    swing(hit, condition, age, out) {
      const heavy = condition === 0 ? 1 : condition === 1 ? 0.8 : 0.72
      const deep = 0.016 * hit.speed ** 0.8 * heavy
      const late = Math.max(0, age - 0.05)
      const fade = Math.exp(-(condition === 0 ? 1.9 : 2.7) * late) * Math.min(1, late / 0.09)
      sines.forEach((shape, k) => {
        const [panel, parity, , , hertz] = shape
        let size = 0
        if (panel === hit.panel) size = profile(shape, hit.a, hit.b)
        // A shot into the back lifts and drops the roof a little, and draws the sides in.
        else if (hit.panel === 'back') size = panel === 'roof' ? -0.3 * profile(shape, hit.a, netDepth / 2) : -0.2 * (parity > 0 ? 1 : hit.a / netHalf)
        else size = panel === 'back' ? 0.25 * profile(shape, netHalf * 0.6, netHeight / 2) : 0
        out[k] = deep * size * fade * Math.sin(Math.PI * 2 * hertz * heavy * late + 0.4) * (hit.mirrored ? parity : 1)
      })
    },
    breeze(condition, time, wind, out) {
      const size = wind * (condition === 0 ? 1 : 0.7)
      out.fill(0, 0, sines.length)
      out[0] = size * (0.035 + 0.03 * Math.sin(time * 1.47) + 0.014 * Math.sin(time * 3.34 + 1))
      out[1] = size * (0.026 * Math.sin(time * 1.96 + 2) + 0.012 * Math.sin(time * 4.42))
      out[2] = size * 0.016 * Math.sin(time * 2.95 + 0.6)
      out[9] = size * (0.012 + 0.018 * Math.sin(time * 1.96 + 0.8))
      out[13] = size * (0.022 + 0.02 * Math.sin(time * 1.47 + 2.4))
    },
  }
}

// ---- where the ball leans on the net
/** Depth of the pocket in the back, roof, right side and left side, in metres. */
export type Deep = Float32Array
const corner = new Int32Array(4)
/** The hanging net's distance out along one axis, at a place on a panel given in steps. */
function surface(rest: Float32Array, axis: number, make: (i: number, j: number) => number, i: number, j: number, ni: number, nj: number) {
  i = clamp(i, 0, ni)
  j = clamp(j, 0, nj)
  const i0 = Math.min(ni - 1, Math.floor(i)), j0 = Math.min(nj - 1, Math.floor(j))
  corner[0] = make(i0, j0)
  corner[1] = make(i0 + 1, j0)
  corner[2] = make(i0, j0 + 1)
  corner[3] = make(i0 + 1, j0 + 1)
  const f = i - i0, g = j - j0
  const at = (n: number) => Math.abs(rest[corner[n] * 3 + axis])
  return (at(0) * (1 - f) + at(1) * f) * (1 - g) + (at(2) * (1 - f) + at(3) * f) * g
}
const onBack = (i: number, j: number) => knotAt(NX, i, j)
const onRoof = (i: number, j: number) => knotAt(i, NY, j)
const onRight = (i: number, j: number) => knotAt(i, j, NZ)
const onLeft = (i: number, j: number) => knotAt(i, j, 0)
export function lean(rest: Float32Array, x: number, y: number, z: number, out: Deep) {
  out.fill(0)
  if (x < -0.05 || x > 4 || y > 4 || Math.abs(z) > 5) return out
  const a = (x / netDepth) * NX, b = (y / netHeight) * NY, c = (z / netHalf + 1) * (NZ / 2)
  const most = 1.3
  if (y < netHeight + 0.5 && Math.abs(z) < netHalf + 0.5)
    out[0] = clamp(x + reach - surface(rest, 0, onBack, b, c, NY, NZ), 0, most)
  if (x < netDepth + 0.6 && Math.abs(z) < netHalf + 0.5)
    out[1] = clamp(y + reach - surface(rest, 1, onRoof, a, c, NX, NZ), 0, most)
  if (x < netDepth + 0.6) out[z > 0 ? 2 : 3] = clamp(Math.abs(z) + reach - surface(rest, 2, z > 0 ? onRight : onLeft, a, b, NX, NY), 0, most)
  return out
}

// ---- how the net takes the pace off the ball
/** The match is played against this net whatever file has loaded, so it always plays the same. */
const matchNet = hang(1)
const push = new Float32Array(4)
type Point = { x: number; y: number; z: number }
/** How hard the net pulls back on a ball this deep in it. On the way out it hardly helps the ball along. */
function pull(depth: number, speed: number, room: number, dt: number) {
  if (depth <= 0) return 0
  const force = 30 * depth + 3400 * Math.min(1.35, depth / room) ** 8
  if (speed <= 0) return speed > -2.2 ? force * 0.012 : 0
  return Math.min(force + 5 * speed, (speed + 1.6) / dt)
}
/**
 * Moves a scored ball on by h seconds inside the goal at `end`, net and gravity included. The
 * numbers follow the simulation: about 45 cm deep at 5 m/s and 70 cm at 32, less close to where the
 * net is tied, with next to nothing given back. Returns whether the net was touched.
 */
export function catchBall(p: Point, v: Point, end: 1 | -1, h: number) {
  const steps = Math.ceil(h * 720)
  const dt = h / steps
  let touched = false
  for (let i = 0; i < steps; i++) {
    const x = end > 0 ? p.x - 105 : -p.x
    let ax = 0, ay = -9.81, az = 0, held = 0
    if (x > 0) {
      lean(matchNet, x, p.y, p.z, push)
      const side = push[2] > 0 ? 2 : 3
      const deep = Math.max(push[0], push[1], push[side])
      if (deep > 0) {
        touched = true
        const edge = netHalf - Math.abs(p.z)
        const corner = Math.hypot(netDepth - x, netHeight - p.y) + Math.max(0, edge)
        const near = Math.min(x, push[1] > push[0] ? 9 : p.y, Math.max(0.05, corner))
        const room = 0.16 + 0.46 * (1 - Math.exp(-near / 0.4))
        const vx = v.x * end
        ax -= pull(push[0], vx, room, dt) * end
        ay -= pull(push[1], v.y, room, dt)
        const out = side === 2 ? 1 : -1
        az -= pull(push[side], v.z * out, room, dt) * out
        held = Math.min(1, deep / 0.15)
      }
    }
    v.x += ax * dt
    v.y += ay * dt
    v.z += az * dt
    if (held) {
      // The cords wrap the ball and drag on it as it slides down.
      const drag = Math.exp(-4.5 * held * dt)
      v.x *= drag
      v.y *= drag
      v.z *= drag
    }
    p.x += v.x * dt
    p.y += v.y * dt
    p.z += v.z * dt
    if (p.y < ground) {
      p.y = ground
      v.y = v.y < -0.35 ? -0.34 * v.y : 0
    }
  }
  return touched
}
const ground = 0.11

export type Knock = { age: number; x: number; y: number; z: number; ax: number; ay: number; az: number; strength: number }
/** Follows one ball and answers, for the goal it is near, how the net and frame should move. */
export class NetMotion {
  /** Which goal the numbers below belong to: 1 at x = 105, -1 at x = 0. */
  end: 1 | -1 = 1
  readonly deep: Deep = new Float32Array(4)
  readonly ball = new Float32Array(3)
  amounts: Float32Array
  hit: Hit | undefined
  hitAge = 0
  readonly knock: Knock = { age: 9, x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0, strength: 0 }
  data: NetData
  private readonly spare: Hit = { panel: 'back', a: 0, b: 0, speed: 0, angle: 0, mirrored: false }
  private carried: Float32Array
  private carry = 0
  private last = NaN
  private px = 0
  private py = 0
  private pz = 0
  private vx = 0
  private vy = 0
  private vz = 0
  private inside = false
  private leaning = false
  private entry = 0

  constructor(data: NetData) {
    this.data = data
    this.amounts = new Float32Array(data.shapes)
    this.carried = new Float32Array(data.shapes)
  }
  /** Change to other data, for example when the simulated net arrives. */
  use(data: NetData) {
    this.data = data
    this.amounts = new Float32Array(data.shapes)
    this.carried = new Float32Array(data.shapes)
    this.carry = 0
    this.hit = undefined
  }
  reset() {
    this.last = NaN
    this.hit = undefined
    this.carry = 0
    this.inside = this.leaning = false
    this.knock.age = 9
    this.deep.fill(0)
    this.amounts.fill(0)
  }
  /** t in seconds of play (it may run slowly or jump, as in a replay); the ball in pitch space. */
  step(t: number, worldX: number, y: number, z: number, condition: number) {
    const end = worldX > 52.5 ? 1 : -1
    const x = end > 0 ? worldX - 105 : -worldX
    const dt = t - this.last
    const jump = !(dt >= 0 && dt < 0.2) || end !== this.end || Math.hypot(x - this.px, y - this.py, z - this.pz) > 60 * Math.max(dt, 0.004) + 0.5
    if (jump) {
      this.reset()
      this.inside = x > 0 && x < 3 && Math.abs(z) < 4.4 && y < 3.2
    }
    this.end = end
    this.last = t
    this.ball[0] = x
    this.ball[1] = y
    this.ball[2] = z
    let nx = this.vx, ny = this.vy, nz = this.vz
    if (jump) nx = ny = nz = 0
    else if (dt > 1e-4) {
      nx = (x - this.px) / dt
      ny = (y - this.py) / dt
      nz = (z - this.pz) / dt
      this.woodwork(nx, ny, nz, dt)
    }
    // The ball only leans on the net from inside. Behind the goal it passes by.
    if (this.px <= 0 && x > 0 && Math.abs(z) < netHalf && y < netHeight + 0.1 && !jump) {
      this.inside = true
      this.entry = Math.hypot(nx, ny, nz)
    } else if (x <= 0) this.inside = false
    if (this.inside) lean(this.data.rest[condition], x, y, z, this.deep)
    else this.deep.fill(0)
    if (!jump) {
      this.hitAge += dt
      this.knock.age += dt
      this.carry *= Math.exp(-dt / 0.09)
    }
    const d = this.deep
    const most = Math.max(d[0], d[1], d[2], d[3])
    const speed = Math.max(Math.hypot(this.vx, this.vy, this.vz), Math.hypot(nx, ny, nz))
    if (most > 0.004 && !this.leaning && !jump && speed > 2.5 && (!this.hit || this.hitAge > 0.35)) this.strike(speed)
    this.leaning = most > 0.002
    if (this.hit && this.hitAge > this.data.lasts) this.hit = undefined
    if (this.hit) this.data.swing(this.hit, condition, this.hitAge, this.amounts)
    else this.amounts.fill(0)
    if (this.carry > 0.01) for (let k = 0; k < this.amounts.length; k++) this.amounts[k] += this.carried[k] * this.carry
    this.px = x
    this.py = y
    this.pz = z
    this.vx = nx
    this.vy = ny
    this.vz = nz
  }
  get moving() {
    return this.hit !== undefined || this.carry > 0.01 || this.deep[0] + this.deep[1] + this.deep[2] + this.deep[3] > 0
  }
  private strike(speed: number) {
    const d = this.deep, [x, y, z] = this.ball
    const h = this.spare
    if (this.hit) {
      this.carried.set(this.amounts)
      this.carry = 1
    } else speed = Math.max(speed, this.entry)
    this.entry = 0
    this.hit = describeHit(h, d, x, y, z, this.vx, this.vy, this.vz, speed)
    this.hitAge = 0
  }
  /** A ball on its way to the frame that leaves in another direction has rung it. */
  private woodwork(nx: number, ny: number, nz: number, dt: number) {
    const { vx, vy, vz, px, py, pz } = this
    const speed = Math.hypot(vx, vy, vz)
    if (speed < 5 || this.knock.age < 0.12) return
    const turn = Math.hypot(nx - vx, ny - vy, nz - vz)
    if (turn < 0.25 * speed + 2 || Math.abs(px) > speed * dt + 0.5) return
    // Closest the straight path would have come to either post or the bar, over this step and a bit.
    let best = 0.3, at = -1, side = 1
    for (let i = 0; i <= 12; i++) {
      const s = (i / 12) * (dt + 0.012)
      const x = px + vx * s, y = py + vy * s, z = pz + vz * s
      const post = Math.hypot(x, Math.abs(z) - netHalf)
      if (y < 2.6 && post < best) {
        best = post
        at = s
        side = 0
      }
      const bar = Math.hypot(x, y - 2.5)
      if (Math.abs(z) < netHalf + 0.1 && bar < best) {
        best = bar
        at = s
        side = 1
      }
    }
    if (at < 0) return
    const k = this.knock
    k.age = 0
    k.x = 0
    k.y = side ? 2.5 : clamp(py + vy * at, 0.05, 2.5)
    k.z = side ? clamp(pz + vz * at, -netHalf, netHalf) : Math.sign(pz + vz * at) * netHalf
    k.ax = (vx - nx) / turn
    k.ay = side ? (vy - ny) / turn : 0
    k.az = side ? 0 : (vz - nz) / turn
    k.strength = clamp(turn / 30)
  }
}

const degrees = 180 / Math.PI
/** Puts a touch on the net into the terms the simulation was run in. */
export function describeHit(h: Hit, d: Deep, x: number, y: number, z: number, vx: number, vy: number, vz: number, speed: number) {
  const side = Math.max(d[2], d[3])
  h.mirrored = z < 0
  const across = h.mirrored ? -vz : vz
  h.speed = speed
  if (side > d[0] && side >= d[1]) {
    h.panel = 'side'
    h.a = clamp(x, 0, netDepth)
    h.b = clamp(y, 0, netHeight)
    h.angle = Math.atan2(Math.max(0, across), Math.max(0.01, Math.abs(vx))) * degrees
  } else if (d[1] > d[0]) {
    h.panel = 'roof'
    h.a = Math.min(Math.abs(z), netHalf)
    h.b = clamp(x, 0, netDepth)
    h.angle = Math.atan2(Math.max(0, vy), Math.max(0.01, Math.abs(vx))) * degrees
  } else {
    h.panel = 'back'
    h.a = Math.min(Math.abs(z), netHalf)
    h.b = clamp(y, 0, netHeight)
    h.angle = Math.atan2(across, Math.max(0.01, Math.abs(vx))) * degrees
  }
  return h
}
/** How far the frame is out of place, as a share of its first jump. */
export const ringing = (age: number) => (age < 1.2 ? Math.exp(-6.5 * age) * Math.sin(Math.PI * 2 * 11 * age + 0.9) : 0)

// ---- the simulated net
type Sets = { condition: 'dry' | 'wet' | 'snow'; panel: Panel; a: number[]; b: number[]; speed: number[]; angle: number[]; first: number }[]
type Head = {
  version: number; shapes: number; curves: number; half: number; hits: number; windFrames: number; windLoop: number
  fall: [number, number]; sets: Sets; blobs: Record<string, [offset: number, length: number]>
}
const names = ['dry', 'wet', 'snow']
/** Reads a file written by tools/gpu/net/pack.py. Throws when it is not one. */
export function decodeNet(buffer: ArrayBuffer): NetData {
  const size = new DataView(buffer).getUint32(0, true)
  if (size > buffer.byteLength - 4) throw new Error('not a net file')
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as Head
  if (head.version !== 1 || head.half !== halfCount) throw new Error('net file of another version')
  const { shapes, curves } = head
  const at = (name: string) => [buffer, 4 + size + head.blobs[name][0], head.blobs[name][1]] as const
  const small = new Int8Array(...at('shapes')), top = new Float32Array(...at('shapeTop'))
  const half = Float32Array.from(small, (v, i) => (v / 127) * top[Math.floor(i / (halfCount * 3))])
  const right = new Int16Array(...at('rest'))
  const rest = names.map((_, c) => {
    const out = new Float32Array(knotCount * 3)
    for (let i = 0; i < knotCount; i++)
      for (let q = 0; q < 3; q++) out[i * 3 + q] = (right[(c * halfCount + halfIndex[i]) * 3 + q] / 8000) * (q === 2 ? halfSide[i] : 1)
    return out
  })
  const parity = new Int8Array(...at('parity'))
  const hits = new Int8Array(...at('hits')), hitStep = new Float32Array(...at('hitStep'))
  const curve = new Float32Array(...at('curves')), times = new Float32Array(...at('times'))
  const wind = new Int8Array(...at('wind')), windStep = new Float32Array(...at('windStep'))
  // One hit at a time is blended from its neighbours in the table, then followed along the curves.
  const mix = new Float32Array(shapes * curves)
  const known = { set: -1, a: NaN, b: NaN, speed: NaN, angle: NaN }
  const grid = ['a', 'b', 'speed', 'angle'] as const
  const low = new Int32Array(4), part = new Float32Array(4)
  function blend(hit: Hit, set: number) {
    const s = head.sets[set]
    known.set = set
    for (let g = 0; g < 4; g++) {
      const axis = s[grid[g]], v = clamp(hit[grid[g]], axis[0], axis[axis.length - 1])
      known[grid[g]] = hit[grid[g]]
      let i = 0
      while (i < axis.length - 2 && v > axis[i + 1]) i++
      low[g] = i
      part[g] = axis.length > 1 ? (v - axis[i]) / (axis[i + 1] - axis[i]) : 0
    }
    mix.fill(0)
    for (let corner = 0; corner < 16; corner++) {
      let share = 1, row = 0
      for (let g = 0; g < 4; g++) {
        const up = (corner >> g) & 1
        share *= up ? part[g] : 1 - part[g]
        row = row * s[grid[g]].length + low[g] + up
      }
      if (share <= 0) continue
      const from = (s.first + row) * shapes * curves
      for (let i = 0; i < mix.length; i++) mix[i] += share * hits[from + i] * hitStep[i]
    }
  }
  const lasts = times[times.length - 1]
  return {
    shapes, half, parity, rest, fall: head.fall, lasts,
    swing(hit, condition, age, out) {
      const set = head.sets.findIndex((s) => s.condition === names[condition] && s.panel === hit.panel)
      if (known.set !== set || known.a !== hit.a || known.b !== hit.b || known.speed !== hit.speed || known.angle !== hit.angle) blend(hit, set)
      let i = 0
      while (i < times.length - 2 && age > times[i + 1]) i++
      const f = clamp((age - times[i]) / (times[i + 1] - times[i]))
      for (let k = 0; k < shapes; k++) {
        let sum = 0
        for (let c = 0; c < curves; c++) sum += mix[k * curves + c] * (curve[i * curves + c] * (1 - f) + curve[(i + 1) * curves + c] * f)
        out[k] = hit.mirrored ? sum * parity[k] : sum
      }
    },
    breeze(condition, time, strength, out) {
      const frames = head.windFrames
      const turn = time / head.windLoop
      const at = (turn - Math.floor(turn)) * frames
      const i = Math.floor(at) % frames, j = (i + 1) % frames, f = at - Math.floor(at)
      const light = Math.min(1, strength), fresh = clamp(strength - 1)
      const a = condition * frames * shapes, b = (condition + 3) * frames * shapes
      for (let k = 0; k < shapes; k++) {
        const calm = wind[a + i * shapes + k] * (1 - f) + wind[a + j * shapes + k] * f
        const gust = wind[b + i * shapes + k] * (1 - f) + wind[b + j * shapes + k] * f
        out[k] = light * windStep[k] * (calm * (1 - fresh) + gust * fresh)
      }
    },
  }
}

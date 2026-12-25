import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { smooth } from './play'
import { stepBallPhysics, type BallBody, type SpinState } from './matchPhysics'
import type { Surface } from './weather'
import { diveStretch, diveThrown, gloveAhead, gloveHeight } from './captured'

/** A dive as the player sees it from behind the goal: -1 left, 0 centre, 1 right. */
export type Dive = { side: -1 | 0 | 1; high: boolean }
type Side = Dive['side']
type Keeper = { pos: V; vel: V; face: V; dive: number; height: number; diveDue?: number; diveFull?: number }
type Glove = { z: number; y: number }

const cap = MathUtils.clamp
const mix = MathUtils.lerp
export const goalHalf = 3.66
export const goalTop = 2.44
/** The six zones are equal thirds of the goal mouth, split at half height. */
export const zoneWide = goalHalf / 3
export const zoneSplit = goalTop / 2

/** Seconds of run-up, from the first step to the strike. */
export const runUpSeconds = 0.95
const runUpLength = 3
const gloveRadius = 0.33
const bodyRadius = 0.27
const legRadius = 0.2
/** A stay in the middle only drops or springs part of the way. */
const centreDive = 0.45

/**
 * lean: how strongly the run-up points at the side, against noise of 0.55.
 * reach: metres from the middle the gloves can get to, low down.
 */
const levels = [
  { lean: 0.52, reach: 2.68, slip: 0.05, near: 1.6, far: 3.1, wild: 0.06, guess: 0.42 },
  { lean: 0.36, reach: 2.52, slip: 0.08, near: 1.75, far: 3.2, wild: 0.04, guess: 0.46 },
  { lean: 0.22, reach: 2.44, slip: 0.1, near: 1.9, far: 3.25, wild: 0.03, guess: 0.52 },
] as const

function randomFrom(seed: number) {
  let a = Math.floor(Math.abs(Math.sin(seed * 12.9898 + 78.233) * 43758.5453) * 65536) | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Where the drawn gloves are for a keeper facing `d` along the pitch. motion-test.ts holds the pose to it. */
export function glovesAt(p: Pick<Keeper, 'pos' | 'dive' | 'height'>, d: number, out: Glove = { z: 0, y: 0 }) {
  out.z = p.pos.z - d * Math.sign(p.dive) * diveStretch(p.height) * diveThrown(p.dive)
  out.y = gloveHeight(p.height, p.dive)
  return out
}
/** Pose height that brings the gloves to `y` with this much of a dive. */
function heightFor(y: number, dive: number) {
  const g = diveThrown(dive)
  return cap((y - 0.85 * (1 - g) - 0.08 * g) / (0.17 * (1 - g) + 0.92 * g), 0.18, 2.25)
}

function fromSegment(z: number, y: number, az: number, ay: number, bz: number, by: number) {
  const dz = bz - az, dy = by - ay
  const t = cap(((z - az) * dz + (y - ay) * dy) / Math.max(1e-6, dz * dz + dy * dy), 0, 1)
  return Math.hypot(z - az - dz * t, y - ay - dy * t)
}

/**
 * One penalty against the player. The kicker settles on a corner before anyone moves, the run-up
 * leans towards it, and the keeper goes where the player chose. The ball is only kept out when it
 * touches the gloves or the body as they are drawn, so the picture and the result cannot disagree.
 */
export class PenaltyDuel {
  choice: Dive | null = null
  /** Set at the strike, with the keeper's own pick when the player made none. */
  dive: Dive | null = null
  /** Seconds before the run-up starts: long enough to look, choose and think again. */
  readonly wait: number
  /** Chosen by the kicker: metres from the centre in world Z, height and power. */
  readonly kick: { z: number; y: number; power: number }
  /** What the run-up gives away, -1 to 1 in world Z. Right more often than not, never certain. */
  readonly hint: number
  /** The strike has been made and the ball is on its way. */
  struck = false
  private readonly level: (typeof levels)[number]
  private readonly random: () => number
  private struckAt = 0
  private diveTime = 0.4
  private from = 0
  private full = { z: 0, dive: 0, height: 1 }
  private last = new V()
  private readonly crossing: Glove = { z: 0, y: 0 }

  /** `d` is the way the player's keeper faces along X, so right on his screen is +Z times `d`. */
  constructor(readonly d: number, difficulty: number, seed: number) {
    const random = (this.random = randomFrom(seed))
    const level = (this.level = levels[cap(Math.round(difficulty), 0, 2)])
    const pick = random()
    const side = pick < 0.42 ? -1 : pick < 0.84 ? 1 : 0
    const high = random() < 0.4
    const z = side ? side * mix(level.near, level.far, random()) : mix(-0.75, 0.75, random())
    const y = high ? mix(1.35, 2.05, random()) : mix(0.25, 1, random())
    const wild = random() < level.wild
    this.kick = {
      z: wild && side ? side * mix(3.95, 4.5, random()) : z,
      y: wild && !side ? 3.1 : y,
      power: mix(0.56, 0.72, random()),
    }
    const noise = Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) * Math.cos(2 * Math.PI * random())
    this.hint = cap(side * level.lean + noise * 0.55, -1, 1)
    this.wait = 3.1 + 0.6 * random()
  }

  get goalX() {
    return this.d > 0 ? 0 : 105
  }

  // --- The player ---------------------------------------------------------------------------
  pick(side: Side, high: boolean) {
    if (this.struck) return
    if (this.choice?.side === side && this.choice.high === high) return
    this.choice = { side, high }
  }
  /** One press of an arrow key moves the choice one zone. The first press starts from the middle. */
  nudge(key: string) {
    if (!key.startsWith('Arrow')) return false
    const from = this.choice ?? { side: 0 as Side, high: false }
    if (key === 'ArrowUp' || key === 'ArrowDown') this.pick(from.side, key === 'ArrowUp')
    else this.pick(cap(from.side + (key === 'ArrowLeft' ? -1 : 1), -1, 1) as Side, from.high)
    return true
  }
  /** A stick points at a zone. Letting go keeps it. `up` is positive away from the player. */
  steer(right: number, up: number) {
    if (Math.hypot(right, up) < 0.45) return
    const side = right < -0.4 ? -1 : right > 0.4 ? 1 : 0
    this.pick(side, Math.abs(up) > 0.3 ? up > 0 : this.choice?.high ?? false)
  }

  // --- The kicker ---------------------------------------------------------------------------
  private get lean() {
    return this.hint * 0.5
  }
  /** Where he waits: across from the side he is leaning to, so that he runs towards it. */
  stance(spot: V, out: V) {
    const away = runUpLength + 0.56
    return out.set(spot.x + this.d * Math.cos(this.lean) * away, 0, spot.z - Math.sin(this.lean) * away)
  }
  /** Hips follow the run and only come round to the kick itself in the last instant. */
  bodyYaw(strikeYaw: number, beforeStrike: number) {
    if (beforeStrike < 0.1) return strikeYaw
    const turn = this.lean * 1.15
    return Math.atan2(-this.d * Math.cos(turn), Math.sin(turn))
  }

  // --- The keeper ---------------------------------------------------------------------------
  /** Called as the ball leaves the boot. Fixes the dive and where the gloves will end up. */
  strike(time: number, ball: BallBody, spin: SpinState, keeper: Keeper, surface: Surface) {
    this.struck = true
    this.struckAt = time
    this.from = keeper.pos.z
    this.last.copy(ball.p)
    const { d, level, random } = this
    const plane = keeper.pos.x + d * gloveAhead
    const body = { p: ball.p.clone(), v: ball.v.clone(), q: new Quaternion() }
    const turning = { ...spin }
    let flight = 0
    while (flight < 1.2 && (body.p.x - plane) * d > 0) {
      stepBallPhysics(body, turning, 1 / 240, false, surface)
      flight += 1 / 240
    }
    const { z, y } = body.p
    const aimedAt: Side = Math.abs(z) < zoneWide ? 0 : z * d > 0 ? 1 : -1
    if (!this.choice) {
      const read = random() < level.guess && Math.abs(this.hint) > 0.15
      const guess = random()
      this.dive = {
        side: read ? (this.hint * d > 0 ? 1 : -1) : guess < 0.42 ? -1 : guess < 0.84 ? 1 : 0,
        high: random() < 0.4,
      }
    } else this.dive = this.choice
    const { side, high } = this.dive
    const way = side * d
    const right = side === aimedAt
    // He sees the ball and adjusts inside the zone he committed to, as far as an arm goes.
    const slipZ = (random() + random() - 1) * 2 * level.slip
    const slipY = (random() + random() - 1) * 2 * level.slip
    const reach = level.reach - (high ? 0.1 : 0)
    const gloveZ = !side ? cap(z, -0.8, 0.8)
      : right ? way * cap(z * way + slipZ, 1.35, reach) : way * 2.3
    const gloveY = high ? (right ? cap(y + slipY, 1.1, 2.08) : 1.7) : right ? cap(y + slipY, 0.26, 1.15) : 0.5
    const towards = side ? way : Math.sign(z - this.from) || 1
    const amount = side ? 1 : centreDive
    this.full.dive = -d * towards * amount
    this.full.height = heightFor(gloveY, amount)
    this.full.z = gloveZ - towards * diveStretch(this.full.height) * diveThrown(amount)
    this.diveTime = cap(flight * 0.94, 0.3, 0.46)
  }
  /** Moves the keeper through the dive. */
  fly(p: Keeper, time: number) {
    const u = smooth((time - this.struckAt) / this.diveTime)
    const before = p.pos.z
    p.pos.z = mix(this.from, this.full.z, u)
    p.dive = this.full.dive * u
    p.height = mix(1, this.full.height, u)
    p.diveDue = Math.max(0, this.struckAt + this.diveTime - time)
    p.diveFull = this.full.dive
    p.vel.set(0, 0, (p.pos.z - before) * 20 * (1 - smooth(Math.abs(p.dive) / 0.3)))
    p.face.set(this.d, 0, 0)
  }
  /** True on the step the ball reaches him and touches him. Puts the ball at the contact. */
  meets(p: Keeper, ball: V) {
    const { d, last } = this
    const plane = p.pos.x + d * gloveAhead
    const before = (last.x - plane) * d, now = (ball.x - plane) * d
    const t = before > 0 && now <= 0 ? before / (before - now) : -1
    const z = mix(last.z, ball.z, t), y = mix(last.y, ball.y, t)
    last.copy(ball)
    if (t < 0 || !this.touches(p, z, y)) return false
    ball.set(plane, y, z)
    return true
  }
  private touches(p: Keeper, z: number, y: number) {
    const { d, crossing } = this
    const hands = glovesAt(p, d, crossing)
    if (Math.hypot(z - hands.z, y - hands.y) < gloveRadius) return true
    const g = diveThrown(p.dive)
    const hips = mix(0.8, 0.18 + 0.5 * p.height, g)
    if (fromSegment(z, y, hands.z, hands.y, p.pos.z, hips) < bodyRadius) return true
    const feet = p.pos.z + d * Math.sign(p.dive) * 0.77 * g
    return fromSegment(z, y, p.pos.z, hips, feet, mix(0.1, 0.25 + 0.26 * p.height, g)) < legRadius
  }
}

// --- The camera -----------------------------------------------------------------------------
export type PenaltyShot = { eye: V; focus: V; fov: number }

const seen = new V()
const forward = new V()
const rightward = new V()
const upward = new V()
/** Points that must be in the picture, as [metres out from the goal line, height, across]. */
const framed = {
  save: [[0, 0, -goalHalf], [0, goalTop, -goalHalf], [0, 0, goalHalf], [0, goalTop, goalHalf], [14.7, 2, -1.7], [14.7, 2, 1.7], [11, 0, 0]],
  score: [[0, 0, -goalHalf], [0, goalTop, -goalHalf], [0, 0, goalHalf], [0, goalTop, goalHalf], [12.5, 1.95, -0.95], [12.5, 1.95, 0.95], [12.1, 0, 0]],
}

/**
 * Behind the player's keeper when he faces a penalty, behind the taker when he takes one. Both
 * look straight down the pitch, so left and right in the picture are left and right in the goal.
 * `d` points from the goal line to the spot.
 */
export function penaltyShot(kind: 'save' | 'score', goalX: number, d: number, aspect: number, out: PenaltyShot) {
  const portrait = cap((1.3 - aspect) / 0.82, 0, 1)
  const { eye, focus } = out
  if (kind === 'save') {
    // High enough for the crossbar to pass below the ball, whatever the distance.
    const back = mix(9.4, 17, portrait)
    eye.set(goalX - d * back, ((goalTop + 0.24) * (back + 11)) / 11, 0)
    focus.set(goalX + d * 4.6, 0.9, 0)
  } else {
    eye.set(goalX + d * mix(18.6, 20, portrait), 3.5, 0)
    focus.set(goalX, 0.9, 0)
  }
  forward.subVectors(focus, eye).normalize()
  rightward.set(-forward.z, 0, forward.x).normalize()
  upward.crossVectors(rightward, forward)
  // Tilt until the group sits level in the picture, then open the lens just enough to hold it.
  let low = Infinity, high = -Infinity, wide = 0
  for (const [x, y, z] of framed[kind]) {
    seen.set(goalX + d * x, y, z).sub(eye)
    const depth = seen.dot(forward)
    wide = Math.max(wide, Math.abs(seen.dot(rightward)) / depth)
    const rise = Math.atan2(seen.dot(upward), depth)
    low = Math.min(low, rise)
    high = Math.max(high, rise)
  }
  const tilt = (low + high) / 2
  focus.copy(eye).addScaledVector(forward, Math.cos(tilt) * 14).addScaledVector(upward, Math.sin(tilt) * 14)
  // Thumbs take the lower corners of a phone held sideways, so the goal keeps to the middle.
  const across = mix(kind === 'save' ? 0.62 : 0.52, 0.88, portrait)
  out.fov = MathUtils.radToDeg(2 * Math.atan(Math.max(wide / across / aspect, Math.tan((high - low) / 2) / 0.72)))
  return out
}

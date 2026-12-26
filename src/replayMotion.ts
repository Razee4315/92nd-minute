import * as T from 'three'
import { Vector3 as V } from 'three'
import { clamp, R, slideDuration, smooth } from './play'
import type { Performance } from './gestures'
import { rollWind } from './moments'
import type { StrikePlan } from './strikePlan'
import type { Cue } from './review'

export type OfficialFrame = {
  at: V
  vel: V
  heading: number
  pace: number
  cycle: number
}

export type RunnerFrame = {
  number: number
  at: V
  vel: V
  heading: number
  pace: number
  cycle: number
  bank: number
  dive: number
  height: number
  kicking: number
  throwing: number
  distribute: number
  recovery: number
  tackle: number
  slide: number
  fall: number
  holding: boolean
  sentOff: boolean
  wall: boolean
  jockey: number
  shield: number
  shieldSide: number
  trap: number
  trapHeight: number
  kickStyle: number
  kickFoot?: 0 | 1
  strikeHeight: number
  strikePlan?: StrikePlan
  /** Seconds from the nearest controlled tap, negative during approach. */
  tap?: number
  header: number
  stagger: number
  /** What he is letting everyone know, seconds since it began (below 0: nothing) and how long it lasts. */
  mood: Performance | ''
  moodAge: number
  moodFor: number
  /** Seconds until the gloves meet the ball, 9 when no dive is planned, and the size it will have. */
  diveDue: number
  diveFull: number
  saveContact?: boolean
  /** The part of him that takes the ball next and seconds from that touch, below 0 before it, -9 when there is none. */
  claim: '' | 'foot' | 'thigh' | 'chest'
  claiming: number
  /** Seconds from a block with the leg, below 0 before it, -9 when there is none, and its side. */
  blocking: number
  blockSide: number
  /** Beaten in a header duel: up a little late, a little lower, and not on the ball. */
  headLost: boolean
  /** How far to the side a sliding leg is steered, plus is left. */
  slideAside: number
  /** Seconds from the start of a throw out of the hands to letting go. */
  windup: number
}

export type Frame = {
  time: number
  cue?: Cue
  goal: number
  scorer: number
  side: number
  owner: number
  shot: boolean
  trailAge: number
  bend: number
  star: boolean
  celebrationStyle: number
  /** What chance gave the poses at this moment, so that a replay shows the same ones. */
  seed: number
  emotePlayer: number
  emoteKind: number
  emoteAge: number
  official: OfficialFrame
  hit: V
  ball: V
  spin: T.Quaternion
  velocity: V
  runners: RunnerFrame[]
}

export type ClipAnalysis = {
  tStart: number
  tEnd: number
  tStrike: number
  tGoal: number
  scorer: number
  side: number
  goalZ: number
}

const GRAVITY = 9.81
const angleDelta = (d: number) => Math.atan2(Math.sin(d), Math.cos(d))
const strideRate = (pace: number) => (pace > 0.12 ? 0.62 + 0.536 * Math.sqrt(pace) : 0)
const raisedCosine = (a: number, b: number, u: number) =>
  a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * clamp(u)))

export function createEmptyRunnerFrame(): RunnerFrame {
  return {
    number: 0,
    at: new V(),
    vel: new V(),
    heading: 0,
    pace: 0,
    cycle: 0,
    bank: 0,
    dive: 0,
    height: 0,
    kicking: 0,
    throwing: 0,
    distribute: 0,
    recovery: 0,
    tackle: 0,
    slide: 0,
    fall: 0,
    holding: false,
    sentOff: false,
    wall: false,
    jockey: 0,
    shield: 0,
    shieldSide: 0,
    trap: 0,
    trapHeight: 0,
    kickStyle: 0,
    strikeHeight: 0.11,
    header: -5,
    stagger: 0,
    mood: '',
    moodAge: -1,
    moodFor: 0,
    diveDue: 9,
    diveFull: 0,
    claim: '',
    claiming: -9,
    blocking: -9,
    blockSide: 1,
    headLost: false,
    slideAside: 0,
    windup: rollWind,
  }
}

function copyRunnerFrame(src: RunnerFrame, dst: RunnerFrame) {
  dst.number = src.number
  dst.at.copy(src.at)
  dst.vel.copy(src.vel)
  dst.heading = src.heading
  dst.pace = src.pace
  dst.cycle = src.cycle
  dst.bank = src.bank
  dst.dive = src.dive
  dst.height = src.height
  dst.kicking = src.kicking
  dst.throwing = src.throwing
  dst.distribute = src.distribute
  dst.recovery = src.recovery
  dst.tackle = src.tackle
  dst.slide = src.slide
  dst.fall = src.fall
  dst.holding = src.holding
  dst.sentOff = src.sentOff
  dst.wall = src.wall
  dst.jockey = src.jockey
  dst.shield = src.shield
  dst.shieldSide = src.shieldSide
  dst.trap = src.trap
  dst.trapHeight = src.trapHeight
  dst.kickStyle = src.kickStyle
  dst.kickFoot = src.kickFoot
  dst.strikeHeight = src.strikeHeight
  dst.strikePlan = src.strikePlan
  dst.tap = src.tap
  dst.header = src.header
  dst.stagger = src.stagger
  dst.mood = src.mood
  dst.moodAge = src.moodAge
  dst.moodFor = src.moodFor
  dst.diveDue = src.diveDue
  dst.diveFull = src.diveFull
  dst.saveContact = src.saveContact
  dst.claim = src.claim
  dst.claiming = src.claiming
  dst.blocking = src.blocking
  dst.blockSide = src.blockSide
  dst.headLost = src.headLost
  dst.slideAside = src.slideAside
  dst.windup = src.windup
}

export function createEmptyFrame(count: number): Frame {
  return {
    time: 0,
    goal: -1,
    scorer: -1,
    side: 1,
    owner: -1,
    shot: false,
    trailAge: 0,
    bend: 0,
    star: false,
    celebrationStyle: 0,
    seed: 0,
    emotePlayer: -1,
    emoteKind: 0,
    emoteAge: 99,
    official: { at: new V(), vel: new V(), heading: 0, pace: 0, cycle: 0 },
    hit: new V(),
    ball: new V(),
    spin: new T.Quaternion(),
    velocity: new V(),
    runners: Array.from({ length: count }, createEmptyRunnerFrame),
  }
}

export function copyFrame(src: Frame, dst: Frame): Frame {
  dst.time = src.time
  dst.goal = src.goal
  dst.scorer = src.scorer
  dst.side = src.side
  dst.owner = src.owner
  dst.shot = src.shot
  dst.trailAge = src.trailAge
  dst.bend = src.bend
  dst.star = src.star
  dst.celebrationStyle = src.celebrationStyle
  dst.seed = src.seed
  dst.emotePlayer = src.emotePlayer
  dst.emoteKind = src.emoteKind
  dst.emoteAge = src.emoteAge
  dst.official.at.copy(src.official.at)
  dst.official.vel.copy(src.official.vel)
  dst.official.heading = src.official.heading
  dst.official.pace = src.official.pace
  dst.official.cycle = src.official.cycle
  dst.hit.copy(src.hit)
  dst.ball.copy(src.ball)
  dst.spin.copy(src.spin)
  dst.velocity.copy(src.velocity)

  const count = src.runners.length
  while (dst.runners.length < count) dst.runners.push(createEmptyRunnerFrame())
  if (dst.runners.length > count) dst.runners.length = count
  for (let i = 0; i < count; i++) copyRunnerFrame(src.runners[i], dst.runners[i])
  return dst
}

export function cloneFrame(src: Frame): Frame {
  return copyFrame(src, createEmptyFrame(src.runners.length))
}

function ensureFrameShape(out: Frame | undefined, count: number): Frame {
  if (!out || out.runners.length !== count) return createEmptyFrame(count)
  return out
}

// Evaluate cubic Hermite position and derivative for one scalar axis.
function hermitePos(p0: number, m0: number, p1: number, m1: number, u: number) {
  const u2 = u * u
  const u3 = u2 * u
  return (
    (2 * u3 - 3 * u2 + 1) * p0 +
    (u3 - 2 * u2 + u) * m0 +
    (-2 * u3 + 3 * u2) * p1 +
    (u3 - u2) * m1
  )
}

function hermiteVel(p0: number, m0: number, p1: number, m1: number, u: number, invDt: number) {
  const u2 = u * u
  return (
    (6 * (u2 - u) * (p0 - p1) +
      (3 * u2 - 4 * u + 1) * m0 +
      (3 * u2 - 2 * u) * m1) *
    invDt
  )
}

function interpMonotonicCycle(
  c0: number,
  c1: number,
  p0: number,
  p1: number,
  dt: number,
  u: number,
) {
  const dc = c1 - c0
  if (dc <= 0 || dc > 1.25 || dt <= 1e-5) return T.MathUtils.lerp(c0, c1, u)
  // Fritsch-Carlson tangent clamping guarantees non-decreasing stride phase.
  const capSlope = 3 * dc
  const m0 = Math.min(strideRate(p0) * dt, capSlope)
  const m1 = Math.min(strideRate(p1) * dt, capSlope)
  const val = hermitePos(c0, m0, c1, m1, u)
  return T.MathUtils.clamp(val, c0, c1)
}

function interpActionClock(
  aVal: number,
  bVal: number,
  dt: number,
  u: number,
  activeMin: number,
  activeMax: number,
) {
  if (Math.abs(bVal - aVal - dt) < 0.045) return aVal + (bVal - aVal) * u
  // Action began between a and b: project backward at slope 1 so windup eases in cleanly.
  if (bVal >= activeMin && bVal <= activeMax && (aVal > activeMax || aVal < activeMin - 0.15)) {
    return bVal - (1 - u) * dt
  }
  return Math.abs(aVal - bVal) < 0.15 ? T.MathUtils.lerp(aVal, bVal, u) : aVal
}

function interpSlide(aSlide: number, bSlide: number, dt: number, u: number) {
  if (aSlide > 0 && bSlide > 0) return T.MathUtils.lerp(aSlide, bSlide, u)
  if (aSlide <= 0 && bSlide > 0) {
    const elapsedByB = Math.max(0, slideDuration - bSlide)
    const rem = (1 - u) * dt
    return rem <= elapsedByB ? Math.min(slideDuration, bSlide + rem) : 0
  }
  if (aSlide > 0 && bSlide <= 0) return Math.max(0, aSlide - u * dt)
  return 0
}

function interpRecovery(aRec: number, bRec: number, dt: number, u: number) {
  if (aRec >= 0 && bRec >= 0) return T.MathUtils.lerp(aRec, bRec, u)
  if (aRec < 0 && bRec >= 0 && bRec < 0.35) {
    const est = bRec - ((1 - u) * dt) / 0.55
    return est >= 0 ? est : -1
  }
  if (aRec >= 0 && bRec < 0) {
    const est = aRec + (u * dt) / 0.55
    return est < 1 ? est : -1
  }
  return aRec
}

function interpBall(a: Frame, b: Frame, dt: number, u: number, outPos: V, outVel: V) {
  // Split the release frame at contact. A chord across the change of speed
  // makes the ball leave the boot early in slow motion.
  const from = a.runners[a.owner], to = b.runners[a.owner]
  if (b.owner < 0 && from && to && from.number === to.number &&
      from.kicking < 0 && to.kicking >= 0 && to.kicking < dt &&
      Math.abs(to.kicking - from.kicking - dt) < 0.001) {
    const at = 1 - to.kicking / dt
    outPos.copy(b.ball).addScaledVector(b.velocity, -to.kicking)
    if (u < at) outPos.lerp(a.ball, 1 - u / at)
    else if (at < 1) outPos.lerp(b.ball, (u - at) / (1 - at))
    outPos.y = Math.max(R, outPos.y)
    outVel.copy(u < at ? a.velocity : b.velocity)
    return
  }
  const dx = b.ball.x - a.ball.x
  const dy = b.ball.y - a.ball.y
  const dz = b.ball.z - a.ball.z
  const invDt = 1 / dt

  const chordX = dx * invDt
  const chordY = dy * invDt
  const chordZ = dz * invDt

  const bounce =
    a.owner < 0 &&
    b.owner < 0 &&
    a.velocity.y < -0.55 &&
    b.velocity.y > 0.15 &&
    Math.min(a.ball.y, b.ball.y) < 0.85

  if (bounce) {
    // Split into ballistic descent to turf (y = R) and ascent after restitution.
    const h0 = Math.max(0, a.ball.y - R)
    const h1 = Math.max(0, b.ball.y - R)
    const vy0Abs = Math.abs(a.velocity.y)
    const vy1 = b.velocity.y
    const t0 = (Math.sqrt(vy0Abs * vy0Abs + 2 * GRAVITY * h0) - vy0Abs) / GRAVITY
    const t1 = (Math.sqrt(vy1 * vy1 + 2 * GRAVITY * h1) - vy1) / GRAVITY
    const ub = T.MathUtils.clamp(t0 / Math.max(1e-5, t0 + t1), 0.08, 0.92)

    // Horizontal motion loses only ~3.5% on bounce; damped Hermite stays smooth.
    const avgX = 0.5 * (a.velocity.x + b.velocity.x)
    const avgZ = 0.5 * (a.velocity.z + b.velocity.z)
    const hErr = Math.hypot(avgX - chordX, avgZ - chordZ)
    const hRef = Math.max(1, Math.hypot(chordX, chordZ))
    const hw = 1 - smooth((hErr / hRef - 0.18) / 0.3)
    const mx0 = T.MathUtils.lerp(dx, a.velocity.x * dt, hw)
    const mx1 = T.MathUtils.lerp(dx, b.velocity.x * dt, hw)
    const mz0 = T.MathUtils.lerp(dz, a.velocity.z * dt, hw)
    const mz1 = T.MathUtils.lerp(dz, b.velocity.z * dt, hw)

    const px = hermitePos(a.ball.x, mx0, b.ball.x, mx1, u)
    const pz = hermitePos(a.ball.z, mz0, b.ball.z, mz1, u)
    const vx = hermiteVel(a.ball.x, mx0, b.ball.x, mx1, u, invDt)
    const vz = hermiteVel(a.ball.z, mz0, b.ball.z, mz1, u, invDt)

    let py: number
    let vy: number
    if (u <= ub) {
      const s = u / ub
      const tb = ub * dt
      const k = h0 + a.velocity.y * tb
      py = R + (1 - s) * (h0 + s * k)
      vy = (-h0 + (1 - 2 * s) * k) / Math.max(1e-5, tb)
    } else {
      const s = (u - ub) / (1 - ub)
      const tp = (1 - ub) * dt
      const k = b.velocity.y * tp - h1
      py = R + s * (h1 - (1 - s) * k)
      vy = (h1 - (1 - 2 * s) * k) / Math.max(1e-5, tp)
    }
    outPos.set(px, Math.max(R, py), pz)
    outVel.set(vx, vy, vz)
    return
  }

  // Smooth flight/roll/dribble: detect impulses by comparing endpoint average vs chord.
  const avgX = 0.5 * (a.velocity.x + b.velocity.x)
  const avgY = 0.5 * (a.velocity.y + b.velocity.y)
  const avgZ = 0.5 * (a.velocity.z + b.velocity.z)
  const mismatch = Math.hypot(avgX - chordX, avgY - chordY, avgZ - chordZ)
  const speedA = a.velocity.length()
  const speedB = b.velocity.length()
  const chordSpeed = Math.hypot(chordX, chordY, chordZ)
  const maxSpeed = Math.max(speedA, speedB, chordSpeed)
  const dv = Math.hypot(
    b.velocity.x - a.velocity.x,
    b.velocity.y - a.velocity.y,
    b.velocity.z - a.velocity.z,
  )
  const maxSmoothDv = (24 + 0.045 * maxSpeed * maxSpeed) * dt + 1.8
  const reversed =
    speedA > 1 && speedB > 0.5 && a.velocity.dot(b.velocity) < -0.15 * speedA * speedB

  let w = 1
  if (a.owner !== b.owner || reversed || chordSpeed > 55) {
    w = 0
  } else {
    const tol = 0.65 + 0.14 * maxSpeed
    const wMismatch = 1 - smooth((mismatch - tol) / (tol * 1.15))
    const wDv = 1 - smooth((dv - maxSmoothDv) / (maxSmoothDv * 0.8 + 1))
    w = Math.min(wMismatch, wDv)
  }

  if (w <= 0.001) {
    outPos.set(a.ball.x + dx * u, Math.max(R, a.ball.y + dy * u), a.ball.z + dz * u)
    outVel.lerpVectors(a.velocity, b.velocity, u)
    return
  }

  const mx0 = T.MathUtils.lerp(dx, a.velocity.x * dt, w)
  const mx1 = T.MathUtils.lerp(dx, b.velocity.x * dt, w)
  const my0 = T.MathUtils.lerp(dy, a.velocity.y * dt, w)
  const my1 = T.MathUtils.lerp(dy, b.velocity.y * dt, w)
  const mz0 = T.MathUtils.lerp(dz, a.velocity.z * dt, w)
  const mz1 = T.MathUtils.lerp(dz, b.velocity.z * dt, w)

  const px = hermitePos(a.ball.x, mx0, b.ball.x, mx1, u)
  const py = hermitePos(a.ball.y, my0, b.ball.y, my1, u)
  const pz = hermitePos(a.ball.z, mz0, b.ball.z, mz1, u)
  outPos.set(px, Math.max(R, py), pz)

  const hvx = hermiteVel(a.ball.x, mx0, b.ball.x, mx1, u, invDt)
  const hvy = hermiteVel(a.ball.y, my0, b.ball.y, my1, u, invDt)
  const hvz = hermiteVel(a.ball.z, mz0, b.ball.z, mz1, u, invDt)
  if (w >= 0.999) {
    outVel.set(hvx, hvy, hvz)
  } else {
    outVel.set(
      T.MathUtils.lerp(T.MathUtils.lerp(a.velocity.x, b.velocity.x, u), hvx, w),
      T.MathUtils.lerp(T.MathUtils.lerp(a.velocity.y, b.velocity.y, u), hvy, w),
      T.MathUtils.lerp(T.MathUtils.lerp(a.velocity.z, b.velocity.z, u), hvz, w),
    )
  }
}

function interpGroundKinematics(
  aPos: V,
  aVel: V,
  aPace: number,
  bPos: V,
  bVel: V,
  bPace: number,
  dt: number,
  u: number,
  outPos: V,
  outVel: V,
): number {
  const dx = bPos.x - aPos.x
  const dy = bPos.y - aPos.y
  const dz = bPos.z - aPos.z
  const distSq = dx * dx + dz * dz

  // Guard against teleportation (e.g., set-piece cut or repositioning).
  if (distSq > 9 || dt <= 1e-5) {
    if (u < 0.5) {
      outPos.copy(aPos)
      outVel.copy(aVel)
      return aPace
    }
    outPos.copy(bPos)
    outVel.copy(bVel)
    return bPace
  }

  const invDt = 1 / dt
  const chordX = dx * invDt
  const chordZ = dz * invDt
  const avgX = 0.5 * (aVel.x + bVel.x)
  const avgZ = 0.5 * (aVel.z + bVel.z)
  const err = Math.hypot(avgX - chordX, avgZ - chordZ)
  const refSpeed = Math.max(1.2, Math.hypot(chordX, chordZ), aPace, bPace)
  const w = 1 - smooth((err / refSpeed - 0.18) / 0.36)

  const mx0 = T.MathUtils.lerp(dx, aVel.x * dt, w)
  const mx1 = T.MathUtils.lerp(dx, bVel.x * dt, w)
  const mz0 = T.MathUtils.lerp(dz, aVel.z * dt, w)
  const mz1 = T.MathUtils.lerp(dz, bVel.z * dt, w)

  const px = hermitePos(aPos.x, mx0, bPos.x, mx1, u)
  const pz = hermitePos(aPos.z, mz0, bPos.z, mz1, u)
  // Smooth vertical jump arc for wall players; always >= 0.
  const py = Math.max(0, aPos.y + dy * u)
  outPos.set(px, py, pz)

  const vx = hermiteVel(aPos.x, mx0, bPos.x, mx1, u, invDt)
  const vz = hermiteVel(aPos.z, mz0, bPos.z, mz1, u, invDt)
  outVel.set(vx, 0, vz)

  const hermitePace = Math.hypot(vx, vz)
  const linearPace = T.MathUtils.lerp(aPace, bPace, u)
  return T.MathUtils.lerp(linearPace, hermitePace, w * 0.85)
}

export function interpolateFrame(a: Frame, b: Frame, t: number, out?: Frame): Frame {
  const count = a.runners.length
  const dst = ensureFrameShape(out, count)
  const dt = b.time - a.time
  const u = dt > 1e-5 ? clamp((t - a.time) / dt) : 0

  dst.time = t
  dst.cue = u >= 1 ? b.cue : u <= 0 ? a.cue : undefined

  const pickB = u >= 0.5

  // Sub-frame accurate goal crossing so net ripple and reactions fire on the exact crossing instant.
  if (a.goal >= 0 && b.goal >= 0) {
    dst.goal = T.MathUtils.lerp(a.goal, b.goal, u)
    dst.scorer = a.scorer
    dst.side = a.side
    dst.celebrationStyle =
      a.celebrationStyle === b.celebrationStyle
        ? a.celebrationStyle
        : pickB
          ? b.celebrationStyle
          : a.celebrationStyle
    dst.hit.copy(a.hit)
  } else if (a.goal < 0 && b.goal >= 0) {
    const goalTime = b.time - b.goal
    if (t >= goalTime) {
      dst.goal = Math.max(0, t - goalTime)
      dst.scorer = b.scorer
      dst.side = b.side
      dst.celebrationStyle = b.celebrationStyle
      dst.hit.copy(b.hit)
    } else {
      dst.goal = -1
      dst.scorer = a.scorer
      dst.side = a.side
      dst.celebrationStyle = a.celebrationStyle
      dst.hit.copy(a.hit)
    }
  } else {
    dst.goal = -1
    dst.scorer = a.scorer
    dst.side = a.side
    dst.celebrationStyle =
      a.celebrationStyle === b.celebrationStyle
        ? a.celebrationStyle
        : pickB
          ? b.celebrationStyle
          : a.celebrationStyle
    dst.hit.copy(a.hit)
  }

  dst.seed = pickB ? b.seed : a.seed
  dst.owner = a.owner === b.owner ? a.owner : pickB ? b.owner : a.owner
  dst.shot = a.shot === b.shot ? a.shot : pickB ? b.shot : a.shot

  if (a.emotePlayer < 0 && b.emotePlayer >= 0 && b.emoteAge < 1) {
    const emoteStart = b.time - b.emoteAge
    if (t >= emoteStart) {
      dst.emotePlayer = b.emotePlayer
      dst.emoteKind = b.emoteKind
      dst.emoteAge = Math.max(0, t - emoteStart)
    } else {
      dst.emotePlayer = a.emotePlayer
      dst.emoteKind = a.emoteKind
      dst.emoteAge = a.emoteAge
    }
  } else {
    dst.emotePlayer =
      a.emotePlayer === b.emotePlayer ? a.emotePlayer : pickB ? b.emotePlayer : a.emotePlayer
    dst.emoteKind = a.emoteKind === b.emoteKind ? a.emoteKind : pickB ? b.emoteKind : a.emoteKind
    dst.emoteAge =
      a.emotePlayer === b.emotePlayer && Math.abs(b.emoteAge - a.emoteAge) < 2
        ? T.MathUtils.lerp(a.emoteAge, b.emoteAge, u)
        : pickB
          ? b.emoteAge
          : a.emoteAge
  }

  if (a.trailAge > 0 && b.trailAge >= a.trailAge) {
    dst.trailAge = T.MathUtils.lerp(a.trailAge, b.trailAge, u)
  } else if (a.trailAge <= 0 && b.trailAge > 0) {
    const startT = b.time - b.trailAge
    dst.trailAge = t > startT ? t - startT : 0
  } else {
    dst.trailAge = a.trailAge > 0 && !pickB ? a.trailAge : 0
  }

  if (a.trailAge <= 0 && b.trailAge > 0) {
    const launched = dst.trailAge > 0
    dst.bend = launched ? b.bend : a.bend
    dst.star = launched ? b.star : a.star
  } else {
    dst.bend =
      a.owner !== b.owner ? (pickB ? b.bend : a.bend) : T.MathUtils.lerp(a.bend, b.bend, u)
    dst.star = a.star === b.star ? a.star : pickB ? b.star : a.star
  }

  if (dt > 1e-5) {
    interpBall(a, b, dt, u, dst.ball, dst.velocity)
  } else {
    dst.ball.copy(a.ball)
    dst.velocity.copy(a.velocity)
  }

  dst.spin.copy(a.spin).slerp(b.spin, u).normalize()

  // Official
  const ao = a.official
  const bo = b.official
  const doff = dst.official
  doff.pace = interpGroundKinematics(
    ao.at,
    ao.vel,
    ao.pace,
    bo.at,
    bo.vel,
    bo.pace,
    dt,
    u,
    doff.at,
    doff.vel,
  )
  doff.heading = ao.heading + angleDelta(bo.heading - ao.heading) * u
  doff.cycle = interpMonotonicCycle(ao.cycle, bo.cycle, ao.pace, bo.pace, dt, u)

  // Runners
  for (let i = 0; i < count; i++) {
    const p = a.runners[i]
    const q = b.runners[i]
    const r = dst.runners[i]

    if (p.number !== q.number || p.sentOff !== q.sentOff) {
      copyRunnerFrame(pickB ? q : p, r)
      continue
    }

    r.number = p.number
    r.sentOff = p.sentOff
    r.holding = p.holding === q.holding ? p.holding : pickB ? q.holding : p.holding
    r.wall = p.wall === q.wall ? p.wall : pickB ? q.wall : p.wall

    r.pace = interpGroundKinematics(
      p.at,
      p.vel,
      p.pace,
      q.at,
      q.vel,
      q.pace,
      dt,
      u,
      r.at,
      r.vel,
    )
    r.heading = p.heading + angleDelta(q.heading - p.heading) * u
    r.cycle = interpMonotonicCycle(p.cycle, q.cycle, p.pace, q.pace, dt, u)
    r.bank = T.MathUtils.lerp(p.bank, q.bank, u)
    r.dive = T.MathUtils.lerp(p.dive, q.dive, u)
    r.height = T.MathUtils.lerp(p.height, q.height, u)
    r.tackle = T.MathUtils.lerp(p.tackle, q.tackle, u)
    r.fall = T.MathUtils.lerp(p.fall, q.fall, u)
    r.slide = interpSlide(p.slide, q.slide, dt, u)
    r.kicking = interpActionClock(p.kicking, q.kicking, dt, u, -0.5, 0.35)
    r.throwing = interpActionClock(p.throwing, q.throwing, dt, u, -0.45, 0.35)
    r.distribute = interpActionClock(p.distribute, q.distribute, dt, u, -0.45, 0.35)
    r.recovery = interpRecovery(p.recovery, q.recovery, dt, u)
    r.jockey = T.MathUtils.lerp(p.jockey, q.jockey, u)
    r.shield = T.MathUtils.lerp(p.shield, q.shield, u)
    r.shieldSide = T.MathUtils.lerp(p.shieldSide, q.shieldSide, u)
    r.trap = T.MathUtils.lerp(p.trap, q.trap, u)
    r.trapHeight = T.MathUtils.lerp(p.trapHeight, q.trapHeight, u)
    // interpActionClock projects a new wind-up back through this interval.
    const starting = (p.kicking > 0.35 || p.kicking < -0.65) && q.kicking >= -0.5 && q.kicking <= 0.35
    const strike = starting || pickB ? q : p
    r.kickFoot = strike.kickFoot
    r.kickStyle = strike.kickStyle
    r.strikePlan = strike.strikePlan
    r.tap = p.tap === undefined || q.tap === undefined ? (pickB ? q.tap : p.tap) :
      Math.abs(p.tap - q.tap) < 0.1 ? T.MathUtils.lerp(p.tap, q.tap, u) : (pickB ? q.tap : p.tap)
    r.strikeHeight = starting ? q.strikeHeight : T.MathUtils.lerp(p.strikeHeight, q.strikeHeight, u)
    r.header = interpActionClock(p.header, q.header, dt, u, -0.45, 0.6)
    // A knock arrives at once. Blended in, slow motion would never see it happen.
    r.stagger = q.stagger > p.stagger + 0.05 ? (pickB ? q.stagger : p.stagger) : T.MathUtils.lerp(p.stagger, q.stagger, u)
    const same = p.mood === q.mood && p.moodAge >= 0 && q.moodAge >= p.moodAge
    const felt = same || pickB ? q : p
    r.mood = felt.mood
    r.moodFor = felt.moodFor
    r.moodAge = same ? T.MathUtils.lerp(p.moodAge, q.moodAge, u) : felt.moodAge
    const planned = p.diveDue < 9 && q.diveDue < 9
    const plan = planned || pickB ? q : p
    r.diveDue = planned ? T.MathUtils.lerp(p.diveDue, q.diveDue, u) : plan.diveDue
    const taking = q.claiming > -9 && (pickB || p.claim === q.claim) ? q : p
    r.claim = taking.claim
    r.claiming = p.claim === q.claim && p.claiming > -9 && q.claiming > -9 ? T.MathUtils.lerp(p.claiming, q.claiming, u) : taking.claiming
    r.blocking = p.blocking > -9 && q.blocking > -9 ? T.MathUtils.lerp(p.blocking, q.blocking, u) : pickB ? q.blocking : p.blocking
    r.blockSide = pickB ? q.blockSide : p.blockSide
    r.headLost = pickB ? q.headLost : p.headLost
    r.slideAside = T.MathUtils.lerp(p.slideAside, q.slideAside, u)
    r.windup = pickB ? q.windup : p.windup
    r.diveFull = planned ? T.MathUtils.lerp(p.diveFull, q.diveFull, u) : plan.diveFull
    r.saveContact = u < 0.001 ? p.saveContact : u > 0.999 && q.saveContact
  }

  return dst
}

function sampleBallZAt(frames: readonly Frame[], targetT: number): number {
  const n = frames.length
  if (n === 0) return 0
  if (targetT <= frames[0].time) return frames[0].ball.z
  if (targetT >= frames[n - 1].time) return frames[n - 1].ball.z
  for (let i = 1; i < n; i++) {
    const b = frames[i]
    if (b.time >= targetT) {
      const a = frames[i - 1]
      const dt = b.time - a.time
      const u = dt > 1e-5 ? clamp((targetT - a.time) / dt) : 0
      return T.MathUtils.lerp(a.ball.z, b.ball.z, u)
    }
  }
  return frames[n - 1].ball.z
}

export function analyzeClip(frames: readonly Frame[]): ClipAnalysis {
  const n = frames.length
  if (n === 0) {
    return { tStart: 0, tEnd: 0, tStrike: -1, tGoal: -1, scorer: -1, side: 1, goalZ: 0 }
  }

  const tStart = frames[0].time
  const tEnd = frames[n - 1].time

  let tGoal = -1
  let scorer = -1
  let side = frames[n - 1].side || 1

  for (let i = 0; i < n; i++) {
    const f = frames[i]
    if (f.goal >= 0) {
      tGoal = f.time - f.goal
      scorer = f.scorer
      side = f.side || 1
      break
    }
  }

  const searchEnd = tGoal >= 0 ? tGoal - 0.015 : tEnd
  const searchWindowStart = tGoal >= 0 ? Math.max(tStart, tGoal - 3.5) : tStart

  let lastTrailStrike = -1
  let lastKickStrike = -1
  let lastShotOnset = -1
  let peakAccel = 0
  let peakAccelTime = -1

  for (let i = 0; i < n; i++) {
    const f = frames[i]
    if (f.time > searchEnd + 0.04) break
    const prev = i > 0 ? frames[i - 1] : null

    // 1. Star-strike trailAge onset (exact sub-frame launch instant).
    if (f.trailAge > 0 && (!prev || prev.trailAge <= 0 || f.trailAge < prev.trailAge - 0.05)) {
      const launchT = f.time - f.trailAge
      if (launchT <= searchEnd && launchT >= tStart - 0.5) {
        lastTrailStrike = launchT
      }
    }

    // 2. Shot launch release (owner releases ball into shot, or shot transitions true).
    if (
      f.time <= searchEnd &&
      f.shot &&
      f.owner < 0 &&
      (!prev || !prev.shot || prev.owner >= 0)
    ) {
      lastShotOnset = prev ? 0.5 * (prev.time + f.time) : f.time
    }

    // 3. Scorer (or shooter) kick/header impact clock crossing 0 before goal.
    if (f.time <= searchEnd + 0.04 && f.time >= searchWindowStart - 0.1) {
      const checkRunner = (idx: number) => {
        const r = f.runners[idx]
        if (!r || !prev) return
        const pr = prev.runners[idx]
        if (!pr) return
        if (pr.kicking < 0 && r.kicking >= 0 && r.kicking < 0.12) {
          const impactT = f.time - r.kicking
          if (impactT <= searchEnd && impactT >= searchWindowStart - 0.1) {
            lastKickStrike = impactT
          }
        }
        if (pr.header < 0 && r.header >= 0 && r.header < 0.12) {
          const impactT = f.time - r.header
          if (impactT <= searchEnd && impactT >= searchWindowStart - 0.1) {
            lastKickStrike = impactT
          }
        }
      }
      if (scorer >= 0) {
        checkRunner(scorer)
      } else if (f.shot || (prev && prev.shot)) {
        for (let rIdx = 0; rIdx < f.runners.length; rIdx++) checkRunner(rIdx)
      }
    }

    // 4. Peak ball acceleration impulse (launch kick / volley / header before goal).
    if (prev && f.time <= searchEnd && f.time >= searchWindowStart) {
      const dt = f.time - prev.time
      if (dt > 1e-4) {
        const dvx = f.velocity.x - prev.velocity.x
        const dvy = f.velocity.y - prev.velocity.y
        const dvz = f.velocity.z - prev.velocity.z
        const dv = Math.hypot(dvx, dvy, dvz)
        const prevSpeed = prev.velocity.length()
        const curSpeed = f.velocity.length()
        const accel = dv / dt
        const isLaunch =
          curSpeed > 7.5 && (curSpeed > prevSpeed + 3.5 || (curSpeed >= prevSpeed * 0.85 && dv > 8))
        if (isLaunch && accel > peakAccel && (accel > 55 || dv > 5.5)) {
          peakAccel = accel
          peakAccelTime = 0.5 * (prev.time + f.time)
        }
      }
    }
  }

  let tStrike = -1
  if (lastTrailStrike >= 0 && (tGoal < 0 || tGoal - lastTrailStrike < 3.5)) {
    tStrike = lastTrailStrike
  } else if (lastKickStrike >= 0) {
    tStrike = lastKickStrike
  } else if (lastShotOnset >= 0) {
    tStrike = lastShotOnset
  } else if (peakAccelTime >= 0) {
    tStrike = peakAccelTime
  }

  if (tStrike >= 0) {
    const strikeMax = tGoal >= 0 ? Math.min(tEnd, tGoal) : tEnd
    tStrike = T.MathUtils.clamp(tStrike, tStart, Math.max(tStart, strikeMax))
  }

  const focusT = tGoal >= 0 ? tGoal : tStrike >= 0 ? tStrike : tEnd
  const goalZ = sampleBallZAt(frames, focusT)

  return { tStart, tEnd, tStrike, tGoal, scorer, side, goalZ }
}

// Smooth C1 raised-cosine broadcast speed-ramp curve (EA FC / Sky Sports goal replay cadence).
export function replaySpeedAt(t: number, tStrike: number, tGoal: number, baseRate = 0.55): number {
  const safeBase = Math.max(0.05, Number.isFinite(baseRate) ? baseRate : 0.55)
  const hasStrike = Number.isFinite(tStrike) && tStrike >= 0
  const hasGoal = Number.isFinite(tGoal) && tGoal >= 0
  if (!hasStrike && !hasGoal) return safeBase

  const scale = safeBase / 0.55
  const APPROACH = 0.86
  const STRIKE = 0.28
  const GOAL = 0.34
  const CELEBRATE = 0.72

  let rate: number
  if (hasStrike && hasGoal && tStrike < tGoal) {
    const approachEnd = tStrike - 0.55
    const strikeIn = tStrike - 0.12
    const goalIn = tGoal - 0.15
    const goalOut = tGoal + 0.35
    const celebrateFull = tGoal + 0.95

    if (t <= approachEnd) {
      rate = APPROACH
    } else if (t < strikeIn) {
      rate = raisedCosine(APPROACH, STRIKE, (t - approachEnd) / (strikeIn - approachEnd))
    } else if (goalIn > tStrike + 0.25) {
      const strikeOut = tStrike + 0.25
      if (t <= strikeOut) {
        rate = STRIKE
      } else if (t < goalIn) {
        rate = raisedCosine(STRIKE, GOAL, (t - strikeOut) / (goalIn - strikeOut))
      } else if (t <= goalOut) {
        rate = GOAL
      } else if (t < celebrateFull) {
        rate = raisedCosine(GOAL, CELEBRATE, (t - goalOut) / (celebrateFull - goalOut))
      } else {
        rate = CELEBRATE
      }
    } else {
      const strikeOut = Math.max(strikeIn, Math.min(tStrike + 0.25, tGoal - 0.04))
      const goalSettle = Math.max(strikeOut + 0.08, Math.min(tGoal + 0.12, goalOut))
      if (t <= strikeOut) {
        rate = STRIKE
      } else if (t < goalSettle) {
        rate = raisedCosine(STRIKE, GOAL, (t - strikeOut) / (goalSettle - strikeOut))
      } else if (t <= goalOut) {
        rate = GOAL
      } else if (t < celebrateFull) {
        rate = raisedCosine(GOAL, CELEBRATE, (t - goalOut) / (celebrateFull - goalOut))
      } else {
        rate = CELEBRATE
      }
    }
  } else if (hasStrike && !hasGoal) {
    const approachEnd = tStrike - 0.55
    const strikeIn = tStrike - 0.12
    const strikeOut = tStrike + 0.25
    const exitFull = tStrike + 0.85
    if (t <= approachEnd) {
      rate = APPROACH
    } else if (t < strikeIn) {
      rate = raisedCosine(APPROACH, STRIKE, (t - approachEnd) / (strikeIn - approachEnd))
    } else if (t <= strikeOut) {
      rate = STRIKE
    } else if (t < exitFull) {
      rate = raisedCosine(STRIKE, CELEBRATE, (t - strikeOut) / (exitFull - strikeOut))
    } else {
      rate = CELEBRATE
    }
  } else {
    const approachEnd = tGoal - 0.6
    const goalIn = tGoal - 0.15
    const goalOut = tGoal + 0.35
    const celebrateFull = tGoal + 0.95
    if (t <= approachEnd) {
      rate = APPROACH
    } else if (t < goalIn) {
      rate = raisedCosine(APPROACH, GOAL, (t - approachEnd) / (goalIn - approachEnd))
    } else if (t <= goalOut) {
      rate = GOAL
    } else if (t < celebrateFull) {
      rate = raisedCosine(GOAL, CELEBRATE, (t - goalOut) / (celebrateFull - goalOut))
    } else {
      rate = CELEBRATE
    }
  }

  return Math.max(0.08, rate * scale)
}

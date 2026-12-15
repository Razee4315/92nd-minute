import * as T from 'three'
import { Vector3 as V } from 'three'
import { clamp, R, slideDuration, smooth } from './play'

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
}

export type Frame = {
  time: number
  goal: number
  scorer: number
  side: number
  owner: number
  shot: boolean
  trailAge: number
  official: OfficialFrame
  hit: V
  ball: V
  spin: T.Quaternion
  velocity: V
  runners: RunnerFrame[]
}

const GRAVITY = 9.81
const angleDelta = (d: number) => Math.atan2(Math.sin(d), Math.cos(d))
const strideRate = (pace: number) => (pace > 0.12 ? 0.62 + 0.536 * Math.sqrt(pace) : 0)

export function createEmptyFrame(count: number): Frame {
  return {
    time: 0,
    goal: -1,
    scorer: -1,
    side: 1,
    owner: -1,
    shot: false,
    trailAge: 0,
    official: { at: new V(), vel: new V(), heading: 0, pace: 0, cycle: 0 },
    hit: new V(),
    ball: new V(),
    spin: new T.Quaternion(),
    velocity: new V(),
    runners: Array.from({ length: count }, () => ({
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
    })),
  }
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

  // Sub-frame accurate goal crossing so net ripple and reactions fire on the exact crossing instant.
  if (a.goal >= 0 && b.goal >= 0) {
    dst.goal = T.MathUtils.lerp(a.goal, b.goal, u)
    dst.scorer = a.scorer
    dst.side = a.side
    dst.hit.copy(a.hit)
  } else if (a.goal < 0 && b.goal >= 0) {
    const goalTime = b.time - b.goal
    if (t >= goalTime) {
      dst.goal = Math.max(0, t - goalTime)
      dst.scorer = b.scorer
      dst.side = b.side
      dst.hit.copy(b.hit)
    } else {
      dst.goal = -1
      dst.scorer = a.scorer
      dst.side = a.side
      dst.hit.copy(a.hit)
    }
  } else {
    dst.goal = -1
    dst.scorer = a.scorer
    dst.side = a.side
    dst.hit.copy(a.hit)
  }

  const pickB = u >= 0.5
  dst.owner = a.owner === b.owner ? a.owner : pickB ? b.owner : a.owner
  dst.shot = a.shot === b.shot ? a.shot : pickB ? b.shot : a.shot

  if (a.trailAge > 0 && b.trailAge >= a.trailAge) {
    dst.trailAge = T.MathUtils.lerp(a.trailAge, b.trailAge, u)
  } else if (a.trailAge <= 0 && b.trailAge > 0) {
    const startT = b.time - b.trailAge
    dst.trailAge = t > startT ? t - startT : 0
  } else {
    dst.trailAge = a.trailAge > 0 && !pickB ? a.trailAge : 0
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
      const src = pickB ? q : p
      r.number = src.number
      r.at.copy(src.at)
      r.vel.copy(src.vel)
      r.heading = src.heading
      r.pace = src.pace
      r.cycle = src.cycle
      r.bank = src.bank
      r.dive = src.dive
      r.height = src.height
      r.kicking = src.kicking
      r.throwing = src.throwing
      r.distribute = src.distribute
      r.recovery = src.recovery
      r.tackle = src.tackle
      r.slide = src.slide
      r.fall = src.fall
      r.holding = src.holding
      r.sentOff = src.sentOff
      r.wall = src.wall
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
  }

  return dst
}

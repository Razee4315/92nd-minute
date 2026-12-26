import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { clamp, R } from './play'
import { flightLaunch } from './flight'
import { clearSpin, dragFlightTime, resolveWoodworkCollision, stepBallPhysics, type SpinState } from './matchPhysics'

export type Setup = {
  distance: number
  offset: number
  wall: number
  count: number
  bonus: number
  high: number
  keeper: number
  keeperX?: number
}
export const stages: Setup[] = [
  { distance: 19, offset: 0, wall: 2.25, count: 3, bonus: -2.96, high: 1.89, keeper: -0.27 },
  { distance: 21, offset: -6, wall: -1.95, count: 3, bonus: 2.94, high: 0.58, keeper: 0.38 },
  { distance: 23, offset: 5, wall: 0.88, count: 4, bonus: 2.85, high: 1.87, keeper: -0.54 },
  { distance: 24, offset: -8, wall: -1.25, count: 4, bonus: -2.79, high: 1.88, keeper: 0.63 },
  { distance: 27, offset: 2, wall: 0.38, count: 5, bonus: -2.97, high: 1.91, keeper: -0.28 },
]
export type Aim = { z: number; y: number; curl: number }
export type Outcome =
  | 'Goal'
  | 'Top bins'
  | 'Bullseye'
  | 'Saved'
  | 'Blocked'
  | 'Off the post'
  | 'Crossbar'
  | 'Too high'
  | 'Short'
  | 'Wide'
export const origin = (s: Setup) => new V(105 - s.distance, R, s.offset)
export function wall(s: Setup) {
  const start = origin(s)
  const axis = new V(s.distance, 0, s.wall - s.offset).normalize()
  const center = start.addScaledVector(axis, 9.15).setY(0)
  return Array.from({ length: s.count }, (_, i) =>
    center.clone().addScaledVector(new V(-axis.z, 0, axis.x), 0.584 * (i - (s.count - 1) / 2)),
  )
}
export function jump(time: number, i: number) {
  const u = clamp((time - 0.105 - (i % 3) * 0.023) / 0.5)
  return 4 * u * (1 - u) * (0.285 + (i % 2) * 0.043)
}
export const chargeAt = (seconds: number) => 1 - Math.abs(((seconds / 0.98) % 2) - 1)
export const sweet = (power: number) => power >= 0.61 && power <= 0.82
const dt = 1 / 240
const spinAxis = new V(0, 1, 0)
export function launch(s: Setup, a: Aim, power: number) {
  const start = origin(s)
  const range = Math.hypot(s.distance, a.z - s.offset)
  const speed = Math.min(35, (16 + power * 15) * (s.count ? range / s.distance : 1))
  const lateral = -a.curl * Math.min(12.4, 12 * (speed / 27) ** 2)
  const top = 0.8 + 1.5 * clamp(power)
  const time = dragFlightTime(range, speed)
  const height = a.y + Math.min(0, power - 0.61) * 3.8 + Math.max(0, power - 0.82) * 6.8
  const v = new V(s.distance, 0, a.z - start.z).normalize().multiplyScalar(speed)
  v.y = (height - R) / time + Math.min(10.5, time * (4.9 + top * 0.5))
  v.z -= lateral * Math.min(1, time * 0.5)
  const way = flightLaunch(v, s.distance, height - R, a.z - start.z, speed, lateral, top, 13)
  const spin: SpinState = { side: lateral, top, rate: 1, roll: 3 * top, way }
  const q = new Quaternion().setFromAxisAngle(spinAxis, 0.65)
  return { p: start, v, q, lateral, spin }
}
export function trace(s: Setup, a: Aim, power: number) {
  const state = launch(s, a, power),
    points = [state.p.clone()]
  for (let i = 0; i < 600 && state.p.x < 105; i++) {
    stepBallPhysics(state, state.spin, dt)
    if (i % 7 === 6) points.push(state.p.clone())
  }
  points.push(state.p)
  return points
}
export function simulate(s: Setup, a: Aim, power: number, opponents?: V[], rotation?: Quaternion) {
  const state = launch(s, a, power)
  const { p, q, v, spin } = state
  if (rotation) q.copy(rotation)
  // An advancing keeper meets a shot in front of his current stance. If
  // the attacker has already rounded him there is no second save on the line.
  const plane = s.keeperX === undefined ? 104.3 : s.keeperX - 0.26
  const inFront = p.x <= plane
  const speed = v.length() * 3.6,
    defenders = opponents ?? wall(s)
  const frames: { p: V; q: Quaternion; v: V }[] = []
  let result: Outcome | undefined,
    event = 0,
    scored = false,
    points = 0,
    netTime = 0
  let reach = 0,
    height = 1,
    meet = 0
  const deflect = (why: Outcome, t: number, side: number) => {
    event = t
    result = why
    clearSpin(spin)
    v.set(-v.x * 0.28, Math.max(1.8, Math.abs(v.y) * 0.6), side * 4)
  }
  for (let i = 0; i < 1160; i++) {
    frames.push({ p: p.clone(), q: q.clone(), v: v.clone() })
    const t = (i + 1) * dt
    stepBallPhysics(state, spin, dt, scored)
    if (scored) {
      if (!netTime && p.x >= 106.65) netTime = t
      if (p.y > 2.36) {
        p.y = 2.36
        v.y = -Math.abs(v.y) * 0.24
      }
      if (Math.abs(p.z) > 3.55) {
        p.z = Math.sign(p.z) * 3.55
        v.z *= -0.28
      }
    }
    if (result) {
      if (t - event > 1.06) break
      continue
    }
    for (const [j, d] of defenders.entries()) {
      const dy = p.y - (opponents ? 0 : jump(t, j))
      const radius = dy > 1.57 ? 0.24 : 0.343
      if (dy > -0.065 && dy < 1.87 && Math.hypot(p.x - d.x, p.z - d.z) < radius) {
        deflect('Blocked', t, Math.sign(p.z - d.z))
        break
      }
    }
    if (!result && !meet && inFront && p.x >= plane) {
      meet = t
      height = p.y
      const gap = p.z - s.keeper
      const span = Math.min(2.64, 1.52 + 1.85 * (t - 0.65))
      reach = MathUtils.clamp(gap, -span, span)
      const zone = (p.y - 0.97) / 1.39
      if ((Math.abs(gap) < 0.52 && p.y < 2.02) || (gap / span) ** 2 + zone ** 2 < 1) {
        deflect('Saved', t, Math.sign(gap))
      }
    }
    if (!result && p.x >= 104.8) {
      if (resolveWoodworkCollision(state, frames[i].p)) {
        clearSpin(spin)
        // A glance off the inside can still go in. Only settle the outcome
        // at impact when the rebound actually heads away from the goal.
        if (v.x <= 0) {
          result = Math.abs(p.y - 2.5) < Math.abs(Math.abs(p.z) - 3.66) ? 'Crossbar' : 'Off the post'
          event = t
        }
      }
      if (!result && p.x >= 105 + R) {
        event = t
        if (Math.abs(p.z) > 3.55) result = 'Wide'
        else if (p.y > 2.33) result = 'Too high'
        else {
          scored = true
          const hit = Math.hypot(p.y - s.high, p.z - s.bonus) < 0.46
          const bins = Math.abs(p.z) > 2.63 && p.y > 1.62
          result = hit ? 'Bullseye' : bins ? 'Top bins' : 'Goal'
          points = 100 + (hit ? 150 : bins ? 50 : 0) + (sweet(power) ? 25 : 0)
        }
      }
    }
  }
  if (!result) {
    // Very weak or severely bent efforts from the halfway end of a break
    // can run out of pace. Return a playable miss instead of crashing.
    result = Math.abs(p.z) > 3.66 ? 'Wide' : 'Short'
    event = (frames.length - 1) * dt
  }
  return { frames, result, scored, event, netTime, points, speed, reach, height, meet, power }
}
export type Shot = ReturnType<typeof simulate>
export function sampleShot(shot: Shot, time: number) {
  const f = MathUtils.clamp(time / dt, 0, shot.frames.length - 1)
  const a = shot.frames[Math.floor(f)],
    b = shot.frames[Math.ceil(f)]
  return {
    p: a.p.clone().lerp(b.p, f % 1),
    q: a.q.clone().slerp(b.q, f % 1),
    v: a.v.clone().lerp(b.v, f % 1),
  }
}

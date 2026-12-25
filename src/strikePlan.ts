import { MathUtils, Vector3 as V } from 'three'
import { smooth } from './play'

const { clamp, lerp } = MathUtils

/**
 * One immutable point of agreement between the sim, IK and replay. The ball
 * is reach metres ahead of this root and width metres to its left at impact.
 * Keep values, never references to the live ball or player vectors.
 */
export type StrikePlan = Readonly<{
  x: number
  z: number
  yaw: number
  reach: number
  width: number
  run: number
  duration: number
  speed: number
  up: number
  punt?: boolean
  finish?: 'driven' | 'chip'
}>

/** A short restart can still be a complete turn. Walk round the spot,
 * even if the pass goes back towards the keeper. */
export function setApproach(at: V, face: V, spot: V, out: V, wind: number) {
  const plant = spot.clone().setY(0).addScaledVector(out, -0.56)
  const back = at.clone().sub(spot).setY(0)
  const radius = back.length()
  const yaw = Math.atan2(out.x, out.z)
  const diff = Math.atan2(-back.x, -back.z) - yaw
  const angle = Math.atan2(Math.sin(diff), Math.cos(diff))
  const turn = Math.acos(clamp(face.dot(out), -1, 1))
  const around = smooth((Math.abs(angle) - 0.7) / 0.55)
  const distance = lerp(at.distanceTo(plant), Math.hypot(radius - 0.56, 0.64 * angle), around)
  const duration = Math.max(wind, 0.045 + distance / 5.2, 0.04 + turn / 11)
  return { start: at.clone(), plant, duration, yaw, radius, angle, around }
}

export function approachStep(run: ReturnType<typeof setApproach>, spot: V, before: number, pos: V, vel: V) {
  const { start, plant, duration, yaw, radius, angle, around } = run
  const t = clamp((duration - before) / (duration - 0.045), 0, 1)
  const u = smooth(t), rate = 6 * t * (1 - t) / (duration - 0.045)
  pos.lerpVectors(start, plant, u)
  vel.subVectors(plant, start).multiplyScalar(rate)
  if (around > 0 && t < 1) {
    // Close the distance first, then curve into the supporting step.
    const a = yaw + angle * (1 - u)
    const x = Math.sin(a), z = Math.cos(a)
    const r = lerp(radius, 0.56, u * (2 - u))
    const inward = (radius - 0.56) * 2 * (1 - u)
    pos.x = lerp(pos.x, spot.x - r * x, around)
    pos.z = lerp(pos.z, spot.z - r * z, around)
    vel.x = lerp(vel.x, (inward * x + r * angle * z) * rate, around)
    vel.z = lerp(vel.z, (inward * z - r * angle * x) * rate, around)
  }
}

/** The last dribble touch can run ahead of a sprinting player. Shorten that
 * touch before computing a pass or shot if he cannot get there in time. */
export function collectRoll(at: V, vel: V, time: number, forward: V, spot: V, miss: V) {
  // He has to slow on a cut. Letting his full sprint carry him through
  // a reversal also forces him to orbit the ball faster than he can run.
  const pace = vel.length()
  const along = pace > 0.01 ? forward.dot(vel) / pace : 1
  const carry = time * lerp(0.92, 0.49, smooth((0.75 - along) / 1.57))
  const dx = spot.x - at.x - vel.x * carry
  const dz = spot.z - at.z - vel.z * carry
  const f = clamp(dx * forward.x + dz * forward.z, 0.51, 0.67)
  const l = clamp(dx * forward.z - dz * forward.x, -0.15, 0.15)
  miss.set(f * forward.x + l * forward.z - dx, 0, f * forward.z - l * forward.x - dz)
  const gap = miss.length()
  const allowance = Math.max(0.11, time * lerp(2.7, 0.82, smooth((pace - 2) / 6)))
  miss.multiplyScalar(gap > allowance ? 1 - allowance / gap : 0)
  spot.add(miss)
}

/** Choose the root from his line of travel. Let a fast runner reach further
 * and use the space to the side of his boot rather than dragging both feet
 * over to a point directly behind the ball. */
export function arrangeKick(at: V, vel: V, spot: V, yaw: number, foot: number, duration: number,
  impulse: V, style: number, root: V, finish?: StrikePlan['finish']): StrikePlan {
  const speed = impulse.length()
  const fx = Math.sin(yaw), fz = Math.cos(yaw), sign = foot ? -1 : 1
  const dx = spot.x - at.x - vel.x * duration * 0.9
  const dz = spot.z - at.z - vel.z * duration * 0.9
  const forward = dx * fx + dz * fz
  const across = (dx * fz - dz * fx) * sign
  const volley = style === 4
  const high = smooth((spot.y - 0.36) / 0.67)
  const reach = volley ? 0.65 + high * 0.13 - 0.046 * smooth((spot.y - 1.02) / 0.22)
    : clamp(0.56 + (forward - 0.56) * 0.88, 0.525, 0.649)
  const width = sign * (volley ? 0.07 + high * 0.075 : clamp(across * 0.85, -0.025, 0.185))
  root.set(clamp(spot.x - fx * reach - fz * width, -0.6, 105.6), 0,
    clamp(spot.z - fz * reach + fx * width, -34.5, 34.5))
  const run = smooth((vel.length() - 1.45) / 3.6)
  return { x: root.x, z: root.z, yaw, reach, width, run, duration, speed, up: impulse.y / Math.max(0.01, speed), finish }
}

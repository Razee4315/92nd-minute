import { Quaternion, Vector3 } from 'three'
import { R } from './play'
import { groundLaunchSpeed, PASS_ROLL, stepBallPhysics, type SpinState } from './matchPhysics'
import type { Surface } from './weather'

export type RestartAim = {
  x: number
  z: number
  elevation: number
  speed: number
  /** Sideways bend, positive toward +Z on screen. */
  curve?: number
  /** Topspin that brings a shot down behind the wall. */
  dip?: number
  /** Expected error of a shot in radians, growing when it is forced. */
  spread?: number
  /** Metres to the chosen place, for a ball played along the ground. */
  reach?: number
}

/** World heading, degrees above horizontal and km/h to launch velocity in m/s. */
export function restartVelocity(aim: RestartAim, out = new Vector3()): Vector3 {
  const angle = aim.elevation * Math.PI / 180
  const speed = aim.speed / 3.6
  return out.set(aim.x, 0, aim.z).normalize()
    .multiplyScalar(speed * Math.cos(angle)).setY(speed * Math.sin(angle))
}

/** Spin the boot gives a dead ball. Match and the drawn guide share it, so the line is honest. */
export function restartRoll(velocity: Vector3) {
  return velocity.y > 0.6 ? 0 : velocity.length() * PASS_ROLL
}

const body = { p: new Vector3(), v: new Vector3(), q: new Quaternion() }
const spin: SpinState = { side: 0, top: 0, rate: 1 }
const before = new Vector3()
const STEP = 1 / 60

/** Flies the aimed kick to its first bounce, or to the plane `goalX`. Leaves the point in `end`. */
function fly(aim: RestartAim, from: Vector3, surface: Surface, goalX: number | null, end: Vector3) {
  body.p.copy(from)
  restartVelocity(aim, body.v)
  spin.side = aim.curve ?? 0
  spin.top = aim.dip ?? 0
  spin.knuckle = 0
  spin.rate = 1
  spin.way = undefined
  spin.roll = restartRoll(body.v)
  const way = goalX === null ? 0 : Math.sign(goalX - from.x)
  for (let i = 0; i < 600; i++) {
    before.copy(body.p)
    const falling = body.v.y
    stepBallPhysics(body, spin, STEP, false, surface)
    if (goalX !== null) {
      if ((body.p.x - goalX) * way >= 0) {
        const t = (goalX - before.x) / (body.p.x - before.x)
        return end.copy(before).lerp(body.p, t)
      }
    } else if (falling < 0 && body.p.y <= R + 1e-4) {
      const drop = before.y - (before.y + falling * STEP)
      return end.copy(before).lerp(body.p, drop > 1e-4 ? Math.min(1, (before.y - R) / drop) : 1).setY(R)
    }
    if (body.v.lengthSq() < 0.02) break
  }
  return end.copy(body.p)
}

const hit = new Vector3()

/** Height and sideways place of the ball where it passes `range` metres from the kick. */
export function passing(aim: RestartAim, from: Vector3, range: number, surface: Surface, out: Vector3) {
  return fly(aim, from, surface, from.x + range * aim.x, out)
}

/**
 * Turns a chosen place into a kick. On the pitch the elevation is kept and the pace solved; on the
 * goal mouth the pace is kept and the lift solved. Curl bends the line without moving the target.
 * Returns where the kick comes down, short of the target when it is out of range.
 */
export function aimAt(
  aim: RestartAim, from: Vector3, target: Vector3, onGoal: boolean,
  surface: Surface, maxSpeed: number, arrive = 6.5,
) {
  const range = Math.max(1.5, Math.hypot(target.x - from.x, target.z - from.z))
  const bearing = Math.atan2(target.z - from.z, target.x - from.x)
  let turn = 0
  const flat = !onGoal && aim.elevation < 2
  aim.reach = flat ? range : undefined
  if (flat) aim.speed = Math.min(maxSpeed, groundLaunchSpeed(range, arrive, surface) * 3.6)
  for (let i = 0; i < 9; i++) {
    aim.x = Math.cos(bearing + turn)
    aim.z = Math.sin(bearing + turn)
    if (flat) break
    fly(aim, from, surface, onGoal ? target.x : null, hit)
    const flown = Math.max(0.5, Math.hypot(hit.x - from.x, hit.z - from.z))
    const drift = Math.atan2(hit.z - from.z, hit.x - from.x) - bearing
    const wide = Math.atan2(Math.sin(drift), Math.cos(drift))
    turn = Math.min(0.9, Math.max(-0.9, turn - wide * 0.92))
    if (onGoal) {
      const short = Math.abs(hit.x - target.x) > 0.6
      const miss = short ? 0.12 : Math.atan2(target.y - hit.y, range)
      aim.elevation = Math.min(42, Math.max(0, aim.elevation + miss * 57.3 * 0.95))
      if (Math.abs(target.y - hit.y) < 0.02 && Math.abs(wide) < 6e-4) break
    } else {
      aim.speed = Math.min(maxSpeed, Math.max(8, aim.speed * Math.sqrt(range / flown)))
      if (Math.abs(range - flown) < 0.04 && Math.abs(wide) < 6e-4) break
    }
  }
  return flat ? target : hit
}

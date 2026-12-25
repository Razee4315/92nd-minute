import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { R, smooth } from './play'
import { feel, type Surface } from './weather'

const cap = MathUtils.clamp
const up = new V(0, 1, 0)
const _a = new V()
const _perp = new V()
const _axis = new V()
const _q = new Quaternion()
type BallStep = { bounced: boolean; impactSpeed: number; impactAt: number; impactX: number; impactZ: number }
const _ballStepResult: BallStep = { bounced: false, impactSpeed: 0, impactAt: 0, impactX: 0, impactZ: 0 }

export const DRAG_K = 0.013
export const GRAVITY = 9.81
export const TURF_FRICTION = 1.32
export const SLOW_TURF_FRICTION = 1.9
/** Dry earth grabs a rolling ball harder than cut turf. */
export const SOIL_FRICTION = 1.24
/** Sliding friction (m/s2) while a struck ball still skids faster than it rolls. */
const SKID_GRASS = 4.1
const SKID_SOIL = 5.2
/** A leather shell settles with 40% of its slip lost from travel and 60% gained as roll. */
const SHELL = 0.4
export const POST_Z = 3.66
export const CROSSBAR_Y = 2.5
export const WOODWORK_RADIUS = 0.168

export type BallBody = {
  p: V
  v: V
  q: Quaternion
}

export type SpinState = {
  /** Lateral Magnus acceleration scale (positive = curves toward +Z on screen). */
  side: number
  /** Vertical Magnus acceleration scale (positive = topspin dip, negative = backspin float). */
  top: number
  /** Remaining visual spin intensity for airborne rotation. */
  rate: number
  /**
   * Forward surface speed of the ball (spin x radius, m/s). Equal to ground speed when rolling,
   * lower while skidding, negative with backspin. Left undefined it is taken from the motion.
   */
  roll?: number
  /** Which way the ball set off along X, so a curling cross keeps bending the same way throughout. */
  way?: number
  /** Knuckleball vortex instability intensity (0..1) on straight high-power strikes. */
  knuckle?: number
}

export function clearSpin(spin: SpinState) {
  spin.side = 0
  spin.top = 0
  spin.rate = 0
  spin.knuckle = 0
  spin.roll = spin.way = undefined
}

/**
 * Unit vector perpendicular to horizontal ball travel, oriented toward +Z (screen-down)
 * so left/right screen curl feels consistent regardless of attacking direction.
 */
export function lateralPerp(vx: number, vz: number, out = new V(), way?: number) {
  const hSpeed = Math.hypot(vx, vz)
  if (hSpeed < 1e-4) return out.set(0, 0, 1)
  const dirSign = way ?? (vx < -1e-4 ? -1 : 1)
  return out.set((-dirSign * vz) / hSpeed, 0, (dirSign * vx) / hSpeed)
}

/**
 * Integrates free-flight and turf-rolling ball physics with aerodynamic drag,
 * perpendicular Magnus curl, topspin dip / backspin float, spin-coupled bounce,
 * realistic grass deceleration, and true 3D visual spin quaternion.
 */
export function stepBallPhysics(
  ball: BallBody,
  spin: SpinState,
  h: number,
  net = false,
  surface: Surface = 'grass',
): BallStep {
  const { p, v, q } = ball
  const ground = p.y <= R + 1e-4 && Math.abs(v.y) <= 0.01
  let remainder = 0
  if (ground) {
    p.y = R
    v.y = 0
  }
  const pitch = feel[surface]
  const soil = pitch.soil
  const speed = v.length()
  const hSpeed = Math.hypot(v.x, v.z)

  let roll = spin.roll ?? (ground ? hSpeed : spin.top * 3)

  if (Math.abs(spin.side) <= 0.01) spin.way = undefined
  else spin.way ??= v.x < -1e-4 ? -1 : 1

  const a = _a.copy(v).multiplyScalar(-DRAG_K * speed)

  if (ground) {
    if (hSpeed > 1e-4) {
      const slip = hSpeed - roll
      let decel: number
      if (Math.abs(slip) > 0.06) {
        // Struck balls skid first. Sliding friction trades travel for spin until the
        // leather grips, then only the gentler rolling resistance is left.
        const lost = Math.min((soil ? SKID_SOIL : SKID_GRASS) * pitch.skid * h, Math.abs(slip) * SHELL)
        decel = (Math.sign(slip) * lost) / h
        roll += Math.sign(slip) * lost * ((1 - SHELL) / SHELL)
      } else {
        // Slightly higher turf resistance at low rolling speeds so gentle passes settle crisply.
        const lowFactor = 1 - smooth((hSpeed - 1.2) / 3.4)
        const mu = TURF_FRICTION + (SLOW_TURF_FRICTION - TURF_FRICTION) * lowFactor
        decel = Math.min(mu * (soil ? SOIL_FRICTION : 1) * pitch.roll, hSpeed / h)
        roll = Math.max(0, hSpeed - decel * h)
      }
      a.x -= (v.x / hSpeed) * decel
      a.z -= (v.z / hSpeed) * decel
      // Grass-skid lateral swerve so curled ground through balls bend around defenders back onto target.
      if (Math.abs(spin.side) > 0.01) {
        const perp = lateralPerp(v.x, v.z, _perp, spin.way)
        a.addScaledVector(perp, spin.side * cap(hSpeed / 18, 0.15, 1) * 0.42)
      }
    } else roll = 0
    spin.side *= Math.exp(-h * 1.45)
    spin.top *= Math.exp(-h * 5.0)
    spin.rate *= Math.exp(-h * 3.0)
    if (spin.knuckle) spin.knuckle = 0
  } else {
    a.y -= GRAVITY
    if (hSpeed > 0.35) {
      // Sub-linear Magnus scaling sustains late-flight whip and dip as aerodynamic drag slows the ball.
      const speedScale = Math.pow(cap(hSpeed / 22, 0.2, 1.35), 0.62)
      if (Math.abs(spin.side) > 0.01) {
        const perp = lateralPerp(v.x, v.z, _perp, spin.way)
        a.addScaledVector(perp, spin.side * speedScale)
      }
      if (Math.abs(spin.top) > 0.01) {
        const lateDip = spin.top > 0 && v.y < 1.5 ? 1 + 0.18 * cap((1.5 - v.y) / 4.5, 0, 1) : 1
        a.y -= spin.top * speedScale * lateDip
      }
      if (spin.knuckle && spin.knuckle > 0.01 && hSpeed > 9) {
        const perp = lateralPerp(v.x, v.z, _perp, spin.way)
        const kn = spin.knuckle * cap((hSpeed - 9) / 14, 0, 1)
        const phase = p.x * 0.37 + p.z * 0.29 + p.y * 0.61
        const flutter = Math.sin(phase * 1.45) * 1.85 + Math.cos(phase * 0.82) * 0.95
        a.addScaledVector(perp, kn * flutter)
        if (v.y < 1.8) {
          a.y -= kn * 1.35 * cap((1.8 - v.y) / 4.5, 0, 1)
        }
      }
    }
    // Resolve impact at its sub-frame time. Clamping below-ground samples to
    // the grass used to lose a fractional step at every bounce, so the same
    // cross skidded farther on slower devices.
    if (p.y + h * (v.y + 0.5 * a.y * h) <= R && a.y < 0) {
      const height = Math.max(0, p.y - R)
      const normalSpeed = Math.sqrt(v.y * v.y - 2 * a.y * height)
      const at = v.y < 0 ? 2 * height / (normalSpeed - v.y) : (v.y + normalSpeed) / -a.y
      remainder = Math.max(0, h - at)
      h = Math.min(h, at)
    }
    const decay = Math.exp(-h * 0.2)
    spin.side *= decay
    spin.top *= decay
    spin.rate *= Math.exp(-h * 0.16)
    if (spin.knuckle) spin.knuckle *= Math.exp(-h * 0.38)
  }

  if (net && p.x > 106.68) {
    a.x -= 310 * (p.x - 106.68) + 19 * v.x
    a.z -= 12 * v.z
    a.y -= 7 * v.y
  }

  p.addScaledVector(v, h).addScaledVector(a, 0.5 * h * h)
  v.addScaledVector(a, h)

  const impactX = p.x, impactZ = p.z
  let bounced = false
  let impactSpeed = 0
  if (remainder > 0 || (!ground && p.y <= R && v.y < 0)) {
    p.y = R
    impactSpeed = -v.y
    if (impactSpeed > 0.58) {
      bounced = true
      // Lively pitch restitution, slightly more damped on heavy slams. Packed earth is
      // livelier and never quite level: the same pebble always throws the ball the same way.
      let restitution = cap(0.55 - 0.011 * impactSpeed, 0.41, 0.55) + (soil ? 0.055 : 0)
      if (soil) restitution *= 1 + 0.07 * Math.sin(p.x * 3.1 + p.z * 4.3) * smooth(impactSpeed / 3)
      // Very small impacts compress the turf and roll out. Tapering the
      // return avoids an extra bouncing step on one frame rate only.
      const rebound = smooth((impactSpeed - 0.55) / 1.17)
      restitution *= pitch.bounce * rebound
      v.y = impactSpeed * restitution

      // The contact patch grips against the slip between travel and spin. Backspin checks
      // up, topspin kicks on, and a flat skidding ball picks up forward roll.
      const onImpact = Math.hypot(v.x, v.z)
      if (onImpact > 1e-3) {
        const slip = onImpact - roll
        const grip = Math.min((soil ? 0.3 : 0.25) * pitch.grip * (1 + restitution) * impactSpeed, SHELL * Math.abs(slip))
        const kick = Math.sign(slip) * grip
        const keep = Math.max(0.3, (onImpact - kick) / onImpact) * (1 - 0.018 * Math.min(1.4, impactSpeed / 5))
        roll += kick * ((1 - SHELL) / SHELL)
        v.x *= keep
        v.z *= keep
        if (soil && impactSpeed > 1.2) {
          const skew = 0.035 * Math.sin(p.x * 3.5 - p.z * 4.7) * smooth(impactSpeed / 5)
          const vx = v.x
          v.x -= v.z * skew
          v.z += vx * skew
        }
      }

      // Side-spin grips turf slightly on bounce, adding subtle lateral kick.
      if (Math.abs(spin.side) > 0.25 && hSpeed > 1) {
        const perp = lateralPerp(v.x, v.z, _perp, spin.way)
        v.addScaledVector(perp, cap(spin.side * 0.06, -0.8, 0.8))
      }

      spin.side *= 0.52
      spin.top *= 0.42
      spin.rate *= 0.65
      if (spin.knuckle) spin.knuckle = 0
    } else {
      v.y = 0
      // A grazing contact merges into ordinary skid resistance.
      const glide = 1 - Math.max(0, impactSpeed) * 0.003
      v.x *= glide
      v.z *= glide
    }
  }

  spin.roll = roll
  // The visible spin is the simulated spin: roll along travel, plus sidespin about the vertical.
  _axis.crossVectors(up, v)
  const len = _axis.length()
  if (len > 1e-4) q.premultiply(_q.setFromAxisAngle(_axis.divideScalar(len), (roll * h) / R))
  if (Math.abs(spin.side) > 0.1) {
    // Positive side-spin curves +Z; for +X flight, CCW-from-above (+Y) bends -Z,
    // so align visual spin with the true Magnus sense.
    const dirSign = spin.way ?? (v.x < -1e-4 ? -1 : 1)
    q.premultiply(_q.setFromAxisAngle(up, -dirSign * spin.side * (ground ? 0.85 : 2.2) * h))
  }

  if (remainder > 1e-8) stepBallPhysics(ball, spin, remainder, net, surface)
  _ballStepResult.bounced = bounced
  _ballStepResult.impactSpeed = impactSpeed
  _ballStepResult.impactAt = h
  _ballStepResult.impactX = impactX
  _ballStepResult.impactZ = impactZ
  return _ballStepResult
}

const landingProbe: BallBody = { p: new V(), v: new V(), q: new Quaternion() }
const landingSpin: SpinState = { side: 0, top: 0, rate: 0 }

/** First turf contact, with the same curl, drag and backspin as a live kick.
 * This is a prediction only. The match ball and its spin are never modified. */
export function predictLanding(out: V, ball: BallBody, spin: SpinState, surface: Surface) {
  const probe = landingProbe
  probe.p.copy(ball.p)
  probe.v.copy(ball.v)
  probe.q.identity()
  landingSpin.way = landingSpin.roll = landingSpin.knuckle = undefined
  Object.assign(landingSpin, spin)
  const dt = 1 / 90
  for (let i = 0; i < 405; i++) {
    if (probe.p.y <= R + 1e-4 && Math.abs(probe.v.y) < 0.01) {
      out.copy(probe.p).setY(0)
      return i * dt
    }
    const value = stepBallPhysics(probe, landingSpin, dt, false, surface)
    if (value.bounced || value.impactSpeed > 0) {
      out.set(value.impactX, 0, value.impactZ)
      return i * dt + value.impactAt
    }
  }
  out.copy(probe.p).setY(0)
  return Infinity
}

function segmentCircleT(
  a0: number,
  b0: number,
  a1: number,
  b1: number,
  cx: number,
  cy: number,
  radius: number,
): number {
  const fx = a0 - cx
  const fy = b0 - cy
  const c = fx * fx + fy * fy - radius * radius
  if (c <= 0) return 0
  const da = a1 - a0
  const db = b1 - b0
  const a = da * da + db * db
  if (a < 1e-10) return Infinity
  const b = fx * da + fy * db
  const disc = b * b - a * c
  if (disc < 0) return Infinity
  const t = (-b - Math.sqrt(disc)) / a
  return t >= 0 && t <= 1 ? t : Infinity
}

/**
 * Resolves cylindrical collision against goalposts and crossbar so grazing shots
 * can ricochet in off the inside of the woodwork or deflect wide cleanly, while
 * dead-center hits rebound straight back into play. When `prevPos` is supplied,
 * performs a swept segment-vs-cylinder test so high-speed shots never tunnel.
 */
export function resolveWoodworkCollision(ball: BallBody, prevPos?: V): boolean {
  const { p, v } = ball
  const midX = prevPos ? (p.x + prevPos.x) * 0.5 : p.x
  const goalX = midX < 52.5 ? 0 : 105
  const dxGoal = p.x - goalX
  if (prevPos) {
    const prevDxGoal = prevPos.x - goalX
    const crossed = dxGoal * prevDxGoal <= 0
    if (
      !crossed &&
      Math.abs(dxGoal) > WOODWORK_RADIUS + 0.05 &&
      Math.abs(prevDxGoal) > WOODWORK_RADIUS + 0.05
    )
      return false

    // Find earliest swept hit across both vertical posts and the horizontal crossbar.
    let bestT = Infinity
    let hitKind: 0 | 1 | 2 = 0 // 1 = post, 2 = crossbar
    let hitPostZ = 0

    for (const side of [-1, 1]) {
      const postZ = side * POST_Z
      const t = segmentCircleT(prevPos.x, prevPos.z, p.x, p.z, goalX, postZ, WOODWORK_RADIUS)
      if (t < bestT) {
        const hitY = prevPos.y + (p.y - prevPos.y) * t
        if (hitY <= CROSSBAR_Y + 0.08) {
          bestT = t
          hitKind = 1
          hitPostZ = postZ
        }
      }
    }

    const barT = segmentCircleT(prevPos.x, prevPos.y, p.x, p.y, goalX, CROSSBAR_Y, WOODWORK_RADIUS)
    if (barT < bestT) {
      const hitZ = prevPos.z + (p.z - prevPos.z) * barT
      if (Math.abs(hitZ) <= POST_Z + 0.08) {
        bestT = barT
        hitKind = 2
      }
    }

    if (hitKind === 1) {
      const cx = prevPos.x + (p.x - prevPos.x) * bestT
      const cy = prevPos.y + (p.y - prevPos.y) * bestT
      const cz = prevPos.z + (p.z - prevPos.z) * bestT
      const dx = cx - goalX
      const dz = cz - hitPostZ
      const dist = Math.hypot(dx, dz)
      const nx = dist > 1e-4 ? dx / dist : midX < 52.5 ? 1 : -1
      const nz = dist > 1e-4 ? dz / dist : 0
      const vn = v.x * nx + v.z * nz
      if (vn < 0) {
        const restitution = 0.56
        const tx = -nz
        const tz = nx
        const vt = v.x * tx + v.z * tz
        const newVn = -vn * restitution
        const newVt = vt * 0.82
        v.x = nx * newVn + tx * newVt
        v.z = nz * newVn + tz * newVt
        v.y *= 0.72
        const pushOut = WOODWORK_RADIUS + 0.02
        p.x = goalX + nx * pushOut
        p.y = Math.max(R, cy)
        p.z = hitPostZ + nz * pushOut
        return true
      }
    } else if (hitKind === 2) {
      const cx = prevPos.x + (p.x - prevPos.x) * bestT
      const cy = prevPos.y + (p.y - prevPos.y) * bestT
      const cz = prevPos.z + (p.z - prevPos.z) * bestT
      const dx = cx - goalX
      const dy = cy - CROSSBAR_Y
      const dist = Math.hypot(dx, dy)
      const nx = dist > 1e-4 ? dx / dist : midX < 52.5 ? 1 : -1
      const ny = dist > 1e-4 ? dy / dist : -1
      const vn = v.x * nx + v.y * ny
      if (vn < 0) {
        const restitution = 0.58
        const tx = -ny
        const ty = nx
        const vt = v.x * tx + v.y * ty
        const newVn = -vn * restitution
        const newVt = vt * 0.84
        v.x = nx * newVn + tx * newVt
        v.y = ny * newVn + ty * newVt
        v.z *= 0.85
        const pushOut = WOODWORK_RADIUS + 0.02
        p.x = goalX + nx * pushOut
        p.y = Math.max(R, CROSSBAR_Y + ny * pushOut)
        p.z = cz
        return true
      }
    }
    return false
  }

  if (Math.abs(dxGoal) > WOODWORK_RADIUS + 0.05) return false

  // Check both vertical posts first (cylinders along Y at (goalX, y, ±POST_Z)).
  if (p.y <= CROSSBAR_Y + 0.08) {
    for (const side of [-1, 1]) {
      const postZ = side * POST_Z
      const dx = p.x - goalX
      const dz = p.z - postZ
      const distSq = dx * dx + dz * dz
      if (distSq < WOODWORK_RADIUS * WOODWORK_RADIUS) {
        const dist = Math.sqrt(distSq)
        const nx = dist > 1e-4 ? dx / dist : p.x < 52.5 ? 1 : -1
        const nz = dist > 1e-4 ? dz / dist : 0
        const vn = v.x * nx + v.z * nz
        if (vn < 0) {
          // Reflect normal component with metallic bounce; keep tangential glide.
          const restitution = 0.56
          const tx = -nz
          const tz = nx
          const vt = v.x * tx + v.z * tz
          const newVn = -vn * restitution
          const newVt = vt * 0.82
          v.x = nx * newVn + tx * newVt
          v.z = nz * newVn + tz * newVt
          v.y *= 0.72
          const pushOut = WOODWORK_RADIUS + 0.02
          p.x = goalX + nx * pushOut
          p.z = postZ + nz * pushOut
          return true
        }
      }
    }
  }

  // Check horizontal crossbar (cylinder along Z at (goalX, CROSSBAR_Y, z)).
  if (Math.abs(p.z) <= POST_Z + 0.08) {
    const dx = p.x - goalX
    const dy = p.y - CROSSBAR_Y
    const distSq = dx * dx + dy * dy
    if (distSq < WOODWORK_RADIUS * WOODWORK_RADIUS) {
      const dist = Math.sqrt(distSq)
      const nx = dist > 1e-4 ? dx / dist : p.x < 52.5 ? 1 : -1
      const ny = dist > 1e-4 ? dy / dist : -1
      const vn = v.x * nx + v.y * ny
      if (vn < 0) {
        const restitution = 0.58
        const tx = -ny
        const ty = nx
        const vt = v.x * tx + v.y * ty
        const newVn = -vn * restitution
        const newVt = vt * 0.84
        v.x = nx * newVn + tx * newVt
        v.y = ny * newVn + ty * newVt
        v.z *= 0.85
        const pushOut = WOODWORK_RADIUS + 0.02
        p.x = goalX + nx * pushOut
        p.y = Math.max(R, CROSSBAR_Y + ny * pushOut)
        return true
      }
    }
  }

  return false
}

/**
 * Analytical flight time through quadratic air drag for a given horizontal speed and distance.
 */
export function dragFlightTime(distance: number, speed: number) {
  return Math.expm1(DRAG_K * Math.max(1.5, distance)) / (DRAG_K * Math.max(1, speed))
}

/**
 * Required horizontal speed to cover `distance` on grass or air in `duration`,
 * compensating for aerodynamic drag and (on ground passes) turf rolling resistance.
 * `roll` is how hard this weather makes the pitch hold the ball, against dry turf.
 */
export function launchHorizontalSpeed(distance: number, duration: number, ground: boolean, roll = 1) {
  const dragSpeed = Math.expm1(DRAG_K * distance) / (DRAG_K * Math.max(0.15, duration))
  // Compensate gently for rolling turf friction so ground passes reach target in stride.
  const turfComp = ground ? 0.48 * TURF_FRICTION * roll * Math.min(duration, 1.35) : 0.35
  return cap(dragSpeed + turfComp, 2.5, 32)
}

const _probeBall: BallBody = { p: new V(), v: new V(), q: new Quaternion() }
const _probeSpin: SpinState = { side: 0, top: 0, rate: 0, roll: 0 }
const _run = { t: 0 }
/** Share of launch speed that a side-foot pass already carries as forward roll. */
export const PASS_ROLL = 0.62

/** Speed left after a side-footed ball has run `distance` metres, 0 when it stops short. */
function groundRun(distance: number, launch: number, surface: Surface) {
  _probeBall.p.set(0, R, 0)
  _probeBall.v.set(launch, 0, 0)
  _probeSpin.side = _probeSpin.top = _probeSpin.rate = 0
  _probeSpin.roll = launch * PASS_ROLL
  _run.t = 0
  // The coarse step reads long, hard passes up to 1 m/s fast. Dry pitches are tuned around
  // that; rain and snow use the match's own step, or the error would grow with the friction.
  const h = feel[surface].weather === 'sunny' ? 0.02 : 1 / 90
  while (_probeBall.p.x < distance && _run.t < 6) {
    stepBallPhysics(_probeBall, _probeSpin, h, false, surface)
    _run.t += h
    if (_probeBall.v.x < 0.15) return 0
  }
  return _probeBall.v.x
}
/**
 * Launch speed for a ground pass that should still travel at `arrive` m/s when it reaches
 * `distance`, through the skid, the roll and the air. Runs once per kick.
 */
export function groundLaunchSpeed(distance: number, arrive: number, surface: Surface) {
  let lo = arrive
  let hi = 34
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) * 0.5
    if (groundRun(distance, mid, surface) < arrive) lo = mid
    else hi = mid
  }
  return hi
}
export function groundPassTime(distance: number, launch: number, surface: Surface) {
  groundRun(distance, launch, surface)
  return _run.t
}

export type RoleTraits = {
  /** Relative top pace multiplier (~0.96 - 1.05). */
  pace: number
  /** Acceleration & tight-cut agility multiplier (~0.92 - 1.12). */
  agility: number
  /** Stamina drain multiplier (lower = better endurance). */
  staminaDrain: number
  /** Physical shielding / tackle stability bonus (~0.95 - 1.08). */
  strength: number
  /** Passing / first-touch composure (~0.94 - 1.08). */
  technique: number
}

function computeRoleTraits(role: number, shape: '4-3-3' | '4-4-2' | '3-5-2'): RoleTraits {
  if (role === 0) {
    return { pace: 0.96, agility: 1.0, staminaDrain: 0.65, strength: 1.05, technique: 0.95 }
  }
  if (shape === '4-3-3') {
    if (role === 1 || role === 4)
      return { pace: 1.025, agility: 1.03, staminaDrain: 0.92, strength: 1.0, technique: 1.0 }
    if (role === 2 || role === 3)
      return { pace: 0.965, agility: 0.92, staminaDrain: 0.95, strength: 1.08, technique: 0.96 }
    if (role === 5 || role === 6 || role === 7)
      return { pace: 0.995, agility: 1.04, staminaDrain: 0.88, strength: 1.01, technique: 1.06 }
    if (role === 8 || role === 10)
      return { pace: 1.045, agility: 1.1, staminaDrain: 0.96, strength: 0.95, technique: 1.06 }
    return { pace: 1.02, agility: 1.05, staminaDrain: 0.97, strength: 1.04, technique: 1.05 }
  }
  if (shape === '4-4-2') {
    if (role === 1 || role === 4)
      return { pace: 1.02, agility: 1.02, staminaDrain: 0.92, strength: 1.01, technique: 1.0 }
    if (role === 2 || role === 3)
      return { pace: 0.965, agility: 0.92, staminaDrain: 0.95, strength: 1.08, technique: 0.96 }
    if (role === 5 || role === 8)
      return { pace: 1.035, agility: 1.08, staminaDrain: 0.91, strength: 0.96, technique: 1.04 }
    if (role === 6 || role === 7)
      return { pace: 0.99, agility: 1.02, staminaDrain: 0.88, strength: 1.03, technique: 1.05 }
    return { pace: 1.025, agility: 1.06, staminaDrain: 0.96, strength: 1.03, technique: 1.05 }
  }
  // 3-5-2
  if (role === 1 || role === 2 || role === 3)
    return { pace: 0.97, agility: 0.93, staminaDrain: 0.95, strength: 1.08, technique: 0.97 }
  if (role === 4 || role === 8)
    return { pace: 1.035, agility: 1.05, staminaDrain: 0.87, strength: 0.99, technique: 1.03 }
  if (role === 5 || role === 6 || role === 7)
    return { pace: 0.995, agility: 1.05, staminaDrain: 0.88, strength: 1.01, technique: 1.07 }
  return { pace: 1.03, agility: 1.06, staminaDrain: 0.96, strength: 1.03, technique: 1.05 }
}

const ROLE_TRAITS_CACHE: Record<'4-3-3' | '4-4-2' | '3-5-2', readonly RoleTraits[]> = {
  '4-3-3': Array.from({ length: 11 }, (_, role) => computeRoleTraits(role, '4-3-3')),
  '4-4-2': Array.from({ length: 11 }, (_, role) => computeRoleTraits(role, '4-4-2')),
  '3-5-2': Array.from({ length: 11 }, (_, role) => computeRoleTraits(role, '3-5-2')),
}

/**
 * Role-specific physical and technical profiles aligned with formation slots.
 * Subtle enough to keep balance tight while making positions and subs genuinely distinct.
 */
export function roleTraits(role: number, shape: '4-3-3' | '4-4-2' | '3-5-2'): RoleTraits {
  return ROLE_TRAITS_CACHE[shape][role] ?? computeRoleTraits(role, shape)
}

export type KinematicRunner = {
  pos: V
  vel: V
  face: V
  cycle: number
  bank: number
  energy: number
  dive: number
  role: number
  /** Current acceleration, carried between steps so effort ramps up instead of switching on. */
  ax?: number
  az?: number
  /** Body yaw rate (rad/s). */
  turn?: number
}

export type KinematicOpts = {
  /** Close-control dribbling or low-speed nimble mode. */
  closeControl: boolean
  /** True when currently carrying the ball. */
  carrying: boolean
  /** Role traits for acceleration/agility/stamina scaling. */
  traits: RoleTraits
  /** Desired look direction when nearly stationary (optional). */
  lookWish?: V
  /** Defensive jockey/contain mode: preserve facing toward carrier without velocity-facing fight or extra backpedal throttle. */
  jockey?: boolean
  /** How quickly the legs take up a new effort, in seconds. Shortest for the player under the thumb. */
  ramp?: number
  /** Share of the available braking and drive this runner is willing to spend (0..1). */
  effort?: number
}

/**
 * Turns the body with its own inertia: the hips wind up, swing and settle. Yaw changes
 * in play go through here, so nothing downstream sees the facing jump.
 */
export function turnToward(
  p: Pick<KinematicRunner, 'face' | 'turn'>,
  yaw: number,
  h: number,
  maxRate: number,
  stiffness = 13,
) {
  const current = Math.atan2(p.face.x, p.face.z)
  const diff = Math.atan2(Math.sin(yaw - current), Math.cos(yaw - current))
  // Never ask for more than closes the gap this step, so 30 Hz settles like 120 Hz.
  const want = cap(diff * Math.min(stiffness, 0.8 / h), -maxRate, maxRate)
  const rate = p.turn ?? 0
  const swing = maxRate * 14 * h
  p.turn = rate + cap(want - rate, -swing, swing)
  const at = current + p.turn * h
  p.face.set(Math.sin(at), 0, Math.cos(at))
}

/**
 * Friction-limited runner. Effort is split along and across the direction of travel:
 * - the drive is strongest off the mark and fades towards top pace, so a run builds
 * - turning is limited by grip, so the radius grows with speed; sharp changes plant and push off again
 * - the hips lead the feet into a turn, and the lean follows the real sideways force
 */
export function stepPlayerKinematics(
  p: KinematicRunner,
  wish: V,
  h: number,
  opts: KinematicOpts,
) {
  const speed = Math.hypot(p.vel.x, p.vel.z)
  let wx = wish.x
  let wz = wish.z
  let want = Math.hypot(wx, wz)
  const fatigue = 0.84 + 0.16 * smooth(p.energy / 0.55)
  const agility = opts.traits.agility * fatigue * (opts.effort ?? 1)
  const sprintLoad = smooth((speed - 5.3) / 2.6)

  // Outfielders cannot backpedal at full forward sprint speed.
  if (p.role && !opts.jockey && want > 0.2) {
    const slow = 0.82 + 0.18 * Math.max(0, (wx * p.face.x + wz * p.face.z) / want)
    wx *= slow
    wz *= slow
    want *= slow
  }

  // Travel axis: where the momentum points, or where the player wants to go from rest.
  let ux = p.face.x
  let uz = p.face.z
  if (speed > 0.3) {
    ux = p.vel.x / speed
    uz = p.vel.z / speed
  } else if (want > 0.05) {
    ux = wx / want
    uz = wz / want
  }
  const align = want > 0.2 && speed > 0.3 ? (ux * wx + uz * wz) / want : 1
  // Carry most of the pace through a gentle bend. Past a right angle, brake for real.
  const along = align > 0 ? want * (align + (1 - align) * 0.72 * align) : want * align
  const across = ux * wz - uz * wx

  const drive = (opts.closeControl ? 20.5 : 19) * agility * Math.max(0.1, 1 - speed / 10.6)
  const plant = align < -0.2 && speed > 1.6 ? 1.18 : 1
  const brake = (opts.closeControl ? 17.5 : 15.2 - 2.6 * sprintLoad) * agility * plant
  const grip = (opts.closeControl ? 20.5 - 4 * sprintLoad : 17.2 - 4.2 * sprintLoad) * agility
  const push = cap((along - (p.vel.x * ux + p.vel.z * uz)) * 9, -brake, drive)
  const side = cap(across * 11, -grip, grip)
  const blend = 1 - Math.exp(-h / (opts.ramp ?? 0.045))
  let ax = p.ax ?? 0
  let az = p.az ?? 0
  ax += (ux * push - uz * side - ax) * blend
  az += (uz * push + ux * side - az) * blend
  p.vel.x += ax * h
  p.vel.z += az * h
  let newSpeed = Math.hypot(p.vel.x, p.vel.z)
  if (want < 0.02 && newSpeed < 0.07) {
    p.vel.set(0, 0, 0)
    ax = az = newSpeed = 0
  }
  p.ax = ax
  p.az = az

  p.pos.addScaledVector(p.vel, h)
  p.pos.x = cap(p.pos.x, -0.75, 105.75)
  p.pos.z = cap(p.pos.z, -34.65, 34.65)

  // Lean into the force the boots are really making.
  const lateral = p.face.x * az - p.face.z * ax
  const desiredBank = cap(lateral * 0.0215 * smooth(Math.max(newSpeed, want) / 1.6), -0.31, 0.31)
  p.bank += (1 - Math.exp(-h * 10.5)) * (desiredBank - p.bank)

  if (p.dive === 0 && !opts.jockey && (p.role || opts.carrying)) {
    let fx = 0
    let fz = 0
    if (want > 0.15) {
      // Hips lead: halfway to the new line in a jog, a little less at full tilt, and
      // further round once the player has planted to come back.
      const lead = newSpeed < 0.4 ? 1 : align < -0.2 ? 0.62 : 0.5 - 0.18 * sprintLoad
      const inv = newSpeed > 0.05 ? (1 - lead) / newSpeed : 0
      fx = p.vel.x * inv + (wx / want) * lead
      fz = p.vel.z * inv + (wz / want) * lead
    } else if (newSpeed > 0.9) {
      fx = p.vel.x
      fz = p.vel.z
    } else if (opts.lookWish) {
      fx = opts.lookWish.x
      fz = opts.lookWish.z
    }
    if (fx * fx + fz * fz > 1e-4) {
      const rate = (opts.closeControl ? 11.6 : 9.4 - 2.4 * sprintLoad) * agility
      turnToward(p, Math.atan2(fx, fz), h, rate)
    } else p.turn = (p.turn ?? 0) * Math.exp(-h * 14)
  }

  if (newSpeed > 0.12) p.cycle += h * (0.62 + 0.536 * Math.sqrt(newSpeed))

  // Stamina drain/recovery scaled by effort and player role endurance.
  const drainRate =
    newSpeed > 5.95
      ? -0.06 * opts.traits.staminaDrain * (1 + 0.25 * cap((newSpeed - 5.95) / 2.2, 0, 1))
      : newSpeed < 4.2
        ? 0.022 / opts.traits.staminaDrain
        : -0.003
  p.energy = cap(p.energy + h * drainRate, 0.05, 1)
}

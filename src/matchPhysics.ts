import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { R, smooth } from './play'

const cap = MathUtils.clamp
const up = new V(0, 1, 0)
const _a = new V()
const _perp = new V()
const _axis = new V()
const _q = new Quaternion()
const _targetWish = new V()
const _ballStepResult = { bounced: false, impactSpeed: 0 }

export const DRAG_K = 0.013
export const GRAVITY = 9.81
export const TURF_FRICTION = 1.32
export const SLOW_TURF_FRICTION = 1.9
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
  /** Knuckleball vortex instability intensity (0..1) on straight high-power strikes. */
  knuckle?: number
}

export function clearSpin(spin: SpinState) {
  spin.side = 0
  spin.top = 0
  spin.rate = 0
  spin.knuckle = 0
}

/**
 * Unit vector perpendicular to horizontal ball travel, oriented toward +Z (screen-down)
 * so left/right screen curl feels consistent regardless of attacking direction.
 */
export function lateralPerp(vx: number, vz: number, out = new V()) {
  const hSpeed = Math.hypot(vx, vz)
  if (hSpeed < 1e-4) return out.set(0, 0, 1)
  const dirSign = vx < -1e-4 ? -1 : 1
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
  surface: 'grass' | 'soil' = 'grass',
): { bounced: boolean; impactSpeed: number } {
  const { p, v, q } = ball
  const ground = p.y <= R + 1e-4 && v.y <= 0.01
  const speed = v.length()
  const hSpeed = Math.hypot(v.x, v.z)

  const a = _a.copy(v).multiplyScalar(-DRAG_K * speed)

  if (ground) {
    if (hSpeed > 1e-4) {
      // Slightly higher turf resistance at low rolling speeds so gentle passes settle crisply.
      const lowFactor = 1 - smooth((hSpeed - 1.2) / 3.4)
      const mu = TURF_FRICTION + (SLOW_TURF_FRICTION - TURF_FRICTION) * lowFactor
      // Firm packed earth carries a rolling ball farther than cut turf.
      const decel = Math.min(mu * (surface === 'soil' ? 0.84 : 1), hSpeed / h)
      a.x -= (v.x / hSpeed) * decel
      a.z -= (v.z / hSpeed) * decel
      // Grass-skid lateral swerve so curled ground through balls bend around defenders back onto target.
      if (Math.abs(spin.side) > 0.01) {
        const perp = lateralPerp(v.x, v.z, _perp)
        a.addScaledVector(perp, spin.side * cap(hSpeed / 18, 0.15, 1) * 0.42)
      }
    }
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
        const perp = lateralPerp(v.x, v.z, _perp)
        a.addScaledVector(perp, spin.side * speedScale)
      }
      if (Math.abs(spin.top) > 0.01) {
        const lateDip = spin.top > 0 && v.y < 1.5 ? 1 + 0.18 * cap((1.5 - v.y) / 4.5, 0, 1) : 1
        a.y -= spin.top * speedScale * lateDip
      }
      if (spin.knuckle && spin.knuckle > 0.01 && hSpeed > 9) {
        const perp = lateralPerp(v.x, v.z, _perp)
        const kn = spin.knuckle * cap((hSpeed - 9) / 14, 0, 1)
        const phase = p.x * 0.37 + p.z * 0.29 + p.y * 0.61
        const flutter = Math.sin(phase * 1.45) * 1.85 + Math.cos(phase * 0.82) * 0.95
        a.addScaledVector(perp, kn * flutter)
        if (v.y < 1.8) {
          a.y -= kn * 1.35 * cap((1.8 - v.y) / 4.5, 0, 1)
        }
      }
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

  let bounced = false
  let impactSpeed = 0
  if (p.y < R) {
    p.y = R
    impactSpeed = -v.y
    if (impactSpeed > 0.44) {
      bounced = true
      // Lively pitch restitution, slightly more damped on heavy slams.
      const restitution = cap(0.55 - 0.011 * impactSpeed, 0.41, 0.55)
      v.y = impactSpeed * (restitution + (surface === 'soil' ? 0.055 : 0))

      // Wet-turf spin bite: backspin checks up harder, topspin skids forward faster.
      const steepness = cap(impactSpeed / Math.max(1.5, hSpeed), 0, 1.4)
      const spinKick =
        spin.top < 0
          ? cap(spin.top * 0.036, -0.1, 0)
          : cap(spin.top * 0.024, 0, 0.055)
      const retain = cap(0.955 - steepness * 0.095 + spinKick, 0.72, 0.985)
      v.x *= retain
      v.z *= retain

      // Side-spin grips turf slightly on bounce, adding subtle lateral kick.
      if (Math.abs(spin.side) > 0.25 && hSpeed > 1) {
        const perp = lateralPerp(v.x, v.z, _perp)
        v.addScaledVector(perp, cap(spin.side * 0.06, -0.8, 0.8))
      }

      spin.side *= 0.52
      spin.top *= 0.42
      spin.rate *= 0.65
      if (spin.knuckle) spin.knuckle = 0
    } else {
      v.y = 0
      v.x *= 0.985
      v.z *= 0.985
    }
  }

  // Update visual ball orientation quaternion: exact no-slip rolling on grass,
  // realistic sidespin + topspin/backspin rotation in flight.
  if (ground) {
    _axis.crossVectors(up, v)
    const len = _axis.length()
    if (len > 1e-4) {
      q.premultiply(_q.setFromAxisAngle(_axis.divideScalar(len), (len * h) / R))
    }
    if (Math.abs(spin.side) > 0.1) {
      const dirSign = v.x < -1e-4 ? -1 : 1
      q.premultiply(_q.setFromAxisAngle(up, -dirSign * spin.side * 0.85 * h))
    }
  } else {
    _axis.crossVectors(up, v)
    const hLen = _axis.length()
    if (hLen > 1e-4) {
      // Backspin rotates opposite rolling direction; topspin accelerates forward spin; knuckleballs tumble slowly.
      const knScale = spin.knuckle ? 1 - 0.65 * cap(spin.knuckle, 0, 1) : 1
      const pitchSpin = ((hLen / R) * 0.23 + spin.top * 3.8) * knScale
      q.premultiply(_q.setFromAxisAngle(_axis.divideScalar(hLen), pitchSpin * h))
    }
    if (Math.abs(spin.side) > 0.1) {
      // Positive side-spin curves +Z; for +X flight, CCW-from-above (+Y) bends -Z,
      // so align visual spin with the true Magnus sense.
      const dirSign = v.x < -1e-4 ? -1 : 1
      const yawSpin = -dirSign * spin.side * 2.2
      q.premultiply(_q.setFromAxisAngle(up, yawSpin * h))
    }
  }

  _ballStepResult.bounced = bounced
  _ballStepResult.impactSpeed = impactSpeed
  return _ballStepResult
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
 */
export function launchHorizontalSpeed(distance: number, duration: number, ground: boolean) {
  const dragSpeed = Math.expm1(DRAG_K * distance) / (DRAG_K * Math.max(0.15, duration))
  // Compensate gently for rolling turf friction so ground passes reach target in stride.
  const turfComp = ground ? 0.48 * TURF_FRICTION * Math.min(duration, 1.35) : 0.35
  return cap(dragSpeed + turfComp, 2.5, 32)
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
}

/**
 * Momentum-based athletic runner step:
 * - Crisp off-the-mark burst with natural top-end build-up
 * - High lateral grip & pivot speed during close-control jogging
 * - Realistic sprint inertia & carving lean on sharp high-speed cuts
 * - Smooth face rotation even when initiating turns from rest
 */
export function stepPlayerKinematics(
  p: KinematicRunner,
  wish: V,
  h: number,
  opts: KinematicOpts,
) {
  const prevSpeed = p.vel.length()
  const wishSpeed = wish.length()
  const fatigue = 0.84 + 0.16 * smooth(p.energy / 0.55)
  const agility = opts.traits.agility * fatigue

  // Compute alignment between current velocity and desired velocity.
  let align = 1
  if (prevSpeed > 0.35 && wishSpeed > 0.2) {
    align = (p.vel.x * wish.x + p.vel.z * wish.z) / (prevSpeed * wishSpeed)
  }

  // Decompose acceleration vs braking vs lateral cutting.
  const sprintLoad = smooth((prevSpeed - 5.3) / 2.6)
  const braking = wishSpeed < prevSpeed - 0.4 || align < 0.2
  const reversing = align < -0.25 && prevSpeed > 1.2

  let accel: number
  if (reversing) {
    // Hard plant-and-cut deceleration: quicker in close control, carries genuine momentum at full sprint.
    accel = (opts.closeControl ? 18.2 : 14.5 - 3.6 * sprintLoad) * agility
  } else if (braking) {
    accel = (opts.closeControl ? 16.5 : 13.8 - 2.8 * sprintLoad) * agility
  } else {
    // Forward / diagonal burst: snappy off the mark, smoothly tapering near top speed.
    const burst = 1 - smooth((prevSpeed - 2.2) / 6.2)
    accel = (9.8 + 4.8 * burst + (opts.closeControl ? 1.8 : 0)) * agility
  }

  // Subtle facing/backpedal asymmetry so outfielders cannot backpedal at full forward sprint speed.
  const targetWish = _targetWish.copy(wish)
  if (p.role && !opts.jockey && wishSpeed > 0.2) {
    const moveDotFace = (wish.x * p.face.x + wish.z * p.face.z) / wishSpeed
    targetWish.multiplyScalar(0.85 + 0.15 * Math.max(0, moveDotFace))
  }
  // At high sprint speeds, sharp lateral cuts naturally scrub a bit of speed (realistic foot plant).
  if (prevSpeed > 5.8 && wishSpeed > 4.6 && align < 0.65) {
    const cutSeverity = cap((0.65 - align) / 1.4, 0, 1)
    const carryPenalty = opts.carrying ? 0.24 : 0.16
    targetWish.multiplyScalar(1 - cutSeverity * sprintLoad * carryPenalty)
  }

  const deltaV = targetWish.sub(p.vel)
  const maxDV = h * accel
  if (deltaV.lengthSq() > maxDV * maxDV) deltaV.setLength(maxDV)
  p.vel.add(deltaV)

  p.pos.addScaledVector(p.vel, h)
  p.pos.x = cap(p.pos.x, -0.75, 105.75)
  p.pos.z = cap(p.pos.z, -34.65, 34.65)

  // Compute expressive, physically grounded banking angle from lateral acceleration & turn demand.
  const newSpeed = p.vel.length()
  const turnCross = p.face.x * wish.z - p.face.z * wish.x
  const latAccel = (p.face.x * deltaV.z - p.face.z * deltaV.x) / Math.max(1e-4, h)
  const desiredBank = cap(
    (turnCross * 0.036 + latAccel * 0.011) * smooth(Math.max(newSpeed, wishSpeed) / 1.5),
    -0.31,
    0.31,
  )
  p.bank += (1 - Math.exp(-h * 9.5)) * (desiredBank - p.bank)

  // Rotate body facing smoothly: responsive pivot from rest or slow jog, realistic turn rate at sprint.
  if (p.dive === 0 && !opts.jockey && (p.role || opts.carrying)) {
    let targetYaw: number | null = null
    if (newSpeed > 0.26) {
      targetYaw = Math.atan2(p.vel.x, p.vel.z)
    } else if (wishSpeed > 0.15) {
      targetYaw = Math.atan2(wish.x, wish.z)
    } else if (opts.lookWish && opts.lookWish.lengthSq() > 0.01) {
      targetYaw = Math.atan2(opts.lookWish.x, opts.lookWish.z)
    }
    if (targetYaw !== null) {
      const currentYaw = Math.atan2(p.face.x, p.face.z)
      const diff = Math.atan2(Math.sin(targetYaw - currentYaw), Math.cos(targetYaw - currentYaw))
      const turnRate = (opts.closeControl ? 11.4 : 8.8 - 2.2 * sprintLoad) * agility
      const yaw = currentYaw + cap(diff, -turnRate * h, turnRate * h)
      p.face.set(Math.sin(yaw), 0, Math.cos(yaw))
    }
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

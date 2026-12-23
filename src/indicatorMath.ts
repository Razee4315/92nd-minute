import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { clamp, R, smooth } from './play'
import { clearSpin, stepBallPhysics, type SpinState } from './matchPhysics'
import type { Surface } from './weather'

const cap = MathUtils.clamp
const TWO_PI = Math.PI * 2
const DEG_TO_RAD = Math.PI / 180

export type IndicatorRestart =
  | 'Kick-off'
  | 'Throw-in'
  | 'Corner'
  | 'Goal kick'
  | 'Offside'
  | 'Free kick'
  | 'Penalty'

export type IndicatorOptions = {
  suppressGroundArrow?: boolean
  /** True when the user's team has possession (false when defending/off-ball). */
  onBall?: boolean
  /** True while charging a shot (`m.charge >= 0`). */
  charging?: boolean
  /** Normalized shot power in [0..1] while charging. */
  chargePower?: number
  /** True when shot power is inside the sweet spot. */
  sweetSpot?: boolean
  /** Lateral spin/curl hint (-1..1) while aiming a shot or set-piece. */
  spin?: number
  /** Active restart type when `m.phase === 'restart'`, or null in open play. */
  restart?: IndicatorRestart | null
  /** True if the currently targeted pass receiver is offside. */
  offside?: boolean
  /** Force immediate angle snap (e.g. after instant target lock or release). */
  snap?: boolean
}

const FLIGHT_DT = 1 / 180
const FLIGHT_STEPS = 12 * 180

export function createFlightPath() {
  return {
    points: Array.from({ length: FLIGHT_STEPS + 1 }, () => new V()),
    distances: new Float32Array(FLIGHT_STEPS + 1),
    count: 1,
    length: 0,
    out: false,
    body: { p: new V(), v: new V(), q: new Quaternion() },
    spin: { side: 0, top: 0, rate: 0 } as SpinState,
  }
}

export function traceFlightPath(
  path: ReturnType<typeof createFlightPath>,
  origin: V,
  velocity: V,
  surface: Surface,
  curve = 0,
  roll?: number,
  dip = 0,
) {
  const { body, spin, points, distances } = path
  body.p.copy(origin)
  body.v.copy(velocity)
  body.q.identity()
  clearSpin(spin)
  spin.side = curve
  spin.top = dip
  spin.roll = roll
  points[0].copy(origin)
  path.count = 1
  path.length = 0
  path.out = false
  // A flat kick starts in contact and previews the roll to rest.
  const airborne = origin.y > R + 1e-4 || velocity.y > 0.01
  for (let i = 1; i <= FLIGHT_STEPS; i++) {
    const before = points[i - 1]
    const previousVy = body.v.y
    const { impactSpeed } = stepBallPhysics(body, spin, FLIGHT_DT, false, surface)
    const { p, v } = body
    const limitX = p.x > 105 + R ? 105 + R : p.x < -R ? -R : null
    const limitZ = Math.abs(p.z) > 34 + R ? Math.sign(p.z) * (34 + R) : null
    // A throw or corner can start outside the line and travel inward.
    const tx = limitX !== null && (p.x - before.x) * (p.x - limitX) > 0
      ? Math.max(0, (limitX - before.x) / (p.x - before.x)) : 1
    const tz = limitZ !== null && (p.z - before.z) * (p.z - limitZ) > 0
      ? Math.max(0, (limitZ - before.z) / (p.z - before.z)) : 1
    // Recover the unclamped step height to place the marker at the contact,
    // even when the integrator already applied the bounce to this sample.
    const hitGround = airborne && p.y <= R
    const stepY = impactSpeed > 0 ? before.y + (previousVy - impactSpeed) * FLIGHT_DT * 0.5 : p.y
    const groundT = hitGround && stepY < before.y ? cap((before.y - R) / (before.y - stepY), 0, 1) : 1
    const t = Math.min(tx, tz, groundT)
    path.out = Math.min(tx, tz) < 1 && Math.min(tx, tz) <= groundT
    const point = points[i].copy(before).lerp(p, t)
    point.y = Math.max(R, MathUtils.lerp(before.y, stepY, t))
    path.length += point.distanceTo(before)
    distances[i] = path.length
    path.count = i + 1
    if (path.out || hitGround || (!airborne && v.lengthSq() < 0.0025)) break
  }
}

export function sampleFlightPath(path: ReturnType<typeof createFlightPath>, distance: number, out: V) {
  if (distance <= 0) return out.copy(path.points[0])
  if (distance >= path.length) return out.copy(path.points[path.count - 1])
  let low = 0
  let high = path.count - 1
  while (high - low > 1) {
    const mid = (low + high) >>> 1
    if (path.distances[mid] < distance) low = mid
    else high = mid
  }
  return out.copy(path.points[low]).lerp(path.points[high],
    (distance - path.distances[low]) / (path.distances[high] - path.distances[low]))
}

export type ReleaseKind = 'pass' | 'cross' | 'shot' | 'star'

export type MatchContext = {
  isMatch11v11: boolean
  onBall: boolean
  isThrowIn: boolean
  isCorner: boolean
  isSetPiece: boolean
  charging: boolean
  chargePower: number
  sweetSpot: boolean
  spin: number
  offside: boolean
}

export type ReleaseEvent = {
  x: number
  z: number
  yaw: number
  wasSetPiece: boolean
  wasCharging: boolean
}

export type AimTrackerState = {
  initialized: boolean
  yaw: number
  lastClock: number
  lastRunnerX: number
  lastRunnerZ: number
  wasVisible: boolean
  wasOnBall: boolean
  wasCharging: boolean
  lastOnBallX: number
  lastOnBallZ: number
  lastOnBallYaw: number
  lastOnBallSetPiece: boolean
}

export type AimStepResult = {
  yaw: number
  snapped: boolean
  dt: number
  anchorX: number
  anchorZ: number
  arrowStart: number
  arrowLength: number
  releaseEvent: ReleaseEvent | null
}

export type ReleasePulseState = {
  active: boolean
  startTime: number
  duration: number
  x: number
  z: number
  yaw: number
  kind: ReleaseKind
}

export type ReleasePulseSample = {
  active: boolean
  progress: number
  radius: number
  opacity: number
  x: number
  z: number
  yaw: number
  kind: ReleaseKind
}

type TrailSample = {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  age: number
}

const TRAIL_HISTORY_CAP = 32
const DRAG_K = 0.013
const GRAVITY = 9.81

export type TrailHistoryState = {
  samples: TrailSample[]
  head: number
  count: number
  lastAge: number
}

export type LiveTrailStyleSpec = {
  span: number
  halfWidth: number
  opacity: number
}

/** Wraps an angle in radians into (-PI, PI]. */
export function wrapAngle(rad: number): number {
  let a = (rad + Math.PI) % TWO_PI
  if (a <= 0) a += TWO_PI
  return a - Math.PI
}

/** Returns the shortest signed angular delta from `from` to `to` in (-PI, PI]. */
export function shortestAngleDelta(from: number, to: number): number {
  return wrapAngle(to - from)
}

/**
 * Computes a gentle, clamped screen-space legibility compensation factor from camera
 * distance, FOV, viewport aspect ratio, and mobile form factor.
 * Keeps arrows, rings, and trails crisp on portrait phones and wide/far-touchline views
 * without bloating close-up views.
 */
export function computeViewScale(
  cameraDistance: number,
  fovDeg: number,
  aspect: number,
  isMobile: boolean,
): number {
  const safeDist = Number.isFinite(cameraDistance) && cameraDistance > 1 ? cameraDistance : 35
  const safeFov = cap(Number.isFinite(fovDeg) ? fovDeg : 37.5, 18, 75)
  const halfHeight = safeDist * Math.tan((safeFov * DEG_TO_RAD) * 0.5)
  const raw = Math.sqrt(Math.max(0.25, halfHeight / 12.0))
  const portraitOrMobile = isMobile || (Number.isFinite(aspect) && aspect > 0 && aspect < 0.95)
  const mobileBoost = portraitOrMobile ? 1.07 : 1.0
  return cap(raw * mobileBoost, 0.92, 1.32)
}

/**
 * Classifies 11v11 possession and set-piece context from existing `indicators()` inputs
 * plus optional explicit `IndicatorOptions`.
 */
export function classifyMatchContext(
  originX: number,
  originY: number,
  originZ: number,
  runnerX: number,
  runnerY: number,
  runnerZ: number,
  hasEnergy: boolean,
  options?: IndicatorOptions,
  out?: MatchContext,
): MatchContext {
  const dx = originX - runnerX
  const dz = originZ - runnerZ
  const horizDistSq = dx * dx + dz * dz
  const onBall =
    options?.onBall !== undefined
      ? options.onBall
      : !hasEnergy || originY >= 0.08 || horizDistSq > 1e-4

  const restart = options?.restart
  const isThrowIn =
    restart === 'Throw-in' ||
    (restart === undefined && onBall && originY > 0.9 && Math.abs(originZ) > 31.0)
  const isCorner =
    restart === 'Corner' ||
    (restart === undefined &&
      onBall &&
      !isThrowIn &&
      (originX < 2.4 || originX > 102.6) &&
      Math.abs(originZ) > 30.8)
  const isSetPiece =
    isThrowIn ||
    isCorner ||
    (restart !== undefined && restart !== null && restart !== 'Kick-off')

  const target = out ?? {
    isMatch11v11: false,
    onBall: false,
    isThrowIn: false,
    isCorner: false,
    isSetPiece: false,
    charging: false,
    chargePower: 0,
    sweetSpot: false,
    spin: 0,
    offside: false,
  }
  target.isMatch11v11 = hasEnergy
  target.onBall = onBall
  target.isThrowIn = isThrowIn
  target.isCorner = isCorner
  target.isSetPiece = isSetPiece
  target.charging = Boolean(options?.charging)
  target.chargePower = clamp(options?.chargePower ?? 0)
  target.sweetSpot = Boolean(options?.sweetSpot)
  target.spin = cap(options?.spin ?? 0, -1, 1)
  target.offside = Boolean(options?.offside)
  return target
}

/**
 * Gracefully trims aiming arrow length near the stadium perimeter boards (especially on
 * corners and throw-ins) while retaining a clean minimum readable chevron length.
 */
export function clampArrowLengthToPitch(
  anchorX: number,
  anchorZ: number,
  dirX: number,
  dirZ: number,
  startOffset: number,
  desiredLength: number,
  minLength = 0.85,
): number {
  const minX = -1.6
  const maxX = 106.6
  const minZ = -35.6
  const maxZ = 35.6

  let tMax = Infinity
  if (dirX > 1e-4) tMax = Math.min(tMax, (maxX - anchorX) / dirX)
  else if (dirX < -1e-4) tMax = Math.min(tMax, (minX - anchorX) / dirX)

  if (dirZ > 1e-4) tMax = Math.min(tMax, (maxZ - anchorZ) / dirZ)
  else if (dirZ < -1e-4) tMax = Math.min(tMax, (minZ - anchorZ) / dirZ)

  if (!Number.isFinite(tMax)) return desiredLength
  const available = tMax - startOffset
  return cap(available, Math.min(minLength, desiredLength), desiredLength)
}

export function createAimTrackerState(): AimTrackerState {
  return {
    initialized: false,
    yaw: Math.PI * 0.5,
    lastClock: -Infinity,
    lastRunnerX: 0,
    lastRunnerZ: 0,
    wasVisible: false,
    wasOnBall: false,
    wasCharging: false,
    lastOnBallX: 0,
    lastOnBallZ: 0,
    lastOnBallYaw: Math.PI * 0.5,
    lastOnBallSetPiece: false,
  }
}

export function resetAimTrackerState(state: AimTrackerState) {
  state.initialized = false
  state.lastClock = -Infinity
  state.wasVisible = false
  state.wasOnBall = false
  state.wasCharging = false
  state.lastOnBallSetPiece = false
}

/**
 * Advances the ground aiming indicator with frame-rate-independent adaptive exponential
 * smoothing, zero overshoot, immediate snap on release/switch/cut, stabilized dribble
 * anchoring, and corner/throw-in pitch-edge placement.
 */
export function stepAimTracker(
  state: AimTrackerState,
  originX: number,
  originZ: number,
  runnerX: number,
  runnerZ: number,
  dirX: number,
  dirZ: number,
  clock: number,
  visible: boolean,
  reducedMotion: boolean,
  ctx: MatchContext,
  viewScale: number,
  forceSnap = false,
  out?: AimStepResult,
): AimStepResult {
  const result = out ?? {
    yaw: state.yaw,
    snapped: true,
    dt: 0,
    anchorX: runnerX,
    anchorZ: runnerZ,
    arrowStart: 0.9,
    arrowLength: 2.0,
    releaseEvent: null,
  }
  result.releaseEvent = null

  if (!visible) {
    state.wasVisible = false
    state.wasOnBall = false
    state.wasCharging = false
    state.lastClock = clock
    result.yaw = state.yaw
    result.snapped = true
    result.dt = 0
    return result
  }

  const rawDt = state.lastClock === -Infinity ? 0 : clock - state.lastClock
  const timeReset = state.lastClock === -Infinity || rawDt <= 0 || rawDt > 0.25
  const dt = timeReset ? 0 : rawDt

  const moveDist = state.initialized
    ? Math.hypot(runnerX - state.lastRunnerX, runnerZ - state.lastRunnerZ)
    : Infinity
  const teleported = moveDist > 2.4

  const hasDir = dirX * dirX + dirZ * dirZ > 1e-8
  const targetYaw = hasDir ? Math.atan2(dirX, dirZ) : state.yaw

  // Detect pass/shot/set-piece release transitions cleanly. Note: on a user pass, 11v11
  // switches m.control to the receiver on the exact launch frame (`teleported === true`),
  // so release confirmation uses ball proximity & launch velocity in `liveTrail()`.
  const chargeReleased = state.initialized && state.wasVisible && !timeReset && state.wasCharging && !ctx.charging
  const possessionReleased =
    state.initialized && state.wasVisible && !timeReset && state.wasOnBall && !ctx.onBall

  if (possessionReleased) {
    result.releaseEvent = {
      x: state.lastOnBallX,
      z: state.lastOnBallZ,
      yaw: state.lastOnBallYaw,
      wasSetPiece: state.lastOnBallSetPiece,
      wasCharging: state.wasCharging,
    }
  }

  const shouldSnap =
    !state.initialized ||
    !state.wasVisible ||
    reducedMotion ||
    timeReset ||
    teleported ||
    possessionReleased ||
    chargeReleased ||
    forceSnap

  if (shouldSnap) {
    state.yaw = targetYaw
  } else {
    const delta = shortestAngleDelta(state.yaw, targetYaw)
    const absDelta = Math.abs(delta)
    if (absDelta > 1e-5) {
      let rate: number
      if (!ctx.onBall && ctx.isMatch11v11) {
        rate = 26 + 8 * smooth((absDelta - 0.9) / 1.4)
      } else {
        // Gentle micro-jitter damping (<2.5deg), brisk sweep on 45deg snaps, fast reversal (>90deg).
        const microBlend = smooth((absDelta - 0.03) / 0.14)
        const sharpBlend = smooth((absDelta - 1.15) / 1.35)
        rate = 18 + 11 * microBlend + 13 * sharpBlend
        if (ctx.charging || ctx.isCorner || ctx.isThrowIn) rate *= 1.25
      }
      const alpha = 1 - Math.exp(-rate * dt)
      state.yaw = wrapAngle(state.yaw + delta * alpha)
    }
  }

  // Stabilize ground anchor:
  // - Corners anchor directly on the corner ball so the arrow projects cleanly into the box.
  // - Throw-ins clamp cleanly onto the touchline edge from the overhead ball.
  // - Open-play dribbles gently blend runner + ball so foot-touch oscillations never vibrate the arrow.
  // - Off-ball anchors directly on the active runner.
  let anchorX = runnerX
  let anchorZ = runnerZ
  if (ctx.isCorner) {
    anchorX = cap(originX, -0.2, 105.2)
    anchorZ = cap(originZ, -34.2, 34.2)
  } else if (ctx.isThrowIn) {
    anchorX = cap(originX, 0.5, 104.5)
    anchorZ = cap(originZ, -33.85, 33.85)
  } else if (ctx.onBall) {
    const dist = Math.hypot(originX - runnerX, originZ - runnerZ)
    if (dist < 1.65) {
      anchorX = runnerX + (originX - runnerX) * 0.35
      anchorZ = runnerZ + (originZ - runnerZ) * 0.35
    } else {
      anchorX = originX
      anchorZ = originZ
    }
  }

  const lengthScale = 1 + (viewScale - 1) * 0.42
  const compactOffBall = ctx.isMatch11v11 && !ctx.onBall
  const arrowStart = compactOffBall
    ? 0.84 * (1 + (viewScale - 1) * 0.25)
    : ctx.isCorner || ctx.isThrowIn
      ? 0.78 * (1 + (viewScale - 1) * 0.22)
      : 0.9 * (1 + (viewScale - 1) * 0.25)

  const baseLength = compactOffBall
    ? 1.12
    : ctx.charging
      ? 2.48 + ctx.chargePower * 0.36
      : ctx.isCorner || ctx.isThrowIn
        ? 2.45
        : 2.02
  const desiredLength = baseLength * lengthScale
  const smoothDirX = Math.sin(state.yaw)
  const smoothDirZ = Math.cos(state.yaw)
  const arrowLength = clampArrowLengthToPitch(
    anchorX,
    anchorZ,
    smoothDirX,
    smoothDirZ,
    arrowStart,
    desiredLength,
    compactOffBall ? 0.65 : 0.88,
  )

  state.initialized = true
  state.lastClock = clock
  state.lastRunnerX = runnerX
  state.lastRunnerZ = runnerZ
  state.wasVisible = true
  state.wasOnBall = ctx.onBall
  state.wasCharging = ctx.charging
  if (ctx.onBall) {
    state.lastOnBallX = anchorX
    state.lastOnBallZ = anchorZ
    state.lastOnBallYaw = state.yaw
    state.lastOnBallSetPiece = ctx.isCorner || ctx.isThrowIn || ctx.isSetPiece
  }

  result.yaw = state.yaw
  result.snapped = shouldSnap
  result.dt = dt
  result.anchorX = anchorX
  result.anchorZ = anchorZ
  result.arrowStart = arrowStart
  result.arrowLength = arrowLength
  return result
}

export function createReleasePulseState(): ReleasePulseState {
  return {
    active: false,
    startTime: -Infinity,
    duration: 0.22,
    x: 0,
    z: 0,
    yaw: 0,
    kind: 'pass',
  }
}

export function resetReleasePulseState(state: ReleasePulseState) {
  state.active = false
  state.startTime = -Infinity
}

export function triggerReleasePulse(
  state: ReleasePulseState,
  x: number,
  z: number,
  yaw: number,
  kind: ReleaseKind,
  clock: number,
) {
  state.active = true
  state.startTime = clock
  state.x = x
  state.z = z
  state.yaw = yaw
  state.kind = kind
  state.duration = kind === 'star' ? 0.28 : kind === 'shot' ? 0.25 : kind === 'cross' ? 0.24 : 0.21
}

export function sampleReleasePulse(
  state: ReleasePulseState,
  clock: number,
  reducedMotion: boolean,
  out?: ReleasePulseSample,
): ReleasePulseSample {
  const res = out ?? {
    active: false,
    progress: 0,
    radius: 0.65,
    opacity: 0,
    x: 0,
    z: 0,
    yaw: 0,
    kind: 'pass' as ReleaseKind,
  }
  if (!state.active || reducedMotion) {
    state.active = false
    res.active = false
    res.opacity = 0
    return res
  }
  const elapsed = clock - state.startTime
  if (elapsed < 0 || elapsed >= state.duration) {
    state.active = false
    res.active = false
    res.opacity = 0
    return res
  }
  const u = elapsed / state.duration
  const easeOut = 1 - (1 - u) * (1 - u) * (1 - u)
  const endRadius =
    state.kind === 'star' ? 1.5 : state.kind === 'shot' ? 1.38 : state.kind === 'cross' ? 1.3 : 1.16
  const peakOpacity =
    state.kind === 'star' ? 0.72 : state.kind === 'shot' ? 0.6 : state.kind === 'cross' ? 0.5 : 0.44
  const fadeIn = smooth(u / 0.14)
  const fadeOut = (1 - u) * (1 - u)

  res.active = true
  res.progress = u
  res.radius = 0.64 + (endRadius - 0.64) * easeOut
  res.opacity = peakOpacity * fadeIn * fadeOut
  res.x = state.x
  res.z = state.z
  res.yaw = state.yaw
  res.kind = state.kind
  return res
}

export function createTrailHistoryState(): TrailHistoryState {
  return {
    samples: Array.from({ length: TRAIL_HISTORY_CAP }, () => ({
      x: 0,
      y: R,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
    })),
    head: 0,
    count: 0,
    lastAge: -1,
  }
}

export function resetTrailHistoryState(state: TrailHistoryState) {
  state.head = 0
  state.count = 0
  state.lastAge = -1
}

function getHistorySample(state: TrailHistoryState, ageIndexFromNewest: number): TrailSample {
  const idx = (state.head - ageIndexFromNewest + TRAIL_HISTORY_CAP) % TRAIL_HISTORY_CAP
  return state.samples[idx]
}

function pushHistorySample(
  state: TrailHistoryState,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  age: number,
) {
  if (state.count === 0) {
    state.head = 0
    state.count = 1
  } else {
    state.head = (state.head + 1) % TRAIL_HISTORY_CAP
    if (state.count < TRAIL_HISTORY_CAP) state.count++
  }
  const s = state.samples[state.head]
  s.x = x
  s.y = y
  s.z = z
  s.vx = vx
  s.vy = vy
  s.vz = vz
  s.age = age
  state.lastAge = age
}

function extrapolateBackward(
  sample: TrailSample,
  dtBack: number,
  spin: number,
  out: V,
) {
  const speed = Math.hypot(sample.vx, sample.vy, sample.vz)
  const hSpeed = Math.hypot(sample.vx, sample.vz)
  const onGround = sample.y <= R + 0.03 && Math.abs(sample.vy) < 0.25

  let ax = -DRAG_K * speed * sample.vx
  const ay = (onGround ? 0 : -GRAVITY) - DRAG_K * speed * sample.vy
  let az = -DRAG_K * speed * sample.vz

  if (spin !== 0 && hSpeed > 1e-4) {
    const dirSign = sample.vx < -1e-4 ? -1 : 1
    const perpX = (-dirSign * sample.vz) / hSpeed
    const perpZ = (dirSign * sample.vx) / hSpeed
    const speedScale = Math.pow(cap(hSpeed / 22, 0.2, 1.35), 0.62)
    const curlAccel = cap(spin, -16, 16) * speedScale * (onGround ? 0.42 : 1)
    ax += perpX * curlAccel
    az += perpZ * curlAccel
  }

  const halfDt2 = 0.5 * dtBack * dtBack
  out.set(
    sample.x - sample.vx * dtBack + ax * halfDt2,
    onGround ? Math.max(R, sample.y) : Math.max(R, sample.y - sample.vy * dtBack + ay * halfDt2),
    sample.z - sample.vz * dtBack + az * halfDt2,
  )
}

function evalHistoryAt(
  state: TrailHistoryState,
  targetAge: number,
  spin: number,
  out: V,
) {
  const newest = getHistorySample(state, 0)
  if (targetAge >= newest.age || state.count === 1) {
    const dtBack = Math.max(0, newest.age - targetAge)
    extrapolateBackward(newest, dtBack, spin, out)
    return
  }

  const oldest = getHistorySample(state, state.count - 1)
  if (targetAge <= oldest.age) {
    extrapolateBackward(oldest, oldest.age - targetAge, spin, out)
    return
  }

  // Locate bracketing recorded samples [older, newer] with older.age <= targetAge <= newer.age.
  for (let i = 0; i < state.count - 1; i++) {
    const newer = getHistorySample(state, i)
    const older = getHistorySample(state, i + 1)
    if (targetAge >= older.age && targetAge <= newer.age) {
      const h = newer.age - older.age
      if (h < 1e-5) {
        out.set(newer.x, newer.y, newer.z)
        return
      }
      const u = (targetAge - older.age) / h
      const u2 = u * u
      const u3 = u2 * u
      const h00 = 2 * u3 - 3 * u2 + 1
      const h10 = u3 - 2 * u2 + u
      const h01 = -2 * u3 + 3 * u2
      const h11 = u3 - u2
      out.set(
        h00 * older.x + h10 * h * older.vx + h01 * newer.x + h11 * h * newer.vx,
        Math.max(R, h00 * older.y + h10 * h * older.vy + h01 * newer.y + h11 * h * newer.vy),
        h00 * older.z + h10 * h * older.vz + h01 * newer.z + h11 * h * newer.vz,
      )
      return
    }
  }

  extrapolateBackward(oldest, Math.max(0, oldest.age - targetAge), spin, out)
}

export function liveTrailStyleSpec(style: 'power' | 'star' | 'cross'): LiveTrailStyleSpec {
  if (style === 'star') return { span: 0.168, halfWidth: 0.195, opacity: 0.78 }
  if (style === 'cross') return { span: 0.148, halfWidth: 0.135, opacity: 0.42 }
  return { span: 0.125, halfWidth: 0.148, opacity: 0.48 }
}

/**
 * Updates the recorded live ball path ring buffer and resamples `count` smooth 3D points
 * along the ball's actual curved trajectory, cleanly resetting on kicks, teleports,
 * replay seeks, bounces, or sharp deflections.
 * Returns the effective fade multiplier in [0..1] (0 means hide trail).
 */
export function sampleLiveTrail(
  state: TrailHistoryState,
  ball: V,
  velocity: V,
  age: number,
  style: 'power' | 'star' | 'cross',
  spin: number,
  outPoints: V[],
  count: number,
): number {
  const speed = velocity.length()
  if (age <= 0 || speed < 4 || count < 2) {
    resetTrailHistoryState(state)
    return 0
  }

  const spec = liveTrailStyleSpec(style)
  const span = Math.min(age, spec.span)
  if (span < 0.006) {
    resetTrailHistoryState(state)
    return 0
  }

  if (state.count > 0) {
    const prev = getHistorySample(state, 0)
    const dt = age - prev.age
    const posDist = Math.hypot(ball.x - prev.x, ball.y - prev.y, ball.z - prev.z)
    const prevSpeed = Math.hypot(prev.vx, prev.vy, prev.vz)
    const dirDot =
      prevSpeed > 1e-4
        ? (prev.vx * velocity.x + prev.vy * velocity.y + prev.vz * velocity.z) /
          (prevSpeed * speed)
        : 1
    const sharpDeflection = dirDot < 0.35
    const turfBounce = prev.vy < -1.5 && velocity.y > 0.8 && ball.y < 0.45
    const maxStep = Math.max(4.5, Math.max(speed, prevSpeed) * Math.max(dt, 0.02) * 2.6)

    if (dt < -1e-4 || dt > 0.14 || posDist > maxStep || sharpDeflection || turfBounce) {
      resetTrailHistoryState(state)
    } else if (dt < 1e-4) {
      // Frozen/paused replay frame: update head in place so history stays stable.
      prev.x = ball.x
      prev.y = ball.y
      prev.z = ball.z
      prev.vx = velocity.x
      prev.vy = velocity.y
      prev.vz = velocity.z
      prev.age = age
    }
  }

  if (state.count === 0 || age - state.lastAge >= 1e-4) {
    pushHistorySample(state, ball.x, ball.y, ball.z, velocity.x, velocity.y, velocity.z, age)
  }

  // Slight lead offset behind ball center so the slipstream hugs the rear hemisphere cleanly.
  const headLead = Math.min(0.0035, span * 0.12)
  const invCountM1 = 1 / (count - 1)
  for (let i = 0; i < count; i++) {
    const targetAge = Math.max(0, age - headLead - i * invCountM1 * (span - headLead))
    evalHistoryAt(state, targetAge, spin, outPoints[i])
  }

  const ageFade = smooth(age / 0.032)
  const speedFade = smooth((speed - 4.0) / 7.5)
  return ageFade * (0.28 + 0.72 * speedFade)
}

const _tan = new V()
const _view = new V()
const _worldUp = new V(0, 1, 0)

/**
 * Computes orientation-continuous camera-facing ribbon side vectors for `count` points,
 * preventing bowtie twists when the ball travels nearly toward or away from the camera.
 */
export function computeRibbonSideVectors(
  points: readonly V[],
  count: number,
  cameraPos: V,
  outSides: V[],
) {
  for (let i = 0; i < count; i++) {
    const p = points[i]
    if (i === 0) _tan.subVectors(points[0], points[1])
    else if (i === count - 1) _tan.subVectors(points[count - 2], points[count - 1])
    else _tan.subVectors(points[i - 1], points[i + 1])

    _view.subVectors(cameraPos, p)
    const side = outSides[i]
    side.crossVectors(_tan, _view)
    if (side.lengthSq() < 1e-6) {
      side.crossVectors(_tan, _worldUp)
      if (side.lengthSq() < 1e-6) {
        if (i > 0) side.copy(outSides[i - 1])
        else side.set(1, 0, 0)
      }
    }
    side.normalize()
    if (i > 0 && side.dot(outSides[i - 1]) < 0) {
      side.negate()
    }
  }
}

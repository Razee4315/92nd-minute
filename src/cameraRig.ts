import * as T from 'three'
import { Vector3 as V } from 'three'
import { clamp, smooth } from './play'
import type { Phase } from './match'
import { goalCut } from './moments'
import { cardUp, foulCues, foulShot, foulShotKind, foulShotStart, type Card } from './foulScene'
import type { Frame } from './replayMotion'
import type { ReviewView } from './review'
import { penaltyShot } from './penaltyDuel'
import { deadShot, type DeadBall } from './deadBall'

export type Angle = 'Broadcast' | 'Close' | 'Wide'
export type ReplayAngle = 'Director' | 'GoalNet' | 'BehindGoal' | 'StrikerLow' | 'TacticalHigh' | 'Contact'
export const REPLAY_ANGLES: readonly ReplayAngle[] = [
  'Director',
  'Contact',
  'BehindGoal',
  'GoalNet',
  'StrikerLow',
  'TacticalHigh',
]
export type CameraMode = Angle | 'foul' | 'dead' | 'goal' | 'save' | 'replay'

export type CameraIncident = {
  offender: number
  victim: number
  card: 'yellow' | 'second' | 'red' | null
  age: number
  version?: number
  up?: number
  /** Where people are about to walk, so that nobody steps in front of the lens. */
  parts?: { marks: { t: number; x: number; z: number }[] }[]
}

export type CameraInput = {
  frame: Frame
  angle: Angle
  aspect: number
  replay: boolean
  reducedMotion: boolean
  phase: Phase
  restart: string
  live: boolean
  control: number
  /** Teammate showing for a pass, from the preview to the first touch. */
  receiver?: number
  charge: number
  aim: number
  keeperAI: boolean
  held: number
  pendingPunt: boolean
  attackDir0: number
  ownerTeamDir: number
  celebrationRun: V
  incident: CameraIncident | null
  /** The moments after the ball went dead: see deadShot. */
  dead?: DeadBall | null
  /** The assistant whose flag has decided it. */
  flag?: V
  /** Which set of pictures this goal gets: see goalView. */
  goalVersion?: number
  /** Blows the gantry feels: match time and strength, 0 to 1, of a strike, a tackle, and the frame or the net. */
  strikeAt?: number
  strikePower?: number
  impactAt?: number
  impactPower?: number
  joltAt?: number
  joltPower?: number
  /** A penalty the player faces or takes gets its own view, held until the kick is decided. */
  penalty?: 'save' | 'score'
  saveReach?: number
  replayAngle?: ReplayAngle
  replayScorer?: number
  replayFocusZ?: number
  review?: ReviewView
  /** Nothing stands behind the near steps, so the gantry may go back further. */
  open?: boolean
  /** A phone: the same picture is a few centimetres high, so come closer. */
  small?: boolean
}

export type CameraOutput = {
  eye: V
  focus: V
  fov: number
  near: number
  mode: CameraMode
  fade: number
  aperture: number
}

export type Spring1D = { x: number; v: number; tx?: number }
export type Spring3D = {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  tx?: number
  ty?: number
  tz?: number
}

const cap = T.MathUtils.clamp

/** How much closer the gantry comes at the goal line. Smaller men are lost there; too close hides the cut-back. */
const boxCloseUp = 0.13

/** Seconds for the way from the gantry to a throw-in or a corner. */
const glideFor = 1.1

/**
 * The match camera on a wide screen: a long lens from well back, as on television, so that the men
 * on the far side are not half the size of the near ones. Upright phones keep their own short lens.
 */
export const matchLens = { fov: 28, high: 13.2, back: 33 }

// A goal is not always told the same way. 0 stays with the scorer, 1 goes on to the keeper he has beaten,
// 2 follows from down on the turf, 3 opens on the men chasing him.
// All of them first stay wide on the net, the beaten keeper and the stand: see goalCut.
const goalSeconds = [4.3, 5.2, 4.6, 5.1]
const keeperFrom = 3.3
const chaseUntil = 2.95
export const goalVersions = goalSeconds.length
export const goalSceneLength = (version = 0) => goalSeconds[version] ?? goalSeconds[0]
export type GoalView = 'scorer' | 'keeper' | 'low' | 'chase'
export function goalView(version: number, goal: number): GoalView {
  if (version === 1 && goal > keeperFrom) return 'keeper'
  if (version === 2) return 'low'
  if (version === 3 && goal < chaseUntil) return 'chase'
  return 'scorer'
}

/** What is left of a blow after `age` seconds: a short, stiff wobble. */
const tremor = (age: number) => (age < 0 || age > 0.35 ? 0 : Math.exp(-age * 14) * Math.sin(age * 69))

function rampCoefficients(wdt: number, e: number): [number, number] {
  if (wdt < 1e-3) {
    const w2 = wdt * wdt
    return [w2 * (1 / 6 - wdt * (1 / 12 - wdt / 40)), wdt * (0.5 - wdt * (1 / 3 - wdt / 8))]
  }
  return [1 + e - (2 * (1 - e)) / wdt, (1 - (1 + wdt) * e) / wdt]
}

// Exact closed-form analytical solution for a critically damped harmonic oscillator tracking a
// linearly moving target. Frame-rate independent across 30/60/90/120/240Hz with zero overshoot.
export function stepSpring1D(s: Spring1D, target: number, omega: number, dt: number): number {
  if (dt <= 0) return s.x
  const tx0 = s.tx ?? target
  const delta = target - tx0
  const d0 = s.x - tx0
  const v0 = s.v
  const wdt = omega * dt
  const e = Math.exp(-wdt)
  const c = v0 + omega * d0
  let x = tx0 + (d0 + c * dt) * e
  let v = (v0 - omega * c * dt) * e
  if (delta !== 0) {
    const [rx, rv] = rampCoefficients(wdt, e)
    x += delta * rx
    v += delta * omega * rv
  }
  s.x = x
  s.v = v
  s.tx = target
  return x
}

export function snapSpring1D(s: Spring1D, value: number) {
  s.x = value
  s.v = 0
  s.tx = value
}

export function stepSpring3D(s: Spring3D, tx: number, ty: number, tz: number, omega: number, dt: number) {
  if (dt <= 0) return
  const tx0 = s.tx ?? tx
  const ty0 = s.ty ?? ty
  const tz0 = s.tz ?? tz
  const wdt = omega * dt
  const e = Math.exp(-wdt)
  const [rx, rv] = rampCoefficients(wdt, e)

  const dx = s.x - tx0
  const cx = s.vx + omega * dx
  const delX = tx - tx0
  s.x = tx0 + (dx + cx * dt) * e + delX * rx
  s.vx = (s.vx - omega * cx * dt) * e + delX * omega * rv

  const dy = s.y - ty0
  const cy = s.vy + omega * dy
  const delY = ty - ty0
  s.y = ty0 + (dy + cy * dt) * e + delY * rx
  s.vy = (s.vy - omega * cy * dt) * e + delY * omega * rv

  const dz = s.z - tz0
  const cz = s.vz + omega * dz
  const delZ = tz - tz0
  s.z = tz0 + (dz + cz * dt) * e + delZ * rx
  s.vz = (s.vz - omega * cz * dt) * e + delZ * omega * rv

  s.tx = tx
  s.ty = ty
  s.tz = tz
}

export function snapSpring3D(s: Spring3D, x: number, y: number, z: number) {
  s.x = x
  s.y = y
  s.z = z
  s.vx = s.vy = s.vz = 0
  s.tx = x
  s.ty = y
  s.tz = z
}

// Infinitely differentiable lower/upper soft bounds (no sharp velocity kinks).
export function softMax(floor: number, x: number, k: number): number {
  const d = x - floor
  return floor + 0.5 * (d + Math.sqrt(d * d + k * k))
}

export function softMin(ceil: number, x: number, k: number): number {
  const d = ceil - x
  return ceil - 0.5 * (d + Math.sqrt(d * d + k * k))
}

const isLiveAngle = (mode: CameraMode | ''): mode is Angle =>
  mode === 'Broadcast' || mode === 'Close' || mode === 'Wide'

// Keep pitch-level cameras strictly inside the stadium's rounded perimeter boards.
export function clampInsideStadiumPerimeter(v: V) {
  const rx = 56.5
  const rz = 36.8
  const dx = (v.x - 52.5) / rx
  const dz = v.z / rz
  const norm = Math.pow(Math.abs(dx), 6) + Math.pow(Math.abs(dz), 6)
  if (norm > 1) {
    const scale = Math.pow(norm, -1 / 6)
    v.x = 52.5 + dx * scale * rx
    v.z = dz * scale * rz
  }
  v.x = cap(v.x, -3.5, 108.5)
  v.z = cap(v.z, -36.2, 36.2)
}

function insidePerimeterMargin(x: number, z: number): number {
  const dx = (x - 52.5) / 56.5
  const dz = z / 36.8
  return 1 - (Math.pow(Math.abs(dx), 6) + Math.pow(Math.abs(dz), 6))
}

// Keep the broadcast gantry strictly inside the open stadium bowl:
// in front of Tier 1/2 overhangs (z <= 52.5), above Tier 0 fascia, and below the roof lip (y < 37.5).
// At Shaheen Ground there is no bowl: the near steps end three metres up at z = 49 and the street
// behind them is empty as far as the first houses, so the long lens may stand further back.
export function clampGantryInBowl(eye: V, open = false) {
  if (open) {
    eye.z = softMin(60, eye.z, 2.8)
    eye.y = softMax(9.5, eye.y, 1.4)
    return
  }
  eye.z = softMin(52.2, eye.z, 2.8)
  if (eye.z > 38) {
    // Climb gradually as play comes to the near side, so the lens clears the front rows.
    const minStandY = 14.2 + (eye.z - 44) * 0.65
    eye.y = softMax(minStandY, eye.y, 1.4)
  }
  eye.y = softMin(36.8, eye.y, 1.6)
}

// Project a ground focus point into a directional shadow camera's orthonormal basis and snap it
// to exact shadow-map texel increments, eliminating shadow edge swimming during smooth camera pans.
export function snapShadowTarget(
  px: number,
  pz: number,
  ox: number,
  oy: number,
  oz: number,
  frustumSpan: number,
  mapSize: number,
  out: V,
): V {
  const texel = frustumSpan / Math.max(1, mapSize)
  const hLen = Math.hypot(ox, oz)
  const len = Math.hypot(hLen, oy)
  if (hLen < 1e-5 || len < 1e-5) return out.set(Math.round(px), 0, Math.round(pz))

  // Orthonormal ground basis aligned with Three.js DirectionalLightShadow camera (lookAt with +Y up).
  const lxX = oz / hLen
  const lxZ = -ox / hLen
  const hyX = -ox / hLen
  const hyZ = -oz / hLen
  const lyHorizScale = oy / len

  const u = px * lxX + pz * lxZ
  const v = (px * hyX + pz * hyZ) * lyHorizScale
  const uSnap = Math.round(u / texel) * texel
  const vSnap = Math.round(v / texel) * texel
  const vHoriz = vSnap / lyHorizScale

  return out.set(uSnap * lxX + vHoriz * hyX, 0, uSnap * lxZ + vHoriz * hyZ)
}

export type CameraRigState = {
  priorMode: CameraMode | ''
  priorReplayAngle: ReplayAngle
  wasRestart: boolean
  lastTime: number
  restartAt: number
  inputYaw: number
  releaseAt: number
  restartEye: V
  restartFocus: V
  restartSpot: V
  restartFov: number
  /** The penalty view stays until this time, or -Infinity when there is none. */
  penaltyUntil: number
  foulPhase: number
  foulSide: number
  /** Where the lens stands from its subject in this shot, chosen once at the cut. */
  foulFrom: V
  /** The dead ball being shown, whether it is worth a close-up, and the last close-up there was. */
  deadFrom: number
  deadPlain: boolean
  /** Whether the gantry glides to this throw-in or corner, or cuts when it is set. Settled once. */
  glide: boolean
  gliding: number
  closeUpAt: number
  closeUpMan: number
  goalView: GoalView
  saveSide: number
  replaySide: number
  // Live gantry state (springs)
  pitch: Spring3D
  leadX: Spring1D
  leadZ: Spring1D
  controlX: Spring1D
  controlZ: Spring1D
  zoom: Spring1D
  focusY: Spring1D
  fov: Spring1D
  /** Upright screens swing round behind the shooter, so the goal is ahead rather than off to one side. */
  swing: Spring1D
  sight: Spring1D
  sightUntil: number
  passPan: Spring3D
  passEye: Spring3D
  passLens: Spring1D
  // Cutaway / replay springs
  cutEye: Spring3D
  cutFocus: Spring3D
  cutFov: Spring1D
  // Scratch vectors (zero per-frame heap allocations)
  tmpA: V
  tmpB: V
  out: CameraOutput
}

export function createCameraRig(): CameraRigState {
  return {
    priorMode: '',
    priorReplayAngle: 'Director',
    wasRestart: false,
    lastTime: -Infinity,
    restartAt: -Infinity,
    inputYaw: 0,
    releaseAt: -Infinity,
    restartEye: new V(),
    restartFocus: new V(),
    restartSpot: new V(),
    restartFov: 0,
    penaltyUntil: -Infinity,
    foulPhase: -1,
    foulSide: 1,
    foulFrom: new V(),
    deadFrom: -1,
    deadPlain: false,
    glide: false,
    gliding: -1,
    closeUpAt: -Infinity,
    closeUpMan: -1,
    goalView: 'scorer',
    saveSide: 1,
    replaySide: -1,
    pitch: { x: 52.5, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    leadX: { x: 0, v: 0 },
    leadZ: { x: 0, v: 0 },
    controlX: { x: 0, v: 0 },
    controlZ: { x: 0, v: 0 },
    zoom: { x: 1.32, v: 0 },
    focusY: { x: 0.2, v: 0 },
    fov: { x: 37.5, v: 0 },
    swing: { x: 0, v: 0 },
    sight: { x: 0, v: 0 },
    passPan: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    passEye: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    passLens: { x: 0, v: 0 },
    sightUntil: -Infinity,
    cutEye: { x: 52.5, y: 18, z: 24, vx: 0, vy: 0, vz: 0 },
    cutFocus: { x: 52.5, y: 0.5, z: 0, vx: 0, vy: 0, vz: 0 },
    cutFov: { x: 34, v: 0 },
    tmpA: new V(),
    tmpB: new V(),
    out: {
      eye: new V(52.5, 20, 24),
      focus: new V(52.5, 0.2, 0),
      fov: 37.5,
      near: 0.25,
      mode: 'Broadcast',
      fade: 1,
      aperture: 0.64,
    },
  }
}

export function resetCameraRig(rig: CameraRigState) {
  rig.priorMode = ''
  rig.priorReplayAngle = 'Director'
  rig.wasRestart = false
  rig.lastTime = -Infinity
  rig.restartAt = -Infinity
  rig.releaseAt = -Infinity
  rig.sightUntil = -Infinity
  snapSpring1D(rig.sight, 0)
  snapSpring3D(rig.passPan, 0, 0, 0)
  snapSpring3D(rig.passEye, 0, 0, 0)
  snapSpring1D(rig.passLens, 0)
  rig.penaltyUntil = -Infinity
  rig.inputYaw = 0
  rig.foulPhase = -1
  rig.foulSide = 1
  rig.deadFrom = rig.gliding = -1
  rig.closeUpAt = -Infinity
  rig.closeUpMan = -1
  rig.saveSide = 1
  rig.replaySide = -1
}

// Minimum vertical field of view for a point, with space for the HUD on both axes.
function fitPoint(eye: V, focus: V, aspect: number, x: number, y: number, z: number) {
  const dx = focus.x - eye.x
  const dz = focus.z - eye.z
  const dy = focus.y - eye.y
  const span = Math.hypot(dx, dz)
  const length = Math.hypot(span, dy)
  const along = ((x - eye.x) * dx + (z - eye.z) * dz) / span
  const across = ((z - eye.z) * dx - (x - eye.x) * dz) / span
  const up = ((y - eye.y) * span - along * dy) / length
  const depth = (along * span + (y - eye.y) * dy) / length
  return T.MathUtils.radToDeg(2 * Math.atan2(Math.max(Math.abs(across) / aspect, Math.abs(up)), depth * 0.78))
}

/** Fit the carrier and both posts, including diagonal shots where the
 * distance in X says almost nothing about what the lens actually sees.
 * Split the two viewing angles, so a nearby subject gets as much space
 * as a distant one. An already composed shot barely moves. */
function composeFinish(rig: CameraRigState, aspect: number, d: number, anchor: V, open: boolean) {
  const { eye, focus, fov } = rig.out
  const goal = d > 0 ? 105 : 0
  const need = Math.max(
    fitPoint(eye, focus, aspect, goal, 0.1, 3.66), fitPoint(eye, focus, aspect, goal, 2.44, 3.66),
    fitPoint(eye, focus, aspect, goal, 0.1, -3.66), fitPoint(eye, focus, aspect, goal, 2.44, -3.66),
  )
  const reach = smooth((need / fov - 0.74) / 0.36)
  const progress = clamp(rig.sight.x)
  const w = (progress + progress ** 4 * (1 - progress)) * reach
  if (w < 0.001) return
  const a = rig.tmpA, b = rig.tmpB
  const span = Math.hypot(goal - anchor.x, anchor.z)
  const pull = smooth((span - 10) / 25) * smooth((need / fov - 1) / 1.3)
  a.copy(eye)
  const vertical = smooth((1.05 - aspect) / 0.62)
  a.x += ((0.5 * (goal + anchor.x) - focus.x) * 0.64 - vertical * d * 15) * pull
  a.y += pull * (5.5 + vertical * 4)
  a.z += pull * (6 - 0.48 * anchor.z - vertical * 6)
  clampGantryInBowl(a, open)
  eye.lerp(a, w)
  a.set(goal, 1.26, 0).sub(eye).normalize()
  b.set(anchor.x, anchor.y + 0.72, anchor.z).sub(eye).normalize()
  a.add(b).setLength(eye.distanceTo(focus)).add(eye)
  const fit = Math.max(
    fitPoint(eye, a, aspect, goal, 0.1, 3.66), fitPoint(eye, a, aspect, goal, 2.44, 3.66),
    fitPoint(eye, a, aspect, goal, 0.1, -3.66), fitPoint(eye, a, aspect, goal, 2.44, -3.66),
    fitPoint(eye, a, aspect, anchor.x, anchor.y, anchor.z),
    fitPoint(eye, a, aspect, anchor.x, anchor.y + 1.9, anchor.z),
  )
  focus.lerp(a, w)
  rig.out.fov = T.MathUtils.lerp(fov, Math.min(83, softMax(fov, fit, 0.8)), w)
}

// On the near touchline an extra metre can put a player entirely off camera.
// Aim between the two rays, then fit the ball, both boots and the control
// star. Smooth the correction in addition to the normal tracking so even a
// late change of receiver leaves the horizon and ground plane continuous.
function composePass(rig: CameraRigState, aspect: number, ball: V, to: V | undefined, step: number, snap: boolean, reduced: boolean, open: boolean) {
  const { eye, focus, fov } = rig.out
  const pan = rig.passPan, lens = rig.passLens, dolly = rig.passEye
  const a = rig.tmpA, b = rig.tmpB
  if (snap) {
    snapSpring3D(pan, 0, 0, 0)
    snapSpring3D(dolly, 0, 0, 0)
    snapSpring1D(lens, 0)
  }
  if (!to && lens.x < .001 && Math.abs(pan.x) + Math.abs(pan.y) + Math.abs(pan.z) + Math.abs(dolly.z) + Math.abs(dolly.y) < .001) return
  let zoom = 0, mix = 0, urgent = 0
  const ex = eye.x, ey = eye.y, ez = eye.z
  const portrait = smooth((1 - aspect) / .52)
  a.setScalar(0)
  if (to) {
    const fit = (at: V) => Math.max(
      fitPoint(eye, at, aspect, ball.x, ball.y, ball.z),
      fitPoint(eye, at, aspect, to.x, to.y, to.z),
      fitPoint(eye, at, aspect, to.x, to.y + 2.24, to.z),
    )
    const pressure = fit(focus) / fov
    mix = smooth((pressure - .87) / .58)
    if (mix > 0) {
      // Follow a diagonal toward the near stands before widening the
      // lens. This limits perspective distortion and keeps the carrier in
      // view even with the narrow horizontal angle on an upright phone.
      const close = smooth((pressure - 1.14) / 1.85)
      const length = Math.hypot(to.x - ball.x, to.z - ball.z)
      urgent = 1 - smooth((length - 15) / 7)
      const pull = Math.min(1, length / 24) * close
      eye.x += .28 * (to.x - ball.x) * pull
      eye.y += (9 + portrait * 5) * pull
      eye.z += (8 + .52 * Math.max(0, to.z - ball.z)) * pull
      clampGantryInBowl(eye, open)
      a.set(to.x, to.y + 1, to.z).sub(eye).normalize()
      b.copy(ball).sub(eye).normalize()
      a.add(b).setLength(eye.distanceTo(focus)).add(eye)
      a.lerp(focus, 1 - mix)
      zoom = cap(softMax(fov, fit(a), .6) - fov, 0, 84 - fov)
      a.sub(focus)
    }
  }
  const speed = mix > 0 ? (15 + 7 * urgent + 3.5 * portrait) * (reduced ? .9 : 1) : 9
  stepSpring3D(dolly, eye.x - ex, eye.y - ey, eye.z - ez, speed, step)
  eye.set(ex + dolly.x, ey + dolly.y, ez + dolly.z)
  stepSpring3D(pan, a.x, a.y, a.z, speed, step)
  stepSpring1D(lens, zoom, zoom > lens.x ? speed : 7.2, step)
  focus.x += pan.x
  focus.y += pan.y
  focus.z += pan.z
  rig.out.fov += lens.x
}

/** Sets eye and focus for a restart at this place, and gives the angle of view, or 0 when it has none of its own. */
function restartView(eye: V, focus: V, restart: string, angle: Angle, x: number, z: number, d: number, aspect: number, portrait: number) {
  const side = Math.sign(z) || 1
  const scale = (angle === 'Close' ? 0.9 : angle === 'Wide' ? 1.22 : 1) + portrait * 0.22
  let fov = 44 + portrait * 10
  const wideDelivery = restart === 'Free kick' && Math.abs(z) > 8 &&
    (d > 0 ? 105 - x : x) < Math.abs(z) * 0.9
  if (restart === 'Corner' || wideDelivery) {
    // Look down the goal line. On the far side keep the six-yard box in the foreground
    // so a cross never requires reversing the view through 180 degrees.
    const end = x > 52.5 ? 1 : -1
    const nearFlag = side > 0 && !wideDelivery
    eye.set(x - end * (nearFlag ? 4 - portrait * 2 : 10 - portrait * 6),
      (nearFlag ? 8.6 : 17) * scale, side > 0 ? (nearFlag ? 44 : 46) : 12 + 6 * scale)
    focus.set(x - end * 4, 0.6, side > 0 ? 24 : -9)
    if (nearFlag) {
      // Look over the taker's shoulder towards the penalty spot and far post, and over the backs of the people behind him.
      focus.set(x - end * 6, 1.25, 25)
      fov = 51 + portrait * 6
    }
    if (wideDelivery) {
      const goalX = end > 0 ? 105 : 0
      eye.x = side > 0 ? x - end * 5 : goalX + end * 4
      focus.x = (goalX + x) / 2
      focus.z = z * (side > 0 ? 0.67 : 0.28)
      fov = Math.max(fov, fitPoint(eye, focus, aspect, goalX, 2.44, -side * 3.66))
    } else {
      fov = Math.max(fov, fitPoint(eye, focus, aspect, x - end * 8, 0, -side * 4))
    }
  } else if (restart === 'Throw-in') {
    // Over his shoulder on the near side. Straight across at him on the far one, from high enough to see where the
    // ball will come down and who is there for it, whichever way he turns.
    const forward = cap(x + d * 4, 5, 100) - x
    fov = 34 + portrait * 16
    eye.set(side > 0 ? x - forward * 0.9 : x, (side > 0 ? 8.5 : 14) * scale, side > 0 ? 44 : 6)
    focus.set(side > 0 ? x + forward * 0.65 : x, 0.9, side > 0 ? 29 : -22)
    fov = Math.max(fov, fitPoint(eye, focus, aspect, cap(x + d * 6, 3, 102), 1, side * 28))
  } else if (restart === 'Goal kick' || restart === 'Free kick') {
    const goalKick = restart === 'Goal kick'
    const goalX = d > 0 ? 105 : 0
    const attacking = !goalKick && Math.abs(goalX - x) < 36
    const lead = goalKick ? 12 : 7
    const inward = attacking ? cap(-z / Math.max(10, Math.abs(goalX - x)), -1, 1) : -z / 42
    const reach = (goalKick ? 12 : 10) * scale
    // Offset the lens from the taker's shoulder to separate the ball, wall and keeper.
    eye.set(cap(x - d * reach, -7, 112), (goalKick ? 8.7 : attacking ? 5.3 : 7) * scale,
      cap(z - inward * reach + (3 - portrait * 2), -38, 38))
    focus.set(x + d * lead, 0.65, z + inward * lead)
    if (attacking) focus.y = 1.08
    if (!goalKick && Math.abs(x - (105 - goalX)) < 6 && Math.abs(z) < 10) {
      // A defensive free kick inside the six-yard box must clear the goal frame.
      eye.set(x, 13 * scale, z + 17)
      focus.set(x + d * 4, 0.6, z)
    }
    if (attacking) {
      fov = Math.max(
        fov,
        fitPoint(eye, focus, aspect, goalX, 2.44, -3.66),
        fitPoint(eye, focus, aspect, goalX, 2.44, 3.66),
      )
    }
  } else return 0
  return Math.max(fov, fitPoint(eye, focus, aspect, x, 0, z), fitPoint(eye, focus, aspect, x - d * 0.6, 2.1, z))
}

function frameRestart(rig: CameraRigState, input: CameraInput, aspect: number, portrait: number) {
  const { eye, focus } = rig.out
  const { ball, time } = input.frame
  const d = input.ownerTeamDir || (ball.x < 52.5 ? 1 : -1)
  const fov = restartView(eye, focus, input.restart, input.angle, ball.x, ball.z, d, aspect, portrait)
  if (!fov) return
  rig.out.fov = fov
  rig.restartEye.copy(eye)
  rig.restartFocus.copy(focus)
  rig.restartSpot.copy(ball)
  rig.restartFov = rig.out.fov
  rig.releaseAt = time
}

/**
 * Turns the lens round its subject to where nobody stands, or is about to walk, in the way, and keeps that
 * bearing in rig.foulFrom. `base` is the side it is best seen from and `wanted` how far off that it may be;
 * `front` takes a side view instead. a and b are in the picture on purpose; -1 is the referee, -2 nobody.
 */
function clearView(
  rig: CameraRigState, s: Frame, focus: V, reach: number, base: number, wanted: number, front: boolean,
  a: number, b: number, age: number, parts?: CameraIncident['parts'], goals = false,
) {
  const ref = s.official.at
  let best = Infinity
  for (let i = 0; i < 24; i++) {
    const angle = base + (i / 24) * Math.PI * 2
    const off = Math.abs(Math.atan2(Math.sin(angle - base), Math.cos(angle - base)))
    const x = Math.sin(angle), z = Math.cos(angle)
    let cost = front ? 0.5 * Math.min(off, Math.PI - off) : 1.5 * Math.abs(off - wanted)
    // Stay in the ground, and out of the low sun where there is a choice.
    const lensX = focus.x + x * reach, lensZ = focus.z + z * reach
    const edge = insidePerimeterMargin(lensX, lensZ)
    if (edge < 0.04) cost += 5 + 20 * (0.04 - edge)
    // Never through a goal.
    if (goals && Math.abs(lensZ) < 5.5 && (lensX < 0.6 || lensX > 104.4)) cost += 6
    for (let k = -1; k < s.runners.length; k++) {
      if (k === a || k === b) continue
      const at = k < 0 ? ref : s.runners[k].at
      if (k >= 0 && s.runners[k].sentOff) continue
      const along = (at.x - focus.x) * x + (at.z - focus.z) * z
      const aside = Math.abs((at.x - focus.x) * z - (at.z - focus.z) * x)
      if (along > 0.7 && along < reach + 0.6 && aside < 0.75) cost += (0.75 - aside) * (along > reach * 0.55 ? 9 : 7)
      const marks = k < 0 ? undefined : parts?.[k]?.marks
      if (!marks) continue
      for (const mark of marks) {
        if (mark.t < age - 2 || mark.t > age + 2.6) continue
        const ahead = (mark.x - focus.x) * x + (mark.z - focus.z) * z
        const beside = Math.abs((mark.x - focus.x) * z - (mark.z - focus.z) * x)
        if (ahead > 0.7 && ahead < reach + 0.6 && beside < 0.85) cost += (0.85 - beside) * (ahead > reach * 0.55 ? 6 : 4.5)
      }
    }
    if (cost < best) {
      best = cost
      rig.foulFrom.set(x, 0, z)
    }
  }
}
/** Somebody walking by must not fill the lens: lean out of his way. */
function leanOut(rig: CameraRigState, s: Frame, eye: V) {
  for (let k = -1; k < s.runners.length; k++) {
    const at = k < 0 ? s.official.at : s.runners[k].at
    if (k >= 0 && s.runners[k].sentOff) continue
    const dx = eye.x - at.x, dz = eye.z - at.z
    const d = Math.hypot(dx, dz)
    if (d > 1.7 || d < 1e-3) continue
    const side = dx * rig.foulFrom.z - dz * rig.foulFrom.x < 0 ? -1 : 1
    eye.x += side * rig.foulFrom.z * (1.7 - d)
    eye.z -= side * rig.foulFrom.x * (1.7 - d)
  }
}
/** Cut to this picture, or drift on towards it. */
function settleCut(rig: CameraRigState, cut: boolean, fov: number, step: number, eyeRate: number, focusRate: number, fovRate: number) {
  const { eye, focus } = rig.out
  if (cut) {
    snapSpring3D(rig.cutEye, eye.x, eye.y, eye.z)
    snapSpring3D(rig.cutFocus, focus.x, focus.y, focus.z)
    snapSpring1D(rig.cutFov, fov)
  } else {
    stepSpring3D(rig.cutEye, eye.x, eye.y, eye.z, eyeRate, step)
    stepSpring3D(rig.cutFocus, focus.x, focus.y, focus.z, focusRate, step)
    stepSpring1D(rig.cutFov, fov, fovRate, step)
  }
  eye.set(rig.cutEye.x, rig.cutEye.y, rig.cutEye.z)
  focus.set(rig.cutFocus.x, rig.cutFocus.y, rig.cutFocus.z)
  rig.out.fov = rig.cutFov.x
}

export function updateCameraRig(rig: CameraRigState, input: CameraInput): CameraOutput {
  const s = input.frame
  const { ball, time, goal } = s
  const aspect = cap(Number.isFinite(input.aspect) ? input.aspect : 16 / 9, 0.35, 3.2)
  const portrait = clamp((1.3 - aspect) / 0.82)
  const ultraWide = clamp((aspect - 1.85) / 0.65)
  const reduced = input.reducedMotion

  const celebrate = goal > goalCut && !input.replay && !reduced
  const foul = !input.replay ? input.incident : null
  const ownerRunner = s.owner >= 0 ? s.runners[s.owner] : undefined
  const dramaticSave = input.saveReach === undefined || Math.abs(input.saveReach) > 0.42
  // One short look at him. Then the pitch again: there are men to pick up before he lets it go.
  const save =
    !input.replay &&
    !reduced &&
    input.angle !== 'Wide' &&
    input.phase === 'play' &&
    input.keeperAI &&
    input.held > 0.12 &&
    input.held < 1.15 &&
    dramaticSave &&
    !input.pendingPunt &&
    Boolean(ownerRunner?.holding)

  const dead = !input.replay ? input.dead ?? null : null
  const deadCut = dead && !reduced ? deadShot(dead) : null
  if (dead && dead.from !== rig.deadFrom) {
    rig.deadFrom = dead.from
    // A shot that was never close does not earn a second face within a few seconds.
    const since = time - rig.closeUpAt
    rig.deadPlain = dead.cause === 'wide' && since >= 0 && since < (dead.by === rig.closeUpMan ? 30 : 14)
  }
  const closeUp = deadCut && deadCut.kind !== 'follow' && !rig.deadPlain && !(deadCut.man >= 0 && s.runners[deadCut.man].sentOff) ? deadCut : null

  const mode: CameraMode =
    foul && !reduced
      ? 'foul'
      : celebrate
        ? 'goal'
        : input.replay
          ? 'replay'
          : closeUp
            ? 'dead'
            : save
              ? 'save'
              : input.angle

  // Detect time rewind, rematch reset, or large pause gap cleanly.
  const rawDt = rig.lastTime === -Infinity ? 0 : time - rig.lastTime
  const timeReset = rig.lastTime === -Infinity || rawDt < -1e-4 || rawDt > 0.35
  const step = timeReset ? 0 : cap(rawDt, 0, 0.12)
  rig.lastTime = time

  const out = rig.out
  const eye = out.eye
  const focus = out.focus
  const tmpA = rig.tmpA
  const tmpB = rig.tmpB
  const hero = s.runners[s.scorer] ?? s.runners[input.control] ?? s.runners[0]

  rig.inputYaw = 0
  if (timeReset || reduced || !isLiveAngle(mode)) rig.releaseAt = -Infinity
  if (timeReset || !isLiveAngle(mode)) rig.penaltyUntil = -Infinity
  if (timeReset) rig.closeUpAt = -Infinity

  if (mode === 'foul' && foul) {
    const card = (foul.card ?? null) as Card
    const version = foul.version ?? 0
    const a = s.runners[foul.offender].at
    const b = s.runners[foul.victim].at
    const ref = s.official.at
    const shot = foulShot(card, foul.age, version)
    const kind = foulShotKind(card, shot, version)
    const cut = rig.priorMode !== 'foul' || rig.foulPhase !== shot || timeReset
    const since = foul.age - foulShotStart(card, shot, version)
    // Subject, distance, height of the lens and its angle of view, for each kind of picture.
    let reach = 5
    let high = 1.6
    let desiredFov = 32
    if (kind === 'impact') {
      focus.lerpVectors(a, b, 0.63).setY(0.84 - 0.22 * smooth(since / 1.4))
      reach = 5.2
      high = 1.5
    } else if (kind === 'wide') {
      // The referee arriving at one end, the man on the ground at the other.
      focus.lerpVectors(ref, b, 0.5).setY(0.85)
      high = 2.5
      desiredFov = 34
      reach = cap((Math.hypot(ref.x - b.x, ref.z - b.z) * 0.5 + 1.7) / (Math.tan((desiredFov * Math.PI) / 360) * Math.max(0.9, aspect)), 8.4, 13)
    } else if (kind === 'group' || kind === 'pleading') {
      focus.lerpVectors(ref, a, kind === 'group' ? 0.5 : 0.2).setY(1.2)
      reach = kind === 'group' ? 6 : 5.4
      high = 1.75
      desiredFov = kind === 'group' ? 32 : 30
    } else if (kind === 'card') {
      focus.lerpVectors(ref, a, 0.2).setY(1.6)
      reach = 5.1
      high = 1.42
      desiredFov = 31
    } else if (kind === 'offender') {
      focus.copy(a).setY(1.42)
      reach = 4
      high = 1.55
      desiredFov = 27
    } else if (kind === 'victim') {
      focus.copy(b).setY(foul.age > (foul.up ?? 99) ? 1.15 : 0.8)
      reach = 4.9
      high = 1.35
    } else {
      // Ahead of him on the long walk.
      focus.copy(a).setY(1.25)
      reach = 6
      high = 1.5
      desiredFov = 29
    }
    reach *= 1 + portrait * 0.32
    desiredFov += portrait * 13
    if (cut) {
      // The side the scene is best seen from, then the clearest view near it.
      if (kind === 'impact') {
        const facing = s.runners[foul.victim].heading
        tmpA.set(Math.cos(facing), 0, -Math.sin(facing)).addScaledVector(tmpB.set(Math.sin(facing), 0, Math.cos(facing)), 0.2)
      } else if (kind === 'walk') tmpA.set(52.5 - a.x, 0, -33.5 - a.z)
      else if (kind === 'offender') tmpA.copy(ref).sub(a)
      else if (kind === 'victim') tmpA.copy(ref).sub(b)
      else tmpA.copy(a).sub(ref)
      tmpA.setY(0)
      if (tmpA.lengthSq() < 0.01) tmpA.set(0, 0, 1)
      const base = Math.atan2(tmpA.x, tmpA.z)
      const wanted = kind === 'impact' ? 0 : kind === 'walk' ? 0.4 : kind === 'card' ? 0.75 : kind === 'offender' ? 0.55 : kind === 'wide' ? 1.45 : 0.95
      clearView(rig, s, focus, reach, base, wanted, kind === 'impact',
        foul.offender, kind === 'impact' || kind === 'victim' ? foul.victim : -1, foul.age, foul.parts)
    }
    // A slow push in, never a swing.
    const near = reach * (1 - 0.075 * smooth(since / 3.4))
    eye.copy(focus).addScaledVector(rig.foulFrom, near).setY(high)
    leanOut(rig, s, eye)
    clampInsideStadiumPerimeter(eye)

    rig.foulPhase = shot
    settleCut(rig, cut, desiredFov, step, 4.5, 5.5, 5)
    out.near = 0.2
    out.aperture = kind === 'impact' || kind === 'wide' ? 0.85 : cardUp(card, foul.age) ? 2.1 : 1.7
  } else if (mode === 'dead' && dead && closeUp) {
    // The man it is about, the keeper who stopped it, or the flag.
    const { kind, man, since, n } = closeUp
    const cut = rig.priorMode !== 'dead' || rig.foulPhase !== n || timeReset
    const who = man >= 0 ? s.runners[man] : undefined
    let reach = 4.4
    let high = 1.5
    let desiredFov = 27
    if (kind === 'flag' || !who) {
      // Up to the top of the flag, with the stand behind him.
      focus.copy(input.flag ?? s.official.at).setY(1.62)
      reach = 5.8
      high = 1.35
      desiredFov = 31
      tmpA.set((52.5 - focus.x) * 0.25, 0, -focus.z)
    } else {
      // A keeper may still be on his way up.
      const up = kind === 'keeper' ? smooth((who.height - 0.3) / 0.6) : 1
      focus.copy(who.at).setY(T.MathUtils.lerp(0.62, 1.32, up))
      if (kind === 'keeper') {
        reach = 5
        high = 1.3
        desiredFov = 30
      }
      tmpA.set(Math.sin(who.heading), 0, Math.cos(who.heading))
    }
    reach *= 1 + portrait * 0.3
    desiredFov += portrait * 13
    if (cut) {
      if (tmpA.lengthSq() < 0.01) tmpA.set(0, 0, 1)
      clearView(rig, s, focus, reach, Math.atan2(tmpA.x, tmpA.z), kind === 'flag' ? 0.3 : 0.5, false, man >= 0 ? man : -2, man >= 0 ? man : -2, dead.age, dead.parts, true)
    }
    eye.copy(focus).addScaledVector(rig.foulFrom, reach * (1 - 0.075 * smooth(since / 2.6))).setY(high)
    leanOut(rig, s, eye)
    clampInsideStadiumPerimeter(eye)
    rig.foulPhase = n
    rig.closeUpAt = time
    rig.closeUpMan = man
    settleCut(rig, cut, desiredFov, step, 4.5, 6, 5)
    out.near = 0.2
    out.aperture = 2.2
  } else if (mode === 'goal') {
    const view = goalView(input.goalVersion ?? 0, goal)
    const cut = rig.priorMode !== 'goal' || rig.goalView !== view || timeReset
    rig.goalView = view
    const run = input.celebrationRun
    const runLen = Math.hypot(run.x, run.z)
    const rx = runLen > 1e-4 ? run.x / runLen : -s.side
    const rz = runLen > 1e-4 ? run.z / runLen : 0
    // Subtle lateral Steadicam angle so the scorer's face and chasing teammates read together.
    const acrossX = rz
    const acrossZ = -rx
    const progress = smooth((goal - goalCut - 0.09) / 2.2)
    const inward = hero.at.z > 0 ? -1 : 1
    let reach = 5.75 + 0.7 * progress + portrait * 0.75
    let lateral = (0.55 - 0.9 * progress) * inward
    let high = 1.32 + 0.08 * progress
    let desiredFov = 29 + portrait * 13
    focus.set(hero.at.x + rx * 0.35, 1, hero.at.z + rz * 0.35)
    if (view === 'low') {
      // Looking up at him from the turf, with the stand over his shoulder.
      reach = 7.2 - 0.9 * progress + portrait * 0.9
      lateral = -1.7 * inward
      high = 0.48
      focus.y = 1.16
      desiredFov = 27 + portrait * 15
    } else if (view === 'chase') {
      // From further off, to see them all come after him.
      reach = 10.8 + portrait * 1.5
      lateral = 2.4 * inward
      high = 2.9
      desiredFov = 31 + portrait * 15
    }
    if (view === 'keeper') {
      const beaten = s.runners[s.scorer < 11 ? 11 : 0]
      const up = smooth((beaten.height - 0.3) / 0.6)
      focus.copy(beaten.at).setY(T.MathUtils.lerp(0.55, 1.12, up))
      reach = 5 * (1 + portrait * 0.3)
      if (cut) clearView(rig, s, focus, reach, Math.atan2(-(s.side || 1), 0), 0.55, false, s.scorer < 11 ? 11 : 0, -2, 0, undefined, true)
      eye.copy(focus).addScaledVector(rig.foulFrom, reach * (1 - 0.08 * smooth((goal - keeperFrom) / 1.9))).setY(1.12)
      leanOut(rig, s, eye)
      desiredFov = 29 + portrait * 13
    } else {
      eye.set(hero.at.x + rx * reach + acrossX * lateral, high, hero.at.z + rz * reach + acrossZ * lateral)
      // Whoever comes to embrace him must not put an arm across the lens.
      rig.foulFrom.subVectors(eye, hero.at).setY(0).normalize()
      leanOut(rig, s, eye)
    }
    clampInsideStadiumPerimeter(eye)

    settleCut(rig, cut, desiredFov, step, 8.5, 12.5, 7)
    out.near = 0.2
    out.aperture = view === 'scorer' ? 5.8 : 3.4
  } else if (mode === 'save') {
    const cut = rig.priorMode !== 'save' || timeReset
    const keeper = ownerRunner ?? s.runners[0]
    const d = input.ownerTeamDir || 1
    const pull = smooth((input.held - 0.65) / 1.1)
    const reach = 4.45 + portrait * 1.5 + pull * 1.45

    if (cut) rig.saveSide = keeper.at.z > 8 ? -1 : 1

    // Smoothly track the keeper's upper body without jerking down when the punt ball drops.
    const ballWeight = keeper.holding ? 0.38 : 0.18
    focus.lerpVectors(keeper.at, ball, ballWeight)
    focus.y = 0.8 + 0.22 * smooth(ball.y)
    eye.set(
      keeper.at.x + d * reach * 0.74,
      1.58 + pull * 0.4,
      keeper.at.z + reach * rig.saveSide * 0.72,
    )
    clampInsideStadiumPerimeter(eye)
    settleCut(rig, cut, 31 + portrait * 14, step, 9.5, 11.5, 8)
    out.near = 0.2
    out.aperture = 1.6
  } else if (mode === 'replay') {
    const replayAngle: ReplayAngle = input.replayAngle ?? 'Director'
    const enteringReplay = rig.priorMode !== 'replay'
    const angleCut = !enteringReplay && rig.priorReplayAngle !== replayAngle
    const cut = enteringReplay || angleCut || timeReset || input.review?.still
    rig.priorReplayAngle = replayAngle

    const side = s.side || 1
    const goalX = side === 1 ? 105 : 0
    if (enteringReplay) {
      // Lock camera side once per replay clip so scrubbing backward/forward never flips across the pitch.
      const focusZ =
        input.replayFocusZ !== undefined && Number.isFinite(input.replayFocusZ)
          ? input.replayFocusZ
          : ball.z
      rig.replaySide = focusZ < -17 ? 1 : -1
    }

    // Anchor gently to the carrier during dribbles to suppress stride-frequency camera buzz.
    if (ownerRunner && !ownerRunner.holding) {
      tmpA.lerpVectors(ball, ownerRunner.at, 0.26)
      tmpA.y = ball.y
    } else {
      tmpA.copy(ball)
    }

    const distToGoal = Math.abs(tmpA.x - goalX)
    const boxBlend = 1 - smooth((distToGoal - 3) / 18)
    const scored = goal >= 0 ? smooth(goal / 0.22) : 0
    const mouthX = goalX - side * 1.15
    const mouthZ = cap(tmpA.z * 0.42, -3.1, 3.1)

    let targetFocusX: number
    let targetFocusY: number
    let targetFocusZ: number
    let desiredFov: number
    let eyeBaseOmega: number
    let focusBaseOmega: number
    let fovOmega: number
    let nearPlane = 0.25
    let aperture = 2.35

    if (replayAngle === 'Contact') {
      // Frame the strike from the boot side. Move the lens and the point of
      // interest together so a fast pass cannot outrun a lazy pan spring.
      const view = input.review
      const actor = s.runners[view?.actor ?? s.owner]
      const yaw = view?.yaw ?? 0
      const tilt = view?.height ?? .15
      const separation = actor ? actor.at.distanceTo(ball) : Infinity
      const bias = actor ? .52 * (1 - smooth((separation - 1) / 1.95)) : 0
      targetFocusX = actor ? T.MathUtils.lerp(ball.x, actor.at.x, bias) : ball.x
      targetFocusZ = actor ? T.MathUtils.lerp(ball.z, actor.at.z, bias) : ball.z
      const zoom = view?.zoom ?? 1
      const range = (4.25 + .7 * portrait) * zoom
      const flat = range * Math.cos(tilt)
      const y = .76 + Math.max(0, ball.y - .6) * .52
      targetFocusY = T.MathUtils.lerp(ball.y, Math.max(y, ball.y - .18), smooth((zoom - .36) / .57))
      // At high zoom stay on the actual point of impact.
      const tight = 1 - smooth((zoom - .32) / .58)
      targetFocusX = T.MathUtils.lerp(targetFocusX, ball.x, tight)
      targetFocusZ = T.MathUtils.lerp(targetFocusZ, ball.z, tight)
      tmpB.set(targetFocusX + Math.sin(yaw) * flat,
        Math.max(.46, targetFocusY + range * Math.sin(tilt)), targetFocusZ + Math.cos(yaw) * flat)
      // Above head height the lens can pass over the touchline boards.
      if (tmpB.y < 2.1) {
        const rawX = tmpB.x, rawZ = tmpB.z
        clampInsideStadiumPerimeter(tmpB)
        const lost = Math.hypot(tmpB.x - rawX, tmpB.z - rawZ)
        tmpB.y += Math.min(range, lost) * .85
      }
      desiredFov = 35 + portrait * 8
      eyeBaseOmega = focusBaseOmega = 32
      fovOmega = 8
      nearPlane = .08
      aperture = 1.35
    } else if (replayAngle === 'TacticalHigh' && input.review?.flag) {
      // Look down the line as it stood at the pass, with no perspective
      // skew along the offside line. Keep both coloured lines in frame.
      const { line, runner, z } = input.review.flag
      targetFocusX = line
      targetFocusZ = cap(z, -31, 31)
      targetFocusY = .55
      const height = Math.max(13, Math.abs(runner - line) * 3.55 / aspect + 2)
      tmpB.set(line, height, Math.min(36, targetFocusZ + 12))
      desiredFov = 40 + portrait * 11
      eyeBaseOmega = focusBaseOmega = 18
      fovOmega = 9
      aperture = .2
    } else if (replayAngle === 'BehindGoal') {
      // Low dramatic behind-the-net goal camera looking straight through the netting at the strike.
      tmpB.set(
        goalX + side * 3.1,
        1.65 + smooth((ball.y - 2.4) / 4.5) * 0.25,
        cap(tmpA.z * 0.35, -3.4, 3.4),
      )
      clampInsideStadiumPerimeter(tmpB)
      tmpB.y = Math.max(0.45, tmpB.y)

      const dCam = Math.hypot(tmpA.x - tmpB.x, tmpA.z - tmpB.z)
      const closeTaper = smooth((dCam - 1.5) / 5.5)
      const mouthBias = boxBlend * scored * 0.14 * smooth((dCam - 3.0) / 5.0) * (1 - 0.45 * portrait)
      const floorY = T.MathUtils.lerp(0.12, 0.86, closeTaper)
      targetFocusX = T.MathUtils.lerp(tmpA.x, mouthX, mouthBias)
      targetFocusZ = T.MathUtils.lerp(tmpA.z, cap(tmpA.z * 0.5, -3.1, 3.1), mouthBias)
      targetFocusY = T.MathUtils.lerp(softMax(floorY, ball.y, 0.12), 1.12, mouthBias * 0.6)
      // Project onto a fixed tripod-head sphere so pan/tilt springs smoothly without radial depth lag.
      const bgDx = targetFocusX - tmpB.x
      const bgDy = targetFocusY - tmpB.y
      const bgDz = targetFocusZ - tmpB.z
      const bgLen = Math.hypot(bgDx, bgDy, bgDz)
      if (bgLen > 1e-4) {
        const k = 10 / bgLen
        targetFocusX = tmpB.x + bgDx * k
        targetFocusY = tmpB.y + bgDy * k
        targetFocusZ = tmpB.z + bgDz * k
      }
      desiredFov = 34 + portrait * 10
      eyeBaseOmega = reduced ? 6.5 : 8.8
      focusBaseOmega = (reduced ? 16 : 24) + (1 - closeTaper) * 28
      fovOmega = 7.5
      aperture = 1.8
    } else if (replayAngle === 'GoalNet') {
      // Tight stanchion/goal-line camera tucked beside the near post looking across the goalmouth.
      const sideSign =
        input.replayFocusZ !== undefined &&
        Number.isFinite(input.replayFocusZ) &&
        Math.abs(input.replayFocusZ) > 0.35
          ? input.replayFocusZ < 0
            ? 1
            : -1
          : rig.replaySide
      tmpB.set(goalX + side * 1.45, 1.15, sideSign * 4.4)
      clampInsideStadiumPerimeter(tmpB)
      tmpB.y = Math.max(0.45, tmpB.y)

      const dCam = Math.hypot(tmpA.x - tmpB.x, tmpA.z - tmpB.z)
      const closeTaper = smooth((dCam - 2.0) / 8.5)
      const acrossBias =
        boxBlend * (0.14 + 0.12 * scored) * smooth((dCam - 3.8) / 5.5) * (1 - 0.72 * portrait)
      const floorY = T.MathUtils.lerp(0.08, 0.84, closeTaper)
      targetFocusX = T.MathUtils.lerp(tmpA.x, goalX - side * 0.9, acrossBias)
      targetFocusZ = T.MathUtils.lerp(tmpA.z, -sideSign * 1.15, acrossBias)
      targetFocusY = T.MathUtils.lerp(softMax(floorY, ball.y, 0.08 + 0.12 * closeTaper), 1.1, acrossBias * 0.7)
      // Fixed stanchion head: smooth angular pan/tilt without radial depth lag.
      const gnDx = targetFocusX - tmpB.x
      const gnDy = targetFocusY - tmpB.y
      const gnDz = targetFocusZ - tmpB.z
      const gnLen = Math.hypot(gnDx, gnDy, gnDz)
      if (gnLen > 1e-4) {
        const k = 10 / gnLen
        targetFocusX = tmpB.x + gnDx * k
        targetFocusY = tmpB.y + gnDy * k
        targetFocusZ = tmpB.z + gnDz * k
      }
      desiredFov = 38 + portrait * 16
      eyeBaseOmega = reduced ? 6.5 : 9.0
      focusBaseOmega = (reduced ? 22 : 30) + (1 - closeTaper) * 95
      fovOmega = 7.5
      aperture = 2.1
    } else if (replayAngle === 'StrikerLow') {
      // Low telephoto pitchside rail camera trailing slightly behind/beside the shooter.
      const strikerIdx =
        input.replayScorer !== undefined && input.replayScorer >= 0
          ? input.replayScorer
          : s.goal >= 0
            ? s.scorer
            : s.owner
      const striker = (strikerIdx >= 0 ? s.runners[strikerIdx] : undefined) ?? ownerRunner
      let anchorX = tmpA.x
      let anchorZ = tmpA.z
      if (striker) {
        const ds = Math.hypot(tmpA.x - striker.at.x, tmpA.z - striker.at.z)
        const behindFactor = smooth((15 - ds) / 9)
        anchorX = T.MathUtils.lerp(tmpA.x, striker.at.x, 0.42 * behindFactor)
        anchorZ = T.MathUtils.lerp(tmpA.z, striker.at.z, 0.42 * behindFactor)
      }
      const aimGoalZ = cap(tmpA.z * 0.25, -2.8, 2.8)
      let dirX = goalX - anchorX
      let dirZ = aimGoalZ - anchorZ
      const dirLen = Math.hypot(dirX, dirZ)
      if (dirLen > 1.5) {
        dirX /= dirLen
        dirZ /= dirLen
      } else {
        dirX = side
        dirZ = 0
      }
      const backDist = 6.2 + portrait * 2.2
      const shoulderOffset = side * rig.replaySide * (2.25 + portrait * 0.85)
      tmpB.set(
        anchorX - dirX * backDist - dirZ * shoulderOffset,
        1.15,
        anchorZ - dirZ * backDist + dirX * shoulderOffset,
      )
      clampInsideStadiumPerimeter(tmpB)
      tmpB.y = Math.max(0.45, tmpB.y)

      const dCam = Math.hypot(tmpA.x - tmpB.x, tmpA.z - tmpB.z)
      const closeTaper = smooth((dCam - 2.0) / 5.5)
      const mouthProx = 1 - smooth((Math.hypot(tmpA.x - goalX, tmpA.z) - 6) / 16)
      const cornerBias =
        mouthProx * (0.14 + 0.14 * scored) * smooth((dCam - 3.5) / 5.5) * (1 - 0.5 * portrait)
      const floorY = T.MathUtils.lerp(0.2, 0.92, closeTaper)
      targetFocusX = T.MathUtils.lerp(tmpA.x, mouthX, cornerBias)
      targetFocusZ = T.MathUtils.lerp(tmpA.z, mouthZ, cornerBias)
      targetFocusY = T.MathUtils.lerp(softMax(floorY, ball.y, 0.24), 1.18, cornerBias * 0.7)
      desiredFov = 30 + portrait * 16 - (reduced ? 0 : 1.2 * scored)
      eyeBaseOmega = reduced ? 6.2 : 8.5
      focusBaseOmega = reduced ? 12.5 : 20.0
      fovOmega = 7.2
      aperture = 2.4
    } else if (replayAngle === 'TacticalHigh') {
      // Elevated Champions-League Spidercam / tactical wide replay showing passing build-up & runs.
      const mouthProx = 1 - smooth((Math.hypot(tmpA.x - goalX, tmpA.z) - 6) / 18)
      const tacBias = mouthProx * 0.16 * (1 - 0.45 * portrait)
      targetFocusX = T.MathUtils.lerp(tmpA.x, goalX - side * 5.5, tacBias)
      targetFocusZ = T.MathUtils.lerp(tmpA.z, tmpA.z * 0.85, 1 - 0.55 * portrait)
      targetFocusY = softMax(0.45, ball.y * 0.45, 0.35)
      const tacParallax = 0.08 - 0.02 * portrait
      tmpB.set(targetFocusX + (52.5 - targetFocusX) * tacParallax, 19.5, targetFocusZ + 18.5)
      clampInsideStadiumPerimeter(tmpB)
      tmpB.y = Math.max(0.45, tmpB.y)
      desiredFov = 40 + portrait * 12
      eyeBaseOmega = reduced ? 5.8 : 7.4
      focusBaseOmega = reduced ? 8.5 : 11.2
      fovOmega = 6.8
      nearPlane = 0.35
      aperture = 0.4
    } else {
      // Default 'Director': reverse-angle broadcast tracking arc framing strike, keeper, and goalmouth.
      const goalMouthWeight = boxBlend * (0.22 + 0.22 * scored)
      targetFocusX = T.MathUtils.lerp(tmpA.x, mouthX, goalMouthWeight)
      targetFocusZ = T.MathUtils.lerp(tmpA.z, mouthZ, goalMouthWeight)
      targetFocusY = T.MathUtils.lerp(softMax(0.86, ball.y, 0.42), 1.05, goalMouthWeight * 0.65)

      const backOffset = 4.8 + 4.9 * boxBlend + portrait * 1.35
      const targetEyeX = cap(tmpA.x - side * backOffset, 2.2, 102.8)
      const targetEyeY = 3.1 + boxBlend * 1.35 + smooth((ball.y - 1.6) / 4.2) * 0.65
      const baseZ = rig.replaySide * (11.2 + portrait * 4.4) + tmpA.z * 0.56
      const minSep = 7.2 + portrait * 3.1
      const targetEyeZ =
        rig.replaySide < 0
          ? softMin(tmpA.z - minSep, baseZ, 2.2)
          : softMax(tmpA.z + minSep, baseZ, 2.2)

      tmpB.set(targetEyeX, targetEyeY, targetEyeZ)
      clampInsideStadiumPerimeter(tmpB)

      desiredFov = 32.5 + portrait * 14.5 - (reduced ? 0 : 2.2 * boxBlend + 1.4 * scored)
      eyeBaseOmega = reduced ? 6.5 : 8.2
      focusBaseOmega = reduced ? 9.0 : 12.2
      fovOmega = 7.2
      aperture = 2.35
    }

    if (cut) {
      snapSpring3D(rig.cutEye, tmpB.x, tmpB.y, tmpB.z)
      snapSpring3D(rig.cutFocus, targetFocusX, targetFocusY, targetFocusZ)
      snapSpring1D(rig.cutFov, desiredFov)
    } else {
      // Decelerate pan gracefully after net contact so the camera settles on the ripple instead of twitching.
      const settle = 1 - 0.42 * scored
      const focusSettle = replayAngle === 'BehindGoal' || replayAngle === 'GoalNet' ? 1 : settle
      stepSpring3D(rig.cutEye, tmpB.x, tmpB.y, tmpB.z, eyeBaseOmega * settle, step)
      stepSpring3D(
        rig.cutFocus,
        targetFocusX,
        targetFocusY,
        targetFocusZ,
        focusBaseOmega * focusSettle,
        step,
      )
      stepSpring1D(rig.cutFov, desiredFov, fovOmega, step)
    }

    eye.set(rig.cutEye.x, Math.max(0.45, rig.cutEye.y), rig.cutEye.z)
    focus.set(rig.cutFocus.x, rig.cutFocus.y, rig.cutFocus.z)
    out.fov = rig.cutFov.x
    out.near = nearPlane
    out.aperture = aperture
  } else {
    // Live broadcast gantry camera ('Broadcast' | 'Close' | 'Wide')
    // Broadcast shows about 40 m of the 105 m pitch across a wide screen, as football on television
    // and other football games do. Close shows about 30 m and Wide about 50 m.
    const baseScale = input.angle === 'Close' ? 0.92 : input.angle === 'Wide' ? 1.54 : input.small ? 1.08 + 0.06 * portrait : 1.24
    const inRestart = input.phase === 'restart'
    const enteringLive = !isLiveAngle(rig.priorMode) || timeReset
    const enteringRestart = inRestart && !rig.wasRestart

    // Anchor gently to the carrier during dribbles so foot-touch oscillations never vibrate the gantry.
    let anchorX = ball.x
    let anchorZ = ball.z
    if (ownerRunner && !ownerRunner.holding && input.phase === 'play') {
      anchorX = T.MathUtils.lerp(ball.x, ownerRunner.at.x, 0.34)
      anchorZ = T.MathUtils.lerp(ball.z, ownerRunner.at.z, 0.34)
    }

    const vx = ownerRunner ? ownerRunner.vel.x : s.velocity.x
    const vz = ownerRunner ? ownerRunner.vel.z : s.velocity.z
    const speed = Math.hypot(vx, vz)

    // Taper look-ahead near the goal lines so the camera stays on the penalty box rather than empty stands.
    const edgeTaper = smooth(Math.min(anchorX, 105 - anchorX) / 14)
    const dirLead = ownerRunner ? input.ownerTeamDir * (1.85 * (0.4 + 0.6 * edgeTaper)) : 0
    const portraitLeadScale = 1 - portrait * 0.44
    let rawLeadX = portraitLeadScale * (cap(vx * 0.24, -4.6, 4.6) + dirLead)
    let rawLeadZ = (1 - portrait * 0.28) * cap(vz * 0.12, -2.1, 2.1)

    // Context-aware composition biases for restarts, shot charging, and attacking box action.
    const boxDepth = 1 - smooth((Math.min(anchorX, 105 - anchorX) - 4) / 19)
    let contextZoom = 1
    let aiming = 0
    let swing = 0

    if (inRestart) {
      rawLeadZ = 0
      if (input.restart === 'Corner') {
        const inwardX = anchorX > 52.5 ? -1 : 1
        const inwardZ = anchorZ > 0 ? -1 : 1
        rawLeadX = inwardX * (5.8 - portrait * 2.4)
        rawLeadZ = inwardZ * (6.6 - portrait * 2.2)
        contextZoom = 1.09 + portrait * 0.05
      } else if (input.restart === 'Penalty') {
        const goalDir = anchorX > 52.5 ? 1 : -1
        rawLeadX = goalDir * 4.9
        contextZoom = 0.91 + 0.17 * portrait
      } else if (input.restart === 'Free kick') {
        const goalDir = input.ownerTeamDir || (anchorX > 52.5 ? 1 : -1)
        const distGoal = goalDir > 0 ? 105 - anchorX : anchorX
        const attackZone = 1 - smooth((distGoal - 18) / 22)
        rawLeadX = goalDir * (2.6 + attackZone * 2.2 - portrait * (0.9 + attackZone * 0.9))
        rawLeadZ =
          Math.abs(anchorZ) > 5
            ? -Math.sign(anchorZ) *
              attackZone *
              smooth((Math.abs(anchorZ) - 5) / 16) *
              (3.4 - portrait * 1.4)
            : 0
        contextZoom = T.MathUtils.lerp(1.03, 1.0 + portrait * 0.08, attackZone)
      } else if (input.restart === 'Goal kick') {
        rawLeadX = (input.ownerTeamDir || 1) * (4.2 - portrait * 1.6)
        contextZoom = 1.07
      } else if (input.restart === 'Throw-in') {
        rawLeadX = (input.ownerTeamDir || 0) * (2.4 - portrait * 0.9)
        rawLeadZ = -Math.sign(anchorZ || 1) * (3.2 - portrait * 0.9)
      } else {
        rawLeadX = 0
      }
    } else if (goal >= 0) {
      // Hold on the goalmouth until the cut, and push in slowly: the net, the keeper and the stand tell it.
      const goalDir = anchorX > 52.5 ? 1 : -1
      rawLeadX = goalDir * (reduced ? 2.6 : 5)
      rawLeadZ = 0
      contextZoom *= 1 - (reduced ? 0 : (0.34 - 0.12 * portrait) * smooth(goal / 0.7))
    } else {
      // Your keeper is choosing a delivery: open the view upfield to the players it could go to.
      const choosing = Boolean(ownerRunner?.holding) && !input.keeperAI && input.ownerTeamDir === input.attackDir0
      if (choosing) {
        const open = smooth((input.held - 0.3) / 0.9)
        rawLeadX += input.ownerTeamDir * (12 - portrait * 5) * open
        contextZoom *= 1 + 0.2 * open
      }
      // Theirs has it: open up the same way, so that both sides are seen dropping off for his kick.
      const waiting = Boolean(ownerRunner?.holding) && input.keeperAI && input.ownerTeamDir !== input.attackDir0
      if (waiting) {
        const open = smooth((input.held - 0.75) / 0.6)
        rawLeadX += input.ownerTeamDir * (9 - portrait * 4) * open
        contextZoom *= 1 + 0.12 * open
      }
      // Attacking-box pull toward the goalmouth: closer, with striker, keeper and posts still in one picture.
      if (!choosing && !waiting && boxDepth > 0.01 && Math.abs(anchorZ) < 24) {
        const goalDir = anchorX > 52.5 ? 1 : -1
        rawLeadX += goalDir * boxDepth * (2.2 - portrait * 0.9)
        // A cross still opens the view, so only a ball near the ground brings us in.
        if (!reduced && input.angle !== 'Wide')
          contextZoom *= 1 - boxCloseUp * boxDepth * (1 - 0.6 * portrait) * (1 - smooth((ball.y - 1.4) / 5.4))
      }
      // Shot charging: keep goalmouth and crosshair comfortably inside the viewport.
      if (input.charge >= 0) {
        rawLeadX += input.attackDir0 * (1.65 - portrait * 0.65)
        contextZoom *= reduced ? 1 : 0.975
        aiming = smooth((time - input.charge) / 0.22)
      }
    }

    // Aerial pullback: keep lofted crosses, corners, and punts cleanly inside vertical view.
    const aerial = smooth((ball.y - 1.4) / 5.4)
    contextZoom *= 1 + aerial * (0.12 + 0.05 * ultraWide + 0.04 * portrait)

    // Off-ball active player framing bias (damped so player switches glide instead of snapping).
    let rawCtrlX = 0
    let rawCtrlZ = 0
    if (input.live && !inRestart && s.owner !== input.control) {
      const active = s.runners[input.control]?.at
      if (active) {
        const baseX = cap(anchorX + rawLeadX, 5.5, 99.5)
        const baseZ = cap(anchorZ + rawLeadZ, -31.5, 31.5)
        const pull = 3.8 - portrait * 1.45
        rawCtrlX = cap((active.x - baseX) * (0.34 - portrait * 0.07), -pull, pull)
        // Lean harder towards the near side, where the radar and thumbs cover the pitch.
        rawCtrlZ = cap((active.z - baseZ) * (active.z > baseZ ? 0.42 : 0.24), -2.6, 5.4)
      }
    }

    let desiredZoom = baseScale * contextZoom * (1 + 0.72 * portrait) * (1 - 0.15 * ultraWide)
    const desiredFocusY = 0.75 + aerial * 1.6
    const desiredFov =
      matchLens.fov + portrait * (50 - matchLens.fov) + ultraWide * 0.4 -
      (reduced ? 0 : (s.shot ? 1.4 : (input.angle === 'Wide' ? 0.8 : 1.6) * boxDepth) * (0.8 + 0.2 * portrait))
    const high = T.MathUtils.lerp(matchLens.high, 12.4, portrait)
    const back = T.MathUtils.lerp(matchLens.back, 21.4, portrait)

    if (aiming > 0) {
      // The place being aimed at has to be on screen: slide toward the goal, and only then pull back.
      const span = Math.abs((input.attackDir0 > 0 ? 105 : 0) - anchorX)
      const reachable = aiming * (1 - smooth((span - 30) / 8))
      const across = Math.tan((desiredFov * Math.PI) / 360) * aspect
      const half = across * Math.hypot(high * desiredZoom + 5.2 * portrait, (back + 2.6 + 4 * portrait) * desiredZoom) * (0.84 - 0.08 * portrait)
      const wider = cap((span / 2 + 0.9) / half, 1, 1.42)
      swing = -input.attackDir0 * portrait * reachable * cap(span * 0.9, 0, 21)
      const toward = input.attackDir0 * Math.min(span * (0.5 + 0.12 * portrait), half * wider + 1.1 * portrait)
      if (toward * input.attackDir0 > rawLeadX * input.attackDir0)
        rawLeadX = T.MathUtils.lerp(rawLeadX, toward, reachable * (0.35 + 0.65 * portrait))
      desiredZoom *= T.MathUtils.lerp(1, wider, reachable)
    }

    // The ends stay near the edge of the picture in play. A goal is the one thing worth going there for.
    const end = goal >= 0 && !reduced ? 3 : 5.5
    const previewX = cap(anchorX + rawLeadX + rawCtrlX, end, 105 - end)
    const previewZ = cap(anchorZ + rawLeadZ + rawCtrlZ, -31.5, 31.5)
    const teleported = Math.hypot(rig.pitch.x - previewX, rig.pitch.z - previewZ) > 19
    const snap = enteringLive || enteringRestart || teleported

    if (snap) {
      snapSpring1D(rig.leadX, rawLeadX)
      snapSpring1D(rig.leadZ, rawLeadZ)
      snapSpring1D(rig.controlX, rawCtrlX)
      snapSpring1D(rig.controlZ, rawCtrlZ)
      snapSpring3D(rig.pitch, previewX, 0, previewZ)
      snapSpring1D(rig.zoom, desiredZoom)
      snapSpring1D(rig.focusY, desiredFocusY)
      snapSpring1D(rig.fov, desiredFov)
      snapSpring1D(rig.swing, swing)
    } else {
      // Smoothly filter look-ahead & player-switch offsets so turnovers and switches never whip the camera.
      const leadOmega = s.shot ? 6.8 : 3.2 + 3.4 * aiming
      stepSpring1D(rig.leadX, rawLeadX, leadOmega, step)
      stepSpring1D(rig.leadZ, rawLeadZ, 4.4, step)
      stepSpring1D(rig.controlX, rawCtrlX, 5.6, step)
      stepSpring1D(rig.controlZ, rawCtrlZ, 5.6, step)

      const targetX = cap(anchorX + rig.leadX.x + rig.controlX.x, end, 105 - end)
      const targetZ = cap(anchorZ + rig.leadZ.x + rig.controlZ.x, -31.5, 31.5)

      // Continuous speed-adaptive gantry tracking: silky on dribbles, locked-on for hard shots.
      const ballSpeed = s.velocity.length()
      const fastPlay = smooth((Math.max(speed, ballSpeed) - 7) / 17)
      const pitchOmega = s.shot ? 11.5 : 5.8 + fastPlay * 3.8
      stepSpring3D(rig.pitch, targetX, 0, targetZ, pitchOmega, step)

      // Smooth angle-switch and dynamic context zoom/elevation.
      // Out at once, in slowly, or the picture pumps as the ball goes in and out of the area.
      stepSpring1D(rig.zoom, desiredZoom, desiredZoom < rig.zoom.x ? (goal >= 0 ? 5 : 3.2) : 7.6, step)
      stepSpring1D(rig.focusY, desiredFocusY, 6.2, step)
      stepSpring1D(rig.fov, desiredFov, 6.8, step)
      stepSpring1D(rig.swing, swing, swing ? 6.4 : 3.4, step)
    }

    const px = rig.pitch.x
    const pz = rig.pitch.z
    const zScale = rig.zoom.x

    // Authentic broadcast gantry perspective: subtle midfield parallax + compressed near-stand Z travel.
    const gantryParallax = 0.088 - 0.02 * portrait
    // A low gantry: players read as people, and the far terrace and mountains stay in shot.
    eye.set(px + (52.5 - px) * gantryParallax + rig.swing.x, high * zScale + 5.2 * portrait, pz * 0.9 + back * zScale)
    const wanted = Math.hypot(eye.y, eye.z - pz)
    clampGantryInBowl(eye, input.open)
    if (input.open) {
      // By the near touchline of the open ground the lens goes up and in over the people on the steps.
      const near = smooth((pz - 20) / 11) * (1 - portrait)
      eye.y += 4 * near
      eye.z -= 6 * near
    }
    // The stand stops the gantry when play comes to the near side. Open the lens by as much as the
    // camera could not move back, so the pitch does not seem to shrink there.
    const lost = cap(wanted / Math.max(1, Math.hypot(eye.y, eye.z - pz)), 1, 1.6)

    // Keep the action comfortably centered in the unobstructed viewport band on portrait phones.
    // By the near touchline at the open ground aim further in, or the backs of the crowd fill a third of
    // the picture. In the stadium nothing is in the way, so aim at the men on that side.
    const focusZBias = -3.1 + portrait * 2.3 + ultraWide * 1.5 - (input.open ? 4.2 * smooth((pz - 14) / 17) : -2.4 * (1 - portrait) * smooth((pz - 8) / 12))
    focus.set(px, rig.focusY.x, pz + focusZBias)
    out.fov = T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(rig.fov.x) / 2) * lost))
    out.near = 0.35
    out.aperture = 0.64

    // Ease into the shooting lane and keep it through the plant. A tap
    // should never start a second camera move on the way to the net.
    const frameShot = input.live && !inRestart && !dead && goal < 0 && rig.penaltyUntil === -Infinity
    if (!frameShot || timeReset || enteringLive) {
      rig.sightUntil = -Infinity
      snapSpring1D(rig.sight, 0)
    }
    if (frameShot && input.charge >= 0) rig.sightUntil = time + 0.32
    if (frameShot && s.shot && time < rig.sightUntil) rig.sightUntil = time + 0.14
    const distance = Math.abs((input.attackDir0 > 0 ? 105 : 0) - ball.x)
    const frameWeight = time < rig.sightUntil ? 1 - smooth((distance - 30) / 10) : 0
    stepSpring1D(rig.sight, frameWeight, frameWeight > rig.sight.x ? (reduced ? 8 : 11.4) : 5, step)
    if (rig.sight.x > 0.001) composeFinish(rig, aspect, input.attackDir0, ownerRunner?.at ?? ball, Boolean(input.open))
    const to = frameShot && !s.shot && input.charge < 0 ? s.runners[input.receiver ?? -1]?.at : undefined
    composePass(rig, aspect, ball, to, step, snap, reduced, Boolean(input.open))

    if (!reduced && !inRestart) {
      // The gantry takes a hard strike, a crunching tackle, the frame and the net. A few pixels, and gone.
      const strength = input.strikePower ?? 0
      const blow =
        (strength > 0.55 ? 0.1 * strength * strength * tremor(time - (input.strikeAt ?? -9)) : 0) +
        0.15 * (input.impactPower ?? 0) * tremor(time - (input.impactAt ?? -9)) +
        0.24 * (input.joltPower ?? 0) * tremor(time - (input.joltAt ?? -9))
      if (blow) {
        focus.y += blow * (1 - 0.5 * portrait)
        focus.x += blow * 0.5 * (s.velocity.x < 0 ? -1 : 1) * (1 - 0.5 * portrait)
      }
    }
    if (dead && !reduced && !closeUp && (dead.kind === 'Throw-in' || dead.kind === 'Corner')) {
      // Glide to where the restart will be seen from, so that there is no cut when it is set. But only
      // if the taker will be there by then: a cut hides that he is put on his spot, a glide shows it.
      const left = dead.length - dead.age
      if (left < glideFor && rig.gliding !== dead.from) {
        const taker = s.runners[dead.taker]?.at
        rig.gliding = dead.from
        rig.glide = Boolean(taker) && Math.hypot(taker.x - dead.x, taker.z - dead.z) - 0.8 < 5.6 * left
      }
      const ease = rig.glide && rig.gliding === dead.from ? smooth(1 - left / glideFor) : 0
      const view = ease > 0
        ? restartView(tmpA, tmpB, dead.kind, input.angle, dead.x, dead.z, dead.team ? -input.attackDir0 : input.attackDir0, aspect, portrait)
        : 0
      if (view) {
        eye.lerp(tmpA, ease)
        focus.lerp(tmpB, ease)
        out.fov = T.MathUtils.lerp(out.fov, view, ease)
      }
    }

    // Keep the live springs tracking underneath the shot, then ease back to the selected angle.
    if (inRestart) {
      rig.releaseAt = rig.penaltyUntil = -Infinity
      if (input.penalty) {
        const goalX = ball.x > 52.5 ? 105 : 0
        penaltyShot(input.penalty, goalX, goalX ? -1 : 1, aspect, out)
        rig.restartEye.copy(eye)
        rig.restartFocus.copy(focus)
        rig.restartFov = out.fov
        rig.penaltyUntil = time
      } else if (!reduced) frameRestart(rig, input, aspect, portrait)
    }
    if (rig.penaltyUntil > -Infinity) {
      // Hold still through the kick and the save, then cut. A sweep would turn the controls
      // under the player's thumb while the rebound is loose.
      if (s.shot || goal >= 0 || inRestart) rig.penaltyUntil = time + 0.75
      if (time < rig.penaltyUntil) {
        eye.copy(rig.restartEye)
        focus.copy(rig.restartFocus)
        out.fov = rig.restartFov
        rig.inputYaw = Math.atan2(focus.x - eye.x, eye.z - focus.z)
      } else rig.penaltyUntil = -Infinity
    }
    const mix = smooth((time - rig.releaseAt) / 1.35)
    if (mix < 1) {
      if (!inRestart) {
        tmpA.subVectors(ball, rig.restartSpot)
        tmpA.y *= 0.48
        tmpB.copy(rig.restartEye).add(tmpA)
        tmpB.z = cap(tmpB.z, -45, 47)
        tmpB.x = cap(tmpB.x, -7, 112)
        eye.lerp(tmpB, 1 - mix)
        focus.lerp(tmpA.add(rig.restartFocus), 1 - mix)
        out.fov = Math.max(T.MathUtils.lerp(rig.restartFov, out.fov, mix),
          fitPoint(eye, focus, aspect, ball.x, ball.y, ball.z))
      }
      rig.inputYaw = Math.atan2(focus.x - eye.x, eye.z - focus.z) * (1 - smooth((mix - 0.75) * 4))
    }
  }

  // Preserve foul-to-restart crossfade timing. A close-up after a dead ball ends the same way.
  if ((rig.priorMode === 'foul' || rig.priorMode === 'dead') && !foul && input.phase === 'restart') rig.restartAt = time
  if (time < rig.restartAt || input.phase !== 'restart') rig.restartAt = -Infinity

  rig.wasRestart = input.phase === 'restart'
  rig.priorMode = mode
  if (mode !== 'foul' && mode !== 'dead') rig.foulPhase = -1

  out.mode = mode
  out.fade = reduced
    ? 1
    : foul
      ? smooth((foulCues((foul.card ?? null) as Card).end - foul.age) / 0.3)
      : smooth((time - rig.restartAt) / 0.18)

  return out
}

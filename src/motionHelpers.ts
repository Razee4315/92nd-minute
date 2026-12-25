import * as T from 'three'
import { Vector3 as V } from 'three'
import { clamp, smooth } from './play'

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export const loop01 = (x: number) => x - Math.floor(x)
export const defaultStrideRate = (speed: number) => 0.62 + 0.536 * Math.sqrt(Math.max(0, speed))
export const dampAlpha = (dt: number, tau: number) => (dt > 0 ? 1 - Math.exp(-dt / tau) : 1)

/**
 * Smoothly cushions two-bone IK reach near full extension to eliminate
 * hyperextension knee/elbow pops while keeping flexed poses exact.
 */
export function softClampReach(
  rawLen: number,
  minLen: number,
  maxLen: number,
  cushion = 0.068,
) {
  if (rawLen <= minLen) return minLen
  const softStart = maxLen * (1 - cushion)
  if (rawLen <= softStart || cushion <= 0) return Math.min(rawLen, maxLen)
  const capSpan = maxLen * (cushion * 0.88)
  const over = rawLen - softStart
  return softStart + capSpan * (1 - Math.exp(-over / Math.max(1e-4, capSpan)))
}

/**
 * C-infinity, 2pi-periodic forearm pronation/supination share curve.
 * Matches theta to 3rd order around 0, caps naturally at ~1.39 rad (~80 deg),
 * and returns smoothly to 0 at +/-pi so wrist/forearm branch-cut flips never occur.
 */
export function shareForearmTwist(theta: number) {
  return 1.35 * Math.sin(theta) - 0.175 * Math.sin(2 * theta)
}

/**
 * Dominant kicking foot per player ID (0 = left, 1 = right).
 * Keeps #10 and natural left-footers left-footed while giving matches authentic foot variety.
 */
export function dominantFoot(playerId: number): 0 | 1 {
  if (
    playerId === 10 ||
    playerId === 18 ||
    playerId === 3 ||
    playerId === 11 ||
    playerId === -12 ||
    playerId === -19 ||
    playerId === -7
  ) {
    return 0
  }
  return 1
}

export type KickKinematics = {
  drive: number
  puntPrep: number
  load: number
  release: number
  follow: number
  swingFwd: number
  swingLat: number
  swingY: number
  swingPitch: number
  swingYaw: number
  plantFwd: number
  plantLat: number
  pelvisDip: number
  alignHeading: number
  trunkLean: number
  trunkPitch: number
  hipWhip: number
  volleyLift: number
}

export function createKickKinematics(): KickKinematics {
  return {
    drive: 0,
    puntPrep: 0,
    load: 0,
    release: 0,
    follow: 0,
    swingFwd: 0,
    swingLat: 0,
    swingY: 0.143,
    swingPitch: 0,
    swingYaw: 0,
    plantFwd: 0.24,
    plantLat: -0.197,
    pelvisDip: 0,
    alignHeading: 0,
    trunkLean: 0.16,
    trunkPitch: 0.31,
    hipWhip: 1,
    volleyLift: 0,
  }
}

/**
 * Biomechanical kick curve with peak instep velocity through impact (k = 0).
 * Starts anticipation smoothly at k = -0.155 so shot (-0.145s) and pass (-0.112s)
 * wind-ups engage without snapping back to standing idle first.
 * kickStyle: 0=pass (default), 1=lace shot, 2=loft/cross, 3=finesse curl, 4=volley.
 */
export function evaluateKick(
  k: number,
  isKeeper: boolean,
  scale: number,
  kickSign: number,
  out: KickKinematics,
  kickStyle = 0,
  strikeHeight?: number,
  finish?: 'driven' | 'chip',
) {
  // Smooth anticipation & recovery envelope across passes (-0.112s), shots (-0.145s) and punts.
  const entry = smooth((k + 0.148) / 0.088)
  const exit = 1 - smooth((k - 0.118) / 0.195)
  const drive = entry * exit

  // Goalkeeper punt drop anticipation while the dropped ball falls toward the boot (-0.52..-0.10s).
  const puntPrep = isKeeper
    ? smooth((k + 0.52) / 0.12) * (1 - smooth((k + 0.14) / 0.1))
    : 0

  out.drive = drive
  out.puntPrep = puntPrep
  // The rig damps drive after release. Keep its elevated foot target until the
  // follow-through has faded instead of snapping back to the ground at 0.313s.
  const recovering = k > 0.118 && k < 0.55
  if (drive <= 1e-4 && puntPrep <= 1e-4 && !recovering) {
    out.load = 0
    out.release = 0
    out.follow = 0
    out.swingFwd = 0
    out.swingLat = 0
    out.swingY = 0.143
    out.swingPitch = 0
    out.swingYaw = 0
    out.plantFwd = 0.24 * scale
    out.plantLat = -0.197 * kickSign * scale
    out.pelvisDip = 0
    out.alignHeading = 0
    out.trunkLean = 0.16
    out.trunkPitch = 0.31
    out.hipWhip = 1
    out.volleyLift = 0
    return
  }

  // Peak-velocity strike progression through k = 0 (non-zero slope at contact!).
  // A push pass has a shorter swing. Keep its speed through the ball by
  // shortening the time to full extension as well as the travel.
  const push = kickStyle === 0 && !isKeeper
  // A different arc length on each side of impact needs a different time
  // constant. Set both from one instep speed so there is no stop at k=0.
  const travel = finish === 'chip' ? (k < 0 ? 0.43 : 0.285)
    : finish === 'driven' ? (k < 0 ? 0.74 : 0.49)
    : push ? (k < 0 ? 0.49 : 0.36)
    : kickStyle === 2 ? (k < 0 ? 0.735 : 0.52)
      : kickStyle === 3 ? (k < 0 ? 0.69 : 0.465)
        : kickStyle === 4 ? (k < 0 ? 0.65 : 0.195)
          : k < 0 ? 0.8 : 0.54
  const speed = finish === 'chip' ? 7.9 : finish === 'driven' ? 14.6
    : push ? 7.6 : kickStyle === 2 ? 11.2 : kickStyle === 3 ? 11.6 : kickStyle === 4 ? 10.8 : 13.7
  const strikeU = Math.tanh(k * speed / travel)
  const backPhase = clamp(-strikeU)
  const fwdPhase = clamp(strikeU)
  const load = smooth((-k + 0.008) / 0.138)
  const release = smooth((k + 0.008) / 0.148)
  // Hip-to-chest whip progression: leads hips just before impact, peaks in follow-through.
  const follow = 0.5 + 0.5 * Math.tanh((k + 0.014) / 0.072)

  const backLift = kickStyle === 4 ? backPhase * backPhase : Math.pow(backPhase, 2.52)
  const followLift = Math.pow(smooth(k / (push ? 0.102 : 0.134)), 0.77)
  const plantStep = smooth((k + 0.155) / 0.085)

  let swingFwd: number
  let swingLat: number
  let swingY: number
  let swingPitch: number
  let swingYaw: number
  let plantFwd = scale * T.MathUtils.lerp(0.06, 0.245, plantStep)
  let plantLat = scale * -kickSign * T.MathUtils.lerp(0.145, 0.205, plantStep)
  let dipScale = 1
  let trunkLean = 0.16 + 0.04 * (1 - follow)
  let trunkPitch = 0.31 - 0.1 * release
  let hipWhip = 1
  let volleyLift = 0

  if (finish === 'chip') {
    // A short jab underneath the ball with a quick lift of the toes.
    // The instep arrives with exactly the loft pose at k = 0.
    swingFwd = scale * travel * strikeU
    swingLat = scale * kickSign * (-0.025 + 0.09 * backPhase - 0.055 * followLift)
    swingY = 0.132 + scale * (0.25 * backLift + 0.32 * smooth(k / 0.084))
    swingPitch = -0.09 + 0.63 * backLift - 0.53 * fwdPhase
    swingYaw = kickSign * (0.19 - 0.13 * fwdPhase + 0.09 * backPhase)
    trunkLean = 0.08
    trunkPitch = 0.07 - 0.16 * release
    hipWhip = 0.64
    dipScale = 0.88
  } else if (finish === 'driven') {
    // Punch through low with a locked ankle. Let the knee straighten
    // and the toe rise only once the ball is well clear of the boot.
    const unwind = smooth((k - 0.032) / 0.097)
    swingFwd = scale * (travel * strikeU + 0.085 * unwind)
    swingLat = scale * kickSign * (-0.025 + 0.105 * backPhase - 0.108 * followLift)
    swingY = 0.143 + scale * (0.52 * backLift + 0.245 * followLift + 0.214 * unwind)
    swingPitch = -0.09 + 1.06 * backLift + 0.18 * fwdPhase - 0.23 * unwind
    swingYaw = kickSign * (0.03 - 0.095 * fwdPhase + 0.12 * backPhase)
    trunkLean = 0.17
    trunkPitch = 0.46 - 0.1 * release
    hipWhip = 1.1
    dipScale = 1.25
  } else if (kickStyle === 1) {
    // Lace shot: deeper backswing, stronger plant-side lean, explosive follow-through.
    swingFwd = scale * travel * strikeU
    swingLat = scale * kickSign * (-0.025 + 0.14 * backPhase - 0.17 * followLift)
    swingY = 0.143 + scale * (0.61 * backLift + 0.57 * followLift)
    swingPitch = -0.09 + 1.1 * backLift - 0.21 * fwdPhase
    swingYaw = kickSign * (0.03 - 0.19 * fwdPhase + 0.16 * backPhase)
    plantFwd = scale * T.MathUtils.lerp(0.08, 0.27, plantStep)
    plantLat = scale * -kickSign * T.MathUtils.lerp(0.155, 0.228, plantStep)
    dipScale = 1.16
    trunkLean = 0.25 + 0.06 * (1 - follow)
    trunkPitch = 0.36 - 0.16 * release
    hipWhip = 1.24
  } else if (kickStyle === 2) {
    // Loft / cross: slight lean back and sweeping under-ball scoop follow-through.
    swingFwd = scale * travel * strikeU
    swingLat = scale * kickSign * (-0.025 + 0.18 * backPhase - 0.23 * followLift)
    swingY = 0.132 + scale * (0.5 * backLift + 0.66 * followLift)
    swingPitch = -0.09 + 1.02 * backLift - 0.36 * fwdPhase
    swingYaw = kickSign * (0.19 - 0.38 * fwdPhase + 0.1 * backPhase)
    plantLat = scale * -kickSign * T.MathUtils.lerp(0.15, 0.22, plantStep)
    dipScale = 1.06
    trunkLean = 0.21 + 0.05 * follow
    trunkPitch = 0.15 - 0.23 * release
    hipWhip = 1.12
  } else if (kickStyle === 3) {
    // Finesse curl: angled whip-around follow-through across the body.
    swingFwd = scale * travel * strikeU
    swingLat = scale * kickSign * (-0.025 + 0.2 * backPhase - 0.27 * followLift - 0.08 * fwdPhase)
    swingY = 0.143 + scale * (0.54 * backLift + 0.51 * followLift)
    swingPitch = -0.09 + 1.05 * backLift - 0.22 * fwdPhase
    swingYaw = kickSign * (0.32 - 0.53 * fwdPhase + 0.1 * backPhase)
    plantLat = scale * -kickSign * T.MathUtils.lerp(0.155, 0.225, plantStep)
    dipScale = 1.08
    trunkLean = 0.28 + 0.06 * follow
    trunkPitch = 0.26 - 0.13 * release
    hipWhip = 1.22
  } else if (kickStyle === 4) {
    // Volley: height-matched striking-leg scissor lift with extended forward-outward arc
    // (keeping knee flexion athletic and free of hip-socket folding) plus torso counter-lean.
    const rawH = strikeHeight !== undefined && Number.isFinite(strikeHeight) ? strikeHeight : 0.45
    const volleyH = T.MathUtils.clamp(rawH, 0.36, 1.35)
    const highRatio = clamp((volleyH - 0.38) / (1.15 - 0.38))
    const backYDelta = T.MathUtils.lerp(0.12, -0.38, highRatio)
    const followYDelta = T.MathUtils.lerp(0.32, 0.1, highRatio)
    swingFwd = scale * travel * strikeU
    // Open the leg on the way back, then return the instep to the ball.
    const sweep = Math.tanh(k / 0.059)
    swingLat = scale * kickSign * (0.115 - (0.18 + 0.128 * highRatio) * sweep)
    swingY = Math.max(0.16 * scale, volleyH + scale * (-0.07 + backYDelta * backLift + followYDelta * followLift))
    swingPitch = -0.68 + T.MathUtils.lerp(1.02, 0.83, highRatio) * backPhase - 0.14 * fwdPhase
    swingYaw = kickSign * (-0.27 - 0.31 * sweep)
    plantFwd = scale * T.MathUtils.lerp(0.02, 0.12, plantStep)
    plantLat = scale * -kickSign * T.MathUtils.lerp(0.155, 0.23 + 0.025 * highRatio, plantStep)
    dipScale = T.MathUtils.lerp(0.75, 0.58, highRatio)
    trunkLean = T.MathUtils.lerp(0.28, 0.52, highRatio) + (0.06 + 0.04 * highRatio) * follow
    trunkPitch = T.MathUtils.lerp(0.1, -0.06, highRatio) - (0.18 + 0.08 * highRatio) * release
    hipWhip = 1.16 + 0.08 * highRatio
    volleyLift = 0.6 + 0.4 * highRatio
  } else {
    // 0 (default / pass): crisp side-foot open-hip pass (preserves exact contact geometry & speed).
    swingFwd = scale * travel * strikeU
    swingLat = scale * kickSign * (-0.025 + 0.135 * backPhase - 0.12 * followLift)
    swingY = 0.143 + scale * (0.28 * backLift + 0.256 * followLift)
    swingPitch = -0.09 + 0.75 * backLift - 0.14 * fwdPhase
    swingYaw = kickSign * (0.39 - 0.3 * fwdPhase - 0.1 * backPhase)
  }

  if (push) {
    hipWhip = 0.76
    trunkLean *= 0.78
    dipScale = 0.85
  }
  // Fold the knee as the foot descends, before locomotion takes over.
  if (k > 0.095 && kickStyle !== 4) {
    const recoil = smooth((k - 0.095) / (push || finish ? 0.155 : 0.21))
    swingFwd *= 1 - 0.66 * recoil
    swingLat *= 1 - 0.8 * recoil
    swingY += (0.16 - swingY) * recoil
    swingPitch += (0.22 - swingPitch) * recoil
    swingYaw *= 1 - recoil
  }

  // Athletic knee-absorption dip on plant, rebounding cleanly into follow-through.
  const pelvisDip =
    (0.072 * (1 - 0.52 * follow) + 0.018 * Math.sin(Math.PI * plantStep)) * drive * dipScale

  // Ensure facing is 100% aligned with exact kick direction before ball impact (by k = -0.02s).
  const alignHeading = Math.max(smooth((k + 0.12) / 0.095) * exit, puntPrep * 0.7)

  out.load = load
  out.release = release
  out.follow = follow
  out.swingFwd = swingFwd
  out.swingLat = swingLat
  out.swingY = swingY
  out.swingPitch = swingPitch
  out.swingYaw = swingYaw
  out.plantFwd = plantFwd
  out.plantLat = plantLat
  out.pelvisDip = pelvisDip
  out.alignHeading = alignHeading
  out.trunkLean = trunkLean
  out.trunkPitch = trunkPitch
  out.hipWhip = hipWhip
  out.volleyLift = volleyLift
}

export type HeaderKinematics = {
  env: number
  jumpArc: number
  crouch: number
  landAbsorb: number
  windBack: number
  snap: number
  tuck: number
}

export function createHeaderKinematics(): HeaderKinematics {
  return {
    env: 0,
    jumpArc: 0,
    crouch: 0,
    landAbsorb: 0,
    windBack: 0,
    snap: 0,
    tuck: 0,
  }
}

/**
 * A header on its clock, contact at 0, for a jump of `up` metres. Gravity sets the length of the
 * flight, so a small hop is short and a big leap hangs. He sinks at the knees, drives up and leaves
 * the grass at full speed, and the knees take the landing. The trunk keeps its own time whatever the
 * jump: bent back like a bow on the way up, and at its fastest forwards as the ball meets the brow.
 * `jumpArc` runs from 0 to 1 and back.
 */
export function evaluateHeader(h: number | undefined, out: HeaderKinematics, up = 0.4) {
  const rise = Math.max(0.16, Math.min(0.33, Math.sqrt((2 * Math.max(0, up)) / 9.81)))
  if (h === undefined || !Number.isFinite(h) || h <= -rise - 0.24 || h >= rise + 0.34) {
    out.env = out.jumpArc = out.crouch = out.landAbsorb = out.windBack = out.snap = out.tuck = 0
    return
  }
  const env = smooth((h + rise + 0.24) / 0.09) * (1 - smooth((h - rise - 0.2) / 0.14))
  const left = rise - Math.abs(h)
  const jumpArc = left > 0 ? (1 - (h / rise) ** 2) * smooth(left / 0.03) : 0
  // The push grows until the boots leave, and the landing is hardest at first touch.
  const drive = clamp((h + rise + 0.13) / 0.13)
  const land = clamp((h - rise) / 0.13)
  out.env = env
  out.jumpArc = jumpArc
  out.crouch = smooth((h + rise + 0.24) / 0.12) * (1 - drive * drive) * env
  out.landAbsorb = land * (2 - land) * (1 - smooth((h - rise - 0.13) / 0.2)) * env
  // Furthest back at -0.13, upright and at full speed as the ball meets the brow, folded a tenth later.
  out.windBack = smooth((h + 0.3) / 0.15) * (1 - smooth((h + 0.125) / 0.125)) * env
  out.snap = smooth((h + 0.02) / 0.11) * (1 - smooth((h - 0.13) / 0.2)) * env
  out.tuck = jumpArc * env
}

/**
 * Standing tackle lunge envelope from live.load (match.ts p.tackle * 0.7).
 * Suppressed for free-kick wall jumps, keepers, and post-slide cooldowns.
 */
export function evaluateStandingTackle(
  load: number,
  isWall: boolean,
  isGk: boolean,
  down: number,
  drive: number,
  slideCooldown: number,
) {
  if (isWall || isGk || load <= 0.01 || slideCooldown > 0.01) return 0
  // Standing tackle starts at load ~0.40 and decays linearly to 0 over 0.57s.
  const norm = clamp(load / 0.4)
  // Quick poke lunge near the start (norm 0.45..1.0), smooth recovery as norm -> 0.
  const shape = smooth((norm - 0.12) / 0.58) * (1 - 0.18 * smooth((norm - 0.88) / 0.12))
  return shape * (1 - down) * (1 - drive)
}

export type FootRollOut = {
  pitch: number
  roll: number
  toeFlex: number
}

/**
 * Computes heel-strike -> flat -> toe-off foot pitch, subtle banking edge roll,
 * and inverse toe dorsiflexion so toes stay flush on grass during push-off.
 */
export function computeFootRoll(
  age: number,
  moveSpeed: number,
  standWeight: number,
  isWall: boolean,
  bank: number,
  brake: number,
  walk: number,
  sprint: number,
  out: FootRollOut,
) {
  out.pitch = 0
  out.roll = 0
  out.toeFlex = 0
  if (isWall || moveSpeed <= 0.35 || standWeight >= 0.72) return

  const active = smooth((moveSpeed - 0.35) / 0.55) * (1 - smooth((standWeight - 0.32) / 0.4))
  const heelStrike = smooth((-age - 0.035) / 0.14)
  const pushOff = smooth((age - 0.035) / 0.145)
  // Sprinting lands closer to midfoot; walking/braking land more heel-first.
  const heelBias = T.MathUtils.lerp(0.18 + 0.1 * walk + 0.12 * brake, 0.08, sprint)
  const toeBias = T.MathUtils.lerp(0.28 + 0.06 * walk, 0.38, sprint)

  out.pitch = (-heelBias * heelStrike + toeBias * pushOff) * active
  // Subtle ankle roll into sharp turns so studs grip the turf on the inside edge.
  out.roll = T.MathUtils.clamp(-bank * 0.42, -0.18, 0.18) * active * (1 - walk * 0.5)
  // Dorsiflex toes upward as heel peels off turf during push-off.
  out.toeFlex = Math.max(0, out.pitch) * 0.88
}

/**
 * Asymmetric running bounce: crisp landing absorption right after foot-strike,
 * elastic vault through mid-flight.
 */
export function runningBounceOffset(strideAngle: number, sprint: number, burst: number) {
  // Slight phase lag (-0.28 rad) places lowest pelvis right in mid-stance absorption.
  const base = Math.cos(2 * strideAngle - 0.28)
  const asym = 0.22 * Math.sin(4 * strideAngle - 0.56)
  return (0.015 + 0.008 * sprint + 0.005 * burst) * (base - asym)
}

/**
 * Close-control dribbling foot guidance: gently shapes the leading instep or
 * outside boot into the ball's path at both slow close-control and sprint speeds.
 */
export function applyDribbleTouch(
  dest: V,
  liveAt: V,
  ballPos: V,
  dir: V,
  left: V,
  side: number,
  age: number,
  sole: number,
  scale: number,
  effectiveSpeed: number,
  scratchBallRel: V,
  scratchTap: V,
): number {
  if (ballPos.y > 0.28 || effectiveSpeed < 0.32) return 0
  scratchBallRel.subVectors(ballPos, liveAt)
  const distSq = scratchBallRel.x * scratchBallRel.x + scratchBallRel.z * scratchBallRel.z
  if (distSq > 1.25 || distSq < 0.04) return 0

  const fwd = scratchBallRel.x * dir.x + scratchBallRel.z * dir.z
  if (fwd < 0.14 * scale || fwd > 1.05 * scale) return 0

  const lat = scratchBallRel.x * left.x + scratchBallRel.z * left.z
  // Prefer the foot on the same lateral side as the ball (still allow slight cross-center touch).
  const sideMatch = smooth((side * lat + 0.19 * scale) / (0.24 * scale))
  if (sideMatch <= 0.01) return 0

  const speedBlend = smooth((effectiveSpeed - 0.32) / 0.85)
  const touchPhase = smooth(1 - Math.abs(age + 0.15) / 0.155)
  const weight = touchPhase * sideMatch * speedBlend * 0.78
  if (weight <= 0.005) return 0

  scratchTap
    .copy(ballPos)
    .addScaledVector(dir, -0.255 * scale)
    .addScaledVector(left, -side * 0.032 * scale)
  scratchTap.y = Math.max(sole + 0.044 * scale, Math.min(0.16 * scale, ballPos.y - 0.02))
  dest.lerp(scratchTap, weight)
  return weight
}

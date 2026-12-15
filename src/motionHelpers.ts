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
  }
}

/**
 * Biomechanical kick curve with peak instep velocity through impact (k = 0).
 * Starts anticipation smoothly at k = -0.155 so shot (-0.145s) and pass (-0.112s)
 * wind-ups engage without snapping back to standing idle first.
 */
export function evaluateKick(
  k: number,
  isKeeper: boolean,
  scale: number,
  kickSign: number,
  out: KickKinematics,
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
  if (drive <= 1e-4 && puntPrep <= 1e-4) {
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
    return
  }

  // Peak-velocity strike progression through k = 0 (non-zero slope at contact!).
  const strikeU = Math.tanh(k / 0.068)
  const backPhase = clamp(-strikeU)
  const fwdPhase = clamp(strikeU)
  const load = smooth((-k + 0.008) / 0.138)
  const release = smooth((k + 0.008) / 0.148)
  // Hip-to-chest whip progression: leads hips just before impact, peaks in follow-through.
  const follow = 0.5 + 0.5 * Math.tanh((k + 0.014) / 0.072)

  // Forward arc hits exact 0 offset at k = 0 with maximum foot velocity (~10 m/s).
  const swingFwd = scale * (k < 0 ? -0.76 * backPhase : 0.45 * fwdPhase)
  // Foot swings slightly outside on backswing, through -0.045*kickSign at impact, then across.
  const swingLat = scale * kickSign * (-0.045 + 0.165 * backPhase - 0.155 * fwdPhase)
  // Heel tucks high on load, sweeps down to 0.143m at k = 0, then lifts gracefully on follow-through.
  const backLift = backPhase * backPhase
  const followLift = Math.pow(fwdPhase, 1.35)
  const swingY = 0.143 + scale * (0.42 * backLift + 0.43 * followLift)

  // Ankle locks downward for clean instep contact at k = 0, folds on load, opens on follow-through.
  const swingPitch = -0.11 + 1.16 * backPhase - 0.24 * fwdPhase
  const swingYaw = kickSign * (0.39 - 0.34 * fwdPhase + 0.08 * backPhase)

  // Plant foot steps cleanly beside the ball and stays anchored through contact.
  const plantStep = smooth((k + 0.155) / 0.085)
  const plantFwd = scale * T.MathUtils.lerp(0.06, 0.245, plantStep)
  const plantLat = scale * -kickSign * T.MathUtils.lerp(0.145, 0.205, plantStep)

  // Athletic knee-absorption dip on plant, rebounding cleanly into follow-through.
  const pelvisDip = (0.072 * (1 - 0.52 * follow) + 0.018 * Math.sin(Math.PI * plantStep)) * drive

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

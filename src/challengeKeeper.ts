import * as T from 'three'
import { Vector3 as V } from 'three'
import { clamp, smooth } from './play'
import { sampleShot, type Shot } from './freekick'
import { diveStretch, diveThrown, gloveHeight, riseAt, riseSeconds } from './captured'
import { motionLibrary } from './motionLibrary'
import type { LivePose } from './athlete'

const X_LINE = 104.52
const X_CONTACT = 104.56
const MAX_BODY_Z = 3.12
const MAX_GLOVE_Z = 3.55
const BASE_HEADING = -Math.PI / 2

export type ChallengeKeeperContext = {
  ball?: V
  spot?: V
  setPiece?: boolean
  keeperX?: number
  gatherAge?: number
}

export type ChallengeKeeperState = {
  initialized: boolean
  lastClock: number
  lastT: number
  lastShot: Shot | null
  lastBase: number
  lastAt: V
  ambientClock: number
  lastWallMs: number
  smoothSpeed: number
}

export function createChallengeKeeperState(): ChallengeKeeperState {
  return {
    initialized: false,
    lastClock: 0,
    lastT: -1,
    lastShot: null,
    lastBase: 0,
    lastAt: new V(X_LINE, 0, 0),
    ambientClock: 0,
    lastWallMs: 0,
    smoothSpeed: 0,
  }
}

function wrapAngle(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

function headingToward(fromX: number, fromZ: number, toX: number, toZ: number, maxOffset: number) {
  const raw = Math.atan2(toX - fromX, toZ - fromZ)
  const delta = T.MathUtils.clamp(wrapAngle(raw - BASE_HEADING), -maxOffset, maxOffset)
  return BASE_HEADING + delta
}

/** The dives are captured, not coded. Then gloves, crouch and landing go by the shared numbers in captured.ts. */
const capturedDives = () => Boolean(motionLibrary()?.live.save_mid)

/** Pose height that puts the gloves of a dive this big at `y`. */
function poseHeight(y: number, dive: number) {
  const none = gloveHeight(0, dive)
  return T.MathUtils.clamp((y - none) / Math.max(0.1, gloveHeight(1, dive) - none), 0.16, 2.42)
}

// Mirrors liveMotion.ts goalkeeper arm/torso extension so gloves meet the contact Z cleanly.
function lateralGloveReach(diveMag: number, targetHeight: number, atY: number, scale: number) {
  if (capturedDives()) return diveStretch(poseHeight(targetHeight, diveMag)) * diveThrown(diveMag)
  const gkReach = diveMag * (1.25 - 0.25 * diveMag)
  const relH = T.MathUtils.clamp(targetHeight - atY, 0.1, 2.55)
  const gkLow = 1 - smooth((relH - 0.35) / 0.55)
  const gkHigh = smooth((relH - 1.25) / 0.85)
  const rollMag = (1.34 + 0.14 * gkLow - 0.48 * gkHigh) * gkReach
  const spineZ = 0.42 * scale * Math.sin(rollMag)
  const diveArmZ = spineZ + (0.76 - 0.27 * gkHigh) * scale
  const readyArmZ = (0.305 + 0.025 * gkLow) * scale
  const reachLead = 1 - (1 - gkReach) ** 1.48
  return T.MathUtils.lerp(readyArmZ, diveArmZ, reachLead)
}

function estimateBlockedGap(shot: Shot, base: number, plane: number) {
  const start = shot.frames[0]
  if (!start || start.v.x <= 2) return 0
  const flightT = T.MathUtils.clamp((plane - start.p.x) / start.v.x, 0.18, 1.1)
  const predictedZ = T.MathUtils.clamp(start.p.z + start.v.z * flightT, -3.4, 3.4)
  return predictedZ - base
}

type ShotPlan = {
  meet: number
  side: number
  targetGloveZ: number
  targetGloveY: number
  peakDive: number
  peakLift: number
  bodyContactZ: number
  stepEndZ: number
  slideDrift: number
  react: number
  diveStart: number
  recoilX: number
  wideMiss: boolean
}

function planShot(base: number, shot: Shot, scale: number): ShotPlan {
  const meet = shot.meet
  const meetPos = sampleShot(shot, meet).p
  const gap = meetPos.z - base
  const side = Math.sign(gap) || (base >= 0 ? -1 : 1)
  const saved = shot.result === 'Saved'
  const wideOrHigh = shot.result === 'Wide' || shot.result === 'Too high' || shot.result === 'Short'

  const wideMargin = Math.max(0, Math.abs(meetPos.z) - 3.62)
  const highMargin = Math.max(0, shot.height - 2.46)
  const offTarget = Math.max(wideMargin, highMargin * 1.15)
  // Watch clearly wild misses with a covering step instead of diving into the stands.
  const commit = wideOrHigh ? 1 - smooth((offTarget - 0.14) / 0.56) : 1
  const wideMiss = wideOrHigh && commit < 0.22

  const desiredZ = saved ? meetPos.z : base + shot.reach
  const clampedTargetZ = T.MathUtils.clamp(desiredZ, -MAX_GLOVE_Z, MAX_GLOVE_Z)
  const targetGloveZ = T.MathUtils.lerp(
    T.MathUtils.clamp(base + side * Math.min(0.65, Math.abs(gap) * 0.35), -MAX_BODY_Z, MAX_BODY_Z),
    clampedTargetZ,
    commit,
  )
  const targetGloveY = T.MathUtils.clamp(
    wideMiss ? T.MathUtils.clamp(shot.height, 0.72, 1.65) : shot.height,
    0.16,
    2.42,
  )

  const lateralDelta = targetGloveZ - base
  const lateralDist = Math.abs(lateralDelta)

  // Choose dive commitment across central blocks, low collapses, high tips, and full stretches.
  let peakDive = 0
  if (wideMiss) {
    peakDive = 0
  } else if (lateralDist < 0.55) {
    const lowNeed = 1 - smooth((targetGloveY - 0.34) / 0.42)
    const highNeed = smooth((targetGloveY - 1.62) / 0.52)
    const centralBase = 0.16 + 0.32 * (lateralDist / 0.55)
    peakDive = Math.max(centralBase, 0.48 * lowNeed, 0.34 * highNeed)
  } else {
    peakDive = T.MathUtils.lerp(0.52, 1.0, smooth((lateralDist - 0.52) / 1.08))
  }
  peakDive = T.MathUtils.clamp(peakDive * (0.35 + 0.65 * commit), 0, 1)

  const highEffort = smooth((targetGloveY - 1.32) / 1.02)
  const midEffort = smooth((targetGloveY - 0.85) / 0.55) * (1 - highEffort)
  const peakLift = wideMiss
    ? 0
    : highEffort * (0.18 + 0.13 * peakDive) +
      midEffort * 0.08 * smooth((peakDive - 0.55) / 0.45) +
      (1 - highEffort - midEffort) * 0.025 * smooth((peakDive - 0.72) / 0.28)

  const gloveReach = lateralGloveReach(peakDive, targetGloveY, peakLift, scale)
  const neededBodyShift = Math.max(0, lateralDist - gloveReach)
  // Even on close-body shots, take a small weight-transfer step into the line of the ball.
  const bodyShift =
    lateralDist < 0.55
      ? Math.max(neededBodyShift, lateralDist * 0.36)
      : Math.max(neededBodyShift, lateralDist - gloveReach * 0.96)
  const bodyContactZ = T.MathUtils.clamp(base + side * bodyShift, -MAX_BODY_Z, MAX_BODY_Z)

  // Scale reaction and pre-dive shuffle window to actual ball flight time.
  const react = Math.min(0.135, meet * 0.24)
  const diveDuration = T.MathUtils.clamp(0.28 + 0.21 * peakDive, 0.26, 0.49)
  const diveStart = Math.max(react, meet - diveDuration)
  const stepWindow = Math.max(0, diveStart - react)
  const stepShare =
    wideMiss
      ? 0.82
      : stepWindow > 0.03
        ? T.MathUtils.clamp(0.26 + stepWindow * 0.72, 0.25, 0.58)
        : 0
  const stepEndZ = T.MathUtils.lerp(base, bodyContactZ, stepShare)

  const slideDrift = wideMiss
    ? 0.08 * side
    : side * (0.12 + 0.24 * peakDive) * smooth((peakDive - 0.28) / 0.52)
  const recoilX = saved && peakDive < 0.45 ? 0.12 : saved ? 0.05 : 0

  return {
    meet,
    side,
    targetGloveZ,
    targetGloveY,
    peakDive,
    peakLift,
    bodyContactZ,
    stepEndZ,
    slideDrift,
    react,
    diveStart,
    recoilX,
    wideMiss,
  }
}

export function solveChallengeKeeper(
  state: ChallengeKeeperState,
  base: number,
  clock: number,
  t: number,
  shot: Shot | null,
  scale: number,
  context?: ChallengeKeeperContext,
): LivePose {
  const setPiece = Boolean(context?.setPiece)
  const ballPos =
    context?.ball ??
    (shot
      ? sampleShot(shot, Math.max(0, t)).p
      : context?.spot ?? new V(84, 0.11, T.MathUtils.clamp(base / 0.16, -12, 12)))

  // Build a replay-safe clock for liveMotion.ts so rewinds cleanly reset foot locks & velocities.
  let liveClock: number
  if (setPiece) {
    liveClock = shot ? t + 2.0 : clock
  } else if (clock > 0) {
    state.ambientClock = 0
    state.lastWallMs = 0
    liveClock = clock
  } else {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0
    if (state.lastWallMs > 0 && nowMs >= state.lastWallMs) {
      state.ambientClock += Math.min(0.05, (nowMs - state.lastWallMs) / 1000)
    }
    state.lastWallMs = nowMs
    liveClock = state.ambientClock
  }

  const reset =
    !state.initialized ||
    shot !== state.lastShot ||
    (shot !== null && t < state.lastT - 0.02) ||
    liveClock < state.lastClock - 1e-4 ||
    liveClock - state.lastClock > 0.28

  const dt = !reset ? Math.max(0, liveClock - state.lastClock) : 0

  // Compute open-play / pre-shot base position.
  const threat = setPiece ? 0 : smooth((ballPos.x - 84) / 15)
  const advancedX = setPiece ? undefined : context?.keeperX
  const gather = !shot && !setPiece ? context?.gatherAge ?? -1 : -1
  const readyX = advancedX ?? X_LINE - 0.34 * threat
  let x = readyX
  let y = 0
  let z = T.MathUtils.clamp(base, -MAX_BODY_Z, MAX_BODY_Z)
  let dive = 0
  let height = setPiece
    ? 0.95 + 0.045 * Math.sin(liveClock * 1.45)
    : T.MathUtils.lerp(1.03, 0.78, threat) + 0.03 * Math.sin(liveClock * 1.8)
  if (!shot && advancedX !== undefined) {
    const distance = Math.hypot(ballPos.x - x, ballPos.z - z)
    const low = (1 - smooth((distance - 0.65) / 2)) * (1 - smooth((ballPos.y - 0.24) / 0.62))
    height = T.MathUtils.lerp(height, Math.max(0.16, ballPos.y), low)
    if (gather >= 0) height = ballPos.y
  }
  let recovery = -1
  let due = 9
  let full = 0
  let defeat = 0
  let heading = headingToward(x, z, ballPos.x, ballPos.z, setPiece ? 0.34 : 0.42)
  let analyticalSpeed: number | undefined

  if (shot) {
    const strikeBall = shot.frames[0]?.p ?? ballPos
    const startX = advancedX ?? (setPiece ? X_LINE : X_LINE - 0.34 * smooth((strikeBall.x - 84) / 15))
    const contactX = advancedX ?? X_CONTACT
    const recoveryX = advancedX ?? X_LINE

    // Pre-strike run-up anticipation & athletic set-hop right as striker plants.
    const hopStart = setPiece ? -0.25 : -0.145
    const hopLen = setPiece ? 0.20 : 0.12
    const hopU = clamp((t - hopStart) / hopLen)
    const setHop = t < 0.02 ? (setPiece ? 0.042 : 0.022) * Math.sin(Math.PI * hopU) : 0
    const setLoad =
      t < 0.14
        ? smooth((t - (setPiece ? -0.36 : -0.145)) / (setPiece ? 0.28 : 0.11)) *
          (1 - smooth((t - 0.03) / 0.11))
        : 0

    if (t <= 0) {
      x = startX
      y = setHop
      z = T.MathUtils.clamp(base, -MAX_BODY_Z, MAX_BODY_Z)
      height = T.MathUtils.lerp(setPiece ? 0.94 : 0.84, 0.64, setLoad)
      heading = headingToward(x, z, strikeBall.x, strikeBall.z, 0.36)
      analyticalSpeed = 0
    } else if (!shot.meet) {
      // Blocked by wall or defender before reaching the goal plane: read initial line, then abort.
      const estGap = estimateBlockedGap(shot, base, contactX - 0.26)
      const estSide = Math.sign(estGap) || 1
      const readBuild = smooth((t - 0.08) / 0.24)
      const abort = smooth((t - (shot.event + 0.08)) / 0.26)
      const readAmount = readBuild * (1 - abort)
      const stepOffset = T.MathUtils.clamp(estGap * 0.22, -0.45, 0.45) * readAmount
      x = T.MathUtils.lerp(startX, recoveryX, smooth(t / 0.25))
      y = 0
      z = T.MathUtils.clamp(base + stepOffset, -MAX_BODY_Z, MAX_BODY_Z)
      dive = estSide * Math.min(0.16, Math.abs(estGap) * 0.08) * readAmount
      height = T.MathUtils.lerp(0.92, 0.72, Math.max(setLoad, readAmount * 0.7))
      heading = headingToward(x, z, ballPos.x, ballPos.z, 0.42)
    } else {
      const plan = planShot(base, shot, scale)
      const meet = plan.meet

      if (t <= meet) {
        // 1. Reaction -> 2. Lateral power-step shuffle -> 3. Explosive dive to save contact.
        const reactU = clamp(t / Math.max(0.04, plan.react))
        const stepU =
          plan.diveStart > plan.react + 1e-4
            ? clamp((t - plan.react) / (plan.diveStart - plan.react))
            : 1
        const diveU = clamp((t - plan.diveStart) / Math.max(0.12, meet - plan.diveStart))

        // Early weight-shift read, then crisp shuffle steps, then airborne push-off.
        const readZ = T.MathUtils.lerp(base, plan.stepEndZ, 0.08 * smooth(reactU))
        const shuffledZ = T.MathUtils.lerp(readZ, plan.stepEndZ, smooth(stepU))
        const flightEase = 0.35 * smooth(diveU) + 0.65 * (1 - (1 - diveU) ** 2.1)
        z = T.MathUtils.clamp(
          T.MathUtils.lerp(shuffledZ, plan.bodyContactZ, flightEase),
          -MAX_BODY_Z,
          MAX_BODY_Z,
        )

        // Approach the same interception plane used by the shot solver.
        const planeBlend = smooth(t / Math.max(0.16, meet * 0.75))
        const attackForward = -0.06 * smooth(diveU) * plan.peakDive
        x = T.MathUtils.lerp(startX, contactX + attackForward, planeBlend)

        // Explosive dive ramp after power step; slight pre-load tilt right at push-off.
        const preTilt = plan.wideMiss ? 0 : Math.min(0.12, plan.peakDive * 0.16) * smooth((stepU - 0.55) / 0.45)
        const diveCurve = 0.35 * smooth(diveU) + 0.65 * (1 - (1 - diveU) ** 2.4)
        dive = plan.side * T.MathUtils.lerp(preTilt, plan.peakDive, diveCurve)
        if (plan.peakDive > 0.2 && t > plan.react * 0.6) {
          // He knows where he is going, so he is seen to sink and step before he pushes off.
          due = meet - t
          full = plan.side * plan.peakDive
        }

        // Airborne arc peaks right at contact (diveU = 1), never negative.
        const takeoffArc = plan.peakLift * Math.sin(Math.PI * Math.pow(diveU, 0.82) * 0.52)
        y = Math.max(setHop * (1 - smooth(t / 0.06)), takeoffArc)

        // Target glove height transitions from loaded crouch to exact ball contact height.
        const loadHeight = T.MathUtils.lerp(0.86, 0.64, setLoad)
        const heightTrack = smooth((t - plan.react * 0.5) / Math.max(0.14, meet - plan.react * 0.5))
        const poseY = capturedDives() ? poseHeight(plan.targetGloveY, plan.peakDive) : plan.targetGloveY
        height = T.MathUtils.lerp(loadHeight, poseY, heightTrack)

        // Square chest slightly toward the line during full dives so arms extend cleanly along Z.
        const ballHeading = headingToward(x, z, ballPos.x, ballPos.z, 0.38)
        const diveHeading = BASE_HEADING + plan.side * 0.10 * plan.peakDive
        heading = T.MathUtils.lerp(ballHeading, diveHeading, smooth(diveU) * smooth(plan.peakDive / 0.45))

        if (plan.diveStart > plan.react + 0.04 && t >= plan.react && t < plan.diveStart) {
          const avgStepSpeed =
            Math.abs(plan.stepEndZ - base) / Math.max(0.12, plan.diveStart - plan.react)
          analyticalSpeed = avgStepSpeed * (0.45 + 0.85 * Math.sin(Math.PI * stepU))
        }
      } else {
        // Post-contact follow-through, touchdown, grounded push-up recovery, and goal reaction.
        const after = t - meet
        const slideProgress = 1 - Math.exp(-after / 0.16)
        z = T.MathUtils.clamp(plan.bodyContactZ + plan.slideDrift * slideProgress, -MAX_BODY_Z, MAX_BODY_Z)

        // Subtle parry recoil on close/saved shots, settling cleanly back onto the line.
        const recoil = plan.recoilX * Math.sin(Math.PI * clamp(after / 0.24)) * (1 - smooth((after - 0.24) / 0.22))
        x = T.MathUtils.lerp(contactX - 0.06 * plan.peakDive, recoveryX, smooth(after / 0.42)) + recoil

        // Ballistic touchdown back to turf (y = 0).
        const landDuration = 0.17 + 0.14 * Math.sqrt(Math.max(0, plan.peakLift) / 0.25)
        const landU = clamp(after / landDuration)
        y = Math.max(0, plan.peakLift * (1 - landU * landU))

        const reached = capturedDives() ? poseHeight(plan.targetGloveY, plan.peakDive) : plan.targetGloveY
        if (plan.peakDive >= 0.36) {
          // Comes down, lies there for a moment and gets up through a knee, on the same clock as in a match.
          const recStart = 0.02
          const recDuration = riseSeconds(plan.peakDive)
          const recRaw = (after - recStart) / recDuration
          if (recRaw < 0) {
            recovery = -1
            dive = plan.side * plan.peakDive
            height = reached
          } else if (recRaw < 1) {
            recovery = recRaw
            const land = smooth((recovery * recDuration) / 0.36) * smooth((plan.peakDive - 0.3) / 0.48)
            const rise = riseAt(plan.peakDive, recovery)
            height = T.MathUtils.lerp(T.MathUtils.lerp(reached, 0.29, land), 0.96, rise)
            dive = plan.side * plan.peakDive * (1 - rise)
          } else {
            recovery = -1
            dive = 0
            height = 0.96
          }
        } else {
          // Standing / compact save or wide-miss step: crisp return to ready posture.
          const settle = smooth((after - 0.07) / 0.38)
          dive = plan.side * plan.peakDive * (1 - settle)
          height = T.MathUtils.lerp(reached, 0.96, settle)
          recovery = -1
        }

        // Conceded goal defeat reaction once back upright.
        if (shot.scored) {
          const upright = 1 - smooth(Math.abs(dive) / 0.25)
          defeat = smooth((t - shot.event - 0.78) / 0.72) * upright
          height = T.MathUtils.lerp(height, 0.58, defeat)
        }

        const ballHeading = headingToward(x, z, ballPos.x, ballPos.z, 0.42)
        const diveHeading = BASE_HEADING + plan.side * 0.10 * Math.abs(dive)
        heading = T.MathUtils.lerp(ballHeading, diveHeading, smooth(Math.abs(dive) / 0.45))
      }
    }
  }

  // Track horizontal displacement speed smoothly for liveMotion shuffle & footwork blending.
  const at = new V(x, Math.max(0, y), z)
  let speed = 0
  if (reset) {
    state.smoothSpeed = analyticalSpeed ?? 0
    speed = state.smoothSpeed
  } else if (dt > 1e-4) {
    const instSpeed = Math.hypot(at.x - state.lastAt.x, at.z - state.lastAt.z) / dt
    const targetSpeed = analyticalSpeed !== undefined ? Math.max(analyticalSpeed, instSpeed * 0.6) : instSpeed
    const alpha = 1 - Math.exp(-dt / 0.06)
    state.smoothSpeed += (T.MathUtils.clamp(targetSpeed, 0, 7.5) - state.smoothSpeed) * alpha
    speed = state.smoothSpeed
  } else {
    speed = state.smoothSpeed
  }

  // Suppress locomotion stride once committed to a dive; allow crisp shuffle steps when moving upright.
  const diveMag = Math.abs(dive)
  const effectivePace = diveMag > 0.2 ? 0 : speed
  const idle = diveMag > 0.2 ? 1 : 1 - smooth((effectivePace - 0.12) / 1.45)

  state.initialized = true
  state.lastClock = liveClock
  state.lastT = t
  state.lastShot = shot
  state.lastBase = base
  state.lastAt.copy(at)

  return {
    at,
    heading,
    clock: liveClock,
    idle,
    pace: effectivePace,
    watch: ballPos.clone(),
    holding: gather >= 0,
    saveContact: gather >= 0 && gather < 0.065,
    defeat,
    goalkeeping: {
      dive: T.MathUtils.clamp(dive, -1, 1),
      height: T.MathUtils.clamp(height, 0.16, 2.55),
      recovery,
      due,
      full,
    },
  }
}

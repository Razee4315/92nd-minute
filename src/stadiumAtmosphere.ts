import * as T from 'three'
import { teams } from './clubs'
import { clamp, smooth } from './play'

export type ScoringClubInput = 0 | 1 | 'home' | 'away'

export type MoodNetHit = {
  age: number
  y: number
  z: number
  depth: number
  /** Physical goal end hit: +1 for right goal (x = 105), -1 for left goal (x = 0). */
  end?: 1 | -1
  /** Scoring club: 0 / 'home' uses homePrimary/Secondary, 1 / 'away' uses awayPrimary/Secondary. */
  scoringTeam?: ScoringClubInput
}

const TAU = Math.PI * 2

function clubLinearColor(hex: string, lift = 0): T.Color {
  const c = new T.Color(hex)
  if (lift > 0) {
    const hsl = { h: 0, s: 0, l: 0 }
    c.getHSL(hsl)
    c.setHSL(hsl.h, Math.min(1, hsl.s * 1.08), Math.max(lift, Math.min(0.84, hsl.l)))
  }
  return c
}

// Shared uniform container read directly by stadium, detail, grass and arena shaders.
// All fields are mutated in-place to keep per-frame allocations at zero.
export const stadiumUniforms = {
  time: { value: 0 },
  motion: { value: 1 },
  roar: { value: 0 },
  tension: { value: 0 },
  surge: { value: 0 },
  focusAngle: { value: 0 },
  goalWave: { value: 0 },
  celebrationEnd: { value: 1 },
  scoringClubSide: { value: 1 },
  clubs: { value: new T.Vector2(0, 1) },
  available: { value: new T.Vector2(31, 31) },
  netHitEnd: { value: 1 },
  lateDrama: { value: 0 },
  walkoutFlare: { value: 0 },
  walkoutScarf: { value: 0 },
  flashBurst: { value: 0 },
  ledScroll: { value: 0 },
  ledGoal: { value: 0 },
  windDir: { value: new T.Vector2(0.86, 0.51) },
  /** Where the crowd is looking: the ball, a moment late. */
  ballSpot: { value: new T.Vector2(52.5, 0) },
  windStrength: { value: 0.72 },
  aerialFade: { value: 1 },
  homePrimary: { value: clubLinearColor(teams[0].primary, 0.24) },
  homeSecondary: { value: clubLinearColor(teams[0].secondary, 0.28) },
  awayPrimary: { value: clubLinearColor(teams[1].primary, 0.24) },
  awaySecondary: { value: clubLinearColor(teams[1].secondary, 0.28) },
  scoringPrimary: { value: clubLinearColor(teams[0].primary, 0.24) },
  scoringSecondary: { value: clubLinearColor(teams[0].secondary, 0.28) },
  netHit: { value: new T.Vector4(-1, 1.1, 0, 0) },
}

export const stadiumMood = {
  homeClub: 0,
  awayClub: 1,
  clubVersion: 0,
  ballX: 52.5,
  ballY: 0.11,
  ballZ: 0,
  ballVx: 0,
  ballVz: 0,
  ballSpeed: 0,
  ballHeld: false,
  hasBall: false,
  lastBallTime: -1,
  freeKickMode: false,
  freeKickAiming: false,
  freeKickInFlight: false,
  freeKickScored: false,
  freeKickReplay: false,
  freeKickTargetZ: 0,
  cardActive: false,
  cardPulse: 0,
  cardAngle: -Math.PI / 2,
  gaspPulse: 0,
  gaspHold: 0,
  gaspAngle: 0,
  tension: 0.14,
  surge: 0,
  roar: 0,
  goalWave: 0,
  flashBurst: 0,
  ledScroll: 0,
  ledGoal: 0,
  focusAngle: 0,
  celebrationEnd: 1,
  scoringClubSide: 1,
  scoringClubExplicit: false,
  netHitEnd: 1,
  lateDramaTarget: 0,
  lateDrama: 0,
  walkoutActive: false,
  walkoutFlareTarget: 0,
  walkoutScarfTarget: 0,
  walkoutAnticipation: 0,
  walkoutFlare: 0,
  walkoutScarf: 0,
  lastClock: -1,
}

function syncScoringClubColors() {
  const u = stadiumUniforms
  const homeScored = stadiumMood.scoringClubSide > 0
  u.scoringClubSide.value = homeScored ? 1 : -1
  u.scoringPrimary.value.copy(homeScored ? u.homePrimary.value : u.awayPrimary.value)
  u.scoringSecondary.value.copy(homeScored ? u.homeSecondary.value : u.awaySecondary.value)
}

function resolveScoringSide(team: ScoringClubInput): 1 | -1 {
  return team === 0 || team === 'home' ? 1 : -1
}

export function setStadiumClubs(ours: number, theirs: number) {
  const home = teams[((ours % teams.length) + teams.length) % teams.length]
  const away = teams[((theirs % teams.length) + teams.length) % teams.length]
  stadiumMood.homeClub = ours
  stadiumMood.awayClub = theirs
  stadiumMood.clubVersion++
  stadiumUniforms.clubs.value.set(teams.indexOf(home), teams.indexOf(away))
  stadiumUniforms.available.value.set(31, 31)
  stadiumUniforms.homePrimary.value.copy(clubLinearColor(home.primary, 0.26))
  stadiumUniforms.homeSecondary.value.copy(clubLinearColor(home.secondary, 0.3))
  stadiumUniforms.awayPrimary.value.copy(clubLinearColor(away.primary, 0.26))
  stadiumUniforms.awaySecondary.value.copy(clubLinearColor(away.secondary, 0.3))
  syncScoringClubColors()
}

export function setScoringClub(team: ScoringClubInput | null) {
  if (team === null) {
    stadiumMood.scoringClubExplicit = false
    return
  }
  stadiumMood.scoringClubSide = resolveScoringSide(team)
  stadiumMood.scoringClubExplicit = true
  syncScoringClubColors()
}

export function setLateDrama(drama: number) {
  stadiumMood.lateDramaTarget = clamp(drama)
}

export function setWalkoutAtmosphere(
  tunnelFlare: number,
  anthemScarf: number,
  anticipation = 0,
) {
  const m = stadiumMood
  m.walkoutActive = true
  m.walkoutFlareTarget = clamp(tunnelFlare)
  m.walkoutScarfTarget = clamp(anthemScarf)
  m.walkoutAnticipation = clamp(anticipation)
}

export function notifyCardEvent(color: 'yellow' | 'red' | null) {
  const active = color !== null
  if (active && !stadiumMood.cardActive) {
    stadiumMood.cardPulse = Math.max(stadiumMood.cardPulse, color === 'red' ? 1.0 : 0.62)
    stadiumMood.flashBurst = Math.max(stadiumMood.flashBurst, color === 'red' ? 0.9 : 0.55)
    stadiumMood.cardAngle = Math.atan2(stadiumMood.ballZ, stadiumMood.ballX - 52.5)
  }
  stadiumMood.cardActive = active
}

/** The stand behind a goal rises and stays up: a post, a great save, a shot just wide. 0 to 1. */
export function gasp(strength: number, x: number) {
  const m = stadiumMood
  if (strength < m.gaspPulse * 0.8) return
  m.gaspPulse = clamp(strength)
  m.gaspHold = 0.9
  m.gaspAngle = x > 52.5 ? 0 : Math.PI
  m.flashBurst = Math.max(m.flashBurst, 0.5 * strength)
}
export function calmStands() {
  stadiumMood.gaspPulse = stadiumMood.gaspHold = 0
}

export function updateBallTelemetry(p: T.Vector3, t: number, held = false) {
  const m = stadiumMood
  const dt = m.lastBallTime >= 0 ? t - m.lastBallTime : 0
  if (m.hasBall && dt > 0.0005 && dt < 0.35) {
    const vx = (p.x - m.ballX) / dt
    const vz = (p.z - m.ballZ) / dt
    const speed = Math.hypot(vx, vz)
    if (speed < 55) {
      m.ballVx = m.ballVx * 0.55 + vx * 0.45
      m.ballVz = m.ballVz * 0.55 + vz * 0.45
      m.ballSpeed = Math.hypot(m.ballVx, m.ballVz)
    }
  } else if (!m.hasBall || dt < -0.05 || dt >= 0.35) {
    m.ballVx = 0
    m.ballVz = 0
    m.ballSpeed = 0
  }
  m.ballX = p.x
  m.ballY = p.y
  m.ballZ = p.z
  m.ballHeld = held
  m.hasBall = true
  m.lastBallTime = t
}

export function updateFreeKickMood(
  aiming: boolean,
  inFlight: boolean,
  scored: boolean,
  replay: boolean,
  targetZ: number,
) {
  const m = stadiumMood
  m.freeKickMode = true
  m.freeKickAiming = aiming
  m.freeKickInFlight = inFlight
  m.freeKickScored = scored
  m.freeKickReplay = replay
  m.freeKickTargetZ = targetZ
}

function wrapAngleLerp(current: number, target: number, alpha: number): number {
  let delta = (target - current) % TAU
  if (delta > Math.PI) delta -= TAU
  if (delta < -Math.PI) delta += TAU
  return current + delta * alpha
}

export function stepAtmosphere(
  t: number,
  hit: MoodNetHit | undefined,
  filmMode: boolean,
  reducedMotion: boolean,
  cameraPos: T.Vector3,
  lateDrama?: number,
) {
  const u = stadiumUniforms
  const m = stadiumMood
  const motion = reducedMotion ? 0 : 1
  u.time.value = t
  u.motion.value = motion
  if (lateDrama !== undefined) m.lateDramaTarget = clamp(lateDrama)

  if (filmMode) {
    const roar = hit ? clamp(hit.age * 3) : clamp((t - 0.76) * 3)
    u.roar.value = roar
    u.tension.value = 0
    u.surge.value = 0
    u.goalWave.value = 10
    u.celebrationEnd.value = 1
    u.scoringClubSide.value = 1
    u.netHitEnd.value = 1
    u.lateDrama.value = 0
    u.walkoutFlare.value = 0
    u.walkoutScarf.value = 0
    u.focusAngle.value = 0
    u.flashBurst.value = roar
    u.ledScroll.value = 0
    u.ledGoal.value = 0
    u.windStrength.value = 0
    u.aerialFade.value = 0
    u.netHit.value.set(-1, 1.1, 0, 0)
    m.walkoutActive = false
    return roar
  }

  let dt = m.lastClock >= 0 ? t - m.lastClock : 1 / 60
  if (dt < 0 || dt > 0.25) dt = 1 / 60
  m.lastClock = t

  // Subtle coherent stadium night breeze (drives corner flags, supporter flags, net and grass).
  const gust = 0.68 + 0.32 * (0.5 + 0.5 * Math.sin(t * 0.37) * Math.cos(t * 0.19 + 0.8))
  const windAngle = 0.54 + 0.18 * Math.sin(t * 0.13)
  u.windDir.value.set(Math.cos(windAngle), Math.sin(windAngle))
  u.windStrength.value = motion * gust

  // Smooth fade for pitch-level behind-goal floodlight glare as camera rises into aerial views.
  u.aerialFade.value = 1 - smooth((cameraPos.y - 6.0) / 8.5)

  // Determine goal eruption state from net hit.
  const goalActive = !!hit && hit.age >= 0
  let targetRoar = 0
  let goalWave = 0
  let targetLedGoal = 0
  if (goalActive && hit) {
    const age = hit.age
    const attack = clamp(age * 4.8)
    const decay = age > 2.2 ? clamp(1 - (age - 2.2) / 1.8) : 1
    targetRoar = attack * decay
    goalWave = age * 2.55
    targetLedGoal = attack * (age > 2.4 ? clamp(1 - (age - 2.4) / 1.4) : 1)
    // Resolve physical goal end (+1 right goal x=105, -1 left goal x=0).
    const hitEnd =
      hit.end !== undefined
        ? hit.end >= 0
          ? 1
          : -1
        : m.hasBall
          ? m.ballX >= 52.5
            ? 1
            : -1
          : 1
    m.netHitEnd = hitEnd
    m.celebrationEnd = hitEnd
    if (hit.scoringTeam !== undefined) {
      m.scoringClubSide = resolveScoringSide(hit.scoringTeam)
      m.scoringClubExplicit = true
    } else if (!m.scoringClubExplicit) {
      m.scoringClubSide = hitEnd
    }
    u.netHit.value.set(age, hit.y, hit.z, hit.depth)
  } else {
    u.netHit.value.set(-1, 1.1, 0, 0)
  }

  // Smooth late-match drama & walkout envelopes.
  const dramaTarget = m.walkoutActive || m.freeKickMode ? 0 : m.lateDramaTarget
  m.lateDrama += (dramaTarget - m.lateDrama) * (1 - Math.exp(-dt * 2.4))
  if (m.lateDrama < 0.001) m.lateDrama = 0

  const flareTarget = m.walkoutActive ? m.walkoutFlareTarget : 0
  const scarfTarget = m.walkoutActive ? m.walkoutScarfTarget : 0
  m.walkoutFlare += (flareTarget - m.walkoutFlare) * (1 - Math.exp(-dt * 5.2))
  m.walkoutScarf += (scarfTarget - m.walkoutScarf) * (1 - Math.exp(-dt * 3.4))
  if (m.walkoutFlare < 0.001) m.walkoutFlare = 0
  if (m.walkoutScarf < 0.001) m.walkoutScarf = 0

  // Compute match tension & shot surge from live ball, walkout or free-kick context.
  let targetTension = 0.14
  let targetSurge = 0
  let targetAngle = m.celebrationEnd > 0 ? 0 : Math.PI
  let targetFlash = 0.12

  if (m.walkoutActive) {
    targetTension = 0.28 + 0.34 * m.walkoutAnticipation + 0.16 * m.walkoutScarf
    targetSurge = 0.18 * m.walkoutFlare
    targetFlash = 0.26 + 0.42 * m.walkoutFlare + 0.24 * m.walkoutAnticipation
    targetAngle = Math.atan2(-cameraPos.z, 52.5 - cameraPos.x)
  } else if (m.freeKickMode) {
    targetAngle = 0
    if (m.freeKickAiming) {
      targetTension = 0.62
      targetFlash = 0.34
    } else if (m.freeKickInFlight) {
      targetTension = 0.84
      targetSurge = m.freeKickScored ? 0.92 : 0.72
      targetFlash = 0.58
    }
    if (m.freeKickReplay) {
      targetTension *= 0.6
      targetSurge *= 0.55
    }
  } else if (m.hasBall) {
    const distRight = Math.max(0, 105 - m.ballX)
    const distLeft = Math.max(0, m.ballX)
    const nearerDist = Math.min(distRight, distLeft)
    const attackingRight = distRight <= distLeft
    const centralFactor = 1 - smooth((Math.abs(m.ballZ) - 10) / 24)
    const finalThird = 1 - smooth((nearerDist - 6) / 28)
    const boxDanger = (1 - smooth((nearerDist - 2) / 17)) * (0.45 + 0.55 * centralFactor)

    const atCenterSpot = Math.hypot(m.ballX - 52.5, m.ballZ) < 0.7 && m.ballSpeed < 0.5
    const keeperCalm = m.ballHeld && nearerDist < 17

    if (atCenterSpot && cameraPos.y > 4) {
      // Pre-match aerial/lineup anticipation.
      targetTension = 0.34
      targetFlash = 0.46
      targetAngle = Math.atan2(-cameraPos.z, 52.5 - cameraPos.x)
    } else if (keeperCalm) {
      targetTension = 0.14
      targetFlash = 0.12
      targetAngle = attackingRight ? 0 : Math.PI
    } else {
      targetTension = 0.14 + 0.42 * finalThird + 0.34 * boxDanger
      const towardsGoal = attackingRight ? m.ballVx : -m.ballVx
      const fastShot = smooth((towardsGoal - 12) / 14) * finalThird
      const highCross = smooth((m.ballY - 1.8) / 2.6) * boxDanger * 0.55
      targetSurge = clamp(fastShot * 0.92 + highCross)
      targetFlash = 0.12 + 0.24 * boxDanger + 0.38 * targetSurge
      targetAngle = Math.atan2(m.ballZ * 0.7, m.ballX - 52.5)
    }

    if (m.lateDrama > 0.001) {
      targetTension = clamp(targetTension + 0.22 * m.lateDrama)
      targetFlash = clamp(targetFlash + 0.24 * m.lateDrama)
    }
  }

  if (goalActive) {
    targetAngle = m.celebrationEnd > 0 ? 0 : Math.PI
    targetTension = Math.max(targetTension, 0.95)
    targetSurge = Math.max(targetSurge, 0.85 * targetRoar)
    targetFlash = Math.max(targetFlash, 0.95 * targetRoar)
  } else if (m.cardPulse > 0.05) {
    targetAngle = m.cardAngle
    targetTension = Math.max(targetTension, 0.42 * m.cardPulse)
    targetSurge = Math.max(targetSurge, 0.52 * m.cardPulse)
    targetFlash = Math.max(targetFlash, 0.65 * m.cardPulse)
  } else if (m.gaspPulse > 0.02) {
    // The ball is dead already, but nobody sits down the moment a chance is gone.
    if (m.gaspPulse > 0.3) targetAngle = m.gaspAngle
    targetTension = Math.max(targetTension, 0.5 * m.gaspPulse)
    targetSurge = Math.max(targetSurge, 0.95 * m.gaspPulse)
  }
  if (m.gaspHold > 0) m.gaspHold -= dt
  else if (m.gaspPulse) m.gaspPulse = m.gaspPulse < 0.02 ? 0 : m.gaspPulse * Math.exp(-dt * 1.5)

  // Smooth exponential envelopes (fast attack, natural football decay).
  const roarRate = targetRoar > m.roar ? 11.0 : 2.1
  m.roar += (targetRoar - m.roar) * (1 - Math.exp(-dt * roarRate))
  if (goalActive) {
    m.goalWave = goalWave
  } else if (m.roar > 0.01) {
    m.goalWave += dt * 2.2
  } else {
    m.goalWave = 0
  }

  const tensRate = targetTension > m.tension ? 3.2 : 1.4
  m.tension += (targetTension - m.tension) * (1 - Math.exp(-dt * tensRate))

  const surgeRate = targetSurge > m.surge ? 9.5 : 2.6
  m.surge += (targetSurge - m.surge) * (1 - Math.exp(-dt * surgeRate))

  const flashRate = targetFlash > m.flashBurst ? 8.0 : 1.9
  m.flashBurst += (targetFlash - m.flashBurst) * (1 - Math.exp(-dt * flashRate))

  const ledGoalRate = targetLedGoal > m.ledGoal ? 10.0 : 2.4
  m.ledGoal += (targetLedGoal - m.ledGoal) * (1 - Math.exp(-dt * ledGoalRate))

  m.cardPulse *= Math.exp(-dt * 1.4)
  if (m.cardPulse < 0.002) m.cardPulse = 0

  m.focusAngle = wrapAngleLerp(m.focusAngle, targetAngle, 1 - Math.exp(-dt * 4.5))
  m.ledScroll =
    (m.ledScroll + dt * motion * (0.045 + 0.028 * m.lateDrama + 0.095 * m.ledGoal)) % 1000

  const chase = 1 - Math.exp(-dt * 2.1)
  u.ballSpot.value.x += (m.ballX - u.ballSpot.value.x) * chase
  u.ballSpot.value.y += (m.ballZ - u.ballSpot.value.y) * chase

  // Sync uniforms in-place.
  u.roar.value = m.roar
  u.tension.value = m.tension
  u.surge.value = m.surge
  u.focusAngle.value = m.focusAngle
  u.goalWave.value = m.goalWave
  u.celebrationEnd.value = m.celebrationEnd
  u.netHitEnd.value = m.netHitEnd
  u.lateDrama.value = m.lateDrama
  u.walkoutFlare.value = m.walkoutFlare
  u.walkoutScarf.value = m.walkoutScarf
  u.flashBurst.value = m.flashBurst
  u.ledScroll.value = m.ledScroll
  u.ledGoal.value = m.ledGoal
  syncScoringClubColors()

  // Reset per-frame modal flags so callers must actively assert them.
  m.freeKickMode = false
  m.walkoutActive = false

  return m.roar
}

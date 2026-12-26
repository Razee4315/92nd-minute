import { MathUtils, Vector3 as V } from 'three'
import { smooth } from './play'
import { lateralPerp } from './matchPhysics'
import type {
  AIAction,
  AIDecision,
  AIPlayer,
  ContextHelpers,
  DifficultyProfile,
  TacticalContext,
  TacticalMentality,
} from './matchAI'

const cap = MathUtils.clamp
const v = (x: number, z: number) => new V(x, 0, z)
const gap = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)

const _flPerp = new V()
const _flToBall = new V()
const _flTowardBall = new V()
const _flToHolder = new V()
const _flTowardHolder = new V()
const _flSlideDir = new V()
const _flTackleResult = { challenge: false, slide: false, dir: new V() }

/**
 * Deterministic uniform pseudo-random number in [0, 1).
 * Pure and stateless so 90-minute runs remain reproducible for any seed.
 */
function hash01(a: number, b: number, c = 0, d = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + d * 19.19) * 43758.5453123
  return s - Math.floor(s)
}

/**
 * Deterministic approximate normal variable (mean 0, std ~1, clamped to [-2.6, 2.6])
 * built from 4 independent uniform hashes (Irwin-Hall).
 */
function bellNoise(seedA: number, seedB: number, seedC: number, salt: number): number {
  const sum =
    hash01(seedA, seedB, seedC, salt + 1.1) +
    hash01(seedA, seedB, seedC, salt + 2.3) +
    hash01(seedA, seedB, seedC, salt + 3.7) +
    hash01(seedA, seedB, seedC, salt + 5.9)
  return cap((sum - 2) * 1.732, -2.6, 2.6)
}

type TeamStyle = {
  /** Patient buildup bias (0 = brisker, 1 = very patient circulation). */
  patience: number
  /** Defensive block height offset in meters (-5 deeper, +5 higher). */
  blockHeight: number
  /** Pressing intensity during settled buildup (0..1). */
  pressWave: number
  /** Willingness to work flanks vs central pockets (0..1). */
  widthPref: number
  /** Willingness to try shots from 17-25m when lanes open (0..1). */
  rangeBoldness: number
  /** Direct vertical progression willingness (0..1). */
  verticality: number
}

const _teamStyleCache: [
  { bucket: number; variation: number; style: TeamStyle },
  { bucket: number; variation: number; style: TeamStyle },
] = [
  {
    bucket: -1,
    variation: NaN,
    style: {
      patience: 0,
      blockHeight: 0,
      pressWave: 0,
      widthPref: 0,
      rangeBoldness: 0,
      verticality: 0,
    },
  },
  {
    bucket: -1,
    variation: NaN,
    style: {
      patience: 0,
      blockHeight: 0,
      pressWave: 0,
      widthPref: 0,
      rangeBoldness: 0,
      verticality: 0,
    },
  },
]

/**
 * Score-agnostic, seed- and clock-derived tactical identity + natural match tempo waves.
 * Gives different seeds and teams distinct football rhythms (patient vs counter, mid-block
 * vs high-press spells) without any score forcing or score caps.
 */
function teamStyle(team: number, variation: number, clock: number): TeamStyle {
  const idx = team ? 1 : 0
  const bucket = Math.floor(clock * 2)
  const entry = _teamStyleCache[idx]
  if (entry.bucket === bucket && entry.variation === variation) {
    return entry.style
  }
  entry.bucket = bucket
  entry.variation = variation
  const tClock = bucket * 0.5
  const baseA = hash01(variation + 1.37, team * 17.3 + 3.1, 11.7)
  const baseB = hash01(variation + 4.91, team * 23.9 + 7.4, 29.3)
  const baseC = hash01(variation + 8.23, team * 31.1 + 13.7, 47.1)
  const baseD = hash01(variation + 11.9, team * 19.7 + 5.2, 61.3)
  // Slow 9-15 minute momentum/tactical spells across the 90 minutes.
  const wave1 = Math.sin(tClock * 0.0072 + variation * 1.7 + team * 2.1)
  const wave2 = Math.cos(tClock * 0.0046 + variation * 0.9 - team * 1.6)
  // Natural late-match fatigue slightly opens spaces and lowers pressing tightness after 68'.
  const lateFatigue = smooth((tClock - 4050) / 1350)
  const s = entry.style
  s.patience = cap(0.45 + baseA * 0.35 - wave1 * 0.14, 0.2, 0.88)
  s.blockHeight = (baseB - 0.5) * 7.5 + wave2 * 3.2 - lateFatigue * 2.0
  s.pressWave = cap(0.46 + baseC * 0.34 + wave1 * 0.22 - lateFatigue * 0.15, 0.18, 0.88)
  s.widthPref = cap(0.35 + hash01(variation + 2.1, team * 9.7, 5.3) * 0.45, 0.25, 0.85)
  s.rangeBoldness = cap(
    0.36 + hash01(variation + 6.4, team * 13.1, 19.7) * 0.46 + wave2 * 0.12,
    0.2,
    0.88,
  )
  s.verticality = cap(0.38 + baseD * 0.38 + wave1 * 0.15 + lateFatigue * 0.08, 0.2, 0.88)
  return s
}

type PressureMetrics = {
  nearest: number
  closeCount: number
  frontBlocked: boolean
  defendersBehind: number
}

function measurePressure(
  p: AIPlayer,
  d: number,
  players: AIPlayer[],
): PressureMetrics {
  let nearest = Infinity
  let closeCount = 0
  let frontBlocked = false
  let defendersBehind = 0
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const dx = opp.pos.x - p.pos.x
    const dz = opp.pos.z - p.pos.z
    const dist = Math.hypot(dx, dz)
    if (dist < nearest) nearest = dist
    if (dist < 4.2) closeCount++
    const ahead = dx * d
    if (ahead > -1.5) defendersBehind++
    if (ahead > 0.25 && ahead < 5.5 && Math.abs(dz) < 2.25) frontBlocked = true
  }
  return { nearest, closeCount, frontBlocked, defendersBehind }
}

function laneMetrics(
  from: V,
  to: V,
  team: number,
  players: AIPlayer[],
): { laneBlock: number; receiverPressure: number } {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const dist = Math.hypot(dx, dz)
  if (dist < 0.25) return { laneBlock: 0, receiverPressure: 0 }
  const perp = lateralPerp(dx, dz, _flPerp)
  let laneBlock = 0
  let receiverPressure = 0
  for (const opp of players) {
    if (opp.sentOff || opp.team === team) continue
    const ox = opp.pos.x - from.x
    const oz = opp.pos.z - from.z
    const along = (ox * dx + oz * dz) / dist
    if (along > 0.65 && along < dist - 0.35) {
      const absCross = Math.abs(ox * perp.x + oz * perp.z)
      const corridor = 1.68 + 0.03 * along
      if (absCross < corridor) {
        const w = (corridor - absCross) / corridor
        laneBlock += 6.0 + 7.2 * w
      }
    }
    const rDist = gap(opp.pos, to)
    if (rDist < 4.3) receiverPressure += (4.3 - rDist) * 1.85
  }
  return { laneBlock, receiverPressure }
}

function isShotLaneBlocked(
  p: AIPlayer,
  goalDir: V,
  distToGoal: number,
  players: AIPlayer[],
  corridorHalfWidth = 1.2,
): boolean {
  for (const q of players) {
    if (q.sentOff || q.team === p.team || !q.role) continue
    const x = q.pos.x - p.pos.x
    const z = q.pos.z - p.pos.z
    const depth = x * goalDir.x + z * goalDir.z
    if (depth > 0 && depth < distToGoal && Math.abs(x * goalDir.z - z * goalDir.x) < corridorHalfWidth) {
      return true
    }
  }
  return false
}

function countBoxDefenders(
  p: AIPlayer,
  d: number,
  players: AIPlayer[],
): number {
  let count = 0
  for (const q of players) {
    if (q.sentOff || q.team === p.team || !q.role) continue
    const qGoalDist = d > 0 ? 105 - q.pos.x : q.pos.x
    if (qGoalDist < 19 && Math.abs(q.pos.z) < 16) count++
  }
  return count
}

function selectFullLengthReceiver(
  p: AIPlayer,
  passDir: V,
  action: AIAction,
  players: AIPlayer[],
  helpers: ContextHelpers,
  prevPasser: number,
  timeSincePass: number,
  recycleMode: boolean,
  patientMode: boolean,
): number {
  const d = helpers.dir(p.team)
  const distToGoal = helpers.distance(p.team, p.pos.x)
  let best = -Infinity
  let bestId = -1

  for (const r of players) {
    if (r.sentOff || r.team !== p.team || r === p || r.stun > 0) continue
    const dx = r.pos.x - p.pos.x
    const dz = r.pos.z - p.pos.z
    const dist = Math.hypot(dx, dz)
    if (dist < 3.2) continue

    const align = (dx * passDir.x + dz * passDir.z) / dist
    const forward = dx * d
    const { laneBlock, receiverPressure } = laneMetrics(p.pos, r.pos, p.team, players)
    const offsidePenalty = !helpers.exempt && helpers.isOffside(r, p.pos) ? 70 : 0
    const wallRun = (r.passRun ?? 0) > 0
    const pingPongPenalty = r.i === prevPasser && timeSincePass < 5.0 && !wallRun ? 8.0 : 0
    const wallPassBonus = wallRun && forward > 1.5 && laneBlock < 2.0 ? 4.0 : 0
    const gkPenalty = !r.role ? (distToGoal > 72 && recycleMode ? 3.2 : 12.0) : 0

    const idealDist = action === 'lob' ? 29 : action === 'through' ? 22 : patientMode ? 18.5 : 16.5
    const distPenalty = Math.abs(dist - idealDist) * 0.27

    const progBonus = recycleMode
      ? cap(-forward, -8, 14) * 0.23
      : patientMode
        ? cap(forward, -7, 19) * 0.19 + Math.min(Math.abs(dz), 19) * 0.11
        : cap(forward, -8, 25) * 0.27

    let score =
      align * 13.5 +
      progBonus +
      wallPassBonus -
      distPenalty -
      laneBlock * 1.55 -
      receiverPressure * 1.05 -
      offsidePenalty -
      pingPongPenalty -
      gkPenalty

    if (receiverPressure < 0.9 && laneBlock < 1.2) score += 3.8

    if (score > best) {
      best = score
      bestId = r.i
    }
  }
  return bestId
}

/**
 * Dynamic minimum ball-holding duration before AI evaluates a kick in 90-minute mode.
 * - Inside/around the box (< 19.5m): crisp 0.72s (preserves match-test.ts held=1 immediately)
 * - Edge-of-box zone (19.5-27m): responsive 0.85-1.15s so realistic distance shots & final passes happen!
 * - Midfield & own half (> 28m): composed 2.5-5.3s carries/scans keeping 90-min passes around ~1,050-1,220.
 */
export function fullLengthHoldDelay(
  p: AIPlayer,
  players: AIPlayer[],
  distToGoal: number,
  time: number,
  clock: number,
  variation: number,
  thinkInterval = 0.27,
): number {
  if (p.holding) return 2.5
  if (underPress(p, players)) return 0.26 + thinkInterval
  if (!p.role) return 1.85
  const style = teamStyle(p.team, variation, clock)
  let nearest = Infinity
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const dd = gap(opp.pos, p.pos)
    if (dd < nearest) nearest = dd
  }
  if (distToGoal < 19.5) return 0.72
  if (distToGoal < 27.5) {
    // Edge-of-box zone: responsive enough for 18-26m drives or incisive final passes.
    return 0.92 + smooth((distToGoal - 19.5) / 8.0) * 0.55
  }
  if (nearest < 1.5) return 1.85
  const deepBonus = smooth((distToGoal - 27) / 32) * (2.15 + 1.05 * style.patience)
  const spaceBonus = smooth((nearest - 1.8) / 4.4) * 1.55
  const jitter = (hash01(Math.floor(time * 0.25), p.i, variation) - 0.5) * 0.6
  return cap(3.1 + deepBonus + spaceBonus + jitter, 1.95, 6.1)
}

// Distinguish a sprint directly at the carrier from a nearby runner
// tracking a passing lane. A keeper at feet needs more clearance time.
function underPress(p: AIPlayer, players: AIPlayer[]) {
  const trigger = p.role ? 3.2 : 7.5
  for (const opp of players) {
    if (opp.team === p.team || !opp.role || opp.sentOff || opp.stun > 0) continue
    const dx = p.pos.x - opp.pos.x
    const dz = p.pos.z - opp.pos.z
    const rr = dx * dx + dz * dz
    if (rr > trigger * trigger) continue
    if (!p.role && rr < 9) return true
    // A routine jockey should not turn a patient build-up into a
    // constant stream of first-time clearances.
    const closeSpeed = !p.role ? 4.1 : rr < 1.44 ? 4.5 : 6.3
    if (dx * opp.vel.x + dz * opp.vel.z > closeSpeed * Math.sqrt(rr)) return true
  }
  return false
}

/**
 * Dynamic AI decision cadence for 90-minute mode.
 * Responsive in the final 27m (box + edge-of-box shooting/combination zone), measured in midfield.
 */
export function fullLengthThinkDelay(
  p: AIPlayer,
  players: AIPlayer[],
  distToGoal: number,
  profile: DifficultyProfile,
  time: number,
  clock: number,
  variation: number,
): number {
  if (!p.role) return 0.62
  let nearest = Infinity
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const dd = gap(opp.pos, p.pos)
    if (dd < nearest) nearest = dd
  }
  if (distToGoal < 20 || underPress(p, players)) return profile.thinkInterval
  if (distToGoal < 27.5) return profile.thinkInterval + 0.13
  if (nearest < 1.8) return profile.thinkInterval + 0.18
  const style = teamStyle(p.team, variation, clock)
  const rhythm = 0.96 + 0.45 * style.patience + (hash01(Math.floor(time * 0.3), p.i, variation) - 0.5) * 0.22
  return cap(Math.max(profile.thinkInterval * 2.4, rhythm), 0.68, 1.55)
}

/**
 * Builds a realistic, pressure/distance/angle/fatigue-dependent 90-minute shot.
 * Calibrated for ~36-42% SoT, ~66-73% keeper save rate on SoT, authentic woodwork & crossbar misses,
 * and emergent xG (clean box chances genuinely clinical, pressured/long efforts scatter realistically).
 */
function buildFullLengthShot(
  p: AIPlayer,
  goalDir: V,
  distToGoal: number,
  pressure: number,
  closeCount: number,
  oppGK: AIPlayer | undefined,
  profile: DifficultyProfile,
  time: number,
  variation: number,
  setPiece: boolean,
): AIDecision {
  const gkZ = oppGK ? oppGK.pos.z : 0
  const d = goalDir.x >= 0 ? 1 : -1
  const gkOffLine = oppGK ? (d > 0 ? 105 - oppGK.pos.x : oppGK.pos.x) : 1.5
  const seedA = p.pos.x * 0.83 + p.i * 3.7
  const seedB = p.pos.z * 1.13 + time * 5.9
  const seedC = variation * 7.31 + distToGoal * 0.67

  let targetSide: number
  if (Math.abs(p.pos.z) > 5.0) {
    targetSide = -Math.sign(p.pos.z)
  } else if (Math.abs(gkZ) > 0.35) {
    targetSide = -Math.sign(gkZ)
  } else {
    targetSide = hash01(seedA, seedB, seedC, 9.1) > 0.5 ? 1 : -1
  }

  const cleanBox = !setPiece && distToGoal < 15.8 && pressure > 2.2 && Math.abs(p.pos.z) < 8.5

  // Real angular inaccuracy in radians: scales with pressure, off-balance, angle, distance, fatigue.
  const baseRad = cleanBox
    ? profile.shotScatter > 1.5 ? 0.195 : profile.shotScatter > 1.0 ? 0.172 : 0.155
    : profile.shotScatter > 1.5 ? 0.255 : profile.shotScatter > 1.0 ? 0.225 : 0.205
  const pressRad = setPiece
    ? 0.03
    : cap((4.5 - pressure) / 2.4, 0, 1.5) * 0.125 + Math.max(0, closeCount - 1) * 0.04
  const bodyAlign = setPiece ? 1 : cap(p.face.x * goalDir.x + p.face.z * goalDir.z, -1, 1)
  const offBalanceRad = setPiece ? 0 : Math.max(0, 0.92 - bodyAlign) * 0.135
  const speedLoadRad = setPiece ? 0 : smooth((p.vel.length() - 3.8) / 3.4) * 0.052
  const angleRatio = Math.abs(p.pos.z) / Math.max(6, distToGoal)
  const tightAngleRad = Math.max(0, angleRatio - 0.26) * 0.105
  const roleRad = p.role >= 8 ? -0.012 : p.role <= 4 ? 0.048 : 0.016
  const fatigueRad = (1 - smooth(p.energy / 0.55)) * 0.038

  const angularSigma = cap(
    baseRad + pressRad + offBalanceRad + speedLoadRad + tightAngleRad + roleRad + fatigueRad,
    0.12,
    0.48,
  )

  // A settled boot can pick out the corner. Previously range amplified
  // the full angular penalty again, even with a clear sight of goal,
  // and a two-metre minimum applied to close chances.
  const settled = setPiece ? 0 : smooth((bodyAlign - 0.35) / 0.55) *
    smooth((pressure - 0.9) / 2.1) * (1 - 0.45 * smooth((p.vel.length() - 4) / 3))
  const scatter = setPiece ? angularSigma : angularSigma * (0.88 - 0.18 * settled)
  const lateralSigma = Math.max(setPiece ? 2.25 : cleanBox ? 1.1 : 1.7, distToGoal * Math.tan(scatter))
  const aimNoise = bellNoise(seedA, seedB, seedC, 12.4)

  const composure = setPiece ? 0.84 : cleanBox ? 0.95 : cap(1 - (pressRad + offBalanceRad) * 3.2, 0.2, 0.92)
  const baseCorner =
    (cleanBox
      ? profile.shotScatter > 1.5 ? 2.16 : profile.shotScatter > 1.0 ? 2.42 : 2.58
      : profile.shotScatter > 1.5 ? 1.76 : profile.shotScatter > 1.0 ? 2.12 : 2.34) *
    (0.75 + 0.25 * composure)

  const aim = cap(targetSide * baseCorner + aimNoise * lateralSigma, -7.8, 7.8)

  // Realistic vertical strike elevation (power >= 0.94 clears the 2.44m crossbar!).
  const elevNoise = bellNoise(seedA, seedB, seedC, 31.7)
  const elevRoll = hash01(seedA, seedB, seedC, 43.9)
  const rushFactor = setPiece ? 0.24 : cap((4.1 - pressure) / 2.4, 0, 1.4) + offBalanceRad * 3.1
  const rangeFactor = smooth((distToGoal - 12.5) / 11.5)

  const skyProb = (cleanBox
    ? 0.12
    : cap(0.15 + 0.22 * rangeFactor + 0.18 * Math.min(1.2, rushFactor), 0.12, 0.52)) *
    (1 - 0.32 * settled)
  let power: number
  if (elevRoll < skyProb) {
    power = cap(0.94 + hash01(seedA, seedB, seedC, 59.3) * 0.115, 0.94, 1.055)
  } else if (cleanBox) {
    // Clean box chance: crisp finishing pace that tests keepers without making every strike unsaveable.
    const meanPow = profile.shotScatter > 1.5 ? 0.64 : profile.shotScatter > 1.0 ? 0.7 : 0.74
    power = cap(meanPow + elevNoise * 0.125, 0.46, 0.87)
  } else {
    const boxCrisp = distToGoal < 17 ? 0.04 : 0
    const meanPow =
      (profile.shotScatter > 1.5 ? 0.55 : profile.shotScatter > 1.0 ? 0.62 : 0.67) +
      boxCrisp +
      rangeFactor * 0.12
    const powSpread = 0.14 + 0.08 * Math.min(1, rushFactor)
    power = cap(meanPow + elevNoise * powSpread, 0.28, 0.89)
    if (!setPiece && rushFactor > 0.48 && hash01(seedA, seedB, seedC, 67.1) < 0.18 * Math.min(1, rushFactor)) {
      power = cap(0.26 + hash01(seedA, seedB, seedC, 71.3) * 0.22, 0.26, 0.48)
    }
  }

  // Contextual shot style selection for Regular/Pro CPU while preserving natural scatter.
  let shotStyle: 'normal' | 'finesse' | 'driven' | 'chip' = 'normal'
  let spin = 0
  const styleRoll = hash01(seedA, seedB, seedC, 83.2)
  if (!setPiece && profile.shotScatter <= 1.4 && elevRoll >= skyProb) {
    if (
      gkOffLine > 2.6 &&
      distToGoal >= 8 &&
      distToGoal <= 16.5 &&
      Math.abs(p.pos.z) < 8.5 &&
      pressure > 2.0 &&
      styleRoll < (profile.curlSkill > 0.6 ? 0.42 : 0.24)
    ) {
      shotStyle = 'chip'
      power = cap(0.42 + hash01(seedA, seedB, seedC, 89.7) * 0.34, 0.36, 0.82)
    } else if (
      distToGoal >= 14.5 &&
      distToGoal <= 26.5 &&
      Math.abs(p.pos.z) >= 4.2 &&
      styleRoll < profile.curlSkill * 0.72
    ) {
      shotStyle = 'finesse'
      spin = -Math.sign(p.pos.z)
      power = cap(power, 0.44, 0.82)
    } else if (
      cleanBox &&
      distToGoal >= 8 &&
      styleRoll < (profile.curlSkill > 0.6 ? 0.48 : 0.32)
    ) {
      shotStyle = 'driven'
      power = cap(power * 0.88, 0.4, 0.74)
    }
  }

  if (
    !spin &&
    (Math.abs(p.pos.z) > 4.0 || setPiece) &&
    hash01(seedA, seedB, seedC, 77.4) < profile.curlSkill * 0.85
  ) {
    spin = Math.abs(p.pos.z) > 3.5 ? -Math.sign(p.pos.z) : -targetSide
  }

  return { type: 'kick', action: 'shot', dir: goalDir, power, aim, spin, shotStyle }
}

/** One decision per arriving ball. A runner facing goal can meet a cutback
 * cleanly. A dropping cross across his body is harder to keep down. */
export function firstTimeFinish(
  p: AIPlayer, d: number, players: AIPlayer[], profile: DifficultyProfile,
  airborne: boolean, struckAt: number, variation: number, technique: number,
) {
  const x = Math.max(0.5, d > 0 ? 105 - p.pos.x : p.pos.x)
  const range = Math.hypot(x, p.pos.z)
  const dir = v(x * d, -p.pos.z).normalize()
  const marker = measurePressure(p, d, players)
  const rush = smooth((3.1 - marker.nearest) / 2.5)
  const turn = cap(1 - p.face.dot(dir), 0, 1)
  const open = 1 - smooth((Math.abs(p.pos.z) / x - 0.38) / 0.85)
  const close = 1 - smooth((range - 6) / 8)
  const obstructed = isShotLaneBlocked(p, dir, Math.min(7, range), players, 0.64)
  const attempt = (airborne ? 0.24 : 0.43) + 0.28 * close + 0.1 * rush - 0.09 * turn
  const seed = Math.round(struckAt * 20)
  if (hash01(seed, variation, p.i, 72) >= attempt * open * (obstructed ? 0.24 : 1)) {
    return { power: 0, aim: 0 }
  }
  const keeperZ = players[11 * (1 - p.team)].pos.z
  const side = Math.abs(keeperZ) > 0.55 ? -Math.sign(keeperZ)
    : hash01(seed, variation, p.i, 17.4) < 0.5 ? -1 : 1
  const difficulty = (airborne ? 0.14 : 0.085) + 0.065 * rush + 0.07 * turn
  const spread = (0.69 + 0.29 * profile.shotScatter) * difficulty * range / technique
  const aim = side * (1.75 + 0.38 * close) + spread * bellNoise(seed, variation, p.i, 81.3)
  const power = 0.61 + bellNoise(seed, variation, p.i, 47.6) * (difficulty + 0.05)
  return { power: cap(power, 0.23, 1), aim: cap(aim, -7.8, 7.8) }
}

/**
 * Full-length (90-min) AI decision engine:
 * - Composed, realistic build-up spells (~3.4s carries) keeping pass totals around ~1,050-1,220
 * - Authentic counter-attack transitions when opponents are caught upfield
 * - Balanced final-third creation: ~24-30 shots/match (mix of box finishes, 18-26m drives,
 *   and aerial headers) while preserving the crowded-box recycle contract (match-test.ts)
 */
export function fullLengthDecision(
  p: AIPlayer,
  set: string | null,
  held: number,
  chance: number,
  players: AIPlayer[],
  profile: DifficultyProfile,
  helpers: ContextHelpers,
  prevPasser: number,
  timeSincePass: number,
  time: number,
  clock: number,
  variation: number,
): AIDecision {
  const d = helpers.dir(p.team)
  const distToGoal = helpers.distance(p.team, p.pos.x)
  const goalDir = v(d * distToGoal, -p.pos.z).normalize()
  const oppGK = players[(1 - p.team) * 11]
  const style = teamStyle(p.team, variation, clock)
  const metrics = measurePressure(p, d, players)
  const pressure = metrics.nearest
  const r1 = hash01(time * 1.9 + p.i * 2.3, p.pos.x * 0.37, variation + clock * 0.01, 3.1)
  const r2 = hash01(time * 2.7 + p.i * 5.1, p.pos.z * 0.51, variation + clock * 0.01, 7.9)
  const r3 = hash01(time * 3.3 + p.i * 7.7, p.pos.x * 0.21 + p.pos.z * 0.29, variation, 13.7)

  // --- SET PIECES ---
  if (set === 'Penalty') {
    const keeperOffset = oppGK ? oppGK.pos.z : 0
    const preferSide = Math.abs(keeperOffset) > 0.25 ? -Math.sign(keeperOffset) : r1 > 0.5 ? 1 : -1
    const penNoise = bellNoise(time, p.i, variation, 4.4) * profile.shotScatter / 1.28
    const aim = cap(preferSide * (2.35 + 0.6 * r2) + penNoise * 0.68, -4.4, 4.4)
    const power = cap(0.65 + 0.16 * r1 + Math.max(0, penNoise - 1.15) * 0.25, 0.46, 0.96)
    return { type: 'kick', action: 'shot', dir: goalDir, power, aim, spin: 0 }
  }

  if (set === 'Corner') {
    return { type: 'kick', action: 'lob', dir: goalDir, power: 0.65 }
  }

  if (set === 'Goal kick') {
    const playShort = r1 < 0.42 + 0.26 * style.patience
    if (playShort) {
      const shortDir = v(d * 0.65, (r2 > 0.5 ? 1 : -1) * 0.76).normalize()
      const targetId = selectFullLengthReceiver(
        p, shortDir, 'pass', players, helpers, -1, 99, false, true,
      )
      if (targetId >= 0) {
        const tr = players[targetId]
        const { receiverPressure } = laneMetrics(p.pos, tr.pos, p.team, players)
        if (gap(p.pos, tr.pos) < 30 && receiverPressure < 2.2) {
          return {
            type: 'kick',
            action: 'pass',
            dir: tr.pos.clone().sub(p.pos).setY(0).normalize(),
            power: 0.6,
            targetId,
          }
        }
      }
    }
    return { type: 'kick', action: 'lob', dir: goalDir, power: 0.62 }
  }

  if (set === 'Throw-in') {
    const inward = -Math.sign(p.pos.z || 1)
    const throwDir =
      r1 < 0.36
        ? v(-d * 0.45, inward * 0.89).normalize()
        : v(d * 0.66, inward * 0.75).normalize()
    const targetId = selectFullLengthReceiver(
      p, throwDir, 'pass', players, helpers, -1, 99, r1 < 0.36, true,
    )
    if (targetId >= 0) {
      return {
        type: 'kick',
        action: 'pass',
        dir: players[targetId].pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.6,
        targetId,
      }
    }
    return { type: 'kick', action: 'pass', dir: throwDir, power: 0.6 }
  }

  if (set === 'Free kick') {
    if (distToGoal < 26.5 && Math.abs(p.pos.z) < 14.5 && p.role !== 0 && (distToGoal < 22.5 || r1 < 0.58)) {
      return buildFullLengthShot(p, goalDir, distToGoal, 4.5, 0, oppGK, profile, time, variation, true)
    }
    const restartDir =
      distToGoal > 46 && r2 < 0.48
        ? v(d * 0.52, (r1 > 0.5 ? 1 : -1) * 0.85).normalize()
        : goalDir
    const targetId = selectFullLengthReceiver(
      p, restartDir, 'pass', players, helpers, -1, 99, false, true,
    )
    if (targetId >= 0) {
      return {
        type: 'kick',
        action: 'pass',
        dir: players[targetId].pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.6,
        targetId,
      }
    }
    return { type: 'kick', action: 'pass', dir: restartDir, power: 0.6 }
  }

  if (set === 'Kick-off' || set === 'Offside') {
    return { type: 'kick', action: 'pass', dir: goalDir, power: 0.6 }
  }

  // --- GOALKEEPER DISTRIBUTION ---
  if (!p.role) {
    let bestShort = -1
    let bestScore = -Infinity
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p) continue
      const rd = gap(r.pos, p.pos)
      if (rd > 9 && rd < 29) {
        const { laneBlock, receiverPressure } = laneMetrics(p.pos, r.pos, p.team, players)
        if (receiverPressure < 2.2 && laneBlock < 2.5) {
          const score = 20 - receiverPressure * 3 - Math.abs(rd - 18) * 0.4
          if (score > bestScore) {
            bestScore = score
            bestShort = r.i
          }
        }
      }
    }
    const wantPunt = p.holding && (bestShort < 0 || r1 > 0.56 + 0.22 * style.patience)
    if (!wantPunt && bestShort >= 0) {
      return {
        type: 'kick',
        action: 'pass',
        dir: players[bestShort].pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.62,
        targetId: bestShort,
      }
    }
    return { type: 'kick', action: wantPunt ? 'lob' : 'pass', dir: goalDir, power: 0.62 }
  }

  // --- TACTICAL PHASE: TRANSITION VS SETTLED BUILD-UP ---
  const transition = metrics.defendersBehind <= 4 && distToGoal > 16 && distToGoal < 78
  const settled = metrics.defendersBehind >= 6
  const shotBlocked = isShotLaneBlocked(p, goalDir, distToGoal, players, 1.36)

  // Preserve exact 90-min blocked-box recycle contract (tested in match-test.ts!).
  if (distToGoal < 18 && shotBlocked) {
    const recycleDir = v(
      -d * 0.54,
      Math.abs(p.pos.z) > 16 ? -Math.sign(p.pos.z) : Math.sign(chance) || 1,
    ).normalize()
    const targetId = selectFullLengthReceiver(
      p, recycleDir, 'pass', players, helpers, prevPasser, timeSincePass, true, true,
    )
    if (targetId >= 0) {
      return {
        type: 'kick',
        action: 'pass',
        dir: players[targetId].pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.6,
        targetId,
      }
    }
    return { type: 'kick', action: 'pass', dir: recycleDir, power: 0.6 }
  }

  // --- OPEN PLAY: 1. SHOOTING EVALUATION ---
  // (A) Box opening (< 17m, unblocked, pressure > 1.85):
  //     Guaranteed strike on clean central chances (preserves match-test.ts at (92,0)).
  if (!shotBlocked && distToGoal < 17 && Math.abs(p.pos.z) < 10.6 && pressure > 1.85) {
    const clearCentral = distToGoal < 15.5 && Math.abs(p.pos.z) < 6.8 && pressure > 2.5
    const angleQuality = 1 - Math.abs(p.pos.z) / 11.6
    if (clearCentral || r1 < 0.2 + 0.28 * angleQuality) {
      return buildFullLengthShot(
        p, goalDir, distToGoal, pressure, metrics.closeCount, oppGK, profile, time, variation, false,
      )
    }
  }

  // (B) Realistic edge-of-box & distance efforts (17-26m):
  const closeBlocker = isShotLaneBlocked(p, goalDir, Math.min(distToGoal, 8.5), players, 0.84)
  if (
    !closeBlocker &&
    distToGoal >= 17 &&
    distToGoal <= 26 &&
    Math.abs(p.pos.z) < 11.5 &&
    pressure > 1.85 &&
    held > 0.76 &&
    p.role >= 5
  ) {
    const boxCrowded = countBoxDefenders(p, d, players) >= 3
    const longChance =
      (0.13 + 0.14 * style.rangeBoldness) *
      (boxCrowded ? 1.2 : 0.78) *
      cap(1 - (distToGoal - 17) / 11.0, 0.28, 1.0) *
      (p.role >= 8 ? 1.2 : 0.88)
    if (r1 < longChance) {
      return buildFullLengthShot(
        p, goalDir, distToGoal, pressure, metrics.closeCount, oppGK, profile, time, variation, false,
      )
    }
  }

  // (C) Contested snap shot inside 14m under close pressure (1.25-1.85m)
  if (
    !shotBlocked &&
    distToGoal < 14 &&
    Math.abs(p.pos.z) < 7.2 &&
    pressure >= 1.25 &&
    pressure <= 1.85 &&
    r1 < 0.14
  ) {
    return buildFullLengthShot(
      p, goalDir, distToGoal, pressure, metrics.closeCount, oppGK, profile, time, variation, false,
    )
  }

  // --- OPEN PLAY: 2. WIDE CROSS INTO THE BOX ---
  if (distToGoal < 29 && Math.abs(p.pos.z) > 15 && held > 1.0) {
    let bestCrossTarget = -1
    let bestCrossScore = -Infinity
    let boxAttackers = 0
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || !r.role || r.stun > 0) continue
      const rGoal = helpers.distance(p.team, r.pos.x)
      if (rGoal > 16.5 || Math.abs(r.pos.z) > 11.5) continue
      if (helpers.isOffside(r, p.pos)) continue
      boxAttackers++
      const { receiverPressure } = laneMetrics(p.pos, r.pos, p.team, players)
      const score = 16.0 - receiverPressure * 0.9 - Math.abs(rGoal - 9.0) * 0.35
      if (score > bestCrossScore) {
        bestCrossScore = score
        bestCrossTarget = r.i
      }
    }
    // The best possible target score is 16. A gate above that excluded
    // every open-play cross at Rookie. Roll once per possession, so a
    // quicker thinking player doesn't get five tries at the same choice.
    const crossGate = 10.7 + (profile.crossThreshold - 9.4) * 0.34
    const selection = hash01(Math.round((time - held) * 10), p.i, variation, 70.1)
    const space = smooth((pressure - 0.7) / 2.8)
    const service = (boxAttackers >= 2 ? 0.38 : 0.23) * (0.66 + 0.34 * space)
    if (
      bestCrossTarget >= 0 &&
      bestCrossScore >= crossGate &&
      boxAttackers >= 1 &&
      selection < service
    ) {
      const r = players[bestCrossTarget]
      return {
        type: 'kick',
        action: 'lob',
        dir: r.pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.66,
        targetId: bestCrossTarget,
      }
    }
  }

  // --- OPEN PLAY: 3. SELECTIVE INCISIVE THROUGH BALL ---
  if (
    distToGoal > 17 &&
    distToGoal < 66 &&
    held > (transition ? 1.0 : 1.9) &&
    (transition || r1 < 0.12 + 0.1 * style.verticality)
  ) {
    let bestThroughId = -1
    let bestThroughScore = -Infinity
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || r.role < 6 || r.stun > 0) continue
      const forward = (r.pos.x - p.pos.x) * d
      const dist = gap(r.pos, p.pos)
      if (forward < 6.0 || dist < 9.5 || dist > 35) continue
      if (helpers.isOffside(r, p.pos)) continue
      const rGoalDist = helpers.distance(p.team, r.pos.x)
      if (rGoalDist < 11.5) continue

      const runSpot = r.pos.clone().addScaledVector(v(d, 0), 6.5)
      runSpot.x = cap(runSpot.x, 4, 101)
      runSpot.z = cap(runSpot.z, -30, 30)
      const { laneBlock, receiverPressure } = laneMetrics(p.pos, runSpot, p.team, players)
      if (laneBlock > 2.5 || receiverPressure > 2.4) continue
      const gkDist = oppGK ? gap(runSpot, oppGK.pos) : 20
      if (gkDist < 7.2) continue

      const runningBonus = cap(r.vel.x * d, 0, 7.5) * 1.05
      const score =
        forward * 0.52 +
        runningBonus +
        (r.role >= 8 ? 3.2 : 0) -
        laneBlock * 1.3 -
        receiverPressure * 1.4
      if (score > bestThroughScore) {
        bestThroughScore = score
        bestThroughId = r.i
      }
    }
    const baseGate = profile.throughThreshold
    const throughGate = baseGate + (transition ? 1.2 : 4.2)
    if (bestThroughId >= 0 && bestThroughScore >= throughGate) {
      const r = players[bestThroughId]
      return {
        type: 'kick',
        action: 'through',
        dir: r.pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.64,
        targetId: bestThroughId,
      }
    }
  }

  // --- OPEN PLAY: 4. PURPOSEFUL DIAGONAL SWITCH OF PLAY ---
  if (
    Math.abs(p.pos.z) > 13 &&
    distToGoal > 26 &&
    distToGoal < 76 &&
    held > 2.6 &&
    (pressure < 3.2 || metrics.closeCount >= 2 || held > 4.6) &&
    r2 < 0.055 + 0.055 * style.widthPref
  ) {
    let switchId = -1
    let switchScore = -Infinity
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || !r.role || r.stun > 0) continue
      if (r.pos.z * p.pos.z > -80) continue
      const dist = gap(r.pos, p.pos)
      if (dist < 27 || dist > 50) continue
      if (helpers.isOffside(r, p.pos)) continue
      const { receiverPressure } = laneMetrics(p.pos, r.pos, p.team, players)
      if (receiverPressure > 1.2) continue
      const forward = (r.pos.x - p.pos.x) * d
      const s = 14 + cap(forward, -6, 16) * 0.42 - receiverPressure * 2.5
      if (s > switchScore) {
        switchScore = s
        switchId = r.i
      }
    }
    if (switchId >= 0 && switchScore > 14.0) {
      const r = players[switchId]
      return {
        type: 'kick',
        action: 'lob',
        dir: r.pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.65,
        targetId: switchId,
      }
    }
  }

  // --- OPEN PLAY: 5. DEFENSIVE CLEARANCE UNDER HEAVY PRESSURE ---
  const rushed = underPress(p, players)
  if (distToGoal > 82 && ((rushed && pressure < 2.6) ||
      (pressure < 1.95 && metrics.frontBlocked && r1 < 0.24))) {
    const clearZ = p.pos.z >= 0 ? 1 : -1
    const clearDir = v(d * 0.68, clearZ * 0.73).normalize()
    const targetId = selectFullLengthReceiver(
      p, clearDir, 'lob', players, helpers, prevPasser, timeSincePass, false, false,
    )
    if (targetId >= 0) {
      return {
        type: 'kick',
        action: 'lob',
        dir: players[targetId].pos.clone().sub(p.pos).setY(0).normalize(),
        power: 0.68,
        targetId,
      }
    }
  }

  // --- OPEN PLAY: 6. CARRY INTO SPACE VS PURPOSEFUL BUILD-UP / PROGRESSION PASS ---
  const pressTrigger = transition
    ? 1.8
    : cap(1.55 - 0.2 * style.patience, 1.3, 1.62)

  const maxCarry = transition
    ? 3.5
    : distToGoal > 54
      ? 8.2 + 2.5 * style.patience
      : distToGoal > 26
        ? 6.8 + 2.1 * style.patience
        : 3.1

  const blockedHoldLimit = transition ? 1.5 : 3.7 + 1.2 * style.patience

  const mustPass =
    rushed ||
    (pressure < pressTrigger && held > 2.05) ||
    held > maxCarry ||
    (metrics.frontBlocked && held > blockedHoldLimit) ||
    (distToGoal < 24 && metrics.closeCount >= 2 && held > 1.45)

  if (!mustPass) {
    return { type: 'hold' }
  }

  const recycleInBuildUp =
    settled &&
    distToGoal < 76 &&
    ((distToGoal < 22 && (pressure < 2.25 || metrics.closeCount >= 2)) ||
      (pressure < 1.85 && metrics.frontBlocked) ||
      (metrics.frontBlocked && r1 < 0.29 + 0.17 * style.patience))

  const lateralProbe =
    !transition &&
    !recycleInBuildUp &&
    distToGoal > 27 &&
    r3 < 0.29 + 0.21 * style.patience

  let passDir: V
  if (recycleInBuildUp) {
    const awayFromLine = Math.abs(p.pos.z) > 15 ? -Math.sign(p.pos.z) : r2 > 0.5 ? 1 : -1
    passDir = v(-d * (distToGoal < 22 ? 0.55 : 0.38), awayFromLine * 0.86).normalize()
  } else if (lateralProbe) {
    const wideSign = Math.abs(p.pos.z) > 15 ? -Math.sign(p.pos.z) : r2 > 0.5 ? 1 : -1
    passDir = v(d * (0.37 + 0.26 * style.verticality), wideSign * 0.88).normalize()
  } else if (Math.abs(p.pos.z) < 12 && metrics.frontBlocked) {
    passDir = v(d * 0.56, (r2 > 0.5 ? 1 : -1) * 0.82).normalize()
  } else {
    passDir = goalDir
  }

  const bestId = selectFullLengthReceiver(
    p,
    passDir,
    'pass',
    players,
    helpers,
    prevPasser,
    timeSincePass,
    recycleInBuildUp,
    !transition,
  )

  if (bestId >= 0) {
    const r = players[bestId]
    return {
      type: 'kick',
      action: 'pass',
      dir: r.pos.clone().sub(p.pos).setY(0).normalize(),
      power: 0.6,
      targetId: bestId,
    }
  }

  return { type: 'kick', action: 'pass', dir: passDir, power: 0.6 }
}

/**
 * Full-length (90-min) ball-carrier dribbling:
 * - Measured, composed build-up jog (drifts into half-spaces without walking past defenders)
 * - Crisp acceleration on counter-attack transitions & final-third openings
 * - Shielding turns under close pressure
 */
export function fullLengthDribbleWish(
  p: AIPlayer,
  pace: number,
  d: number,
  goalDist: number,
  players: AIPlayer[],
  profile: DifficultyProfile,
  time: number,
  clock: number,
  variation: number,
): V {
  const style = teamStyle(p.team, variation, clock)
  const metrics = measurePressure(p, d, players)
  const transition = metrics.defendersBehind <= 4 && goalDist > 16 && goalDist < 78

  let targetX = d > 0 ? 105 : 0
  let targetZ = 0

  if (goalDist > 60 && !transition) {
    const sway = Math.sin(time * 0.39 + p.i * 1.7 + variation) * 17
    targetX = p.pos.x + d * 16.5
    targetZ = cap(p.pos.z * 0.5 + sway * 0.5, -24, 24)
  } else if (Math.abs(p.pos.z) > 15 && goalDist > 21) {
    targetZ = Math.sign(p.pos.z) * 24.2
  } else if (Math.abs(p.pos.z) > 12 && goalDist <= 21) {
    targetZ = Math.sign(p.pos.z) * 8.2
  } else if (goalDist > 28 && !transition) {
    let leftCount = 0
    let rightCount = 0
    for (const opp of players) {
      if (opp.sentOff || opp.team === p.team || !opp.role) continue
      const ahead = (opp.pos.x - p.pos.x) * d
      if (ahead > 0 && ahead < 20) {
        if (opp.pos.z < p.pos.z) leftCount++
        else rightCount++
      }
    }
    targetX = p.pos.x + d * 20
    targetZ = leftCount < rightCount ? -15.5 : 15.5
  }

  const wish = v(targetX - p.pos.x, targetZ - p.pos.z).normalize()

  let minSpace = Infinity
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const space = gap(opp.pos, p.pos)
    if (space < minSpace) minSpace = space
    if (space < 6.4 && space > 0.05) {
      const weight = (1 - space / 6.4) * (1.31 + 0.32 * profile.pressTightness)
      const awayX = (p.pos.x - opp.pos.x) / space
      const awayZ = (p.pos.z - opp.pos.z) / space
      const lateral = opp.pos.z > p.pos.z ? -1 : 1
      wish.z += lateral * weight * 1.19
      if (space < 3.1) {
        wish.x += awayX * weight * 0.6
        wish.z += awayZ * weight * 0.47
      }
    }
  }

  if (Math.abs(p.pos.z) > 31.0) {
    wish.z -= Math.sign(p.pos.z) * ((Math.abs(p.pos.z) - 31.0) * 1.1)
  }

  if (wish.lengthSq() < 1e-4) wish.set(d, 0, 0)
  wish.normalize()

  if (transition && minSpace > 3.2) {
    return wish.multiplyScalar(pace * (minSpace > 5.2 ? 1.03 : 0.95))
  }
  const buildupFactor = goalDist > 52 ? 0.55 + 0.09 * style.verticality : 0.625 + 0.09 * style.verticality
  const attackTempo = goalDist <= 22 ? 0.84 : buildupFactor
  return wish.multiplyScalar(pace * (minSpace < 2.8 ? Math.max(attackTempo, 0.8) : attackTempo))
}

/**
 * Full-length (90-min) off-ball tactical positioning:
 * - Balanced defensive blocks across all 3 formations (4-3-3 -> 4-5-1, 4-4-2 -> 4-4-2, 3-5-2 -> 5-3-2)
 * - Measured containing press in opponent's half (lets buildup breathe naturally)
 * - Tight, disciplined final-third defending that keeps box entries hard-earned
 */
export function fullLengthOffBallTarget(
  p: AIPlayer,
  ballPos: V,
  ballVel: V,
  possession: number,
  owner: number,
  targetId: number,
  time: number,
  clock: number,
  variation: number,
  ctx: TacticalContext,
  players: AIPlayer[],
  profile: DifficultyProfile,
  helpers: ContextHelpers,
  mentality: TacticalMentality = 'balanced',
): { dest: V; urgency: number } {
  const d = helpers.dir(p.team)
  const own = possession === p.team
  const fromGoal = helpers.distance(1 - p.team, ballPos.x)
  const holder = owner >= 0 ? players[owner] : null
  const shape = helpers.shapeOf(p.team)
  const style = teamStyle(p.team, variation, clock)

  if (p.i === targetId) {
    return {
      dest: ballPos.clone().setY(0).addScaledVector(ballVel, 0.15).setY(0),
      urgency: 1.14,
    }
  }

  // Primary presser / loose-ball chaser.
  if (p.i === ctx.pressers[p.team] && (!own || (!holder && targetId < 0))) {
    if (holder && !own) {
      const goalX = d > 0 ? 0 : 105
      const toGoal = v(goalX - holder.pos.x, -holder.pos.z * 0.5)
      const gLen = toGoal.length()
      if (gLen > 0.1) toGoal.divideScalar(gLen)
      const dist = gap(p.pos, holder.pos)

      // In opponent's deep half (>55m from our goal), contain & screen from 4-6m unless high-press active.
      const pressWaveEff =
        mentality === 'balanced'
          ? style.pressWave
          : cap(style.pressWave + (mentality === 'press' ? 0.22 : -0.22), 0.1, 1.0)
      const deepThreshold = mentality === 'press' ? 72 : mentality === 'counter' ? 42 : 55
      const deepOpponentBuildUp = fromGoal > deepThreshold && Math.abs(holder.pos.z) < 23
      const highPressActive = pressWaveEff > 0.72 || mentality === 'press'
      const drive = smooth((holder.vel.length() - 4.0) / 1.35)
      const closeDown = 1.04 + 0.08 * profile.pressTightness + (mentality === 'press' ? 0.05 : 0)
      if (deepOpponentBuildUp && !highPressActive && drive < 1) {
        const shadowGap = (3.9 + (1 - pressWaveEff) * 2.6) * (1 - drive)
        const dest = holder.pos.clone().addScaledVector(toGoal, shadowGap)
        return { dest, urgency: (0.7 + 0.1 * pressWaveEff) * (1 - drive) + drive * closeDown }
      }

      const dangerTight = fromGoal < 24 ? 0.18 : fromGoal < 31 ? 0.39 : fromGoal < 46 ? 0.85 : 1.12
      const jockeyOffset =
        dist > 1.18
          ? (1.24 - 0.37 * profile.pressTightness) * dangerTight * smooth((dist - 1.08) / 2.6)
          : 0
      const dest = ballPos
        .clone()
        .setY(0)
        .addScaledVector(holder.vel, (fromGoal < 24 ? 0.14 : 0.12) * profile.pressTightness)
        .addScaledVector(toGoal, jockeyOffset)
      const pressUrgency =
        fromGoal < 24
          ? 1.07 + 0.08 * profile.pressTightness
          : fromGoal < 31
            ? 1.0 + 0.08 * profile.pressTightness
            : 0.81 + 0.13 * pressWaveEff
      return { dest, urgency: pressUrgency * (1 - drive) + drive * closeDown }
    }
    return {
      dest: ballPos.clone().setY(0).addScaledVector(ballVel, 0.18).setY(0),
      urgency: 1.08,
    }
  }

  let [x, z] = helpers.base(p)
  const ownGoalX = d > 0 ? 0 : 105
  const rawOppLine = ctx.defLineX[1 - p.team]
  const refBallX = holder ? holder.pos.x : ballPos.x
  const effectiveOppLine = d > 0 ? Math.max(rawOppLine, refBallX) : Math.min(rawOppLine, refBallX)
  const oppLineX = (effectiveOppLine - 52.5) * d > 0 ? effectiveOppLine : 52.5

  if (own) {
    if ((p.passRun ?? 0) > 0) {
      const anchorX =
        holder && (holder.pos.x - p.pos.x) * d > 0 ? holder.pos.x : p.pos.x
      const desiredX = anchorX + d * 12.5
      const safeX =
        (desiredX - 52.5) * d > 0 && (desiredX - oppLineX) * d > -0.7
          ? oppLineX - d * 0.8
          : desiredX
      const refZ = holder ? holder.pos.z : ballPos.z
      const pocketZ = cap(
        p.pos.z + (Math.abs(p.pos.z - refZ) < 6 ? (p.pos.z >= refZ ? 4.2 : -4.2) : 0),
        -25,
        25,
      )
      return { dest: v(cap(safeX, 7, 98.5), pocketZ), urgency: 1.12 }
    }

    const carrierDist = holder ? helpers.distance(p.team, holder.pos.x) : 105 - fromGoal
    const depth = cap(
      13.8 + (mentality === 'press' ? 4 : mentality === 'counter' ? -2 : 0) + (fromGoal - 52) * 0.7,
      -10,
      46,
    )
    x = cap(x + depth, 6, 97.5)
    const widthScale =
      shape === '3-5-2' && (p.role === 4 || p.role === 8) ? 1.06 : 0.98 + 0.1 * style.widthPref
    z = cap(z * d * widthScale + ballPos.z * 0.25 + Math.sin(time * 0.62 + p.i * 1.7) * 0.85, -31.4, 31.4)
    const baseWorld = v(d > 0 ? x : 105 - x, z)

    const boxSlot = ctx.boxSlots[p.team].get(p.i)
    if (boxSlot) {
      const dest = boxSlot.clone()
      if ((dest.x - 52.5) * d > 0 && (dest.x - oppLineX) * d > -0.65) {
        dest.x = oppLineX - d * 0.75
      }
      return { dest, urgency: 1.12 }
    }

    if (p.i === ctx.runner[p.team] && holder && carrierDist < 67) {
      const laneZ =
        Math.abs(p.pos.z) > 12
          ? cap(p.pos.z * 0.74, -21, 21)
          : cap(p.pos.z + (p.pos.z >= holder.pos.z ? 3.8 : -3.8), -18, 18)
      const attackDepth = Math.min(97.5, helpers.distance(1 - p.team, oppLineX) - 0.7)
      const targetX = d > 0 ? Math.max(x + 5.5, attackDepth) : Math.min(105 - (x + 5.5), 105 - attackDepth)
      const safeX =
        (targetX - 52.5) * d > 0 && (targetX - oppLineX) * d > -0.7
          ? oppLineX - d * 0.85
          : targetX
      return { dest: v(cap(safeX, 7, 98.5), laneZ), urgency: mentality === 'counter' ? 1.18 : 1.11 }
    }

    if (p.i === ctx.overlap[p.team] && holder) {
      const side = Math.sign(holder.pos.z) || 1
      const overlapX = holder.pos.x + d * 10.6
      const clampedX =
        (overlapX - 52.5) * d > 0 && (overlapX - oppLineX) * d > -0.8
          ? oppLineX - d * 0.9
          : overlapX
      return { dest: v(cap(clampedX, 12, 97), side * 28.4), urgency: 1.07 }
    }

    if (holder && ctx.triangles[p.team].includes(p.i)) {
      const sideSign = p.pos.z >= holder.pos.z ? 1 : -1
      const isSecondSupport = ctx.triangles[p.team][1] === p.i
      const desired = isSecondSupport
        ? v(holder.pos.x - d * 9.0, holder.pos.z + sideSign * 12.0)
        : v(holder.pos.x + d * 11.0, holder.pos.z + sideSign * 12.5)
      desired.x = cap(desired.x, 7, 98)
      desired.z = cap(desired.z, -31.0, 31.0)
      if ((desired.x - 52.5) * d > 0 && (desired.x - oppLineX) * d > -0.8) {
        desired.x = oppLineX - d * 0.9
      }
      desired.lerp(baseWorld, 0.28)
      return { dest: desired, urgency: 0.92 }
    }

    if (shape === '4-3-3' && (p.role === 8 || p.role === 10)) {
      const wingSide = p.role === 8 ? -d : d
      if (ballPos.z * wingSide < 0) z = wingSide * 27.2
      x = Math.min(97, x + 2.8)
    } else if (shape === '3-5-2' && (p.role === 4 || p.role === 8)) {
      z = (p.role === 4 ? -d : d) * 27.4
      x = Math.min(93.5, x + 5.2)
    }

    if (mentality === 'press' && p.role >= 5 && p.role <= 7) {
      x = Math.min(94, x + 4)
    } else if (mentality === 'counter' && p.role >= 8 && fromGoal < 70) {
      x = Math.min(97.5, x + 6.5)
    }

    let worldX = d > 0 ? x : 105 - x
    if ((worldX - 52.5) * d > 0 && (worldX - oppLineX) * d > -0.85) {
      worldX = oppLineX - d * 0.95
    }
    const ownUrgency =
      mentality === 'counter' && p.role >= 8 && fromGoal < 70
        ? 1.08
        : mentality === 'press' && p.role >= 5 && p.role <= 7
          ? 0.95
          : 0.89
    return { dest: v(cap(worldX, 6, 98.5), z), urgency: ownUrgency }
  }

  // --- BALANCED COMPACT DEFENSIVE BLOCK ACROSS ALL FORMATIONS ---
  const isDefender = shape === '3-5-2' ? p.role <= 3 : p.role <= 4
  const isMid =
    shape === '3-5-2'
      ? p.role >= 4 && p.role <= 8
      : shape === '4-4-2'
        ? p.role >= 5 && p.role <= 8
        : p.role >= 5 && p.role <= 7
  const isTrackingWinger = shape === '4-3-3' && (p.role === 8 || p.role === 10)

  const lineShift = mentality === 'press' ? 7 : mentality === 'counter' ? -7 : 0
  const blockDepth =
    mentality === 'balanced'
      ? cap(-1.8 + style.blockHeight + (fromGoal - 52) * 0.62, -23, 22)
      : cap(-1.8 + style.blockHeight + lineShift + (fromGoal - 52) * 0.62, -28, 29)
  x = cap(x + blockDepth, 6.8, mentality === 'press' ? 88 : 84)

  const lateralWidth = 0.66 - 0.06 * profile.pressTightness
  z = cap(z * d * lateralWidth + ballPos.z * 0.43 + Math.sin(time * 0.65 + p.i * 1.7) * 0.55, -27.5, 27.5)
  const baseWorld = v(d > 0 ? x : 105 - x, z)

  if (p.i === ctx.cover[p.team]) {
    const presser = players[ctx.pressers[p.team]]
    const anchor = presser ? presser.pos : ballPos
    const coverGap = fromGoal < 24 ? 2.4 : fromGoal < 28 ? 3.2 : 4.6
    const coverX = anchor.x - d * coverGap
    const coverZ = fromGoal < 24 ? anchor.z * 0.56 : fromGoal < 28 ? anchor.z * 0.63 : anchor.z * 0.72
    const clampedX = d > 0 ? Math.max(6.5, coverX) : Math.min(98.5, coverX)
    return {
      dest: v(clampedX, cap(coverZ, -24, 24)),
      urgency: fromGoal < 24 ? 1.09 : fromGoal < 32 ? 1.04 : 0.93,
    }
  }

  if (p.i === ctx.screener[p.team] && holder) {
    let danger: AIPlayer | null = null
    let bestDanger = -Infinity
    for (const opp of players) {
      if (opp.sentOff || opp.team === p.team || opp.i === holder.i || opp.role < 6) continue
      const towardGoal = (holder.pos.x - opp.pos.x) * d
      if (towardGoal < 1.5 || towardGoal > 30) continue
      const dist = gap(opp.pos, holder.pos)
      const score = towardGoal * 0.85 - Math.abs(opp.pos.z - holder.pos.z) * 0.35 - dist * 0.18
      if (score > bestDanger) {
        bestDanger = score
        danger = opp
      }
    }
    if (danger) {
      const screen = holder.pos.clone().lerp(danger.pos, 0.52)
      screen.x = cap(screen.x, 8, 97)
      screen.z = cap(screen.z, -24, 24)
      return { dest: screen, urgency: 0.96 }
    }
  }

  if (isDefender) {
    let deepestThreatDepth = fromGoal
    for (const opp of players) {
      if (opp.sentOff || opp.team === p.team || opp.role < 7) continue
      const oppDepth = helpers.distance(1 - p.team, opp.pos.x)
      if (oppDepth < deepestThreatDepth && oppDepth < fromGoal + 6 && oppDepth > 7.5) {
        deepestThreatDepth = oppDepth
      }
    }
    const runnerCushion = Math.max(8.5, deepestThreatDepth - 2.45)
    const ballLineCap =
      mentality === 'press'
        ? Math.max(10.5, fromGoal - 2.0)
        : mentality === 'counter'
          ? Math.max(6.5, fromGoal - 9.5)
          : Math.max(8.5, fromGoal - 5.15)
    x = Math.min(x, ballLineCap, Math.max(runnerCushion, fromGoal - 15))

    if (fromGoal < 36) {
      let mark: AIPlayer | null = null
      let bestDist = 14
      for (const opp of players) {
        if (opp.sentOff || opp.team === p.team || opp.i === owner || opp.role < 7) continue
        const oppFromGoal = helpers.distance(1 - p.team, opp.pos.x)
        if (oppFromGoal > 32) continue
        const dist = gap(opp.pos, baseWorld)
        if (dist < bestDist) {
          bestDist = dist
          mark = opp
        }
      }
      if (mark) {
        const goalDirX = Math.sign(ownGoalX - mark.pos.x) || -d
        const tightGap =
          fromGoal < 24
            ? 1.25 - 0.32 * profile.pressTightness
            : 1.65 - 0.36 * profile.pressTightness
        const mx = cap(mark.pos.x + goalDirX * tightGap, 5.5, 99.5)
        const mz = cap(mark.pos.z * 0.84 + ballPos.z * 0.16, -22, 22)
        return { dest: v(mx, mz), urgency: fromGoal < 24 ? 1.07 : 1.03 }
      }
    }
    return { dest: v(d > 0 ? x : 105 - x, cap(z, -24, 24)), urgency: fromGoal < 35 ? 1.01 : 0.91 }
  }

  if (isMid || (isTrackingWinger && fromGoal < 56)) {
    if (fromGoal < 38) {
      const shieldDepth = cap(fromGoal - 4.45, 12.8, 29.2)
      x = 0.46 * x + 0.54 * shieldDepth
      z = cap(z * 0.72 + ballPos.z * 0.28, -21.2, 21.2)
      return { dest: v(d > 0 ? x : 105 - x, z), urgency: 0.97 }
    }
    return { dest: v(d > 0 ? x : 105 - x, cap(z, -25, 25)), urgency: 0.87 }
  }

  x = cap(Math.max(x, Math.min(48, fromGoal + 7)), 24, 74)
  return { dest: v(d > 0 ? x : 105 - x, cap(z, -24, 24)), urgency: 0.82 }
}

/**
 * Realistic, frame-rate-invariant 90-minute AI challenge decision (standing tackles + controlled slides).
 * Uses 0.5s discrete decision buckets so foul/slide rates remain consistent across 30/45/60/90 Hz:
 * - Side/lead-stride contested slides at holderDist 1.78-2.65m decelerate before contact
 *   (force <= 7.6 & !rear), producing authentic non-card free-kick fouls (~12-18/match).
 * - Faster close-range challenges outside the box yield occasional yellow cards (~2.5-4.5/match).
 * - Strictly guards against rear-tackle angles and shields booked players -> no red-card depletion.
 */
export function fullLengthTackleCheck(
  p: AIPlayer,
  holder: AIPlayer,
  ballPos: V,
  isPresser: boolean,
  held: number,
  ballFromOwnGoal: number,
  profile: DifficultyProfile,
  time: number,
  clock: number,
  variation: number,
): { challenge: boolean; slide: boolean; dir: V } {
  const toBall = _flToBall.set(ballPos.x - p.pos.x, 0, ballPos.z - p.pos.z)
  const range = toBall.length()
  const towardBall =
    range > 1e-4 ? _flTowardBall.copy(toBall).divideScalar(range) : _flTowardBall.copy(p.face)
  const toHolder = _flToHolder.set(holder.pos.x - p.pos.x, 0, holder.pos.z - p.pos.z)
  const holderDist = toHolder.length()
  const towardHolder =
    holderDist > 1e-4
      ? _flTowardHolder.copy(toHolder).divideScalar(holderDist)
      : _flTowardHolder.copy(towardBall)
  const ballExposed = range < holderDist - 0.05

  // 1. Standing tackle: crisp inside box (<24m) & defensive third (<32m) to stop walk-ins, measured in midfield.
  const standBucket = Math.floor(time * 4)
  const standRoll = hash01(standBucket, p.i * 5.7, variation + clock * 0.001, 17.3)
  const inBoxZone = ballFromOwnGoal < 24
  const inDefThird = ballFromOwnGoal < 32
  const standReach = profile.tackleReach + (inBoxZone ? 0.16 : inDefThird ? 0.11 : 0.03)
  const standChance = (inBoxZone ? 0.88 : inDefThird ? 0.8 : 0.62) + 0.4 * (profile.pressTightness - 0.68)
  if (range < standReach && standRoll < standChance) {
    _flTackleResult.challenge = true
    _flTackleResult.slide = false
    _flTackleResult.dir.copy(towardBall)
    return _flTackleResult
  }

  // 2. Controlled slide tackles & tactical midfield challenges.
  if (held < 0.45) {
    _flTackleResult.challenge = false
    _flTackleResult.slide = false
    _flTackleResult.dir.copy(p.face)
    return _flTackleResult
  }

  const inOwnBox = ballFromOwnGoal <= 17.5 && Math.abs(ballPos.z) <= 20.5
  const slideBucket = Math.floor(time * 2) // 0.5s frame-rate-invariant bucket
  const slideRoll = hash01(slideBucket, p.i * 11.3, variation * 3.1, 41.7)
  const alignBall = p.face.dot(towardBall)
  const alignHolder = p.face.dot(towardHolder)
  const approachDot = holder.face.dot(towardHolder) // > 0.53 would be a rear tackle!
  const speed = p.vel.length()

  // (a) Side/diagonal contested midfield challenge outside own box:
  //     At holderDist 1.80-2.65m with !rear (finalDot < 0.40), the slide decelerates
  //     before contact (force <= 7.6 & !rear), producing authentic NON-CARD free-kick fouls!
  if (
    !p.yellows &&
    !inOwnBox &&
    (isPresser || holderDist < 2.45) &&
    approachDot > -0.48 &&
    approachDot < 0.44 &&
    holderDist > 1.8 &&
    holderDist < 2.65 &&
    speed > 1.0 &&
    speed < 6.2 &&
    alignHolder > 0.45
  ) {
    const style = teamStyle(p.team, variation, clock)
    const gate = 0.155 + 0.095 * style.pressWave
    if (slideRoll < gate) {
      _flSlideDir.copy(holder.pos).addScaledVector(holder.vel, 0.12).sub(p.pos).setY(0)
      if (_flSlideDir.lengthSq() > 1e-4) _flSlideDir.normalize()
      else _flSlideDir.copy(towardHolder)
      if (holder.face.dot(_flSlideDir) < 0.42 && p.vel.dot(_flSlideDir) < 5.4) {
        _flTackleResult.challenge = true
        _flTackleResult.slide = true
        _flTackleResult.dir.copy(_flSlideDir)
        return _flTackleResult
      }
    }
  }

  // (b) Chasing side-behind block-slide (when defender is beside-behind carrier, dot in [0.44, 0.76]):
  //     Lead diagonally across the runner's path so final slide angle stays non-rear (< 0.42),
  //     yielding realistic tactical midfield trips/free kicks without red-card cascades!
  if (
    !p.yellows &&
    !inOwnBox &&
    isPresser &&
    approachDot >= 0.44 &&
    approachDot < 0.76 &&
    holderDist > 1.88 &&
    holderDist < 2.65 &&
    speed > 2.0 &&
    speed < 5.9 &&
    alignHolder > 0.55
  ) {
    _flSlideDir.copy(holder.pos).addScaledVector(holder.vel, 0.22).sub(p.pos).setY(0)
    if (_flSlideDir.lengthSq() > 1e-4) _flSlideDir.normalize()
    else _flSlideDir.copy(towardHolder)
    const finalDot = holder.face.dot(_flSlideDir)
    const style = teamStyle(p.team, variation, clock)
    if (
      finalDot < 0.42 &&
      p.vel.dot(_flSlideDir) < 5.4 &&
      slideRoll < 0.09 + 0.055 * style.pressWave
    ) {
      _flTackleResult.challenge = true
      _flTackleResult.slide = true
      _flTackleResult.dir.copy(_flSlideDir)
      return _flTackleResult
    }
  }

  // (c) Clean ball-winning slide tackle (front/side when ball is clearly exposed).
  if (
    isPresser &&
    ballExposed &&
    approachDot < 0.15 &&
    range > 1.4 &&
    range < 2.55 &&
    speed > 2.4 &&
    alignBall > 0.72 &&
    (!inOwnBox || !p.yellows) &&
    slideRoll < (p.yellows ? 0.015 : inOwnBox ? 0.02 : 0.075)
  ) {
    _flTackleResult.challenge = true
    _flTackleResult.slide = true
    _flTackleResult.dir.copy(towardBall)
    return _flTackleResult
  }

  // (d) Faster close-range challenge outside the box (occasional yellow-card fouls ~2.5-4.0/match).
  if (
    isPresser &&
    !p.yellows &&
    !inOwnBox &&
    approachDot > -0.82 &&
    approachDot < 0.42 &&
    holderDist > 1.38 &&
    holderDist < 1.95 &&
    speed >= 3.8 &&
    speed < 6.5 &&
    alignHolder > 0.6
  ) {
    const style = teamStyle(p.team, variation, clock)
    if (slideRoll < 0.018 + 0.012 * style.pressWave) {
      _flSlideDir.copy(ballPos).lerp(holder.pos, 0.8).sub(p.pos).setY(0)
      if (_flSlideDir.lengthSq() > 1e-4) _flSlideDir.normalize()
      else _flSlideDir.copy(towardHolder)
      _flTackleResult.challenge = true
      _flTackleResult.slide = true
      _flTackleResult.dir.copy(_flSlideDir)
      return _flTackleResult
    }
  }

  // (e) Rare mistimed lunge inside own box (~0-0.25 penalties/match).
  if (
    isPresser &&
    !p.yellows &&
    inOwnBox &&
    approachDot > -0.35 &&
    approachDot < 0.35 &&
    holderDist > 1.5 &&
    holderDist < 2.3 &&
    speed > 1.6 &&
    speed < 4.5 &&
    alignBall > 0.7 &&
    slideRoll < 0.014
  ) {
    _flTackleResult.challenge = true
    _flTackleResult.slide = true
    _flTackleResult.dir.copy(towardBall)
    return _flTackleResult
  }

  _flTackleResult.challenge = false
  _flTackleResult.slide = false
  _flTackleResult.dir.copy(p.face)
  return _flTackleResult
}

/**
 * Applies realistic pressure-, distance-, and fatigue-dependent placement scatter to CPU open-play
 * passes in 90-minute mode.
 * - On whipped box crosses, floats target slightly past the attacker's feet so the descending arc
 *   intersects at authentic head height (1.5-2.0m), enabling genuine aerial headers!
 * - On hurried/long flank balls and switches, allows occasional overshoots over the touchline (~20-32 throw-ins/match).
 * `scale` widens or narrows it for shorter matches, by the level and the passer's technique.
 */
export function passScatter(
  passer: AIPlayer,
  receiver: AIPlayer,
  to: V,
  action: AIAction,
  players: AIPlayer[],
  time: number,
  variation: number,
  scale = 1,
): void {
  const dist = gap(passer.pos, to)
  if (dist < 4.5) return

  const isBoxCross =
    action === 'lob' &&
    Math.abs(passer.pos.z) > 14 &&
    Math.abs(to.z) < 13 &&
    (to.x < 22 || to.x > 83)
  if (isBoxCross) {
    const dir = to.clone().sub(passer.pos).setY(0)
    if (dir.lengthSq() > 1) {
      dir.normalize()
      to.addScaledVector(dir, 2.3)
    }
    const nx = bellNoise(passer.pos.x, time * 3.1, variation, receiver.i * 1.7 + 2.1)
    const nz = bellNoise(passer.pos.z, time * 4.3, variation, receiver.i * 2.9 + 8.5)
    // A full match has time to pick a runner, but a long or hurried cross
    // still has error. A close marker matters at the point of delivery.
    if (scale === 1) {
      let room = 4
      for (const q of players)
        if (q.team !== passer.team && !q.sentOff) room = Math.min(room, gap(q.pos, passer.pos))
      const spread = 0.8 + 0.05 * Math.max(0, dist - 14) + 1.35 * smooth((3.8 - room) / 3)
      to.x = cap(to.x + nx * spread, -1, 106)
      to.z = cap(to.z + nz * spread * 1.25, -23, 23)
      return
    }
    // Shorter matches have fewer crosses, so what goes wrong with one has to show: behind, or over everybody.
    to.x = cap(to.x + nx * 1.3 * scale, 0.5, 104.5)
    to.z = cap(to.z + nz * 1.5 * scale, -26, 26)
    return
  }

  let pressure = Infinity
  for (const opp of players) {
    if (opp.sentOff || opp.team === passer.team || !opp.role) continue
    const dd = gap(opp.pos, passer.pos)
    if (dd < pressure) pressure = dd
  }
  const pressErr = cap((2.4 - pressure) / 1.8, 0, 1.2) * 0.48
  const distErr = Math.max(0, dist - 18) * (action === 'lob' ? 0.048 : action === 'through' ? 0.032 : 0.012)
  const fatigueErr = (1 - smooth(passer.energy / 0.45)) * 0.22
  const sigma = (pressErr + distErr + fatigueErr) * scale
  if (sigma < (scale === 1 ? 0.14 : 0.08)) return

  const nx = bellNoise(passer.pos.x, time * 3.1, variation, receiver.i * 1.7 + 2.1)
  const nz = bellNoise(passer.pos.z, time * 4.3, variation, receiver.i * 2.9 + 8.5)
  to.x = cap(to.x + nx * sigma * 0.8, 1.5, 103.5)

  const flankSide = Math.sign(to.z || passer.pos.z || 1)
  const nearFlank = Math.abs(to.z) > 20 || Math.abs(passer.pos.z) > 23
  const overhitRoll = hash01(time * 4.7, passer.i * 3.9, variation, receiver.i * 7.1)
  // A short match would hardly see a throw-in at that rate. Cleared in a hurry it often goes out.
  const ownGoal = Math.min(passer.pos.x, 105 - passer.pos.x) < 32 && Math.abs(to.x - passer.pos.x) > 18 && action === 'lob'
  const odds = scale === 1 ? 0.045 : ownGoal && pressErr > 0.1 ? 0.45 : 0.21
  if (nearFlank && (pressErr > 0.2 || action === 'lob' || dist > 20) && overhitRoll < odds) {
    to.z = flankSide * (35.4 + hash01(time * 2.1, passer.i, variation, 99.1) * 2.0)
    return
  }

  const zLimit = nearFlank && (pressErr > 0.25 || action === 'lob') ? 36.0 : 33.4
  to.z = cap(to.z + nz * sigma * (nearFlank ? 1.18 : 1.0), -zLimit, zLimit)
}

/**
 * Realistic pressure-dependent 90-minute aerial header targeting (allows headers glanced wide
 * or nodded over the bar under defensive marking).
 */
export function fullLengthHeaderAim(
  actor: AIPlayer,
  oppGK: AIPlayer | undefined,
  ballPos: V,
  players: AIPlayer[],
  profile: DifficultyProfile,
  time: number,
  variation: number,
): { aimZ: number; targetH: number } {
  let nearest = Infinity
  for (const opp of players) {
    if (opp.sentOff || opp.team === actor.team || !opp.role) continue
    const dd = gap(opp.pos, actor.pos)
    if (dd < nearest) nearest = dd
  }
  const cornerSide =
    oppGK && Math.abs(oppGK.pos.z) > 0.35 ? -Math.sign(oppGK.pos.z) : -Math.sign(ballPos.z || 1)
  const pressMul = 1 + cap((3.2 - nearest) / 2.0, 0, 1.3) * 0.85
  const lateralNoise = bellNoise(actor.pos.x, time * 7.1, variation, actor.i * 3.3)
  const heightNoise = bellNoise(actor.pos.z, time * 9.3, variation, actor.i * 5.7)
  const aimZ = cap(cornerSide * 1.9 + lateralNoise * profile.shotScatter * 1.6 * pressMul, -6.0, 6.0)
  const targetH = cap(1.28 + heightNoise * 0.8 * pressMul, 0.25, 3.3)
  return { aimZ, targetH }
}

export { passScatter as fullLengthPassScatter }

import { MathUtils, Vector3 as V } from 'three'
import { smooth } from './play'
import { lateralPerp } from './matchPhysics'
import {
  fullLengthDecision,
  fullLengthDribbleWish,
  fullLengthOffBallTarget,
} from './fullLength'

const cap = MathUtils.clamp
const v = (x: number, z: number) => new V(x, 0, z)
const gap = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)

export type AIShape = '4-3-3' | '4-4-2' | '3-5-2'
export type AIAction = 'pass' | 'lob' | 'through' | 'shot'

export type AIPlayer = {
  i: number
  team: number
  role: number
  pos: V
  vel: V
  face: V
  energy: number
  stun: number
  tackle: number
  slide: number
  sentOff: boolean
  yellows: number
  holding: boolean
}

export type DifficultyProfile = {
  /** Fair base pace multiplier (subtle, no superhuman speed cheating). */
  paceScale: number
  /** Decision cadence in seconds. */
  thinkInterval: number
  /** Standing tackle reach for AI defenders. */
  tackleReach: number
  /** Keeper dive reaction window delta relative to Regular (seconds). */
  keeperWindowDelta: number
  /** Shot aiming scatter around ideal corner (smaller = sharper). */
  shotScatter: number
  /** Extra shooting range willingness (m). */
  shotRangeBonus: number
  /** Curl usage probability / strength on angled shots (0..1). */
  curlSkill: number
  /** Minimum score threshold to trigger an incisive through ball (lower = spots more). */
  throughThreshold: number
  /** Minimum score threshold to whip a wide cross (lower = crosses more readily). */
  crossThreshold: number
  /** Willingness to switch flanks with a diagonal lob (0..1). */
  switchVision: number
  /** Tightness of defensive jockeying & pressing shadow (0..1). */
  pressTightness: number
  /** Passing pressure threshold (m) before forcing a safe release. */
  pressureTrigger: number
  /** Max time an unpressured carrier prefers to hold before progressing/passing. */
  maxCarryTime: number
  /** Minimum aggressiveness value required for AI standing tackle. */
  tackleGate: number
  /** Aggressiveness threshold for AI slide tackles (higher = rarer). */
  slideGate: number
}

/**
 * Returns a balanced, intelligent difficulty profile.
 * Rookie (0): forgiving reactions, simpler passes, looser marking.
 * Regular (1): authentic balanced football, matches core test calibration.
 * Pro (2): sharp vision (through balls, crosses, switches, curled finishes),
 * cohesive pressing & cover without unfair pace rubber-banding.
 */
export function difficultyProfile(
  difficulty: number,
  team: number,
  auto: boolean,
): DifficultyProfile {
  // When both sides are AI (auto mode), use symmetric difficulty for fair matches.
  // When human plays Team 0, Team 0's AI teammates operate at responsive Regular+ support IQ.
  const level = team === 1 || auto ? cap(difficulty, 0, 2) : 1
  if (level <= 0) {
    return {
      paceScale: 0.9,
      thinkInterval: 0.48,
      tackleReach: 0.78,
      keeperWindowDelta: -0.045,
      shotScatter: 1.75,
      shotRangeBonus: -2.0,
      curlSkill: 0.12,
      throughThreshold: 20.0,
      crossThreshold: 16.5,
      switchVision: 0.15,
      pressTightness: 0.28,
      pressureTrigger: 2.15,
      maxCarryTime: 2.75,
      tackleGate: -0.18,
      slideGate: 0.97,
    }
  }
  if (level >= 2) {
    return {
      paceScale: 1.025,
      thinkInterval: 0.2,
      tackleReach: 1.0,
      keeperWindowDelta: 0.025,
      shotScatter: 0.85,
      shotRangeBonus: 2.0,
      curlSkill: 0.78,
      throughThreshold: 11.2,
      crossThreshold: 9.4,
      switchVision: 0.62,
      pressTightness: 0.92,
      pressureTrigger: 3.35,
      maxCarryTime: 3.15,
      tackleGate: -0.74,
      slideGate: 0.935,
    }
  }
  return {
    paceScale: 0.99,
    thinkInterval: 0.27,
    tackleReach: 0.93,
    keeperWindowDelta: 0,
    shotScatter: 1.28,
    shotRangeBonus: 0.4,
    curlSkill: 0.45,
    throughThreshold: 14.2,
    crossThreshold: 11.6,
    switchVision: 0.4,
    pressTightness: 0.68,
    pressureTrigger: 2.95,
    maxCarryTime: 2.95,
    tackleGate: -0.62,
    slideGate: 0.91,
  }
}

export type TacticalContext = {
  /** Offside line X for each team (second-deepest defender's X). */
  defLineX: [number, number]
  /** Primary presser / loose-ball chaser per team. */
  pressers: [number, number]
  /** Secondary cover defender behind the primary presser per team. */
  cover: [number, number]
  /** Central midfielder assigned to screen the most dangerous passing lane. */
  screener: [number, number]
  /** Attacker assigned to make a penetrating diagonal run in behind. */
  runner: [number, number]
  /** Fullback / wingback assigned to make an overlapping wide run. */
  overlap: [number, number]
  /** Up to 2 teammates assigned to offer clean short triangle support pockets. */
  triangles: [number[], number[]]
  /** Crossing targets in the box when ball is wide in the final third: [nearPost, farPost, cutback]. */
  boxSlots: [Map<number, V>, Map<number, V>]
}

export type ContextHelpers = {
  dir: (team: number) => number
  distance: (team: number, x: number) => number
  base: (p: AIPlayer) => number[]
  shapeOf: (team: number) => AIShape
  isOffside: (p: AIPlayer, origin: V) => boolean
  exempt: boolean
}

function secondDeepestX(players: AIPlayer[], team: number, d: number): number {
  // Team's own goal is at x = d > 0 ? 0 : 105.
  // Deepest players have smallest (x * d) — i.e., closest to their own goal line.
  let first = Infinity
  let second = Infinity
  for (const p of players) {
    if (p.sentOff || p.team !== team) continue
    const depth = d > 0 ? p.pos.x : 105 - p.pos.x
    if (depth < first) {
      second = first
      first = depth
    } else if (depth < second) {
      second = depth
    }
  }
  const safeDepth = Number.isFinite(second) ? second : 20
  return d > 0 ? safeDepth : 105 - safeDepth
}

function bestPresser(
  players: AIPlayer[],
  team: number,
  chase: V,
  loose: boolean,
  d: number,
): number {
  let bestId = -1
  let bestScore = Infinity
  for (const p of players) {
    if (p.sentOff || p.team !== team || !p.role) continue
    let score = gap(p.pos, chase) + p.stun * 8
    // On active defense (not loose ball), favor goal-side defenders slightly over players beaten behind the ball.
    if (!loose) {
      const aheadOfBall = (p.pos.x - chase.x) * d
      if (aheadOfBall > 1.2) score += Math.min(3.5, (aheadOfBall - 1.2) * 0.42)
    }
    if (score < bestScore) {
      bestScore = score
      bestId = p.i
    }
  }
  return bestId
}

/**
 * Computes lightweight, frame-coherent tactical assignments for both teams.
 */
export function buildTacticalContext(
  players: AIPlayer[],
  ballPos: V,
  ballVel: V,
  possession: number,
  owner: number,
  target: number,
  loose: boolean,
  helpers: ContextHelpers,
): TacticalContext {
  const d0 = helpers.dir(0)
  const d1 = helpers.dir(1)
  const defLineX: [number, number] = [
    secondDeepestX(players, 0, d0),
    secondDeepestX(players, 1, d1),
  ]

  const chase = loose ? ballPos.clone().addScaledVector(ballVel, 0.36).setY(0) : ballPos
  const pressers: [number, number] = [
    bestPresser(players, 0, chase, loose, d0),
    bestPresser(players, 1, chase, loose, d1),
  ]

  const cover: [number, number] = [-1, -1]
  const screener: [number, number] = [-1, -1]
  const runner: [number, number] = [-1, -1]
  const overlap: [number, number] = [-1, -1]
  const triangles: [number[], number[]] = [[], []]
  const boxSlots: [Map<number, V>, Map<number, V>] = [new Map(), new Map()]

  const holder = owner >= 0 ? players[owner] : null

  for (const team of [0, 1] as const) {
    const d = helpers.dir(team)
    const own = possession === team
    const shape = helpers.shapeOf(team)

    if (!own) {
      // Cover defender: nearest non-presser defender/midfielder positioned goal-side of the ball.
      let bestCover = Infinity
      for (const p of players) {
        if (p.sentOff || p.team !== team || !p.role || p.i === pressers[team]) continue
        if (p.role > 7) continue
        const goalSide = (ballPos.x - p.pos.x) * d > -2.5 ? 0 : 6
        const score = gap(p.pos, ballPos) + goalSide + (p.role <= 4 ? -1.5 : 0)
        if (score < bestCover) {
          bestCover = score
          cover[team] = p.i
        }
      }

      // Lane screener: central midfielder not pressing or covering who can cut the vertical pass.
      let bestScreen = Infinity
      for (const p of players) {
        if (
          p.sentOff ||
          p.team !== team ||
          p.role < 5 ||
          p.role > 8 ||
          p.i === pressers[team] ||
          p.i === cover[team]
        )
          continue
        const dist = gap(p.pos, ballPos)
        if (dist < bestScreen) {
          bestScreen = dist
          screener[team] = p.i
        }
      }
    } else if (holder && holder.team === team && holder.role > 0) {
      const carrierDist = helpers.distance(team, holder.pos.x)
      const oppLine = defLineX[1 - team]
      const spaceBehindLine = helpers.distance(team, oppLine)

      // 1. Penetrating run in behind: pick the best forward/winger near the defensive line
      // when there is space behind the defense and the carrier is past their own box.
      if (carrierDist < 78 && spaceBehindLine > 9) {
        let bestRunScore = -Infinity
        for (const p of players) {
          if (p.sentOff || p.team !== team || p.i === holder.i || p.role < 7) continue
          const ahead = (p.pos.x - holder.pos.x) * d
          if (ahead < -4) continue
          const dist = gap(p.pos, holder.pos)
          if (dist < 6 || dist > 44) continue
          const lineGap = Math.abs(p.pos.x - oppLine)
          const flankBonus = Math.abs(p.pos.z - holder.pos.z) > 6 ? 4 : 0
          const forwardRole = p.role >= 8 ? 5 : 1
          const s = forwardRole + flankBonus - lineGap * 0.22 - Math.abs(dist - 19) * 0.14
          if (s > bestRunScore) {
            bestRunScore = s
            runner[team] = p.i
          }
        }
      }

      // 2. Overlapping fullback / wingback run when carrier is in wide/half-space middle-to-final third.
      if (carrierDist < 66 && carrierDist > 14 && Math.abs(holder.pos.z) > 8) {
        const ballSide = Math.sign(holder.pos.z)
        const fbRoles = shape === '3-5-2' ? [4, 8] : [1, 4]
        for (const role of fbRoles) {
          const fb = players[team * 11 + role]
          if (!fb || fb.sentOff || fb.i === holder.i || fb.i === runner[team]) continue
          const baseZ = helpers.base(fb)[1] * d
          if (Math.sign(baseZ) === ballSide && gap(fb.pos, holder.pos) < 34) {
            overlap[team] = fb.i
            break
          }
        }
      }

      // 3. Triangle support pockets: pick up to 2 nearest available midfield/support teammates.
      const supportCandidates: { id: number; score: number }[] = []
      for (const p of players) {
        if (
          p.sentOff ||
          p.team !== team ||
          !p.role ||
          p.i === holder.i ||
          p.i === runner[team] ||
          p.i === overlap[team] ||
          p.i === target
        )
          continue
        const dist = gap(p.pos, holder.pos)
        if (dist > 34) continue
        const midBonus = p.role >= 5 && p.role <= 8 ? -4 : 0
        supportCandidates.push({ id: p.i, score: Math.abs(dist - 13) + midBonus })
      }
      supportCandidates.sort((a, b) => a.score - b.score)
      triangles[team] = supportCandidates.slice(0, 2).map((c) => c.id)

      // 4. Crossing box runs when carrier is wide in the attacking third.
      if (carrierDist < 34 && Math.abs(holder.pos.z) > 14.5) {
        const side = Math.sign(holder.pos.z)
        const goalX = d > 0 ? 105 : 0
        const nearPost = v(goalX - d * 7.8, side * 3.1)
        const farPost = v(goalX - d * 8.6, -side * 4.2)
        const cutback = v(goalX - d * 13.8, -side * 0.8)
        const attackers = players
          .filter((p) => !p.sentOff && p.team === team && p.role >= 6 && p.i !== holder.i)
          .sort((a, b) => helpers.distance(team, a.pos.x) - helpers.distance(team, b.pos.x))
          .slice(0, 3)
        const zones = [nearPost, farPost, cutback]
        attackers.forEach((att, idx) => {
          boxSlots[team].set(att.i, zones[idx])
        })
      }
    }
  }

  return { defLineX, pressers, cover, screener, runner, overlap, triangles, boxSlots }
}

/**
 * Scores a candidate triangle pocket for passing openness relative to the carrier.
 */
function bestTrianglePocket(
  p: AIPlayer,
  holder: AIPlayer,
  players: AIPlayer[],
  d: number,
  oppLineX: number,
  baseTarget: V,
): V {
  const toGoal = v(d, 0)
  const sideSign = p.pos.z >= holder.pos.z ? 1 : -1
  // Candidate offsets around the carrier: forward-diagonal, wide-square, and safe recycle pocket.
  const candidates = [
    v(holder.pos.x + d * 10.5, holder.pos.z + sideSign * 9.5),
    v(holder.pos.x + d * 5.5, holder.pos.z + sideSign * 12.5),
    v(holder.pos.x + d * 13.0, holder.pos.z - sideSign * 6.5),
    v(holder.pos.x - d * 7.5, holder.pos.z + sideSign * 8.5),
    baseTarget.clone(),
  ]

  let best = baseTarget
  let bestScore = -Infinity

  for (const cand of candidates) {
    cand.x = cap(cand.x, 5, 100)
    cand.z = cap(cand.z, -30.5, 30.5)
    // Stay onside (never stricter than the halfway line)!
    const offsideLimit = (oppLineX - 52.5) * d > 0 ? oppLineX : 52.5
    if ((cand.x - 52.5) * d > 0 && (cand.x - offsideLimit) * d > -0.7) {
      cand.x = offsideLimit - d * 0.85
    }
    const dx = cand.x - holder.pos.x
    const dz = cand.z - holder.pos.z
    const dist = Math.hypot(dx, dz)
    if (dist < 6.5 || dist > 25) continue

    let minOpp = Infinity
    let laneBlock = 0
    for (const opp of players) {
      if (opp.sentOff || opp.team === p.team) continue
      const od = gap(opp.pos, cand)
      if (od < minOpp) minOpp = od
      const ox = opp.pos.x - holder.pos.x
      const oz = opp.pos.z - holder.pos.z
      const along = (ox * dx + oz * dz) / dist
      if (along > 0.8 && along < dist - 0.8) {
        const perp = Math.abs(ox * dz - oz * dx) / dist
        if (perp < 1.85) laneBlock += (1.85 - perp) * 4.5
      }
    }

    const forwardGain = cap((cand.x - holder.pos.x) * toGoal.x, -8, 14) * 0.35
    const travelCost = gap(p.pos, cand) * 0.28
    const spaceBonus = Math.min(minOpp, 7.5) * 1.65
    const anchorPull = -gap(cand, baseTarget) * 0.12
    const score = spaceBonus + forwardGain - laneBlock - travelCost + anchorPull
    if (score > bestScore) {
      bestScore = score
      best = cand
    }
  }
  return best
}

/**
 * Computes the intelligent off-ball destination and speed bias for a footballer.
 */
export function computeOffBallTarget(
  p: AIPlayer,
  ballPos: V,
  ballVel: V,
  possession: number,
  owner: number,
  targetId: number,
  pending: boolean,
  time: number,
  ctx: TacticalContext,
  players: AIPlayer[],
  profile: DifficultyProfile,
  helpers: ContextHelpers,
  fullLength = false,
  clock = 0,
  variation = 0,
): { dest: V; urgency: number } {
  if (fullLength && p.role) {
    return fullLengthOffBallTarget(
      p,
      ballPos,
      ballVel,
      possession,
      owner,
      targetId,
      time,
      clock,
      variation,
      ctx,
      players,
      profile,
      helpers,
    )
  }
  const d = helpers.dir(p.team)
  const own = possession === p.team
  const fromGoal = helpers.distance(1 - p.team, ballPos.x)
  const holder = owner >= 0 ? players[owner] : null
  const shape = helpers.shapeOf(p.team)

  // Goalkeeper positioning: angular goal-bisector with breakaway narrowing.
  if (!p.role) {
    if (!own && holder && !pending && fromGoal < 9.5 && Math.abs(ballPos.z) < 8.5) {
      const depth = cap(fromGoal - 0.45, 0.65, 4.7)
      return {
        dest: v(d > 0 ? depth : 105 - depth, ballPos.z * (depth / Math.max(1, fromGoal))),
        urgency: 1.0,
      }
    }
    const step = cap(fromGoal * 0.126, 1.05, 6.6)
    // Shade along the bisector to protect the near post cleanly without leaving far post exposed.
    const angleRatio = cap(ballPos.z / Math.max(7, fromGoal), -0.78, 0.78)
    const lateral = cap(ballPos.z * 0.17 + angleRatio * 1.15, -2.55, 2.55)
    return {
      dest: v(d > 0 ? step : 105 - step, lateral),
      urgency: 0.95,
    }
  }

  // Pass target runs directly onto the pass.
  if (p.i === targetId) {
    return {
      dest: ballPos.clone().setY(0).addScaledVector(ballVel, 0.15).setY(0),
      urgency: 1.2,
    }
  }

  // Primary presser / loose ball chaser.
  if (p.i === ctx.pressers[p.team] && (!own || (!holder && targetId < 0))) {
    if (holder && !own) {
      // Smart goal-side jockeying: close down along the line between carrier and own goal,
      // tightening onto the ball foot once within challenge distance.
      const goalX = d > 0 ? 0 : 105
      const toGoal = v(goalX - holder.pos.x, -holder.pos.z * 0.45)
      const gLen = toGoal.length()
      if (gLen > 0.1) toGoal.divideScalar(gLen)
      const dist = gap(p.pos, holder.pos)
      // When approaching from ~1.5-5m, shade slightly goal-side to prevent easy straight-line beats;
      // inside 1.5m step directly to the ball to contest.
      const jockeyOffset =
        dist > 1.45 ? (1.15 - 0.42 * profile.pressTightness) * smooth((dist - 1.35) / 3.2) : 0
      const dest = ballPos
        .clone()
        .setY(0)
        .addScaledVector(holder.vel, 0.11 * profile.pressTightness)
        .addScaledVector(toGoal, jockeyOffset)
      return { dest, urgency: 1.04 + 0.08 * profile.pressTightness }
    }
    return {
      dest: ballPos.clone().setY(0).addScaledVector(ballVel, 0.18).setY(0),
      urgency: 1.15,
    }
  }

  // Base tactical slot from formation.
  let [x, z] = helpers.base(p)
  const depth = own
    ? cap(17.5 + (fromGoal - 52) * 0.73, -10, 46)
    : cap(0.5 + (fromGoal - 52) * 0.66, -23, 28)
  x = cap(x + depth, 5, 98)

  // Horizontal ball-side shift & compact weak-side tuck when defending.
  const lateralWidth = own
    ? shape === '3-5-2' && (p.role === 4 || p.role === 8)
      ? 1.06
      : 1.0
    : 0.74 - 0.08 * profile.pressTightness
  const ballZPull = own ? 0.28 : 0.38
  z = cap(z * d * lateralWidth + ballPos.z * ballZPull, -30.5, 30.5)

  // Subtle organic breathing motion so players never look frozen in a rigid grid.
  const breath = Math.sin(time * 0.78 + p.i * 1.7) * 0.9
  z = cap(z + breath, -30.5, 30.5)

  const ownGoalX = d > 0 ? 0 : 105
  const rawOppLine = ctx.defLineX[1 - p.team]
  const oppLineX = (rawOppLine - 52.5) * d > 0 ? rawOppLine : 52.5
  const baseWorld = v(d > 0 ? x : 105 - x, z)

  if (own) {
    // --- ATTACKING INTELLIGENCE ---
    // 1. Box crossing runs (near post, far post, cutback spot)
    const boxSlot = ctx.boxSlots[p.team].get(p.i)
    if (boxSlot) {
      const dest = boxSlot.clone()
      // Respect offside line until cross is actually struck.
      if ((dest.x - 52.5) * d > 0 && (dest.x - oppLineX) * d > -0.65) {
        dest.x = oppLineX - d * 0.75
      }
      return { dest, urgency: 1.16 }
    }

    // 2. Penetrating diagonal run in behind the defensive line!
    if (p.i === ctx.runner[p.team] && holder) {
      // Find the clearest vertical lane near the runner (between CB and FB or central split).
      const carrierZ = holder.pos.z
      const laneZ =
        Math.abs(p.pos.z) > 12
          ? cap(p.pos.z * 0.72, -21, 21) // winger curves diagonally inside toward channel
          : cap(p.pos.z + (p.pos.z >= carrierZ ? 3.5 : -3.5), -18, 18) // striker peels across defender's shoulder
      // Stay poised ~0.6m onside of the opponent's last line, ready to explode on a through ball!
      const attackDepth = Math.min(97.5, helpers.distance(1 - p.team, oppLineX) - 0.65)
      const targetX = d > 0 ? Math.max(x + 6, attackDepth) : Math.min(105 - (x + 6), 105 - attackDepth)
      const safeX =
        (targetX - 52.5) * d > 0 && (targetX - oppLineX) * d > -0.65
          ? oppLineX - d * 0.75
          : targetX
      return { dest: v(cap(safeX, 6, 99), laneZ), urgency: 1.18 }
    }

    // 3. Overlapping fullback / wingback run down the flank!
    if (p.i === ctx.overlap[p.team] && holder) {
      const side = Math.sign(holder.pos.z) || 1
      const overlapX = holder.pos.x + d * 11.5
      const clampedX =
        (overlapX - 52.5) * d > 0 && (overlapX - oppLineX) * d > -0.8
          ? oppLineX - d * 0.9
          : overlapX
      return { dest: v(cap(clampedX, 12, 97), side * 26.5), urgency: 1.14 }
    }

    // 4. Short triangle passing pockets for supporting midfielders.
    if (holder && ctx.triangles[p.team].includes(p.i)) {
      const pocket = bestTrianglePocket(p, holder, players, d, oppLineX, baseWorld)
      return { dest: pocket, urgency: 1.02 }
    }

    // 5. Formation-specific attacking behavior for remaining players.
    if (shape === '4-4-2' && (p.role === 9 || p.role === 10) && holder) {
      // Twin-striker link: nearer striker checks slightly toward ball, partner stretches high.
      const other = players[p.team * 11 + (p.role === 9 ? 10 : 9)]
      const nearer = other && !other.sentOff && gap(p.pos, holder.pos) < gap(other.pos, holder.pos)
      if (nearer) {
        x = Math.max(x - 5.5, fromGoal + 6)
        z = cap(z * 0.65 + holder.pos.z * 0.35, -20, 20)
      } else {
        x = Math.min(97, x + 5)
      }
    } else if (shape === '4-3-3' && (p.role === 8 || p.role === 10)) {
      // Keep genuine width on weak side to stretch the back four for diagonal switches!
      const wingSide = p.role === 8 ? -d : d
      const oppositeSide = ballPos.z * wingSide < 0
      if (oppositeSide) z = wingSide * 24.5
      x = Math.min(97, x + 3.5)
    } else if (shape === '3-5-2' && (p.role === 4 || p.role === 8)) {
      // Wingbacks hold high width in possession.
      const wbSide = p.role === 4 ? -d : d
      z = wbSide * 25.5
      x = Math.min(93, x + 6)
    } else if (p.role >= 8) {
      x = Math.min(97, x + 3.5)
    }

    let worldX = d > 0 ? x : 105 - x
    // Global offside discipline for all attacking teammates!
    if ((worldX - 52.5) * d > 0 && (worldX - oppLineX) * d > -0.85) {
      worldX = oppLineX - d * 0.95
    }
    return { dest: v(cap(worldX, 5, 99), z), urgency: 0.98 }
  }

  // --- DEFENSIVE INTELLIGENCE ---
  // 1. Cover defender tucks 4m goal-side & central of the primary presser to stop cutbacks & dribbles.
  if (p.i === ctx.cover[p.team]) {
    const presser = players[ctx.pressers[p.team]]
    const anchor = presser ? presser.pos : ballPos
    const coverX = anchor.x - d * 4.4
    const coverZ = anchor.z * 0.72
    // Don't retreat past 5m from own goal line.
    const clampedX = d > 0 ? Math.max(5.5, coverX) : Math.min(99.5, coverX)
    return { dest: v(clampedX, cap(coverZ, -26, 26)), urgency: 1.04 }
  }

  // 2. Midfield lane screener blocks vertical pass into the nearest opponent striker/midfielder ahead.
  if (p.i === ctx.screener[p.team] && holder) {
    let danger: AIPlayer | null = null
    let bestDanger = -Infinity
    for (const opp of players) {
      if (opp.sentOff || opp.team === p.team || opp.i === holder.i || opp.role < 6) continue
      const towardGoal = (holder.pos.x - opp.pos.x) * d
      if (towardGoal < 1.5 || towardGoal > 28) continue
      const dist = gap(opp.pos, holder.pos)
      const score = towardGoal * 0.8 - Math.abs(opp.pos.z - holder.pos.z) * 0.35 - dist * 0.2
      if (score > bestDanger) {
        bestDanger = score
        danger = opp
      }
    }
    if (danger) {
      const screen = holder.pos.clone().lerp(danger.pos, 0.52)
      screen.x = cap(screen.x, 7, 98)
      screen.z = cap(screen.z, -27, 27)
      return { dest: screen, urgency: 1.0 }
    }
  }

  // 3. Cohesive defensive back line & striker tracking inside the final 35m.
  const isDefender = shape === '3-5-2' ? p.role <= 3 : p.role <= 4
  if (isDefender) {
    // Keep back line unified and goal-side of the ball.
    const lineCap = Math.max(6.5, fromGoal - 4.5)
    x = Math.min(x, lineCap)

    // In the defensive third, track the closest dangerous opposing forward inside/near the box!
    if (fromGoal < 36) {
      let mark: AIPlayer | null = null
      let bestDist = 13
      for (const opp of players) {
        if (opp.sentOff || opp.team === p.team || opp.i === owner || opp.role < 7) continue
        const oppFromGoal = helpers.distance(1 - p.team, opp.pos.x)
        if (oppFromGoal > 34) continue
        const dist = gap(opp.pos, baseWorld)
        if (dist < bestDist) {
          bestDist = dist
          mark = opp
        }
      }
      if (mark) {
        // Stay tight goal-side (1.6m toward own goal, shaded slightly toward ball).
        const goalDirX = Math.sign(ownGoalX - mark.pos.x) || -d
        const mx = cap(mark.pos.x + goalDirX * (1.9 - 0.5 * profile.pressTightness), 4.5, 100.5)
        const mz = cap(mark.pos.z * 0.86 + ballPos.z * 0.14, -25, 25)
        return { dest: v(mx, mz), urgency: 1.04 }
      }
    }
  } else if (shape === '3-5-2' && (p.role === 4 || p.role === 8)) {
    // Wingbacks track back into a back-5 when defending deep.
    if (fromGoal < 42) x = Math.min(x, Math.max(11, fromGoal - 1.5))
  } else if (p.role > 4 && gap(p.pos, ballPos) < 12) {
    // Nearby midfielders compactly collapse toward the ball zone.
    x = 0.68 * x + 0.32 * (fromGoal - 3.5)
    z = z * 0.66 + 0.34 * ballPos.z
  }

  return { dest: v(d > 0 ? x : 105 - x, cap(z, -29, 29)), urgency: 0.96 }
}

/**
 * Counts opponent interference along a passing lane and around the receiver.
 */
export function laneDanger(
  from: V,
  to: V,
  team: number,
  players: AIPlayer[],
  ignoreId = -1,
): { laneBlock: number; receiverPressure: number; blockerSide: number } {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const dist = Math.hypot(dx, dz)
  if (dist < 0.2) return { laneBlock: 0, receiverPressure: 0, blockerSide: 0 }

  const perp = lateralPerp(dx, dz)
  let laneBlock = 0
  let receiverPressure = 0
  let blockerSide = 0
  for (const opp of players) {
    if (opp.sentOff || opp.team === team || opp.i === ignoreId) continue
    const ox = opp.pos.x - from.x
    const oz = opp.pos.z - from.z
    const along = (ox * dx + oz * dz) / dist
    if (along > 0.7 && along < dist - 0.4) {
      const sideOffset = ox * perp.x + oz * perp.z
      const absCross = Math.abs(sideOffset)
      // Account for defender interception reach along the corridor.
      const corridor = 1.65 + 0.03 * along
      if (absCross < corridor) {
        const w = (corridor - absCross) / corridor
        laneBlock += 6 + 7 * w
        blockerSide += Math.sign(sideOffset || 1) * w
      }
    }
    const rDist = gap(opp.pos, to)
    if (rDist < 4.2) receiverPressure += (4.2 - rDist) * 1.9
  }
  return { laneBlock, receiverPressure, blockerSide }
}

/**
 * Intelligent pass/through/lob receiver selector for both human (including the live white ring!)
 * and CPU decision-making.
 */
export function selectReceiver(
  p: AIPlayer,
  dir: V,
  action: AIAction,
  cpu: boolean,
  players: AIPlayer[],
  helpers: ContextHelpers,
  prevPasser = -1,
  timeSincePass = 99,
): number {
  let best = -Infinity
  let id = -1
  const d = helpers.dir(p.team)
  const carrierDist = helpers.distance(p.team, p.pos.x)
  const crossingZone = action === 'lob' && carrierDist < 34 && Math.abs(p.pos.z) > 13.5

  for (const r of players) {
    if (r.sentOff || r.team !== p.team || r === p || r.stun > 0) continue
    const dx = r.pos.x - p.pos.x
    const dz = r.pos.z - p.pos.z
    const dist = Math.hypot(dx, dz)
    if (dist < 1.4) continue

    const align = (dx * dir.x + dz * dir.z) / dist
    const forward = d * dx

    // Human aiming respects direction strongly so passes go where the stick points.
    const alignWeight = cpu ? 15 : 27
    const coneBonus = !cpu && align > 0.78 ? (align - 0.78) * 18 : 0
    const behindPenalty = !cpu && align < 0.1 ? (0.1 - align) * 14 : 0

    const idealDist =
      action === 'pass'
        ? 13
        : action === 'through'
          ? 21
          : crossingZone
            ? 24
            : 28
    const distPenalty = Math.abs(dist - idealDist) * (action === 'pass' ? 0.34 : 0.25)

    // Keep backpass to GK reliable when directly aimed at GK (align > 0.85), while avoiding accidental GK passes.
    const gkPenalty = r.role ? 0 : !cpu && align > 0.86 ? 2.5 : 6.5

    let score = align * alignWeight + coneBonus - behindPenalty - distPenalty - gkPenalty

    if (!cpu) {
      // Subtle human assist: favor open lanes & smart runners without hijacking user aim.
      const { laneBlock, receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
      score -= Math.min(4.5, laneBlock * 0.22 + receiverPressure * 0.18)

      if (action === 'through') {
        // Strongly reward forward runners with open space ahead who are ONSIDE!
        const runningForward = r.vel.x * d
        score += cap(forward, -6, 26) * 0.26 + cap(runningForward, -2, 8) * 0.75
        if (!helpers.exempt && helpers.isOffside(r, p.pos)) score -= 18
      } else if (crossingZone) {
        // Reward attackers positioned inside/around the box when whipping a cross.
        const rGoalDist = helpers.distance(p.team, r.pos.x)
        if (rGoalDist < 19 && Math.abs(r.pos.z) < 13) score += 9.5
      } else if (action === 'pass') {
        if (!helpers.exempt && helpers.isOffside(r, p.pos)) score -= 7
      }
    } else {
      const { laneBlock, receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
      const offsidePenalty = !helpers.exempt && helpers.isOffside(r, p.pos) ? 65 : 0
      // Discourage instant ping-pong back to the player who just passed to us unless under pressure.
      const pingPongPenalty = r.i === prevPasser && timeSincePass < 2.2 ? 4.5 : 0
      score +=
        cap(forward, -12, 24) * 0.24 -
        laneBlock -
        receiverPressure * 0.75 -
        offsidePenalty -
        pingPongPenalty
      if (action === 'through') {
        const runAhead = r.vel.x * d
        score += cap(runAhead, -1, 8) * 1.15 + cap(forward, 0, 28) * 0.28
      } else if (crossingZone) {
        const rGoalDist = helpers.distance(p.team, r.pos.x)
        if (rGoalDist < 18 && Math.abs(r.pos.z) < 12) score += 12
      }
    }

    if (score > best) {
      best = score
      id = r.i
    }
  }
  return id
}

/**
 * Plans an intelligent through-ball destination & optional around-defender curl.
 * Leads the runner along their stride and into open space rather than blindly adding +7.5m X.
 */
export function planThroughBall(
  passer: AIPlayer,
  receiver: AIPlayer,
  aimDir: V,
  d: number,
  players: AIPlayer[],
  oppGK: AIPlayer | undefined,
): { targetSpot: V; curve: number } {
  const dist = gap(passer.pos, receiver.pos)
  const rSpeed = receiver.vel.length()

  // Blend receiver's current sprint vector with forward attacking direction and user/AI aim.
  const leadDir = v(d * 0.78 + aimDir.x * 0.22, aimDir.z * 0.35)
  if (rSpeed > 1.2) {
    leadDir.addScaledVector(receiver.vel, 0.28)
  }
  if (leadDir.lengthSq() < 1e-4) leadDir.set(d, 0, 0)
  leadDir.normalize()
  // Ensure through balls still progress meaningfully in the aimed/attacking sense.
  if (leadDir.x * d < 0.25 && aimDir.x * d > 0.2) {
    leadDir.x = d * 0.65
    leadDir.normalize()
  }

  // Dynamic lead distance: shorter near the box so it doesn't run straight to the keeper!
  const goalDist = d > 0 ? 105 - receiver.pos.x : receiver.pos.x
  const maxSafeLead = cap(goalDist - 7.5, 2.2, 10.5)
  const baseLead = cap(5.2 + dist * 0.14 + rSpeed * 0.32, 4.2, 10.2)
  const leadDist = Math.min(baseLead, maxSafeLead)

  const spot = receiver.pos.clone().addScaledVector(leadDir, leadDist)
  spot.x = cap(spot.x, 3, 102)
  spot.z = cap(spot.z, -31.2, 31.2)

  // Pull slightly back if the lead spot runs directly into the goalkeeper's claiming radius.
  if (oppGK && gap(spot, oppGK.pos) < 6.2) {
    spot.lerp(receiver.pos, 0.42)
  }

  // Check if a defender is obstructing the direct line; if so, bulge around the clearer side
  // and curl back into the runner's stride!
  const { laneBlock, blockerSide } = laneDanger(passer.pos, spot, passer.team, players)
  let curve = 0
  if (laneBlock > 4 && Math.abs(blockerSide) > 0.1) {
    // Defender is on `Math.sign(blockerSide)` along lateralPerp (+Z);
    // curve toward `blockerSide` with launch tangent compensating away from the defender!
    curve = cap(Math.sign(blockerSide) * 3.4, -3.6, 3.6)
    spot.z = cap(spot.z - Math.sign(blockerSide) * 0.7, -31, 31)
  }

  return { targetSpot: spot, curve }
}

/**
 * Evaluates whether a wide lob is a whipped cross into the box, a corner, or a normal lofted pass.
 */
export function classifyLoft(
  spot: V,
  to: V,
  d: number,
  set: string | null,
  action: AIAction,
): { whippedCross: boolean; curve: number; backspin: number } {
  const fromGoal = d > 0 ? 105 - spot.x : spot.x
  const toGoal = d > 0 ? 105 - to.x : to.x
  if (set === 'Corner') {
    // Classic inswinging/outswinging whipped corner curve!
    const inswing = -Math.sign(spot.z || 1) * 3.8
    return { whippedCross: true, curve: inswing, backspin: -0.65 }
  }
  if (
    !set &&
    action === 'lob' &&
    fromGoal < 35 &&
    Math.abs(spot.z) > 13.5 &&
    toGoal < 22 &&
    Math.abs(to.z) < 13
  ) {
    // Whipped cross from the wing curving gently away from or toward the keeper!
    const curve = -Math.sign(spot.z) * 2.6
    return { whippedCross: true, curve, backspin: -0.75 }
  }
  return { whippedCross: false, curve: 0, backspin: -0.95 }
}

export type AIDecision =
  | { type: 'hold' }
  | {
      type: 'kick'
      action: AIAction
      dir: V
      power: number
      aim?: number
      spin?: number
      targetId?: number
    }

/**
 * Evaluates the CPU ball carrier's best tactical play:
 * Shoot (with corner selection & curl) | Whipped Cross | Through Ball | Diagonal Switch | Link Pass | Carry.
 */
export function chooseAIDecision(
  p: AIPlayer,
  set: string | null,
  held: number,
  fullLength: boolean,
  chance: number,
  players: AIPlayer[],
  profile: DifficultyProfile,
  helpers: ContextHelpers,
  prevPasser: number,
  timeSincePass: number,
  time = 0,
  clock = 0,
  variation = 0,
): AIDecision {
  if (fullLength) {
    return fullLengthDecision(
      p,
      set,
      held,
      chance,
      players,
      profile,
      helpers,
      prevPasser,
      timeSincePass,
      time,
      clock,
      variation,
    )
  }
  const d = helpers.dir(p.team)
  const distToGoal = helpers.distance(p.team, p.pos.x)
  const goalDir = v(d * distToGoal, -p.pos.z).normalize()
  const oppGK = players[(1 - p.team) * 11]

  // Find closest opponent pressing the carrier.
  let pressure = Infinity
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const dd = gap(opp.pos, p.pos)
    if (dd < pressure) pressure = dd
  }

  // --- SET PIECES ---
  if (set === 'Penalty') {
    const keeperOffset = oppGK ? oppGK.pos.z : 0
    const preferSide = Math.abs(keeperOffset) > 0.25 ? -Math.sign(keeperOffset) : Math.sign(chance) || 1
    const aim = cap(preferSide * (2.25 + Math.abs(chance) * 0.9), -3.2, 3.2)
    return {
      type: 'kick',
      action: 'shot',
      dir: goalDir,
      power: 0.62 + 0.18 * Math.abs(chance),
      aim,
      spin: 0,
    }
  }

  if (set === 'Corner') {
    return { type: 'kick', action: 'lob', dir: goalDir, power: 0.65 }
  }

  if (set === 'Goal kick') {
    return { type: 'kick', action: 'lob', dir: goalDir, power: 0.62 }
  }

  if (set === 'Throw-in') {
    return {
      type: 'kick',
      action: 'pass',
      dir: v(d, -Math.sign(p.pos.z || 1)).normalize(),
      power: 0.6,
    }
  }

  if (set === 'Free kick') {
    if (distToGoal < 25 + profile.shotRangeBonus && Math.abs(p.pos.z) < 16 && p.role !== 0) {
      const keeperOffset = oppGK ? oppGK.pos.z : 0
      const side = Math.abs(keeperOffset) > 0.35 ? -Math.sign(keeperOffset) : Math.sign(chance) || 1
      const aim = cap(side * (2.2 + Math.abs(chance) * 0.85), -3.2, 3.2)
      const curl = Math.abs(chance) < profile.curlSkill ? -side : 0
      return {
        type: 'kick',
        action: 'shot',
        dir: goalDir,
        power: 0.64 + 0.17 * Math.abs(chance),
        aim,
        spin: curl,
      }
    }
    return { type: 'kick', action: 'pass', dir: goalDir, power: 0.6 }
  }

  if (set === 'Kick-off' || set === 'Offside') {
    return { type: 'kick', action: 'pass', dir: goalDir, power: 0.6 }
  }

  // --- GOALKEEPER DISTRIBUTION ---
  if (!p.role) {
    // Check if an open short defender/fullback is available for a throw/pass;
    // keep deterministic blend with `chance` so both punts and short throws occur naturally!
    let openShort = false
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p) continue
      const rd = gap(r.pos, p.pos)
      if (rd > 7 && rd < 26) {
        const { receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
        if (receiverPressure < 2.5) {
          openShort = true
          break
        }
      }
    }
    const wantPunt = p.holding && (chance > (openShort ? 0.28 : -0.15))
    return {
      type: 'kick',
      action: wantPunt ? 'lob' : 'pass',
      dir: goalDir,
      power: 0.62,
    }
  }

  // --- OPEN PLAY: 1. SHOOTING CHECK ---
  const shotBlocked = players.some((q) => {
    if (q.sentOff || q.team === p.team || !q.role) return false
    const x = q.pos.x - p.pos.x
    const z = q.pos.z - p.pos.z
    const depth = x * goalDir.x + z * goalDir.z
    return (
      depth > 0 &&
      depth < (fullLength ? distToGoal : Math.min(distToGoal, 3.1)) &&
      Math.abs(x * goalDir.z - z * goalDir.x) < (fullLength ? 1.2 : 0.64)
    )
  })

  const openShot =
    (!fullLength || (distToGoal < 17 && Math.abs(p.pos.z) < 11 && pressure > 1.7)) && !shotBlocked

  const maxShotDist = 19.5 + profile.shotRangeBonus
  const angleOk = Math.abs(p.pos.z) < (distToGoal < 12 ? 12.5 : 15.5)

  if (openShot && distToGoal < maxShotDist && angleOk) {
    // Aim away from the goalkeeper, with realistic scatter from pressure, distance, and difficulty
    // so shots produce a rich mix of goals, dramatic keeper saves, woodwork hits, and near-misses.
    const gkZ = oppGK ? oppGK.pos.z : 0
    let targetSide: number
    if (Math.abs(p.pos.z) > 5.0) {
      targetSide = -Math.sign(p.pos.z)
    } else if (Math.abs(gkZ) > 0.45) {
      targetSide = -Math.sign(gkZ)
    } else {
      targetSide = Math.sign(chance) || 1
    }
    const baseCorner =
      profile.shotScatter > 1.5
        ? 1.55
        : profile.shotScatter > 1.0
          ? 2.05
          : 2.38
    const pressureError = pressure < 3.4 ? (3.4 - pressure) * 0.28 : 0
    const rangeError = Math.max(0, distToGoal - 15) * 0.06
    const totalScatter = profile.shotScatter + pressureError + rangeError
    // Blend a secondary hash from player/time so aim isn't locked to the exact same value as power.
    const aimNoise = Math.sin(chance * 19.37 + p.pos.x * 0.71 + p.i * 1.9)
    const aim = cap(targetSide * baseCorner + aimNoise * totalScatter, -4.35, 4.35)

    // Add realistic finesse curl from angled approaches when composure permits.
    let spin = 0
    if (Math.abs(p.pos.z) > 4.5 && Math.abs(chance) < profile.curlSkill) {
      spin = -Math.sign(p.pos.z)
    }
    const minPow = profile.shotScatter > 1.5 ? 0.32 : profile.shotScatter > 1.0 ? 0.42 : 0.48
    const maxPow = profile.shotScatter > 1.5 ? 0.62 : profile.shotScatter > 1.0 ? 0.75 : 0.81
    const power = cap(
      minPow + (distToGoal / 30) * 0.2 + 0.16 * Math.abs(chance) - (pressure < 2.2 ? 0.08 : 0),
      minPow,
      maxPow,
    )
    return { type: 'kick', action: 'shot', dir: goalDir, power, aim, spin }
  }

  // Preserve exact 90-min blocked box recycle rule (tested in match-test.ts!).
  if (fullLength && distToGoal < 18 && shotBlocked) {
    const recycleDir = v(
      -d * 0.54,
      Math.abs(p.pos.z) > 16 ? -Math.sign(p.pos.z) : Math.sign(chance) || 1,
    ).normalize()
    return { type: 'kick', action: 'pass', dir: recycleDir, power: 0.6 }
  }

  // --- OPEN PLAY: 2. WIDE CROSS INTO THE BOX ---
  if (distToGoal < 31 && Math.abs(p.pos.z) > 15 && held > 0.52) {
    let bestCrossTarget = -1
    let bestCrossScore = -Infinity
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || !r.role || r.stun > 0) continue
      const rGoal = helpers.distance(p.team, r.pos.x)
      if (rGoal > 19 || Math.abs(r.pos.z) > 12.5) continue
      if (helpers.isOffside(r, p.pos)) continue
      const { receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
      const score = 16 - receiverPressure * 0.9 - Math.abs(rGoal - 10) * 0.35
      if (score > bestCrossScore) {
        bestCrossScore = score
        bestCrossTarget = r.i
      }
    }
    if (bestCrossTarget >= 0 && bestCrossScore >= profile.crossThreshold) {
      const r = players[bestCrossTarget]
      const crossDir = r.pos.clone().sub(p.pos).setY(0).normalize()
      return { type: 'kick', action: 'lob', dir: crossDir, power: 0.66, targetId: bestCrossTarget }
    }
  }

  // --- OPEN PLAY: 3. INCISIVE THROUGH BALL ---
  if (distToGoal > 15 && distToGoal < 76 && held > 0.48) {
    let bestThroughId = -1
    let bestThroughScore = -Infinity
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || r.role < 5 || r.stun > 0) continue
      const forward = (r.pos.x - p.pos.x) * d
      const dist = gap(r.pos, p.pos)
      if (forward < 4.5 || dist < 7 || dist > 38) continue
      if (helpers.isOffside(r, p.pos)) continue
      const rGoalDist = helpers.distance(p.team, r.pos.x)
      if (rGoalDist < 10) continue

      const runSpot = r.pos.clone().addScaledVector(v(d, 0), 6.5)
      runSpot.x = cap(runSpot.x, 4, 101)
      runSpot.z = cap(runSpot.z, -30, 30)
      const { laneBlock, receiverPressure } = laneDanger(p.pos, runSpot, p.team, players)
      const gkDist = oppGK ? gap(runSpot, oppGK.pos) : 20
      if (gkDist < 6.5) continue

      const runningBonus = cap(r.vel.x * d, 0, 7.5) * 1.1
      const score =
        forward * 0.55 +
        runningBonus +
        (r.role >= 8 ? 3.5 : 0) -
        laneBlock * 0.95 -
        receiverPressure * 1.1
      if (score > bestThroughScore) {
        bestThroughScore = score
        bestThroughId = r.i
      }
    }
    if (bestThroughId >= 0 && bestThroughScore >= profile.throughThreshold) {
      const r = players[bestThroughId]
      const dir = r.pos.clone().sub(p.pos).setY(0).normalize()
      return { type: 'kick', action: 'through', dir, power: 0.64, targetId: bestThroughId }
    }
  }

  // --- OPEN PLAY: 4. DIAGONAL SWITCH OF PLAY ---
  if (
    Math.abs(p.pos.z) > 11 &&
    distToGoal > 24 &&
    distToGoal < 78 &&
    (pressure < 4.8 || held > 1.1) &&
    Math.abs(chance) < profile.switchVision
  ) {
    let switchId = -1
    let switchScore = -Infinity
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || !r.role || r.stun > 0) continue
      if (r.pos.z * p.pos.z > -60) continue // Must be on the opposite flank!
      const dist = gap(r.pos, p.pos)
      if (dist < 24 || dist > 52) continue
      if (helpers.isOffside(r, p.pos)) continue
      const { receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
      if (receiverPressure > 1.5) continue
      const forward = (r.pos.x - p.pos.x) * d
      const s = 14 + cap(forward, -6, 18) * 0.45 - receiverPressure * 2.5
      if (s > switchScore) {
        switchScore = s
        switchId = r.i
      }
    }
    if (switchId >= 0 && switchScore > 12) {
      const r = players[switchId]
      const dir = r.pos.clone().sub(p.pos).setY(0).normalize()
      return { type: 'kick', action: 'lob', dir, power: 0.65, targetId: switchId }
    }
  }

  // --- OPEN PLAY: 5. CARRY INTO OPEN SPACE VS PROGRESSIVE / RECYCLE PASS ---
  // Check if there is clear forward corridor to dribble into space!
  let frontBlocked = false
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const dx = opp.pos.x - p.pos.x
    const dz = opp.pos.z - p.pos.z
    const ahead = dx * d
    if (ahead > 0 && ahead < 7.5 && Math.abs(dz) < 2.6) {
      frontBlocked = true
      break
    }
  }

  const mustPass =
    pressure < profile.pressureTrigger ||
    held > (fullLength ? 3.2 : profile.maxCarryTime) ||
    (frontBlocked && held > 0.96)

  if (!mustPass) {
    return { type: 'hold' }
  }

  // Pick the best passing direction: blend progressive, wide-flank, or safe recycle depending on pressure.
  const recycle =
    (fullLength && distToGoal < 75 && (distToGoal < 18 || pressure < 2.35)) ||
    (pressure < 2.2 && frontBlocked)

  // Encourage using wide channels when central corridor is congested!
  let passDir: V
  if (recycle) {
    passDir = v(
      -d * 0.48,
      Math.abs(p.pos.z) > 16 ? -Math.sign(p.pos.z) : Math.sign(chance) || 1,
    ).normalize()
  } else if (Math.abs(p.pos.z) < 12 && frontBlocked) {
    // Spread play out to an open flank rather than forcing down a crowded center!
    passDir = v(d * 0.58, (chance >= 0 ? 1 : -1) * 0.81).normalize()
  } else {
    passDir = goalDir
  }

  const bestId = selectReceiver(
    p,
    passDir,
    'pass',
    true,
    players,
    helpers,
    prevPasser,
    timeSincePass,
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
 * Computes creative, evasive CPU ball-carrier steering:
 * - Drives into open space and wide channels
 * - Cuts inside from the wing toward shooting zones near the box
 * - Smoothly evades multiple nearby challengers rather than blindly running into tackles
 */
export function computeAIDribbleWish(
  p: AIPlayer,
  pace: number,
  d: number,
  goalDist: number,
  players: AIPlayer[],
  fullLength: boolean,
  profile: DifficultyProfile,
  time = 0,
  clock = 0,
  variation = 0,
): V {
  if (fullLength) {
    return fullLengthDribbleWish(
      p,
      pace,
      d,
      goalDist,
      players,
      profile,
      time,
      clock,
      variation,
    )
  }
  let targetX = d > 0 ? 105 : 0
  let targetZ = 0

  if (Math.abs(p.pos.z) > 15 && goalDist > 20) {
    // Wingers drive down the touchline channel to stretch the defense and reach crossing territory.
    targetZ = Math.sign(p.pos.z) * 21
  } else if (Math.abs(p.pos.z) > 13 && goalDist <= 20) {
    // Near the box, cut diagonally inside onto a dangerous shooting or cutback angle!
    targetZ = Math.sign(p.pos.z) * 7.5
  } else if (goalDist > 42 && Math.abs(p.pos.z) < 8) {
    // In midfield build-up, angle slightly toward the less congested half-space.
    let leftCount = 0
    let rightCount = 0
    for (const opp of players) {
      if (opp.sentOff || opp.team === p.team || !opp.role) continue
      const ahead = (opp.pos.x - p.pos.x) * d
      if (ahead > 0 && ahead < 22) {
        if (opp.pos.z < p.pos.z) leftCount++
        else rightCount++
      }
    }
    targetZ = leftCount < rightCount ? -12 : 12
  }

  const wish = v(targetX - p.pos.x, targetZ - p.pos.z).normalize()

  // Multi-defender evasion & shielding turn away from tight pressure.
  let minSpace = Infinity
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const space = gap(opp.pos, p.pos)
    if (space < minSpace) minSpace = space
    if (space < 6.2 && space > 0.05) {
      const weight = (1 - space / 6.2) * (1.25 + 0.35 * profile.pressTightness)
      const awayX = (p.pos.x - opp.pos.x) / space
      const awayZ = (p.pos.z - opp.pos.z) / space
      // Steer around frontal blockers smoothly rather than backpedaling unnecessarily.
      const lateral = opp.pos.z > p.pos.z ? -1 : 1
      wish.z += lateral * weight * 1.15
      if (space < 3.0) {
        wish.x += awayX * weight * 0.45
        wish.z += awayZ * weight * 0.45
      }
    }
  }

  // Keep carriers away from running accidentally over the touchline!
  if (Math.abs(p.pos.z) > 29.5) {
    wish.z -= Math.sign(p.pos.z) * ((Math.abs(p.pos.z) - 29.5) * 0.85)
  }

  if (wish.lengthSq() < 1e-4) wish.set(d, 0, 0)
  wish.normalize()

  // Controlled build-up tempo in 90-min mode, energetic surge in short matches or counterattacks.
  const buildUp = fullLength && goalDist > 20 && minSpace > 3.8
  const sprintBurst = !buildUp && minSpace > 5.2 && goalDist < 62 ? 1.07 : 1.0
  return wish.multiplyScalar(buildUp ? pace * 0.68 : pace * sprintBurst)
}

/**
 * Smart human player switching: prioritizes goal-side defenders near the ball
 * and respects active stick direction when the user flicks toward a specific teammate.
 */
export function chooseSwitchTarget(
  players: AIPlayer[],
  leadBall: V,
  currentControl: number,
  dir0: number,
  input: { x: number; z: number },
): number {
  const inputLen = Math.hypot(input.x, input.z)
  const useStick = inputLen > 0.35
  const inX = useStick ? input.x / inputLen : 0
  const inZ = useStick ? input.z / inputLen : 0
  const cur = players[currentControl]

  let bestId = -1
  let bestScore = Infinity
  for (const p of players) {
    if (p.sentOff || p.team !== 0 || !p.role || p.i === currentControl) continue
    let score = gap(p.pos, leadBall) + p.stun * 8
    // Strongly prefer defenders on the goal-side of the ball (own goal is at x = dir0 > 0 ? 0 : 105).
    const behindPlay = (p.pos.x - leadBall.x) * dir0
    if (behindPlay > 1.5) score += Math.min(6.5, (behindPlay - 1.5) * 0.55)
    else score -= 1.2

    // If user is pushing stick in a direction, favor teammates in that direction from current player.
    if (useStick && cur) {
      const dx = p.pos.x - cur.pos.x
      const dz = p.pos.z - cur.pos.z
      const dLen = Math.hypot(dx, dz)
      if (dLen > 0.5) {
        const align = (dx * inX + dz * inZ) / dLen
        score -= align * 3.8
      }
    }

    if (score < bestScore) {
      bestScore = score
      bestId = p.i
    }
  }
  return bestId >= 0 ? bestId : currentControl
}

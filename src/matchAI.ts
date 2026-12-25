import { MathUtils, Vector3 as V } from 'three'
import {
  cornerPick, drawIdea, intentOf, mindOf, skillOf, weighted, type Character, type Dice, type Intent, type Mind, type Move, type Run,
} from './character'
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

// Module-level scratch vectors & buffers (never returned directly to callers).
const _chase = new V()
const _tmpA = new V()
const _baseWorld = new V()
const _lanePerp = new V()
const _leadDir = new V()
const _runSpot = new V()
const _triCandX = new Float64Array(5)
const _triCandZ = new Float64Array(5)
const FB_ROLES_352 = [4, 8] as const
const FB_ROLES_4 = [1, 4] as const

export { cornerRoutes, holdFor, playLike, readGame, restartWait, traitsOf } from './character'
export type { Character, Dice } from './character'

export type AIShape = '4-3-3' | '4-4-2' | '3-5-2'
export type AIAction = 'pass' | 'lob' | 'through' | 'shot'
export type TacticalMentality = 'counter' | 'balanced' | 'press'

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
  passRun?: number
  shield?: number
  /** What he is good and bad at. Without it he is an average man. */
  skill?: Character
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
  /** Seconds an ordinary defender waits, close to the ball, before he puts his foot in. */
  tackleWait: number
}

const ROOKIE_PROFILE: DifficultyProfile = Object.freeze({
  paceScale: 0.9,
  thinkInterval: 0.58,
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
  tackleWait: 0.75,
})

const REGULAR_PROFILE: DifficultyProfile = Object.freeze({
  paceScale: 0.99,
  thinkInterval: 0.38,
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
  tackleWait: 0.42,
})

/** The computer side on Regular: the same football, played a touch slower and less ruthlessly. */
const REGULAR_RIVAL: DifficultyProfile = Object.freeze({
  ...REGULAR_PROFILE,
  paceScale: 0.965,
  thinkInterval: 0.43,
  tackleReach: 0.86,
  tackleGate: -0.42,
  tackleWait: 0.5,
  keeperWindowDelta: -0.02,
  shotScatter: 1.65,
  shotRangeBonus: -1.8,
  pressTightness: 0.52,
  maxCarryTime: 3.3,
})

const PRO_PROFILE: DifficultyProfile = Object.freeze({
  paceScale: 1.025,
  thinkInterval: 0.28,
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
  tackleWait: 0.32,
})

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
  if (level <= 0) return ROOKIE_PROFILE
  if (level >= 2) return PRO_PROFILE
  if (team === 1 && !auto) return REGULAR_RIVAL
  return REGULAR_PROFILE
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
  /** Preference for earlier forward passes in the shortest formats. */
  attackTempo?: number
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

// --- Football with ideas: only when the match has dice --------------------------------------------

/** How far beyond the last line a man is, by the law: ahead of the ball, over halfway and past the defender. */
const strayed = (x: number, line: number, ballX: number, d: number) =>
  Math.min((x - line) * d, (x - ballX) * d, (x - 52.5) * d)

/**
 * How far beyond the line a man looks to whoever is about to pass. He looked up a moment ago, so a runner
 * is seen where he was then, and by the time the ball is struck he is further on. That is how a good run
 * and a late ball make an offside. `late` is how long ago he looked, in seconds.
 */
const seenBeyond = (r: AIPlayer, line: number, ballX: number, d: number, late: number) =>
  strayed(r.pos.x - r.vel.x * late, line, ballX, d)
const lookedUp = (dice: Dice) => 0.06 + 0.24 * dice.roll()

/** The line the attackers of a side have to respect: the last defender, the ball or halfway, whichever is furthest. */
function attackLine(ctx: TacticalContext, team: number, d: number, ballX: number) {
  const line = ctx.defLineX[1 - team]
  const last = d > 0 ? Math.max(line, ballX) : Math.min(line, ballX)
  return (last - 52.5) * d > 0 ? last : 52.5
}

/** Notices what has changed since the last look: a new spell of possession, a new man on the ball, a line that can step up. */
function followPlay(
  mind: Mind, ballVel: V, possession: number, owner: number, holder: AIPlayer | null, helpers: ContextHelpers, dice: Dice,
) {
  if (mind.possession !== possession) {
    mind.possession = possession
    mind.runs[0].until = mind.runs[1].until = -9
    mind.runs[0].called = mind.runs[1].called = -1
    mind.box[0].until = mind.box[1].until = -9
    if (possession === 0 || possession === 1) drawIdea(mind, possession, dice)
  }
  if (owner !== mind.carrier) mind.carrier = -1
  if (possession !== 0 && possession !== 1) return
  // The ball goes backwards or its owner turns away: the other back line comes up together.
  const d = helpers.dir(possession)
  const back = holder ? holder.vel.x * d < -1.6 && holder.face.x * d < -0.3 : owner < 0 && ballVel.x * d < -6
  if (back && mind.now - mind.step[1 - possession] > 6) mind.step[1 - possession] = mind.now
}

/** The runner keeps his run for a while instead of handing it to whoever looks best this instant. */
function pickRunner(
  mind: Mind, players: AIPlayer[], holder: AIPlayer, team: number, d: number, oppLine: number, dice: Dice, tempo: number,
): number {
  const run = mind.runs[team]
  const was = run.who >= 0 ? players[run.who] : null
  if (
    was && was.team === team && was !== holder && mind.now < run.until && !was.sentOff && was.stun <= 0 &&
    gap(was.pos, holder.pos) < 44
  )
    return run.who
  let best = -Infinity
  let id = -1
  for (const p of players) {
    if (p.sentOff || p.team !== team || p === holder || p.role < 7 || p.stun > 0) continue
    const ahead = (p.pos.x - holder.pos.x) * d
    const dist = gap(p.pos, holder.pos)
    if (ahead < -4 || dist < 6 || dist > 44) continue
    const s = (p.role >= 8 ? 5 : 1) + (Math.abs(p.pos.z - holder.pos.z) > 6 ? 4 : 0) - Math.abs(p.pos.x - oppLine) * 0.45 -
      Math.abs(dist - 19) * 0.14 + 2.5 * dice.bell() - (p.i === run.who ? 4 : 0)
    if (s > best) {
      best = s
      id = p.i
    }
  }
  run.who = id
  run.called = -1
  if (id < 0) return -1
  const p = players[id]
  const { direct, width } = mind.style[team]
  run.kind = (['behind', 'short', 'across', 'drag'] as const)[
    weighted([0.4 + 0.24 * direct + 0.35 * tempo, 0.2, 0.22, 0.04 + 0.14 * width], dice.roll())]
  run.start = mind.now
  run.go = -1
  run.held = false
  run.wait = run.kind === 'behind' ? 0.25 + 0.5 * dice.roll()
    : run.kind === 'short' ? 0.9 + 0.35 * dice.roll()
      : run.kind === 'across' ? 1.2 + 0.4 * dice.roll()
        : 1.6 + 0.6 * dice.roll()
  // Signal the diagonal run earlier. The runner still checks the
  // offside line and uses his normal acceleration and stride.
  run.wait *= 1 - 0.3 * tempo
  run.until = mind.now + run.wait + (run.kind === 'drag' ? 0.5 : 2.5) + 0.7 * dice.roll()
  const away = p.pos.z >= holder.pos.z ? 1 : -1
  if (run.kind === 'short') {
    const near = Math.max(1, gap(p.pos, holder.pos))
    const come = Math.min(6 + 2 * dice.roll(), near - 5)
    run.x = p.pos.x + ((holder.pos.x - p.pos.x) / near) * come
    run.z = p.pos.z + ((holder.pos.z - p.pos.z) / near) * come
  } else {
    run.x = p.pos.x
    run.z = run.kind === 'drag' ? (Math.sign(p.pos.z) || away) * (22 + 4 * dice.roll())
      : run.kind === 'across' ? cap(p.pos.z - (Math.sign(p.pos.z) || away) * (9 + 4 * dice.roll()), -17, 17)
        : Math.abs(p.pos.z) > 12 ? cap(p.pos.z * 0.7, -21, 21) : cap(p.pos.z + away * 3.5 + 2 * dice.bell(), -18, 18)
  }
  // Most runs are checked in time. Some are level, and now and then somebody has gone too soon.
  const luck = dice.roll()
  run.nerve = luck < 0.58 ? -0.5 + 0.55 * dice.roll() : (luck < 0.88 ? 0.6 + 0.7 * dice.roll() : 1.3 + 0.9 * dice.roll()) * (team ? 1 : 0.6)
  return id
}

/**
 * Where a run is now. He waits short of the line and drifts, goes when the man on the ball can see him,
 * checks if nothing comes, and once the ball is on its way he runs straight through.
 */
function runTarget(
  mind: Mind, p: AIPlayer, holder: AIPlayer | null, line: number, d: number, pending: boolean, players: AIPlayer[],
  profile: DifficultyProfile, dest: V,
): number {
  const run = mind.runs[p.team]
  const age = mind.now - run.start
  const played = pending || !holder || run.called === holder.i
  if (run.go < 0 && age < run.wait && run.kind !== 'behind' && !played) {
    if (run.kind === 'short') dest.set(run.x, 0, run.z)
    else dest.set(line - d * (run.kind === 'drag' ? 2.4 : 1.4), 0, run.z)
    return run.kind === 'across' ? 1.02 : 0.96
  }
  if (run.kind === 'drag' && !played) {
    dest.set(line - d * 1.6, 0, run.z)
    return 0.84
  }
  if (run.go < 0) {
    // One who came short or went across turns and goes. The others wait to be seen.
    let ready = played || run.kind !== 'behind' || age > run.wait + 0.9
    if (!ready && age > run.wait && holder && holder.face.x * d > 0.5) {
      ready = true
      for (const q of players)
        if (q.team !== p.team && q.role && !q.sentOff && gap(q.pos, holder.pos) < 3) ready = false
    }
    if (!ready) {
      // On the last man's shoulder, drifting. If he is short of it he gets there first.
      dest.set(line - d * 2.4, 0, cap(p.pos.z + (p.pos.z >= run.z ? 2 : -2), -26, 26))
      return 0.62 + 0.42 * smooth(((line - p.pos.x) * d - 5) / 5)
    }
    run.go = mind.now
  }
  if (run.kind === 'short') run.z = cap(run.z, -20, 20)
  if (played) {
    dest.set(line + d * 9, 0, run.z)
    return 1.22
  }
  // He has to start stopping before he gets there. As a rule the line is dropping back in front of him.
  const speed = Math.max(0, p.vel.x * d)
  const over = (p.pos.x - line) * d + (speed * speed) / 60 + 0.06 * speed
  const nerve = run.nerve > 0 ? run.nerve * (profile.thinkInterval > 0.5 ? 1.3 : profile.thinkInterval < 0.3 ? 0.7 : 1) : run.nerve
  if (over > nerve) run.held = true
  if (!run.held) {
    dest.set(line + d * 3, 0, run.z)
    return 1.22
  }
  dest.set(line - d * 1.5, 0, run.z)
  return 0.95
}

/** Four ways of filling the box: [depth, width] of the first, second and third man, width towards the ball. */
const boxSets = [
  [7.8, 3.1, 8.6, -4.2, 13.8, -0.8],
  [5.6, 3.4, 9.4, -4.8, 11.4, 0.2],
  [6.6, -3.4, 9, -6.2, 12.6, 3.4],
  [12.4, 3.8, 13.6, -2.6, 9.2, -5.4],
] as const

/** Who goes where when a cross is on. It is settled once and seen through until the ball has come in. */
function fillBox(
  mind: Mind, team: number, side: number, goalX: number, d: number, ids: readonly [number, number, number], dice: Dice, slots: Map<number, V>,
) {
  const box = mind.box[team]
  if (mind.now > box.until) {
    box.set = Math.floor(dice.roll() * boxSets.length) % boxSets.length
    box.swap = dice.roll() < 0.4
    for (let k = 0; k < 6; k++) box.jitter[k] = 0.8 * dice.bell()
  }
  // The same three men keep the same three places, even when one overtakes another.
  const same = mind.now <= box.until && box.who.every((id) => ids.includes(id))
  box.until = mind.now + 1.6
  const set = boxSets[box.set]
  for (let k = 0; k < 3; k++) {
    const place = box.swap && k < 2 ? 1 - k : k
    if (!same) box.who[k] = ids[k]
    box.x[k] = goalX - d * Math.max(4.5, set[place * 2] + box.jitter[place * 2])
    box.z[k] = side * (set[place * 2 + 1] + box.jitter[place * 2 + 1])
    if (box.who[k] >= 0) slots.set(box.who[k], v(box.x[k], box.z[k]))
  }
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
  dice?: Dice,
): TacticalContext {
  const d0 = helpers.dir(0)
  const d1 = helpers.dir(1)
  const defLineX: [number, number] = [
    secondDeepestX(players, 0, d0),
    secondDeepestX(players, 1, d1),
  ]

  const chase = loose
    ? _chase.set(ballPos.x + ballVel.x * 0.36, 0, ballPos.z + ballVel.z * 0.36)
    : ballPos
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
  const mind = dice ? mindOf(dice) : null
  if (mind) followPlay(mind, ballVel, possession, owner, holder, helpers, dice!)

  for (let team = 0; team < 2; team++) {
    const d = team === 0 ? d0 : d1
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
        if (mind) runner[team] = pickRunner(mind, players, holder, team, d, oppLine, dice!, helpers.attackTempo ?? 0)
        else for (const p of players) {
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
        const fbRoles = shape === '3-5-2' ? FB_ROLES_352 : FB_ROLES_4
        for (let k = 0; k < fbRoles.length; k++) {
          const fb = players[team * 11 + fbRoles[k]]
          if (!fb || fb.sentOff || fb.i === holder.i || fb.i === runner[team]) continue
          const baseZ = helpers.base(fb)[1] * d
          if (Math.sign(baseZ) === ballSide && gap(fb.pos, holder.pos) < 34) {
            overlap[team] = fb.i
            break
          }
        }
      }

      // 3. Triangle support pockets: pick up to 2 nearest available midfield/support teammates.
      let s1Id = -1
      let s1Score = Infinity
      let s2Id = -1
      let s2Score = Infinity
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
        const sc = Math.abs(dist - 13) + midBonus
        if (sc < s1Score) {
          s2Score = s1Score
          s2Id = s1Id
          s1Score = sc
          s1Id = p.i
        } else if (sc < s2Score) {
          s2Score = sc
          s2Id = p.i
        }
      }
      const tri = triangles[team]
      if (s1Id >= 0) tri.push(s1Id)
      if (s2Id >= 0) tri.push(s2Id)

      // 4. Crossing box runs when carrier is wide in the attacking third.
      if (carrierDist < 34 && Math.abs(holder.pos.z) > 14.5) {
        const side = Math.sign(holder.pos.z)
        const goalX = d > 0 ? 105 : 0
        let a1Id = -1
        let a1D = Infinity
        let a2Id = -1
        let a2D = Infinity
        let a3Id = -1
        let a3D = Infinity
        for (const p of players) {
          if (p.sentOff || p.team !== team || p.role < 6 || p.i === holder.i) continue
          const ad = helpers.distance(team, p.pos.x)
          if (ad < a1D) {
            a3D = a2D
            a3Id = a2Id
            a2D = a1D
            a2Id = a1Id
            a1D = ad
            a1Id = p.i
          } else if (ad < a2D) {
            a3D = a2D
            a3Id = a2Id
            a2D = ad
            a2Id = p.i
          } else if (ad < a3D) {
            a3D = ad
            a3Id = p.i
          }
        }
        const slots = boxSlots[team]
        if (mind) fillBox(mind, team, side, goalX, d, [a1Id, a2Id, a3Id], dice!, slots)
        else {
          if (a1Id >= 0) slots.set(a1Id, v(goalX - d * 7.8, side * 3.1))
          if (a2Id >= 0) slots.set(a2Id, v(goalX - d * 8.6, -side * 4.2))
          if (a3Id >= 0) slots.set(a3Id, v(goalX - d * 13.8, -side * 0.8))
        }
      }
    } else if (mind && owner < 0 && target >= 0) {
      // The ball is in the air. Whoever was on his way keeps going.
      const run = mind.runs[team]
      if (run.who >= 0 && run.go >= 0 && mind.now < run.until) runner[team] = run.who
      const box = mind.box[team]
      if (mind.now < box.until)
        for (let k = 0; k < 3; k++) if (box.who[k] >= 0) boxSlots[team].set(box.who[k], v(box.x[k], box.z[k]))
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
  spread = 1,
): V {
  const hx = holder.pos.x
  const hz = holder.pos.z
  const px = p.pos.x
  const pz = p.pos.z
  const bx = baseTarget.x
  const bz = baseTarget.z
  const sideSign = pz >= hz ? 1 : -1

  // Candidate offsets around the carrier: forward-diagonal, wide-square, and safe recycle pocket.
  _triCandX[0] = hx + d * 10.5 * spread
  _triCandZ[0] = hz + sideSign * 9.5 * spread
  _triCandX[1] = hx + d * 5.5 * spread
  _triCandZ[1] = hz + sideSign * 12.5 * spread
  _triCandX[2] = hx + d * 13.0 * spread
  _triCandZ[2] = hz - sideSign * 6.5 * spread
  _triCandX[3] = hx - d * 7.5 * spread
  _triCandZ[3] = hz + sideSign * 8.5 * spread
  _triCandX[4] = bx
  _triCandZ[4] = bz

  const effectiveLine = d > 0 ? Math.max(oppLineX, hx) : Math.min(oppLineX, hx)
  const offsideLimit = (effectiveLine - 52.5) * d > 0 ? effectiveLine : 52.5
  let bestX = bx
  let bestZ = bz
  let bestScore = -Infinity

  for (let c = 0; c < 5; c++) {
    let cx = cap(_triCandX[c], 5, 100)
    const cz = cap(_triCandZ[c], -30.5, 30.5)
    // Stay onside (never stricter than the halfway line)!
    if ((cx - 52.5) * d > 0 && (cx - offsideLimit) * d > -0.7) {
      cx = offsideLimit - d * 0.85
    }
    const dx = cx - hx
    const dz = cz - hz
    const distSq = dx * dx + dz * dz
    if (distSq < 42.25 || distSq > 625) continue
    const dist = Math.sqrt(distSq)
    const invDist = 1 / dist

    let minOppSq = Infinity
    let laneBlock = 0
    for (let i = 0; i < players.length; i++) {
      const opp = players[i]
      if (opp.sentOff || opp.team === p.team) continue
      const odx = opp.pos.x - cx
      const odz = opp.pos.z - cz
      const odSq = odx * odx + odz * odz
      if (odSq < minOppSq) minOppSq = odSq
      const ox = opp.pos.x - hx
      const oz = opp.pos.z - hz
      const along = (ox * dx + oz * dz) * invDist
      if (along > 0.8 && along < dist - 0.8) {
        const perp = Math.abs(ox * dz - oz * dx) * invDist
        if (perp < 1.85) laneBlock += (1.85 - perp) * 4.5
      }
    }

    const minOpp = minOppSq < 56.25 ? Math.sqrt(minOppSq) : 7.5
    const forwardGain = cap(dx * d, -8, 14) * 0.35
    const travelCost = Math.hypot(px - cx, pz - cz) * 0.28
    const spaceBonus = minOpp * 1.65
    const anchorPull = -Math.hypot(cx - bx, cz - bz) * 0.12
    const score = spaceBonus + forwardGain - laneBlock - travelCost + anchorPull
    if (score > bestScore) {
      bestScore = score
      bestX = cx
      bestZ = cz
    }
  }
  return v(bestX, bestZ)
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
  mentality: TacticalMentality = 'balanced',
  dice?: Dice,
): { dest: V; urgency: number } {
  const mind = dice && variation !== 0 ? mindOf(dice) : null
  if (mind) {
    mind.now = time
    // The man making the run. The one the ball is meant for, or who belongs in the box, has other things to do.
    if (
      p.role && possession === p.team && p.i === ctx.runner[p.team] && p.i !== targetId &&
      !((p.passRun ?? 0) > 0) && !ctx.boxSlots[p.team].has(p.i)
    ) {
      const way = helpers.dir(p.team)
      const man = owner >= 0 ? players[owner] : null
      const dest = new V()
      const urgency = runTarget(mind, p, man, attackLine(ctx, p.team, way, (man ? man.pos : ballPos).x), way, pending, players, profile, dest)
      dest.x = cap(dest.x, 6, 99)
      return { dest, urgency }
    }
  }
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
      mentality,
    )
  }
  const d = helpers.dir(p.team)
  const own = possession === p.team
  const fromGoal = helpers.distance(1 - p.team, ballPos.x)
  const holder = owner >= 0 ? players[owner] : null
  const shape = helpers.shapeOf(p.team)

  // Goalkeeper positioning: angular goal-bisector with 1v1 breakaway angle narrowing.
  if (!p.role) {
    if (!own && holder && !pending && fromGoal < 16.5 && Math.abs(ballPos.z) < 14.5) {
      // A recovering defender behind the runner, or on the far side of
      // the box, cannot cover the route from the ball to the near post.
      let covered = false
      for (const def of players) {
        if (def.sentOff || def.stun || def.team !== p.team || !def.role) continue
        const depth = helpers.distance(1 - p.team, def.pos.x)
        if (depth > fromGoal + 0.25) continue
        const laneZ = ballPos.z * cap(depth / Math.max(fromGoal, 1), 0, 1)
        if (Math.abs(def.pos.z - laneZ) < 2.35) {
          covered = true
          break
        }
      }
      if (!covered) {
        // Narrow the angle for an exposed runner. An attacker closing
        // on goal should never make the keeper *back up* to his line.
        const incoming = -d * holder.vel.x
        const facingGoal = Math.abs(ballPos.z + holder.vel.z * 0.55) < 5.2
        const close = fromGoal < 6.5 && Math.abs(ballPos.z) < 5.5
        const attack = close || (facingGoal && incoming > 1.55 && fromGoal < 14)
        if (attack) {
          const depth = cap(fromGoal - 0.38, 0.6, 6.3)
          const line = cap(depth / Math.max(0.7, fromGoal), 0, 1)
          const lateral = ballPos.z * line
          return { dest: v(d > 0 ? depth : 105 - depth, lateral), urgency: 1.2 }
        }
        const depth = cap(fromGoal * 0.3, 2.0, 4.5)
        const lateral = cap(ballPos.z * (depth / Math.max(2, fromGoal)), -2.6, 2.6)
        return {
          dest: v(d > 0 ? depth : 105 - depth, lateral),
          urgency: 1.0,
        }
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
      dest: v(ballPos.x + ballVel.x * 0.15, ballPos.z + ballVel.z * 0.15),
      urgency: 1.2,
    }
  }

  // Primary presser / loose ball chaser.
  if (p.i === ctx.pressers[p.team] && (!own || (!holder && targetId < 0))) {
    if (holder && !own) {
      // Zone-aware goal-side containment & jockeying:
      // - Deep in opponent's defensive third (outside touchline traps): shadow from 3.0-4.6m calmly
      // - In midfield: hold 1.8-2.5m goal-side jockeying cushion vs slow/facing-up carriers,
      //   closing down aggressively on sprints, turns toward goal, or final-third entries (<30m).
      const goalX = d > 0 ? 0 : 105
      _tmpA.set(goalX - holder.pos.x, 0, -holder.pos.z * 0.45)
      const gLen = _tmpA.length()
      if (gLen > 0.1) _tmpA.divideScalar(gLen)
      const dist = gap(p.pos, holder.pos)
      const holderSpeed = Math.hypot(holder.vel.x, holder.vel.z)
      const towardOwnGoal = holder.vel.x * -d
      const facingOwnGoal = holder.face.x * -d
      const sprintDrive = smooth((holderSpeed - 4.4) / 1.35)
      const turnDrive =
        holderSpeed > 2.2 && towardOwnGoal > 2.3 ? smooth((towardOwnGoal - 2.3) / 2.0) : 0
      const closeDownDrive = Math.max(sprintDrive, turnDrive)
      const pressStyle = mind ? 0.2 * (mind.style[p.team].press - 0.5) : 0
      const pressTight =
        mentality === 'balanced'
          ? profile.pressTightness + pressStyle
          : cap(profile.pressTightness + pressStyle + (mentality === 'press' ? 0.22 : -0.22), 0.1, 1.15)
      const pressUrgBoost = mentality === 'press' ? 0.07 : mentality === 'counter' ? -0.05 : 0
      const closeUrgency = 1.04 + 0.08 * pressTight + Math.max(0, pressUrgBoost)

      // Zone 1: Opponent deep build-up (>66m from our goal, outside wide touchline traps)
      const deepZoneTrigger = mentality === 'press' ? 82 : mentality === 'counter' ? 50 : 66
      const deepBuildUp = fromGoal > deepZoneTrigger && Math.abs(holder.pos.z) < 23.5
      if (deepBuildUp && closeDownDrive < 0.85) {
        const baseShadow =
          4.6 - 1.55 * pressTight + (mentality === 'counter' ? 0.85 : mentality === 'press' ? -0.45 : 0)
        const shadowGap = Math.max(1.4, baseShadow) * (1 - closeDownDrive * 0.55)
        const containUrgency = 0.76 + 0.08 * pressTight + pressUrgBoost
        return {
          dest: v(
            cap(holder.pos.x + _tmpA.x * shadowGap, 4, 101),
            cap(holder.pos.z + _tmpA.z * shadowGap, -32, 32),
          ),
          urgency: containUrgency * (1 - closeDownDrive) + closeDownDrive * closeUrgency,
        }
      }

      // Zone 2: Midfield jockeying (>=30m from our goal)
      if (fromGoal >= 30) {
        const faceThreat = facingOwnGoal > 0.72 && holderSpeed > 2.7 ? 0.65 : 0
        const midfieldDrive = Math.max(
          smooth((holderSpeed - 4.2) / 0.9),
          turnDrive,
          faceThreat,
        )
        const calmCushion =
          2.5 - 0.68 * pressTight + (mentality === 'counter' ? 0.45 : mentality === 'press' ? -0.35 : 0)
        const tightJockey =
          dist > 1.45 ? (1.1 - 0.4 * pressTight) * smooth((dist - 1.35) / 3.0) : 0
        const jockeyOffset =
          Math.max(0.8, calmCushion) * (1 - midfieldDrive) + Math.max(0, tightJockey) * midfieldDrive
        const lead = 0.11 * pressTight * midfieldDrive
        const jockeyUrgency = 0.84 + 0.08 * pressTight + pressUrgBoost
        return {
          dest: v(
            ballPos.x + holder.vel.x * lead + _tmpA.x * jockeyOffset,
            ballPos.z + holder.vel.z * lead + _tmpA.z * jockeyOffset,
          ),
          urgency: jockeyUrgency * (1 - midfieldDrive) + closeUrgency * midfieldDrive,
        }
      }

      // Zone 3: Defensive third (<30m) — aggressive goal-side closing & stepping to the ball.
      const inBoxZone = fromGoal < 24
      const jockeyOffset =
        dist > 1.35
          ? Math.max(0, (inBoxZone ? 0.85 : 1.15) - 0.42 * pressTight) * smooth((dist - 1.25) / 3.0)
          : 0
      const lead = (inBoxZone ? 0.13 : 0.11) * pressTight
      return {
        dest: v(
          ballPos.x + holder.vel.x * lead + _tmpA.x * jockeyOffset,
          ballPos.z + holder.vel.z * lead + _tmpA.z * jockeyOffset,
        ),
        urgency: inBoxZone ? closeUrgency + 0.04 : closeUrgency,
      }
    }
    return {
      dest: v(ballPos.x + ballVel.x * 0.18, ballPos.z + ballVel.z * 0.18),
      urgency: 1.15,
    }
  }

  // Base tactical slot from formation.
  let [x, z] = helpers.base(p)
  const lineShift = mentality === 'press' ? 7 : mentality === 'counter' ? -7 : 0
  const depth = own
    ? mentality === 'balanced'
      ? cap(17.5 + (fromGoal - 52) * 0.73, -10, 46)
      : cap(17.5 + (mentality === 'press' ? 4 : -2) + (fromGoal - 52) * 0.73, -10, 48)
    : mentality === 'balanced'
      ? cap(0.5 + (fromGoal - 52) * 0.66, -23, 28)
      : cap(0.5 + lineShift + (fromGoal - 52) * 0.66, -28, 35)
  // Some sides defend higher up than others, and a back line steps out when the ball goes back.
  const style = mind ? mind.style[p.team] : null
  const lift = style && !own ? 5 * (style.press - 0.5) : 0
  const stepOut = mind && !own && fromGoal > 30 && time - mind.step[p.team] < 1.2 ? 2.5 : 0
  x = cap(x + depth + lift, 5, 98)

  // Horizontal ball-side shift & compact weak-side tuck when defending.
  // Reduced attacking ballZPull (0.18) preserves genuine weak-side width for switches of play.
  const lateralWidth = own
    ? shape === '3-5-2' && (p.role === 4 || p.role === 8)
      ? 1.06
      : 1.0
    : 0.74 - 0.08 * profile.pressTightness
  const ballZPull = own ? 0.18 : 0.38
  z = cap(z * d * lateralWidth * (style && own ? 1 + 0.16 * (style.width - 0.5) : 1) + ballPos.z * ballZPull, -30.5, 30.5)

  // Subtle organic breathing motion so players never look frozen in a rigid grid.
  const breath = Math.sin(time * 0.78 + p.i * 1.7) * 0.9
  z = cap(z + breath, -30.5, 30.5)

  const ownGoalX = d > 0 ? 0 : 105
  const rawOppLine = ctx.defLineX[1 - p.team]
  const refBallX = holder ? holder.pos.x : ballPos.x
  const effectiveOppLine = d > 0 ? Math.max(rawOppLine, refBallX) : Math.min(rawOppLine, refBallX)
  const oppLineX = (effectiveOppLine - 52.5) * d > 0 ? effectiveOppLine : 52.5
  _baseWorld.set(d > 0 ? x : 105 - x, 0, z)
  const distBall = gap(p.pos, ballPos)
  const ballSpeedSq = ballVel.x * ballVel.x + ballVel.z * ballVel.z

  if (own) {
    // --- ATTACKING INTELLIGENCE ---
    // 0. Give-and-go (1-2 wall pass): passer sprints forward into an open pocket behind the defense!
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
      return { dest: v(cap(safeX, 6, 99), pocketZ), urgency: 1.12 }
    }

    // 1. Box crossing runs (near post, far post, cutback spot)
    const boxSlot = ctx.boxSlots[p.team].get(p.i)
    if (boxSlot) {
      let destX = boxSlot.x
      // Respect offside line until cross is actually struck.
      if ((!mind || holder) && (destX - 52.5) * d > 0 && (destX - oppLineX) * d > -0.65) {
        destX = oppLineX - d * 0.75
      }
      return { dest: v(destX, boxSlot.z), urgency: mind ? 1.08 + 0.03 * (p.i % 4) : 1.14 }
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
      return { dest: v(cap(safeX, 6, 99), laneZ), urgency: mentality === 'counter' ? 1.22 : 1.14 }
    }

    // 3. Overlapping fullback / wingback run down the flank!
    if (p.i === ctx.overlap[p.team] && holder) {
      const side = Math.sign(holder.pos.z) || 1
      const overlapX = holder.pos.x + d * 11.5
      const clampedX =
        (overlapX - 52.5) * d > 0 && (overlapX - oppLineX) * d > -0.8
          ? oppLineX - d * 0.9
          : overlapX
      return { dest: v(cap(clampedX, 12, 97), side * 26.5), urgency: 1.1 }
    }

    // 4. Short triangle passing pockets for supporting midfielders.
    const tris = ctx.triangles[p.team]
    if (holder && tris.length > 0 && (tris[0] === p.i || tris[1] === p.i)) {
      const pocket = bestTrianglePocket(p, holder, players, d, oppLineX, _baseWorld, mind ? mind.ideas[p.team].spread : 1)
      const pocketDist = gap(p.pos, pocket)
      return { dest: pocket, urgency: 0.86 + 0.1 * smooth((pocketDist - 3) / 8) }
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
      if (oppositeSide) {
        // Offer the early switch, then tuck into the far channel while
        // the carrier advances. Leave the touchline for an overlap.
        const tuck = (helpers.attackTempo ?? 0) * smooth((fromGoal - 48) / 21)
        z = wingSide * (25 - 12 * tuck)
      }
      x = Math.min(97, x + 3.5)
    } else if (shape === '3-5-2' && (p.role === 4 || p.role === 8)) {
      // Wingbacks hold high width in possession.
      const wbSide = p.role === 4 ? -d : d
      z = wbSide * 26.0
      x = Math.min(93, x + 6)
    } else if (p.role >= 8) {
      x = Math.min(97, x + 3.5)
    }

    if (mentality === 'press' && p.role >= 5 && p.role <= 7) {
      x = Math.min(94, x + 4)
    } else if (mentality === 'counter' && p.role >= 8 && fromGoal < 70) {
      x = Math.min(97.5, x + 7)
    }

    if (mind && holder && p.role > 7) {
      // Forwards play on the shoulder of the last man, so that there is somebody to run in behind.
      const last = Math.min(d > 0 ? oppLineX : 105 - oppLineX, fromGoal + 40)
      const spearhead = p.role === 9 || (shape !== '4-3-3' && p.role === 10)
      if (last > x) x += (last - x) * (spearhead ? 0.8 : 0.4)
    }

    let worldX = d > 0 ? x : 105 - x
    // Global offside discipline for all attacking teammates!
    // With ideas of their own the forwards do not all stand on the same line.
    const shy = mind && p.role > 6 ? Math.max(-0.35, mind.edge[p.i]) : 0
    if ((worldX - 52.5) * d > 0 && (worldX - oppLineX) * d > -0.85 - shy) {
      worldX = oppLineX - d * (0.95 + shy)
    }
    const clampedX = cap(worldX, 5, 99)
    const distDest = Math.hypot(clampedX - p.pos.x, z - p.pos.z)
    const fastTransition = ballSpeedSq > 110 && p.role >= 6
    const inFinalThird = 105 - fromGoal < 32
    let urgency: number
    if (mentality === 'counter' && p.role >= 8 && fromGoal < 70) {
      urgency = 1.12
    } else if (fastTransition) {
      urgency = 0.96
    } else if (distBall > 15) {
      // Off-ball jog/walk tier when holding shape or shifting far from the ball
      urgency =
        p.role <= 4
          ? 0.62 + 0.1 * smooth((distDest - 4) / 14)
          : 0.66 + 0.12 * smooth((distDest - 4) / 14)
    } else if (inFinalThird && p.role >= 7) {
      urgency = 0.84 + 0.12 * smooth((distDest - 2.5) / 8)
    } else {
      urgency = 0.72 + 0.12 * smooth((distDest - 3) / 10)
    }
    if (mentality === 'press' && p.role >= 5 && p.role <= 7) urgency = Math.min(1.08, urgency + 0.06)
    // A forward who is short of the last line gets up there while there is something on.
    if (mind && holder && p.role > 7) urgency = Math.max(urgency, 0.74 + 0.32 * smooth((d * (clampedX - p.pos.x) - 4) / 8))
    return { dest: v(clampedX, z), urgency }
  }

  // --- DEFENSIVE INTELLIGENCE ---
  // 1. Cover defender tucks goal-side & central of the primary presser to stop cutbacks & dribbles.
  if (p.i === ctx.cover[p.team]) {
    const presser = players[ctx.pressers[p.team]]
    const anchor = presser ? presser.pos : ballPos
    const coverGap = fromGoal < 24 ? 3.2 : 4.4
    const coverX = anchor.x - d * coverGap
    const coverZ = fromGoal < 24 ? anchor.z * 0.62 : anchor.z * 0.72
    // Don't retreat past 5m from own goal line.
    const clampedX = d > 0 ? Math.max(5.5, coverX) : Math.min(99.5, coverX)
    return {
      dest: v(clampedX, cap(coverZ, -26, 26)),
      urgency: fromGoal < 24 ? 1.07 : fromGoal < 32 ? 1.02 : 0.9,
    }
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
      const screenX = cap(holder.pos.x + (danger.pos.x - holder.pos.x) * 0.52, 7, 98)
      const screenZ = cap(holder.pos.z + (danger.pos.z - holder.pos.z) * 0.52, -27, 27)
      return { dest: v(screenX, screenZ), urgency: fromGoal < 32 ? 0.98 : 0.86 }
    }
  }

  // 3. Cohesive defensive back line & striker tracking inside the final 35m.
  const isDefender = shape === '3-5-2' ? p.role <= 3 : p.role <= 4
  if (isDefender) {
    // Keep back line unified and goal-side of the ball.
    const lineCap =
      mentality === 'press'
        ? Math.max(10.5, fromGoal - 1.5)
        : mentality === 'counter'
          ? Math.max(5.5, fromGoal - 9.0)
          : Math.max(6.5, fromGoal - 4.5)
    x = Math.min(x + stepOut, lineCap + stepOut)

    // In the defensive third, track the closest dangerous opposing forward inside/near the box!
    if (fromGoal < 36) {
      let mark: AIPlayer | null = null
      let bestDist = 13
      for (const opp of players) {
        if (opp.sentOff || opp.team === p.team || opp.i === owner || opp.role < 7) continue
        const oppFromGoal = helpers.distance(1 - p.team, opp.pos.x)
        if (oppFromGoal > 34) continue
        const dist = gap(opp.pos, _baseWorld)
        if (dist < bestDist) {
          bestDist = dist
          mark = opp
        }
      }
      if (mark) {
        // Stay tight goal-side (tighter inside 24m box danger zone, shaded slightly toward ball).
        const goalDirX = Math.sign(ownGoalX - mark.pos.x) || -d
        const markGap =
          fromGoal < 24 ? 1.45 - 0.42 * profile.pressTightness : 1.9 - 0.5 * profile.pressTightness
        const mx = cap(mark.pos.x + goalDirX * markGap, 4.5, 100.5)
        const mz = cap(mark.pos.z * 0.86 + ballPos.z * 0.14, -25, 25)
        return { dest: v(mx, mz), urgency: fromGoal < 24 ? 1.08 : 1.04 }
      }
    }
  } else if (shape === '3-5-2' && (p.role === 4 || p.role === 8)) {
    // Wingbacks track back into a back-5 when defending deep.
    if (fromGoal < 42) x = Math.min(x, Math.max(11, fromGoal - 1.5))
  } else if (p.role >= 5 && p.role <= 8 && fromGoal < 36) {
    // Hold zonal midfield lanes outside the defensive third; only tuck gently into a central shield deep.
    const shieldDepth = cap(fromGoal - 4.5, 13, 30)
    x = 0.72 * x + 0.28 * shieldDepth
    z = cap(z * 0.86 + ballPos.z * 0.14, -24, 24)
  }

  // Somebody has to be there when the ball is won.
  if (mind && p.role === 9 && fromGoal < 60) x = Math.min(x + 7, Math.max(x, 50))

  const defWorldX = d > 0 ? x : 105 - x
  const defZ = cap(z, -29, 29)
  const defDistDest = Math.hypot(defWorldX - p.pos.x, defZ - p.pos.z)
  const caughtAhead = (p.pos.x - ballPos.x) * d > 4 && fromGoal < 58
  let defUrgency: number
  if (caughtAhead && (isDefender || fromGoal < 35)) {
    // Recovery sprint when caught ahead of the ball on a defensive transition
    defUrgency = 0.96 + 0.08 * smooth((defDistDest - 4) / 10)
  } else if (fromGoal < 30 && isDefender) {
    defUrgency = 0.86 + 0.1 * smooth((defDistDest - 2.5) / 8)
  } else if (distBall > 15) {
    // Zonal shape jogging/walking for distant players
    defUrgency =
      p.role >= 8
        ? 0.62 + 0.1 * smooth((defDistDest - 5) / 15)
        : 0.66 + 0.12 * smooth((defDistDest - 4) / 14)
  } else {
    defUrgency = 0.72 + 0.12 * smooth((defDistDest - 3) / 10)
  }
  return { dest: v(defWorldX, defZ), urgency: defUrgency }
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
  const distSq = dx * dx + dz * dz
  if (distSq < 0.04) return { laneBlock: 0, receiverPressure: 0, blockerSide: 0 }
  const dist = Math.sqrt(distSq)
  const invDist = 1 / dist

  const perp = lateralPerp(dx, dz, _lanePerp)
  const perpX = perp.x
  const perpZ = perp.z
  let laneBlock = 0
  let receiverPressure = 0
  let blockerSide = 0
  for (let i = 0; i < players.length; i++) {
    const opp = players[i]
    if (opp.sentOff || opp.team === team || opp.i === ignoreId) continue
    const ox = opp.pos.x - from.x
    const oz = opp.pos.z - from.z
    const along = (ox * dx + oz * dz) * invDist
    if (along > 0.7 && along < dist - 0.4) {
      const sideOffset = ox * perpX + oz * perpZ
      const absCross = Math.abs(sideOffset)
      // Account for defender interception reach along the corridor.
      const corridor = 1.65 + 0.03 * along
      if (absCross < corridor) {
        const w = (corridor - absCross) / corridor
        laneBlock += 6 + 7 * w
        blockerSide += Math.sign(sideOffset || 1) * w
      }
    }
    const rx = opp.pos.x - to.x
    const rz = opp.pos.z - to.z
    const rDistSq = rx * rx + rz * rz
    if (rDistSq < 17.64) receiverPressure += (4.2 - Math.sqrt(rDistSq)) * 1.9
  }
  return { laneBlock, receiverPressure, blockerSide }
}

/** What the idea of the moment makes of a pass to this man, in points of selectReceiver's score. */
function leaning(mind: Mind, team: number, r: AIPlayer, forward: number) {
  const idea = mind.ideas[team]
  const side = cap((r.pos.z / 18) * idea.side, -1, 1)
  if (idea.kind === 'side') return 2.4 * side
  if (idea.kind === 'switch') return (mind.now < idea.until ? 2 : -3) * side
  if (idea.kind === 'direct') return 0.12 * cap(forward, -8, 25)
  if (idea.kind === 'patient') return mind.now < idea.until ? 1.5 - 0.14 * Math.abs(forward) : 0.1 * cap(forward, -8, 20)
  return 0
}

/** How firmly a computer pass is hit. Around the usual 0.6, less sure at the lower levels. */
const weight = (profile: DifficultyProfile, dice: Dice) =>
  cap(0.6 + 0.085 * profile.shotScatter * dice.bell(), 0.35, 0.85)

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
  power = 0.65,
  dice?: Dice,
): number {
  const mind = cpu && dice ? mindOf(dice) : null
  const line = mind ? secondDeepestX(players, 1 - p.team, helpers.dir(1 - p.team)) : 0
  const daring = mind ? 0.7 + 0.6 * skillOf(p).risk : 0
  const late = mind ? lookedUp(dice!) : 0
  let best = -Infinity
  let id = -1
  const d = helpers.dir(p.team)
  const carrierDist = helpers.distance(p.team, p.pos.x)
  const crossingZone = action === 'lob' && carrierDist < 34 && Math.abs(p.pos.z) > 13.5

  for (const r of players) {
    if (r.sentOff || r.team !== p.team || r === p || r.stun > 0) continue
    const dx = r.pos.x - p.pos.x
    const dz = r.pos.z - p.pos.z
    const distSq = dx * dx + dz * dz
    if (distSq < 1.96) continue
    const dist = Math.sqrt(distSq)

    const align = (dx * dir.x + dz * dir.z) / dist
    const forward = d * dx

    // Human aiming respects direction strongly so passes go where the stick points.
    const alignWeight = cpu ? 15 : 38
    const coneBonus = !cpu && align > 0.78 ? (align - 0.78) * 18 : 0
    const behindPenalty = !cpu && align < 0.1 ? (0.1 - align) * 14 : 0

    const idealDist =
      action === 'pass'
        ? cpu ? 13 : 4 + 21 * power * power
        : action === 'through'
          ? 21
          : crossingZone
            ? 24
            : 28
    const distPenalty = Math.abs(dist - idealDist) * (action === 'pass' ? (cpu ? 0.34 : 0.52) : 0.25)

    // Keep backpass to GK reliable when directly aimed at GK (align > 0.85), while avoiding accidental GK passes.
    const gkPenalty = r.role ? 0 : !cpu && align > 0.86 ? 2.5 : 6.5

    let score = align * alignWeight + coneBonus - behindPenalty - distPenalty - gkPenalty

    if (!cpu) {
      // Subtle human assist: favor open lanes & smart runners without hijacking user aim.
      const { laneBlock, receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
      score -= Math.min(6.5, laneBlock * 0.3 + receiverPressure * 0.22)
      if ((r.passRun ?? 0) > 0 && align > 0.25 && forward > 0.5) {
        score += 3.2
      }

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
      let offsidePenalty = !helpers.exempt && helpers.isOffside(r, p.pos) ? 65 : 0
      if (mind) {
        // The further away he is, the harder it is to see, so a man just beyond the line is sometimes used.
        if (offsidePenalty) offsidePenalty *= smooth(seenBeyond(r, line, p.pos.x, d, late) / (0.5 + dist / 22))
        // Of several good passes it is not always the same one.
        score += leaning(mind, p.team, r, forward) + 2 * daring * dice!.bell()
      }
      // Discourage instant ping-pong back to the player who just passed to us unless under pressure or running a 1-2!
      const wallRun = (r.passRun ?? 0) > 0
      const pingPongPenalty = r.i === prevPasser && timeSincePass < 4.0 && !wallRun ? 7.5 : 0
      const wallPassBonus = wallRun && forward > 1.5 && laneBlock < 2.2 ? 4.5 : 0
      score +=
        cap(forward, -12, 24) * (0.24 + 0.18 * (helpers.attackTempo ?? 0)) +
        wallPassBonus -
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
  humanPower?: number,
): { targetSpot: V; curve: number } {
  const dist = gap(passer.pos, receiver.pos)
  const rSpeed = receiver.vel.length()

  // Blend receiver's current sprint vector with forward attacking direction and user/AI aim.
  _leadDir.set(d * 0.78 + aimDir.x * 0.22, 0, aimDir.z * 0.35)
  if (rSpeed > 1.2) {
    _leadDir.addScaledVector(receiver.vel, 0.28)
  }
  if (_leadDir.lengthSq() < 1e-4) _leadDir.set(d, 0, 0)
  _leadDir.normalize()
  // Ensure through balls still progress meaningfully in the aimed/attacking sense.
  if (_leadDir.x * d < 0.25 && aimDir.x * d > 0.2) {
    _leadDir.x = d * 0.65
    _leadDir.normalize()
  }

  // Dynamic lead distance: shorter near the box so it doesn't run straight to the keeper!
  const goalDist = d > 0 ? 105 - receiver.pos.x : receiver.pos.x
  const maxSafeLead = cap(goalDist - 7.5, 2.2, 10.5)
  const baseLead = cap(5.2 + dist * 0.14 + rSpeed * 0.32, 4.2, 10.2)
  const leadDist = Math.min(baseLead, maxSafeLead)

  const spot = v(
    cap(receiver.pos.x + _leadDir.x * leadDist, 3, 102),
    cap(receiver.pos.z + _leadDir.z * leadDist, -31.2, 31.2),
  )

  if (humanPower !== undefined) {
    // A square ball down the line has to respect the chosen channel. The old
    // forward bias asked a standing runner for a 6m sprint in half a second.
    // Spend part of the flight braking his initial velocity and use the
    // remaining time for a lead that he can reach at a run.
    const line = receiver.pos.clone().sub(passer.pos).setY(0).normalize()
    const lane = line.clone().multiplyScalar(0.46).addScaledVector(aimDir, 0.42)
    lane.x += d * 0.12
    lane.normalize()
    const pace = receiver.vel.dot(lane)
    const inertia = Math.min(0.31, 0.06 + rSpeed / 24, dist / 26)
    let range = dist
    for (let i = 0; i < 3; i++) {
      const time = cap(range / (10.5 + humanPower * 5.2 + 1.8 * smooth((range - 10) / 22)), 0.3, 2.05)
      const stride = cap((time - 0.19 - inertia) * (4.1 + humanPower * 1.5) + pace * 0.065, 0.6, maxSafeLead)
      spot.copy(receiver.pos).addScaledVector(receiver.vel, inertia).addScaledVector(lane, stride)
      range = gap(spot, passer.pos)
    }
    spot.x = cap(spot.x, 1, 104)
    spot.z = cap(spot.z, -32.8, 32.8)
  }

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
      giveAndGo?: boolean
      shotStyle?: 'normal' | 'finesse' | 'driven' | 'chip'
      /** Metres up the goal a shot is meant for. Without it the power decides. It may be over the bar. */
      height?: number
      /** For a corner: which of the five runners it is meant for. 4 is the short one. */
      run?: number
    }

type Kick = Extract<AIDecision, { type: 'kick' }>

/**
 * A computer shot as a man strikes it: he picks a corner, near or far, low or high, and then misses it by
 * a distance that grows with the range, the pace he is running at and whoever is on his heels.
 */
function strikeAt(
  p: AIPlayer, goalDir: V, distToGoal: number, pressure: number, gk: AIPlayer | undefined, d: number,
  profile: DifficultyProfile, dice: Dice, placed: '' | 'Penalty' | 'Free kick' = '',
): Kick {
  const skill = skillOf(p)
  const gkZ = gk ? gk.pos.z : 0
  const gkOut = gk ? (d > 0 ? 105 - gk.pos.x : gk.pos.x) : 1.5
  const wide = Math.abs(p.pos.z)
  const near = Math.sign(p.pos.z) || 1
  let side: number
  if (!placed && wide > 5) {
    // Across the goalkeeper as a rule, but not when he is already leaning that way.
    side = dice.roll() < (gkZ * near < -0.5 ? 0.4 : 0.28) ? near : -near
  } else {
    const free = Math.abs(gkZ) > 0.2 ? -Math.sign(gkZ) : dice.roll() < 0.5 ? -1 : 1
    side = dice.roll() < 0.7 ? free : -free
  }
  const range = Math.hypot(distToGoal, p.pos.z)
  const rushed = cap((3.4 - pressure) / 2.4, 0, 1)
  const pace = Math.hypot(p.vel.x, p.vel.z)
  const sure = profile.shotScatter
  let error = placed === 'Penalty' ? 0.32 + 0.16 * sure
    : range * (placed ? 0.03 + 0.03 * sure : 0.036 + 0.036 * sure + 0.05 * rushed + 0.02 * smooth((pace - 5) / 3))
  // The angular error above already widens with distance. A balanced
  // strike needn't pay the full distance penalty a second time.
  if (!placed) {
    const square = p.face.x * goalDir.x + p.face.z * goalDir.z
    const settled = (1 - rushed) * smooth((square - 0.55) / 0.4)
    error *= cap(range / 17, 0.45, 1.65 - 0.55 * settled)
  }
  error = cap(error / skill.finishing, 0.25, 4.5)
  let intended = side * (2.5 + 0.75 * dice.roll())
  // Straight down the middle has beaten many a goalkeeper who had already gone.
  if (placed === 'Penalty' && dice.roll() < 0.1) intended = 0.4 * dice.bell()

  const pick = dice.roll()
  let height = pick < 0.55 ? 0.25 + 0.45 * dice.roll() : pick < 0.82 ? 0.7 + 0.7 * dice.roll() : 1.5 + 0.7 * dice.roll()
  const [soft, hard] = sure > 1.7 ? [0.56, 0.84] : sure > 1.5 ? [0.57, 0.87] : sure > 1 ? [0.59, 0.9] : [0.6, 0.92]
  let power = MathUtils.lerp(soft, hard, cap(0.5 + 0.18 * dice.bell() + (range - 14) / 40, 0, 1)) - 0.05 * rushed
  let spin = 0
  let shotStyle: Kick['shotStyle'] = 'normal'

  if (placed) {
    power = MathUtils.lerp(0.55, 0.8, dice.roll())
    // Over the wall as a rule, now and then under it.
    if (placed === 'Free kick') {
      if (dice.roll() < 0.88) height = 1.1 + 1.1 * dice.roll()
      if (dice.roll() < 0.35 + 0.6 * profile.curlSkill) spin = -side
    }
  } else if (range < 10 && dice.roll() < 0.4) {
    // Close in, the inside of the boot is enough.
    power = soft + 0.05
    error *= 0.7
  } else if (dice.roll() < 0.06 + 0.42 * profile.curlSkill + 0.14 * (skill.flair - 0.5)) {
    if (gkOut > 2.6 && distToGoal >= 8 && distToGoal <= 17 && wide < 8.5 && pressure > 1.8) {
      shotStyle = 'chip'
      power = 0.4 + 0.35 * dice.roll()
      error *= 0.6
    } else if (range >= 14.5 && wide >= 4.2) {
      shotStyle = 'finesse'
      spin = -near
      intended = -near * Math.abs(intended)
      height = 0.6 + 1.5 * dice.roll()
      power = cap(power, 0.44, 0.82)
    } else if (range >= 8) {
      shotStyle = 'driven'
      height = 0.2 + 0.45 * dice.roll()
      power = cap(power, 0.5, 0.84)
    }
  }
  if (!spin && !placed && shotStyle === 'normal' && wide > 4.5 && dice.roll() < 0.6 * profile.curlSkill) spin = -near
  height = cap(height + 0.5 * error * dice.bell(), 0.12, 5)
  return {
    type: 'kick', action: 'shot', dir: goalDir, power, spin, shotStyle,
    aim: cap(intended + error * dice.bell(), -7, 7),
    // A chip finds its own way over the goalkeeper.
    height: shotStyle === 'chip' ? undefined : height,
  }
}

/** A team-mate who can be reached and has room, scored by `like`, or -1. A little luck decides between equals. */
function pickMate(
  p: AIPlayer, players: AIPlayer[], helpers: ContextHelpers, dice: Dice, crowd: number, block: number,
  like: (r: AIPlayer, dist: number, toGoal: number, forward: number) => number,
): number {
  const d = helpers.dir(p.team)
  let best = -Infinity
  let id = -1
  for (const r of players) {
    if (r.sentOff || r.team !== p.team || r === p || !r.role || r.stun > 0) continue
    const score = like(r, gap(r.pos, p.pos), helpers.distance(p.team, r.pos.x), (r.pos.x - p.pos.x) * d)
    if (score === -Infinity || (!helpers.exempt && helpers.isOffside(r, p.pos))) continue
    const { laneBlock, receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
    if (receiverPressure > crowd || laneBlock > block) continue
    const total = score - receiverPressure - 0.5 * laneBlock + 1.6 * dice.bell()
    if (total > best) {
      best = total
      id = r.i
    }
  }
  return id
}

/** The man on the ball shows his runner that it is coming. More often than not the defenders see it too, and step up. */
function callFor(mind: Mind, run: Run, p: AIPlayer, dice: Dice) {
  run.called = p.i
  run.calledAt = mind.now
  run.until = Math.max(run.until, mind.now + 2.6)
  if (dice.roll() < 0.7) mind.step[1 - p.team] = mind.now
}

const playTo = (p: AIPlayer, r: AIPlayer, action: AIAction, power: number): Kick => ({
  type: 'kick', action, dir: r.pos.clone().sub(p.pos).setY(0).normalize(), power, targetId: r.i,
})

/** Confirm the runner is still going before leading him into the box. */
function releaseRunner(
  p: AIPlayer, r: AIPlayer, power: number, players: AIPlayer[], helpers: ContextHelpers, keeper?: AIPlayer,
): Kick {
  const play = playTo(p, r, 'through', power)
  if (helpers.attackTempo !== 1 || helpers.distance(p.team, p.pos.x) > 40 ||
      Math.abs(r.pos.z) > 16 || helpers.isOffside(r, p.pos)) return play

  // The shortlist uses a nominal lead. Check the actual route once,
  // after choosing the runner, without changing his run or the pass weight.
  const d = helpers.dir(p.team)
  const { targetSpot } = planThroughBall(p, r, play.dir, d, players, keeper)
  if (helpers.distance(p.team, targetSpot.x) > 16.5 || Math.abs(targetSpot.z) > 16) return play
  const run = _runSpot.subVectors(targetSpot, r.pos).setY(0).normalize()
  if (r.vel.dot(run) > 1.6) {
    // A genuine run still gets a through ball. Beyond 30 m that ball
    // would be lofted, so check for a defender waiting where it lands.
    if (gap(p.pos, targetSpot) <= 30 ||
        laneDanger(p.pos, targetSpot, p.team, players).receiverPressure <= 3.2) return play
  }

  // A checked run can take a pass to feet if there is a clear lane.
  // Match the standard pass projection and leave room for the wind-up.
  const feet = _runSpot.copy(r.pos).addScaledVector(r.vel, Math.min(0.76, gap(p.pos, r.pos) / 26))
  if ((feet.x - p.pos.x) * d < 3 || gap(p.pos, feet) > 29) return play
  const { laneBlock, receiverPressure } = laneDanger(p.pos, feet, p.team, players)
  if (!laneBlock && receiverPressure <= 3.2) play.action = 'pass'
  return play
}

/** Set pieces with some choice in them. */
function restartChoice(
  p: AIPlayer, set: string, goalDir: V, distToGoal: number, players: AIPlayer[], gk: AIPlayer | undefined,
  profile: DifficultyProfile, helpers: ContextHelpers, mind: Mind, dice: Dice,
): Kick | null {
  const d = helpers.dir(p.team)
  const style = mind.style[p.team]
  const push = mind.push[p.team]
  const wide = Math.abs(p.pos.z)
  if (set === 'Penalty') return strikeAt(p, goalDir, distToGoal, 9, gk, d, profile, dice, 'Penalty')

  if (set === 'Corner') {
    const run = cornerPick(dice)
    return { type: 'kick', action: run === 4 ? 'pass' : 'lob', dir: goalDir, power: 0.65, run }
  }

  if (set === 'Kick-off') {
    const r = dice.roll()
    if (r < 0.6) return null
    if (r < 0.93) {
      // Not always to the same man: another midfielder, or straight back to a centre half.
      const back = r > 0.81
      const id = pickMate(p, players, helpers, dice, 3, 3, (q, dist) =>
        dist < 8 || dist > 29 || q.role === 6 ? -Infinity : (q.role < 5) === back ? 6 : 0)
      return id < 0 ? null : playTo(p, players[id], 'pass', 0.62)
    }
    const id = pickMate(p, players, helpers, dice, 5, 99, (q, dist) => (q.role < 7 || Math.abs(q.pos.z) < 12 ? -Infinity : dist * 0.1))
    return id < 0 ? null : playTo(p, players[id], 'lob', 0.64)
  }

  if (set === 'Goal kick') {
    // Short if somebody is free and the side likes to play, long to one of three otherwise.
    if (dice.roll() < cap(0.52 - 0.45 * (style.direct - 0.5) + 0.25 * (style.patience - 0.5) - 0.3 * push, 0.08, 0.85)) {
      const id = pickMate(p, players, helpers, dice, 1.6, 2, (q, dist) => (dist < 9 || dist > 29 ? -Infinity : 5 - Math.abs(dist - 17) * 0.2))
      if (id >= 0) return playTo(p, players[id], 'pass', 0.62)
    }
    const id = pickMate(p, players, helpers, dice, 99, 999, (q, dist) => (q.role < 5 || dist < 28 || dist > 56 ? -Infinity : (q.role > 7 ? 4 : 1) - Math.abs(dist - 40) * 0.12))
    return id < 0 ? null : playTo(p, players[id], 'lob', 0.62)
  }

  if (set === 'Throw-in') {
    const back = dice.roll() < 0.34 - 0.25 * push
    const line = !back && dice.roll() < 0.16
    const id = pickMate(p, players, helpers, dice, 5, 99, (q, dist, _toGoal, forward) =>
      dist < 3.5 || dist > 23 ? -Infinity
        : 6 - Math.abs(dist - 10) * 0.3 + (back ? -0.35 : 0.22) * cap(forward, -12, 14) + (line && Math.abs(q.pos.z) > 25 && forward > 3 ? 5 : 0))
    return id < 0 ? null : playTo(p, players[id], 'pass', 0.6)
  }

  if (set === 'Free kick' || set === 'Offside') {
    const range = Math.hypot(distToGoal, p.pos.z)
    const box = () => pickMate(p, players, helpers, dice, 9, 999, (q, dist, toGoal) =>
      toGoal > 20 || Math.abs(q.pos.z) > 13 || dist < 9 ? -Infinity : 6 - Math.abs(toGoal - 9) * 0.3 - q.pos.z * Math.sign(p.pos.z) * 0.08)
    if (set === 'Free kick' && range < 26 + profile.shotRangeBonus && wide < 16 && p.role) {
      const r = dice.roll()
      if (r < 0.65) return strikeAt(p, goalDir, distToGoal, 9, gk, d, profile, dice, 'Free kick')
      const id = r < 0.85 ? box() : pickMate(p, players, helpers, dice, 3, 3, (q, dist, _toGoal, forward) =>
        dist < 4 || dist > 15 || forward < -8 ? -Infinity : 5)
      return id < 0 ? strikeAt(p, goalDir, distToGoal, 9, gk, d, profile, dice, 'Free kick') : playTo(p, players[id], r < 0.85 ? 'lob' : 'pass', 0.64)
    }
    if (range < 42 && dice.roll() < 0.55 + 0.25 * push) {
      const id = box()
      if (id >= 0) return playTo(p, players[id], 'lob', 0.62 + 0.08 * dice.roll())
    }
    const id = selectReceiver(p, v(d * (0.35 + 0.65 * dice.roll()), 1.6 * dice.roll() - 0.8).normalize(), 'pass', true, players, helpers, -1, 99, 0.65, dice)
    return id < 0 ? null : playTo(p, players[id], 'pass', weight(profile, dice))
  }
  return null
}

/**
 * The goalkeeper with the ball: who he gives it to, and how. One in three goes long, more from a direct
 * side or one that is chasing the game, fewer from a patient one. Otherwise he throws it to somebody
 * already on his way, finds a full-back, or rolls it to a centre half.
 */
function keeperChoice(p: AIPlayer, goalDir: V, players: AIPlayer[], helpers: ContextHelpers, mind: Mind, dice: Dice): Kick {
  const { direct, patience, width } = mind.style[p.team]
  const push = mind.push[p.team]
  const d = helpers.dir(p.team)
  let pressure = Infinity
  for (const q of players) if (q.team !== p.team && q.role && !q.sentOff) pressure = Math.min(pressure, gap(q.pos, p.pos))
  let long = cap(0.35 + 0.45 * (direct - 0.5) - 0.35 * (patience - 0.5) + (push > 0 ? 0.3 : 0.1) * push, 0.1, 0.8)
  // With the ball at his feet he plays it, unless somebody is coming for him.
  if (!p.holding) long = pressure < 7 ? 0.7 : 0.6 * long
  if (dice.roll() >= long) {
    const kind = weighted([0.2 + 0.25 * direct + 0.2 * Math.max(0, push), 0.3 + 0.3 * width, 0.25 + 0.3 * patience], dice.roll())
    if (kind === 0) {
      // Out quickly, while the others are still running back.
      const id = pickMate(p, players, helpers, dice, 2, 1.5, (q, dist, _toGoal, forward) =>
        dist < 14 || dist > 31 || forward < 8 || q.vel.x * d < 1.5 ? -Infinity : 3 + 0.1 * forward + 0.5 * q.vel.x * d)
      if (id >= 0) return playTo(p, players[id], 'pass', 0.7)
    }
    const id = pickMate(p, players, helpers, dice, 2.6, 2.4, (q, dist, _toGoal, forward) =>
      dist < 7 || dist > 31 ? -Infinity
        : 5 - Math.abs(dist - 17) * 0.12 + forward * 0.05 * (1 + push) + (kind === 2 ? -0.12 : 0.12) * Math.abs(q.pos.z))
    // Along the floor if he is near, from the shoulder if he is not.
    if (id >= 0) return playTo(p, players[id], p.holding && gap(players[id].pos, p.pos) < 19 && kind === 2 ? 'through' : 'pass', 0.62)
  }
  const far = pickMate(p, players, helpers, dice, 99, 999, (q, dist) => (q.role < 5 || dist < 26 || dist > 58 ? -Infinity : (q.role > 7 ? 4 : 1) - Math.abs(dist - 40) * 0.1))
  return far < 0 ? { type: 'kick', action: 'lob', dir: goalDir, power: 0.62 } : playTo(p, players[far], 'lob', 0.62)
}

/** Near goal: shoot, give it to somebody better placed, or carry on. Null means carry on. */
function finishChoice(
  p: AIPlayer, goalDir: V, distToGoal: number, pressure: number, blocked: boolean, players: AIPlayer[], gk: AIPlayer | undefined,
  profile: DifficultyProfile, helpers: ContextHelpers, intent: Intent, dice: Dice,
): AIDecision | null {
  const d = helpers.dir(p.team)
  const wide = Math.abs(p.pos.z)
  // At the goal line the angle has gone. Pull it back to somebody arriving.
  if (distToGoal < 9.5 && wide > 6.5 && wide < 28) {
    const id = pickMate(p, players, helpers, dice, 4.5, 4, (q, dist, toGoal) =>
      toGoal < 5 || toGoal > 18 || Math.abs(q.pos.z) > 11 || dist < 4 ? -Infinity : 6 - Math.abs(toGoal - 11) * 0.25)
    if (id >= 0 && (wide > 10 || dice.roll() < 0.6)) return playTo(p, players[id], 'pass', 0.7)
  }
  if (wide > (distToGoal < 12 ? 12.5 : 15.5)) return null
  const range = Math.hypot(distToGoal, wide)
  const breakaway = helpers.attackTempo === 1 && wide < 12
  if (range > (breakaway ? 13.5 : 16.5)) {
    // A straight sprint with the nearest marker behind him is worth
    // more than shooting early. Keep moving until the angle improves,
    // the keeper comes out or a defender closes the channel.
    const keeperOut = gk ? helpers.distance(p.team, gk.pos.x) : 1
    const facing = p.face.x * goalDir.x + p.face.z * goalDir.z
    const clear = !blocked && facing > 0.5 && !players.some(q => {
      if (q.team === p.team || q.sentOff || !q.role) return false
      const x = q.pos.x - p.pos.x, z = q.pos.z - p.pos.z
      const depth = x * goalDir.x + z * goalDir.z
      return depth > -0.3 && depth < 6.5 && Math.abs(x * goalDir.z - z * goalDir.x) < 2.3
    })
    if (clear && keeperOut < (breakaway ? 5 : 4) && range < (breakaway ? 33 : 24) &&
      (pressure > 2.2 || p.vel.dot(goalDir) > 3.6)) return { type: 'hold' }

    // Use the actual diagonal range. Decide how far he trusts himself
    // once per possession, then respond to pressure and the sight line.
    // A long shot should come from a good look or an exposed keeper.
    const rushed = smooth((3.1 - pressure) / 2)
    const trust = 21.5 + 0.72 * (intent.shootFrom - 20) + 3.5 * (intent.appetite - 0.5)
    const stretch = 3 * smooth((keeperOut - 3) / 3) + 1.3 * smooth((pressure - 2) / 3)
    const cost = 1.35 * rushed + 1.65 * (1 - facing) + (blocked ? 2.4 : 0)
    if (range > 16.5 && range > trust + stretch - cost) return null
  }
  const sure = (distToGoal < 11 && wide < 7) || range < intent.shootFrom
  const long = !sure && range < intent.shootFrom + 7 && range < 31 && wide < 14.5 && p.role > 4
  if (blocked) {
    // Through a crowd, sometimes. It may hit anybody.
    if (!(distToGoal < 23 && wide < 11 && dice.roll() < 0.6 * intent.appetite)) return null
  } else if (!sure) {
    // From further out he looks for something better first.
    if (!long || dice.roll() > (distToGoal < 24 ? 0.95 : 0.55) * intent.appetite) return null
  } else if ((pressure < 1.8 || wide > 7) && distToGoal < 17) {
    const id = pickMate(p, players, helpers, dice, 2.4, 1, (q, dist, toGoal) =>
      dist < 4 || dist > 15 || toGoal > 15 || Math.abs(q.pos.z) > 8 || Math.abs(q.pos.z) > wide + 2 ? -Infinity : 5 - toGoal * 0.2)
    if (id >= 0 && dice.roll() < 0.45) return playTo(p, players[id], 'pass', 0.68)
  } else if (pressure > 2.3 && distToGoal > 15.5 && dice.roll() < (distToGoal > 18.5 ? 0.8 : 0.45)) {
    // With the road open he takes it closer first. Next time he may be too late.
    const open = !players.some((q) => {
      const ahead = (q.pos.x - p.pos.x) * d
      return q.team !== p.team && q.role && !q.sentOff && ahead > 0 && ahead < 5.5 && Math.abs(q.pos.z - p.pos.z * (1 - ahead / distToGoal)) < 2
    })
    if (open) return null
  }
  return strikeAt(p, goalDir, distToGoal, pressure, gk, d, profile, dice)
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
  dice?: Dice,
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

  // Find closest opponent pressing the carrier & count defenders positioned ahead of the ball.
  let pressure = Infinity
  let defendersBehind = 0
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const dx = opp.pos.x - p.pos.x
    const dz = opp.pos.z - p.pos.z
    const dd = Math.hypot(dx, dz)
    if (dd < pressure) pressure = dd
    if (dx * d > -1.5) defendersBehind++
  }

  const mind = dice && variation !== 0 ? mindOf(dice) : null
  if (mind) mind.now = time
  if (mind && set) {
    const choice = restartChoice(p, set, goalDir, distToGoal, players, oppGK, profile, helpers, mind, dice!)
    if (choice) return choice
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
    // Near post, penalty spot or far post, never the same one every time.
    const run = [10, 9, 8, 9, 10, 8][Math.min(5, Math.floor((chance + 1) * 3))]
    const runner = players[p.team * 11 + run]
    return { type: 'kick', action: 'lob', dir: goalDir, power: 0.65, targetId: runner.sentOff || runner === p ? -1 : runner.i }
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
  if (!p.role && mind) return keeperChoice(p, goalDir, players, helpers, mind, dice!)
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
  let shotBlocked = false
  const shotBlockLimit = fullLength ? distToGoal : Math.min(distToGoal, 4.2)
  const shotBlockWidth = fullLength ? 1.32 : 0.76
  for (const q of players) {
    if (q.sentOff || q.team === p.team || !q.role) continue
    const x = q.pos.x - p.pos.x
    const z = q.pos.z - p.pos.z
    const depth = x * goalDir.x + z * goalDir.z
    if (
      depth > 0 &&
      depth < shotBlockLimit &&
      Math.abs(x * goalDir.z - z * goalDir.x) < shotBlockWidth
    ) {
      shotBlocked = true
      break
    }
  }

  const openShot =
    (!fullLength || (distToGoal < 17 && Math.abs(p.pos.z) < 11 && pressure > 1.7)) && !shotBlocked

  const intent = mind ? intentOf(mind, p, profile, dice!) : null
  const idea = mind ? mind.ideas[p.team] : null
  const style = mind ? mind.style[p.team] : null
  const line = mind ? secondDeepestX(players, 1 - p.team, helpers.dir(1 - p.team)) : 0
  const tempo = helpers.attackTempo ?? 0
  // Look up before committing to a speculative strike. A square ball
  // across the box or an onside forward in space is often the finish.
  const range = Math.hypot(distToGoal, p.pos.z)
  if (intent && range > 16.5 && distToGoal > 10 && distToGoal < 38 && held > 0.3 && p.role > 3) {
    const id = pickMate(p, players, helpers, dice!, 3.2, 2.5, (q, dist, toGoal, forward) => {
      const targetRange = Math.hypot(toGoal, q.pos.z)
      if (targetRange > 17 || targetRange > range - 3 || forward < -1 ||
          dist < 4 || dist > 24 || Math.abs(q.pos.z) > 11) return -Infinity
      return 6 - 0.2 * targetRange - 0.1 * Math.abs(q.pos.z)
    })
    if (id >= 0 && dice!.roll() < 0.6 + 0.28 * intent.vision)
      return playTo(p, players[id], 'pass', weight(profile, dice!) + 0.06)
  }
  if (intent) {
    const finish = finishChoice(p, goalDir, distToGoal, pressure, shotBlocked, players, oppGK, profile, helpers, intent, dice!)
    if (finish) return finish
  }

  const maxShotDist = 19.5 + profile.shotRangeBonus
  const angleOk = Math.abs(p.pos.z) < (distToGoal < 12 ? 12.5 : 15.5)

  if (!intent && openShot && distToGoal < maxShotDist && angleOk) {
    // Aim away from the goalkeeper, with realistic scatter from pressure, distance, and difficulty
    // so shots produce a rich mix of goals, dramatic keeper saves, woodwork hits, and near-misses.
    const gkZ = oppGK ? oppGK.pos.z : 0
    const gkOffLine = oppGK ? (d > 0 ? 105 - oppGK.pos.x : oppGK.pos.x) : 1.5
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

    // Contextual shot styles for Regular & Pro CPU carriers while preserving natural scatter.
    let shotStyle: 'normal' | 'finesse' | 'driven' | 'chip' = 'normal'
    let spin = 0
    const styleRoll = Math.abs(Math.sin(chance * 31.17 + p.pos.z * 1.31 + p.i * 2.7))
    if (profile.shotScatter <= 1.4) {
      if (
        gkOffLine > 2.6 &&
        distToGoal >= 8 &&
        distToGoal <= 16 &&
        Math.abs(p.pos.z) < 8.5 &&
        pressure > 2.0 &&
        styleRoll < (profile.curlSkill > 0.6 ? 0.44 : 0.24)
      ) {
        shotStyle = 'chip'
      } else if (
        distToGoal >= 14.5 &&
        Math.abs(p.pos.z) >= 4.2 &&
        styleRoll < profile.curlSkill * 0.75
      ) {
        shotStyle = 'finesse'
        spin = -Math.sign(p.pos.z)
      } else if (
        distToGoal >= 8 &&
        distToGoal <= 16.5 &&
        Math.abs(p.pos.z) < 7.5 &&
        pressure > 2.1 &&
        styleRoll < (profile.curlSkill > 0.6 ? 0.5 : 0.34)
      ) {
        shotStyle = 'driven'
      }
    }
    if (!spin && Math.abs(p.pos.z) > 4.5 && Math.abs(chance) < profile.curlSkill) {
      spin = -Math.sign(p.pos.z)
    }
    const minPow = profile.shotScatter > 1.5 ? 0.32 : profile.shotScatter > 1.0 ? 0.42 : 0.48
    const maxPow = profile.shotScatter > 1.5 ? 0.62 : profile.shotScatter > 1.0 ? 0.75 : 0.81
    let power = cap(
      minPow + (distToGoal / 30) * 0.2 + 0.16 * Math.abs(chance) - (pressure < 2.2 ? 0.08 : 0),
      minPow,
      maxPow,
    )
    if (shotStyle === 'chip') power = cap(0.42 + 0.32 * Math.abs(chance), 0.38, 0.8)
    else if (shotStyle === 'driven') power = cap(power * 0.92, 0.44, 0.76)
    return { type: 'kick', action: 'shot', dir: goalDir, power, aim, spin, shotStyle }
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
  if (distToGoal < (intent ? Math.min(33, intent.crossFrom + 3) : 31) && Math.abs(p.pos.z) > 15 && held > 0.52 && (intent?.route !== 'back' || distToGoal < 10)) {
    let bestCrossTarget = -1
    let bestCrossScore = -Infinity
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || !r.role || r.stun > 0) continue
      const rGoal = helpers.distance(p.team, r.pos.x)
      if (rGoal > 19 || Math.abs(r.pos.z) > 12.5) continue
      if (helpers.isOffside(r, p.pos)) continue
      const { receiverPressure } = laneDanger(p.pos, r.pos, p.team, players)
      const score = 16 - receiverPressure * 0.9 - Math.abs(rGoal - 10) * 0.35 + (dice && mind ? 1.5 * dice.bell() : 0)
      if (score > bestCrossScore) {
        bestCrossScore = score
        bestCrossTarget = r.i
      }
    }
    if (bestCrossTarget >= 0 && bestCrossScore >= (mind ? Math.min(13.2, profile.crossThreshold) : profile.crossThreshold)) {
      const r = players[bestCrossTarget]
      const crossDir = r.pos.clone().sub(p.pos).setY(0).normalize()
      return { type: 'kick', action: 'lob', dir: crossDir, power: dice && mind ? 0.6 + 0.14 * dice.roll() : 0.66, targetId: bestCrossTarget }
    }
  }

  // --- OPEN PLAY: 3. INCISIVE THROUGH BALL ---
  // Require composure and avoid blind long balls from own defensive third against a settled block.
  const settledOwnThird = distToGoal > 68 && defendersBehind >= 6
  if (distToGoal > 15 && distToGoal < 76 && held > 0.56 - 0.15 * tempo && !settledOwnThird) {
    let bestThroughId = -1
    let bestThroughScore = -Infinity
    const late = mind ? lookedUp(dice!) : 0
    const run = mind?.runs[p.team]
    let coming = false
    let near = false
    if (run && run.who >= 0 && run.called === p.i) {
      const r = players[run.who]
      // He holds it until his man is level with the last defender, as he sees it. Then it goes, on time or not.
      if (time - run.calledAt < 2.1 - 0.85 * tempo && pressure > 1.2 && seenBeyond(r, line, p.pos.x, d, late) < 0) return { type: 'hold' }
      run.called = -1
      if (!r.sentOff && r.stun <= 0 && gap(r.pos, p.pos) < 40 && laneDanger(p.pos, r.pos, p.team, players).laneBlock < 9)
        return releaseRunner(p, r, weight(profile, dice!) + 0.04, players, helpers, oppGK)
    }
    for (const r of players) {
      if (r.sentOff || r.team !== p.team || r === p || r.role < 5 || r.stun > 0) continue
      const forward = (r.pos.x - p.pos.x) * d
      const dist = gap(r.pos, p.pos)
      if (forward < (run?.who === r.i ? 3 : 4.5) || dist < 7 || dist > 38) continue
      // A run that is a boot's length early still looks on from here, and is sometimes played.
      const beyond = mind ? seenBeyond(r, line, p.pos.x, d, late) : 0
      const early = Math.max(0, beyond)
      const doubt = 0.4 + dist / 24
      if (mind ? early > doubt : helpers.isOffside(r, p.pos)) continue
      const rGoalDist = helpers.distance(p.team, r.pos.x)
      if (rGoalDist < 10) continue
      const running = run?.who === r.i && run.go >= 0
      if (running && !run.held && beyond < -3.2 + 2.6 * dice!.roll() && pressure > 1.5 && held < 3 * intent!.tempo) {
        // He has set off and is not there yet. The ball is worth more in a moment, if it is not too late then.
        coming = true
        near = beyond > -8
        continue
      }

      _runSpot.set(cap(r.pos.x + d * 6.5, 4, 101), 0, cap(r.pos.z, -30, 30))
      const { laneBlock, receiverPressure } = laneDanger(p.pos, _runSpot, p.team, players)
      const gkDist = oppGK ? gap(_runSpot, oppGK.pos) : 20
      if (gkDist < 6.5) continue

      const runningBonus = cap(r.vel.x * d, 0, 7.5) * 1.1
      const score =
        forward * 0.55 +
        runningBonus +
        (r.role >= 8 ? 3.5 : 0) -
        laneBlock * 0.95 -
        receiverPressure * 1.1 +
        (dice && mind ? 1.5 * dice.bell() - 10 * smooth(early / doubt) + (running ? 5 * smooth((beyond + 6) / 4) : 0) : 0)
      if (score > bestThroughScore) {
        bestThroughScore = score
        bestThroughId = r.i
      }
    }
    // How sharp his eye is, and how much the side wants it forward.
    const wanted = intent && idea && style
      ? (profile.throughThreshold - 2.5 * tempo - 3 * (style.direct - 0.5) + (idea.kind === 'direct' ? -2 : idea.kind === 'patient' && time < idea.until ? 2.5 : 0)) / intent.vision
      : profile.throughThreshold
    if (bestThroughId >= 0 && bestThroughScore >= wanted) {
      const r = players[bestThroughId]
      if (run && run.who === r.i && run.go >= 0 && !run.held && pressure > 1.4 && strayed(r.pos.x, line, p.pos.x, d) > -8) {
        // He lets the run develop. If somebody closes him down meanwhile it goes early.
        callFor(mind!, run, p, dice!)
        return { type: 'hold' }
      }
      const power = dice && mind ? weight(profile, dice) + 0.04 : 0.64
      return releaseRunner(p, r, power, players, helpers, oppGK)
    }
    if (coming) {
      if (near) callFor(mind!, run!, p, dice!)
      return { type: 'hold' }
    }
  }

  // --- OPEN PLAY: 4. DIAGONAL SWITCH OF PLAY ---
  if (
    Math.abs(p.pos.z) > 11 &&
    distToGoal > 24 &&
    distToGoal < 78 &&
    (pressure < 4.8 || held > 1.1) &&
    Math.abs(chance) < profile.switchVision * (idea ? (idea.kind !== 'switch' ? 0.85 : time > idea.until ? 2.2 : 0.3) : 1)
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

  // Composure hold buffer: don't panic-pass at held < 0.32s unless inside own box or extreme pressure.
  const ownGoalDist = 105 - distToGoal
  const inOwnBox = ownGoalDist < 17.5 && Math.abs(p.pos.z) < 21
  const composureHold = held < 0.32 && !inOwnBox && pressure >= 1.6

  // Hurried in front of his own goal, he may simply get rid of it.
  if (mind && !composureHold && ownGoalDist < 30 && pressure < 2.1 && dice!.roll() < (inOwnBox ? 0.5 : 0.28)) {
    const id = pickMate(p, players, helpers, dice!, 99, 999, (q, dist) =>
      q.role < 5 || dist < 24 || dist > 56 ? -Infinity : 3 + 0.08 * Math.abs(q.pos.z) + (q.pos.z * p.pos.z > 0 ? 2 : 0))
    if (id >= 0) return playTo(p, players[id], 'lob', 0.62 + 0.1 * dice!.roll())
  }

  // First time, because somebody is already on to him.
  const atOnce = Boolean(intent?.first) && held < 0.5 && pressure < 2.2
  if (intent && !atOnce) {
    // In the middle of beating a man he does not think of passing.
    if (mind!.move.kind && mind!.move.who === p.i && time < mind!.move.until) return { type: 'hold' }
    // One who means to take his man on lets him come closer first.
    const nerve = intent.takesOn && distToGoal < 74 ? 0.52 : 1
    const mustGive =
      !composureHold &&
      (intent.wantsPass ||
        pressure < profile.pressureTrigger * nerve ||
        held > profile.maxCarryTime * intent.tempo * (1 - 0.25 * tempo) ||
        (frontBlocked && !intent.takesOn && held > 1.25 * intent.tempo))
    if (!mustGive) return { type: 'hold' }
  }

  const mustPass =
    !composureHold &&
    (pressure < profile.pressureTrigger ||
      held > (fullLength ? 3.2 : profile.maxCarryTime) ||
      (frontBlocked && held > 1.25))

  if (!intent && !mustPass) {
    return { type: 'hold' }
  }

  // Pick the best passing direction: blend progressive, lateral probing, wide-flank, or safe recycle.
  const recycle =
    (fullLength && distToGoal < 75 && (distToGoal < 18 || pressure < 2.35)) ||
    (pressure < 2.2 && frontBlocked)
  const lateralProbe =
    defendersBehind >= 6 &&
    distToGoal > 30 &&
    distToGoal < 75 &&
    (frontBlocked || Math.abs(chance) < 0.52)

  // The flank the side has in mind for this attack, if it has one.
  const flank = !idea || idea.kind === 'open' || idea.kind === 'direct' ? 0
    : idea.kind === 'switch' && time > idea.until ? -idea.side : idea.side

  // Encourage using wide channels & lateral circulation against a settled midfield block!
  let passDir: V
  if (flank && !recycle && distToGoal > 24) {
    passDir = idea!.kind === 'patient' && time < idea!.until
      // Along the line, or back to somebody who can see all of it.
      ? (dice!.roll() < 0.35 ? v(-d * 0.65, dice!.roll() < 0.5 ? -0.76 : 0.76) : v(d * 0.25, flank * 0.97)).normalize()
      : v(d * 0.72, flank * 0.7).normalize()
  } else if (recycle) {
    passDir = v(
      -d * 0.48,
      Math.abs(p.pos.z) > 16 ? -Math.sign(p.pos.z) : Math.sign(chance) || 1,
    ).normalize()
  } else if (lateralProbe) {
    const probeSide = Math.abs(p.pos.z) > 10 ? -Math.sign(p.pos.z) : chance >= 0 ? 1 : -1
    passDir = v(d * 0.32, probeSide * 0.95).normalize()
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
    0.65,
    mind ? dice : undefined,
  )
  if (atOnce && bestId >= 0 && laneDanger(p.pos, players[bestId].pos, p.team, players).laneBlock > 1) {
    // Nothing on first time, so he takes a touch after all.
    intent!.first = false
    return { type: 'hold' }
  }
  if (bestId >= 0) {
    const r = players[bestId]
    const aiGiveAndGo =
      !recycle &&
      p.role >= 6 &&
      distToGoal < 48 &&
      distToGoal > 16 &&
      (r.pos.x - p.pos.x) * d > 1.5 &&
      gap(r.pos, p.pos) < 19 &&
      (dice && mind ? dice.roll() < 0.12 + 0.3 * skillOf(p).flair + 0.23 * tempo : Math.abs(chance) < 0.28)
    return {
      type: 'kick',
      action: 'pass',
      dir: r.pos.clone().sub(p.pos).setY(0).normalize(),
      power: dice && mind ? weight(profile, dice) : 0.6,
      targetId: bestId,
      giveAndGo: aiGiveAndGo,
    }
  }

  return { type: 'kick', action: 'pass', dir: passDir, power: 0.6 }
}

/** The move the man on the ball is in the middle of, for the match and for the picture. Empty when he is just running. */
export function dribbleMove(p: { i: number }, time: number, dice?: Dice): Move['kind'] {
  const move = dice?.mind?.move
  return move && move.who === p.i && time < move.until ? move.kind : ''
}

const _ahead = new V()
const _turned = new V()

/** Decides, once for each man he comes up against, whether to try something and what. */
function startMove(mind: Mind, p: AIPlayer, d: number, players: AIPlayer[], intent: Intent, dice: Dice) {
  const { move, now } = mind
  if (!intent.takesOn || now - mind.since < 0.35 || (now < move.until + 2 && now >= move.from) || p.stun > 0) return
  let man: AIPlayer | null = null
  let nearest = 3.4
  let close = 0
  let room = 0
  for (const q of players) {
    if (q.team === p.team || q.sentOff || !q.role) continue
    const dist = gap(q.pos, p.pos)
    if (dist < 3) close++
    // Which side has more of them?
    if (dist < 6) room += q.pos.z > p.pos.z ? -1 : 1
    if ((q.pos.x - p.pos.x) * d > 0.4 && dist < nearest) {
      nearest = dist
      man = q
    }
  }
  if (!man || nearest < 1.7) return
  const speed = p.vel.length()
  const r = dice.roll()
  move.kind = close > 1 && r < 0.6 ? 'shield' : r > 0.8 ? 'shield' : r > 0.58 ? 'fake' : r > 0.33 && speed < 6 ? 'cut' : 'stop'
  const open = Math.sign(room) || (p.pos.z > man.pos.z ? 1 : -1)
  move.side = dice.roll() < 0.7 ? open : -open
  // Never over the touchline.
  if (Math.abs(p.pos.z) > 27) move.side = -Math.sign(p.pos.z)
  move.who = p.i
  move.from = now
  move.until = now + (move.kind === 'fake' ? 0.68 : move.kind === 'shield' ? 0.7 : 1.02)
}

/** Turns a direction by an angle towards +z (side 1) or -z (side -1). */
function turned(dir: V, angle: number, side: number) {
  const s = side * (dir.x < 0 ? -1 : 1) * Math.sin(angle)
  const c = Math.cos(angle)
  return _turned.set(dir.x * c - dir.z * s, 0, dir.z * c + dir.x * s)
}

/** The steps of a move: where he goes and how fast, as a share of his pace. */
function moveStep(move: Move, now: number, d: number, dir: V): number {
  const age = now - move.from
  if (move.kind === 'cut') {
    if (age < 0.42) {
      dir.copy(turned(dir, 1.05, move.side))
      return 0.95
    }
    return 1.1
  }
  if (move.kind === 'stop') {
    // On the ball, and gone again before the other man has stopped.
    if (age < 0.32) return 0.25
    dir.copy(turned(dir, 0.26, move.side))
    return 1.12
  }
  if (move.kind === 'fake') {
    dir.copy(age < 0.18 ? turned(dir, 0.6, -move.side) : turned(dir, 1.13, move.side))
    return age < 0.18 ? 0.85 : 1.02
  }
  dir.set(-d * 0.6, 0, move.side * 0.8)
  return 0.7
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
  dice?: Dice,
  sprintPace = 0,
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
  const mind = dice && variation !== 0 ? mindOf(dice) : null
  if (mind) mind.now = time
  const intent = mind ? intentOf(mind, p, profile, dice!) : null
  const idea = mind ? mind.ideas[p.team] : null
  let targetX = d > 0 ? 105 : 0
  let targetZ = 0

  const outside = Math.abs(p.pos.z) > 13
  if (intent && outside && intent.route !== 'inside' && goalDist > (intent.route === 'back' ? 6.5 : 11)) {
    // Down the outside: hugging the line, or on to the goal line to pull it back.
    targetZ = Math.sign(p.pos.z) * (intent.route === 'back' ? (goalDist > 20 ? 23 : 16) : 27)
    if (intent.route === 'back') targetX -= d * 5
  } else if (intent && outside && intent.route === 'inside' && goalDist < 34) {
    targetZ = Math.sign(p.pos.z) * 6
  } else if (Math.abs(p.pos.z) > 15 && goalDist > 20) {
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
    // With nothing in it he goes where the side wants the attack.
    if (idea && Math.abs(leftCount - rightCount) < 2) targetZ = 12 * idea.side
  }

  const wish = v(targetX - p.pos.x, targetZ - p.pos.z).normalize()
  let beating = 0
  if (mind && intent) {
    const { move } = mind
    if (move.kind && (move.who !== p.i || time >= move.until)) {
      // He has turned his back on goal, so the next thing is a pass.
      if (move.kind === 'shield' && move.who === p.i) intent.wantsPass = true
      move.kind = ''
    }
    if (!move.kind) startMove(mind, p, d, players, intent, dice!)
    if (move.kind) {
      beating = moveStep(move, time, d, _ahead.copy(wish))
      wish.copy(_ahead)
    }
  }
  // In the middle of a move he goes past his man, not away from him.
  const shy = beating ? 0.35 : 1
  const drive = sprintPace > 0 && goalDist < 73 && goalDist > 12
  let clearAhead = 9

  // Multi-defender evasion & shielding turn away from tight pressure.
  let minSpace = Infinity
  let defendersBehind = 0
  for (const opp of players) {
    if (opp.sentOff || opp.team === p.team || !opp.role) continue
    const dx = opp.pos.x - p.pos.x
    const dz = opp.pos.z - p.pos.z
    const space = Math.hypot(dx, dz)
    if (dx * d > -1.5) defendersBehind++
    if (drive && dx * wish.x + dz * wish.z > -0.25 && Math.abs(dx * wish.z - dz * wish.x) < 3)
      clearAhead = Math.min(clearAhead, space)
    if (space < minSpace) minSpace = space
    if (space < 6.2 && space > 0.05) {
      const weight = (1 - space / 6.2) * (1.25 + 0.35 * profile.pressTightness) * shy
      const awayX = -dx / space
      const awayZ = -dz / space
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
  if (beating) return wish.multiplyScalar(pace * beating)

  // Controlled build-up carry tempo vs energetic surges on open flanks, counters, and final-third drives.
  const settledDefense = defendersBehind >= 5
  const inBuildUpThirds = goalDist > 34
  const openFlank = Math.abs(p.pos.z) > 15.5 && minSpace > 4.2 && goalDist < 68
  const fastCounter = !settledDefense && minSpace > 3.6
  let speedScale: number
  if (settledDefense && inBuildUpThirds && !openFlank && minSpace > 3.2) {
    // Calm, composed build-up dribble in own/midfield third (0.76-0.84 × pace)
    speedScale = goalDist > 66 ? 0.77 : minSpace > 7 ? 0.84 : 0.81
  } else if (fastCounter || openFlank) {
    speedScale = minSpace > 5.2 ? 1.07 : 1.03
  } else if (goalDist <= 34) {
    speedScale = minSpace > 4.5 ? 1.05 : minSpace < 3.0 ? 1.02 : 0.96
  } else {
    speedScale = 0.9
  }
  // A patient side walks the ball until it sees something. A direct one never does.
  if (idea && goalDist > 40 && minSpace > 5.5)
    speedScale *= idea.kind === 'patient' && time < idea.until ? 0.84 : idea.kind === 'direct' ? 1.1 : 1
  // Take the same sprint a human can make into an open channel. A
  // marker in pursuit should not make the runner slow to a jog. Ease
  // off before a challenge or a shot, leaving time to gather the ball.
  const jog = pace * speedScale
  const surge = drive ? smooth((clearAhead - 2) / 5) * smooth((goalDist - 12) / 6) : 0
  return wish.multiplyScalar(MathUtils.lerp(jog, sprintPace * 0.96, surge))
}

/**
 * What a computer defender beside the ball does this instant. He makes up his mind when he gets there: some
 * go in at once, some wait. A ball that runs loose is an invitation, a man shielding it is a reason to wait.
 * 'lunge' is the rash one, from too far away: challenge() then commits him, and he is beaten if he misses.
 */
export function tackleCall(
  p: AIPlayer, holder: AIPlayer, ball: V, reach: number, profile: DifficultyProfile, time: number, dice: Dice,
): 'wait' | 'stand' | 'lunge' {
  const mind = mindOf(dice)
  const range = gap(p.pos, ball)
  if (range > 2.7) mind.biteOn[p.i] = -1
  if (range > 2.3) return 'wait'
  const { aggression } = skillOf(p)
  if (mind.biteOn[p.i] !== holder.i) {
    mind.biteOn[p.i] = holder.i
    const press = 0.3 * (mind.style[p.team].press - 0.5)
    mind.biteAt[p.i] = time + cap(profile.tackleWait * (0.5 + dice.roll()) * (1 - press) - 0.35 * (aggression - 0.5) +
      ((holder.shield ?? 0) > 0.4 ? 0.25 : 0), 0.08, 1.4)
    mind.early[p.i] = Number(dice.roll() < (aggression > 0.8 ? 0.3 : 0.12))
  }
  const exposed = range < gap(holder.pos, p.pos) - 0.05
  if (exposed && gap(ball, holder.pos) > 0.75) mind.biteAt[p.i] = Math.min(mind.biteAt[p.i], time)
  if (range < reach && time >= mind.biteAt[p.i]) {
    // Win or lose, the next time is another decision.
    mind.biteOn[p.i] = -1
    return 'stand'
  }
  if (mind.early[p.i] && exposed && range > 1.6 && range < 2) {
    mind.early[p.i] = 0
    return 'lunge'
  }
  return 'wait'
}

/**
 * The ball is in a goalkeeper's hands, so there is nothing to win. Everybody turns and gets out of his
 * area, keeping out of the way of his kick, and one forward stands where the short ball would go.
 * Moves `target` and returns the urgency. `held` is how long he has had it, `d` the way his side plays.
 */
export function standOff(p: AIPlayer, keeper: AIPlayer, target: V, held: number, d: number, players: AIPlayer[]): number {
  const goal = d > 0 ? 0 : 105
  const from = Math.abs(p.pos.x - goal)
  const away = gap(p.pos, keeper.pos)
  // It takes a moment to see that he has it.
  if (held < 0.2 + 0.07 * (p.i % 4) && away > 3) {
    target.set(p.pos.x, 0, p.pos.z)
    return 0.5
  }
  let depth = Math.max(Math.abs(target.x - goal), p.role > 6 ? 20.5 + (2.2 * (10 - p.role)) / 3 : 27)
  const nine = players[p.team * 11 + 9]
  let mate: AIPlayer | null = null
  if (p.i === (nine.sentOff ? p.team * 11 + 10 : nine.i)) {
    let near = 31
    for (const q of players) {
      const dist = gap(q.pos, keeper.pos)
      if (q.team !== keeper.team || !q.role || q.sentOff || dist > near) continue
      near = dist
      mate = q
    }
  }
  if (mate) {
    // He shades the easiest pass without going after it.
    depth = Math.max(20.5, Math.min(34, Math.abs(mate.pos.x - goal) + 1.5))
    target.z = keeper.pos.z + (mate.pos.z - keeper.pos.z) * 0.72
  } else if (depth < 32 && Math.abs(target.z - keeper.pos.z) < 5) {
    target.z = keeper.pos.z + 5 * (Math.sign(p.pos.z - keeper.pos.z) || (p.i % 2 ? 1 : -1))
  }
  target.x = goal + d * depth
  const x = target.x - keeper.pos.x
  const z = target.z - keeper.pos.z
  const room = Math.hypot(x, z)
  if (room < 9.5) {
    target.x = keeper.pos.x + (room > 0.1 ? x / room : d) * 9.5
    target.z = keeper.pos.z + (room > 0.1 ? z / room : 0) * 9.5
  }
  target.x = cap(target.x, 3, 102)
  target.z = cap(target.z, -31, 31)
  return from < 17.5 || away < 9 ? 1.05 : 0.74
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

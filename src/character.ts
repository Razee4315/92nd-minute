import { MathUtils } from 'three'
import type { ClubStyle } from './clubs'
import { roleTraits, type RoleTraits } from './matchPhysics'
import { smooth } from './play'
import type { AIPlayer, AIShape, DifficultyProfile, TacticalMentality } from './matchAI'

// Who the players are, and what they have in mind. The first half gives every man fixed strengths and
// weaknesses. The second half is the memory of the computer's football: the idea behind a spell of
// possession, the run somebody is making, when a defender means to go in. matchAI.ts acts on it.
//
// Everything here is drawn from the match's dice. A match without dice is the calibration match, where
// every man is average and nobody has ideas of his own.

const cap = MathUtils.clamp

// --- Who they are ------------------------------------------------------------------------------

const gifts = ['pace', 'agility', 'strength', 'technique', 'finishing', 'heading', 'engine'] as const
export type Gift = (typeof gifts)[number]
/** How far the best and the worst are from the average man. Pace stays small, or it looks unfair. */
const reach: Record<Gift, number> = {
  pace: 0.035, agility: 0.05, strength: 0.05, technique: 0.07, finishing: 0.12, heading: 0.1, engine: 0.12,
}
const words: Record<Gift, string> = {
  pace: 'quick', agility: 'nimble', strength: 'strong', technique: 'good touch',
  finishing: 'good finisher', heading: 'good in the air', engine: 'never tires',
}
const keeperWords: Partial<Record<Gift, string>> = {
  agility: 'sharp reflexes', strength: 'hard to beat', technique: 'good with his feet', heading: 'comes for crosses',
}

export type Line = 'G' | 'D' | 'M' | 'F'
/** Multipliers around 1, except the three tempers, which run from 0 to 1. */
export type Character = Record<Gift, number> & {
  /** Takes men on. */
  flair: number
  /** Goes in early. */
  aggression: number
  /** Tries the difficult ball. */
  risk: number
  /** What he is known for, in a word or two. */
  word: string
  /** His own copy of the traits of his position, worked out again only when he changes position. */
  base: RoleTraits | null
  readonly traits: RoleTraits
}

export const plain = (): Character => ({
  pace: 1, agility: 1, strength: 1, technique: 1, finishing: 1, heading: 1, engine: 1,
  flair: 0.5, aggression: 0.5, risk: 0.5, word: '', base: null,
  traits: { pace: 1, agility: 1, staminaDrain: 1, strength: 1, technique: 1 },
})
const average = plain()
export const skillOf = (p: { skill?: Character }) => p.skill ?? average

/** The strengths each part of the team is most likely to have, in the order of `gifts`. */
const likely: Record<Line, readonly number[]> = {
  G: [0, 2, 1, 1, 0, 2, 0],
  D: [2, 1, 3, 1, 0, 3, 1.5],
  M: [1, 2, 1, 3, 1, 0.6, 3],
  F: [3, 2, 1, 1.5, 3, 1.5, 0.6],
}

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}
function unit(seed: number, salt: number) {
  let x = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
/** Picks an index by weight. */
export function weighted(weights: readonly number[], roll: number) {
  let left = roll * weights.reduce((sum, w) => sum + w, 0)
  for (let i = 0; i < weights.length; i++) if ((left -= weights[i]) < 0) return i
  return weights.length - 1
}

export type SquadMan = { name: string; number: number; line: Line }
/**
 * The characters of a club's players, the same every time. One strength and one weakness each stand out.
 * No club is better than another: the eleven who start always add up to the same.
 */
export function squadCharacters(club: string, starters: readonly SquadMan[], bench: readonly SquadMan[] = []): Character[] {
  const men = [...starters, ...bench]
  const raw = men.map((man) => {
    const seed = hash(`${club}|${man.name}|${man.number}`)
    const best = weighted(likely[man.line], unit(seed, 1))
    // The weakness is any other gift that matters in his position.
    const poor = weighted(likely[man.line].map((w, k) => (k === best || !w ? 0 : 1)), unit(seed, 2))
    const values = gifts.map((_, k) => 0.35 * (2 * unit(seed, 10 + k) - 1) + (k === best ? 0.62 : k === poor ? -0.62 : 0))
    return { man, seed, best, values }
  })
  const field = raw.slice(0, starters.length).filter((r) => r.man.line !== 'G')
  const mean = gifts.map((_, k) => field.reduce((sum, r) => sum + r.values[k], 0) / Math.max(1, field.length))
  return raw.map(({ man, seed, best, values }) => {
    const c = plain()
    const keeper = man.line === 'G'
    gifts.forEach((gift, k) => {
      if (!keeper || likely.G[k]) c[gift] = 1 + reach[gift] * cap(values[k] - (keeper ? 0 : mean[k]), -1, 1)
    })
    c.flair = cap(0.75 * unit(seed, 30) + (man.line === 'F' ? 0.25 : man.line === 'M' ? 0.12 : 0), 0, 1)
    c.aggression = cap(0.75 * unit(seed, 31) + (man.line === 'D' ? 0.25 : man.line === 'M' ? 0.12 : 0), 0, 1)
    c.risk = unit(seed, 32)
    c.word = (keeper ? keeperWords[gifts[best]] : undefined) ?? words[gifts[best]]
    return c
  })
}

/** What this man can do in this position. The object is his own and is reused, so it is cheap to ask for. */
export function traitsOf(role: number, shape: AIShape, skill?: Character): RoleTraits {
  const base = roleTraits(role, shape)
  if (!skill) return base
  if (skill.base !== base) {
    skill.base = base
    skill.traits.pace = base.pace * skill.pace
    skill.traits.agility = base.agility * skill.agility
    skill.traits.strength = base.strength * skill.strength
    skill.traits.technique = base.technique * skill.technique
    skill.traits.staminaDrain = base.staminaDrain * (2 - skill.engine)
  }
  return skill.traits
}

// --- What they have in mind --------------------------------------------------------------------

/** One set of dice per match. Keep the same object for the whole match: what the teams have in mind lives on it. */
export type Dice = { roll(): number; bell(): number; mind?: Mind }

/** What a side is trying to do with the ball in this spell of possession. */
export type Idea = {
  kind: 'patient' | 'switch' | 'side' | 'direct' | 'open'
  /** The flank it is about: 1 is +z. */
  side: number
  /** Match time at which a patient spell quickens, or the ball is meant to go over to the other side. */
  until: number
  /** How far apart they stand to help the man on the ball. */
  spread: number
}
/** What the man on the ball means to do with it. */
export type Intent = {
  /** Metres from goal at which he shoots as soon as he sees it. */
  shootFrom: number
  /** Willingness to try from further out, 0 to 1. */
  appetite: number
  route: 'line' | 'inside' | 'back'
  crossFrom: number
  tempo: number
  vision: number
  /** Takes on the next man rather than passing. */
  takesOn: boolean
  /** Plays it first time if somebody is on to him. */
  first: boolean
  /** He has made up his mind to give it. */
  wantsPass: boolean
}
export type Run = {
  who: number
  kind: 'behind' | 'short' | 'across' | 'drag'
  start: number
  until: number
  /** Seconds before he turns or goes. */
  wait: number
  /** Match time at which he went, or -1 while he waits. */
  go: number
  /** He has checked his run and is holding the line. */
  held: boolean
  x: number
  z: number
  /** Metres beyond the last man at which he checks his run. Below zero he keeps himself onside. */
  nerve: number
  /** The man on the ball who has shown him that it is coming, or -1. He no longer looks along the line. */
  called: number
  calledAt: number
}
export type BoxRuns = { set: number; swap: boolean; until: number; who: number[]; jitter: Float32Array; x: Float32Array; z: Float32Array }
export type Move = { kind: '' | 'cut' | 'stop' | 'fake' | 'shield'; who: number; side: number; from: number; until: number }

export type Mind = {
  /** The match clock in seconds that never stops, kept by whoever is told the time. */
  now: number
  possession: number
  readonly ideas: [Idea, Idea]
  carrier: number
  since: number
  readonly intent: Intent
  readonly runs: [Run, Run]
  readonly box: [BoxRuns, BoxRuns]
  readonly move: Move
  /** How far short of the line each forward likes to stand, drawn for each spell of possession. */
  readonly edge: Float32Array
  /** When each defender means to put his foot in, and on whom. */
  readonly biteAt: Float32Array
  readonly biteOn: Int8Array
  readonly early: Uint8Array
  /** When each back line last stepped up together. */
  readonly step: [number, number]
  readonly style: [ClubStyle, ClubStyle]
  /** From -1, seeing the match out, to 1, throwing everything forward. */
  readonly push: [number, number]
  readonly changed: [number, number]
  /** The corner routine that is on. */
  corner: number
}

const idea = (): Idea => ({ kind: 'open', side: 1, until: -9, spread: 1 })
const run = (): Run => ({ who: -1, kind: 'behind', start: -9, until: -9, wait: 0, go: -1, held: false, x: 0, z: 0, nerve: 0, called: -1, calledAt: -9 })
const box = (): BoxRuns => ({
  set: 0, swap: false, until: -9, who: [-1, -1, -1],
  jitter: new Float32Array(6), x: new Float32Array(3), z: new Float32Array(3),
})
const taste = (dice: Dice) => cap(0.5 + 0.2 * dice.bell(), 0.1, 0.9)
const mixed = (dice: Dice): ClubStyle => ({
  shape: '4-3-3', press: taste(dice), direct: taste(dice), width: taste(dice), patience: taste(dice),
})

export function mindOf(dice: Dice): Mind {
  return (dice.mind ??= {
    now: 0,
    possession: -1,
    ideas: [idea(), idea()],
    carrier: -1,
    since: -9,
    intent: { shootFrom: 19, appetite: 0.5, route: 'line', crossFrom: 31, tempo: 1, vision: 1, takesOn: false, first: false, wantsPass: false },
    runs: [run(), run()],
    box: [box(), box()],
    move: { kind: '', who: -1, side: 1, from: -9, until: -9 },
    edge: new Float32Array(22),
    biteAt: new Float32Array(22),
    biteOn: new Int8Array(22).fill(-1),
    early: new Uint8Array(22),
    step: [-9, -9],
    style: [mixed(dice), mixed(dice)],
    push: [0, 0],
    changed: [-999, -999],
    corner: 0,
  })
}

/** Gives a side the football its club is known for. Every match still turns out a little different. */
export function playLike(team: number, style: ClubStyle, dice?: Dice) {
  if (!dice) return
  const own = mindOf(dice).style[team]
  own.shape = style.shape
  for (const key of ['press', 'direct', 'width', 'patience'] as const) own[key] = 0.65 * style[key] + 0.35 * own[key]
}

/** The idea for a new spell of possession, from what the side is like and how the match stands. */
export function drawIdea(mind: Mind, team: number, dice: Dice) {
  const { press, direct, width, patience } = mind.style[team]
  const chase = Math.max(0, mind.push[team])
  const rest = Math.max(0, -mind.push[team])
  const it = mind.ideas[team]
  it.kind = (['patient', 'switch', 'side', 'direct', 'open'] as const)[weighted([
    cap(0.35 + 1.1 * patience + 1.2 * rest - 0.9 * chase, 0.05, 3),
    0.25 + 0.6 * width,
    0.5 + 0.9 * width,
    0.2 + 1.1 * direct + 0.3 * press + 0.9 * chase,
    0.75,
  ], dice.roll())]
  it.side = dice.roll() < 0.5 ? -1 : 1
  it.until = mind.now + (it.kind === 'patient' ? 3 + 4 * dice.roll() : 2.5 + 3.5 * dice.roll())
  it.spread = 0.85 + 0.3 * dice.roll()
  for (let i = team * 11; i < team * 11 + 11; i++) mind.edge[i] = 0.35 + 0.4 * dice.bell()
}

/** How the man on the ball sees it, drawn once each time somebody gets it. */
export function intentOf(mind: Mind, p: AIPlayer, profile: DifficultyProfile, dice: Dice): Intent {
  const it = mind.intent
  if (mind.carrier === p.i) return it
  mind.carrier = p.i
  mind.since = mind.now
  const skill = skillOf(p)
  const { direct, width, patience } = mind.style[p.team]
  const push = mind.push[p.team]
  const plan = mind.ideas[p.team]
  const slow = plan.kind === 'patient' ? (mind.now < plan.until ? 1.25 : 0.8) : plan.kind === 'direct' ? 0.76 : 1
  // A weaker side has a go from where it is, because it seldom gets any closer.
  const hopeful = profile.thinkInterval > 0.5 ? 1 : 0
  it.shootFrom = cap(22.5 + 3 * dice.bell() + (hopeful ? 2.5 : profile.shotRangeBonus) + 25 * (skill.finishing - 1) + 1.5 * push, 10, 27)
  it.appetite = cap(0.36 + 0.35 * hopeful + 0.5 * dice.roll() + 0.15 * (skill.risk - 0.5) + 0.2 * push, 0.1, 1)
  it.route = (['line', 'inside', 'back'] as const)[weighted([
    0.25 + 0.3 * width + (plan.kind === 'side' ? 0.15 : 0), 0.35 + 0.3 * (skill.flair - 0.5), 0.15 + 0.2 * width,
  ], dice.roll())]
  it.crossFrom = 16 + 15 * dice.roll()
  it.tempo = cap((0.62 + 0.52 * dice.roll()) * slow * (0.8 + 0.4 * patience) * (1 - 0.22 * push), 0.55, 1.6)
  it.vision = cap(0.8 + 0.4 * dice.roll() + 1.5 * (skill.technique - 1) + 0.1 * (direct - 0.5), 0.7, 1.35)
  // The better the opposition, the more often somebody takes you on, or lays it off first time.
  const level = profile.thinkInterval > 0.5 ? 0.6 : profile.thinkInterval < 0.3 ? 1.25 : 1
  it.takesOn = p.role > 3 && dice.roll() < (0.13 + 0.34 * skill.flair) * level
  it.first = p.role > 4 && p.role < 9 && dice.roll() < 0.26 * level * level
  it.wantsPass = false
  return it
}

/**
 * How long the man on the ball looks before he does anything. `base` is what the match would give him.
 * Some are quick about it, some take their time, and a midfielder with somebody on his heels may play it at once.
 */
export function holdFor(p: AIPlayer, base: number, players: AIPlayer[], profile: DifficultyProfile, dice?: Dice) {
  if (!dice || !p.role || p.holding) return base
  const it = intentOf(mindOf(dice), p, profile, dice)
  if (it.first)
    for (const q of players)
      if (q.team !== p.team && q.role && !q.sentOff && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < 2.2) return 0.12
  return base * cap(it.tempo, 0.7, 1.35)
}

// --- Reading the match ---------------------------------------------------------------------------

export type GameState = {
  /** Goals for and against, as this side sees it. */
  mine: number
  theirs: number
  /** Match clock in seconds, 0 to 5400. */
  clock: number
  /** Players left on each side. */
  men: number
  rivals: number
  difficulty: number
  now: TacticalMentality
}
/**
 * How a computer side should play from here: chasing a lead, protecting one, or having a spell of its
 * own. Ask every quarter of a minute and at restarts. It never changes its mind twice in eight match minutes.
 */
export function readGame(team: number, game: GameState, dice?: Dice): TacticalMentality {
  if (!dice) return game.now
  const mind = mindOf(dice)
  const { clock } = game
  const lead = game.mine - game.theirs
  const late = smooth((clock - 2900) / 2100)
  mind.push[team] = lead < 0 ? late * Math.min(1, 0.7 - 0.2 * lead) : lead > 0 ? -late * Math.min(1, 0.5 + 0.25 * lead) : 0
  const since = clock - mind.changed[team]
  if (since < 480) return game.now
  const { press, direct } = mind.style[team]
  // Three down with a man less there is nothing left to chase.
  const short = game.men < game.rivals
  let next: TacticalMentality = 'balanced'
  if ((lead < 0 && clock > 3900 && !(short && lead < -2)) || (lead < -1 && clock > 2700)) next = 'press'
  else if ((lead > 0 && clock > 4500) || (short && lead >= 0)) next = 'counter'
  else if (game.now !== 'balanced' && since < 700) next = game.now
  else if (game.now === 'balanced' && dice.roll() < 0.12) next = dice.roll() * (press + direct) < press ? 'press' : 'counter'
  // On Rookie nobody comes after you.
  if (next === 'press' && game.difficulty === 0) next = 'balanced'
  if (next !== game.now) mind.changed[team] = clock
  return next
}

export type RestartKind = 'Kick-off' | 'Throw-in' | 'Corner' | 'Goal kick' | 'Offside' | 'Free kick' | 'Penalty'
/** Seconds the computer takes over a restart: longer with a lead to protect, quick when it is chasing the game. */
export function restartWait(kind: RestartKind, team: number, wall: boolean, dice?: Dice) {
  if (!dice) return kind === 'Kick-off' || kind === 'Penalty' || (kind === 'Free kick' && wall) ? 1.14 : 1.55
  const push = mindOf(dice).push[team]
  const [from, to] =
    kind === 'Throw-in' ? [0.8, 1.9]
      : kind === 'Goal kick' ? [1.5, 2.9]
        : kind === 'Corner' ? [1.6, 2.7]
          : kind === 'Free kick' ? (wall ? [1.7, 2.7] : [1.1, 2])
            : kind === 'Penalty' ? [1.5, 2.3]
              : [1.1, 1.9]
  // Now and then somebody takes it while the others are still turning round.
  if (push > -0.3 && (kind === 'Throw-in' || (kind === 'Free kick' && !wall)) && dice.roll() < 0.14 + 0.2 * Math.max(0, push)) return 0.5
  return (from + (to - from) * dice.roll()) * (push > 0 ? 1 - 0.35 * push : 1 - 0.45 * push)
}

/**
 * Corner routines, for the side taking it. Each man has [from depth, from width, to depth, to width] in
 * metres from the corner's goal line, width towards the corner taker, and the second he sets off.
 * They are written in the order of the men: first runner, second, third, second ball, short option.
 */
export type CornerRoute = [number, number, number, number, number]
const cornerBook: readonly (readonly CornerRoute[])[] = [
  // A dart to the near post, a check to the penalty spot and one at the far post.
  [[10.2, 6.4, 6.1, 4.3, 0.13], [12.6, -1.4, 10.1, 0.5, 0.32], [9.3, -8.4, 7.1, -5.8, 0.51], [18, 4.5, 16.4, 2.9, 0.13], [7.3, 24.8, 4.9, 26.4, 0.32]],
  // Two at the near post for the flick, one alone behind everybody.
  [[11.4, 8.8, 5.6, 4.3, 0.1], [13.6, 5.2, 7, 2.4, 0.24], [11, -6.6, 5.4, -4.6, 0.55], [18, 1.5, 14.6, -0.6, 0.4], [7.3, 24.8, 4.9, 26.4, 0.3]],
  // A crowd in front of the goalkeeper that breaks up as the ball is struck.
  [[6, 2.2, 6.2, 4.6, 0.36], [5.6, 0.3, 9.8, 0.8, 0.3], [6.2, -1.7, 6.8, -5.6, 0.42], [17, 5, 14, -3.4, 0.2], [7.3, 24.8, 4.9, 26.4, 0.3]],
  // Everyone goes in, and the ball goes to the man left at the edge of the area.
  [[10, 5.4, 5.8, 3, 0.1], [11.6, -2, 7.8, -3.4, 0.16], [9.2, -7.6, 6.4, -5.4, 0.22], [20, 1, 15.6, 3.4, 0.5], [7.3, 24.8, 4.9, 26.4, 0.3]],
]
/** The routes for a corner. Without dice, or for the player's own corners, they are always the first ones. */
export function cornerRoutes(dice?: Dice): CornerRoute[] {
  if (!dice) return cornerBook[0].map((r) => [...r])
  const mind = mindOf(dice)
  mind.corner = weighted([0.34, 0.24, 0.22, 0.2], dice.roll())
  const by = () => 1.2 * dice.roll() - 0.6
  return cornerBook[mind.corner].map(([depth, width, toDepth, toWidth, delay]) =>
    [depth + by(), width + by(), toDepth, toWidth, delay + 0.25 * dice.roll()])
}
/** Which of the five the corner is meant for. 4 is the short one, played along the ground. */
export function cornerPick(dice: Dice) {
  const odds = [[0.34, 0.27, 0.27, 0, 0.12], [0.42, 0.26, 0.2, 0, 0.12], [0.3, 0.3, 0.28, 0, 0.12], [0.13, 0.13, 0.14, 0.5, 0.1]]
  return weighted(odds[mindOf(dice).corner], dice.roll())
}

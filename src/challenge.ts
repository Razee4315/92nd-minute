import { sweet, type Aim, type Outcome, type Setup, type Shot } from './freekick'
import type { Mode } from './contest'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const memoryStore = new Map<string, string>()

function resolveStorage(storage?: StorageLike | null): StorageLike {
  if (storage) return storage
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage
    }
  } catch {
    // Fall through to in-memory storage when storage access is blocked.
  }
  return {
    getItem: (key) => memoryStore.get(key) ?? null,
    setItem: (key, value) => {
      memoryStore.set(key, value)
    },
  }
}

export function safeGet(key: string, storage?: StorageLike | null): string | null {
  try {
    return resolveStorage(storage).getItem(key)
  } catch {
    return null
  }
}

export function safeSet(key: string, value: string, storage?: StorageLike | null): void {
  try {
    resolveStorage(storage).setItem(key, value)
  } catch {
    // Ignore quota / privacy mode write failures.
  }
}

function readJson<T>(key: string, storage?: StorageLike | null): Partial<T> | null {
  const raw = safeGet(key, storage)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : null
  } catch {
    return null
  }
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export type BadgeTone = 'gold' | 'mint' | 'ice'
export type SkillBadge = { text: string; tone: BadgeTone }

export type TierMedal = 'none' | 'bronze' | 'silver' | 'gold' | 'elite'
export type TierInfo = {
  name: string
  medal: TierMedal
  nextName: string | null
  nextTarget: number | null
  progress: number
}

function solveTier(
  value: number,
  ladder: readonly { min: number; name: string; medal: TierMedal }[],
): TierInfo {
  let current = { min: 0, name: 'Contender', medal: 'none' as TierMedal }
  let next: { min: number; name: string; medal: TierMedal } | null = null
  for (const step of ladder) {
    if (value >= step.min) current = step
    else {
      next = step
      break
    }
  }
  const progress = next
    ? Math.max(0, Math.min(1, (value - current.min) / Math.max(1, next.min - current.min)))
    : 1
  return {
    name: current.name,
    medal: current.medal,
    nextName: next?.name ?? null,
    nextTarget: next?.min ?? null,
    progress,
  }
}

// ---------- Android Back & Pause Handler ----------

export type ChallengeBackOptions = {
  isDialogOpen: () => boolean
  closeDialog: () => void
  isActiveGame: () => boolean
  pauseGame: () => void
  toMainMenu: () => void
}

export function createChallengeBackHandler(opts: ChallengeBackOptions): () => boolean {
  return () => {
    if (opts.isDialogOpen()) {
      opts.closeDialog()
      return true
    }
    if (opts.isActiveGame()) {
      opts.pauseGame()
      return true
    }
    opts.toMainMenu()
    return true
  }
}

// ---------- Free Kick Challenge Progression & Objectives ----------

export const KICK_BONUS_POINTS = 75
const KICK_STORAGE_KEY = '92.kick.progress'

export type KickProgress = {
  bestClassic: number
  bestEndless: number
  bestStreak: number
  bestKick: number
  fastestGoal: number
  goals: number
  bullseyes: number
  objectives: number
  runs: number
  duelWins: [number, number]
}

export function loadKickProgress(storage?: StorageLike | null): KickProgress {
  const saved = readJson<KickProgress>(KICK_STORAGE_KEY, storage)
  const legacyClassic = num(safeGet('92.best', storage))
  const legacyEndless = num(safeGet('92.endless', storage))
  const wins = Array.isArray(saved?.duelWins)
    ? ([num(saved.duelWins[0]), num(saved.duelWins[1])] as [number, number])
    : ([0, 0] as [number, number])
  return {
    bestClassic: Math.max(num(saved?.bestClassic), legacyClassic),
    bestEndless: Math.max(num(saved?.bestEndless), legacyEndless),
    bestStreak: num(saved?.bestStreak),
    bestKick: num(saved?.bestKick),
    fastestGoal: num(saved?.fastestGoal),
    goals: num(saved?.goals),
    bullseyes: num(saved?.bullseyes),
    objectives: num(saved?.objectives),
    runs: num(saved?.runs),
    duelWins: wins,
  }
}

export function saveKickProgress(progress: KickProgress, storage?: StorageLike | null): void {
  safeSet(KICK_STORAGE_KEY, JSON.stringify(progress), storage)
  if (progress.bestClassic > 0) safeSet('92.best', String(progress.bestClassic), storage)
  if (progress.bestEndless > 0) safeSet('92.endless', String(progress.bestEndless), storage)
}

export type KickObjectiveId =
  | 'star-power'
  | 'curl-goal'
  | 'top-corner'
  | 'bullseye'
  | 'thunderbolt'

export type KickObjective = {
  id: KickObjectiveId
  label: string
  shortLabel: string
  check: (shot: Pick<Shot, 'scored' | 'result' | 'power' | 'speed'>, aim: Aim, setup: Setup) => boolean
}

const kickObjectives: Record<KickObjectiveId, KickObjective> = {
  'star-power': {
    id: 'star-power',
    label: 'Score with green Star power',
    shortLabel: 'Star power goal',
    check: (shot) => shot.scored && sweet(shot.power),
  },
  'curl-goal': {
    id: 'curl-goal',
    label: 'Bend the ball into the goal',
    shortLabel: 'Score with a bend',
    check: (shot, aim) => shot.scored && aim.curl !== 0,
  },
  'top-corner': {
    id: 'top-corner',
    label: 'Finish into a top corner',
    shortLabel: 'Top corner goal',
    check: (shot) => shot.scored && (shot.result === 'Top bins' || shot.result === 'Bullseye'),
  },
  bullseye: {
    id: 'bullseye',
    label: 'Strike the star target',
    shortLabel: 'Hit the star',
    check: (shot) => shot.scored && shot.result === 'Bullseye',
  },
  thunderbolt: {
    id: 'thunderbolt',
    label: 'Blast a 96+ km/h goal',
    shortLabel: '96+ km/h goal',
    check: (shot) => shot.scored && shot.speed >= 96,
  },
}

const classicObjectiveSets: readonly (readonly KickObjectiveId[])[] = [
  ['star-power', 'curl-goal', 'curl-goal', 'top-corner', 'bullseye'],
  ['bullseye', 'star-power', 'top-corner', 'curl-goal', 'thunderbolt'],
  ['top-corner', 'curl-goal', 'star-power', 'thunderbolt', 'bullseye'],
]

const endlessObjectiveOrder: readonly KickObjectiveId[] = [
  'star-power',
  'curl-goal',
  'top-corner',
  'thunderbolt',
  'bullseye',
]

export function kickObjectiveFor(
  mode: Mode,
  round: number,
  setup: Setup,
  runIndex = 0,
): KickObjective {
  if (mode === 'Sudden death') {
    const pick = endlessObjectiveOrder[(round + runIndex) % endlessObjectiveOrder.length]
    if (pick === 'top-corner' && setup.high < 1) return kickObjectives['curl-goal']
    return kickObjectives[pick]
  }
  const set = classicObjectiveSets[Math.abs(runIndex) % classicObjectiveSets.length]
  const id = set[Math.min(round, set.length - 1)]
  // Stage 2 has a low bonus star, so avoid asking for top-corner if the star sits low.
  if (id === 'top-corner' && setup.high < 1) return kickObjectives['curl-goal']
  return kickObjectives[id]
}

export type KickEvalInput = {
  shot: Pick<Shot, 'scored' | 'result' | 'points' | 'power' | 'speed'>
  aim: Aim
  setup: Setup
  objective: KickObjective
  streakBefore: number
}

export type KickEvaluation = {
  objectiveHit: boolean
  bonusPoints: number
  totalKickPoints: number
  streakAfter: number
  callout: string
  badges: SkillBadge[]
  tip: string
}

export function kickCoachingTip(
  shot: Pick<Shot, 'result' | 'power'>,
  aim: Aim,
): string {
  if (shot.result === 'Blocked') {
    return aim.curl === 0 ? 'Bend it around the wall' : 'Aim wider past the wall'
  }
  if (shot.result === 'Saved') return 'Aim closer to a post or top corner'
  if (shot.result === 'Off the post' || shot.result === 'Crossbar') {
    return 'Inches away — nudge your aim inside'
  }
  if (shot.power > 0.82) return 'Release earlier inside the green zone'
  if (shot.power < 0.61) return 'Hold longer to reach the green zone'
  return 'Keep your target inside the posts'
}

export function evaluateKick(input: KickEvalInput): KickEvaluation {
  const { shot, aim, setup, objective, streakBefore } = input
  const objectiveHit = objective.check(shot, aim, setup)
  const bonusPoints = objectiveHit ? KICK_BONUS_POINTS : 0
  const totalKickPoints = shot.points + bonusPoints
  const streakAfter = shot.scored ? streakBefore + 1 : 0
  const isSweet = sweet(shot.power)
  const badges: SkillBadge[] = []

  if (shot.scored) {
    if (objectiveHit) badges.push({ text: '★ Bonus +' + KICK_BONUS_POINTS, tone: 'gold' })
    if (shot.result === 'Bullseye') badges.push({ text: 'Bullseye', tone: 'gold' })
    else if (shot.result === 'Top bins') badges.push({ text: 'Top bins', tone: 'gold' })
    if (isSweet) badges.push({ text: 'Star power', tone: 'mint' })
    if (aim.curl !== 0) badges.push({ text: aim.curl < 0 ? 'Left whip' : 'Right whip', tone: 'ice' })
    if (streakAfter >= 2) badges.push({ text: streakAfter + ' in a row', tone: 'mint' })
    if (setup.distance >= 25 && badges.length < 4) badges.push({ text: Math.round(setup.distance) + 'm strike', tone: 'ice' })
  } else {
    badges.push({ text: Math.round(shot.speed) + ' km/h', tone: 'ice' })
    if (isSweet) badges.push({ text: 'Good power', tone: 'mint' })
    if (aim.curl !== 0) badges.push({ text: aim.curl < 0 ? 'Bent left' : 'Bent right', tone: 'ice' })
  }

  let callout = ''
  if (shot.scored) {
    if (shot.result === 'Bullseye' && isSweet) callout = 'PINPOINT BULLSEYE'
    else if (objectiveHit) callout = 'BONUS COMPLETE +' + KICK_BONUS_POINTS
    else if (aim.curl !== 0 && shot.speed >= 96) callout = 'CURLED SCREAMER'
    else if (shot.result === 'Top bins') callout = 'TOP BINS'
    else if (streakAfter >= 3) callout = streakAfter + ' IN A ROW'
    else if (setup.distance >= 25) callout = 'LONG-RANGE ROCKET'
    else if (isSweet) callout = 'STAR STRIKE'
  } else if (shot.result === 'Off the post' || shot.result === 'Crossbar') {
    callout = 'SO CLOSE'
  }

  return {
    objectiveHit,
    bonusPoints,
    totalKickPoints,
    streakAfter,
    callout,
    badges: badges.slice(0, 4),
    tip: shot.scored
      ? isSweet
        ? 'Perfect power'
        : objectiveHit
          ? objective.shortLabel
          : 'On target'
      : kickCoachingTip(shot, aim),
  }
}

const classicKickLadder = [
  { min: 450, name: 'Club', medal: 'bronze' },
  { min: 750, name: 'Captain', medal: 'silver' },
  { min: 1050, name: 'Maestro', medal: 'gold' },
  { min: 1350, name: 'Legend', medal: 'elite' },
] as const

const endlessKickLadder = [
  { min: 3, name: 'Hot Foot', medal: 'bronze' },
  { min: 5, name: 'Dead Ball', medal: 'silver' },
  { min: 8, name: 'Clinical', medal: 'gold' },
  { min: 12, name: 'Unstoppable', medal: 'elite' },
] as const

export function kickTier(mode: Mode, score: number, streak: number): TierInfo {
  return mode === 'Sudden death'
    ? solveTier(streak, endlessKickLadder)
    : solveTier(score, classicKickLadder)
}

export type KickRunSummary = {
  mode: Mode
  score: number
  streak: number
  winner?: 0 | 1 | null
  baselineBest?: number
}

export function recordKickRun(
  progress: KickProgress,
  summary: KickRunSummary,
  storage?: StorageLike | null,
): { isNewBest: boolean; prevBest: number; delta: number; tier: TierInfo } {
  const storedBest =
    summary.mode === 'Sudden death'
      ? progress.bestEndless
      : summary.mode === 'Free kick'
        ? progress.bestClassic
        : 0
  const prevBest = summary.baselineBest ?? storedBest
  const isNewBest = summary.mode !== 'Duel' && summary.score > prevBest
  const delta = summary.score - prevBest
  progress.runs += 1
  if (summary.mode === 'Free kick' && summary.score > progress.bestClassic) {
    progress.bestClassic = summary.score
  } else if (summary.mode === 'Sudden death' && summary.score > progress.bestEndless) {
    progress.bestEndless = summary.score
  } else if (summary.mode === 'Duel' && (summary.winner === 0 || summary.winner === 1)) {
    progress.duelWins[summary.winner] += 1
  }
  if (summary.streak > progress.bestStreak) progress.bestStreak = summary.streak
  saveKickProgress(progress, storage)
  return {
    isNewBest,
    prevBest,
    delta,
    tier: kickTier(summary.mode, summary.score, summary.streak),
  }
}

// ---------- Counterattack (3v2) Challenge Progression & Objectives ----------

export const BREAK_BONUS_POINTS = 75
const BREAK_STORAGE_KEY = '92.break.progress'

export type BreakProgress = {
  bestScore: number
  bestGoals: number
  fastestGoal: number // elapsed seconds (0 means none recorded yet)
  bestStreak: number
  sweeps: number
  goals: number
  objectives: number
  runs: number
}

export function loadBreakProgress(storage?: StorageLike | null): BreakProgress {
  const saved = readJson<BreakProgress>(BREAK_STORAGE_KEY, storage)
  return {
    bestScore: num(saved?.bestScore),
    bestGoals: Math.min(5, num(saved?.bestGoals)),
    fastestGoal: num(saved?.fastestGoal),
    bestStreak: num(saved?.bestStreak),
    sweeps: num(saved?.sweeps),
    goals: num(saved?.goals),
    objectives: num(saved?.objectives),
    runs: num(saved?.runs),
  }
}

export function saveBreakProgress(progress: BreakProgress, storage?: StorageLike | null): void {
  safeSet(BREAK_STORAGE_KEY, JSON.stringify(progress), storage)
}

export type BreakObjectiveId =
  | 'team-move'
  | 'lob-assist'
  | 'beat-clock'
  | 'curled-finish'
  | 'star-strike'
  | 'tiki-taka'
  | 'top-bins'
  | 'solo-break'

export type BreakAttemptInput = {
  scored: boolean
  result: string
  passes: number
  usedLob: boolean
  curl: number
  left: number
  elapsedToGoal: number
  power: number
  speed: number
  hasFlight: boolean
  objective: BreakObjective
  streakBefore: number
}

export type BreakObjective = {
  id: BreakObjectiveId
  label: string
  shortLabel: string
  check: (input: Omit<BreakAttemptInput, 'objective' | 'streakBefore'>) => boolean
}

const breakObjectives: Record<BreakObjectiveId, BreakObjective> = {
  'team-move': {
    id: 'team-move',
    label: 'Score after a teammate pass',
    shortLabel: 'Pass & score',
    check: (a) => a.scored && a.passes >= 1,
  },
  'lob-assist': {
    id: 'lob-assist',
    label: 'Score after a lobbed pass',
    shortLabel: 'Lob assist goal',
    check: (a) => a.scored && a.usedLob && a.passes >= 1,
  },
  'beat-clock': {
    id: 'beat-clock',
    label: 'Score with 6s+ left on the clock',
    shortLabel: '6s+ left finish',
    check: (a) => a.scored && a.left >= 6,
  },
  'curled-finish': {
    id: 'curled-finish',
    label: 'Bend the shot into the goal',
    shortLabel: 'Curled goal',
    check: (a) => a.scored && a.curl !== 0,
  },
  'star-strike': {
    id: 'star-strike',
    label: 'Score with green Star power',
    shortLabel: 'Star power goal',
    check: (a) => a.scored && sweet(a.power),
  },
  'tiki-taka': {
    id: 'tiki-taka',
    label: 'Score after 2+ passes',
    shortLabel: '2+ pass move',
    check: (a) => a.scored && a.passes >= 2,
  },
  'top-bins': {
    id: 'top-bins',
    label: 'Finish into the top corner',
    shortLabel: 'Top corner goal',
    check: (a) => a.scored && a.result === 'Top bins',
  },
  'solo-break': {
    id: 'solo-break',
    label: 'Score on a solo run (0 passes)',
    shortLabel: 'Solo break goal',
    check: (a) => a.scored && a.passes === 0,
  },
}

const breakObjectiveSets: readonly (readonly BreakObjectiveId[])[] = [
  ['team-move', 'lob-assist', 'beat-clock', 'curled-finish', 'star-strike'],
  ['beat-clock', 'tiki-taka', 'curled-finish', 'lob-assist', 'top-bins'],
  ['solo-break', 'team-move', 'star-strike', 'tiki-taka', 'beat-clock'],
]

export function breakObjectiveFor(level: number, runIndex = 0): BreakObjective {
  const set = breakObjectiveSets[Math.abs(runIndex) % breakObjectiveSets.length]
  return breakObjectives[set[Math.max(0, Math.min(level, set.length - 1))]]
}

export type BreakEvaluation = {
  points: number
  bonusPoints: number
  objectiveHit: boolean
  streakAfter: number
  badges: SkillBadge[]
  tip: string
  headline: string
}

export function breakCoachingTip(
  result: string,
  power: number,
  passes: number,
  hasFlight: boolean,
): string {
  if (!hasFlight) {
    if (result === 'Saved') return 'Shoot or square the ball before the keeper closes you down'
    if (result === 'Time up') return 'Shoot earlier before the clock expires'
    if (result === 'Intercepted') return 'Lob over the defender or create a cleaner lane'
    return passes === 0 ? 'Pass early or sprint wide past the defender' : 'Create space before holding the ball'
  }
  const outcome = result as Outcome
  if (outcome === 'Saved') return 'Steer the crosshair closer to a corner'
  if (outcome === 'Blocked') return 'Pass wide or shoot around the closing defender'
  if (outcome === 'Off the post' || outcome === 'Crossbar') return 'Inches away — slight aim adjustment'
  if (power > 0.82) return 'Release earlier in the green zone'
  if (power < 0.61) return 'Hold longer to reach green power'
  return 'Steer inside the posts while charging'
}

export function evaluateBreakAttempt(input: BreakAttemptInput): BreakEvaluation {
  const { scored, result, passes, usedLob, curl, left, power, speed, hasFlight, objective, streakBefore } =
    input
  const objectiveHit = objective.check(input)
  const bonusPoints = objectiveHit ? BREAK_BONUS_POINTS : 0
  const streakAfter = scored ? streakBefore + 1 : 0
  const isSweet = hasFlight && sweet(power)
  const badges: SkillBadge[] = []
  let points = 0

  if (scored) {
    const finishBonus = result === 'Top bins' ? 50 : 0
    const powerBonus = isSweet ? 25 : 0
    const passBonus = passes >= 2 ? 60 : passes === 1 ? 35 : 0
    const lobBonus = usedLob && passes >= 1 ? 25 : 0
    const curlBonus = curl !== 0 ? 20 : 0
    const paceBonus = Math.min(50, Math.floor(Math.max(0, left)) * 5)
    points = 100 + finishBonus + powerBonus + passBonus + lobBonus + curlBonus + paceBonus + bonusPoints

    badges.push({ text: '+' + points + ' pts', tone: 'gold' })
    if (objectiveHit) badges.push({ text: '★ Bonus +' + BREAK_BONUS_POINTS, tone: 'gold' })
    if (result === 'Top bins') badges.push({ text: 'Top bins', tone: 'gold' })
    if (isSweet) badges.push({ text: 'Star strike', tone: 'mint' })
    if (usedLob && passes >= 1) badges.push({ text: 'Lob assist', tone: 'ice' })
    else if (passes >= 2) badges.push({ text: passes + '-pass move', tone: 'ice' })
    else if (passes === 1) badges.push({ text: 'Assisted', tone: 'ice' })
    if (curl !== 0) badges.push({ text: 'Curled', tone: 'ice' })
    if (left >= 7) badges.push({ text: left.toFixed(1) + 's left', tone: 'mint' })
  } else {
    if (hasFlight) {
      badges.push({ text: Math.round(speed) + ' km/h', tone: 'ice' })
      if (isSweet) badges.push({ text: 'Good power', tone: 'mint' })
    }
    if (passes > 0) badges.push({ text: passes + (passes === 1 ? ' pass' : ' passes'), tone: 'ice' })
    if (left > 0 && hasFlight) badges.push({ text: left.toFixed(1) + 's left', tone: 'ice' })
  }

  let headline = scored ? 'Goal!' : 'Chance over'
  if (scored) {
    if (objectiveHit) headline = 'Bonus goal! +' + points + ' pts'
    else if (streakAfter >= 3) headline = streakAfter + ' in a row! +' + points + ' pts'
    else headline = 'Goal! +' + points + ' pts'
  }

  return {
    points,
    bonusPoints,
    objectiveHit,
    streakAfter,
    badges: badges.slice(0, 4),
    tip: scored
      ? Math.round(speed) +
        ' km/h, ' +
        passes +
        (passes === 1 ? ' pass' : ' passes') +
        (isSweet ? ', Star strike' : '')
      : breakCoachingTip(result, power, passes, hasFlight),
    headline,
  }
}

const breakLadder = [
  { min: 400, name: 'Starter', medal: 'bronze' },
  { min: 700, name: 'Clinical', medal: 'silver' },
  { min: 975, name: 'Counter King', medal: 'gold' },
  { min: 1225, name: '92nd Legend', medal: 'elite' },
] as const

export function breakTier(score: number): TierInfo {
  return solveTier(score, breakLadder)
}

export type BreakRunSummary = {
  score: number
  goals: number
  bestRunStreak: number
  fastestGoal: number // 0 if no goal scored
  baselineBest?: number
}

export function recordBreakRun(
  progress: BreakProgress,
  summary: BreakRunSummary,
  storage?: StorageLike | null,
): { isNewBest: boolean; prevBest: number; delta: number; tier: TierInfo } {
  const prevBest = summary.baselineBest ?? progress.bestScore
  const isNewBest = summary.score > prevBest && summary.score > 0
  const delta = summary.score - prevBest
  progress.runs += 1
  if (summary.score > progress.bestScore) progress.bestScore = summary.score
  if (summary.goals > progress.bestGoals) progress.bestGoals = summary.goals
  if (summary.bestRunStreak > progress.bestStreak) progress.bestStreak = summary.bestRunStreak
  if (summary.goals === 5) progress.sweeps += 1
  if (
    summary.fastestGoal > 0 &&
    (progress.fastestGoal === 0 || summary.fastestGoal < progress.fastestGoal)
  ) {
    progress.fastestGoal = Number(summary.fastestGoal.toFixed(1))
  }
  saveBreakProgress(progress, storage)
  return {
    isNewBest,
    prevBest,
    delta,
    tier: breakTier(summary.score),
  }
}

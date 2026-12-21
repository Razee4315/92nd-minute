import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { restartRoll, restartVelocity, type RestartAim } from './restartStrike'
import { advance, R, smooth, slideDuration, playerHeight, throwCenter } from './play'
import { jump, sweet } from './freekick'
import { dominantFoot } from './motionHelpers'
import {
  clearSpin,
  dragFlightTime,
  groundLaunchSpeed,
  groundPassTime,
  lateralPerp,
  launchHorizontalSpeed,
  PASS_ROLL,
  resolveWoodworkCollision,
  roleTraits,
  stepBallPhysics,
  stepPlayerKinematics,
  turnToward,
  type KinematicOpts,
  type SpinState,
} from './matchPhysics'
import {
  buildTacticalContext,
  chooseAIDecision,
  chooseSwitchTarget,
  classifyLoft,
  computeAIDribbleWish,
  computeOffBallTarget,
  difficultyProfile,
  planThroughBall,
  selectReceiver,
  type ContextHelpers,
  type TacticalContext,
  type TacticalMentality,
} from './matchAI'
export type { TacticalMentality }
import {
  fullLengthHeaderAim,
  fullLengthHoldDelay,
  fullLengthPassScatter,
  fullLengthTackleCheck,
  fullLengthThinkDelay,
} from './fullLength'

export const formations = {
  '4-3-3': [
    [3, 0],
    [22, -24],
    [20, -8],
    [20, 8],
    [22, 24],
    [36, -14],
    [32, 0],
    [36, 14],
    [46, -22],
    [48, 0],
    [46, 22],
  ],
  '4-4-2': [
    [3, 0],
    [21, -24],
    [19, -8],
    [19, 8],
    [21, 24],
    [36, -23],
    [33, -7],
    [33, 7],
    [36, 23],
    [48, -7],
    [48, 7],
  ],
  '3-5-2': [
    [3, 0],
    [20, -15],
    [18, 0],
    [20, 15],
    [34, -26],
    [33, -12],
    [30, 0],
    [33, 12],
    [34, 26],
    [48, -7],
    [48, 7],
  ],
}
export type Shape = keyof typeof formations
export const numbers = [
  [1, 20, 3, 4, 18, 8, 5, 21, 23, 10, 9],
  [-1, -2, -12, -16, -19, -8, -6, -7, -10, -20, -21],
]
export const reserves = [
  { number: 2, name: 'Naqvi' },
  { number: 6, name: 'Mehdi' },
  { number: 11, name: 'Rasool' },
  { number: 14, name: 'Ansari' },
  { number: 17, name: 'Turabi' },
]
export const names = [
  ['Sadiq', 'Abbas', 'Hussain', 'Karim', 'Ali', 'Haidri', 'Ibrahim', 'Askari', 'Zaidi', 'Raza', 'Jafri'],
  ['Hassan', 'Yousuf', 'Nabi', 'Murtaza', 'Ismail', 'Malik', 'Mustafa', 'Kazim', 'Haider', 'Musa', 'Mir'],
]
export type Phase = 'restart' | 'play' | 'goal' | 'interval' | 'full'
type Restart =
  'Kick-off' | 'Throw-in' | 'Corner' | 'Goal kick' | 'Offside' | 'Free kick' | 'Penalty'
type Action = 'pass' | 'lob' | 'through' | 'shot'
export type ShotType = 'normal' | 'finesse' | 'driven' | 'chip' | 'header' | 'volley'
export type ShotStyle = 'normal' | 'finesse' | 'driven' | 'chip'
export type GoalMeta = {
  speedKmh: number
  distanceM: number
  shotType: ShotType
  assist: string
  badge: string
}
export type PlayerRating = {
  index: number
  team: number
  name: string
  number: number
  role: number
  rating: number
  goals: number
  assists: number
  passesCompleted: number
  tackles: number
  saves: number
  motm: boolean
}
export type Sound =
  | 'pass'
  | 'touch'
  | 'kick'
  | 'post'
  | 'save'
  | 'goal'
  | 'whistle'
  | 'half'
  | 'end'
  | 'slide'
  | 'impact'
  | 'card'
  | 'nearmiss'
  | 'net'
  | 'bounce'
  | 'header'
  | 'scuff'
export type Input = {
  x: number
  z: number
  freePass?: boolean
  sprint: boolean
  press: boolean
  giveAndGo?: boolean
  shield?: boolean
  /** The direction came from a stick, so while charging it points at a place in the goal. */
  analog?: boolean
}
export const neutral: Input = { x: 0, z: 0, sprint: false, press: false }
const cap = MathUtils.clamp,
  up = new V(0, 1, 0)
const v = (x: number, z: number) => new V(x, 0, z)
const unit = (x: number, z: number) => v(x, z).normalize()
const gap = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)

const _cpuShapes: readonly Shape[] = ['4-3-3', '4-4-2', '3-5-2']
const _kinOpts: KinematicOpts = {
  closeControl: false,
  carrying: false,
  traits: roleTraits(0, '4-3-3'),
}
const _chase = new V()
const _wish = new V()
const _intercept = new V()
const _jockeyDest = new V()
const _toGoal = new V()
const _perp = new V()
const _inputVec = new V()
const _carryStep = new V()
const _carryHands = new V()
const _carryTo = new V()
const _carryOld = new V()
const _carryAxis = new V()
const _carryQ = new Quaternion()
const _meetLine = new V()
const _touchDir = new V()
const _look = new V()
/** Seconds of holding Shoot from a touch to full power. */
export const chargeSeconds = 0.8
/** A press shorter than this is a natural finish: placement and weight are chosen for you. */
const tapSeconds = 0.13
/** How long a pass or shot ordered before the ball arrives stays ordered. */
const bufferSeconds = 1.1
/** A standing tackle from outside touching distance steps in for this long. */
const lungeSeconds = 0.24
const strideBrake = 0.16
const meanStrideSpeed = 1 - strideBrake / 2
const _refTarget = new V()
const _refLane = new V()
const _refSide = new V()
const _refWish = new V()
const _flyAway = new V()
const _prevBallPos = new V()
const _flyNearby: Footballer[] = []
const _flyNearbyDist: number[] = []
const stats = () => ({
  goals: 0,
  shots: 0,
  target: 0,
  passes: 0,
  completed: 0,
  seconds: 0,
  possessionTime: 0,
  xg: 0,
  saves: 0,
  corners: 0,
  offsides: 0,
  fouls: 0,
  yellows: 0,
  reds: 0,
})
function runner(i: number) {
  const team = +(i >= 11),
    role = i % 11
  return {
    i,
    team,
    role,
    number: numbers[team][role],
    name: names[team][role],
    pos: new V(),
    vel: new V(),
    face: v(team ? -1 : 1, 0),
    cycle: (i * 0.382) % 1,
    bank: 0,
    energy: 1,
    kick: -5,
    stun: 0,
    tackle: 0,
    slide: 0,
    slideSpeed: 0,
    connected: false,
    fall: 0,
    sentOff: false,
    yellows: 0,
    holding: false,
    wall: false,
    dive: 0,
    height: 1,
    throwing: -5,
    distribute: -5,
    recovery: -1,
    saveReach: 0,
    saveHeight: 1,
    jockey: 0,
    shield: 0,
    shieldSide: 0,
    strikeHeight: R,
    trap: 0,
    trapHeight: 0,
    kickStyle: 0,
    header: -5,
    passRun: 0,
    // Motion state owned by the step: acceleration, yaw rate, last intention, eased destination.
    ax: 0,
    az: 0,
    turn: 0,
    wantX: 0,
    wantZ: 0,
    destX: 0,
    destZ: 0,
    destAt: -9,
    settled: false,
    lunge: 0,
  }
}
/** Repeatable noise in -1..1 for touches, kicks and scans. */
const wobble = (a: number, b: number) => {
  const n = Math.sin(a * 91.7 + b * 47.3) * 9631.7
  return (n - Math.floor(n)) * 2 - 1
}
export type Footballer = ReturnType<typeof runner>
export const booking = { approach: 0.92, first: 1.53, red: 2.42, end: 3.35 } as const

export class Match {
  forfeitedBy: 0 | 1 | null = null
  players = Array.from({ length: 22 }, (_, i) => runner(i))
  stats = [stats(), stats()]
  incident: {
    offender: number
    victim: number
    card: 'yellow' | 'second' | 'red' | null
    at: V
    age: number
    arrivals: Map<number, { slot: V; previous: V }>
  } | null = null
  referee = { pos: v(45, 8), face: v(1, 0), vel: new V(), cycle: 0 }
  private backpass = -1
  wallJump = -5
  private manualKeeper = -1
  mentality: [TacticalMentality, TacticalMentality] = ['balanced', 'balanced']
  emotePlayer = -1
  emoteKind = 0
  emoteAt = -99
  lastGoalMeta: GoalMeta | null = null
  lastKickSpeed = 0
  lastImpactSpeed = 0
  lastSaveSpeed = 0
  lastBounceSpeed = 0
  lastNetSpeed = 0
  lastNearMissCloseness = 0.75
  /** Juice hooks for camera, haptics and sound. Times are match time; strength runs 0..1. */
  strikeAt = -9
  lastStrikePower = 0
  impactAt = -9
  impactPower = 0
  /** Last dribble touch: when, and with which foot (-1 left, 1 right). */
  touchAt = -9
  touchFoot = 1
  /** Chosen height on the goal, or -1 to let the power decide. */
  aimY = -1
  scoreLog: {
    team: number
    name: string
    minute: number
    speedKmh?: number
    distanceM?: number
    shotType?: ShotType
    assist?: string
    badge?: string
  }[] = []
  ball = { p: new V(), v: new V(), q: new Quaternion() }
  phase: Phase = 'restart'
  surface: 'grass' | 'soil' = 'grass'
  restart: Restart = 'Kick-off'
  manualAim: RestartAim | null = null
  reason = ''
  timer = 0
  half = 1
  elapsed = 0
  time = 0
  control = 9
  owner = 9
  lastTouch = 9
  target = -1
  offside = new Set<number>()
  possession = 0
  held = 0
  switchTime = 0
  aim = 0
  spin = 0
  charge = -1
  shot = false
  star = false
  get trailAge() {
    return this.star && this.shot && !this.holder && this.phase === 'play' ? this.flight : 0
  }
  bend = 0
  scoredBy = -1
  celebrationStyle = 0
  goalSide = 1
  celebrationRun = new V()
  bench = [...reserves]
  changes = new Map<number, number>()
  hit = new V()
  tickSounds: Sound[] = []
  pending: {
    action: Action
    at: number
    velocity: V
    spot: V
    from: V
    curve: number
    throwIn: boolean
    punt: boolean
    exempt: boolean
    giveAndGo?: boolean
    shotType?: ShotType
    knuckle?: number
    fromSet?: Restart | null
    approach?: { start: V; plant: V; duration: number }
    stride?: { start: V; travel: V; duration: number }
  } | null = null
  private flight = 0
  private passSpot: V | null = null
  private cornerRuns: { p: Footballer; target: V; delay: number }[] = []
  private postGrace = 0
  private nextAI = 0
  private blockedUntil = 0
  private turn = 0
  private intendedPass = false
  private firstTouch: {
    action: Action
    dir: V
    power: number
    until: number
    shotStyle?: ShotStyle
    giveAndGo?: boolean
    aimed?: boolean
  } | null = null
  private pendingShotStyle: ShotStyle = 'normal'
  private lastInput = neutral
  private nextStep = 0
  private kickerTeam = 0
  private ballSpin: SpinState = { side: 0, top: 0, rate: 0, knuckle: 0 }
  private pendingTopSpin = 0
  private touchSettle = 0
  /** Length of the current dribble touch, its roll-out drag and where it should end up. */
  private touchTime = 0
  private touchDrag = 0
  private touchGap = 0.46
  private touchSide = 0
  private pendingRoll = 0
  private aimed = false
  /** The shot being struck came from a tap, so it goes at once. */
  private tapped = false
  /** Last header. The ball has to get clear before anyone else can head it. */
  private headerAt = -9
  /** A standing tackle asked for early waits until this time for the ball to come within reach. */
  private tackleOrder = -1
  /** The shot was placed by hand, so the stick no longer moves it. */
  private placed = false
  private touchKick = new V()
  private prevPasser = -1
  private lastPassTime = -99
  private assistCandidate = -1
  private assistTeam = -1
  private assistTime = -99
  private shotOrigin = new V()
  private shotSpeedMps = 0
  private shotType: ShotType = 'normal'
  private shotCurve = 0
  private shotWasStar = false
  private shotFromSet: Restart | null = null
  private netHit = false
  private lastScuffTime = -99
  private playerMetrics = Array.from({ length: 22 }, () => ({
    goals: 0,
    assists: 0,
    passesCompleted: 0,
    tackles: 0,
    saves: 0,
    shotsOnTarget: 0,
  }))
  private readonly cpuShape: Shape
  private hasWall = false
  private tacticalCtx: TacticalContext | null = null
  private tacticalCtxTime = -1
  private tacticalCtxOwner = -2
  private tacticalCtxPhase: Phase = 'restart'
  private tacticalCtxHalf = 0
  private tacticalCtxTarget = -2
  private tacticalCtxLoose = false
  private tacticalCtxPossession = -1
  private tacticalCtxBallX = 0
  private tacticalCtxBallZ = 0
  private readonly _helpers: ContextHelpers = {
    dir: (team) => this.dir(team),
    distance: (team, x) => this.distance(team, x),
    base: (p) => this.base(p as Footballer),
    shapeOf: (team) => this.shapeOf(team),
    isOffside: (p, origin) => this.isOffside(p as Footballer, origin),
    exempt: false,
  }
  constructor(
    public minutes = 4,
    public difficulty = 1,
    public shape: Shape = '4-3-3',
    public auto = false,
    public away = false,
    private variation = 0,
  ) {
    if (variation === 0) this.cpuShape = '4-3-3'
    else {
      const h = Math.sin(variation * 127.1 + 3.7) * 43758.5453123
      this.cpuShape = _cpuShapes[Math.floor((h - Math.floor(h)) * 3)]
    }
    this.resetKick(Number(away))
  }
  get active() {
    return this.players[this.control]
  }
  private get fullLength() {
    return this.minutes === 90
  }
  get receiving() {
    return (
      !this.holder && this.intendedPass && this.target === this.control && this.possession === 0
    )
  }
  private get looseApproach() {
    if (this.holder || this.shot || this.phase !== 'play' || this.active.team !== 0) return false
    const dist = gap(this.active.pos, this.ball.p)
    if (dist >= 3.8) return false
    const inAttackBox = this.distance(0, this.ball.p.x) < 18 && Math.abs(this.ball.p.z) < 20.5
    const approaching =
      (this.active.pos.x - this.ball.p.x) * this.ball.v.x +
        (this.active.pos.z - this.ball.p.z) * this.ball.v.z >
      0.5
    const maxY = inAttackBox || approaching ? 2.25 : 1.65
    return (
      this.ball.p.y < maxY && (dist < 3.5 || (this.ball.p.y > 1.15 && (inAttackBox || approaching)))
    )
  }
  get aerialSpot(): V | null {
    return this.passSpot
  }
  cancelInput() {
    this.tackleOrder = -1
    this.charge = this.aimY = -1
    this.firstTouch = null
    this.pendingShotStyle = 'normal'
  }
  setMentality(team: number, m: TacticalMentality) {
    if (team === 0 || team === 1) {
      this.mentality[team] = m
      this.tacticalCtx = null
    }
  }
  get holder() {
    return this.players[this.owner]
  }
  get keeperAI() {
    return this.holder?.role === 0 && this.manualKeeper !== this.owner
  }
  get power() {
    return this.charge < 0 ? 0 : cap((this.time - this.charge) / chargeSeconds, 0, 1)
  }
  get clock() {
    return Math.min(this.half * 2700, 2700 * (this.half - 1) + (this.elapsed * 90) / this.minutes)
  }
  get stoppageSeconds() {
    if (this.clock < this.half * 2700) return 0
    const reg = this.minutes * 30
    const overrun = this.elapsed > reg ? ((this.elapsed - reg) * 90) / this.minutes : 0
    return Math.round(overrun)
  }
  playerRatings(): PlayerRating[] {
    const g0 = this.stats[0].goals
    const g1 = this.stats[1].goals
    const out: PlayerRating[] = []
    let bestIdx = -1
    let bestKey = -Infinity
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i]
      const m = this.playerMetrics[i]
      const diff = p.team === 0 ? g0 - g1 : g1 - g0
      const base = diff > 0 ? 6.4 : diff <= -2 ? 6.0 : 6.2
      const raw =
        base +
        m.goals * 1.15 +
        m.assists * 0.75 +
        Math.min(0.9, m.passesCompleted * 0.04) +
        Math.min(1.1, m.tackles * 0.24) +
        Math.min(1.5, m.saves * 0.38) +
        Math.min(0.45, m.shotsOnTarget * 0.15) -
        p.yellows * 0.25 -
        (p.sentOff ? 1.1 : 0)
      const rating = Math.round(cap(raw, 6.0, 9.9) * 10) / 10
      const entry: PlayerRating = {
        index: p.i,
        team: p.team,
        name: p.name,
        number: p.number,
        role: p.role,
        rating,
        goals: m.goals,
        assists: m.assists,
        passesCompleted: m.passesCompleted,
        tackles: m.tackles,
        saves: m.saves,
        motm: false,
      }
      out.push(entry)
      if (!p.sentOff) {
        const key =
          rating * 1000 +
          m.goals * 40 +
          m.assists * 25 +
          m.saves * 15 +
          m.tackles * 8 +
          m.passesCompleted * 0.5
        if (key > bestKey) {
          bestKey = key
          bestIdx = i
        }
      }
    }
    if (bestIdx >= 0) out[bestIdx].motm = true
    return out
  }
  get live() {
    return !this.incident && (this.phase === 'play' || this.phase === 'restart')
  }
  dir(team: number) {
    return (team === Number(this.away) ? 1 : -1) * (this.half === 1 ? 1 : -1)
  }
  distance(team: number, x: number) {
    return this.dir(team) > 0 ? 105 - x : x
  }
  private still(p: Footballer) {
    p.vel.setScalar(0)
    p.ax = p.az = p.turn = p.wantX = p.wantZ = p.lunge = 0
    p.settled = false
    p.destAt = -9
  }
  private place(p: Footballer, x: number, z: number) {
    p.pos.set(x, 0, z)
    this.still(p)
    p.face.set(this.dir(p.team), 0, 0)
    p.stun = p.tackle = p.slide = p.dive = p.bank = 0
    p.fall = 0
    p.holding = false
    p.height = 1
    p.recovery = -1
    p.kick = p.throwing = p.distribute = -5
    p.jockey = p.shield = p.shieldSide = p.trap = p.trapHeight = p.kickStyle = p.passRun = 0
    p.strikeHeight = R
    p.header = -5
  }
  private shapeOf(team: number): Shape {
    return team ? this.cpuShape : this.shape
  }
  private base(p: Footballer) {
    return formations[this.shapeOf(p.team)][p.role]
  }
  private traits(p: Footballer) {
    return roleTraits(p.role, this.shapeOf(p.team))
  }
  private contextHelpers(): ContextHelpers {
    this._helpers.exempt = this.exempt
    return this._helpers
  }
  substitute(slot: number, number: number) {
    if (!this.live && this.phase !== 'interval') return
    if (this.players[slot]?.sentOff || !this.players[slot]?.role || this.players[slot].team !== 0)
      return
    if (!this.bench.some((r) => r.number === number) || [...this.changes.values()].includes(number))
      return
    this.changes.set(slot, number)
    if (this.phase !== 'play') this.applyChanges()
  }
  private applyChanges() {
    for (const [slot, number] of this.changes) {
      if (this.players[slot].sentOff) continue
      const index = this.bench.findIndex((r) => r.number === number)
      const sub = this.bench.splice(index, 1)[0]
      Object.assign(this.players[slot], sub, { energy: 1, yellows: 0 })
      if (
        this.phase === 'restart' &&
        this.restart === 'Throw-in' &&
        slot === this.owner &&
        !this.pending
      )
        throwCenter(
          this.ball.p,
          this.holder.pos,
          this.holder.face,
          playerHeight(this.holder.number) / 1.821,
          -0.3,
        )
    }
    this.changes.clear()
  }
  resetKick(team: number) {
    for (const p of this.players) {
      if (p.sentOff) continue
      let [x, z] = this.base(p)
      if (p.team === team && p.role === 9) {
        x = 51.96
        z = 0
      } else if (p.team === team && p.role === 6) {
        x = 48
        z = 3.2
      } else if (p.role === 8 || p.role === 10) {
        x = Math.min(x, 45)
        z *= 0.79
      } else if (Math.hypot(52.5 - x, z) < 10) x = 42
      this.place(p, this.dir(p.team) > 0 ? x : 105 - x, z * this.dir(p.team))
    }
    this.begin('Kick-off', team, 52.5, 0)
  }
  secondHalf() {
    if (this.phase !== 'interval') return
    this.half = 2
    this.elapsed = 0
    for (const p of this.players) p.energy = Math.min(1, p.energy + 0.26)
    this.resetKick(Number(!this.away))
  }
  private nearest(team: number, spot: V, except = -1) {
    let result = -1,
      best = Infinity
    for (const p of this.players) {
      if (p.sentOff) continue
      if (p.team !== team || p.i === except || !p.role) continue
      const d = gap(p.pos, spot) + p.stun * 8
      if (d < best) {
        best = d
        result = p.i
      }
    }
    return result
  }
  private begin(kind: Restart, team: number, x: number, z: number, reason = '') {
    this.manualAim = null
    if (this.elapsed >= this.minutes * 30 && this.checkTime()) return
    this.applyChanges()
    this.incident = null
    this.manualKeeper = this.backpass = -1
    if (kind === 'Offside' || kind === 'Free kick') {
      x = cap(x, 1, 104)
      z = cap(z, -33.5, 33.5)
    }
    for (const p of this.players) {
      if (p.sentOff) continue
      this.still(p)
      p.bank = p.stun = p.slide = p.dive = p.tackle = 0
      p.fall = 0
      p.holding = false
      p.wall = false
      p.pos.y = 0
      p.height = 1
      p.recovery = -1
      p.kick = p.throwing = p.distribute = -5
      p.jockey = p.shield = p.shieldSide = p.trap = p.trapHeight = p.kickStyle = p.passRun = 0
      p.strikeHeight = R
      p.header = -5
    }
    this.passSpot = null
    this.cornerRuns.length = 0
    this.postGrace = 0
    this.hasWall = false
    this.tacticalCtx = null
    this.cancelInput()
    this.phase = 'restart'
    this.restart = kind
    this.reason = reason
    this.timer = 0
    this.charge = -1
    this.pending = null
    this.shot = false
    this.bend = this.spin = 0
    clearSpin(this.ballSpin)
    this.pendingTopSpin = 0
    this.touchSettle = 0
    this.touchKick.setScalar(0)
    this.prevPasser = -1
    this.assistCandidate = -1
    this.assistTeam = -1
    this.netHit = false
    this.target = -1
    this.offside.clear()
    this.intendedPass = false
    const d = this.dir(team)
    const spot = this.ball.p.set(x, R, z)
    this.ball.v.setScalar(0)
    const taker =
      kind === 'Goal kick'
        ? team * 11
        : (kind === 'Kick-off' || kind === 'Penalty') && !this.players[team * 11 + 9].sentOff
          ? team * 11 + 9
          : this.nearest(team, spot)
    this.possession = team
    this.owner = this.lastTouch = taker
    this.held = 0
    const facing =
      kind === 'Throw-in'
        ? v(0, -Math.sign(z))
        : kind === 'Corner'
          ? unit(-d * 0.38, -Math.sign(z))
          : v(d, 0)
    const runUp = kind === 'Goal kick' ? 1.88 : kind === 'Free kick' ? 1.58 : kind === 'Corner' ? 1.25 : 0.54
    this.place(this.holder, x - runUp * facing.x, z - runUp * facing.z)
    // Set up on the field side of the flag, leaving a clear path to the ball.
    if (kind === 'Corner') this.holder.pos.x -= d * 1.05
    this.holder.face.copy(facing)
    if (kind === 'Throw-in') {
      this.holder.pos.z = Math.sign(z) * 34.02
      throwCenter(spot, this.holder.pos, facing, playerHeight(this.holder.number) / 1.821, -0.3)
      const outlet = this.players[this.nearest(team, spot, taker)]
      if (gap(outlet.pos, spot) > 11)
        this.place(outlet, cap(x + 6 * d, 3, 102), z - Math.sign(z) * 6)
    }
    if (kind === 'Corner') {
      this.stats[team].corners++
      const side = Math.sign(z) || 1
      const outfield = this.players.filter(p => !p.sentOff && p.role && p.i !== taker)
      const attack = outfield.filter(p => p.team === team).reverse()
      const defence = outfield.filter(p => p.team !== team)
      // Near-post dart, penalty-spot check, far post, second ball and short option.
      // Markers start goal side and react a fraction later than their runners.
      const routes = [
        [10.2, 6.4, 6.1, 4.3], [12.6, -1.4, 10.1, .5], [9.3, -8.4, 7.1, -5.8],
        [18, 4.5, 16.4, 2.9], [7.3, 24.8, 4.9, 26.4],
      ]
      routes.forEach(([depth, width, toDepth, toWidth], i) => {
        for (const marking of [false, true]) {
          const p = (marking ? defence : attack)[i]
          if (!p) continue
          const offset = marking ? 1.65 : 0
          const lane = marking ? (i === 4 ? -4.1 : -.8) : 0
          this.place(p, x - d * (depth - offset), side * (width + lane))
          p.face.copy(spot).sub(p.pos).setY(0).normalize()
          this.cornerRuns.push({
            p, target: v(x - d * (toDepth - offset), side * (toWidth + lane)),
            delay: .13 + (i % 3) * .19 + (marking ? .22 : 0),
          })
        }
      })
      const keeper = this.players[(1 - team) * 11]
      this.place(keeper, x - d * 1.25, side * 1.3)
      keeper.face.copy(spot).sub(keeper.pos).setY(0).normalize()
    }
    if (kind === 'Free kick') {
      const goal = v(d > 0 ? 105 : 0, 0)
      const distance = gap(goal, spot)
      if (distance > 10 && distance < 32) {
        const axis = goal.clone().sub(spot).setY(0).normalize()
        const across = v(-axis.z, axis.x)
        const center = spot.clone().setY(0).addScaledVector(axis, 9.2)
        const wall = this.players
          .filter((p) => p.team !== team && p.role && !p.sentOff)
          .sort((a, b) => gap(a.pos, center) - gap(b.pos, center))
          .slice(0, distance < 25 ? 4 : 3)
        wall.forEach((p, i) => {
          const at = center.clone().addScaledVector(across, (i - (wall.length - 1) / 2) * 0.59)
          this.place(p, at.x, at.z)
          p.face.copy(axis).negate()
          p.wall = true
        })
        this.hasWall = wall.length > 0
        this.place(this.players[11 * (1 - team)], goal.x - d * 1.1, cap(z * 0.08, -1.4, 1.4))
        this.holder.face.copy(axis)
      }
    }
    if (kind === 'Goal kick' || kind === 'Penalty') {
      for (const p of this.players) {
        if (p.sentOff) continue
        if (p.i === taker || p.role === 0) continue
        if (kind === 'Penalty' && this.distance(team, p.pos.x) < 21)
          p.pos.x = x - 11 * d - (p.role % 4) * d
        if (kind === 'Goal kick' && this.distance(team, p.pos.x) > 84)
          p.pos.x = x + d * (17 + (p.role % 4) * 3)
      }
      if (kind === 'Penalty') this.place(this.players[(1 - team) * 11], d === 1 ? 104.75 : 0.25, 0)
    }
    for (const p of this.players) {
      if (p.sentOff) continue
      if (p.i === taker || !p.role) continue
      const clearance = p.team === team ? 2 : kind === 'Throw-in' ? 2.3 : 9.16
      if (gap(p.pos, spot) < clearance) {
        const out = p.pos.clone().sub(spot).setY(0)
        if (out.lengthSq() < 0.001) out.x = d
        p.pos.copy(spot).setY(0).add(out.setLength(clearance))
        p.pos.x = cap(p.pos.x, 1, 104)
        p.pos.z = cap(p.pos.z, -33, 33)
      }
    }
    if (kind === 'Goal kick' && team === 0 && !this.auto) this.manualKeeper = taker
    this.control = team === 0 && (this.holder.role || this.manualKeeper === taker) ? taker : this.nearest(0, spot)
    this.switchTime = 0
    this.referee.pos.set(cap(x - d * 9, 5, 100), 0, z > 0 ? z - 7 : z + 7)
    this.referee.vel.setScalar(0)
    this.referee.face.copy(spot).sub(this.referee.pos).setY(0).normalize()
    if (
      kind === 'Kick-off' ||
      kind === 'Offside' ||
      kind === 'Penalty' ||
      (kind === 'Free kick' && !reason)
    )
      this.tickSounds.push('whistle')
  }
  switchPlayer() {
    if (
      !this.live ||
      this.holder?.team === 0 ||
      this.receiving ||
      (this.pending && this.possession === 0)
    )
      return
    this.cancelInput()
    const lead = this.ball.p.clone().addScaledVector(this.ball.v, 0.28)
    this.control = chooseSwitchTarget(this.players, lead, this.control, this.dir(0), this.lastInput)
    this.switchTime = 1.65
  }
  aimDirection(input = this.lastInput) {
    const { x, z } = input
    return Math.hypot(x, z) > 0.15 ? unit(x, z) : this.active.face.clone()
  }
  kickoffTarget(p: Footballer) {
    const partner = 11 * p.team + 6
    if (p.i !== partner && !this.players[partner].sentOff) return partner
    return this.nearest(p.team, p.pos, p.i)
  }
  receiver(p: Footballer, dir: V, action: Action = 'pass', cpu = false, power = 0.65) {
    return selectReceiver(
      p,
      dir,
      action,
      cpu,
      this.players,
      this.contextHelpers(),
      this.prevPasser,
      this.time - this.lastPassTime,
      power,
    )
  }
  private get exempt() {
    return this.phase === 'restart' && ['Throw-in', 'Corner', 'Goal kick'].includes(this.restart)
  }
  private isOffside(p: Footballer, origin: V) {
    const d = this.dir(p.team)
    if ((p.pos.x - 52.5) * d <= 0 || (p.pos.x - origin.x) * d <= 0.04) return false
    let ahead = 0
    for (const q of this.players)
      if (!q.sentOff && q.team !== p.team && (q.pos.x - p.pos.x) * d >= -0.04) ahead++
    return ahead < 2
  }
  private computeShotXG(
    shooter: Footballer,
    from: V,
    shotType: ShotType,
    isPenalty: boolean,
  ): number {
    if (isPenalty) return 0.76
    const d = this.dir(shooter.team)
    const goalX = d > 0 ? 105 : 0
    const dx = Math.max(0.5, (goalX - from.x) * d)
    const dist = Math.hypot(dx, from.z)
    const a1 = Math.atan2(3.66 - from.z, dx)
    const a2 = Math.atan2(-3.66 - from.z, dx)
    const goalAngle = Math.max(0.02, Math.abs(a1 - a2))
    let blockers = 0
    let nearestOpp = Infinity
    for (const opp of this.players) {
      if (opp.sentOff || opp.team === shooter.team || !opp.role) continue
      const od = gap(opp.pos, from)
      if (od < nearestOpp) nearestOpp = od
      const ahead = (opp.pos.x - from.x) * d
      if (ahead > 0.3 && ahead < dx && Math.abs(opp.pos.z - from.z * (1 - ahead / dx)) < 1.65) {
        blockers++
      }
    }
    const pressPenalty = nearestOpp < 2.2 ? (2.2 - nearestOpp) * 0.22 : 0
    const typeBonus =
      shotType === 'header'
        ? -0.45
        : shotType === 'volley'
          ? -0.2
          : shotType === 'chip'
            ? -0.1
            : 0
    const logit =
      -0.35 +
      2.35 * goalAngle -
      0.135 * dist -
      0.48 * Math.min(3, blockers) -
      pressPenalty +
      typeBonus
    return cap(1 / (1 + Math.exp(-logit)), 0.01, 0.85)
  }
  press(
    action: Action,
    input = this.lastInput,
    shotStyle: ShotStyle = 'normal',
    passPower = 0.65,
  ) {
    if (!this.live || this.keeperAI) return
    // Ordered during your own backswing: it belongs to whoever receives the ball.
    const queued = this.pending && this.possession === 0 && !this.shot && !this.pending.fromSet
    if (this.pending && !queued && this.possession === 0) return
    // All other players start behind the spot. A targeted pass would
    // send the penalty backwards, so only offer a strike here.
    if (this.phase === 'restart' && this.restart === 'Penalty' && action !== 'shot') return
    const canBuffer = this.receiving || this.looseApproach || queued
    if (canBuffer && action !== 'shot') {
      this.charge = -1
      this.firstTouch = {
        action,
        dir: this.aimDirection(input),
        aimed: Math.hypot(input.x, input.z) > 0.15,
        power: passPower,
        until: this.time + bufferSeconds,
        giveAndGo: Boolean(input.giveAndGo),
      }
      return
    }
    if (!canBuffer && this.holder?.team !== 0) {
      if (action === 'pass' || action === 'through') this.switchPlayer()
      else if (this.phase === 'play') {
        const reach = this.holder ? gap(this.active.pos, this.ball.p) : 0
        // Pressed a stride early: hold the tackle until the ball is within reach.
        if (action !== 'lob' && reach > 2.05 && reach < 4.6) this.tackleOrder = this.time + 0.5
        else this.challenge(this.active, action === 'lob', this.tackleDirection(input, action === 'lob'))
      }
      return
    }
    if (action === 'shot' && this.phase === 'restart' && this.restart === 'Kick-off')
      action = 'pass'
    if (action === 'shot' && !this.exempt) {
      if (this.charge < 0) {
        this.firstTouch = null
        this.charge = this.time
        this.pendingShotStyle = shotStyle
        this.placed = false
        this.aimed = Math.abs(input.z) > 0.25
        // With no side chosen, open play starts on the corner the keeper leaves open.
        this.aim = this.aimed || this.phase !== 'play' ? cap(input.z * 2.2, -2.2, 2.2) : this.openSide() * 2.1
        this.aimY = -1
      }
    } else
      this.kick(
        action === 'shot' ? 'lob' : action,
        this.aimDirection(input),
        passPower,
        false,
        -1,
        shotStyle,
        Boolean(input.giveAndGo),
        Math.hypot(input.x, input.z) > 0.15,
        0,
        input.freePass,
      )
  }
  release(shotStyle?: ShotStyle) {
    if (this.charge < 0) return
    const style = shotStyle ?? this.pendingShotStyle
    this.pendingShotStyle = 'normal'
    // A tap is a natural finish: enough weight for the range, away from the keeper.
    const tap = this.time - this.charge < tapSeconds && this.phase === 'play' && style !== 'chip'
    const range = Math.hypot(this.distance(0, this.active.pos.x), this.active.pos.z)
    const power = tap ? cap(0.46 + (range - 8) * 0.013, 0.46, 0.7) : this.power
    if (tap && !this.aimed) {
      this.aim = this.openSide() * 2.55
    }
    if (this.receiving || this.looseApproach || (this.pending && this.possession === 0 && !this.shot))
      this.firstTouch = {
        action: 'shot',
        dir: this.active.face.clone(),
        power,
        until: this.time + bufferSeconds,
        shotStyle: style,
      }
    if (this.holder?.team === 0 && !this.holder.holding && !this.pending && this.live) {
      this.tapped = tap
      this.kick('shot', this.active.face, power, false, -1, style)
      this.tapped = false
    }
    this.charge = -1
  }
  /** Side of the opposing goal with more room beside the keeper: -1 or 1. */
  private openSide() {
    const keeper = this.players[11].pos.z
    return Math.abs(keeper) > 0.35 ? -Math.sign(keeper) : -Math.sign(this.active.pos.z || 1)
  }
  /** Places the shot on the goal mouth: metres from centre and above the ground. */
  placeShot(z: number, y = -1) {
    if (this.charge < 0) return
    this.aim = cap(z, -3.5, 3.5)
    this.aimY = y < 0 ? -1 : cap(y, 0.15, 2.3)
    this.aimed = this.placed = true
  }
  /** Expected miss at the goal in metres, for drawing an honest reticle. */
  get shotSpread() {
    const p = this.active
    const range = Math.hypot(this.distance(p.team, p.pos.x), this.aim - p.pos.z)
    return 0.12 + this.shotError(p, this.pendingShotStyle, this.power) * range
  }
  /** Standard angular error in radians. A balanced player with time on the ball has almost none. */
  private shotError(p: Footballer, style: ShotStyle, power: number) {
    const gx = this.dir(p.team) > 0 ? 105 : 0
    const dx = gx - p.pos.x
    const dz = this.aim - p.pos.z
    const len = Math.max(1, Math.hypot(dx, dz))
    const square = (p.face.x * dx + p.face.z * dz) / len
    const speed = p.vel.length()
    const cross = Math.abs(p.vel.x * dz - p.vel.z * dx) / len
    let near = 9
    for (const q of this.players)
      if (q.team !== p.team && q.role && !q.sentOff) near = Math.min(near, gap(q.pos, p.pos))
    // Turned the wrong way for the stronger foot, the shot has to come off the other one.
    const right = p.face.x * dz - p.face.z * dx > 0
    const weak = square < 0.8 && right === (dominantFoot(p.number) === 1)
    // Turning onto a shot only costs accuracy on the move or with someone at your back.
    const rushed = Math.max(smooth(speed / 2.6), smooth((2.4 - near) / 1.2))
    let error = 0.062 * smooth((0.72 - square) / 1.2) * rushed
    error += 0.016 * smooth((speed - 5.6) / 2.6) + 0.02 * smooth((cross - 2.6) / 4)
    error += 0.044 * smooth((2 - near) / 1.4) * (1 - 0.35 * p.shield)
    error += 0.05 * smooth((power - 0.84) / 0.16)
    error += 0.03 * cap(this.touchSettle / 0.3, 0, 1) + (weak ? 0.017 * rushed : 0) + 0.014 * smooth((0.4 - p.energy) / 0.3)
    return (error * (style === 'finesse' ? 0.78 : style === 'driven' ? 1.15 : 1)) / this.traits(p).technique
  }
  /** Lean a tackle toward the ball when the request already points roughly that way. */
  private tackleDirection(input: Input, slide: boolean) {
    const dir = this.aimDirection(input)
    const lead = slide ? 0.24 : 0.08
    const x = this.ball.p.x + this.ball.v.x * lead - this.active.pos.x
    const z = this.ball.p.z + this.ball.v.z * lead - this.active.pos.z
    const len = Math.hypot(x, z)
    if (len < 0.05 || len > (slide ? 6 : 3)) return dir
    const steered = Math.hypot(input.x, input.z) > 0.15
    const turn = Math.atan2(dir.x * z - dir.z * x, dir.x * x + dir.z * z)
    const help = steered ? (Math.abs(turn) < 1.1 ? (slide ? 0.32 : 1.1) : 0) : slide ? 0.7 : Math.PI
    const by = cap(turn, -help, help)
    return dir.set(dir.x * Math.cos(by) - dir.z * Math.sin(by), 0, dir.x * Math.sin(by) + dir.z * Math.cos(by))
  }
  private kick(
    action: Action,
    dir: V,
    power: number,
    cpu = false,
    forcedTarget = -1,
    shotStyle: ShotStyle = 'normal',
    giveAndGo = false,
    aimed = false,
    firstTimeSpeed = 0,
    freePass = false,
  ) {
    const p = this.holder
    if (!p || this.pending) return
    const d = this.dir(p.team),
      spot = this.ball.p.clone()
    const set = this.phase === 'restart' ? this.restart : null
    const throwIn = set === 'Throw-in'
    const manual = set && set !== 'Kick-off' && !cpu && p.team === 0 && !this.auto &&
      !this.keeperAI ? this.manualAim : null
    const distribute = p.holding && action === 'pass'
    const punt = p.holding && action === 'lob'
    if (set === 'Kick-off' && action === 'shot') action = 'pass'
    let velocity: V,
      curve = 0,
      topSpin = 0,
      knuckle = 0
    this.shot = action === 'shot'
    this.star = this.shot && !cpu && sweet(power)
    this.target = -1
    this.offside.clear()
    this.passSpot = null
    const isVolley = this.shot && !set && this.ball.p.y > 0.36 && this.ball.p.y < 1.35
    const strikeHeight = isVolley ? this.ball.p.y : R
    p.strikeHeight = strikeHeight
    let shotType: ShotType = isVolley ? 'volley' : shotStyle
    // A tap, a volley or a first-time ball leaves at once. Only a full-blooded strike with the
    // ball under control earns the longer backswing, and holding the button has already bought it.
    const composed = !firstTimeSpeed && !this.tapped && !isVolley && (set || this.held > 0.25)
    const windup = punt ? 0.54
      : throwIn || distribute ? 0.28
        : this.shot ? 0.145 + (composed ? 0.055 * smooth((power - 0.3) / 0.5) : 0)
          : 0.112 + (composed ? 0.04 * smooth((power - 0.68) / 0.3) : 0)
    // Aim from the end of the last stride. A runner gives up 16% of their
    // speed through the plant, so the average speed is 92% of entry speed.
    const moving = !set && !cpu && !this.auto && !p.team && p.role && p.vel.lengthSq() > 0.04
    const plant = moving ? p.pos.clone().addScaledVector(p.vel, windup * meanStrideSpeed) : p.pos
    if (moving) {
      plant.x = cap(plant.x, 0, 105)
      plant.z = cap(plant.z, -34, 34)
    }
    const stride = moving
      ? { start: p.pos.clone(), travel: plant.clone().sub(p.pos), duration: windup }
      : undefined
    // Aim from the boot at impact, independent of the previous dribble direction.
    const alignBoot = (destination: V, keepHeight = false) => {
      if (!set) {
        const forward = destination.clone().sub(plant).setY(0).normalize()
        spot.copy(plant).addScaledVector(forward, 0.56).setY(keepHeight ? strikeHeight : R)
      }
    }
    if (manual) {
      dir = unit(manual.x, manual.z)
      velocity = restartVelocity(manual)
      curve = manual.curve ?? 0
      topSpin = manual.dip ?? 0
      p.face.copy(dir)
      if (this.shot) {
        const wild = manual.spread ?? 0
        if (wild) {
          velocity.applyAxisAngle(up, wild * wobble(this.time, spot.x))
          velocity.y += velocity.length() * wild * 0.6 * wobble(spot.z, this.time)
        }
        p.kickStyle = shotStyle === 'chip' ? 2 : shotStyle === 'finesse' ? 3 : 1
        this.stats[p.team].shots++
        this.stats[p.team].xg += this.computeShotXG(p, spot, shotType, set === 'Penalty')
      } else {
        if (throwIn) throwCenter(spot, p.pos, dir, playerHeight(p.number) / 1.821, 0)
        p.kickStyle = action === 'lob' || throwIn ? 2 : 0
        this.stats[p.team].passes++
        // Receiver intent follows the flight without steering the ball toward a teammate.
        this.target = this.receiver(p, dir, action, false, power)
        const receiver = this.players[this.target]
        if (receiver) {
          const along = receiver.pos.clone().sub(spot).dot(dir)
          const projected = { p: spot.clone(), v: velocity.clone(), q: new Quaternion() }
          const spin = { side: curve, top: topSpin, rate: 1, roll: restartRoll(velocity) }
          for (let i = 0; i < 540; i++) {
            stepBallPhysics(projected, spin, 1 / 90, false, this.surface)
            if (projected.p.y < 1.35 && projected.v.y <= 0 && gap(spot, projected.p) >= along)
              break
            if (projected.v.lengthSq() < 0.01) break
          }
          this.passSpot = projected.p.setY(0)
          if (along <= 0 || gap(this.passSpot, receiver.pos) > 3 + Math.min(4, along * 0.12))
            this.target = -1
        }
      }
    } else if (this.shot) {
      const aim = v(d > 0 ? 105 : 0, this.aim)
      alignBoot(aim, isVolley)
      let speed: number
      let height: number
      if (shotStyle === 'finesse') {
        speed = 16.2 + power * 11.8
        height = 0.72 + power * 1.38 + Math.max(0, power - 0.88) * 5.2
        const autoCurl = p.pos.z !== 0 ? -Math.sign(p.pos.z) : -Math.sign(this.aim || 1)
        curve = this.spin ? this.spin * 12.2 : autoCurl * 11.2
        topSpin = 1.65 + power * 0.75
      } else if (shotStyle === 'driven') {
        speed = 20.5 + power * 13.8
        height = 0.24 + power * 0.42 + Math.max(0, power - 0.92) * 3.0
        curve = this.spin * 5.5
        topSpin = 1.9 + power * 1.1
        if (Math.abs(curve) < 0.2 && power > 0.72) {
          knuckle = cap((power - 0.72) / 0.28, 0, 1) * 0.38
        }
      } else if (shotStyle === 'chip') {
        const chipDist = Math.max(4, gap(aim, p.pos))
        const oppGK = this.players[(1 - p.team) * 11]
        const gkOffLine = oppGK ? this.distance(1 - p.team, oppGK.pos.x) : 0
        const rushing1v1 = chipDist >= 8 && chipDist <= 16 && gkOffLine > 2.2
        if (rushing1v1) {
          speed = cap(5.4 + chipDist * 0.28 + power * 1.15, 7.0, 11.2)
          height = 1.96 + power * 0.42 + Math.max(0, power - 0.85) * 3.8
          topSpin = 0.35
        } else {
          speed = cap(8.2 + power * 4.2 + chipDist * 0.1, 9.0, 14.5)
          height = 0.72 + power * 1.15 + Math.max(0, power - 0.9) * 3.5
          topSpin = -1.65
        }
        curve = this.spin * 4.0
      } else {
        speed = 17 + power * 14
        height = 0.26 + power * 1.47 + Math.max(0, power - 0.83) * 7.5
        curve = this.spin * 9.5
        // Natural topspin dip on firm and Star Strike drives; keep low finishes crisp and flat.
        topSpin = power > 0.48 ? (this.star ? 2.25 : 1.35 * smooth((power - 0.48) / 0.35)) : 0
        if (isVolley) topSpin = Math.max(topSpin, 1.55)
        if (!isVolley && Math.abs(curve) < 0.2 && power > 0.72) {
          knuckle = cap((power - 0.72) / 0.28, 0, 1) * 0.92
        }
      }
      const placed = !cpu && this.aimY >= 0
      if (placed) height = this.aimY + Math.max(0, power - 0.86) * 5
      if (!cpu && !this.auto && !set) {
        const error = this.shotError(p, shotStyle, power) * gap(aim, p.pos)
        aim.z += error * (wobble(this.time, p.i) + wobble(p.pos.x, this.time) * 0.6)
        // Rushed shots are leaned back on more often than they are topped.
        height = Math.max(0.12, height + error * 0.42 * (wobble(this.time + 3.1, p.pos.z) + 0.3))
      }
      const speedScale = Math.pow(cap((speed * 0.87) / 22, 0.2, 1.35), 0.62)
      const travelTime = () => dragFlightTime(Math.max(2.2, gap(aim, spot)), speed)
      if (curve && !set) {
        const initDir = aim.clone().sub(plant).setY(0)
        const perp = lateralPerp(initDir.x, initDir.z)
        const offset = (curve * speedScale * travelTime() * 0.49 * gap(aim, plant)) / speed
        alignBoot(aim.clone().addScaledVector(perp, -offset), isVolley)
      }
      const duration = travelTime()
      const line = aim.clone().sub(spot).setY(0)
      const shotDist = Math.max(2.2, line.length())
      const perp = lateralPerp(line.x, line.z)
      velocity = line.normalize().multiplyScalar(speed)
      if (curve) velocity.addScaledVector(perp, -curve * speedScale * duration * 0.518)
      const effTop = topSpin * speedScale
      const dipComp = topSpin > 0 ? 0.59 * effTop : 0.46 * effTop
      const dragVyComp = topSpin > 0 ? 1 + 0.006 * Math.max(0, shotDist - 12) : 1
      velocity.y =
        ((height - strikeHeight) / duration + Math.min(11.2, (4.75 + dipComp) * duration)) *
        dragVyComp
      p.kickStyle = isVolley
        ? 4
        : shotStyle === 'finesse' || Math.abs(curve) > 2.5
          ? 3
          : shotStyle === 'chip'
            ? 2
            : 1
      this.stats[p.team].shots++
      this.stats[p.team].xg += this.computeShotXG(p, spot, shotType, set === 'Penalty')
    } else {
      if (set === 'Corner' && action === 'lob' && !aimed) dir = unit(-d * 0.36, -Math.sign(spot.z))
      power = cap(power, 0, 1)
      const fieldLob = action === 'lob' && !throwIn
      const manualDelivery = !cpu && !p.holding && set !== 'Kick-off' &&
        (action === 'pass' || fieldLob || throwIn)
      const kickoff = set === 'Kick-off' && action === 'pass' ? this.kickoffTarget(p) : -1
      this.target =
        kickoff >= 0
          ? kickoff
          : forcedTarget >= 0
            ? forcedTarget
            : this.receiver(p, dir, action, cpu, power)
      const r = this.players[this.target]
      if (!r) return
      const dist = gap(spot, r.pos)
      let to: V
      if (action === 'through') {
        const planned = planThroughBall(
          p,
          r,
          dir,
          d,
          this.players,
          this.players[(1 - p.team) * 11],
        )
        to = planned.targetSpot
        curve = planned.curve
        topSpin = -0.32
      } else {
        to = r.pos.clone().addScaledVector(r.vel, Math.min(0.76, dist / 26))
        to.z = cap(to.z, -32, 32)
        to.x = cap(to.x, 2, 103)
      }
      let qualityLoss = 0
      if (manualDelivery) {
        // Preserve the requested bearing outside a small assistance cone. A balanced
        // player can guide a pass more accurately than one cutting across a sprint.
        const line = to.clone().sub(plant).setY(0)
        const range = Math.max(1, line.length())
        line.normalize()
        const bearing = aimed ? dir.clone() : line.clone()
        if (throwIn) {
          const inward = -Math.sign(spot.z)
          bearing.z = inward * Math.max(0.16, bearing.z * inward)
          bearing.normalize()
        }
        if (fieldLob && set === 'Corner') {
          const inward = -Math.sign(spot.z)
          bearing.z = inward * Math.max(0.1, bearing.z * inward)
          bearing.x = -d * Math.max(0.08, -d * bearing.x)
          bearing.normalize()
        }
        const lateral = lateralPerp(bearing.x, bearing.z)
        let pressure = 0
        let away = 0
        for (const q of this.players) {
          if (q.team === p.team || q.sentOff || q.stun) continue
          const proximity = cap((3.6 - gap(q.pos, p.pos)) / 2.8, 0, 1)
          if (proximity <= pressure) continue
          pressure = proximity
          away = cap(p.pos.clone().sub(q.pos).dot(lateral), -1, 1)
        }
        const crossSpeed = p.vel.dot(lateral) / 8
        const running = cap(p.vel.length() / 8, 0, 1)
        const hurried = set ? 0 : Math.max(cap(firstTimeSpeed / 22, 0, 1), this.touchSettle / 0.3)
        qualityLoss = cap((pressure * 0.42 + running * running * 0.32 +
          Math.abs(crossSpeed) * 0.2 + hurried * 0.38) / this.traits(p).technique, 0, 1)
        const angle = Math.atan2(line.dot(lateral), line.dot(bearing))
        const assist = freePass ? 0 : Math.min(Math.abs(angle) * (0.85 - qualityLoss * 0.48),
          (throwIn ? 0.48 : fieldLob ? 0.23 : 0.39) * (1 - qualityLoss * 0.65))
        const drift = crossSpeed * 0.074 + away * pressure * 0.052
        const turn = Math.sign(angle) * assist + drift
        bearing.multiplyScalar(Math.cos(turn)).addScaledVector(lateral, Math.sin(turn))
        let reach = range
        if (throwIn) {
          reach = Math.min(range * (0.74 + power * 0.4), (action === 'lob' ? 12 : 6) + 19 * power)
        } else if (fieldLob) {
          // Aim into space sets the range directly. Only a runner close to
          // the requested bearing can help judge the weight of the ball.
          const corner = set === 'Corner'
          const goalKick = set === 'Goal kick'
          const nominal = corner ? 15 + power * 30 : 6 + power * (goalKick ? 51 : 38)
          const guidance = (aimed ? 0.86 * (1 - smooth(Math.abs(angle) / 0.6)) : 0.86)
          const weighted = range * (1 + (power - 0.65) * 0.64)
          reach = cap(MathUtils.lerp(nominal, weighted, guidance) * (1 - qualityLoss * 0.14),
            3, nominal * 1.24)
        }
        to.copy(plant).addScaledVector(bearing, reach).setY(0)
        if (throwIn) to.z = cap(to.z, -33, 33)
        // A ball played into empty space is live for everyone. Don't switch
        // control to a distant teammate and pull them off their run.
        const catchment = fieldLob ? 2.5 + Math.min(4, reach * 0.12) : 3 + Math.min(5, reach * 0.23)
        if (gap(to, r.pos) > catchment) this.target = -1
      }
      if (this.fullLength && cpu && !set && !p.holding) {
        fullLengthPassScatter(p, r, to, action, this.players, this.time, this.variation)
      }
      if (gap(spot, to) < 0.1) to.copy(r.pos)
      if (distribute) {
        const forward = to.clone().sub(p.pos).setY(0).normalize()
        spot.copy(p.pos).addScaledVector(forward, 0.48).setY(1.25)
      } else if (throwIn) {
        const forward = to.clone().sub(p.pos).setY(0).normalize()
        throwCenter(spot, p.pos, forward, playerHeight(p.number) / 1.821, 0)
      } else alignBoot(to)
      this.passSpot = to.clone()
      const length = Math.max(1, gap(spot, to))
      const loft = action === 'lob' || throwIn || distribute || (!manualDelivery && length > 30)
      const loftInfo = loft
        ? classifyLoft(spot, to, d, set, action)
        : { whippedCross: false, curve: 0, backspin: 0 }
      if (loft) {
        if (loftInfo.curve) curve = loftInfo.curve
        topSpin = punt ? -0.55 : throwIn || distribute ? -0.25 : loftInfo.backspin
      }
      const shortTap = action === 'pass' ? 1.2 * (1 - smooth((length - 4) / 5)) : 0
      const powerMod = manualDelivery
        ? (0.58 + power * 0.65) * (1 - 0.16 * qualityLoss)
        : 1 + cap((power - 0.65) / 0.35, -1, 1) * 0.16
      const groundSpeed =
        (action === 'through'
          ? 13.8 + 2.2 * smooth((length - 10) / 22)
          : 13.6 + shortTap + 2.6 * smooth((length - 10) / 22)) * powerMod
      const duration = loft
        ? manualDelivery && fieldLob
          ? cap(length / ((loftInfo.whippedCross ? 16.8 : 14.8) + (power - 0.65) * 5), 0.78, 2.95)
          : loftInfo.whippedCross && !set
            ? cap(length / 16.8, 0.86, 2.15)
            : cap(length / 14.8, 0.84, 2.75)
        : cap(length / groundSpeed, 0.3, 2.05)
      // Weight a pass by the pace it should still have at the receiver's feet.
      const arrive = manualDelivery
        ? (6.3 + 6.8 * power + 1.3 * smooth((length - 12) / 20)) * (1 - 0.16 * qualityLoss)
        : 10.7 + cap((power - 0.65) / 0.35, -1, 1) * 1.7 - 1.1 * smooth((length - 12) / 20)
      const passed = !loft && action === 'pass'
      const hSpeed = passed
        ? Math.min(28, groundLaunchSpeed(Math.max(1.5, length - 0.6), arrive, this.surface))
        : launchHorizontalSpeed(length, duration, !loft)
      const travel = passed ? groundPassTime(length, hSpeed, this.surface) : duration
      this.pendingRoll = loft ? topSpin * 3 : hSpeed * (passed ? PASS_ROLL : 0.94)
      const line = to.clone().sub(spot).setY(0)
      const perp = lateralPerp(line.x, line.z)
      velocity = line.normalize().multiplyScalar(kickoff >= 0 ? hSpeed * 1.14 : hSpeed)
      const speedScale = loft
        ? Math.pow(cap((hSpeed * 0.85) / 22, 0.2, 1.35), 0.62)
        : cap(hSpeed / 18, 0.25, 1)
      if (curve) {
        // Apply air curve to lofted passes/crosses and grass-skid curl to ground through balls.
        const curveFactor = loft ? 0.44 : 0.16
        velocity.addScaledVector(perp, -curve * speedScale * travel * curveFactor)
      }
      const effGrav = 4.91 + 0.44 * topSpin * speedScale
      velocity.y = loft
        ? (effGrav + (loftInfo.whippedCross && !set ? 0.004 : 0.011) * length) * duration +
          (R - spot.y) / duration
        : 0
      p.kickStyle = loft ? 2 : 0
      this.stats[p.team].passes++
    }
    const facing = velocity.clone().setY(0).normalize()
    const approach = set === 'Corner' || set === 'Goal kick' || set === 'Free kick'
      ? {
          start: p.pos.clone(),
          plant: spot.clone().setY(0).addScaledVector(facing, -0.56),
          duration: set === 'Goal kick' ? 0.45 : set === 'Free kick' ? 0.39 : 0.34,
        }
      : undefined
    if (set && !throwIn && !approach) p.pos.copy(spot).setY(0).addScaledVector(facing, -0.56)
    if (!throwIn) {
      // Smoothly initiate turning toward the kick direction without a single-frame yaw snap.
      const curYaw = Math.atan2(p.face.x, p.face.z)
      const targetYaw = Math.atan2(facing.x, facing.z)
      const diff = Math.atan2(Math.sin(targetYaw - curYaw), Math.cos(targetYaw - curYaw))
      // Start the swing now; the plant carries the hips the rest of the way.
      const yaw = curYaw + cap(diff, -0.1, 0.1)
      p.face.set(Math.sin(yaw), 0, Math.cos(yaw))
    }
    const at = this.time + (approach?.duration ?? windup)
    if (set === 'Free kick') this.wallJump = this.shot ? at : -1
    if (throwIn) p.throwing = at
    else if (distribute) {
      p.distribute = at
      p.kick = -5
    } else p.kick = at
    this.pendingTopSpin = topSpin
    if (manual) this.pendingRoll = restartRoll(velocity)
    else if (this.shot) this.pendingRoll = velocity.y > 0.6 ? topSpin * 3 : velocity.length() * 0.45
    this.pending = {
      action,
      at,
      velocity,
      spot,
      from: this.ball.p.clone(),
      curve,
      throwIn,
      punt,
      exempt: this.exempt,
      giveAndGo: !this.shot && !set && !p.holding && giveAndGo,
      shotType: this.shot ? shotType : undefined,
      knuckle,
      fromSet: set,
      approach,
      stride,
    }
    this.charge = -1
    if (set) this.manualAim = null
    this.phase = 'play'
    this.timer = 0
    this.reason = ''
  }
  private launch() {
    const k = this.pending!
    if (!k.exempt) {
      for (const r of this.players)
        if (
          !r.sentOff &&
          r.team === this.holder.team &&
          r !== this.holder &&
          this.isOffside(r, k.spot)
        )
          this.offside.add(r.i)
    }
    this.ball.p.copy(k.spot)
    this.ball.v.copy(k.velocity)
    this.bend = k.curve
    this.ballSpin.side = k.curve
    this.ballSpin.way = undefined
    this.ballSpin.top = this.pendingTopSpin
    this.ballSpin.rate = 1
    this.ballSpin.roll = this.pendingRoll
    this.ballSpin.knuckle = k.knuckle ?? 0
    this.pendingTopSpin = 0
    this.lastKickSpeed = k.velocity.length()
    this.strikeAt = this.time
    this.lastStrikePower = cap((this.lastKickSpeed - 8) / 24, 0, 1)
    this.aimY = -1
    this.tickSounds.push(k.throwIn || this.holder.holding ? 'touch' : this.shot ? 'kick' : 'pass')
    this.intendedPass = !this.shot
    this.flight = 0
    this.lastTouch = this.owner
    if (this.shot) {
      this.shotOrigin.copy(k.spot)
      this.shotSpeedMps = this.lastKickSpeed
      this.shotType = k.shotType ?? 'normal'
      this.shotCurve = k.curve
      this.shotWasStar = this.star
      this.shotFromSet = k.fromSet ?? null
    } else {
      this.prevPasser = this.owner
      this.lastPassTime = this.time
      if (k.giveAndGo && this.holder.role > 0) this.holder.passRun = 2.6
    }
    this.kickerTeam = this.holder.team
    this.holder.holding = false
    this.manualKeeper = -1
    this.backpass = this.target === this.kickerTeam * 11 ? this.target : -1
    this.owner = -1
    this.pending = null
    this.spin = 0
    if (this.kickerTeam === 0 && this.target >= 0) {
      this.control = this.target
      this.switchTime = 0.85
    }
  }
  private take(p: Footballer, hands = false) {
    const ready = (this.receiving || this.looseApproach) && p.i === this.control
    const action = ready ? this.firstTouch : null
    this.firstTouch = null
    if (this.offside.has(p.i)) {
      this.stats[p.team].offsides++
      this.begin('Offside', 1 - p.team, p.pos.x, p.pos.z)
      return
    }
    if (this.intendedPass && this.kickerTeam === p.team && p.i !== this.lastTouch) {
      this.stats[p.team].completed++
      if (this.prevPasser >= 0 && this.prevPasser < this.playerMetrics.length) {
        this.playerMetrics[this.prevPasser].passesCompleted++
      }
      this.assistCandidate = this.prevPasser
      this.assistTeam = p.team
      this.assistTime = this.time
    } else if (p.team !== this.kickerTeam) {
      if (!hands && this.intendedPass) this.playerMetrics[p.i].tackles++
      this.assistCandidate = -1
      this.assistTeam = -1
      for (const q of this.players) {
        if (q.team !== p.team) q.passRun = 0
      }
    }
    p.passRun = 0
    const incomingVel = _chase.copy(this.ball.v)
    const incomingSpeed = incomingVel.length()
    const incomingHeight = this.ball.p.y
    this.offside.clear()
    this.passSpot = null
    if (!p.role) {
      this.ball.p.x = cap(this.ball.p.x, 0.45, 104.55)
    }
    p.holding = hands
    this.manualKeeper = p.i === this.backpass ? p.i : -1
    this.backpass = -1
    this.owner = this.lastTouch = p.i
    this.possession = p.team
    this.held = 0
    if (!ready) {
      this.charge = -1
      this.spin = 0
    }
    this.nextAI = 0
    this.intendedPass = false
    this.shot = false
    this.bend = 0
    clearSpin(this.ballSpin)
    this.target = -1
    // Brief protection against instant tackle loops. A hard reception is
    // vulnerable sooner than a controlled turnover.
    this.blockedUntil = this.time + (hands ? 0.54 : incomingSpeed > 10 ? 0.11 : 0.23)
    this.control =
      p.team === 0 && (p.role || p.i === this.manualKeeper) ? p.i : this.nearest(0, p.pos)
    this.switchTime = 0.7

    const immediateKick = !hands && action && this.time <= action.until
    if (hands || immediateKick) {
      this.ball.v.setScalar(0)
      this.touchSettle = 0
      this.touchKick.setScalar(0)
      p.trap = 0
      p.trapHeight = 0
      if (immediateKick)
        this.kick(
          action.action,
          action.dir,
          action.power,
          false,
          -1,
          action.shotStyle ?? 'normal',
          Boolean(action.giveAndGo),
          action.aimed,
          incomingSpeed,
        )
      return
    }

    // Directional first touch & ball cushioning: keep ground touches crisp and responsive,
    // while giving incoming passes and aerial drops a genuine cushioned trap into stride.
    const traits = this.traits(p)
    const manualControl = p.team === 0 && !this.auto && p.i === this.control
    const stickMag = manualControl ? Math.hypot(this.lastInput.x, this.lastInput.z) : 0
    const aerial = Math.max(0, incomingHeight - 0.45)
    const pace = cap(incomingSpeed / 19, 0, 1)
    let pressure = 0
    for (const q of this.players)
      if (q.team !== p.team && q.role && !q.sentOff) pressure = Math.max(pressure, cap((3 - gap(q.pos, p.pos)) / 2.2, 0, 1))
    // What the cushion cannot kill runs on: pace, height, pressure and a sprinting body all add.
    const loose = (0.1 + 0.36 * pace * pace + 0.24 * aerial + 0.16 * pressure * pace) / traits.technique
    if (stickMag > 0.22) _touchDir.set(this.lastInput.x, 0, this.lastInput.z).normalize()
    else if (p.vel.lengthSq() > 1.4) _touchDir.copy(p.vel).setY(0).normalize()
    else _touchDir.copy(p.face)
    const sprinting = stickMag > 0.22 && this.lastInput.sprint
    const knock = stickMag > 0.22 ? (sprinting ? 0.42 + pace * 0.24 : 0.08 + pace * 0.08) : 0
    if (incomingSpeed > 1.8 || incomingHeight > 0.7 || stickMag > 0.22) {
      this.touchSettle = cap(0.11 + 0.1 * pace + aerial * 0.09 + (sprinting ? 0.04 : 0), 0.11, 0.3)
      this.touchKick.copy(incomingVel).setY(0)
      if (this.touchKick.lengthSq() > 0.01) this.touchKick.normalize().multiplyScalar(loose)
      this.touchKick.addScaledVector(_touchDir, knock)
    } else {
      this.touchSettle = 0
      this.touchKick.setScalar(0)
    }
    p.trap = this.touchSettle > 0 ? 1 : 0
    p.trapHeight = this.touchSettle > 0 ? incomingHeight : 0
    if (!p.role) this.ball.p.y = Math.min(this.ball.p.y, 0.26)
    // The ball leaves the boot once, into the stride, and rolls from there.
    this.ball.v.y = cap(this.ball.v.y * 0.15, -1.2, 0.5)
    this.touch(p, _touchDir, cap(0.24 + aerial * 0.24 + knock * 0.35, 0.24, 0.6), this.touchKick)
  }
  /**
   * One contact of the boot. The ball is struck so that, rolling out under its own drag,
   * it sits a stride ahead of the runner when the next touch is due.
   */
  private touch(p: Footballer, dir: V, seconds: number, extra?: V) {
    const b = this.ball
    const speed = Math.hypot(p.vel.x, p.vel.z)
    const pace = cap(speed / 8, 0, 1)
    this.touchAt = this.time
    this.touchTime = seconds
    this.touchFoot = Math.floor(p.cycle * 2) & 1 ? 1 : -1
    let nearest = 2.2
    let side = this.touchFoot * (0.05 + 0.05 * pace)
    for (const opp of this.players) {
      if (opp.sentOff || opp.team === p.team || !opp.role) continue
      const away = gap(opp.pos, p.pos)
      if (away >= nearest) continue
      nearest = away
      // Keep the body between the ball and the nearest challenger.
      const across = (opp.pos.x - p.pos.x) * dir.z - (opp.pos.z - p.pos.z) * dir.x
      side = -Math.sign(across || 1) * cap((2.2 - away) / 1.4, 0, 1) * (0.15 + 0.12 * p.shield)
    }
    // Under a challenge the touches come short and quick.
    if (pace < 0.72) seconds *= 1 - 0.5 * smooth((1.9 - nearest) / 0.8)
    this.touchTime = seconds
    this.touchSide = side
    // Where the body will be: most of the way to the pace it is asking for.
    // Turning back on themselves they have to brake first.
    const lag = 0.2 + 0.07 * Math.max(0, -(p.vel.x * dir.x + p.vel.z * dir.z))
    const settle = 1 - (lag * (1 - Math.exp(-seconds / lag))) / seconds
    const runX = (p.vel.x + (p.wantX - p.vel.x) * settle) * seconds
    const runZ = (p.vel.z + (p.wantZ - p.vel.z) * settle) * seconds
    let x = p.pos.x + runX + dir.x * this.touchGap + dir.z * side - b.p.x
    let z = p.pos.z + runZ + dir.z * this.touchGap - dir.x * side - b.p.z
    if (extra) {
      x += extra.x
      z += extra.z
    }
    // Touches near the line are kept in: dribbling out of play is never the intention.
    if (Math.abs(p.pos.z) < 33.7) z = cap(b.p.z + z, -33.75, 33.75) - b.p.z
    const length = Math.hypot(x, z)
    const push = length / seconds + 0.5 * this.touchDrag * seconds
    if (length < 0.02) b.v.set(0, b.v.y, 0)
    else b.v.set((x / length) * push, b.v.y, (z / length) * push)
    if (speed > 5 && b.p.y < R + 0.02) b.v.y = 0.3 + 0.35 * pace
  }
  private challenge(p: Footballer, slide = false, dir = p.face) {
    if (p.sentOff || !p.role || p.stun || p.tackle || this.holder?.holding) return
    const other = this.holder
    if (slide) {
      p.tackle = 1.04
      p.slide = slideDuration
      p.connected = false
      p.slideSpeed = 6.6 + Math.max(0, p.vel.dot(dir)) * 0.54
      p.face.copy(dir).normalize()
      p.vel.copy(p.face).multiplyScalar(p.slideSpeed)
      p.turn = p.ax = p.az = 0
      this.tickSounds.push('slide')
      return
    }
    p.tackle = 0.78
    const live = other && other.team !== p.team && this.time >= this.blockedUntil && !this.pending
    const dist = gap(p.pos, this.ball.p)
    if (live && dist <= 1.08) {
      this.dispute(p, dir)
      return
    }
    // Too far to touch: commit a step toward the ball. It either arrives or leaves the tackler beaten.
    p.lunge = live && dist < 2.15 ? lungeSeconds : 0.07
    p.wantX = dir.x
    p.wantZ = dir.z
  }
  /** Drives a committed standing tackle until the boot arrives or the moment has gone. */
  private lungeStep(p: Footballer, h: number) {
    p.lunge = Math.max(0, p.lunge - h)
    const other = this.holder
    const live = other && other.team !== p.team && !this.pending && !other.holding
    if (live) {
      // Go to where the ball will be when the boot gets there, so a side-on tackle cuts
      // across the runner rather than arriving behind the hips.
      const lead = cap((gap(p.pos, this.ball.p) - 0.5) / 5, 0.08, 0.34)
      const x = this.ball.p.x + other.vel.x * lead - p.pos.x
      const z = this.ball.p.z + other.vel.z * lead - p.pos.z
      const len = Math.hypot(x, z)
      if (len > 0.05 && (x * p.wantX + z * p.wantZ) / len > 0.35) {
        p.wantX += (x / len - p.wantX) * Math.min(1, h * 14)
        p.wantZ += (z / len - p.wantZ) * Math.min(1, h * 14)
      }
    }
    const len = Math.hypot(p.wantX, p.wantZ) || 1
    const pull = 1 - Math.exp(-h * 16)
    p.vel.x += ((p.wantX / len) * 7 - p.vel.x) * pull
    p.vel.z += ((p.wantZ / len) * 7 - p.vel.z) * pull
    p.pos.addScaledVector(p.vel, h)
    p.cycle += h * (0.62 + 0.536 * Math.sqrt(p.vel.length()))
    turnToward(p, Math.atan2(p.wantX, p.wantZ), h, 12)
    // The leg goes to full stretch only as the step runs out.
    if (live && gap(p.pos, this.ball.p) < (p.lunge > 0.02 ? 1.08 : 1.36) && this.time >= this.blockedUntil) {
      p.lunge = 0
      this.dispute(p, _meetLine.set(p.wantX / len, 0, p.wantZ / len))
    } else if (!p.lunge) p.stun = Math.max(p.stun, 0.24)
  }
  /** The boot is within reach. Position and timing decide who comes away with the ball. */
  private dispute(p: Footballer, dir: V) {
    const other = this.holder
    const bx = this.ball.p.x - p.pos.x
    const bz = this.ball.p.z - p.pos.z
    const dist = Math.hypot(bx, bz)
    const inv = dist > 1e-4 ? 1 / dist : 0
    const ox = other.pos.x - p.pos.x
    const oz = other.pos.z - p.pos.z
    // A standing reach cannot go through the ball carrier's hips.
    const along = (ox * bx + oz * bz) * inv
    const past = Math.hypot(ox - bx * inv * along, oz - bz * inv * along)
    const strength = this.traits(other).strength
    // At his shoulder a leg can be hooked round in front, unless he is shielding it.
    const front = -(other.face.x * ox + other.face.z * oz) / Math.max(0.1, Math.hypot(ox, oz))
    const hidden = (front < -0.5 || other.shield > 0.4) && along > 0 && along < dist - 0.08 &&
      past < 0.25 * (0.96 + 0.06 * strength + 0.2 * other.shield)
    const reach = 1.37 - 0.2 * other.shield
    if (hidden || dist > reach || (dist > 0.39 && (dir.x * bx + dir.z * bz) * inv < 0.28) || this.ball.p.y > 0.62) {
      p.vel.multiplyScalar(0.7)
      p.stun = Math.max(p.stun, 0.24)
      return
    }
    // From in front, or with the ball between touches, the foot goes clean through it. Coming
    // across the carrier's hip it can only be poked free.
    const away = gap(other.pos, this.ball.p)
    const clean = front > 0.35 || (front > -0.2 && away > 0.8) || dist < 0.6
    p.tackle = 0.57
    this.playerMetrics[p.i].tackles++
    this.impactAt = this.time
    this.impactPower = clean ? 0.35 : 0.25
    other.stun = Math.max(other.stun, clean ? 0.36 : 0.28)
    if (clean) this.take(p)
    else {
      const side = Math.sign(other.face.x * bz - other.face.z * bx) || 1
      this.spill(p)
      this.ball.v.set(dir.x * 3.4 - other.face.z * side * 1.5, 0.7, dir.z * 3.4 + other.face.x * side * 1.5)
        .addScaledVector(p.vel, 0.35)
    }
    this.tickSounds.push('touch')
  }
  /** The ball comes free off a challenge: nobody owns it and every order for it is void. */
  private spill(p: Footballer) {
    this.cancelInput()
    this.pending = null
    this.target = this.owner = this.backpass = -1
    this.lastTouch = p.i
    this.possession = this.kickerTeam = p.team
    this.passSpot = null
    this.shot = this.intendedPass = false
    this.flight = this.bend = 0
    clearSpin(this.ballSpin)
    this.offside.clear()
    this.assistCandidate = -1
    this.assistTeam = -1
  }

  private slideStep(p: Footballer, h: number) {
    const age = slideDuration - p.slide
    const startReach = 0.12 + 0.88 * smooth(age / 0.2)
    const sx = p.pos.x + p.face.x * startReach
    const sz = p.pos.z + p.face.z * startReach
    // Your own slide bends a little toward the ball while the leading leg is still reaching.
    if (p.i === this.control && p.team === 0 && !this.auto && !p.connected && age < 0.3) {
      const x = this.ball.p.x + this.ball.v.x * 0.1 - p.pos.x
      const z = this.ball.p.z + this.ball.v.z * 0.1 - p.pos.z
      const off = Math.atan2(p.face.x * z - p.face.z * x, p.face.x * x + p.face.z * z)
      if (Math.abs(off) < 1.2) {
        const by = cap(off, -2.5 * h, 2.5 * h)
        p.face.set(p.face.x * Math.cos(by) - p.face.z * Math.sin(by), 0, p.face.x * Math.sin(by) + p.face.z * Math.cos(by))
      }
    }
    p.slide = Math.max(0, p.slide - h)
    // Getting up costs time either way, and more when the ball was missed.
    if (p.slide === 0) p.stun = Math.max(p.stun, p.connected ? 0.14 : 0.34)
    const speed = p.slideSpeed * cap(1 - (age + h / 2) / 0.54, 0, 1)
    p.vel.copy(p.face).multiplyScalar(speed)
    p.pos.addScaledVector(p.vel, h)
    p.pos.x = cap(p.pos.x, 0, 105)
    p.pos.z = cap(p.pos.z, -34, 34)
    p.bank *= Math.exp(-h * 9)
    if (p.connected || age > 0.47 || this.holder?.holding) return
    // Sweep the extended boot. Compare entry distances so a single step can
    // cross both the ball and the carrier without changing the decision.
    const endReach = 0.12 + 0.88 * smooth((age + h) / 0.2)
    const travel =
      (p.pos.x + p.face.x * endReach - sx) * p.face.x + (p.pos.z + p.face.z * endReach - sz) * p.face.z
    const contact = (at: V, radius: number) => {
      const dx = at.x - sx
      const dz = at.z - sz
      const along = dx * p.face.x + dz * p.face.z
      const off = dx * p.face.z - dz * p.face.x
      const square = radius * radius - off * off
      if (square < 0) return Infinity
      const offset = Math.sqrt(square)
      return along + offset >= 0 && along - offset <= travel ? Math.max(0, along - offset) : Infinity
    }
    const b = this.ball
    let first = b.p.y < 0.52 && this.holder?.team !== p.team ? contact(b.p, 0.44) : Infinity
    let victim: Footballer | undefined
    for (const q of this.players) {
      if (q.sentOff || q.team === p.team || q.fall || q.slide) continue
      const hit = contact(q.pos, 0.38)
      if (hit < first) {
        first = hit
        victim = q
      }
    }
    if (!Number.isFinite(first)) return
    p.connected = true
    if (victim) {
      p.slideSpeed *= 0.22
      const rear = victim.face.dot(p.face) > 0.53
      const force = speed + Math.max(0, -victim.vel.dot(p.face)) * 0.34
      const red = (rear && speed > 8.3) || force > 12
      const caution = rear || force > 7.6 || gap(victim.pos, b.p) > 2.8
      const card = red ? 'red' : caution ? (++p.yellows === 2 ? 'second' : 'yellow') : null
      if (card === 'yellow' || card === 'second') this.stats[p.team].yellows++
      p.sentOff = card === 'red' || card === 'second'
      if (p.sentOff) {
        this.stats[p.team].reds++
        this.changes.delete(p.i)
        if (this.control === p.i) this.control = this.nearest(0, b.p)
      }
      victim.fall = 0.001
      victim.vel.multiplyScalar(0.46).addScaledVector(p.face, speed * 0.26)
      this.stats[p.team].fouls++
      this.lastImpactSpeed = speed
      this.impactAt = this.time
      this.impactPower = cap(speed / 11, 0.4, 1)
      this.incident = {
        offender: p.i,
        victim: victim.i,
        at: victim.pos.clone(),
        card,
        age: 0,
        arrivals: new Map(),
      }
      this.restart =
        this.distance(victim.team, victim.pos.x) <= 16.5 && Math.abs(victim.pos.z) <= 20.16
          ? 'Penalty'
          : 'Free kick'
      this.reason = rear ? 'Challenge from behind' : 'Late challenge'
      this.cancelInput()
      this.pending = null
      this.shot = false
      // Momentum continues after the whistle. Keep the restart at the contact
      // point even while the ball rolls clear and both players recover.
      this.ball.v
        .multiplyScalar(0.58)
        .addScaledVector(p.face, speed * 0.48)
        .addScaledVector(victim.face, 1.2)
        .clampLength(0, 7)
      this.tickSounds.push('impact', 'whistle')
      return
    }
    const carrier = this.holder
    if (carrier && gap(carrier.pos, p.pos) < 1.65) {
      carrier.stun = 0.47
      carrier.vel.multiplyScalar(0.6)
    }
    this.spill(p)
    this.playerMetrics[p.i].tackles++
    this.impactAt = this.time
    this.impactPower = 0.5
    b.v
      .copy(p.face)
      .multiplyScalar(3 + speed * 0.58)
      .setY(0.85)
    this.tickSounds.push('touch')
  }

  private officiate(h: number) {
    const r = this.referee
    const scene = this.incident
    const spot = scene ? this.players[scene.offender].pos : this.ball.p
    const target = _refTarget.copy(spot).setY(0)
    if (scene) {
      // Compress distant runs at the cut, leaving the final strides in shot.
      const lane = _refLane.copy(r.pos).sub(target)
      if (scene.card && scene.age >= booking.approach && scene.age - h < booking.approach) {
        const victim = this.players[scene.victim].pos
        const side = _refSide.set(victim.z - spot.z, 0, spot.x - victim.x)
        if (side.lengthSq() > 1e-8) side.normalize()
        else side.set(0, 0, 1)
        if (side.dot(lane) < 0) side.negate()
        const distance = cap(lane.length(), 3.2, 4.6)
        r.pos.copy(target).addScaledVector(side, distance)
        r.vel.copy(side).multiplyScalar(-Math.min(7, (distance - 1.85) * 4))
        lane.copy(side)
      }
      target.addScaledVector(lane.normalize(), 1.85)
    } else {
      target.x = cap(target.x - this.dir(this.possession) * 8, 7, 98)
      target.z = target.z * 0.55 + 6 * Math.cos(target.x / 26)
    }
    const wish = _refWish
      .copy(target)
      .sub(r.pos)
      .multiplyScalar(scene ? 5 : 2.7)
      .clampLength(0, this.incident ? 8 : 6.9)
    r.vel.add(wish.sub(r.vel).clampLength(0, 21 * h))
    r.pos.addScaledVector(r.vel, h)
    r.face.copy(spot).sub(r.pos).setY(0).normalize()
    const rSpeed = r.vel.length()
    r.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(rSpeed), rSpeed * 0.6)
  }

  // The booking cuts forward to the referee's arrival. Give the closest
  // teammates their last few strides too, leaving space for the injured player.
  private gather(scene: NonNullable<Match['incident']>, victim: Footballer, offender: Footballer) {
    const towardRef = this.referee.pos.clone().sub(offender.pos).normalize()
    const behind = victim.pos.clone().sub(offender.pos).setY(0).normalize()
    for (const team of [victim.team, offender.team]) {
      const nearby = this.players
        .filter(
          (p) =>
            p.team === team &&
            p.role &&
            !p.sentOff &&
            p !== victim &&
            p !== offender &&
            gap(p.pos, scene.at) < 24,
        )
        .sort((a, b) => gap(a.pos, scene.at) - gap(b.pos, scene.at))
        .slice(0, 2)
      for (const [rank, p] of nearby.entries()) {
        const friend = team === victim.team
        const slot = offender.pos
          .clone()
          .addScaledVector(behind, friend ? 2.65 + rank * 1.3 : 1.2 + rank * 2.5)
          .addScaledVector(towardRef, friend ? (rank ? 1.8 : -0.92) : rank ? 3.95 : 3.2)
        const stride = p.pos
          .clone()
          .sub(slot)
          .setY(0)
          .clampLength(0, 2.8 + rank * 2)
        // Approach from the perimeter, without crossing the official.
        if (stride.dot(behind) < 0) stride.addScaledVector(behind, -1.6 * stride.dot(behind))
        if (stride.dot(towardRef) * (friend ? -1 : 1) < 0)
          stride.addScaledVector(towardRef, -1.6 * stride.dot(towardRef))
        scene.arrivals.set(p.i, { slot, previous: p.pos.clone() })
        p.pos.copy(slot).add(stride)
        p.face.copy(stride).negate().normalize()
        p.vel.copy(p.face).multiplyScalar(Math.min(stride.length() * 2, 4.2))
      }
    }
  }

  private stoppage(h: number) {
    const scene = this.incident!
    const victim = this.players[scene.victim]
    const offender = this.players[scene.offender]
    scene.age += h
    this.officiate(h)
    const crossed = (at: number) => scene.age >= at && scene.age - h < at
    if (scene.card && crossed(booking.approach) && !this.auto) this.gather(scene, victim, offender)
    if (scene.card && (crossed(booking.first) || (scene.card === 'second' && crossed(booking.red))))
      this.tickSounds.push('card')
    if (offender.slide) this.slideStep(offender, h)
    else {
      const look = this.referee.pos.clone().sub(offender.pos).normalize()
      offender.face.lerp(look, 1 - Math.exp(-h * 5)).normalize()
    }
    offender.tackle = Math.max(0, offender.tackle - h)
    advance(this.ball, h, 0.23)
    this.ball.v.multiplyScalar(Math.exp(-h * 1.25))
    victim.fall = Math.min(1, scene.age / 2.25)
    victim.pos.addScaledVector(victim.vel, h)
    victim.vel.multiplyScalar(Math.exp(-h * 6))
    for (const q of this.players) {
      if (q === victim || q === offender || q.sentOff) continue
      const slot = scene.arrivals.get(q.i)?.slot
      const toward = (slot ?? scene.at).clone().sub(q.pos)
      const distance = toward.length()
      const react = scene.age - 0.12 - (q.i % 5) * 0.06
      const speed = slot
        ? Math.min(4.6, distance * 2.8)
        : react < 0
          ? 0
          : !q.role
            ? react < 1.45 && distance > 7
              ? 1.14
              : 0
            : distance < 14
              ? cap((distance - 3.8 - (q.i % 3) * 0.5) * 2, -1.4, 3.8)
              : react < 1.1
                ? 0.65
                : 0
      q.vel.lerp(toward.normalize().multiplyScalar(speed), 1 - Math.exp(-h * 7))
      q.pos.addScaledVector(q.vel, h)
      q.cycle += h * Math.min(q.vel.length() * 0.59, 0.62 + 0.536 * Math.sqrt(q.vel.length()))
      const watch = scene.card && scene.age > booking.approach ? this.referee.pos : scene.at
      if (!slot || speed < 2) toward.copy(watch).sub(q.pos)
      q.face.lerp(toward.normalize(), 1 - Math.exp(-h * 5)).normalize()
    }
    if (scene.age < (scene.card ? booking.end : 2.32)) return
    for (const [i, { previous }] of scene.arrivals) this.players[i].pos.copy(previous)
    this.incident = null
    // Show the dismissal before ending the match. Never try to reposition
    // or select a restart taker for a side with fewer than seven players.
    if (offender.sentOff && this.stats[offender.team].reds >= 5) {
      this.forfeitedBy = offender.team === 0 ? 0 : 1
      this.phase = 'full'
      this.cancelInput()
      this.pending = null
      this.tickSounds.push('end')
      return
    }
    const pen = this.restart === 'Penalty'
    this.begin(
      this.restart,
      victim.team,
      pen ? (this.dir(victim.team) > 0 ? 94 : 11) : scene.at.x,
      pen ? 0 : scene.at.z,
      this.reason,
    )
  }

  private think(p: Footballer) {
    const set = this.phase === 'restart' ? this.restart : null
    const chance = Math.sin(++this.turn * 71.52 + this.time * 7.7 + this.variation)
    const profile = difficultyProfile(this.difficulty, p.team, this.auto)
    const decision = chooseAIDecision(
      p,
      set,
      this.held,
      this.fullLength,
      chance,
      this.players,
      profile,
      this.contextHelpers(),
      this.prevPasser,
      this.time - this.lastPassTime,
      this.time,
      this.clock,
      this.variation,
    )
    if (decision.type === 'kick') {
      if (decision.aim !== undefined) this.aim = decision.aim
      if (decision.spin !== undefined) this.spin = decision.spin
      this.kick(
        decision.action,
        decision.dir,
        decision.power,
        true,
        decision.targetId ?? -1,
        decision.shotStyle ?? 'normal',
        Boolean(decision.giveAndGo),
      )
    }
    this.nextAI =
      this.time +
      (this.fullLength
        ? fullLengthThinkDelay(
            p,
            this.players,
            this.distance(p.team, p.pos.x),
            profile,
            this.time,
            this.clock,
            this.variation,
          )
        : profile.thinkInterval)
  }
  private run(
    p: Footballer,
    wish: V,
    h: number,
    closeControl = false,
    carrying = false,
    jockey = false,
    look?: V,
    effort = 1,
  ) {
    p.wantX = wish.x
    p.wantZ = wish.z
    // The player under the thumb answers fastest.
    _kinOpts.ramp = p.i === this.control && !this.auto ? 0.026 : 0.06
    // Everyone else moves with economy: only the ball and the players near it get full effort.
    _kinOpts.effort = effort
    _kinOpts.closeControl = closeControl
    _kinOpts.carrying = carrying
    _kinOpts.traits = this.traits(p)
    _kinOpts.lookWish = look
    _kinOpts.jockey = jockey
    stepPlayerKinematics(p, wish, h, _kinOpts)
  }
  private updatePlayers(h: number, input: Input) {
    const b = this.ball.p
    if (this.tackleOrder > 0) {
      if (this.time > this.tackleOrder || this.holder?.team !== 1) this.tackleOrder = -1
      else if (gap(this.active.pos, b) < 1.95) {
        this.tackleOrder = -1
        this.challenge(this.active, false, this.tackleDirection(input, false))
      }
    }
    const loose = !this.holder && !this.shot && this.target < 0
    const chase = loose ? _chase.copy(b).addScaledVector(this.ball.v, 0.36).setY(0) : b
    const helpers = this.contextHelpers()
    const needCtx =
      !this.tacticalCtx ||
      this.time - this.tacticalCtxTime >= 0.065 ||
      this.time < this.tacticalCtxTime ||
      this.owner !== this.tacticalCtxOwner ||
      this.phase !== this.tacticalCtxPhase ||
      this.half !== this.tacticalCtxHalf ||
      this.target !== this.tacticalCtxTarget ||
      loose !== this.tacticalCtxLoose ||
      this.possession !== this.tacticalCtxPossession ||
      Math.abs(b.x - this.tacticalCtxBallX) + Math.abs(b.z - this.tacticalCtxBallZ) > 2.5
    if (needCtx) {
      this.tacticalCtx = buildTacticalContext(
        this.players,
        b,
        this.ball.v,
        this.possession,
        this.owner,
        this.target,
        loose,
        helpers,
      )
      this.tacticalCtxTime = this.time
      this.tacticalCtxOwner = this.owner
      this.tacticalCtxPhase = this.phase
      this.tacticalCtxHalf = this.half
      this.tacticalCtxTarget = this.target
      this.tacticalCtxLoose = loose
      this.tacticalCtxPossession = this.possession
      this.tacticalCtxBallX = b.x
      this.tacticalCtxBallZ = b.z
    }
    const ctx = this.tacticalCtx!
    const pressers = ctx.pressers
    if (
      !this.auto &&
      (this.possession === 1 || loose) &&
      this.switchTime <= 0 &&
      pressers[0] >= 0 &&
      gap(this.players[pressers[0]].pos, chase) + (loose ? 1 : 4.2) < gap(this.active.pos, chase)
    ) {
      this.control = pressers[0]
      this.switchTime = 1.05
    }
    const chosen = this.active
    const homeProfile = difficultyProfile(this.difficulty, 0, this.auto)
    const awayProfile = difficultyProfile(this.difficulty, 1, this.auto)
    const tackleBucketTime = (Math.floor(this.time * 4) + 0.5) / 4
    for (const p of this.players) {
      if (p.sentOff) continue
      const manual =
        p.team === 0 && !this.auto && p === chosen && (!!p.role || this.manualKeeper === p.i)
      const cpu = p.team === 1 || this.auto
      const d = this.dir(p.team),
        own = p === this.holder
      const goalDist = this.distance(p.team, p.pos.x)
      const profile = p.team ? awayProfile : homeProfile
      const traits = this.traits(p)
      const energyPace = 0.82 + 0.18 * smooth(p.energy / 0.5)
      const pace = 5.38 * profile.paceScale * traits.pace * energyPace
      let wish = _wish.set(0, 0, 0)
      let closeControl = false
      p.stun = Math.max(0, p.stun - h)
      p.tackle = Math.max(0, p.tackle - h)
      p.passRun = Math.max(0, p.passRun - h)
      if (p.header > -1) {
        p.header += h
        if (p.header > 0.85) p.header = -5
      }
      if (own) {
        p.trap = this.touchSettle > 0 ? cap(this.touchSettle / 0.26, 0, 1) : Math.max(0, p.trap - h * 5.5)
      } else {
        p.trap = Math.max(0, p.trap - h * 6)
      }
      let shieldTarget = 0
      let nearestOppDist = 2.4
      let nearestOpp: Footballer | null = null
      const activeShielding = own && !p.holding && p.role > 0 && manual && Boolean(input.shield)
      if (own && !p.holding && p.role > 0) {
        const scanRadius = activeShielding ? 4.2 : 2.4
        nearestOppDist = scanRadius
        for (let oi = 0; oi < this.players.length; oi++) {
          const opp = this.players[oi]
          if (opp.sentOff || opp.team === p.team || !opp.role) continue
          const od = gap(opp.pos, p.pos)
          if (od < nearestOppDist) {
            nearestOppDist = od
            nearestOpp = opp
          }
        }
        if (activeShielding) shieldTarget = 1
        else if (nearestOppDist < 2.1) shieldTarget = cap((2.1 - nearestOppDist) / 1.15, 0, 0.35)
      }
      p.shield += (1 - Math.exp(-h * (shieldTarget > p.shield ? 10 : 12))) * (shieldTarget - p.shield)
      if (p.shield < 1e-4) p.shield = 0
      if (p.shield > 0.01 && nearestOpp) {
        const sideDot =
          (nearestOpp.pos.x - p.pos.x) * p.face.z - (nearestOpp.pos.z - p.pos.z) * p.face.x
        p.shieldSide = sideDot >= 0 ? 1 : -1
      } else if (p.shield <= 0.01) {
        p.shieldSide = 0
      }
      if (p.wall) {
        const t = this.time - this.wallJump
        p.pos.y = jump(t, p.i)
        if (t < 0.66) continue
        p.wall = false
      }
      if (p.slide) {
        this.slideStep(p, h)
        if (this.incident) return
        continue
      }
      if (!p.role && (!this.shot || own)) {
        if (p.dive && p.recovery < 0) {
          p.saveReach = p.dive
          p.saveHeight = p.height
          p.recovery = 0
        }
        if (p.recovery >= 0) {
          // Let the save land before the keeper folds the trailing knee under
          // the hips. Small blocks recover faster than a fully extended dive.
          const duration = 0.39 + 0.51 * Math.abs(p.saveReach)
          p.recovery = Math.min(1, p.recovery + h / duration)
          const rise = smooth((p.recovery - 0.23) / 0.77)
          const land = smooth(p.recovery / 0.42) * smooth(Math.abs(p.saveReach))
          p.height = MathUtils.lerp(MathUtils.lerp(p.saveHeight, 0.29, land), 1, rise)
          p.dive = p.saveReach * (1 - rise)
          if (p.recovery >= 1) p.recovery = -1
        } else if (!p.holding) p.height += (1 - p.height) * (1 - Math.exp(-h * 6))
      }
      if (p.lunge > 0 && !p.stun) {
        this.lungeStep(p, h)
        continue
      }
      if (p.stun > 0) {
        // Beaten or knocked off stride: stagger out of it instead of freezing.
        p.vel.multiplyScalar(Math.exp(-h * 7.5))
        p.bank *= Math.exp(-h * 8)
        p.ax = p.az = 0
        p.turn *= Math.exp(-h * 14)
        if (p.vel.lengthSq() > 0.06) p.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(p.vel.length()), p.vel.length())
        p.pos.addScaledVector(p.vel, h)
        p.pos.x = cap(p.pos.x, -0.75, 105.75)
        p.pos.z = cap(p.pos.z, -34.65, 34.65)
        continue
      }
      if (this.pending && own) {
        // Plant smoothly into the kick and finish rotating hips smoothly toward the strike.
        const k = this.pending
        p.ax = p.az = 0
        p.bank *= Math.exp(-h * 6)
        if (!k.throwIn) turnToward(p, Math.atan2(k.velocity.x, k.velocity.z), h, 15, 17)
        if (k.approach || k.stride) continue
        if (!k.throwIn && !k.punt && !p.holding && p.vel.lengthSq() > 0.04) {
          _carryStep.copy(p.vel).multiplyScalar(h * 0.28)
          p.pos.add(_carryStep)
          p.pos.x = cap(p.pos.x, 0, 105)
          p.pos.z = cap(p.pos.z, -34, 34)
          k.spot.add(_carryStep)
          k.from.add(_carryStep)
        }
        p.vel.multiplyScalar(Math.exp(-h * 16))
        continue
      }
      if (this.time - p.kick < 0.08) {
        // Finish the planted stride before returning steering to the runner.
        const running = !p.team && !this.auto && p.role && p.vel.lengthSq() > 0.04
        const dt = running ? cap(this.time - p.kick, 0, h) : h
        p.vel.multiplyScalar(Math.exp(-dt * (running ? 1.25 : 11)))
        p.pos.addScaledVector(p.vel, dt * (running ? 1 : 0.45))
        if (running) p.cycle += dt * (0.62 + 0.536 * Math.sqrt(p.vel.length()))
        p.pos.x = cap(p.pos.x, -0.75, 105.75)
        p.pos.z = cap(p.pos.z, -34.65, 34.65)
        continue
      }
      const claim =
        loose &&
        !p.role &&
        this.distance(1 - p.team, b.x) < 12.5 &&
        Math.abs(b.z) < 12.5 &&
        this.ball.v.length() < 8.5 &&
        gap(p.pos, b) < gap(this.players[pressers[p.team]].pos, b) + 0.6
      const chaseEnergy = 0.86 + 0.14 * p.energy
      if (own && p.holding) {
        const step = cap(9 - this.distance(1 - p.team, p.pos.x), 0, 3.4)
        wish.set(d * step, 0, -0.32 * p.pos.z).clampLength(0, 3.7)
        if (this.held < 0.38 || p.recovery >= 0) wish.setScalar(0)
      } else if (claim) {
        wish.copy(chase).sub(p.pos).multiplyScalar(5).clampLength(0, 5.9)
      } else if (
        loose &&
        p.i === pressers[p.team] &&
        (!manual || Math.hypot(input.x, input.z) <= 0.16)
      ) {
        wish
          .copy(chase)
          .sub(p.pos)
          .multiplyScalar(3.6)
          .clampLength(0, 7.1 * traits.pace * chaseEnergy)
      } else if ((!this.holder || this.pending?.stride) && p.i === this.target) {
        this.meetBall(p, wish, 7.1 * traits.pace * chaseEnergy)
        // Keep the receiving run assisted while letting the stick bias the first touch.
        if (manual)
          wish
            .addScaledVector(_inputVec.set(input.x, 0, input.z), 2.1)
            .clampLength(0, 7.35 * traits.pace * chaseEnergy)
      } else if (manual && Math.hypot(input.x, input.z) > 0.16) {
        const activeShield = own && Boolean(input.shield)
        closeControl = !input.sprint || activeShield
        const baseMove = activeShield ? 3.55 : own ? 5.15 : 5.45
        const sprintMove = activeShield ? 3.55 : own ? 5.85 + 2.05 * p.energy : 6.2 + 2.2 * p.energy
        // Walk, jog and run are one continuous range on the stick, with the finest
        // control in the first half of its travel.
        const tilt = Math.min(1, Math.hypot(input.x, input.z))
        const effort = input.sprint && !activeShield ? sprintMove : baseMove * (0.24 * tilt + 0.76 * tilt * tilt * (1.6 - 0.6 * tilt))
        wish.set(input.x, 0, input.z).setLength(effort * traits.pace)
        // Keep steering through the backswing. Releasing sprint still lets
        // the player shorten their stride for a tight finish.
        if (this.charge >= 0 && own) wish.multiplyScalar(0.96)
      } else if (own && cpu && p.role) {
        wish = computeAIDribbleWish(
          p,
          pace,
          d,
          goalDist,
          this.players,
          this.fullLength,
          profile,
          this.time,
          this.clock,
          this.variation,
        )
        closeControl = wish.length() < 5.0
      } else if (!own && (!manual || input.press || !p.role)) {
        let target: V
        let urgency: number
        if (manual && input.press) {
          const carrier = this.holder
          if (carrier && carrier.team !== p.team) {
            const ownGoalX = d > 0 ? 0 : 105
            _toGoal.set(ownGoalX - carrier.pos.x, 0, -carrier.pos.z * 0.45)
            const gLen = _toGoal.length()
            if (gLen > 0.1) _toGoal.divideScalar(gLen)
            else _toGoal.set(-d, 0, 0)
            const distBall = gap(p.pos, b)
            const goalSide = (p.pos.x - carrier.pos.x) * -d > 0.15
            if ((distBall < 1.65 && goalSide) || distBall < 1.35) {
              target = _jockeyDest.copy(b).setY(0)
            } else {
              target = _jockeyDest
                .copy(carrier.pos)
                .setY(0)
                .addScaledVector(_toGoal, 1.7)
                .addScaledVector(carrier.vel, 0.12)
            }
            urgency = 0.96
          } else {
            target = _jockeyDest.copy(b).setY(0)
            urgency = 1.05
          }
        } else {
          const offBall = computeOffBallTarget(
            p,
            b,
            this.ball.v,
            this.possession,
            this.owner,
            this.target,
            !!this.pending,
            this.time,
            ctx,
            this.players,
            profile,
            helpers,
            this.fullLength,
            this.clock,
            this.variation,
            this.mentality[p.team],
          )
          target = offBall.dest
          urgency = offBall.urgency
        }
        let gkLongRange = 0
        let gkPace = 4.75
        if (!p.role && !this.holder && d * this.ball.v.x < -5) {
          const shotDist = this.shot ? this.distance(1 - p.team, this.shotOrigin.x) : 0
          gkLongRange = this.shot ? smooth((shotDist - 14.2) / 5.5) : 0
          const linear = (p.pos.x - b.x) / this.ball.v.x
          // Allow for drag while reading the trajectory towards the keeper's plane.
          const dt = linear * (1 + 0.0065 * this.ball.v.length() * Math.max(0, linear))
          // Slower shots and longer-range efforts give time to set and move across the line before diving.
          const speed = Math.hypot(this.ball.v.x, this.ball.v.z)
          const diveWindow = cap(
            0.305 + profile.keeperWindowDelta + 0.055 * gkLongRange + (23 - speed) * 0.031,
            0.2,
            0.58,
          )
          const perp = lateralPerp(this.ball.v.x, this.ball.v.z, _perp)
          const speedScale = Math.pow(cap(speed / 22, 0.2, 1.35), 0.62)
          const effCurveZ = this.bend * speedScale * perp.z
          const effTop = this.ballSpin.top * speedScale
          // A free kick comes out from behind the wall, and its bend is only read late.
          const seen = this.shotFromSet === 'Free kick' && this.shot
            ? smooth((this.time - this.strikeAt - 0.42) / 0.36) : 1
          if (this.shotFromSet === 'Free kick') gkPace = 0.9 + (3 + 12 * profile.keeperWindowDelta) * seen
          if (dt >= diveWindow && dt < 0.8 + 0.25 * gkLongRange) {
            const predicted = b.z + dt * this.ball.v.z + 0.5 * effCurveZ * dt * dt * seen * seen
            target.z += (cap(predicted, -3.35, 3.35) - target.z) * (0.13 + 0.24 * gkLongRange) * seen
          }
          if (dt < diveWindow && dt > -0.08) {
            p.recovery = -1
            const end = b.z + dt * this.ball.v.z + 0.5 * effCurveZ * dt * dt
            const side = (end - p.pos.z) * -d
            if (
              Math.abs(side) > 0.47 &&
              Math.abs(end) < 4.45 &&
              (Math.abs(p.dive) < 0.01 || side * p.dive < 0)
            )
              p.dive = Math.sign(side) * 0.09
            p.dive = cap(p.dive * (1 + h * (10 + 3.5 * gkLongRange)), -1, 1)
            p.height = cap(
              b.y + dt * this.ball.v.y - (4.9 + 0.5 * effTop) * dt * dt,
              0.2,
              2.3,
            )
            target.z = cap(end, -3.35, 3.35)
          }
        }
        if (!p.role)
          wish.copy(target).sub(p.pos).multiplyScalar(3.9).clampLength(0, gkPace + 0.95 * gkLongRange)
        else this.stroll(p, target, wish, pace, urgency, h, p.i === pressers[p.team] || manual)
        closeControl = !p.role || urgency < 1.02
      }
      if (own && !p.holding && p.role && !this.pending) {
        // A ball that has run on is followed first. The stick still bends the way there.
        const x = b.x + this.ball.v.x * 0.22 - p.pos.x
        const z = b.z + this.ball.v.z * 0.22 - p.pos.z
        const reach = Math.hypot(x, z)
        const stretch = smooth((gap(b, p.pos) - (manual && input.sprint ? 1.35 : 1.05)) / 0.55) * (manual ? 0.7 : 0.95)
        if (stretch > 0 && reach > 0.1) {
          const go = cap(Math.max(wish.length(), this.ball.v.length() + 1.2), 2.2, 7.6 * traits.pace) / reach
          wish.x += (x * go - wish.x) * stretch
          wish.z += (z * go - wish.z) * stretch
        }
      }
      if (!own) {
        const px = p.pos.x
        const pz = p.pos.z
        for (let qi = 0; qi < this.players.length; qi++) {
          const q = this.players[qi]
          if (q.sentOff || p === q || q === this.holder) continue
          const dx = px - q.pos.x
          const dz = pz - q.pos.z
          const distSq = dx * dx + dz * dz
          if (distSq < 2.89) {
            const scale = 3.7 * (1.7 - Math.sqrt(distSq))
            wish.x += dx * scale
            wish.z += dz * scale
          }
        }
      }
      if (!own && this.holder && this.holder.team !== p.team) {
        const ax = p.pos.x - this.holder.pos.x
        const az = p.pos.z - this.holder.pos.z
        const sepSq = ax * ax + az * az
        if (sepSq < 0.9025 && sepSq > 0) {
          const separation = Math.sqrt(sepSq)
          const inv = 1 / separation
          const nx = ax * inv
          const nz = az * inv
          const carrierStr = this.traits(this.holder).strength * (1 + 0.16 * this.holder.shield)
          const defStr = traits.strength
          const strRatio = cap(carrierStr / Math.max(0.5, defStr), 0.82, 1.35)
          if (sepSq < 0.6724) {
            const closing = wish.x * nx + wish.z * nz
            if (closing < 0) {
              wish.x -= closing * nx
              wish.z -= closing * nz
            }
            const push = (0.82 - separation) * 9 * strRatio
            wish.x += nx * push
            wish.z += nz * push
          }
          // Non-foul shoulder-to-shoulder jostling: stronger defenders nudge weaker moving carriers slightly off stride.
          if (
            !this.pending &&
            !this.holder.holding &&
            defStr > carrierStr + 0.015 &&
            this.holder.vel.lengthSq() > 2.25 &&
            p.vel.lengthSq() > 1.5
          ) {
            const nudge = cap((defStr - carrierStr) * (0.95 - separation) * 24, 0, 3.2) * h
            this.holder.vel.x -= nx * nudge
            this.holder.vel.z -= nz * nudge
          }
        }
      }
      if (!this.holder && this.charge >= 0 && !this.receiving && !this.looseApproach) {
        this.charge = -1
      }
      if (!p.role && p.recovery >= 0) wish.multiplyScalar(smooth((p.recovery - 0.48) / 0.52))
      const jockeying =
        !own &&
        manual &&
        input.press &&
        !!this.holder &&
        this.holder.team !== p.team &&
        gap(p.pos, this.holder.pos) < 3.5
      const cpuJockeying =
        !own &&
        !manual &&
        p.role > 0 &&
        p.i === pressers[p.team] &&
        !!this.holder &&
        this.holder.team !== p.team &&
        gap(p.pos, this.holder.pos) < 4.8 &&
        this.distance(1 - p.team, b.x) >= 24 &&
        p.vel.length() < 5.6
      const anyJockey = jockeying || cpuJockeying
      const jockeyTarget = anyJockey ? 1 : 0
      p.jockey += (1 - Math.exp(-h * 11)) * (jockeyTarget - p.jockey)
      if (p.jockey < 1e-4) p.jockey = 0
      if ((own || p === chosen) && p.role > 0 && this.time - this.lastScuffTime > 0.34) {
        const curSpd = p.vel.length()
        const wishSpd = wish.length()
        if (curSpd > 5.4 && wishSpd > 2.8) {
          const cutAlign = (p.vel.x * wish.x + p.vel.z * wish.z) / (curSpd * wishSpd)
          if (cutAlign < 0.25) {
            this.lastScuffTime = this.time
            this.lastImpactSpeed = curSpd
            this.tickSounds.push('scuff')
          }
        }
      }
      if (own && p.role && !p.holding && !this.pending) {
        // Nobody outruns a ball still at their heels: gather it into the stride, then go.
        const want = wish.length()
        if (want > 3) {
          const ahead = ((b.x - p.pos.x) * wish.x + (b.z - p.pos.z) * wish.z) / want
          if (ahead < 0.25) wish.setLength(MathUtils.lerp(3 - 2 * smooth((gap(b, p.pos) - 0.6) / 0.9), want, smooth((ahead + 0.3) / 0.55)))
        }
      }
      // Slow repositioning is done facing the play, side-stepping rather than turning away.
      const watching = !own && p.role > 0 && !anyJockey && !manual &&
        p.vel.lengthSq() < 3.2 && wish.lengthSq() < 3.2
      this.run(p, wish, h, closeControl, own, anyJockey || watching, own ? undefined : _look.copy(b).sub(p.pos).setY(0),
        manual || own || p.i === this.target || p.i === pressers[p.team] || !p.role ? 1
          // Runs into the box are made flat out.
          : p.role > 7 && p.team === this.possession && this.distance(p.team, b.x) < 34 ? 1 : 0.62)
      if (!own && !p.role) {
        // Shuffle square to the shot. Limit the turn so a rebound past the
        // shoulder cannot flip the entire keeper in a single frame.
        turnToward(p, p.dive ? (d * Math.PI) / 2 : Math.atan2(b.x - p.pos.x, b.z - p.pos.z), h, 9)
      } else if (anyJockey && this.holder) {
        // Jockey stance: square hips toward the ball carrier while containing.
        turnToward(p, Math.atan2(this.holder.pos.x - p.pos.x, this.holder.pos.z - p.pos.z), h, 11)
      } else if (
        activeShielding &&
        nearestOpp &&
        (p.vel.lengthSq() < 4.5 || Math.hypot(input.x, input.z) < 0.25)
      ) {
        // Active shielding from slow/rest: pivot carrier's back squarely toward the nearest defender.
        turnToward(p, Math.atan2(p.pos.x - nearestOpp.pos.x, p.pos.z - nearestOpp.pos.z), h, 11)
      } else if (own && p.holding) {
        turnToward(p, (d * Math.PI) / 2, h, 6)
      } else if (watching) {
        // Every few seconds, at their own time, players glance over a shoulder.
        const scan = Math.sin(this.time * 0.71 + p.i * 2.4)
        const glance = this.phase === 'play' ? smooth((Math.abs(scan) - 0.93) / 0.04) * Math.sign(scan) * 0.62 : 0
        turnToward(p, Math.atan2(b.x - p.pos.x, b.z - p.pos.z) + glance, h, 5.5, 8)
      }
      if (
        !own &&
        this.holder &&
        p.team !== this.possession &&
        !this.pending &&
        p.tackle === 0 &&
        this.time >= this.blockedUntil
      ) {
        if (this.holder.holding || (!manual && this.held < 0.48) || (manual && !input.press)) continue
        if (!p.role) {
          const exposed = gap(this.holder.pos, p.pos) > gap(b, p.pos) + 0.24
          if (
            exposed &&
            gap(b, p.pos) < 0.76 &&
            b.y < 0.65 &&
            this.distance(1 - p.team, b.x) <= 16.5 &&
            Math.abs(b.z) <= 20.16
          ) {
            p.height = 0.24
            p.dive = (Math.sign((b.z - p.pos.z) * -d) || 1) * 0.41
            const smotherSpeed = Math.max(8, this.ball.v.length(), this.holder.vel.length() + 5)
            this.lastSaveSpeed = smotherSpeed
            this.lastImpactSpeed = smotherSpeed
            this.playerMetrics[p.i].saves++
            this.tickSounds.push('save')
            this.take(p, true)
            return
          }
          continue
        }
        if (this.fullLength && cpu) {
          const check = fullLengthTackleCheck(
            p,
            this.holder,
            b,
            p.i === pressers[p.team],
            this.held,
            this.distance(1 - p.team, b.x),
            profile,
            this.time,
            this.clock,
            this.variation,
          )
          if (check.challenge) this.challenge(p, check.slide, check.dir)
          continue
        }
        const bx = b.x - p.pos.x
        const bz = b.z - p.pos.z
        const range = Math.hypot(bx, bz)
        const aggressiveness = Math.sin(p.i * 3 + tackleBucketTime * 2.3 + this.variation)
        const ballExposed = range < gap(this.holder.pos, p.pos) - 0.05
        const headOn = p.face.dot(this.holder.face) < -0.2
        const slideThreshold = p.yellows
          ? 0.995
          : this.fullLength
            ? ballExposed && headOn && range < 2.35
              ? 0.994
              : 1.1
            : this.difficulty === 0
              ? ballExposed && headOn && range < 2.35
                ? 0.995
                : 1.1
              : this.difficulty >= 2 && !ballExposed
                ? 0.995
                : profile.slideGate
        const faceDotBall = range > 1e-4 ? (p.face.x * bx + p.face.z * bz) / range : 0
        const slide =
          cpu &&
          p.i === pressers[p.team] &&
          this.held > 0.42 &&
          range > 1.48 &&
          range < 3.65 &&
          p.vel.length() > 4.2 &&
          faceDotBall > 0.85 &&
          aggressiveness > slideThreshold
        // Holding Press contains; it only sticks a foot in when the ball is there to be won.
        const reach = manual ? (ballExposed ? 1.24 : 0.9) : profile.tackleReach
        if (slide || (range < reach && (manual || aggressiveness > profile.tackleGate)))
          this.challenge(p, slide)
      }
    }
  }
  private carry(h: number) {
    const p = this.holder,
      b = this.ball
    if (p.holding) {
      const rise = smooth(this.held / 0.35)
      const reach = Math.abs(p.dive)
      const hands = _carryHands.copy(p.pos).addScaledVector(p.face, 0.36)
      hands.x += p.face.z * p.dive * 0.53
      hands.z -= p.face.x * p.dive * 0.53
      hands.y = MathUtils.lerp(p.height, 1.14, rise * (1 - reach))
      b.p.lerp(hands, 1 - Math.exp(-h * 26))
      b.v.copy(p.vel)
      return
    }
    const speed = Math.hypot(p.vel.x, p.vel.z)
    const want = Math.hypot(p.wantX, p.wantZ)
    const manual = p.team === 0 && !this.auto && p.i === this.control
    const sprinting = p.role > 0 && speed > 4.6 && (manual ? this.lastInput.sprint : speed > 5.7)
    if (this.touchSettle > 0) this.touchSettle = Math.max(0, this.touchSettle - h)
    if (want > 0.6 && !p.stun) _touchDir.set(p.wantX / want, 0, p.wantZ / want)
    else if (speed > 0.9) _touchDir.set(p.vel.x / speed, 0, p.vel.z / speed)
    else _touchDir.copy(p.face)
    const dir = _touchDir
    const old = _carryOld.copy(b.p)
    const spread = gap(b.p, p.pos)

    if (speed < 0.7 && want < 0.6) {
      // Standing on it: the sole draws the ball in beside the boot and it stops there.
      const pull = 1 - Math.exp(-h * 9)
      const side = this.touchSide || 0.08
      const x = p.pos.x + p.face.x * 0.44 + p.face.z * side - b.p.x
      const z = p.pos.z + p.face.z * 0.44 - p.face.x * side - b.p.z
      const reach = Math.min(1, 3.4 / Math.max(3.4, Math.hypot(x, z) * 9))
      b.v.x += (x * 9 * reach - b.v.x) * pull
      b.v.z += (z * 9 * reach - b.v.z) * pull
      this.touchTime = 0
    } else {
      // Between touches it is an ordinary ball, rolling out on its own.
      const v0 = Math.hypot(b.v.x, b.v.z)
      const since = this.time - this.touchAt
      if (v0 > 0.01) {
        const kept = Math.max(0, v0 - this.touchDrag * h) / v0
        b.v.x *= kept
        b.v.z *= kept
      }
      const left = this.touchTime - since
      // Predict where this roll will finish against where the runner will want it.
      const t = Math.max(left, 0.1)
      const ball = Math.max(0, v0 - 0.5 * this.touchDrag * t) * t
      const inv = v0 > 0.01 ? 1 / v0 : 0
      const missX = p.pos.x + (p.vel.x * 0.4 + p.wantX * 0.6) * t + dir.x * this.touchGap + dir.z * this.touchSide - (b.p.x + b.v.x * inv * ball)
      const missZ = p.pos.z + (p.vel.z * 0.4 + p.wantZ * 0.6) * t + dir.z * this.touchGap - dir.x * this.touchSide - (b.p.z + b.v.z * inv * ball)
      const miss = Math.hypot(missX, missZ)
      const reach = sprinting ? 1.25 : 1.05
      const free = !p.stun && b.p.y < 0.55
      const due = left <= 0 || (since > 0.13 && this.touchSettle <= 0 && miss > (sprinting ? 0.42 : 0.24))
      if (free && due && spread < reach) {
        // Longer strides push it further. A touch lands on a foot strike, never mid-air.
        const rate = 0.62 + 0.536 * Math.sqrt(Math.max(speed, want * 0.7))
        const cycles = sprinting && speed > 6.3 ? 2 : 1
        // Under a challenge the touches come short and quick.
        const seconds = cap(cycles / rate, 0.3, 0.95)
        const roll = sprinting ? 0.1 + 0.062 * speed : 0.045 + 0.026 * speed
        this.touchGap = 0.44 + 0.012 * speed
        this.touchDrag = (8 * roll) / (seconds * seconds)
        // Hurried, tired or heavy-footed touches stray a little. They are how the ball is lost.
        const strain = sprinting ? 0.055 + 0.06 * smooth((0.5 - p.energy) / 0.4) : 0.012
        const stray = (strain * wobble(p.cycle, p.i)) / this.traits(p).technique
        dir.set(dir.x - dir.z * stray, 0, dir.z + dir.x * stray)
        this.touch(p, dir, seconds)
        if (speed > 2.6 && this.time > this.nextStep) {
          this.nextStep = this.time + 0.2
          this.tickSounds.push('touch')
        }
      } else if (miss > 0.04) {
        // The leading foot shepherds small errors without stopping the roll.
        const help = Math.min(sprinting ? 5 : 10, (2 * miss) / (t * t))
        b.v.x += (missX / miss) * help * h
        b.v.z += (missZ / miss) * help * h
      }
    }
    b.v.y -= 9.81 * h
    b.p.addScaledVector(b.v, h)
    if (b.p.y <= R) {
      b.p.y = R
      b.v.y = b.v.y < -1.1 ? -b.v.y * 0.32 : 0
    }
    if (!p.role) {
      b.p.x = cap(b.p.x, 0.12, 104.88)
      b.p.y = Math.min(b.p.y, 0.28)
    }
    // Caught behind the standing leg, the ball is swept round the body into the stride.
    if (want > 0.6 && !p.stun && b.p.y < 0.6) {
      const x = b.p.x - p.pos.x
      const z = b.p.z - p.pos.z
      const front = x * dir.x + z * dir.z
      const across = x * dir.z - z * dir.x
      if (front < 0.1 && Math.hypot(x, z) < 0.62) {
        const turn = (across < 0 ? 1 : -1) * 8.5 * h
        const c = Math.cos(turn)
        const n = Math.sin(turn)
        const f = front * c - across * n
        const a = front * n + across * c
        const sx = dir.x * f + dir.z * a - x
        const sz = dir.z * f - dir.x * a - z
        b.p.x += sx
        b.p.z += sz
        // The boot guides it round; that must not leave the ball flying off sideways.
        old.x += sx
        old.z += sz
      }
    }
    // The ball never passes through the shins.
    const near = gap(b.p, p.pos)
    if (near < 0.3 && b.p.y < 0.6) {
      const push = near > 0.01 ? 0.3 / near : 0
      b.p.x = push ? p.pos.x + (b.p.x - p.pos.x) * push : p.pos.x + dir.x * 0.3
      b.p.z = push ? p.pos.z + (b.p.z - p.pos.z) * push : p.pos.z + dir.z * 0.3
    }
    const lift = b.v.y
    this.rollWithPlayer(old, h)
    b.v.y = lift
    // A touch that has run away belongs to whoever gets there first.
    if (near > 2.3 && p.role) {
      const spare = this.assistCandidate
      this.owner = -1
      this.lastTouch = p.i
      this.kickerTeam = p.team
      this.target = -1
      this.intendedPass = this.shot = false
      this.flight = 0.3
      this.passSpot = null
      this.assistCandidate = spare
      clearSpin(this.ballSpin)
    }
  }
  /**
   * The receiver comes to the ball. On the ground they step along its line to take it early;
   * a lead pass or a lofted ball is met where it is going.
   */
  private meetBall(p: Footballer, wish: V, top: number) {
    const b = this.ball.p
    const vel = this.pending ? this.pending.velocity : this.ball.v
    const speed = Math.hypot(vel.x, vel.z)
    const spot = this.passSpot
    if (this.pending || speed < 1.5 || b.y > 0.9 || vel.y > 1.5) {
      const dest = spot && gap(b, spot) > 1.3 ? spot : _intercept.copy(b).addScaledVector(this.ball.v, 0.12).setY(0)
      wish.copy(dest).sub(p.pos).multiplyScalar(3.6).clampLength(0, top)
      return
    }
    const ux = vel.x / speed
    const uz = vel.z / speed
    const rx = p.pos.x - b.x
    const rz = p.pos.z - b.z
    const along = rx * ux + rz * uz
    const lead = spot ? (spot.x - b.x) * ux + (spot.z - b.z) * uz : along
    let meet: number
    if (lead > along + 1.2) meet = lead
    else if (along < 0.7) meet = 0.25 + speed * 0.12
    else {
      // Checking to the ball beats waiting for it, unless already running on with it.
      const running = smooth((p.vel.x * ux + p.vel.z * uz - 0.6) / 2.6)
      meet = along - cap((along - 1.6) * 0.3, 0, 1.9) * (1 - running) + running * 0.5
    }
    wish.set(b.x + ux * meet - p.pos.x, 0, b.z + uz * meet - p.pos.z)
    const line = wish.x * ux + wish.z * uz
    const back = Math.max(-0.95, line) - line
    wish.x += ux * back
    wish.z += uz * back
    wish.multiplyScalar(3.6).clampLength(0, top)
  }
  /**
   * Off-ball running with a person's economy: destinations are eased so a change of plan is
   * a curve, pace follows how far and how urgent, and a player who has arrived stays put
   * until it is worth moving again.
   */
  private stroll(p: Footballer, target: V, wish: V, pace: number, urgency: number, h: number, hot: boolean) {
    if (this.time - p.destAt > 0.25 || Math.hypot(p.destX - target.x, p.destZ - target.z) > 24) {
      p.destX = target.x
      p.destZ = target.z
    } else {
      const ease = 1 - Math.exp(-h / (hot ? 0.07 : 0.2 + (p.i % 5) * 0.045))
      p.destX += (target.x - p.destX) * ease
      p.destZ += (target.z - p.destZ) * ease
    }
    p.destAt = this.time
    wish.set(p.destX - p.pos.x, 0, p.destZ - p.pos.z)
    const dist = Math.hypot(wish.x, wish.z)
    if (hot) {
      p.settled = false
      wish.multiplyScalar(1.85).clampLength(0, pace * urgency)
      return
    }
    const far = smooth((gap(p.pos, this.ball.p) - 11) / 13) * smooth((1.09 - urgency) / 0.12)
    if (p.settled ? dist > 1.1 + 0.9 * far : dist > 0.4) p.settled = false
    else p.settled = true
    if (p.settled) {
      wish.setScalar(0)
      return
    }
    // Walk a short correction, jog a medium one, run a long one.
    const easy = 0.9 + dist * (0.44 + 0.04 * (p.i % 4))
    const brisk = 0.5 + dist * 1.6
    wish.setLength(Math.min(pace * urgency, dist * 1.85, MathUtils.lerp(brisk, easy, far)))
  }
  private rollWithPlayer(old: V, h: number) {
    if (h <= 0) return
    const b = this.ball
    b.v.subVectors(b.p, old).multiplyScalar(1 / h)
    _carryAxis.crossVectors(up, b.v)
    const axisLen = _carryAxis.length()
    if (axisLen > 1e-4) {
      b.q.premultiply(_carryQ.setFromAxisAngle(_carryAxis.divideScalar(axisLen), (axisLen * h) / R))
    }
  }
  private executeHeaderOnGoal(actor: Footballer) {
    const p = this.ball.p
    const vel = this.ball.v
    const d = this.dir(actor.team)
    if (
      this.prevPasser >= 0 &&
      this.prevPasser !== actor.i &&
      this.players[this.prevPasser].team === actor.team &&
      this.time - this.lastPassTime <= 7.0
    ) {
      this.assistCandidate = this.prevPasser
      this.assistTeam = actor.team
      this.assistTime = this.lastPassTime
    }
    const oppGK = this.players[(1 - actor.team) * 11]
    const goalX = d > 0 ? 105 : 0
    const humanHeader = (this.receiving || this.looseApproach) && actor.i === this.control
    const hdrProfile = difficultyProfile(this.difficulty, actor.team, this.auto)
    const cornerSide = humanHeader
      ? Math.sign(this.aim || this.lastInput.z || -oppGK.pos.z || 1)
      : oppGK && Math.abs(oppGK.pos.z) > 0.35
        ? -Math.sign(oppGK.pos.z)
        : -Math.sign(p.z || 1)
    const hdrScatter = humanHeader ? 0.45 : hdrProfile.shotScatter * 1.15
    const flHeader =
      this.fullLength && !humanHeader
        ? fullLengthHeaderAim(
            actor,
            oppGK,
            p,
            this.players,
            hdrProfile,
            this.time,
            this.variation,
          )
        : null
    const aimZ = flHeader
      ? flHeader.aimZ
      : cap(
          cornerSide * (humanHeader ? 2.4 : 1.95) +
            Math.sin(this.time * 17.3 + actor.i * 2.7 + this.variation) * hdrScatter,
          -4.2,
          4.2,
        )
    const aimPt = v(goalX, aimZ)
    const headerSpeed = 11.4 + 2.6 * this.traits(actor).strength
    const duration = dragFlightTime(Math.max(2, gap(aimPt, p)), headerSpeed)
    const targetH = flHeader
      ? flHeader.targetH
      : cap(0.42 + Math.abs(Math.sin(actor.i * 2.1 + this.time)) * 1.35, 0.35, 2.2)
    const dirToGoal = aimPt.sub(p).setY(0).normalize()
    vel.copy(dirToGoal).multiplyScalar(headerSpeed)
    vel.y = (targetH - p.y) / duration + 4.75 * duration
    actor.face.copy(dirToGoal)
    actor.header = 0
    this.shot = true
    this.star = false
    this.intendedPass = false
    this.lastTouch = actor.i
    this.kickerTeam = actor.team
    this.flight = 0
    this.bend = 0
    this.offside.clear()
    clearSpin(this.ballSpin)
    this.ballSpin.top = 0.9
    this.target = -1
    this.passSpot = null
    this.firstTouch = null
    this.charge = -1
    this.shotOrigin.copy(p)
    this.shotSpeedMps = vel.length()
    this.lastKickSpeed = this.shotSpeedMps
    this.shotType = 'header'
    this.shotCurve = 0
    this.shotWasStar = false
    this.shotFromSet = null
    this.stats[actor.team].shots++
    this.stats[actor.team].xg += this.computeShotXG(actor, p, 'header', false)
    this.headerAt = this.time
    this.tickSounds.push('header')
  }
  private fly(h: number) {
    const b = this.ball
    this.flight += h
    const prevX = b.p.x
    const nearGoal =
      prevX < 1.5 ||
      prevX > 103.5 ||
      prevX + b.v.x * h < 1.5 ||
      prevX + b.v.x * h > 103.5
    const subSteps = nearGoal ? 3 : 1
    const subH = h / subSteps
    let bounced = false
    let maxBounceImpact = 0
    let hitPost = false
    for (let s = 0; s < subSteps; s++) {
      _prevBallPos.copy(b.p)
      const stepRes = stepBallPhysics(b, this.ballSpin, subH, false, this.surface)
      if (stepRes.bounced && stepRes.impactSpeed > maxBounceImpact) {
        bounced = true
        maxBounceImpact = stepRes.impactSpeed
      }
      if (!hitPost && resolveWoodworkCollision(b, _prevBallPos)) {
        hitPost = true
        this.lastImpactSpeed = b.v.length()
        this.tickSounds.push('post')
        if (this.lastTouch >= 0) {
          this.emotePlayer = this.lastTouch
          this.emoteKind = 1
          this.emoteAt = this.time
        }
        clearSpin(this.ballSpin)
        this.bend = 0
        this.shot = false
        this.passSpot = null
        this.postGrace = this.time + 0.55
      }
      if (b.p.x < -R || b.p.x > 105 + R) break
    }
    if (bounced && maxBounceImpact > 1.7) {
      this.lastBounceSpeed = maxBounceImpact
      this.lastImpactSpeed = maxBounceImpact
      this.tickSounds.push('bounce')
    }
    this.bend = this.ballSpin.side
    const { p, v: vel } = b
    if (this.boundary()) return
    // A missed pass becomes loose as it passes its intended landing point.
    if (
      this.passSpot &&
      (this.passSpot.x - p.x) * vel.x + (this.passSpot.z - p.z) * vel.z < -1
    ) {
      this.cancelInput()
      this.passSpot = null
      this.target = -1
    }
    // Predict aerial arrival up to 0.24s ahead so targeted/contesting players play
    // a smooth takeoff leap and spine wind-back before head contact at header = 0.
    if (!this.shot && p.y > 1.15) {
      for (let i = 0; i < this.players.length; i++) {
        const cand = this.players[i]
        if (
          cand.sentOff ||
          !cand.role ||
          cand.slide ||
          cand.header > -0.5 ||
          cand.stun > 0.01 ||
          this.time - cand.kick < 0.2 ||
          (cand.i === this.lastTouch && this.flight < 0.26)
        )
          continue
        const dx = cand.pos.x - p.x
        const dz = cand.pos.z - p.z
        if (dx * dx + dz * dz > 25) continue
        const relVx = vel.x - cand.vel.x
        const relVz = vel.z - cand.vel.z
        const relSq = relVx * relVx + relVz * relVz
        let timeToImpact = -1
        if (relSq > 0.25) {
          const tHit = cap((dx * relVx + dz * relVz) / relSq, 0, 0.26)
          if (tHit > 0.02 && tHit <= 0.24) {
            const missDist = Math.hypot(dx - relVx * tHit, dz - relVz * tHit)
            const predY = p.y + vel.y * tHit - 4.905 * tHit * tHit
            if (missDist < (cand.i === this.target ? 1.55 : 1.25) && predY > 1.28 && predY < 2.3) {
              timeToImpact = tHit
            }
          }
        } else if (dx * dx + dz * dz < 1.96 && p.y > 1.85 && vel.y < -0.5) {
          const disc = vel.y * vel.y + 19.62 * (p.y - 1.85)
          const tFall = (vel.y + Math.sqrt(Math.max(0, disc))) / 9.81
          if (tFall > 0.02 && tFall <= 0.24) timeToImpact = tFall
        }
        if (timeToImpact > 0) {
          cand.header = -Math.min(0.24, timeToImpact)
        }
      }
    }
    // Resolve contested balls by proximity, independent of roster order.
    _flyNearby.length = 0
    _flyNearbyDist.length = 0
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i]
      if (a.sentOff || a.slide) continue
      const dx = a.pos.x - p.x
      if (dx > 1.65 || dx < -1.65) continue
      const dz = a.pos.z - p.z
      if (dz > 1.65 || dz < -1.65) continue
      const dSq = dx * dx + dz * dz
      let pos = _flyNearby.length
      while (pos > 0 && _flyNearbyDist[pos - 1] > dSq) {
        _flyNearby[pos] = _flyNearby[pos - 1]
        _flyNearbyDist[pos] = _flyNearbyDist[pos - 1]
        pos--
      }
      _flyNearby[pos] = a
      _flyNearbyDist[pos] = dSq
    }
    // Contested aerial duels (high ball > 1.35m with both attacker and defender within 1.55m):
    // resolve using strength, approach momentum, and positioning rather than pure distance!
    const leaving = this.time - this.headerAt < 0.34
    if (!leaving && !this.shot && p.y > 1.35 && p.y < 2.18 && _flyNearby.length >= 2) {
      let gkInReach = false
      let c0: Footballer | null = null
      let d0 = Infinity
      let c1: Footballer | null = null
      let d1 = Infinity
      for (let ni = 0; ni < _flyNearby.length; ni++) {
        const cand = _flyNearby[ni]
        if (
          cand.stun > 0.01 ||
          this.time - cand.kick < 0.2 ||
          (cand.i === this.lastTouch && this.flight < 0.26)
        )
          continue
        const cDist = Math.sqrt(_flyNearbyDist[ni])
        if (!cand.role) {
          const isGK =
            cand.i !== this.backpass &&
            this.distance(cand.team, p.x) > 88.5 &&
            Math.abs(p.z) < 20.16
          if (isGK && cDist < 1.15) gkInReach = true
          continue
        }
        if (cDist > 1.55) continue
        if (cand.team === 0 && !c0) {
          c0 = cand
          d0 = cDist
        } else if (cand.team === 1 && !c1) {
          c1 = cand
          d1 = cDist
        }
      }
      if (!gkInReach && c0 && c1 && Math.min(d0, d1) < 1.15) {
        const aerialScore = (c: Footballer, cDist: number) => {
          const tr = this.traits(c)
          const dx = p.x - c.pos.x
          const dz = p.z - c.pos.z
          const inv = cDist > 1e-4 ? 1 / cDist : 0
          const approach = Math.max(0, (c.vel.x * dx + c.vel.z * dz) * inv)
          const posScore = (1.55 - cDist) * 1.15
          const strengthScore = tr.strength * 2.4
          const momentumScore = Math.min(5.5, approach) * 0.24
          const targetBonus = c.i === this.target ? 0.08 : 0
          const poise = Math.sin(this.time * 13.7 + c.i * 4.3 + this.variation) * 0.18
          return strengthScore + momentumScore + posScore + targetBonus + poise
        }
        const s0 = aerialScore(c0, d0)
        const s1 = aerialScore(c1, d1)
        const winner = s0 >= s1 ? c0 : c1
        const loser = s0 >= s1 ? c1 : c0
        loser.stun = Math.max(loser.stun, 0.22)
        if (this.offside.has(winner.i)) {
          this.stats[winner.team].offsides++
          this.begin('Offside', 1 - winner.team, winner.pos.x, winner.pos.z)
          return
        }
        const wd = this.dir(winner.team)
        // Defender winning an aerial duel in their own box (including second balls!) always clears AWAY from own goal!
        if (this.distance(1 - winner.team, p.x) < 18.5 && Math.abs(p.z) < 21.5) {
          const zSign = Math.sign(p.z) || Math.sign(winner.pos.z) || 1
          const clearDir = unit(wd * 0.78, zSign * 0.62)
          const clearSpeed = 11.5 + 2.2 * this.traits(winner).strength
          vel.copy(clearDir).multiplyScalar(clearSpeed)
          vel.y = 4.6 + 0.6 * this.traits(winner).strength
          winner.face.copy(clearDir)
          winner.header = 0
          const wasOpponent = winner.team !== this.kickerTeam
          this.lastTouch = winner.i
          this.kickerTeam = winner.team
          this.possession = winner.team
          this.intendedPass = false
          this.shot = false
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.offside.clear()
          this.cancelInput()
          this.target = -1
          this.passSpot = null
          this.assistCandidate = -1
          this.assistTeam = -1
          if (wasOpponent) this.playerMetrics[winner.i].tackles++
          this.lastKickSpeed = vel.length()
          this.headerAt = this.time
          this.tickSounds.push('header')
          return
        }
        // Attacker winning an aerial duel in range of goal directs a header on target!
        if (
          this.distance(winner.team, p.x) < 14.5 &&
          Math.abs(p.z) < 11.5 &&
          (((this.receiving || this.looseApproach) &&
            winner.i === this.control &&
            (this.firstTouch?.action === 'shot' || this.charge >= 0)) ||
            ((winner.team === 1 || this.auto) &&
              winner.team === this.kickerTeam &&
              this.flight > 0.35))
        ) {
          this.executeHeaderOnGoal(winner)
          return
        }
        // Midfield / general contested header nod.
        const nodDir = _flyAway.copy(winner.face).setY(0)
        if (nodDir.lengthSq() < 1e-4) nodDir.set(wd, 0, 0)
        else nodDir.normalize()
        vel.copy(nodDir).multiplyScalar(6.4 + this.traits(winner).strength).setY(2.2)
        winner.header = 0
        this.lastTouch = winner.i
        if (winner.team !== this.kickerTeam) {
          this.offside.clear()
          this.kickerTeam = winner.team
          this.possession = winner.team
          this.assistCandidate = -1
          this.assistTeam = -1
          this.playerMetrics[winner.i].tackles++
        }
        this.intendedPass = false
        this.shot = false
        this.flight = 0
        this.bend = 0
        clearSpin(this.ballSpin)
        this.cancelInput()
        this.target = -1
        this.passSpot = null
        this.lastKickSpeed = vel.length()
        this.headerAt = this.time
        this.tickSounds.push('header')
        return
      }
    }
    for (let ni = 0; ni < _flyNearby.length; ni++) {
      const actor = _flyNearby[ni]
      if (
        (leaving && actor.role && p.y > 1.2) ||
        actor.stun > 0.01 ||
        this.time - actor.kick < 0.2 ||
        (actor.i === this.lastTouch && this.flight < 0.26)
      )
        continue
      const dist = Math.sqrt(_flyNearbyDist[ni]),
        gk =
          !actor.role &&
          actor.i !== this.backpass &&
          this.distance(actor.team, p.x) > 88.5 &&
          Math.abs(p.z) < 20.16
      const d = this.dir(actor.team)
      const reaching = (p.z - actor.pos.z) * -d * actor.dive > 0 ? Math.abs(actor.dive) : 0
      const overhead = cap((actor.height - 1.65) / 0.5, 0, 1)
      const longShot =
        gk && this.shot ? smooth((this.distance(1 - actor.team, this.shotOrigin.x) - 14.2) / 5.5) : 0
      const pastKeeper =
        (p.x - actor.pos.x) * -d > 0.38 || ((p.x - actor.pos.x) * -d > 0.22 && p.y > 1.85)
      if (
        gk &&
        !pastKeeper &&
        dist < 0.66 + reaching * (0.47 + 0.18 * longShot) &&
        p.y < 1.96 + (0.35 + 0.12 * longShot) * Math.max(reaching, overhead)
      ) {
        actor.height = cap(p.y, 0.2, 2.3)
        if (actor.height < 0.52 && !actor.dive)
          actor.dive = (Math.sign((p.z - actor.pos.z) * -d) || 1) * 0.22
        const speed = vel.length()
        const dt = this.distance(1 - actor.team, p.x) / Math.max(1, -vel.x * d)
        const perp = lateralPerp(vel.x, vel.z, _perp)
        const speedScale = Math.pow(cap(Math.hypot(vel.x, vel.z) / 22, 0.2, 1.35), 0.62)
        const effCurveZ = this.bend * speedScale * perp.z
        const effTop = this.ballSpin.top * speedScale
        const onTarget =
          -d * vel.x > 0 &&
          Math.abs(p.z + dt * vel.z + 0.5 * effCurveZ * dt * dt) < 3.55 &&
          p.y + vel.y * dt - (4.9 + 0.5 * effTop) * dt * dt < 2.34
        const shooterId = this.lastTouch
        const wasShot = this.shot
        if (wasShot && actor.team !== this.kickerTeam && onTarget) {
          this.stats[actor.team].saves++
          this.stats[this.kickerTeam].target++
          this.playerMetrics[actor.i].saves++
          if (shooterId >= 0 && shooterId < this.playerMetrics.length) {
            this.playerMetrics[shooterId].shotsOnTarget++
          }
        }
        this.lastSaveSpeed = speed
        this.lastImpactSpeed = speed
        if (speed > 9) this.tickSounds.push('save')
        const isParry = speed > 16 && (dist > 0.73 || speed > 23 || reaching > 0.44)
        if (wasShot && actor.team !== this.kickerTeam && onTarget) {
          if (isParry || reaching > 0.35 || speed > 18) {
            this.emotePlayer = actor.i
            this.emoteKind = 2
            this.emoteAt = this.time
          } else if (shooterId >= 0) {
            this.emotePlayer = shooterId
            this.emoteKind = 1
            this.emoteAt = this.time
          }
        }
        if (isParry) {
          // Smart parry: deflect outward toward the safer touchline/wide corner away from oncoming strikers!
          let posThreat = 0
          let negThreat = 0
          for (let oi = 0; oi < this.players.length; oi++) {
            const opp = this.players[oi]
            if (opp.sentOff || opp.team === actor.team || !opp.role) continue
            const oppGoalDist = this.distance(1 - actor.team, opp.pos.x)
            if (oppGoalDist < 19 && Math.abs(opp.pos.z) < 15) {
              const w = (19 - oppGoalDist) * 0.2
              if (opp.pos.z >= 0) posThreat += w
              else negThreat += w
            }
          }
          let side = Math.sign(p.z) || Math.sign(p.z - actor.pos.z) || 1
          if (Math.abs(p.z) <= 1.2) {
            if (Math.abs(posThreat - negThreat) > 0.4) side = posThreat > negThreat ? -1 : 1
          } else {
            const sameThreat = side > 0 ? posThreat : negThreat
            const oppThreat = side > 0 ? negThreat : posThreat
            if (sameThreat > oppThreat + 2.2) side = -side
          }
          const lateral = 8.4 + speed * 0.14
          // Tip around the post only when the rebound clears the frame. Otherwise
          // push forward and wide, including dives back across the goalmouth.
          const lineGap = this.distance(1 - actor.team, p.x)
          const wide = reaching > 0.45 && Math.abs(p.z) + (lateral * lineGap) / 3.7 > 4.25
          vel.set(d * (wide ? -3.7 : 5.4), 2.5, side * lateral)
          this.shot = false
          this.bend = 0
          clearSpin(this.ballSpin)
          this.lastTouch = actor.i
          this.flight = 0
          this.postGrace = this.time + 0.55
          this.cancelInput()
          this.intendedPass = false
          this.target = -1
          this.passSpot = null
          this.assistCandidate = -1
          this.assistTeam = -1
          return
        }
        this.take(actor, true)
        return
      }
      const facingBall = ((p.x - actor.pos.x) * actor.face.x +
        (p.z - actor.pos.z) * actor.face.z) / Math.max(0.01, dist)
      const reach = 0.87 + 0.12 * facingBall + (actor.i === this.target ? 0.09 : 0)
      if (
        !gk &&
        dist < (this.shot ? 0.43 : reach) &&
        p.y < (this.shot ? 1.75 + actor.pos.y : 2.12) &&
        (!actor.wall || p.y + R > actor.pos.y)
      ) {
        const speed = vel.length()
        if (this.shot && speed > 13 && !this.offside.has(actor.i)) {
          // A glancing block carries sideways. Give the kicker time to finish
          // the follow-through before they can collect the rebound.
          const across = (p.z - actor.pos.z) * vel.x - (p.x - actor.pos.x) * vel.z
          const deflection = cap(across / (speed * 0.43), -1, 1)
          const vx = vel.x,
            vz = vel.z
          vel.set(
            -0.31 * vx - 0.46 * deflection * vz,
            1.8 + 1.3 * Math.abs(deflection),
            -0.31 * vz + 0.46 * deflection * vx,
          )
          this.shot = false
          this.lastTouch = actor.i
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.lastImpactSpeed = speed
          if (actor.team !== this.kickerTeam) this.playerMetrics[actor.i].tackles++
          this.tickSounds.push('impact')
        } else if (
          !this.shot &&
          p.y > 1.4 &&
          !this.offside.has(actor.i) &&
          this.distance(actor.team, p.x) < 14.5 &&
          Math.abs(p.z) < 11.5 &&
          (((this.receiving || this.looseApproach) &&
            actor.i === this.control &&
            (this.firstTouch?.action === 'shot' || this.charge >= 0)) ||
            ((actor.team === 1 || this.auto) &&
              actor.team === this.kickerTeam &&
              this.flight > 0.42))
        ) {
          // Directed aerial header on goal from a cross or corner!
          this.executeHeaderOnGoal(actor)
        } else if (
          !this.shot &&
          actor.i !== this.target &&
          p.y > 1.48 &&
          !this.offside.has(actor.i)
        ) {
          // Cushion/knock down high aerial interceptions into a brief loose touch instead of glue-trapping at 2.1m.
          const inOwnBox = this.distance(1 - actor.team, p.x) < 18.5 && Math.abs(p.z) < 21.5
          const knockDir = _flyAway.copy(actor.face).setY(0)
          if (inOwnBox) {
            const zSign = Math.sign(p.z) || Math.sign(actor.pos.z) || 1
            knockDir.set(d * 0.78, 0, zSign * 0.62).normalize()
          } else if (knockDir.lengthSq() < 1e-4) knockDir.set(d, 0, 0)
          else knockDir.normalize()
          const opponent = actor.team !== this.kickerTeam
          vel.multiplyScalar(opponent ? 0.24 : 0.18).addScaledVector(knockDir, inOwnBox ? 5.2 : opponent ? 2.6 : 1.7).setY(inOwnBox ? 2.1 : 0.3)
          actor.header = 0
          this.lastTouch = actor.i
          if (opponent) {
            this.offside.clear()
            this.kickerTeam = actor.team
            this.assistCandidate = -1
            this.assistTeam = -1
            this.playerMetrics[actor.i].tackles++
          }
          this.intendedPass = false
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.cancelInput()
          this.target = -1
          this.passSpot = null
          this.lastKickSpeed = vel.length()
          this.headerAt = this.time
          this.tickSounds.push('header')
        } else if (
          !this.shot &&
          actor.team !== this.kickerTeam &&
          actor.i !== this.target &&
          speed > 14.2 &&
          dist > 0.64 &&
          p.y < 1.35 &&
          !this.offside.has(actor.i)
        ) {
          // Stretched edge-of-reach deflection on a fierce pass creates natural loose second balls.
          const away = _flyAway.copy(p).sub(actor.pos).setY(0)
          if (away.lengthSq() < 1e-4) away.set(-vel.x, 0, -vel.z)
          away.normalize()
          vel.multiplyScalar(0.32).addScaledVector(away, 3.4).setY(1.25)
          this.lastTouch = actor.i
          this.offside.clear()
          this.kickerTeam = actor.team
          this.assistCandidate = -1
          this.assistTeam = -1
          this.intendedPass = false
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.cancelInput()
          this.target = -1
          this.passSpot = null
          this.playerMetrics[actor.i].tackles++
          this.tickSounds.push('touch')
        } else {
          this.take(actor)
        }
        return
      }
    }
    if (this.flight > 1.75 && vel.length() < 8) {
      this.cancelInput()
      this.target = -1
      this.passSpot = null
      this.shot = false
    }
  }
  private boundary() {
    const b = this.ball.p,
      team = this.players[this.lastTouch].team
    if (Math.abs(b.z) > 34 + R) {
      this.begin('Throw-in', 1 - team, cap(b.x, 1, 104), Math.sign(b.z) * 34)
      return true
    }
    if (b.x >= -R && b.x <= 105 + R) return false
    const right = b.x > 52.5,
      attack = this.dir(0) === (right ? 1 : -1) ? 0 : 1
    if (Math.abs(b.z) < 3.66 - R && b.y <= 2.44 - R) {
      this.phase = 'goal'
      this.timer = 0
      this.pending = null
      this.charge = -1
      this.netHit = false
      const ownGoal = attack !== team
      this.scoredBy = !ownGoal ? this.lastTouch : this.nearest(attack, b)
      this.celebrationStyle =
        (((Math.floor(this.variation * 4) + this.scoreLog.length + this.scoredBy) % 5) + 5) % 5
      this.goalSide = right ? 1 : -1
      this.hit.copy(b)
      this.stats[attack].goals++
      this.chooseCelebrationRun()
      if (this.shot || (this.postGrace > this.time && !ownGoal)) this.stats[attack].target++
      const speedMps = this.shotSpeedMps > 0 ? this.shotSpeedMps : Math.max(8, this.ball.v.length())
      const speedKmh = Math.round(speedMps * 3.6)
      const goalSpot = v(right ? 105 : 0, b.z)
      const distanceM =
        Math.round(
          Math.max(
            1,
            this.shotSpeedMps > 0
              ? gap(this.shotOrigin, goalSpot)
              : gap(this.players[this.scoredBy].pos, goalSpot),
          ) * 10,
        ) / 10
      const shotType: ShotType = this.shotSpeedMps > 0 ? this.shotType : 'normal'
      const hasAssist =
        !ownGoal &&
        this.assistCandidate >= 0 &&
        this.assistCandidate !== this.scoredBy &&
        this.assistTeam === attack &&
        this.time - this.assistTime <= 7.0
      const assist = hasAssist ? this.players[this.assistCandidate].name : ''
      const badge = ownGoal
        ? 'OWN GOAL'
        : this.shotWasStar
          ? 'STAR STRIKE'
          : shotType === 'volley'
            ? 'VOLLEY'
            : shotType === 'header'
              ? 'HEADER'
              : shotType === 'chip'
                ? 'CHIP'
                : shotType === 'finesse'
                  ? 'FINESSE'
                  : shotType === 'driven' && speedKmh >= 95
                    ? 'THUNDERBOLT'
                    : distanceM >= 23
                      ? 'SCREAMER'
                      : Math.abs(b.z) > 2.65 && b.y > 1.72
                        ? 'TOP BINS'
                        : Math.abs(this.shotCurve) > 4
                          ? 'CURLER'
                          : this.shotFromSet === 'Penalty'
                            ? 'PENALTY'
                            : this.shotFromSet === 'Free kick'
                              ? 'FREE KICK'
                              : ''
      this.lastGoalMeta = { speedKmh, distanceM, shotType, assist, badge }
      if (!ownGoal && this.scoredBy >= 0 && this.scoredBy < this.playerMetrics.length) {
        this.playerMetrics[this.scoredBy].goals++
        this.playerMetrics[this.scoredBy].shotsOnTarget++
      }
      if (hasAssist && this.assistCandidate < this.playerMetrics.length) {
        this.playerMetrics[this.assistCandidate].assists++
      }
      this.shotSpeedMps = 0
      this.assistCandidate = -1
      this.assistTeam = -1
      this.scoreLog.push({
        team: attack,
        name: this.players[this.lastTouch].name + (team === attack ? '' : ' (OG)'),
        minute: Math.ceil(this.clock / 60),
        speedKmh,
        distanceM,
        shotType,
        assist,
        badge,
      })
      this.tickSounds.push('goal')
    } else {
      if (this.shot && Math.abs(b.z) < 6.4 && b.y < 3.9) {
        const missDist = Math.hypot(Math.max(0, Math.abs(b.z) - 3.66), Math.max(0, b.y - 2.44))
        this.lastNearMissCloseness = cap(1 - missDist / 2.2, 0.2, 1)
        this.tickSounds.push('nearmiss')
        if (this.lastTouch >= 0) {
          this.emotePlayer = this.lastTouch
          this.emoteKind = 1
          this.emoteAt = this.time
        }
      }
      if (team === attack)
        this.begin('Goal kick', 1 - attack, right ? 99.5 : 5.5, Math.sign(b.z) * 6)
      else this.begin('Corner', attack, right ? 104.7 : 0.3, Math.sign(b.z || 1) * 33.67)
    }
    return true
  }
  private chooseCelebrationRun() {
    const lead = this.players[this.scoredBy]
    let best = -Infinity
    // Choose one clear lane for the run and the camera tracking ahead of it.
    for (const side of [this.hit.z < 0 ? -1 : 1, this.hit.z < 0 ? 1 : -1]) {
      for (const inward of [0.7, 0.32, 1.18, 0.06, 1.9]) {
        const path = unit(-this.goalSide * inward, side)
        const end = lead.pos.clone().addScaledVector(path, 23)
        let score = -Math.abs(inward - 0.7) * 0.35
        if (Math.abs(end.z) > 32 || end.x < 2 || end.x > 103) score -= 100
        for (const p of this.players) {
          if (p.sentOff || p === lead) continue
          const delta = p.pos.clone().sub(lead.pos).addScaledVector(p.vel, 0.1)
          const along = delta.dot(path)
          if (along < 0.3 || along > 23) continue
          const clearance = delta.addScaledVector(path, -along).length()
          score -= Math.max(0, 2.3 - clearance) ** 2
        }
        if (score > best) {
          best = score
          this.celebrationRun.copy(path)
        }
      }
    }
  }
  private celebrate(h: number) {
    const lead = this.players[this.scoredBy]
    const path = this.celebrationRun
    const across = v(path.z, -path.x)
    const b = this.ball
    // Realistic goal-net bag deceleration across all 4 net boundaries (back, top, left/right side netting)
    // with spring-damper catching, damped boundary bounces, and continued visual ball spin.
    const preNetSpeed = b.v.length()
    const maxDepth = 1.69
    const depth = (b.p.x - 52.5) * this.goalSide - 52.5
    let touchedNet = false
    if (depth > 1.48) {
      touchedNet = true
      const pen = depth - 1.48
      const inwardVel = b.v.x * this.goalSide
      b.v.x -= this.goalSide * (pen * 195 + Math.max(0, inwardVel) * 14.5) * h
      b.v.y *= Math.exp(-h * 5.5)
      b.v.z *= Math.exp(-h * 6.5)
    }
    if (depth >= 0 && Math.abs(b.p.z) > 3.28) {
      touchedNet = true
      const sideSign = Math.sign(b.p.z)
      const sidePen = Math.abs(b.p.z) - 3.28
      const outwardZ = b.v.z * sideSign
      b.v.z -= sideSign * (sidePen * 170 + Math.max(0, outwardZ) * 13.5) * h
      b.v.x *= Math.exp(-h * 6.0)
      b.v.y *= Math.exp(-h * 4.5)
    }
    if (depth >= 0 && b.p.y > 2.22) {
      touchedNet = true
      const topPen = b.p.y - 2.22
      b.v.y -= (topPen * 155 + Math.max(0, b.v.y) * 12.5) * h
      b.v.x *= Math.exp(-h * 5.5)
      b.v.z *= Math.exp(-h * 5.5)
    }
    b.v.y -= 9.81 * h
    let nextX = b.p.x + b.v.x * h
    const nextDepth = (nextX - 52.5) * this.goalSide - 52.5
    if (nextDepth >= 0) {
      if (nextDepth > maxDepth) {
        touchedNet = true
        nextX = 52.5 + (52.5 + maxDepth) * this.goalSide
        if (b.v.x * this.goalSide > 0) b.v.x *= -0.18
      }
      const nextZ = b.p.z + b.v.z * h
      if (Math.abs(nextZ) > 3.52) {
        touchedNet = true
        const sideSign = Math.sign(nextZ)
        b.p.z = sideSign * 3.52
        if (b.v.z * sideSign > 0) b.v.z *= -0.22
      } else {
        b.p.z = nextZ
      }
      const nextY = b.p.y + b.v.y * h
      if (nextY > 2.38) {
        touchedNet = true
        b.p.y = 2.38
        if (b.v.y > 0) b.v.y *= -0.2
      } else {
        b.p.y = Math.max(R, nextY)
      }
    } else {
      b.p.z = cap(b.p.z + b.v.z * h, -34, 34)
      b.p.y = Math.max(R, b.p.y + b.v.y * h)
    }
    b.p.x = nextX
    if (touchedNet && !this.netHit) {
      this.netHit = true
      this.lastNetSpeed = preNetSpeed
      this.lastImpactSpeed = preNetSpeed
      this.tickSounds.push('net')
    }
    b.v.x *= Math.exp(-h * (touchedNet ? 3.8 : 1.6))
    b.v.z *= Math.exp(-h * (touchedNet ? 4.2 : 2.1))
    if (b.p.y <= R + 1e-5) {
      b.p.y = R
      if (Math.abs(b.v.y) < 0.35) b.v.y = 0
      else b.v.y = Math.abs(b.v.y) * 0.34
      b.v.x *= Math.exp(-h * 2.4)
      b.v.z *= Math.exp(-h * 2.4)
    }
    // Keep visual ball spin tumbling inside the net bag!
    _carryAxis.crossVectors(up, b.v)
    const spinLen = _carryAxis.length()
    if (spinLen > 1e-4) {
      b.q.premultiply(_carryQ.setFromAxisAngle(_carryAxis.divideScalar(spinLen), (spinLen * h) / R))
    }
    if (Math.abs(this.ballSpin.side) > 0.1) {
      const dirSign = b.v.x < -1e-4 ? -1 : 1
      b.q.premultiply(_carryQ.setFromAxisAngle(up, -dirSign * this.ballSpin.side * 1.4 * h))
      this.ballSpin.side *= Math.exp(-h * 2.4)
    }
    for (const p of this.players) {
      if (p.sentOff) continue
      const wish = new V()
      p.slide = Math.max(0, p.slide - h)
      p.tackle = Math.max(0, p.tackle - h)
      if (p.header > -1) {
        p.header += h
        if (p.header > 0.85) p.header = -5
      }
      p.jockey *= Math.exp(-h * 8)
      p.shield *= Math.exp(-h * 8)
      if (p.shield < 0.01) p.shieldSide = 0
      p.trap = Math.max(0, p.trap - h * 6)
      if (!p.role) {
        p.height = Math.max(0.18, p.height - 4.7 * h)
        if (this.timer > 0.64) p.dive *= Math.exp(-h * 4)
      }
      if (p === lead && this.celebrationStyle === 3 && this.timer > 0.55) {
        p.vel.multiplyScalar(Math.exp(-h * 2.4))
        p.pos.addScaledVector(p.vel, h)
        p.pos.x = cap(p.pos.x, -0.75, 105.75)
        p.pos.z = cap(p.pos.z, -34.65, 34.65)
        p.bank *= Math.exp(-h * 8)
        continue
      }
      if (p === lead) wish.copy(path).multiplyScalar(6.5 * (1 - smooth((this.timer - 2.32) / 0.7)))
      else if (p.team === lead.team && p.role) {
        const goal = lead.pos
          .clone()
          .addScaledVector(path, -1.6 - Math.floor((p.role - 1) / 4) * 1.55)
          .addScaledVector(across, (((p.role - 1) % 4) - 1.5) * 1.68)
        wish
          .copy(goal)
          .sub(p.pos)
          .multiplyScalar(2)
          .clampLength(0, 7 * smooth((this.timer - 0.14 - (p.role % 3) * 0.12) / 0.45))
      }
      this.run(p, wish, h)
    }
  }
  resumeGoal() {
    if (this.phase !== 'goal') return
    const scorerTeam = this.scoredBy >= 0 ? this.players[this.scoredBy].team : 0
    this.scoredBy = -1
    if (!this.checkTime()) this.resetKick(1 - scorerTeam)
  }
  private checkTime() {
    if (this.elapsed < this.minutes * 30) return false
    this.phase = this.half === 1 ? 'interval' : 'full'
    this.charge = -1
    this.pending = null
    if (this.phase === 'interval') this.applyChanges()
    this.tickSounds.push(this.half === 1 ? 'half' : 'end')
    return true
  }
  tick(h: number, input: Input = neutral) {
    if (this.phase === 'interval' || this.phase === 'full') return
    this.time += h
    this.timer += h
    this.switchTime -= h
    this.lastInput = input
    if (this.phase === 'goal') {
      this.celebrate(h)
      return
    }
    if (this.incident) {
      this.stoppage(h)
      return
    }
    const cpu = this.holder && (this.holder.team === 1 || this.auto || this.keeperAI)
    if (this.charge >= 0 && !this.placed) {
      // A stick points at a place in the goal. Arrow keys slide the aim, gathering pace.
      const tilt = Math.hypot(input.x, input.z)
      if (input.analog) {
        if (tilt > 0.3 && Math.abs(input.z) > 0.2) this.aim += (cap(input.z * 3.7, -3.24, 3.24) - this.aim) * (1 - Math.exp(-h * 13))
      } else {
        const held = smooth((this.time - this.charge) / 0.35)
        this.aim = cap(this.aim + input.z * h * (3.6 + 4.4 * held), -3.24, 3.24)
      }
      if (Math.abs(input.z) > 0.3) this.aimed = true
    }
    if (this.phase === 'restart') {
      const manual = !cpu && this.restart !== 'Kick-off' ? this.manualAim : null
      if (manual) {
        const p = this.holder
        p.face.set(manual.x, 0, manual.z).normalize()
        if (this.restart === 'Throw-in')
          throwCenter(this.ball.p, p.pos, p.face, playerHeight(p.number) / 1.821, -.3)
      } else if (this.restart === 'Throw-in' && !cpu && Math.hypot(input.x, input.z) > 0.15) {
        // Turn with the aim while keeping both hands and the ball together.
        const p = this.holder
        const inward = -Math.sign(p.pos.z)
        const z = inward * Math.max(.16, input.z * inward)
        p.face.lerp(_wish.set(input.x, 0, z).normalize(), 1 - Math.exp(-h * 12)).normalize()
        throwCenter(this.ball.p, p.pos, p.face, playerHeight(p.number) / 1.821, -.3)
      }
      if (this.restart === 'Corner') {
        for (const { p, target, delay } of this.cornerRuns) {
          if (this.timer < delay || p.sentOff) continue
          _wish.subVectors(target, p.pos).multiplyScalar(2.2).clampLength(0, 3.4)
          this.run(p, _wish, h, false, false, true)
          p.face.copy(this.ball.p).sub(p.pos).setY(0).normalize()
        }
      }
      const restartDelay =
        this.restart === 'Kick-off' ||
        this.restart === 'Penalty' ||
        (this.restart === 'Free kick' && this.hasWall)
          ? 1.14
          : 1.55
      if (cpu && this.timer > restartDelay) this.think(this.holder)
      else if (!cpu && !manual && this.timer > 9 && !this.pending) {
        if (this.charge >= 0) {
          if (this.power >= 1) this.release()
        } else if (this.restart === 'Penalty') {
          this.aim = 0
          this.kick('shot', this.holder.face, 0.65)
        } else this.kick('pass', this.holder.face, 0.65)
      }
      return
    }
    this.elapsed += h
    if (
      this.elapsed >= this.minutes * 30 &&
      ((!this.shot && this.time >= this.postGrace) || this.elapsed > this.minutes * 30 + 3) &&
      this.checkTime()
    )
      return
    this.stats[this.possession].seconds += h
    this.stats[this.possession].possessionTime += h
    if (this.pending) {
      const k = this.pending
      // During a run-up only the player moves. Decelerate into the plant
      // before contact, keeping the restart spot fixed through the wind-up.
      if (k.approach) {
        const { start, plant, duration } = k.approach
        const t = cap((this.time - k.at + duration) / (duration - 0.045), 0, 1)
        const p = this.holder
        p.pos.lerpVectors(start, plant, smooth(t))
        p.vel.subVectors(plant, start).multiplyScalar(6 * t * (1 - t) / (duration - 0.045))
        p.cycle += p.vel.length() * h / 1.85
      }
      if (k.stride) {
        const { start, travel, duration } = k.stride
        const t = cap(1 - (k.at - this.time) / duration, 0, 1)
        const progress = t * (1 - strideBrake * t / 2) / meanStrideSpeed
        const p = this.holder
        p.pos.copy(start).addScaledVector(travel, progress)
        p.vel.copy(travel).multiplyScalar((1 - strideBrake * t) / (duration * meanStrideSpeed))
        const dt = cap(h + k.at - this.time, 0, h)
        p.cycle += dt * (0.62 + 0.536 * Math.sqrt(p.vel.length()))
        // Transport the dribble with the stride, easing only the relative
        // offset to the instep. The ball must keep rolling until impact.
        const settle = smooth(t)
        _carryOld.copy(this.ball.p)
        this.ball.p.lerpVectors(k.from, k.spot, settle).addScaledVector(travel, progress - settle)
        this.rollWithPlayer(_carryOld, h)
      } else this.ball.p.lerpVectors(k.from, k.spot, smooth(1 - (k.at - this.time) / 0.12))
      if (k.throwIn) {
        const face = this.holder.face
        const delta = Math.atan2(k.velocity.x, k.velocity.z) - Math.atan2(face.x, face.z)
        const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
        const yaw = Math.atan2(face.x, face.z) + turn * Math.min(1, h / Math.max(h, k.at - this.time - .08))
        face.set(Math.sin(yaw), 0, Math.cos(yaw))
        throwCenter(
          this.ball.p,
          this.holder.pos,
          this.holder.face,
          playerHeight(this.holder.number) / 1.821,
          this.time - k.at,
        )
      } else if (this.holder.holding && !k.punt) {
        const u = cap(1 + (this.time - k.at) / 0.28, 0, 1)
        this.ball.p.lerpVectors(k.from, k.spot, smooth(u))
        this.ball.p.y -= 0.12 * Math.sin(Math.PI * u)
      } else if (k.punt) {
        // Release before the backswing. A chest-high ball needs about
        // 460 ms to fall to the instep, independent of the kick animation.
        const drop = Math.sqrt((2 * Math.max(0.1, k.from.y - R)) / 9.81)
        const t = cap(drop + this.time - k.at, 0, drop)
        if (t > 0) this.holder.holding = false
        this.ball.p.lerpVectors(k.from, k.spot, t / drop).setY(k.from.y - 4.905 * t * t)
      }
      if (this.time >= k.at) this.launch()
    }
    if (this.holder && !this.pending) {
      this.held += h
      let minHold: number
      if (this.holder.holding) {
        minHold = this.fullLength ? 1.85 : 1.65
      } else if (this.fullLength) {
        minHold = fullLengthHoldDelay(
          this.holder,
          this.players,
          this.distance(this.holder.team, this.holder.pos.x),
          this.time,
          this.clock,
          this.variation,
          difficultyProfile(this.difficulty, this.holder.team, this.auto).thinkInterval,
        )
      } else {
        const distToGoal = this.distance(this.holder.team, this.holder.pos.x)
        const rookieBoost = this.difficulty === 0 && (this.holder.team === 1 || this.auto) ? 0.14 : 0
        minHold =
          (distToGoal < 32
            ? 0.42 + 0.1 * smooth((distToGoal - 16) / 16)
            : 0.65 + 0.23 * smooth((distToGoal - 32) / 48)) + rookieBoost
      }
      if (cpu && !this.holder.stun && this.held > minHold && this.time >= this.nextAI)
        this.think(this.holder)
    }
    this.officiate(h)
    this.updatePlayers(h, input)
    if (this.phase !== 'play' || this.incident) return
    if (!this.holder) this.fly(h)
    else if (!this.pending) {
      this.carry(h)
      this.boundary()
    }
  }
}

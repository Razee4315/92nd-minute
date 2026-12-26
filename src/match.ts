import { castFoul, fallOf, foulCues, stepFoul, type FoulScene } from './foulScene'
import { castDead, type DeadBall, type DeadCause, type DeadKind } from './deadBall'
import type { Assistant } from './officials'
import type { ShotSurface } from './shotSurface'
import type { Performance } from './gestures'
import { cornerRoutes, holdFor, playLike, readGame, restartWait, traitsOf, type Character } from './character'
import type { ClubStyle } from './clubs'
import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { restartRoll, restartVelocity, type RestartAim } from './restartStrike'
import { flightLaunch } from './flight'
import { arrangeKick, collectRoll, setApproach, approachStep, type StrikePlan } from './strikePlan'
import { lineHeight, shotProfile } from './shooting'
import { advance, R, smooth, slideDuration, playerHeight, throwCenter } from './play'
import { jump, sweet } from './freekick'
import { dominantFoot } from './motionHelpers'
import { clubStarterNames } from './rosterIdentities'
import { catchBall } from './netShape'
import { kneesFrom, rollWind, throwWind } from './moments'
import { distributeBall, releasePoint } from './keeperDelivery'
import { carryLead, carryStride, prepareRunUp, tapPhase, tapTime, turning } from './dribble'
import { diveStretch, diveThrown, downSeconds, gloveAhead, gloveHeight, riseAt, riseSeconds } from './captured'
import { PenaltyDuel, runUpSeconds } from './penaltyDuel'
import {
  clearSpin,
  dragFlightTime,
  groundLaunchSpeed,
  groundPassTime,
  lateralPerp,
  launchHorizontalSpeed,
  PASS_ROLL,
  predictLanding,
  CROSSBAR_Y,
  POST_Z,
  resolveWoodworkCollision,
  roleTraits,
  stepBallPhysics,
  stepPlayerKinematics,
  turnToward,
  type KinematicOpts,
  type SpinState,
} from './matchPhysics'
import { crossLine, headingIn } from './goalLine'
import {
  buildTacticalContext,
  chooseAIDecision,
  chooseSwitchTarget,
  classifyLoft,
  dribbleMove,
  standOff,
  tackleCall,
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
  firstTimeFinish,
  fullLengthHeaderAim,
  fullLengthHoldDelay,
  fullLengthPassScatter,
  fullLengthTackleCheck,
  fullLengthThinkDelay,
  passScatter,
} from './fullLength'
import { feel, type Surface } from './weather'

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
export const names = [clubStarterNames(0), clubStarterNames(1)]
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
  | 'control'
  | 'kick'
  | 'post'
  | 'save'
  | 'claim'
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
  /** Player with the selection ring while a normal pass is being weighed. */
  offer?: number
  sprint: boolean
  press: boolean
  giveAndGo?: boolean
  shield?: boolean
  /** Tackle held down while defending: run to the ball carrier and stay with them. */
  chase?: boolean
  /** Brings your own goalkeeper off the line while held. */
  rush?: boolean
  /** The direction came from a stick, so while charging it points at a place in the goal. */
  analog?: boolean
}
export const neutral: Input = { x: 0, z: 0, sprint: false, press: false }
const cap = MathUtils.clamp,
  up = new V(0, 1, 0)
const v = (x: number, z: number) => new V(x, 0, z)
const unit = (x: number, z: number) => v(x, z).normalize()
const gap = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)
/** A man's size against the average one. */
const sizeOf = (p: { number: number }) => playerHeight(p.number) / 1.821

const _cpuShapes: readonly Shape[] = ['4-3-3', '4-4-2', '3-5-2']
const _kinOpts: KinematicOpts = {
  closeControl: false,
  carrying: false,
  traits: roleTraits(0, '4-3-3'),
}
const _chase = new V()
const _wish = new V()
const _headDir = new V()
const _headTo = new V()
/** Where the ball is met on the way down, at the top of an easy jump. */
const headHeight = 2.02
/** From between his feet to the middle of a ball on his forehead: he leans into it, so his head is well ahead of his boots. */
const browAhead = 0.43
/** How far from the middle of him a boot, a thigh and a chest meet the ball, and how high up each of them can. */
const touchAhead = { foot: 0.46, thigh: 0.42, chest: 0.29 } as const
/** How far out a thigh lifted into the way of a shot meets it. */
const thighBlock = 0.56
const footHeight = 0.55, thighHeight = 1.15, chestHeight = 1.5
/** Where on each of them the ball sits best. A rolling ball is always right for the boot. */
const bestHeight = { foot: 0.2, thigh: 0.78, chest: 1.22 } as const
/** A leg stretched out to a ball that goes by. */
const stretchAhead = 0.86
const deflectionSpeed = 14.2
/** Where a goalkeeper's boot meets the ball he has let fall. */
const puntHeight = 0.44
/** From the middle of him to a ball at the end of his tackling leg. */
const bootReach = 0.95
/** How far ahead of him the sole of a sliding boot is: the leg takes a moment to come out. */
const slideReach = (age: number) => 0.12 + 0.82 * smooth((age - 0.1) / 0.09)
/** Above this nobody's forehead reaches it. */
const highestHeader = 2.24
const _markGoal = new V()
const _markSpot = new V()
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
/** Where each man comes to stand round a scorer, from straight behind him. */
const hugAngles = [-1.4, 0.1, 0.98, 1.55, -0.55, 0.45, -1.15, 1.9]
/** How long a pass or shot ordered before the ball arrives stays ordered. */
const bufferSeconds = 1.1
/** A standing tackle from outside touching distance steps in for this long. */
const lungeSeconds = 0.24
const smotherSeconds = 0.16

// A carrier's last touch is close to the keeper. He steps forward
// and scoops with both hands, with only a small lean towards the side
// of the ball. A wide save would send the ball under his hips.
function gatherLean(p: Footballer, ball: V) {
  const side = (ball.x - p.pos.x) * p.face.z - (ball.z - p.pos.z) * p.face.x
  return (Math.sign(side) || 1) * cap(.055 + .13 * Math.abs(side), .055, .14)
}
const _refTarget = new V()
const _aheadBall = { p: new V(), v: new V(), q: new Quaternion() }
const _aheadSpin: SpinState = { side: 0, top: 0, rate: 0, knuckle: 0 }
const _flyFrom = new V()
const _crossing = new V()
/** The flight of a high ball over the next half second, a step at a time. */
const pathSteps = 28
const _path = Array.from({ length: pathSteps + 1 }, () => new V())
const _strike = new V()
const _rough = new V()
const _crossBall = { p: new V(), v: new V(), q: new Quaternion() }
const _crossSpin: SpinState = { side: 0, top: 0, rate: 0, knuckle: 0 }
/** A keeper's jump for a high ball. */
const leapSeconds = 0.54
const leapHeight = 0.4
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
    /** How far to his left the leading boot has reached for the ball. */
    slideAside: 0,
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
    strikePlan: undefined as StrikePlan | undefined,
    trap: 0,
    trapHeight: 0,
    kickStyle: 0,
    /** Seconds from starting the last throw out of the hands to letting go. */
    windup: rollWind,
    /** The foot he strikes with: 0 left, 1 right. */
    kickFoot: dominantFoot(numbers[team][role]),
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
    /** How much longer that step may last when the ball is almost within reach. */
    lungeMore: 0,
    lungeAge: 0,
    /** What he lets everyone see, from match time moodAt on, for moodFor seconds. */
    mood: '' as Performance | '',
    moodAt: -9,
    moodFor: 0,
    /** Seconds until his gloves meet the ball, 9 when no dive is planned, and the signed size it will have. */
    diveDue: 9,
    diveFull: 0,
    /** A header he is going up for: match time of the contact, where he has to be then, and which way he faces. */
    headAt: -9,
    headX: 0,
    headZ: 0,
    headYaw: 0,
    /** Where the ball will be then. */
    headBallX: 0,
    headBallZ: 0,
    /** Called at the last moment: he gets what he can on it. */
    headLate: false,
    /** The opponent who goes up with him, or -1, and whether that man gets there first. */
    headRival: -1,
    headLost: false,
    /** The ball he is about to take: which part of him it comes to, and match time of the touch. */
    claim: '' as '' | 'foot' | 'thigh' | 'chest',
    claimAt: -9,
    /** Where the ball will be at that touch. */
    claimX: 0,
    claimZ: 0,
    /** A shot or pass he gets a leg to: match time of the contact and the side of it, -1 left or 1 right. */
    blockAt: -9,
    blockSide: 1,
    /** What sets him apart from the next man in his position. Given out with the squad. */
    skill: undefined as Character | undefined,
  }
}
/** Repeatable noise in -1..1 for touches, kicks and scans. */
const wobble = (a: number, b: number) => {
  const n = Math.sin(a * 91.7 + b * 47.3) * 9631.7
  return (n - Math.floor(n)) * 2 - 1
}
export type Footballer = ReturnType<typeof runner>

export class Match {
  forfeitedBy: 0 | 1 | null = null
  players = Array.from({ length: 22 }, (_, i) => runner(i))
  stats = [stats(), stats()]
  /** The scene after a foul: see foulScene.ts. */
  incident: FoulScene | null = null
  referee = { pos: v(45, 8), face: v(1, 0), vel: new V(), cycle: 0 }
  /** The keeper who may not pick this ball up: it came back from his own side, or out of his own hands. */
  private noHands = -1
  /** Whoever took the last restart may not play the ball again before somebody else has. */
  private setTaker = -1
  private direct: Restart | null = null
  /** Where the offside line was when the ball was last played, and how far beyond it each man stood. */
  private offsideLine = 0
  private readonly offsideBy = new Float32Array(22)
  /** Just out of a keeper's hands: opponents beside him cannot take it off his fingers. */
  private spared = { team: -1, until: -9 }
  /** Match minutes lost to stoppages in this half. */
  private lost = 0
  private rolls = 0
  /** A throw or kick asked for while the keeper is still getting up. */
  private whenUp: { action: Action; input: Input; style: ShotStyle; power: number } | null = null
  private restartCtx: TacticalContext | null = null
  private restartCtxAt = -9
  /** Two who show for a throw-in. */
  private readonly offers = [-1, -1]
  /** A high ball that men of both sides can get to: when and where it comes through head height, and who goes for it. */
  private readonly high = { read: -9, at: -9, spot: new V(), men: [-1, -1], last: [-1, -1] }
  /** Whoever is about to take a free ball, or -1. It is his once it reaches him, and not before. */
  private claimer = -1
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
  /** Exact glove contact for the picture and replay, including clean claims. */
  savedAt = -9
  readonly deflectors: (ShotSurface | undefined)[] = []
  lastBounceSpeed = 0
  lastNetSpeed = 0
  lastNearMissCloseness = 0.75
  /** Juice hooks for camera, haptics and sound. Times are match time; strength runs 0..1. */
  strikeAt = -9
  lastDelivery: Action | ShotType | 'line' | 'throw' | 'punt' = 'pass'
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
    /** Minutes into added time, 0 in the ordinary run of play. */
    extra?: number
    speedKmh?: number
    distanceM?: number
    shotType?: ShotType
    assist?: string
    badge?: string
  }[] = []
  ball = { p: new V(), v: new V(), q: new Quaternion() }
  phase: Phase = 'restart'
  surface: Surface = 'grass'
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
    curveWay?: number
    throwIn: boolean
    punt: boolean
    exempt: boolean
    /** Seconds from the start of it to the contact, or to letting go. */
    wind: number
    giveAndGo?: boolean
    shotType?: ShotType
    knuckle?: number
    strikeYaw?: number
    fromSet?: Restart | null
    approach?: ReturnType<typeof setApproach>
    /** The last step into a kick from open play: he comes round to the ball while it rolls on. */
    stride?: { start: V; plant: V; enter: V; leave: V; duration: number; angle: number; radius: number }
    /** How the ball rolls meanwhile. Without it, a first-time ball, it simply flies on. */
    roll?: { v: V; drag: number; miss: V }
    /** Struck first time, the ball is anybody's until his boot is there. This is whose it was before. */
    free?: { lastTouch: number; possession: number; intended: boolean; counted: boolean }
    /** What the shot was worth when it was put in the books. */
    xg: number
  } | null = null
  private flight = 0
  private passSpot: V | null = null
  /** A human pass to feet asks for a check back, even if the teammate was sprinting upfield. */
  private toFeet = false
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
  /** Time to the next dribble touch. Used by the boot and saved for replays. */
  get nextTap() { return this.touchAt + this.touchTime }
  private touchDrag = 0
  private touchGap = 0.46
  private touchSide = 0
  private pendingRoll = 0
  private aimed = false
  /** The shot being struck came from a tap, so it goes at once. */
  private tapped = false
  /** Last header. The ball has to get clear before anyone else can head it. */
  private headerAt = -9
  get contactTime() {
    return Math.max(this.strikeAt, this.headerAt, this.impactAt, this.savedAt)
  }
  /** Where the last header was made, and how many there have been since the ball was last down. */
  private readonly headerFrom = new V()
  private headerRun = 0
  /** A standing tackle asked for early waits until this time for the ball to come within reach. */
  private tackleOrder = -1
  private tackleOrderAt = -9
  /** The stick as it was when a pass left. Until it changes it belongs to the passer, not the receiver. */
  private passStickX = 0
  private passStickZ = 0
  private stickFree = true
  private chaseTime = 0
  /** When each keeper last left the ground, and what he makes of the high ball in the air. */
  private readonly leapAt = [-9, -9]
  private readonly crosses = [0, 1].map(() => ({ kicked: -9, read: -9, nerve: 0, going: false, t: -1, spot: new V() }))
  /** How far each keeper misjudges the shot he is following, in metres. It fades as the ball comes. */
  private misread = 0
  /** A penalty is guessed: -1 or 1 for the wrong side, 0 when he has read it, 2 when he stays in the middle. */
  private guess = 0
  /** The opponent each player is looking after, or -1. */
  private readonly marks = new Int8Array(22).fill(-1)
  private marksAt = -1
  /** While a corner is in the air, both sides finish the runs they started. */
  private cornerUntil = -1
  /** How well the markers read this corner, 0 to 1. No two are defended alike. */
  private cornerRead = 0.5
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
  /** Extra time before the keeper sees the flight past a screening player. */
  private screenedFor = 0
  private redirected: { by: number; keeper: boolean } | null = null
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
  private cpuShape: Shape
  private restartWait = 1.55
  private judgedAt = -99
  private hasWall = false
  /** A penalty against the player, from the whistle until the kick is decided. */
  duel: PenaltyDuel | null = null
  /** Living pauses: the wait when the ball goes dead, runs at restarts, added time. Off for bare simulations. */
  scenes = false
  /** The ball is dead and people react. Play stands still until it ends: see deadBall.ts. */
  dead: DeadBall | null = null
  /** The last shot: who, when, and how it ended. */
  lastShot: { by: number; at: number; end: '' | 'post' | 'save' | 'block'; other: number } = { by: -1, at: -99, end: '', other: -1 }
  /** The last offside given: who, how far beyond the line, and where the line was when the ball was played. */
  offsideCall: { i: number; name: string; line: number; x: number; z: number; by: number; at: number } | null = null
  /** Assistant referees. Number 0 has the far touchline, number 1 the near one. */
  readonly assistants: Assistant[] = [-35.1, 35.1].map((z, k) => ({ pos: v(k ? 30 : 75, z), vel: new V(), face: v(0, k ? -1 : 1), cycle: 0, flag: 'down', flagAt: -9, flagSide: 1 }))
  /** Seconds a goalkeeper has had the ball in his hands on his feet; the law gives him eight. */
  handsFor = 0
  /** How the last save was made. */
  saveKind: '' | 'catch' | 'tip' | 'palm' | 'spill' | 'block' | 'punch' = ''
  /** Minutes the referee adds to this half, 0 until he has shown them. */
  addedMinutes = 0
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
    this.dice = variation ? { roll: () => this.roll(), bell: () => this.bell() } : undefined
    this.resetKick(Number(away))
  }
  get active() {
    return this.players[this.control]
  }
  private get fullLength() {
    return this.minutes === 90
  }
  /** Help for the human side: full on Rookie, some on Regular, none on Pro or between computers. */
  private get ease() {
    return this.auto || this.difficulty >= 2 ? 0 : this.difficulty === 1 ? 0.65 : 1
  }
  get receiving() {
    return (
      !this.holder && this.possession === 0 && ((this.intendedPass && this.target === this.control) || this.claimer === this.control)
    )
  }
  /** During this run the original pass direction is still held for a
   * possible first touch. It does not describe where the receiver runs. */
  get checkingToBall() {
    if (!this.toFeet || this.target !== this.control || !this.receiving || this.auto || this.phase !== 'play') return false
    return Math.hypot(this.lastInput.x, this.lastInput.z) <= .25 || !this.steersReceiver(this.active)
  }
  /** Your own man once he has been told to strike a ball that is nobody's, otherwise -1. For everyone else it stays a loose ball. */
  private get striker() {
    return this.firstTouch?.action === 'shot' && this.target < 0 && !this.holder && !this.pending && !this.auto && !this.active.team && this.active.role ? this.control : -1
  }
  /** The man in your hands, as far as the stick decides what he does. */
  private yours(p: Footballer) {
    return p.i === this.control && !p.team && !this.auto
  }
  /** A ball nobody has that will come past your player soon, low enough to strike. */
  private get coming() {
    const { p, v } = this.ball
    if (this.holder || this.shot || this.pending || this.phase !== 'play' || this.active.team || !this.active.role) return false
    for (let t = 0.05; t < 1.6; t += 0.1) {
      const roll = t * (1 - 0.06 * t)
      if (p.y + v.y * t - 4.905 * t * t < 2.3 && Math.hypot(p.x + v.x * roll - this.active.pos.x, p.z + v.z * roll - this.active.pos.z) < 1.2) return true
    }
    return false
  }
  /** Seconds until a high ball drops to your player's forehead, or -1 when there is nothing to head. */
  get headIn() {
    const b = this.ball
    if (this.shot || this.holder || this.pending || this.phase !== 'play' || this.active.team || !this.active.role) return -1
    const under = b.v.y * b.v.y + 19.62 * (b.p.y - headHeight)
    if (under < 0) return -1
    const t = (b.v.y + Math.sqrt(under)) / 9.81
    if (t < -0.02 || t > 2.4) return -1
    // He has to be able to get there.
    const away = Math.hypot(b.p.x + b.v.x * t - this.active.pos.x, b.p.z + b.v.z * t - this.active.pos.z)
    // A ball meant for you is yours from afar. Any other high ball only once it is about to reach you.
    const yours = this.receiving || this.looseApproach
    return away < (yours ? 1.1 + 5.5 * Math.max(0, t) : 0.9 + 3 * Math.max(0, t)) && (yours || t < 0.9) ? Math.max(0, t) : -1
  }
  /** You have asked for this ball first time, so he goes up for it. */
  private wantsHeader(p: Footballer) {
    return !p.team && p.role > 0 && p.i === this.control && !this.auto && !this.holder && (this.firstTouch !== null || this.charge >= 0)
  }
  /** Which way he means to head it. */
  private headAim(p: Footballer, out: V) {
    const { p: at, v } = this.ball
    const d = this.dir(p.team)
    const order = this.firstTouch
    const wants = this.wantsHeader(p)
    if (wants && order?.aimed && order.action !== 'shot') return out.copy(order.dir).setY(0).normalize()
    if (this.distance(p.team, at.x) < 19 && Math.abs(at.z) < 15 && (wants || p.team === this.kickerTeam))
      return out.set((d > 0 ? 105 : 0) - p.pos.x, 0, -p.pos.z * 0.8).normalize()
    if (this.distance(1 - p.team, at.x) < 18.5 && Math.abs(at.z) < 21.5) return out.set(d * 0.78, 0, (Math.sign(at.z) || Math.sign(p.pos.z) || 1) * 0.62).normalize()
    // Meant for him and nobody near: he takes it down for himself, so he looks at where it comes from.
    if (p.i === this.target && Math.hypot(v.x, v.z) > 1) return out.set(-v.x, 0, -v.z).normalize()
    return out.set(d, 0, -p.pos.z * 0.02).normalize()
  }
  /** Follows the ball half a second ahead, curl, dip and all. */
  private lookUp() {
    const ball = _aheadBall
    ball.p.copy(this.ball.p)
    ball.v.copy(this.ball.v)
    Object.assign(_aheadSpin, this.ballSpin)
    _path[0].copy(ball.p)
    for (let k = 1; k <= pathSteps; k++) {
      stepBallPhysics(ball, _aheadSpin, 1 / 60, false, this.surface)
      _path[k].copy(ball.p)
    }
  }
  /**
   * Long balls and clearances are fought for. When a man of each side can be under one as it comes down,
   * both go there and jump, instead of waiting for it to land.
   */
  private readHigh() {
    const plan = this.high
    if (this.time - plan.read < 0.1 && this.time >= plan.read) return
    plan.read = this.time
    plan.at = -9
    const { p, v } = this.ball
    if (this.shot || this.time < this.cornerUntil || (p.y < 2.2 && v.y < 2)) return
    const ball = _aheadBall
    ball.p.copy(p)
    ball.v.copy(v)
    Object.assign(_aheadSpin, this.ballSpin)
    let t = 0
    while (t < 2.2 && !(ball.v.y < 0 && ball.p.y < headHeight)) {
      stepBallPhysics(ball, _aheadSpin, 1 / 30, false, this.surface)
      t += 1 / 30
    }
    if (t < 0.1 || t >= 2.2 || Math.abs(ball.p.z) > 33.5) return
    // In front of a goal the marking decides who is there. This is for the balls hit up the field.
    if (this.distance(this.kickerTeam, ball.p.x) < 32 || this.distance(1 - this.kickerTeam, ball.p.x) < 4) return
    for (const team of [0, 1]) {
      let best = Infinity
      plan.men[team] = -1
      for (const q of this.players) {
        if (q.team !== team || !q.role || q.sentOff || q.stun > 0.1 || q.slide || q.fall || this.offside.has(q.i) || q.i === this.lastTouch || this.barred(q)) continue
        // Whoever goes for it already keeps going.
        const far = gap(q.pos, ball.p) - (plan.spot.distanceToSquared(ball.p) < 1 && q.i === plan.last[team] ? 0.8 : 0)
        if (far < best) {
          best = far
          plan.men[team] = q.i
        }
      }
      // The side that did not play it has to read it first, so only a man who is near can contest it.
      if (best > (team === this.kickerTeam ? 0.7 + 5.4 * t : 0.2 + 1.4 * t)) return
    }
    plan.last[0] = plan.men[0]
    plan.last[1] = plan.men[1]
    plan.at = this.time + t
    plan.spot.copy(ball.p)
  }
  /** An opponent near enough to him, or to where the ball comes down, to fight him for it. */
  private marked(p: Footballer, x: number, z: number) {
    for (const q of this.players)
      if (q.team !== p.team && q.role && !q.sentOff && q.stun < 0.3 && (gap(q.pos, p.pos) < 2.1 || Math.hypot(q.pos.x - x, q.pos.z - z) < 2.1)) return true
    return false
  }
  /**
   * Sees a header coming and settles when and where it is met. The ball has to come to his forehead, so he
   * turns between where it comes from and where it is to go, stands a head's length behind it, and is there
   * before it is. Nobody heads a ball that has already gone past his face.
   */
  private planHeader(p: Footballer) {
    const { p: at, v } = this.ball
    if (Math.abs(p.pos.x - at.x) > 8 || Math.abs(p.pos.z - at.z) > 8) return
    const wants = this.wantsHeader(p)
    // Unasked, your own man only heads what he is standing there waiting for.
    const waiting = !wants && this.yours(p)
    if (waiting && this.steered) return
    const low = wants ? 1.45 : chestHeight
    let best = Infinity
    let step = -1
    for (let k = 1; k <= pathSteps; k++) {
      const { x, y, z } = _path[k]
      if (y < low) break
      if (y > highestHeader) continue
      const t = k / 60
      const away = Math.hypot(x - p.pos.x - p.vel.x * t, z - p.pos.z - p.vel.z * t)
      if (away > 1.35) continue
      const cost = away + 0.5 * Math.abs(y - headHeight)
      if (cost < best) {
        best = cost
        step = k
      }
    }
    // Still getting better at the edge of what he can foresee: there is time yet.
    if (step < 0 || step === pathSteps) return
    const when = step / 60
    const speed = Math.hypot(v.x, v.z)
    const { x: spotX, z: spotZ } = _path[step]
    if (!wants && (waiting || p.i === this.target) && !this.marked(p, spotX, spotZ) && this.distance(1 - p.team, spotX) > 18.5 && this.distance(p.team, spotX) > 14.5) {
      // His and nobody near him: he lets it drop and takes it down, if it drops anywhere near.
      const fall = (v.y + Math.sqrt(Math.max(0, v.y * v.y + 19.62 * (at.y - 1.3)))) / 9.81
      if (Math.hypot(at.x + v.x * fall - p.pos.x, at.z + v.z * fall - p.pos.z) < 0.7 + 4.5 * fall) return
    }
    const back = _path[step - 1]
    const from = speed > 1 ? Math.atan2(back.x - spotX, back.z - spotZ) : Math.atan2(at.x - p.pos.x, at.z - p.pos.z)
    const aim = this.headAim(p, _headDir)
    const to = Math.atan2(aim.x, aim.z)
    const open = Math.atan2(Math.sin(from - to), Math.cos(from - to))
    // Half-way between the two, and never so far from the ball that it would come over his shoulder.
    const yaw = to + Math.sign(open) * Math.max(Math.abs(open) * 0.55, Math.abs(open) - 1.15)
    const brow = browAhead * sizeOf(p)
    const x = spotX - Math.sin(yaw) * brow, z = spotZ - Math.cos(yaw) * brow
    const need = Math.hypot(x - p.pos.x - p.vel.x * when, z - p.pos.z - p.vel.z * when)
    const late = when < 0.09
    // Too far to get under it in time. Better to let it go than to nod at the air.
    if (need > (late ? 0.14 : 0.2 + 2.8 * when)) return
    p.headAt = this.time + when
    p.headX = x
    p.headZ = z
    p.headBallX = spotX
    p.headBallZ = spotZ
    p.headYaw = yaw
    p.headLate = late
    p.headRival = -1
    p.headLost = false
    p.header = -when
  }
  /**
   * Two of them go up for one ball. Who gets his head to it is settled a moment before, so that the other
   * has a place of his own beside him, leaves the ground a little later and arrives second.
   */
  private headDuel(a: Footballer, b: Footballer) {
    const mine = this.aerialScore(a) >= this.aerialScore(b)
    const first = mine ? a : b, second = mine ? b : a
    first.headRival = second.i
    second.headRival = first.i
    first.headLost = false
    second.headLost = true
    // It is one ball at one moment, whatever each of them had in mind before.
    second.headAt = first.headAt + 0.06
    second.header = this.time - second.headAt
    const faceX = Math.sin(first.headYaw), faceZ = Math.cos(first.headYaw)
    const { headBallX: ballX, headBallZ: ballZ } = first
    second.headBallX = ballX
    second.headBallZ = ballZ
    // His own side of him, and never through the ball.
    let x = second.pos.x - first.headX, z = second.pos.z - first.headZ
    const from = Math.max(0.01, Math.hypot(x, z))
    const ahead = Math.min(0.1, x * faceX + z * faceZ), side = x * faceZ - z * faceX || 0.1
    // As close as shoulders allow, or as close as he can still get.
    const near = Math.max(0.52, from - 0.25 - 4.5 * (second.headAt - this.time)) / Math.max(0.01, Math.hypot(ahead, side))
    second.headX = first.headX + (faceX * ahead + faceZ * side) * near
    second.headZ = first.headZ + (faceZ * ahead - faceX * side) * near
    x = ballX - second.headX
    z = ballZ - second.headZ
    second.headYaw = Math.atan2(x, z)
  }
  /** The stick is meant for this man. Still held from the pass before, it belongs to that pass until it turns or is let go. */
  private get steered() {
    return this.stickFree && Math.hypot(this.lastInput.x, this.lastInput.z) > 0.16
  }
  /** The stick moves while he gets ready for a header nobody asked for: he goes where the stick says. In the last moment he is in the air. */
  private callOff(p: Footballer) {
    if (p.headAt - this.time < 0.15 || !this.yours(p) || !this.steered || this.wantsHeader(p)) return
    const rival = p.headRival >= 0 ? this.players[p.headRival] : null
    if (rival) {
      // The other man has the ball to himself. Going up second he had a place beside it, so he looks for a better one.
      if (rival.headLost) {
        rival.headAt = -9
        rival.header = -5
      }
      rival.headRival = -1
      rival.headLost = false
    }
    p.headAt = -9
    p.header = -5
    p.headRival = -1
    p.headLost = false
  }
  /** From the last step of his run to the landing he only does what a man can who is about to leave the ground. */
  private jumpStep(p: Footballer, h: number) {
    const left = p.headAt - this.time
    if (p.header < 0 && left > 0) {
      const wish = _wish.set(p.headX - p.pos.x, 0, p.headZ - p.pos.z).divideScalar(Math.max(left, h)).clampLength(0, 7.2)
      // Gently at first, and exactly in the last strides: he has to be on the spot when the ball is.
      p.vel.lerp(wish, Math.min(1, Math.max(1 - Math.exp(-h * 22), (3 * h) / left)))
      turnToward(p, p.headYaw, h, 13, 18)
    } else {
      p.vel.multiplyScalar(Math.exp(-h * 1.8))
      p.turn *= Math.exp(-h * 12)
    }
    p.ax = p.az = 0
    p.wantX = p.vel.x
    p.wantZ = p.vel.z
    p.bank *= Math.exp(-h * 8)
    p.pos.addScaledVector(p.vel, h)
    p.pos.x = cap(p.pos.x, -0.75, 105.75)
    p.pos.z = cap(p.pos.z, -34.65, 34.65)
    const pace = Math.hypot(p.vel.x, p.vel.z)
    if (p.header < -0.28) p.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(pace), pace)
  }
  private aerialScore(c: Footballer) {
    // How far he still is from the place he has to head it from.
    const dx = c.headX - c.pos.x
    const dz = c.headZ - c.pos.z
    const away = Math.hypot(dx, dz)
    const inv = away > 1e-4 ? 1 / away : 0
    const approach = Math.max(0, (c.vel.x * dx + c.vel.z * dz) * inv)
    // A runner who has timed his jump has the better of a marker who is watching two things.
    const meeting = this.time < this.cornerUntil && c.team === this.kickerTeam
    // It was played to him, so he has watched it all the way, and the other man has to read it.
    const targetBonus = (c.i === this.target ? 0.75 : 0) + (meeting ? 0.75 - 1.5 * this.cornerRead : 0)
    const poise = Math.sin(this.time * 13.7 + c.i * 4.3 + this.variation) * 0.18
    return this.traits(c).strength * 2.4 + Math.min(5.5, approach) * 0.24 + (1.55 - away) * 1.15 + targetBonus + poise + 0.5 * ((c.skill?.heading ?? 1) - 1)
  }
  /** Foreheads and balls: true when somebody has headed it on this step. */
  private headers(h: number) {
    const { p } = this.ball
    if (this.flight < h * 1.5) for (const q of this.players) if (q.header < 0) q.headAt = -9
    if (this.shot || this.headerBusy) return false
    if (p.y > 1.3 && (p.y < 4.6 || this.ball.v.y < 0)) {
      this.lookUp()
      for (const q of this.players) {
        if (q.headAt > this.time) {
          // The ball bends and dips, and he follows it with his eyes to the last.
          const at = _path[Math.max(0, Math.min(pathSteps, Math.round((q.headAt - (q.headLost ? 0.06 : 0) - this.time) * 60)))]
          q.headX += at.x - q.headBallX
          q.headZ += at.z - q.headBallZ
          q.headBallX = at.x
          q.headBallZ = at.z
          continue
        }
        if (q.sentOff || !q.role || q.slide || q.fall || q.wall || q.header > -0.5 || q.stun > 0.01 || this.time - q.kick < 0.2 || this.barred(q) ||
          (q.i === this.lastTouch && this.flight < 0.26)) continue
        this.planHeader(q)
      }
    }
    for (const q of this.players) {
      if (q.headAt < 0 || q.headRival >= 0 || q.headAt > this.time + 0.3) continue
      let rival: Footballer | null = null
      for (const r of this.players)
        if (r.team !== q.team && r.headAt > 0 && r.headRival < 0 && Math.abs(r.headAt - q.headAt) < 0.25 && r.stun <= 0.01 &&
          Math.hypot(r.headX - q.headX, r.headZ - q.headZ) < 1.4 && (!rival || gap(r.pos, q.pos) < gap(rival.pos, q.pos))) rival = r
      if (rival) this.headDuel(q, rival)
    }
    for (const q of this.players) {
      if (q.headAt < 0 || this.time < q.headAt - h * (q.headLate ? 1.02 : 0.5)) continue
      q.headAt = -9
      const brow = browAhead * sizeOf(q)
      const gapX = p.x - q.pos.x - q.face.x * brow, gapZ = p.z - q.pos.z - q.face.z * brow
      // It has to be on his forehead. Otherwise it goes past him, as it does past anyone.
      if (q.stun > 0.01 || p.y > 2.32 || p.y < 1.3 || Math.hypot(gapX, gapZ) > 0.22) continue
      // A goalkeeper who can get his hands to it has the better reach.
      if (this.keeperGets(this.players[0]) || this.keeperGets(this.players[11])) continue
      // Whoever went up with him has been beaten to it now, not before.
      const rival = q.headRival >= 0 ? this.players[q.headRival] : null
      if (rival && gap(rival.pos, q.pos) < 1.6) rival.stun = Math.max(rival.stun, 0.22)
      this.headIt(q, rival !== null)
      return true
    }
    return false
  }
  /** Whether this goalkeeper really has his hands on a free ball now: the reach fly() gives him for one that is not a shot. */
  private keeperGets(k: Footballer) {
    const { p } = this.ball
    if (k.sentOff || k.slide || k.stun > 0.01 || k.i === this.noHands || this.time - k.kick < 0.2 || this.barred(k) ||
      (k.i === this.lastTouch && this.flight < 0.26) || this.distance(k.team, p.x) <= 88.5 || Math.abs(p.z) >= 20.16) return false
    const d = this.dir(k.team), dist = gap(k.pos, p), behind = (p.x - k.pos.x) * -d
    // Still on the ground he only gets what comes to him there, and nobody heads that.
    if (behind > 0.38 || (behind > 0.22 && p.y > 1.85) || (k.recovery >= 0 && riseAt(Math.abs(k.saveReach), k.recovery) < 0.45)) return false
    const reaching = (p.z - k.pos.z) * -d * k.dive > 0 ? Math.abs(k.dive) : 0
    return dist < 0.66 + reaching * 0.56 && p.y < 1.96 + 0.35 * Math.max(reaching, cap((k.height - 1.65) / 0.5, 0, 1))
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
  // Only read by the live view. Cache the first bounce between short
  // intervals, but invalidate it on every touch or change of flight.
  private readonly drop = { point: new V(), at: -1, read: -1, last: -1, flight: -1 }
  get landing() {
    const mark = this.drop
    if (this.time - mark.read > 0.12 || this.time < mark.read || mark.last !== this.lastTouch ||
        this.flight < mark.flight || mark.at <= this.time) {
      mark.read = this.time
      mark.last = this.lastTouch
      mark.flight = this.flight
      mark.at = this.time + predictLanding(mark.point, this.ball, this.ballSpin, this.surface)
    }
    return mark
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
  /** Seconds of play in this half, with what the referee has added. */
  get halfEnd() {
    return this.minutes * 30 + (this.addedMinutes * this.minutes * 2) / 3
  }
  /** One proper set of dice for a match. Drawn on events only, so frame rate never changes the game. */
  private roll() {
    let x = (Math.floor(Math.abs(this.variation) * 1e6) ^ Math.imul(++this.rolls, 0x9e3779b1)) >>> 0
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296
  }
  /** Around zero, mostly within one, never beyond three. */
  private bell() {
    return (this.roll() + this.roll() + this.roll() - 1.5) * 2
  }
  /** What the computer's choices are drawn from. A match without a variation stays the calibration match. */
  private readonly dice: { roll(): number; bell(): number } | undefined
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
    return !this.incident && !this.dead && (this.phase === 'play' || this.phase === 'restart')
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
    p.strikePlan = undefined
    p.header = -5
  }
  private shapeOf(team: number): Shape {
    return team ? this.cpuShape : this.shape
  }
  private base(p: Footballer) {
    return formations[this.shapeOf(p.team)][p.role]
  }
  private traits(p: Footballer) {
    return p.skill ? traitsOf(p.role, this.shapeOf(p.team), p.skill) : roleTraits(p.role, this.shapeOf(p.team))
  }
  /** Gives a side the football its club is known for. Before kick-off only. */
  dress(team: number, style: ClubStyle) {
    if (!this.dice) return
    playLike(team, style, this.dice)
    if (team && this.roll() < 0.65) this.cpuShape = style.shape
    this.resetKick(Number(this.away))
    this.tickSounds.length = 0
  }
  /** The computer's bench looks at the score and the clock. */
  private coach() {
    if (!this.dice) return
    this.judgedAt = this.elapsed
    const men = (team: number) => this.players.filter((p) => p.team === team && !p.sentOff).length
    for (const team of this.auto ? [0, 1] : [1]) {
      const next = readGame(team, {
        mine: this.stats[team].goals, theirs: this.stats[1 - team].goals, clock: this.clock,
        men: men(team), rivals: men(1 - team), difficulty: this.difficulty, now: this.mentality[team],
      }, this.dice)
      if (next !== this.mentality[team]) this.setMentality(team, next)
    }
  }
  /** With only one or two minutes per half, teams accept earlier
   * opportunities to go forward. Movement and tackles keep their pace. */
  private get attackTempo() {
    return this.minutes < 6 ? (6 - this.minutes) / 4 : 0
  }
  private contextHelpers(): ContextHelpers {
    this._helpers.exempt = this.exempt
    this._helpers.attackTempo = this.attackTempo
    return this._helpers
  }
  substitute(slot: number, number: number) {
    // Asked for during a foul, it waits in the list and is made when play restarts.
    if (!this.live && !this.dead && !this.incident && this.phase !== 'interval') return
    if (this.players[slot]?.sentOff || !this.players[slot]?.role || this.players[slot].team !== 0)
      return
    if (!this.bench.some((r) => r.number === number) || [...this.changes.values()].includes(number))
      return
    this.changes.set(slot, number)
    if (this.phase !== 'play') this.applyChanges()
  }
  private applyChanges() {
    this.lost += 0.4 * this.changes.size
    for (const [slot, number] of this.changes) {
      if (this.players[slot].sentOff) continue
      const index = this.bench.findIndex((r) => r.number === number)
      const sub = this.bench.splice(index, 1)[0]
      Object.assign(this.players[slot], sub, { energy: 1, yellows: 0, kickFoot: dominantFoot(sub.number) })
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
    this.lost = this.addedMinutes = 0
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
  private begin(kind: Restart, team: number, x: number, z: number, reason = '', named = -1, whistled = false) {
    this.manualAim = null
    this.duel = null
    this.dead = null
    // The half waits for a penalty that has been given.
    if (kind !== 'Penalty' && this.elapsed >= this.halfEnd && this.checkTime()) return
    this.applyChanges()
    this.incident = null
    this.manualKeeper = this.noHands = this.setTaker = -1
    this.direct = null
    this.whenUp = null
    this.handsFor = 0
    this.restartCtx = null
    this.offers.fill(-1)
    if (kind === 'Offside' || kind === 'Free kick') {
      x = cap(x, 1, 104)
      z = cap(z, -33.5, 33.5)
    }
    for (const p of this.players) {
      if (p.sentOff) continue
      this.still(p)
      p.diveDue = 9
      p.diveFull = 0
      p.mood = ''
      p.lunge = 0
      p.headAt = p.claimAt = p.blockAt = -9
      p.claim = ''
      if (this.scenes && this.isDown(p) && kind !== 'Kick-off' && kind !== 'Penalty') {
        // He gets up in his own time. Setting the scene does not stand him on his feet.
        p.bank = p.stun = p.tackle = p.slide = p.fall = 0
        p.holding = false
        continue
      }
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
      p.strikePlan = undefined
      p.header = -5
    }
    this.claimer = -1
    this.passSpot = null
    this.cornerRuns.length = 0
    this.cornerUntil = -1
    this.endAttempt()
    this.marks.fill(-1)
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
    const taker = named >= 0 && !this.players[named].sentOff ? named : this.takerFor(kind, team, spot)
    this.possession = team
    this.owner = this.lastTouch = taker
    this.held = 0
    const facing =
      kind === 'Throw-in'
        ? v(0, -Math.sign(z))
        : kind === 'Corner'
          ? unit(-d * 0.38, -Math.sign(z))
          : v(d, 0)
    if (kind === 'Kick-off') {
      const outlet = this.players[this.kickoffTarget(this.holder)]
      if (outlet) {
        // When the usual pair is a player short, bring a replacement
        // into the circle before the taker lines up for the return.
        if (gap(outlet.pos, spot) > 9) this.place(outlet, x - 4.5 * d, 3.2 * d)
        facing.subVectors(outlet.pos, spot).setY(0).normalize()
      }
    }
    const runUp = kind === 'Goal kick' ? 1.88 : kind === 'Free kick' ? 1.58 : kind === 'Corner' ? 1.25 : kind === 'Penalty' ? 1.5 : 0.56
    this.place(this.holder, x - runUp * facing.x, z - runUp * facing.z)
    // Set up on the field side of the flag, leaving a clear path to the ball.
    if (kind === 'Corner') this.holder.pos.x -= d * 1.05
    // At your own penalty he waits a step to the side as well, so that the ball and the way to the goal are free to see.
    if (kind === 'Penalty' && !team && !this.auto) this.holder.pos.z += (dominantFoot(this.holder.number) ? -d : d) * 0.95
    this.holder.face.copy(facing)
    if (kind === 'Throw-in') {
      this.holder.pos.z = Math.sign(z) * 34.02
      throwCenter(spot, this.holder.pos, facing, playerHeight(this.holder.number) / 1.821, -0.3)
      const outlet = this.players[this.nearest(team, spot, taker)]
      // With living restarts he comes short by himself.
      if (!this.scenes && gap(outlet.pos, spot) > 11)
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
      const routine = this.dice && (team === 1 || this.auto)
      const routes: number[][] = routine ? cornerRoutes(this.dice) : [
        [10.2, 6.4, 6.1, 4.3], [12.6, -1.4, 10.1, .5], [9.3, -8.4, 7.1, -5.8],
        [18, 4.5, 16.4, 2.9], [7.3, 24.8, 4.9, 26.4],
      ]
      // The best heads go where the ball is meant to go.
      if (routine) attack.splice(0, 3, ...attack.slice(0, 3).sort((a, b) => (b.skill?.heading ?? 1) - (a.skill?.heading ?? 1)))
      routes.forEach(([depth, width, toDepth, toWidth, wait], i) => {
        if (attack[i] && defence[i]) this.marks[defence[i].i] = attack[i].i
        for (const marking of [false, true]) {
          const p = (marking ? defence : attack)[i]
          if (!p) continue
          const offset = marking ? 1.65 : 0
          const lane = marking ? (i === 4 ? -4.1 : -.8) : 0
          this.place(p, x - d * (depth - offset), side * (width + lane))
          p.face.copy(spot).sub(p.pos).setY(0).normalize()
          this.cornerRuns.push({
            p, target: v(x - d * (toDepth - offset), side * (toWidth + lane)),
            delay: (wait ?? .13 + (i % 3) * .19) + (marking ? .22 : 0),
          })
        }
      })
      const keeper = this.players[(1 - team) * 11]
      if (!this.scenes || !this.isDown(keeper)) this.place(keeper, x - d * 1.25, side * 1.3)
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
    // At a dead ball everyone watches the ball, whichever way they are playing.
    for (const p of this.players) {
      if (p === this.holder || p.sentOff || gap(p.pos, spot) < 0.6) continue
      p.face.set(spot.x - p.pos.x, 0, spot.z - p.pos.z).normalize()
    }
    if (kind === 'Goal kick' && team === 0 && !this.auto) this.manualKeeper = taker
    this.control = team === 0 && (this.holder.role || this.manualKeeper === taker) ? taker : this.nearest(0, spot)
    if (kind === 'Penalty' && team === 1 && !this.auto && !this.players[0].sentOff) {
      this.duel = new PenaltyDuel(-d, this.difficulty, this.variation * 31.7 + this.time * 7.3 + this.elapsed + x)
      this.duel.stance(spot, this.holder.pos)
      this.control = 0
    }
    this.switchTime = 0
    _refTarget.set(cap(x - d * 9, 5, 100), 0, z > 0 ? z - 7 : z + 7)
    // Near enough, he walks the last of it himself.
    if (!this.scenes || gap(this.referee.pos, _refTarget) > 12 || gap(this.referee.pos, spot) < 4) {
      this.referee.pos.copy(_refTarget)
      this.referee.vel.setScalar(0)
    }
    this.referee.face.copy(spot).sub(this.referee.pos).setY(0).normalize()
    this.restartWait = restartWait(kind, team, this.hasWall, this.dice)
    this.coach()
    if (whistled) return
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
      this.duel ||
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
    // The centre spot is fixed. Using the taker's body changed sides
    // between choosing the nearest winger and stepping behind the ball.
    return this.nearest(p.team, this.ball.p, p.i)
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
      cpu ? this.dice : undefined,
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
  /** Would this man be flagged if the ball were played to him now? The ring under him asks the same question. */
  wouldBeOffside(i: number) {
    const p = this.players[i]
    return Boolean(p) && !this.exempt && this.isOffside(p, this.ball.p)
  }
  /** Notes who is offside at the moment this man plays the ball, and by how much. */
  private judgeOffside(p: Footballer, origin = this.ball.p) {
    this.offside.clear()
    const d = this.dir(p.team)
    let last = -Infinity
    let second = -Infinity
    for (const q of this.players) {
      if (q.sentOff || q.team === p.team) continue
      const x = q.pos.x * d
      if (x > last) {
        second = last
        last = x
      } else if (x > second) second = x
    }
    this.offsideLine = Math.max(second, origin.x * d, 52.5 * d) * d
    for (const r of this.players) {
      if (r.sentOff || r.team !== p.team || r === p) continue
      this.offsideBy[r.i] = (r.pos.x - this.offsideLine) * d
      if (this.isOffside(r, origin)) this.offside.add(r.i)
    }
  }
  /**
   * Somebody plays a ball that nobody holds. A team-mate's touch, or an opponent's on purpose, starts a
   * new phase and offside is judged afresh. A ball that only comes off an opponent leaves the flags be.
   */
  private played(p: Footballer, deliberate = true) {
    if (deliberate) this.endAttempt()
    if (p.team === this.kickerTeam || deliberate) this.judgeOffside(p)
    this.lastTouch = p.i
    this.touchedBy(p.i)
  }
  /** Metadata lasts through a rebound, never through a new possession.
   * lastShot stays intact for the dead-ball camera and the match review. */
  private endAttempt() {
    this.redirected = null
    this.shotSpeedMps = this.shotCurve = this.screenedFor = 0
    this.shotType = 'normal'
    this.shotWasStar = false
    this.shotFromSet = null
  }
  /** Lifts the bans that end with somebody else's touch. */
  private touchedBy(i: number) {
    if (i !== this.noHands) this.noHands = -1
    if (i !== this.setTaker) {
      this.setTaker = -1
      this.direct = null
    }
  }
  private giveOffside(p: Footballer) {
    this.stats[p.team].offsides++
    const by = Math.max(0.05, this.offsideBy[p.i])
    this.offsideCall = { i: p.i, name: p.name, line: this.offsideLine, x: p.pos.x, z: p.pos.z, by, at: this.time }
    const passer = this.prevPasser >= 0 && this.players[this.prevPasser].team === p.team ? this.prevPasser : -1
    this.stop('Offside', 1 - p.team, p.pos.x, p.pos.z, 'offside', p.i, passer, `${p.name}, ${by < 0.3 ? 'by a boot' : `${by.toFixed(1)} m`}`)
  }
  /** A player on the sight line hides the boot and first part of the
   * flight. Measure this at the kick, before the defenders break away.
   * A second player on the same line does not double the delay. */
  private sightDelay(shooter: Footballer, from: V) {
    const keeper = this.players[(1 - shooter.team) * 11]
    const dx = keeper.pos.x - from.x, dz = keeper.pos.z - from.z
    const distance = Math.hypot(dx, dz)
    if (distance < 12) return 0
    let screen = 0
    for (const q of this.players) {
      if (q === shooter || !q.role || q.sentOff || q.fall || q.slide) continue
      const x = q.pos.x - from.x, z = q.pos.z - from.z
      const ahead = (x * dx + z * dz) / distance
      if (ahead < 0.5 || ahead > distance - 1.2) continue
      const lateral = Math.abs(x * dz - z * dx) / distance
      screen = Math.max(screen, smooth((0.67 - lateral) / 0.52))
    }
    return screen * 0.14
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
    // A header from the penalty spot is much easier to read than a
    // strike from the same spot. At point-blank range that gap narrows.
    const typeBonus =
      shotType === 'header'
        ? -0.65 - 0.95 * smooth((dist - 6) / 5)
        : shotType === 'volley'
          ? -0.2
          : shotType === 'chip'
            ? -0.1
            : 0
    const logit =
      -0.93 +
      1.94 * goalAngle -
      0.12 * dist -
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
    if (!this.live || this.keeperAI || this.duel) return
    if (this.holder?.holding && !this.holder.role && this.holder.recovery >= 0 && this.holder.recovery < 0.85) {
      this.whenUp = { action, input: { ...input }, style: shotStyle, power: passPower }
      return
    }
    // Ordered during your own backswing: it belongs to whoever receives the ball.
    const queued = this.pending && this.possession === 0 && !this.shot && !this.pending.fromSet
    if (this.pending && !queued && this.possession === 0) return
    // All other players start behind the spot. A targeted pass would
    // send the penalty backwards, so only offer a strike here.
    if (this.phase === 'restart' && this.restart === 'Penalty' && action !== 'shot') return
    const header = this.headIn
    const canBuffer = this.receiving || this.looseApproach || header >= 0 || queued || (action === 'shot' && this.coming)
    const until = this.time + Math.max(bufferSeconds, header + 0.3)
    if (canBuffer && action !== 'shot') {
      this.charge = -1
      this.firstTouch = {
        action,
        dir: this.aimDirection(input),
        aimed: Math.hypot(input.x, input.z) > 0.15,
        power: passPower,
        until,
        giveAndGo: Boolean(input.giveAndGo),
      }
      return
    }
    if (!canBuffer && this.holder?.team !== 0) {
      if (action === 'pass' || action === 'through') this.switchPlayer()
      else if (this.phase === 'play') {
        const reach = gap(this.active.pos, this.ball.p)
        // Pressed too early to touch it: run at the ball and tackle on arrival, or give it up unharmed.
        if (action !== 'lob' && (!this.holder || reach > 2.05)) {
          this.tackleOrderAt = this.time
          this.tackleOrder = this.time + cap(0.5 + (reach - 2) * 0.12, 0.5, 0.9)
        } else this.challenge(this.active, action === 'lob', this.tackleDirection(input, action === 'lob'))
      }
      return
    }
    if (action === 'shot' && this.phase === 'restart' && this.restart === 'Kick-off')
      action = 'pass'
    // From the keeper's hands the long button is a full punt.
    if (action === 'shot' && this.holder?.holding) {
      action = 'lob'
      passPower = 0.95
    }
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
  private get quickTap() {
    return this.charge >= 0 && this.time - this.charge < tapSeconds && this.phase === 'play'
  }
  private quickFinish(style: ShotStyle) {
    return this.quickTap && style === 'normal' && !this.aimed && this.ball.p.y <= 0.36
  }
  private releaseAim(style: ShotStyle) {
    const tap = this.quickTap && style !== 'chip'
    const range = Math.hypot(this.distance(0, this.active.pos.x), this.active.pos.z)
    const power = tap ? cap(0.46 + (range - 8) * 0.013, 0.46, 0.7) : this.power
    // A plain tap on the ground is a side-foot finish. Aim low across
    // the keeper rather than presenting the ball at catching height.
    // Leave explicit placement, volleys and shot modifiers untouched.
    const finish = this.quickFinish(style)
    const z = tap && !this.aimed ? this.openSide() * (finish ? 2.64 : 2.55) : this.aim
    const height = finish ? 0.59 + 0.4 * smooth((range - 10) / 12) : this.aimY
    return { tap, power, z, height }
  }
  /** A modifier pressed before Shoot stays latched until release. */
  shotGuide(modifier: ShotStyle) {
    const style = modifier === 'normal' ? this.pendingShotStyle : modifier
    const { tap, power, z, height } = this.releaseAim(style)
    const p = this.active, keeper = this.players[(1 - p.team) * 11]
    const range = Math.hypot(this.distance(p.team, p.pos.x), z - p.pos.z)
    const volley = this.ball.p.y > 0.36 && this.ball.p.y < 1.45
    const shape = shotProfile(style, power, range, this.distance(1 - p.team, keeper.pos.x),
      this.spin, p.pos.z, z, sweet(power), volley, height)
    const y = lineHeight(style, power, range, shape.height, height >= 0, volley)
    const spread = 0.12 + this.shotError(p, style, power, z) * range
    return { z, y, spread, style, tap, power }
  }
  release(shotStyle?: ShotStyle) {
    if (this.charge < 0) return
    const style = shotStyle ?? this.pendingShotStyle
    this.pendingShotStyle = 'normal'
    // A tap is a natural finish: enough weight for the range, away from the keeper.
    const { tap, power, z, height } = this.releaseAim(style)
    this.aim = z
    this.aimY = height
    if (this.receiving || this.looseApproach || this.headIn >= 0 || this.coming || (this.pending && this.possession === 0 && !this.shot))
      this.firstTouch = {
        action: 'shot',
        dir: this.active.face.clone(),
        power,
        until: this.time + Math.max(bufferSeconds, this.headIn + 0.3),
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
    return this.shotGuide(this.pendingShotStyle).spread
  }
  /** Standard angular error in radians. A balanced player with time on the ball has almost none. */
  private shotError(p: Footballer, style: ShotStyle, power: number, targetZ = this.aim) {
    const gx = this.dir(p.team) > 0 ? 105 : 0
    const dx = gx - p.pos.x
    const dz = targetZ - p.pos.z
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
    // The quick, unplaced finish trades precision for the short backswing.
    // Both the reticle and the strike use this same angular uncertainty.
    if (this.quickFinish(style)) {
      const across = smooth((0.97 - square) / 0.27)
      error += 0.018 + 0.019 * smooth(speed / 5.5) + 0.016 * across * rushed
    }
    error += 0.03 * cap(this.touchSettle / 0.3, 0, 1) + (weak ? 0.017 * rushed : 0) + 0.014 * smooth((0.4 - p.energy) / 0.3)
    return (error * (style === 'finesse' ? 0.78 : style === 'driven' ? 1.15 : 1)) / this.traits(p).technique
  }
  /**
   * No two strikes are the same. Every shot varies a little with its distance, and one struck at
   * the very edge of the goal, inside or out, may find the frame. A Star Strike stays true.
   */
  private fine(p: Footballer, aim: V, height: number, distance: number) {
    if (this.star) return height
    const vary = 0.17 * cap(distance / 18, 0.3, 1.5)
    const roll = (salt: number) => wobble(this.time * 1.31 + salt, p.i + this.elapsed)
    aim.z += vary * roll(1.7)
    height = Math.max(0.12, height + vary * 0.7 * roll(4.9))
    // The reticle already accounts for the player's balance and
    // technique. Let an aimed finish graze or miss the actual frame
    // without drawing it back onto the upright a second time.
    if (p.team === 0 && !this.auto && (this.aimed || this.placed)) return height
    const wide = Math.abs(Math.abs(aim.z) - POST_Z)
    const high = Math.abs(height - CROSSBAR_Y)
    const chance = (roll(8.3) + 1) / 2
    if (this.variation) {
      // Only what was going to be close anyway finds the frame, and not often.
      const post = smooth((0.34 - wide) / 0.34), bar = smooth((0.3 - high) / 0.3)
      if (height < CROSSBAR_Y && chance < 0.3 * post) aim.z = Math.sign(aim.z) * (POST_Z + 0.13 * roll(6.1))
      else if (Math.abs(aim.z) < POST_Z && chance < 0.3 * bar) return CROSSBAR_Y + 0.12 * roll(6.1)
      return height
    }
    if (wide < 0.75 && height < CROSSBAR_Y && chance < 0.42) aim.z = Math.sign(aim.z) * (POST_Z + 0.13 * roll(6.1))
    else if (high < 0.6 && Math.abs(aim.z) < POST_Z && chance < 0.42) return CROSSBAR_Y + 0.12 * roll(6.1)
    return height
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
    within = 0,
  ) {
    const p = this.holder
    if (!p || this.pending) return
    const xg = this.stats[p.team].xg
    const d = this.dir(p.team),
      spot = this.ball.p.clone()
    const set = this.phase === 'restart' ? this.restart : null
    const throwIn = set === 'Throw-in'
    const manual = set && set !== 'Kick-off' && !cpu && p.team === 0 && !this.auto &&
      !this.keeperAI ? this.manualAim : null
    // Rolled out along the floor to a nearby teammate.
    const bowl = p.holding && action === 'through'
    if (bowl) action = 'pass'
    const distribute = p.holding && action === 'pass'
    const punt = p.holding && action === 'lob'
    if (set === 'Kick-off' && action === 'shot') action = 'pass'
    let curveWay: number | undefined
    let velocity: V,
      curve = 0,
      topSpin = 0,
      knuckle = 0
    this.shot = action === 'shot'
    this.star = this.shot && !cpu && sweet(power)
    this.target = -1
    this.offside.clear()
    this.passSpot = null
    // From open play the ball keeps rolling or falling on its own line through the backswing, and he
    // steps to where it will be. The kick is worked out from there.
    const open = !set && !p.holding
    this.toFeet = !cpu && !p.team && !this.auto && action === 'pass' && !freePass && (open || set === 'Kick-off')
    const rough = _rough.copy(dir)
    if (open && this.shot) rough.set((d > 0 ? 105 : 0) - this.ball.p.x, 0, this.aim - this.ball.p.z)
    else if (open && forcedTarget >= 0) rough.subVectors(this.players[forcedTarget].pos, this.ball.p)
    if (rough.setY(0).lengthSq() < 0.01) rough.copy(p.face)
    rough.normalize()
    const quick = firstTimeSpeed > 0 || this.tapped
    const composed = !quick && (set || this.held > 0.25)
    let windup = punt ? 0.54
      : throwIn ? 0.28
        : distribute ? (bowl ? rollWind : throwWind)
          : this.shot ? (quick || !composed ? 0.145 : 0.17 + 0.055 * smooth((power - 0.3) / 0.5))
            : action === 'lob' && !quick ? 0.16 + (composed ? 0.04 * smooth((power - 0.68) / 0.3) : 0)
              : 0.112 + (composed ? 0.04 * smooth((power - 0.68) / 0.3) : 0)
    let roll: { v: V; drag: number; miss: V } | undefined
    if (open && within) {
      windup = within
      spot.copy(this.ahead(within))
    } else if (open) {
      // Turning round on it takes him longer than swinging at it.
      const bx = this.ball.p.x - p.pos.x, bz = this.ball.p.z - p.pos.z
      const face = Math.acos(cap(p.face.x * rough.x + p.face.z * rough.z, -1, 1))
      const sweep = Math.acos(cap((bx * rough.x + bz * rough.z) / Math.max(0.05, Math.hypot(bx, bz)), -1, 1))
      windup = Math.max(windup, Math.min(p.team || this.auto ? 0.34 : 0.3, Math.max(face, sweep) / 11 + 0.05))
      // The match releases on the nearest tick. Fit the roll and swing to
      // that tick up front so the last slice of the kick is not twice as
      // long (or half as long) as the other slices at a steady frame rate.
      windup = Math.round(windup / this.tickSpan) * this.tickSpan
      roll = { v: this.ball.v.clone(), drag: this.ball.p.y < 0.3 ? this.touchDrag : 0, miss: new V() }
      if (sweep > 2 && Math.hypot(bx, bz) < 1) {
        // Right round: he drags it back with him first.
        roll.v.multiplyScalar(0.2).addScaledVector(rough, 1.6).setY(0)
        this.touchAt = this.time
      }
      if (!cpu && p.team === 0 && !this.auto && this.held > .2 && firstTimeSpeed === 0 && this.touchTime > 0)
        prepareRunUp(p.pos, p.vel, this.ball.p, rough, roll.v, roll.drag, windup)
      this.rolled(roll, this.ball.p, windup, spot)
      collectRoll(p.pos, p.vel, windup, rough, spot, roll.miss)
    }
    const isVolley = this.shot && open && spot.y > 0.36 && spot.y < 1.45
    // Still in the air off his chest, it is struck where it is. It does not drop to the grass first.
    const strikeHeight = open ? spot.y : R
    p.strikeHeight = strikeHeight
    let shotType: ShotType = isVolley ? 'volley' : shotStyle
    const plant = open ? spot.clone().setY(0).addScaledVector(rough, -0.56) : p.pos
    // Aim from the boot at impact, independent of the previous dribble direction.
    const alignBoot = (destination: V) => {
      if (open) plant.copy(destination).sub(spot).setY(0).normalize().multiplyScalar(-0.56).add(spot).setY(0)
      // Out of his hands it is met at the height of his knee, not off the grass.
      else if (punt) spot.copy(destination).sub(p.pos).setY(0).normalize().multiplyScalar(0.62).add(p.pos).setY(puntHeight)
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
        if (receiver && !(set === 'Corner' && action === 'lob')) {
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
        if (set === 'Corner' && action === 'lob') {
          // Whoever is running where the cross will drop goes to meet it, and you go with him.
          const ball = { p: spot.clone(), v: velocity.clone(), q: new Quaternion() }
          const spin = { side: curve, top: topSpin, rate: 1, roll: restartRoll(velocity) }
          for (let i = 0; i < 400 && (ball.p.y > 0.45 || ball.v.y > 0); i++) stepBallPhysics(ball, spin, 1 / 90, false, this.surface)
          this.passSpot = ball.p.setY(0)
          this.target = this.cornerRunner(p, this.passSpot)
        }
      }
    } else if (this.shot) {
      const aim = v(d > 0 ? 105 : 0, this.aim)
      alignBoot(aim)
      const keeper = this.players[(1 - p.team) * 11]
      const profile = shotProfile(shotStyle, power, gap(aim, p.pos), this.distance(1 - p.team, keeper.pos.x),
        this.spin, p.pos.z, this.aim, this.star, isVolley, this.aimY)
      const speed = profile.speed, placed = this.aimY >= 0
      let height = profile.height
      curve = profile.curve
      knuckle = profile.knuckle
      topSpin = profile.topSpin
      if (!cpu && !this.auto && !set) {
        const error = this.shotError(p, shotStyle, power) * gap(aim, p.pos)
        aim.z += error * (wobble(this.time, p.i) + wobble(p.pos.x, this.time) * 0.6)
        // Rushed shots are leaned back on more often than they are topped.
        height = Math.max(0.12, height + error * 0.42 * (wobble(this.time + 3.1, p.pos.z) + 0.3))
      }
      if (!this.duel) height = this.fine(p, aim, height, gap(aim, p.pos))
      const speedScale = Math.pow(cap((speed * 0.87) / 22, 0.2, 1.35), 0.62)
      const travelTime = () => dragFlightTime(Math.max(2.2, gap(aim, spot)), speed)
      if (curve && !set) {
        const initDir = aim.clone().sub(plant).setY(0)
        const perp = lateralPerp(initDir.x, initDir.z)
        const offset = (curve * speedScale * travelTime() * 0.49 * gap(aim, plant)) / speed
        alignBoot(aim.clone().addScaledVector(perp, -offset))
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
      if (open) {
        // A tapped finish skims the grass at the line. Don't turn a short
        // press into a waist-high catch just because the pass had backspin.
        const finish = lineHeight(shotStyle, power, shotDist, height, placed, isVolley)
        curveWay = flightLaunch(velocity, aim.x - spot.x, finish - strikeHeight, aim.z - spot.z,
          speed, curve, topSpin, shotStyle === 'chip' ? 13.2 : 12.2)
        // Put the planted foot beside the launch tangent on a bent strike.
        if (curveWay && curve) alignBoot(spot.clone().add(velocity))
      }
      p.kickStyle = isVolley
        ? 4
        : shotStyle === 'finesse' || (shotStyle === 'normal' && Math.abs(curve) > 2.5)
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
      const kickoff = set === 'Kick-off' && action === 'pass' ? (cpu && forcedTarget >= 0 ? forcedTarget : this.kickoffTarget(p)) : -1
      this.target =
        kickoff >= 0
          ? kickoff
          : forcedTarget >= 0
            ? forcedTarget
            : this.receiver(p, dir, action, cpu, power)
      const r = this.players[this.target]
      if (!r) return
      const dist = gap(spot, r.pos)
      const assisted = open && !cpu && !this.auto && !p.team && !freePass
      let to: V
      if (action === 'through') {
        const planned = planThroughBall(
          p,
          r,
          dir,
          d,
          this.players,
          this.players[(1 - p.team) * 11],
          assisted ? power : undefined,
        )
        to = planned.targetSpot
        curve = planned.curve
        topSpin = -0.32
      } else {
        // Lead a crossing run only as far as it takes to brake. Projecting a full
        // sprint away from the ball here used to turn a tap into a through ball.
        const leadTime = this.toFeet ? Math.min(0.32, dist / 26, 0.09 + r.vel.length() / 32)
          : assisted && fieldLob ? Math.min(0.48, 0.12 + dist / 64) : Math.min(0.76, dist / 26)
        to = r.pos.clone().addScaledVector(r.vel, leadTime)
        if (this.toFeet) {
          const line = r.pos.clone().sub(spot).setY(0).normalize()
          to.addScaledVector(line, -Math.max(0, r.vel.dot(line)) * leadTime)
        }
        to.z = cap(to.z, -32, 32)
        to.x = cap(to.x, 2, 103)
      }
      if (set === 'Corner' && fieldLob) {
        // Played to where the runner is going, not to where he waits.
        const run = this.cornerRuns.find((c) => c.p === r)
        if (run) to.copy(run.target)
      }
      let qualityLoss = 0
      if (manualDelivery) {
        // Preserve the requested bearing outside a small assistance cone. A balanced
        // player can guide a pass more accurately than one cutting across a sprint.
        const base = open ? spot : plant, ahead = open ? 0.56 : 0
        const line = to.clone().sub(base).setY(0)
        const range = Math.max(1, line.length() + ahead)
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
        // Below Pro a ground pass aimed roughly at a teammate is meant for that teammate. A wide aim still means space.
        // A player running across a lofted ball may already be outside the cone
        // by the time it lands. Judge the input against where he was at release.
        const atRunner = assisted && fieldLob
          ? 1 - smooth((Math.acos(cap(r.pos.clone().sub(base).setY(0).normalize().dot(bearing), -1, 1)) - 0.15) / 0.35)
          : 0
        const guide = fieldLob ? atRunner * (0.84 + 0.16 * this.ease)
          : set || action !== 'pass' ? 0 : this.ease * (1 - smooth((Math.abs(angle) - 0.5) / 0.26))
        const assist = freePass ? 0 : Math.min(
          Math.abs(angle) * MathUtils.lerp(0.85 - qualityLoss * 0.48, 1, guide),
          MathUtils.lerp((throwIn ? 0.48 : fieldLob ? 0.23 : 0.39) * (1 - qualityLoss * 0.65), 0.95, guide))
        const drift = (crossSpeed * 0.074 + away * pressure * 0.052) * (freePass ? 1 : 1 - 0.6 * guide * guide)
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
          const guidance = freePass ? 0 : Math.max(atRunner, aimed ? 0.86 * (1 - smooth(Math.abs(angle) / 0.6)) : 0.86)
          // Power still picks a nearer or farther target, and a chip can be
          // underhit. Once lined up, use the runner's stride to weight it.
          const weighted = range + (power - 0.65) * MathUtils.lerp(range * 0.64, Math.min(10.8, range * 0.77), atRunner)
          reach = cap(MathUtils.lerp(nominal, weighted, guidance) * (1 - qualityLoss * 0.14),
            3, nominal * 1.24 + atRunner * 5)
        }
        to.copy(base).addScaledVector(bearing, reach - ahead).setY(0)
        if (throwIn) to.z = cap(to.z, -33, 33)
        // A ball played into empty space is live for everyone. Don't switch
        // control to a distant teammate and pull them off their run.
        const catchment = fieldLob ? 2.5 + Math.min(4, reach * 0.12) + atRunner * Math.min(2.5, range * 0.1)
          : 3 + Math.min(5, reach * 0.23)
        if (set === 'Corner' && fieldLob) {
          // You take over whoever the cross is meant for, wherever along the runs it was aimed.
          this.target = this.cornerRunner(p, to)
        } else if (gap(to, r.pos) > catchment) this.target = -1
      }
      if (this.fullLength && cpu && !set && !p.holding) {
        fullLengthPassScatter(p, r, to, action, this.players, this.time, this.variation)
      } else if (this.dice && cpu && !set && !p.holding)
        passScatter(p, r, to, action, this.players, this.time, this.variation, [1.5, 1.1, 0.7][this.difficulty] / this.traits(p).technique)
      if (gap(spot, to) < 0.1) to.copy(r.pos)
      if (distribute) {
        const forward = to.clone().sub(p.pos).setY(0).normalize()
        // Over the top it leaves his right hand: beside him, ahead of him and well above his head.
        const size = sizeOf(p)
        releasePoint(spot, p.pos, forward, size, bowl)
        // Thrown to a man near by it leaves at once. A long one takes the whole arm and a step.
        if (!bowl) windup = gap(spot, to) > 15 ? throwWind : rollWind
      } else if (throwIn) {
        const forward = to.clone().sub(p.pos).setY(0).normalize()
        throwCenter(spot, p.pos, forward, playerHeight(p.number) / 1.821, 0)
      } else alignBoot(to)
      this.passSpot = to.clone()
      const length = Math.max(1, gap(spot, to))
      const loft = action === 'lob' || throwIn || (distribute && !bowl) || (!manualDelivery && !bowl && length > 30)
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
        : launchHorizontalSpeed(length, duration, !loft, feel[this.surface].roll)
      const travel = passed ? groundPassTime(length, hSpeed, this.surface) : duration
      this.pendingRoll = loft ? topSpin * 3 : hSpeed * (passed ? PASS_ROLL : 0.94)
      const line = to.clone().sub(spot).setY(0)
      const perp = lateralPerp(line.x, line.z)
      // At kick-off the receiver already steps in. Keep a short return
      // playable with a cushioned touch as well as a first-time strike.
      velocity = line.normalize().multiplyScalar(kickoff >= 0 ? hSpeed * (this.toFeet ? 1.04 : 1.14) : hSpeed)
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
      if (open && loft && length > 1.5) {
        // launchHorizontalSpeed includes an empirical +0.35 m/s for lofts.
        // Use the drag-only starting speed for the learned residual.
        curveWay = flightLaunch(velocity, to.x - spot.x, R - spot.y, to.z - spot.z,
          hSpeed - 0.35, curve, topSpin)
        if (curveWay && curve) alignBoot(spot.clone().add(velocity))
      }
      // A first-time pass after a high chest touch still needs the
      // raised hip and swinging boot of a volley.
      p.kickStyle = open && spot.y > 0.50 ? 4 : loft ? 2 : 0
      this.stats[p.team].passes++
    }
    const facing = velocity.clone().setY(0).normalize()
    const approach = set && !throwIn ? setApproach(p.pos, p.face, spot, facing,
      this.duel ? runUpSeconds : set === 'Goal kick' || set === 'Penalty' ? 0.45
        : set === 'Free kick' ? 0.39 : set === 'Corner' ? 0.34 : windup) : undefined
    if (!throwIn) {
      // Smoothly initiate turning toward the kick direction without a single-frame yaw snap.
      const curYaw = Math.atan2(p.face.x, p.face.z)
      const targetYaw = Math.atan2(facing.x, facing.z)
      const diff = Math.atan2(Math.sin(targetYaw - curYaw), Math.cos(targetYaw - curYaw))
      // Start the swing now; the plant carries the hips the rest of the way.
      const yaw = curYaw + cap(diff, -0.1, 0.1)
      p.face.set(Math.sin(yaw), 0, Math.cos(yaw))
    }
    const strikeYaw = throwIn || distribute ? undefined : set ? Math.atan2(facing.x, facing.z)
      : Math.atan2(spot.x - plant.x, spot.z - plant.z)
    const duration = approach?.duration ?? windup
    const finish = this.shot && !isVolley && (shotStyle === 'driven' || shotStyle === 'chip') ? shotStyle : undefined
    p.strikePlan = punt ? {
      punt: true, x: p.pos.x, z: p.pos.z, yaw: Math.atan2(spot.x - p.pos.x, spot.z - p.pos.z),
      reach: gap(spot, p.pos), width: 0, run: 0, duration,
      speed: velocity.length(), up: velocity.y / Math.max(0.01, velocity.length()),
    } : approach ? {
      finish,
      x: approach.plant.x, z: approach.plant.z, yaw: approach.yaw, reach: 0.56, width: 0, run: 0,
      duration, speed: velocity.length(), up: velocity.y / Math.max(0.01, velocity.length()),
    } : undefined
    const at = this.time + duration
    if (set === 'Free kick') this.wallJump = this.shot ? at : -1
    if (throwIn) p.throwing = at
    else if (distribute) {
      p.windup = duration
      p.distribute = at
      p.kick = -5
    } else p.kick = at
    this.pendingTopSpin = topSpin
    if (manual) this.pendingRoll = restartRoll(velocity)
    else if (this.shot) this.pendingRoll = velocity.y > 0.6 ? topSpin * 3 : velocity.length() * 0.45
    let stride: NonNullable<Match['pending']>['stride']
    if (strikeYaw !== undefined) {
      // Whichever foot the ball is nearer. The other one can then land beside it, not in its way.
      const across = (this.ball.p.x - p.pos.x) * Math.cos(strikeYaw) - (this.ball.p.z - p.pos.z) * Math.sin(strikeYaw)
      p.kickFoot = open && Math.abs(across) > 0.09 ? (across > 0 ? 0 : 1) : dominantFoot(p.number)
    }
    if (open && strikeYaw !== undefined) {
      const dx = this.ball.p.x - p.pos.x, dz = this.ball.p.z - p.pos.z
      const delta = Math.atan2(dx, dz) - strikeYaw
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta))
      // Near a full reversal the lateral projection is almost zero. Use the
      // side he goes round it, so it misses the supporting boot.
      if (Math.abs(angle) > Math.PI / 2) p.kickFoot = angle > 0 ? 0 : 1
      const enter = p.vel.clone().setY(0)
      p.strikePlan = arrangeKick(p.pos, enter, spot, strikeYaw, p.kickFoot, duration, velocity, p.kickStyle, plant, finish)
      const leave = plant.clone().sub(p.pos).multiplyScalar(0.34 / duration).addScaledVector(enter, 0.5).clampLength(0, Math.max(2.5, enter.length()))
      stride = { start: p.pos.clone(), plant: plant.clone(), enter, leave, duration, angle, radius: Math.hypot(dx, dz) }
      this.touchSettle = 0
    }
    this.pending = {
      action,
      at,
      velocity,
      spot,
      from: this.ball.p.clone(),
      curve,
      curveWay,
      throwIn,
      punt,
      exempt: this.exempt,
      wind: duration,
      giveAndGo: !this.shot && !set && !p.holding && giveAndGo,
      shotType: this.shot ? shotType : undefined,
      knuckle,
      fromSet: set,
      strikeYaw,
      approach,
      stride,
      roll,
      xg: this.stats[p.team].xg - xg,
    }
    this.charge = -1
    if (set) this.manualAim = null
    this.phase = 'play'
    this.timer = 0
    this.reason = ''
  }
  /** Takes a kick out of the books that was started and never happened. */
  private unkick() {
    const { xg, free } = this.pending!, s = this.stats[this.holder.team]
    // A queued first-time kick reserves the receiver before the touch.
    // If he never gets there, the incoming pass wasn't completed either.
    if (free?.counted) {
      s.completed--
      if (this.prevPasser >= 0) this.playerMetrics[this.prevPasser].passesCompleted--
    }
    if (this.shot) {
      s.shots--
      s.xg = Math.max(0, s.xg - xg)
    } else s.passes--
    this.pending = null
    this.shot = this.star = false
  }
  /** Turning on it to pass or shoot he can still be robbed, until his boot is nearly there. */
  private get swinging() {
    const k = this.pending
    return k !== null && !(k.stride && k.roll && k.at - this.time > 0.12)
  }
  /** Whether this opponent of `team` has a free ball that is here in so many seconds: at his boot, his body or in his hands. */
  private reaches(q: Footballer, team: number, at: V, seconds: number) {
    if (q.team === team || q.sentOff || q.slide || q.fall || q.stun > seconds || this.time - q.kick < 0.2 || this.barred(q) ||
      (q.i === this.lastTouch && this.flight + seconds < 0.26)) return false
    const x = at.x - q.pos.x - q.vel.x * seconds, z = at.z - q.pos.z - q.vel.z * seconds
    const far = Math.hypot(x, z)
    if (far > 1.3) return false
    if (!q.role && q.i !== this.noHands && this.distance(q.team, at.x) > 88.5 && Math.abs(at.z) < 20.16)
      return q.recovery < 0 && at.y < 1.96 && far < 0.66
    return at.y < chestHeight && far < touchAhead[this.partFor(at.y)] * sizeOf(q) + 0.12 && x * q.face.x + z * q.face.z > -0.4 * far
  }
  /** Before he gets his boot to a free ball it comes to an opponent, hits the frame or leaves the pitch. */
  private cutOff(p: Footballer, within: number) {
    const ball = _aheadBall
    ball.p.copy(this.ball.p)
    ball.v.copy(this.ball.v)
    Object.assign(_aheadSpin, this.ballSpin)
    for (let t = 0; t < within - 0.012; t += 1 / 60) {
      if (t) stepBallPhysics(ball, _aheadSpin, 1 / 60, false, this.surface)
      if (ball.p.x < 0.2 || ball.p.x > 104.8 || Math.abs(ball.p.z) > 34) return true
      for (const q of this.players) if (this.reaches(q, p.team, ball.p, t)) return true
    }
    return false
  }
  /** An opponent has come to the ball while the first-time kick was on its way. The leg swings at nothing, and it is as free as it was. */
  private beatenToIt(h: number) {
    const k = this.pending!, { free } = k
    if (!free || k.at - this.time < h / 2) return
    _strike.copy(this.ball.p).addScaledVector(this.ball.v, h)
    const { team } = this.holder
    let beaten = false
    for (const q of this.players) if (this.reaches(q, team, _strike, h)) beaten = true
    if (!beaten) return
    this.unkick()
    this.lastTouch = free.lastTouch
    this.possession = free.possession
    this.intendedPass = free.intended
    this.owner = this.target = -1
    this.passSpot = null
    this.offside.clear()
    this.flight = Math.max(this.flight, 0.26)
  }
  /** Where the free ball will be in so many seconds. The answer is shared, so copy what you keep. */
  private ahead(seconds: number) {
    const ball = _aheadBall
    ball.p.copy(this.ball.p)
    ball.v.copy(this.ball.v)
    Object.assign(_aheadSpin, this.ballSpin)
    for (let left = seconds; left > 1e-6; left -= 1 / 60) stepBallPhysics(ball, _aheadSpin, Math.min(left, 1 / 60), false, this.surface)
    return ball.p
  }
  /** A dribbled ball left alone for so long, from the place it was in. */
  private rolled(roll: { v: V; drag: number }, from: V, seconds: number, out: V) {
    const { v, drag } = roll
    const pace = Math.hypot(v.x, v.z)
    const t = drag > 0.01 ? Math.min(seconds, pace / drag) : seconds
    const way = pace > 0.01 ? (pace * t - 0.5 * drag * t * t) / pace : 0
    return out.set(from.x + v.x * way, Math.max(R, from.y + v.y * seconds - 4.905 * seconds * seconds), from.z + v.z * way)
  }
  private launch() {
    const k = this.pending!
    if (k.exempt) this.offside.clear()
    else this.judgeOffside(this.holder, k.spot)
    const gk = this.holder.team * 11
    const fromHands = this.owner === gk && (this.holder.holding || k.punt)
    this.ball.p.copy(k.spot)
    this.ball.v.copy(k.velocity)
    this.bend = k.curve
    this.ballSpin.side = k.curve
    this.ballSpin.way = k.curveWay
    this.ballSpin.top = this.pendingTopSpin
    this.ballSpin.rate = 1
    this.ballSpin.roll = this.pendingRoll
    this.ballSpin.knuckle = k.knuckle ?? 0
    this.pendingTopSpin = 0
    this.lastKickSpeed = k.velocity.length()
    this.strikeAt = k.at
    this.lastDelivery = k.throwIn ? 'line' : k.punt ? 'punt' : fromHands ? 'throw' : k.shotType ?? k.action
    this.lastStrikePower = cap((this.lastKickSpeed - 8) / 24, 0, 1)
    this.aimY = -1
    this.tickSounds.push(k.throwIn || this.holder.holding ? 'touch' : this.shot ? 'kick' : 'pass')
    this.intendedPass = !this.shot
    this.flight = 0
    this.lastTouch = this.owner
    this.endAttempt()
    if (this.shot) {
      this.shotOrigin.copy(k.spot)
      this.shotSpeedMps = this.lastKickSpeed
      this.shotType = k.shotType ?? 'normal'
      this.shotCurve = k.curve
      this.shotWasStar = this.star
      this.shotFromSet = k.fromSet ?? null
      if (!k.fromSet) this.screenedFor = this.sightDelay(this.holder, k.spot)
      this.lastShot = { by: this.owner, at: this.time, end: '', other: -1 }
      this.misread = this.variation ? this.bell() * [0.36, 0.26, 0.16][this.difficulty] : 0
      this.guess = 0
      if (this.variation && k.fromSet === 'Penalty' && !this.duel) {
        // Nobody reads a penalty every time. Most go early for a corner, and it is often the wrong one.
        const luck = this.roll()
        const way = Math.sign(k.velocity.z) || 1
        this.guess = luck < [0.4, 0.31, 0.25][this.difficulty] ? -way : luck > 0.92 ? 2 : 0
      }
    } else {
      this.prevPasser = this.owner
      this.lastPassTime = this.time
      if (k.giveAndGo && this.holder.role > 0) this.holder.passRun = 2.6
    }
    this.kickerTeam = this.holder.team
    this.cornerUntil = k.fromSet === 'Corner' ? this.time + 3.6 : -1
    if (k.fromSet === 'Corner') {
      const luck = Math.sin(this.time * 91.7 + this.variation * 13.1 + this.ball.p.z) * 4375.85
      this.cornerRead = cap(luck - Math.floor(luck) + (this.auto ? 0 : this.holder.team ? 0.15 * this.ease : 0.04 - 0.2 * this.ease), 0, 1)
    }
    this.holder.holding = false
    this.manualKeeper = -1
    // Out of his own hands, or passed back to him on purpose, he may only use his feet.
    const back = this.owner !== gk && !this.shot && (this.target === gk ||
      (this.passSpot !== null && gap(this.passSpot, this.players[gk].pos) < 5 && this.distance(1 - this.kickerTeam, this.passSpot.x) < 18))
    this.noHands = fromHands || back ? gk : -1
    if (fromHands) this.spared = { team: this.kickerTeam, until: this.time + 0.4 }
    this.setTaker = k.fromSet ? this.owner : -1
    this.direct = k.fromSet ?? null
    this.handsFor = 0
    this.owner = -1
    this.pending = null
    this.spin = 0
    this.duel?.strike(k.at, this.ball, this.ballSpin, this.players[0], this.surface)
    if (this.kickerTeam === 0 && this.target >= 0) {
      this.passStickX = this.lastInput.x
      this.passStickZ = this.lastInput.z
      this.stickFree = Math.hypot(this.passStickX, this.passStickZ) < 0.2
      this.control = this.target
      this.switchTime = 0.85
    }
  }
  private take(p: Footballer, hands = false, within = 0, order: Match['firstTouch'] = null) {
    this.headerRun = 0
    const ready = (this.receiving || this.looseApproach || this.coming) && p.i === this.control
    // Pressed early for a ball that their man got to first: now it means a tackle.
    const beaten = !this.auto && p.team === 1 && p.role > 0 && !hands && this.kickerTeam === 1 && (this.charge >= 0 || this.firstTouch?.action === 'shot')
    const pressed = this.charge >= 0 ? this.charge : this.time
    const counted = this.intendedPass && this.kickerTeam === p.team && p.i !== this.lastTouch
    const free = within ? { lastTouch: this.lastTouch, possession: this.possession, intended: this.intendedPass, counted } : undefined
    this.claimer = -1
    const action = order ?? (ready ? this.firstTouch : null)
    this.firstTouch = null
    if (this.offside.has(p.i)) {
      this.giveOffside(p)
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
    // A loose ball can come to the challenging player before his lunge
    // ends. Do not let the old tackle steer him through his next kick.
    p.lunge = 0
    this.touchedBy(p.i)
    this.manualKeeper = p.i === this.noHands || (!p.role && !p.team && !this.auto) ? p.i : -1
    this.handsFor = 0
    this.whenUp = null
    p.mood = ''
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
    // Until a first-time kick lands the ball flies on as it was.
    if (!within) {
      this.endAttempt()
      this.bend = 0
      clearSpin(this.ballSpin)
    }
    this.target = -1
    // Brief protection against instant tackle loops. A hard reception is
    // vulnerable sooner than a controlled turnover.
    this.blockedUntil = this.time + (hands ? 0.54 : incomingSpeed > 10 ? 0.11 : 0.23)
    this.control =
      p.team === 0 && (p.role || p.i === this.manualKeeper) ? p.i : this.nearest(0, p.pos)
    this.switchTime = 0.7
    if (beaten && gap(this.active.pos, this.ball.p) < 3) {
      this.tackleOrderAt = pressed
      this.tackleOrder = this.time + 0.6
    }

    const immediateKick = !hands && action && this.time <= action.until
    // Whoever else was getting ready for it can stop.
    for (const q of this.players) if (q.claimAt > this.time) q.claim = ''
    const part = this.partOf(p, incomingHeight)
    if (!hands) {
      p.claim = part
      p.claimAt = this.time + within
    }
    if (hands) this.caught.copy(this.ball.p).sub(p.pos)
    // A real first touch makes a sound. A queued volley is still in flight.
    if (!hands && !within && incomingSpeed > 3 && !this.tickSounds.includes('impact'))
      this.tickSounds.push('control')
    if (hands || immediateKick) {
      if (hands) this.ball.v.setScalar(0)
      // Not struck out of the air: one touch to set it, and he swings at once.
      else if (!within) this.ball.v.multiplyScalar(0.12).add(p.vel).setY(Math.min(0.5, this.ball.v.y * 0.1))
      this.touchDrag = 0
      this.touchSettle = 0
      this.touchKick.setScalar(0)
      p.trap = 0
      p.trapHeight = 0
      if (immediateKick)
        this.kick(
          action.action,
          action.dir,
          action.power,
          order !== null,
          -1,
          action.shotStyle ?? 'normal',
          Boolean(action.giveAndGo),
          action.aimed,
          Math.max(0.1, incomingSpeed),
          false,
          within,
        )
      if (this.pending) this.pending.free = free
      if (hands || this.pending) return
      // Nobody to play it to after all, so he brings it under control like any other ball.
      this.bend = 0
      clearSpin(this.ballSpin)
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
    // It goes where he means to go, but round the side of him that it came to and never through his body.
    const bx = this.ball.p.x - p.pos.x, bz = this.ball.p.z - p.pos.z
    const from = Math.atan2(bx, bz), wished = Math.atan2(_touchDir.x, _touchDir.z) - from
    const swing = Math.atan2(Math.sin(wished), Math.cos(wished)), most = part === 'foot' ? 1.9 : 0.5
    if (Math.abs(swing) > most && Math.hypot(bx, bz) > 0.1 && (part !== 'foot' || stickMag <= 0.22))
      _touchDir.set(Math.sin(from + Math.sign(swing) * most), 0, Math.cos(from + Math.sign(swing) * most))
    const sprinting = stickMag > 0.22 && this.lastInput.sprint
    const knock = stickMag > 0.22 ? (sprinting ? 0.42 + pace * 0.24 : 0.08 + pace * 0.08) : 0
    if (incomingSpeed > 1.8 || incomingHeight > 0.7 || stickMag > 0.22) {
      this.touchSettle = cap(0.11 + 0.1 * pace + aerial * 0.09 + (sprinting ? 0.04 : 0), 0.11, 0.3)
      // Off a boot it runs on the way it was going. Off a chest or a thigh it comes back in front of him.
      this.touchKick.copy(part === 'foot' ? incomingVel : _touchDir).setY(0)
      if (this.touchKick.lengthSq() > 0.01) this.touchKick.normalize().multiplyScalar(loose)
      this.touchKick.addScaledVector(_touchDir, knock)
    } else {
      this.touchSettle = 0
      this.touchKick.setScalar(0)
    }
    p.trap = this.touchSettle > 0 ? 1 : 0
    p.trapHeight = this.touchSettle > 0 ? incomingHeight : 0
    if (!p.role) this.ball.p.y = Math.min(this.ball.p.y, 0.26)
    if (part !== 'foot' && p.role) {
      // Off the thigh or the chest it goes up a little, drops in front of him, and the boot has it next.
      const lift = part === 'chest' ? 0.8 : 0.6
      this.ball.v.y = lift
      this.touchDrag = 0
      this.touchGap = 0.62
      this.touch(p, _touchDir, (lift + Math.sqrt(lift * lift + 19.62 * Math.max(0.05, incomingHeight - 0.2))) / 9.81, this.touchKick)
      return
    }
    // The ball leaves the boot once, into the stride, and rolls from there.
    this.ball.v.y = cap(this.ball.v.y * 0.15, -1.2, 0.5)
    this.touch(p, _touchDir, cap(0.24 + aerial * 0.24 + knock * 0.35, 0.24, 0.6), this.touchKick)
  }
  private partFor(y: number): 'foot' | 'thigh' | 'chest' {
    return y < footHeight ? 'foot' : y < thighHeight ? 'thigh' : 'chest'
  }
  /** The part he is holding out to it, as long as the ball is anywhere near the height for that. */
  private partOf(p: Footballer, y: number) {
    const { claim } = p
    if (claim && Math.abs(p.claimAt - this.time) < 0.2 && (claim === 'chest' ? y > 1 : claim === 'thigh' ? y > 0.5 && y < 1.25 : y < 0.65)) return claim
    return this.partFor(y)
  }
  /**
   * Sees where a free ball will come to him: which part of him plays it, when, and where it is then.
   * His body gets ready for that, and he steps so that it does.
   */
  private foresee(p: Footballer) {
    if (p.headAt > this.time) {
      // It is his with the head. The chest has nothing to do with it.
      p.claim = ''
      return
    }
    const ball = _aheadBall
    ball.p.copy(this.ball.p)
    ball.v.copy(this.ball.v)
    Object.assign(_aheadSpin, this.ballSpin)
    const size = sizeOf(p)
    const had = p.claimAt > this.time ? p.claim : '', sure = p.claimAt - this.time < 0.25 ? 0.2 : 0.06
    // Told to strike it, he takes it as it comes and does not look for his thigh or his chest.
    const strikes = this.yours(p) && (this.firstTouch !== null || this.charge >= 0)
    let near = Infinity, best = Infinity
    for (let t = 0; t < 0.62; t += 1 / 30) {
      if (t) stepBallPhysics(ball, _aheadSpin, 1 / 30, false, this.surface)
      const { y } = ball.p
      if (y > chestHeight) continue
      const go = Math.min(t, 0.4)
      const far = Math.hypot(ball.p.x - p.pos.x - p.vel.x * go, ball.p.z - p.pos.z - p.vel.z * go)
      // Along the ground it only gets further away from here on. In the air he may still get under it.
      if (far >= near && y < 0.3) break
      near = Math.min(near, far)
      if (far > 1.1) continue
      const part = this.partFor(y)
      const off = strikes ? 0 : part === 'foot' ? 2 * Math.max(0, y - bestHeight.foot) : 1.2 * Math.abs(y - bestHeight[part])
      // The best height for that part of him, for as short a step as possible, sooner rather than later, and in
      // front of him: he does not run back after a ball that has gone past, and he would rather go to it than back away.
      const step = far - touchAhead[part] * size
      const pace = Math.max(0, Math.abs(step) - 0.04) / (t + 0.05)
      const cost = (step > 0 || strikes ? 0.1 : 1.6) * pace + Math.max(0, pace - 3.5) + off + 0.25 * t + 0.8 * (far - near) - (part === had ? sure : 0)
      if (cost >= best) continue
      best = cost
      p.claim = part
      p.claimAt = this.time + t
      p.claimX = ball.p.x
      p.claimZ = ball.p.z
    }
    if (best === Infinity && p.claimAt > this.time) p.claim = ''
  }
  /**
   * True once the ball has reached the part of him that plays it. Until then it goes on as it was.
   * The whole step is looked at, because a hard pass goes a hand's length in one.
   */
  private meets(p: Footballer, h: number, reach: number) {
    this.blindSide = false
    const to = this.ball.p, from = _flyFrom
    const size = sizeOf(p)
    const x1 = to.x - p.pos.x, z1 = to.z - p.pos.z
    const x0 = from.x - p.pos.x + p.vel.x * h, z0 = from.z - p.pos.z + p.vel.z * h
    const dx = x1 - x0, dz = z1 - z0
    const len = dx * dx + dz * dz
    const least = len > 1e-7 ? cap(-(x0 * dx + z0 * dz) / len, 0, 1) : 1
    const near = Math.hypot(x0 + dx * least, z0 + dz * least)
    const y = MathUtils.lerp(from.y, to.y, least)
    const part = this.partOf(p, y)
    const zone = touchAhead[part] * size
    const facing = (u: number) => {
      const x = x0 + dx * u, z = z0 + dz * u
      return (x * p.face.x + z * p.face.z) / Math.max(0.05, Math.hypot(x, z))
    }
    let u = -1
    if (near <= zone) {
      const c = x0 * x0 + z0 * z0 - zone * zone
      const b = x0 * dx + z0 * dz
      u = c <= 0 || len < 1e-7 ? 0 : cap((-b - Math.sqrt(Math.max(0, b * b - len * c))) / len, 0, 1)
      // Behind him he cannot play it. It goes on until it is beside him, or it is against his legs.
      if (facing(u) < (part === 'foot' ? -0.1 : 0.3)) {
        const backRadius = .255 * size
        if (part !== 'foot' && near < backRadius && facing(u) < 0 && b < 0) {
          // A falling ball can clip the back of a player running
          // underneath it. He cannot cushion it on the far thigh.
          const back = x0 * x0 + z0 * z0 - backRadius * backRadius
          u = back <= 0 || len < 1e-7 ? 0 : cap((-b - Math.sqrt(Math.max(0, b*b - len*back))) / len, 0, 1)
          this.blindSide = true
        } else u = near < .2 && part === 'foot' ? least : -1
      }
    }
    this.stretched = false
    // A hard pass can still glance off an extended boot even when the
    // player cannot get around it to bring it under control.
    const glance = p.team !== this.kickerTeam && this.ball.v.lengthSq() > deflectionSpeed ** 2
    if (u < 0 && part === 'foot' && p.i !== this.target && !glance) {
      // A glancing interception is not a prepared reception. A player
      // recovering from a strike has less extension, and a ball crossing
      // behind the hips must actually pass close to the heel.
      const forward = facing(least)
      const recovery = cap((.33 - (this.time - p.kick)) / .12, 0, 1)
      const open = cap((forward + .26) / .57, 0, 1)
      const span = .34 + .41 * smooth(open) - .20 * recovery * open
      reach = Math.min(reach, span * size)
    }
    if (u < 0 && (least < 1 || len < 1e-7) && near <= (part === 'foot' ? reach : zone + 0.14) && facing(least) > (part === 'foot' ? -0.5 : 0.2)) {
      // As near as it will come. He gets a leg to it.
      u = least
      this.stretched = near > zone + 0.1
    }
    if (u < 0) return false
    to.lerpVectors(from, to, u)
    // The sweep used the moving player's position at the impact time.
    // Carry that point through the remainder of his step. Otherwise a
    // runner can cross the ball before we even compute the bounce normal.
    if (this.blindSide) to.addScaledVector(p.vel, h * (1 - u))
    return true
  }
  private stretched = false
  private blindSide = false
  /** Where a keeper's gloves met the ball, from where he stood. */
  private readonly caught = new V()
  /** Where in the last step the ball came this near to him: 0 at the start, 1 at the end, -1 when it did not. */
  private within(p: Footballer, radius: number, forward = 0) {
    const { x, z } = _flyFrom
    const dx = this.ball.p.x - x, dz = this.ball.p.z - z
    const a = dx * dx + dz * dz
    const ox = x - p.pos.x - p.face.x * forward, oz = z - p.pos.z - p.face.z * forward
    const c = ox * ox + oz * oz - radius * radius
    if (c <= 0) return 0
    const b = ox * dx + oz * dz
    const root = b * b - a * c
    if (a < 1e-8 || b >= 0 || root < 0) return -1
    const u = (-b - Math.sqrt(root)) / a
    return u <= 1 ? u : -1
  }
  /** Opponents near the line of a hard ball see it coming and put a leg or a hip in its way. */
  private braceFor(b: V, v: V, wait = 0) {
    const speed = Math.hypot(v.x, v.z)
    if (speed < 9 || b.y > 1.9 || (!wait && this.flight < 0.03)) return
    const ux = v.x / speed, uz = v.z / speed
    const wide = this.shot ? 0.55 : stretchAhead
    for (const q of this.players) {
      if (q.team === (wait ? this.holder.team : this.kickerTeam) || !q.role || q.sentOff || q.stun > 0.01 || q.slide || q.fall || q.wall) continue
      // Once it is nearly there he has made up his mind.
      const seen = q.blockAt > this.time
      if (seen && q.blockAt < this.time + 0.05) continue
      const x = q.pos.x - b.x, z = q.pos.z - b.z
      const far = x * ux + z * uz
      // Right in front of the kicker he has only the backswing to go by.
      if (far < 0 || far > (wait ? 1.6 : speed * 0.32)) continue
      // The ball as he sees it from his own run.
      const rx = v.x - q.vel.x, rz = v.z - q.vel.z, closing = Math.hypot(rx, rz)
      if (closing < 5) continue
      const along = (x * rx + z * rz) / closing
      const off = (x * rz - z * rx) / closing
      if (Math.abs(off) > wide || q.face.x * ux + q.face.z * uz > 0.17) continue
      // When it gets to him, not when it would be past him.
      const near = this.shot ? 0.41 : touchAhead.foot * sizeOf(q)
      let t = Math.max(0, along - Math.sqrt(Math.max(0, near * near - off * off))) / closing
      const y = b.y + v.y * t - 4.905 * t * t
      if (this.shot && y > 0.42 && y < 1.05) t = Math.max(0, along - Math.sqrt(Math.max(0, thighBlock * thighBlock - off * off))) / closing
      if (y > 1.5) continue
      q.blockAt = this.time + wait + t
      // The ball goes by on the other side of the line from where he stands.
      if (!seen || Math.abs(off) > 0.15) q.blockSide = -off * (uz * q.face.z + ux * q.face.x) > 0 ? -1 : 1
    }
  }
  /** Whether the computer means to strike the ball that is on its way as it comes, how hard and how well. */
  private snap = { kicked: -9, power: 0, aim: 0 }
  /** Ordered before it arrives, a pass or a shot is struck as it comes, without a touch first. */
  private firstTime() {
    let order = this.firstTouch
    let p = this.active
    const asked = order !== null && this.time <= order.until && !this.auto && !p.team && (this.receiving || this.looseApproach || this.coming)
    if (!asked) {
      // The computer's forwards hit one first time as well now and then, when it drops for them in the box.
      p = this.players[this.target]
      if (!p || (!p.team && !this.auto) || !this.dice || this.distance(p.team, p.pos.x) > 16.5 || Math.abs(p.pos.z) > 13) return false
      if (this.fullLength && gap(p.pos, this.ball.p) > 6.5) return false
      const profile = difficultyProfile(this.difficulty, p.team, this.auto)
      if (this.snap.kicked !== this.strikeAt) {
        const plan = this.fullLength
          ? firstTimeFinish(p, this.dir(p.team), this.players, profile, this.ball.p.y > 0.42,
            this.strikeAt, this.variation, this.traits(p).technique)
          : { power: this.roll() < 0.85 ? 0.45 + 0.3 * this.roll() : 0, aim: this.bell() }
        this.snap = { kicked: this.strikeAt, ...plan }
      }
      if (!this.snap.power) return false
      const keeper = this.players[(1 - p.team) * 11].pos.z
      this.aim = this.fullLength ? this.snap.aim
        : cap(-(Math.sign(keeper) || 1) * 2.3 + this.snap.aim * profile.shotScatter * 0.9, -5, 5)
      this.spin = 0
      this.aimY = -1
      order = { action: 'shot', dir: p.face, power: this.snap.power, until: this.time + 1 }
    }
    if (!order || !p.role || p.stun > 0.01 || p.slide || p.fall || p.header > -0.5 || this.time - p.kick < 0.2 ||
      this.barred(p) || this.offside.has(p.i) || (p.i === this.lastTouch && this.flight < 0.26)) return false
    const b = this.ball.p
    const way = _strike
    if (order.action === 'shot') way.set((this.dir(p.team) > 0 ? 105 : 0) - b.x, 0, this.aim - b.z).normalize()
    else way.copy(order.aimed ? order.dir : p.face).setY(0).normalize()
    // Too far round to swing at it as it comes: he brings it under control first.
    const turn = Math.acos(cap(p.face.x * way.x + p.face.z * way.z, -1, 1))
    if (turn > 1.9) return false
    let within = Math.max(order.action === 'shot' ? 0.145 : 0.112, turn / 13 + 0.03)
    let at = this.ahead(within)
    if (at.y > 0.36) {
      within = Math.max(within, 0.2)
      at = this.ahead(within)
    }
    if (at.y > 1.2) return false
    const x = at.x - way.x * 0.56 - p.pos.x - p.vel.x * within * 0.8
    const z = at.z - way.z * 0.56 - p.pos.z - p.vel.z * within * 0.8
    if (Math.hypot(x, z) > 3.4 * within + 0.06 || this.cutOff(p, within)) return false
    this.take(p, false, within, asked ? null : order)
    return true
  }
  /**
   * One contact of the boot. The ball is struck so that, rolling out under its own drag,
   * it sits a stride ahead of the runner when the next touch is due.
   */
  private touch(p: Footballer, dir: V, seconds: number, extra?: V, advanced = 0) {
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
    // An accelerating runner cannot cover the distance of a full
    // sprint in the first few steps. Let his acceleration limit the lead.
    const startLag = advanced ? (Math.hypot(p.wantX, p.wantZ) - speed) / (18 * Math.max(.25, 1 - speed / 10.6)) : 0
    const lag = Math.max(.2, startLag) + 0.07 * Math.max(0, -(p.vel.x * dir.x + p.vel.z * dir.z))
    const settle = 1 - (lag * (1 - Math.exp(-seconds / lag))) / seconds
    let runX = (p.vel.x + (p.wantX - p.vel.x) * settle) * seconds
    let runZ = (p.vel.z + (p.wantZ - p.vel.z) * settle) * seconds
    if (!extra && speed > 1.5 && p.i === this.control && !this.auto && !p.team) {
      // Lead the path of the hips on a bend. A pass projects onto the
      // direction of the stick, but a runner still has to turn his mass.
      const along = p.vel.x * dir.x + p.vel.z * dir.z
      const curve = turning(speed, p.turn, along / speed)
      const arc = cap(p.turn * seconds, -1.1, 1.1)
      const c = Math.cos(arc * 0.5), s = Math.sin(arc * 0.5)
      const scale = seconds * (1 - arc * arc / 24)
      runX += ((c * p.vel.x + s * p.vel.z) * scale - runX) * curve
      runZ += ((c * p.vel.z - s * p.vel.x) * scale - runZ) * curve
    }
    // In a live carry the runner has already stepped, but the ball is
    // still at the start of this tick. Forecast both over the same span.
    let x = p.pos.x - p.vel.x * advanced + runX + dir.x * this.touchGap + dir.z * side - b.p.x
    let z = p.pos.z - p.vel.z * advanced + runZ + dir.z * this.touchGap - dir.x * side - b.p.z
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
  /** The goalkeeper while the ball is in his hands or dropping on to his boot. Nobody may challenge him. */
  get safeKeeper(): Footballer | null {
    const p = this.holder
    return p && !p.role && (p.holding || this.pending?.punt) ? p : null
  }
  private challenge(p: Footballer, slide = false, dir = p.face) {
    if (p.sentOff || !p.role || p.stun || p.tackle || this.safeKeeper) return
    const other = this.holder
    if (slide) {
      p.tackle = 1.04
      p.slide = slideDuration
      p.connected = false
      p.slideAside = 0
      p.slideSpeed = 6.6 + Math.max(0, p.vel.dot(dir)) * 0.54
      p.face.copy(dir).normalize()
      p.vel.copy(p.face).multiplyScalar(p.slideSpeed)
      p.turn = p.ax = p.az = 0
      this.tickSounds.push('slide')
      return
    }
    p.tackle = 0.78
    const live = other && other.team !== p.team && this.time >= this.blockedUntil && !this.swinging
    const dist = gap(p.pos, this.ball.p)
    // A step toward the ball, even from beside it: the leg has to come across first. It arrives in time or
    // leaves the tackler beaten.
    p.lunge = live && dist < 2.15 ? lungeSeconds : 0.07
    p.lungeMore = 0.1
    p.lungeAge = 0
    p.wantX = dir.x
    p.wantZ = dir.z
  }
  /** Drives a committed standing tackle until the boot arrives or the moment has gone. */
  private lungeStep(p: Footballer, h: number) {
    const other = this.holder
    const live = other && other.team !== p.team && !this.swinging && !this.safeKeeper
    const before = p.lunge
    p.lungeAge += h
    p.lunge = Math.max(0, p.lunge - h)
    // Nearly there: the step goes on until the boot is on the ball, but not for long.
    if (!p.lunge && before && live && p.lungeMore > 0 && gap(p.pos, this.ball.p) < 1.5) {
      p.lunge = Math.min(h, p.lungeMore)
      p.lungeMore = Math.max(0, p.lungeMore - h)
    }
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
    // Beside the ball already he only swings his leg at it. He does not run past.
    const drive = live ? cap((gap(p.pos, this.ball.p) - 0.5) * 9, 0.5, 7) : 7
    p.vel.x += ((p.wantX / len) * drive - p.vel.x) * pull
    p.vel.z += ((p.wantZ / len) * drive - p.vel.z) * pull
    p.pos.addScaledVector(p.vel, h)
    p.cycle += h * (0.62 + 0.536 * Math.sqrt(p.vel.length()))
    turnToward(p, Math.atan2(p.wantX, p.wantZ), h, 12)
    const reach = bootReach + (p.team ? 0 : 0.08 * this.ease)
    if (live) {
      // The swing is timed for the moment the boot gets there, however long the step in takes.
      const due = cap((gap(p.pos, this.ball.p) - reach) / Math.max(2, p.vel.length()), 0, 0.21)
      p.tackle += cap(0.57 + due - p.tackle, -2 * h, h)
    }
    if (live && gap(p.pos, this.ball.p) < reach && this.time >= this.blockedUntil && p.lungeAge > 0.065) {
      p.lunge = 0
      this.dispute(p, _meetLine.set(p.wantX / len, 0, p.wantZ / len))
    } else if (!p.lunge) p.stun = Math.max(p.stun, p.team ? 0.24 : 0.24 - 0.12 * this.ease)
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
    const reach = 1.37 - 0.2 * other.shield + (p.team ? 0 : 0.22 * this.ease)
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
    // His weight stops against the ball for a moment, and then he drives on.
    p.vel.multiplyScalar(0.55)
    this.playerMetrics[p.i].tackles++
    this.impactAt = this.time
    this.impactPower = clean ? 0.35 : 0.25
    other.stun = Math.max(other.stun, clean ? 0.36 : 0.28)
    if (this.pending) {
      // Robbed on the turn: that kick never happened.
      this.unkick()
      other.kick = -5
    }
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
    this.target = this.owner = -1
    this.lastTouch = p.i
    this.touchedBy(p.i)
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
    const startReach = slideReach(age)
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
    // The leading leg reaches to the side the ball is on, as far as a leg can.
    const legWas = p.slideAside
    if (!p.connected) {
      const aside = (this.ball.p.x - p.pos.x) * p.face.z - (this.ball.p.z - p.pos.z) * p.face.x
      p.slideAside += cap(cap(aside, -0.3, 0.3) * smooth(age / 0.2) - p.slideAside, -2.6 * h, 2.6 * h)
    }
    p.slide = Math.max(0, p.slide - h)
    // Getting up costs time either way, and more when the ball was missed.
    if (p.slide === 0) p.stun = Math.max(p.stun, p.connected ? 0.14 : 0.34)
    const speed = p.slideSpeed * cap(1 - (age + h / 2) / (0.54 * feel[this.surface].slide), 0, 1)
    p.vel.copy(p.face).multiplyScalar(speed)
    p.pos.addScaledVector(p.vel, h)
    p.pos.x = cap(p.pos.x, 0, 105)
    p.pos.z = cap(p.pos.z, -34, 34)
    p.bank *= Math.exp(-h * 9)
    const safe = this.safeKeeper
    if (safe && safe.team !== p.team) {
      // He pulls out of it rather than go through a keeper who has the ball.
      if (gap(p.pos, safe.pos) < 1.7) p.slideSpeed *= Math.exp(-h * 16)
      return
    }
    if (p.connected || age > 0.47 || safe) return
    // Sweep the extended boot. Compare entry distances so a single step can
    // cross both the ball and the carrier without changing the decision.
    const endReach = slideReach(age + h)
    const travel =
      (p.pos.x + p.face.x * endReach - sx) * p.face.x + (p.pos.z + p.face.z * endReach - sz) * p.face.z
    // A ball is met by the sole, so it has to be right in front of it. To the side a boot has some width.
    // `back` is how far behind the sole there is still a leg to meet it.
    const contact = (at: V, radius: number, leg = 0, front = radius, back = 0) => {
      const dx = at.x - sx
      const dz = at.z - sz
      const along = dx * p.face.x + dz * p.face.z
      const off = dx * p.face.z - dz * p.face.x - leg
      const square = radius * radius - off * off
      if (square < 0) return Infinity
      const offset = Math.min(front, Math.sqrt(square))
      return along + offset >= -back && along - offset <= travel ? Math.max(0, along - offset) : Infinity
    }
    const b = this.ball
    const leg = (legWas + p.slideAside) / 2
    const ballX = b.p.x - p.pos.x, ballZ = b.p.z - p.pos.z
    const ahead = ballX * p.face.x + ballZ * p.face.z
    // The lifted toe of a sliding boot can reach a small hop. Above
    // that the ball clears the leg. A tackle in the air needs a jump.
    const height = Math.max(0, b.p.y - 0.146 * sizeOf(p))
    const toe = Math.sqrt(Math.max(0, .18 * .18 - height * height))
    const winnable = toe > .015 && this.holder?.team !== p.team
    // Nor is it won before the leg is out, unless it is so near that he slides right into it. Once it is there, the shin
    // stops a ball as well as the sole does.
    let first = winnable && (age + h > 0.16 || ahead < 0.4) ? contact(b.p, .12 + toe, leg, toe, startReach + .15) : Infinity
    // Going for a ball that is in front of him, he gets there before he gets to a man behind it.
    const due = winnable && ahead > -0.1 && Math.abs(ballX * p.face.z - ballZ * p.face.x - leg) < .12 + toe
    let victim: Footballer | undefined
    for (const q of this.players) {
      if (q.sentOff || q.team === p.team || q.fall || q.slide) continue
      const hit = contact(q.pos, 0.38)
      if (due && (q.pos.x - p.pos.x) * p.face.x + (q.pos.z - p.pos.z) * p.face.z > ahead) continue
      if (hit < first) {
        first = hit
        victim = q
      }
    }
    if (!Number.isFinite(first)) return
    p.connected = true
    // A sliding boot can win the ball or foul its carrier during the
    // wind-up. Undo only a kick that hasn't reached the ball yet.
    if (this.pending) this.unkick()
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
      this.lost += card ? 0.8 : 0.25
      this.lastImpactSpeed = speed
      this.impactAt = this.time
      this.impactPower = cap(speed / 11, 0.4, 1)
      this.incident = castFoul({
        players: this.players,
        referee: this.referee,
        offender: p.i,
        victim: victim.i,
        card,
        seed: this.time * 7.31 + p.i * 3.1 + this.variation * 17.9 + victim.i,
        late: smooth(this.clock / 5400),
        margin: Math.abs(this.stats[0].goals - this.stats[1].goals),
      })
      this.restart =
        this.distance(victim.team, victim.pos.x) <= 16.5 && Math.abs(victim.pos.z) <= 20.16
          ? 'Penalty'
          : 'Free kick'
      this.reason = rear ? 'Challenge from behind' : 'Late challenge'
      this.cancelInput()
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
      // He stumbles off to the side he is on, not through the man on the ground.
      const side = Math.sign((carrier.pos.x - p.pos.x) * p.face.z - (carrier.pos.z - p.pos.z) * p.face.x) || 1
      carrier.vel.multiplyScalar(0.45)
      carrier.vel.x += p.face.z * side * 2.4
      carrier.vel.z -= p.face.x * side * 2.4
    }
    this.spill(p)
    this.playerMetrics[p.i].tackles++
    this.impactAt = this.time
    this.impactPower = 0.5
    // It leaves along the sweep of the boot, away from the side it was hit on.
    const off = (b.p.x - p.pos.x) * p.face.z - (b.p.z - p.pos.z) * p.face.x - p.slideAside
    const away = cap(off / 0.3, -1, 1) * 0.55
    const pace = 3 + speed * 0.58
    b.v.set(p.face.x * Math.cos(away) + p.face.z * Math.sin(away), 0, p.face.z * Math.cos(away) - p.face.x * Math.sin(away)).multiplyScalar(pace).setY(0.6)
    this.tickSounds.push('touch')
  }

  private officiate(h: number) {
    const r = this.referee
    const spot = this.ball.p
    const target = _refTarget.copy(spot).setY(0)
    target.x = cap(target.x - this.dir(this.possession) * 8, 7, 98)
    target.z = target.z * 0.55 + 6 * Math.cos(target.x / 26)
    const wish = _refWish
      .copy(target)
      .sub(r.pos)
      .multiplyScalar(2.7)
      .clampLength(0, 6.9)
    r.vel.add(wish.sub(r.vel).clampLength(0, 21 * h))
    r.pos.addScaledVector(r.vel, h)
    r.face.copy(spot).sub(r.pos).setY(0).normalize()
    const rSpeed = r.vel.length()
    r.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(rSpeed), rSpeed * 0.6)
  }

  private stoppage(h: number) {
    const scene = this.incident!
    const victim = this.players[scene.victim]
    const offender = this.players[scene.offender]
    const cues = foulCues(scene.card)
    stepFoul(scene, this.players, this.referee, h)
    const crossed = (at: number) => scene.age >= at && scene.age - h < at
    if (crossed(cues.card) || crossed(cues.red)) this.tickSounds.push('card')
    if (offender.slide) {
      this.slideStep(offender, h)
      scene.parts[offender.i].home.copy(offender.pos)
    }
    this.settleBodies(h, offender.i, victim.i)
    this.line(h)
    advance(this.ball, h, 0.23)
    this.ball.v.multiplyScalar(Math.exp(-h * 1.25))
    victim.fall = fallOf(scene)
    if (scene.age < 2) {
      victim.pos.addScaledVector(victim.vel, h)
      victim.vel.multiplyScalar(Math.exp(-h * 6))
      scene.parts[victim.i].home.copy(victim.pos)
    }
    if (scene.age >= cues.end) this.endStoppage()
  }
  /** Whatever people were in the middle of when play stopped, they finish it instead of freezing in it. */
  private settleBodies(h: number, busy = -1, other = -1) {
    for (const p of this.players) {
      p.tackle = Math.max(0, p.tackle - h)
      p.stun = Math.max(0, p.stun - h)
      p.trap = Math.max(0, p.trap - h * 6)
      p.jockey *= Math.exp(-h * 8)
      p.shield *= Math.exp(-h * 8)
      p.bank *= Math.exp(-h * 8)
      p.lunge = 0
      if (p.pos.y > 0) p.pos.y = Math.max(0, p.pos.y - 3.4 * h)
      if (p.header > -1) {
        p.header += h
        if (p.header > 0.85) p.header = -5
      }
      if (p.i === busy || p.i === other) continue
      p.slide = Math.max(0, p.slide - h)
      if (p.fall > 0) p.fall = p.fall + h / 2.25 >= 1 ? 0 : p.fall + h / 2.25
      if (!p.role && this.isDown(p)) this.recoverKeeper(p, h, true)
    }
  }
  private isDown(p: Footballer) {
    return !p.role && (p.recovery >= 0 || Math.abs(p.dive) > 0.05)
  }
  /**
   * After a save he comes down, lies there for a moment and gets up through a knee. The dive stays what
   * it was until he starts to rise, so the picture never plays it backwards. True while he is busy.
   */
  private recoverKeeper(p: Footballer, h: number, drift = false) {
    if (p.dive && p.recovery < 0) {
      p.saveReach = p.dive
      p.saveHeight = p.height
      p.recovery = 0
      p.diveDue = 9
      p.diveFull = 0
    }
    if (p.recovery < 0) return false
    const reach = Math.abs(p.saveReach)
    const duration = riseSeconds(reach)
    p.recovery = Math.min(1, p.recovery + h / duration)
    const rise = riseAt(reach, p.recovery)
    const fallen = smooth((p.recovery * duration) / 0.36) * smooth(reach)
    p.height = MathUtils.lerp(MathUtils.lerp(p.saveHeight, 0.29, fallen), 1, rise)
    p.dive = p.saveReach * (1 - rise)
    if (drift) {
      p.vel.multiplyScalar(Math.exp(-h * 5.5))
      p.pos.addScaledVector(p.vel, h)
    }
    if (p.recovery >= 1) {
      p.recovery = -1
      p.dive = 0
    }
    return true
  }
  /** Shows everyone what he thinks of it, from `delay` on. Arms and shoulders only, so nobody slows down. */
  private feelIt(i: number, act: Performance, delay: number, seconds: number) {
    if (!this.scenes || i < 0) return
    const p = this.players[i]
    if (p.sentOff || i === this.owner || (i === this.control && !this.auto && delay < 0.2)) return
    p.mood = act
    p.moodAt = this.time + delay
    p.moodFor = seconds
  }
  private closest(team: number, to: V, within: number, except = -1) {
    const i = this.nearest(team, to, except)
    return i >= 0 && gap(this.players[i].pos, to) < within ? i : -1
  }
  private readonly of = (list: readonly Performance[]) => list[Math.floor(this.roll() * list.length) % list.length]
  /** A save that keeps the ball in play: the shooter cannot believe it, a defender is grateful. */
  private reactToSave(keeper: Footballer, shooter: number, held: boolean) {
    if (!this.scenes || shooter < 0 || this.players[shooter].team === keeper.team) return
    this.feelIt(shooter, this.of(held ? ['headsave', 'head', 'clap', 'no'] : ['head', 'no']), 0.25, held ? 1.7 : 0.8)
    if (held) this.feelIt(this.closest(keeper.team, keeper.pos, 18), this.of(['clap', 'pump']), 0.5, 1.3)
  }
  private reactToPost(shooter: number) {
    if (!this.scenes || shooter < 0) return
    const { team, pos } = this.players[shooter]
    this.feelIt(shooter, this.of(['doubled', 'headsave', 'head']), 0.22, 1.9)
    this.feelIt(this.closest(team, pos, 18, shooter), this.of(['head', 'innocent']), 0.45, 1.3)
  }
  private reactToBlock(blocker: Footballer) {
    const { by } = this.lastShot
    if (!this.scenes || by < 0 || this.players[by].team === blocker.team) return
    this.feelIt(by, this.roll() < 0.25 ? 'demand' : this.of(['innocent', 'no']), 0.3, 1)
  }

  // --- The ball is dead -------------------------------------------------------------------------
  private takerFor(kind: Restart, team: number, spot: V) {
    return kind === 'Goal kick'
      ? team * 11
      : (kind === 'Kick-off' || kind === 'Penalty') && !this.players[team * 11 + 9].sentOff
        ? team * 11 + 9
        : this.nearest(team, spot)
  }
  /**
   * Play stops for a restart. Everyone gets a moment for it: the ball runs on, people react, walk to
   * their places and look at each other. Bare simulations go straight to the restart.
   */
  private stop(kind: DeadKind, team: number, x: number, z: number, cause: DeadCause, by = this.lastTouch, other = -1, reason = '') {
    if (!this.scenes || this.elapsed >= this.halfEnd) {
      this.begin(kind, team, x, z, reason)
      return
    }
    const spot = _refTarget.set(x, 0, z)
    this.tossLeft = 0
    this.manualAim = null
    this.duel = null
    this.pending = null
    this.dead = castDead({
      players: this.players, referee: this.referee, kind, team, x, z, reason, taker: this.takerFor(kind, team, spot), cause, by, other,
      from: this.time, dir: this.dir(team), seed: this.time * 7.31 + this.variation * 17.9 + x,
      heat: smooth(this.clock / 5400) * (Math.abs(this.stats[0].goals - this.stats[1].goals) < 2 ? 1 : 0.4),
    })
    this.restart = kind
    this.reason = reason
    this.possession = team
    this.owner = this.target = -1
    this.shot = this.star = this.intendedPass = false
    this.passSpot = null
    this.bend = 0
    this.cornerUntil = -1
    this.offside.clear()
    this.cancelInput()
    this.tackleOrder = -1
    for (const p of this.players) {
      p.holding = false
      p.mood = ''
      p.diveDue = 9
    }
    const man = this.assistants[Math.abs(z) > 30 && kind === 'Throw-in' ? (z > 0 ? 1 : 0) : this.assistantFor(x)]
    this.signal(man, 'up')
    man.flagSide = this.dir(team)
  }
  private stepDead(h: number) {
    const scene = this.dead!
    stepFoul(scene, this.players, this.referee, h)
    this.settleBodies(h)
    this.line(h)
    const crossed = (at: number) => scene.age >= at && scene.age - h < at
    if (scene.kind === 'Offside') {
      if (crossed(0.3)) this.tickSounds.push('whistle')
    } else if (crossed(0.55)) {
      const man = this.assistants.find((a) => a.flag === 'up')
      if (man) this.signal(man, scene.kind === 'Throw-in' ? 'out' : scene.kind === 'Corner' ? 'point' : 'down')
    }
    // The ball runs on until something round the pitch stops it.
    const { p, v } = this.ball
    const left = scene.length - scene.age
    const taker = this.players[scene.taker]
    if (scene.kind === 'Throw-in' && left < 0.5 && Math.hypot(taker.pos.x - scene.x, taker.pos.z - Math.sign(scene.z) * 34.02) < 0.8) {
      // He sets his feet on the line, and the ball is tossed to him from where it had stopped.
      const inward = -Math.sign(scene.z)
      turnToward(taker, inward > 0 ? 0 : Math.PI, h, 8)
      const settle = 1 - Math.exp(-h * 9)
      taker.pos.x += (scene.x - taker.pos.x) * settle
      taker.pos.z += (Math.sign(scene.z) * 34.02 - taker.pos.z) * settle
      if (this.tossLeft <= 0) {
        this.tossFrom.copy(p)
        this.tossLeft = left
      }
      const u = cap(1 - left / this.tossLeft, 0, 1)
      const old = _carryOld.copy(p)
      throwCenter(_carryTo, taker.pos, taker.face, playerHeight(taker.number) / 1.821, -0.3)
      p.lerpVectors(this.tossFrom, _carryTo, u)
      p.y += 1.1 * u * (1 - u)
      v.subVectors(p, old).divideScalar(h)
      scene.at.copy(p).setY(0)
      if (scene.age >= scene.length) this.endDead()
      return
    }
    const step = stepBallPhysics(this.ball, this.ballSpin, h, false, this.surface)
    if (step.bounced && step.impactSpeed > 1.7) {
      this.lastBounceSpeed = this.lastImpactSpeed = step.impactSpeed
      this.tickSounds.push('bounce')
    }
    const soil = this.surface !== 'grass'
    const farX = soil ? 4.4 : 8.4, farZ = soil ? 37.2 : 39.2
    if ((p.x < -farX && v.x < 0) || (p.x > 105 + farX && v.x > 0)) {
      v.x *= -0.35
      v.z *= 0.7
    }
    if (Math.abs(p.z) > farZ && p.z * v.z > 0) {
      v.z *= -0.35
      v.x *= 0.7
    }
    if (scene.age > 0.8) v.multiplyScalar(Math.exp(-h * 1.1))
    scene.at.copy(p).setY(0)
    if (scene.age >= scene.length) this.endDead()
  }
  /** The taker had not got to his place when play was set up, so the picture has to cut: it must not glide. */
  takerLate = false
  private readonly tossFrom = new V()
  private tossLeft = 0
  /** Straight on to the restart. Who has it, and where, was settled when the ball went dead. */
  skipDead() {
    if (this.dead && this.dead.age > 0.6) this.endDead()
  }
  private endDead() {
    const { kind, team, x, z, reason, taker, age } = this.dead!
    const man = this.players[taker]
    this.takerLate = kind === 'Throw-in' ? Math.hypot(man.pos.x - x, man.pos.z - Math.sign(z) * 34.02) > 0.8 : gap(man.pos, _refTarget.set(x, 0, z)) > 2.2
    this.begin(kind, team, x, z, reason, taker, kind === 'Offside' && age > 0.3)
  }

  // --- Assistant referees -----------------------------------------------------------------------
  private assistantFor(x: number) {
    return x > 52.5 ? 0 : 1
  }
  private signal(man: Assistant, flag: Assistant['flag']) {
    if (man.flag === flag) return
    man.flag = flag
    man.flagAt = this.time
  }
  /** Both stay level with the second-last defender, or with the ball when that is nearer the goal. */
  private line(h: number) {
    if (!this.scenes) return
    for (let k = 0; k < 2; k++) {
      const man = this.assistants[k]
      const goal = k ? -1 : 1
      let last = -Infinity
      let second = -Infinity
      for (const q of this.players) {
        if (q.sentOff || this.dir(q.team) === goal) continue
        const x = q.pos.x * goal
        if (x > last) {
          second = last
          last = x
        } else if (x > second) second = x
      }
      let x = Math.max(second, this.ball.p.x * goal, 52.5 * goal) * goal
      if (this.phase === 'restart' && this.restart === 'Corner' && Math.sign(this.ball.p.x - 52.5) === goal) x = goal > 0 ? 104.4 : 0.6
      x = goal > 0 ? cap(x, 52.5, 104.6) : cap(x, 0.4, 52.5)
      const off = x - man.pos.x
      const flagged = man.flag === 'up' || man.flag === 'out'
      const wish = flagged && this.dead ? 0 : Math.abs(off) < 0.25 ? 0 : cap(off * 2.4, -6.8, 6.8)
      man.vel.x += cap(wish - man.vel.x, -14 * h, 14 * h)
      man.pos.x += man.vel.x * h
      const speed = Math.abs(man.vel.x)
      man.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(speed), speed * 0.6)
      // He side-steps facing the pitch, and only turns to run when he has been left behind.
      const inward = k ? -1 : 1
      const run = speed > 3.4 && Math.abs(off) > 4
      const yaw = Math.atan2(run ? Math.sign(man.vel.x) : 0, inward * (run ? 0.25 : 1))
      turnToward(man as Assistant & { turn?: number }, yaw, h, 7)
      if (man.flag !== 'down' && !this.dead && this.phase === 'play' && this.time - man.flagAt > 0.5) this.signal(man, 'down')
      if ((man.flag === 'out' || man.flag === 'point') && this.time - man.flagAt > 1.3) this.signal(man, 'down')
    }
  }

  // --- Restarts with life in them ---------------------------------------------------------------
  /** While a restart is being taken people show for the ball, mark, retreat and find their shape. */
  /** The nearer of the two who show for a throw-in, or -1. */
  get showing() {
    return this.phase === 'restart' && this.restart === 'Throw-in' ? this.offers[0] : -1
  }
  private settleRestart(h: number) {
    this.officiate(h)
    this.line(h)
    for (const p of this.players)
      if (!p.role && this.isDown(p)) this.recoverKeeper(p, h, true)
      else if (!p.role && p !== this.holder && this.timer > 0.2) this.keeperHome(p, h)
    const kind = this.restart
    if (this.timer < 0.1 || kind === 'Kick-off' || kind === 'Penalty' || kind === 'Corner') return
    const taker = this.holder
    const { team } = taker
    const d = this.dir(team)
    const spot = this.ball.p
    if (!this.restartCtx || this.time - this.restartCtxAt > 0.25) {
      this.restartCtx = buildTacticalContext(this.players, spot, this.ball.v, team, taker.i, -1, false, this.contextHelpers())
      this.restartCtxAt = this.time
    }
    if (kind === 'Throw-in' && this.offers[0] < 0) {
      this.offers[0] = this.nearest(team, spot, taker.i)
      let best = Infinity
      for (const p of this.players) {
        if (p.team !== team || !p.role || p.sentOff || p === taker || p.i === this.offers[0]) continue
        const far = gap(p.pos, spot)
        if (far < best) {
          best = far
          this.offers[1] = p.i
        }
      }
    }
    // The last man the taking side may stand level with.
    const line = Math.max(this.distance(1 - team, spot.x), this.distance(1 - team, this.restartCtx.defLineX[1 - team]), 52.5) - 0.7
    const inward = -Math.sign(spot.z) || 1
    for (const p of this.players) {
      if (p === taker || !p.role || p.sentOff || p.wall) continue
      const mine = p.team === team
      const profile = difficultyProfile(this.difficulty, p.team, this.auto)
      const { dest } = computeOffBallTarget(
        p, spot, this.ball.v, team, taker.i, -1, false, this.time, this.restartCtx, this.players, profile, this._helpers,
        this.fullLength, this.clock, this.variation, this.mentality[p.team],
      )
      const target = _markSpot.copy(dest).setY(0)
      let quick = false
      const offer = this.offers.indexOf(p.i)
      if (kind === 'Throw-in' && offer >= 0) {
        // One comes short, one goes up the line, and every so often they swap with a burst.
        const beat = this.timer / 1.9 + offer
        const short = Math.floor(beat) % 2 === 0
        quick = beat % 1 < 0.45
        target.set(spot.x + d * (short ? 1.5 : 11), 0, spot.z + inward * (short ? 7 : 3.2))
      } else if (kind === 'Throw-in' && !mine) {
        for (const id of this.offers)
          if (id >= 0 && this.nearest(p.team, this.players[id].pos) === p.i) target.copy(this.players[id].pos).setX(this.players[id].pos.x + d * 1.6)
      } else if (kind === 'Goal kick') {
        const deep = this.distance(1 - team, target.x)
        if (mine && p.role <= 4) target.set(spot.x + d * 9, 0, Math.sign(this.base(p)[1] * d || 1) * Math.max(11, Math.abs(this.base(p)[1])))
        else if (!mine && deep < 17.4) target.x += d * (17.4 - deep)
      }
      if (mine && kind !== 'Throw-in' && kind !== 'Goal kick') {
        const deep = this.distance(1 - team, target.x)
        if (deep > line) target.x -= d * (deep - line)
      }
      const keepOff = mine ? 2 : kind === 'Throw-in' ? 2.4 : kind === 'Goal kick' ? 0 : 9.3
      const x = target.x - spot.x, z = target.z - spot.z
      const away = Math.hypot(x, z)
      if (away < keepOff) {
        target.x = spot.x + (away > 0.1 ? (x / away) * keepOff : -d * keepOff * (mine ? 1 : -1))
        target.z = spot.z + (away > 0.1 ? (z / away) * keepOff : 0)
      }
      target.x = cap(target.x, 0.8, 104.2)
      target.z = cap(target.z, -33.4, 33.4)
      const wish = _wish.copy(target).sub(p.pos).setY(0)
      const far = wish.length()
      if (p.settled ? far < 1.3 : far < 0.4) {
        p.settled = true
        wish.setScalar(0)
      } else {
        p.settled = false
        wish.setLength(Math.min(quick ? 4.8 : far < 3 ? 1.5 : far < 9 ? 2.8 : 4.3, far * 2))
        for (const q of this.players) {
          const dx = p.pos.x - q.pos.x, dz = p.pos.z - q.pos.z
          const near = Math.hypot(dx, dz)
          if (q !== p && !q.sentOff && near < 1.2 && near > 0.01) wish.addScaledVector(_perp.set(dx, 0, dz), (1.2 - near) * 2.6 / near)
        }
      }
      const slow = far < 6
      this.run(p, wish, h, false, false, slow, _look.copy(spot).sub(p.pos).setY(0))
      if (slow) turnToward(p, Math.atan2(spot.x - p.pos.x, spot.z - p.pos.z), h, 6, 9)
    }
  }
  /** A keeper whose side is not taking it goes back to his place at a jog. */
  private keeperHome(p: Footballer, h: number) {
    const d = this.dir(p.team)
    const spot = this.ball.p
    const own = this.distance(1 - p.team, spot.x)
    const corner = this.restart === 'Corner' && own < 10
    const out = this.restart === 'Penalty' && own < 20 ? 0.25 : corner ? 1.25 : this.hasWall && own < 34 ? 1.1 : cap(own * 0.09, 1.2, 7)
    const wish = _wish.set((d > 0 ? out : 105 - out) - p.pos.x, 0, (corner ? Math.sign(spot.z) * 1.3 : cap(spot.z * 0.08, -1.4, 1.4)) - p.pos.z)
    const far = wish.length()
    if (far < 0.3) wish.setScalar(0)
    else wish.setLength(Math.min(3.2, far * 2.2))
    this.run(p, wish, h, true, false, true, _look.copy(spot).sub(p.pos).setY(0))
    turnToward(p, Math.atan2(spot.x - p.pos.x, spot.z - p.pos.z), h, 7)
  }
  /** The computer waits until its men are roughly where they should be, but never for long. */
  private get restartReady() {
    if (!this.scenes || this.timer > 3) return true
    let moving = 0
    for (const p of this.players) if (p.role && !p.sentOff && p !== this.holder && p.vel.lengthSq() > 5) moving++
    return moving < 6 && !this.isDown(this.players[this.holder.team * 11])
  }
  /** Leave the scene now, whenever that is. Card, fouls and restart are already decided. */
  skipIncident() {
    if (this.incident) this.endStoppage()
  }
  private endStoppage() {
    const scene = this.incident!
    const victim = this.players[scene.victim]
    const offender = this.players[scene.offender]
    // The walk to the referee was only for show: play resumes from where everyone was.
    // How shaken a man is helps to choose who takes the kick, so that counts as it was, too.
    for (const p of this.players) {
      p.pos.copy(scene.parts[p.i].home)
      p.stun = scene.parts[p.i].stun
    }
    // Skipped early, he is on his feet again as well.
    victim.fall = 0
    if (!victim.role) {
      victim.recovery = -1
      victim.dive = 0
      victim.height = 1
    }
    offender.slide = 0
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
    if (this.duel) {
      const { z, y, power } = this.duel.kick
      this.aim = z
      this.aimY = y
      this.spin = 0
      this.kick('shot', p.face, power, true)
      return
    }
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
      this.dice,
    )
    if (decision.type === 'kick') {
      if (this.phase === 'restart' && this.restart === 'Corner') {
        // Near post, penalty spot or far post, never the same one every time.
        const runs = this.cornerRuns.filter((c) => c.p.team === p.team && !c.p.sentOff)
        const pick = wobble(this.time * 3.1, this.variation + p.pos.z)
        const n = decision.run ?? Math.min(2, Math.floor((pick + 1) * 1.5))
        decision.targetId = runs[n]?.p.i ?? -1
      }
      if (decision.aim !== undefined) this.aim = decision.aim
      if (decision.spin !== undefined) this.spin = decision.spin
      this.aimY = decision.height ?? -1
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
      // Still holding means contain. Only a tap commits to the challenge.
      const containing = input.chase && this.time > this.tackleOrderAt + 0.22
      if (this.time > this.tackleOrder || this.holder?.team === 0 || containing) this.tackleOrder = -1
      else if (this.holder && !this.swinging && this.time >= this.blockedUntil && gap(this.active.pos, b) < 1.95) {
        this.tackleOrder = -1
        this.challenge(this.active, false, this.tackleDirection(input, false))
      }
    }
    const loose = !this.holder && !this.shot && this.target < 0
    const striker = this.striker
    // A ball in the air is met where it comes down to his head. Nobody runs under it and past it.
    const { v: going } = this.ball
    const falls = !this.holder && !this.shot && b.y > headHeight + 0.2 ? (going.y + Math.sqrt(going.y * going.y + 19.62 * (b.y - headHeight))) / 9.81 : 0
    const drop = falls * (1 - 0.06 * falls)
    const chase = loose ? _chase.copy(b).addScaledVector(going, cap(drop, 0.36, 1.6)).setY(0) : b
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
        this.dice,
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
      !this.duel &&
      (this.possession === 1 || loose) &&
      this.switchTime <= 0 &&
      striker < 0 &&
      pressers[0] >= 0 &&
      gap(this.players[pressers[0]].pos, chase) + (input.chase ? 7 : loose ? 1 : 4.2) < gap(this.active.pos, chase)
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
      if (this.duel) {
        // The keeper is committed. Everyone else keeps out of the area until the ball is struck.
        if (this.duel.struck && !p.i) {
          this.duel.fly(p, this.time)
          continue
        }
        if (this.pending && p !== this.holder) continue
      }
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
      if (!p.role) {
        // While a dive is still being built for a ball that nobody shot, it is not a finished save.
        const planned = p.diveDue < 0.6
        p.diveDue = 9
        if ((p.recovery >= 0 || !planned) && (!this.shot || own || p.recovery >= 0) && !this.recoverKeeper(p, h) && !p.holding && !this.shot)
          p.height += (1 - p.height) * (1 - Math.exp(-h * 6))
        // Up for a cross and down again.
        if (this.time - this.leapAt[p.team] < leapSeconds) p.pos.y = leapHeight * Math.sin((Math.PI * (this.time - this.leapAt[p.team])) / leapSeconds)
        else if (p.pos.y > 0) p.pos.y = Math.max(0, p.pos.y - 3.4 * h)
      }
      if (p.lunge > 0 && !p.stun) {
        this.lungeStep(p, h)
        continue
      }
      this.callOff(p)
      // Once your own man has headed it, the stick has him back before he has quite landed.
      if (p.role && !own && ((p.header < 0 && p.headAt > this.time - h) || (p.header >= 0 && p.header < (manual && this.steered ? 0.12 : 0.28))) && !p.stun) {
        this.jumpStep(p, h)
        continue
      }
      if (p.stun > 0 && !(this.pending && own)) {
        // Beaten or knocked off stride: stagger out of it instead of freezing.
        p.vel.multiplyScalar(Math.exp(-h * 7.5))
        p.bank *= Math.exp(-h * 8)
        p.ax = p.az = 0
        p.turn *= Math.exp(-h * 14)
        const winner = this.holder
        if (winner && winner.team !== p.team && winner.role && winner !== p) {
          // Beaten, he reels to the side he is on already, out of the way of the legs of the man who won it.
          const x = p.pos.x - winner.pos.x, z = p.pos.z - winner.pos.z, near = Math.max(0.05, Math.hypot(x, z))
          if (near < 0.95) {
            const { face } = winner, push = (0.95 - near) * 42 * h
            const side = x * face.z - z * face.x < 0 ? -1 : 1
            p.vel.x += (0.8 * side * face.z + (0.6 * x) / near) * push
            p.vel.z += (-0.8 * side * face.x + (0.6 * z) / near) * push
          }
        }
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
        const yaw = k.strikeYaw ?? Math.atan2(k.velocity.x, k.velocity.z)
        const before = k.at - this.time
        if (k.strikeYaw !== undefined && (before < 0.1 || (!this.duel && !k.punt))) {
          const now = Math.atan2(p.face.x, p.face.z)
          const delta = Math.atan2(Math.sin(yaw - now), Math.cos(yaw - now))
          // As fast as a man can swing round, never a snap.
          const angle = now + cap(delta * Math.min(1, h / Math.max(h, before - 0.022)), -15 * h, 15 * h)
          p.face.set(Math.sin(angle), 0, Math.cos(angle))
          p.turn = 0
        } else if (!k.throwIn) turnToward(p, this.duel ? this.duel.bodyYaw(yaw, before) : yaw, h, 15, 17)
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
        // launch() already completed the run to the contact point.
        // Only the time after contact can belong to the next stride,
        // including for opponents and players under computer control.
        const dt = cap(this.time - p.kick, 0, h)
        p.vel.multiplyScalar(Math.exp(-dt * (running ? 1.25 : 11)))
        p.pos.addScaledVector(p.vel, dt * (running ? 1 : 0.45))
        if (running) p.cycle += dt * (0.62 + 0.536 * Math.sqrt(p.vel.length()))
        p.pos.x = cap(p.pos.x, -0.75, 105.75)
        p.pos.z = cap(p.pos.z, -34.65, 34.65)
        continue
      }
      const tilt = Math.hypot(input.x, input.z)
      // The ball is about to be his. With the stick left alone he sees to it that it comes to the right part of him.
      const steering = manual && tilt > 0.25 && this.steersReceiver(p)
      const mine = !own && !this.holder && p.role > 0 && (p.i === this.target || p.i === this.claimer || p.i === striker) && !steering
      const due = mine && p.claim ? p.claimAt - this.time : 9
      const taking = due > -0.02 && due < 0.62
      const claim =
        loose &&
        !p.role &&
        this.distance(1 - p.team, b.x) < 12.5 &&
        Math.abs(b.z) < 12.5 &&
        this.ball.v.length() < 8.5 &&
        gap(p.pos, b) < gap(this.players[pressers[p.team]].pos, b) + 0.6
      const chaseEnergy = 0.86 + 0.14 * p.energy
      const rushing = !p.role && !p.team && !this.auto && !own && Boolean(input.rush) && !this.shot &&
        this.holder?.team !== 0 && this.distance(1, b.x) < 42
      const hunting = manual && !own && p.role > 0 && this.holder?.team !== 0 && !this.receiving &&
        !this.shot && !this.safeKeeper && (Boolean(input.chase) || this.tackleOrder > 0)
      if (own && p.holding) {
        if (manual) {
          if (tilt > 0.16) this.carryInBox(p, wish.set(input.x, 0, input.z).setLength((input.sprint ? 5.2 : 3.9) * Math.min(1, tilt)))
        } else {
          const step = cap(9 - this.distance(1 - p.team, p.pos.x), 0, 3.4)
          wish.set(d * step, 0, -0.32 * p.pos.z).clampLength(0, 3.7)
        }
        if (this.held < 0.38 || p.recovery >= 0) wish.setScalar(0)
      } else if (rushing) {
        this.rushOut(p, wish)
      } else if (!p.role && !own && this.readCross(p, wish)) {
        closeControl = false
      } else if (hunting) {
        this.hunt(p, wish, input, (6.2 + 2.2 * p.energy) * traits.pace)
        closeControl = wish.length() < 5.2
      } else if (input.offer === p.i && !own && p.role && !p.team && this.holder?.team === 0 &&
        this.phase === 'play' && !this.auto && !this.pending && !this.holder.holding) {
        // Show for the passer as he weighs the ball. Slow down a run away
        // from him before the kick and leave room to turn on receipt.
        const distance = gap(b, p.pos)
        wish.copy(b).sub(p.pos).setY(0).setLength(cap((distance - 4) * 0.65, 0, 2.55))
        closeControl = true
      } else if (!own && this.high.at > this.time && this.high.men[p.team] === p.i && !this.holder && !(manual && tilt > 0.16 && this.stickFree)) {
        // He goes to be under it when it comes down, in time and not too soon.
        const left = this.high.at - this.time
        this.underIt(p, this.high.spot, _jockeyDest)
        wish.subVectors(_jockeyDest, p.pos).setY(0).divideScalar(Math.max(0.12, left - 0.12)).clampLength(0, 6.9 * traits.pace * chaseEnergy)
      } else if (taking && (p.claim !== 'foot' || (p.i !== this.target && p.i !== striker)) && !(manual && this.headIn >= 0 && this.wantsHeader(p))) {
        // Under a dropping ball he stands so that it falls on his thigh or his chest.
        const { v: vel } = this.ball
        const speed = Math.hypot(vel.x, vel.z)
        const ahead = touchAhead[p.claim || 'foot'] * sizeOf(p)
        const nx = speed > 1.5 ? -vel.x / speed : p.face.x, nz = speed > 1.5 ? -vel.z / speed : p.face.z
        // Rolling away from him, he runs it down from behind and at full pace.
        const fleeing = p.claim === 'foot' && speed > 3 && (b.x - p.pos.x) * vel.x + (b.z - p.pos.z) * vel.z > 0
        const off = fleeing ? ahead : -ahead
        // It takes him a moment to get going, so he sets off faster than the sum says.
        wish.set(p.claimX + nx * off - p.pos.x, 0, p.claimZ + nz * off - p.pos.z).divideScalar(Math.max(due - (p.claim === 'foot' ? 0 : 0.1), 0.07))
          .clampLength(0, fleeing ? Math.max(5.8, 7.1 * traits.pace * chaseEnergy) : 5.8)
        closeControl = !fleeing
      } else if (claim) {
        wish.copy(chase).sub(p.pos).multiplyScalar(5).clampLength(0, 5.9)
      } else if (
        loose &&
        this.time >= this.cornerUntil &&
        p.i === pressers[p.team] &&
        p.i !== striker &&
        (!manual || Math.hypot(input.x, input.z) <= 0.16)
      ) {
        wish
          .copy(chase)
          .sub(p.pos)
          .multiplyScalar(3.6)
          .clampLength(0, 7.1 * traits.pace * chaseEnergy)
      } else if (
        (!this.holder || this.pending?.stride) &&
        (p.i === this.target || p.i === striker) &&
        !steering
      ) {
        this.meetBall(p, wish, 7.1 * traits.pace * chaseEnergy)
        // The old stick belongs to the pass. take() applies the directional
        // first touch at the instant of receipt, never to the intercept run.
        if (!p.team && this.toFeet) closeControl = true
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
          this.dice,
          this.minutes === 2 ? (5.85 + 2.05 * p.energy) * traits.pace : 0,
        )
        closeControl = wish.length() < 5.0 || dribbleMove(p, this.time, this.dice) !== ''
      } else if (!own && (!manual || input.press || !p.role || (this.time < this.cornerUntil && !this.holder))) {
        // With the stick left alone at a corner, your own man attacks the ball like everyone else.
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
            this.dice,
          )
          target = offBall.dest
          urgency = offBall.urgency
          if (falls > 0 && falls < 1.6 && p.role && p.i === pressers[p.team] && this.time >= this.cornerUntil) {
            // He goes up for one he can be under in good time. For any other he keeps his place and wins the second ball.
            _markSpot.set(b.x + going.x * drop, 0, b.z + going.z * drop)
            if (gap(p.pos, _markSpot) < 0.9 + 3 * falls) this.underIt(p, _markSpot, target)
          }
          if (p.role) urgency = this.markOrRun(p, target, urgency, profile.pressTightness, pressers[p.team])
          if (p.role && this.holder?.holding && this.possession === p.team) urgency = this.pushUp(p, target, urgency, ctx)
          const safe = this.safeKeeper
          if (p.role && safe && safe.team !== p.team) {
            const off = standOff(p, safe, target, this.held, this.dir(safe.team), this.players)
            urgency = off
          }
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
          // A long flight buys time to read the ball. It shouldn't
          // also give an immediate, perfect side-step at foot contact.
          const openStrike = this.shot && !this.shotFromSet && this.shotType !== 'header'
          const delay = 0.135 + this.screenedFor - profile.keeperWindowDelta
          const read = openStrike ? 1 - gkLongRange * (1 - smooth((this.flight - delay) / 0.13)) : 1
          if (dt >= diveWindow && dt < 0.8 + 0.25 * gkLongRange && read > 0.01) {
            const predicted = b.z + dt * this.ball.v.z + 0.5 * effCurveZ * dt * dt * seen * seen + this.misread * smooth((dt - diveWindow) / 0.25)
            // He gathers himself for the side it is going to: the picture needs to know before the dive begins.
            const aside = predicted - p.pos.z
            if (p.recovery < 0 && Math.abs(predicted) < 4.4 && Math.abs(aside) > 0.9) {
              p.diveDue = dt
              p.diveFull += (cap((aside * -d) / 1.9, -1, 1) - p.diveFull) * Math.min(1, h * 10)
            }
            target.z += (cap(predicted, -3.35, 3.35) - target.z) * (0.13 + (openStrike ? 0.12 : 0.24) * gkLongRange) * seen * read
          }
          // Still on the ground from the last one, all he can do is get a hand to what comes close.
          const up2 = p.recovery < 0 ? 1 : riseAt(Math.abs(p.saveReach), p.recovery)
          if (dt < diveWindow && dt > -0.08 && up2 > 0.45) {
            p.recovery = -1
            const wrong = this.guess && this.shotFromSet === 'Penalty'
            const real = b.z + dt * this.ball.v.z + 0.5 * effCurveZ * dt * dt
            const end = !wrong ? real : this.guess === 2 ? p.pos.z : this.guess * 2.3
            const off = end - p.pos.z
            const wide = Math.abs(off)
            const side = off * -d
            p.height = cap(
              b.y + dt * this.ball.v.y - (4.9 + 0.5 * effTop) * dt * dt,
              0.2,
              2.3,
            )
            target.z = cap(end, -3.35, 3.35)
            if ((wide > 0.47 || Math.abs(p.dive) > 0.01) && Math.abs(end) < 4.45) {
              // The gloves have to be at the ball when it gets there, not before it and not beyond it.
              // The feet cover only what the arms cannot, and the dive is as big as what is left.
              const left = Math.max(0, dt)
              const arms = diveStretch(p.height) * 0.83
              // A slow shot leaves time to step across and only reach for the last of it. A firm one is dived for.
              const step = 0.75 * smooth((21 - speed) / 5) * smooth((left - 0.2) / 0.24)
              // Running feet carry on for a moment, so they have to stop early to leave room for the dive.
              const carry = Math.max(0, p.vel.z * Math.sign(off)) * Math.min(0.14, left * 0.5)
              const ground = Math.max(0, wide - carry - arms * (1 - step))
              const run = Math.min(ground, (gkPace + 0.95 * gkLongRange) * left)
              const size = Math.min(up2 < 0.85 ? 0.55 : 1, Math.max(0.2, (2 / Math.PI) * Math.asin(Math.min(1, (wide - run) / arms))))
              // The captured dive grows by this clock, so it plays at the speed it was recorded.
              const now = size * Math.exp(-left / 0.115)
              const thrown = side * p.dive < 0 ? 0 : Math.abs(p.dive)
              p.dive = Math.sign(side || p.dive) * Math.max(thrown, Math.min(now, thrown + 9 * h))
              const full = Math.sign(side || p.dive) * size
              p.diveDue = left
              p.diveFull += cap(full - p.diveFull, -7 * h, 7 * h)
              if (Math.sign(p.diveFull) !== Math.sign(full)) p.diveFull = full * 0.4
              // He needs a moment to get up to speed, so he sets off faster than the sum says.
              target.z = p.pos.z + (Math.sign(off) * ground * 2) / (3.9 * Math.max(left, 0.06))
            }
          }
        }
        if (!p.role) {
          wish.copy(target).sub(p.pos).multiplyScalar(3.9).clampLength(0, gkPace + 0.95 * gkLongRange)
          // Set on both feet, he does not fidget after every touch of the ball.
          if (this.variation && !this.shot && !manual) {
            const far = gap(target, p.pos)
            p.settled = far < (p.settled ? 0.35 : 0.1)
            if (p.settled) wish.setScalar(0)
          }
        }
        else this.stroll(p, target, wish, pace, urgency, h, (p.i === pressers[p.team] && !this.safeKeeper) || manual)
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
      const guarded = this.safeKeeper
      if (guarded && guarded.team !== p.team && p.role) {
        // Your own man as well: he may stand off the keeper, not on his toes.
        const x = p.pos.x - guarded.pos.x, z = p.pos.z - guarded.pos.z
        const near = Math.max(0.05, Math.hypot(x, z))
        if (near < 5) {
          const into = -(wish.x * x + wish.z * z) / near
          if (into > 0) wish.addScaledVector(_perp.set(x / near, 0, z / near), into)
          if (near < 3.2) wish.addScaledVector(_perp.set(x / near, 0, z / near), (3.2 - near) * 3)
        }
      }
      if (p === chosen && !this.holder && this.charge >= 0 && !this.receiving && !this.looseApproach && this.headIn < 0 && !this.coming) {
        // It does not come past him after all. Beside the man it is meant for, the button now means a tackle.
        const meant = this.players[this.target]
        if (meant && meant.team && this.kickerTeam === 1 && gap(meant.pos, p.pos) < 3) {
          this.tackleOrderAt = this.charge
          this.tackleOrder = this.time + 0.9
        }
        this.charge = -1
      }
      if (!p.role && p.recovery >= 0) wish.multiplyScalar(smooth((p.recovery - 0.8) / 0.2))
      const jockeying =
        !own &&
        manual &&
        (input.press || hunting) &&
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
      if (taking && p.claim === 'foot' && p.vel.lengthSq() > 9 && this.ball.v.lengthSq() > 16) {
        // Running on to a ball that comes from behind him he lets it go by at his side, and has it in front of him.
        const pace = p.vel.length(), ux = p.vel.x / pace, uz = p.vel.z / pace
        const x = b.x - p.pos.x, z = b.z - p.pos.z
        const vx = this.ball.v.x - p.vel.x, vz = this.ball.v.z - p.vel.z
        if (x * ux + z * uz < 0 && vx * ux + vz * uz > 1) {
          // How far to his left it will pass.
          const when = -(x * ux + z * uz) / (vx * ux + vz * uz)
          const by = (x + vx * when) * uz - (z + vz * when) * ux
          const room = cap(0.33 - Math.abs(by), 0, 0.33) * (by < 0 ? 1 : -1) * 6
          wish.x += uz * room
          wish.z -= ux * room
        }
      }
      // He turns to a ball that is coming to him, unless it comes from behind on a run he is making.
      let meetYaw = 9
      if (taking && !anyJockey) {
        const { v: vel } = this.ball
        const speed = Math.hypot(vel.x, vel.z), pace = p.vel.length()
        const fx = speed > 2 ? -vel.x / speed : (b.x - p.pos.x) / Math.max(0.1, gap(b, p.pos))
        const fz = speed > 2 ? -vel.z / speed : (b.z - p.pos.z) / Math.max(0.1, gap(b, p.pos))
        const behind = pace > 3.8 && (p.vel.x * fx + p.vel.z * fz) / pace < -0.35
        const order = manual ? this.firstTouch : null
        if (order) {
          // Side-on, half towards where he is going to play it.
          if (order.action === 'shot') _look.set((d > 0 ? 105 : 0) - p.pos.x, 0, this.aim - p.pos.z).normalize()
          else _look.copy(order.dir)
          meetYaw = Math.atan2(0.42 * fx + 0.58 * _look.x, 0.42 * fz + 0.58 * _look.z)
        } else if (!behind || p.claim !== 'foot') meetYaw = Math.atan2(0.6 * fx + 0.4 * (pace > 1 ? p.vel.x / pace : d * 0.3), 0.6 * fz + 0.4 * (pace > 1 ? p.vel.z / pace : 0))
      }
      // With the ball coming down off his chest or his thigh he does not spin round under it.
      const soft = own && p.role > 0 && !p.holding && p.claim !== 'foot' && p.claim !== '' && this.time - p.claimAt < 0.25
      const faced = soft ? Math.atan2(p.face.x, p.face.z) : 0
      this.run(p, wish, h, closeControl, own, anyJockey || watching || meetYaw < 9, own ? undefined : _look.copy(b).sub(p.pos).setY(0),
        manual || own || p.i === this.target || p.i === pressers[p.team] || p.i === ctx.runner[p.team] || !p.role ? 1
          // Runs into the box are made flat out.
          : p.role > 7 && p.team === this.possession && this.distance(p.team, b.x) < 34 ? 1 : 0.62)
      if (soft) {
        const now = Math.atan2(p.face.x, p.face.z)
        const by = faced + cap(Math.atan2(Math.sin(now - faced), Math.cos(now - faced)), -2.5 * h, 2.5 * h)
        p.face.set(Math.sin(by), 0, Math.cos(by))
      }
      if (meetYaw < 9) turnToward(p, meetYaw, h, 10, 14)
      else if (!own && !p.role) {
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
        turnToward(p, manual ? (tilt > 0.16 ? Math.atan2(input.x, input.z) : Math.atan2(p.face.x, p.face.z)) : (d * Math.PI) / 2, h, 6)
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
        // Contain long enough and, below Pro, the foot goes in by itself once the ball is there to be won.
        const poke = hunting && this.ease > 0 && this.chaseTime > 1.5 - 0.9 * this.ease
        if (this.holder.holding || (p.role && !manual && this.held < 0.48) || (manual && !input.press && !poke)) continue
        if (!p.role) {
          const range = gap(b, p.pos)
          const exposed = gap(this.holder.pos, p.pos) > range + (rushing ? 0.1 : 0.24)
          if (
            exposed &&
            b.y < 0.65 &&
            this.distance(1 - p.team, b.x) <= 16.5 &&
            Math.abs(b.z) <= 20.16
          ) {
            const reach = rushing ? .82 : .76
            if (p.recovery < 0) {
              // Start getting down before the ball arrives. A sprinting
              // player covers more than the entire reach in 0.16 s.
              // Use the carrier's movement between boot touches, but
              // check the *actual* ball again before closing the gloves.
              // Start early enough that the ball is still in front of
              // his shoulders at the bottom of the crouch. A manual
              // rush changes his closing speed, never his arm length.
              const lead = smotherSeconds + (rushing ? .02 : .044) + 0.5 * h
              const dx = b.x - p.pos.x + (this.holder.vel.x - p.vel.x) * lead
              const dz = b.z - p.pos.z + (this.holder.vel.z - p.vel.z) * lead
              const committed = this.time - this.wentDown[p.team] < 0.28
              if (!committed && range > reach && dx * dx + dz * dz > reach * reach) continue
              if (!this.lunging(p, h)) continue
            }
            if (range > reach) continue
            p.height = 0.24
            p.dive = gatherLean(p, b)
            const smotherSpeed = Math.max(8, this.ball.v.length(), this.holder.vel.length() + 5)
            this.lastSaveSpeed = smotherSpeed
            this.lastImpactSpeed = smotherSpeed
            // He won the ball from a dribbler. Only an actual shot
            // contributes to the team's and goalkeeper's save totals.
            this.playerMetrics[p.i].tackles++
            this.savedAt = this.time
            this.saveKind = 'catch'
            this.tickSounds.push('claim')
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
                : this.dice
                  ? 0.985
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
        const reach = manual ? (ballExposed ? 1.24 + 0.2 * this.ease : 0.9) : profile.tackleReach
        if (cpu && !this.fullLength && this.dice && !slide) {
          const call = tackleCall(p, this.holder, b, profile.tackleReach, profile, this.time, this.dice)
          if (call === 'stand') this.challenge(p, false)
          else if (call === 'lunge') this.challenge(p, false, _perp.set(bx, 0, bz).normalize().clone())
        } else if (slide || (range < reach && (manual || aggressiveness > profile.tackleGate)))
          this.challenge(p, slide)
      }
    }
  }
  /** A keeper with the ball in their hands stays inside the area. */
  private carryInBox(p: Footballer, wish: V) {
    const d = this.dir(p.team)
    // Allow for the steps it takes to stop.
    const out = this.distance(1 - p.team, p.pos.x) + p.vel.x * d * 0.24
    const wide = Math.abs(p.pos.z + p.vel.z * 0.24)
    if ((out > 15.6 && wish.x * d > 0) || (out < 0.8 && wish.x * d < 0)) wish.x = 0
    if (wide > 19.3 && wish.z * p.pos.z > 0) wish.z = 0
  }
  /** Where a runner can first get to a free ball, allowing for it slowing down. */
  private meetPoint(p: Footballer, pace: number, out: V) {
    for (let t = 0.1; t < 2.2; t += 0.1) {
      const roll = t * (1 - 0.06 * t)
      out.set(this.ball.p.x + this.ball.v.x * roll, 0, this.ball.p.z + this.ball.v.z * roll)
      if (gap(p.pos, out) < pace * t) break
    }
    return out
  }
  /** Tackle held: sprint to get goal-side of the carrier, then match their run a stride away. */
  private hunt(p: Footballer, wish: V, input: Input, top: number) {
    const carrier = this.holder
    if (!carrier) wish.copy(this.meetPoint(p, top * 0.92, _jockeyDest)).sub(p.pos).multiplyScalar(4)
    else if (this.tackleOrder > 0) {
      // A tap has committed: straight at the place the ball is going.
      const lead = cap(gap(p.pos, this.ball.p) / 9, 0.05, 0.4)
      wish.copy(this.ball.p).setY(0).addScaledVector(carrier.vel, lead).sub(p.pos).multiplyScalar(5)
    } else {
      const d = this.dir(p.team)
      _toGoal.set((d > 0 ? 0 : 105) - carrier.pos.x, 0, -carrier.pos.z * 0.6)
      if (_toGoal.lengthSq() > 0.01) _toGoal.normalize()
      const away = gap(p.pos, carrier.pos)
      _jockeyDest.copy(carrier.pos).setY(0)
        .addScaledVector(_toGoal, away > 4 ? 1.7 : 1.3)
        .addScaledVector(carrier.vel, cap(away / 10, 0, 0.6))
      wish.copy(_jockeyDest).sub(p.pos).multiplyScalar(3.4).addScaledVector(carrier.vel, smooth((5 - away) / 3) * 0.8)
    }
    wish.y = 0
    // The stick still shades the approach to one side.
    wish.addScaledVector(_inputVec.set(input.x, 0, input.z), 1.2).clampLength(0, top)
  }
  private readonly wentDown = [-9, -9]
  /** Going down at an attacker's feet takes him a moment, long enough to see it and to be rounded. */
  private lunging(p: Footballer, h: number) {
    const since = this.time - this.wentDown[p.team]
    if (since > 0.6) this.wentDown[p.team] = this.time
    const b = this.ball.p
    const age = this.time - this.wentDown[p.team]
    p.height = MathUtils.lerp(p.height, 0.24, 1 - Math.exp(-h * 16))
    p.diveDue = Math.max(0, smotherSeconds - age)
    p.diveFull = gatherLean(p, b)
    p.vel.lerp(_perp.subVectors(b, p.pos).setY(0).setLength(4.6), 1 - Math.exp(-h * 14))
    return age >= smotherSeconds
  }
  /** Follows a high ball into the area and decides, once for each, whether it is his. True while he goes for it. */
  private readCross(p: Footballer, wish: V) {
    const { team } = p
    const b = this.ball
    if (!this.variation || this.shot || this.holder || this.pending || this.kickerTeam === team || p.i === this.noHands || p.recovery >= 0 ||
      this.distance(1 - team, b.p.x) > 42 || (b.p.y < 1 && b.v.y < 3)) return false
    const plan = this.crosses[team]
    const kicked = Math.max(this.strikeAt, this.headerAt)
    if (plan.kicked !== kicked) {
      plan.kicked = kicked
      plan.read = -9
      // Some keepers come for everything on some days. Better opponents judge it better.
      plan.nerve = 0.22 * this.bell() + [-0.1, 0, 0.08][this.difficulty]
      plan.going = false
    }
    if (this.time - plan.read > 0.15) {
      plan.read = this.time
      plan.t = -1
      const { p: at, v } = _crossBall
      at.copy(b.p)
      v.copy(b.v)
      Object.assign(_crossSpin, this.ballSpin)
      for (let t = 0.05; t < 1.8; t += 0.05) {
        stepBallPhysics(_crossBall, _crossSpin, 0.05, false, this.surface)
        const out = this.distance(1 - team, at.x)
        if (at.y > 2.5 || out > 9.5 || out < 0.4 || Math.abs(at.z) > 8.5) continue
        if (at.y < 1.1) break
        const mine = Math.max(0, gap(p.pos, at) - 0.5) / 5.8 + 0.18
        if (mine > t) continue
        let theirs = 9
        for (const q of this.players)
          if (q.team !== team && q.role && !q.sentOff) theirs = Math.min(theirs, Math.max(0, gap(q.pos, at) - 0.6) / 5.6 + 0.1)
        if (!plan.going && theirs + 0.1 - mine + plan.nerve < 0.12) break
        plan.t = this.time + t
        plan.spot.copy(at)
        plan.going = true
        break
      }
    }
    if (plan.t < this.time - 0.05) return false
    wish.copy(plan.spot).sub(p.pos).setY(0).multiplyScalar(5).clampLength(0, 6.4)
    const left = plan.t - this.time
    if (left < 0.3) {
      p.height = plan.spot.y
      if (plan.spot.y > 1.9 && left < leapSeconds / 2 && this.time - this.leapAt[team] > 1) this.leapAt[team] = this.time
    }
    return true
  }
  /** Keeper called off the line: at the carrier's feet, or first to a free ball. */
  private rushOut(p: Footballer, wish: V) {
    const d = this.dir(p.team)
    const carrier = this.holder
    const spot = _jockeyDest
    if (carrier) {
      spot.copy(this.ball.p).setY(0).addScaledVector(carrier.vel, cap(gap(p.pos, this.ball.p) / 12, 0, 0.5))
    } else this.meetPoint(p, 6.8, spot)
    // Hands are no use outside the area, so only a free ball draws the keeper beyond it.
    const limit = carrier ? 15.6 : 25
    spot.x = d > 0 ? cap(spot.x, 0.5, limit) : cap(spot.x, 105 - limit, 104.5)
    spot.z = cap(spot.z, -19, 19)
    wish.copy(spot).sub(p.pos).setY(0).multiplyScalar(4.5).clampLength(0, 7)
  }
  /** True once the stick means the receiver and there is still time to run somewhere else. */
  private steersReceiver(p: Footballer) {
    if (!this.stickFree || this.pending || this.charge >= 0 || this.firstTouch) return false
    // On the point of arrival the stick shapes the first touch instead of walking away from it.
    const speed = Math.hypot(this.ball.v.x, this.ball.v.z)
    return gap(p.pos, this.ball.p) > Math.max(1.6, speed * 0.3)
  }
  /** With the ball in the keeper's hands the whole side moves out, forwards furthest. */
  private pushUp(p: Footballer, target: V, urgency: number, ctx: TacticalContext) {
    const d = this.dir(p.team)
    const go = smooth((this.held - 0.15) / 0.8)
    const out = this.distance(1 - p.team, target.x)
    // Defenders open passing angles outside the area; the rest stay a stride onside.
    const back = p.role <= 4
    const line = Math.max(52, this.distance(1 - p.team, ctx.defLineX[1 - p.team]) - 1.2)
    const to = back ? Math.max(out, 20 + (p.role === 1 || p.role === 4 ? 9 : 0)) : Math.min(line, out + (p.role > 7 ? 18 : 13))
    target.x += d * (to - out) * go
    return Math.max(urgency, 1.02 * go)
  }
  /** The teammate whose run ends nearest to where a corner will drop, or -1. */
  private cornerRunner(taker: Footballer, drop: V) {
    let nearest = 7.5
    let id = -1
    for (const { p, target } of this.cornerRuns) {
      const far = Math.min(gap(target, drop), gap(p.pos, drop))
      if (p.team !== taker.team || p.sentOff || far >= nearest) continue
      nearest = far
      id = p.i
    }
    return id
  }
  /** Where a dropping cross comes through head height: a little short of where it would land. */
  private headingSpot(out: V) {
    const spot = this.passSpot!
    const x = spot.x - this.ball.p.x
    const z = spot.z - this.ball.p.z
    const far = Math.hypot(x, z)
    const back = Math.min(far, Math.hypot(this.ball.v.x, this.ball.v.z) * 0.235)
    return out.set(spot.x - (far > 0.1 ? (x / far) * back : 0), 0, spot.z - (far > 0.1 ? (z / far) * back : 0))
  }
  /** Where his feet have to be for a ball that comes through head height here: a head's length behind it. */
  private underIt(p: Footballer, spot: V, out: V) {
    const { x: vx, z: vz } = this.ball.v
    const speed = Math.max(1, Math.hypot(vx, vz))
    const aim = this.headAim(p, _headDir)
    const x = aim.x - vx / speed, z = aim.z - vz / speed
    const far = Math.max(0.2, Math.hypot(x, z)), brow = browAhead * sizeOf(p)
    return out.set(spot.x - (x / far) * brow, 0, spot.z - (z / far) * brow)
  }
  /** Gives every dangerous opponent a marker: the nearest free defender, who then keeps him. */
  private pickUp(team: number, presser: number) {
    const taken = new Set<number>([presser])
    if (!team && !this.auto) taken.add(this.control)
    const men = this.players
      .filter((q) => q.team !== team && q.role && !q.sentOff && q !== this.holder && this.distance(1 - team, q.pos.x) < 50)
      .sort((a, b) => this.distance(1 - team, a.pos.x) + Math.abs(a.pos.z) * 0.35 - this.distance(1 - team, b.pos.x) - Math.abs(b.pos.z) * 0.35)
    const before = this.marks.slice(team * 11, team * 11 + 11)
    this.marks.fill(-1, team * 11, team * 11 + 11)
    for (const man of men) {
      let best = 13, id = -1
      for (const p of this.players) {
        if (p.team !== team || !p.role || p.sentOff || taken.has(p.i)) continue
        const goalSide = (man.pos.x - p.pos.x) * this.dir(team) > -0.5
        const cost = gap(p.pos, man.pos) + (goalSide ? 0 : 3) + (p.role > 7 ? 5 : 0) - (before[p.role] === man.i ? 3 : 0)
        if (cost < best) {
          best = cost
          id = p.i
        }
      }
      if (id < 0) continue
      taken.add(id)
      this.marks[id] = man.i
    }
  }
  /**
   * Off the ball a defender stays goal-side of his man, a stride away in the box and looser further
   * out. While a corner is in the air both sides see their runs through instead of trotting home.
   */
  private markOrRun(p: Footballer, target: V, urgency: number, tightness: number, presser: number) {
    const corner = this.pending?.fromSet === 'Corner' || (this.time < this.cornerUntil && !this.holder)
    if (corner && p.team === this.kickerTeam) {
      const run = this.cornerRuns.find((c) => c.p === p)
      if (!run) return urgency
      // Whoever is best placed attacks the ball. The rest arrive around him for the second one.
      const spot = this.passSpot && !this.pending ? this.headingSpot(_markSpot) : null
      const first = spot && !this.cornerRuns.some((c) => c.p !== p && c.p.team === p.team && gap(c.p.pos, spot) < gap(p.pos, spot))
      // A well-read corner catches the runner leaving late.
      const late = this.time < this.cornerUntil && this.flight < (this.auto ? 0.92 : p.team ? 1.15 : 0.7) * this.cornerRead
      if (first && !late && gap(p.pos, spot) < 7) this.underIt(p, spot, target)
      else target.copy(run.target)
      return first ? 1.2 - 0.22 * this.cornerRead : 1.1
    }
    if (p.team === this.possession && !corner) return urgency
    if (!corner && this.time - this.marksAt > 0.3) {
      this.marksAt = this.time
      this.pickUp(p.team, presser)
    }
    const man = this.marks[p.i] < 0 ? null : this.players[this.marks[p.i]]
    if (!man || man.sentOff || (p.i === presser && !corner)) return urgency
    if (!corner && !this.holder && gap(p.pos, this.ball.p) < 5) return urgency
    const spot = corner && this.passSpot && !this.pending ? this.headingSpot(_markSpot) : null
    if (corner && spot && this.flight > 0.75 - 0.7 * this.cornerRead && gap(p.pos, spot) < 4.5 + 2 * this.cornerRead && (man.i === this.target || gap(p.pos, spot) < 1.8 + 1.6 * this.cornerRead)) {
      // It is coming to his man, so he goes for the ball, sooner or later as he has read it.
      this.underIt(p, spot, target)
      return 0.96 + 0.28 * this.cornerRead
    }
    const deep = this.distance(1 - p.team, man.pos.x)
    const tight = corner ? 1 : 1 - smooth((deep - 24) / 32)
    const goal = _markGoal.set(this.dir(p.team) > 0 ? 0 : 105, 0, 0).sub(man.pos).setY(0)
    if (goal.lengthSq() > 0.01) goal.normalize()
    const room = 0.95 + 2.6 * (1 - tight)
    const x = man.pos.x + goal.x * room + man.vel.x * 0.22
    const z = man.pos.z + goal.z * room + man.vel.z * 0.22 + cap((this.ball.p.z - man.pos.z) * 0.05, -0.6, 0.6)
    const keep = (p.team && !this.auto ? (0.35 + 0.6 * tightness) * (corner ? 1 : 1 - 0.55 * this.ease) : 0.8) * (0.4 + 0.6 * tight)
    target.x += (x - target.x) * keep
    target.z += (z - target.z) * keep
    // Anyone who has let his man go sprints to get back to him.
    const lost = smooth((gap(p.pos, man.pos) - 2.6) / 3.5) * tight
    return Math.max(urgency, 0.88 + (0.24 * tight + 0.16 * lost) * (p.team ? 1 - 0.5 * this.ease : 1))
  }
  /** An opponent close enough to the ball to win it if it runs loose. */
  private contested(p: Footballer, range: number) {
    for (const q of this.players)
      if (q.team !== p.team && !q.sentOff && !(q.stun > 0.3) && gap(q.pos, this.ball.p) < range) return true
    return false
  }
  private carry(h: number) {
    const p = this.holder,
      b = this.ball
    if (p.holding) {
      const full = Math.abs(p.recovery >= 0 ? p.saveReach : p.dive)
      const hands = _carryHands.copy(p.pos)
      let follow = 26
      if (full > 0.3) {
        // Caught at full stretch it stays in the gloves, comes down with him, is hugged on the turf and
        // rises with him.
        const high = p.recovery >= 0 ? p.saveHeight : p.height
        const up = p.recovery >= 0 ? riseAt(full, p.recovery) : 0
        const down = smooth((this.held - 0.14) / 0.3)
        const side = Math.sign(p.recovery >= 0 ? p.saveReach : p.dive)
        const out = MathUtils.lerp(MathUtils.lerp(diveStretch(high) * diveThrown(full), 0.44, down), 0, up) * side
        hands.addScaledVector(p.face, MathUtils.lerp(gloveAhead, 0.35, Math.max(down, up)))
        hands.x += p.face.z * out
        hands.z -= p.face.x * out
        hands.y = MathUtils.lerp(MathUtils.lerp(gloveHeight(high, full), 0.27, down), 1.14, up)
        follow = MathUtils.lerp(60, 26, down)
      } else {
        const rise = smooth(this.held / 0.35)
        // He tucks a stationary catch in. Starting to run leans his
        // chest forward, so the elbows need to open slightly as well.
        hands.addScaledVector(p.face, .36 + .102 * smooth((p.vel.length() - .3) / 2.5))
        if (full <= .14 && this.caught.y < .38) {
          // Allow for his shoulders leaning over the top of the ball
          // before he finishes the rise and tucks his elbows in.
          const cradle = smooth((this.held - .12) / .19) * (1 - smooth((this.held - .61) / .19))
          hands.addScaledVector(p.face, .063 * cradle)
        }
        hands.x += p.face.z * p.dive * 0.53
        hands.z -= p.face.x * p.dive * 0.53
        hands.y = MathUtils.lerp(p.height, 1.14, rise * (1 - Math.abs(p.dive)))
      }
      const met = _carryTo.copy(p.pos).add(this.caught)
      const off = met.distanceTo(hands)
      const bring = cap(off / 2.2, 0.22, 0.34)
      if (full <= .14 && this.caught.y < .38 && this.held < .5) {
        // The keeper has gathered on one knee. Keep the ball out in
        // front as he straightens. A changing distance-based duration
        // pulled it through his chin before his arms could fold.
        const lift = smooth(this.held / .5)
        hands.addScaledVector(p.face, .19 * (1 - lift))
        b.p.lerpVectors(met, hands, smooth(this.held / .34))
        b.p.y = MathUtils.lerp(met.y, 1.14, lift)
      } else if (this.held < bring) {
        // His hands stop it where it came to them, and then bring it in. It never jumps into them.
        b.p.lerpVectors(met, hands, smooth(this.held / bring))
      } else {
        // Damp the grip in the keeper's moving frame. Damping a world
        // point makes the ball trail the hands by speed / follow metres.
        if (full <= .3) b.p.addScaledVector(p.vel, h)
        b.p.lerp(hands, 1 - Math.exp(-h * follow))
      }
      b.p.x = cap(b.p.x, 0.12, 104.88)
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

    if (b.p.y > 0.5) {
      // The intended first touch aims for the next footfall. If the
      // receiver was sprinting and is now braking, that point can be
      // behind his moving chest. Resolve the closing normal speed at
      // the shirt, leaving the sideways component and gravity alone.
      // Use the start of the tick for both centres. The runner has
      // already advanced and could overtake a slow ball in one step.
      if (p.claim === 'chest' && p.trapHeight > 1 && this.time - p.claimAt < .48 && h > 0) {
        const x = b.p.x - p.pos.x + p.vel.x * h, z = b.p.z - p.pos.z + p.vel.z * h
        const r = Math.hypot(x, z)
        const radius = .46 * sizeOf(p)
        const nx = r > .01 ? x / r : p.face.x, nz = r > .01 ? z / r : p.face.z
        const separating = (b.v.x - p.vel.x) * nx + (b.v.z - p.vel.z) * nz
        const yieldSpeed = Math.min(1.55, (radius - r) / h)
        if (separating < yieldSpeed) {
          const impulse = yieldSpeed - separating
          b.v.x += impulse * nx
          b.v.z += impulse * nz
        }
      }
    } else if (speed < 0.7 && want < 0.6) {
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
      const straight = speed > 0.1 ? (p.vel.x * dir.x + p.vel.z * dir.z) / speed : 0
      // During a slalom the hips can still face straight while the
      // planted foot is already steering his velocity onto a new arc.
      const steer = manual && speed > 1.5 ? Math.abs(p.vel.z * p.ax - p.vel.x * p.az) / (speed * speed) : 0
      const curve = manual ? turning(speed, steer + Math.abs(p.turn), straight) : 0
      const cutting = manual && (straight < 0.86 || (want < 1 && speed > 2))
      const t = Math.max(cutting ? Math.min(left, 0.155) : left, 0.1)
      const ball = Math.max(0, v0 - 0.5 * this.touchDrag * t) * t
      const inv = v0 > 0.01 ? 1 / v0 : 0
      const advanced = manual ? h : 0
      const startX = p.pos.x - p.vel.x * advanced, startZ = p.pos.z - p.vel.z * advanced
      let missX = startX + (p.vel.x * 0.4 + p.wantX * 0.6) * t + dir.x * this.touchGap + dir.z * this.touchSide - (b.p.x + b.v.x * inv * ball)
      let missZ = startZ + (p.vel.z * 0.4 + p.wantZ * 0.6) * t + dir.z * this.touchGap - dir.x * this.touchSide - (b.p.z + b.v.z * inv * ball)
      // Already far enough in front, it only needs catching: correct its line, not its length.
      const short = missX * dir.x + missZ * dir.z
      // On a turn, a ball at the trailing foot is behind the new line
      // of travel. Distance by itself used to cancel the recovery touch.
      const ahead = (b.p.x - startX) * dir.x + (b.p.z - startZ) * dir.z
      if (manual && ahead > 0.8 && short > 0) {
        missX -= dir.x * short
        missZ -= dir.z * short
      }
      const miss = Math.hypot(missX, missZ)
      // Judge contact at the start of the same step as the rolling ball.
      // A long push or a cut must come within a boot's reach before the
      // next tap, even with no defender around.
      const inReach = manual ? Math.hypot(b.p.x - startX, b.p.z - startZ) < .84 + .04 * smooth((speed - 3) / 4)
        : spread < (sprinting ? 1.25 : 1.05)
      const free = !p.stun && b.p.y < 0.55
      // A change of direction can shorten a touch. Do not repeatedly
      // kick a ball that is already ahead of both feet on the same arc.
      const phase = p.cycle - tapPhase(speed)
      const step = 0.62 + 0.536 * Math.sqrt(speed)
      const atBoot = Math.abs(phase - Math.round(phase * 2) * 0.5) <= h * step * 0.56
      // On the first few strides the runner can gain speed faster than
      // predicted. Let the foot take the ball as it actually arrives.
      // A full stride projected on a straight can turn into a bend
      // before it ends. Use the other foot while the ball is in reach.
      const bend = curve > .48 && this.touchTime > .37
      const stepped = manual && atBoot && since > 0.14 && (left < 0.115 || bend) && spread < 0.81
      const retouch = miss > (sprinting ? 0.42 : 0.24) &&
        (!manual || (spread < 0.78 && (cutting ? atBoot || spread < 0.51 : left < 0.18 && atBoot)))
      const due = left <= (manual ? h * 0.5 : 0) || (since > 0.13 && this.touchSettle <= 0 && (retouch || stepped))
      if (free && due && inReach) {
        // Longer strides push it further. A touch lands on a foot strike, never mid-air.
        const rate = 0.62 + 0.536 * Math.sqrt(Math.max(speed, want * (manual ? 0.62 - 0.18 * smooth((want - 5) / 2) : 0.7)))
        const cycles = manual ? carryStride(speed, want, curve, cutting, this.contested(p, 2.4))
          : sprinting && speed > 6.3 ? 2 : 1
        const seconds = manual ? tapTime(p.cycle, Math.max(speed, want * 0.72), rate, cycles) : cap(cycles / rate, 0.3, 0.95)
        const roll = manual ? carryLead(speed, cycles, sprinting)
          : sprinting ? 0.1 + 0.062 * speed : 0.045 + 0.026 * speed
        this.touchGap = manual ? 0.403 + 0.005 * speed : 0.44 + 0.012 * speed
        this.touchDrag = (8 * roll) / (seconds * seconds)
        // Hurried, tired or heavy-footed touches stray a little. They are how the ball is lost.
        const strain = sprinting ? 0.055 + 0.06 * smooth((0.5 - p.energy) / 0.4) : 0.012
        const stray = (strain * wobble(p.cycle, p.i)) / this.traits(p).technique
        dir.set(dir.x - dir.z * stray, 0, dir.z + dir.x * stray)
        this.touch(p, dir, seconds, undefined, advanced)
        if (speed > 2.6 && this.time > this.nextStep) {
          this.nextStep = this.time + 0.2
          this.tickSounds.push('touch')
        }
      } else if (miss > 0.04) {
        // The leading foot shepherds small errors without stopping the roll.
        // A hard cut checks the outgoing speed before the next foot
        // plants. Spread that change over several steps of simulation.
        const help = Math.min(cutting ? 32 : sprinting ? 5 : 10, (2 * miss) / (t * t))
        b.v.x += (missX / miss) * help * h
        b.v.z += (missZ / miss) * help * h
      }
    }
    // Nobody runs away from their own dribble. As a turn opens the gap, the ball is dragged with them.
    if (spread > 1.2 && !p.stun && b.p.y < 0.6) {
      const nx = (b.p.x - p.pos.x) / spread
      const nz = (b.p.z - p.pos.z) / spread
      const away = (b.v.x - p.vel.x) * nx + (b.v.z - p.vel.z) * nz
      if (away > 0) {
        const grip = (manual ? 34 : 14) * smooth((spread - 1.2) / 0.35)
        const hold = Math.min(away, grip * h)
        b.v.x -= nx * hold
        b.v.z -= nz * hold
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
    // A running touch can hit the frame before the next swing. Sweep
    // from the actual previous centre, including the sideways boot
    // correction which is intentionally excluded from rollWithPlayer.
    const struckPost = resolveWoodworkCollision(b, _prevBallPos)
    if (struckPost) {
      this.lastImpactSpeed = b.v.length()
      this.tickSounds.push('post')
      this.postGrace = this.time + 0.55
      this.cancelInput()
    }
    // A touch that has run away belongs to whoever gets there first.
    // With nobody near enough to take it, it is still theirs to catch up with.
    if (struckPost || (p.role && (near > 3.6 || (near > 2.3 && this.contested(p, 3.2))))) {
      this.owner = -1
      this.played(p)
      this.kickerTeam = p.team
      this.target = -1
      this.intendedPass = this.shot = false
      // Let the rebound separate from the boot before the same player
      // can gather it. A teammate or defender can play it immediately.
      this.flight = struckPost ? 0.12 : 0.3
      this.passSpot = null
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
    const rise = this.wantsHeader(p) ? this.headIn : -1
    if (rise >= 0) {
      // Be under it as it comes down to head height, not where it would land.
      this.underIt(p, _markSpot.set(b.x + vel.x * rise * 0.97, 0, b.z + vel.z * rise * 0.97), _jockeyDest)
      wish.subVectors(_jockeyDest, p.pos).setY(0).multiplyScalar(5).clampLength(0, top * 1.05)
      return
    }
    const checking = this.toFeet && p.i === this.target && !p.team && !this.auto
    if ((this.pending && !checking) || speed < 1.5 || (!this.pending && b.y > 0.9) || vel.y > 1.5) {
      // A corner is met with the head. Anything else he lets come down.
      const crossed = spot && !this.pending && this.time < this.cornerUntil
      const dest = crossed ? this.underIt(p, this.headingSpot(_markSpot), _jockeyDest) : spot && gap(b, spot) > 1.3 ? spot : _intercept.copy(b).addScaledVector(this.ball.v, 0.12).setY(0)
      if (!spot && !this.pending && b.y > 0.9) {
        // Nobody aimed it at him: he goes to where it comes down, not to where it is now.
        const down = (vel.y + Math.sqrt(Math.max(0, vel.y * vel.y + 19.62 * (b.y - 0.8)))) / 9.81
        dest.set(b.x + vel.x * down, 0, b.z + vel.z * down)
      }
      wish.copy(dest).sub(p.pos).multiplyScalar(3.6).clampLength(0, top)
      return
    }
    const ux = vel.x / speed
    const uz = vel.z / speed
    const origin = this.pending?.spot ?? b
    const rx = p.pos.x - origin.x
    const rz = p.pos.z - origin.z
    const along = rx * ux + rz * uz
    if (checking && along > 0) {
      // Brake during the passer's backswing. Recover the line first, then
      // shorten the last stride so the ball arrives in front of the boot.
      // A marker on the shoulder will run through the passing lane at
      // full speed. Attack the line, then leave time for a cushioning step.
      let nearest = 4.8
      for (const q of this.players) {
        if (q.team === p.team || q.sentOff || q.stun > .3) continue
        nearest = Math.min(nearest, gap(q.pos, p.pos))
      }
      const race = smooth((4.8 - nearest) / 3.2)
      const check = Math.min(3.55 + race * 2.85, Math.max(0, along - .48) * (.89 + race * .35))
      wish.set((ux * along - rx) * 4.6 - ux * check, 0, (uz * along - rz) * 4.6 - uz * check)
        .clampLength(0, top)
      return
    }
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
  /** The pass that found his head was a completed one. */
  private creditPass(p: Footballer) {
    if (!this.intendedPass || this.kickerTeam !== p.team || p.i === this.lastTouch || this.prevPasser < 0) return
    this.stats[p.team].completed++
    this.playerMetrics[this.prevPasser].passesCompleted++
    this.assistCandidate = this.prevPasser
    this.assistTeam = p.team
    this.assistTime = this.time
  }
  private markHeader() {
    this.toFeet = false
    this.headerRun = this.time - this.headerAt < 2.2 ? this.headerRun + 1 : 1
    this.headerAt = this.time
    this.headerFrom.copy(this.ball.p)
  }
  /**
   * A header has to get away from the group before anybody else can head it. Two rivals side by side
   * would otherwise nod it back and forth on the spot. After three in a row it is allowed to drop.
   */
  private get headerBusy() {
    const since = this.time - this.headerAt
    if (since < 0 || since > 2.2) return false
    return this.headerRun >= 3 || (since < 0.9 && gap(this.ball.p, this.headerFrom) < 1.6)
  }
  /** The ball is on his forehead. What he does with it depends on where he is and who is with him. */
  private headIt(actor: Footballer, contested: boolean) {
    const { p, v: vel } = this.ball
    if (this.offside.has(actor.i)) {
      this.giveOffside(actor)
      return
    }
    if (this.wantsHeader(actor)) {
      this.headBall(actor)
      return
    }
    // From a cross or a corner it goes at goal.
    if (
      this.distance(actor.team, p.x) < 14.5 &&
      Math.abs(p.z) < 11.5 &&
      ((actor.team === 0 && this.kickerTeam === 0 && this.ease > 0 && this.time < this.cornerUntil) ||
        ((actor.team === 1 || this.auto) && actor.team === this.kickerTeam && this.flight > 0.35))
    ) {
      this.executeHeaderOnGoal(actor)
      return
    }
    const home = this.distance(1 - actor.team, p.x) < 18.5 && Math.abs(p.z) < 21.5
    if (actor.i === this.target && !contested && !home) {
      this.headDown(actor)
      return
    }
    const opponent = actor.team !== this.kickerTeam
    const aim = this.headAim(actor, _flyAway)
    if (!opponent) this.creditPass(actor)
    // Down to a friend in the open, if there is one in front of him. Your own man only does that when you ask.
    const mate = home || (actor.i === this.control && !this.auto) ? null : this.nodTo(actor)
    const { strength } = this.traits(actor)
    if (home && contested) vel.copy(aim).multiplyScalar(11.5 + 2.2 * strength).setY(4.6 + 0.6 * strength)
    else if (home) vel.multiplyScalar(0.24).addScaledVector(aim, 5.2).setY(2.1)
    else if (mate) {
      const x = mate.pos.x + mate.vel.x * 0.7 - p.x, z = mate.pos.z + mate.vel.z * 0.7 - p.z
      const far = Math.max(1, Math.hypot(x, z)), pace = cap(far / 0.85, 4, 9)
      vel.set((x / far) * pace, cap(4.6 * (far / pace) - (p.y - 0.4) / Math.max(0.4, far / pace), 0.2, 3.4), (z / far) * pace)
    } else if (contested) vel.copy(aim).multiplyScalar(6.4 + strength).setY(2.2)
    else vel.multiplyScalar(opponent ? 0.24 : 0.18).addScaledVector(aim, opponent ? 2.6 : 1.7).setY(0.3)
    actor.header = 0
    this.played(actor)
    this.possession = actor.team
    if (opponent) {
      this.kickerTeam = actor.team
      this.playerMetrics[actor.i].tackles++
    }
    if (opponent || home) this.assistCandidate = this.assistTeam = -1
    this.intendedPass = false
    this.shot = false
    this.flight = 0
    this.bend = 0
    clearSpin(this.ballSpin)
    this.cancelInput()
    this.target = -1
    this.passSpot = null
    this.lastKickSpeed = vel.length()
    this.markHeader()
    this.cornerUntil = this.marksAt = -1
    if (mate) {
      // A pass like any other: it counts, and so does the goal that comes of it.
      this.prevPasser = actor.i
      this.lastPassTime = this.time
      this.intendedPass = true
      this.stats[actor.team].passes++
      this.target = mate.i
      this.passSpot = new V(p.x + (vel.x / 9.81) * (vel.y + Math.sqrt(vel.y * vel.y + 19.62 * p.y)), 0, p.z + (vel.z / 9.81) * (vel.y + Math.sqrt(vel.y * vel.y + 19.62 * p.y)))
    }
    this.tickSounds.push('header')
  }
  /** A friend in the open whom he can nod it down to. */
  private nodTo(p: Footballer) {
    let best: Footballer | null = null, most = 0
    for (const q of this.players) {
      if (q.team !== p.team || q === p || !q.role || q.sentOff || q.stun > 0.1 || this.isOffside(q, this.ball.p)) continue
      const far = gap(q.pos, p.pos)
      if (far < 3.5 || far > 12.5) continue
      const facing = ((q.pos.x - p.pos.x) * p.face.x + (q.pos.z - p.pos.z) * p.face.z) / far
      if (facing < 0.1) continue
      let free = 5
      for (const o of this.players) if (o.team !== p.team && o.role && !o.sentOff) free = Math.min(free, gap(o.pos, q.pos))
      const worth = free + 1.5 * facing - 0.12 * far
      if (free > 1.8 && worth > most) {
        most = worth
        best = q
      }
    }
    return best
  }
  /** Meant for him and nobody near him: he heads it on into his own path and goes after it. */
  private headDown(p: Footballer) {
    const b = this.ball
    const steered = p.i === this.control && !this.auto && Math.hypot(this.lastInput.x, this.lastInput.z) > 0.25
    if (steered) _headDir.set(this.lastInput.x, 0, this.lastInput.z)
    else if (p.vel.lengthSq() > 1.4) _headDir.copy(p.vel)
    else _headDir.copy(p.face)
    _headDir.setY(0).normalize()
    this.creditPass(p)
    b.v.copy(_headDir).multiplyScalar(2.6).addScaledVector(p.vel, 0.45).setY(0.9)
    p.header = 0
    this.played(p)
    this.possession = this.kickerTeam = p.team
    this.shot = this.intendedPass = false
    this.flight = this.bend = 0
    clearSpin(this.ballSpin)
    this.target = p.i
    this.passSpot = new V(b.p.x + b.v.x * 0.72, 0, b.p.z + b.v.z * 0.72)
    this.lastKickSpeed = b.v.length()
    this.markHeader()
    this.tickSounds.push('header')
  }
  /** Head it the way you asked: at goal, to a teammate, or up and away. */
  private headBall(p: Footballer) {
    const order = this.firstTouch
    const b = this.ball
    const d = this.dir(p.team)
    if ((!order || order.action === 'shot') && this.distance(p.team, b.p.x) < 19 && Math.abs(b.p.z) < 15) {
      this.executeHeaderOnGoal(p)
      return
    }
    const away = order?.action === 'lob' || !order || order.action === 'shot'
    const dir = _headDir.copy(order?.aimed && order.action !== 'shot' ? order.dir : _inputVec.set(d, 0, -p.pos.z * 0.02)).setY(0).normalize()
    // A clearance never goes back towards your own goal.
    if (away && dir.x * d < 0.25) {
      dir.x = d * 0.65
      dir.normalize()
    }
    let mate = away ? -1 : this.receiver(p, dir, 'pass', false, order!.power)
    if (mate >= 0 && gap(this.players[mate].pos, p.pos) > 15) mate = -1
    const to = _headTo
    this.creditPass(p)
    if (mate >= 0) to.copy(this.players[mate].pos).addScaledVector(this.players[mate].vel, 0.55)
    else to.copy(p.pos).addScaledVector(dir, away ? 17 : 8)
    const x = to.x - b.p.x
    const z = to.z - b.p.z
    const far = Math.max(1, Math.hypot(x, z))
    const reach = Math.min(far, away ? 19 : 15)
    const time = away ? 1.45 : cap(reach / 11, 0.42, 1.15)
    b.v.set((x / far) * (reach / time) * 1.04, (0.25 - b.p.y) / time + 4.9 * time, (z / far) * (reach / time) * 1.04)
    p.header = 0
    this.played(p)
    if (!away) this.stats[p.team].passes++
    this.prevPasser = this.lastTouch = p.i
    this.lastPassTime = this.time
    this.markHeader()
    this.kickerTeam = this.possession = p.team
    this.lastKickSpeed = b.v.length()
    this.firstTouch = null
    this.charge = -1
    this.shot = false
    this.flight = 0
    this.bend = 0
    clearSpin(this.ballSpin)
    this.intendedPass = mate >= 0
    this.target = mate
    this.passSpot = mate >= 0 ? to.clone().setY(0) : null
    this.cornerUntil = this.marksAt = -1
    this.tickSounds.push('header')
    if (mate >= 0) {
      this.passStickX = this.lastInput.x
      this.passStickZ = this.lastInput.z
      this.stickFree = Math.hypot(this.passStickX, this.passStickZ) < 0.2
      this.control = mate
      this.switchTime = 0.85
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
    const humanHeader = !this.auto && !actor.team && actor.i === this.control
    const hdrProfile = difficultyProfile(this.difficulty, actor.team, this.auto)
    const cornerSide = humanHeader
      ? Math.sign(this.aim || this.lastInput.z || -oppGK.pos.z || 1)
      : oppGK && Math.abs(oppGK.pos.z) > 0.35
        ? -Math.sign(oppGK.pos.z)
        : -Math.sign(p.z || 1)
    // Ask for the shot and he picks his corner. Left alone he only gets something on it.
    const asked = humanHeader && (this.firstTouch?.action === 'shot' || this.charge >= 0)
    const glance = actor.team === 0 && !this.auto && !asked
    const hdrScatter = glance ? 3.4 : humanHeader ? (this.time < this.cornerUntil ? 1.5 : 0.45) : hdrProfile.shotScatter * 1.15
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
          cornerSide * (glance ? 0.4 : humanHeader ? 2.4 : 1.95) +
            Math.sin(this.time * 17.3 + actor.i * 2.7 + this.variation) * hdrScatter,
          glance ? -5 : -4.2,
          glance ? 5 : 4.2,
        )
    const aimPt = v(goalX, aimZ)
    const headerSpeed = (glance ? 9.6 : 11.4) + 2.6 * this.traits(actor).strength
    const duration = dragFlightTime(Math.max(2, gap(aimPt, p)), headerSpeed)
    const targetH = flHeader
      ? flHeader.targetH
      : cap(0.42 + Math.abs(Math.sin(actor.i * 2.1 + this.time)) * 1.35, 0.35, 2.2)
    const dirToGoal = aimPt.sub(p).setY(0).normalize()
    vel.copy(dirToGoal).multiplyScalar(headerSpeed)
    vel.y = (targetH - p.y) / duration + 4.75 * duration
    actor.header = 0
    this.creditPass(actor)
    this.played(actor)
    this.lastShot = { by: actor.i, at: this.time, end: '', other: -1 }
    this.shot = true
    this.star = false
    this.intendedPass = false
    this.lastTouch = actor.i
    this.kickerTeam = actor.team
    this.flight = 0
    this.bend = 0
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
    this.markHeader()
    this.cornerUntil = this.marksAt = -1
    this.tickSounds.push('header')
  }
  /** Men the ball goes by: the taker of a restart, those beside a keeper letting go, and an offside man it is not meant for. */
  private barred(p: Footballer) {
    if (p.i === this.setTaker && this.time - this.strikeAt < 1.7) return true
    if (this.time < this.spared.until && p.team !== this.spared.team && gap(p.pos, this.ball.p) < 4) return true
    return Boolean(this.variation) && this.offside.has(p.i) && p.i !== this.target && p.i !== this.control &&
      gap(p.pos, this.ball.p) > 0.34 && this.ball.v.lengthSq() > 16
  }
  private fly(h: number) {
    const b = this.ball
    this.flight += h
    if (this.setTaker >= 0 && this.setTaker === this.control && !this.auto && this.target < 0 && !this.shot && this.flight > 0.35) {
      // You cannot play your own restart twice, so the nearest team-mate is yours.
      this.control = this.nearest(0, this.passSpot ?? b.p, this.setTaker)
      this.switchTime = 0.85
    }
    _flyFrom.copy(b.p)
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
        if (this.shot || this.time - this.lastShot.at < 1.5) {
          this.lastShot.end = 'post'
          this.reactToPost(this.lastShot.by)
        }
        if (this.lastTouch >= 0 && !this.scenes) {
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
      if (b.p.x < -R || b.p.x > 105 + R || Math.abs(b.p.z) > 34 + R) break
    }
    if (bounced) this.headerRun = 0
    if (bounced && maxBounceImpact > 1.7) {
      this.lastBounceSpeed = maxBounceImpact
      this.lastImpactSpeed = maxBounceImpact
      this.tickSounds.push('bounce')
    }
    this.bend = this.ballSpin.side
    const { p, v: vel } = b
    // In a duel the drawn gloves and body decide, not the usual reach.
    const met = this.duel ? this.duel.meets(this.players[0], p) : null
    if (this.boundary(_prevBallPos)) return
    // A missed pass becomes loose as it passes its intended landing point.
    if (
      this.passSpot &&
      p.y < 1.4 &&
      (this.passSpot.x - p.x) * vel.x + (this.passSpot.z - p.z) * vel.z < -1
    ) {
      this.cancelInput()
      this.passSpot = null
      this.target = -1
    }
    const busy = this.headerBusy
    if (this.headers(h) || this.firstTime()) return
    if (!this.shot) {
      this.readHigh()
      if (this.target >= 0) this.foresee(this.players[this.target])
      else if (this.striker >= 0) this.foresee(this.active)
      if (this.claimer >= 0 && this.claimer !== this.target) this.foresee(this.players[this.claimer])
    }
    this.braceFor(this.ball.p, this.ball.v)
    let next = -1, nextReach = 0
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
    for (let ni = 0; ni < _flyNearby.length; ni++) {
      const actor = _flyNearby[ni]
      if (this.barred(actor)) continue
      if (
        (busy && actor.role > 0 && p.y > 1.2) ||
        actor.stun > 0.01 ||
        this.time - actor.kick < 0.2 ||
        (actor.i === this.lastTouch && this.flight < 0.26)
      )
        continue
      const dist = Math.sqrt(_flyNearbyDist[ni]),
        gk =
          !actor.role &&
          actor.i !== this.noHands &&
          this.distance(actor.team, p.x) > 88.5 &&
          Math.abs(p.z) < 20.16
      const d = this.dir(actor.team)
      const reaching = (p.z - actor.pos.z) * -d * actor.dive > 0 ? Math.abs(actor.dive) : 0
      const overhead = cap((actor.height - 1.65) / 0.5, 0, 1)
      const longShot =
        gk && this.shot ? smooth((this.distance(1 - actor.team, this.shotOrigin.x) - 14.2) / 5.5) : 0
      // Test the incoming segment at the glove plane. At 29 m/s the
      // ball travels more than two diameters per tick. A simple distance
      // threshold allowed a parry a hand's width ahead of the gloves.
      const shotPlane = gloveAhead + R
      const ahead = (p.x - actor.pos.x) * d
      const from = (_flyFrom.x - actor.pos.x) * d
      const sweep = gk && this.shot && met === null && from > shotPlane && ahead <= shotPlane
      const t = sweep ? (from - shotPlane) / (from - ahead) : 1
      const saveDist = sweep ? Math.hypot(shotPlane, MathUtils.lerp(_flyFrom.z, p.z, t) - actor.pos.z) : dist
      const saveHigh = sweep ? MathUtils.lerp(_flyFrom.y, p.y, t) : p.y
      const pastKeeper =
        (p.x - actor.pos.x) * -d > 0.38 || ((p.x - actor.pos.x) * -d > 0.22 && p.y > 1.85)
      const floored = gk && actor.recovery >= 0 && riseAt(Math.abs(actor.saveReach), actor.recovery) < 0.45
      if (
        gk &&
        // A rebound off the post can come back under an airborne
        // keeper. He cannot gather it behind his back in mid-dive.
        (!floored || (dist < 0.62 && p.y < 0.7 && ahead > 0.08 &&
          (Math.abs(actor.saveReach) < 0.45 || actor.recovery * riseSeconds(Math.abs(actor.saveReach)) > 0.22))) &&
        (met ??
          ((sweep || !pastKeeper) &&
            // A shot is saved where the gloves are, not a metre before it gets to them.
            (!this.shot || ahead <= shotPlane) &&
            saveDist < 0.66 + reaching * (0.56 + 0.13 * longShot) &&
            saveHigh < 1.96 + (0.35 + 0.12 * longShot) * Math.max(reaching, overhead)))
      ) {
        if (sweep) p.lerpVectors(_flyFrom, p, t)
        actor.height = cap(p.y, 0.2, 2.3)
        if (actor.height < 0.52 && !actor.dive)
          actor.dive = (Math.sign((p.z - actor.pos.z) * -d) || 1) * 0.22
        const speed = vel.length()
        const onTarget = this.shot && actor.team !== this.kickerTeam &&
          headingIn(this.ball, this.ballSpin, this.surface, -d)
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
        this.savedAt = this.time
        this.lastImpactSpeed = speed
        // Firm shots are not always held, least of all with a wet ball.
        const ground = feel[this.surface].weather
        // One draw per shot. The last few milliseconds and the rounded
        // speed at the end of a display frame must not decide a spill.
        const handling = wobble(this.variation + this.stats[this.kickerTeam].shots, actor.i + shooterId * 0.13)
        const slips = speed > 11 && wasShot &&
          (handling + 1) / 2 < (ground === 'rain' ? 0.32 : ground === 'snow' ? 0.22 : 0.12)
        // At full stretch, or hurried from close range, he can only push it away.
        // A cross with men on top of him is punched, not caught.
        const punch = !wasShot && Boolean(this.variation) && p.y > 1.7 && actor.i !== this.lastTouch &&
          (this.closest(1 - actor.team, actor.pos, 1.35) >= 0 || (ground === 'rain' && this.roll() < 0.4))
        const isParry = punch || slips || (speed > 16 &&
          (saveDist > 0.9 || speed > 23 || reaching > 0.44 || (this.flight < 0.75 && saveDist > 0.4)))
        if (speed > 9) this.tickSounds.push(!wasShot && !isParry ? 'claim' : 'save')
        actor.diveDue = 9
        this.touchedBy(actor.i)
        if (wasShot && actor.team !== this.kickerTeam) {
          this.lastShot.end = 'save'
          this.lastShot.other = actor.i
          this.reactToSave(actor, shooterId, !isParry)
        }
        this.saveKind = isParry ? 'palm' : 'catch'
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
          // A hand on an on-target strike that still goes in isn't a save.
          this.redirected = onTarget ? { by: actor.i, keeper: true } : null
          // Prefer the less crowded side for a rebound back into play.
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
          // At full stretch a tip runs off the outside of the palm. Its
          // direction follows the dive, not the side with fewer forwards.
          // Project with that signed direction. An absolute distance used
          // to turn a cross-goal push into an apparently safe corner.
          const lineGap = this.distance(1 - actor.team, p.x)
          const outward = Math.sign(p.z - actor.pos.z)
          const wide = reaching > 0.45 && lineGap > 0 && outward * p.z >= 0 &&
            outward * p.z + lateral * lineGap / 3.7 > 4.25
          if (wide) side = outward
          vel.set(d * (wide ? -3.7 : 5.4), 2.5, side * lateral)
          if (this.variation) {
            // How it comes off the gloves depends on where, how hard and how cleanly it hit them.
            const r = this.roll()
            if (punch) {
              this.saveKind = 'punch'
              vel.set(d * (8 + 2.5 * r), 5 + r, (Math.sign(p.z) || (r < 0.5 ? -1 : 1)) * (2.5 + 4 * r))
            } else if (wasShot && p.y > 1.85 && lineGap > 0.12 && lineGap < 2.2 && speed > 15 && r < 0.75) {
              const t = Math.max(0.14, lineGap / 7)
              this.saveKind = 'tip'
              // Leave enough flight time to clear the bar even at the goal line.
              vel.set(-d * lineGap / t, (2.44 + 0.34 - p.y) / t + 4.9 * t, vel.z * 0.22)
            } else if (wide) {
              this.saveKind = 'tip'
              vel.multiplyScalar(0.88 + 0.3 * r)
            } else if (slips) {
              // Out of his grasp: it drops in front of him and is anybody's.
              this.saveKind = 'spill'
              vel.set(d * (2 + 2 * r), 1 + r, side * (1.4 + 2.2 * this.roll()))
              if (this.duel) vel.setLength(Math.max(5.6, vel.length()))
            } else if (Math.abs(p.z - actor.pos.z) < 0.32 && speed > 23) {
              this.saveKind = 'block'
              vel.set(d * (3.6 + 3 * r), 1.5 + r, side * (1 + 3 * this.roll()))
              if (this.duel) vel.setLength(Math.max(5.6, vel.length()))
            } else {
              const angle = 0.5 + 0.75 * this.roll()
              const pace = 6.2 + 0.2 * speed * (0.7 + 0.6 * r)
              vel.set(d * pace * Math.cos(angle), 1.3 + 2.4 * r, side * pace * Math.sin(angle))
            }
          }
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
          if (!onTarget) {
            this.assistCandidate = -1
            this.assistTeam = -1
          }
          return
        }
        this.take(actor, true)
        return
      }
      const facingBall = ((p.x - actor.pos.x) * actor.face.x +
        (p.z - actor.pos.z) * actor.face.z) / Math.max(0.01, dist)
      // Below Pro your side reads a loose pass a little sooner and theirs a little later.
      const read = actor.team === this.kickerTeam ? 0 : (actor.team ? -0.2 : 0.3) * this.ease
      const reach = 0.87 + 0.12 * facingBall + (actor.i === this.target ? 0.09 : 0) + read
      if (
        !gk &&
        !this.shot &&
        // Anything higher is met with the head, when and where headers() says, or it goes over him.
        p.y < chestHeight &&
        dist < (actor.i === this.claimer ? reach + 0.35 : reach) &&
        (next < 0 || (actor.i === this.claimer && dist < nextReach + 0.15))
      ) {
        next = actor.i
        nextReach = dist
      }
      if (
        !gk &&
        this.shot &&
        p.y < 1.75 + actor.pos.y &&
        (!actor.wall || p.y + R > actor.pos.y)
      ) {
        const speed = vel.length()
        // The reaching shin, shoulder and head have different depths.
        // Blind-side deflections only get the width of the body itself.
        // Decide which side was struck from the incoming ray. A fast
        // shot can cross the defender within one tick, inverting a test
        // that only uses the ball position at the end of that tick.
        const planar = Math.max(.01, Math.hypot(vel.x, vel.z))
        const front = -(vel.x * actor.face.x + vel.z * actor.face.z) / planar
        const alert = front > .22 && !actor.wall
        const high = .5 * (_flyFrom.y + p.y) - actor.pos.y
        const wide = Math.sqrt(Math.max(0, 1 - front * front))
        const size = sizeOf(actor)
        let radius = .245 + .067 * wide, forward = .055 * size
        if (high > 1.52 * size) {
          radius = .206
          forward = (alert ? .143 : .081) * size
        } else if (high > 1.05 * size) {
          radius = (.282 + .075 * wide) * size
          forward = (alert ? .151 : .073) * size
        } else if (alert) {
          radius = speed > 13 && high > .42 ? thighBlock : .41
          forward = 0
        } else if (high < .46) {
          radius = .252
          forward = .021
        }
        const surface = this.deflectors[actor.i]
        const contact = surface?.sweep(_flyFrom, p, actor.pos, this.time, h)
        const u = contact ?? this.within(actor, radius, forward)
        if (u < 0) continue
        // It comes off him where it met him. A hard shot would be through him by the end of the step.
        p.lerpVectors(_flyFrom, p, u)
        if (speed > 13 && !this.offside.has(actor.i)) {
          if (contact !== undefined) surface!.stop(this.time)
          this.redirected = actor.team !== this.kickerTeam &&
            headingIn(this.ball, this.ballSpin, this.surface, this.dir(this.kickerTeam))
            ? { by: actor.i, keeper: false } : null
          this.impactAt = this.time
          this.impactPower = cap(speed / 44, .28, .7)
          // A glancing block carries sideways. Give the kicker time to finish
          // the follow-through before they can collect the rebound.
          const across = (p.z - actor.pos.z) * vel.x - (p.x - actor.pos.x) * vel.z
          const deflection = cap(across / (speed * 0.43), -1, 1)
          const vx = vel.x,
            vz = vel.z
          const normal = contact !== undefined ? surface?.normal : undefined
          const into = normal ? vel.dot(normal) - actor.vel.dot(normal) : 0
          if (normal && into < -.1) {
            // In the moving defender's frame, a glancing shot keeps
            // more of its tangential speed. A square hit loses most
            // of it into the shirt. A boot returns more than a torso.
            const rebound = p.y < .28 ? .48 : p.y > 1.5 ? .39 : .31
            vel.sub(actor.vel).multiplyScalar(.68).addScaledVector(normal, -(.68 + rebound) * into).add(actor.vel)
            vel.clampLength(0, .86 * speed)
            if (p.y < R + .02 && vel.y < 0) vel.y *= -.48
          } else {
            vel.set(
              -.31 * vx - .46 * deflection * vz,
              1.8 + 1.3 * Math.abs(deflection),
              -.31 * vz + .46 * deflection * vx,
            )
          }
          this.shot = false
          this.played(actor, actor.team === this.kickerTeam)
          this.lastShot.end = 'block'
          this.lastShot.other = actor.i
          const side = (p.x - actor.pos.x) * actor.face.z - (p.z - actor.pos.z) * actor.face.x
          if (!alert) actor.blockSide = 0
          else if (Math.abs(side) > .105 || !actor.blockSide || Math.abs(actor.blockAt - this.time) > .1)
            actor.blockSide = side > 0 ? -1 : 1
          actor.blockAt = this.time
          if (speed > 18) actor.stun = Math.max(actor.stun, 0.18)
          this.reactToBlock(actor)
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.lastImpactSpeed = speed
          if (actor.team !== this.kickerTeam) this.playerMetrics[actor.i].tackles++
          this.tickSounds.push('impact')
        } else this.take(actor)
        return
      }
    }
    this.claimer = next
    if (next >= 0) {
      const actor = this.players[next]
      const read = actor.team === this.kickerTeam ? 0 : (actor.team ? -0.2 : 0.3) * this.ease
      if (this.meets(actor, h, stretchAhead + 0.3 * read)) {
        const speed = vel.length()
        if ((this.blindSide || (this.stretched && actor.team !== this.kickerTeam && actor.i !== this.target && speed > deflectionSpeed)) &&
            !this.offside.has(actor.i)) {
          // Stretched edge-of-reach deflection on a fierce pass creates natural loose second balls.
          const away = _flyAway.copy(p).sub(actor.pos).setY(0)
          if (away.lengthSq() < 1e-4) away.set(-vel.x, 0, -vel.z)
          away.normalize()
          if (this.blindSide) {
            // Damping the rebound in world coordinates can make the
            // runner overtake his own deflection. Keep the outward
            // component in his frame while the tangential speed falls.
            const runner = actor.vel.dot(away)
            const into = Math.min(0, vel.dot(away) - runner)
            vel.addScaledVector(away, -1.33 * into).multiplyScalar(.58)
            if (runner > 0) vel.addScaledVector(away, .42 * runner)
            actor.claim = ''
          } else vel.multiplyScalar(.32).addScaledVector(away, 3.4).setY(1.25)
          this.played(actor, false)
          actor.blockAt = this.time
          this.kickerTeam = actor.team
          this.assistCandidate = -1
          this.assistTeam = -1
          this.intendedPass = false
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.cancelInput()
          this.target = this.claimer = -1
          this.passSpot = null
          if (!this.blindSide) this.playerMetrics[actor.i].tackles++
          this.tickSounds.push('touch')
        } else this.take(actor)
        return
      }
    }
    // The pass has come to nothing. An order for the loose ball itself still stands.
    if (this.flight > 1.75 && vel.length() < 8 && (this.target >= 0 || this.passSpot || this.shot)) {
      this.cancelInput()
      this.target = -1
      this.passSpot = null
      this.shot = false
    }
  }
  private boundary(from: V) {
    const result = crossLine(from, this.ball.p, _crossing)
    if (!result) return false
    const b = _crossing, team = this.players[this.lastTouch].team
    if (result === 'side') {
      this.stop('Throw-in', 1 - team, cap(b.x, 1, 104), Math.sign(b.z) * 34, 'side', this.lastTouch, this.target)
      return true
    }
    const right = b.x > 52.5,
      attack = this.dir(0) === (right ? 1 : -1) ? 0 : 1
    const inside = result === 'goal'
    // Straight in from a throw-in or an indirect kick it does not count, nor into your own goal from any restart.
    if (inside && this.direct && this.setTaker >= 0 && (attack !== team || this.direct === 'Throw-in' || this.direct === 'Offside')) {
      if (attack !== team) this.stop('Corner', attack, right ? 104.7 : 0.3, Math.sign(b.z || 1) * 33.67, 'line')
      else this.stop('Goal kick', 1 - attack, right ? 99.5 : 5.5, Math.sign(b.z || 1) * 6, 'line', this.lastTouch, -1, 'Not direct from there')
      return true
    }
    if (inside) {
      this.phase = 'goal'
      this.timer = 0
      this.pending = null
      this.charge = -1
      this.netHit = false
      const redirect = this.redirected?.by === this.lastTouch &&
        this.lastShot.by >= 0 && this.players[this.lastShot.by].team === attack ? this.redirected : null
      const ownGoal = attack !== team && !redirect
      this.scoredBy = redirect ? this.lastShot.by : ownGoal ? this.nearest(attack, b) : this.lastTouch
      this.celebrationStyle =
        (((Math.floor(this.variation * 4) + this.scoreLog.length + this.scoredBy) % 5) + 5) % 5
      this.goalSide = right ? 1 : -1
      this.hit.copy(b)
      this.stats[attack].goals++
      this.lost += 0.8
      for (const p of this.players) p.mood = ''
      this.chooseCelebrationRun()
      this.castGoal()
      const recorded = this.shotSpeedMps > 0 && this.lastShot.by === this.scoredBy
      if (redirect?.keeper) {
        // Contact provisionally credited the shot on target. Count it just
        // once, and undo the apparent save if that same ball has gone in.
        this.stats[team].saves--
        this.playerMetrics[redirect.by].saves--
      } else if (!ownGoal) {
        // A cross can find the far corner, or a dribble cross the line.
        if (!recorded) {
          this.stats[attack].shots++
          if (this.intendedPass && this.stats[attack].passes > this.stats[attack].completed)
            this.stats[attack].passes--
        }
        this.stats[attack].target++
      }
      const speedMps = recorded ? this.shotSpeedMps : this.ball.v.length()
      const speedKmh = Math.round(speedMps * 3.6)
      const goalSpot = v(right ? 105 : 0, b.z)
      const distanceM =
        Math.round(
          Math.max(
            1,
            recorded
              ? gap(this.shotOrigin, goalSpot)
              : gap(this.players[this.scoredBy].pos, goalSpot),
          ) * 10,
        ) / 10
      const shotType: ShotType = recorded ? this.shotType : 'normal'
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
                    : recorded && distanceM >= 23 && speedKmh >= 85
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
        if (!redirect?.keeper) this.playerMetrics[this.scoredBy].shotsOnTarget++
      }
      if (hasAssist && this.assistCandidate < this.playerMetrics.length) {
        this.playerMetrics[this.assistCandidate].assists++
      }
      this.shotSpeedMps = 0
      this.assistCandidate = -1
      this.assistTeam = -1
      this.scoreLog.push({
        team: attack,
        name: ownGoal ? this.players[this.lastTouch].name + ' (OG)' : this.players[this.scoredBy].name,
        minute: Math.ceil(this.clock / 60),
        extra: this.stoppageSeconds > 0 ? Math.ceil(this.stoppageSeconds / 60) : 0,
        speedKmh,
        distanceM,
        shotType,
        assist,
        badge,
      })
      this.tickSounds.push('goal')
    } else {
      let closeness = 0
      if (this.shot && Math.abs(b.z) < 6.4 && b.y < 3.9) {
        const missDist = Math.hypot(Math.max(0, Math.abs(b.z) - 3.66), Math.max(0, b.y - 2.44))
        this.lastNearMissCloseness = closeness = cap(1 - missDist / 2.2, 0.2, 1)
        this.tickSounds.push('nearmiss')
        if (this.lastTouch >= 0 && !this.scenes) {
          this.emotePlayer = this.lastTouch
          this.emoteKind = 1
          this.emoteAt = this.time
        }
      }
      const shot = this.lastShot
      const recent = shot.by >= 0 && this.time - shot.at < 3.2 && this.players[shot.by].team === attack
      const cause: DeadCause = !recent ? 'line' : shot.end || (closeness > 0.45 ? 'near' : 'wide')
      const by = recent ? shot.by : this.lastTouch
      const other = recent ? (1 - attack) * 11 : this.target
      if (team === attack) this.stop('Goal kick', 1 - attack, right ? 99.5 : 5.5, (Math.sign(b.z) || 1) * 6, cause, by, other)
      else this.stop('Corner', attack, right ? 104.7 : 0.3, (Math.sign(b.z) || 1) * 33.67, cause, by, other)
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
    // The net gives, takes the pace off the ball and lets it drop. src/netShape.ts draws the same net.
    const preNetSpeed = b.v.length()
    const touchedNet = catchBall(b.p, b.v, this.goalSide > 0 ? 1 : -1, h)
    if (touchedNet && !this.netHit) {
      this.netHit = true
      this.lastNetSpeed = preNetSpeed
      this.lastImpactSpeed = preNetSpeed
      this.tickSounds.push('net')
    }
    b.v.x *= Math.exp(-h * 1.6)
    b.v.z *= Math.exp(-h * 2.1)
    if (b.p.y <= R + 1e-5) {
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
      // Whoever was in the air when it went in comes down first.
      if (p.pos.y > 0) p.pos.y = Math.max(0, p.pos.y - 3.4 * h)
      if (!p.role) {
        if (this.scenes && p.team !== lead.team) {
          // Beaten, he stays down a moment before he bothers to get up.
          const reach = Math.abs(p.saveReach)
          const lying = p.recovery >= 0 && p.recovery * riseSeconds(reach) >= downSeconds(reach)
          if (this.isDown(p) && (this.timer > 0.75 || !lying)) this.recoverKeeper(p, h)
          else if (!this.isDown(p)) p.height += (1 - p.height) * (1 - Math.exp(-h * 6))
        } else {
          p.height = Math.max(0.18, p.height - 4.7 * h)
          if (this.timer > 0.64) p.dive *= Math.exp(-h * 4)
        }
      }
      if (p === lead && this.celebrationStyle === 3 && this.timer > kneesFrom) {
        p.vel.multiplyScalar(Math.exp(-h * 2.4))
        p.pos.addScaledVector(p.vel, h)
        p.pos.x = cap(p.pos.x, -0.75, 105.75)
        p.pos.z = cap(p.pos.z, -34.65, 34.65)
        p.bank *= Math.exp(-h * 8)
        continue
      }
      if (p === lead) wish.copy(path).multiplyScalar(6.5 * (1 - smooth((this.timer - 3.4) / 0.7)))
      else if (this.scenes && p.team === lead.team && p.role) {
        // They come from where they are and close round him from behind, one by one. The last two stay back.
        const far = this.goalRanks[p.i]
        if (far < 8) {
          // The first throws an arm round him from the side, the second from behind. The others stand off a
          // little and get a hand to him, and nobody comes between him and the lens.
          const side = this.goalSeed < 0.5 ? -1 : 1
          const angle = Math.PI + side * hugAngles[far]
          const reach = far < 2 ? 0.62 : 1.15 + 0.14 * (far - 2)
          const goal = _markSpot.copy(lead.pos)
            .addScaledVector(path, Math.cos(angle) * reach)
            .addScaledVector(across, Math.sin(angle) * reach)
          wish.copy(goal).sub(p.pos).setY(0).multiplyScalar(2)
            .clampLength(0, ((far < 2 ? 7.5 : 6.5) + 0.6 * wobble(this.goalSeed * 9, p.i)) * smooth((this.timer - 0.15 - 0.09 * far) / 0.5))
        }
      } else if (this.scenes && p.team !== lead.team && p.role) {
        // The others: some trudge back to the middle, some do not move at all.
        const way = wobble(this.goalSeed * 5.1, p.i + 3)
        if (way > -0.1 && this.timer > 0.8 + 0.5 * Math.abs(way))
          wish.set(52.5 - this.dir(p.team) * 6 - p.pos.x, 0, p.pos.z * 0.7 - p.pos.z).setLength(1.15 + 0.35 * way)
      } else if (p.team === lead.team && p.role) {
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
    if (!this.scenes) return
    // The referee points to the middle and goes there; the assistants are on their way as well.
    const r = this.referee
    const wish = _refWish.set(52.5 - r.pos.x, 0, 4 - r.pos.z)
    wish.setLength(Math.min(2.9, wish.length()))
    r.vel.lerp(wish, 1 - Math.exp(-h * 3))
    r.pos.addScaledVector(r.vel, h)
    r.face.lerp(_look.subVectors(lead.pos, r.pos).setY(0).normalize(), 1 - Math.exp(-h * 4)).normalize()
    r.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(r.vel.length()), r.vel.length() * 0.6)
    this.line(h)
    if (this.timer >= 0.4 && this.timer - h < 0.4) this.tickSounds.push('whistle')
  }
  /** Settles who reacts how to a goal, so that no two look alike. */
  private castGoal() {
    if (!this.scenes || this.scoredBy < 0) return
    const lead = this.players[this.scoredBy]
    this.goalSeed = this.roll()
    this.players.filter((p) => p.team === lead.team && p.role && p !== lead && !p.sentOff)
      .sort((a, b) => gap(a.pos, lead.pos) - gap(b.pos, lead.pos))
      .forEach((p, k) => {
        this.goalRanks[p.i] = k
        if (k > 7) this.feelIt(p.i, this.of(['raise', 'pump', 'clap']), 0.3 + 0.3 * this.roll(), 2.6)
      })
    for (const p of this.players) {
      if (p.team === lead.team || p.sentOff) continue
      const first = p.role ? this.of(['hips', 'head', 'knees', 'turnaway', 'innocent', 'rage', 'beckon', 'headsave', 'no']) : this.of(['kneel', 'hips', 'innocent', 'rage'])
      this.feelIt(p.i, first, p.role ? 0.25 + 0.8 * this.roll() : 2.1, p.role ? 1.6 + 1.4 * this.roll() : 1.8)
    }
  }
  private goalSeed = 0
  private readonly goalRanks = new Int8Array(22)
  resumeGoal() {
    if (this.phase !== 'goal') return
    const scorerTeam = this.scoredBy >= 0 ? this.players[this.scoredBy].team : 0
    this.scoredBy = -1
    if (!this.checkTime()) this.resetKick(1 - scorerTeam)
  }
  /** Nobody blows for time with an attack on goal under way. */
  private get promising() {
    if (!this.scenes) return false
    const p = this.holder
    if (p) return p.role > 0 && this.distance(p.team, p.pos.x) < 24
    if (this.time < this.cornerUntil) return true
    // The carrier has released the final pass. While it is in flight
    // there is no holder, so keep the same grace period for a playable
    // delivery into the box. A later pass cannot start a new period.
    const target = this.players[this.target], spot = this.passSpot
    const over = this.elapsed - this.halfEnd
    if (!this.intendedPass || !spot || !target?.role || target.sentOff ||
        target.team !== this.kickerTeam || this.offside.has(target.i) ||
        (this.lastDelivery !== 'pass' && this.lastDelivery !== 'through') ||
        this.time - this.strikeAt < over - 1e-6) return false
    const depth = this.distance(target.team, spot.x)
    if (depth < 0 || depth > 16.5 || Math.abs(spot.z) > 20.16) return false
    const { p: ball, v } = this.ball
    const dx = spot.x - ball.x, dz = spot.z - ball.z
    const speed = Math.hypot(v.x, v.z), toward = dx * v.x + dz * v.z
    if (toward <= 0 || speed < 2 || ball.y > 1.5 || v.y > 4) return false
    const arrival = toward / (speed * speed)
    const miss = Math.abs(dx * v.z - dz * v.x) / speed
    return arrival <= Math.min(1.2, 3 - over) && miss < 1.2 &&
      gap(target.pos, spot) < 1.8 + 7 * arrival && target.stun < arrival + 0.2
  }
  private checkTime() {
    if (this.elapsed < this.halfEnd) return false
    this.phase = this.half === 1 ? 'interval' : 'full'
    this.charge = -1
    if (this.pending) this.unkick()
    if (this.phase === 'interval') this.applyChanges()
    this.tickSounds.push(this.half === 1 ? 'half' : 'end')
    return true
  }
  private tickSpan = 1 / 60
  tick(h: number, input: Input = neutral) {
    if (this.phase === 'interval' || this.phase === 'full') return
    if (h > 0 && h <= 1 / 40) this.tickSpan = h
    this.time += h
    this.timer += h
    this.switchTime -= h
    this.lastInput = input
    if (this.firstTouch && this.time > this.firstTouch.until) this.firstTouch = null
    this.chaseTime = input.chase ? this.chaseTime + h : 0
    if (!this.stickFree) {
      const tilt = Math.hypot(input.x, input.z)
      const was = Math.hypot(this.passStickX, this.passStickZ)
      this.stickFree = tilt < 0.2 || input.x * this.passStickX + input.z * this.passStickZ < 0.8 * tilt * was
    }
    if (this.phase === 'goal') {
      this.celebrate(h)
      return
    }
    if (this.incident) {
      this.stoppage(h)
      return
    }
    if (this.dead) {
      this.stepDead(h)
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
      const restartDelay = this.duel ? this.duel.wait : this.restartWait
      if (this.scenes && !this.duel && !this.pending) this.settleRestart(h)
      if (cpu && this.timer > restartDelay && this.restartReady) this.think(this.holder)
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
    if (this.scenes && !this.addedMinutes && this.elapsed > this.minutes * 29.2)
      // What was lost, and never less than two in the second half: the 92nd minute is always played.
      this.addedMinutes = cap(Math.round(this.lost), this.half === 2 ? 2 : 1, 6)
    // A penalty that has been given is taken, however late it is.
    const spotKick = this.duel !== null || this.pending?.fromSet === 'Penalty' || (this.shot && this.shotFromSet === 'Penalty')
    if (
      this.elapsed >= this.halfEnd &&
      !spotKick &&
      ((!this.shot && this.time >= this.postGrace && !this.promising) || this.elapsed > this.halfEnd + 3) &&
      this.checkTime()
    )
      return
    if (this.elapsed - this.judgedAt > 15) this.coach()
    this.stats[this.possession].seconds += h
    this.stats[this.possession].possessionTime += h
    let flightStep = h
    if (this.pending) this.beatenToIt(h)
    if (this.pending) {
      const k = this.pending
      // The strike falls on the step nearest to it, so that there is always a picture of the boot on the ball.
      const over = this.time - k.at
      const strikes = over > -h / 2
      if (over > -0.16 && over < 0 && !k.throwIn && !k.fromSet && !this.holder.holding) this.braceFor(k.spot, k.velocity, -over)
      if (strikes) {
        k.at = this.time
        const p = this.holder
        if (k.throwIn) p.throwing = k.at
        else if (p.distribute > this.time - h) p.distribute = k.at
        else p.kick = k.at
      }
      // During a run-up only the player moves. Decelerate into the plant
      // before contact, keeping the restart spot fixed through the wind-up.
      if (k.approach) {
        const p = this.holder
        approachStep(k.approach, k.spot, k.at - this.time, p.pos, p.vel)
        p.cycle += p.vel.length() * h / 1.85
      }
      if (k.stride) {
        const { start, plant, enter, leave, duration, angle, radius } = k.stride
        const t = cap(1 - (k.at - this.time) / duration, 0, 1)
        const dt = strikes ? h - over : cap(h + k.at - this.time, 0, h)
        const p = this.holder, b = this.ball
        // The ball goes on by itself: nobody touches it before the boot does.
        _carryOld.copy(b.p)
        if (k.roll) {
          // When he cuts the dribble short the ball stays checked through
          // impact. Easing the correction back to zero speed here would
          // return the whole pre-turn sprint speed on the very last step.
          const collect = MathUtils.lerp(smooth(t), t * t * (2 - t), smooth((Math.abs(angle) - 0.8) / 0.65))
          this.rolled(k.roll, k.from, t * duration, b.p).addScaledVector(k.roll.miss, collect)
          this.rollWithPlayer(_carryOld, dt)
        } else if (dt > 0) stepBallPhysics(b, this.ballSpin, dt, false, this.surface)
        const old = _carryStep.copy(p.pos)
        if (k.roll && Math.abs(angle) > 1.2 && k.strikeYaw !== undefined) {
          // Round the ball, not through it.
          const u = t * 0.5 + smooth(t) * 0.5
          const plan = p.strikePlan
          const turn = plan ? Math.atan2(plan.width, plan.reach) : 0
          const from = k.strikeYaw + Math.PI + MathUtils.lerp(angle, turn, u)
          const far = MathUtils.lerp(radius, plan ? Math.hypot(plan.reach, plan.width) : 0.56, u) + R * 0.6 * u * (1 - u) * smooth((Math.abs(angle) - 1.2) / 1)
          p.pos.set(b.p.x + far * Math.sin(from), 0, b.p.z + far * Math.cos(from))
        } else {
          // From the stride he is in to the plant beside the ball, without a jerk.
          const t2 = t * t, t3 = t2 * t
          p.pos.copy(start).multiplyScalar(2 * t3 - 3 * t2 + 1)
            .addScaledVector(enter, (t3 - 2 * t2 + t) * duration)
            .addScaledVector(plant, 3 * t2 - 2 * t3)
            .addScaledVector(leave, (t3 - t2) * duration)
        }
        if (dt > 0) p.vel.subVectors(p.pos, old).divideScalar(dt).setY(0).clampLength(0, 8.5)
        if (strikes && over !== 0) {
          // Carry both endpoints to the sampled instant. The closest tick
          // can be a fraction early as well as a fraction late.
          p.pos.addScaledVector(p.vel, over)
          k.spot.addScaledVector(p.vel, over)
        }
        p.cycle += dt * (0.62 + 0.536 * Math.sqrt(p.vel.length()))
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
        distributeBall(this.ball.p, k.from, k.spot, this.holder.pos, this.holder.face,
          sizeOf(this.holder), this.time - k.at, k.wind)
      } else if (k.punt) {
        // Let go before the backswing. From the chest it takes about 380 ms to fall to his boot.
        const drop = Math.sqrt((2 * Math.max(0.1, k.from.y - puntHeight)) / 9.81)
        const t = cap(drop + this.time - k.at, 0, drop)
        if (t > 0) this.holder.holding = false
        this.ball.p.lerpVectors(k.from, k.spot, t / drop).setY(k.from.y - 4.905 * t * t)
      }
      if (this.time >= k.at) {
        // Only the fraction of this tick after contact belongs to the outgoing ball.
        flightStep = Math.min(h, this.time - k.at)
        this.launch()
      }
    }
    if (this.holder && !this.pending) {
      this.held += h
      let minHold: number
      if (this.holder.holding) {
        minHold = this.scenes ? 1.9 + 0.9 * Math.abs(wobble(this.strikeAt * 1.7, this.holder.i)) : this.fullLength ? 1.85 : 1.65
        if (this.minutes === 2 && cpu) minHold *= 0.62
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
      // Eight seconds in the hands is the law, so an idle keeper clears it themselves.
      const strict = this.scenes && this.difficulty > 0 && !this.auto
      const overdue = !cpu && this.holder.holding && this.held > 8 && !strict
      const busy = !this.holder.role && this.holder.recovery >= 0 && this.holder.recovery < 0.85
      if (this.dice && !this.holder.holding) {
        minHold = holdFor(this.holder, minHold, this.players, difficultyProfile(this.difficulty, this.holder.team, this.auto), this.dice)
        if (cpu && this.holder.role) minHold *= 1 - 0.2 * this.attackTempo
      }
      // The ball becomes his when it touches him, a moment later than when he first had it in reach.
      if (!this.holder.holding) minHold -= 0.13
      // The count begins once he is on his feet with it.
      if (this.holder.holding && !busy) this.handsFor += h
      if (strict && this.handsFor >= 8) {
        const p = this.holder
        this.tickSounds.push('whistle')
        this.stop('Corner', 1 - p.team, this.dir(p.team) > 0 ? 0.3 : 104.7, (Math.sign(p.pos.z) || 1) * 33.67, 'time', p.i, -1, 'Held it for over 8 seconds')
        return
      }
      if (!busy && this.whenUp) {
        const { action, input: aim, style, power } = this.whenUp
        this.whenUp = null
        this.press(action, aim, style, power)
      } else if (((cpu && this.held > minHold) || overdue) && !busy && !this.holder.stun && this.time >= this.nextAI)
        this.think(this.holder)
    }
    this.officiate(h)
    this.updatePlayers(h, input)
    if (this.phase !== 'play' || this.incident) return
    if (!this.holder) {
      if (flightStep > 0) this.fly(flightStep)
      // Saved, off the frame, in the net or out of play: from here on it is an ordinary ball.
      if (this.duel?.struck && !(this.shot && this.phase === 'play')) {
        this.duel = null
        if (!this.holder) this.control = this.nearest(0, this.ball.p)
      }
    } else if (!this.pending) {
      _prevBallPos.copy(this.ball.p)
      this.carry(h)
      this.boundary(_prevBallPos)
    }
  }
}

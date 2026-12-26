import * as T from 'three'
import { Vector3 as V, Quaternion as Q } from 'three'
import { goalCut, kneesFrom, kneesTo, rollWind, throwWind } from './moments'
import { clamp, R, smooth, velocity, slideDuration, throwCenter, throwLoad, type Player } from './play'
import { contact as bootContact, finishCrush, type finishPose } from './finish'
import type { StrikePlan } from './strikePlan'
import { bootSeparation } from './dribble'
import { anticipate, clearReceivingLeg, clearShirt, clearTurningShirt, clearSleeve, cushionChest, cushionThigh, makeRoomToScoop, riseToBall, seatBoot, type ReceivingSurface } from './reception'
import {
  applyDribbleTouch, createHeaderKinematics, createKickKinematics, defaultStrideRate, dominantFoot,
  evaluateHeader, evaluateKick, evaluateStandingTackle, loop01, wrapAngle,
} from './motionHelpers'
import { Captured, diveStretch, diveThrown, downSeconds, gloveAhead, gloveHeight, measure, riseAt, riseSeconds } from './captured'
import { blendPose, motionLibrary, rowSize, samplePose, type MotionClip } from './motionLibrary'
import { ease, Gait, hash, sole } from './gait'
import { shapeHands, type HandShape } from './hands'
import { seatHand, throwGrip, type GripSurface } from './gripSurface'
import { backDown, frontDown, handDown, rising as riseTo, type Rising } from './rising'
import { arm, Body, Head, Inertia, leg, Neck, Pelvis, put, Spine, Spine1, Spine2 } from './skeleton'
import {
  cheerArms, cheerLater, cheerTorso, onHead, onHips, onKnees, lightGestures, performArms, performClips, performTorso, reactArms, reactTorso, Stage,
  type Cheer, type Performance,
} from './gestures'

export type { Performance }
export type GoalkeepingPose = {
  dive: number
  height: number
  recovery?: number
  /** Seconds until the gloves meet the ball and the signed size the dive will have. Absent or 9: not known. */
  due?: number
  full?: number
}

export type LivePose = {
  at: V
  heading: number
  clock: number
  wall?: boolean
  idle: number
  walk?: boolean
  reaction?: 'appeal' | 'protest' | 'calm' | 'hurt' | 'warn' | 'disbelief' | 'dismiss'
  reactionTime?: number
  pace?: number
  cycle?: number
  kicking?: number
  strikePlan?: StrikePlan
  tap?: number
  shotLoad?: number
  approach?: number
  celebrate?: number
  celebrationStyle?: number
  lead?: boolean
  bank?: number
  watch?: V
  /** Outgoing velocity on the launch frame, before the first change in position. */
  velocity?: V
  defeat?: number
  load?: number
  throwing?: number
  distribute?: number
  slide?: number
  fall?: number
  holding?: boolean
  saveContact?: boolean
  ballTarget?: V
  signal?: number
  anthem?: number
  light?: boolean
  /** Small on screen and away from the play. */
  far?: boolean
  goalkeeping?: GoalkeepingPose
  jockey?: number
  shield?: number
  shieldSide?: number
  trap?: number
  trapHeight?: number
  kickStyle?: number
  /** 0 left, 1 right. His better foot when it is not given. */
  kickFoot?: 0 | 1
  strikeHeight?: number
  header?: number
  /** The part of him the ball comes to and seconds from the touch, -9 for none. See Footballer.claim. */
  claim?: '' | 'foot' | 'thigh' | 'chest'
  claiming?: number
  /** Seconds from getting a leg to a shot, -9 for none, and which leg: -1 left, 1 right. */
  blocking?: number
  blockSide?: number
  /** Beaten in a header duel: lower, and his forehead is not brought to the ball. */
  headLost?: boolean
  /** How far to the side his sliding leg is steered, plus is left. */
  slideAside?: number
  /** Seconds he is still off balance after losing a challenge. */
  stagger?: number
  frustrated?: number
  relief?: number
  /** A standing performance for the walkout and full-time scenes, and seconds since it began. */
  perform?: Performance
  performTime?: number
  /** Where a hand goes: a shoulder to pat, or a hand to pull up by. */
  touch?: V
  /** Where the right hand goes when the left one has `touch` to itself. */
  touch2?: V
  /** No ball to mind: whoever he looks at does not put him on his toes. */
  relaxed?: boolean
  /** Size of his gestures, 1 for ordinary. */
  zeal?: number
  /** Changes from goal to goal and match to match, so nobody always reacts alike. */
  seed?: number
  /** The nearest opponent on his feet within reach, for a shoulder or an arm across him. */
  rival?: V
  /** Seconds from starting a throw out of the hands to letting go. Known from the kind of throw when it is not given. */
  windup?: number
}

export type LiveFoot = {
  s: string
  foot: T.Bone
  q: Q
  level: number
  support: V[]
  points?: V[]
  occlusion: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  print?: { clearance: number; heading: number }
  thigh: T.Bone
  calf: T.Bone
  toe: T.Bone
}

export type LiveRig = {
  player: Player
  palms?: GripSurface
  receiving?: ReceivingSurface
  brow?: number
  root: T.Group
  bones: T.Bone[]
  lookup: Record<string, T.Bone>
  rest: Q[]
  feet: LiveFoot[]
  headRestQ: Q
  shade: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  scale: number
  impactX: number
  clip: (name: string, f: number, w?: number) => void
  phaseAt: (t: number) => number
}

export type LiveState = {
  initialized: boolean
  clock: number
  pos: V
  vel: V
  smoothVel: V
  accel: V
  visualHeading: number
  yawRate: number
  cycle: number
  speed: number
  kickFrom: number
  kickAt?: number
  kickOn: boolean
  /** Where the standing foot of this strike lands, where it came from, and when it left. */
  plant: V
  plantFrom: V
  plantAt: number
  plantSet: boolean
  shotLoad: number
  approach: number
  headYaw: number
  headPitch: number
  headRoll: number
  grip: number
  keeperHeight: number
  exertion: number
  slideCooldown: number
  slideSide: number
  jockey: number
  shield: number
  shieldSide: number
  trap: number
  trapSide: number
  frustrated: number
  relief: number
  alert: number
  drop: number
  lean: V
  tired: number
  odd: boolean
  /** The dive being drawn: its side, its full size, and seconds since the gloves got there. */
  diveSide: number
  diveSize: number
  diveHeight: number
  fell: number
  /** Seconds the planned dive still had to its ball when it was last heard of, 9 for no plan, and its share of the body. */
  due: number
  dove: number
  rising: boolean
  /** Which of the two captured takes this dive is. */
  take: boolean
  /** How far into the captured dive he is drawn, the height of his hips when the gloves got there, and how high and how fast they are now. */
  diveClock: number
  diveTop: number
  hangAt: number
  hangBy: number
  /** Where the ball crosses his gloves, seen from his feet, and how far he goes for that instead of the spot he set out for. */
  saveAt: V
  saveNear: number
  /** Time and pelvis height at the top of a two-footed, central high catch. */
  highAt: number
  highReach: number
  /** Seconds since a shot was struck at him, 9 when there was none. */
  set: number
  /** Seconds since the ball stuck in the keeper's hands, below zero while they are empty. */
  caught: number
  catchHeight: number
  /** Share of a save the hands reach for before the ball arrives. */
  expect: number
  punt: boolean
  stagger: number
  staggered: number
  /** How hard he was knocked, and to which side. */
  reelSize: number
  reelSide: number
  /** An opponent leaning on him, and on which side. */
  duel: number
  duelSide: number
  /** The side he goes down on, how far he rolls over on it, and whether he is down. */
  fallSide: number
  fallRoll: number
  falling: boolean
  /** Where the ball meets his forehead, seen from his feet, how high he has to go for it, and for how long he has known. */
  headerAt: V
  /** Where the ball meets the boot, thigh or chest that takes it, seen from his feet. */
  claimAt: V
  blockAt: V
  claim: '' | 'foot' | 'thigh' | 'chest'
  /** A single changed prediction may just be the next 30 Hz sample of the same flight. */
  thighCue: boolean
  /** Getting up out of a slide: where the front boot, the folded one and the hand were put down, and which of them are. */
  risen: V[]
  risenOn: boolean[]
  /** How far the front boot is still held out for the ball meanwhile. */
  reached: number
  /** The two boots of a standing header: where each came from and where it stands, and when it left. 9 while it is not on its way. */
  stance: V[]
  stanceFrom: V[]
  stanceAt: number[]
  stanceLead: number
  /** What the last centimetres to a low ball added to the bend from his hips. */
  headerBend: number
  headerUp: number
  headerFor: number
  /** What the last centimetres to the ball added to the height of that jump. */
  headerFix: number
  /** How far his chest has gone up or down to a ball. */
  chestUp: number
  /** 1 when it takes a jump, 0 when he meets it standing. */
  headerHigh: number
  beaten: number
  seen: V
  seenVel: V
  seenAge: number
  captured: number
  capturedLegs: number
  /** How much he is at ease, eased in slowly so that it never fights a tackle. */
  calm: number
  /** The gesture he is in, and the one he is still letting go of. */
  gesture: Performance | undefined
  gestureTime: number
  gestureWeight: number
  /** The captured clip that plays it, if there is one. */
  gestureClip: string
  /** The foot of this tackle, 1 for the right one, and 0 between tackles. */
  tackleFoot: number
  letting: Performance | undefined
  lettingTime: number
  lettingClip: string
  letGo: number
  grab: V
  grabbed: boolean
  /** Seconds for which the legs still have to come smoothly out of a captured action. */
  steady: number
  /** This strike's own dice, below zero when nothing was thrown. */
  kickSeed: number
  /** Counts the frames between looks at the small things. */
  turn: number
  actor?: Actor
}

export function createLiveState(): LiveState {
  return {
    initialized: false, clock: 0, pos: new V(), vel: new V(), smoothVel: new V(), accel: new V(),
    visualHeading: 0, yawRate: 0, cycle: 0, speed: 0, kickFrom: 0, kickOn: false, plant: new V(), plantFrom: new V(), plantAt: 0, plantSet: false,
    shotLoad: 0, approach: 0, headYaw: 0, headPitch: 0, headRoll: 0, grip: 0, keeperHeight: 1, exertion: 0,
    slideCooldown: 0, slideSide: 0, jockey: 0, shield: 0, shieldSide: 1, trap: 0, trapSide: 0, frustrated: 0, relief: 0,
    alert: 0, drop: 0, lean: new V(), tired: 0, odd: false,
    highAt: -9, highReach: 0,
    diveSide: 1, diveSize: 0, diveHeight: 1, fell: 0, due: 9, dove: 0, rising: false, take: false, diveClock: 0, diveTop: 1, hangAt: 1, hangBy: 0, saveAt: new V(), saveNear: 0, set: 9, caught: -1, catchHeight: 1, expect: 0, punt: false,
    stagger: 0, staggered: 9, reelSize: 1, reelSide: 1, duel: 0, duelSide: 1, fallSide: 1, fallRoll: 0, falling: false,
    headerAt: new V(), claimAt: new V(), blockAt: new V(), claim: '', thighCue: false, risen: [new V(), new V(), new V()], risenOn: [false, false, false], reached: 0,
    stance: [new V(), new V()], stanceFrom: [new V(), new V()], stanceAt: [9, 9], stanceLead: 0, headerBend: 0, headerUp: 0, headerFor: 0, headerFix: 0, chestUp: 0, headerHigh: 0, beaten: 0, seen: new V(), seenVel: new V(), seenAge: 0,
    captured: 0, capturedLegs: 0, calm: 0, gesture: undefined, gestureTime: 0, gestureWeight: 0, gestureClip: '', tackleFoot: 0, letting: undefined,
    lettingTime: 0, lettingClip: '', letGo: 0, grab: new V(), grabbed: false, steady: 0, kickSeed: -1, turn: 0,
  }
}

/** Captured strike per kickStyle, with the boot opening that sends the ball where it is aimed. */
const strikes = [
  { names: ['kick_pass', 'kick_push'], open: 0.62, reach: 0.82, lift: 0.55, height: 0.143 },
  { names: ['kick_drive', 'kick_power'], open: 0.26, reach: 1, lift: 1, height: 0.143 },
  { names: ['kick_loft', 'kick_loft'], open: 0.42, reach: 0.95, lift: 0.92, height: 0.132, other: 'kick_curl' },
  { names: ['kick_curl', 'kick_curl'], open: 0.55, reach: 0.92, lift: 0.85, height: 0.143, other: 'kick_push' },
  { names: ['kick_drive', 'kick_drive'], open: 0.3, reach: 1, lift: 1, height: 0.143 },
]
/** The scorer hears about his goal this long after the clock of the picture has started. */
const cheerFrom = 0.25

/** How high a man is in a hop of `height` metres, over and over. He falls as fast as anyone, and sinks at the knees in between. */
const hopping = { air: 0, dip: 0 }
function hopUpAndDown(time: number, height: number) {
  const flight = 2 * Math.sqrt((2 * height) / 9.81)
  const at = loop01(time / (flight + 0.2)) * (flight + 0.2)
  const u = at / flight
  hopping.air = u < 1 ? 4 * height * u * (1 - u) : 0
  hopping.dip = u < 1 ? 0 : 0.075 * Math.sin((Math.PI * (at - flight)) / 0.2)
}
/** Seconds from one hop of the winners' ring to the next. They hop together, on the clock and not on their own time. */
const ringHop = 0.1
export const hopBeat = 2 * Math.sqrt((2 * ringHop) / 9.81) + 0.2
/** A drop kick is struck like a drive. The capture of a punt never draws the leg back; only its steps are used. */
const dropKick: (typeof strikes)[number] = { names: ['kick_drive', 'kick_drive'], open: 0.26, reach: 1, lift: 1, height: 0.143 }
/** A punt meets the ball out of the air: this much higher than one on the ground, and this far ahead of him. */
const puntUp = 0.33
const puntAhead = 0.62
/** How he stands when nothing is asked of him. */
const habits: Performance[] = ['hips', 'behind', 'arms', 'onehip', 'belt', 'behind', 'arms', 'onehip']
/** What idle hands do. The first few are for when the ball is about. */
const fidgets: Performance[] = ['sleeve', 'wipe', 'point', 'sleeve', 'socks', 'clap', 'talk', 'wipe', 'knees']
/** Hips of a man who heads a ball standing, and how far the captured one bends to it, for a body of standard height. */
const standHips = 0.89
const standBow = 0.33
/** The leg he stands on this time, -1 to 1, seldom quite in the middle. */
const leanTo = (id: number, n: number) => {
  const v = 2 * hash(id * 1.9 + n * 2.7, 70) - 1
  return Math.sign(v) * (0.35 + 0.65 * Math.abs(v))
}
const cheers = ['arms_up', 'crouch_clap', 'shout', 'arm_pump', 'come_on']
/** The captures carry no fingers. How closed the hands are in each: -1 wide open, 1 a fist. */
const closed: Record<string, number> = { arms_up: -1, crouch_clap: -0.7, applaud: -0.7, wave: -0.9, shout: 0.7, arm_pump: 1, come_on: -0.8, goal_fists: 1, goal_jump: 0.9 }
const closedIn: Partial<Record<Performance, number>> = { headsave: -0.7, head: -0.6, clapfor: -0.7, rage: 0.9, innocent: -0.8, watchshot: -0.6, doubled: -0.3 }
/** Captured gestures that take the whole body, so he has to stand still for them. */
const stood = new Set<Performance>(['doubled', 'turnaway', 'watchshot'])
/** What a beaten man does: hands on hips, on his knees, down on the grass, hands behind the head, doubled over, head in hands. */
const griefClips = ['', '', 'miss_knees', 'miss_hands', 'post_double_over', 'save_hands_head']
const griefFold = [0.3, 0.68, 0.42, 0.12, 0.62, 0.1]

/** Per-player working set: bones, stride, offsets and the few numbers that make him himself. */
class Actor {
  readonly body: Body
  readonly gait: Gait
  readonly inertia = new Inertia()
  readonly stage: Stage
  readonly headRestInv: Q
  readonly head = new Q()
  readonly toes: V[]
  readonly fingers: { bones: T.Bone[]; loose: Q[]; rest: Q[]; joint: number[]; thumb: boolean[] }[]
  readonly eyes: T.Bone[]
  readonly eyeRest: Q[]
  readonly calm = new Float32Array(rowSize)
  readonly up = new Float32Array(rowSize)
  readonly last = new Float32Array(rowSize)
  readonly restX: number
  readonly restZ: number
  held = false
  /** A projected boot/ball contact is constant for the entire strike. */
  contactOffset = NaN
  readonly taken = new Captured()
  /** Where each boot is in the captured pose. */
  readonly marks = [0, 1].map(() => ({ at: new V(), q: new Q(), pole: new V() }))
  /** Where each boot and knee was last frame around the player, and what is still being let go. */
  /** How far each boot has had to give way to the ball. */
  readonly guard = [new V(), new V()]
  readonly glove = [new V(), new V()]
  readonly wrist = [new Q(), new Q()]
  readonly forearm = [new Q(), new Q()]
  readonly upperArm = [new Q(), new Q()]
  trackedHands = false
  readonly limbs = [0, 1].map(() => ({
    last: new V(), off: new V(), pole: new V(), q: new Q(),
    /** Where the boot was on the ground, and how far it is lifted to step instead of being dragged. */
    ground: new V(), ankle: new V(), up: 0,
    /** How far the ball has drawn it out of his stride. */
    drawn: new V(),
    /** The way across his knee, and the leg as it was drawn last. */
    across: new V(1, 0, 0), thigh: new Q(), calf: new Q(), foot: new Q(),
  }))

  constructor(rig: LiveRig) {
    const { lookup, bones, rest, player } = rig
    this.body = new Body(lookup, bones[0], rest[0])
    this.gait = new Gait(player.id)
    this.stage = new Stage(this.body)
    this.stage.id = player.id
    this.stage.scale = rig.scale
    this.headRestInv = rig.headRestQ.clone().invert()
    measure(this.body)
    this.gait.study(this.body)
    const { hand, live } = motionLibrary()
    samplePose(this.calm, live.idle_a, 14)
    this.restX = 0
    this.restZ = this.calm[2]
    // The ball of the foot from the ankle, level and facing forward.
    this.toes = rig.feet.map((f) => f.toe.position.clone().applyQuaternion(f.q))
    this.fingers = ['_L_', '_R_'].map((s) => {
      const list = { bones: [] as T.Bone[], loose: [] as Q[], rest: [] as Q[], joint: [] as number[], thumb: [] as boolean[] }
      for (let k = 0; k <= 4; k++)
        for (const [n, end] of ['', '1', '2'].entries()) {
          const name = s + 'Finger' + k + end
          const bone = lookup[name]
          if (!bone) continue
          list.bones.push(bone)
          list.rest.push(rest[bones.indexOf(bone)])
          list.loose.push(hand[name] ? new Q().fromArray(hand[name]).normalize() : rest[bones.indexOf(bone)])
          list.joint.push(n)
          list.thumb.push(k === 0)
        }
      return list
    })
    this.eyes = [lookup._LEye, lookup._REye]
    this.eyeRest = this.eyes.map((b) => rest[bones.indexOf(b)])
  }
}

const up = new V(0, 1, 0)
const dir = new V()
const left = new V()
const travel = new V()
const shift = new V()
const vel = new V()
const push = new V()
const look = new V()
const goal = new V()
const goal2 = new V()
const pole = new V()
const aux = new V()
const aux2 = new V()
const aux3 = new V()
const headShift = new V()
const stretchDir = new V()
const atBall = new V()
const reaching2 = new V()
const across2 = new V()
const along = new V()
const facing = new V()
const chest = new V()
const shoulder = new V()
const bodyDown = new V()
const bodyLeft = new V()
const leanAxis = new V()
const boot = new V()
const contact = new V()
const qBoot = new Q()
const qAux = new Q()
const qHead = new Q()
const euler = new T.Euler(0, 0, 0, 'YXZ')
const row = new Float32Array(rowSize)
const kickRow = new Float32Array(rowSize)
const side2 = new Float32Array(rowSize)
const poles = [new V(), new V()]
const strikeAt = new V()
const strikeQ = new Q()
const hands: HandShape = { fist: [], spread: [], grip: [], point: [], flat: [], swing: [0, 0], dive: 0, speed: 0, clock: 0, id: 0, dt: 0, keeper: false }
const defaultGk: GoalkeepingPose = { dive: 0, height: 1 }
const kickOut = createKickKinematics()
const header = createHeaderKinematics()
const getting: Rising = { hips: 0, ahead: 0, bow: 0, tip: 0, front: 0, back: 0, backOut: 0, backUp: 0, knee: 0, kneeOut: 0, hand: 0 }
const cheer: Cheer = { time: 0, weight: 0, style: 0, star: false, near: 9, slide: 0, jump: 0, running: 0 }
const mix = T.MathUtils.lerp
const cap = T.MathUtils.clamp

const betweenShoulders = (body: Body) => shoulder.copy(body.pos(arm[0] + 1)).add(body.pos(arm[1] + 1)).multiplyScalar(0.5)

/** Orientation of a boot from its pitch, heading and roll. */
const turned = (pitch: number, yaw: number, q: Q, roll = 0) =>
  qAux.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ')).multiply(q)

export function animateLive(
  rig: LiveRig,
  state: LiveState,
  t: number,
  live: LivePose,
  finish?: ReturnType<typeof finishPose>,
) {
  const { player: p, root, feet, headRestQ, shade, scale, impactX, phaseAt } = rig
  const a = (state.actor ??= new Actor(rig))
  const { body, gait, inertia, stage } = a
  const s = state
  const id = p.id
  const clock = Number.isFinite(live.clock) ? live.clock : 0
  const rawHeading = Number.isFinite(live.heading) ? live.heading : 0
  const light = live.light === true
  const filming = finish?.weight ?? 0
  const gameplay = Math.abs(t + 1.3) < 0.01

  const since = s.initialized ? clock - s.clock : 0
  const moved = s.initialized ? s.pos.distanceToSquared(live.at) : 0
  const farthest = since > 1e-5 ? Math.max(1.5, 22 * since) : 3
  // A replay cut, a rewind or a restart: take the pose up afresh instead of gliding into it.
  const jumped = !s.initialized || since < -1e-4 || since > 0.25 || moved > Math.min(9, farthest * farthest)
  const dt = jumped ? 0 : since

  // --- What he is being asked to do -------------------------------------------------------
  const k = live.kicking ?? 9
  // A drop kick runs from the hands to the end of the swing. The match calls him an ordinary player
  // while the ball falls, but it is still the same man doing the same thing.
  if (live.strikePlan?.punt && k > -.6 && k < 1.2) s.punt = true
  else if (live.holding && k > -0.6 && k < 0) s.punt = true
  else if (jumped || k > 1.2 || k < -0.6) s.punt = false
  // A goal kick still belongs to the outfield rig until the swinging
  // leg comes back down. Ownership changes on the impact tick.
  const goalKick = live.strikePlan && !live.holding && !s.punt && k > -0.55 && k < 0.44 &&
    !(live.goalkeeping?.dive)
  const gk = goalKick ? undefined : live.goalkeeping ?? (live.holding || s.punt ? defaultGk : undefined)
  const wall = Boolean(live.wall)
  const star = Boolean(live.lead)
  const stop = clamp(live.defeat ?? 0)
  const anthem = smooth(live.anthem ?? 0)
  const signal = smooth(live.signal ?? 0)
  const fall = clamp(live.fall ?? 0)
  let stumble = smooth(fall / 0.085) * (1 - smooth((fall - 0.09) / 0.11))
  let impact = smooth((fall - 0.16) / 0.09) * (1 - smooth((fall - 0.25) / 0.14))
  const collapse = smooth((fall - 0.035) / 0.22)
  const press = smooth((fall - 0.4) / 0.18)
  const kneel = smooth((fall - 0.55) / 0.18)
  let grounded = collapse * (1 - kneel)
  let rising = kneel * (1 - smooth((fall - 0.74) / 0.26))
  const slideTime = live.slide ?? 0
  const { seed } = live
  if (fall > 0 !== s.falling || jumped) {
    s.falling = fall > 0
    // Away from whoever is next to him, and in his own way. A rewind finds the same dice again.
    const hit = live.rival ? (live.rival.x - live.at.x) * Math.cos(live.heading) - (live.rival.z - live.at.z) * Math.sin(live.heading) : 0
    const luck = seed === undefined ? 0 : hash(id * 1.7 + seed * 3.3 + Math.floor((clock - fall * 2.25) / 3), 94)
    s.fallSide = Math.abs(hit) > 0.15 ? -Math.sign(hit) : seed === undefined || luck < 0.7 ? (id % 2 ? -1 : 1) : id % 2 ? 1 : -1
    s.fallRoll = seed === undefined ? 0 : loop01(luck * 7.3)
  }
  // Pick the leading leg at take-off and keep it through the recovery.
  // Mirroring midway through a slide would exchange the supporting knee and boot.
  const preferredSide = id % 2 ? -1 : 1
  if (slideTime > 0 && (jumped || !s.slideCooldown)) {
    const across = live.watch ? (live.watch.x - live.at.x) * Math.cos(rawHeading) - (live.watch.z - live.at.z) * Math.sin(rawHeading) : 0
    s.slideSide = Math.abs(across) > .35 ? Math.sign(across) : preferredSide
  } else if (jumped || !s.slideCooldown) s.slideSide = 0
  const fallSide = fall > 0 && !slideTime ? s.fallSide : s.slideSide || preferredSide
  const slideAge = slideDuration - slideTime
  let slide = smooth(slideTime / 0.24) * smooth(slideAge / 0.165)
  const strike = smooth(slideAge / 0.2) * smooth(slideTime / 0.31)
  // Plant the tucked boot before lifting the hips out of the slide.
  const rise = smooth((0.31 - slideTime) / 0.16)
  let pushUp = slide * rise
  // The boot follows the hips up: drawn in any sooner, the knee would have nowhere to go.
  const drawIn = smooth((0.23 - slideTime) / 0.17)
  const down = Math.max(grounded + rising, slide)
  let diveRaw = gk ? cap(Number.isFinite(gk.dive) ? gk.dive : 0, -1, 1) : 0
  if (gk && live.watch && !live.holding && (gk.recovery ?? -1) < 0 && s.initialized && (gk.due ?? 9) >= 9 && s.due >= 9) {
    // The match throws him early. He still pushes off, flies and stretches with the ball, so that he
    // is longest as it arrives instead of hanging in the air and waiting for it.
    const sin = Math.sin(live.heading), cos = Math.cos(live.heading)
    const closing = -(s.seenVel.x * sin + s.seenVel.z * cos)
    const due = closing > 7 ? ((live.watch.x - live.at.x) * sin + (live.watch.z - live.at.z) * cos - gloveAhead) / closing : 0
    if (due > 0.02 && due < 1.2) diveRaw = Math.sign(diveRaw) * Math.min(Math.abs(diveRaw), 0.1 + 0.9 * smooth(1 - (due - 0.02) / 0.34))
  }
  const diveMag = Math.abs(diveRaw)
  const recovery = gk?.recovery ?? -1
  const rawKeeperHeight = gk ? cap(Number.isFinite(gk.height) ? gk.height : 1, 0.12, 2.65) : 1
  const throwing = live.throwing ?? 2
  const throwWeight = 1 - smooth((throwing - 0.13) / 0.2)
  const release = smooth((throwing + 0.16) / 0.31)
  const send = live.distribute ?? 2
  // The long throw takes its time, a roll out of the hand does not.
  const windup = live.windup ?? (live.kickStyle === 2 ? throwWind : rollWind)
  let tossing = smooth((send + windup) / (0.57 * windup)) * (1 - smooth((send - 0.11) / 0.22))
  const tossArc = smooth((send + 0.18) / 0.27)
  const acting = live.reaction
  const elapsed = Math.max(0, live.reactionTime ?? clock)
  let expression = acting ? smooth(elapsed / 0.24) * (1 - down) * (1 - anthem) : 0
  const perform = live.perform
  const performAge = live.performTime ?? 0
  let performing = perform ? smooth(performAge / 0.42) : 0
  const seated = perform === 'sit' || perform === 'leg'

  // --- Speed, facing and momentum ---------------------------------------------------------
  const idleRaw = clamp(live.idle)
  const measured = !jumped && dt > 1e-5
    ? Math.hypot(live.at.x - s.pos.x, live.at.z - s.pos.z) / dt : Math.hypot(s.smoothVel.x, s.smoothVel.z)
  const fallback = wall || idleRaw >= 0.99 ? 0 : gameplay ? measured : velocity(p, t).length() * (1 - idleRaw)
  const pace = Math.max(0, live.pace ?? fallback)

  // Distant jogs can share a pose across two frames. Solve each sprint stride
  // at display rate so going in and out of the close camera cannot skip toe-off.
  const quiet = light && Math.max(pace, s.speed) < 4.4 && !gk && !wall && !finish && !fall && !slideTime && !acting && !stop && !perform &&
    live.celebrate === undefined && anthem < 0.01 && !(live.trap ?? 0) && !(live.load ?? 0) &&
    (live.kicking === undefined || Math.abs(live.kicking) > 0.8) && throwing > 0.4 &&
    (live.header === undefined || Math.abs(live.header) > 0.64) && !((live.stagger ?? 0) > 0.1) && s.staggered > 0.7 && s.slideCooldown <= 0
  if (quiet && !jumped && a.held && dt < (live.far ? 0.045 : 0.026)) {
    a.held = false
    root.rotation.set(0, s.visualHeading, 0, 'YXZ')
    root.position.copy(live.at)
    shade.position.copy(live.at).y = 0.005
    body.place(root.position, s.visualHeading, scale)
    body.load(a.last)
    bootShadows(body, feet)
    body.write()
    return
  }

  const kickFoot = (k >= -0.6 && k <= 0.75 ? live.kickFoot : undefined) ?? dominantFoot(id)
  const kickSign = kickFoot === 0 ? 1 : -1
  if (k > 1.2 || k < -0.6) s.kickOn = false
  else if (!s.kickOn || jumped || (k < 0 && clock - k > (s.kickAt ?? 0) + 0.1)) {
    s.kickAt = clock - k
    s.kickOn = true
    s.plantSet = false
    a.contactOffset = NaN
    s.kickFrom = live.strikePlan ? -live.strikePlan.duration : jumped || k >= 0 ? -0.2 : k
    // The match clock is the same in a replay, so the same strike comes out of it.
    s.kickSeed = seed === undefined ? -1 : hash(id * 3.1 + Math.floor(s.kickAt * 2) * 1.7, 91)
  }
  // After a drop kick he may set off at once, so the swing gives way to his stride.
  const plan = live.strikePlan
  const airborneStrike = live.kickStyle === 4
  const runThrough = gk && !(s.punt && k > 0) ? 0 : (plan?.run ?? smooth((pace - 1.5) / 3.3)) * (airborneStrike ? 0.28 : 1)
  const kickStart = Math.max(s.punt ? -0.34 : live.kickStyle === 4 ? -0.32 : -0.24, s.kickFrom)
  /** A shot or a long ball: the leg goes right through it, on the run as well. */
  const struck = live.kickStyle === 1 || live.kickStyle === 2 || live.kickStyle === 3 || airborneStrike
  // How long the swung leg stays up, and how long it takes to come down.
  const kickStay = s.punt ? 0.2 : 0.17
  /** The leg itself is highest a sixth of a second after the ball and does not hang there. */
  const legStay = struck && !gk ? 0.13 : kickStay
  const kickFade = 0.26
  const kickExit = 1 - smooth((k - mix(kickStay, 0.12, runThrough)) / mix(kickFade, 0.24, runThrough))
  const drive = s.kickOn
    ? smooth((k - kickStart) / Math.max(0.045, Math.min(0.09, -kickStart * 0.55))) * kickExit * (1 - down)
    : 0
  const align = s.kickOn ? smooth((k + 0.12) / 0.095) * kickExit : 0
  const unwind = smooth((k + 0.088) / 0.16)
  const releaseShoulders = smooth((k + 0.035) / 0.17)
  const effort = plan ? 0.5 + 0.5 * smooth((plan.speed - 7) / 16) : 1
  const puntPrep = gk ? smooth((k + 0.52) / 0.12) * (1 - smooth((k + 0.14) / 0.1)) : 0

  const strict = wall || down > 0.01 || throwWeight > 0.01 || anthem > 0.01 || filming > 0.01 ||
    (Boolean(gk) && diveMag > 0.12)
  const damp = (from: number, to: number, tau: number) => from + (to - from) * ease(dt, tau)
  const rawJockey = clamp(live.jockey ?? 0)
  const rawShield = clamp(live.shield ?? 0)
  const rawSide = live.shieldSide && Number.isFinite(live.shieldSide) ? Math.sign(live.shieldSide) : -kickSign
  let rawTrap = clamp((live.load ?? 0) > 0.2 && !live.wall ? 0 : live.trap ?? 0)
  let trapY = live.trapHeight ?? 0.3
  // The match has settled which part of him takes the ball and when: it goes out to meet it, and gives as it lands.
  let taking = live.claiming ?? -9
  // Nor does he bring anything else to it while he goes up for a header or puts his boot in.
  const winning = star && taking >= 0 && taking < 0.15 && !slideTime && (live.load ?? 0) < 0.38
  // A missed header or a rebound can drop back within reach before
  // the last action fades. Open the chest if it falls in front, or
  // bring a thigh up under a wider ball on the way down.
  const headerTime = live.header ?? -9
  const afterNod = headerTime >= 0 && headerTime < .5
  let droppingNear = false, chestNear = false
  // A brief lower forecast on landing should not pull him away from a
  // ball he is already taking with his chest.
  if (afterNod && s.claim === 'chest' && live.claim === 'foot' && !star && !gk && live.velocity && live.watch &&
      live.watch.y > 1.18 && live.watch.y < 1.6 && s.seenVel.y < -.8 &&
      aux.subVectors(live.watch, live.at).setY(0).lengthSq() < (.34 * scale) ** 2) {
    chestNear = true
    taking = 0
  }
  if (!gk && !wall && !star && !jumped && !down && !drive && (live.load ?? 0) < .2 &&
      live.watch && s.seenAge < .1 && s.seenVel.y < -.8 && live.watch.y > 1.1 && live.watch.y < 1.9) {
    const high = live.watch.y >= 1.18
    if (high && afterNod && taking > -.12 && taking <= 0 &&
        (live.claim === 'chest' || (s.claim === 'chest' && live.claim === 'thigh'))) {
      chestNear = true
    } else if (afterNod && headerTime > .001 && headerTime < .09 && high &&
        taking < -.5 && live.watch.y < 1.54 && (live.velocity?.y ?? 0) < -.8) {
      // A cross can slide past the forehead and keep falling over the
      // shoulder. Let the header finish first, then open the chest.
      const x = live.watch.x - live.at.x, z = live.watch.z - live.at.z
      // As he sprints under a falling cross it can traverse his full
      // head width in one frame. Use the closing speed to start the
      // change of posture before the ball reaches the forehead.
      const closing = live.velocity ? -aux.subVectors(live.velocity, s.smoothVel).setY(0)
        .dot(aux2.set(x, 0, z).normalize()) : 0
      const reach = .51 * scale + cap(closing * .016, 0, .17)
      if (x*x + z*z < reach * reach && x * Math.sin(rawHeading) + z * Math.cos(rawHeading) > .08) {
        chestNear = true
        taking = cap((live.watch.y - 1.4) / s.seenVel.y, -.06, 0)
      }
    } else if (Math.abs(headerTime) > .12 && (taking > .28 || (afterNod && taking < -.5))) {
      // Without an imminent reception cue, a ball at forehead height
      // still belongs to the header through impact and follow-through.
      const x = live.watch.x - live.at.x, z = live.watch.z - live.at.z
      const front = x * Math.sin(rawHeading) + z * Math.cos(rawHeading)
      const radius2 = (x*x + z*z) / (scale*scale)
      chestNear = high && front > .1 && radius2 < .38 ** 2
      droppingNear = !chestNear && taking < -.5 && headerTime > .27 && live.at.y < .12 &&
        live.watch.y < 1.54 && s.seenVel.y < -2 && front > .08 && radius2 < .59 ** 2
      if (chestNear || droppingNear) {
        const fall = Math.max(0, live.watch.y - (chestNear ? 1.53 : 1.1))
        const vy = -s.seenVel.y
        taking = -(Math.sqrt(vy * vy + 19.62 * fall) - vy) / 9.81
      }
    }
  }
  const wonHigh = droppingNear || chestNear || (star && (live.claim === 'chest' || live.claim === 'thigh') && taking >= 0 && taking < .5)
  const engaged = (Math.abs(live.header ?? 9) < 0.46 && !wonHigh) || ((live.load ?? 0) > 0.2 && !wall && !winning)
  // A rising deflection can outgrow an earlier foot forecast. Keep
  // ordinary blocks on their own motion and only adjust the leg when
  // a pending reception will now arrive above the boot.
  const stopping = live.blocking ?? -9
  let risingNear = false
  if (!gk && !wall && !engaged && !star && !jumped && !down && !drive &&
      stopping < 0 && stopping > -.14 && live.watch && dt > .001 && s.seenAge < .1) {
    const vy = (live.watch.y - s.seen.y) / dt
    const height = live.watch.y - (vy - 4.905 * (dt - stopping)) * stopping
    const rising = (live.claim === 'foot' || !live.claim && live.watch.y > .3) && (taking < -.5 || taking === 0) &&
      stopping > -.07 && live.watch.y > .16 && live.watch.y < .9 && vy > 3
    // A dipping ball can pass the near sleeve before the forecast
    // changes from a block to a thigh reception. Raise that leg early.
    const dipping = !live.claim && taking < -.5 && live.watch.y > 1 && vy < -.3 && height > .98
    if ((rising || dipping) && height > .55 && height < 1.18) {
      taking = stopping
      risingNear = true
    }
  }
  // A kick in traffic can already be inside the interceptor's reach
  // on release. The next match tick checks the swept path starting at
  // this point. Brace now, before measured positions show the pass.
  let bracePass = false
  if (!star && !gk && !engaged && !down && !wall && !filming && !drive && !jumped &&
      !live.claim && !slideTime && stopping < -.4 && live.velocity && live.watch &&
      live.watch.y < .28 && live.velocity.lengthSq() > 81 && dt > 0 && dt < .06) {
    const next = aux.subVectors(live.watch, live.at).setY(0)
    if (next.lengthSq() < .60 ** 2 && next.addScaledVector(live.velocity, .5 * dt)
        .addScaledVector(s.smoothVel, -.5 * dt).lengthSq() < .62 ** 2) {
      bracePass = true
      taking = -Math.min(.02, dt)
    }
  }
  let markerGap = 0
  // A carried ball can drop beside a marker's hip before the carrier
  // releases it. Make space as it enters the thigh's reach, even when
  // there is no free-ball forecast for the defender yet.
  if (!star && !gk && !engaged && !down && !wall && !filming && !drive && !jumped &&
      !live.claim && !slideTime && !s.kickOn && (live.load ?? 0) < .01 &&
      ((live.rival && stopping < -.4) || (stopping > .15 && stopping < .55 && live.watch && live.watch.y > 1)) &&
      Math.abs(headerTime) > .5 && live.watch && live.watch.y >= .55 && live.watch.y < 1.25 &&
      s.seenAge < .1 && (s.seenVel.y < 0 || stopping > .15 && live.watch.y < s.seen.y - .2 * dt)) {
    const x = live.watch.x - live.at.x, z = live.watch.z - live.at.z
    // Start the brace beside a hip while the ball is still dropping.
    // A fast new pass across the body needs a fresh choice of leg.
    const side = x * Math.cos(rawHeading) - z * Math.sin(rawHeading)
    const arriving = Math.abs(side) > .115 * scale && live.watch.y - s.seen.y < (stopping > .15 ? -.2 : -.4) * dt
    const reach = live.rival ? .44 : .26
    if ((arriving || s.claim === 'thigh') && x*x + z*z < (reach * scale) ** 2 &&
        x * Math.sin(rawHeading) + z * Math.cos(rawHeading) > -.1) {
      droppingNear = true
      // Do not pin the knee to an opponent's ball. Close the last
      // few centimetres only when it comes underneath the player.
      markerGap = .04 * smooth((Math.hypot(x, z) / scale - .10) / .24)
      taking = 0
    }
  }
  // A rising ball can reach the knee even while the estimated receiving
  // height is still based on the next ankle touch.
  if (!gk && !star && !jumped && !engaged && !down && !drive && live.rival && live.watch && live.velocity &&
      live.claim === 'thigh' && taking < 0 && taking > -.1 &&
      live.watch.y > .53 && live.watch.y < .85 && live.velocity.y > 1.2 &&
      aux.subVectors(live.watch, live.at).setY(0).lengthSq() < (.45 * scale) ** 2) {
    risingNear = true
    markerGap = .02
    taking = 0
  }
  // A blocked ball can return to the thigh before the previous control has faded.
  if (!star && !gk && !engaged && !down && !jumped && live.claim === 'thigh' && taking > .14 &&
      live.watch && live.watch.y >= .55 && live.watch.y <= 1.15 && live.velocity && live.velocity.y > 3 &&
      aux.subVectors(live.watch, live.at).setY(0).lengthSq() < (.44 * scale) ** 2) taking = 0
  const near3 = bracePass ? 'foot' : chestNear ? 'chest' : droppingNear || risingNear ? 'thigh'
    : live.claim && !gk && !wall && !engaged && taking > -0.5 && taking < 0.42 ? live.claim : ''
  // At the border between two of them he does not change his mind in the last moment.
  // A dropping ball can pass the outside of a thigh and arrive at
  // ankle height. Give the knee time to unfold before contact.
  const dropping = near3 === 'foot' && s.claim === 'thigh' && live.watch && live.watch.y < .55 && s.seenVel.y < -.6
  // A chest forecast can persist while the ball is actually dropping
  // below the shirt. Two readings give the thigh time to come up while
  // filtering isolated chest/thigh changes in the interception estimate.
  let lower = !jumped && near3 === 'thigh' && s.thighCue &&
    // At a low refresh rate the coarse forecast can be one sample
    // beyond impact. Check height at the preceding torso intercept.
    ((s.claim === 'chest' && s.seenVel.y < -.6 && s.claimAt.y < 1.18) ||
     (s.claim === 'foot' && !!live.watch && s.seenVel.y > -2 &&
       (live.watch.y > .55 || (s.seenVel.y > 1 && live.watch.y > .4 && taking < 0 &&
          live.watch.y - taking * (s.seenVel.y + 4.905 * taking) > .55))))
  s.thighCue = near3 === 'thigh'
  if (near3 === 'chest' && !star && !jumped && live.watch && taking >= -.14 && taking <= 0 &&
      dt > .001 && s.seenAge < .1 && live.watch.y < 1.55) {
    // A runner moving with the ball may get only one late thigh cue.
    // Read the drop at the front of his torso relative to his own stride.
    const range = Math.hypot(live.watch.x - live.at.x, live.watch.z - live.at.z)
    const closing = (Math.hypot(s.seen.x - s.pos.x, s.seen.z - s.pos.z) - range) / dt
    const vy = (live.watch.y - s.seen.y) / dt
    if (range < .56 * scale && closing > .2 && closing < 4.5 && vy < -1.2) {
      const time = cap((range - .33 * scale) / Math.max(.4, closing), 0, .115)
      lower = live.watch.y + vy * time - 4.905 * time * time < 1.15
    }
  }
  // A fast dropping pass may alternate across the chest/thigh
  // threshold. Prefer the shirt when the next intercept is high.
  if (risingNear && markerGap) s.claim = 'thigh'
  else if (chestNear || (near3 === 'chest' && s.claim === 'thigh' && taking > -.15 &&
      live.watch && live.watch.y < 1.45 && s.claimAt.y > 1.17 && s.seenVel.y < -6)) s.claim = 'chest'
  else if (lower) s.claim = 'thigh'
  else if (!near3 || taking < -0.24 || (star && taking === 0) || !s.claim || jumped || dropping) s.claim = near3
  // A fast pass can fall from the shirt to the thigh in one forecast
  // sample. Check the earlier crossing at the chest radius before he
  // plants on a bent knee. The actual control still decides at impact.
  if (!star && !jumped && near3 === 'thigh' && s.claim === 'thigh' && live.watch &&
      taking > -.2 && taking < 0 && dt > .001 && s.seenAge < .1 && s.seenVel.y < -4) {
    const impact = anticipate(live.watch, live.at, s.seen, s.pos, dt, -taking, scale, 'chest', aux)
    const front = aux.x * Math.sin(rawHeading) + aux.z * Math.cos(rawHeading)
    if (impact < .18 && aux.y >= 1.25 && aux.y <= 1.5 && front > .09 * scale &&
        aux.x * aux.x + aux.z * aux.z <= (.3 * scale) ** 2) s.claim = 'chest'
  }
  if (!star && near3 === 'thigh' && s.claim === 'chest' && live.watch &&
      live.watch.y >= 1 && live.watch.y < 1.15 && s.seenVel.y < -1 &&
      aux.subVectors(live.watch, live.at).setY(0).lengthSq() < (.42 * scale) ** 2) s.claim = 'thigh'
  const claimed = s.claim
  if (claimed) {
    if (live.watch) {
      const soon = Math.max(0, -taking)
      if (bracePass && live.velocity) {
        s.claimAt.subVectors(live.watch, live.at).addScaledVector(live.velocity, .5 * soon)
          .addScaledVector(s.smoothVel, -.5 * soon)
        s.claimAt.y = Math.max(R, s.claimAt.y)
      } else if (!star && taking <= 0 && taking > -0.35 && dt > 0.001 && s.seenAge < 0.1) {
        taking = -anticipate(live.watch, live.at, s.seen, s.pos, dt, soon, scale, claimed, s.claimAt)
      } else if (soon > 0 || taking === 0 || (taking < 0.02 && s.seenAge < 0.1)) {
        s.claimAt.copy(live.watch).sub(live.at)
        if (s.initialized && soon) s.claimAt.addScaledVector(s.seenVel, soon).addScaledVector(s.smoothVel, -soon).y -= live.watch.y > 0.2 ? 4.905 * soon * soon : 0
      }
    }
    // Off the boot he goes straight on. Off the thigh or the chest he waits for it to drop.
    rawTrap = taking < 0 ? smooth((taking + 0.3) / 0.22) : claimed === 'foot' ? 1 - smooth((taking - 0.04) / 0.18) : 1 - smooth((taking - 0.1) / 0.3)
    trapY = claimed === 'chest' ? 1.4 : claimed === 'thigh' ? 0.75 : cap(s.claimAt.y, 0.11, 0.6)
  }
  // A shot or a hard pass he gets something in the way of: where it will hit him, seen from his feet.
  const inWay = !gk && !wall && !down && live.blockSide !== 0 && stopping > -0.3 && stopping < 0.45
    ? smooth((stopping + 0.24) / 0.15) * (1 - smooth((stopping - 0.15) / 0.26)) : 0
  if (inWay > 0 && live.watch && stopping < 0.02) {
    const soon = Math.max(0, -stopping)
    s.blockAt.copy(live.watch).sub(live.at)
    if (s.initialized && soon) s.blockAt.addScaledVector(s.seenVel, soon).addScaledVector(s.smoothVel, -soon).y -= live.watch.y > 0.2 ? 4.905 * soon * soon : 0
  }
  if (!claimed && !rawTrap && live.approach && live.watch && !gk && s.initialized && !((live.header ?? -9) > -0.5)) {
    // A pass on its way to him: he gets ready for it before it is there, at the height it will have.
    const x = live.watch.x - live.at.x, z = live.watch.z - live.at.z
    const far = Math.hypot(x, z)
    const closing = far > 0.1 ? -(x * (s.seenVel.x - s.smoothVel.x) + z * (s.seenVel.z - s.smoothVel.z)) / far : 0
    const due = closing > 2.5 ? (far - 0.8) / closing : 9
    if (due < 0.26 && far < 6) {
      const t2 = Math.max(0, due)
      const y = live.watch.y + s.seenVel.y * t2 - 4.9 * t2 * t2
      if (y < 1.56) {
        rawTrap = smooth(1 - t2 / 0.26)
        trapY = Math.max(0.11, y)
      }
    }
  }
  const holding = live.holding ? 1 : 0
  if (jumped || s.trap < 0.001) s.trapSide = 0
  if (!s.trapSide && rawTrap && live.watch) {
    // Remember the incoming side until the cushion ends. Central balls favour the strong foot.
    const across = claimed ? s.claimAt.x * Math.cos(rawHeading) - s.claimAt.z * Math.sin(rawHeading)
      : (live.watch.x - live.at.x) * Math.cos(rawHeading) - (live.watch.z - live.at.z) * Math.sin(rawHeading)
    s.trapSide = Math.abs(across) > 0.115 ? Math.sign(across) : kickSign
  }
  if (claimed === 'foot' && taking <= 0 && taking >= -0.22) {
    const across = s.claimAt.x * Math.cos(rawHeading) - s.claimAt.z * Math.sin(rawHeading)
    if (Math.abs(across) > 0.21 && (taking < -0.09 || Math.abs(across) > 0.32 || (star && taking === 0))) s.trapSide = Math.sign(across)
    // A square deflection can cross the centre line in a single frame.
    // Once it is inside the next step, use the boot already reaching it
    // instead of asking the trailing leg to come all the way through.
    if (!jumped && taking > -.055 && (s.claimAt.y < .24 || (s.claimAt.y < .49 && stopping < -.4))) {
      const target = aux.copy(s.pos).add(s.claimAt)
      const l = Math.min(body.pos(leg[0] + 2).distanceTo(target), body.pos(leg[0] + 3).distanceTo(target))
      const r = Math.min(body.pos(leg[1] + 2).distanceTo(target), body.pos(leg[1] + 3).distanceTo(target))
      if (Math.abs(r - l) > .23 * scale) s.trapSide = Math.sign(r - l)
    }
  }
  if (claimed === 'thigh' && taking <= 0 && live.watch && !star) {
    // On a sharply turning run the initial estimate may have been
    // across the body. A ball falling outside one hip belongs there.
    const x = live.watch.x - live.at.x, z = live.watch.z - live.at.z
    const aside = x * Math.cos(rawHeading) - z * Math.sin(rawHeading)
    if (x*x + z*z < .82 ** 2 && Math.abs(aside) > .37) s.trapSide = Math.sign(aside)
  }
  if (claimed === 'thigh' && taking <= 0 && taking > -.06 && !jumped && s.trap < .12) {
    // A ricochet with no forecast has to meet the knee already up
    // in the stride. Do not try to lift the trailing leg in one frame.
    const atKnee = aux.copy(s.pos).add(s.claimAt)
    const nearer = body.pos(leg[1] + 1).distanceTo(atKnee) - body.pos(leg[0] + 1).distanceTo(atKnee)
    const across = s.claimAt.x * Math.cos(rawHeading) - s.claimAt.z * Math.sin(rawHeading)
    // Reaching across a hip with the opposite knee costs more than
    // taking the ball on the outside of the nearer leg.
    if (Math.abs(nearer) > .14 * scale && (star || Math.abs(across) < .16 * scale))
      s.trapSide = Math.sign(nearer)
  }
  // When overtaken, leave room behind the knee instead of stepping back through the ball.
  let passingThrough = 0
  if (claimed === 'thigh' && taking <= 0 && live.watch && dt > .001 && !jumped && s.seenAge < .1) {
    const x = live.watch.x - live.at.x - s.seen.x + s.pos.x
    const z = live.watch.z - live.at.z - s.seen.z + s.pos.z
    passingThrough = smooth((x * Math.sin(rawHeading) + z * Math.cos(rawHeading)) / (3 * dt))
  }
  const receiveSide = s.trapSide || kickSign

  if (jumped) {
    s.initialized = true
    s.visualHeading = rawHeading
    s.speed = pace
    vel.set(Math.sin(rawHeading), 0, Math.cos(rawHeading)).multiplyScalar(pace)
    s.vel.copy(vel)
    s.smoothVel.copy(vel)
    s.accel.set(0, 0, 0)
    s.lean.set(0, 0, 0)
    s.yawRate = 0
    s.exertion = smooth((pace - 5.2) / 3.5) * 0.35
    s.slideCooldown = slideTime > 0 ? 0.58 + slideTime : 0
    s.jockey = rawJockey
    s.shield = rawShield
    s.shieldSide = rawSide
    s.trap = rawTrap
    s.frustrated = clamp(live.frustrated ?? 0)
    s.relief = clamp(live.relief ?? 0)
    s.grip = holding
    s.keeperHeight = rawKeeperHeight
    s.drop = 0
    s.tired = 0
    s.fell = 0
    s.expect = 0
    s.caught = live.holding ? 9 : -1
    s.stagger = live.stagger ?? 0
    s.staggered = 9
    s.duel = 0
    s.due = 9
    s.dove = 0
    s.rising = false
    s.set = 9
    s.highAt = -9
    s.highReach = 0
    s.headerFor = 0
    s.beaten = stop > 0.9 ? 9 : 0
    s.seenAge = 0
    s.captured = s.capturedLegs = 1
    s.gesture = s.letting = undefined
    s.calm = 1
    s.letGo = 0
    s.grabbed = false
    a.held = false
    const start = live.cycle ?? (gameplay ? id * 0.381966 : phaseAt(t))
    s.cycle = start
    gait.reset(start - Math.floor(start) + 10, pace, wall || pace < 0.3)
    inertia.reset()
  } else if (dt > 1e-5) {
    if (moved > Math.max(0.09, (18 * dt) ** 2)) {
      // Nudged into place for a restart. He keeps his stride and his momentum.
      vel.copy(s.vel)
      aux.subVectors(live.at, s.pos)
      gait.nudge(aux)
    } else vel.set((live.at.x - s.pos.x) / dt, 0, (live.at.z - s.pos.z) / dt)
    push.copy(vel).sub(s.vel).divideScalar(dt).clampLength(0, 26)
    s.vel.copy(vel)
    s.smoothVel.lerp(vel, ease(dt, 0.045))
    s.accel.lerp(push, ease(dt, 0.1))
    const before = s.visualHeading
    if (strict) s.visualHeading = rawHeading
    else {
      // Off the ground nothing turns him. Once he is down again he comes round with his feet.
      // On the way up the match still brings his face round to the ball, and he is drawn with it.
      const head = gk ? 9 : live.header ?? 9
      const flying = s.headerUp > 0.05 ? smooth((head + 0.01) / 0.05) * (1 - smooth((head - 0.52) / 0.12)) : 0
      const tau = align > 0.05 ? 0.016 : head > -0.5 && head < 0 ? 0.022 : mix(pace > 1.4 ? 0.045 : 0.075, head < 0.3 ? 0.3 : 0.1, flying)
      s.visualHeading += wrapAngle(rawHeading - s.visualHeading) * ease(dt, tau)
      s.visualHeading = wrapAngle(s.visualHeading + wrapAngle(rawHeading - s.visualHeading) * align)
      if (plan && !gk && !s.punt && s.kickOn && k >= -plan.duration - .001 && k < .12 &&
          Math.abs(wrapAngle(plan.yaw - rawHeading)) > .01 + 15 * Math.max(0, -k - .022)) {
        // The match turns a runner at up to 15 rad/s until 22 ms
        // before launch. On a quick reverse pass that can be too late.
        // Share the extra turn across the wind-up so the instep and
        // planted boot work in the same frame of reference.
        const remaining = wrapAngle(plan.yaw - before)
        if (k <= 0) {
          const step = remaining * dt / (dt - k)
          if (Math.abs(wrapAngle(plan.yaw - s.visualHeading)) > Math.abs(remaining - step))
            s.visualHeading = wrapAngle(before + cap(step, -24 * dt, 24 * dt))
        } else {
          // Ease back into his running direction after he follows through.
          const travel = wrapAngle(s.visualHeading - before)
          s.visualHeading = wrapAngle(before + cap(travel, -15 * dt, 15 * dt))
        }
      }
    }
    s.yawRate = damp(s.yawRate, cap(wrapAngle(s.visualHeading - before) / dt, -11, 11), 0.08)
    const target = live.pace !== undefined ? Math.min(pace, measured * 1.25 + 0.4) : pace
    s.speed = damp(s.speed, target, target > s.speed ? 0.05 : 0.065)
    const work = smooth((s.speed - 5) / 3.2)
    s.exertion = work > 0.05 ? damp(s.exertion, 1, 3.2 / work) : s.exertion * Math.exp(-dt / 4.2)
    s.tired = work > 0.05 ? damp(s.tired, 1, 9 / work) : s.tired * Math.exp(-dt / 14)
    s.slideCooldown = slideTime > 0 ? 0.58 + slideTime : Math.max(0, s.slideCooldown - dt)
    s.jockey = damp(s.jockey, rawJockey, 0.095)
    s.shield = damp(s.shield, rawShield, 0.075)
    s.shieldSide = s.shield < 0.05 ? rawSide : damp(s.shieldSide, rawSide, 0.075)
    s.trap = damp(s.trap, rawTrap, rawTrap > s.trap ? 0.038 : claimed === 'foot' ? 0.045 : 0.085)
    if (s.trap < 1e-4) s.trap = 0
    s.frustrated = damp(s.frustrated, clamp(live.frustrated ?? 0), 0.1)
    s.relief = damp(s.relief, clamp(live.relief ?? 0), 0.11)
    s.grip = gk ? damp(s.grip, holding, holding ? 0.045 : 0.085) : holding
    s.keeperHeight = gk ? damp(s.keeperHeight, rawKeeperHeight, 0.028) : 1
    if (live.cycle !== undefined) s.cycle = live.cycle
    else if (!gameplay) s.cycle = phaseAt(t)
    else s.cycle += dt * (pace > 0.08 ? defaultStrideRate(pace) : 0)
  }
  s.pos.copy(live.at)
  s.clock = clock

  const heading = strict ? rawHeading : s.visualHeading
  dir.set(Math.sin(heading), 0, Math.cos(heading))
  left.set(dir.z, 0, -dir.x)
  stage.dir.copy(dir)
  stage.left.copy(left)
  // A gesture is let go of, not switched off: the last one sinks away under the next.
  if (perform !== s.gesture) {
    if (s.gesture && lightGestures.has(s.gesture) && s.gestureWeight > 0.05) {
      s.letting = s.gesture
      s.lettingTime = s.gestureTime
      s.letGo = s.gestureWeight
      s.lettingClip = s.gestureClip
    }
    s.gesture = perform
    // Two takes of the same feeling, dealt out by when it began.
    const name = (perform && performClips[perform]) || ''
    const second = seed !== undefined && hash(id * 2.3 + seed + Math.floor((clock - performAge) * 2) * 1.9, 98) > 0.5
    s.gestureClip = !name ? '' : second && a.taken.has(name + '_b') ? name + '_b' : name
  }
  s.gestureTime = performAge
  s.letGo = Math.max(0, s.letGo - dt / 0.5)
  s.lettingTime += dt
  if (live.touch) s.grab.copy(live.touch)
  s.grabbed = live.touch !== undefined || (s.grabbed && s.letGo > 0)
  stage.zeal = live.zeal ?? 1
  // Follow the ball by eye: how fast it comes says when it will be here.
  if (live.watch) {
    if (jumped || s.seenAge > 0.2) s.seenVel.set(0, 0, 0)
    else if (dt > 1e-5) s.seenVel.lerp(aux.subVectors(live.watch, s.seen).divideScalar(dt), 0.6)
    s.seen.copy(live.watch)
    s.seenAge = 0
  } else s.seenAge = 1
  // Read the flight of a ball he is going to head: where it and he will be when they meet.
  const h = gk || wall || wonHigh ? undefined : live.header
  let known = 0
  if (h !== undefined && h > -0.66 && h < 0.66) {
    // The other man of a duel jumps at the same ball at the same height, and gets there when it has gone.
    const late = live.headLost ? 0.06 : 0
    const soon = Math.max(0, -h - late)
    if (live.watch && (h + late < 0.001 || !s.headerFor)) {
      s.headerAt.copy(live.watch).addScaledVector(s.seenVel, soon).sub(live.at).addScaledVector(s.smoothVel, -soon)
      s.headerAt.y -= 4.905 * soon * soon
      // The match lets him meet a ball at 2.24 m, so he has to be able to get up there.
      const want = cap(s.headerAt.y - 1.6 * scale, 0, 0.62)
      // Too low to jump for: he meets it with both feet on the ground.
      const go = want < 0.09 ? 0 : want
      const fresh = !s.headerFor || jumped
      s.headerUp = fresh ? go : damp(s.headerUp, go, 0.05)
      const high = s.headerAt.y > 0.3 && s.headerAt.y < 1.74 * scale ? 0 : 1
      s.headerHigh = fresh ? high : damp(s.headerHigh, high, 0.045)
    }
    s.headerFor += dt
    // Called late, he gets there quickly but still gets there.
    known = jumped ? 1 : smooth((s.headerFor + dt) / 0.12)
  } else s.headerFor = s.headerUp = s.headerFix = s.headerBend = 0
  if (h === undefined || h < -0.45 || h > 0.5) s.stanceAt.fill(9)
  const { taken: act, marks } = a
  act.clear()
  /** Share of getting up out of a slide, and seconds since it began. */
  let upW = 0
  let upAt = -1
  /** How far the front boot is still out for a ball he can win. */
  let upReach = 0
  // Captured actions take the place of the coded ones, as far as the motion file has them.
  const staged = (1 - anthem) * (1 - filming) * (wall ? 0 : 1)
  const quietly = 1 - smooth((s.speed - 0.5) / 1)
  let diveShift = 0
  let nod = 0
  /** How far he bends from the hips to a ball too low to stand up to, how far his hips go back for it, and where his feet stand. */
  let bow = 0
  let bowBack = 0
  let bowed = 0
  let stood2 = 0
  let stoodAt = 0
  /** Share of a slide on his hip, and of a standing tackle once the ball is won. */
  let hipped = 0
  let poked = 0
  let cheerFist = 0
  // What losing a goal does to him: a different thing each time once the match has thrown its dice.
  const despair = seed === undefined ? Math.floor(hash(id, 15) * 4) : Math.floor(hash(id + seed * 7.7, 15) * 5.99)
  if (gk) {
    if (staged > 0.01) diveShift = keep(act, s, live, gk, rawKeeperHeight, dt, scale, jumped, staged * (1 - throwWeight), kickFoot === 0)
    s.beaten = stop > 0.01 ? s.beaten + dt : 0
    // Beaten, he first gets up, and then it comes over him as well.
    if (stop > 0.01) mourn(act, s, despair, stop * quietly * staged * (1 - smooth(diveMag / 0.14)), clock, id)
  } else if (staged > 0.01) {
    const load = live.load ?? 0
    if (load < 0.01 || jumped) s.tackleFoot = 0
    else if (!s.tackleFoot) {
      // His better foot, unless the ball is well over to the other side.
      const aside = live.watch ? aux.subVectors(live.watch, live.at).dot(left.set(Math.cos(rawHeading), 0, -Math.sin(rawHeading))) : 0
      s.tackleFoot = (Math.abs(aside) > 0.3 ? aside < 0 : kickSign < 0) ? 1 : -1
    }
    const right = s.tackleFoot > 0
    if (slideTime > 0) {
      // The long step into it comes first, played faster than it was captured, and then he goes down on that hip.
      act.lay('tackle_slide', slideAge < 0.2 ? -0.45 + 2.25 * slideAge : slideAge - 0.2,
        smooth(slideAge / 0.08) * (1 - smooth((slideAge - 0.4) / 0.12)) * staged, fallSide === 1)
      hipped = act.body * smooth((slideAge - 0.04) / 0.12) * (1 - smooth((slideAge - 0.3) / 0.1))
      act.boot = fallSide === 1 ? 0 : 1
      act.meet = act.body * smooth((slideAge - 0.06) / 0.1) * (1 - smooth((slideAge - 0.36) / 0.1))
    } else if (fall > 0) {
      // The trip and the way down are captured; from the moment the palms take his weight the ground decides.
      // The capture falls from standing, so its first half is played faster than it was recorded.
      const land = (fall - 0.2) * 2.25
      act.lay('fall', land < 0 ? land * 1.5 : land, smooth(fall / 0.05) * (1 - smooth((fall - 0.18) / 0.07)) * staged, fallSide === 1, undefined, 1)
    } else if (load > 0.01 && s.slideCooldown <= 0.01) {
      // The match sets the same mark on this clock whenever a boot gets to the ball.
      const since = 0.57 - load / 0.7
      // One beat: in, through the ball and on. Once he moves, his own stride takes the legs out of the lunge.
      const w = smooth((since + 0.23) / 0.07) * (1 - smooth((since - 0.15) / 0.22)) * staged * (1 - drive)
      const go = smooth((s.speed - 1) / 1.6)
      act.lay('tackle_stand', since < 0 ? since : since * 1.6, w, !right, w * (1 - go * smooth((since - 0.04) / 0.12)))
      poked = w * smooth((since - 0.01) / 0.12)
      if (go > 0.05 && since > 0.04 && since - dt <= 0.04) gait.guide((right ? 0.2 : 0.7) + 10, 1)
      act.boot = right ? 1 : 0
      act.meet = act.body * Math.exp(-((since / 0.09) ** 2))
    }
    // Up from the slide over the tucked leg. The match lets him go sooner, so running takes over from it.
    const getUp = fall > 0 ? -1 : slideTime > 0 ? slideAge - 0.3 : s.slideCooldown > 0 ? slideDuration - 0.3 + 0.58 - s.slideCooldown : -1
    if (getUp > 0 && act.has('tackle_slide')) {
      const away = slideTime > 0 ? 0 : smooth((s.speed - 2.2) / 2.4)
      upAt = getUp
      riseTo(upAt, getting)
      upW = smooth(upAt / 0.1) * (1 - smooth((upAt - 0.52) / 0.24)) * (1 - 0.9 * away) * staged * (1 - drive)
      a.up.set(a.calm)
      a.up[0] = 0.02 * (fallSide === 1 ? -1 : 1)
      a.up[1] = getting.hips
      a.up[2] = a.restZ + getting.ahead
      act.put(a.up, upW)
      // A ball he may still win keeps the boot out for it, one that runs away from him does not.
      const ahead = live.watch && live.watch.y < 0.6 ? aux.subVectors(live.watch, live.at).dot(stretchDir.set(Math.sin(rawHeading), 0, Math.cos(rawHeading))) : 9
      const goes = ahead < 9 ? s.seenVel.dot(stretchDir) - s.smoothVel.dot(stretchDir) : 0
      // The sweep runs around the steered boot, up to .30 m either side of it.
      const wide = ahead < 9 ? Math.abs(aux.x * stretchDir.z - aux.z * stretchDir.x - (live.slideAside ?? 0)) : 9
      upReach = slideTime > 0 ? smooth((1.42 - ahead) / 0.2) * smooth((ahead - 0.3) / 0.2) * (1 - smooth(goes / 2.5)) *
        (1 - smooth((slideAge - 0.46) / 0.065)) * (1 - smooth((wide - .30) / .19)) : 0
      if (!jumped) upReach = s.reached + cap(upReach - s.reached, -dt / 0.09, dt / 0.06)
      act.meet *= 1 - upW
    }
    const off = live.stagger ?? 0
    s.reached = upReach
    if (upAt < 0) s.risenOn.fill(false)
    if (off > 0.1 && off > s.stagger + 0.08 && s.slideCooldown <= 0.01) {
      s.staggered = 0
      s.reelSize = cap((off - 0.02) / 0.32, 0.4, 1)
      // Knocked away from the man who did it.
      const from = live.rival ? aux.subVectors(live.rival, live.at).dot(left) : 0
      s.reelSide = Math.abs(from) > 0.12 ? -Math.sign(from) : fallSide
    } else if (s.staggered < 9) s.staggered += dt
    s.stagger = off
    if (s.staggered < 0.7 && !down && load < 0.05)
      act.lay('stumble', s.staggered, 0.8 * s.reelSize * (1 - inWay) * (1 - smooth((s.staggered - 0.3 * s.reelSize) / 0.36)) * staged * (1 - drive), s.reelSide > 0, 0, 0.4)
    // During a standing tackle the previous trap can still be fading.
    // Keep that pose from changing the reaching boot before it wins the ball.
    const standingChallenge = load > .2 && !slideTime && !winning
    if (s.trap > 0.002 && !down && !standingChallenge) {
      const w = s.trap * (1 - smooth((s.speed - 1.5) / 2.5)) * staged * (1 - drive)
      const high = claimed ? trapY : live.trapHeight ?? 0.3
      const on = claimed ? cap(taking, -0.3, 0.35) : (1 - rawTrap) * 0.26
      if (high > 1) act.lay('chest_control', on, w, false, w * quietly)
      else if (high < 0.62 && act.lay('trap', on, w, receiveSide > 0, w * quietly)) {
        act.boot = receiveSide > 0 ? 0 : 1
        act.meet = w * smooth((rawTrap - 0.4) / 0.4)
      }
    }
    if (h !== undefined && known > 0 && h > -0.52 && h < 0.66 && !down && act.has('header_jump')) {
      const low = s.headerAt.y
      const high = act.has('header_stand') ? s.headerHigh : 1
      const w = smooth((h + 0.52) / 0.16) * known * (1 - smooth((h - 0.38) / 0.27)) * staged
      // On the run his own stride carries him to the jump and away from the landing.
      // How high the jump has to be for the forehead to arrive where the ball does settles how long it lasts.
      // The capture is played to that measure, and in the air his hips follow one parabola, up and down again.
      const lift = low > 0.3 ? cap(low / scale - act.headAt('header_jump') - 0.2, -0.26, 0.36) + (h > 0.009 ? s.headerFix / scale : 0) : 0
      const leaves = 0.895, climb = Math.max(0.05, 1.24 + lift - leaves)
      const aloft = Math.sqrt((2 * climb * scale) / 9.81)
      const played = h < -aloft ? h + aloft - 0.24 : h < 0 ? (h * 0.24) / aloft : h < aloft ? (h * 0.31) / aloft : h - aloft + 0.31
      const flight = high * smooth((h + aloft + 0.1) / 0.12) * (1 - smooth((h - aloft) / 0.14))
      if (high < 0.998) act.lay('header_stand', h, w, false, 0)
      if (high > 0.002) {
        if (high < 0.998) {
          act.into('header_jump', played, high, false)
          act.legs = Math.max(act.legs, w * high * Math.max(quietly, flight))
        } else act.lay('header_jump', played, w, false, w * Math.max(quietly, flight))
      }
      if (h > -aloft && h < aloft) nod = high * (leaves + climb - (4.905 / scale) * h * h - act.hipsAt('header_jump', played))
      if (high < 0.998 && low > 0.3) {
        // Standing, he does not sit down for a low one. His hips stay up and he bends from them, chin tucked,
        // until his brow is as high as the ball.
        const tall = act.hipsAt('header_stand', 0), long = (act.headAt('header_stand') - tall) / Math.cos(standBow)
        let least = 0, most = 1.15, stands = standHips
        for (let i = 0; i < 9; i++) {
          bowed = (least + most) / 2
          // Bent right over, his knees give a little as well.
          stands = standHips - 0.05 * smooth((bowed - 0.55) / 0.4)
          if (stands + long * Math.cos(bowed) + 0.2 * Math.cos(0.5 * bowed) - 0.21 * Math.sin(0.5 * bowed) > low / scale) least = bowed
          else most = bowed
        }
        const bell = smooth((h + 0.3) / 0.24) * (1 - smooth((h - 0.1) / 0.26)) * (1 - high)
        nod += (1 - high) * (stands - act.hipsAt('header_stand', h))
        bow = (bowed - standBow) * bell
        const back = long * (Math.sin(bowed) - Math.sin(standBow))
        bowBack = back * bell
        stood2 = w * (1 - high) * (1 - smooth((s.speed - 3.6) / 1.4)) * (1 - smooth((h - mix(0.24, 0.07, smooth(s.speed / 2.2))) / 0.15))
        stoodAt = -0.03 - 0.8 * back
      }
    }
    if (throwWeight > 0.002) act.lay('throw_in', throwing, throwWeight * staged, false, throwWeight * staged * 0.9)
    s.beaten = stop > 0.01 ? s.beaten + dt : 0
    // Most of these are hands and shoulders, and walking on he keeps them up while the feet do their own work.
    const strolling = 1 - smooth((s.speed - 2.2) / 1.4)
    if (s.letGo > 0.01 && s.letting && !down) {
      const w = smooth(s.letGo) * (stood.has(s.letting) ? quietly : strolling) * staged
      gesture(act, s.lettingClip, s.lettingTime, w, id, 0.35, w * quietly)
    }
    if (stop > 0.01 && !down) mourn(act, s, despair, stop * quietly * staged, clock, id)
    else if (perform && s.gestureClip && act.has(s.gestureClip)) {
      const sits = perform === 'leg'
      const w = performing * (sits ? 1 : stood.has(perform) ? quietly : strolling) * staged
      gesture(act, s.gestureClip, performAge, w, id, sits ? 0.7 : 0.35, sits ? w : w * quietly)
    } else if (acting === 'protest' && !down) {
      act.lay('card_protest', elapsed < 1.7 ? elapsed - 0.9 : 0.4 + 0.4 * Math.cos((elapsed - 1.7) * 1.7), expression * quietly, id % 2 === 0)
    } else if (star && live.celebrate !== undefined && live.celebrationStyle === 4) {
      const since = live.celebrate - 0.81 - goalCut
      const w = smooth((since + 0.8) / 0.42) * (1 - smooth((since - 0.45) / 0.5)) * staged
      // Still running, he keeps his stride until he leaves the ground.
      const flight = smooth((since + 0.3) / 0.12) * (1 - smooth((since - 0.22) / 0.12))
      cheerFist = closed.goal_jump * w
      act.lay('goal_jump', since, w, id % 2 === 1, w * Math.max(quietly, flight))
    }
  }
  if (!jumped) act.ease(s.captured + dt / 0.06, s.capturedLegs + dt / 0.08)
  s.captured = act.body
  s.capturedLegs = act.legs
  const own = 1 - act.body
  const bracing = slide
  // The ball leaves the hands on the same clock whichever pose throws it.
  const letGo = tossing
  const dived = act.diving
  stumble *= own
  impact *= own
  grounded *= own
  rising *= own
  slide *= own
  pushUp *= own
  expression *= own
  // Sitting up to hold a leg takes over from lying there.
  const seat = perform === 'leg' ? 1 - performing : 1
  grounded *= seat
  rising *= seat
  s.gestureWeight = performing
  performing *= own
  tossing *= own
  const diveSign = dived > 0 ? s.diveSide : diveRaw >= 0 ? 1 : -1
  // For a straight low gather the keeper drops to a knee at contact.
  // His shoulders follow the initial reach, then roll over the ball.
  const tuck = s.caught >= 0 && s.diveSize < .3 ? smooth(s.caught / .12) : 1
  const fullReach = diveMag * (1.25 - 0.25 * diveMag) * tuck
  const gkReach = fullReach * (1 - dived)
  stage.fist[0] = stage.fist[1] = stage.spread[0] = stage.spread[1] = stage.grip[0] = stage.grip[1] = stage.point[0] = stage.point[1] = 0
  const speed = s.speed
  if (cheerFist > 0.002) shape(stage, 1, cheerFist)
  if (performing < s.gestureWeight && perform && s.gestureClip) shape(stage, closedIn[perform] ?? 0, s.gestureWeight - performing)
  const ground = Math.hypot(s.smoothVel.x, s.smoothVel.z)
  if (ground > 0.25) travel.copy(s.smoothVel).divideScalar(ground)
  else travel.copy(dir)
  const along0 = travel.dot(dir)
  const across0 = travel.dot(left)
  const angle = ground > 0.25 ? Math.atan2(across0, along0) : 0

  const reel = gk || act.has('stumble') ? 0
    : s.reelSize * smooth(s.staggered / 0.07) * (1 - smooth((s.staggered - 0.24 * s.reelSize) / 0.4)) * (1 - down) * (1 - drive) * staged * own

  // A man alongside: he leans into him on the run and in the air, and an arm keeps him off.
  if (live.rival && !gk && !wall) {
    aux.subVectors(live.rival, live.at)
    const across = aux.dot(left)
    if (Math.abs(across) > 0.18 || s.duel < 0.02) s.duelSide = across < 0 ? -1 : 1
    const close = (1 - smooth((Math.hypot(aux.x, aux.z) - 0.8) / 0.45)) * smooth((Math.abs(across) - 0.12) / 0.2) *
      (1 - smooth((Math.abs(aux.dot(dir)) - 0.4) / 0.4))
    s.duel = jumped ? close : damp(s.duel, close, 0.12)
  } else s.duel = jumped ? 0 : damp(s.duel, 0, 0.12)

  // --- Envelopes --------------------------------------------------------------------------
  evaluateHeader(h, header, s.headerUp)
  header.env *= known
  header.jumpArc *= known
  header.tuck *= known * smooth(s.headerUp / 0.3)
  // Eyes and neck go through the ball whichever pose carries them.
  const browed = header.env * (1 - down) * (1 - anthem) * (1 - filming)
  const headed = browed * own
  const headerLift = headed > 0.001 ? Math.max(0, s.headerUp * header.jumpArc - Math.max(0, live.at.y)) * headed : 0
  const celebrating = live.celebrate !== undefined ? smooth(live.celebrate / 0.28) * (gk && !star ? 0.4 : 1) : 0
  const cTime = live.celebrate ?? 0
  const style = live.celebrationStyle ?? Math.abs(id) % 5
  const kneeSlide = star && style === 3
    ? smooth((cTime - kneesFrom + cheerFrom) / 0.32) * (1 - smooth((cTime - kneesTo + cheerFrom) / 0.45)) * celebrating : 0
  let leap = 0
  if (celebrating > 0.001 && star && style === 4) {
    const arc = (from: number, span: number) => {
      const u = clamp((cTime - from) / span)
      return 4 * u * (1 - u)
    }
    leap = (arc(0.5 + goalCut, 0.62) + 0.55 * arc(1.62 + goalCut, 0.5) + 0.4 * arc(2.3 + goalCut, 0.46)) * celebrating * own
  }
  let hop = 0
  let dip = 0
  if (perform === 'jump' || perform === 'circle') {
    if (perform === 'jump') hopUpAndDown(performAge + hash(id, 41), 0.24)
    else hopUpAndDown(clock, ringHop)
    hop = hopping.air * performing
    dip = hopping.dip * performing
  }
  const nonSpecial = (1 - down) * (1 - anthem) * (1 - drive) * (1 - filming) * (1 - smooth(diveMag / 0.18)) * own
  const busy = nonSpecial * (1 - celebrating) * (1 - stop) * (1 - headed) * (wall || gk ? 0 : 1)
  const jostle = s.duel * busy * smooth((speed - 1.8) / 1.4) * (1 - s.shield) * (1 - reel)
  const jockey = s.jockey * busy
  const shield = s.shield * busy
  const block = inWay * busy * (claimed ? 1 - smooth((taking + .1) / .1) : 1)
  const blockLeg = (live.blockSide ?? 1) < 0 ? 0 : 1
  /** Up to the knee it is a leg that stops it, above that whatever he can turn into it. */
  const legged = 1 - smooth((s.blockAt.y - 0.36) / 0.16)
  /** Between knee and hip the thigh comes up into it, and only higher up does he turn away from it. */
  const thighed = (1 - legged) * (1 - smooth((s.blockAt.y - 1) / 0.2))
  const turnedAway = 1 - legged - thighed
  // At very close range, brace behind the dropping ball instead of lifting
  // a knee through it while its owner is still winding up.
  const closeBlock = block > .001 && live.rival
    ? block * thighed * smooth((1.5 - live.at.distanceToSquared(live.rival)) / .5) *
      smooth((.23 - s.blockAt.dot(dir)) / .18) * smooth((s.blockAt.dot(dir) + .41) / .21) *
      (1 - smooth((Math.abs(s.blockAt.dot(left)) - .27) / .13))
    : 0
  /** The ball knocks that leg back. */
  const knocked = smooth(stopping / 0.04) * (1 - smooth((stopping - 0.06) / 0.2))
  const trap = s.trap * busy * (1 - block)
  const trapHeight = cap(trapY, 0, 2)
  const cushion = claimed ? smooth(taking / 0.2) : smooth((1 - rawTrap) / 0.78)
  const footTrap = trap * (1 - smooth((trapHeight - 0.55) / 0.35))
  const thighTrap = trap * smooth((trapHeight - 0.35) / 0.3) * (1 - smooth((trapHeight - 1.05) / 0.35))
  const chestTrap = trap * smooth((trapHeight - 0.95) / 0.35)
  // The coded lunge only helps the captured one in. It must not pull him down again as that one lets go.
  /** The same three where a captured man does it. */
  const taking2 = s.trap * act.body * (1 - down) * (1 - drive) * (1 - block) * (1 - headed)
  const chested = taking2 * smooth((trapHeight - 0.95) / 0.35), booted = taking2 * (1 - smooth((trapHeight - 0.55) / 0.35))
  const lunge = evaluateStandingTackle(live.load ?? 0, wall, Boolean(gk), down, drive, s.slideCooldown) * own *
    (act.has('tackle_stand') ? 1 - smooth((0.51 - (live.load ?? 0) / 0.7) / 0.1) : 1)
  const frustrated = s.frustrated * busy
  const relief = s.relief * nonSpecial * (1 - celebrating) * (1 - gkReach)

  const ready = busy * (acting ? 0 : 1) * (1 - throwWeight) * (1 - trap) * (1 - lunge)
  const runUp = smooth((k + 0.41) / 0.24) * (1 - smooth((k + 0.165) / 0.05))
  const winding = Math.max(smooth((live.shotLoad ?? 0) / 0.71), runUp)
  if (jumped) {
    s.shotLoad = winding
    s.approach = clamp(live.approach ?? 0)
  } else {
    s.shotLoad = damp(s.shotLoad, winding, 0.072)
    s.approach = damp(s.approach, clamp(live.approach ?? 0), 0.105)
  }
  const coil = s.shotLoad * ready
  const chase = s.approach * ready * (1 - coil)
  const ballAway = live.watch ? Math.hypot(live.watch.x - live.at.x, live.watch.z - live.at.z) : 30
  const meet = chase * (1 - smooth((ballAway - 1.2) / 3.6))
  const forward = cap(s.accel.dot(dir) / 6, -1, 1)
  const burst = smooth((forward - 0.14) / 0.68) * smooth(speed / 0.8)
  const brake = smooth((-forward - 0.12) / 0.7) * smooth(speed / 1.35)
  const pursuit = (chase - meet) * smooth((along0 + 0.2) / 0.6)
  const wantAlert = live.watch && !live.relaxed && !gk && !stop && !celebrating && !perform && !acting && !anthem
    ? (1 - smooth((ballAway - 6) / 14)) * (1 - down) : 0
  s.alert = jumped ? wantAlert : damp(s.alert, wantAlert, 0.4)
  const alert = Math.max(s.alert, jockey)
  // Between bursts a spent player folds over or stands with hands on hips.
  const spent = busy * gait.stand * (1 - s.alert) * smooth((s.tired - 0.22) / 0.2)

  // --- The stride -------------------------------------------------------------------------
  const kicks = s.punt ? dropKick : strikes[gk ? 1 : (live.kickStyle ?? 0)] ?? strikes[0]
  if (drive > 0.02 && !gk) {
    // The kicking leg swings through while the other is mid-stance; it lands into the next stride.
    // On the run the swung leg lands in his stride, not after a long float.
    const phase = 0.46 + k * (k < 0 ? 1.4 : mix(live.kickStyle ? 0.95 : 1.25, 2.05, runThrough)) - 0.5 * kickFoot
    gait.guide(phase + 10, k < 0.36 ? smooth(drive / 0.7) : 0)
  }
  if (claimed && claimed !== 'chest' && drive < 0.02) {
    // One leg takes the ball, so the other has to be the one he stands on just then.
    gait.guide((receiveSide > 0 ? 0.5 : 0) + 0.9 * taking + 10, smooth((taking + 0.32) / 0.2) * (1 - smooth((taking - 0.06) / 0.1)) * 0.7)
  }
  if (block > 0.01) gait.guide((blockLeg ? 0 : 0.5) + 0.9 * stopping + 10, smooth((stopping + 0.24) / 0.15) * (1 - smooth((stopping - 0.05) / 0.1)) * 0.7)
  let braced = false
  // A shot is on its way: the keeper hops and lands on both feet as it is struck, set to go either way.
  if (gk) {
    const closing = -s.seenVel.dot(dir)
    const far = live.watch ? aux.subVectors(live.watch, live.at).dot(dir) : 0
    if (!jumped && s.set > 1.2 && closing > 10 && far > 3.5 && far < 28 && !live.holding && recovery < 0 && speed < 3 &&
      Math.abs(aux.dot(left) + (s.seenVel.dot(left) * far) / closing) < 5) s.set = 0
    else if (s.set < 9) s.set += dt
    // Straight at him and nearly there: no more strides, he takes it off both feet.
    const due = closing > 6 && far > 0 && !live.holding ? (far - gloveAhead) / closing : 9
    braced = speed < 2.6 && diveMag < 0.06 && act.diving < 0.5 && ((s.caught >= 0 && s.caught < 0.35) ||
      (due < 0.42 && Math.abs(aux.dot(left) + s.seenVel.dot(left) * due) < 0.7))
  }
  const upright = gk ? (1 - smooth(diveMag / 0.12)) * (1 - s.grip) * (1 - act.diving) * (1 - stop) : 0
  const hopUp = s.set < 0.13 ? Math.sin((Math.PI * s.set) / 0.13) * upright : 0
  const planted = smooth((s.set - 0.06) / 0.07) * (1 - smooth((s.set - 0.3) / 0.35)) * upright
  const still = wall || anthem > 0.5 || filming > 0.5 || diveMag > 0.12 || Boolean(perform && speed < 0.6) || braced || (upright > 0.5 && s.set < 0.26 && speed < 2.2)
  gait.advance(dt, speed, angle, scale, s.cycle, star && !celebrating && speed > 1, still, dir)
  gait.sample(speed, burst)

  root.rotation.set(0, heading, 0, 'YXZ')
  root.position.copy(live.at)
  if (finish) root.position.lerp(finish.root, filming)
  body.place(root.position, heading, scale)
  if (act.body > 0.001) {
    act.row[0] += diveShift
    act.row[1] += nod - Math.max(0, live.at.y) / scale
    body.load(act.row)
    for (let j = 0; j < 2; j++) {
      marks[j].at.copy(body.pos(leg[j] + 2))
      marks[j].q.copy(body.rot(leg[j] + 2))
      body.hinge(leg[j], marks[j].pole)
    }
  }
  if (gait.stand < 1) body.load(gait.row)

  // Lean into the push: the feet stay behind an accelerating body and ahead of a braking one.
  const leaning = nonSpecial * (1 - celebrating * 0.5) * (gk ? 0.4 : 1) * (1 - 0.6 * lunge)
  push.copy(s.accel).multiplyScalar(0.032).clampLength(0, 0.4)
  // The capture of a first step leans into it already.
  const onwards = push.dot(dir)
  if (onwards > 0.2) push.addScaledVector(dir, 0.2 - onwards)
  const backwards = push.dot(dir)
  if (backwards < 0) push.addScaledVector(dir, -backwards * 0.24)
  if (jumped) s.lean.copy(push)
  else s.lean.lerp(push, ease(dt, 0.05))
  shift.copy(s.lean).multiplyScalar(-0.5 * leaning * scale)
  const spread = 0.05 * brake + 0.055 * jockey + 0.03 * shield + 0.02 * Math.min(1, Math.abs(s.yawRate) / 5) +
    (gk ? (0.075 * (1 - s.grip) + 0.075 * planted) * (1 - gkReach) : 0.075 * hash(id, 78) * busy * gait.stand * (1 - s.alert)) + (wall ? 0.01 : 0) + (perform === 'crouch' || perform === 'knees' || perform === 'socks' ? 0.05 * performing : 0)
  const levels = feet[0].level
  gait.feet(
    body, dt, speed, live.at, dir, left, heading, travel, scale, restBoots(rig), a.toes, levels, studs(rig),
    shift, wall ? live.at.y : 0, spread, alert, 0, Boolean(gk),
  )

  // --- Whole-body pose --------------------------------------------------------------------
  const library = motionLibrary().live
  if (gait.stand > 0) {
    gait.rest(gait.stand >= 1 ? row : side2, clock, Math.max(alert, 0.4 * lunge) * (1 - anthem) * (perform ? 0 : 1))
    if (gait.stand < 1) {
      row.set(gait.row)
      blendPose(row, side2, gait.stand)
    }
  } else row.set(gait.row)
  const settled = Math.max(down, gk ? smooth(diveMag / 0.42) : 0, throwWeight * 0.8, wall ? 1 : 0, anthem, filming)
  if (settled > 0.001) blendPose(row, a.calm, settled)
  if (gk && !settled) blendPose(row, a.calm, (1 - s.grip) * (1 - smooth((speed - 1.8) / 2.2)) * 0.5)

  // Captured cheers once the run is over, and clapping or waving in the staged scenes.
  const running = smooth((speed - 0.5) / 1.8)
  const near = live.watch && !star ? ballAway : 9
  if (celebrating > 0.001 && !gk) {
    const w = celebrating * (1 - running) * (star ? (style === 1 || style === 2 ? 0 : smooth((cTime - (style === 3 ? kneesTo + 0.1 : 4.1)) / 0.5)) : smooth((near - 0.86) / 0.22))
    // Another cheer for every goal, and no two men on the same beat.
    const dealt = seed === undefined ? id : id + seed * 5.3
    if (w > 0.002) {
      const name = library.goal_fists && hash(dealt, 29) < (seed === undefined ? 0.3 : 0.14) ? 'goal_fists' : cheers[Math.floor(hash(dealt, 25) * 4.99)]
      shape(stage, closed[name], w)
      play(library[name], cTime - 0.9 + hash(dealt, 26) * (seed === undefined ? 1 : 1.5), w)
    }
  }
  if (performing > 0.001) {
    const name = perform === 'clap' ? 'applaud' : perform === 'wave' ? 'wave' : perform === 'raise' ? 'arms_up'
      : perform === 'beckon' ? 'shout' : ''
    if (name) shape(stage, closed[name], performing * (running > 0 ? 0.8 : 1))
    if (name) play(library[name], performAge * (0.94 + 0.12 * hash(id, 27)) + hash(id, 28) * 0.6, performing * (running > 0 ? 0.8 : 1), running > 0.5 ? 2 : 0)
  }

  // Strike: the captured swing, carried by the body he already has.
  if (drive > 0.001) {
    const usual = hash(id, 17) > 0.6
    // Most of the time his own way of striking it, now and then the other one.
    const other = !gk && (s.kickSeed < 0 ? usual : s.kickSeed < 0.35 ? !usual : usual)
    const clip = library[other ? (s.kickSeed >= 0 && kicks.other) || kicks.names[1] : kicks.names[0]]
    const tc = k < 0 ? k * 1.22 : s.kickSeed < 0 ? k : k * (0.93 + 0.15 * loop01(s.kickSeed * 5.7))
    const mirror = kickSign > 0
    // Whichever way he swings his arms, the leg of a hard shot is the one that goes right through the ball.
    const swung = !gk && (live.kickStyle === 1 || live.kickStyle === 3) ? library.kick_drive : clip
    samplePose(kickRow, swung, swung.contact, mirror)
    body.load(kickRow)
    const foot = leg[kickFoot] + 2
    contact.copy(body.pos(foot)).sub(root.position)
    samplePose(kickRow, swung, swung.contact + tc * swung.fps, mirror)
    body.load(kickRow)
    strikeAt.copy(body.pos(foot)).sub(root.position)
    strikeQ.copy(body.rot(foot))
    if (swung !== clip) blendPose(kickRow, samplePose(side2, clip, clip.contact + tc * clip.fps, mirror), 1, 4, 14)
    const upper = drive * mix(1, gk ? 1 : live.kickStyle ? 0.86 : 0.66, runThrough)
    blendPose(row, kickRow, drive * (live.kickStyle ? 0.92 : 0.85), 0, 1)
    blendPose(row, kickRow, upper, 1, 14)
  }
  if (act.body > 0.001) blendPose(row, act.row, act.body)
  body.load(row)
  const hips = body.hips
  // The captured walk and run hold the arms nearly still. They swing against the legs up to a sprint, which has its own.
  const swing = (speed < 1.2 ? 0.13 * smooth(speed / 1.2) : speed < 2.7 ? mix(0.13, 0.3, (speed - 1.2) / 1.5) : 0.3 * (1 - smooth((speed - 3.6) / 1.8))) *
    (1 - gait.stand) * nonSpecial * (1 - celebrating) * (1 - throwWeight) * (1 - s.grip) * (1 - signal) * (1 - 0.7 * performing) * (1 - 0.7 * expression) *
    (gk ? 0.6 : 1) * (gait.gear < 0 ? 0.5 : 1) * (1 - Math.min(1, Math.abs(gait.slant))) * (0.85 + 0.3 * hash(id, 90))
  if (swing > 0.004) {
    for (let j = 0; j < 2; j++) {
      const c = Math.cos(2 * Math.PI * (gait.phase + 0.5 * j - 0.18))
      body.turn(arm[j] + 1, left, -swing * (c + 0.35))
      // The elbow folds as the hand comes up in front and opens behind him.
      body.turn(arm[j] + 2, left, swing * (c < 0 ? -0.35 * c : -0.22 * c))
      if (!j) body.turn(Spine2, up, -0.26 * swing * c)
    }
  }
  // The hand hangs from the wrist: it trails the forearm up and drops as the arm goes back.
  const trailing = smooth((speed - 1.2) / 2.5) * (1 - gait.stand) * nonSpecial * (1 - s.grip) * (gk ? 0.4 : 1)
  for (let j = 0; j < 2; j++) {
    const at = 2 * Math.PI * (gait.phase + 0.5 * j - 0.18)
    hands.swing[j] = Math.cos(at) * (1 - gait.stand)
    if (trailing > 0.01) body.roll(arm[j] + 3, 0, 0, 1, trailing * (0.18 - 0.12 * Math.sin(at) + 0.2 * hands.swing[j]))
  }
  const striding = (1 - gait.stand) * nonSpecial * (1 - 0.5 * celebrating) * (gk ? 0.5 : 1)
  if (striding > 0.004 && speed > 1.5) {
    // Not every runner was captured leaning, but everybody who runs leans: a little more the faster he goes.
    const upright2 = Math.max(0.25, Math.cos(gait.slant)) * (gait.gear < 0 ? 0.2 : 1)
    const want = Math.min(0.245, 0.07 + 0.0227 * speed) * upright2 + 0.14 * gait.pushed
    const more = cap(1.12 * (want - gait.lean), -0.25, 0.28) * striding * smooth((speed - 1.5) / 1.5)
    body.turn(Pelvis, left, more * 0.4)
    body.turn(Spine, left, more * 0.3)
    body.turn(Spine1, left, more * 0.3)
    // The shoulders wind up against the hips.
    if (gait.gear > 0) body.turn(Spine2, up, -0.12 * striding * smooth((speed - 3.4) / 1.6) * Math.cos(2 * Math.PI * (gait.phase - 0.18)))
  }
  // Relaxed legs are nearly straight.
  if (!gk) hips.y += 0.03 * gait.stand * (1 - alert) * (1 - drive) * (1 - down)
  hips.x *= 1 - gkReach
  hips.x += gait.stand * (1 - anthem) * (wall ? 0 : 1) * (1 - down) * 0.018 * Math.sin(clock * 0.62 + id * 2.6)
  if (down > 0) {
    hips.x = mix(hips.x, a.restX, Math.min(1, down) * own)
    hips.z = mix(hips.z, a.restZ, Math.min(1, down) * own)
  }
  let kickPitch = 0
  let travels = 0
  if (drive > 0.001) {
    if (!gk) {
      // With several physics ticks per picture a strike can fall on the
      // first tick of the next picture. The knee must already be opening.
      // Lead the swing by up to half a tick, easing back to the measured
      // release with no change to the wind-up, impact or follow-through.
      const advance = k < 0 && plan && !jumped
        ? cap(dt - 1 / 30, 0, 1 / 120) * smooth((k + .068) / .044) * smooth(-k / .024) : 0
      evaluateKick(Math.max(k + advance, -0.14), false, scale, kickSign, kickOut, live.kickStyle, live.strikeHeight, plan?.finish)
    }
    // Step the hips over beside the ball so the kicking leg has room to swing.
    hips.x -= kickSign * 0.11 * drive
    // The weight comes over the standing leg and goes on through the ball.
    const over = 1 - smooth((speed - 0.8) / 2)
    const through = smooth((k + 0.03) / 0.2)
    travels = (live.kickStyle === 4 ? 0 : (gk && !s.punt ? 0.04 : 0.2) * through * over) * drive * (1 - smooth((k - 0.2) / 0.3))
    if (plan?.finish === 'chip') travels *= 0.4
    hips.z += (live.kickStyle === 4 ? 0 : 0.13 * drive * (1 - smooth((k - 0.2) / 0.3))) + travels
    if ((!gk || s.punt) && live.kickStyle !== 4) {
      // The captured kickers sit deep. A standing leg gives a little and pushes back.
      hips.y += (0.085 * (1 - through) + 0.05 * through) * drive
      // Lifted by the leg that goes through.
      if (!gk && (live.kickStyle ?? 0) > 0) hips.y += (live.kickStyle === 2 ? 0.07 : 0.03) * smooth((k - 0.02) / 0.12) * (1 - smooth((k - 0.2) / 0.2)) * drive
      kickPitch = (live.kickStyle === 1 || live.kickStyle === undefined ? 0.2 : 0.12) * drive * (1 - 0.6 * runThrough)
    }
    if (airborneStrike) {
      // The planted leg takes the load, leaving the other hip free to
      // rotate. A side volley needs room for the knee to open at impact.
      const reach = smooth(((live.strikeHeight ?? 0.45) - 0.36) / 0.6) * drive
      hips.x -= kickSign * reach * 0.145
      hips.z -= reach * 0.095
      body.turn(Spine, dir, kickSign * kickOut.trunkLean * 0.78 * drive)
      body.turn(Spine1, left, (kickOut.trunkPitch - 0.1) * drive)
      hips.y += 0.05 * drive
    } else if (live.kickStyle === 2) kickPitch -= 0.12 * drive
    if (!gk) {
      // Hip leads, then the chest turns and the far shoulder folds across.
      // Start from the captured posture, so the same correction works on
      // both sides of the body and for each player's preferred take.
      const whip = (struck ? 1 : 0.48) * effort * drive * (plan?.finish === 'chip' ? 0.54 : plan?.finish === 'driven' ? 0.85 : 1)
      const turn = kickSign * whip * (0.04 - 0.66 * unwind)
      body.turn(Pelvis, up, turn)
      body.turn(Spine, up, -turn * 0.63)
      body.turn(Spine2, up, -kickSign * whip * 0.46 * releaseShoulders)
      if (!airborneStrike) {
        hips.z -= whip * (0.06 + 0.036 * (1 - unwind))
        body.turn(Spine, dir, kickSign * whip * (0.145 - 0.08 * releaseShoulders))
        kickPitch += whip * (live.kickStyle === 2 ? 0.06 : 0.125 + 0.09 * unwind)
        if (plan?.finish === 'driven') kickPitch += 0.105 * drive
        if (plan?.finish === 'chip') kickPitch -= 0.13 * drive
      }
    }
    // Struck out of the air he leans back, away from the rising leg.
    if (s.punt) kickPitch -= 0.3 * smooth((k + 0.1) / 0.09) * (1 - smooth((k - 0.16) / 0.2))
  }

  // --- Hips, spine and balance ------------------------------------------------------------
  const lean = s.lean.length() * leaning
  // The men who were captured taking a ball down sit deeper than anybody does in a match.
  hips.y += 0.05 * booted + 0.075 * chested
  hips.y -= (0.075 * jockey + 0.045 * shield + (0.044 + 0.024 * chestTrap) * trap + 0.032 * coil + 0.023 * pursuit +
    0.041 * meet + (0.06 + 0.035 * smooth((speed - 3) / 3)) * brake * nonSpecial + 0.23 * lean + 0.11 * lunge + 0.02 * relief + 0.05 * spent * (id % 3 === 1 ? 1 : 0))
  if (acting === 'hurt') hips.y -= 0.1 * expression
  if (wall && live.load) hips.y -= live.load * 0.093
  if (lean > 0.004) {
    leanAxis.crossVectors(up, aux.copy(s.lean).normalize())
    // The hips go into the turn, the shoulders stay flatter.
    body.turn(Pelvis, leanAxis, lean * 0.62)
    body.turn(Spine1, leanAxis, lean * 0.24)
    hips.x += s.lean.dot(left) * leaning * 0.16
    hips.z += s.lean.dot(dir) * leaning * 0.16
  }
  body.moved()
  if (Math.abs(gait.slant) > 0.01 && gait.stand < 1) {
    // Hips follow the feet, shoulders stay square to play.
    const twist = gait.slant * 0.42 * (1 - gait.stand) * (1 - down) * (1 - drive)
    body.turn(Pelvis, up, twist)
    body.turn(Spine1, up, -twist * 0.55)
    body.turn(Spine2, up, -twist * 0.45)
  }
  const lead = cap(s.yawRate * 0.05 + wrapAngle(rawHeading - heading) * 0.35, -0.3, 0.3) * nonSpecial * (1 - stop) * (1 - celebrating)
  if (Math.abs(lead) > 0.002) {
    body.turn(Spine1, up, lead * 0.4)
    body.turn(Spine2, up, lead * 0.6)
  }
  // Far away, hands and eyes get their turn six times a second: never stiff, and nearly free.
  s.turn = jumped ? 0 : (s.turn + 1) % 10
  const small = s.turn === 0
  const breath = Math.sin(clock * (1.7 + 2.4 * s.exertion) + id)
  body.turn(Spine2, left, -(0.008 + 0.04 * s.exertion) * breath * (1 - down) * (gk ? 0.6 : 1))
  if (kickPitch) body.turn(Spine1, left, kickPitch)

  const jockeyLead = jockey > 0.001 ? cap(s.smoothVel.dot(left) / 2.6, -1, 1) : 0
  if (jockey > 0.001) {
    body.turn(Pelvis, up, (fallSide * 0.16 + 0.1 * jockeyLead) * jockey)
    body.turn(Spine, left, 0.16 * jockey)
    body.turn(Spine1, left, 0.12 * jockey)
    body.turn(Spine2, up, -(fallSide * 0.12 + 0.08 * jockeyLead) * jockey)
  }
  const shieldSide = s.shieldSide
  if (shield > 0.001) {
    // Turn the back into the challenger and sit against him.
    body.turn(Pelvis, up, -shieldSide * 0.22 * shield)
    body.turn(Spine, left, 0.14 * shield)
    body.turn(Spine1, up, -shieldSide * 0.18 * shield)
    body.turn(Spine1, dir, shieldSide * 0.16 * shield)
  }
  if (trap > 0.001) {
    const low = footTrap + thighTrap
    body.turn(Pelvis, up, receiveSide * 0.17 * low)
    body.turn(Spine1, left, (0.08 + 0.12 * cushion) * low + (-0.62 + 0.5 * cushion) * chestTrap)
    // Unfold the chest to leave space above a lifted knee. Otherwise the
    // shirt can take the ball before it actually arrives on the thigh.
    body.turn(Spine, left, -0.24 * thighTrap * (1 - cushion))
  }
  if (act.boot >= 0 && !gk && (live.load ?? 0) > 0.01 && act.meet > 0.001) {
    // Over the ball as he goes into it.
    body.turn(Spine, left, 0.12 * act.meet)
    body.turn(Spine1, left, 0.16 * act.meet)
  }
  if (poked > 0.001) {
    // Up and over the ball he has just won.
    hips.y += 0.07 * poked
    hips.z += 0.05 * poked
    body.moved()
    body.turn(Spine, left, 0.12 * poked)
    body.turn(Spine1, left, 0.1 * poked)
  }
  // The leg folded under him in a slide: he goes along on the outside of that thigh, not on the seat of his shorts.
  const under = fallSide === 1 ? -1 : 1
  if (hipped > 0.001) {
    body.turn(Pelvis, dir, -under * 0.5 * hipped)
    body.turn(Pelvis, up, under * 0.2 * hipped)
    body.turn(Spine1, dir, under * 0.24 * hipped)
    body.turn(Spine2, up, -under * 0.16 * hipped)
  }
  if (upW > 0.001) {
    // Over the hand beside him while he lifts his hips, then forward over the front boot.
    body.turn(Pelvis, dir, -under * 0.62 * getting.tip * upW)
    body.turn(Spine1, dir, -under * 0.38 * getting.tip * upW)
    body.turn(Pelvis, left, 0.5 * getting.bow * upW)
    body.turn(Spine, left, 0.28 * getting.bow * upW)
    body.turn(Spine1, left, 0.22 * getting.bow * upW)
  }
  if (block > 0.001) {
    const out = blockLeg ? -1 : 1
    // Down and across into the line of it. Higher up he turns his hip and shoulder to it and looks away.
    hips.y -= (0.07 * legged + 0.04) * block
    hips.z -= .19 * closeBlock
    hips.y += .10 * closeBlock
    hips.x += cap(0.55 * s.blockAt.dot(left), -0.24, 0.24) * block
    hips.z += cap(s.blockAt.dot(dir) - 0.3, 0, 0.12) * turnedAway * block
    body.moved()
    body.turn(Pelvis, up, -out * 0.55 * turnedAway * block)
    body.turn(Spine1, up, -out * 0.3 * turnedAway * block)
    body.turn(Spine1, dir, out * 0.16 * legged * block)
    body.turn(Spine1, left, (0.16 + 0.1 * legged - 0.14 * knocked) * block)
  }
  if (claimed === 'chest' && s.trap > 0.001) {
    // Leaning back under it with the chest out, so that it comes off him upwards. Then he folds over it.
    const back = s.trap * (1 - own) * (1 - 1.15 * cushion)
    // On the move his own legs carry him, and they do not sit as deep as the man who was captured standing.
    hips.y += 0.09 * Math.max(0, act.body - act.legs) * s.trap
    body.moved()
    body.turn(Pelvis, left, -0.12 * back)
    body.turn(Spine, left, -0.2 * back)
    body.turn(Spine1, left, -0.26 * back)
  }
  if (lunge > 0.001) {
    body.turn(Pelvis, up, -kickSign * 0.3 * lunge)
    body.turn(Pelvis, left, 0.1 * lunge)
    body.turn(Spine1, left, 0.26 * lunge)
    body.turn(Spine2, up, kickSign * 0.3 * lunge)
    hips.z += 0.12 * lunge
  }
  if (coil > 0.001) {
    body.turn(Pelvis, up, -kickSign * 0.16 * coil)
    body.turn(Spine1, up, kickSign * 0.31 * coil)
    body.turn(Spine1, dir, kickSign * 0.11 * coil)
    body.turn(Spine1, left, 0.095 * coil)
  }
  const carry = h !== undefined && s.headerUp > 0.05 && known > 0
    ? cap(wrapAngle(rawHeading - heading) * 0.45, -0.5, 0.5) * browed * (1 - smooth((h - 0.3) / 0.2)) : 0
  if (Math.abs(carry) > 0.002) {
    // In the air the hips keep going where they went; the shoulders send the ball where he wants it.
    body.turn(Spine1, up, carry * 0.45)
    body.turn(Spine2, up, carry * 0.55)
  }
  if (jostle > 0.002) {
    // Shoulder to shoulder: he sits against the other man and gives him a push with every stride.
    const shove = 0.75 + 0.25 * Math.sin(4 * Math.PI * gait.phase)
    body.turn(Pelvis, dir, -s.duelSide * 0.05 * jostle)
    body.turn(Spine1, dir, -s.duelSide * 0.12 * shove * jostle)
  }
  if (s.duel > 0.002 && browed > 0.002) body.turn(Spine1, dir, -s.duelSide * 0.13 * s.duel * browed)
  if (chase > 0.001) body.turn(Spine1, left, 0.09 * pursuit + 0.045 * meet)
  if (headed > 0.001) {
    const pitch = 0.15 * (header.crouch + header.landAbsorb) * headed
    hips.y += headerLift / scale - (0.1 * header.crouch + 0.09 * header.landAbsorb) * headed
    body.moved()
    body.turn(Spine, left, pitch * 0.45)
    body.turn(Spine1, left, pitch * 0.55)
  }
  if (browed > 0.001) {
    // Bent back like a bow, then the trunk snaps through the ball. The capture jumps, but it never does this.
    // Whoever is beaten to it checks himself: there is nothing left to go through.
    const snap = header.snap * (live.headLost ? 0.2 : 1) * (1 - 0.75 * cap(bow / 0.4, 0, 1))
    const whip = ((0.46 + 0.1 * s.headerHigh) * snap - (0.5 + 0.14 * s.headerHigh) * header.windBack) * browed
    // The hips swing the other way, or he would turn over in the air.
    body.turn(Pelvis, left, -0.25 * whip)
    body.turn(Spine, left, whip * 0.6)
    body.turn(Spine1, left, whip * 0.62)
    body.turn(Neck, left, whip * 0.2)
    if (Math.abs(bow) > 0.001) {
      const by = bow * browed
      hips.z -= bowBack * browed
      body.moved()
      body.turn(Pelvis, left, by * 0.5)
      body.turn(Spine, left, by * 0.3)
      body.turn(Spine1, left, by * 0.2)
      body.turn(Neck, left, -by * 0.4)
    }
    // Then the shoulders go on round after the ball, to wherever he has sent it.
    const sent = h! > 0 && live.watch && s.seenVel.lengthSq() > 9 && s.seenVel.dot(dir) > 0 ? cap(Math.atan2(s.seenVel.dot(left), s.seenVel.dot(dir)), -0.9, 0.9) * 0.4 : 0
    body.turn(Spine2, up, (kickSign * (0.22 * header.windBack - 0.12 * header.snap) + sent * header.snap) * browed)
  }
  cheer.time = cTime
  cheer.weight = celebrating * own
  cheer.style = style
  cheer.star = star
  cheer.near = near
  cheer.slide = kneeSlide
  cheer.jump = leap
  cheer.running = running
  if (celebrating > 0.001 && !gk) {
    stage.touch = live.touch
    cheerTorso(stage, cheer)
  }
  let bounce = 0
  if (celebrating > 0.001 && !star && near < 1.9 && running < 0.9) {
    hopUpAndDown(cTime + hash(id, 24), 0.13)
    const w = celebrating * (1 - smooth((near - 1.2) / 0.6)) * (1 - running) * (near < 0.9 ? 0.6 : 1)
    bounce = hopping.air * w
    dip = Math.max(dip, hopping.dip * w)
  }
  const air = leap * 0.42 + hop + bounce
  hips.y += (air - dip) / scale
  if (kneeSlide > 0.001) hips.y = mix(hips.y, 0.106 / scale + 0.368, kneeSlide)
  if (perform && performing > 0.001) {
    if (perform === 'crouch') hips.y = mix(hips.y, 0.46 + 0.008 * Math.sin(performAge * 1.7 + id), performing)
    else if (seated) hips.y = mix(hips.y, 0.13, performing)
    else if (perform === 'socks') hips.y -= 0.2 * performing
    else if (perform === 'helped') {
      const rising = mix(hips.y, mix(0.2, hips.y, smooth(performAge / 0.95)), 1 - smooth(performAge / 1.2))
      // The hand may be offered while the last fall is still blending
      // out. Continue from the hips he has instead of instantly sitting.
      hips.y = jumped ? rising : a.last[1] + cap(rising - a.last[1], -2.7 * dt, 3.2 * dt)
    }
    else if (perform === 'help') hips.y -= 0.07 * performing * (1 - smooth((performAge - 0.8) / 0.6))
    else if (perform === 'kneel') hips.y = mix(hips.y, 0.46, performing)
    else if (perform === 'knees') hips.y -= 0.075 * performing
    if (seated) hips.z -= 0.12 * performing
  }
  body.moved()
  if (perform) performTorso(stage, perform, performAge, performing)
  const sinking = s.letting ? smooth(s.letGo) * own : 0
  if (sinking > 0.002) performTorso(stage, s.letting!, s.lettingTime, sinking)

  // --- Nobody stands like a statue --------------------------------------------------------
  // Weight goes from one leg to the other, and every so often hands find something to do.
  const resting = (gk ? nonSpecial * (1 - s.grip) * smooth((ballAway - 28) / 14) : busy) * gait.stand * (1 - 0.8 * s.alert) * (1 - spent) * (1 - expression)
  s.calm = Math.min(resting * (1 - lunge) * (1 - drive), s.calm + dt * 1.3)
  const calm = s.calm
  let fidget: Performance | undefined
  let fidgetTime = 0
  let fidgeting = 0
  if (calm > 0.01) {
    const shiftFor = 3.2 + 3.4 * hash(id, 71)
    const turnAt = clock / shiftFor + 7 * hash(id, 72)
    const nth = Math.floor(turnAt)
    const settled2 = smooth(((turnAt - nth) * shiftFor) / 0.9)
    const side = mix(leanTo(id, nth - 1), leanTo(id, nth), settled2)
    // He dips a little as the weight goes across.
    const across = calm * (perform ? 0.6 : 1)
    hips.x += 0.062 * side * across
    hips.y -= 0.02 * Math.abs(side) * across + 0.018 * Math.sin(Math.PI * settled2) * across
    body.moved()
    body.turn(Pelvis, dir, 0.085 * side * across)
    body.turn(Spine1, dir, -0.11 * side * across)
    body.turn(Pelvis, up, 0.13 * side * across)
    body.turn(Spine1, up, -0.05 * side * across)
    body.turn(Spine1, left, 0.035 * Math.sin(clock * 0.37 + id * 2.2) * across)
    if (!perform && !live.wall) {
      const every = 4.6 + 3.6 * hash(id, 73)
      const slotAt = clock / every + 11 * hash(id, 74)
      const slot = Math.floor(slotAt)
      const luck = hash(id * 3.7 + slot * 1.31, 75)
      if (luck >= 0.72) {
        // Or he just stands the way he likes to stand.
        const habit = loop01(hash(id, 79) + slot * 0.375)
        fidget = habits[Math.floor(habit * habits.length)]
        fidgetTime = (slotAt - slot) * every
        fidgeting = fidget ? calm * smooth(fidgetTime / 0.7) * (1 - smooth((fidgetTime - every + 0.75) / 0.7)) : 0
        if (fidget) performTorso(stage, fidget, fidgetTime, fidgeting)
      } else {
        const long = 2 + 1.6 * hash(id + slot * 2.3, 76)
        fidgetTime = (slotAt - slot) * every - (every - long) * hash(id + slot * 5.1, 77)
        if (fidgetTime > 0 && fidgetTime < long) {
          const far = s.alert < 0.25
          fidget = fidgets[Math.floor((luck / 0.72) * (far ? fidgets.length : 4))]
          fidgeting = calm * smooth(fidgetTime / 0.55) * (1 - smooth((fidgetTime - long + 0.6) / 0.6))
          if (fidget === 'socks') {
            hips.y -= 0.2 * fidgeting
            body.moved()
          }
          performTorso(stage, fidget, fidgetTime, fidgeting)
        } else {
          // In between, his hands have somewhere to be as well.
          fidget = habits[Math.floor(loop01(hash(id, 79) + slot * 0.375) * habits.length)]
          const wait = (every - long) * hash(id + slot * 5.1, 77)
          const into = (slotAt - slot) * every
          const left2 = into < wait ? wait - into : every - into
          const been = into < wait ? into : into - wait - long
          fidgetTime = Math.max(0, been)
          fidgeting = calm * smooth(been / 0.6) * smooth(left2 / 0.5)
          performTorso(stage, fidget, fidgetTime, fidgeting)
        }
      }
    }
  }
  const grief = stop * own
  if (grief > 0.001) {
    const heave = 0.02 * Math.sin(clock * 3.2 + id)
    if (despair === 1 || despair === 4) {
      hips.y -= 0.075 * grief
      body.moved()
    }
    const fold = griefFold[despair]
    body.turn(Spine, left, (fold * 0.55 + heave) * grief)
    body.turn(Spine1, left, (fold * 0.45 + heave) * grief)
  }
  if (spent > 0.01 && id % 3 === 1) {
    body.turn(Spine, left, (0.42 + 0.03 * breath) * spent)
    body.turn(Spine1, left, 0.22 * spent)
  }
  if (frustrated > 0.001) body.turn(Spine1, left, -0.09 * frustrated)
  if (relief > 0.001) body.turn(Spine1, left, (0.06 + 0.04 * Math.sin(clock * 2.5 + id)) * relief)
  if (expression > 0.001) reactTorso(stage, acting!, elapsed, expression)
  if (stumble > 0.001) body.turn(Spine2, left, 0.32 * stumble)
  if (reel > 0.001) {
    // Robbed of the ball or bumped: the shoulders go one way, the hips sink, and he catches himself.
    const beat = Math.exp(-s.staggered * 4) * Math.cos(s.staggered * 13)
    hips.y -= 0.085 * reel
    hips.x += s.reelSide * 0.07 * reel
    body.moved()
    body.turn(Pelvis, dir, -s.reelSide * 0.13 * reel)
    body.turn(Pelvis, up, s.reelSide * 0.22 * reel)
    body.turn(Spine, left, (0.26 + 0.1 * beat) * reel)
    body.turn(Spine1, dir, s.reelSide * (0.2 + 0.12 * beat) * reel)
    body.turn(Spine2, up, -s.reelSide * 0.34 * reel)
  }
  if (throwWeight > 0.001) {
    // Load both knees and arch, then snap forward through the release.
    hips.y -= throwWeight * own * (0.045 * (1 - release) + 0.055 * smooth(throwing / 0.16))
    body.moved()
    // Hips forward and the back bent like a bow, then the whole trunk comes through.
    const pitch = (release * 1.02 - 0.5) * throwWeight * own
    hips.z += 0.11 * (1 - release) * throwWeight * own
    body.moved()
    body.turn(Pelvis, left, 0.12 * (release - 0.4) * throwWeight * own)
    body.turn(Spine, left, pitch * 0.4)
    body.turn(Spine1, left, pitch * 0.35)
    body.turn(Spine2, left, pitch * 0.25)
  }

  // --- Goalkeeper -------------------------------------------------------------------------
  // First the palms meet it, then the fingers close. A low-rate frame
  // should not jump halfway to the carrying pose on the save itself.
  const caughtWeight = !jumped && s.caught >= 0 ? smooth(s.caught / .095) : 1
  const grip = s.grip * caughtWeight * (1 - drive) * (1 - letGo * smooth((send + windup) / (0.54 * windup)))
  const brace = smooth((recovery - 0.18) / 0.22) * (1 - smooth((recovery - 0.49) / 0.34)) * (1 - dived)
  const gkRel = cap((gk ? s.keeperHeight : 1) - live.at.y, 0.1, 2.55)
  const gkLow = 1 - smooth((gkRel - 0.35) / 0.55)
  const gkHigh = smooth((gkRel - 1.25) / 0.85)
  const gkReady = gk
    ? Math.max(smooth(diveMag / 0.12), (1 - grip) * (1 - smooth((speed - 1.8) / 2.2))) *
      (1 - anthem) * (1 - drive) * (1 - tossing) * (1 - stop * (1 - smooth(diveMag / 0.14))) * own : 0
  const sway = Math.sin(2.55 * clock + id * 1.61) * Math.cos(1.74 * clock + id)
  const gkAlert = gk && live.watch && !anthem && !stop
    ? (1 - smooth((ballAway - 10) / 22)) * (1 - gkReach) * (1 - grip) : 0
  let gkRoll = 0
  if (gkReady > 0.001) {
    const spring = (0.01 + 0.014 * gkAlert) * Math.abs(Math.sin(clock * 4.8 + id)) - 0.005
    // Lower as the ball comes nearer, and lower still when he has landed for the shot.
    const set = 0.773 - 0.058 * gkLow + 0.03 * gkHigh + spring - 0.036 * brace - 0.03 * gkAlert - 0.055 * planted + 0.032 * hopUp
    const flight = 0.63 - 0.35 * gkLow + 0.59 * gkHigh - Math.min(0.32, Math.max(0, live.at.y) * 0.42)
    // Compress through the push-off and again as the legs come back underneath.
    const want = mix(set, Math.max(0.25, flight), gkReach) - 0.039 * Math.sin(Math.PI * gkReach)
    hips.y = mix(hips.y, want, gkReady)
    hips.x = mix(hips.x, 0.029 * sway * (1 - gkReach), gkReady)
    hips.z *= 1 - gkReady
    body.moved()
    const bow = (0.3 + 0.13 * gkLow - 0.08 * gkHigh) * gkReady * (1 - 0.82 * gkReach)
    body.turn(Spine2, dir, 0.036 * sway * gkReady * (1 - gkReach))
    body.turn(Spine, left, bow * 0.48 * (1 - gkReach))
    body.turn(Spine1, left, bow * 0.62)
    body.turn(Spine1, up, -diveSign * 0.15 * gkReach * gkReady)
    // Positive dives reach toward the left hand, so the body rolls the other way.
    gkRoll = -diveSign * (1.34 + 0.14 * gkLow - 0.48 * gkHigh) * gkReach * gkReady
    body.turn(Pelvis, dir, gkRoll)
  }
  if (brace > 0.001) {
    body.turn(Spine1, left, 0.36 * brace)
    body.turn(Spine2, up, diveSign * 0.2 * brace)
  }
  if (gk && live.kickStyle === 2 && send > -0.04 && send < 0.5) {
    // The throwing shoulder goes on through after the ball.
    const on = act.body * smooth((send + 0.03) / 0.14) * (1 - smooth((send - 0.2) / 0.24))
    body.turn(Spine1, up, 0.16 * on)
    body.turn(Spine2, up, 0.22 * on)
    body.turn(Spine1, left, 0.14 * on)
  }
  if (tossing > 0.001) {
    if (live.kickStyle !== 2) {
      // Down on a bent front leg to roll it.
      hips.y -= 0.26 * tossing
      hips.z += 0.08 * tossing
      body.moved()
      body.turn(Spine, left, 0.5 * tossing)
      body.turn(Spine1, left, 0.3 * tossing)
    }
    body.turn(Spine1, left, (0.08 + 0.18 * tossArc) * tossing)
    body.turn(Spine1, up, tossing * (0.34 * (1 - tossArc) - 0.28 * tossArc))
  }

  // Out of a slide he comes up through a crouch, gathering his balance before he stands tall.
  const gather = upAt > 0 ? 0 : (1 - slide) * smooth(s.slideCooldown / 0.42) * own
  if (gather > 0.001 && !fall) {
    hips.y -= 0.15 * gather
    body.moved()
    body.turn(Pelvis, left, 0.13 * gather)
    body.turn(Spine1, left, 0.24 * gather)
    body.turn(Spine2, left, 0.1 * gather)
  }

  // --- Down on the ground -----------------------------------------------------------------
  if (down > 0.001) {
    hips.y += (0.238 - 0.035 * impact + 0.116 * press - hips.y) * grounded + (0.51 - hips.y) * rising
    hips.y = mix(hips.y, 0.205 - 0.045 * strike + 0.11 * pushUp, slide)
    body.moved()
    // Pitch the whole body into the landing; transfer weight from the palms to one boot to rise.
    body.turn(Pelvis, left, (1.04 + 0.08 * impact - 0.18 * press) * grounded + 0.32 * rising)
    body.turn(Pelvis, dir, -fallSide * ((0.075 + 0.32 * s.fallRoll * smooth((fall - 0.2) / 0.1) * (1 - press)) * grounded + 0.29 * slide))
    body.turn(Spine1, left, (0.27 + 0.05 * impact) * grounded + 0.43 * rising + 0.93 * pushUp - (0.57 + 0.48 * strike) * slide)
    body.turn(Spine2, up, fallSide * (0.07 * grounded - 0.3 * slide))
  }
  if (finish && filming > 0) {
    for (let i = 0; i < 22; i++) body.settle(i, filming)
    hips.y = mix(hips.y, finish.h / scale, filming)
    body.moved()
    body.turn(Pelvis, up, filming * finish.hips)
    body.turn(Spine, up, filming * (finish.chest - finish.hips) * 0.58)
    body.turn(Spine1, up, filming * (finish.chest - finish.hips) * 0.42)
    body.turn(Spine, dir, filming * finish.bank)
    body.turn(Spine, left, filming * finish.bend * 0.56)
    body.turn(Spine1, left, filming * finish.bend * 0.44)
  }

  headShift.set(0, 0, 0)
  const chesting = claimed === 'chest' ? s.trap * (1 - headed) : 0
  if (chesting > 0.01 && live.watch) {
    // The breastbone goes to where the ball will be, and gives a hand's width as it lands.
      aux.copy(live.at).add(s.claimAt).sub(body.pos(Spine2)).addScaledVector(dir, -(0.259 + 0.08 * cushion) * scale)
    headShift.copy(left).multiplyScalar(aux.dot(left) * 0.85).addScaledVector(dir, aux.dot(dir)).clampLength(0, 0.2 * scale).multiplyScalar(chesting * (1 - 0.6 * cushion))
    hips.x += headShift.dot(left) / scale
    hips.z += headShift.dot(dir) / scale
    // Up on his toes or down at the knees for it, until it is there.
    s.chestUp = jumped ? 0 : taking < 0.02 ? damp(s.chestUp, cap((aux.y - 0.02 * scale) / scale, -0.05, 0.07), 0.05) : s.chestUp * Math.exp(-dt / 0.15)
    hips.y += s.chestUp * chesting
    body.moved()
    headShift.set(0, 0, 0)
  } else if (chestTrap + thighTrap > 0.01 && live.watch && headed < 0.05) {
    // Get the chest or the thigh behind the ball, and give a little as it lands.
    const w = Math.min(1, chestTrap + thighTrap) * (1 - 0.7 * cushion)
    // Set the pelvis behind the eventual meeting point. Following
    // the approaching ball itself pushes the shirt into its flight
    // and then jerks the hips back on the very frame of the touch.
    const knee = claimed === 'thigh'
    if (knee && taking <= 0) aux.copy(s.claimAt)
    else aux.copy(live.watch).sub(live.at)
    const want = aux.dot(dir) - (chestTrap > thighTrap ? 0.27 : 0.4) * scale
    // If the pass overtakes the runner behind his hip, take the
    // supporting step back far enough to keep the shorts clear.
    const behind = knee ? smooth(-aux.dot(dir) / (.2 * scale)) *
      (1 - smooth((Math.abs(aux.dot(left)) / scale - .425) / .105)) * (1 - smooth((aux.y - .7) / .2)) : 0
    // When turning away from a rising pass the projected landing
    // point can be well ahead of the actual ball. Keep the hip clear
    // of the current flight until the ball curls around to the front.
    let trailing = 0
    if (knee && !star && live.watch.y < .7 && taking <= 0) {
      const x = live.watch.x - live.at.x, z = live.watch.z - live.at.z
      const front = x * Math.sin(rawHeading) + z * Math.cos(rawHeading)
      const aside = x * Math.cos(rawHeading) - z * Math.sin(rawHeading)
      trailing = smooth((Math.abs(aside) - .24) / .065) * smooth((.11 - front) / .2) *
        smooth((s.seenVel.y + .1) / .85)
    }
    const front = aux.dot(dir)
    // A ball dropping behind the heel can lose its horizontal speed
    // before a thigh forecast becomes a lower touch. Keep the knee
    // out of its path while it drops to boot height.
    const fallingBehind = knee && !star && taking === 0 && live.watch
      ? .6 * smooth((.74 - aux.y) / .14) * smooth((-s.seenVel.y - 1.65) / .7) * smooth(-front / .14) : 0
    const overtaking = knee ? Math.max(passingThrough, fallingBehind) *
      smooth(-front / .09) * (1 - smooth((Math.abs(aux.dot(left)) - .2) / .1)) * (1 - smooth((aux.y - .7) / .2)) : 0
    const highSide = knee ? smooth((aux.y - .9) / .17) * smooth((Math.abs(aux.dot(left)) - .16) / .15) *
        smooth((.12 - front) / .12) : 0
    headShift.copy(left).multiplyScalar(aux.dot(left) * (knee ? .45 - .85 * trailing - (star ? 1 : 2.65) * highSide : .8))
      .addScaledVector(dir, mix(want * (1 - trailing), .07 * smooth((front + .3) / .15), overtaking))
      .clampLength(0, (knee ? .285 + .105 * behind + (markerGap ? .018 : 0) : .15) * scale).multiplyScalar(w)
    hips.x += headShift.dot(left) / scale
    hips.z += headShift.dot(dir) / scale
    if (knee) {
      // Come tall on the supporting leg for a high ball. The ankle
      // should stay below the knee through the entire receiving action.
      const high = smooth((s.claimAt.y - .92) / .22) * w
      hips.y += .104 * high + .035 * behind * w
      const chestLine = aux2.subVectors(body.pos(Spine2), body.pos(Pelvis))
      const lean = Math.atan2(chestLine.dot(dir), Math.max(.1, chestLine.y))
      const back = cap(-.14 - lean, -.46, 0) * smooth((s.claimAt.y - .72) / .23) * w
      body.turn(Spine, left, back * .67)
      body.turn(Spine1, left, back * .33)
    }
    body.moved()
    headShift.set(0, 0, 0)
  }


  // --- Legs: where each boot must be ------------------------------------------------------
  const steps = gait.steps
  let need = 0
  /** How far the hips have to go after a boot that is stretched out for the ball. */
  let lungeTo = 0
  let stretch = 0
  const tackling = !gk && !down && (live.load ?? 0) > 0.01 && !winning
  const sliding = !gk && slideTime > 0
  const dribbling = star && live.tap !== undefined && live.watch && !gk && act.legs < 0.01 && drive < 0.01 &&
    celebrating < 0.01 && down < 0.01 && lunge < 0.01 && trap < 0.01 && headed < 0.01 && !perform && !wall
  const tap = live.tap ?? 9
  const touchWeight = dribbling ? smooth((tap + 0.102) / 0.099) * (1 - smooth(tap / 0.064)) : 0
  let touchLeg = -1, guide = 0
  for (let j = 0; j < 2; j++) {
    const o = steps[j]
    const side = j ? -1 : 1
    const { q, level, support } = feet[j]
    const flatY = -level * scale
    const kicking = j === kickFoot
    boot.copy(o.ankle)
    qBoot.copy(o.q)
    pole.copy(o.pole)
    o.curl = 0
    let taken = 0
    const take = (w: number) => {
      if (w > taken) taken = w
    }
    if (wall && live.at.y > 0.015) {
      const airborne = smooth(live.at.y / 0.11)
      qBoot.slerp(turned(airborne * 0.41, heading + side * 0.13, q), 1)
      boot.y += (0.037 * smooth((live.at.y - 0.16) / 0.15) - 0.034 * airborne) * scale
    }
    if (act.legs > 0.001) {
      boot.lerp(marks[j].at, act.legs)
      qBoot.slerp(marks[j].q, act.legs)
      pole.lerp(marks[j].pole, act.legs)
      if (dived > 0.01) {
        // His legs trail behind him in the air, and hip, knee and boot reach the ground one after the other. No leg
        // stays up over a man who is lying.
        const lying = recovery >= 0 || s.fell > 0 ? smooth((0.72 * scale - s.hangAt) / (0.4 * scale)) : 0
        const rest = mix(Math.max(0.12 * scale, s.hangAt - (side === diveSign ? 0.24 : 0.06) * scale), (side === diveSign ? 0.12 : 0.23) * scale, lying)
        if (boot.y > rest) {
          const by = (boot.y - rest) * dived
          boot.y -= by
          // As it comes down it goes out, or the knee would have to fold under him.
          boot.addScaledVector(left, -diveSign * 0.12 * by)
        }
      }
      take(act.legs)
      if (act.boot === j && act.meet > 0.01 && live.watch) {
        // The capture knows roughly where the ball is; the last few centimetres are for the real one.
        if (claimed && taking < 0) aux.copy(s.claimAt)
        else aux.copy(live.watch).sub(live.at)
        const ahead = aux.dot(dir), aside = aux.dot(left)
        if ((tackling || sliding) && ahead > (sliding ? -.235 : -.1) && aux.y < 0.75 && ahead * ahead + aside * aside < 2.56) {
          // Straight at it, wherever it is round him, and the hips go after the boot.
          const far = Math.hypot(ahead, aside), at = cap(far - (sliding ? R + 0.2 * scale : 0.17), 0.12, 1.1 * scale) / Math.max(0.05, far)
          goal.copy(live.at).addScaledVector(dir, ahead * at).addScaledVector(left, cap(aside * at, -0.62, 0.62))
          goal.y = Math.max(flatY, live.at.y + aux.y - 0.03)
          lungeTo = act.meet * act.legs * smooth((1.6 - far) / (sliding ? 0.29 : 0.13))
          // As soon as the ball is running away, release the hip and
          // ankle together, before the tucked leg takes the man's weight.
          if (sliding) {
            const leaving = s.seenVel.dot(dir) - s.smoothVel.dot(dir)
            // A wide deflection can change measured velocity before
            // the toe completes its sweep. Central tackles can release
            // immediately so the boot settles under the rising hips.
            const wide = smooth((Math.abs(aside) - .32) / .13)
            const away = Math.max(1 - wide, smooth((far - 1.28) / .2), smooth((slideAge - .32) / .1))
            lungeTo *= 1 - smooth((leaving - .3) / 1.5) * smooth((slideAge - .22) / .106) * away
            const acrossBody = smooth((-side * aside - .25) / .13)
            if (acrossBody > 0) {
              // Turn the toe towards a ball on the other side of the
              // body before the knee straightens.
              const yaw = cap(Math.atan2(aside, ahead), -.68, .68)
              qBoot.slerp(turned(-.12, heading + yaw, q), acrossBody * lungeTo)
            }
          }
          boot.lerp(goal, lungeTo)
        } else if (ahead > 0.1 && ahead < 1.5 && Math.abs(aside) < 0.7 && aux.y < 0.75) {
          goal.copy(live.at).addScaledVector(dir, cap(ahead - 0.17, 0.12, 0.86 * scale)).addScaledVector(left, cap(aside, -0.42, 0.42))
          // Along the ground the boot stands behind it. Out of the air its inside comes up level with it.
          goal.y = Math.max(flatY, live.at.y + aux.y - 0.03 + 0.09 * smooth((aux.y - 0.2) / 0.2))
          boot.lerp(goal, act.meet * act.legs * 0.85)
          // The inside of the boot to the ball, whatever the man who was captured did with his.
          if (claimed === 'foot') qBoot.slerp(turned(-0.1, heading + side * 0.85, q), act.meet * act.legs * 0.8)
        }
      }
    }
    // Meet the ball in stride with the inside of whichever boot is swinging through. Where that puts it down, there it stays.
    const drawn = a.limbs[j].drawn
    if (star && live.watch && !gk && act.legs < 0.01 && celebrating < 0.01 && drive < 0.01 && down < 0.01 && lunge < 0.01 && trap < 0.01 && headed < 0.01 && !perform && gait.gear > 0 && !gait.holds(j)) {
      aux3.copy(boot)
      let touch = applyDribbleTouch(boot, live.at, live.watch, dir, left, side, o.age, flatY, scale, speed, aux, aux2)
      if (touchWeight > 0.001 && o.age > -0.39 && o.age < 0.09 && live.watch.y < 0.24) {
        aux.subVectors(live.watch, live.at)
        const ahead = aux.dot(dir), across = aux.dot(left)
        const w = touchWeight * smooth((ahead - 0.18) / 0.16) * smooth((0.93 - ahead) / 0.18) *
          smooth((0.525 - Math.abs(across)) / 0.19) * smooth((speed - 0.36) / 0.6)
        if (w > 0.01) {
          // Turn the inner edge across a cut instead of scissoring
          // through the planted leg. Use the outside on a wide touch.
          const inside = smooth((-side * across - 0.09) / 0.14)
          const outside = smooth((side * across - 0.16) / 0.2)
          const yaw = -0.21 - 0.46 * inside + 0.55 * outside, pitch = 0.075
          const offset = 0.047 + 0.117 * inside - 0.143 * outside
          const height = Math.max(flatY + 0.035 * scale, live.watch.y + 0.007)
          const points = feet[j].points
          const reach = points ? bootContact(points, scale, side, yaw, pitch, R + height - live.watch.y, offset) : -0.29
          goal.copy(live.watch).addScaledVector(dir, reach).addScaledVector(left, offset * side).setY(height)
          boot.lerp(goal, w)
          qBoot.slerp(turned(pitch, heading + side * yaw, q), w)
          touchLeg = j
          guide = w
          touch = Math.max(touch, w)
        }
      }
      if (touch > 0.005) {
        qBoot.slerp(turned(-0.05, heading + side * 0.3, q), touch * 0.6 * (1 - (touchLeg === j ? guide : 0)))
        drawn.subVectors(boot, aux3)
        boot.copy(aux3)
      } else drawn.multiplyScalar(Math.exp(-dt / 0.05))
    } else if (gait.holds(j)) drawn.y *= Math.exp(-dt / 0.02)
    else drawn.multiplyScalar(Math.exp(-dt / 0.05))
    if (jumped) drawn.set(0, 0, 0)
    boot.add(drawn)
    if (lunge > 0.001 && kicking) {
      goal.copy(live.at).addScaledVector(dir, 0.66 * scale).addScaledVector(left, side * 0.05 * scale)
      goal.y = flatY + 0.05 * scale
      boot.lerp(goal, lunge)
      qBoot.slerp(turned(-0.22, heading + side * 0.62, q), lunge)
      take(lunge)
    }
    if (coil > 0.001 && kicking && !gk) {
      // Shoot is held: the next time that leg swings it stays back, cocked for the strike. Standing, he is up on its toe.
      const behind = smooth((o.age - 0.1) / 0.1) * (1 - smooth((o.age - 0.36) / 0.13)) * (1 - o.down)
      const w = coil * mix(0.85 * behind, 0.7, gait.stand)
      if (w > 0.001) {
        goal.copy(live.at).addScaledVector(dir, -mix(0.42, 0.26, gait.stand) * scale).addScaledVector(left, side * 0.15 * scale)
        turned(mix(1.25, 0.8, gait.stand), heading + side * 0.12, q)
        goal.y = mix(0.47 * scale, sole(qAux, support, scale), gait.stand)
        boot.lerp(goal, w)
        qBoot.slerp(qAux, w)
        take(w)
      }
    }
    if (drive > 0.001) {
      if (kicking) {
        // A strike called at once still has to show the leg going back, so it is there in a frame or two.
        const legWeight = smooth((k - kickStart) / Math.max(0.035, -kickStart * 0.4)) *
          (1 - smooth((k - mix(legStay, struck ? 0.1 : 0.02, runThrough)) / mix(kickFade + kickStay - legStay, struck ? 0.17 : 0.1, runThrough))) * (1 - down)
        const volley = live.kickStyle === 4
        const yaw = volley ? -0.27 : kicks.open - 0.23
        const pitch = volley ? -0.68 : s.punt ? 0.2 : -0.09
        const lateral = volley ? 0.115 : -0.025
        const points = feet[j].points
        if (!Number.isFinite(a.contactOffset)) {
          const compression = finishCrush * (plan ? cap(plan.speed / 24, 0.18, 1) : 1)
          a.contactOffset = points ? bootContact(points, scale, side, yaw, pitch,
            volley ? R - 0.07 * scale : kicks.height, lateral * scale, compression, plan?.up) + 0.001 : impactX
        }
        const offset = a.contactOffset
        if (volley) {
          goal.copy(live.at).addScaledVector(dir, (plan?.reach ?? 0.56) + offset + kickOut.swingFwd).addScaledVector(left, (plan?.width ?? 0) + kickOut.swingLat)
          goal.y = kickOut.swingY
          qBoot.slerp(turned(kickOut.swingPitch, heading + kickOut.swingYaw, q), legWeight)
          aux.copy(up).multiplyScalar(1.1).addScaledVector(left, side * 0.55).addScaledVector(dir, 0.1)
          pole.lerp(aux, legWeight * kickOut.volleyLift)
        } else {
          // Fit the captured arc through the ball: exact at contact, itself away from it.
          const bell = Math.exp(-((k / 0.13) ** 2))
          aux.copy(dir).multiplyScalar((plan?.reach ?? (s.punt ? puntAhead : 0.56)) + offset).addScaledVector(left, (plan?.width ?? 0) + lateral * kickSign * scale).setY(kicks.height + (s.punt ? puntUp : 0))
          aux2.copy(contact).multiplyScalar(1).addScaledVector(left, -kickSign * 0.11 * scale).addScaledVector(dir, 0.13 * scale)
          goal.copy(strikeAt).sub(contact)
          goal.x *= kicks.reach
          goal.z *= kicks.reach
          goal.y *= kicks.lift
          if (!s.punt && k > 0 && live.kickStyle) goal.y *= 1 + (live.kickStyle === 1 ? 0.3 : live.kickStyle === 3 ? 0.08 : 0.55) * smooth(k / 0.12)
          if (s.punt && k > 0) {
            // A punt goes through to the height of the hips.
            const high = smooth(k / 0.12)
            goal.x *= 1 + 0.35 * high
            goal.z *= 1 + 0.35 * high
            goal.y *= 1 + 0.55 * high
          }
          // aux2 is where the capture meets the ball with the hips moved over.
          const keep = 0.55 + 0.45 * bell
          goal.add(aux2)
          goal.x += (aux.x - aux2.x) * keep
          goal.z += (aux.z - aux2.z) * keep
          goal.y += (aux.y - aux2.y) * bell
          // The hips go on through the ball, and the swinging leg goes with them instead of folding up under him.
          goal.addScaledVector(dir, travels * (1 - bell) * scale)
          goal.x += live.at.x
          goal.z += live.at.z
          const open = kickSign * (1.35 - kicks.open) * bell
          qAux.setFromAxisAngle(up, -open).multiply(strikeQ)
          // Keep the knee on its own side as the shin folds. The foot opens independently.
          // The toe points back until the boot is nearly there.
          qHead.copy(qAux).slerp(turned(pitch, heading + side * yaw, q), Math.exp(-((k / (k < 0 ? 0.055 : 0.11)) ** 2)))
          if (!gk) {
            // Keep the captured approach and recovery. Through the strike
            // the heel lags the thigh and the instep accelerates continuously
            // through the actual ball. A running pass needs less backswing.
            const path = smooth((k + 0.175) / 0.076) * (1 - smooth((k - (plan?.finish ? 0.158 : 0.122)) / 0.16))
            const back = smooth(-k / 0.086)
            const size = 1 - (1 - effort) * 0.38 - runThrough * (struck ? 0.055 : 0.17) * back
            const swing = aux2.copy(live.at)
              .addScaledVector(dir, (plan?.reach ?? 0.56) + offset + size * kickOut.swingFwd + travels * scale * (1 - bell))
              .addScaledVector(left, (plan?.width ?? 0) * (1 - 0.7 * back) + kickOut.swingLat)
            const lift = cap((live.strikeHeight ?? R) - R, 0, 0.4)
            swing.y = kicks.height + (kickOut.swingY - kicks.height) * size + lift * bell
            goal.lerp(swing, path)
            qHead.slerp(turned(kickOut.swingPitch, heading + kickOut.swingYaw, q), path)
          }
          qBoot.slerp(qHead, legWeight)
          aux.copy(dir).addScaledVector(left, side * 0.32)
          pole.lerp(aux, legWeight)
          const across = (goal.x - live.at.x) * left.x + (goal.z - live.at.z) * left.z
          const limit = (lateral + 0.09 * (1 - bell) - (gk ? 0 : 0.32 * smooth(k / 0.1))) * scale + Math.min(0, (plan?.width ?? 0) * side)
          goal.addScaledVector(left, side * Math.max(0, limit - side * across))
        }
        boot.lerp(goal, legWeight)
        if (struck && !gk && !volley && k > 0.03) {
          // Through the ball the leg swings from the hip: the boot goes on ahead until the knee is nearly straight,
          // and it comes down again on that same long leg.
          const long = smooth((k - 0.03) / 0.11) * (1 - smooth((k - mix(0.26, 0.12, runThrough)) / mix(0.2, 0.12, runThrough)))
          const hip = aux.copy(body.pos(leg[j]))
          aux2.subVectors(boot, hip)
          const ahead = aux2.dot(dir), full = (body.thigh + body.calf) * scale
          const want = Math.sqrt(Math.max(0, full * full - aux2.lengthSq() + ahead * ahead))
          if (want > ahead && ahead > 0) boot.addScaledVector(dir, (want - ahead) * long)
        }
        take(legWeight)
      } else {
        // The last step goes through the air to its place beside the ball, lands a moment before the strike
        // and stays there while the hips travel over it.
        const fresh = !s.plantSet
        if (fresh) {
          // Enter the step where the skinned ankle was last drawn. A swinging
          // foot cannot be flattened onto a new patch of turf in one sample.
          s.plantAt = k - dt
          s.plantFrom.copy(jumped || k >= 0 ? boot : a.limbs[j].ankle)
        }
        const lands = -cap(-s.plantAt * 0.34, 0.016, mix(0.068, 0.043, runThrough))
        if (fresh && plan) {
          const f = Math.sin(plan.yaw), g = Math.cos(plan.yaw)
          const ahead = (live.kickStyle === 4 ? 0.09 : mix(0.26, 0.115, runThrough)) * scale
          const aside = side * ((live.kickStyle === 4 ? 0.24 : 0.218) * scale - 0.42 * Math.abs(plan.width))
          s.plant.set(plan.x + ahead * f + aside * g, 0, plan.z + ahead * g - aside * f)
          s.plantSet = true
        } else if (!plan && (fresh || k < lands - 0.05)) {
          s.plantSet = true
          s.plant.copy(live.at).addScaledVector(s.vel, -Math.min(0, k))
            .addScaledVector(dir, mix(0.33, 0.13, runThrough) * scale)
            .addScaledVector(left, side * (0.23 * scale + cap(-side * s.vel.dot(left) * 0.023, 0, 0.09)))
        }
        const stepped = jumped || k >= lands ? 1 : clamp((k - s.plantAt) / Math.max(0.01, lands - s.plantAt))
        const legWeight = 1 - smooth((k - mix(0.42, 0.1, runThrough)) / mix(0.3, 0.12, runThrough))
        a.limbs[j].off.multiplyScalar(1 - legWeight)
        const lift = runThrough * smooth((k - 0.06) / 0.12)
        // On the spot he comes up on the toe of the standing leg as the other one swings through.
        const tiptoe = gk && !s.punt ? 0 : (1 - runThrough) * smooth((k - 0.03) / 0.13) * (1 - smooth((k - 0.26) / 0.16)) * (s.punt ? 0.4 : live.kickStyle === 1 || live.kickStyle === 2 ? 1 : 0.5)
        const stride = Math.hypot(s.plant.x - s.plantFrom.x, s.plant.z - s.plantFrom.z)
        const placed = mix(smooth(stepped), stepped * (2 - stepped), 0.52 * runThrough)
        goal.copy(s.plantFrom).lerp(s.plant, placed).sub(live.at).setY(0)
        const gap = goal.length()
        const most = (k < 0 ? 0.68 : mix(0.47, 0.62, runThrough)) * scale
        if (gap > most) goal.multiplyScalar(most / gap)
        goal.add(live.at)
        const flying = Math.sin(Math.PI * stepped) * smooth(stride / (0.12 * scale)) * (s.punt ? 0.4 : 1)
        // Toe down as it leaves, heel first as it lands.
        const facing = plan ? heading + wrapAngle(plan.yaw - heading) * placed : heading
        turned(0.62 * lift + 0.5 * tiptoe + 0.49 * flying * (0.61 - stepped), facing + side * 0.1, q)
        const rest = sole(qAux, support, scale)
        const stepUp = Math.min(0.091, 0.022 + 0.11 * stride) * smooth(-s.plantAt / 0.14)
        goal.y = mix(Math.max(rest, s.plantFrom.y), rest, smooth(stepped)) + scale * (0.19 * lift + stepUp * flying * flying)
        boot.lerp(goal, legWeight)
        qBoot.slerp(qAux, legWeight * (k < 0 ? smooth(stepped / 0.68) : 1))
        pole.lerp(dir, legWeight * 0.7)
        take(legWeight)
      }
    }
    if (trap > 0.001 && side === receiveSide) {
      if (footTrap > 0.001) {
        goal.copy(live.at).addScaledVector(dir, (0.4 - 0.2 * cushion) * scale).addScaledVector(left, side * 0.13 * scale)
        goal.y = flatY + cap(trapHeight * 0.62, 0.055, 0.42) * (1 - 0.6 * cushion) * scale
        if (live.watch) {
          // The inside of the boot goes out to the ball and gives with it.
          if (claimed && taking < 0) aux.copy(s.claimAt)
          else aux.copy(live.watch).sub(live.at)
          const ahead = aux.dot(dir), across = aux.dot(left)
          if (ahead > 0.12 && ahead < 2 && Math.abs(across) < 0.75 && aux.y < 0.9) {
            goal.copy(live.at).addScaledVector(dir, cap(ahead - 0.17, 0.14, 0.57 * scale)).addScaledVector(left, cap(across, -0.4, 0.4))
            goal.y = flatY + cap(aux.y - 0.07, 0.03, 0.5)
          }
        }
        boot.lerp(goal, footTrap)
        qBoot.slerp(turned(-0.16, heading + side * 0.72, q), footTrap)
        take(footTrap)
      }
      if (thighTrap > 0.001) {
        // The thigh comes up under the ball, the shin hangs from it, and both drop away as it lands.
        const hip = body.pos(leg[j])
        if (claimed === 'thigh' && live.watch) {
          // Aim the thigh under the centre of the ball, including
          // diagonal and outside traps. Plan the ankle from the knee,
          // so it can hang down without folding the boot above the hip.
          aux.copy(s.claimAt).add(live.at).sub(hip)
          const ahead = Math.max(.10 * scale, aux.dot(dir)), across = aux.dot(left)
          const outward = side * cap(Math.atan2(across * side, ahead), -.39, 1.1)
          const span = Math.hypot(ahead, across)
          const under = Math.asin(Math.min(1, .19 * scale / Math.max(.04, aux.length())))
          const tilt = cap(Math.atan2(aux.y, span) - under - .45 * cushion, -1.05, .63)
          aux.copy(dir).multiplyScalar(Math.cos(outward)).addScaledVector(left, Math.sin(outward))
          aux.multiplyScalar(Math.cos(tilt)).setY(Math.sin(tilt))
          goal.copy(hip).addScaledVector(aux, body.thigh * scale)
          const shin = body.calf * scale
          const drop = cap(goal.y - .165 * scale, 0, shin * .963)
          const back = Math.sqrt(shin * shin - drop * drop)
          goal.addScaledVector(dir, -back * Math.cos(outward)).addScaledVector(left, -back * Math.sin(outward))
          goal.y -= drop
          boot.lerp(goal, thighTrap)
          qBoot.slerp(turned(.48, heading + outward * .65 + side * .11, q), thighTrap)
          pole.lerp(aux, thighTrap)
        } else {
          let ahead = 0.42 * scale, above = 0.78 * scale - hip.y, across = side * 0.12 * scale
          if (claimed && live.watch) {
            ahead = cap(s.claimAt.dot(dir) - aux.copy(hip).sub(live.at).dot(dir), 0.24 * scale, 0.5 * scale)
            above = live.at.y + s.claimAt.y - hip.y
            across = cap(s.claimAt.dot(left), -0.3 * scale, 0.3 * scale)
          }
          const lie = cap(Math.atan2(above, ahead) - Math.asin(Math.min(1, (0.19 * scale) / Math.max(0.05, Math.hypot(above, ahead)))) - 0.45 * cushion, -1.15, 0.2)
          goal.copy(hip).addScaledVector(dir, (body.thigh * Math.cos(lie) - body.calf * 0.24) * scale)
            .addScaledVector(left, across - aux.copy(hip).sub(live.at).dot(left))
          goal.y += (body.thigh * Math.sin(lie) - body.calf * 0.94) * scale
          boot.lerp(goal, thighTrap)
          qBoot.slerp(turned(0.55, heading + side * 0.12, q), thighTrap)
          pole.lerp(aux.copy(dir).addScaledVector(up, 0.5).addScaledVector(left, side * 0.1), thighTrap)
        }
        take(thighTrap)
      }
    }
    if (gkReach > 0.001) {
      const leading = side === diveSign
      bodyDown.copy(up).applyAxisAngle(dir, gkRoll).negate()
      bodyLeft.copy(left).applyAxisAngle(dir, gkRoll)
      goal.copy(body.pos(Pelvis))
        .addScaledVector(bodyDown, (leading ? 0.7 : 0.84) * scale + 0.06 * gkHigh * scale)
        .addScaledVector(bodyLeft, side * (leading ? 0.11 : 0.22) * scale)
        .addScaledVector(dir, (leading ? -0.15 : 0.06) * scale)
      goal.y = Math.max(goal.y, 0.095 * scale)
      // The far leg drives off the turf after the near knee folds.
      const off = leading ? gkReach : smooth((gkReach - 0.16) / 0.84)
      boot.lerp(goal, off)
      turned(0.72 * gkReach, heading, q)
      qAux.premultiply(qHead.setFromAxisAngle(dir, gkRoll * 0.85))
      qBoot.slerp(qAux, off)
      pole.copy(dir).addScaledVector(bodyLeft, side * 0.18)
      take(off)
    }
    if (headed > 0.001) {
      const load = Math.max(header.crouch, header.landAbsorb) * headed
      // Both boots leave the grass with him, however small the jump. A big one drives the knee up as well.
      const lifted = smooth(headerLift / 0.05)
      if (lifted > 0.001) {
        goal.copy(boot).setY(flatY + headerLift)
        boot.lerp(goal, lifted)
        take(lifted)
      }
      const w = header.tuck * own
      if (w > 0.001) {
        // One knee driven up, the other leg trailing.
        goal.copy(live.at).addScaledVector(dir, (kicking ? 0.14 : -0.3) * scale).addScaledVector(left, side * 0.14 * scale)
        goal.y = flatY + headerLift + (kicking ? 0.2 : 0.13) * w * scale
        boot.lerp(goal, w)
        qBoot.slerp(turned(0.5 * w, heading + side * 0.08, q), w)
        take(w)
      }
      pole.lerp(aux.copy(dir).addScaledVector(left, side * 0.2), Math.max(w, load) * 0.6)
    }
    if (browed > 0.001 && act.legs > 0.001) {
      // Over the captured jump: one knee drives up, the take-off leg trails, and both swing against the trunk.
      const w = 0.85 * header.tuck * browed * act.legs
      if (w > 0.001) {
        const swing = 0.16 * header.snap - 0.1 * header.windBack
        goal.copy(live.at).addScaledVector(dir, ((kicking ? 0.12 : -0.36) + swing) * scale).addScaledVector(left, side * 0.13 * scale)
        goal.y = boot.y + (kicking ? 0.28 : -0.02) * scale
        boot.lerp(goal, w)
        qBoot.slerp(turned(kicking ? 0.45 : 1.05, heading + side * 0.1, q), w)
        pole.lerp(aux.copy(dir).addScaledVector(left, side * 0.22), w)
      }
    }
    if (stood2 > 0.001) {
      // He sets himself for it: the boot that is in the air comes down behind, the other one ahead of it, and from there he heads it with both feet on the ground.
      if (s.stanceAt[0] === 9 && s.stanceAt[1] === 9 && !j) s.stanceLead = steps[0].ankle.y < steps[1].ankle.y ? 0 : 1
      const leads = j === s.stanceLead
      if (s.stanceAt[j] === 9 && h! > (leads ? -0.22 : -0.37)) {
        s.stanceAt[j] = jumped ? h! - 1 : h!
        s.stanceFrom[j].copy(jumped ? boot : aux.copy(live.at).add(a.limbs[j].last)).setY(0)
      }
      if (s.stanceAt[j] < 9) {
        const u = clamp((h! - s.stanceAt[j]) / 0.15)
        if (u < 0.75 || jumped) {
          s.stance[j].copy(live.at).addScaledVector(s.smoothVel, Math.max(0, -h!))
            .addScaledVector(dir, (stoodAt + (leads ? 0.17 : -0.14)) * scale).addScaledVector(left, side * 0.12 * scale)
          // On the move it comes down no further ahead than a leg reaches from hips that stay up.
          aux.copy(live.at).addScaledVector(s.smoothVel, Math.min(Math.max(0, -h!), 0.15 * (1 - u))).addScaledVector(dir, bowBack * -0.6 * scale)
          s.stance[j].sub(aux).setY(0).clampLength(0, 0.33 * scale).add(aux).setY(0)
        }
        goal.copy(s.stanceFrom[j]).lerp(s.stance[j], smooth(u))
        const far = Math.hypot(s.stance[j].x - s.stanceFrom[j].x, s.stance[j].z - s.stanceFrom[j].z)
        // The heel of the back foot comes up as he goes into it.
        turned(0.4 * Math.sin(Math.PI * u) * smooth(far / 0.2) + (leads ? 0 : 0.35 * smooth((h! + 0.08) / 0.12)), heading + side * (leads ? 0.08 : 0.3), q)
        goal.y = sole(qAux, support, scale) + Math.min(0.1, 0.02 + 0.3 * far) * Math.sin(Math.PI * u) * smooth(far / 0.05) * scale
        // On the move the back foot goes on with the next stride at once.
        const w = stood2 * browed * (leads ? 1 : 1 - smooth((h! - 0.02) / 0.12) * smooth(s.speed / 2))
        boot.lerp(goal, w)
        qBoot.slerp(qAux, w)
        pole.lerp(aux.copy(dir).addScaledVector(left, side * 0.2), w)
        take(w)
      }
    }
    if (block * legged > 0.001 && j === blockLeg) {
      // The near leg goes out to where the ball will be, the inside of the boot towards it.
      const w = block * legged
      goal.copy(live.at)
        .addScaledVector(dir, cap(s.blockAt.dot(dir) - 0.19, 0.05, 0.75 * scale) - 0.16 * knocked)
        .addScaledVector(left, cap(s.blockAt.dot(left), Math.min(side * 0.12, side * 0.85) * scale, Math.max(side * 0.12, side * 0.85) * scale))
      goal.y = flatY + cap(s.blockAt.y - 0.09, 0.03, 0.5)
      boot.lerp(goal, w)
      qBoot.slerp(turned(-0.18, heading + side * 0.85, q), w)
      pole.lerp(aux.copy(dir).addScaledVector(left, side * 0.7), w)
      take(w)
    }
    if (block * thighed > 0.001 && j === blockLeg) {
      // Lifted across its way: the front of the thigh is where the ball will be, the shin hangs from it.
      const w = block * thighed
      const hip = body.pos(leg[j])
      const ahead = cap(s.blockAt.dot(dir) - aux.copy(hip).sub(live.at).dot(dir), 0.24 * scale, 0.5 * scale)
      const above = live.at.y + s.blockAt.y - hip.y
      const lie = cap(Math.atan2(above, ahead) - Math.asin(Math.min(1, (0.19 * scale) / Math.max(0.05, Math.hypot(above, ahead)))) - 0.3 * knocked, -1.2, 0.2)
      goal.copy(hip).addScaledVector(dir, (body.thigh * Math.cos(lie) - body.calf * 0.2) * scale)
        .addScaledVector(left, cap(s.blockAt.dot(left), -0.4 * scale, 0.4 * scale) - aux.copy(hip).sub(live.at).dot(left))
      goal.y += (body.thigh * Math.sin(lie) - body.calf * 0.94) * scale
      boot.lerp(goal, w)
      qBoot.slerp(turned(0.45, heading + side * 0.2, q), w)
      pole.lerp(aux.copy(dir).addScaledVector(up, 0.5).addScaledVector(left, side * 0.15), w)
      take(w)
    }
    if (hopUp > 0.001) boot.y += 0.035 * hopUp * scale
    if (kneeSlide > 0.001) {
      goal.copy(live.at).addScaledVector(dir, (-0.34 + side * 0.03) * scale).addScaledVector(left, side * 0.16 * scale)
      goal.y = 0.145 * scale
      boot.lerp(goal, kneeSlide)
      pole.lerp(aux.copy(dir).addScaledVector(left, side * 0.22).addScaledVector(up, -0.18), kneeSlide)
      qBoot.slerp(turned(0.98 * kneeSlide, heading + side * 0.14, q), kneeSlide)
      take(kneeSlide)
    }
    if (air > 0.002) {
      const w = smooth(air / 0.1)
      const tuck = leap > 0.001 ? leap : 0.25 * w
      goal.copy(live.at).addScaledVector(left, side * 0.13 * scale)
        .addScaledVector(dir, (kicking ? 0.12 : -0.14) * tuck * scale)
      goal.y = flatY + air + (kicking ? 0.2 : 0.1) * tuck * scale * (leap > 0.001 ? 1 : 0.3)
      boot.lerp(goal, w)
      qBoot.slerp(turned(0.5 * w, heading + side * 0.1, q), w)
      take(leap > 0.001 ? w : w * 0.29)
    }
    if (perform && performing > 0.001 && (seated || perform === 'kneel')) {
      const support2 = seated || kicking
      // One leg drawn up to be held, the other left lying.
      const drawn = perform === 'leg' ? (j === (id % 2 ? 0 : 1) ? 0.36 + 0.03 * Math.sin(performAge * 1.7) : 0.74) : 0.44 + 0.07 * side * fallSide
      goal.copy(live.at).addScaledVector(left, side * (seated ? 0.17 : 0.12) * scale)
        .addScaledVector(dir, (seated ? drawn : kicking ? 0.36 : -0.3) * scale)
      goal.y = support2 ? flatY : 0.16 * scale
      boot.lerp(goal, performing)
      qBoot.slerp(turned(support2 ? 0 : 1.05, heading + side * 0.18, q), performing)
      pole.lerp(aux.copy(dir).addScaledVector(up, seated ? 1 : 0.1).addScaledVector(left, side * 0.25), performing)
      take(performing)
    }
    if (finish && filming > 0) {
      const f = finish.feet[j]
      boot.lerp(f.goal, filming)
      qBoot.slerp(turned(f.pitch, heading + f.yaw, q), filming)
      take(filming)
    }
    let kneeling = 0
    let kneeFloor = 0.084
    if (hipped > 0.001) {
      if (side === under) {
        // Shin and knee on the turf, the boot behind the other knee. Past a near ball it turns over on its outer edge.
        const over = smooth((slideAge - 0.19) / 0.14)
        goal.copy(live.at).addScaledVector(dir, 0.2 * scale).addScaledVector(left, side * 0.02 * scale)
        goal.y = mix(0.12, 0.09, over) * scale
        boot.lerp(goal, hipped)
        qBoot.slerp(turned(mix(0.5, 0.05, over), heading - side * 0.9, q, side * mix(0.9, -1.1, over)), hipped * 0.8)
        pole.lerp(aux.copy(left).multiplyScalar(side * 1.6).addScaledVector(up, 0.2).addScaledVector(dir, 0.7), hipped)
        kneeling = hipped
        kneeFloor = 0.1
      } else {
        // The other leg skims in, long and low, with the toe up.
        boot.y = mix(boot.y, Math.min(boot.y, 0.13 * scale), hipped)
      }
      take(hipped)
    }
    if (upW > 0.001) {
      const near = side === under, mark = near ? 1 : 0
      // On his way again the back leg comes through first and the front one pushes.
      const w = upW * (near ? 1 - smooth((upAt - 0.38) / 0.16) : 1 - smooth((upAt - 0.5) / 0.14))
      const at = near ? backDown : frontDown
      const sweep = smooth((upAt - 0.105) / 0.16)
      if (near) {
        // On the knee the sole is upright. It comes down as he does the leg straighter.
        turned(mix(0.05, 1.05 - 0.27 * smooth((upAt - 0.28) / 0.12), sweep), heading + side * mix(-0.9, 0.12, sweep), q, -side * 1.25 * (1 - sweep))
        o.curl = sweep * w
        aux3.copy(feet[j].toe.position).multiplyScalar(scale).applyQuaternion(qAux)
      } else turned(-0.5 * (1 - smooth((upAt - 0.02) / 0.08)), heading + side * 0.14, q)
      if (!s.risenOn[mark] || jumped) {
        goal.copy(live.at).addScaledVector(dir, (near ? getting.back : getting.front) * scale)
          .addScaledVector(left, side * (near ? getting.backOut : 0.11) * scale)
        if (!near && upReach > 0.001) {
          aux.subVectors(live.watch!, live.at).setY(0)
          const far = aux.length(), side2 = cap(aux.dot(left), -0.5, 0.5)
          // A late interception can coincide with the first push off
          // the turf. Reserve the real length of the boot and ball.
          const ankleReach = Math.max(0, Math.min(far - (R + .18 * scale), .94 * scale)) / Math.max(.01, far)
          aux2.copy(live.at).addScaledVector(dir, aux.dot(dir) * ankleReach).addScaledVector(left, side2 * ankleReach)
          lungeTo = Math.max(lungeTo, upReach * w)
          goal.lerp(aux2, upReach)
        }
        if (upAt >= at && (near || upReach < 0.02)) {
          s.risenOn[mark] = true
          s.risen[mark].copy(goal)
          // The back boot stands on its toes, and turns about them.
          if (near) s.risen[mark].add(aux3)
        }
      } else {
        goal.copy(s.risen[mark])
        if (near) goal.sub(aux3)
      }
      goal.y = near ? Math.max(getting.backUp * scale, onToes(qAux, feet[j], body.rest[leg[j] + 3], scale, sweep))
        : sole(qAux, support, scale) + 0.05 * scale * Math.max(Math.sin(Math.PI * clamp(upAt / at)), 0.6 * upReach)
      boot.lerp(goal, w)
      qBoot.slerp(qAux, w)
      if (near) {
        // The knee stays on the turf while the shin turns under him about it, until the toes are down.
        aux.copy(live.at).addScaledVector(dir, getting.knee * scale).addScaledVector(left, side * getting.kneeOut * scale).addScaledVector(up, 0.055 * scale)
          .sub(aux2.copy(body.pos(leg[j])).add(goal).multiplyScalar(0.5)).normalize()
          .lerp(aux2.copy(dir).addScaledVector(left, side * 0.16), smooth((upAt - 0.26) / 0.08))
        kneeling = Math.max(kneeling, w * (1 - smooth((upAt - 0.2) / 0.05)))
        kneeFloor = mix(0.1, 0.06, smooth(upAt / 0.14))
      } else aux.copy(dir).addScaledVector(left, side * 0.2).addScaledVector(up, 0.4)
      pole.lerp(aux, w)
      take(w)
    }
    if (kneeSlide > 0.001 && grounded + rising <= 0.001) {
      kneeling = smooth((kneeSlide - 0.35) / 0.55)
      kneeFloor = Math.max(0.108 / scale, 0.106)
    }
    if (grounded + rising > 0.001) {
      const holds = side !== fallSide
      goal.copy(live.at).addScaledVector(left, side * (holds ? 0.23 : 0.16) * scale)
        .addScaledVector(dir, (holds ? -0.64 : -0.73) * scale)
      goal.y = (0.224 + (holds ? 0.08 : 0) * (1 - press)) * scale
      goal2.copy(live.at).addScaledVector(left, side * 0.18 * scale).addScaledVector(dir, (holds ? 0.31 : -0.45) * scale)
      goal2.y = flatY + (holds ? 0 : 0.122 * scale)
      kneeling = smooth((fall - 0.13) / 0.09) * (holds ? 1 - kneel : 1 - smooth((fall - 0.7) / 0.14)) * own
      boot.lerp(goal.lerp(goal2, kneel), grounded + rising)
      if (holds) boot.y += 0.084 * scale * Math.sin(Math.PI * kneel)
      pole.lerp(dir, Math.min(1, (grounded + rising) * 2))
        .addScaledVector(left, side * 0.95 * grounded).addScaledVector(up, -0.43 * grounded)
      const tuck = grounded * (1 - rising) + (holds ? 0 : rising)
      qBoot.slerp(turned(1.08 * tuck, heading + side * 0.24, q), grounded + rising)
      take(grounded + rising)
    }
    if (slide > 0.001) {
      const reaching = side === fallSide
      goal.copy(live.at)
        .addScaledVector(dir, (reaching ? 0.68 + 0.12 * strike - 0.14 * rise - 0.3 * drawIn : 0.31 - 0.29 * rise - 0.12 * drawIn) * scale)
        .addScaledVector(left, side * (reaching ? 0.155 : 0.34 - 0.18 * drawIn) * scale + (reaching ? (live.slideAside ?? 0) * strike * (1 - rise) : 0))
      // Drawn back under him flat to the ground: he stands up over it rather than behind it.
      goal.y = (reaching ? 0.12 + 0.047 * strike - 0.02 * drawIn : 0.121) * scale
      if (reaching && live.watch && live.watch.y < 0.6) {
        // The leading boot goes for the ball itself when that is in reach.
        aux.copy(live.watch).sub(live.at)
        const ahead = aux.dot(dir), across = aux.dot(left)
        const near = strike * (1 - rise) * smooth((ahead - 0.45) / 0.2) * (1 - smooth((ahead - 1.15) / 0.3)) * (1 - smooth((Math.abs(across) - 0.45) / 0.25))
        if (near > 0.01) {
          aux2.copy(live.at).addScaledVector(dir, Math.min(ahead - 0.16, 0.98 * scale)).addScaledVector(left, cap(across, -0.5, 0.5))
          aux2.y = goal.y
          goal.lerp(aux2, near * 0.9)
        }
      }
      boot.lerp(goal, slide)
      pole.lerp(up, slide).addScaledVector(left, side * (reaching ? 0.25 : 1.65) * slide)
      qBoot.slerp(turned((reaching ? -1.12 : -0.44) * (1 - rise), heading + side * 0.2, q), slide)
      take(slide)
    }
    gait.free[j] = Math.min(1, taken)
    if (taken > 0.3) gait.adopt(j, boot, qBoot, feet[j].toe.position, scale, sole(qBoot, support, scale))

    // No leg can teleport: whatever a change of action adds beyond a whip-fast swing is let go
    // over the next few frames.
    const limb = a.limbs[j]
    aux.copy(boot).sub(live.at)
    if (jumped || filming > 0.01 || wall) limb.off.set(0, 0, 0)
    else if (dt > 0) {
      aux2.subVectors(aux, limb.last)
      const step = aux2.length()
      const most = (drive > 0.05 && k < 0.12 ? (k > -0.07 ? 26 : 10.5 + speed * 0.4) : 6.5 + speed * 0.68 + 7 * act.legs) * dt
      if (step > most) limb.off.addScaledVector(aux2, most / step - 1)
      limb.off.multiplyScalar(1 - ease(dt, 0.065))
      // The strike itself is exact.
      if (drive > 0.05 && k > -0.07 && k < 0.05) limb.off.multiplyScalar(clamp(kicking ? -k / 0.07 : (-k - 0.034) / 0.036))
    }
    // The boot that wins the ball is on it, not on its way to it.
    if (lungeTo > 0.2 && act.boot === j) limb.off.multiplyScalar(1 - 0.75 * lungeTo)
    if (j === blockLeg && block * (legged + thighed) > 0.2 && stopping > -0.06 && stopping < 0.03) limb.off.multiplyScalar(0.3)
    limb.last.copy(aux)
    if (jumped) limb.pole.copy(pole)
    else if (dt > 0) limb.pole.lerp(pole, ease(dt, down > 0.01 || drive > 0.05 ? 0.016 : 0.026))
    pole.copy(limb.pole)
    const loose = o.down > 0.6 && taken < 0.05 ? 0 : 1
    if (loose) boot.add(limb.off)
    // The boot turns no faster than an ankle can, measured around the player.
    qAux.setFromAxisAngle(up, heading)
    if (!jumped && filming < 0.01 && !wall) {
      qHead.copy(qAux).multiply(limb.q)
      const turn = qHead.angleTo(qBoot)
      const most = (drive > 0.05 && kicking ? 30 : 17) * dt
      if (turn > most) qBoot.copy(qHead.slerp(qBoot, most / turn))
    }
    limb.q.copy(qAux.conjugate()).multiply(qBoot)
    boot.y = Math.max(boot.y, 0.091 * scale)
    if (boot.y < 0.3 * scale) {
      const low = o.curl > 0 ? onToes(qBoot, feet[j], body.rest[leg[j] + 3], scale, o.curl) : sole(qBoot, support, scale)
      if (boot.y < low) boot.y = low
      // Whatever moves a boot that is down, it is picked up to get there. Nobody's studs plough through the turf.
      const quick = dt > 0 && !jumped && !down && o.curl < 0.5 && (diveMag < 0.02 || recovery < 0) && filming < 0.01 && drive < 0.02 && (taken > 0.02 || act.legs > 0.01 || s.steady > 0)
        ? Math.hypot(boot.x - limb.ground.x, boot.z - limb.ground.z) / dt : 0
      const want = 0.075 * smooth((quick - 1.2) / 3)
      limb.up = jumped ? 0 : limb.up + (want - limb.up) * ease(dt, want > limb.up ? 0.012 : 0.05)
      if (drive > 0.01 && !kicking) limb.up *= 1 - drive
      if (limb.up > 0.001) boot.y = Math.max(boot.y, low + limb.up * scale)
    } else limb.up *= Math.exp(-dt / 0.05)
    limb.ground.copy(boot)
    o.ankle.copy(boot)
    o.q.copy(qBoot)
    poles[j].copy(pole)
    o.toeBend = kneeling
    o.pole.y = kneeFloor
    const after = act.boot === j && lungeTo > 0.001 ? lungeTo : j === blockLeg ? block * legged : 0
    if (after > 0.001) {
      const hip = body.pos(leg[j])
      stretch = Math.max(0, hip.distanceTo(boot) - (body.thigh + body.calf) * scale * 0.97) * after
      stretchDir.subVectors(boot, hip).setY(0).normalize()
    }
    // Sink the hips rather than lock a knee when a planted boot is far away.
    if (!down && act.legs < 0.5 && gkReach < 0.1 && kneeSlide < 0.1 && (o.down > 0.3 || taken > 0.5) && !seated) {
      const hip = body.pos(leg[j])
      const long = (body.thigh + body.calf) * scale * 0.985
      const flatGap = (hip.x - boot.x) ** 2 + (hip.z - boot.z) ** 2
      let over = hip.y - boot.y - Math.sqrt(Math.max(0.09, long * long - flatGap))
      if (over > 0 && taken < 0.5 && (boot.x - hip.x) * dir.x + (boot.z - hip.z) * dir.z < 0) {
        // A trailing boot rolls up on to its toe before the hips have to give.
        // Only as it takes his weight: a boot still landing would snap over in one frame.
        const peel = Math.min(0.5, over / (0.13 * scale)) * smooth((o.down - 0.3) / 0.4)
        aux.copy(feet[j].toe.position).multiplyScalar(scale)
        aux2.copy(aux).applyQuaternion(o.q)
        qBoot.setFromAxisAngle(left, peel).multiply(o.q)
        o.ankle.add(aux2).sub(aux.applyQuaternion(qBoot))
        o.q.copy(qBoot)
        o.ankle.y = Math.max(o.ankle.y, sole(o.q, feet[j].support, scale))
        over -= o.ankle.y - boot.y
      }
      if (over > need) need = over
    }
  }
  if (s.kickOn && !gk && k > 0.03 && k < 0.62 && act.legs < 0.1 && !down) {
    // After a strike on the run one boot or the other is on the ground. He does not hover.
    let low = 9
    for (let j = 0; j < 2; j++) low = Math.min(low, steps[j].ankle.y - sole(steps[j].q, feet[j].support, scale))
    // At a run there is a moment between the two when neither is, as in any other stride.
    const w = smooth((k - 0.03) / 0.05) * (1 - smooth((k - 0.42) / 0.2)) * (1 - 0.9 * runThrough * smooth((k - 0.07) / 0.05))
    if (low > 0.004) {
      for (const o of steps) o.ankle.y -= low * w
      hips.y -= (0.55 * low * w) / scale
    }
  }
  if (stretch > 0.0005) {
    // Down and forward after it, on to the bent front leg.
    if (!sliding) hips.y -= Math.min(0.14, 0.75 * stretch) / scale
    stretch = Math.min(0.26, (sliding ? 1.05 : 0.95) * stretch) / scale
    hips.x += stretch * stretchDir.dot(left)
    hips.z += stretch * stretchDir.dot(dir)
    // The leg he slides on goes with them.
    if (sliding) steps[act.boot ? 0 : 1].ankle.addScaledVector(stretchDir, stretch * scale)
  }
  // He does not sink to a ball he heads standing: the back heel comes up instead.
  need = Math.min(need, 0.2 - 0.18 * stood2 * browed)
  const aerialMeet = claimed && claimed !== 'foot' && rig.receiving && !gk && !tackling &&
    down < 0.01 && drive < 0.01 && headed < 0.01 ? smooth((taking + 0.14) / 0.135) * (1 - smooth(taking / 0.165)) : 0
  if (aerialMeet && claimed === 'chest' && s.claimAt.y >= 1.15 && need > 0) {
    // Do not sink under a high pass just to keep the trailing foot down.
    // Leave room for the neck to clear it as he rises onto his toes.
    const give = body.pos(Head).y - live.at.y - s.claimAt.y + .045 * scale
    need = mix(need, cap(give, 0, need), aerialMeet)
  }
  // A late block can become a high thigh control. The supporting
  // knee must extend as the player rises to meet it.
  if (aerialMeet && claimed === 'thigh' && ((stopping > -.16 && stopping < .06) || s.claimAt.y > 1.04))
    need *= 1 - smooth((s.claimAt.y - .92) / .1) * aerialMeet
  s.drop = jumped ? need : damp(s.drop, need, need > s.drop ? 0.03 : 0.09)
  hips.y -= s.drop / scale
  // A jump leaves the ground at up to 3.5 metres a second. Anything else about his height is slower.
  if (!jumped && down < 0.01 && diveMag < 0.02) hips.y = inertia.height(hips.y, dt, headed > 0.001 || air > 0.002 ? 6 : act.body > 0.02 ? 4.5 : s.kickOn ? 1.05 : 1.15)
  else inertia.height(hips.y, 0, 9)
  body.moved()

  if (plan && !gk && drive > 0.01 && k > -0.12 && k < 0.1 && Number.isFinite(a.contactOffset)) {
    // A short player reaching wide or for a dropping ball needs the last
    // few centimetres from the pelvis. Anticipate the full extension, not
    // the moving ankle (which is still folded behind him at this point).
    const hip = body.pos(leg[kickFoot])
    const atY = airborneStrike ? (live.strikeHeight ?? 0.55) - 0.07 * scale
      : kicks.height + cap((live.strikeHeight ?? R) - R, 0, 0.4)
    const lateral = plan.width + kickSign * scale * (airborneStrike ? 0.115 : -0.025)
    aux.copy(live.at).addScaledVector(dir, plan.reach + a.contactOffset).addScaledVector(left, lateral).setY(atY).sub(hip)
    const want = (body.thigh + body.calf) * scale * 0.971
    const over = aux.length() - want
    if (over > 0) {
      const weight = smooth((k + 0.12) / 0.09) * (1 - smooth((k - 0.012) / 0.088)) * drive
      aux.setLength(Math.min(over, 0.108 * scale) * weight / scale)
      hips.x += aux.dot(left)
      hips.z += aux.dot(dir)
      hips.y += aux.y
      body.moved()
    }
  }

  shade.position.copy(root.position).y = 0.005
  // The body only dims the ground a little. The dark belongs under the boots.
  shade.material.opacity = 0.34 * cap(1 - Math.max(0, live.at.y + headerLift + air) * 1.7, 0.15, 1)

  // --- Head and eyes ----------------------------------------------------------------------
  inertia.apply(body, Pelvis, Neck, dt, browed > 0.05 || dived > 0.2 ? 15 : 9, 0.065)
  let yaw = cap(s.yawRate * 0.15 + wrapAngle(rawHeading - heading) * 0.55, -0.42, 0.42)
  let pitch = 0.03
  let roll = 0
  let eye = 0
  let ballPitch = 0
  const drift = Math.sin(clock * 0.53 + id * 1.9) + 0.6 * Math.sin(clock * 1.13 + id * 0.7)
  if (live.watch) {
    look.copy(live.watch).sub(body.pos(Head))
    const away = Math.hypot(look.x, look.z)
    const rawYaw = Math.atan2(look.dot(left), look.dot(dir))
    const rawPitch = Math.atan2(-look.y, Math.max(0.65, away))
    // Let go of a ball passing behind instead of snapping the neck round.
    const visible = 1 - smooth((Math.abs(rawYaw) - 1.5) / 1.1)
    const watchYaw = cap(rawYaw * 0.9, -1.05, 1.05) * visible
    ballPitch = rawPitch
    const watchPitch = cap(rawPitch, -0.44, 0.4) * (0.35 + 0.65 * visible)
    eye = cap(rawYaw - watchYaw, -0.25, 0.25) * visible
    if (star && !gk) {
      // The carrier plays with his head up and glances down as each touch comes.
      const loose = smooth((away - 2.1) / 2)
      const glance = smooth(Math.sin(clock * 1.9 + id) * 1.6 - 0.35)
      const upYaw = cap(s.yawRate * 0.15 + wrapAngle(rawHeading - heading) * 0.45, -0.36, 0.36) + 0.22 * drift * (1 - glance) * 0.6
      yaw = mix(mix(upYaw, watchYaw * 0.7, glance), watchYaw, loose)
      pitch = mix(0.05 + 0.27 * glance, watchPitch, loose)
    } else {
      // Off the ball: mostly on it, with checks over either shoulder.
      const scan = gk || wall || acting || celebrating ? 0
        : smooth((Math.sin(clock * (0.5 + 0.3 * hash(id, 51)) + id * 2.3) - 0.72) / 0.2) * smooth((away - 5) / 7)
      const over = Math.sin(clock * 0.21 + id) > 0 ? 0.85 : -0.85
      yaw = mix(watchYaw + 0.03 * drift * gait.stand, over, scan * 0.8)
      pitch = mix(watchPitch, 0, scan)
    }
  } else {
    yaw += 0.16 * drift * (0.4 + 0.6 * gait.stand)
    pitch = 0.04
  }
  pitch = mix(pitch, 0.29, coil)
  yaw *= 1 - 0.55 * coil
  if (drive > 0.001) {
    // Eyes on the ball through contact, then up to follow it.
    pitch = mix(pitch, mix(0.42, -0.02, smooth((k - 0.03) / 0.2)), drive)
    yaw *= 1 - 0.68 * drive
  } else if (puntPrep > 0.001) {
    pitch = mix(pitch, 0.3, puntPrep)
    yaw *= 1 - 0.55 * puntPrep
  }
  if (block > 0.001) {
    pitch = mix(pitch, mix(-0.02, 0.36, legged), block * 0.8)
    yaw = mix(yaw, (blockLeg ? 0.6 : -0.6) * (1 - legged) + yaw * legged, block * 0.8)
  }
  if (trap > 0.001) pitch = mix(pitch, 0.32 * (footTrap + thighTrap) - 0.1 * chestTrap, trap * 0.65)
  if (browed > 0.001) {
    // Eyes on the ball all the way, chin tucked as the forehead goes through it.
    // The neck locks for the contact: a head still tipped back would meet the ball with the face.
    const lock = smooth((h! + 0.14) / 0.12)
    pitch = mix(pitch, mix(mix(cap(ballPitch, -0.62, 0.4), mix(0.5 * bowed, -0.1, s.headerHigh), lock), 0.34, header.snap), browed)
    yaw *= 1 - mix(0.12, 0.5, smooth(h! / 0.08)) * browed
  }
  if (celebrating > 0.001) {
    const lift = star ? -0.16 - 0.08 * Math.sin(cTime * 3.6) - 0.16 * kneeSlide : near < 2 ? 0.05 : -0.1
    yaw = mix(yaw, star ? 0.4 * Math.sin(cTime * 1.7 + id) : yaw * 0.7 + 0.2 * drift, celebrating)
    pitch = mix(pitch, lift, celebrating)
    const listen = star && style === 1 ? smooth((cheerLater(cTime) - 1.32) / 0.42) * celebrating : 0
    yaw = mix(yaw, -fallSide * 0.46, listen)
    roll = 0.07 * Math.sin(cTime * 2.9 + id) * celebrating - fallSide * 0.19 * listen
    // Heads together.
    if (!star) roll += (id % 2 ? 0.24 : -0.24) * celebrating * (1 - smooth((near - 0.66) / 0.3))
  }
  if (perform) {
    const down2 = perform === 'crouch' || perform === 'sit' || perform === 'knees' ? 0.4 + 0.12 * drift
      : perform === 'leg' ? 0.42 + 0.14 * Math.sin(performAge * 1.3) : perform === 'write' ? 0.5 : perform === 'socks' ? 0.5
      : perform === 'sleeve' ? 0.34 : perform === 'toss' ? 0.25 : perform === 'wipe' ? 0.12
      : perform === 'kneel' ? 0.5 : perform === 'lift' || perform === 'raise' ? -0.3 : perform === 'head' ? -0.12 : perform === 'circle' ? 0.22 : pitch
    pitch = mix(pitch, down2, performing)
    // Words come with small movements of the head; a no comes with a big one.
    const talk = lightGestures.has(perform) ? performing : 0
    const word = Math.sin(performAge * 5.3 + id) * 0.5 + Math.sin(performAge * 8.7 + id * 1.7) * 0.5
    yaw += talk * (perform === 'no' ? 0.3 * Math.sin(performAge * 7.4) * Math.exp(-performAge * 0.5) : 0.045 * word)
    pitch += talk * 0.05 * Math.sin(performAge * 6.7 + id * 2.2)
    roll += talk * (perform === 'plead' ? 0.13 * Math.sin(id * 2.4 + performAge * 0.8) : perform === 'innocent' ? 0.1 * fallSide : 0.03 * word)
  }
  if (calm > 0.01 && !gk) {
    // Eyes rest on one thing for a while, then on the next.
    const look2 = Math.floor(clock / (0.9 + 1.3 * hash(id, 81)) + 5 * hash(id, 82))
    const wide = hash(id * 2.9 + look2 * 1.7, 83) > 0.8 ? 0.55 : 0.14
    yaw += calm * wide * (2 * hash(id + look2 * 3.3, 84) - 1)
    pitch += calm * (0.13 * hash(id + look2 * 2.1, 85) - 0.04)
    if (fidget) pitch = mix(pitch, fidget === 'socks' ? 0.5 : fidget === 'sleeve' ? 0.36 : 0.1, fidgeting)
  }
  if (stop > 0.001) {
    yaw = mix(yaw, 0.2 * drift, stop)
    pitch = mix(pitch, despair === 3 ? -0.16 + 0.3 * smooth(clock % 7 - 3) : despair === 2 ? 0.6 : despair === 5 ? 0.1 : despair === 0 ? 0.42 : 0.3, stop)
    roll = mix(roll, 0.05 * drift, stop)
  }
  if (frustrated > 0.001) {
    yaw = mix(yaw, 0.16 * Math.sin(clock * 5.2 + id), frustrated * 0.75)
    pitch = mix(pitch, -0.14, frustrated * 0.7)
  }
  if (relief > 0.001) pitch = mix(pitch, 0.14, relief * 0.55)
  if (gkReady > 0.001) {
    yaw = mix(yaw, mix(yaw, diveSign * 0.32, gkReach * 0.55), gkReady)
    roll = mix(roll, gkRoll * 0.44, gkReady * gkReach)
  }
  if (expression > 0.001) {
    const beat = 0.5 + 0.5 * Math.sin(elapsed * 5.4 + id * 0.8 + 0.7 * Math.sin(elapsed * 2.9))
    const shaking = acting === 'protest' || acting === 'disbelief'
    yaw += expression * (shaking ? (0.055 + 0.16 * (1 - smooth((elapsed - 0.68) / 0.48))) * Math.sin(8 * elapsed) : 0.06 * (2 * beat - 1))
    const nod = acting === 'hurt' ? 0.62 - 0.38 * smooth((elapsed - 0.82) / 0.86) + 0.045 * beat
      : acting === 'disbelief' ? -0.39 + 0.62 * smooth((elapsed - 1.1) / 1.3)
        : acting === 'warn' || acting === 'calm' ? 0.09 * Math.sin(10 * elapsed) : -0.11 * beat
    pitch = mix(pitch, nod, expression * 0.86)
    roll += expression * fallSide * (shaking ? 0.13 : 0.055) * beat
  }
  yaw *= (1 - anthem) * (1 - grounded)
  pitch = mix(pitch, -0.055, anthem)
  pitch = mix(pitch, 0.33 + 0.4 * grounded + 0.18 * impact, Math.max(grounded, rising))
  roll -= fallSide * grounded * 0.1
  const nodding = browed * (h === undefined ? 0 : smooth((h + 0.16) / 0.08) * (1 - smooth((h - 0.2) / 0.1)))
  const settle = jumped ? 1 : ease(dt, mix(gk || drive > 0.1 ? 0.055 : 0.1, 0.032, nodding))
  s.headYaw += (yaw - s.headYaw) * settle
  s.headPitch += (pitch - s.headPitch) * settle
  s.headRoll += (roll - s.headRoll) * settle
  if (nonSpecial > 0.001 && !gk) {
    body.turn(Spine2, up, s.headYaw * 0.16 * nonSpecial)
    body.turn(Neck, up, s.headYaw * 0.25 * nonSpecial)
    // The neck bends as well, or the head would tip on a stiff post.
    body.turn(Neck, left, s.headPitch * (0.24 + 0.2 * browed) * nonSpecial)
  }
  qHead.setFromEuler(euler.set(s.headPitch, heading + s.headYaw, s.headRoll, 'YXZ')).multiply(headRestQ)
  body.setWorld(Head, qHead, (1 - filming) * 0.86 * (1 - act.head * act.body))
  // Rolling over after a save the shorter way round changes in one frame. A neck does not.
  if (dt > 0 && filming < 0.01) hold(body, Head, a.head, 24 * dt)
  a.head.copy(body.q[Head])
  if (browed > 0.001) {
    // The forehead itself goes to the ball: whatever the whip and the neck have left over, he glides.
    const near2 = browed * smooth((h! + 0.2) / 0.17) * (1 - smooth((h! - 0.01) / 0.15))
    if (live.headLost) {
      // The other man won it: he goes up for the same ball, gets a little less high and meets nothing.
      aux.set(0, 0.2, rig.brow ?? .232).multiplyScalar(scale).applyQuaternion(stage.headFrame(a.headRestInv)).add(body.pos(Head))
      const less = (0.08 - cap(live.at.y + s.headerAt.y - aux.y, -0.16, 0.12)) * near2 * mix(0.3, 1, s.headerHigh)
      hips.y -= less
      body.moved()
      for (const o of steps) o.ankle.y = Math.max(Math.min(o.ankle.y, 0.1 * scale), o.ankle.y - less * scale)
    } else if (near2 > 0.001) {
      // Up and down it only counts for the contact itself, seen from where the jump has him just now.
      // After it what was found is kept, so that nothing gives him a second lift.
      const flight = 4.905 * h! * h! * s.headerHigh
      const stands = 1 - s.headerHigh
      if (stands > 0.01) {
        // With his feet on the ground it is a little more or less of the bend that takes him up or down to it, not his knees.
        const nearly = smooth((h! + 0.2) / 0.19) * stands
        if (h! <= 0.009) s.headerBend = 0
        for (let i = 0; i < (h! <= 0.009 ? 3 : 1); i++) {
          let by = s.headerBend * near2
          if (h! <= 0.009) {
            aux.set(0, 0.2, rig.brow ?? .232).multiplyScalar(scale).applyQuaternion(stage.headFrame(a.headRestInv)).add(body.pos(Head))
            const ahead = Math.max(0.3 * scale, aux.dot(dir) - body.pos(Pelvis).dot(dir))
            by = cap(((aux.y - live.at.y - s.headerAt.y) / ahead) * nearly, -0.3 - s.headerBend, 0.5 - s.headerBend)
            s.headerBend += by
          }
          body.turn(Pelvis, left, by * 0.6)
          body.turn(Spine, left, by * 0.4)
        }
      }
      const close = h! > 0.009 ? 0 : smooth((h! + mix(0.1, 0.2, s.headerHigh)) / mix(0.09, 0.19, s.headerHigh))
      aux.set(0, 0.2, rig.brow ?? .232).multiplyScalar(scale).applyQuaternion(stage.headFrame(a.headRestInv)).add(body.pos(Head))
      headShift.copy(live.at).add(s.headerAt).sub(aux)
      const y = cap(headShift.y - flight, mix(-0.03, -0.16, s.headerHigh), 0.14) * close
      if (h! <= 0.009) s.headerFix = y
      const lean = .2 + .13 * smooth((pace - 3.2) / 3.6)
      headShift.setY(0).clampLength(0, lean * scale).multiplyScalar(near2).setY(y)
      hips.x += headShift.dot(left) / scale
      hips.z += headShift.dot(dir) / scale
      hips.y += headShift.y / scale
      body.moved()
      // Off the ground the legs come along. Standing, he leans.
      const aloft = smooth((Math.min(steps[0].ankle.y, steps[1].ankle.y) / scale - 0.13) / 0.12)
      for (const o of steps) o.ankle.addScaledVector(headShift, aloft)
    }
  }
  // Regain an upright chest under a ball nodded down into his own path.
  if (!gk && !live.headLost && headerTime > .001 && headerTime < .32 && live.watch && live.velocity && (live.approach || live.claim) &&
      !star && live.watch.y > 1.15 && live.watch.y < 1.9) {
    aux.set(0, .15, .02).multiplyScalar(scale).applyQuaternion(stage.headFrame(a.headRestInv)).add(body.pos(Head)).sub(live.watch)
    const side = aux.dot(left), ahead = -aux.dot(dir)
    const room = (R + .152 * scale) ** 2 - side * side - aux.y * aux.y
    if (room > 0 && ahead > -R) {
      const give = cap((Math.sqrt(room) - ahead) * 2.2, 0, Math.min(.61, 6 * headerTime))
      body.turn(Spine, left, -.55 * give)
      body.turn(Spine1, left, -.45 * give)
    }
  }
  // Tip away from a dropping ball on the trailing shoulder as he turns.
  if (claimed === 'chest' && live.claim === 'chest' && !star && !gk && !tackling && !sliding &&
      !jumped && !down && !drive && headed < .01 && live.watch && live.velocity &&
      live.velocity.y < -.2 && taking > -.24 && taking < 0) {
    const offset = aux2.subVectors(live.watch, live.at)
    const front = offset.dot(dir) / scale, side = offset.dot(left) / scale
    if (front < 0 && offset.y > 1.1 * scale) {
      const lean = Math.sign(side) * smooth((.65 - Math.hypot(side, front)) / .19) *
        smooth(-front / .3) * smooth(Math.abs(side) / .14) * smooth((offset.y / scale - 1.1) / .16) *
        smooth((taking + .24) / .08) * smooth((-.2 - live.velocity.y) / .6)
      hips.x -= .07 * lean
      body.moved()
      body.turn(Spine, dir, .44 * lean)
    }
  }
  if (aerialMeet && claimed === 'chest' && rig.receiving) {
    cushionChest(body, rig.receiving, aux.copy(live.at).add(s.claimAt), dir, aerialMeet)
    // A trailing boot sometimes stays anchored behind a full sprint stride.
    // As his heel lifts, recover the unreachable part of the step toward the hip.
    for (let j = 0; j < 2; j++) {
      const o = steps[j]
      if (o.down <= .3 || s.claimAt.y < 1.15 || pace < 2.5) continue
      aux.subVectors(body.pos(leg[j]), o.ankle)
      const span = Math.sqrt(Math.max(0, ((body.thigh + body.calf) * scale) ** 2 - aux.y * aux.y))
      const far = aux.setY(0).length()
      if (far > span && aux.dot(dir) > 0)
        o.ankle.addScaledVector(aux, Math.min(.12 * scale, far - span) / far * smooth((o.down - .3) / .5) * aerialMeet)
    }
  }
  // Leave space beside the hip for a bouncing ball near the top
  // of its arc, before the controller changes from boot to thigh.
  if (!star && !gk && !sliding && !tackling && live.rival && live.claim === 'foot' && taking < 0 &&
      live.velocity && live.velocity.y >= 0 && live.watch && live.watch.y > .48 && ballAway < .4) {
    const side = aux.subVectors(live.watch, live.at).dot(left) / scale
    const shift = cap(.27 - Math.abs(side), 0, .07) * smooth(Math.abs(side) / .07) *
      smooth((live.watch.y - .48) / .1) * smooth((.4 - ballAway) / .14)
    hips.x -= Math.sign(side) * shift
    body.moved()
  }
  // When pressing a dropping ball, the other player can release it at
  // point-blank range. Open his chest for a high delivery. Keep the feet in their stride until he controls it.
  if (!star && !gk && !jumped && !drive && !tackling && !sliding && !down && live.rival && live.watch &&
      live.watch.y > .64 && live.watch.y < 1.48 && ballAway < 1.15 && (!live.velocity || (stopping <= 0 && stopping > -.1))) {
    const at = aux.subVectors(live.watch, live.at)
    const front = at.dot(dir) / scale, side = at.dot(left) / scale
    const show = smooth((.35 - Math.abs(side)) / .19) * smooth((1.15 - ballAway) / .58) * smooth((at.y - .64) / .18)
    if (show > 0) {
      const high = show * smooth((at.y - 1) / .18) * block
      if (high > 0) {
        hips.y += .14 * high
        body.moved()
        body.turn(Spine, left, -.5 * high)
        body.turn(Spine1, left, -.4 * high)
      }
      const retreat = stopping > -.3 ? 1 : smooth((front + .15) / .24)
      const reached = aux2.subVectors(body.pos(Spine2), live.at).dot(dir) / scale
      const waist = aux2.subVectors(body.pos(Pelvis), live.at).dot(dir) / scale
      const center = mix(waist, reached, smooth((at.y - .78) / .37))
      const shift = mix(cap(front - center + .265, 0, .15), cap(front - center - .295, -.3, 0), retreat)
      hips.z += shift * show
      body.moved()
    }
  }
  if (!star && !gk && !jumped && !drive && !down && !tackling && !sliding && stopping > .04 && stopping < .36 &&
      !live.claim && live.velocity && live.velocity.y < 0 && live.watch && live.watch.y > .85 && ballAway < .48 && rig.receiving)
    clearTurningShirt(body, rig.receiving, live.watch, dir)
  if (afterNod && live.velocity && live.watch && claimed === 'chest' && !jumped && dt > 0 && dt < .016)
    hold(body, Neck, qAux.fromArray(a.last, 3 + 4 * Neck).normalize(), 34 * dt)
  // --- The gloves go to the ball itself, and the body goes where both arms can be long ---
  let stretching = 0
  let meeting = 0
  let toGloves = 0
  let runningScoop = 0
  if (gk && live.watch && !anthem) {
    // Where the ball will be as it crosses his gloves.
    const closing = -s.seenVel.dot(dir)
    const ahead2 = aux.subVectors(live.watch, live.at).dot(dir) - gloveAhead - R
    const due = closing > 3 ? ahead2 / closing : 9
    if (recovery < 0 && !live.holding && due > -0.02 && due < 0.4) {
      s.saveAt.copy(aux).addScaledVector(s.seenVel, Math.max(0, due))
      s.saveAt.addScaledVector(s.smoothVel, -Math.max(0, due))
      s.saveAt.y = Math.max(0.1, live.watch.y > 0.2 ? s.saveAt.y - 4.905 * due * due : s.saveAt.y)
      aux2.copy(left).multiplyScalar(diveSign * diveStretch(s.diveHeight) * diveThrown(s.diveSize)).addScaledVector(dir, gloveAhead)
      aux2.y = gloveHeight(s.diveHeight, s.diveSize)
      s.saveNear = (1 - smooth((aux2.distanceTo(s.saveAt) - 0.35) / 0.27)) * smooth((0.2 - due) / 0.16)
      // A quickly dipping shot can pass inside a full dive. Let the
      // shoulders adjust to that nearer intercept before the parry.
      // Keep the full extension for shots beyond the keeper's reach.
      // On an oblique shot the ball can cross the keeper's centre line
      // during take-off. Fold the arms in before he meets that ball.
      const acrossGoal = Math.abs(s.seenVel.dot(left)) > 6 && s.saveAt.y > 1.3 && Math.abs(s.saveAt.dot(left)) < .36
      if (due < 0.15 && (diveSign * s.saveAt.dot(left) > 0.1 || acrossGoal) && s.saveAt.y < 2.4 && Math.abs(s.saveAt.dot(left)) < 1.34)
        s.saveNear = Math.max(s.saveNear, smooth((0.15 - due) / 0.115))
      meeting = (1 - dived) * smooth((0.17 - due) / 0.13)
      // Ball over the forehead. Set underneath the flight, extend the
      // elbows early and take off while there is still time to reach it.
      if (dived < .08 && closing > 5 && due < .33 && s.saveAt.y > 1.76 * scale &&
          s.saveAt.y < 2.62 && Math.abs(s.saveAt.dot(left)) < .69) {
        s.highAt = clock + Math.max(0, due)
        s.highReach = cap(s.saveAt.y / scale - 1.13, .81, 1.24)
        meeting = Math.max(meeting, smooth((.27 - due) / .18))
      }
      if (due >= 0 && closing > 5 && s.saveAt.y <= 2.4 && Math.abs(s.saveAt.dot(left)) < 1.25)
        toGloves = smooth((0.135 - due) / 0.106)
    } else if (live.holding && s.caught >= 0 && s.caught < 0.3 && dived < 0.3) {
      s.saveAt.copy(live.ballTarget ?? live.watch).sub(live.at)
      meeting = 1
    } else if (due < 9 && due <= -0.02) meeting = (1 - dived) * (1 - smooth((-due - 0.02) / 0.05))
    // A dribbler can be between touches. The keeper has already
    // committed to a low collect, even if the ball is nearly still.
    // Use the time he has left to lower both palms in front of him.
    const untilLow = gk.due ?? 9
    if (recovery < 0 && dived < .08 && !live.holding && !live.saveContact && !live.velocity && diveMag <= .14 &&
        untilLow >= 0 && untilLow <= .17 && Math.abs(gk.full ?? 0) <= .14 &&
        live.watch.y < .66 && ahead2 < 2.8) {
      const weight = smooth((.17 - untilLow) / .145)
      s.saveAt.subVectors(live.watch, live.at)
      const depth = s.saveAt.dot(dir)
      s.saveAt.addScaledVector(dir, cap(depth, .38, .67) - depth)
      s.saveAt.y = cap(s.saveAt.y, R, .38)
      runningScoop = toGloves = meeting = weight
    }
    // When he chases a dropping ball both are running in the same
    // direction. Meet it at the outer catch radius using their relative
    // velocity, rather than waiting for a shot to cross his glove plane.
    if (recovery < 0 && dived < .08 && !live.holding && !live.saveContact &&
        closing < 0 && s.seenVel.y < -1 && speed > 3 && live.watch.y < 1.45) {
      const closingRun = s.smoothVel.dot(dir) + closing
      const time = (ahead2 + gloveAhead + R - .65) / Math.max(.1, closingRun)
      if (time >= 0 && time < .22 && closingRun > .5) {
        aux.subVectors(live.watch, live.at).addScaledVector(s.seenVel, time).addScaledVector(s.smoothVel, -time)
        aux.y = Math.max(.11, aux.y - 4.905 * time * time)
        if (Math.abs(aux.dot(left)) < .4 && aux.y < .78) {
          s.saveAt.copy(aux)
          runningScoop = smooth((.22 - time) / .16)
          toGloves = meeting = runningScoop
        }
      }
    }
    // A fast cross can still reach a diving glove after going through
    // the forward plane. Read its motion along the goal line instead.
    if (dived > .12 && recovery < 0 && !live.holding && !live.saveContact && ahead2 < -.2) {
      const across = diveSign * aux.subVectors(live.watch, live.at).dot(left)
      const speedIn = diveSign * (s.smoothVel.dot(left) - s.seenVel.dot(left))
      const time = (across - .9) / Math.max(1, speedIn)
      if (speedIn > Math.max(6, closing) && time > 0 && time < .14) {
        aux.addScaledVector(s.seenVel, time).addScaledVector(s.smoothVel, -time)
        aux.y = Math.max(.11, aux.y - 4.905 * time * time)
        if (aux.dot(dir) > -.55 && aux.y < 1.6) {
          s.saveAt.copy(aux)
          s.saveNear = toGloves = smooth((.14 - time) / .11)
        }
      }
    }
    // A fast shot can pass the usual glove plane a frame before the
    // save. Fold the arms to meet it beside the face while still airborne.
    if (dived > .5 && recovery < 0 && !live.holding && !live.saveContact && live.velocity &&
        untilLow > 0 && untilLow < .09 && closing > 9) {
      aux.subVectors(live.watch, live.at).addScaledVector(s.seenVel, untilLow).addScaledVector(s.smoothVel, -untilLow)
      aux.y = Math.max(R, aux.y - 4.905 * untilLow * untilLow)
      // Match the shoulder-width transition in the dive solve below.
      // Wide shots need the full reach even if the ball is already level.
      const inside = smooth((.85 - Math.abs(aux.dot(left))) / .1)
      if (inside > 0 && aux.dot(dir) < .1 && aux.dot(dir) > -.5) {
        const weight = smooth((.09 - untilLow) / .08) * inside
        s.saveAt.lerp(aux, weight)
        s.saveNear = toGloves = Math.max(toGloves, weight)
      }
    }
    if (recovery >= 0 || drive > 0.01 || tossing > 0.01) meeting = 0
    if (live.holding && s.caught >= 0 && s.caught < .58 && s.catchHeight < .41 &&
        s.diveSize <= .14 && dived < .08 && drive <= .01 && tossing <= .01) {
      // Keep the wrists with the ball as it leaves the turf. A short
      // recovery changes the goalkeeper's balance, not his grip.
      s.saveAt.subVectors(live.ballTarget ?? live.watch, live.at)
      meeting = toGloves = 1 - smooth((s.caught - .47) / .11)
    }
    if (live.saveContact && recovery < 0) {
      // At a parry the outgoing velocity is already away from the keeper.
      // Keep the target on the actual sweep intersection for this frame.
      s.saveAt.subVectors(live.watch, live.at)
      if (dived < .08 && speed > 3 && s.saveAt.y < .78 && s.saveAt.dot(dir) > .53) runningScoop = 1
      meeting = 1 - dived
      if (dived < .08 && s.saveAt.y > 1.76 * scale && Math.abs(s.saveAt.dot(left)) < .69) {
        s.highAt = clock
        s.highReach = cap(s.saveAt.y / scale - 1.13, .81, 1.24)
      }
      s.saveNear = 1
      toGloves = 1
    }
  }
  if (dived < 0.01) s.saveNear = 0
  if (dived > 0.001) {
    // Until the ball is there, and a moment longer. Then the arms come down with him.
    stretching = dived * (1 - grip) * (recovery >= 0 ? 1 - smooth((s.fell + recovery * riseSeconds(s.diveSize) - 0.05) / 0.2)
      : s.due < 9 ? smooth((0.25 - s.due) / 0.19) * (1 - smooth((s.fell - 0.06) / 0.18)) : smooth((diveMag - 0.5) / 0.4) * (1 - smooth((s.fell - 0.06) / 0.2)))
    // A dive with a plan goes straight for where it ends. One without is only as long as it has grown.
    const thrown = s.due < 9 && recovery < 0 ? s.diveSize : diveRaw
    atBall.copy(live.at).addScaledVector(left, diveSign * diveStretch(s.diveHeight) * diveThrown(thrown)).addScaledVector(dir, gloveAhead)
    atBall.y = Math.max(0.1, gloveHeight(s.diveHeight, thrown))
    if (s.saveNear > 0.001) atBall.lerp(aux.copy(live.at).add(s.saveAt), s.saveNear)
  }
  if (stretching > 0.002) {
    // One line from the trailing boot to the fingertips: his shoulders go to an arm's length from the ball,
    // on the side his body comes from, and nearly level with it, so that the arms go out beside his face and not in front of it.
    betweenShoulders(body)
    aux.subVectors(shoulder, body.pos(Pelvis))
    aux2.subVectors(atBall, body.pos(Pelvis))
    // The trunk turns towards it as well, or one arm would be stretched and the other folded. Down by the
    // grass there is no room for that.
    const lie = cap(wrapAngle(Math.atan2(aux2.y, aux2.dot(left)) - Math.atan2(aux.y, aux.dot(left))), -0.7, 0.7) *
      0.85 * smooth((atBall.y / scale - 0.3) / 0.3) * stretching
    body.turn(Pelvis, dir, lie)
    betweenShoulders(body)
    aux.subVectors(shoulder, body.pos(Pelvis)).normalize()
    reaching2.subVectors(atBall, shoulder)
    // When the ball crosses the goal mouth outside shoulder width,
    // turn the extended arm back with it. Keep the chest behind a
    // nearer block where there is no room for the arm to sweep across.
    const outside = smooth((Math.abs(s.saveAt.dot(left)) - .75) / .1)
    const behind = Math.min(0, s.saveAt.dot(dir)) * outside * s.saveNear
    const forwardReach = cap(.14 * scale + 2.12 * behind, -.43 * scale, .14 * scale)
    // Keep the arm pointing into the dive as a shot passes the shoulder.
    // Crossing that line must not make the keeper reverse in midair.
    // Start at the glove plane for shots on the diving side. A shot
    // back across his chest still needs a free turn of the shoulders.
    const insideDive = s.saveNear * (1 - outside) * smooth((gloveAhead + R + .2 - s.saveAt.dot(dir)) / .2) *
      smooth((atBall.y / scale - .45) / .2) * smooth(diveSign * s.saveAt.dot(left) / .28)
    reaching2.addScaledVector(left, diveSign * Math.max(0, .18 * scale - diveSign * reaching2.dot(left)) * insideDive)
    reaching2.addScaledVector(dir, forwardReach - reaching2.dot(dir)).normalize().lerp(aux, 0.1).normalize()
    aux.copy(atBall).addScaledVector(reaching2, -(mix(0.95, 0.985, smooth((atBall.y / scale - 0.4) / 0.3)) * (body.upper + body.fore) + 0.06) * scale).sub(shoulder).multiplyScalar(stretching)
    const sideways = cap(aux.dot(left), -0.45, 0.45), high = Math.max(cap(aux.y, -0.35, 0.25), Math.min(0, 0.4 * scale - body.pos(Pelvis).y)), along2 = cap(aux.dot(dir), -0.15, 0.32)
    aux3.copy(body.pos(Pelvis))
    hips.x += sideways / scale
    hips.y += high / scale
    hips.z += along2 / scale
    body.moved()
    for (const o of steps) {
      // Legs that have left the ground belong to that line.
      const aloft = smooth((o.ankle.y / scale - 0.14) / 0.14)
      if (aloft < 0.001) continue
      o.ankle.sub(aux3).applyAxisAngle(dir, lie * aloft).add(aux3)
      o.ankle.addScaledVector(left, sideways * aloft).addScaledVector(dir, along2 * aloft).y += high * aloft
      o.ankle.y = Math.max(o.ankle.y, 0.1 * scale)
    }
  } else if (meeting > 0.002) {
    // A ball a little to one side: he takes his weight across so that his chest is behind it.
    hips.x += cap(0.5 * s.saveAt.dot(left), -0.16, 0.16) * meeting / scale
    body.moved()
  }
  const above = clock - s.highAt
  if (gk && dived < .08 && recovery < 0 && above >= -.31 && above < .32 && s.highReach > 0) {
    const extend = smooth((above + .31) / .29) * (1 - smooth((above - .005) / .315))
    hips.y += Math.max(0, s.highReach - hips.y) * extend
    // Leave the ground only when both knees have extended. Keep the
    // same arc for a held ball so that the first catch frame joins the landing.
    const lift = Math.max(0, hips.y - .88) * scale
    for (const o of steps) o.ankle.y += lift
    body.moved()
  }
  const scoop = Math.max(runningScoop, 1 - smooth((s.saveAt.y - .25) / .39)) * (1 - dived) *
    Math.max(toGloves, live.holding && s.caught >= 0 ? 1 - smooth(s.caught / .18) : 0)
  if (scoop > .01 && s.caught < .35) {
    const target = aux.copy(live.at).add(s.saveAt)
    const reach = Math.min(target.distanceTo(body.pos(arm[0] + 1)), target.distanceTo(body.pos(arm[1] + 1)))
    const low = cap(reach - (body.upper + body.fore) * scale - .107, 0, .19) * scoop
    if (low > .001) {
      hips.y -= Math.min(low * .72 / scale, Math.max(0, hips.y - .31))
      body.turn(Spine, left, low * .70)
      body.turn(Spine1, left, low * .93)
      body.moved()
    }
  }
  if (rig.receiving && toGloves > .1 && meeting > .15) {
    clearShirt(body, rig.receiving, aux.copy(live.at).add(s.saveAt), dir, toGloves)
  }
  if (dived > 0.5) {
    // Once the ball has met his gloves nothing lifts him any more. He falls, as fast as anybody.
    const at = body.pos(Pelvis).y
    if (jumped || (recovery < 0 && s.fell <= 0)) {
      s.hangBy = dt > 0 ? cap((at - s.hangAt) / dt, -2, 0.7) : 0
      s.hangAt = s.diveTop = at
    } else if (dt > 0) {
      s.hangBy -= 9.81 * dt
      const roof = Math.max(Math.min(at, 0.34 * scale), s.hangAt + s.hangBy * dt)
      if (at > roof) {
        hips.y -= (at - roof) / scale
        body.moved()
        for (const o of steps) o.ankle.y = Math.max(Math.min(o.ankle.y, 0.1 * scale), o.ankle.y - (at - roof))
        s.hangAt = roof
      } else {
        s.hangBy = Math.max(s.hangBy, (at - s.hangAt) / dt)
        s.hangAt = at
      }
    }
  } else s.hangAt = s.diveTop = body.pos(Pelvis).y
  // Tuck the head clear of a close parry. Rotating just the head keeps
  // the shoulders and the approaching gloves on their interception path.
  const protectFace = dived < .08 && s.saveAt.y > 1.25 * scale ? meeting :
    dived > .4 && s.saveAt.dot(dir) < .08 ? stretching : 0
  if (gk && protectFace > .1 && toGloves > .1) {
    const parry = dived < .08 ? aux.copy(live.at).add(s.saveAt) : atBall
    aux2.set(0, .1, .035).multiplyScalar(scale).applyQuaternion(stage.headFrame(a.headRestInv)).add(body.pos(Head))
    const short = R + .121 * scale - aux3.subVectors(aux2, parry).length()
    if (short > 0) {
      aux2.sub(body.pos(Head))
      aux.crossVectors(aux2, aux3.normalize())
      const turn = Math.min(.4, 24 * dt, short / Math.max(.04, aux.length())) * toGloves * protectFace
      if (aux.lengthSq() > 1e-8) {
        body.turn(Head, aux.normalize(), turn)
        a.head.copy(body.q[Head])
      }
    }
  }
  if (finish && filming > 0) {
    body.turn(Head, up, filming * (-finish.chest + 0.27 * (1 - finish.release)))
    body.turn(Head, left, filming * (0.24 + 0.21 * finish.spread - 0.52 * finish.release))
  }
  if (!light || small) {
    // Eyes jump ahead of the head and settle back as it arrives.
    const glance = cap(eye * 0.6 + (yaw - s.headYaw) * 0.5 + 0.045 * Math.sin(Math.floor(clock * 1.3 + id) * 4.1), -0.4, 0.4)
    for (let i = 0; i < 2; i++) {
      put(a.eyes[i], qAux.copy(a.eyeRest[i]).multiply(qBoot.set(0, Math.sin(glance / 2), 0, Math.cos(glance / 2))))
    }
  }

  // --- Solve the legs ---------------------------------------------------------------------
  for (let j = 0; j < 2; j++) {
    const o = steps[j]
    const { support } = feet[j]
    const thigh = leg[j]
    const exact = Boolean(fall || slideTime || wall) || filming > 0.01 || o.toeBend > 0 || o.curl > 0
    // Let the ball into the space between the knees, with both soles
    // still planted. A knee behind the glove can help stop a bobble.
    if (scoop > .01 && Math.abs(s.saveAt.dot(left)) < .3) {
      poles[j].normalize().lerp(aux.copy(dir).addScaledVector(left, j ? -1.28 : 1.28).normalize(), .91 * scoop)
    }
    body.reach(thigh, o.ankle, poles[j], 1, !exact, o.toeBend, o.pole.y)
    if (act.legs > 0.01 && gkReach <= 0.01) {
      const low = sole(o.q, support, scale) + 0.016 * act.legs
      const short = low - body.pos(thigh + 2).y
      if (short > 0.0002) {
        o.ankle.copy(body.pos(thigh + 2)).y += short
        // The knee keeps the ground it was given. Without it the leg would flip over as this lets go.
        body.reach(thigh, o.ankle, poles[j], 1, false, o.toeBend, o.pole.y)
      }
    }
    if (gkReach > 0.01) {
      // An outstretched foot follows the shin; then clear the toe again.
      qAux.copy(body.rot(thigh + 1)).multiply(body.rest[thigh + 2])
      const bent = qAux.angleTo(o.q)
      if (bent > 0.76) o.q.slerp(qAux, (1 - 0.76 / bent) * smooth(gkReach / 0.42))
      const low = sole(o.q, support, scale)
      if (body.pos(thigh + 2).y < low - 0.001) {
        o.ankle.y = Math.max(o.ankle.y, low)
        // Too close under the hip for the knee to fold: the boot skids outwards, not down.
        const hip = body.pos(thigh)
        const out = Math.sqrt(Math.max(0, (0.335 * scale) ** 2 - (hip.y - o.ankle.y) ** 2))
        const x = o.ankle.x - hip.x, z = o.ankle.z - hip.z
        const far = Math.hypot(x, z)
        if (far < out) {
          if (far > 0.02) o.ankle.set(hip.x + (x * out) / far, o.ankle.y, hip.z + (z * out) / far)
          else o.ankle.addScaledVector(left, -diveSign * out)
        }
        body.reach(thigh, o.ankle, poles[j])
      }
    }
    // A knee may swing in and out only so fast. A pole that passes over the leg would throw it across at once.
    const limb = a.limbs[j]
    aux3.set(0, 0, 1).applyQuaternion(body.rot(thigh))
    aux.set(aux3.dot(left), aux3.y, aux3.dot(dir))
    if (!jumped && dt > 0 && filming < 0.01 && !wall) {
      const cos = cap(aux.dot(limb.across), -1, 1)
      const turn = Math.acos(cos)
      const most = 22 * dt
      if (turn > most) {
        // Round from where it was, by the way across the front when it is a full half turn.
        aux2.copy(aux).addScaledVector(limb.across, -cos)
        if (aux2.lengthSq() < 1e-4) aux2.set(0, 1, 0).addScaledVector(limb.across, -limb.across.y)
        aux.copy(limb.across).multiplyScalar(Math.cos(most)).addScaledVector(aux2.normalize(), Math.sin(most))
        aux3.copy(left).multiplyScalar(aux.x).addScaledVector(up, aux.y).addScaledVector(dir, aux.z)
        aux2.subVectors(o.ankle, body.pos(thigh))
        pole.crossVectors(aux3, aux2)
        if (pole.lengthSq() > 1e-4) {
          poles[j].copy(pole.normalize())
          body.reach(thigh, o.ankle, pole, 1, !exact)
        }
      }
    }
    limb.across.copy(aux)
    body.setWorld(thigh + 2, o.q)
    const level2 = Math.max(gait.stand, gait.free[j], down, kneeSlide, smooth(diveMag / 0.06))
    // Toes stay flat on the turf as the heel peels away.
    qAux.copy(body.rest[thigh + 3])
    // A boot flexes at the ball of the foot, it does not curl up into a hook.
    const peel = cap(bootPitch(o.q), 0, 0.9)
    const bend = o.curl > 0 ? toesBent(o.q, o.curl) : o.down * (1 - level2) * Math.min(peel, 0.22 + 0.3 * peel)
    if (level2 > 0.001 || o.down > 0.001) {
      qAux.multiply(qHead.set(0, 0, Math.sin(bend / 2), Math.cos(bend / 2)))
      body.q[thigh + 3].slerp(qAux, Math.max(level2, o.down))
      body.touch(thigh + 3)
    }
  }

  const flex = down || kneeSlide > 0.01 ? 40 : 11
  inertia.apply(body, 17, 18, dt, flex, 0.045)
  inertia.apply(body, 21, 22, dt, flex, 0.045)

  // A rebound can still be at knee height when he controls it with a
  // raised boot. Give the ball room under his shirt before fitting the leg.
  if (claimed === 'foot' && star && taking === 0 && live.watch && live.watch.y > .48 &&
      rig.receiving && !gk && !tackling && !sliding) {
    if (s.claimAt.dot(dir) > 0) clearShirt(body, rig.receiving, live.watch, dir, 1)
    else if (Math.abs(s.claimAt.dot(left)) < .25 * scale && body.pos(Pelvis).distanceToSquared(live.watch) < (.27 * scale) ** 2) {
      // A falling ball caught behind the knee needs room below the shorts.
      hips.y += cap((live.watch.y + .235 * scale - body.pos(Pelvis).y) / scale, 0, .085)
      body.moved()
    }
  }

  // The ball is solid. A boot or shin that would pass through it goes round it instead.
  // The strike itself is measured to the boot already.
  const solid = live.watch && drive < 0.02 && !live.holding && !wall && filming < 0.01 && !gk && live.watch.y < 0.75 &&
    (star || s.seenVel.lengthSq() < 110) && live.watch.distanceToSquared(live.at) < 1.7
  for (let j = 0; j < 2; j++) {
    const away = a.guard[j]
    if (jumped) away.set(0, 0, 0)
    else away.multiplyScalar(Math.exp(-dt / (drive > 0.02 ? 0.022 : 0.07)))
    if (!solid && away.lengthSq() < 1e-5) continue
    const thigh = leg[j]
    goal.copy(body.pos(thigh + 2)).add(away)
    let moved2 = away.lengthSq() > 1e-6
    if (solid) {
      // Heel to toe cap, then up the shin.
      aux.copy(body.pos(thigh + 3)).sub(body.pos(thigh + 2)).multiplyScalar(1.5)
      aux2.copy(live.watch!).sub(goal)
      aux2.y += 0.035
      const u = clamp(aux2.dot(aux) / Math.max(1e-6, aux.lengthSq()))
      let deep = R + 0.045 * scale - aux2.addScaledVector(aux, -u).length()
      let share = 1
      if (deep <= 0) {
        aux.copy(body.pos(thigh + 1)).sub(goal)
        aux2.copy(live.watch!).sub(goal)
        const v = clamp(aux2.dot(aux) / Math.max(1e-6, aux.lengthSq()))
        deep = R + 0.052 * scale - aux2.addScaledVector(aux, -v).length()
        share = 1 - 0.7 * v
      }
      if (deep > 0.004) {
        // Back and out to his own side, along the ground. Never up on top of the ball.
        aux2.y = 0
        if (aux2.lengthSq() < 1e-4) aux2.copy(dir)
        aux2.normalize().negate().addScaledVector(left, (j ? -1 : 1) * 0.25).normalize()
        // The sliding boot has already been placed against the ball.
        // Hand correction back to the capsule gradually as it withdraws.
        const guard = sliding && j === act.boot ? 1 - smooth(lungeTo / 0.7) : 1
        const limit = sliding ? Math.min(0.075, dt * 3.9) : 0.15 / share
        away.addScaledVector(aux2, guard * Math.min(limit, deep * 1.05 / share)).clampLength(0, 0.2)
        goal.copy(body.pos(thigh + 2)).add(away)
        moved2 = true
      }
    }
    if (!moved2) continue
    qAux.copy(body.rot(thigh + 2))
    goal.y = Math.max(goal.y, sole(qAux, feet[j].support, scale))
    body.reach(thigh, goal, poles[j], 1, false, steps[j].toeBend, steps[j].pole.y)
    body.setWorld(thigh + 2, qAux)
  }

  // Between a captured action and the stride no leg whips round, whatever the two of them ask for.
  s.steady = jumped ? 0 : act.legs > 0.001 || air > 0.002 || drive > 0.02 ? 0.25 : Math.max(0, s.steady - dt)
  for (let j = 0; j < 2; j++) {
    const limb = a.limbs[j]
    const thigh = leg[j]
    // Nor does it into the backswing. The strike itself is as fast as it has to be.
    const transition = (s.kickOn && !gk && (k < -0.05 || k > 0.13 && k < 0.48) && !down && !lunge) ||
      (block > 0.01 && stopping < -0.065) || (gk && diveMag > 0.05) || perform === 'helped'
    if (dt > 0 && filming < 0.01 && (transition || (drive < 0.02 ? s.steady > 0 : k < -0.05))) {
      const upper = hold(body, thigh, limb.thigh, (transition ? 24 : 34) * dt)
      const lower = hold(body, thigh + 1, limb.calf, (transition ? 26 : 36) * dt)
      if (upper || lower) body.setWorld(thigh + 2, steps[j].q)
      hold(body, thigh + 2, limb.foot, (transition ? 26 : 38) * dt)
    }
    if (aerialMeet && claimed === 'thigh' && rig.receiving && (j ? -1 : 1) === receiveSide) {
      cushionThigh(body, rig.receiving, j, aux.copy(live.at).add(s.claimAt), left, aerialMeet, true, markerGap)
    }
    const shieldBall = block * smooth((stopping + .085) / .08) * (1 - smooth(stopping / .052))
    if (j === blockLeg && rig.receiving && shieldBall > .01 && s.blockAt.y > .305 && s.blockAt.y < 1.02) {
      if (closeBlock > 0 && live.watch && stopping <= 0) {
        const contact = aux.copy(live.at).add(s.blockAt).lerp(live.watch, closeBlock)
        cushionThigh(body, rig.receiving, j, contact, left, Math.max(closeBlock, shieldBall))
        riseToBall(body, rig.receiving, j, contact, closeBlock)
      } else cushionThigh(body, rig.receiving, j, aux.copy(live.at).add(s.blockAt), left, shieldBall)
    }
    // Whatever was asked of the leg, the boot ends on the turf and not in it.
    if (body.pos(thigh + 2).y < 0.3 * scale) clear(body, j, feet[j], scale, left, steps[j].curl, diveMag > 0.05)
    const points = feet[j].points
    // Meet an opponent's ball where it really is, including the last
    // part of a slide in which his touch can take it to either side.
    const contest = (sliding || tackling) && act.boot === j ? lungeTo : j === blockLeg ? shieldBall * legged : 0
    if (points && contest > .06 && live.watch && live.watch.y < .48 && !claimed) {
      const ankle = body.pos(thigh + 2)
      const meet = j === blockLeg && shieldBall > 0 ? aux3.copy(live.at).add(s.blockAt) : live.watch
      if (ankle.distanceToSquared(meet) < .485 ** 2) {
        aux.copy(ankle).lerp(body.pos(thigh + 3), .55).sub(meet)
        aux.y *= .32
        if (aux.lengthSq() < 1e-5) aux.copy(dir).negate()
        aux.normalize()
        qAux.copy(body.rot(thigh + 2))
        const gap = bootSeparation(points, feet[j].q, qAux, scale, meet, ankle, aux)
        goal.copy(ankle).addScaledVector(aux, cap(gap, -.116, .09) * contest)
        goal.y = Math.max(goal.y, sole(qAux, feet[j].support, scale))
        body.reach(thigh, goal, body.hinge(thigh, pole))
        body.setWorld(thigh + 2, qAux)
      }
    }
    // Cushion the incoming ball with the inside edge. Motion capture gives
    // the weight shift, but its original target is in a different place.
    // Fit the actual boot to this pass after blending and joint damping.
    const returning = k > .145 && taking < .15 && ((star && taking >= 0) || (taking < 0 && taking > -.12))
    if (points && claimed === 'foot' && live.watch && (j ? -1 : 1) === receiveSide &&
        taking > -0.18 && taking < 0.15 && (drive < 0.01 || returning) && down < 0.01 && !tackling && !sliding) {
      const meet = smooth((taking + 0.18) / 0.175) * (1 - smooth(taking / 0.15))
      const hit = aux3.copy(live.at).add(s.claimAt)
      const ahead = s.claimAt.dot(dir), across = s.claimAt.dot(left)
      const far = Math.hypot(ahead, across)
      const expected = taking < 0 ? smooth(-taking / 0.055) : 0
      // A ball behind him meets the heel. The line of the pass can
      // cross straight behind his hips without flipping the ankle over.
      // Keep the contact normal and the orientation of the boot distinct.
      const heel = smooth((-ahead + 0.012) / 0.17)
      const bearing = heading + Math.atan2(across, ahead)
      const nx = Math.sin(bearing), nz = Math.cos(bearing)
      const high = cap(hit.y, R, 0.65)
      const pitch = -0.075 - 0.16 * smooth((high - R) / 0.33)
      const steer = Math.atan2(across, Math.max(0.1, ahead))
      const open = 0.77 - 0.98 * smooth((Math.abs(steer) - 0.35) / 1.1)
      const toeYaw = mix(steer + open * receiveSide, 0.16 * receiveSide, heel)
      turned(pitch, heading + toeYaw, feet[j].q)
      const height = Math.max(sole(qAux, feet[j].support, scale) + 0.008, high - 0.013)
      const reach = mix(Math.min(far, 0.8), 0.46 * scale, expected)
      hit.set(live.at.x + nx * reach, high, live.at.z + nz * reach)
      const side = receiveSide * mix(0.027, -0.032, heel) * scale
      goal.set(hit.x - nx * 0.24 + nz * side, height, hit.z - nz * 0.24 - nx * side)
      aux.set(-nx, 0, -nz)
      const d = bootSeparation(points, feet[j].q, qAux, scale, hit, goal, aux)
      goal.addScaledVector(aux, cap(d, -0.135, 0.13)).lerp(body.pos(thigh + 2), 1 - meet)
      qAux.slerp(body.rot(thigh + 2), 1 - meet)
      goal.y = Math.max(goal.y, sole(qAux, feet[j].support, scale))
      body.hinge(thigh, pole).lerp(dir, 0.6 * meet).addScaledVector(left, receiveSide * 0.17 * meet).normalize()
      body.reach(thigh, goal, pole)
      body.setWorld(thigh + 2, qAux)
      body.q[thigh + 3].slerp(body.rest[thigh + 3], meet)
      body.touch(thigh + 3)
    }
    if (dribbling && points && live.watch && live.watch.y < 0.3 && !(claimed && taking >= 0 && taking < .04)) {
      const ankle = body.pos(thigh + 2)
      if (ankle.distanceToSquared(live.watch) < 0.405 ** 2) {
        const towards = (touchLeg === j ? guide : 0)
        aux.copy(ankle).lerp(body.pos(thigh + 3), 0.62).sub(live.watch).setY(0)
        if (aux.lengthSq() < 0.0001) aux.copy(dir).negate()
        aux.normalize().lerp(aux2.copy(dir).negate(), towards).normalize()
        qAux.copy(body.rot(thigh + 2))
        const clearance = bootSeparation(points, feet[j].q, qAux, scale, live.watch, ankle, aux)
        if (clearance > 0.001 || (towards > 0.3 && clearance > -0.075 && clearance < -0.001)) {
          goal.copy(ankle).addScaledVector(aux, cap(clearance, -0.052 * towards, 0.095))
          body.reach(thigh, goal, body.hinge(thigh, pole))
          body.setWorld(thigh + 2, qAux)
        }
      }
    }
    if (claimed && dt > 0 && drive < 0.01 && down < 0.01 && (claimed === 'chest' ||
        (j ? -1 : 1) !== receiveSide || (claimed === 'thigh' && !star) || taking < -0.022 || taking > 0.015)) {
      hold(body, thigh, limb.thigh, 29 * dt)
      hold(body, thigh + 1, limb.calf, 32 * dt)
      hold(body, thigh + 2, limb.foot, 35 * dt)
      if (body.pos(thigh + 2).y < 0.3 * scale) clear(body, j, feet[j], scale, left, steps[j].curl)
    }
    if (claimed === 'foot' && rig.receiving && live.watch && taking >= 0 && taking < .108 &&
        star && (drive < .01 || returning) && !down && !tackling && !sliding) {
      const playing = (j ? -1 : 1) === receiveSide && taking < .003
      const weight = 1 - smooth(taking / .108)
      if (clearReceivingLeg(body, rig.receiving, j, live.watch, playing, weight))
        clear(body, j, feet[j], scale, left, steps[j].curl)
    }
    if (gk && rig.receiving && toGloves > .1 && s.saveAt.y < .78 && meeting > .15) {
      if (makeRoomToScoop(body, rig.receiving, j, aux.copy(live.at).add(s.saveAt), toGloves))
        clear(body, j, feet[j], scale, left, steps[j].curl)
    }
    // Incoming-ball estimates can change foot or disappear inside a
    // single tick in a challenge. Reject a discontinuous new bend plane
    // even at the end of a capture, after all the extra IK layers above.
    // The final extension on a measured strike is faster than a stride.
    // Preserve the contact arc of the swinging leg as it passes the ball.
    const contactArc = (plan || s.punt) && drive > .5 && j === kickFoot && k > -.03 && k < .05
    // A pass hit from chest height can be at the very end of the
    // leg's arc. Match the ball to the outer toe after the IK pass.
    if (contactArc && Math.abs(k) < .001 && live.watch && live.watch.y > .8 && rig.receiving && dt > 0)
      seatBoot(body, rig.receiving, j, live.watch, true, limb, 40 * dt, feet[j].support, true)
    if (dt > 0 && !jumped && dt < 0.06 && !contactArc) {
      const maxTurn = 40 * dt
      const threshold = Math.cos(maxTurn * .5)
      let limited = false
      if (Math.abs(body.q[thigh].dot(limb.thigh)) < threshold)
        limited = hold(body, thigh, limb.thigh, maxTurn)
      if (Math.abs(body.q[thigh + 1].dot(limb.calf)) < threshold)
        limited = hold(body, thigh + 1, limb.calf, maxTurn) || limited
      if (Math.abs(body.q[thigh + 2].dot(limb.foot)) < threshold)
        limited = hold(body, thigh + 2, limb.foot, maxTurn) || limited
      if (limited && body.pos(thigh + 2).y < 0.3 * scale) {
        // A folded ankle against the turf can request the opposite
        // bend plane again. Share the clearance across knee and hip.
        for (let pass = 0; pass < 4; pass++) {
          clear(body, j, feet[j], scale, left, steps[j].curl, pass % 2 === 0)
          let constrained = hold(body, thigh, limb.thigh, maxTurn)
          constrained = hold(body, thigh + 1, limb.calf, maxTurn) || constrained
          constrained = hold(body, thigh + 2, limb.foot, maxTurn) || constrained
          if (!constrained) break
          if (pass === 3) {
            const level = Math.max(sole(body.rot(thigh + 2), feet[j].support, scale), .064 * scale)
            const up = level - body.pos(thigh + 2).y
            if (up > .0005 && up < .055) {
              hips.y += up / scale
              body.moved()
            } else if (up > 0) clear(body, j, feet[j], scale, left, steps[j].curl)
          }
        }
      }
      // A tight save can land between normal display ticks. After limiting
      // that shorter step, keep the near boot clear of the glove target.
      if (gk && live.saveContact && live.holding && rig.receiving && live.watch && live.watch.y < .78)
        seatBoot(body, rig.receiving, j, live.watch, false, limb, maxTurn, feet[j].support)
      if (rig.receiving && live.watch && (drive < .01 || returning) && !down && !tackling && !sliding) {
        const control = claimed === 'foot' && star && taking === 0
        // A pass can roll under the boot before a claim exists. The
        // capsule above misses the outside of a turned toe. Clear just
        // that overlap without attracting a bystander towards the ball.
        const brushing = !star && !gk && !wall && (!block || stopping < -.01) && !filming && (!claimed || claimed === 'foot') &&
          live.watch.y < .59 && body.pos(thigh + 2).distanceToSquared(live.watch) < .377 ** 2
        // In a crowd the spacing offset can disappear as the ball changes
        // feet. Start from the moving boot before its toe crosses the centre
        // of the ball, where the nearest surface can point the wrong way.
        if (control && (j ? -1 : 1) === receiveSide && live.watch.y < .3) {
          const crowded = live.rival && moved > (pace * dt + .18) ** 2 &&
            body.pos(thigh + 2).distanceToSquared(live.watch) < .34 ** 2
          // A late change of foot can leave the toe joint inside the
          // sphere even in open space. Approach again from the last pose.
          const buried = limited && body.pos(thigh + 3).distanceToSquared(live.watch) < R * R
          if (crowded || buried) {
            const rewind = crowded ? .5 : .7
            body.q[thigh].slerp(limb.thigh, rewind)
            body.q[thigh + 1].slerp(limb.calf, rewind)
            body.q[thigh + 2].slerp(limb.foot, rewind)
            body.touch(thigh)
            clear(body, j, feet[j], scale, left, steps[j].curl)
          }
        }
        if (control || brushing) seatBoot(body, rig.receiving, j, live.watch, control && (j ? -1 : 1) === receiveSide, limb, maxTurn, feet[j].support)
        // At the beginning of a bend the next impulse may fall early,
        // with the ball outside the normal inside-foot arc. Finish the
        // swinging boot's reach on that tick only. A cut can swap the
        // leading foot, so read the actual stride, not a fixed cycle.
        if (dribbling && !control && Math.abs(tap) < .001 && live.watch.y < .24 && speed > 1.4) {
          const swing = touchLeg >= 0 ? touchLeg :
            steps[0].ankle.distanceToSquared(live.watch) <= steps[1].ankle.distanceToSquared(live.watch) ? 0 : 1
          if (j === swing) seatBoot(body, rig.receiving, j, live.watch, true, limb, maxTurn, feet[j].support)
        }
      }
      if (tackling && !sliding && star && live.claim === 'foot' && taking === 0 &&
          rig.receiving && live.watch && live.watch.y < .33)
        seatBoot(body, rig.receiving, j, live.watch, j === act.boot, limb, maxTurn, feet[j].support)
      if (sliding && rig.receiving && live.watch && live.watch.y < .33 &&
          slideAge > .1 && slideAge < .48 && (j !== act.boot || lungeTo > .25)) {
        // The match sweeps the shin as well as the sole. Only close a
        // gap inside that sweep, allowing for motion since the impact.
        aux.subVectors(live.watch, live.at)
        const ahead = aux.dot(dir), wide = aux.dot(left) - (live.slideAside ?? 0)
        const reach = .12 + .82 * smooth((slideAge - .1) / .09)
        // The tucked foot can brush the ball as the striking leg goes
        // through. Clear that overlap without drawing the second leg in.
        const touching = j === act.boot && ahead > -.235 && ahead < reach + .24 && Math.abs(wide) < .34
        seatBoot(body, rig.receiving, j, live.watch, touching, limb, maxTurn, feet[j].support)
      }
    }
    if (aerialMeet && claimed === 'thigh' && rig.receiving) continue // store the final pose after the supporting leg settles
    limb.ankle.copy(body.pos(thigh + 2))
    limb.thigh.copy(body.q[thigh])
    limb.calf.copy(body.q[thigh + 1])
    limb.foot.copy(body.q[thigh + 2])
  }

  if (aerialMeet && claimed === 'thigh' && rig.receiving) {
    const takingLeg = receiveSide > 0 ? 0 : 1
    const contact = aux.copy(live.at).add(s.claimAt)
    if (!star && live.watch && live.watch.y > 1 && contact.y - live.at.y > 1 && taking > -.025) {
      clearShirt(body, rig.receiving, live.watch, dir, aerialMeet)
      // Clear a high rebound under the ribs without moving the planted legs or turning the shoulders.
      if (markerGap && stopping > .15) {
        const upper = body.pos(Spine2)
        const away = aux3.subVectors(upper, live.watch)
        const lift = aux2.subVectors(upper, body.pos(Spine1))
        const give = cap((.27 * scale - away.length()) / Math.max(.1, lift.length()), 0, .3) * aerialMeet
        if (give > 0 && lift.cross(away).lengthSq() > 1e-8) {
          lift.normalize()
          body.turn(Spine1, lift, give)
          body.turn(Spine2, lift, -give)
        }
      }
    }
    if (star || contact.y - live.at.y < 1.12) {
      const receivingBoot = leg[takingLeg] + 2
      const onStuds = contact.y - live.at.y < .85 &&
        body.pos(receivingBoot).y < sole(body.rot(receivingBoot), feet[takingLeg].support, scale) + .01
      riseToBall(body, rig.receiving, takingLeg, contact, aerialMeet, onStuds, markerGap)
      if (star && taking >= 0 && taking < .06) {
        makeRoomToScoop(body, rig.receiving, 1 - takingLeg, contact, aerialMeet)
      }
    }
    for (let j = 0; j < 2; j++) {
      if (body.pos(leg[j] + 2).y < 0.3 * scale) clear(body, j, feet[j], scale, left, steps[j].curl)
      const limb = a.limbs[j]
      if (dt > 0 && dt < .06 && !jumped) {
        const thigh = leg[j]
        hold(body, thigh, limb.thigh, 41 * dt)
        hold(body, thigh + 1, limb.calf, 41 * dt)
        hold(body, thigh + 2, limb.foot, 41 * dt)
        if (body.pos(thigh + 2).y < .3 * scale) clear(body, j, feet[j], scale, left, steps[j].curl, true)
      }
      limb.ankle.copy(body.pos(leg[j] + 2))
      limb.thigh.copy(body.q[leg[j]])
      limb.calf.copy(body.q[leg[j] + 1])
      limb.foot.copy(body.q[leg[j] + 2])
    }
  }

  // --- Arms and hands ---------------------------------------------------------------------
  chest.copy(body.pos(Spine2))
  if (gk) {
    bodyDown.copy(up).applyAxisAngle(dir, gkRoll).negate()
    bodyLeft.copy(left).applyAxisAngle(dir, gkRoll)
  }
  const flat = [0, 0]
  for (let j = 0; j < 2; j++) {
    const side = j ? -1 : 1
    const clavicle = arm[j]
    const upper = clavicle + 1
    const fore = clavicle + 2
    const hand = clavicle + 3
    const { fist, spread: open } = stage
    if (wall && !stop) {
      const tuck = smooth(live.at.y / 0.25)
      goal.copy(body.pos(Pelvis)).addScaledVector(dir, (0.205 + 0.028 * tuck + 0.031 * side) * scale)
        .addScaledVector(left, side * 0.076 * scale).addScaledVector(up, (0.045 + side * 0.022) * scale)
      stage.hand(side, goal, 1, -0.74, 0, 1)
      along.copy(up).negate().addScaledVector(left, -side * 0.35)
      stage.palm(side, along, facing.copy(dir).negate(), 1)
    } else if (gkReady < 0.99) {
      // Arms fly wider for balance as he brakes, cuts, shuffles or lunges.
      const cut = clamp(lean * 2.4) * smooth(speed / 1.7)
      // The arm on the outside of the turn goes widest.
      const outside = s.lean.dot(left) * side < 0 ? 0.2 * cut : 0
      const flare = Math.max(cut * 0.75 + outside, brake * 0.7, Math.abs(Math.sin(gait.slant)) * 0.5, lunge * 0.85) *
        (1 - drive) * (1 - celebrating) * (1 - stop) * (1 - down) * (perform ? 0 : 1)
      if (flare > 0.02) {
        // At a run they keep pumping, only wider. Below that they go out, and no man holds both alike.
        const pumping = smooth((speed - 3) / 1.4) * (1 - lunge)
        const wide = kickSign === side ? 1 : 0.55
        const own2 = 0.75 + 0.5 * hash(id, 110 + j)
        body.turn(upper, dir, side * (0.24 * flare * own2 + (outside ? 0.26 : -0.05) * cut) * pumping)
        stage.arm(side, 0.44 + 0.3 * wide * own2, -0.74 + 0.26 * wide * own2 + 0.12 * brake + outside, 0.14 - 0.34 * brake * own2 - 0.4 * lunge * side * kickSign,
          0.2 + 0.26 * wide, -0.14 + 0.16 * wide * own2, 0.8, flare * 0.6 * (1 - pumping))
      }
      if (jostle > 0.01 && side === s.duelSide) stage.arm(side, 0.7, -0.5, -0.12, 0.42, -0.16, 0.74, 0.5 * jostle * (1 - jockey))
      if (reel > 0.01) {
        // One arm thrown out for balance, the other across and low.
        const wide = side === s.reelSide
        stage.arm(side, wide ? 0.86 : 0.5, wide ? 0.08 : -0.62, wide ? -0.22 : 0.3, wide ? 0.62 : 0.24, wide ? 0.34 : -0.1, 0.62, reel * 0.85)
        open[j] = Math.max(open[j], 0.55 * reel)
      }
      if (jockey > 0.01) {
        stage.arm(side, 0.68 + 0.12 * side * jockeyLead, -0.58 + 0.13 * side * jockeyLead, 0.26 - 0.18 * side * jockeyLead,
          0.34, -0.14, 0.86, jockey * 0.72)
        open[j] = Math.max(open[j], jockey * 0.65)
      }
      if (shield > 0.01) {
        const bar = clamp(side * shieldSide) * shield
        const off = clamp(-side * shieldSide) * shield
        stage.arm(side, 0.94, -0.05, -0.22, 0.56, -0.04, 0.58, bar * 0.92)
        stage.arm(side, 0.38, -0.72, 0.42, 0.18, -0.18, 0.88, off * 0.55)
        open[j] = Math.max(open[j], bar * 0.85)
      }
      if (trap > 0.01) {
        // The arm across from the receiving leg goes wide and high, the near one stays low and bent.
        if (side !== receiveSide) stage.arm(side, 0.8, mix(-0.36, -0.06, chestTrap), mix(0.02, -0.24, chestTrap), 0.5, mix(0.02, 0.05, chestTrap), 0.62, trap * 0.8)
        else {
          // Spread the arm before a wide trap rather than swatting
          // the ball away as it passes the outside of the elbow.
          const wide = claimed === 'thigh' && live.watch
            ? smooth((side * aux.subVectors(live.watch, live.at).dot(left) - .27 * scale) / (.25 * scale)) *
              (1 - smooth((aux.lengthSq() - 1.6) / 2.4)) * (1 - cushion)
            : 0
          stage.arm(side, mix(mix(.34, .76, chestTrap), .84, wide), mix(mix(-.88, -.44, chestTrap), -.15, wide),
            -.24, mix(.1, .44, chestTrap), mix(mix(.06, -.08, chestTrap), .28, wide), .86, trap * mix(.85, .74, chestTrap))
        }
        open[j] = Math.max(open[j], trap * (side !== receiveSide ? 0.65 : 0.25))
      }
    }
    if (booted > 0.01) {
      // Nobody walks a rope to take a pass: the arm on the ball's side stays low and bent, the other balances him.
      if (side === receiveSide) stage.arm(side, 0.3, -0.92, -0.2, 0.12, 0.05, 0.86, booted * 0.9)
      else stage.arm(side, 0.74, -0.55, 0, 0.42, -0.05, 0.7, booted * 0.75)
    }
    if (chase > 0.001) {
      body.turn(clavicle, dir, 0.1 * side * meet)
      if (meet > 0.001) {
        const far = side === -(s.trapSide || kickSign)
        stage.arm(side, far ? 0.8 : 0.52, far ? -0.46 : -0.78, far ? 0.02 : -0.24, far ? 0.4 : 0.16, far ? 0 : -0.14, 0.88, (far ? 0.55 : 0.4) * meet)
      }
      else if (pursuit > 0.01) body.turn(upper, dir, side * 0.12 * pursuit)
    }
    if (coil > 0.001) {
      const balance = side === -kickSign
      stage.arm(side, 0.8, -0.62 + (balance ? 0.2 : 0), balance ? 0.68 : -0.59, 0.4, -0.05, 0.6, (balance ? 0.75 : 0.48) * coil)
    }
    if (drive > 0.001 && !gk) {
      const far = side === -kickSign
      const w = drive * effort * (struck ? 0.75 : 0.46)
      const out = smooth((k + 0.09) / 0.21)
      if (far) {
        stage.arm(side, 0.92 - 0.59 * out, (airborneStrike ? 0.24 : 0.1) - 0.78 * out, 0.33 - 0.56 * out,
          0.58 - 0.91 * out, -0.14 - 0.16 * out, 0.7 + 0.15 * out, w)
      } else {
        stage.arm(side, 0.53, -0.62 + 0.08 * out, -0.67 + 0.97 * out, 0.28 - 0.38 * out,
          -0.46 + 0.62 * out, 0.53 + 0.36 * out, w * 0.82)
      }
      open[j] = Math.max(open[j], (far ? 0.55 : 0.33) * w)
    }
    if (puntPrep > 0.001 && drive < 0.5) {
      // One long arm holds the ball out over the boot and lets it fall. The other goes out for balance.
      if (side === kickSign) stage.arm(side, 0.16, -0.36, 0.9, -0.08, 0.02, 0.98, puntPrep * 0.8 * (1 - drive))
      else stage.arm(side, 0.94, -0.12, 0.05, 0.72, 0.16, 0.5, puntPrep * 0.8 * (1 - drive))
      open[j] = Math.max(open[j], puntPrep * 0.8)
    }
    if (headed > 0.001) {
      const load = header.crouch * headed
      const high = header.tuck
      // Elbows come up and ahead as he bends back, and are pulled down and behind as he strikes.
      const lead2 = side === kickSign ? 0.08 : -0.04
      stage.arm(side, 0.6 + 0.1 * high + 0.16 * header.windBack, -0.5 - 0.2 * load + (0.34 + lead2) * header.windBack - 0.1 * header.snap,
        -0.4 * load + 0.42 * header.windBack - 0.42 * header.snap,
        0.16 + 0.12 * high, 0.05 - 0.4 * load + (0.42 + lead2) * header.windBack - 0.12 * header.snap, 0.82,
        headed * (0.4 + 0.42 * Math.max(high, header.windBack, header.snap)))
      fist[j] = Math.max(fist[j], 0.4 * headed)
      open[j] = Math.max(open[j], high * 0.25)
    }
    if (browed > 0.001) {
      // Elbows up and ahead of him as he bends back, then pulled down hard behind the ribs. One leads, one follows.
      const lead2 = side === -kickSign
      const pull = smooth((h! + (lead2 ? 0.12 : 0.07)) / 0.14)
      const w = 0.92 * smooth((h! + 0.5) / 0.16) * known * (1 - down) * (1 - smooth((h! - 0.2) / 0.22))
      stage.arm(side, mix(lead2 ? 0.55 : 0.86, 0.5, pull), mix(lead2 ? -0.08 : -0.42, -0.62, pull), mix(lead2 ? 0.7 : 0.08, -0.62, pull),
        mix(lead2 ? -0.22 : 0.12, 0.16, pull), mix(lead2 ? 0.66 : 0.42, -0.02, pull), mix(lead2 ? 0.5 : 0.8, 0.82, pull), w)
      fist[j] = Math.max(fist[j], 0.6 * w * (0.4 + 0.6 * pull))
    }
    // Arms out of the way of a shot: close at his sides and a little behind him, turned with his hips, so that they
    // never pass through him. For a pass along the ground they stay where they balance him.
    if (block > 0.001) {
      const away = block * smooth((s.seenVel.length() - 14) / 4)
      aux.copy(left).multiplyScalar(side * 0.23 * scale).addScaledVector(dir, -0.15 * scale).applyAxisAngle(up, (blockLeg ? 1 : -1) * 0.55 * turnedAway * block)
      goal.copy(body.pos(Pelvis)).add(aux).addScaledVector(up, 0.03 * scale)
      stage.hand(side, goal, 0.5, -0.3, -0.8, away)
      fist[j] = Math.max(fist[j], 0.35 * away)
    }
    // In the air the near arm comes up and holds the other man off.
    if (browed > 0.01 && s.duel > 0.02 && side === s.duelSide) stage.arm(side, 0.92, 0.02, 0.08, 0.5, 0.2, 0.62, 0.6 * s.duel * browed)
    if (celebrating > 0.001 && !gk) {
      stage.touch = live.touch
      cheerArms(stage, cheer, side, a.headRestInv)
    }
    if (sinking > 0.002) {
      stage.touch = s.grabbed ? s.grab : undefined
      performArms(stage, s.letting!, s.lettingTime, sinking, side, a.headRestInv)
    }
    stage.touch = live.touch
    stage.touch2 = live.touch2
    stage.air = hop
    if (perform) performArms(stage, perform, performAge, performing, side, a.headRestInv)
    if (fidget && fidgeting > 0.002) performArms(stage, fidget, fidgetTime, fidgeting, side, a.headRestInv)
    if (grief > 0.001) {
      if (despair === 0) onHips(stage, side, grief)
      else if (despair === 1 || despair === 4) onKnees(stage, side, grief)
      else if (despair === 3 || despair === 5) onHead(stage, side, grief, a.headRestInv)
    }
    if (spent > 0.01) {
      if (id % 3 === 0) onHips(stage, side, spent)
      else if (id % 3 === 1) onKnees(stage, side, spent)
    }
    if (frustrated > 0.001 && expression < 0.05) {
      const pulse = 0.5 + 0.5 * Math.sin(clock * 4.8 + id + side * 0.35)
      stage.arm(side, 0.72, -0.22 + 0.28 * pulse, 0.34, 0.36, 0.48 + 0.24 * pulse, 0.62, frustrated * 0.85)
      along.subVectors(body.pos(hand), body.pos(fore))
      stage.palm(side, along, up, frustrated * 0.8)
      open[j] = Math.max(open[j], frustrated * 0.82)
    }

    if (gkReady > 0.001) {
      // Gloves out in front, then both thrown at the catch.
      goal.copy(live.at)
        .addScaledVector(left, side * (0.305 + 0.025 * gkLow + side * sway * 0.02) * scale)
        .addScaledVector(dir, (0.3 + 0.02 * gkAlert + 0.07 * planted) * scale)
        .addScaledVector(up, (0.97 - 0.14 * gkLow + 0.16 * gkHigh + 0.022 * gkAlert + side * sway * 0.023) * scale +
          (0.012 + 0.01 * gkAlert) * Math.sin(clock * 5.2 + id) * (1 - gkReach))
      shoulder.copy(body.pos(upper))
      goal.sub(shoulder).clampLength(0, 0.49 * scale).add(shoulder)
      const leading = side === diveSign
      goal2.copy(chest).addScaledVector(left, diveSign * (0.72 - 0.27 * gkHigh + (leading ? 0.062 : 0.012)) * scale)
        .addScaledVector(dir, (leading ? 0.26 : 0.33) * scale)
      goal2.y = Math.max(0.14, mix(chest.y, Math.max(0.16, gk ? s.keeperHeight : 1), 0.96) + (leading ? -0.055 : 0.14) * scale)
      goal.lerp(goal2, 1 - (1 - gkReach) ** (leading ? 1.48 : 1.18))
      pole.copy(left).multiplyScalar(side * 0.54).addScaledVector(up, -0.82).addScaledVector(dir, -0.37)
      if (leading) aux.copy(bodyLeft).multiplyScalar(side * 0.42).addScaledVector(dir, -0.36)
      // The upper elbow stays above and behind his head, or the arm would cover his eyes.
      else aux.copy(bodyLeft).multiplyScalar(side * 0.95).addScaledVector(dir, -0.1).addScaledVector(bodyDown, -0.25)
      pole.lerp(aux, gkReach)
      const prop = leading ? brace * (1 - grip) : 0
      if (prop > 0.001) {
        aux2.copy(shoulder).addScaledVector(dir, 0.16)
        aux2.y = Math.max(0.045, shoulder.y - 0.46 * scale)
        goal.lerp(aux2, prop)
      }
      body.reach(upper, goal, pole, gkReady)
      along.subVectors(body.pos(hand), body.pos(fore)).normalize().lerp(dir, 0.38 * (1 - gkReach) + 0.36 * prop)
      facing.copy(bodyLeft).multiplyScalar(-side)
        .addScaledVector(dir, mix(0.45, leading ? 2.3 : 1.17, gkReach))
        .lerp(aux2.copy(up).negate(), prop)
      // Set for a shot, both palms look at the ball: fingers up for a high one, down with the little fingers
      // together for a low one. In the dive they turn to wherever it is.
      const facingBall = Math.max(gkAlert, gkReach) * (1 - prop)
      if (facingBall > 0.002) {
        const reach2 = smooth(gkReach * 2)
        aux2.copy(dir).multiplyScalar(0.45).addScaledVector(up, 0.75 - 1.4 * gkLow + 0.2 * gkHigh).addScaledVector(left, side * 0.12).normalize()
        along.normalize().lerp(aux2, facingBall * (1 - reach2) * 0.85)
        aux3.copy(dir).multiplyScalar(0.9).addScaledVector(left, -side * 0.4).addScaledVector(up, 0.45 * gkLow - 0.1).normalize()
        if (live.watch && reach2 > 0.002) {
          aux2.subVectors(live.watch, body.pos(hand))
          const far = aux2.length()
          // Behind him it is gone. He does not wring his wrists after it.
          if (far > 0.05) aux3.lerp(aux2.divideScalar(far), reach2 * (1 - smooth((far - 2.2) / 1.6)) * smooth((aux2.dot(dir) - 0.1) / 0.3))
        }
        facing.normalize().lerp(aux3, facingBall * 0.85)
      }
      stage.palm(side, along, facing, gkReady)
      // Hands at ease until the ball comes near, then spread.
      open[j] = gkReady * mix(0.35, 1, Math.max(smooth(gkAlert * 1.6), gkReach, planted))
      fist[j] = 0
    }
    if (meeting * (1 - grip) > 0.01) {
      // Both palms behind the ball, thumbs together for a high one, little fingers together for a low one.
      const w = meeting * (1 - grip)
      const tall = smooth((s.saveAt.y / scale - 0.8) / 0.35)
      goal.copy(live.at).add(s.saveAt)
      shoulder.copy(body.pos(upper))
      if (goal.distanceTo(shoulder) < (1.05 + .24 * scoop + (above >= -.33 && above < .1 ? .35 : 0)) * scale) {
        goal.addScaledVector(left, side * 0.088).addScaledVector(dir, -0.1).addScaledVector(up, mix(0.03, -0.055, tall))
        goal.y = Math.max(0.1, goal.y)
        pole.copy(left).multiplyScalar(side * 0.6).addScaledVector(up, -0.75).addScaledVector(dir, -0.3)
        body.reach(upper, goal, pole, w)
        along.copy(dir).multiplyScalar(0.35).addScaledVector(up, mix(-0.85, 0.85, tall)).addScaledVector(left, side * mix(-0.1, -0.2, tall))
        facing.copy(dir).addScaledVector(left, -side * 0.35)
        stage.palm(side, along, facing, w)
        open[j] = Math.max(open[j], w)
        fist[j] = 0
      }
    }
    if (dived > 0.001) {
      // A wide cross can reach the hands as the body starts to land.
      const w = Math.max(stretching, toGloves * s.saveNear * smooth((Math.abs(s.saveAt.dot(left)) - .75) / .1))
      if (w > 0.002) {
        // The gloves lie side by side behind the ball: the lower arm below it, the upper one on top.
        across2.crossVectors(dir, reaching2).multiplyScalar(diveSign).normalize()
        goal.copy(atBall).addScaledVector(reaching2, -0.06 * scale).addScaledVector(dir, -0.05).addScaledVector(across2, side === diveSign ? -0.085 : 0.085)
        goal.y = Math.max(0.1, goal.y)
        // The lower shoulder is nearer the ball. That arm stays long as well and the glove goes on a little under the ball,
        // or the two arms would make a ring round it. Down by the grass there is no room for that.
        shoulder.copy(body.pos(upper))
        aux2.subVectors(goal, shoulder)
        // A dipping shot can reach the sternum before the keeper extends.
        // Fold each elbow to leave the palms in front of the shirt.
        const fold = s.saveNear * smooth((.48 - atBall.distanceTo(body.pos(Spine2)) / scale) / .24)
        if (fold > .001) {
          goal.lerp(aux2.subVectors(shoulder, atBall).setLength(.19 * scale).add(atBall), fold)
          aux2.subVectors(goal, shoulder)
        }
        const near2 = aux2.length(), more = cap(0.976 * (body.upper + body.fore) * scale - near2, 0, 0.13 * scale) * (1 - fold)
        if (more > 0 && near2 > .0001) goal.addScaledVector(aux2, (more / near2) * smooth((atBall.y / scale - 0.3) / 0.2))
          .addScaledVector(across2, (side === diveSign ? -0.25 : 0.25) * more)
        // Elbows bend back and out, never in front of his face. In a flat dive the upper one goes behind his head.
        pole.copy(across2).multiplyScalar(side === diveSign ? -0.8 : mix(0.3, 0.8, smooth((s.diveHeight - 0.9) / 0.6))).addScaledVector(dir, -0.8)
        body.shift(j as 0 | 1, goal, pole, w)
        // Palms behind the ball, fingers on along the arm.
        along.subVectors(body.pos(hand), body.pos(fore)).normalize().addScaledVector(dir, 0.15)
        facing.copy(dir).addScaledVector(bodyLeft, -side * 0.25)
        if (live.watch) {
          aux2.subVectors(live.watch, body.pos(hand))
          const far = aux2.length()
          if (far > 0.05) facing.lerp(aux2.divideScalar(far), (1 - smooth((far - 1.5) / 1.5)) * smooth((aux2.dot(dir) - 0.1) / 0.3) * 0.7)
        }
        stage.palm(side, along, facing, w * 0.75)
      }
      open[j] = Math.max(open[j], dived)
      fist[j] = 0
    }
    const holds2 = s.punt && side !== kickSign ? 1 - smooth((k + 0.54) / 0.12) : 1
    if (gk && grip * holds2 > 0.001 && !anthem) {
      // Wrap the gloves round the lower sides of the ball, on the rolled shoulders of a dive.
      if (live.ballTarget) aux.copy(live.ballTarget)
      else aux.copy(chest).addScaledVector(dir, 0.31 * scale)
      // Aim just under the equator. The palm hull will push the wrist
      // out to the correct radius for the thickness of each glove.
      goal.copy(aux).addScaledVector(bodyLeft, side * 0.145).addScaledVector(dir, -0.058).addScaledVector(bodyDown, 0.039)
      pole.copy(bodyLeft).multiplyScalar(side * 0.78).addScaledVector(bodyDown, 0.94).addScaledVector(dir, -0.45)
      body.reach(upper, goal, pole, grip * holds2)
      const lower = smooth((chest.y - aux.y - 0.22) / 0.32)
      along.copy(dir).addScaledVector(bodyDown, -0.4)
        .lerp(aux2.subVectors(body.pos(hand), body.pos(fore)).normalize(), 0.68 * lower)
      facing.copy(bodyLeft).multiplyScalar(-side).addScaledVector(bodyDown, -0.25)
      stage.palm(side, along, facing, grip * holds2)
      stage.grip[j] = grip * holds2
    }
    if (gk && side === -1 && live.kickStyle === 2 && send > 0.05 && send < 0.7) {
      // The long throw ends across the other hip.
      stage.arm(side, 0.12, -0.42, 0.82, -0.62, -0.5, 0.62, 0.8 * smooth((send - 0.07) / 0.15) * (1 - smooth((send - 0.32) / 0.3)))
    }
    if (gk && relief > 0.01 && side === -fallSide) {
      // A big save: one hard shake of the fist at his defenders.
      const beat = 0.5 + 0.5 * Math.sin(clock * 8.6)
      stage.arm(side, 0.42, -0.42 + 0.2 * beat, 0.42, 0.02, 0.86, 0.5 - 0.22 * beat, relief * (1 - grip))
      fist[j] = Math.max(fist[j], relief * (1 - grip))
      open[j] *= 1 - relief * (1 - grip)
    }
    if (letGo > 0.001) {
      // The throwing hand is round the ball until it goes, and the fingers follow it.
      const round = side === -1 ? letGo * (1 - smooth((send + 0.015) / 0.05)) : 0
      stage.grip[j] = Math.max(stage.grip[j], round)
      open[j] = Math.max(open[j], side === -1 ? letGo - round : 0.6 * letGo * (1 - grip))
    }
    if (tossing > 0.001) {
      const arc = Math.sin(Math.PI * tossArc)
      shoulder.copy(body.pos(upper))
      if (side === -1) {
        body.turn(clavicle, dir, side * tossing * (0.06 + 0.14 * arc))
        goal.copy(shoulder).addScaledVector(dir, mix(-0.32, 0.52, tossArc) * scale)
          .addScaledVector(up, (mix(0.05, 0.08, tossArc) + 0.34 * arc) * scale)
          .addScaledVector(left, side * (mix(0.32, -0.02, tossArc) + 0.12 * arc) * scale)
        pole.copy(left).multiplyScalar(side * (0.72 - 0.34 * tossArc)).addScaledVector(up, -0.35 + 0.42 * arc)
          .addScaledVector(dir, -0.45 + 0.35 * tossArc)
        if (live.kickStyle !== 2) {
          // Bowled out: the arm swings through low, past the knee, and lets go at the grass.
          const swing = mix(-1.25, 0.75, tossArc)
          goal.copy(shoulder).addScaledVector(dir, 0.52 * Math.sin(swing) * scale)
            .addScaledVector(up, -0.52 * Math.cos(swing) * scale).addScaledVector(left, side * 0.1 * scale)
          pole.copy(left).multiplyScalar(side * 0.6).addScaledVector(dir, -0.8)
        }
        if (live.watch && send < 0.05) {
          // Where the match lets go of the ball is where the hand is at that moment.
          aux.copy(live.watch).addScaledVector(dir, -0.14).addScaledVector(up, 0.02)
          if (aux.distanceTo(shoulder) < 0.75 * scale) goal.lerp(aux, smooth((send + 0.08) / 0.07) * (1 - smooth(send / 0.05)))
        }
        body.reach(upper, goal, pole, tossing)
        along.copy(dir).multiplyScalar(mix(-0.35, 0.92, tossArc)).addScaledVector(up, mix(0.68, 0.14, tossArc) + 0.2 * arc)
          .addScaledVector(left, side * 0.36 * (1 - tossArc))
        facing.copy(left).multiplyScalar(-side * 0.55).addScaledVector(dir, 0.65 + 0.25 * tossArc)
          .addScaledVector(up, 0.42 - 0.26 * tossArc)
        stage.palm(side, along, facing, tossing)
      } else {
        goal.copy(shoulder).addScaledVector(dir, mix(0.42, 0.16, tossArc) * scale)
          .addScaledVector(up, mix(-0.04, -0.26, tossArc) * scale)
          .addScaledVector(left, side * mix(0.18, 0.34, tossArc) * scale)
        stage.hand(side, goal, 0.58, -0.78, -0.24, tossing * 0.78)
        along.copy(dir).addScaledVector(up, -0.1)
        facing.copy(left).multiplyScalar(-side).addScaledVector(up, 0.22)
        stage.palm(side, along, facing, tossing * 0.78)
      }
    }
    if (finish && filming > 0) {
      const swing = -side * finish.drive
      stage.arm(side, 0.22 + finish.lift * 0.97, -1 + finish.lift + 0.19 * side * finish.lift, swing - 0.21,
        0.04 + finish.lift * 0.88, finish.curl * 0.82 + 0.29 * swing - 0.24 - finish.lift * 0.57, 0.87 + swing * 0.94, filming)
    }
    const thrown = throwing < 0.13 ? throwWeight : 1 - smooth((throwing - 0.24) / 0.2)
    if (thrown > 0.001) {
      // Palms peel away after release. Both hands come down in front of him to the waist, and only from there does he run on.
      const peel = smooth(throwing / 0.17)
      throwLoad(throwCenter(aux, live.at, dir, scale, throwing), dir, scale, throwing)
      goal.copy(aux).addScaledVector(left, side * (0.136 + 0.18 * peel))
        .addScaledVector(up, -0.112 + 0.03 * release - 0.29 * peel).addScaledVector(dir, -0.07 * release)
      const lowered = smooth((throwing - 0.05) / 0.2)
      if (lowered > 0) goal.lerp(aux2.copy(body.pos(Pelvis)).addScaledVector(left, side * 0.27 * scale).addScaledVector(dir, 0.3 * scale).addScaledVector(up, 0.2 * scale), lowered)
      stage.hand(side, goal, 1, 0.42 - 0.76 * release - 0.6 * lowered, -0.5 * lowered, thrown)
      along.copy(up).addScaledVector(dir, 0.12 + release + 1.4 * peel + 2 * lowered)
      stage.palm(side, along, facing.copy(left).multiplyScalar(-side), thrown * (1 - 0.7 * lowered))
      stage.grip[j] = thrown * (1 - peel)
      open[j] = thrown * peel * (1 - lowered)
    }
    if (expression > 0.001) reactArms(stage, acting!, elapsed, expression, side, signal, a.headRestInv)
    if (stumble > 0.001) {
      stage.arm(side, 0.86, 0.02, 0.46, 0.31, 0.18, 0.88, stumble)
      open[j] = stumble
    }
    const touching = smooth((fall - 0.106) / 0.104) * (1 - smooth((fall - (side === fallSide ? 0.49 : 0.46)) / 0.14))
    const palmDown = smooth(touching / 0.52)
    if (touching > 0.001) {
      // Palms land ahead of the shoulders, and the elbows fold outwards to take the weight.
      goal.copy(live.at).addScaledVector(left, (side * 0.285 + fallSide * 0.035) * scale)
        .addScaledVector(dir, (side === fallSide ? 0.6 : 0.58) * scale)
      goal.y = (0.034 + 0.14 * (1 - touching)) * scale
      shoulder.copy(body.pos(upper))
      const long = scale * (body.upper + body.fore - 0.009)
      // Beyond reach the hand lifts off rather than being dragged under the chest.
      const gap = (shoulder.x - goal.x) ** 2 + (shoulder.z - goal.z) ** 2
      goal.y = Math.max(goal.y, shoulder.y - Math.sqrt(Math.max(0, long * long - gap)))
      stage.hand(side, goal, 0.56, 0, -1, touching)
      body.roll(fore, 1, 0, 0, -side * 0.48 * touching)
      body.setWorld(hand, qAux.setFromEuler(euler.set(Math.PI, heading - Math.PI / 2 - side * 0.07, 0, 'YXZ')), palmDown)
      open[j] = touching
      flat[j] = palmDown
    } else if (rising > 0.001 && side !== fallSide) {
      const prop = smooth((fall - 0.63) / 0.09) * rising
      goal.copy(body.pos(leg[j])).lerp(body.pos(leg[j] + 1), 0.73).addScaledVector(up, 0.096 * scale)
      stage.hand(side, goal, 1, 0, -0.6, prop)
      body.aim(hand, aux2.copy(dir).addScaledVector(up, -0.56), prop)
    } else if (upW > 0.001 && side !== under) {
      // The free arm comes round in front of him and pulls him up.
      const on = upW * (1 - smooth((upAt - 0.3) / 0.25))
      if (bracing > 0.001) stage.arm(side, 0.78, 0.3, 0.1, 0.42, 0.62, 0.55, 0.6 * hipped)
      stage.arm(side, 0.62, -0.5, 0.55, 0.16, 0.02, 0.92, on)
      open[j] = Math.max(open[j], 0.6 * on)
    } else if (upW > 0.001) {
      // The hand beside his hip carries him until both boots do.
      if (!s.risenOn[2] || jumped) {
        s.risen[2].copy(live.at).addScaledVector(left, side * 0.38 * scale).addScaledVector(dir, getting.hand * scale)
        s.risenOn[2] = upAt >= handDown
      }
      goal.copy(s.risen[2])
      goal.y = (0.063 + 0.03 * Math.sin(Math.PI * clamp(upAt / handDown)) + 0.3 * smooth((upAt - 0.255) / 0.12)) * scale
      const on = smooth(upAt / 0.08) * (1 - smooth((upAt - 0.265) / 0.11))
      goal2.copy(body.pos(hand)).setY(goal.y)
      if (bracing > 0.001 && upAt < 0.1) goal.lerp(goal2, 1 - on)
      stage.hand(side, goal, 1, 0.36, -0.64, upAt < 0.1 ? 1 : on)
      body.setWorld(hand, qAux.setFromEuler(euler.set(Math.PI, heading - Math.PI / 2 + side * 1.25, 0, 'YXZ')), upAt < 0.1 ? 1 : on)
      open[j] = Math.max(open[j], on)
      flat[j] = on
    } else if (bracing > 0.001) {
      // In the capture he leans on the side of the tucked leg.
      if (side !== (act.has('tackle_slide') ? -fallSide : fallSide)) {
        // The free arm flies up as he goes down.
        stage.arm(side, 0.78, 0.3, 0.1, 0.42, 0.62, 0.55, 0.6 * hipped)
        stage.arm(side, 0.91, 0.05 + 0.32 * strike, 0.24, 0.61, 0.46, 0.59, slide)
        open[j] = slide
      } else {
        goal.copy(live.at).addScaledVector(left, side * 0.38 * scale).addScaledVector(dir, -0.34 * scale)
        // Captured or not, the hand under him takes his weight on the turf.
        goal.y = (0.034 + 0.02 * act.body + 0.12 * bracing * rise + 0.5 * (1 - bracing)) * scale
        if (act.body > 0.01) goal.lerp(aux2.copy(body.pos(hand)).lerp(body.pos(upper), 0.2).setY(goal.y), act.body)
        stage.hand(side, goal, 1, 0.36, -0.64, bracing)
        body.setWorld(hand, qAux.setFromEuler(euler.set(Math.PI, heading - Math.PI / 2 + side * 1.25, 0, 'YXZ')), bracing)
        open[j] = bracing
        flat[j] = bracing
      }
    }
    if (side === -1 && anthem > 0.001) {
      goal.copy(chest).addScaledVector(left, 0.025 * scale).addScaledVector(dir, 0.204 * scale).addScaledVector(up, 0.055 * scale)
      stage.hand(side, goal, 0.55, -0.8, 0.55, anthem)
      along.copy(left).addScaledVector(up, 0.35).addScaledVector(dir, -0.07)
      stage.palm(side, along, facing.copy(dir).negate(), anthem)
    }
    if (side === -1 && signal > 0.001) {
      stage.arm(side, 0.25, 1, 0.18, -0.045, 1, 0.08, signal)
      open[j] = signal
      // Turn the wrist so the face of the card stays toward the cautioned player.
      body.turn(fore, up, -0.54 * signal)
      body.aim(hand, up, signal)
      fist[j] = 0.48 * signal
    }
  }
  // Wrists stay inside what a wrist can do, except for a palm that lies on the grass.
  for (let j = 0; j < 2; j++) if (flat[j] < 0.2) body.wrist(j)
  const pinned = touchingTurf(fall, slideTime)
  // On slide entry the arms still carry the last stride. Let the supporting
  // elbow open progressively as the palm reaches the grass.
  const braceRate = sliding ? mix(24, 36, smooth(slideAge / .15)) : 36
  inertia.apply(body, 6, 14, dt, throwWeight > 0.6 || filming > 0.5 ? 60 : pinned ? braceRate : dived > 0.5 ? 30 : 17, pinned ? 0.02 : 0.07)
  // Whatever was asked of them, hands meet the turf and stop there.
  if (!pinned || act.body > 0.001 || (slideTime > 0 && act.has('tackle_slide'))) for (let j = 0; j < 2; j++) {
    const upper = arm[j] + 1
    const hand = arm[j] + 3
    const wrist = body.pos(hand)
    if (wrist.y > 0.3 * scale) continue
    // A palm laid flat may come closer to the ground than a hand that hangs or props him up. A coded
    // slide and a fall lay it there themselves.
    const laid = slideTime > 0 ? 0 : flat[j]

    along.copy(body.palm[j]).applyQuaternion(body.rot(hand))
    const span = 0.2 * scale
    const lift = Math.max(wrist.y, mix(0.062 + 0.005 * act.body, 0.034, laid) * scale)
    const least = laid > 0.995 ? -2 : (mix(0.05 + 0.01 * act.body, 0.03, laid) * scale - lift) / span
    // Straight fingers on the way down, so that no curled tip goes into the grass.
    flat[j] = Math.max(flat[j], smooth((0.13 * scale - wrist.y) / (0.06 * scale)))
    if (along.y < least) {
      // Fingers bend up along the ground before the wrist has to rise.
      const flatness = Math.sqrt(Math.max(0, 1 - least * least)) / Math.max(1e-4, Math.hypot(along.x, along.z))
      along.set(along.x * flatness, least, along.z * flatness)
      aux.copy(along)
    } else aux.setScalar(0)
    if (lift > wrist.y + 1e-4) {
      goal.copy(wrist).y = lift
      if (act.body > 0) body.hinge(upper, pole)
      else pole.copy(body.pos(upper + 1)).sub(shoulder.copy(body.pos(upper)).add(goal).multiplyScalar(0.5))
      body.shift(j as 0 | 1, goal, pole)
    }
    if (aux.y || aux.x) body.aim(hand, aux)
  }
  inertia.done()

  if (!light || small) {
    hands.fist = stage.fist
    hands.spread = stage.spread
    hands.grip = stage.grip
    hands.point = stage.point
    hands.flat = flat
    hands.dive = Math.max(gkReach, dived)
    hands.speed = speed
    hands.clock = clock
    hands.id = id
    hands.dt = light ? dt * 10 : dt
    hands.keeper = Boolean(gk)
    shapeHands(a.fingers, hands)
  }

  // Once the ball rebounds sideways it can pass the upper arm on
  // the way down to the boot. Use the current ball instead of the
  // original point on the chest, preserving the bend at the elbow.
  const afterChest = claimed === 'chest' && star && !down && !tackling && !gk && taking > 0 && taking < .36 && live.watch &&
    live.watch.y > .7 && live.watch.distanceToSquared(live.at) < 3.6 ? 1 - smooth((taking - .29) / .07) : 0
  // A marker can be alongside the carrier until the instant the pass
  // leaves. Keep his trailing sleeve out of the way on the turn.
  const passingArm = !star && !gk && !jumped && !drive && !tackling && !sliding && !down &&
    live.watch && live.watch.y > .64 && live.watch.y < 1.4 && ballAway < .65 &&
    ((live.rival && stopping < -.4 && !live.claim) || (claimed === 'chest' && taking < 0))
  if ((aerialMeet || afterChest || passingArm) && rig.receiving && live.watch && !throwWeight) {
    // The arms have to clear the arriving ball, even when the knee
    // is aiming at a point well below its current flight.
    const onThigh = claimed === 'thigh'
    if (onThigh || afterChest || passingArm) aux2.copy(live.watch)
    else aux2.copy(live.at).add(s.claimAt)
    for (let j = 0; j < 2; j++) {
      clearSleeve(body, rig.receiving, j, aux2, passingArm ? 1 : Math.max(aerialMeet, afterChest), onThigh, afterChest > 0 || !!passingArm)
      if (afterNod && claimed === 'chest' && !jumped && dt > 0 && dt < .06) {
        // Carry the elbow pull of the header through the first beat of
        // the chest control instead of switching poses in one frame.
        for (let joint = arm[j] + 1; joint <= arm[j] + 2; joint++)
          hold(body, joint, qAux.fromArray(a.last, 3 + 4 * joint).normalize(), 26 * dt)
      }
      if (rig.palms && aerialMeet > .5) {
        aux.subVectors(body.pos(arm[j] + 3), aux2)
        seatHand(rig.palms, a.fingers, body, j, aux2, aux, a.glove[j], dt, aerialMeet, true, true, true)
      }
      // The closest point on the sleeve can swap sides during a turn.
      // Blend that change over the next frames instead of snapping.
      if ((afterChest || passingArm) && !jumped && dt > 0 && dt < .06) {
        const joint = arm[j] + 1
        hold(body, joint, qAux.fromArray(a.last, 3 + 4 * joint).normalize(), 35 * dt)
      }
    }
  }
  if (rig.palms && live.watch && (gk || throwWeight > 0.01)) {
    for (let j = 0; j < 2; j++) {
      const side = j ? -1 : 1
      const throwingOut = j === 1 && send > -windup && send < 0.01
      const reach = Math.max(stretching, meeting * (1 - grip))
      if (gk && !jumped && dt > 0 && (diveMag > 0.04 || (send > 0.001 && send < 0.24)) && flat[j] < 0.2) {
        if (send > 0.001 && send < 0.24) hold(body, arm[j] + 2, a.forearm[j], 24 * dt)
        hold(body, arm[j] + 3, a.wrist[j], 25 * dt)
      }
      const align = smooth((send + 0.18) / 0.14)
      const take = Math.max(toGloves, throwWeight, live.holding && send > 0.12 ? 1 : grip,
        smooth(reach / 0.45), throwingOut ? letGo * align : 0)
      if (throwWeight > 0.01) {
        throwLoad(throwCenter(aux2, live.at, dir, scale, throwing), dir, scale, throwing)
        aux.copy(left).multiplyScalar(side).addScaledVector(dir, -0.21)
      } else {
        aux2.copy(live.ballTarget ?? live.watch)
        if (throwingOut) {
          throwGrip(body, aux2, dir, live.kickStyle === 2, align * letGo)
          if (dt > 0 && !jumped) hold(body, arm[j] + 3, a.wrist[j], 25 * dt)
          aux.set(0, -1, 0).applyQuaternion(body.rot(arm[j] + 3))
        } else if (reach > 0.05 && dived > 0.2) {
          aux.copy(dir).negate().addScaledVector(across2, side === diveSign ? -0.38 : 0.38)
        } else {
          aux.copy(bodyLeft).multiplyScalar(side).addScaledVector(dir, -0.31 - 0.65 * reach)
        }
      }
      if (toGloves > 0.001) {
        // Prepare both hands at the predicted intersection. A full
        // extension has no room to reach further. The normal therefore
        // has a component back towards the shoulder as well.
        aux2.copy(live.at).add(s.saveAt)
        aux.normalize().lerp(aux3.subVectors(body.pos(arm[j] + 1), aux2).normalize(), .48)
      }
      seatHand(rig.palms, a.fingers, body, j, aux2, aux, a.glove[j], dt, take, toGloves > 0.01)
      // At the bottom of a dive the elbow hinge changes from reaching
      // to supporting body weight. Carry that change through the upper
      // arm as well as the wrist, including when he comes up holding it.
      if (gk && a.trackedHands && dt > 0 && dt < 0.06) {
        hold(body, arm[j] + 1, a.upperArm[j], 35 * dt)
        hold(body, arm[j] + 2, a.forearm[j], 38 * dt)
        hold(body, arm[j] + 3, a.wrist[j], 36 * dt)
      }
      if (toGloves > .01) {
        aux.copy(dir).negate().addScaledVector(bodyLeft, side * .27)
        seatHand(rig.palms, a.fingers, body, j, aux2, aux, a.glove[j], dt, toGloves, true, true)
        if (toGloves > .75) {
          aux.copy(dir).negate().addScaledVector(bodyLeft, side * .45)
          seatHand(rig.palms, a.fingers, body, j, aux2, aux, a.glove[j], dt, toGloves, true, true)
          if (s.saveAt.y < .72 * scale) {
            // In a low scoop the pinkies come together under the ball.
            aux.copy(bodyLeft).multiplyScalar(side).addScaledVector(dir, -.36)
            seatHand(rig.palms, a.fingers, body, j, aux2, aux, a.glove[j], dt, toGloves, true, true)
          }
          if (live.saveContact || (live.holding && s.diveSize <= .14 && s.catchHeight < .41)) {
            aux.copy(bodyLeft).multiplyScalar(side).addScaledVector(dir, -.32)
            seatHand(rig.palms, a.fingers, body, j, aux2, aux, a.glove[j], dt, 1, true, true, true)
          }
        }
      }
      // A release can divide the last throw frame. If the wrist limiter
      // left the palm short, finish the throw from the shoulder.
      if (gk && throwingOut && live.kickStyle === 2 && send === 0 && body.pos(arm[j] + 3).distanceToSquared(aux2) > .23 ** 2) {
        for (let k = 0; k < 2; k++) {
          aux.copy(dir).negate()
          seatHand(rig.palms, a.fingers, body, j, aux2, aux, a.glove[j], dt, 1, true, true)
        }
      }
      a.upperArm[j].copy(body.q[arm[j] + 1])
      a.wrist[j].copy(body.q[arm[j] + 3])
      a.forearm[j].copy(body.q[arm[j] + 2])
    }
    a.trackedHands = true
  } else if (rig.palms) {
    a.trackedHands = false
    a.glove[0].setScalar(0)
    a.glove[1].setScalar(0)
  }

  if (quiet && !jumped) {
    for (let i = 0, o = 3; i < 22; i++, o += 4) {
      const q = body.q[i]
      const { last } = a
      const same = last[o] * q.x + last[o + 1] * q.y + last[o + 2] * q.z + last[o + 3] * q.w < 0 ? -1 : 1
      const x = q.x * same, y = q.y * same, z = q.z * same, w = q.w * same
      q.set((x + last[o]) / 2, (y + last[o + 1]) / 2, (z + last[o + 2]) / 2, (w + last[o + 3]) / 2).normalize()
      last[o] = x
      last[o + 1] = y
      last[o + 2] = z
      last[o + 3] = w
    }
    const { last } = a
    const { x, y, z } = hips
    hips.set((x + last[0]) / 2, (y + last[1]) / 2, (z + last[2]) / 2)
    last[0] = x
    last[1] = y
    last[2] = z
    // Interpolation at the hips and knee describes an arc. Even when both
    // endpoints are grounded that arc can put the studs under the pitch.
    body.moved()
    for (let j = 0; j < 2; j++) {
      if (body.pos(leg[j] + 2).y < 0.3 * scale) clear(body, j, feet[j], scale, left, steps[j].curl)
    }
    a.held = true
  } else {
    store(a)
    a.held = false
  }
  bootShadows(body, feet)
  body.write()
}

// Read boots after ball clearance, first touch, inertia and any low-detail
// interpolation. A support foot turning under the hips and a toe peeling off
// the ground both need their own shadow, independent of the runner's heading.
function bootShadows(body: Body, feet: LiveFoot[]) {
  for (let j = 0; j < 2; j++) {
    const foot = feet[j], index = leg[j] + 2
    const ankle = body.pos(index), toe = body.pos(index + 1)
    const { occlusion } = foot
    const dx = toe.x - ankle.x, dz = toe.z - ankle.z
    const along = .065 * body.scale / Math.max(.01, Math.sqrt(dx * dx + dz * dz))
    const heading = Math.atan2(dx, dz)
    occlusion.position.set(ankle.x + dx * along, .008, ankle.z + dz * along)
    occlusion.rotation.z = heading - Math.PI / 2
    let clearance = ankle.y
    if (ankle.y < .51 * body.scale) {
      const q = body.rot(index)
      const pivot = foot.toe.position
      // A bent toe moves relative to the ankle. Rotate only the support
      // vertices forward of that joint around its actual pivot.
      toeTurn.copy(body.q[index + 1]).multiply(toeQ.copy(body.rest[index + 1]).conjugate())
      if (Math.abs(toeTurn.w) > .99995) clearance -= sole(q, foot.support, body.scale)
      else {
        toeIn.set(0, 0, 1).applyQuaternion(toeQ.copy(foot.q).conjugate())
        let lowest = 0
        for (const p of foot.support) {
          toeAt.subVectors(p, pivot)
          if (toeAt.dot(toeIn) > 0) toeAt.applyQuaternion(toeTurn)
          lowest = Math.min(lowest, toeAt.add(pivot).applyQuaternion(q).y)
        }
        clearance += lowest * body.scale
      }
    }
    if (foot.print) {
      foot.print.clearance = clearance
      foot.print.heading = heading
    }
    occlusion.material.opacity = 1 - smooth((clearance - .012) / .19)
    occlusion.visible = occlusion.material.opacity > .01
  }
}

/**
 * Captured goalkeeping. The match says how long the gloves still have to the ball and how big the dive
 * will be, so he is seen to sink, step across, push off and stretch. Without that plan the clip is read
 * back from the size of the dive, which grows until the ball arrives. A recovery that runs from 0 to 1
 * then brings him down, lets him lie and gets him up through a knee, in real seconds. Returns how far
 * to move the hips sideways for the gloves to end up where the save was judged.
 */
function keep(
  act: Captured, s: LiveState, live: LivePose, gk: GoalkeepingPose, height: number, dt: number, scale: number, jumped: boolean, share: number, lefty: boolean,
) {
  const recovery = gk.recovery ?? -1
  const size = Math.min(1, Math.abs(Number.isFinite(gk.dive) ? gk.dive : 0))
  let due = recovery < 0 && !live.holding ? gk.due ?? 9 : 9
  const plan = Math.min(1, Math.abs(Number.isFinite(gk.full) ? gk.full! : 0))
  // A dropped frame can hide the final approach to a second save.
  // Use the larger committed dive once as its arrival time expires.
  if (!jumped && due >= 9 && recovery < 0 && !live.holding && s.due <= dt && !s.fell &&
      plan > s.diveSize && size > .4 * plan && gk.full! * gk.dive > 0) due = 0
  const planned = due < 9 && plan > 0.02
  if (planned) s.diveSide = gk.full! < 0 ? -1 : 1
  else if (size > 0.02) s.diveSide = gk.dive < 0 ? -1 : 1
  let ahead = -1
  if (live.watch) ahead = aux.subVectors(live.watch, live.at).dot(dir)
  // Stay stretched while the ball is still on its way, then come down.
  const falls = dt * (!live.holding && ahead > gloveAhead && ahead < 14 ? 0.12 : 1)
  const standing = !(s.diveSize > 0.02)
  let fading = false
  if (s.rising && recovery < 0 && !planned) {
    // On his feet again. Nothing of that dive is left.
    s.due = 9
    s.dove = s.fell = 0
    if (size < 0.02) s.diveSize = 0
  }
  s.rising = recovery >= 0
  if (planned) {
    s.diveSize = plan
    s.diveHeight = jumped ? height : s.keeperHeight
    s.due = due
    s.fell = due > 0.004 ? 0 : s.fell + falls
    // The crouch comes in as he reads it, and the whole body belongs to a dive of any size.
    s.dove = smooth((0.46 - due) / 0.16) * smooth((plan - 0.14) / 0.36)
  } else if (jumped) {
    // Taken up in the middle of it: how big it was follows from what is left of it.
    let whole = size
    if (recovery >= 0) for (let i = 0; i < 5; i++) whole = Math.min(1, size / Math.max(0.04, 1 - riseAt(whole, recovery)))
    s.diveSize = recovery >= 0 && riseAt(whole, recovery) > 0.95 ? 0 : whole
    s.diveHeight = height
  } else if (recovery < 0 && s.due < 9) {
    // The ball is there or gone by. He went for it, so he comes down; a dive he never began is called off.
    // A long frame can take a committed dive past its arrival window.
    // Keep the full extension on an actual save through that frame.
    if (live.saveContact && s.due >= .09 && s.due < .09 + dt && size > .4 * s.diveSize) {
      s.due = 0
      s.fell = 0
    } else if (s.due < 0.09 && size > 0.4 * s.diveSize) s.fell += falls
    else {
      s.dove *= Math.exp(-dt / 0.07)
      if (s.dove < 0.01) {
        s.due = 9
        s.dove = 0
        s.diveSize = size
      }
    }
  } else if (recovery < 0) {
    fading = size < s.diveSize - 1e-4
    if (fading) {
      s.fell += dt
      if (size < 0.02) s.diveSize = s.fell = 0
    } else {
      s.diveSize = size
      s.diveHeight = s.keeperHeight
      s.fell = size < 0.97 ? 0 : s.fell + falls
    }
  }
  // Two takes of every dive, dealt out by the match clock so that a replay shows the same one.
  if (s.diveSize > 0.02 && (standing || jumped))
    s.take = live.seed !== undefined && hash(live.seed * 1.3 + Math.floor((live.clock ?? 0) / 2.7) * 1.7, 93) > 0.5
  let shift = 0
  const by = s.due < 9
  // Anything more than a lean is a whole dive that ends on the ground, never one that hangs in between.
  const full = by ? s.dove : smooth((s.diveSize - 0.2) / 0.32)
  if (full > 0.002 && act.dives) {
    const left2 = s.diveSide > 0
    const whole = riseSeconds(s.diveSize)
    const down = downSeconds(s.diveSize)
    const t = recovery >= 0 ? recovery * whole : 0
    // A dive without a plan grows tenfold in about a quarter of a second; read back from that.
    const before = Math.log(Math.max(0.02, size)) * 0.115
    let seconds = recovery >= 0 ? s.fell + t : by ? (s.fell > 0 ? s.fell : -s.due) : s.diveSize < 0.97 ? before : s.fell
    if (seconds > 0) {
      // From lower than the man who was captured he is down sooner, and the fall is played that much faster.
      const long = 0.12 + 0.27 * smooth((s.diveHeight - 0.3) / 0.8) + 0.16 * smooth((s.diveHeight - 1.1) / 0.9)
      const real = Math.sqrt((2 * Math.max(0.03, s.diveTop / scale - 0.3) * scale) / 9.81) + 0.03
      if (real < long) seconds = seconds < real ? (seconds * long) / real : seconds + long - real
    }
    // A ball that comes a little early finds him a few hundredths behind. He catches up, he does not jump there.
    s.diveClock = jumped || seconds < s.diveClock || seconds > s.diveClock + 0.3 ? seconds : Math.min(seconds, s.diveClock + 2.2 * dt)
    seconds = s.diveClock
    const out = recovery >= 0 ? 1 - smooth((recovery - 0.86) / 0.14) : fading ? smooth(size / 0.3) : 1
    const w = full * out * share
    // While he is still stepping across, his own feet carry him. The push-off is the capture's.
    const steps = by && recovery < 0 && s.due > 0.1 ? 1 - smooth((s.speed - 0.8) / 1.2) * smooth((s.due - 0.12) / 0.1) : 1
    const reach = Math.abs(act.dive(seconds, (gloveHeight(s.diveHeight, s.diveSize) - Math.max(0, live.at.y)) / scale, w, !left2, s.take, w * steps))
    // Over on to the chest, the near knee under him, the far boot planted, and up.
    const up2 = recovery >= 0 ? smooth((t - down + 0.06) / 0.2) : fading ? 1 - smooth((size / s.diveSize - 0.12) / 0.4) : 0
    act.into('save_rise', recovery >= 0 ? -1.12 + 1.27 * clamp((t - down) / (whole - down)) : -1.1 * (size / Math.max(0.01, s.diveSize)), up2, !left2)
    const stretch = diveStretch(s.diveHeight) / scale
    const thrown = diveThrown(size)
    // A smaller dive takes the hands less far. The hips make up the difference as the gloves arrive.
    if (by) shift = s.diveSide * cap((stretch * diveThrown(s.diveSize)) / Math.max(0.3, full) - reach, -0.35, 0.42) * Math.min(1, thrown / Math.max(0.1, diveThrown(s.diveSize)))
    else shift = s.diveSide * (stretch - reach) * thrown
  }


  const calm = 1 - smooth((s.speed - 1.2) / 1.6)
  const legs = 1 - smooth((s.speed - 0.5) / 1)
  if (live.holding) {
    if (s.caught < 0) {
      s.caught = 0
      s.catchHeight = height
    } else s.caught += dt
  } else s.caught = -1
  // --- Catches: read the flight, meet it, then bring the ball in.
  let soon = 1
  if (!live.holding && live.watch && recovery < 0 && size < 0.12 && !(planned && plan > 0.2)) {
    const closing = -s.seenVel.dot(dir)
    const in2 = closing > 4 ? (ahead - gloveAhead) / closing : 1
    if (in2 > 0 && in2 < 0.32) {
      const aside = aux.dot(left) + s.seenVel.dot(left) * in2
      const y = live.watch.y + s.seenVel.y * in2 - 4.9 * in2 * in2
      if (Math.abs(aside) < 0.6 && y < 2.45) {
        soon = in2
        s.catchHeight = Math.max(0.11, y)
      }
    }
  }
  if (planned && plan <= .14 && size <= .14 && !live.velocity && due <= .17 &&
      live.watch && live.watch.y < .66 && ahead < 3.2) {
    soon = Math.max(0, due)
    s.catchHeight = Math.max(R, live.watch.y)
  }
  s.expect = jumped ? 0 : s.expect + ((soon < 0.32 ? 1 - smooth(soon / 0.32) : 0) - s.expect) * ease(dt, 0.04)
  const held = s.caught >= 0 && s.diveSize < 0.3 ? 1 - smooth((s.caught - 1.05) / 0.35) : 0
  // Let the scoop follow through while he brakes. Fading it out and
  // straight back in as his speed falls pulls his elbows off the ball.
  const stayLow = live.holding && s.diveSize <= .24 ? 1 - smooth((s.caught - .37) / .16) : 0
  const lowGather = (1 - smooth((s.catchHeight - .35) / .31)) * Math.max(stayLow, smooth((s.expect - .25) / .4))
  const w = Math.max(held, s.caught < 0 ? s.expect : 0) * Math.max(calm, lowGather) * share * (1 - full)
  if (w > 0.002) {
    const at = s.catchHeight / scale
    act.lay(at < 0.62 ? 'gather_low' : at > 1.78 ? 'catch_high' : 'catch_chest', s.caught >= 0 ? s.caught : -Math.min(soon, 0.32), w, false, w * legs)
  }
  if (recovery >= 0 && !live.holding && full < 0.3 && s.diveHeight > 0.85) {
    const v = (1 - smooth((recovery - 0.45) / 0.35)) * (1 - full) * share
    act.lay('parry', recovery * riseSeconds(s.diveSize), v, s.diveSide < 0, v * legs)
  }

  // --- Throws and the drop kick out of the hands.
  const send = live.distribute ?? 2
  const long = live.kickStyle === 2
  const wind = live.windup ?? (long ? throwWind : rollWind)
  // He draws the arm right back in his own time, then the whole of him comes round faster than it was captured.
  const arc = !long || wind < 0.4 || send > 0 ? send : send > -0.2 ? 1.25 * send : 0.85 * (send + 0.2) - 0.25
  if (send > -wind - 0.02 && send < 0.7)
    act.lay(long ? 'throw_over' : 'throw_under', arc, smooth((send + wind + 0.01) / Math.min(0.2, 0.46 * wind)) * (1 - smooth((send - 0.32) / 0.34)) * share)
  const k = live.kicking ?? 9
  // Two steps with the ball held out, the last one on to the standing leg. Then the strike takes over.
  if (s.punt && k < 0) act.lay('punt', k - 0.2, smooth((k + 0.57) / 0.16) * (1 - smooth((k + 0.36) / 0.12)) * share, lefty)
  return shift
}

/** A captured gesture: once through, then back and forth over the part after its high point. */
function gesture(act: Captured, name: string, age: number, w: number, id: number, head: number, legs: number) {
  if (!name || w <= 0.002) return
  const first = age * (0.92 + 0.16 * hash(id, 27)) - act.lead(name)
  const after = act.tail(name)
  const seconds = first < after ? first : after * (0.5 + 0.5 * Math.cos((first - after) * (1.4 / Math.max(0.6, after))))
  act.lay(name, seconds, w, id % 2 === 0, legs, head)
}

/** What losing does to a man, once the motion file has it. He stays in it and rocks a little. */
function mourn(act: Captured, s: LiveState, kind: number, w: number, clock: number, id: number) {
  const name = griefClips[kind]
  if (!name || w <= 0.002) return
  const rock = 0.25 * Math.sin(clock * 1.3 + id)
  const t = s.beaten
  act.lay(name, kind === 3 ? Math.min(t, 1.5) - 0.8 + rock * smooth(t - 1.2)
    : kind === 2 ? Math.min(t, 2.2) - 1.1 + rock * 0.6 * smooth(t - 2)
      : kind === 4 ? Math.min(t, 1.15) - 0.95 + rock * 0.5 * smooth(t - 1)
        : Math.min(t, 1.1) - 0.85 + rock * 0.6 * smooth(t - 1), w, false, undefined, 0.8)
}

/** Open or close both hands: -1 wide open, 1 a fist. */
function shape(stage: Stage, how: number, w: number) {
  const hands2 = how < 0 ? stage.spread : stage.fist
  hands2[0] = Math.max(hands2[0], Math.abs(how) * w)
  hands2[1] = Math.max(hands2[1], Math.abs(how) * w)
}

/** Let a joint turn no more than `most` from where it was last frame. True when it wanted to go further. */
function hold(body: Body, i: number, last: Q, most: number) {
  const q = body.q[i]
  const turn = last.angleTo(q)
  if (turn <= most) return false
  q.copy(qHead.copy(last).slerp(q, most / turn))
  body.touch(i)
  return true
}

/**
 * Lift a boot that is in the turf until its lowest stud, or the side of the ankle, rests on it. A leg
 * folded as far as it goes cannot lift it, so the boot then slides out from under the hip.
 */
function clear(body: Body, j: number, foot: LiveRig['feet'][number], scale: number, left: V, curl: number, diving = false) {
  const thigh = leg[j]
  const ankle = body.pos(thigh + 2)
  qAux.copy(body.rot(thigh + 2))
  // The studs do not know about the ankle itself, which is lowest when the boot lies on its side.
  const low = Math.max(curl > 0 ? onToes(qAux, foot, body.rest[thigh + 3], scale, curl) : sole(qAux, foot.support, scale), 0.064 * scale)
  if (ankle.y > low - 0.0005) return
  goal.copy(ankle).y = low
  const hip = body.pos(thigh)
  const out = Math.sqrt(Math.max(0, (0.335 * scale) ** 2 - (hip.y - low) ** 2))
  const x = goal.x - hip.x, z = goal.z - hip.z
  const far = Math.hypot(x, z)
  if (diving && far > 0.08) {
    // With a tucked knee the ankle can pass under the hip as a keeper
    // rolls over. Turning the whole thigh preserves its bend direction,
    // while solving the knee again here can flip it across the body.
    const length = hip.distanceTo(ankle)
    if (Math.abs(low - hip.y) < length) {
      const lift = Math.asin((low - hip.y) / length) - Math.asin((ankle.y - hip.y) / length)
      body.turn(thigh, aux.set(-z, 0, x).normalize(), lift)
      body.setWorld(thigh + 2, qAux)
      return
    }
  }
  if (far < out) {
    if (far > 0.02) goal.set(hip.x + (x * out) / far, low, hip.z + (z * out) / far)
    else goal.addScaledVector(left, j ? -out : out)
  }
  // The knee stays on the side it was.
  body.reach(thigh, goal, body.hinge(thigh, pole))
  body.setWorld(thigh + 2, qAux)
}

const touchingTurf = (fall: number, slideTime: number) => (fall > 0.1 && fall < 0.6) || slideTime > 0

function store({ last, body }: Actor) {
  last[0] = body.hips.x
  last[1] = body.hips.y
  last[2] = body.hips.z
  for (let i = 0, o = 3; i < 22; i++, o += 4) {
    const q = body.q[i]
    last[o] = q.x
    last[o + 1] = q.y
    last[o + 2] = q.z
    last[o + 3] = q.w
  }
}

/** Lay a captured performance over the current pose; `from` limits it to the joints above. */
function play(clip: MotionClip, seconds: number, w: number, from = 0) {
  const span = clip.count - 1
  let f = (Math.max(0, seconds) * clip.fps) % (2 * span)
  if (f > span) f = 2 * span - f
  blendPose(row, samplePose(side2, clip, f), w, from, from ? 14 : 22)
}

/** Downward tilt of a boot's toe. */
function bootPitch(q: Q) {
  return Math.asin(cap(-2 * (q.x * q.y + q.w * q.z), -1, 1))
}

const toeIn = new V(), toeAt = new V(), toeQ = new Q(), toeTurn = new Q()
/** How far toes give that carry a man with his heel up. */
function toesBent(q: Q, curl: number) {
  const peel = cap(bootPitch(q), 0, 1.2)
  return curl * Math.min(peel, 0.2 + 0.42 * peel)
}
/** Height of the ankle over a boot that stands on its bent toes. `curl` is how far they are let down flat, 0 to 1. */
function onToes(q: Q, foot: LiveRig['feet'][number], rest: Q, scale: number, curl: number) {
  const half = 0.5 * toesBent(q, curl)
  toeTurn.copy(rest).multiply(toeQ.set(0, 0, Math.sin(half), Math.cos(half))).multiply(toeQ.copy(rest).conjugate())
  toeQ.copy(foot.q).conjugate()
  toeIn.set(0, 0, 1).applyQuaternion(toeQ)
  let low = 0
  for (const p of foot.support) {
    toeAt.copy(p).sub(foot.toe.position)
    // Only what lies in front of the joint bends with it.
    if (toeAt.dot(toeIn) > 0) toeAt.applyQuaternion(toeTurn)
    low = Math.min(low, toeAt.add(foot.toe.position).applyQuaternion(q).y)
  }
  return -low * scale
}

const bootCache = new WeakMap<LiveRig, { rest: Q[]; studs: V[][] }>()
function boots(rig: LiveRig) {
  let b = bootCache.get(rig)
  if (!b) bootCache.set(rig, (b = { rest: rig.feet.map((f) => f.q), studs: rig.feet.map((f) => f.support) }))
  return b
}
const restBoots = (rig: LiveRig) => boots(rig).rest
const studs = (rig: LiveRig) => boots(rig).studs

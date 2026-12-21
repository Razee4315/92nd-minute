import * as T from 'three'
import { Vector3 as V, Quaternion as Q } from 'three'
import { clamp, smooth, velocity, slideDuration, throwCenter, type Player } from './play'
import { type finishPose } from './finish'
import {
  applyDribbleTouch, createHeaderKinematics, createKickKinematics, defaultStrideRate, dominantFoot,
  evaluateHeader, evaluateKick, evaluateStandingTackle, wrapAngle,
} from './motionHelpers'
import { blendPose, motionLibrary, rowSize, samplePose, type MotionClip } from './motionLibrary'
import { ease, Gait, hash, sole } from './gait'
import { arm, Body, Head, Inertia, leg, Neck, Pelvis, put, Spine, Spine1, Spine2 } from './skeleton'
import {
  cheerArms, cheerTorso, onHead, onHips, onKnees, performArms, performTorso, reactArms, reactTorso, Stage,
  type Cheer, type Performance,
} from './gestures'

export type { Performance }
export type GoalkeepingPose = {
  dive: number
  height: number
  recovery?: number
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
  shotLoad?: number
  approach?: number
  celebrate?: number
  celebrationStyle?: number
  lead?: boolean
  bank?: number
  watch?: V
  defeat?: number
  load?: number
  throwing?: number
  distribute?: number
  slide?: number
  fall?: number
  holding?: boolean
  ballTarget?: V
  signal?: number
  anthem?: number
  light?: boolean
  goalkeeping?: GoalkeepingPose
  jockey?: number
  shield?: number
  shieldSide?: number
  trap?: number
  trapHeight?: number
  kickStyle?: number
  strikeHeight?: number
  header?: number
  frustrated?: number
  relief?: number
  /** A standing performance for the walkout and full-time scenes, and seconds since it began. */
  perform?: Performance
  performTime?: number
}

export type LiveFoot = {
  s: string
  foot: T.Bone
  q: Q
  level: number
  support: V[]
  occlusion: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  thigh: T.Bone
  calf: T.Bone
  toe: T.Bone
}

export type LiveRig = {
  player: Player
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
  kickOn: boolean
  plant: V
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
  actor?: Actor
}

export function createLiveState(): LiveState {
  return {
    initialized: false, clock: 0, pos: new V(), vel: new V(), smoothVel: new V(), accel: new V(),
    visualHeading: 0, yawRate: 0, cycle: 0, speed: 0, kickFrom: 0, kickOn: false, plant: new V(), plantSet: false,
    shotLoad: 0, approach: 0, headYaw: 0, headPitch: 0, headRoll: 0, grip: 0, keeperHeight: 1, exertion: 0,
    slideCooldown: 0, jockey: 0, shield: 0, shieldSide: 1, trap: 0, trapSide: 0, frustrated: 0, relief: 0,
    alert: 0, drop: 0, lean: new V(), tired: 0, odd: false,
  }
}

/** Captured strike per kickStyle, with the boot opening that sends the ball where it is aimed. */
const strikes = [
  { names: ['kick_pass', 'kick_push'], open: 0.62, reach: 0.82, lift: 0.55, height: 0.143 },
  { names: ['kick_drive', 'kick_power'], open: 0.26, reach: 1, lift: 1, height: 0.143 },
  { names: ['kick_loft', 'kick_loft'], open: 0.42, reach: 0.95, lift: 0.92, height: 0.132 },
  { names: ['kick_curl', 'kick_curl'], open: 0.55, reach: 0.92, lift: 0.85, height: 0.143 },
  { names: ['kick_drive', 'kick_drive'], open: 0.3, reach: 1, lift: 1, height: 0.143 },
]
const cheers = ['arms_up', 'crouch_clap', 'shout', 'arm_pump', 'come_on']

/** Per-player working set: bones, stride, offsets and the few numbers that make him himself. */
class Actor {
  readonly body: Body
  readonly gait: Gait
  readonly inertia = new Inertia()
  readonly stage: Stage
  readonly headRestInv: Q
  readonly toes: V[]
  readonly fingers: { bones: T.Bone[]; loose: Q[]; rest: Q[]; joint: number[]; thumb: boolean[] }[]
  readonly eyes: T.Bone[]
  readonly eyeRest: Q[]
  readonly calm = new Float32Array(rowSize)
  readonly last = new Float32Array(rowSize)
  readonly restX: number
  readonly restZ: number
  held = false
  /** Where each boot and knee was last frame around the player, and what is still being let go. */
  readonly limbs = [0, 1].map(() => ({ last: new V(), off: new V(), pole: new V(), q: new Q() }))

  constructor(rig: LiveRig) {
    const { lookup, bones, rest, player } = rig
    this.body = new Body(lookup, bones[0], rest[0])
    this.gait = new Gait(player.id)
    this.stage = new Stage(this.body)
    this.stage.id = player.id
    this.stage.scale = rig.scale
    this.headRestInv = rig.headRestQ.clone().invert()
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
const strikePole = new V()
const defaultGk: GoalkeepingPose = { dive: 0, height: 1 }
const kickOut = createKickKinematics()
const header = createHeaderKinematics()
const cheer: Cheer = { time: 0, weight: 0, style: 0, star: false, near: 9, slide: 0, jump: 0, running: 0 }
const mix = T.MathUtils.lerp
const cap = T.MathUtils.clamp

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
  const gk = live.goalkeeping ?? (live.holding ? defaultGk : undefined)
  const wall = Boolean(live.wall)
  const star = Boolean(live.lead)
  const stop = clamp(live.defeat ?? 0)
  const anthem = smooth(live.anthem ?? 0)
  const signal = smooth(live.signal ?? 0)
  const fall = clamp(live.fall ?? 0)
  const stumble = smooth(fall / 0.085) * (1 - smooth((fall - 0.09) / 0.11))
  const impact = smooth((fall - 0.16) / 0.09) * (1 - smooth((fall - 0.25) / 0.14))
  const collapse = smooth((fall - 0.035) / 0.22)
  const press = smooth((fall - 0.4) / 0.18)
  const kneel = smooth((fall - 0.55) / 0.18)
  const grounded = collapse * (1 - kneel)
  const rising = kneel * (1 - smooth((fall - 0.74) / 0.26))
  const fallSide = id % 2 ? -1 : 1
  const slideTime = live.slide ?? 0
  const slideAge = slideDuration - slideTime
  const slide = smooth(slideTime / 0.24) * smooth(slideAge / 0.165)
  const strike = smooth(slideAge / 0.2) * smooth(slideTime / 0.31)
  // Plant the tucked boot before lifting the hips out of the slide.
  const rise = smooth((0.31 - slideTime) / 0.16)
  const pushUp = slide * rise
  // The boot follows the hips up: drawn in any sooner, the knee would have nowhere to go.
  const drawIn = smooth((0.23 - slideTime) / 0.17)
  const down = Math.max(grounded + rising, slide)
  const diveRaw = gk ? cap(Number.isFinite(gk.dive) ? gk.dive : 0, -1, 1) : 0
  const diveMag = Math.abs(diveRaw)
  const diveSign = diveRaw >= 0 ? 1 : -1
  const rawKeeperHeight = gk ? cap(Number.isFinite(gk.height) ? gk.height : 1, 0.12, 2.65) : 1
  const gkReach = diveMag * (1.25 - 0.25 * diveMag)
  const throwing = live.throwing ?? 2
  const throwWeight = 1 - smooth((throwing - 0.13) / 0.2)
  const release = smooth((throwing + 0.16) / 0.31)
  const send = live.distribute ?? 2
  const tossing = smooth((send + 0.28) / 0.16) * (1 - smooth((send - 0.11) / 0.22))
  const tossArc = smooth((send + 0.18) / 0.27)
  const acting = live.reaction
  const elapsed = Math.max(0, live.reactionTime ?? clock)
  const expression = acting ? smooth(elapsed / 0.24) * (1 - down) * (1 - anthem) : 0
  const perform = live.perform
  const performAge = live.performTime ?? 0
  const performing = perform ? smooth(performAge / 0.42) : 0

  // --- Speed, facing and momentum ---------------------------------------------------------
  const idleRaw = clamp(live.idle)
  const measured = !jumped && dt > 1e-5
    ? Math.hypot(live.at.x - s.pos.x, live.at.z - s.pos.z) / dt : Math.hypot(s.smoothVel.x, s.smoothVel.z)
  const fallback = wall || idleRaw >= 0.99 ? 0 : gameplay ? measured : velocity(p, t).length() * (1 - idleRaw)
  const pace = Math.max(0, live.pace ?? fallback)

  // Far players away from the ball are posed on alternate frames and shown one frame behind,
  // which keeps the motion even at half the cost.
  const quiet = light && !gk && !wall && !finish && !fall && !slideTime && !acting && !stop && !perform &&
    live.celebrate === undefined && anthem < 0.01 && !(live.trap ?? 0) && !(live.load ?? 0) &&
    (live.kicking === undefined || Math.abs(live.kicking) > 0.8) && throwing > 0.4 &&
    (live.header === undefined || Math.abs(live.header) > 0.4)
  if (quiet && !jumped && a.held && dt < 0.026) {
    a.held = false
    root.rotation.set(0, s.visualHeading, 0, 'YXZ')
    root.position.copy(live.at)
    shade.position.copy(live.at).y = 0.005
    body.load(a.last)
    body.write()
    return
  }

  const k = live.kicking ?? 9
  const kickFoot = dominantFoot(id)
  const kickSign = kickFoot === 0 ? 1 : -1
  if (k > 1.2 || k < -0.6) s.kickOn = false
  else if (!s.kickOn) {
    s.kickOn = true
    s.plantSet = false
    s.kickFrom = jumped || k >= 0 ? -0.2 : k
  }
  const runThrough = gk || live.kickStyle === 4 ? 0 : smooth((pace - 1.5) / 3.3)
  const kickStart = Math.max(live.kickStyle === 4 ? -0.32 : -0.2, s.kickFrom)
  const kickExit = 1 - smooth((k - mix(0.34, 0.12, runThrough)) / mix(0.4, 0.24, runThrough))
  const drive = s.kickOn
    ? smooth((k - kickStart) / Math.max(0.045, Math.min(0.09, -kickStart * 0.55))) * kickExit * (1 - down)
    : 0
  const align = s.kickOn ? smooth((k + 0.12) / 0.095) * kickExit : 0
  const puntPrep = gk ? smooth((k + 0.52) / 0.12) * (1 - smooth((k + 0.14) / 0.1)) : 0

  const strict = wall || down > 0.01 || throwWeight > 0.01 || anthem > 0.01 || filming > 0.01 ||
    (Boolean(gk) && diveMag > 0.12)
  const damp = (from: number, to: number, tau: number) => from + (to - from) * ease(dt, tau)
  const rawJockey = clamp(live.jockey ?? 0)
  const rawShield = clamp(live.shield ?? 0)
  const rawSide = live.shieldSide && Number.isFinite(live.shieldSide) ? Math.sign(live.shieldSide) : -kickSign
  const rawTrap = clamp(live.trap ?? 0)
  const holding = live.holding ? 1 : 0
  if (jumped || s.trap < 0.001) s.trapSide = 0
  if (!s.trapSide && live.trap && live.watch) {
    // Remember the incoming side until the cushion ends. Central balls favour the strong foot.
    const across = (live.watch.x - live.at.x) * Math.cos(rawHeading) - (live.watch.z - live.at.z) * Math.sin(rawHeading)
    s.trapSide = Math.abs(across) > 0.115 ? Math.sign(across) : kickSign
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
    s.slideCooldown = slide > 0.01 ? 0.55 : 0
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
      const tau = align > 0.05 ? 0.016 : pace > 1.4 ? 0.045 : 0.075
      s.visualHeading += wrapAngle(rawHeading - s.visualHeading) * ease(dt, tau)
      s.visualHeading = wrapAngle(s.visualHeading + wrapAngle(rawHeading - s.visualHeading) * align)
    }
    s.yawRate = damp(s.yawRate, cap(wrapAngle(s.visualHeading - before) / dt, -11, 11), 0.08)
    const target = live.pace !== undefined ? Math.min(pace, measured * 1.25 + 0.4) : pace
    s.speed = damp(s.speed, target, target > s.speed ? 0.05 : 0.065)
    const work = smooth((s.speed - 5) / 3.2)
    s.exertion = work > 0.05 ? damp(s.exertion, 1, 3.2 / work) : s.exertion * Math.exp(-dt / 4.2)
    s.tired = work > 0.05 ? damp(s.tired, 1, 9 / work) : s.tired * Math.exp(-dt / 14)
    s.slideCooldown = slide > 0.01 ? 0.58 : Math.max(0, s.slideCooldown - dt)
    s.jockey = damp(s.jockey, rawJockey, 0.095)
    s.shield = damp(s.shield, rawShield, 0.075)
    s.shieldSide = s.shield < 0.05 ? rawSide : damp(s.shieldSide, rawSide, 0.075)
    s.trap = damp(s.trap, rawTrap, rawTrap > s.trap ? 0.038 : 0.085)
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
  stage.fist[0] = stage.fist[1] = stage.spread[0] = stage.spread[1] = 0
  const speed = s.speed
  const ground = Math.hypot(s.smoothVel.x, s.smoothVel.z)
  if (ground > 0.25) travel.copy(s.smoothVel).divideScalar(ground)
  else travel.copy(dir)
  const along0 = travel.dot(dir)
  const across0 = travel.dot(left)
  const angle = ground > 0.25 ? Math.atan2(across0, along0) : 0

  // --- Envelopes --------------------------------------------------------------------------
  evaluateHeader(live.header, header)
  const headed = header.env * (1 - down) * (1 - anthem) * (1 - filming) * (wall || gk ? 0 : 1)
  const headerLift = headed > 0.001 ? Math.max(0, 0.46 * header.jumpArc - Math.max(0, live.at.y)) * headed : 0
  const celebrating = live.celebrate !== undefined ? smooth(live.celebrate / 0.28) * (gk && !star ? 0.4 : 1) : 0
  const cTime = live.celebrate ?? 0
  const style = live.celebrationStyle ?? Math.abs(id) % 5
  const kneeSlide = star && style === 3
    ? smooth((cTime - 0.52) / 0.32) * (1 - smooth((cTime - 1.85) / 0.45)) * celebrating : 0
  let leap = 0
  if (celebrating > 0.001 && star && style === 4) {
    const arc = (from: number, span: number) => {
      const u = clamp((cTime - from) / span)
      return 4 * u * (1 - u)
    }
    leap = (arc(0.5, 0.62) + 0.55 * arc(1.62, 0.5) + 0.4 * arc(2.3, 0.46)) * celebrating
  }
  const hop = perform === 'jump' || perform === 'circle'
    ? Math.abs(Math.sin(performAge * (perform === 'jump' ? 6.1 : 5.4) + (perform === 'jump' ? hash(id, 41) * 2 : 0))) ** 0.8 *
      (perform === 'jump' ? 0.24 : 0.13) * performing : 0
  const nonSpecial = (1 - down) * (1 - anthem) * (1 - drive) * (1 - filming) * (1 - smooth(diveMag / 0.18))
  const busy = nonSpecial * (1 - celebrating) * (1 - stop) * (1 - headed) * (wall || gk ? 0 : 1)
  const jockey = s.jockey * busy
  const shield = s.shield * busy
  const trap = s.trap * busy
  const trapHeight = cap(live.trapHeight ?? 0.3, 0, 2)
  const cushion = smooth((1 - rawTrap) / 0.78)
  const footTrap = trap * (1 - smooth((trapHeight - 0.55) / 0.35))
  const thighTrap = trap * smooth((trapHeight - 0.35) / 0.3) * (1 - smooth((trapHeight - 1.05) / 0.35))
  const chestTrap = trap * smooth((trapHeight - 0.95) / 0.35)
  const lunge = evaluateStandingTackle(live.load ?? 0, wall, Boolean(gk), down, drive, s.slideCooldown)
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
  const wantAlert = live.watch && !gk && !stop && !celebrating && !perform && !acting && !anthem
    ? (1 - smooth((ballAway - 6) / 14)) * (1 - down) : 0
  s.alert = jumped ? wantAlert : damp(s.alert, wantAlert, 0.4)
  const alert = Math.max(s.alert, jockey)
  // Between bursts a spent player folds over or stands with hands on hips.
  const spent = busy * gait.stand * (1 - s.alert) * smooth((s.tired - 0.22) / 0.2)

  // --- The stride -------------------------------------------------------------------------
  const kicks = strikes[gk ? 1 : (live.kickStyle ?? 0)] ?? strikes[0]
  if (drive > 0.02 && !gk) {
    // The kicking leg swings through while the other is mid-stance; it lands into the next stride.
    const phase = 0.46 + k * (k < 0 ? 1.4 : live.kickStyle ? 0.95 : 1.25) - 0.5 * kickFoot
    gait.guide(phase + 10, k < 0.36 ? smooth(drive / 0.7) : 0)
  }
  const still = wall || anthem > 0.5 || filming > 0.5 || diveMag > 0.12 || Boolean(perform && speed < 0.6)
  gait.advance(dt, speed, angle, scale, s.cycle, star && !celebrating && speed > 1, still, dir)
  gait.sample(speed, burst)

  root.rotation.set(0, heading, 0, 'YXZ')
  root.position.copy(live.at)
  if (finish) root.position.lerp(finish.root, filming)
  body.place(root.position, heading, scale)
  if (gait.stand < 1) body.load(gait.row)

  // Lean into the push: the feet stay behind an accelerating body and ahead of a braking one.
  const leaning = nonSpecial * (1 - celebrating * 0.5) * (gk ? 0.4 : 1) * (1 - 0.6 * lunge)
  push.copy(s.accel).multiplyScalar(0.022).clampLength(0, 0.25)
  const backwards = push.dot(dir)
  if (backwards < 0) push.addScaledVector(dir, -backwards * 0.42)
  if (jumped) s.lean.copy(push)
  else s.lean.lerp(push, ease(dt, 0.05))
  shift.copy(s.lean).multiplyScalar(-0.42 * leaning * scale)
  const spread = 0.05 * brake + 0.055 * jockey + 0.03 * shield + 0.02 * Math.min(1, Math.abs(s.yawRate) / 5) +
    (gk ? 0.075 * (1 - gkReach) * (1 - s.grip) : 0) + (wall ? 0.01 : 0) + (perform === 'crouch' || perform === 'knees' ? 0.05 * performing : 0)
  const levels = feet[0].level
  gait.feet(
    body, dt, speed, live.at, dir, left, heading, travel, scale, restBoots(rig), a.toes, levels, studs(rig),
    shift, wall ? live.at.y : 0, spread, alert, 0,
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
    const w = celebrating * (1 - running) * (star ? (style === 1 || style === 2 ? 0 : smooth((cTime - (style === 3 ? 2.2 : 3)) / 0.5)) : smooth((near - 1.05) / 0.75))
    if (w > 0.002) play(library[cheers[Math.floor(hash(id, 25) * 4.99)]], cTime - 0.9 + hash(id, 26), w)
  }
  if (performing > 0.001) {
    const name = perform === 'clap' ? 'applaud' : perform === 'wave' ? 'wave' : perform === 'raise' ? 'arms_up'
      : perform === 'beckon' ? 'shout' : ''
    if (name) play(library[name], performAge * (0.94 + 0.12 * hash(id, 27)) + hash(id, 28) * 0.6, performing * (running > 0 ? 0.8 : 1), running > 0.5 ? 2 : 0)
  }

  // Strike: the captured swing, carried by the body he already has.
  if (drive > 0.001) {
    const clip = library[kicks.names[!gk && hash(id, 17) > 0.6 ? 1 : 0]]
    const tc = k < 0 ? k * 1.22 : k
    const mirror = kickSign > 0
    samplePose(kickRow, clip, clip.contact, mirror)
    body.load(kickRow)
    const foot = leg[kickFoot] + 2
    contact.copy(body.pos(foot)).sub(root.position)
    samplePose(kickRow, clip, clip.contact + tc * clip.fps, mirror)
    body.load(kickRow)
    strikeAt.copy(body.pos(foot)).sub(root.position)
    strikeQ.copy(body.rot(foot))
    body.hinge(leg[kickFoot], strikePole)
    const upper = drive * mix(1, gk ? 1 : live.kickStyle ? 0.86 : 0.66, runThrough)
    blendPose(row, kickRow, drive * (live.kickStyle ? 0.92 : 0.85), 0, 1)
    blendPose(row, kickRow, upper, 1, 14)
  }
  body.load(row)
  const hips = body.hips
  // Relaxed legs are nearly straight.
  if (!gk) hips.y += 0.03 * gait.stand * (1 - alert) * (1 - drive) * (1 - down)
  hips.x *= 1 - gkReach
  hips.x += gait.stand * (1 - anthem) * (wall ? 0 : 1) * (1 - down) * 0.018 * Math.sin(clock * 0.62 + id * 2.6)
  if (down > 0) {
    hips.x = mix(hips.x, a.restX, Math.min(1, down))
    hips.z = mix(hips.z, a.restZ, Math.min(1, down))
  }
  let kickPitch = 0
  if (drive > 0.001) {
    // Step the hips over beside the ball so the kicking leg has room to swing.
    hips.x -= kickSign * 0.15 * drive
    hips.z += 0.13 * drive * (1 - smooth((k - 0.1) / 0.3))
    if (live.kickStyle === 4) {
      evaluateKick(Math.max(k, -0.14), false, scale, kickSign, kickOut, 4, live.strikeHeight)
      body.turn(Spine, dir, kickSign * kickOut.trunkLean * 0.55 * drive)
      body.turn(Spine1, left, (kickOut.trunkPitch - 0.1) * drive)
      hips.y += 0.05 * drive
    } else if (live.kickStyle === 2) kickPitch = -0.12 * drive
  }

  // --- Hips, spine and balance ------------------------------------------------------------
  const lean = s.lean.length() * leaning
  hips.y -= (0.075 * jockey + 0.045 * shield + (0.044 + 0.024 * chestTrap) * trap + 0.032 * coil + 0.023 * pursuit +
    0.041 * meet + 0.055 * brake + 0.12 * lean + 0.11 * lunge + 0.02 * relief + 0.05 * spent * (id % 3 === 1 ? 1 : 0))
  if (acting === 'hurt') hips.y -= 0.1 * expression
  if (wall && live.load) hips.y -= live.load * 0.093
  if (lean > 0.004) {
    leanAxis.crossVectors(up, aux.copy(s.lean).normalize())
    body.turn(Pelvis, leanAxis, lean * 0.62)
    body.turn(Spine1, leanAxis, lean * 0.36)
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
  const breath = Math.sin(clock * (1.7 + 2.4 * s.exertion) + id)
  if (!light) body.turn(Spine2, left, -(0.008 + 0.04 * s.exertion) * breath * (1 - down) * (gk ? 0.6 : 1))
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
    body.turn(Spine1, left, (0.08 + 0.12 * cushion) * low + (-0.4 + 0.42 * cushion) * chestTrap)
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
  if (chase > 0.001) body.turn(Spine1, left, (0.12 + 0.055 * burst) * pursuit + 0.045 * meet)
  if (headed > 0.001) {
    const pitch = 0.15 * (header.crouch + header.landAbsorb) * headed - 0.46 * header.windBack + 0.5 * header.snap
    hips.y += headerLift / scale - (0.1 * header.crouch + 0.09 * header.landAbsorb) * headed
    body.moved()
    body.turn(Spine, left, pitch * 0.45)
    body.turn(Spine1, left, pitch * 0.55)
    body.turn(Spine2, up, kickSign * (-0.16 * header.windBack + 0.2 * header.snap))
  }
  cheer.time = cTime
  cheer.weight = celebrating
  cheer.style = style
  cheer.star = star
  cheer.near = near
  cheer.slide = kneeSlide
  cheer.jump = leap
  cheer.running = running
  if (celebrating > 0.001 && !gk) cheerTorso(stage, cheer)
  const bounce = celebrating > 0.001 && !star && near < 1.9 ? Math.abs(Math.sin(cTime * 5.6 + hash(id, 24))) * 0.13 * celebrating * (1 - smooth((near - 1.2) / 0.6)) : 0
  const air = leap * 0.42 + hop + bounce
  hips.y += air / scale - (leap > 0 ? 0 : 0.03 * (hop + bounce > 0 ? 1 - Math.min(1, (hop + bounce) * 12) : 0))
  if (kneeSlide > 0.001) hips.y = mix(hips.y, 0.106 / scale + 0.368, kneeSlide)
  if (perform && performing > 0.001) {
    if (perform === 'crouch') hips.y = mix(hips.y, 0.46 + 0.008 * Math.sin(performAge * 1.7 + id), performing)
    else if (perform === 'sit') hips.y = mix(hips.y, 0.13, performing)
    else if (perform === 'kneel') hips.y = mix(hips.y, 0.46, performing)
    else if (perform === 'knees') hips.y -= 0.075 * performing
    if (perform === 'sit') hips.z -= 0.12 * performing
  }
  body.moved()
  if (perform) performTorso(stage, perform, performAge, performing)
  const despair = gk ? 0 : Math.floor(hash(id, 15) * 4)
  if (stop > 0.001) {
    const heave = 0.02 * Math.sin(clock * 3.2 + id)
    if (despair === 1) {
      hips.y -= 0.075 * stop
      body.moved()
    }
    const fold = [0.3, 0.68, 0.42, 0.12][despair]
    body.turn(Spine, left, (fold * 0.55 + heave) * stop)
    body.turn(Spine1, left, (fold * 0.45 + heave) * stop)
  }
  if (spent > 0.01 && id % 3 === 1) {
    body.turn(Spine, left, (0.42 + 0.03 * breath) * spent)
    body.turn(Spine1, left, 0.22 * spent)
  }
  if (frustrated > 0.001) body.turn(Spine1, left, -0.09 * frustrated)
  if (relief > 0.001) body.turn(Spine1, left, (0.06 + 0.04 * Math.sin(clock * 2.5 + id)) * relief)
  if (expression > 0.001) reactTorso(stage, acting!, elapsed, expression)
  if (stumble > 0.001) body.turn(Spine2, left, 0.32 * stumble)
  if (throwWeight > 0.001) {
    // Load both knees and arch, then snap forward through the release.
    hips.y -= throwWeight * (0.045 * (1 - release) + 0.055 * smooth(throwing / 0.16))
    body.moved()
    const pitch = (release * 0.64 - 0.24) * throwWeight
    body.turn(Spine, left, pitch * 0.65)
    body.turn(Spine1, left, pitch * 0.35)
  }

  // --- Goalkeeper -------------------------------------------------------------------------
  const grip = s.grip * (1 - drive) * (1 - tossing * smooth((send + 0.28) / 0.15))
  const recovery = gk?.recovery ?? -1
  const brace = smooth((recovery - 0.18) / 0.22) * (1 - smooth((recovery - 0.49) / 0.34))
  const gkRel = cap((gk ? s.keeperHeight : 1) - live.at.y, 0.1, 2.55)
  const gkLow = 1 - smooth((gkRel - 0.35) / 0.55)
  const gkHigh = smooth((gkRel - 1.25) / 0.85)
  const gkReady = gk
    ? Math.max(smooth(diveMag / 0.12), (1 - grip) * (1 - smooth((speed - 1.8) / 2.2))) *
      (1 - anthem) * (1 - drive) * (1 - tossing) : 0
  const sway = Math.sin(2.55 * clock + id * 1.61) * Math.cos(1.74 * clock + id)
  const gkAlert = gk && live.watch && !anthem && !stop
    ? (1 - smooth((ballAway - 10) / 22)) * (1 - gkReach) * (1 - grip) : 0
  let gkRoll = 0
  if (gkReady > 0.001) {
    const spring = (0.01 + 0.014 * gkAlert) * Math.abs(Math.sin(clock * 4.8 + id)) - 0.005
    const set = 0.773 - 0.058 * gkLow + 0.03 * gkHigh + spring - 0.036 * brace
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
  if (tossing > 0.001) {
    body.turn(Spine1, left, (0.08 + 0.18 * tossArc) * tossing)
    body.turn(Spine1, up, tossing * (0.34 * (1 - tossArc) - 0.28 * tossArc))
  }

  // Out of a slide he comes up through a crouch, gathering his balance before he stands tall.
  const gather = (1 - slide) * smooth(s.slideCooldown / 0.42)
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
    body.turn(Pelvis, dir, -fallSide * (0.075 * grounded + 0.29 * slide))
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

  // --- Legs: where each boot must be ------------------------------------------------------
  const steps = gait.steps
  let need = 0
  for (let j = 0; j < 2; j++) {
    const o = steps[j]
    const side = j ? -1 : 1
    const { q, level, support } = feet[j]
    const flatY = -level * scale
    const kicking = j === kickFoot
    boot.copy(o.ankle)
    qBoot.copy(o.q)
    pole.copy(o.pole)
    let taken = 0
    const take = (w: number) => {
      if (w > taken) taken = w
    }
    if (wall && live.at.y > 0.015) {
      const airborne = smooth(live.at.y / 0.11)
      qBoot.slerp(turned(airborne * 0.41, heading + side * 0.13, q), 1)
      boot.y += (0.037 * smooth((live.at.y - 0.16) / 0.15) - 0.034 * airborne) * scale
    }
    if (star && live.watch && !gk && celebrating < 0.01 && drive < 0.01 && down < 0.01 && lunge < 0.01 && trap < 0.01 && headed < 0.01 && !perform && gait.gear > 0) {
      // Meet the ball in stride with the inside of whichever boot is swinging through.
      const touch = applyDribbleTouch(boot, live.at, live.watch, dir, left, side, o.age, flatY, scale, speed, aux, aux2) * (1 - o.down)
      if (touch > 0.01) qBoot.slerp(turned(-0.05, heading + side * 0.3, q), touch * 0.6)
    }
    if (lunge > 0.001 && kicking) {
      goal.copy(live.at).addScaledVector(dir, 0.66 * scale).addScaledVector(left, side * 0.05 * scale)
      goal.y = flatY + 0.05 * scale
      boot.lerp(goal, lunge)
      qBoot.slerp(turned(-0.22, heading + side * 0.62, q), lunge)
      take(lunge)
    }
    if (drive > 0.001) {
      if (kicking) {
        const legWeight = smooth((k - kickStart) / Math.max(0.04, -kickStart * 0.5)) *
          (1 - smooth((k - mix(0.34, 0.14, runThrough)) / mix(0.4, 0.28, runThrough))) * (1 - down)
        if (live.kickStyle === 4) {
          goal.copy(live.at).addScaledVector(dir, 0.56 + impactX + kickOut.swingFwd).addScaledVector(left, kickOut.swingLat)
          goal.y = kickOut.swingY
          qBoot.slerp(turned(kickOut.swingPitch, heading + kickOut.swingYaw, q), legWeight)
          aux.copy(up).multiplyScalar(1.2).addScaledVector(left, side * 0.3).addScaledVector(dir, 0.65)
          pole.lerp(aux, legWeight * kickOut.volleyLift)
        } else {
          // Fit the captured arc through the ball: exact at contact, itself away from it.
          const bell = Math.exp(-((k / 0.13) ** 2))
          aux.copy(dir).multiplyScalar(0.56 + impactX).addScaledVector(left, -0.045 * kickSign * scale).setY(kicks.height)
          aux2.copy(contact).multiplyScalar(1).addScaledVector(left, -kickSign * 0.15 * scale).addScaledVector(dir, 0.13 * scale)
          goal.copy(strikeAt).sub(contact)
          goal.x *= kicks.reach
          goal.z *= kicks.reach
          goal.y *= kicks.lift
          // aux2 is where the capture meets the ball with the hips moved over.
          const keep = 0.55 + 0.45 * bell
          goal.add(aux2)
          goal.x += (aux.x - aux2.x) * keep
          goal.z += (aux.z - aux2.z) * keep
          goal.y += (aux.y - aux2.y) * bell
          goal.x += live.at.x
          goal.z += live.at.z
          const open = kickSign * (1.35 - kicks.open) * bell
          qAux.setFromAxisAngle(up, -open).multiply(strikeQ)
          qBoot.slerp(qAux, legWeight)
          aux.copy(strikePole).applyAxisAngle(up, -open * 0.85)
          pole.lerp(aux, legWeight)
        }
        boot.lerp(goal, legWeight)
        take(legWeight)
      } else {
        // Plant beside the ball and hold that spot while the hips travel over it.
        if (!s.plantSet || k < -0.05) {
          s.plantSet = true
          s.plant.copy(live.at).addScaledVector(s.vel, -Math.min(0, k))
            .addScaledVector(dir, mix(0.22, 0.09, runThrough) * scale)
            .addScaledVector(left, side * 0.2 * scale)
        }
        const legWeight = smooth((k - kickStart) / Math.max(0.03, -kickStart * 0.42)) * (1 - smooth((k - mix(0.42, 0.1, runThrough)) / mix(0.3, 0.12, runThrough)))
        const lift = runThrough * smooth((k - 0.033) / 0.108)
        goal.copy(s.plant).sub(live.at).setY(0)
        const gap = goal.length()
        const most = 0.47 * scale
        if (gap > most) goal.multiplyScalar(most / gap)
        goal.add(live.at)
        const landing = smooth((gap - most) / (0.3 * scale)) * (k < 0 ? 1 : 0)
        turned(0.62 * lift - 0.12 * landing, heading + side * 0.1, q)
        goal.y = sole(qAux, support, scale) + 0.19 * scale * lift + 0.07 * scale * landing
        boot.lerp(goal, legWeight)
        qBoot.slerp(qAux, legWeight)
        pole.lerp(dir, legWeight * 0.7)
        take(legWeight)
      }
    }
    if (trap > 0.001 && side === receiveSide) {
      if (footTrap > 0.001) {
        goal.copy(live.at).addScaledVector(dir, (0.4 - 0.2 * cushion) * scale).addScaledVector(left, side * 0.13 * scale)
        goal.y = flatY + cap(trapHeight * 0.62, 0.055, 0.42) * (1 - 0.6 * cushion) * scale
        boot.lerp(goal, footTrap)
        qBoot.slerp(turned(-0.16, heading + side * 0.72, q), footTrap)
        take(footTrap)
      }
      if (thighTrap > 0.001) {
        goal.copy(live.at).addScaledVector(dir, 0.24 * scale).addScaledVector(left, side * 0.14 * scale)
        goal.y = flatY + (0.42 - 0.16 * cushion) * scale
        boot.lerp(goal, thighTrap)
        qBoot.slerp(turned(0.42, heading + side * 0.18, q), thighTrap)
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
      const w = header.tuck
      if (w > 0.001) {
        goal.copy(live.at).addScaledVector(dir, (kicking ? 0.1 : -0.26) * scale).addScaledVector(left, side * 0.13 * scale)
        goal.y = flatY + headerLift + (kicking ? 0.2 : 0.13) * w * scale
        boot.lerp(goal, w)
        qBoot.slerp(turned(0.5 * w, heading + side * 0.08, q), w)
        take(w)
      }
      pole.lerp(aux.copy(dir).addScaledVector(left, side * 0.2), Math.max(w, load) * 0.6)
    }
    if (kneeSlide > 0.001) {
      goal.copy(live.at).addScaledVector(dir, (-0.34 + side * 0.03) * scale).addScaledVector(left, side * 0.16 * scale)
      goal.y = 0.145 * scale
      boot.lerp(goal, kneeSlide)
      pole.lerp(aux.copy(dir).addScaledVector(left, side * 0.22).addScaledVector(up, -0.18), kneeSlide)
      qBoot.slerp(turned(0.98 * kneeSlide, heading + side * 0.14, q), kneeSlide)
      take(kneeSlide)
    }
    if (air > 0.002) {
      const w = Math.min(1, air / 0.06)
      const tuck = leap > 0.001 ? leap : 0.25 * w
      goal.copy(live.at).addScaledVector(left, side * 0.13 * scale)
        .addScaledVector(dir, (kicking ? 0.12 : -0.14) * tuck * scale)
      goal.y = flatY + air + (kicking ? 0.2 : 0.1) * tuck * scale * (leap > 0.001 ? 1 : 0.3)
      boot.lerp(goal, w)
      qBoot.slerp(turned(0.5 * w, heading + side * 0.1, q), w)
      take(leap > 0.001 ? w : w * 0.29)
    }
    if (perform && performing > 0.001 && (perform === 'sit' || perform === 'kneel')) {
      const support2 = perform === 'sit' || kicking
      goal.copy(live.at).addScaledVector(left, side * (perform === 'sit' ? 0.17 : 0.12) * scale)
        .addScaledVector(dir, (perform === 'sit' ? 0.44 + 0.07 * side * fallSide : kicking ? 0.36 : -0.3) * scale)
      goal.y = support2 ? flatY : 0.16 * scale
      boot.lerp(goal, performing)
      qBoot.slerp(turned(support2 ? 0 : 1.05, heading + side * 0.18, q), performing)
      pole.lerp(aux.copy(dir).addScaledVector(up, perform === 'sit' ? 1 : 0.1).addScaledVector(left, side * 0.25), performing)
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
      kneeling = smooth((fall - 0.13) / 0.09) * (holds ? 1 - kneel : 1 - smooth((fall - 0.7) / 0.14))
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
        .addScaledVector(left, side * (reaching ? 0.155 : 0.34 - 0.18 * drawIn) * scale)
      // Drawn back under him flat to the ground: he stands up over it rather than behind it.
      goal.y = (reaching ? 0.12 + 0.047 * strike - 0.02 * drawIn : 0.121) * scale
      boot.lerp(goal, slide)
      pole.lerp(up, slide).addScaledVector(left, side * (reaching ? 0.25 : 1.65) * slide)
      qBoot.slerp(turned((reaching ? -1.12 : -0.44) * (1 - rise), heading + side * 0.2, q), slide)
      take(slide)
    }
    gait.free[j] = Math.min(1, taken)
    if (taken > 0.3) gait.adopt(j, boot, qBoot, feet[j].toe.position, scale)

    // No leg can teleport: whatever a change of action adds beyond a whip-fast swing is let go
    // over the next few frames.
    const limb = a.limbs[j]
    aux.copy(boot).sub(live.at)
    if (jumped || filming > 0.01 || wall) limb.off.set(0, 0, 0)
    else if (dt > 0) {
      aux2.subVectors(aux, limb.last)
      const step = aux2.length()
      const most = (drive > 0.05 && kicking && k > -0.07 && k < 0.12 ? 26 : 6.5 + speed * 0.68) * dt
      if (step > most) limb.off.addScaledVector(aux2, most / step - 1)
      limb.off.multiplyScalar(1 - ease(dt, 0.065))
      // The strike itself is exact.
      if (drive > 0.05 && k > -0.07 && k < 0.05) limb.off.multiplyScalar(clamp(-k / 0.07))
    }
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
      const low = sole(qBoot, support, scale)
      if (boot.y < low) boot.y = low
    }
    o.ankle.copy(boot)
    o.q.copy(qBoot)
    poles[j].copy(pole)
    o.toeBend = kneeling
    o.pole.y = kneeFloor
    // Sink the hips rather than lock a knee when a planted boot is far away.
    if (!down && gkReach < 0.1 && kneeSlide < 0.1 && (o.down > 0.3 || taken > 0.5) && !(perform === 'sit')) {
      const hip = body.pos(leg[j])
      const long = (body.thigh + body.calf) * scale * 0.985
      const flatGap = (hip.x - boot.x) ** 2 + (hip.z - boot.z) ** 2
      let over = hip.y - boot.y - Math.sqrt(Math.max(0.09, long * long - flatGap))
      if (over > 0 && taken < 0.5 && (boot.x - hip.x) * dir.x + (boot.z - hip.z) * dir.z < 0) {
        // A trailing boot rolls up on to its toe before the hips have to give.
        const peel = Math.min(0.5, over / (0.13 * scale))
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
  need = Math.min(need, 0.2)
  s.drop = jumped ? need : damp(s.drop, need, need > s.drop ? 0.03 : 0.09)
  hips.y -= s.drop / scale
  if (!jumped && down < 0.01 && diveMag < 0.02) hips.y = inertia.height(hips.y, dt, 1.15)
  else inertia.height(hips.y, 0, 9)
  body.moved()

  shade.position.copy(root.position).y = 0.005
  shade.material.opacity = cap(1 - Math.max(0, live.at.y + headerLift + air) * 1.7, 0.15, 1)

  // --- Head and eyes ----------------------------------------------------------------------
  inertia.apply(body, Pelvis, Neck, dt, 9, 0.065)
  let yaw = cap(s.yawRate * 0.15 + wrapAngle(rawHeading - heading) * 0.55, -0.42, 0.42)
  let pitch = 0.03
  let roll = 0
  let eye = 0
  const drift = Math.sin(clock * 0.53 + id * 1.9) + 0.6 * Math.sin(clock * 1.13 + id * 0.7)
  if (live.watch) {
    look.copy(live.watch).sub(body.pos(Head))
    const away = Math.hypot(look.x, look.z)
    const rawYaw = Math.atan2(look.dot(left), look.dot(dir))
    const rawPitch = Math.atan2(-look.y, Math.max(0.65, away))
    // Let go of a ball passing behind instead of snapping the neck round.
    const visible = 1 - smooth((Math.abs(rawYaw) - 1.5) / 1.1)
    const watchYaw = cap(rawYaw * 0.9, -1.05, 1.05) * visible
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
  if (trap > 0.001) pitch = mix(pitch, 0.32 * (footTrap + thighTrap) - 0.1 * chestTrap, trap * 0.65)
  if (headed > 0.001) {
    pitch = mix(pitch, -0.3 * header.windBack + 0.42 * header.snap, headed)
    yaw *= 1 - 0.72 * headed
  }
  if (celebrating > 0.001) {
    const lift = star ? -0.16 - 0.08 * Math.sin(cTime * 3.6) - 0.16 * kneeSlide : near < 2 ? 0.05 : -0.1
    yaw = mix(yaw, star ? 0.4 * Math.sin(cTime * 1.7 + id) : yaw * 0.7 + 0.2 * drift, celebrating)
    pitch = mix(pitch, lift, celebrating)
    const listen = star && style === 1 ? smooth((cTime - 1.32) / 0.42) * celebrating : 0
    yaw = mix(yaw, -fallSide * 0.46, listen)
    roll = 0.07 * Math.sin(cTime * 2.9 + id) * celebrating - fallSide * 0.19 * listen
  }
  if (perform) {
    const down2 = perform === 'crouch' || perform === 'sit' || perform === 'knees' ? 0.4 + 0.12 * drift
      : perform === 'kneel' ? 0.5 : perform === 'lift' || perform === 'raise' ? -0.3 : perform === 'head' ? -0.12 : perform === 'circle' ? 0.22 : pitch
    pitch = mix(pitch, down2, performing)
  }
  if (stop > 0.001) {
    yaw = mix(yaw, 0.2 * drift, stop)
    pitch = mix(pitch, [0.42, 0.3, 0.6, -0.16 + 0.3 * smooth(clock % 7 - 3)][despair], stop)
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
  const settle = jumped ? 1 : ease(dt, gk || drive > 0.1 ? 0.055 : 0.1)
  s.headYaw += (yaw - s.headYaw) * settle
  s.headPitch += (pitch - s.headPitch) * settle
  s.headRoll += (roll - s.headRoll) * settle
  if (nonSpecial > 0.001 && !gk) {
    body.turn(Spine2, up, s.headYaw * 0.16 * nonSpecial)
    body.turn(Neck, up, s.headYaw * 0.25 * nonSpecial)
  }
  qHead.setFromEuler(euler.set(s.headPitch, heading + s.headYaw, s.headRoll, 'YXZ')).multiply(headRestQ)
  body.setWorld(Head, qHead, (1 - filming) * 0.86)
  if (finish && filming > 0) {
    body.turn(Head, up, filming * (-finish.chest + 0.27 * (1 - finish.release)))
    body.turn(Head, left, filming * (0.24 + 0.21 * finish.spread - 0.52 * finish.release))
  }
  if (!light) {
    // Eyes jump ahead of the head and settle back as it arrives.
    const glance = cap(eye * 0.6 + (yaw - s.headYaw) * 0.5 + 0.045 * Math.sin(Math.floor(clock * 1.3 + id) * 4.1), -0.4, 0.4)
    for (let i = 0; i < 2; i++) {
      put(a.eyes[i], qAux.copy(a.eyeRest[i]).multiply(qBoot.set(0, Math.sin(glance / 2), 0, Math.cos(glance / 2))))
    }
  }

  // --- Solve the legs ---------------------------------------------------------------------
  for (let j = 0; j < 2; j++) {
    const o = steps[j]
    const { support, occlusion } = feet[j]
    const thigh = leg[j]
    const exact = Boolean(fall || slideTime || wall) || filming > 0.01 || o.toeBend > 0
    body.reach(thigh, o.ankle, poles[j], 1, !exact, o.toeBend, o.pole.y)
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
    body.setWorld(thigh + 2, o.q)
    const level2 = Math.max(gait.stand, gait.free[j], down, kneeSlide, smooth(diveMag / 0.06))
    // Toes stay flat on the turf as the heel peels away.
    qAux.copy(body.rest[thigh + 3])
    const bend = o.down * (1 - level2) * cap(bootPitch(o.q), 0, 0.75)
    if (level2 > 0.001 || o.down > 0.001) {
      qAux.multiply(qHead.set(0, 0, Math.sin(bend / 2), Math.cos(bend / 2)))
      body.q[thigh + 3].slerp(qAux, Math.max(level2, o.down))
      body.touch(thigh + 3)
    }
    if (light) occlusion.visible = false
    else {
      const ankle = body.pos(thigh + 2)
      occlusion.position.copy(ankle).addScaledVector(dir, 0.065).y = 0.008
      occlusion.rotation.z = heading
      occlusion.material.opacity = 1 - smooth((ankle.y - 0.115) / 0.26)
      occlusion.visible = occlusion.material.opacity > 0.01
    }
  }

  const flex = down || kneeSlide > 0.01 ? 40 : 11
  inertia.apply(body, 17, 18, dt, flex, 0.045)
  inertia.apply(body, 21, 22, dt, flex, 0.045)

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
      const flare = Math.max(cut * 0.75, brake * 0.7, Math.abs(Math.sin(gait.slant)) * 0.5, lunge * 0.85) *
        (1 - drive) * (1 - celebrating) * (1 - stop) * (1 - down) * (perform ? 0 : 1)
      if (flare > 0.02) stage.arm(side, 0.62 + (kickSign === side ? 0.1 : -0.05), -0.62 + 0.15 * brake, 0.12 - 0.4 * lunge * side * kickSign, 0.42, -0.1, 0.75, flare * 0.55)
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
        stage.arm(side, 0.68 + 0.18 * chestTrap, -0.46 + 0.24 * chestTrap, 0.24 - 0.18 * chestTrap,
          0.44 + 0.26 * chestTrap, -0.05 + 0.28 * chestTrap, 0.74 - 0.26 * chestTrap, trap * 0.78)
        open[j] = Math.max(open[j], trap * 0.65)
      }
    }
    if (chase > 0.001) {
      body.turn(clavicle, dir, 0.1 * side * meet)
      if (meet > 0.001) stage.arm(side, 0.76, -0.62, -0.12, 0.3, -0.2, 0.9, 0.5 * meet)
      else if (pursuit > 0.01) body.turn(upper, dir, side * 0.12 * pursuit)
    }
    if (coil > 0.001) {
      const balance = side === -kickSign
      stage.arm(side, 0.8, -0.62 + (balance ? 0.2 : 0), balance ? 0.68 : -0.59, 0.4, -0.05, 0.6, (balance ? 0.75 : 0.48) * coil)
    }
    if (puntPrep > 0.001 && drive < 0.5) {
      // Hands open ahead of him as the ball drops on to the boot.
      stage.arm(side, 0.38, -0.68, 0.56, 0.12, -0.18, 0.94, puntPrep * 0.65 * (1 - drive))
      open[j] = Math.max(open[j], puntPrep * 0.8)
    }
    if (headed > 0.001) {
      const load = header.crouch * headed
      const high = header.tuck
      stage.arm(side, 0.52 + 0.4 * high, -0.55 * load + (0.06 + 0.14 * header.windBack - 0.16 * header.snap) * high,
        -0.34 * load - 0.26 * header.windBack + 0.34 * header.snap,
        0.32 + 0.32 * high, -0.26 * load + (-0.14 + 0.1 * header.windBack) * high, 0.42 + 0.32 * header.snap,
        headed * (0.42 + 0.45 * high))
      open[j] = Math.max(open[j], high * 0.72)
    }
    if (celebrating > 0.001 && !gk) cheerArms(stage, cheer, side, a.headRestInv)
    if (perform) performArms(stage, perform, performAge, performing, side, a.headRestInv)
    if (stop > 0.001) {
      if (despair === 0) onHips(stage, side, stop)
      else if (despair === 1) onKnees(stage, side, stop)
      else if (despair === 3) onHead(stage, side, stop, a.headRestInv)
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
        .addScaledVector(dir, (0.3 + 0.02 * gkAlert) * scale)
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
      else aux.copy(bodyLeft).multiplyScalar(side * 0.86).addScaledVector(dir, 0.28).addScaledVector(up, -0.26)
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
        .addScaledVector(dir, leading ? 0.8 + 1.5 * gkReach : 0.22 + 0.95 * gkReach * gkReach)
        .lerp(aux2.copy(up).negate(), prop)
      stage.palm(side, along, facing, gkReady)
      open[j] = gkReady
      fist[j] = 0
    }
    if (gk && grip > 0.001 && !anthem) {
      // Wrap the gloves round the lower sides of the ball, on the rolled shoulders of a dive.
      if (live.ballTarget) aux.copy(live.ballTarget)
      else aux.copy(chest).addScaledVector(dir, 0.31 * scale)
      goal.copy(aux).addScaledVector(bodyLeft, side * 0.145).addScaledVector(dir, -0.076).addScaledVector(bodyDown, 0.046)
      pole.copy(bodyLeft).multiplyScalar(side * 0.78).addScaledVector(bodyDown, 0.94).addScaledVector(dir, -0.45)
      body.reach(upper, goal, pole, grip)
      const lower = smooth((chest.y - aux.y - 0.22) / 0.32)
      along.copy(dir).addScaledVector(bodyDown, -0.4)
        .lerp(aux2.subVectors(body.pos(hand), body.pos(fore)).normalize(), 0.68 * lower)
      facing.copy(bodyLeft).multiplyScalar(-side).addScaledVector(bodyDown, -0.25)
      stage.palm(side, along, facing, grip)
      open[j] = grip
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
      open[j] = Math.max(open[j], tossing)
    }
    if (finish && filming > 0) {
      const swing = -side * finish.drive
      stage.arm(side, 0.22 + finish.lift * 0.97, -1 + finish.lift + 0.19 * side * finish.lift, swing - 0.21,
        0.04 + finish.lift * 0.88, finish.curl * 0.82 + 0.29 * swing - 0.24 - finish.lift * 0.57, 0.87 + swing * 0.94, filming)
    }
    if (throwWeight > 0.001) {
      // Palms peel away after release and the elbows drop ahead of recovery.
      const peel = smooth(throwing / 0.17)
      throwCenter(aux, live.at, dir, scale, throwing)
      goal.copy(aux).addScaledVector(left, side * (0.136 + 0.18 * peel))
        .addScaledVector(up, -0.112 + 0.03 * release - 0.29 * peel).addScaledVector(dir, -0.07 * release)
      stage.hand(side, goal, 1, 0.42 - 0.76 * release, 0, throwWeight)
      along.copy(up).addScaledVector(dir, 0.12 + release + 1.4 * peel)
      stage.palm(side, along, facing.copy(left).multiplyScalar(-side), throwWeight)
      open[j] = throwWeight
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
    } else if (slide > 0.001) {
      if (side !== fallSide) {
        stage.arm(side, 0.91, 0.05 + 0.32 * strike, 0.24, 0.61, 0.46, 0.59, slide)
        open[j] = slide
      } else {
        goal.copy(live.at).addScaledVector(left, side * 0.38 * scale).addScaledVector(dir, -0.34 * scale)
        goal.y = (0.034 + 0.12 * pushUp + 0.5 * (1 - slide)) * scale
        stage.hand(side, goal, 1, 0.36, -0.64, slide)
        body.setWorld(hand, qAux.setFromEuler(euler.set(Math.PI, heading - Math.PI / 2 + side * 1.25, 0, 'YXZ')), slide)
        open[j] = slide
        flat[j] = slide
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
  const pinned = touchingTurf(fall, slideTime)
  inertia.apply(body, 6, 14, dt, pinned || throwWeight > 0.6 || filming > 0.5 ? 60 : 17, pinned ? 0.02 : 0.07)
  // Whatever was asked of them, hands meet the turf and stop there.
  if (!pinned) for (let j = 0; j < 2; j++) {
    const upper = arm[j] + 1
    const hand = arm[j] + 3
    const wrist = body.pos(hand)
    if (wrist.y > 0.3 * scale) continue
    along.copy(body.palm[j]).applyQuaternion(body.rot(hand))
    const span = 0.2 * scale
    const lift = Math.max(wrist.y, 0.062 * scale)
    const least = (0.05 * scale - lift) / span
    if (along.y < least) {
      // Fingers bend up along the ground before the wrist has to rise.
      const flatness = Math.sqrt(Math.max(0, 1 - least * least)) / Math.max(1e-4, Math.hypot(along.x, along.z))
      along.set(along.x * flatness, least, along.z * flatness)
      aux.copy(along)
    } else aux.setScalar(0)
    if (lift > wrist.y) {
      goal.copy(wrist).y = lift
      pole.copy(body.pos(upper + 1)).sub(shoulder.copy(body.pos(upper)).add(goal).multiplyScalar(0.5))
      body.reach(upper, goal, pole)
    }
    if (aux.y || aux.x) body.aim(hand, aux)
  }
  inertia.done()

  if (!light) curl(a, stage.fist, stage.spread, flat, gkReach, acting === 'warn' || acting === 'dismiss')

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
    a.held = true
  } else {
    store(a)
    a.held = false
  }
  body.write()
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

const bootCache = new WeakMap<LiveRig, { rest: Q[]; studs: V[][] }>()
function boots(rig: LiveRig) {
  let b = bootCache.get(rig)
  if (!b) bootCache.set(rig, (b = { rest: rig.feet.map((f) => f.q), studs: rig.feet.map((f) => f.support) }))
  return b
}
const restBoots = (rig: LiveRig) => boots(rig).rest
const studs = (rig: LiveRig) => boots(rig).studs

const qFinger = new Q()
const qCurl = new Q()
/** Loose fingers that open wide for balance, close into a fist, or lie flat on the turf. */
function curl(a: Actor, fist: number[], spread: number[], flat: number[], dive: number, pointing: boolean) {
  for (let j = 0; j < 2; j++) {
    const f = a.fingers[j]
    const side = j ? -1 : 1
    const open = Math.max(spread[j] * 0.75, dive, flat[j])
    for (let i = 0; i < f.bones.length; i++) {
      qFinger.copy(f.loose[i])
      if (open > 0.01) qFinger.slerp(f.rest[i], open)
      if (fist[j] > 0.01 && !(pointing && j === 0 && !f.thumb[i] && i < 6)) {
        const bend = (f.thumb[i] ? 0.4 : [0.76, 0.95, 0.6][f.joint[i]]) * fist[j]
        qFinger.multiply(qCurl.set(0, 0, Math.sin(bend / 2), Math.cos(bend / 2)))
      }
      if (flat[j] > 0.001 && i === 2) qFinger.multiply(qCurl.set(0, 0, 0.42 * flat[j], 1).normalize())
      if (flat[j] > 0.001 && !f.thumb[i]) {
        if (f.joint[i]) qCurl.set(0, 0, 0, 1)
        else qCurl.setFromEuler(euler.set(0, -side * (Math.floor(i / 3) - 2) * 0.055, 0.095, 'YXZ'))
        qFinger.slerp(qCurl, flat[j])
      }
      put(f.bones[i], qFinger)
    }
  }
}

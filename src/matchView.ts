import * as T from 'three'
import { Vector3 as V } from 'three'
import { squad, byNumber, gameBall, screen, referee, showCard } from './arena'
import { scene, moveLights, camera, mesh, box } from './stage'
import {
  net,
  setLateDrama,
  setScoringClub,
  updateJumbotron,
  type NetHit,
} from './stadium'
import { stadiumMood, updateBallTelemetry } from './stadiumAtmosphere'
import { render, quality } from './lens'
import { indicators, liveTrail, resetIndicators, type TrailStyle } from './indicators'
import { drawFlightGuide } from './flightGuide'
import { playerHeight, smooth, throwCenter } from './play'
import { sweet } from './freekick'
import { booking, type Match, type Input } from './match'
import type { LivePose, GoalkeepingPose } from './liveMotion'
import { clearTurfBursts, emitTurfBurst, slideSpray } from './slideSpray'
import { cutGrass } from './grass'
import { createEmptyFrame, interpolateFrame, type Frame } from './replayMotion'
import {
  createCameraRig,
  resetCameraRig,
  updateCameraRig,
  type Angle,
  type CameraInput,
  type ReplayAngle,
} from './cameraRig'

export type { Frame, Angle, ReplayAngle }

type Cycle2Frame = Frame & { bend?: number; star?: boolean }
type Cycle2RunnerFrame = Frame['runners'][number] & {
  shieldSide?: number
  strikeHeight?: number
}
type Cycle2Footballer = Match['players'][number] & {
  shieldSide?: number
  strikeHeight?: number
}
type Cycle2LivePose = LivePose & {
  shieldSide?: number
  strikeHeight?: number
}
type Cycle2CameraInput = CameraInput & {
  replayScorer?: number
  replayFocusZ?: number
}

const cap = T.MathUtils.clamp

const opposite = net.clone()
opposite.position.x = 105
opposite.scale.x = -1
scene.add(opposite)
for (const z of [-3.74, 3.74]) box(-2.16, 1.44, z, 0.055, 2.88, 0.055, 0x8b99ad)
const spot = mesh(
  new T.RingGeometry(0.96, 1.04, 48),
  new T.MeshBasicMaterial({
    color: 0xf6faff,
    transparent: true,
    opacity: 0.82,
    side: T.DoubleSide,
    depthWrite: false,
  }),
)
spot.rotation.x = -Math.PI / 2
const dropZone = mesh(
  new T.RingGeometry(0.56, 0.68, 48),
  new T.MeshBasicMaterial({
    color: 0xe6f6ff,
    transparent: true,
    opacity: 0.52,
    side: T.DoubleSide,
    depthWrite: false,
  }),
)
dropZone.rotation.x = -Math.PI / 2
dropZone.visible = false
const grass = cutGrass()
const noMotion =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }
const coarsePointer =
  typeof matchMedia === 'function'
    ? matchMedia('(any-pointer: coarse)')
    : { matches: false }

const frustum = new T.Frustum()
const projection = new T.Matrix4()
const boxTest = new T.Sphere(new V(), 2.85)
const zero = new V()
const idleDir = new V(1, 0, 0)
const aimDir = new V()
const releasePoint = new V()
const markerPos = new V()

const rig = createCameraRig()
export function cameraInputYaw(): number {
  return rig.inputYaw
}
export function cameraFocusX(): number {
  return rig.out.focus.x
}
const cachedNumbers: number[] = []
const cachedActors: ((typeof squad)[number] | undefined)[] = []
const wasLight = new Uint8Array(32)

type ActorMeshes = {
  body: T.SkinnedMesh | null
  portrait: T.SkinnedMesh | null
  extras: T.SkinnedMesh[]
}
const actorMeshCache = new WeakMap<(typeof squad)[number], ActorMeshes>()
function getActorMeshes(actor: (typeof squad)[number]): ActorMeshes {
  let cached = actorMeshCache.get(actor)
  if (cached) return cached
  let body: T.SkinnedMesh | null = null
  let portrait: T.SkinnedMesh | null = null
  const extras: T.SkinnedMesh[] = []
  actor.group.traverse((obj) => {
    if (!(obj instanceof T.SkinnedMesh)) return
    if (obj.name.startsWith('kit-')) body = obj
    else if (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0) portrait = obj
    else extras.push(obj)
  })
  cached = { body, portrait, extras }
  actorMeshCache.set(actor, cached)
  return cached
}

function applyShadowLOD(actor: (typeof squad)[number], isLight: boolean) {
  const meshes = getActorMeshes(actor)
  const recv = !isLight && quality > 0
  if (meshes.portrait) {
    meshes.portrait.castShadow = !isLight
    meshes.portrait.receiveShadow = recv
  }
  if (meshes.body) {
    meshes.body.receiveShadow = recv
  }
  for (let i = 0; i < meshes.extras.length; i++) {
    meshes.extras[i].castShadow = !isLight
    meshes.extras[i].receiveShadow = recv
  }
}

let latchedSaveOwner = -1
let latchedSaveHeld = 0
let latchedSaveReach = 0
let cachedReceiverId = -1
let cachedReceiverTime = -Infinity
let cachedReceiverOwner = -1
let cachedReceiverDirX = 0
let cachedReceiverDirZ = 0
let lastTrailAge = 0
let lastGoalAge = -1
let lastCutBurstTime = -Infinity
let lastKneeSprayTime = -Infinity
let lastBurstFrameTime = -Infinity
let freeFlightStart = -1
let lastClockSec = -1
let cachedClockText = '00:00'

function isReceiverOffside(m: Match, receiverIdx: number, originX: number): boolean {
  if (
    m.phase === 'restart' &&
    (m.restart === 'Throw-in' || m.restart === 'Corner' || m.restart === 'Goal kick')
  ) {
    return false
  }
  const p = m.players[receiverIdx]
  if (!p) return false
  const d = m.dir(p.team)
  if ((p.pos.x - 52.5) * d <= 0 || (p.pos.x - originX) * d <= 0.04) return false
  let ahead = 0
  const players = m.players
  for (let i = 0; i < players.length; i++) {
    const q = players[i]
    if (!q.sentOff && q.team !== p.team && (q.pos.x - p.pos.x) * d >= -0.04) {
      ahead++
      if (ahead >= 2) return false
    }
  }
  return true
}

const gkPose: GoalkeepingPose = { dive: 0, height: 1, recovery: -1 }
const livePose: LivePose = {
  at: zero,
  heading: 0,
  clock: 0,
  idle: 0,
}
const refPose: LivePose = {
  at: zero,
  heading: 0,
  clock: 0,
  idle: 0,
}
const hitOpt: NetHit = { age: -1, y: 0, z: 0, depth: 0 }
const filmOpt = { bars: 0, fade: 1, aperture: 0.64, hit: hitOpt }
const camInput: CameraInput = {
  frame: createEmptyFrame(0),
  angle: 'Broadcast',
  aspect: 16 / 9,
  replay: false,
  reducedMotion: false,
  phase: 'restart',
  restart: 'Kick-off',
  live: false,
  control: 0,
  charge: -1,
  aim: 0,
  keeperAI: false,
  held: 0,
  pendingPunt: false,
  attackDir0: 1,
  ownerTeamDir: 0,
  celebrationRun: zero,
  incident: null,
  saveReach: 0,
  replayAngle: 'Director',
}

export function resetPitchEffects() {
  resetIndicators()
  spot.visible = false
  dropZone.visible = false
  slideSpray()
  clearTurfBursts()
  grass()
  resetCameraRig(rig)
  wasLight.fill(0)
  for (let i = 0; i < squad.length; i++) applyShadowLOD(squad[i], false)
  applyShadowLOD(referee, false)
  latchedSaveOwner = -1
  latchedSaveHeld = 0
  latchedSaveReach = 0
  cachedReceiverId = -1
  cachedReceiverTime = -Infinity
  cachedReceiverOwner = -1
  lastTrailAge = 0
  lastGoalAge = -1
  lastCutBurstTime = -Infinity
  lastKneeSprayTime = -Infinity
  lastBurstFrameTime = -Infinity
  freeFlightStart = -1
  lastClockSec = -1
  stadiumMood.hasBall = false
  stadiumMood.lastBallTime = -1
  setScoringClub(null)
  setLateDrama(0)
  camera.near = 0.1
}

// Keep the live buffer separate from any frames currently owned by a replay.
export function capture(m: Match, frame = createEmptyFrame(m.players.length)): Frame {
  frame.time = m.time
  frame.goal = m.phase === 'goal' ? m.timer : -1
  frame.scorer = m.scoredBy
  frame.side = m.goalSide
  frame.owner = m.owner
  frame.shot = m.shot
  frame.trailAge = m.trailAge
  const cFrame = frame as Cycle2Frame
  cFrame.bend = m.bend
  cFrame.star = m.star
  frame.celebrationStyle = m.celebrationStyle
  frame.emotePlayer = m.emotePlayer
  frame.emoteKind = m.emoteKind
  frame.emoteAge = m.emotePlayer >= 0 ? Math.max(0, m.time - m.emoteAt) : 99
  frame.hit.copy(m.hit)
  frame.ball.copy(m.ball.p)
  frame.spin.copy(m.ball.q)
  frame.velocity.copy(m.ball.v)

  const ref = m.referee
  frame.official.at.copy(ref.pos)
  frame.official.vel.copy(ref.vel)
  frame.official.heading = Math.atan2(ref.face.x, ref.face.z)
  frame.official.pace = ref.vel.length()
  frame.official.cycle = ref.cycle

  const players = m.players
  const runners = frame.runners
  const now = m.time
  const wallJump = m.wallJump
  const throwInRestart = m.phase === 'restart' && m.restart === 'Throw-in'
  const holder = m.holder
  const incidentOffender = m.incident ? m.incident.offender : -1

  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    const r = runners[p.i]
    r.number = p.number
    r.at.copy(p.pos)
    r.vel.copy(p.vel)
    r.heading = Math.atan2(p.face.x, p.face.z)
    r.pace = p.vel.length()
    r.cycle = p.cycle
    r.bank = p.bank
    r.dive = p.dive
    r.height = p.height
    r.kicking = now - p.kick
    r.throwing = throwInRestart && p === holder ? -0.3 : now - p.throwing
    r.distribute = now - p.distribute
    r.recovery = p.recovery
    if (p.wall) {
      const wallTime = now - wallJump - (p.i % 3) * 0.023
      r.tackle =
        Math.max(0, 1 - Math.abs(wallTime - 0.086) / 0.13) +
        0.58 * Math.max(0, 1 - Math.abs(wallTime - 0.63) / 0.12)
    } else {
      r.tackle = p.tackle * 0.7
    }
    r.slide = p.slide
    r.fall = p.fall
    r.holding = p.holding
    r.wall = p.wall
    r.sentOff = p.sentOff && incidentOffender !== p.i
    r.jockey = p.jockey
    r.shield = p.shield
    r.trap = p.trap
    r.trapHeight = p.trapHeight
    r.kickStyle = p.kickStyle
    r.header = p.header
    const cp = p as Cycle2Footballer
    const cr = r as Cycle2RunnerFrame
    cr.shieldSide = cp.shieldSide ?? 0
    cr.strikeHeight = cp.strikeHeight ?? 0
  }
  return frame
}

export function interpolate(a: Frame, b: Frame, t: number, out?: Frame): Frame {
  return interpolateFrame(a, b, t, out)
}

function frameCamera(at: V) {
  camera.lookAt(at)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  frustum.setFromProjectionMatrix(
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}

const REF_TAN_HALF_FOV = Math.tan((38.5 * Math.PI) / 360)

export function drawMatch(
  m: Match,
  s: Frame,
  angle: Angle,
  input: Input,
  replay = false,
  replayAngle: ReplayAngle = 'Director',
  clubCodes?: readonly [string, string],
  goalBanner?: string,
  replayScorer = -1,
  replayFocusZ?: number,
  delivery?: { action: 'pass' | 'lob'; power: number },
) {
  const { ball, time, goal } = s
  const foul = !replay ? m.incident : null

  camInput.frame = s
  camInput.angle = angle
  camInput.aspect = camera.aspect
  camInput.replay = replay
  camInput.replayAngle = replay ? replayAngle : 'Director'
  const cCamInput = camInput as Cycle2CameraInput
  cCamInput.replayScorer = replay ? replayScorer : -1
  cCamInput.replayFocusZ = replay ? replayFocusZ : undefined
  camInput.reducedMotion = noMotion.matches
  camInput.phase = m.pending?.fromSet && !replay ? 'restart' : m.phase
  camInput.restart = m.restart
  camInput.live = m.live
  camInput.control = m.control
  camInput.charge = m.charge
  camInput.aim = m.aim
  camInput.keeperAI = m.keeperAI
  camInput.held = m.held
  camInput.pendingPunt = Boolean(m.pending?.punt)
  camInput.attackDir0 = m.dir(0)
  camInput.ownerTeamDir = s.owner >= 0 ? m.dir(m.players[s.owner].team) : 0
  camInput.celebrationRun = m.celebrationRun
  camInput.incident = foul

  const ownerFrame = s.owner >= 0 ? s.runners[s.owner] : undefined
  if (
    s.owner >= 0 &&
    m.players[s.owner].role === 0 &&
    (ownerFrame?.holding || Boolean(m.pending?.punt))
  ) {
    if (latchedSaveOwner !== s.owner || m.held < latchedSaveHeld - 0.02) {
      latchedSaveOwner = s.owner
      latchedSaveReach = 0
    }
    latchedSaveHeld = m.held
    const gkPlayer = m.players[s.owner]
    const curReach = Math.max(
      Math.abs(gkPlayer.dive),
      gkPlayer.recovery >= 0 ? Math.abs(gkPlayer.saveReach) : 0,
    )
    if (curReach > latchedSaveReach) latchedSaveReach = curReach
    camInput.saveReach = latchedSaveReach
  } else {
    latchedSaveOwner = -1
    latchedSaveHeld = 0
    latchedSaveReach = 0
    camInput.saveReach = 0
  }

  const cam = updateCameraRig(rig, camInput)
  const eye = camera.position
  eye.copy(cam.eye)
  camera.fov = cam.fov
  camera.near = cam.near
  const focus = cam.focus
  frameCamera(focus)

  // Scale LOD distance by FOV so light animation tracks screen-space player height consistently on phones.
  const fovScale = Math.tan((camera.fov * Math.PI) / 360) / REF_TAN_HALF_FOV
  const fovScaleSq = fovScale * fovScale
  const isMobile =
    coarsePointer.matches || (typeof innerWidth === 'number' && innerWidth < 760)
  const baseLightDistSq = quality === 0 ? 150 : quality === 1 ? (isMobile ? 340 : 540) : 2200
  const lightEnterSq = baseLightDistSq * 1.14
  const lightExitSq = baseLightDistSq * 0.86

  const hero = s.runners[s.scorer]
  const scoreboardTeam = s.scorer < 0 ? -1 : m.players[s.scorer].team
  const victimTeam = foul ? m.players[foul.victim].team : -1

  for (let i = 0; i < squad.length; i++) squad[i].group.visible = false

  const runners = s.runners
  let impact = 1
  for (let i = 0; i < runners.length; i++) {
    const r = runners[i]
    const absKick = Math.abs(r.kicking)
    if (absKick < impact) impact = absKick

    if (r.sentOff) continue

    let actor = cachedNumbers[i] === r.number ? cachedActors[i] : undefined
    if (!actor) {
      actor = byNumber.get(r.number)!
      cachedNumbers[i] = r.number
      cachedActors[i] = actor
    }

    boxTest.center.set(r.at.x, 1, r.at.z)
    const visible = frustum.intersectsSphere(boxTest)
    actor.group.visible = visible
    if (!visible) continue

    const p = m.players[i]
    const keeper = !foul && p.role === 0 && (i !== s.owner || r.holding)
    const lost = goal > 0 && p.team !== scoreboardTeam && !keeper
    const cheer = goal > 0.25 && p.team === scoreboardTeam && (p.role !== 0 || i === s.scorer)

    let reaction: LivePose['reaction']
    let reactionTime = 0
    if (foul) {
      reactionTime = foul.age - 0.12 - (i % 5) * 0.06
      if (i === foul.victim) {
        reaction = 'hurt'
      } else if (i === foul.offender) {
        const dismissal = foul.card === 'second' ? booking.red : booking.first
        const shocked = p.sentOff && foul.age >= dismissal
        reaction = shocked ? 'disbelief' : 'protest'
        reactionTime = foul.age - (shocked ? dismissal : 0.5)
      } else if (p.role === 0) {
        reaction = p.team === victimTeam ? 'appeal' : 'calm'
        reactionTime -= 0.22
      } else {
        const arrived = foul.arrivals.has(i)
        const distSq = r.at.distanceToSquared(foul.at)
        if (arrived || distSq < 160) {
          reaction = p.team === victimTeam ? 'appeal' : i % 2 ? 'calm' : 'protest'
          if (arrived && distSq > 12) reaction = undefined
          if (arrived) reactionTime -= 0.56 + (i % 3) * 0.18
        }
      }
    }

    const emoteOn =
      s.emotePlayer === i && s.emoteAge >= 0 && s.emoteAge < 1.35
        ? 1 - smooth((s.emoteAge - 0.85) / 0.5)
        : 0

    const featured =
      Boolean(reaction) ||
      cheer ||
      keeper ||
      i === m.control ||
      i === s.owner ||
      i === s.scorer ||
      r.fall > 0 ||
      r.slide > 0 ||
      absKick < 0.35 ||
      Math.abs(r.header) < 0.45 ||
      r.trap > 0.01 ||
      emoteOn > 0.01 ||
      Math.abs(r.throwing) < 0.35 ||
      Math.abs(r.distribute) < 0.35

    let isLight = false
    if (!featured) {
      const effDistSq = eye.distanceToSquared(r.at) * fovScaleSq
      if (!replay || effDistSq > 420) {
        const threshold = wasLight[i] ? lightExitSq : lightEnterSq
        isLight = effDistSq > threshold
      }
    }
    wasLight[i] = isLight ? 1 : 0
    applyShadowLOD(actor, isLight)

    livePose.at = r.at
    livePose.heading = r.heading
    livePose.pace = r.pace
    livePose.cycle = r.cycle
    livePose.bank = r.bank
    livePose.kicking = r.kicking
    livePose.throwing = r.throwing
    livePose.distribute = r.distribute
    livePose.slide = r.slide
    livePose.fall = r.fall
    livePose.holding = r.holding
    livePose.wall = r.wall
    livePose.jockey = r.jockey
    livePose.shield = r.shield
    livePose.trap = r.trap
    livePose.trapHeight = r.trapHeight
    livePose.kickStyle = r.kickStyle
    livePose.header = r.header
    const cr = r as Cycle2RunnerFrame
    const cPose = livePose as Cycle2LivePose
    cPose.shieldSide = cr.shieldSide ?? 0
    cPose.strikeHeight = cr.strikeHeight ?? 0
    livePose.reaction = reaction
    livePose.reactionTime = reactionTime
    livePose.clock = time
    livePose.watch = foul
      ? foul.age < booking.approach || i === foul.victim
        ? foul.at
        : s.official.at
      : cheer
        ? i === s.scorer
          ? undefined
          : hero?.at
        : ball
    livePose.idle = 1 - smooth(r.pace / 2.9)
    livePose.lead = goal >= 0 ? i === s.scorer : i === s.owner
    livePose.shotLoad = !replay && i === s.owner && m.charge >= 0 ? m.power : 0
    livePose.approach = !replay && s.owner < 0 && (i === m.target || (i === m.control && m.receiving)) ? 1 : 0
    livePose.celebrationStyle = s.celebrationStyle
    livePose.frustrated = s.emoteKind === 1 ? emoteOn : 0
    livePose.relief = s.emoteKind === 2 ? emoteOn : 0
    livePose.light = isLight
    livePose.ballTarget = r.holding ? ball : undefined
    if (keeper) {
      gkPose.dive = r.dive
      gkPose.height = r.height
      gkPose.recovery = r.recovery
      livePose.goalkeeping = gkPose
    } else {
      livePose.goalkeeping = undefined
    }
    livePose.load = r.tackle
    livePose.defeat = lost ? smooth((goal - 0.18 - (i % 4) * 0.09) / 0.66) : 0
    livePose.celebrate = cheer
      ? Math.max(0, goal - 0.25 - (i === s.scorer ? 0 : 0.1 * (i % 4)))
      : undefined

    actor(-1.3, livePose)
  }

  const official = s.official
  boxTest.center.set(official.at.x, 1, official.at.z)
  referee.group.visible = frustum.intersectsSphere(boxTest)
  if (referee.group.visible) {
    const age = foul?.age ?? 0
    const red = foul?.card === 'red' || (foul?.card === 'second' && age >= booking.red - 0.2)
    const cue = red && foul?.card === 'second' ? booking.red : booking.first
    const lower = foul?.card === 'second' && !red ? booking.red - 0.24 : booking.end - 0.13
    const signal = foul?.card ? smooth((age - cue + 0.2) / 0.33) * smooth((lower - age) / 0.26) : 0
    showCard(signal > 0.45 ? (red ? 'red' : 'yellow') : null)

    refPose.at = official.at
    refPose.heading = official.heading
    refPose.pace = official.pace
    refPose.cycle = official.cycle
    refPose.signal = signal
    refPose.reaction = foul ? (red && age > cue ? 'dismiss' : 'warn') : undefined
    refPose.reactionTime = age - (red && age > cue ? cue : booking.approach)
    refPose.clock = time
    refPose.idle = 1 - smooth(official.pace / 3)
    refPose.watch = foul ? s.runners[foul.offender].at : ball
    refPose.light = quality === 0 && !foul
    applyShadowLOD(referee, refPose.light)
    referee(-1.3, refPose)
  }

  const ownerRunner = s.owner >= 0 ? s.runners[s.owner] : undefined
  const ballSpeed = s.velocity.length()

  if (time < lastBurstFrameTime - 0.05) {
    clearTurfBursts()
    lastTrailAge = 0
    lastGoalAge = -1
    lastCutBurstTime = -Infinity
    lastKneeSprayTime = -Infinity
    freeFlightStart = -1
  }
  if (s.owner >= 0 || goal >= 0) {
    freeFlightStart = -1
  } else if (freeFlightStart < 0) {
    freeFlightStart = time
  }
  const freeAge = freeFlightStart >= 0 ? Math.max(0, time - freeFlightStart) : 0

  const sf = s as Cycle2Frame
  const frameStar = Boolean(sf.star)
  const frameBend = sf.bend ?? 0
  const isStarTrail = (frameStar && s.shot) || (s.trailAge > 0 && s.shot)
  const isCrossTrail = !s.shot && s.owner < 0 && goal < 0 && s.velocity.y > 2.2 && ballSpeed > 14
  const isPowerTrail = s.shot && s.owner < 0 && goal < 0 && ballSpeed > 17
  const trailStyle: TrailStyle = isStarTrail ? 'star' : isCrossTrail ? 'cross' : 'power'
  const effectiveTrailAge =
    s.trailAge > 0 ? s.trailAge : isCrossTrail || isPowerTrail ? freeAge : 0

  if (!noMotion.matches) {
    if (m.surface === 'soil' && freeAge === 0 && time > lastBurstFrameTime &&
        goal < 0 && s.owner < 0 && ball.y < .55 && ballSpeed > 6 && !isPowerTrail) {
      emitTurfBurst('kick', ball.x, .02, ball.z, s.velocity.x, s.velocity.z, cap(ballSpeed / 18, .45, 1.2), time)
    }
    if (
      ((s.trailAge > 0 && s.trailAge < 0.08 && lastTrailAge <= 0) ||
        (isPowerTrail && effectiveTrailAge > 0 && effectiveTrailAge < 0.08 && lastTrailAge <= 0)) &&
      ballSpeed > 17
    ) {
      emitTurfBurst(
        'kick',
        ball.x,
        0.02,
        ball.z,
        s.velocity.x,
        s.velocity.z,
        cap((ballSpeed - 14) / 14, 0.55, 1.4),
        time,
      )
    }
    if (goal >= 0.05 && goal < 0.24 && lastGoalAge < 0.05) {
      emitTurfBurst(
        'net',
        s.side > 0 ? 106.75 : -1.75,
        Math.max(0.18, s.hit.y),
        s.hit.z,
        s.side > 0 ? 1 : -1,
        0,
        cap(ballSpeed / 18, 0.75, 1.4),
        time,
      )
    }
    if (
      s.celebrationStyle === 3 &&
      hero &&
      !hero.sentOff &&
      goal >= 0.78 &&
      goal <= 2.15 &&
      time - lastKneeSprayTime >= 0.14
    ) {
      const kneeFactor = smooth((goal - 0.77) / 0.34) * (1 - smooth((goal - 2.1) / 0.35))
      if (kneeFactor > 0.22) {
        lastKneeSprayTime = time
        const dirX = hero.pace > 0.5 ? -hero.vel.x : -Math.sin(hero.heading)
        const dirZ = hero.pace > 0.5 ? -hero.vel.z : -Math.cos(hero.heading)
        emitTurfBurst(
          'cut',
          hero.at.x,
          0.02,
          hero.at.z,
          dirX,
          dirZ,
          cap(0.45 + 0.45 * kneeFactor + hero.pace * 0.05, 0.4, 0.95),
          time,
        )
      }
    }
    if (
      ownerRunner &&
      !ownerRunner.holding &&
      !ownerRunner.sentOff &&
      Math.abs(ownerRunner.bank) > 0.22 &&
      ownerRunner.pace > 5.8 &&
      time - lastCutBurstTime >= 0.45
    ) {
      lastCutBurstTime = time
      emitTurfBurst(
        'cut',
        ownerRunner.at.x,
        0.02,
        ownerRunner.at.z,
        -ownerRunner.vel.x,
        -ownerRunner.vel.z,
        cap((ownerRunner.pace - 4.5) / 3.5 + Math.abs(ownerRunner.bank) * 0.6, 0.6, 1.3),
        time,
      )
    }
  }
  lastTrailAge = s.trailAge > 0 ? s.trailAge : isPowerTrail ? effectiveTrailAge : 0
  lastGoalAge = goal
  lastBurstFrameTime = time

  slideSpray(noMotion.matches ? undefined : s)

  const show = m.live && !replay
  const ours = show && m.holder?.team === 0 && !m.keeperAI
  const manualAim = ours && !m.auto && !m.pending && m.phase === 'restart' &&
    m.restart !== 'Kick-off' ? m.manualAim : null
  let direction = idleDir
  let kickoffId = -1
  if (show) {
    const inputLen = Math.hypot(input.x, input.z)
    if (inputLen > 0.15) {
      aimDir.set(input.x / inputLen, 0, input.z / inputLen)
    } else {
      if (delivery?.action === 'lob' && m.phase === 'restart' && m.restart === 'Corner')
        aimDir.set(-m.dir(0) * 0.36, 0, -Math.sign(ball.z)).normalize()
      else aimDir.copy(m.active.face)
    }
    direction = aimDir
    kickoffId =
      ours && m.phase === 'restart' && m.restart === 'Kick-off' ? m.kickoffTarget(m.active) : -1
    if (kickoffId >= 0) {
      aimDir.copy(m.players[kickoffId].pos).sub(ball).setY(0).normalize()
      direction = aimDir
    }
    if (manualAim) {
      aimDir.set(manualAim.x, 0, manualAim.z)
    } else if (m.charge >= 0) {
      aimDir.set((m.dir(0) > 0 ? 105 : 0) - m.active.pos.x, 0, m.aim - m.active.pos.z).normalize()
      direction = aimDir
    }
    if (ours && m.pending) {
      direction = aimDir.copy(m.pending.velocity).setY(0).normalize()
    }
  }
  let offside = false
  spot.visible = show && ours && !manualAim && m.owner === m.control && !m.pending && m.charge < 0
  if (spot.visible) {
    let id: number
    if (kickoffId >= 0) {
      id = kickoffId
    } else if (delivery) {
      cachedReceiverOwner = -1
      id = m.receiver(m.active, direction, delivery.action, false, delivery.power)
    } else {
      const dirDot = direction.x * cachedReceiverDirX + direction.z * cachedReceiverDirZ
      const stale =
        cachedReceiverOwner !== m.owner ||
        time < cachedReceiverTime ||
        time - cachedReceiverTime >= 0.05 ||
        dirDot < 0.985 ||
        cachedReceiverId < 0 ||
        Boolean(m.players[cachedReceiverId]?.sentOff)
      if (stale) {
        cachedReceiverId = m.receiver(m.active, direction)
        cachedReceiverTime = time
        cachedReceiverOwner = m.owner
        cachedReceiverDirX = direction.x
        cachedReceiverDirZ = direction.z
      }
      id = cachedReceiverId
    }
    if (id !== -1) {
      spot.position.copy(m.players[id].pos).y = 0.053
      const originX = m.holder ? m.holder.pos.x : ball.x
      offside = isReceiverOffside(m, id, originX)
      spot.material.color.setHex(offside ? 0xffb84d : 0xf6faff)
      spot.material.opacity = offside ? 0.88 : 0.82
    } else {
      spot.visible = false
    }
  } else {
    cachedReceiverOwner = -1
  }

  indicators(
    ours ? ball : m.active.pos,
    direction,
    -1,
    null,
    time,
    m.active.pos,
    !show,
    m.active.energy,
    {
      onBall: ours,
      suppressGroundArrow: Boolean(manualAim),
      charging: m.charge >= 0,
      chargePower: m.power,
      sweetSpot: m.charge >= 0 && sweet(m.power),
      spin: m.spin,
      restart: m.phase === 'restart' ? m.restart : m.pending?.fromSet ?? null,
      offside,
      snap: Boolean(m.pending),
    },
  )
  if (manualAim) {
    // Preview the release above the forehead, before the thrower swings forward.
    const origin = m.restart === 'Throw-in'
      ? throwCenter(releasePoint, m.holder.pos, aimDir, playerHeight(m.holder.number) / 1.821, 0)
      : ball
    drawFlightGuide(origin, manualAim, m.surface)
  }
  liveTrail(ball, s.velocity, effectiveTrailAge, trailStyle, frameBend)

  // Subtle aerial drop-zone ring when a lofted pass, cross, goal kick, or high ball is in flight.
  const passSpot = m.aerialSpot
  const aerialBall =
    show &&
    m.phase === 'play' &&
    s.owner < 0 &&
    !s.shot &&
    (ball.y > 0.9 || (Boolean(passSpot) && (ball.y > 0.55 || s.velocity.y > 2.0)))
  if (aerialBall) {
    let dropX: number
    let dropZ: number
    if (passSpot) {
      dropX = passSpot.x
      dropZ = passSpot.z
    } else {
      const h = Math.max(0, ball.y - 0.11)
      const vy = s.velocity.y
      const tLand = (vy + Math.sqrt(Math.max(0, vy * vy + 19.62 * h))) / 9.81
      const drag = 1 / (1 + 0.0065 * Math.hypot(s.velocity.x, s.velocity.z) * tLand)
      dropX = ball.x + s.velocity.x * tLand * drag
      dropZ = ball.z + s.velocity.z * tLand * drag
    }
    if (dropX >= -0.5 && dropX <= 105.5 && Math.abs(dropZ) <= 34.5) {
      dropZone.visible = true
      dropZone.position.set(dropX, 0.048, dropZ)
      const scale = 0.72 + 0.45 * smooth((ball.y - 0.5) / 5.5)
      dropZone.scale.setScalar(scale)
      dropZone.material.opacity = 0.22 + 0.34 * smooth((ball.y - 0.45) / 1.4)
    } else {
      dropZone.visible = false
    }
  } else {
    dropZone.visible = false
  }

  // Preserve ball impact squash while feeding monotonic frame time into stadium ball telemetry
  // so 11v11 crowd surges and camera flashes fire accurately on shots and crosses.
  const ballHeld = Boolean(ownerRunner && (ownerRunner.holding || ownerRunner.throwing <= 0))
  const prevHasBall = stadiumMood.hasBall
  const prevBallX = stadiumMood.ballX
  const prevBallZ = stadiumMood.ballZ
  const prevBallVx = stadiumMood.ballVx
  const prevBallVz = stadiumMood.ballVz
  const prevBallSpeed = stadiumMood.ballSpeed
  const prevLastBallTime = stadiumMood.lastBallTime
  gameBall(ball, s.spin, impact, ballHeld)
  stadiumMood.hasBall = prevHasBall
  stadiumMood.ballX = prevBallX
  stadiumMood.ballZ = prevBallZ
  stadiumMood.ballVx = prevBallVx
  stadiumMood.ballVz = prevBallVz
  stadiumMood.ballSpeed = prevBallSpeed
  stadiumMood.lastBallTime = prevLastBallTime
  updateBallTelemetry(ball, time, ballHeld)
  grass(ball)
  moveLights(focus)

  const homeIdx = Number(m.away)
  const scorerTeam = s.scorer >= 0 ? m.players[s.scorer]?.team : undefined
  const scoringClub: 0 | 1 | undefined =
    goal >= 0 && scorerTeam !== undefined ? (scorerTeam === homeIdx ? 0 : 1) : undefined
  setScoringClub(scoringClub ?? null)

  const clockSec = Math.max(0, Math.floor(m.clock))
  if (clockSec !== lastClockSec) {
    lastClockSec = clockSec
    const mm = Math.floor(clockSec / 60)
    const ss = clockSec % 60
    cachedClockText = `${mm < 10 ? '0' : ''}${mm}:${ss < 10 ? '0' : ''}${ss}`
  }
  let jumbotronHomeGoals = m.stats[homeIdx].goals
  let jumbotronAwayGoals = m.stats[1 - homeIdx].goals
  if (replay && goal < 0) {
    const clipScorer = replayScorer >= 0 ? replayScorer : m.phase === 'goal' ? m.scoredBy : -1
    const clipScorerTeam =
      clipScorer >= 0
        ? m.players[clipScorer]?.team
        : goalBanner
          ? m.scoreLog.at(-1)?.team
          : undefined
    if (clipScorerTeam !== undefined) {
      if (clipScorerTeam === homeIdx) {
        jumbotronHomeGoals = Math.max(0, jumbotronHomeGoals - 1)
      } else {
        jumbotronAwayGoals = Math.max(0, jumbotronAwayGoals - 1)
      }
    }
  }
  const scorerPlayer = s.scorer >= 0 ? m.players[s.scorer] : undefined
  const defaultGoalBanner = scorerPlayer ? `GOAL! · ${scorerPlayer.name.toUpperCase()}` : 'GOAL!'
  updateJumbotron(
    clubCodes?.[0] ?? 'HOM',
    clubCodes?.[1] ?? 'AWY',
    jumbotronHomeGoals,
    jumbotronAwayGoals,
    cachedClockText,
    goal >= 0 ? (goalBanner || defaultGoalBanner) : undefined,
  )

  const lateDrama =
    m.phase === 'play' &&
    m.clock >= 5100 &&
    Math.abs(m.stats[0].goals - m.stats[1].goals) <= 1
      ? cap((m.clock - 5100) / 300, 0.25, 1)
      : 0
  setLateDrama(lateDrama)

  const ripple = goal > 0 ? goal - 0.05 : -1
  hitOpt.age = ripple
  hitOpt.y = s.hit.y
  hitOpt.z = s.hit.z
  hitOpt.depth = ripple > 0 ? 0.37 * Math.exp(-ripple * 4) : 0
  hitOpt.end = goal >= 0 ? (s.side < 0 ? -1 : 1) : undefined
  hitOpt.scoringTeam = scoringClub
  filmOpt.bars = 0
  filmOpt.fade = cam.fade
  filmOpt.aperture = cam.aperture
  render(time, focus, zero, filmOpt)

  markerPos.copy(s.runners[m.control].at).setY(2.04)
  return screen(markerPos)
}

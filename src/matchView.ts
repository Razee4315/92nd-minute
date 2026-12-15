import * as T from 'three'
import { Vector3 as V } from 'three'
import { squad, byNumber, gameBall, screen, referee, showCard } from './arena'
import { scene, moveLights, camera, mesh, box } from './stage'
import { net } from './stadium'
import { render, quality } from './lens'
import { indicators, liveTrail } from './indicators'
import { smooth } from './play'
import { booking, type Match, type Input } from './match'
import type { LivePose, GoalkeepingPose } from './liveMotion'
import { slideSpray } from './slideSpray'
import { cutGrass } from './grass'
import { createEmptyFrame, interpolateFrame, type Frame } from './replayMotion'
import {
  createCameraRig,
  resetCameraRig,
  updateCameraRig,
  type Angle,
  type CameraInput,
} from './cameraRig'

export type { Frame, Angle }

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
const grass = cutGrass()
const noMotion =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }

const frustum = new T.Frustum()
const projection = new T.Matrix4()
const boxTest = new T.Sphere(new V(), 2.85)
const zero = new V()
const idleDir = new V(1, 0, 0)
const aimDir = new V()
const markerPos = new V()

const rig = createCameraRig()
const cachedNumbers: number[] = []
const cachedActors: ((typeof squad)[number] | undefined)[] = []
const wasLight = new Uint8Array(32)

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
const hitOpt = { age: -1, y: 0, z: 0, depth: 0 }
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
}

export function resetPitchEffects() {
  spot.visible = false
  slideSpray()
  grass()
  resetCameraRig(rig)
  wasLight.fill(0)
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

export function drawMatch(m: Match, s: Frame, angle: Angle, input: Input, replay = false) {
  const { ball, time, goal } = s
  const foul = !replay ? m.incident : null

  camInput.frame = s
  camInput.angle = angle
  camInput.aspect = camera.aspect
  camInput.replay = replay
  camInput.reducedMotion = noMotion.matches
  camInput.phase = m.phase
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
  const baseLightDistSq = quality === 0 ? 200 : quality === 1 ? 680 : 2600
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
    livePose.celebrationStyle = m.celebrationStyle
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
    referee(-1.3, refPose)
  }

  slideSpray(noMotion.matches ? undefined : s)

  const show = m.live && !replay
  const ours = show && m.holder?.team === 0 && !m.keeperAI
  let direction = idleDir
  let kickoffId = -1
  if (show) {
    direction = m.aimDirection(input)
    kickoffId =
      ours && m.phase === 'restart' && m.restart === 'Kick-off' ? m.kickoffTarget(m.active) : -1
    if (kickoffId >= 0) {
      aimDir.copy(m.players[kickoffId].pos).sub(ball).setY(0).normalize()
      direction = aimDir
    }
    if (m.charge >= 0) {
      aimDir.set((m.dir(0) > 0 ? 105 : 0) - m.active.pos.x, 0, m.aim - m.active.pos.z).normalize()
      direction = aimDir
    }
  }
  indicators(ours ? ball : m.active.pos, direction, -1, null, time, m.active.pos, !show)
  liveTrail(ball, s.velocity, s.trailAge)

  spot.visible = show && ours && !m.pending && m.charge < 0
  if (spot.visible) {
    const id = kickoffId >= 0 ? kickoffId : m.receiver(m.active, direction)
    if (id !== -1) spot.position.copy(m.players[id].pos).y = 0.053
    else spot.visible = false
  }

  const ownerRunner = s.owner >= 0 ? s.runners[s.owner] : undefined
  gameBall(
    ball,
    s.spin,
    impact,
    Boolean(ownerRunner && (ownerRunner.holding || ownerRunner.throwing <= 0)),
  )
  grass(ball)
  moveLights(focus)

  const ripple = goal > 0 ? goal - 0.05 : -1
  hitOpt.age = ripple
  hitOpt.y = s.hit.y
  hitOpt.z = s.hit.z
  hitOpt.depth = ripple > 0 ? 0.37 * Math.exp(-ripple * 4) : 0
  filmOpt.bars = 0
  filmOpt.fade = cam.fade
  filmOpt.aperture = cam.aperture
  render(time, focus, zero, filmOpt)

  markerPos.copy(s.runners[m.control].at).setY(2.04)
  return screen(markerPos)
}

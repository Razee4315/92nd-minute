import * as T from 'three'
import { Vector3 as V } from 'three'
import { squad, byNumber, gameBall, screen, referee, showCard, smallScreen } from './arena'
import { daylight, mobileGpu, scene, moveLights, camera, mesh, box } from './stage'
import {
  setLateDrama,
  setScoringClub,
  updateJumbotron,
  type NetHit,
} from './stadium'
import { calmStands, stadiumMood, stadiumUniforms, updateBallTelemetry } from './stadiumAtmosphere'
import { RESERVE_NUMBERS } from './rosterIdentities'
import { render, quality } from './lens'
import { indicators, liveTrail, resetIndicators, type TrailStyle } from './indicators'
import { drawFlightGuide } from './flightGuide'
import { playerHeight, smooth, throwCenter, throwLoad } from './play'
import { sweet } from './freekick'
import { gloveDepth, gloveReach } from './gripSurface'
import type { Match, Input } from './match'
import { cardArm, cardUp, gazeOf } from './foulScene'
import { drawAssistants } from './officials'
import type { Performance, Reaction } from './gestures'
import type { LivePose, GoalkeepingPose } from './liveMotion'
import { clearTurfBursts, emitTurfBurst, slideSpray } from './slideSpray'
import { cutGrass } from './grass'
import { clearEndFence } from './ground'
import { feel } from './weather'
import { kneesFrom, kneesTo } from './moments'
import { clearPrints, tread } from './weatherView'
import { createEmptyFrame, interpolateFrame, type Frame } from './replayMotion'
import { PoseTape } from './poseTape'
import type { ReviewFlag, ReviewView } from './review'
import {
  createCameraRig,
  goalVersions,
  resetCameraRig,
  updateCameraRig,
  type Angle,
  type CameraInput,
  type ReplayAngle,
} from './cameraRig'

export type { Frame, Angle, ReplayAngle }
export { goalSceneLength } from './cameraRig'
export { gasp } from './stadiumAtmosphere'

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
  /** The opponent close enough to lean on. */
  rival?: V
}
type Cycle2CameraInput = CameraInput & {
  replayScorer?: number
  replayFocusZ?: number
}

const cap = T.MathUtils.clamp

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
// Four fixed notches mark the first bounce. A second line contracts toward
// them on approach. One quad, no extra texture fetches or geometry uploads.
const dropUniforms = {
  remaining: { value: 1 }, fade: { value: 1 }, snow: { value: 0 },
}
const dropZone = mesh(new T.PlaneGeometry(3.4, 3.4), new T.ShaderMaterial({
  uniforms: dropUniforms, transparent: true, depthWrite: false,
  vertexShader: `
    varying vec2 flatPos;
    void main(){
      flatPos = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    varying vec2 flatPos;
    uniform float remaining, fade, snow;
    void main(){
      vec2 p = abs(flatPos);
      float r = length(p);
      float aa = max(.01, .54 * fwidth(r));
      float timer = abs(r - (.53 + .85 * remaining)) - .045;
      float d = max(abs(r - .51) - .07, min(p.x, p.y) - .25);
      float mark = min(d, timer);
      float stroke = 1. - smoothstep(-aa, aa, mark);
      float edge = 1. - smoothstep(-aa, aa, mark - .055);
      vec3 deep = vec3(.023, .065, .13);
      vec3 light = mix(vec3(1., .82, .25), vec3(.91, 1., 1.), smoothstep(.23, .68, remaining));
      gl_FragColor = vec4(mix(deep, light, mix(stroke, 1. - stroke, snow)),
        fade * (.46 * edge + .51 * stroke));
      #include <colorspace_fragment>
    }`,
}))
dropZone.rotation.x = -Math.PI / 2
dropZone.visible = false
// Offside, drawn on the pitch: where the last man stood when the ball was played, and where he was.
const offsideMark = (color: number, high: number) => {
  const strip = mesh(
    new T.PlaneGeometry(0.12, 68),
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }),
  )
  strip.rotation.x = -Math.PI / 2
  strip.position.y = high
  strip.renderOrder = 3
  strip.visible = false
  return strip
}
const lastManLine = offsideMark(0x56c2e0, 0.05)
const strayLine = offsideMark(0xe5482f, 0.054)
const grass = cutGrass()
const noMotion =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }
const coarsePointer =
  typeof matchMedia === 'function'
    ? matchMedia('(any-pointer: coarse)')
    : { matches: false }

const reactions = new Set<string>(['appeal', 'protest', 'calm', 'hurt', 'warn', 'disbelief', 'dismiss'])
const isReaction = (act: string): act is Reaction => reactions.has(act)
/** Gestures that end on somebody else. */
const reaches = new Set<Performance>(['pat', 'pull', 'help', 'helped'])
const touchAt = new V()
const gaze = new V()
const frustum = new T.Frustum()
const projection = new T.Matrix4()
const boxTest = new T.Sphere(new V(), 2.85)
/** Is somebody standing here on screen? */
const inView = (at: V) => {
  boxTest.center.set(at.x, 1, at.z)
  return frustum.intersectsSphere(boxTest)
}
const nobody: Match['assistants'] = []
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
const tape = new PoseTape()
export function recordPoses(frame: Frame) { tape.record(frame, cachedActors, referee) }
export function endReview() { tape.finish() }
const wasLight = new Uint8Array(32)
// Dirt picked up by sliding and falling, on top of what everyone gathers over a match.
// By number, so that it stays with the man through the break and does not pass to whoever comes on for him.
const grime = new Map<number, number>()
/** How far the match had gone when each man came on. */
const cameOn = new Map<number, number>()
let lastGrimeTime = -1
// When the keeper who has just been beaten was back on his feet, or -1.
let beatenSince = -1
// The last blow the whole ground felt: off the frame, or into the net.
let joltAt = -9
let joltPower = 0
let joltDue = 0
/** The camera feels this one with everyone else. 0 to 1. */
export function jolt(power: number) {
  joltDue = Math.max(joltDue, power)
}
let picturedGoal = -1
let goalPictures = -1
/** Which of its pictures a goal gets, settled when it goes in. No two in a row are shown alike. */
export function goalVersion(m: Match) {
  const n = m.scoreLog.length
  if (n === picturedGoal) return goalPictures
  picturedGoal = n
  let next = Math.floor(Math.abs(m.strikeAt * 7 + m.scoredBy * 3)) % goalVersions
  if (next === goalPictures) next = (next + 1) % goalVersions
  // Against you, more often than not we look at the keeper who has let it in.
  if (m.scoreLog.at(-1)?.team === 1 && next === goalVersions - 1 && goalPictures !== 1) next = 1
  return (goalPictures = next)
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

/** Fresh kits, before a match and never in the middle of one. */
export function cleanKits() {
  grime.clear()
  cameOn.clear()
  for (const actor of squad) actor.setDust(0)
}
export function resetPitchEffects() {
  endReview()
  resetIndicators()
  spot.visible = false
  dropZone.visible = false
  slideSpray()
  clearTurfBursts()
  clearPrints()
  grass()
  resetCameraRig(rig)
  wasLight.fill(0)
  lastGrimeTime = -1
  beatenSince = picturedGoal = goalPictures = -1
  joltAt = -9
  joltPower = joltDue = 0
  lastManLine.visible = strayLine.visible = false
  calmStands()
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
  frame.cue = undefined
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
  frame.seed = m.scoreLog.length * 3.1 + m.half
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
    r.tap = p === holder && !p.holding && m.phase === 'play' && !m.pending
      ? m.nextTap > m.touchAt ? now - (now - m.touchAt < m.nextTap - now ? m.touchAt : m.nextTap) : 9
      : undefined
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
    r.strikePlan = p.strikePlan
    r.kickFoot = p.kickFoot
    r.header = p.header
    r.stagger = p.stun
    const cp = p as Cycle2Footballer
    const cr = r as Cycle2RunnerFrame
    cr.shieldSide = cp.shieldSide ?? 0
    cr.strikeHeight = cp.strikeHeight ?? 0
    const felt = now - p.moodAt
    r.mood = p.mood
    r.moodFor = p.moodFor
    r.moodAge = p.mood && felt >= 0 && felt < p.moodFor ? felt : -1
    const taken = now - p.claimAt, blocked = now - p.blockAt
    r.claim = p.claim
    r.claiming = p.claim && taken > -0.6 && taken < 0.6 ? taken : -9
    // An opponent can cut out a pass before the simulation names him
    // as the closest receiver. Start his reach during the approach. This
    // is a prediction for the pose only and confers no right to the ball.
    if (r.claiming === -9 && !holder && p.role && !m.shot && m.phase === 'play' &&
        !p.slide && !p.fall && !p.sentOff && p.i !== m.lastTouch && p.stun < 0.06 &&
        r.kicking > .14 && frame.ball.y < .85) {
      const x = frame.ball.x - p.pos.x, z = frame.ball.z - p.pos.z
      const d2 = x * x + z * z
      if (d2 < 15) {
        const vx = frame.velocity.x - p.vel.x, vz = frame.velocity.z - p.vel.z
        const v2 = vx * vx + vz * vz, closing = -(x * vx + z * vz)
        if (closing > 0 && v2 > 0.8) {
          const miss2 = Math.max(0, d2 - closing * closing / v2)
          const t = (closing - Math.sqrt(v2 * Math.max(0, 0.46 ** 2 - miss2))) / v2
          const y = frame.ball.y + frame.velocity.y * t - 4.905 * t * t
          if (t > 0 && t < .17 && miss2 < .72 ** 2 && y < .54 &&
              (x + vx * t) * p.face.x + (z + vz * t) * p.face.z > -.20) {
            r.claim = 'foot'
            r.claiming = -t
          }
        }
      }
    }
    r.blocking = blocked > -0.4 && blocked < 0.6 ? blocked : -9
    r.blockSide = p.blockSide
    r.headLost = p.headLost
    r.slideAside = p.slideAside
    r.windup = p.windup
    r.diveDue = p.diveDue
    r.diveFull = p.diveFull
    r.saveContact = m.savedAt === now && m.lastTouch === p.i
  }
  return frame
}

export function interpolate(a: Frame, b: Frame, t: number, out?: Frame): Frame {
  tape.seek(a, b, t)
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

// Where each man is drawn. In a challenge the match lets two of them share a spot; the picture may not.
const drawAt = Array.from({ length: 22 }, () => new V())
const aside = Array.from({ length: 22 }, () => new V())
const asideWant = Array.from({ length: 22 }, () => new V())
let asideTime = -1
// The opponent within arm's reach of each man, or -1, and how far off he is.
const rivals = new Int8Array(22).fill(-1)
const rivalAway = new Float32Array(22)
function meetRival(i: number, j: number, d2: number) {
  if (d2 >= rivalAway[i]) return
  rivalAway[i] = d2
  rivals[i] = j
}
function keepApart({ runners, time, owner }: Frame, on: number) {
  rivals.fill(-1)
  rivalAway.fill(1.69)
  const dt = time - asideTime
  asideTime = time
  const blend = dt < 0 || dt > 0.25 ? 1 : 1 - Math.exp(-dt * 16)
  for (let i = 0; i < runners.length; i++) asideWant[i].set(0, 0, 0)
  if (on)
    for (let i = 0; i < runners.length; i++) {
      const a = runners[i]
      if (a.sentOff || a.fall > 0) continue
      for (let j = i + 1; j < runners.length; j++) {
        const b = runners[j]
        const x = a.at.x - b.at.x, z = a.at.z - b.at.z
        const d2 = x * x + z * z
        if (d2 > 1.69 || b.sentOff || b.fall > 0) continue
        if (a.slide > 0 || b.slide > 0) {
          // The man on the ground lies where he lies. Whoever is on his feet goes round his legs.
          if (a.slide > 0 && b.slide > 0) continue
          if (a.slide > 0) clearLegs(a, b, asideWant[j])
          else clearLegs(b, a, asideWant[i])
          continue
        }
        if ((i < 11) !== (j < 11)) {
          meetRival(i, j, d2)
          meetRival(j, i, d2)
          // Robbed, he goes past the leg that is still stretched out, on the side he is stumbling to anyway.
          if (a.tackle > 0.02 && b.stagger > 0.01) clearLegs(a, b, asideWant[j], 0.7)
          else if (b.tackle > 0.02 && a.stagger > 0.01) clearLegs(b, a, asideWant[i], 0.7)
        }
        // After a header both come down with their trunks bent forward, and that takes more room.
        const aloft = Math.abs(a.header) < 0.6 && Math.abs(b.header) < 0.6
        const room = 0.7 + (aloft ? 0.2 * smooth(Math.max(a.header, b.header) / 0.12) : 0)
        if (d2 > room * room) continue
        const d = Math.sqrt(d2)
        // Face to face they need less room than shoulder to shoulder.
        const by = Math.min(0.34, room - d)
        const nx = d > 0.02 ? x / d : Math.cos(a.heading), nz = d > 0.02 ? z / d : -Math.sin(a.heading)
        // Whoever is on the ball stays with it, and so does a man in the middle of his kick or header.
        const firm = (r: Runner, k: number) => k === owner || Math.abs(r.kicking) < 0.25 || Math.abs(r.header) < 0.2 ? 0.25 : 1
        let fa = firm(a, i) * Math.max(0.001, freeToMove(a, i === owner))
        let fb = firm(b, j) * Math.max(0.001, freeToMove(b, j === owner))
        if (Math.abs(a.header) < 0.45 && Math.abs(b.header) < 0.45 && Math.abs(a.header - b.header) > 0.02) {
          // Two in the air: the ball is on one brow, so only the man who comes late gives way.
          if (a.header > b.header) fa = 0
          else fb = 0
        }
        asideWant[i].x += (nx * by * fa) / (fa + fb)
        asideWant[i].z += (nz * by * fa) / (fa + fb)
        asideWant[j].x -= (nx * by * fb) / (fa + fb)
        asideWant[j].z -= (nz * by * fb) / (fa + fb)
      }
    }
  for (let i = 0; i < runners.length; i++) {
    aside[i].lerp(asideWant[i].clampLength(0, 0.5), blend)
    if (aside[i].lengthSq() < 1e-6) aside[i].set(0, 0, 0)
    drawAt[i].copy(runners[i].at).addScaledVector(aside[i], freeToMove(runners[i], i === owner))
  }
}
type Runner = Frame['runners'][number]
// A visual nudge for a nearby shoulder must leave the boot, knee or
// forehead at its physical contact point. Give way over the approach,
// then ease the two players apart again through the follow-through.
function freeToMove(r: Runner, owner: boolean) {
  const due = Math.min(Math.abs(r.kicking), Math.abs(r.header),
    owner || r.claiming < 0 ? Math.abs(r.claiming) : 9, Math.abs(r.distribute), Math.abs(r.throwing))
  return due < .115 ? smooth((due - .016) / .099) : 1
}
/** Moves `man` off the line from a slider's hips to his boot, by as much as he stands inside it. */
function clearLegs(slider: Runner, man: Runner, want: V, wide = 0.46) {
  const fx = Math.sin(slider.heading), fz = Math.cos(slider.heading)
  const x = man.at.x - slider.at.x, z = man.at.z - slider.at.z
  const along = cap(x * fx + z * fz, -0.35, 0.85)
  let nx = x - fx * along, nz = z - fz * along
  let d = Math.hypot(nx, nz)
  if (d > wide) return
  if (d < 0.03) {
    // Right on the line: to the side he is running to anyway.
    const side = man.vel.x * fz - man.vel.z * fx < 0 ? -1 : 1
    nx = fz * side
    nz = -fx * side
    d = 1
  }
  const by = Math.min(0.5, wide - (d === 1 ? 0 : d))
  want.x += (nx / d) * by
  want.z += (nz / d) * by
}
const palm = new V()
const elbow = new V()
const handBall = new V()
const facing = new V()
/** Keep the displayed ball centred on the throwing glove through the windup. */
function inHand(r: Runner | undefined, ball: V) {
  if (r && r.throwing < 0 && r.throwing > -0.46) {
    facing.set(Math.sin(r.heading), 0, Math.cos(r.heading))
    return throwLoad(handBall.copy(ball), facing, playerHeight(r.number) / 1.821, r.throwing)
  }
  if (!r || !r.holding || r.distribute < -r.windup - 0.01 || r.distribute > 0) return ball
  const { group } = byNumber.get(r.number)!
  const hand = group.getObjectByName('_R_Hand')
  if (!hand) return ball
  hand.updateWorldMatrix(true, false)
  palm.setFromMatrixPosition(hand.matrixWorld)
  // The local X axis follows the fingers. Local Y faces out of the
  // palm. Follow both while the keeper turns his wrist to distribute.
  elbow.setFromMatrixColumn(hand.matrixWorld, 0).normalize()
  facing.setFromMatrixColumn(hand.matrixWorld, 1).normalize()
  handBall.copy(palm).addScaledVector(elbow, gloveReach).addScaledVector(facing, gloveDepth)
  handBall.y = Math.max(0.11, handBall.y)
  return handBall.lerp(ball, 1 - smooth((r.distribute + r.windup + 0.01) / 0.066) * (1 - smooth((r.distribute + 0.035) / 0.035)))
}
/** The assistant whose flag this is: the one signalling, or the nearer. */
function flagMan(m: Match, x: number) {
  const [a, b] = m.assistants
  if (a.flag !== 'down') return a.pos
  if (b.flag !== 'down') return b.pos
  return Math.abs(a.pos.x - x) < Math.abs(b.pos.x - x) ? a.pos : b.pos
}
/** Two lines across the pitch say who strayed and by how much, from the flag until play is about to go on. */
function drawOffside(m: Match, dead: Match['dead'], replay: boolean, snowy: boolean, flag?: ReviewFlag) {
  const call = m.offsideCall
  let shown = flag ? 1 : 0
  if (call && !replay && m.restart === 'Offside') {
    if (dead) shown = smooth((dead.age - 0.1) / 0.25)
    else if (m.phase === 'restart') shown = 1 - smooth((m.timer - 1.3) / 0.6)
  }
  lastManLine.visible = strayLine.visible = shown > 0.01
  if (!lastManLine.visible || (!flag && !call)) return
  lastManLine.position.x = flag?.line ?? call!.line
  // Where he was when the ball was played, not where he had got to when he touched it.
  strayLine.position.x = flag?.runner ?? call!.line + m.dir(m.players[call!.i].team) * call!.by
  lastManLine.material.color.setHex(snowy ? 0x0d5f8a : 0x56c2e0)
  lastManLine.material.opacity = strayLine.material.opacity = 0.88 * shown
}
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
  review?: ReviewView,
) {
  const { ball, time, goal } = s
  const foul = !replay ? m.incident : null
  const dead = !replay ? m.dead : null
  // A foul and a dead ball are staged alike: everyone has a part.
  const scenery = foul ?? dead
  if (!daylight.value) {
    // Check the frame, including in a replay. A man who came on as a
    // substitute shouldn't still be sitting in the technical area.
    let seats = 31
    for (let i = 0; i < 11; i++) {
      const n = RESERVE_NUMBERS.indexOf(s.runners[i].number as typeof RESERVE_NUMBERS[number])
      if (n >= 0) seats &= ~(1 << n)
    }
    stadiumUniforms.available.value.set(m.away ? 31 : seats, m.away ? seats : 31)
  }

  camInput.frame = s
  camInput.angle = angle
  camInput.aspect = camera.aspect
  camInput.replay = replay
  camInput.replayAngle = replay ? replayAngle : 'Director'
  camInput.review = replay ? review : undefined
  const cCamInput = camInput as Cycle2CameraInput
  cCamInput.replayScorer = replay ? replayScorer : -1
  cCamInput.replayFocusZ = replay ? replayFocusZ : undefined
  camInput.reducedMotion = noMotion.matches
  camInput.phase = m.pending?.fromSet && !replay ? 'restart' : m.phase
  camInput.restart = m.restart
  camInput.penalty = m.restart === 'Penalty' && !m.auto && !replay ? (m.duel ? 'save' : 'score') : undefined
  camInput.live = m.live
  camInput.open = daylight.value
  camInput.small = smallScreen()
  camInput.control = m.control
  camInput.receiver = !m.auto && !replay && !scenery && m.phase === 'play'
    ? (m.pending && m.owner === m.control && !m.shot) || m.receiving ? m.target : input.offer ?? -1
    : -1
  camInput.charge = m.charge
  camInput.aim = m.aim
  camInput.keeperAI = m.keeperAI
  camInput.held = m.held
  camInput.pendingPunt = Boolean(m.pending?.punt)
  camInput.attackDir0 = m.dir(0)
  camInput.ownerTeamDir = s.owner >= 0 ? m.dir(m.players[s.owner].team) : 0
  camInput.celebrationRun = m.celebrationRun
  camInput.incident = foul
  camInput.dead = dead
  camInput.flag = dead ? flagMan(m, dead.x) : undefined
  camInput.goalVersion = goal >= 0 && !replay ? goalVersion(m) : 0
  camInput.strikeAt = m.strikeAt
  camInput.strikePower = m.lastStrikePower
  camInput.impactAt = m.impactAt
  camInput.impactPower = m.impactPower
  if (joltDue) {
    joltAt = time
    joltPower = joltDue
    joltDue = 0
  }
  camInput.joltAt = joltAt
  camInput.joltPower = joltPower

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
  clearEndFence(eye.x)

  // Scale LOD distance by FOV so light animation tracks screen-space player height consistently on phones.
  const fovScale = Math.tan((camera.fov * Math.PI) / 360) / REF_TAN_HALF_FOV
  const fovScaleSq = fovScale * fovScale
  const baseLightDistSq = quality === 0 ? 150 : quality === 1 ? (mobileGpu ? 340 : 540) : 2200
  const lightEnterSq = baseLightDistSq * 1.14
  const lightExitSq = baseLightDistSq * 0.86

  const hero = s.runners[s.scorer]
  keepApart(s, foul || goal >= 0 ? 0 : 1)
  const scoreboardTeam = s.scorer < 0 ? -1 : m.players[s.scorer].team
  const victimTeam = foul ? m.players[foul.victim].team : -1

  for (let i = 0; i < squad.length; i++) squad[i].group.visible = false

  const runners = s.runners
  const grimeStep = lastGrimeTime < 0 ? 0 : cap(time - lastGrimeTime, 0, 0.1)
  if (!replay) lastGrimeTime = time
  const worn = cap((m.half - 1 + m.elapsed / Math.max(1, m.minutes * 30)) / 2, 0, 1)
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

    if (!replay && !cameOn.has(r.number)) cameOn.set(r.number, cameOn.size < 22 ? 0 : worn)
    boxTest.center.set(r.at.x, 1, r.at.z)
    const visible = frustum.intersectsSphere(boxTest)
    actor.group.visible = visible
    const nearShot = !replay && !scenery && goal < 0 && m.players[i].role &&
      (m.shot || m.pending) && r.at.distanceToSquared(ball) < 36
    if (!visible && !nearShot) continue
    if (replay && tape.show(i, actor.pose)) continue

    const p = m.players[i]
    // Once he is back on his feet a dead ball finds the keeper as free to react as anyone.
    let keeper = !foul && p.role === 0 && (i !== s.owner || r.holding) && (!dead || r.recovery >= 0 || Math.abs(r.dive) > 0.02)
    // Beaten, he gets up as a man who has let one in, not as a goalkeeper waiting for the next.
    let beaten = 0
    if (p.role === 0 && goal > 0.7 && p.team !== scoreboardTeam && r.recovery < 0 && Math.abs(r.dive) < 0.02 && r.height > 0.9) {
      if (beatenSince < 0 || time < beatenSince) beatenSince = time
      beaten = smooth((time - beatenSince) / 0.6)
      keeper = false
    } else if (goal < 0.7) beatenSince = -1
    const lost = goal > 0 && p.team !== scoreboardTeam && !keeper
    const cheer = goal > 0.25 && p.team === scoreboardTeam && (p.role !== 0 || i === s.scorer)

    let reaction: LivePose['reaction']
    let reactionTime = 0
    let perform: LivePose['perform']
    let performTime = 0
    livePose.touch = undefined
    livePose.zeal = 1
    const part = scenery?.parts[i]
    if (part) {
      const { act, since } = part.now
      livePose.zeal = part.zeal
      if (isReaction(act)) {
        reaction = act
        reactionTime = since
      } else if (act) {
        perform = act
        performTime = since
      }
      if (part.touch >= 0 && perform && reaches.has(perform)) {
        const other = runners[part.touch].at
        if (r.at.distanceToSquared(other) > 1.9) perform = perform === 'helped' ? perform : undefined
        else {
          // Hand in hand on the way up, otherwise on his shoulder.
          const joined = perform === 'help' || perform === 'helped'
          livePose.touch = joined
            ? touchAt.lerpVectors(r.at, other, 0.5).setY(0.62 + 0.42 * smooth((scenery!.age - scenery!.up) / 0.9))
            : touchAt.lerpVectors(other, r.at, 0.16).setY(1.45)
        }
      }
    }

    if (cheer && hero && i !== s.scorer && r.at.distanceToSquared(hero.at) < 3.2) {
      // What a team-mate's hands go round: the scorer himself, at the height of his shoulders.
      const kneels = s.celebrationStyle === 3 ? smooth((goal - kneesFrom) / 0.32) * (1 - smooth((goal - kneesTo) / 0.45)) : 0
      livePose.touch = touchAt.copy(hero.at).setY(((1.38 - 0.5 * kneels) * playerHeight(hero.number)) / 1.821)
    }

    if (!reaction && !perform && r.moodAge >= 0 && r.mood && !cheer && !r.holding && !r.slide && !r.fall && i !== s.owner &&
        r.pace < 5.5 && absKick > 0.5 && Math.abs(r.header) > 0.55) {
      perform = r.mood
      performTime = r.moodAge
      livePose.zeal = 0.85 + 0.3 * Math.abs(Math.sin(i * 7.3 + r.moodFor * 9.1))
    }
    const emoteOn =
      s.emotePlayer === i && s.emoteAge >= 0 && s.emoteAge < 1.35 && !perform && !reaction
        ? 1 - smooth((s.emoteAge - 0.85) / 0.5)
        : 0

    const featured =
      Boolean(reaction || perform) ||
      cheer ||
      keeper ||
      i === m.control ||
      i === s.owner ||
      i === s.scorer ||
      r.fall > 0 ||
      r.slide > 0 ||
      absKick < 0.35 ||
      Math.abs(r.header) < 0.55 ||
      r.trap > 0.01 ||
      emoteOn > 0.01 ||
      Math.abs(r.throwing) < 0.35 ||
      Math.abs(r.distribute) < 0.6 ||
      r.claiming > -9 ||
      r.blocking > -9

    let isLight = false
    if (!featured) {
      const effDistSq = eye.distanceToSquared(r.at) * fovScaleSq
      if (!replay || effDistSq > 420) {
        const threshold = wasLight[i] ? lightExitSq : lightEnterSq
        isLight = effDistSq > threshold
      }
    }
    wasLight[i] = isLight ? 1 : 0

    if (feel[m.surface].soil) {
      const dirt = grime.get(r.number) ?? 0
      if (!replay && grimeStep > 0 && (r.slide > 0 || r.fall > 0)) grime.set(r.number, Math.min(0.55, dirt + grimeStep * 0.35))
      actor.setDust(Math.min(0.95, 0.12 + 0.4 * Math.max(0, worn - (cameOn.get(r.number) ?? 0)) + dirt))
    }

    livePose.at = drawAt[i]
    livePose.heading = r.heading
    livePose.pace = r.pace
    livePose.cycle = r.cycle
    livePose.tap = r.tap
    livePose.bank = r.bank
    livePose.kicking = r.kicking
    livePose.throwing = r.throwing
    livePose.distribute = r.distribute
    livePose.slide = r.slide
    livePose.fall = r.fall
    livePose.holding = r.holding
    livePose.saveContact = r.saveContact
    livePose.wall = r.wall
    livePose.jockey = r.jockey
    livePose.shield = r.shield
    livePose.trap = r.trap
    livePose.trapHeight = r.trapHeight
    livePose.kickStyle = r.kickStyle
    livePose.strikePlan = r.strikePlan
    livePose.kickFoot = r.kickFoot
    livePose.header = r.header
    livePose.claim = r.claim
    livePose.claiming = r.claiming
    livePose.blocking = r.blocking
    livePose.blockSide = r.blockSide
    livePose.headLost = r.headLost
    livePose.slideAside = r.slideAside
    livePose.windup = r.windup
    livePose.stagger = r.stagger
    const cr = r as Cycle2RunnerFrame
    const cPose = livePose as Cycle2LivePose
    cPose.shieldSide = cr.shieldSide ?? 0
    cPose.strikeHeight = cr.strikeHeight ?? 0
    // Shoulders and elbows only matter round the ball.
    const rival = rivals[i]
    cPose.rival = rival >= 0 && !scenery && !isLight && r.at.distanceToSquared(ball) < 30 ? drawAt[rival] : undefined
    livePose.reaction = reaction
    livePose.reactionTime = reactionTime
    livePose.clock = time
    livePose.perform = perform
    livePose.relaxed = Boolean(scenery)
    livePose.seed = s.seed
    livePose.performTime = performTime
    livePose.watch = scenery && part
      ? gazeOf(scenery, part.now.look, runners, s.official.at, r.at, gaze)
      : cheer
        ? i === s.scorer
          ? undefined
          : hero?.at
        : ball
    livePose.velocity = livePose.watch === ball && s.owner < 0 ? s.velocity : undefined
    livePose.idle = 1 - smooth(r.pace / 2.9)
    livePose.lead = goal >= 0 ? i === s.scorer : i === s.owner
    livePose.shotLoad = !replay && i === s.owner && m.charge >= 0 ? m.power : 0
    livePose.approach = !replay && s.owner < 0 && (i === m.target || (i === m.control && m.receiving)) ? 1 : 0
    livePose.celebrationStyle = s.celebrationStyle
    livePose.frustrated = s.emoteKind === 1 ? emoteOn : 0
    livePose.relief = s.emoteKind === 2 ? emoteOn : 0
    livePose.light = isLight
    // Beyond the action and only a few millimetres tall: a slow phone may skip every other pose.
    livePose.far = isLight && quality < 2 && eye.distanceToSquared(r.at) * fovScaleSq > (quality ? 900 : 760)
    livePose.ballTarget = r.holding ? ball : undefined
    if (keeper) {
      gkPose.dive = r.dive
      gkPose.height = r.height
      gkPose.recovery = r.recovery
      gkPose.due = r.diveDue
      gkPose.full = r.diveFull
      livePose.goalkeeping = gkPose
    } else {
      livePose.goalkeeping = undefined
    }
    livePose.load = r.tackle
    livePose.defeat = !lost ? 0 : p.role ? smooth((goal - 0.18 - (i % 4) * 0.09) / 0.66) : beaten
    livePose.celebrate = cheer
      ? Math.max(0, goal - 0.25 - (i === s.scorer ? 0 : 0.1 * (i % 4)))
      : undefined

    actor(-1.3, livePose, replay)
    if (!replay) m.deflectors[i] = nearShot ? actor.deflector.track(time, r.at) : undefined
    if (!replay) tread(i, r.at, r.heading, actor.pose.feet, r.pace, r.slide > 0, time)
  }

  const official = s.official
  boxTest.center.set(official.at.x, 1, official.at.z)
  referee.group.visible = frustum.intersectsSphere(boxTest)
  if (referee.group.visible && !(replay && tape.show(runners.length, referee.pose))) {
    const signal = foul ? cardArm(foul.card, foul.age) : 0
    showCard(foul && signal > 0.4 ? cardUp(foul.card, foul.age + 0.3) : null)
    const doing = scenery?.official.now
    // His arm stays up until an indirect kick has been taken.
    const indirect = !scenery && !replay && m.restart === 'Offside' && (m.phase === 'restart' || m.pending?.fromSet === 'Offside')

    refPose.at = official.at
    refPose.heading = official.heading
    refPose.pace = official.pace
    refPose.cycle = official.cycle
    refPose.signal = signal
    refPose.reaction = doing && isReaction(doing.act) ? doing.act : undefined
    refPose.reactionTime = doing?.since ?? 0
    refPose.relaxed = Boolean(scenery)
    refPose.zeal = scenery?.official.zeal
    refPose.perform = doing && doing.act && !isReaction(doing.act) ? doing.act : indirect ? 'armup' : undefined
    refPose.performTime = doing?.since ?? (indirect ? 2 + m.timer : 0)
    refPose.clock = time
    refPose.idle = 1 - smooth(official.pace / 3)
    refPose.watch = scenery && doing ? gazeOf(scenery, doing.look, runners, official.at, official.at, gaze) : ball
    refPose.light = quality === 0 && !scenery
    referee(-1.3, refPose, replay)
  }
  // Clips do not keep the assistants, so in a replay they are out of the picture.
  drawAssistants(replay ? nobody : m.assistants, time, ball, inView, quality === 0)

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
    if (m.surface !== 'grass' && freeAge === 0 && time > lastBurstFrameTime &&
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
      goal >= kneesFrom &&
      goal <= kneesTo &&
      time - lastKneeSprayTime >= 0.14
    ) {
      // Only while his knees really plough through it, not while he kneels there.
      const kneeFactor = smooth((goal - kneesFrom + 0.01) / 0.34) * smooth((hero.pace - 0.5) / 1.5)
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
  const checking = show && m.checkingToBall
  if (show) {
    const inputLen = Math.hypot(input.x, input.z)
    if (checking) {
      aimDir.subVectors(ball, m.active.pos).setY(0)
      if (aimDir.lengthSq() < .0225) aimDir.copy(m.active.face)
      else aimDir.normalize()
    } else if (inputLen > 0.15) {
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
    } else if (m.charge >= 0 && !checking) {
      aimDir.set((m.dir(0) > 0 ? 105 : 0) - m.active.pos.x, 0, m.aim - m.active.pos.z).normalize()
      direction = aimDir
    }
    if (ours && m.pending) {
      direction = aimDir.copy(m.pending.velocity).setY(0).normalize()
    }
  }
  // White marks vanish on snow, so they turn dark there.
  const snowy = feel[m.surface].weather === 'snow'
  drawOffside(m, dead, replay, snowy, review?.flag)
  let offside = false
  spot.visible = show && ours && !manualAim && m.owner === m.control && !m.pending && m.charge < 0
  if (spot.visible) {
    let id: number
    if (kickoffId >= 0) {
      id = kickoffId
    } else if (delivery) {
      cachedReceiverOwner = -1
      id = input.offer ?? m.receiver(m.active, direction, delivery.action, false, delivery.power)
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
      offside = m.wouldBeOffside(id)
      spot.material.color.setHex(offside ? (snowy ? 0xd97a00 : 0xffb84d) : snowy ? 0x0d3a6b : 0xf6faff)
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
      checking,
      suppressGroundArrow: Boolean(manualAim),
      charging: m.charge >= 0,
      chargePower: m.power,
      sweetSpot: m.charge >= 0 && sweet(m.power),
      spin: m.spin,
      restart: m.phase === 'restart' ? m.restart : m.pending?.fromSet ?? null,
      offside,
      snap: Boolean(m.pending) || checking,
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

  // The actual flight can bend away from the intended spot or be deflected.
  const aerialBall =
    show &&
    m.phase === 'play' &&
    s.owner < 0 &&
    !s.shot &&
    (ball.y > 0.62 || (Boolean(m.aerialSpot) && s.velocity.y > 2.0))
  if (aerialBall) {
    const { point, at } = m.landing
    const left = at - m.time
    if (left > 0 && left < 4.5 && point.x >= 0 && point.x <= 105 && Math.abs(point.z) <= 34) {
      dropZone.visible = true
      dropZone.position.set(point.x, 0.048, point.z)
      dropUniforms.remaining.value = smooth(left / 1.9)
      dropUniforms.fade.value = 0.9 * smooth(left / 0.19)
      dropUniforms.snow.value = Number(snowy)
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
  gameBall(inHand(ownerRunner, ball), s.spin, impact, ballHeld, s.velocity)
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

  const clockSec = Math.max(0, Math.floor(m.clock) + m.stoppageSeconds)
  if (clockSec !== lastClockSec) {
    lastClockSec = clockSec
    const mm = Math.floor(clockSec / 60)
    const ss = clockSec % 60
    cachedClockText = `${mm < 10 ? '0' : ''}${mm}:${ss < 10 ? '0' : ''}${ss}`
  }
  let jumbotronHomeGoals = m.stats[homeIdx].goals
  let jumbotronAwayGoals = m.stats[1 - homeIdx].goals
  if (replay && goal < 0 && (goalBanner || m.phase === 'goal')) {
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
  const defaultGoalBanner = scorerPlayer ? `Goal, ${scorerPlayer.name}` : 'Goal'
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

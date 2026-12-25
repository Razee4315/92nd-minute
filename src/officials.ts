import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, MathUtils, Mesh, MeshLambertMaterial, Quaternion as Q, Vector3 as V,
  type Object3D, type PerspectiveCamera, type Scene,
} from 'three'
import type { athlete } from './athlete'
import type { LivePose, Performance } from './liveMotion'
import { smooth } from './play'

// The two assistant referees and their flags. The arena enlists them for the full match only; in
// every other mode nothing here draws anything. The match moves them, this file shows them.

/** An assistant referee as the match keeps him. Number 0 has the far line, number 1 the near one. */
export type Assistant = {
  pos: V
  vel: V
  face: V
  cycle: number
  /** What the flag says, and match time since it has. */
  flag: 'down' | 'up' | 'out' | 'point'
  flagAt: number
  /** Which way 'out' points along the touchline, 1 or -1. */
  flagSide: number
}
type Drawn = Awaited<ReturnType<typeof athlete>>

const raiseFor = 0.25
const lowerFor = 0.4
/** Metres from the lens inside which he would fill the picture. */
const tooClose = 4.2
const up = new V(0, 1, 0)
const down = new V(0, -1, 0)
const cap = MathUtils.clamp

/** One arm with the flag, or free: 0 is the left and 1 the right, as everywhere else. */
class Arm {
  readonly clavicle: Object3D
  readonly upper: Object3D
  readonly fore: Object3D
  readonly hand: Object3D
  readonly middle: Object3D
  readonly fingers: { bone: Object3D; closed: Q }[] = []
  /** Where the pole points in the hand's own space: along the fingers, leaning to the thumb. */
  readonly pole = new V()
  readonly palm = new V()
  constructor(group: Object3D, s: string) {
    const bone = (name: string) => group.getObjectByName(s + name)!
    this.clavicle = bone('Clavicle')
    this.upper = bone('UpperArm')
    this.fore = bone('Forearm')
    this.hand = bone('Hand')
    this.middle = bone('Finger2')
    const along = this.middle.position.clone().normalize()
    const thumb = bone('Finger1').position.clone().sub(bone('Finger4').position).normalize()
    this.pole.copy(along).multiplyScalar(0.87).addScaledVector(thumb, 0.5).normalize()
    this.palm.copy(this.middle.position).multiplyScalar(0.9)
    // Nobody has been posed yet, so the fingers still lie as the model has them: flat.
    for (let k = 0; k <= 4; k++)
      for (const [n, end] of ['', '1', '2'].entries()) {
        const finger = bone('Finger' + k + end)
        if (!finger) continue
        const bend = k ? [0.95, 1.2, 0.75][n] : 0.42
        this.fingers.push({ bone: finger, closed: finger.quaternion.clone().multiply(new Q(0, 0, Math.sin(bend / 2), Math.cos(bend / 2))) })
      }
  }
}

class Man {
  readonly arms: [Arm, Arm]
  readonly at = new V()
  readonly pose: LivePose = { at: this.at, heading: 0, clock: 0, idle: 1, relaxed: true, zeal: 1 }
  clock = -1e3
  /** The hand that has the flag, and what is left of its way over from the other one. */
  side = 1
  handing = 0
  raised = 0
  out = 0
  low = 0
  stood = -1e3
  /** Where the end of the pole was, and what the cloth feels of it. */
  readonly tip = new V()
  readonly wind = new V(0.6, 0, 0.2)
  shown = false
  constructor(readonly draw: Drawn, readonly n: number) {
    this.arms = [new Arm(draw.group, '_L_'), new Arm(draw.group, '_R_')]
  }
}

// --- The flags: one mesh for both, written afresh each frame, so the cloth can hang and stream ----
const across = 3, along = 2
const patch = (across + 1) * (along + 1)
const ring = 5
const each = patch * 4 + ring * 2
const poleFrom = -0.08, poleTo = 0.54
const hoist = 0.34, fly = 0.44
function flagMesh() {
  const points = new Float32Array(each * 2 * 3)
  const g = new BufferGeometry()
  const colours = new Float32Array(each * 2 * 3)
  const index: number[] = []
  const red = new Color(0xe02216), yellow = new Color(0xffd21c), dark = new Color(0x23262b)
  for (let k = 0; k < 2; k++) {
    const base = k * each
    for (let q = 0; q < 4; q++) {
      const from = base + q * patch
      const colour = (q & 1) ^ (q >> 1) ? yellow : red
      for (let i = 0; i < patch; i++) colour.toArray(colours, (from + i) * 3)
      for (let a = 0; a < across; a++)
        for (let b = 0; b < along; b++) {
          const i = from + a * (along + 1) + b
          index.push(i, i + 1, i + along + 2, i, i + along + 2, i + along + 1)
        }
    }
    const from = base + patch * 4
    for (let i = 0; i < ring * 2; i++) dark.toArray(colours, (from + i) * 3)
    for (let i = 0; i < ring; i++) {
      const n = (i + 1) % ring
      index.push(from + i, from + n, from + ring + n, from + i, from + ring + n, from + ring + i)
    }
  }
  g.setAttribute('position', new BufferAttribute(points, 3).setUsage(DynamicDrawUsage))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(points.length), 3).setUsage(DynamicDrawUsage))
  g.setAttribute('color', new BufferAttribute(colours, 3))
  g.setIndex(index)
  const mesh = new Mesh(g, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }))
  mesh.name = 'assistants-flags'
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.visible = false
  return mesh
}

let crew: { men: Man[]; flags: ReturnType<typeof flagMesh>; camera: PerspectiveCamera } | undefined

/** Called once by the arena when the full match loads. */
export function enlist(actors: readonly Drawn[], scene: Scene, camera: PerspectiveCamera) {
  const flags = flagMesh()
  const men = actors.map((a, i) => new Man(a, i))
  // They are placed anew for every picture. A scene that does not ask for them must not find them
  // still standing where the last one left them.
  flags.onAfterRender = () => {
    for (const man of men) if (man.shown) man.draw.group.visible = man.shown = false
    flags.visible = false
  }
  scene.add(flags)
  crew = { men, flags, camera }
}

const parentQ = new Q(), boneQ = new Q(), turnQ = new Q(), stay = new Q()
const size = new V(), place = new V(), now = new V()
/** Turn a bone in world space by `turnQ`. Its parent's matrix must be up to date. */
function apply(bone: Object3D) {
  bone.parent!.matrixWorld.decompose(place, parentQ, size)
  boneQ.copy(parentQ).multiply(bone.quaternion).premultiply(turnQ)
  bone.quaternion.copy(parentQ.invert().multiply(boneQ))
  bone.updateWorldMatrix(false, false)
}
/** Swing a bone until its child lies towards `to`. */
function swing(bone: Object3D, child: Object3D, to: V, w: number) {
  if (w < 1e-3) return
  now.setFromMatrixPosition(bone.matrixWorld)
  place.copy(child.position).applyMatrix4(bone.matrixWorld)
  now.subVectors(place, now).normalize()
  turnQ.setFromUnitVectors(now, to)
  if (w < 1) turnQ.slerp(stay, 1 - w)
  apply(bone)
}

const ahead = new V(), outward = new V()
const goal = new V(), halfway = new V(), lower = new V()
/** Shares of outward, up and ahead as a direction. */
const share = (to: V, o: number, h: number, a: number) =>
  to.copy(outward).multiplyScalar(o).addScaledVector(up, h).addScaledVector(ahead, a).normalize()

/** The flag arm goes out in front of him and then up, so that it never swings through his body. */
function raise(man: Man, heading: number) {
  const a = man.arms[man.side]
  const r = man.raised
  ahead.set(Math.sin(heading), 0, Math.cos(heading))
  const s = man.side ? -1 : 1
  outward.set(s * ahead.z, 0, -s * ahead.x)
  const { out, low } = man
  share(goal, 0.14 + 0.62 * out, 1 - 0.28 * out - 0.98 * low, 0.1 + 0.08 * out + 0.42 * low)
  share(halfway, 0.62, -0.1, 0.62)
  const first = smooth(r / 0.55), then = smooth((r - 0.2) / 0.8)
  a.clavicle.parent!.updateWorldMatrix(true, false)
  turnQ.setFromAxisAngle(ahead, s * 0.16 * Math.max(0, 0.7 - low) * then)
  a.clavicle.updateWorldMatrix(false, false)
  apply(a.clavicle)
  a.upper.updateWorldMatrix(false, false)
  swing(a.upper, a.fore, halfway, first)
  swing(a.upper, a.fore, goal, then)
  // The elbow is a hand's breadth short of straight.
  a.fore.updateWorldMatrix(false, false)
  lower.copy(goal).addScaledVector(ahead, 0.12).normalize()
  swing(a.fore, a.hand, halfway, first)
  swing(a.fore, a.hand, lower, then)
  a.hand.updateWorldMatrix(false, false)
  swing(a.hand, a.middle, lower, then)
}

const grip = new V(), pole = new V(), grip2 = new V(), pole2 = new V()
const hang = new V(), cross = new V(), side2 = new V(), vertex = new V(), normal = new V(), tipNow = new V()
/** The middle of the fist and the way the pole points out of it. */
function hold(man: Man, side: number, at: V, axis: V) {
  const a = man.arms[side]
  a.hand.updateWorldMatrix(true, false)
  at.copy(a.palm).applyMatrix4(a.hand.matrixWorld)
  axis.copy(a.pole).transformDirection(a.hand.matrixWorld)
}

/** Cloth without a simulation: it hangs from the pole, trails behind it, and ripples. */
function writeFlag(man: Man, flags: Mesh<BufferGeometry>, dt: number, jumped: boolean) {
  const { position, normal: normals } = flags.geometry.attributes as Record<string, BufferAttribute>
  const base = man.n * each
  tipNow.copy(grip).addScaledVector(pole, poleTo)
  const t = man.pose.clock
  // A light valley breeze, never quite the same, and whatever the arm does.
  hang.set(0.55 + 0.25 * Math.sin(t * 0.43 + man.n * 2), 0, 0.3 * Math.sin(t * 0.29 + man.n))
  if (jumped) man.wind.copy(hang)
  else if (dt > 1e-4) {
    hang.addScaledVector(cross.subVectors(man.tip, tipNow).divideScalar(Math.max(dt, 0.008)), 0.24).clampLength(0, 2.3)
    man.wind.lerp(hang, 1 - Math.exp(-dt * 11))
  }
  man.tip.copy(tipNow)
  // What the wind has left once the pole holds one edge, against the weight of the cloth.
  hang.copy(man.wind).addScaledVector(pole, -man.wind.dot(pole))
  const blow = hang.length()
  if (blow < 0.05) hang.set(pole.y, -pole.x, 0.2).addScaledVector(pole, -0.2 * pole.z)
  hang.normalize().multiplyScalar(0.55 + blow).addScaledVector(down, 0.62).normalize()
  cross.crossVectors(pole, hang).normalize()
  const ripple = 0.02 + 0.022 * Math.min(1.4, blow)
  let i = base
  for (let q = 0; q < 4; q++)
    for (let a = 0; a <= across; a++)
      for (let b = 0; b <= along; b++) {
        const u = ((q >> 1) + a / across) / 2, v = ((q & 1) + b / along) / 2
        const phase = u * 6.2 + v * 1.1 - t * (6 + 4 * blow) + man.n * 2.4
        const lift = ripple * u * Math.sin(phase)
        vertex.copy(grip).addScaledVector(pole, poleTo - 0.01 - hoist * (1 - v))
          .addScaledVector(hang, fly * u).addScaledVector(cross, lift).addScaledVector(down, 0.05 * u * u)
        normal.copy(cross).addScaledVector(hang, (-ripple * (Math.sin(phase) + 6.2 * u * Math.cos(phase))) / fly).normalize()
        position.setXYZ(i, vertex.x, Math.max(0.03, vertex.y), vertex.z)
        normals.setXYZ(i++, normal.x, normal.y, normal.z)
      }
  side2.crossVectors(pole, cross)
  for (let end = 0; end < 2; end++)
    for (let n = 0; n < ring; n++) {
      const angle = (n / ring) * Math.PI * 2
      normal.copy(cross).multiplyScalar(Math.cos(angle)).addScaledVector(side2, Math.sin(angle))
      vertex.copy(grip).addScaledVector(pole, end ? poleTo : poleFrom).addScaledVector(normal, 0.0085)
      position.setXYZ(i, vertex.x, Math.max(0.02, vertex.y), vertex.z)
      normals.setXYZ(i++, normal.x, normal.y, normal.z)
    }
}

/** Fold a flag that nobody sees into a single point. */
function furl(k: number, flags: Mesh<BufferGeometry>) {
  const points = flags.geometry.attributes.position.array as Float32Array
  points.fill(0, k * each * 3, (k + 1) * each * 3)
}

/** Pose him, raise the arm that has the flag, and lay the flag in his hand. */
function show(man: Man, flags: Mesh<BufferGeometry>, dt: number, jumped: boolean) {
  man.draw(-1.3, man.pose)
  if (man.raised > 0.001) raise(man, man.pose.heading)
  hold(man, man.side, grip, pole)
  if (man.raised > 0.001) {
    // Held up it stands straight, held out it goes on where the arm ends.
    lower.lerp(up, 0.75 * (1 - man.out) * (1 - man.low)).normalize()
    pole.lerp(lower, 0.85 * smooth((man.raised - 0.25) / 0.6)).normalize()
  }
  if (man.handing > 0.001) {
    // From one hand to the other, in front of him.
    hold(man, 1 - man.side, grip2, pole2)
    const u = smooth(man.handing)
    grip.lerp(grip2, u)
    pole.lerp(pole2, u).normalize()
    const { heading } = man.pose
    const bulge = 0.2 * Math.sin(Math.PI * u)
    grip.x += Math.sin(heading) * bulge
    grip.z += Math.cos(heading) * bulge
  }
  for (const { bone, closed } of man.arms[man.side].fingers) bone.quaternion.copy(closed)
  writeFlag(man, flags, dt, jumped)
  man.draw.group.visible = man.shown = true
  flags.visible = true
}

function commit(flags: Mesh<BufferGeometry>) {
  const { position, normal: normals } = flags.geometry.attributes as Record<string, BufferAttribute>
  position.needsUpdate = normals.needsUpdate = true
}

const signs: Record<Assistant['flag'], Performance> = { down: 'flagdown', up: 'flagup', out: 'flagout', point: 'flagout' }

/** Draws both assistants and their flags. Called once a frame by drawMatch, after the camera is set. */
export function drawAssistants(men: readonly Assistant[], time: number, ball: V, visible: (at: V) => boolean, light: boolean) {
  if (!crew) return
  const { flags, camera } = crew
  flags.visible = false
  const zoom = Math.tan((camera.fov * Math.PI) / 360) / 0.325
  let any = false
  for (const man of crew.men) {
    const m = men[man.n]
    man.draw.group.visible = man.shown = false
    if (!m || !visible(m.pos) || camera.position.distanceToSquared(m.pos) < tooClose * tooClose) {
      furl(man.n, flags)
      continue
    }
    any = true
    const dt = time - man.clock
    const jumped = dt < 0 || dt > 0.4 || man.at.distanceToSquared(m.pos) > 9
    man.clock = time
    // The match steps on its own clock. Following it closely, but not to the letter, hides the steps.
    if (jumped) man.at.copy(m.pos)
    else man.at.lerp(m.pos, 1 - Math.exp(-dt * 24))

    // He points with the arm on that side of him, so the flag may have to change hands first.
    const flagged = m.flag !== 'down'
    const wanted = flagged ? (m.flagSide * (m.pos.z < 0 ? 1 : -1) > 0 ? 0 : 1) : man.side
    if (jumped) {
      man.side = wanted
      man.handing = 0
      man.raised = flagged ? 1 : 0
    } else {
      if (wanted !== man.side && man.raised < 0.12) {
        man.side = wanted
        man.handing = 1 - man.handing
      }
      man.handing = Math.max(0, man.handing - dt / 0.22)
      const raising = flagged && wanted === man.side && man.handing < 0.5
      man.raised = cap(man.raised + (raising ? dt / raiseFor : -dt / (wanted === man.side ? lowerFor : 0.18)), 0, 1)
    }
    // What the arm says only changes while it is up. It comes down from wherever it was.
    if (flagged) {
      const ease = jumped || man.raised < 0.05 ? 1 : 1 - Math.exp(-dt * 13)
      man.out += (Number(m.flag !== 'up') - man.out) * ease
      man.low += (Number(m.flag === 'point') - man.low) * ease
    }

    const pace = Math.hypot(m.vel.x, m.vel.z)
    const standing = pace < 0.6
    if (jumped) man.stood = standing ? time - 1 : time
    else if (!standing) man.stood = time
    const distance = camera.position.distanceTo(m.pos) * zoom
    const { pose } = man
    pose.heading = Math.atan2(m.face.x, m.face.z)
    pose.clock = time
    pose.pace = pace
    pose.cycle = m.cycle
    pose.idle = 1 - smooth(pace / 2.9)
    pose.watch = ball
    pose.touch = undefined
    pose.anthem = undefined
    pose.walk = undefined
    pose.zeal = 1
    // Standing with the flag down he keeps his hands to himself: no arms folded round the pole.
    // The sign itself is made by the right arm; for the left one only the arm above is needed.
    pose.perform = flagged ? (man.side ? signs[m.flag] : 'flagdown') : standing ? 'flagdown' : undefined
    pose.performTime = Math.max(0, flagged ? time - m.flagAt : Math.min(time - m.flagAt, time - man.stood))
    pose.light = light || distance > 24
    pose.far = pose.light && distance > 34
    show(man, flags, jumped ? 0 : dt, jumped)
  }
  if (any) commit(flags)
}

/**
 * Put an assistant in a staged scene. `how` is the pose, as for any actor; his flag hangs from the
 * left hand so that the right one is free to shake. Call it every frame he should be seen.
 */
export function stageAssistant(k: number, how: LivePose) {
  const man = crew?.men[k]
  if (!crew || !man) return
  if (crew.camera.position.distanceToSquared(how.at) < 1.4) return
  const { flags, men } = crew
  if (!flags.visible) for (const other of men) furl(other.n, flags)
  const { pose } = man
  const dt = how.clock - man.clock
  const jumped = dt < 0 || dt > 0.4 || man.at.distanceToSquared(how.at) > 4
  man.clock = how.clock
  man.at.copy(how.at)
  man.side = 0
  man.handing = man.raised = man.out = man.low = 0
  pose.heading = how.heading
  pose.clock = how.clock
  pose.pace = how.pace
  pose.cycle = undefined
  pose.idle = how.idle
  pose.walk = how.walk
  pose.watch = how.watch
  pose.anthem = how.anthem
  pose.touch = how.touch
  pose.zeal = how.zeal
  pose.perform = how.perform
  pose.performTime = how.performTime
  pose.light = how.light
  pose.far = false
  show(man, flags, jumped ? 0 : dt, jumped)
  commit(flags)
}

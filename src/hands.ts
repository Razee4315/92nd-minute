import { Quaternion as Q, Euler, type Bone } from 'three'
import { ease, hash } from './gait'
import { smooth } from './play'
import { put } from './skeleton'

export type Fingers = { bones: Bone[]; loose: Q[]; rest: Q[]; joint: number[]; thumb: boolean[] }[]
/** What the hands are asked for this frame, 0 to 1 for each side (0 left, 1 right). */
export type HandShape = {
  fist: number[]
  spread: number[]
  /** Wrapped round a ball. */
  grip: number[]
  /** One finger out, the rest closed. */
  point: number[]
  /** Flat on the turf. Wins over everything. */
  flat: number[]
  /** Fully open gloves in a dive. */
  dive: number
  /** Where each arm is in its swing: 1 up in front of him, -1 behind. */
  swing: number[]
  speed: number
  clock: number
  id: number
  dt: number
  keeper: boolean
}

// A hand is a handful of whole poses laid over each other. Each pose is written as an offset from
// the bind pose, in radians: how far the three joints of a finger fold, how far the index, middle,
// ring and little finger fan out, and for the thumb two turns of its root and its three folds.
type Pose = { bend: [number, number, number]; splay: [number, number, number, number]; thumb: [number, number, number, number, number] }
const poses: Pose[] = [
  // Open hand: fingers a little apart and never quite straight.
  { bend: [0, 0.14, 0.1], splay: [0.13, 0.03, -0.06, -0.16], thumb: [0, 0.2, 0, 0, 0] },
  // Glove spread for a shot, as wide as it goes.
  { bend: [-0.05, 0.12, 0.08], splay: [0.24, 0.06, -0.1, -0.28], thumb: [0, 0.35, 0, 0, 0] },
  // Blade of a sprinter's hand: fingers together.
  { bend: [0.06, 0.12, 0.08], splay: [0.03, 0, -0.02, -0.05], thumb: [0, -0.1, 0, 0, 0] },
  // Round a ball, with the thumb behind it.
  { bend: [0.15, 0.28, 0.18], splay: [0.2, 0.05, -0.09, -0.24], thumb: [0.25, -0.05, 0, -0.15, -0.05] },
  // Closed, fingertips on the palm and the thumb across them.
  { bend: [1.05, 1.48, 0.79], splay: [0, 0, 0, 0], thumb: [-0.3, -0.39, -0.04, 0.28, 0.39] },
  // One finger out. The other three are the fist, held down by the thumb.
  { bend: [0, 0.05, 0.03], splay: [0, 0, 0, 0], thumb: [0.9, -0.1, -0.4, 0.29, 0.28] },
]
const OPEN = 0, GLOVE = 1, BLADE = 2, GRIP = 3, FIST = 4, POINT = 5

/** What a pair of hands has built and where its shapes are on their way to. */
type Memory = {
  made: Q[][][]
  weight: Float32Array
  /** How far each hand is down on the turf. */
  level: [number, number]
  clock: number
  /** How he likes to hold them: how loose each hangs, and what they do at a sprint. */
  ease: number[]
  habit: number
}
const memories = new WeakMap<Fingers, Memory>()

const qFinger = new Q()
const qCurl = new Q()
const euler = new Euler(0, 0, 0, 'YXZ')
const about = (q: Q, x: number, y: number, z: number, angle: number) => {
  const s = Math.sin(angle / 2)
  return q.set(x * s, y * s, z * s, Math.cos(angle / 2))
}

function remember(fingers: Fingers, id: number): Memory {
  const made = fingers.map((f, j) => {
    const side = j ? -1 : 1
    return poses.map(({ bend, splay, thumb }) => f.rest.map((rest, i) => {
      const q = new Q()
      const joint = f.joint[i]
      if (f.thumb[i]) {
        if (!joint) q.copy(about(qCurl, 1, 0, 0, side * thumb[0])).multiply(about(qCurl, 0, 1, 0, side * thumb[1]))
        return q.multiply(rest).multiply(about(qCurl, 0, 0, 1, thumb[2 + joint]))
      }
      if (!joint) q.copy(about(qCurl, 0, 1, 0, side * splay[Math.floor(i / 3) - 1]))
      return q.multiply(rest).multiply(about(qCurl, 0, 0, 1, bend[joint]))
    }))
  })
  const memory: Memory = {
    made, weight: new Float32Array(poses.length * 2), level: [0, 0], clock: NaN, habit: hash(id, 103),
    ease: [102, 104].map((salt) => 0.3 * (hash(id, 101) - 0.5) + 0.12 * (hash(id, salt) - 0.5)),
  }
  memories.set(fingers, memory)
  return memory
}

/** Part of the way from one turn to another. Straight across is near enough for a finger. */
function toward(q: Q, to: Q, u: number) {
  const w = q.x * to.x + q.y * to.y + q.z * to.z + q.w * to.w < 0 ? -u : u
  const k = 1 - u
  q.set(q.x * k + to.x * w, q.y * k + to.y * w, q.z * k + to.z * w, q.w * k + to.w * w).normalize()
}

/** How far the thumb of a hand at ease lies in towards the first finger. */
const tucked = -0.32
const want = new Float32Array(poses.length)
/** Hands at ease, on the run, spread for balance or a save, round a ball, closed, or pointing. */
export function shapeHands(fingers: Fingers, shape: HandShape) {
  const { fist, spread, grip, flat, dive, point, speed, clock, id, keeper, swing } = shape
  const memory = memories.get(fingers) ?? remember(fingers, id)
  const { made, weight, habit } = memory
  // Shapes flow into each other. Only a cut or a rewind takes the new one up at once.
  const cut = !(clock >= memory.clock) || clock - memory.clock > 0.5 || (shape.dt <= 0 && clock !== memory.clock)
  const share = cut ? 1 : ease(shape.dt, 0.05)
  memory.clock = clock

  const run = smooth((speed - 1.5) / 3)
  const fast = smooth((speed - 3.2) / 1.8)
  const sprint = smooth((speed - 6) / 1.2)
  // Standing, now and then one hand slowly closes and opens again.
  const every = 3.5 + 2.5 * hash(id, 105)
  const beat = clock / every + hash(id, 106)
  const nth = Math.floor(beat)
  const into = (beat - nth) * every
  const flex = into < 1.1 ? Math.sin((Math.PI * into) / 1.1) ** 2 * (1 - run) : 0
  const busy = hash(id + nth * 1.7, 107) > 0.5 ? 1 : 0
  for (let j = 0; j < 2; j++) {
    const f = fingers[j]
    const side = j ? -1 : 1
    // Most run with loose fists that close as they come up, some with flat hands.
    const own = keeper ? 0 : fast * (1 - Math.min(1, Math.max(spread[j], grip[j], dive, point[j], fist[j])))
    want[OPEN] = keeper ? 0 : spread[j]
    want[GLOVE] = Math.max(dive, keeper ? spread[j] : 0)
    want[BLADE] = habit > 0.62 ? (0.36 + 0.26 * sprint - 0.1 * swing[j]) * own : 0
    want[GRIP] = grip[j]
    want[FIST] = Math.max(fist[j], (habit > 0.62 ? 0.1 : 0.3 + 0.2 * sprint + 0.12 * swing[j]) * own)
    want[POINT] = point[j]
    const from = j * poses.length
    for (let n = 0; n < poses.length; n++) weight[from + n] += (Math.min(1, want[n]) - weight[from + n]) * share

    // The turf does not wait, so a hand is flat at once and only lets go of it slowly.
    const held = memory.level[j]
    const level = cut ? flat[j] : flat[j] > held ? Math.min(flat[j], held + 27 * shape.dt) : held + (flat[j] - held) * share
    memory.level[j] = level

    // How far the relaxed fingers have let go of the curl they run with. No two hands hang alike.
    const loose = (keeper ? 0.68 - 0.15 * run : 0.6 - 0.26 * run - 0.12 * run * swing[j]) + memory.ease[j] - (j === busy ? 0.42 * flex : 0)
    for (let i = 0; i < f.bones.length; i++) {
      const thumb = f.thumb[i]
      const finger = Math.floor(i / 3)
      qFinger.copy(f.loose[i])
      // The little finger folds furthest, and standing fingers are never quite still.
      // The thumb hangs against the first finger and only opens with the whole hand.
      const u = thumb && !keeper ? 0.2 - 0.15 * run
        : loose - (thumb ? 0 : 0.06 * (finger - 1)) + (0.05 - 0.02 * run) * Math.sin(clock * (0.7 + run) + id + j * 2 + finger * 0.6)
      toward(qFinger, f.rest[i], u < 0 ? 0 : u > 1 ? 1 : u)
      if (thumb && !keeper && !f.joint[i]) qFinger.premultiply(about(qCurl, 0, 1, 0, side * tucked))
      for (let n = 0; n < POINT; n++) {
        const w = weight[from + n]
        if (w > 0.004) toward(qFinger, made[j][n][i], w)
      }
      const w = weight[from + POINT]
      if (w > 0.004) toward(qFinger, made[j][thumb || finger === 1 ? POINT : FIST][i], w)
      if (level > 0.001) {
        toward(qFinger, f.rest[i], level)
        if (i === 2) qFinger.multiply(qCurl.set(0, 0, 0.42 * level, 1).normalize())
        if (!thumb) {
          if (f.joint[i]) qCurl.set(0, 0, 0, 1)
          else qCurl.setFromEuler(euler.set(0, -side * (finger - 2) * 0.055, 0.095, 'YXZ'))
          qFinger.slerp(qCurl, level)
        }
      }
      put(f.bones[i], qFinger)
    }
  }
}

import { Quaternion as Q } from 'three'

// Captured motion for the body: hips plus 22 joints per frame, packed by tools/motion/build.mjs.
// Live play blends these rows directly; the opening film reads the older clips by name.

export const joints = 22
export const rowSize = 3 + joints * 4

export type MotionClip = {
  name: string
  fps: number
  at: number
  count: number
  loop?: boolean
  film?: boolean
  speed: number
  stride: number
  /** Ages, in cycles around mid-stance, when the ball of the foot is on the ground. */
  stance: [number, number]
  contact: number
  trail: [number, number][]
  data: Float32Array
}
export type FilmClip = { frames: number[][]; ids: number[] }
export type RigRow = [string, number, ...number[]]
export type MotionLibrary = {
  rig: RigRow[]
  clips: Record<string, FilmClip>
  live: Record<string, MotionClip>
  hand: Record<string, number[]>
}

type Header = {
  core: string[]
  rig: RigRow[]
  hand: Record<string, number[]>
  clips: (Omit<MotionClip, 'data'> & { data?: Float32Array })[]
}

let current: MotionLibrary | undefined
export const motionLibrary = () => current!

export function decodeMotion(buffer: ArrayBuffer): MotionLibrary {
  const size = new DataView(buffer).getUint32(0, true)
  const header: Header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)))
  const packed = new Int16Array(buffer, 4 + size)
  const { rig, core, hand } = header
  const ids = core.map((name) => rig.findIndex((r) => r[0] === name))
  const root = new Q().fromArray(rig[0] as number[], 5).normalize()
  const live: Record<string, MotionClip> = {}
  const film: Record<string, FilmClip> = {}
  const q = new Q()
  for (const clip of header.clips) {
    const start = clip.at * rowSize
    const data = new Float32Array(clip.count * rowSize)
    for (let i = 0; i < data.length; i++) {
      data[i] = packed[start + i] / (i % rowSize < 3 ? 8192 : 32767)
    }
    if (clip.film) {
      const fingers = Object.keys(hand)
      const bones = [...ids, ...fingers.map((name) => rig.findIndex((r) => r[0] === name))]
      const loose = fingers.flatMap((name) => hand[name])
      film[clip.name] = {
        ids: bones,
        frames: Array.from({ length: clip.count }, (_, f) => [
          data[f * rowSize + 1],
          ...data.subarray(f * rowSize + 3, (f + 1) * rowSize),
          ...loose,
        ]),
      }
      continue
    }
    // Store the hips as a turn in the player's own space, which mirrors with two sign flips.
    for (let f = 0; f < clip.count; f++) {
      q.fromArray(data, f * rowSize + 3).premultiply(root).normalize().toArray(data, f * rowSize + 3)
    }
    live[clip.name] = { ...clip, data }
  }
  return (current = { rig, clips: film, live, hand })
}

export const loadMotion = (url: string) =>
  fetch(url).then(async (r) => decodeMotion(await r.arrayBuffer()))

// Left and right swap places in a mirrored pose.
const twin = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 6, 7, 8, 9, 18, 19, 20, 21, 14, 15, 16, 17]

/** Read one row at a fractional frame. Blended quaternions are left unnormalised. */
export function samplePose(out: Float32Array, clip: MotionClip, frame: number, mirror = false) {
  const n = clip.count
  let f = frame
  if (clip.loop) f -= Math.floor(f / n) * n
  else f = f < 0 ? 0 : f > n - 1 ? n - 1 : f
  const i = Math.min(n - 1, Math.floor(f))
  const j = i + 1 < n ? i + 1 : clip.loop ? 0 : i
  const u = f - i
  const { data } = clip
  const a = i * rowSize
  const b = j * rowSize
  out[0] = data[a] + (data[b] - data[a]) * u
  out[1] = data[a + 1] + (data[b + 1] - data[a + 1]) * u
  out[2] = data[a + 2] + (data[b + 2] - data[a + 2]) * u
  // Only the seam of a loop can meet a neighbour with the opposite sign.
  const seam = j < i
  for (let k = 0; k < joints; k++) {
    const p = a + 3 + k * 4
    const r = b + 3 + k * 4
    const o = 3 + (mirror ? twin[k] : k) * 4
    let w = u
    if (
      seam &&
      data[p] * data[r] + data[p + 1] * data[r + 1] + data[p + 2] * data[r + 2] + data[p + 3] * data[r + 3] < 0
    )
      w = -u
    const v = 1 - u
    out[o] = data[p] * v + data[r] * w
    out[o + 1] = data[p + 1] * v + data[r + 1] * w
    out[o + 2] = data[p + 2] * v + data[r + 2] * w
    out[o + 3] = data[p + 3] * v + data[r + 3] * w
    if (!mirror) continue
    if (k) {
      out[o] = -out[o]
      out[o + 1] = -out[o + 1]
    }
  }
  if (mirror) {
    // The hips row still carries the bind turn: reflecting it across the
    // body's midline works out as a shuffle of the components.
    out[0] = -out[0]
    const x = out[3], y = out[4], z = out[5], w = out[6]
    out[3] = z
    out[4] = w
    out[5] = x
    out[6] = y
  }
  return out
}

/** Move `out` towards `other` by `w`, taking the short way round on every joint. */
export function blendPose(out: Float32Array, other: Float32Array, w: number, from = 0, to = joints) {
  if (w <= 0) return
  if (from === 0) for (let i = 0; i < 3; i++) out[i] += (other[i] - out[i]) * w
  for (let k = from; k < to; k++) {
    const o = 3 + k * 4
    let a = 1 / Math.sqrt(out[o] ** 2 + out[o + 1] ** 2 + out[o + 2] ** 2 + out[o + 3] ** 2)
    const b = 1 / Math.sqrt(other[o] ** 2 + other[o + 1] ** 2 + other[o + 2] ** 2 + other[o + 3] ** 2)
    if (out[o] * other[o] + out[o + 1] * other[o + 1] + out[o + 2] * other[o + 2] + out[o + 3] * other[o + 3] < 0)
      a = -a
    const v = (1 - w) * a
    const r = w * b
    out[o] = out[o] * v + other[o] * r
    out[o + 1] = out[o + 1] * v + other[o + 1] * r
    out[o + 2] = out[o + 2] * v + other[o + 2] * r
    out[o + 3] = out[o + 3] * v + other[o + 3] * r
  }
}

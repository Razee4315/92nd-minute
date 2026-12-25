import { Vector3 as V, MathUtils } from 'three'
import { blendPose, motionLibrary, rowSize, samplePose, type MotionClip, type MotionLibrary } from './motionLibrary'
import { arm, Head, type Body } from './skeleton'
import { smooth } from './play'

// Captured actions that the game cues by its own clocks: saves, tackles, falls, headers. Each clip
// has a contact frame, and callers ask for it by seconds from that contact, so what is drawn meets
// the ball when the match says so. Every cue is optional. With a motion file that lacks the clip
// nothing is laid down, and the coded pose carries on as before.

/** Sideways distance from the feet to the gloves in a full dive. The save and the picture share it. */
export const diveStretch = (height: number) => 1.14 - 0.32 * smooth((height - 0.6) / 1.4)
/** Share of that distance covered by a dive of this size. */
export const diveThrown = (dive: number) => Math.sin((Math.min(1, Math.abs(dive)) * Math.PI) / 2)
/** Height of the gloves for a dive of this size at this pose height. */
export const gloveHeight = (height: number, dive: number) => {
  const g = diveThrown(dive)
  return MathUtils.lerp(0.85 + 0.17 * height, 0.08 + 0.92 * height, g)
}
/** Gloves meet the ball this far in front of the feet. */
export const gloveAhead = 0.3

/** Seconds from the save until he stands again: half a second after a block, one and a half after a full dive. */
export const riseSeconds = (reach: number) => 0.5 + smooth((Math.abs(reach) - 0.2) / 0.6)
/** Seconds of that he spends coming down and lying there before he starts to get up. */
export const downSeconds = (reach: number) => 0.62 * smooth((Math.abs(reach) - 0.25) / 0.35)
/** How far up he is again, 0 to 1, when `recovery` runs from 0 to 1. The match and the picture share it. */
export const riseAt = (reach: number, recovery: number) => {
  const whole = riseSeconds(reach), down = downSeconds(reach)
  return smooth((recovery * whole - down) / (whole - down))
}

const dives = ['save_low', 'save_mid', 'save_high']
const others = dives.map((name) => name + '_b')

type Reach = { hands: V; head: V }
let measured: MotionLibrary | undefined
const reaches = new WeakMap<MotionClip, Reach>()
const probe = new Float32Array(rowSize)
const zero = new V()

/** Where hands and head are at each contact, on a body of standard height. */
export function measure(body: Body) {
  const library = motionLibrary()
  if (measured === library) return
  measured = library
  body.place(zero, 0, 1)
  for (const name of [...dives, ...others, 'header_jump', 'header_stand']) {
    const clip = library.live[name]
    if (!clip) continue
    samplePose(probe, clip, clip.contact)
    body.load(probe)
    reaches.set(clip, {
      hands: body.pos(arm[0] + 3).clone().add(body.pos(arm[1] + 3)).multiplyScalar(0.5),
      head: body.pos(Head).clone(),
    })
  }
}

export class Captured {
  /** The pose laid down so far, and how much of the upper body and legs it takes. */
  readonly row = new Float32Array(rowSize)
  body = 0
  legs = 0
  /** How far the clip decides where the head points, instead of the ball. */
  head = 0
  /** Share taken by a dive, which also moves the gloves on to the ball. */
  diving = 0
  /** The boot that should meet the ball, 0 left or 1 right, and how closely. */
  boot = -1
  meet = 0
  private readonly next = new Float32Array(rowSize)

  clear() {
    this.body = this.legs = this.head = this.diving = this.meet = 0
    this.boot = -1
  }
  has(name: string) {
    return motionLibrary().live[name] !== undefined
  }
  /** Lay a clip down at `seconds` from its contact. Later ones go over earlier ones. */
  lay(name: string, seconds: number, w: number, mirror = false, legs = w, head = 0) {
    const clip = motionLibrary().live[name]
    if (!clip || w <= 0.002) return 0
    this.over(clip, seconds, w, mirror, legs, head)
    return w
  }
  private over(clip: MotionClip, seconds: number, w: number, mirror: boolean, legs: number, head: number) {
    const all = 1 - (1 - this.body) * (1 - w)
    if (this.body <= 0) samplePose(this.row, clip, clip.contact + seconds * clip.fps, mirror)
    else blendPose(this.row, samplePose(this.next, clip, clip.contact + seconds * clip.fps, mirror), w / all)
    this.body = all
    this.legs = 1 - (1 - this.legs) * (1 - legs)
    this.head = 1 - (1 - this.head) * (1 - head)
  }
  /** Lay a pose that was not captured over the hips, the trunk and the arms. The legs find their own way. */
  put(pose: Float32Array, w: number) {
    if (w <= 0.002) return
    const all = 1 - (1 - this.body) * (1 - w)
    if (this.body <= 0) this.row.set(pose)
    else blendPose(this.row, pose, w / all, 0, 14)
    this.body = all
  }
  /** Turn what has been laid down into another clip, by `u`, without taking any more of the body. */
  into(name: string, seconds: number, u: number, mirror: boolean) {
    const clip = motionLibrary().live[name]
    if (!clip || u <= 0.002 || this.body <= 0) return
    blendPose(this.row, samplePose(this.next, clip, clip.contact + seconds * clip.fps, mirror), Math.min(1, u))
  }
  /** Seconds in the clip before its contact, and after it. */
  lead(name: string) {
    const clip = motionLibrary().live[name]
    return clip ? (clip.contact ?? 0) / clip.fps : 0
  }
  tail(name: string) {
    const clip = motionLibrary().live[name]
    return clip ? (clip.count - 1 - (clip.contact ?? 0)) / clip.fps : 0
  }
  /** Height of the head joint at the contact, for a body of standard height. */
  headAt(name: string) {
    const clip = motionLibrary().live[name]
    return (clip && reaches.get(clip)?.head.y) ?? 0
  }
  /** Height of the hips in a clip at `seconds` from its contact, for a body of standard height. */
  hipsAt(name: string, seconds: number) {
    const clip = motionLibrary().live[name]
    if (!clip) return 0
    const f = MathUtils.clamp(clip.contact + seconds * clip.fps, 0, clip.count - 1), i = Math.min(clip.count - 2, Math.floor(f))
    return MathUtils.lerp(clip.data[i * rowSize + 1], clip.data[(i + 1) * rowSize + 1], f - i)
  }
  /** Hold the shares down: a cue that starts in full still takes a few frames to arrive. */
  ease(body: number, legs: number) {
    this.diving *= this.body > 0 ? Math.min(1, body / this.body) : 1
    this.body = Math.min(this.body, body)
    this.legs = Math.min(this.legs, legs)
  }
  /**
   * A dive with the gloves at `height`, mixed from the captured heights on either side of it.
   * `other` plays the second take. Returns how far the hands get from the hips' own line, before any shift.
   */
  dive(seconds: number, height: number, w: number, mirror: boolean, other = false, legs = w) {
    const { live } = motionLibrary()
    let under: MotionClip | undefined
    let over: MotionClip | undefined
    for (let i = 0; i < 3; i++) {
      const clip = (other && live[others[i]]) || live[dives[i]]
      const at = clip && reaches.get(clip)
      if (!at) continue
      if (!under || at.hands.y <= height) under = clip
      if (at.hands.y > height && !over) over = clip
    }
    if (!under || w <= 0.002) return 0
    this.diving = w
    const a = reaches.get(under)!
    this.over(under, seconds, w, mirror, legs, w)
    if (!over || over === under) return a.hands.x
    const b = reaches.get(over)!
    const u = MathUtils.clamp((height - a.hands.y) / Math.max(0.05, b.hands.y - a.hands.y), 0, 1)
    if (u > 0.002) blendPose(this.row, samplePose(this.next, over, over.contact + seconds * over.fps, mirror), u)
    return a.hands.x + (b.hands.x - a.hands.x) * u
  }
  get dives() {
    const { live } = motionLibrary()
    return Boolean(live.save_low || live.save_mid || live.save_high)
  }
}

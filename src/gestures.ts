import { Quaternion as Q, Vector3 as V } from 'three'
import { smooth } from './play'
import { hash } from './gait'
import { arm, Head, leg, Pelvis, Spine, Spine1, Spine2, type Body } from './skeleton'

// Hands, arms and torso performances laid over the captured body: appeals, celebrations,
// despair, and the standing beats used by the walkout and the full-time scenes.

const up = new V(0, 1, 0)
const u = new V()
const f = new V()
const goal = new V()
const pole = new V()
const pole2 = new V()
const fingers = new V()
const normal = new V()
const headQ = new Q()

export type Performance =
  | 'raise' | 'pump' | 'clap' | 'wave' | 'hips' | 'head' | 'knees' | 'crouch' | 'sit'
  | 'jump' | 'lift' | 'hug' | 'circle' | 'shake' | 'point' | 'kneel' | 'beckon'
  // Around a foul, and what people do while they wait.
  | 'plead' | 'innocent' | 'gotball' | 'demand' | 'spot' | 'no' | 'arms' | 'wipe' | 'talk' | 'socks' | 'sleeve'
  | 'behind' | 'onehip' | 'belt' | 'help' | 'helped' | 'pat' | 'pull' | 'leg' | 'call' | 'waveback' | 'reach' | 'write' | 'toss'
  // One arm for an indirect kick or a claim, one along the line, and the assistant's flag.
  | 'armup' | 'armout' | 'flagup' | 'flagout' | 'flagdown'
  // Captured only: after a save, off the post, thanks for the pass, turning away, watching it go, temper.
  | 'headsave' | 'doubled' | 'clapfor' | 'turnaway' | 'watchshot' | 'rage'

/** Captured clips that take over a gesture once the motion file has them. */
export const performClips: Partial<Record<Performance, string>> = {
  innocent: 'card_protest', leg: 'injury', head: 'miss_hands',
  headsave: 'save_hands_head', doubled: 'post_double_over', clapfor: 'clap_passer', turnaway: 'miss_turn_away', watchshot: 'shot_watch', rage: 'rage_swing',
}
/** Gestures that keep the hands busy but leave the rest of him free. */
export const lightGestures = new Set<Performance>([
  'behind', 'onehip', 'belt', 'plead', 'innocent', 'gotball', 'demand', 'spot', 'no', 'arms', 'wipe', 'talk', 'sleeve', 'pat', 'pull', 'call', 'waveback',
  'reach', 'write', 'hips', 'head', 'clap', 'wave', 'raise', 'pump', 'point', 'beckon', 'toss', 'help', 'shake',
  'armup', 'armout', 'flagup', 'flagout', 'flagdown', 'headsave', 'doubled', 'clapfor', 'turnaway', 'watchshot', 'rage',
])

/** Everything a gesture needs to know about the player for this frame. */
export class Stage {
  dir = new V()
  left = new V()
  scale = 1
  id = 0
  /** 0 open hand, 1 fist, per side. */
  fist: [number, number] = [0, 0]
  spread: [number, number] = [0, 0]
  /** Fingers wrapped round a ball, and one finger pointing. */
  grip: [number, number] = [0, 0]
  point: [number, number] = [0, 0]
  /** What a hand reaches for: a shoulder, or another hand. */
  touch: V | undefined
  /** The same for his right hand, where the two of them have different places to go. */
  touch2: V | undefined
  /** Metres he is off the ground in a hop. */
  air = 0
  /** How big his gestures are. */
  zeal = 1
  constructor(readonly body: Body) {}

  /** Directions are given as outward, up and forward shares. */
  arm(
    side: number, out: number, height: number, ahead: number,
    wristOut: number, wristUp: number, wristAhead: number, w: number,
  ) {
    if (w <= 1e-4) return
    const { body, dir, left } = this
    const i = arm[side > 0 ? 0 : 1]
    body.turn(i, dir, side * Math.max(0, height + 0.2) * 0.2 * w)
    u.copy(left).multiplyScalar(side * out).addScaledVector(up, height).addScaledVector(dir, ahead)
    f.copy(left).multiplyScalar(side * wristOut).addScaledVector(up, wristUp).addScaledVector(dir, wristAhead)
    body.limb(i + 1, u, f, w)
    body.settle(i + 3, w * 0.8)
  }
  /** Take a hand to a place in the world. The elbow points along the given shares. */
  hand(side: number, to: V, out: number, height: number, ahead: number, w: number) {
    if (w <= 1e-4) return
    pole.copy(this.left).multiplyScalar(side * out).addScaledVector(up, height).addScaledVector(this.dir, ahead)
    this.body.reach(arm[side > 0 ? 0 : 1] + 1, to, pole, w)
  }
  palm(side: number, along: V, facing: V, w: number) {
    this.body.palmTo(side > 0 ? 0 : 1, along, facing, w)
  }
  /** The same in shares of outward, up and forward: where the fingers point, then where the palm looks. */
  face(side: number, out: number, height: number, ahead: number, palmOut: number, palmUp: number, palmAhead: number, w: number) {
    if (w <= 1e-4) return
    fingers.copy(this.left).multiplyScalar(side * out).addScaledVector(up, height).addScaledVector(this.dir, ahead)
    normal.copy(this.left).multiplyScalar(side * palmOut).addScaledVector(up, palmUp).addScaledVector(this.dir, palmAhead)
    this.body.palmTo(side > 0 ? 0 : 1, fingers, normal, w)
  }
  /** The side a sign is made on: towards what he points at, or his own better arm. */
  signSide() {
    if (!this.touch) return this.id % 2 ? 1 : -1
    return fingers.subVectors(this.touch, this.body.pos(Spine2)).dot(this.left) < 0 ? -1 : 1
  }
  pitch(joint: number, amount: number) {
    this.body.turn(joint, this.left, amount)
  }
  yaw(joint: number, amount: number) {
    this.body.turn(joint, up, amount)
  }
  roll(joint: number, amount: number) {
    this.body.turn(joint, this.dir, amount)
  }
  headFrame(restInverse: Q) {
    return headQ.copy(this.body.rot(Head)).multiply(restInverse)
  }
  /** A fixed point on the body: shares of outward, up and forward metres from a joint. */
  near(out: V, joint: number, side: number, away: number, above: number, ahead: number) {
    return out.copy(this.body.pos(joint))
      .addScaledVector(this.left, side * away * this.scale)
      .addScaledVector(up, above * this.scale)
      .addScaledVector(this.dir, ahead * this.scale)
  }
}

/** Hands planted on the hips, elbows out. */
export function onHips(s: Stage, side: number, w: number) {
  if (w <= 0.001) return
  s.near(goal, leg[side > 0 ? 0 : 1], side, 0.105, 0.1, 0.045)
  s.hand(side, goal, 0.9, 0.06, -0.72, w)
  fingers.copy(s.dir).addScaledVector(s.left, -side * 0.55).addScaledVector(up, -0.35)
  normal.copy(s.left).multiplyScalar(-side).addScaledVector(up, -0.1)
  s.palm(side, fingers, normal, w * 0.85)
}

/** Bent over with a hand braced above each knee. */
export function onKnees(s: Stage, side: number, w: number) {
  if (w <= 0.001) return
  const hip = leg[side > 0 ? 0 : 1]
  goal.copy(s.body.pos(hip)).lerp(s.body.pos(hip + 1), 0.8)
    .addScaledVector(up, 0.07 * s.scale).addScaledVector(s.dir, 0.05 * s.scale)
  s.hand(side, goal, 0.85, 0.1, -0.5, w)
  fingers.copy(up).negate().addScaledVector(s.dir, 0.6).addScaledVector(s.left, -side * 0.4)
  normal.copy(s.dir).negate().addScaledVector(up, -0.5)
  s.palm(side, fingers, normal, w * 0.8)
}

/** Both hands clasped over the crown. */
export function onHead(s: Stage, side: number, w: number, restInverse: Q, open = 0.64) {
  if (w <= 0.001) return
  const q = s.headFrame(restInverse)
  goal.set(side * 0.153, 0.164, 0.02).applyQuaternion(q).multiplyScalar(s.scale).add(s.body.pos(Head))
  s.hand(side, goal, 1, 0, open, w)
  fingers.set(-side * 0.43, 0.79, -0.12).applyQuaternion(q)
  normal.set(-side, -0.5, 0).applyQuaternion(q)
  s.palm(side, fingers, normal, w)
}

export type Cheer = {
  time: number
  weight: number
  style: number
  star: boolean
  /** Distance to the scorer, for team-mates arriving. */
  near: number
  slide: number
  jump: number
  running: number
}

/** Torso for a goal celebration. Runs before the arms so the shoulders carry them. */
export function cheerTorso(s: Stage, c: Cheer) {
  const { id } = s
  const w = c.weight
  const t = c.time
  if (c.star) {
    s.pitch(Spine1, -0.1 * w)
    s.pitch(Spine2, -0.06 * w)
    if (c.style === 2) {
      // Bank from wing to wing; the hips follow a little behind the shoulders.
      const bank = 0.3 * Math.sin(t * 2.5) * w * smooth(t / 0.5) * (0.35 + 0.65 * c.running)
      s.roll(Pelvis, bank * 0.4)
      s.roll(Spine1, bank * 0.6)
    }
    if (c.slide > 0.001) {
      s.pitch(Pelvis, -0.16 * c.slide)
      s.pitch(Spine1, (-0.2 - 0.05 * Math.sin(t * 5)) * c.slide)
      s.pitch(Spine2, -0.18 * c.slide)
      s.yaw(Spine1, 0.12 * Math.sin(t * 3.1) * c.slide)
    }
    if (c.jump > 0.001) {
      s.pitch(Spine1, -0.18 * c.jump)
      s.yaw(Spine2, (id % 2 ? 0.35 : -0.35) * c.jump)
    }
  } else {
    const phase = t * 5.2 + id * 1.7
    const hug = hugging(c)
    s.pitch(Spine1, (-0.07 + 0.05 * Math.sin(phase)) * w * (1 - hug))
    s.roll(Spine2, 0.07 * Math.sin(phase * 0.5) * w)
    if (hug > 0.001 && s.touch) {
      // Into him with the chest, further down when he is still on his knees.
      goal.subVectors(s.touch, s.body.pos(Spine1))
      const low = Math.max(0, 1.25 * s.scale - s.touch.y)
      const round = Math.max(-0.7, Math.min(0.7, Math.atan2(goal.dot(s.left), Math.max(0.1, goal.dot(s.dir)))))
      s.pitch(Spine, (0.1 + 0.7 * low) * hug)
      s.pitch(Spine1, (0.12 + 0.5 * low) * hug)
      s.yaw(Spine1, round * 0.4 * hug)
      s.yaw(Spine2, round * 0.4 * hug)
    }
  }
}

/** The picture stays on the net for a while, so what the scorer does with his arms waits for the cut. */
export const cheerLater = (t: number) => Math.min(t, Math.max(0.4, t - 1))

/** Who a team-mate has come to: how near he is to him, and how much of the embrace there is. */
const hugging = (c: Cheer) => (c.star ? 0 : (1 - smooth((c.near - 0.66) / 0.3)) * c.weight)

export function cheerArms(s: Stage, c: Cheer, side: number, restInverse: Q) {
  const { id } = s
  const t = c.star && c.style < 3 ? cheerLater(c.time) : c.time
  const w = c.weight
  const j = side > 0 ? 0 : 1
  const strong = side === (id % 2 ? 1 : -1)
  if (c.star) {
    const run = c.running
    if (c.style === 0) {
      // Arms fly out on the run, sweep overhead, then two hard pulls to the ribs.
      const spread = smooth(t / 0.35)
      const sky = smooth((t - 0.55) / 0.5) * (1 - smooth((t - 1.75) / 0.35))
      const pull = smooth((t - 1.75) / 0.3)
      const beat = pull * (0.5 + 0.5 * Math.cos((t - 2.05) * 7.4)) * (1 - 0.6 * smooth((t - 3.4) / 0.8))
      s.arm(side, 1 - 0.55 * sky - 0.3 * pull, 0.15 * spread + 1.15 * sky - 0.62 * pull + 0.55 * beat,
        0.05 + 0.25 * pull, 0.95 - 0.7 * sky - 0.85 * pull, 0.25 + 0.9 * sky + 0.65 * pull,
        0.12 + 0.55 * pull - 0.3 * beat, w)
      s.fist[j] = Math.max(s.fist[j], w * pull)
      s.spread[j] = w * (1 - pull)
    } else if (c.style === 1) {
      // Punch the air on the run, then slow down with a hand cupped to the ear.
      const pump = 0.5 + 0.5 * Math.sin(t * 7.2 - 0.7)
      if (strong) {
        s.arm(side, 0.45, -0.35 + 1.25 * pump, 0.62 - 0.2 * pump, -0.1, 0.95, 0.5 - 0.5 * pump, w)
        s.fist[j] = Math.max(s.fist[j], w)
      } else s.arm(side, 0.62, -0.62, -0.42 + 0.3 * pump, 0.12, -0.1, 0.8, w * 0.8)
    } else if (c.style === 2) {
      const sway = 0.12 * Math.sin(t * 2.5) * side
      const point = smooth((t - 2.7) / 0.5) * (strong ? 1 : 0)
      s.arm(side, 1 - 0.6 * point, 0.05 - sway + 0.75 * point, 0.02 + 0.5 * point,
        1 - 0.72 * point, 0.09 - sway + 0.72 * point, 0.1 + 0.62 * point, w)
      s.spread[j] = w * (1 - point)
      s.point[j] = w * point
    } else if (c.style === 3) {
      const roar = 0.12 * Math.sin(t * 5.4)
      s.arm(side, 0.5 + 0.45 * c.slide, -0.55 + (0.55 + roar) * c.slide, 0.4 * (1 - c.slide) - 0.2 * c.slide,
        0.3 + 0.55 * c.slide, 0.15 + (0.35 + roar) * c.slide, 0.75 - 0.75 * c.slide, w * Math.max(c.slide, 0.35))
      s.fist[j] = Math.max(s.fist[j], 0.9 * c.slide)
    } else {
      // Leap with one arm driving straight up; both arms pump after landing.
      const punch = strong ? c.jump : 0
      const beat = 0.5 + 0.5 * Math.sin(t * 6.6 + (strong ? 0 : 0.9))
      s.arm(side, 0.42 + 0.3 * (strong ? 0 : c.jump), -0.4 + 1.5 * punch + 0.6 * beat * (1 - c.jump),
        0.42 * (1 - punch), 0.05 + (strong ? 0 : 0.4 * c.jump), 0.75 + 0.5 * punch, 0.6 - 0.55 * punch, w)
      s.fist[j] = Math.max(s.fist[j], w)
    }
    const cup = c.style === 1 ? smooth((t - 1.32) / 0.42) * w : 0
    if (cup > 0.001) {
      if (side === (id % 2 ? -1 : 1)) {
        const q = s.headFrame(restInverse)
        goal.set(side * 0.19, 0.07, -0.01).applyQuaternion(q).multiplyScalar(s.scale).add(s.body.pos(Head))
        s.hand(side, goal, 0.55, -1, 0.39, cup)
        fingers.set(0, 1, 0.12).applyQuaternion(q)
        normal.set(-side, 0, 0).applyQuaternion(q)
        s.palm(side, fingers, normal, cup)
        s.fist[j] *= 1 - cup
        s.spread[j] = cup
      } else s.arm(side, 0.85, -0.25, 0.05, 0.8, 0.15, 0.3, cup * 0.8 * (1 - run * 0.4))
    }
    return
  }
  // Team-mates run in with their own signals and wrap their arms round the pile when they arrive.
  const close = hugging(c)
  // Dealt out in turn, so that the men beside each other never do the same.
  const kind = (Math.abs(Math.round(id)) * 2) % 5
  const beat = 0.5 + 0.5 * Math.sin(t * (6 + hash(id, 22)) + id)
  // Once he pulls up, the captured cheers take over from these running signals. Nobody runs far with his arms
  // up: he shows it for a moment, runs on with his arms, and shows it again, each in his own time.
  const round = 1.5 + 0.6 * hash(id, 23)
  const shown = (t + round * hash(id, 26)) % round
  const free = w * (1 - close) * c.running * smooth(shown / 0.18) * (1 - smooth((shown - 0.62 - 0.25 * hash(id, 27)) / 0.25))
  // One arm at least goes on running a little.
  const pumping = strong ? 1 : 0.72
  if (kind === 0) {
    s.arm(side, 0.55, 0.75 + 0.35 * beat, 0.25, 0.12, 1, 0.12, free * pumping)
    s.fist[j] = Math.max(s.fist[j], free)
  } else if (kind === 1 && strong) {
    s.arm(side, 0.45, -0.1 + 0.95 * beat, 0.5, -0.05, 1, 0.45 - 0.4 * beat, free)
    s.fist[j] = Math.max(s.fist[j], free)
  } else if (kind === 2) {
    s.arm(side, 0.95, 0.05 + 0.25 * beat, 0.05, 0.85, 0.3 + 0.2 * beat, 0.1, free * pumping)
    s.spread[j] = free
  } else if (kind === 3) {
    s.arm(side, 0.5, -0.4 + 0.2 * beat, 0.5 - 0.2 * beat, -0.25, 0.75, 0.6 - 0.2 * beat, free)
    s.fist[j] = Math.max(s.fist[j], free)
  } else if (kind === 4 && strong) {
    s.arm(side, 0.12, 0.35, 0.9, 0.02, 0.4 + 0.12 * beat, 1, free)
    s.point[j] = free
  }
  if (!s.touch) return
  if (close > 0.001) embrace(s, side, close, beat)
  // Those who come after them stand off a little and hold out one hand to him.
  const out = strong ? w * (1 - close) * (1 - smooth((c.near - 1.3) / 0.25)) * (1 - smooth((c.running - 0.2) / 0.4)) : 0
  if (out > 0.001) {
    pole.copy(s.body.pos(arm[j] + 1))
    goal.subVectors(s.touch, pole).addScaledVector(up, 0.05 + 0.12 * beat).clampLength(0, 0.5 * s.scale)
    fingers.copy(goal)
    goal.add(pole)
    s.hand(side, goal, 0.7, -0.6, 0, out * 0.9)
    s.palm(side, fingers, normal.copy(up).negate().addScaledVector(s.left, -side * 0.4), out * 0.8)
    s.spread[j] = Math.max(s.spread[j], 0.5 * out)
  }
}

/** One arm over his shoulder and round his neck, the other round his ribs, patting him. */
function embrace(s: Stage, side: number, w: number, beat: number) {
  if (!s.touch) return
  const { body, scale } = s
  const high = side === (s.id % 2 ? 1 : -1)
  // The way to him along the ground, and the way across it on this arm's side.
  u.subVectors(s.touch, body.pos(Pelvis)).setY(0)
  if (u.lengthSq() < 1e-4) u.copy(s.dir)
  u.normalize()
  f.crossVectors(up, u).multiplyScalar(side)
  goal.copy(s.touch).addScaledVector(u, (high ? 0.05 : 0.02) * scale)
    .addScaledVector(f, (high ? 0.1 : 0.21) * scale).addScaledVector(up, (high ? 0.11 + 0.035 * beat : -0.3 + 0.03 * beat) * scale)
  pole.copy(f).multiplyScalar(high ? 0.75 : 0.95).addScaledVector(up, high ? -0.35 : -0.5).addScaledVector(u, -0.2)
  body.reach(arm[side > 0 ? 0 : 1] + 1, goal, pole, w)
  // The hands lie on his back, not edge on against it.
  fingers.copy(u).addScaledVector(f, high ? -0.75 : -0.6).addScaledVector(up, high ? -0.35 : 0.1)
  normal.copy(f).multiplyScalar(-0.6).addScaledVector(u, -0.35).addScaledVector(up, high ? -0.6 : 0)
  body.palmTo(side > 0 ? 0 : 1, fingers, normal, w * 0.85)
}

/** The gesture out of a list that player `i` is on: he moves on every few seconds, in his own order. */
export function passing(list: readonly (Performance | undefined)[], i: number, time: number, every = 2.6) {
  const long = every * (0.8 + 0.5 * hash(i, 91))
  const at = time / long + 3 * hash(i, 92)
  const n = Math.floor(at)
  mood.perform = list[Math.floor(hash(i * 1.7 + n * 2.3, 93) * list.length) % list.length]
  mood.time = Math.min(time, (at - n) * long)
  return mood
}
const mood: { perform: Performance | undefined; time: number } = { perform: undefined, time: 0 }
/** Somewhere to look for a second or two: most often `to`, now and then a mate, the crowd or the ground. */
export function glance(out: V, i: number, time: number, x: number, z: number, to: V) {
  const n = Math.floor(time / (1.1 + 1.3 * hash(i, 94)) + 5 * hash(i, 95))
  const luck = hash(i * 2.1 + n * 1.3, 96)
  if (luck < 0.5) return out.copy(to)
  const turn = 2 * hash(i + n * 3.7, 97) - 1
  if (luck < 0.7) return out.set(x + 3 * turn, 1.65, z + 1.5)
  if (luck < 0.86) return out.set(x + 14 * turn, 5.5, z + (to.z > z ? 22 : -22))
  return out.set(x + 0.5 * turn, 0.1, z + Math.sign(to.z - z || 1) * 1.2)
}

/** Seconds into 'lift' when the cup goes up. */
export const liftCue = 2.4

/** Uneven rhythm of a talking body, different for everyone, about -1 to 1. */
const talking = (s: Stage, t: number) =>
  0.55 * Math.sin(t * (4.1 + 1.3 * hash(s.id, 61)) + s.id) + 0.3 * Math.sin(t * 7.3 + s.id * 2.1) + 0.25 * Math.sin(t * 2.3 + s.id * 0.7)

/** How far a fist is up in a fit of temper: once hard, once more for good measure. */
const swung = (t: number) =>
  smooth(t / 0.28) * (1 - smooth((t - 0.34) / 0.13)) + 0.6 * smooth((t - 0.95) / 0.22) * (1 - smooth((t - 1.2) / 0.13))

/** Standing performances shared by the opening, the fouls and the full-time scenes. */
export function performTorso(s: Stage, kind: Performance, time: number, w: number) {
  const beat = Math.sin(time * 5.4 + s.id)
  const life = talking(s, time)
  if (lightGestures.has(kind)) {
    // A breath in before it, and a little give after it.
    const wind = Math.exp(-(((time - 0.13) / 0.1) ** 2)), give = Math.exp(-time * 3.4) * Math.sin(time * 9)
    s.pitch(Spine1, (-0.055 * wind + 0.05 * give) * s.zeal * w)
    s.pitch(Spine2, (-0.04 * wind + 0.03 * give) * s.zeal * w)
  }
  const lead = s.id % 2 ? 1 : -1
  switch (kind) {
    case 'plead':
      s.pitch(Spine, 0.06 * w)
      s.pitch(Spine1, (0.13 + 0.05 * life) * s.zeal * w)
      s.roll(Spine2, 0.07 * Math.sin(time * 1.7 + s.id) * w)
      break
    case 'innocent':
      s.pitch(Spine1, (-0.05 + 0.05 * life) * w)
      s.yaw(Spine1, 0.16 * Math.sin(time * 1.9 + s.id) * s.zeal * w)
      s.roll(Spine2, 0.08 * lead * w)
      break
    case 'gotball':
      s.pitch(Spine1, (0.1 + 0.12 * smooth((time % 2.6 - 1.2) / 0.4)) * w)
      s.yaw(Spine1, 0.1 * lead * w)
      break
    case 'demand':
      s.pitch(Spine1, (-0.03 + 0.06 * life) * w)
      s.yaw(Spine1, -0.2 * lead * w)
      break
    case 'spot':
      s.pitch(Spine1, (0.12 + 0.05 * life) * w)
      s.yaw(Spine1, -0.18 * lead * w)
      break
    case 'headsave': {
      // Up on his toes with it, and then it all goes out of him.
      const sink = smooth((time - 0.9) / 0.7)
      s.pitch(Spine1, (-0.13 + 0.27 * sink) * w)
      s.pitch(Spine2, (-0.08 + 0.12 * sink) * w)
      break
    }
    case 'doubled': {
      const fold = smooth((time - 0.12) / 0.45) * (1 - 0.45 * smooth((time - 2.2) / 0.9))
      s.pitch(Pelvis, 0.24 * fold * w)
      s.pitch(Spine, 0.46 * fold * w)
      s.pitch(Spine1, 0.32 * fold * w)
      break
    }
    case 'clapfor':
      s.pitch(Spine1, 0.05 * w)
      s.pitch(Spine2, 0.04 * Math.max(0, Math.sin(time * 4.2)) * w)
      break
    case 'turnaway': {
      const away = smooth((time - 0.08) / 0.45) * (1 - 0.4 * smooth((time - 1.8) / 0.8))
      s.yaw(Spine1, 0.36 * lead * away * w)
      s.yaw(Spine2, 0.3 * lead * away * w)
      s.pitch(Spine1, 0.2 * away * w)
      s.roll(Spine1, 0.07 * lead * away * w)
      break
    }
    case 'watchshot': {
      // Leaning after it, as if that would help.
      const lean = smooth(time / 0.5) * (1 - smooth((time - 1.6) / 0.5))
      s.pitch(Spine1, 0.1 * lean * w)
      s.roll(Spine1, 0.1 * lead * lean * w)
      break
    }
    case 'rage':
      s.pitch(Spine1, (0.24 * smooth((time - 0.34) / 0.12) * (1 - 0.6 * smooth((time - 1.4) / 0.6)) - 0.14 * swung(time)) * s.zeal * w)
      s.yaw(Spine1, (0.2 * swung(time) - 0.12) * -lead * w)
      break
    case 'armup':
    case 'flagup':
      s.pitch(Spine1, -0.04 * w)
      break
    case 'behind':
      s.pitch(Spine1, -0.05 * w)
      s.roll(Pelvis, -0.04 * lead * w)
      break
    case 'onehip':
      s.roll(Pelvis, 0.06 * lead * w)
      s.roll(Spine1, -0.06 * lead * w)
      break
    case 'arms':
      s.pitch(Spine1, -0.03 * w)
      s.roll(Pelvis, 0.045 * lead * w)
      break
    case 'talk':
      s.yaw(Spine1, 0.12 * life * w)
      s.pitch(Spine1, 0.06 * w)
      break
    case 'socks':
      s.pitch(Pelvis, 0.42 * w)
      s.pitch(Spine, 0.52 * w)
      s.pitch(Spine1, 0.36 * w)
      s.roll(Spine1, -0.16 * lead * w)
      break
    case 'help':
      s.pitch(Pelvis, 0.16 * w)
      s.pitch(Spine, (0.34 - 0.3 * smooth((time - 0.8) / 0.6)) * w)
      s.pitch(Spine1, (0.2 - 0.26 * smooth((time - 0.8) / 0.6)) * w)
      break
    case 'helped':
      s.pitch(Spine, 0.42 * (1 - smooth(time / 0.9)) * w)
      s.pitch(Spine1, 0.3 * (1 - smooth(time / 1)) * w)
      break
    case 'pull':
      s.yaw(Spine1, 0.16 * lead * w)
      s.pitch(Spine1, 0.07 * w)
      break
    case 'pat':
      s.pitch(Spine1, 0.08 * w)
      break
    case 'leg':
      s.pitch(Spine, (0.28 + 0.06 * Math.sin(time * 2.3)) * w)
      s.pitch(Spine1, (0.3 + 0.07 * Math.sin(time * 2.3 + 0.5)) * w)
      s.roll(Spine1, 0.13 * Math.sin(time * 1.15 + 0.4) * w)
      break
    case 'call':
      s.pitch(Spine1, 0.05 * w)
      s.yaw(Spine1, 0.12 * w)
      break
    case 'waveback':
      s.pitch(Spine1, (0.02 + 0.05 * life) * w)
      s.yaw(Spine1, 0.2 * Math.sin(time * 1.6) * w)
      break
    case 'write':
      s.pitch(Spine1, 0.1 * w)
      break
    case 'wipe':
      s.pitch(Spine1, 0.05 * Math.sin(time * 1.4) * w)
      break
    case 'sleeve':
      s.yaw(Spine1, 0.1 * lead * w)
      s.pitch(Spine1, 0.06 * w)
      break
  }
  if (kind === 'knees') {
    s.pitch(Spine, 0.42 * w)
    s.pitch(Spine1, (0.24 + 0.02 * Math.sin(time * 3.4)) * w)
  } else if (kind === 'crouch') {
    s.pitch(Spine, 0.3 * w)
    s.pitch(Spine1, 0.28 * w)
  } else if (kind === 'sit' || kind === 'kneel') {
    s.pitch(Spine, (kind === 'sit' ? 0.2 : 0.12) * w)
    s.pitch(Spine1, 0.2 * w)
  } else if (kind === 'circle') {
    s.pitch(Spine, 0.16 * w)
    s.pitch(Spine1, 0.12 * w)
  } else if (kind === 'lift' || kind === 'raise') {
    s.pitch(Spine1, (kind === 'lift' && time < liftCue ? 0.07 : -0.1) * w)
    s.yaw(Spine1, 0.12 * Math.sin(time * 1.6 + s.id) * w)
  } else if (kind === 'jump') {
    s.pitch(Spine1, (0.03 + 0.05 * beat) * w)
  } else if (kind === 'hips') {
    s.pitch(Spine1, 0.05 * w)
  } else if (kind === 'shake') {
    s.pitch(Spine1, 0.09 * w)
    s.yaw(Spine1, 0.16 * w)
  }
}

export function performArms(s: Stage, kind: Performance, time: number, w: number, side: number, restInverse: Q) {
  const j = side > 0 ? 0 : 1
  const beat = 0.5 + 0.5 * Math.sin(time * (5.6 + hash(s.id, 31)) + s.id)
  const strong = side === (s.id % 2 ? 1 : -1)
  const life = talking(s, time + (strong ? 0 : 0.35))
  const z = s.zeal
  const { body, dir, left } = s
  // One arm is always a little later and lower than the other.
  const both = w * (strong ? 1 : smooth((time - 0.12) / 0.4) * 0.93)
  const fore = () => fingers.subVectors(body.pos(arm[j] + 3), body.pos(arm[j] + 2)).normalize()
  switch (kind) {
    case 'plead': {
      // Palms together, shaken at him; now and then they fly apart.
      const apart = smooth(Math.sin(time * 1.35 + s.id * 1.3) * 3 - 1.9)
      s.near(goal, Spine2, side, 0.035 + 0.2 * apart, -0.02 + 0.05 * life * z, 0.35 + 0.05 * z)
      s.hand(side, goal, 0.62, -0.78, 0, both)
      fingers.copy(up).addScaledVector(dir, 0.5 + 0.6 * apart)
      normal.copy(left).multiplyScalar(-side).addScaledVector(up, apart)
      s.palm(side, fingers, normal, both)
      s.spread[j] = both * apart
      break
    }
    case 'innocent':
      s.arm(side, 0.62 + 0.12 * z, -0.62 + 0.14 * z + 0.1 * life, 0.28 + (strong ? 0.1 : 0),
        0.6 + 0.12 * z, 0.08 + 0.22 * life * z, 0.66, both)
      s.palm(side, fore(), up, both)
      s.spread[j] = both
      break
    case 'gotball': {
      // Draws the ball in the air with both hands, then shows where he won it.
      const turn = time % 2.6
      const show = smooth((turn - 1.25) / 0.3) * (1 - smooth((turn - 2.35) / 0.25))
      const round = Math.PI * (0.1 + 0.8 * smooth((turn - 0.15) / 0.9))
      s.near(goal, Spine2, side, 0.05 + 0.17 * Math.sin(round), 0.02 + 0.17 * Math.cos(round), 0.4)
      s.hand(side, goal, 0.75, -0.6, 0, both * (1 - show))
      s.face(side, 0, 0.3, 1, -1, 0, 0, both * (1 - show))
      if (strong) s.arm(side, 0.22, -0.72 + 0.1 * life, 0.6, 0.06, -0.5 + 0.12 * beat, 0.85, w * show)
      else s.arm(side, 0.6, -0.72, 0.2, 0.5, 0.05, 0.7, both * show * 0.9)
      s.grip[j] = both * 0.7 * (1 - show)
      s.point[j] = strong ? show * w : 0
      break
    }
    case 'demand':
      if (strong) {
        // Waves a card that is not there.
        s.arm(side, 0.34, 0.48 + 0.2 * z, 0.32, 0.1 + 0.24 * life * z, 1, 0.12 + 0.14 * beat, w)
        s.face(side, -0.1, 1, 0.12, 0, 0, 1, w * 0.8)
        s.fist[j] = Math.max(s.fist[j], 0.62 * w)
      } else s.arm(side, 0.5, -0.7, 0.25, 0.42, 0.02 + 0.2 * life, 0.7, both * 0.85)
      break
    case 'spot':
      if (strong) {
        s.arm(side, 0.3, -0.34 - 0.08 * life, 0.78, 0.14, -0.36 + 0.16 * beat * z, 0.92, w)
        s.point[j] = w
      } else s.arm(side, 0.46, -0.84, 0.05, 0.3, -0.4, 0.5, both * 0.6)
      break
    case 'no':
      if (!strong) s.arm(side, 0.42, -0.72, 0.36, 0.25, 0.18, 0.78, both * 0.5)
      else {
        s.arm(side, 0.36, -0.6, 0.46, -0.1 + 0.42 * Math.sin(time * 6.2 + s.id), 0.26, 0.86, w * 0.85)
        s.spread[j] = w
      }
      break
    case 'behind':
      // Hands clasped behind the back, shoulders open.
      s.near(goal, Pelvis, side, -0.075 + (strong ? 0.03 : 0), 0.05 + 0.01 * Math.sin(time * 1.3), -0.175)
      s.hand(side, goal, 0.7, -0.35, -0.55, both)
      s.palm(side, fore().addScaledVector(left, -side * 0.6), normal.copy(dir).negate(), both)
      s.fist[j] = Math.max(s.fist[j], 0.4 * both)
      break
    case 'onehip':
      if (strong) onHips(s, side, w)
      else {
        s.arm(side, 0.2, -0.95, 0.04 + 0.04 * Math.sin(time * 0.9), 0.08, -0.86, 0.38, both * 0.6)
        s.fist[j] = Math.max(s.fist[j], 0.3 * both)
      }
      break
    case 'belt':
      // Thumbs in the waistband.
      s.near(goal, Pelvis, side, 0.125, 0.07, 0.115)
      s.hand(side, goal, 0.8, -0.35, -0.3, both)
      s.face(side, -0.2, -0.85, 0.3, -0.7, 0, -0.6, both)
      s.fist[j] = Math.max(s.fist[j], 0.55 * both)
      break
    case 'arms':
      s.near(goal, Spine2, side, -0.13, -0.13 + (strong ? 0.035 : -0.02) + 0.008 * Math.sin(time * 1.9), 0.2)
      s.hand(side, goal, 0.92, -0.5, 0.1, both)
      fingers.copy(left).multiplyScalar(-side).addScaledVector(up, strong ? 0.25 : -0.1)
      normal.copy(dir).negate()
      s.palm(side, fingers, normal, both)
      break
    case 'wipe': {
      if (!strong) break
      // Forearm across the brow, then the hand down the shirt.
      const down = smooth((time - 1.1) / 0.5)
      const across = 0.09 * Math.cos(Math.min(time, 1.1) * 3.4)
      const q = s.headFrame(restInverse)
      goal.set(side * across, 0.1, 0.15).applyQuaternion(q).multiplyScalar(s.scale).add(body.pos(Head))
      s.near(pole2, Pelvis, side, 0.16, 0.12 - 0.06 * beat, 0.13)
      goal.lerp(pole2, down)
      const held = w * (1 - smooth((time - 2) / 0.5))
      s.hand(side, goal, 0.8, 0.2 * (1 - down), 0.45, held)
      s.face(side, -1 + 0.4 * down, 0.15 - 0.65 * down, 0, 0, 0, -1, held)
      break
    }
    case 'talk':
      if (strong) {
        // A hand over the mouth, so that nobody reads his lips.
        const q = s.headFrame(restInverse)
        goal.set(side * 0.02, -0.045, 0.145).applyQuaternion(q).multiplyScalar(s.scale).add(body.pos(Head))
        const hide = smooth(Math.sin(time * 0.9 + s.id) * 2.5 + 1.1)
        s.hand(side, goal, 0.55, -0.8, 0.25, w * hide)
        s.face(side, -0.5, 0.8, 0, 0, 0, -1, w * hide)
        s.arm(side, 0.4, -0.72, 0.35, 0.2, 0.15 + 0.2 * life, 0.75, w * (1 - hide) * 0.8)
      } else s.arm(side, 0.42, -0.82, 0.16, 0.32, -0.12 + 0.28 * life, 0.72, both * 0.75)
      break
    case 'socks': {
      const shin = leg[strong ? j : 1 - j]
      goal.copy(body.pos(shin + 1)).lerp(body.pos(shin + 2), 0.35 + 0.18 * Math.sin(time * 4.4))
        .addScaledVector(left, side * 0.055 * s.scale).addScaledVector(dir, 0.045 * s.scale)
      s.hand(side, goal, 0.75, 0.2, 0.2, both)
      // Fingers round the calf, palm on the sock.
      fingers.subVectors(body.pos(shin + 2), body.pos(shin + 1)).normalize().multiplyScalar(0.6).addScaledVector(left, -side * 0.5)
      normal.copy(left).multiplyScalar(-side * 0.8).addScaledVector(dir, -0.6)
      s.palm(side, fingers, normal, both)
      s.fist[j] = Math.max(s.fist[j], 0.3 * both)
      break
    }
    case 'sleeve': {
      // Tugs a cuff or rolls a sleeve with the other hand.
      if (strong) s.arm(side, 0.36, -0.74, 0.5, -0.24, 0.2, 0.85, w)
      else {
        const other = arm[1 - j]
        goal.copy(body.pos(other + 2)).lerp(body.pos(other + 3), 0.45 + 0.4 * Math.sin(time * 3.1)).addScaledVector(up, 0.045)
        s.hand(side, goal, 0.7, -0.6, 0.1, both)
        s.face(side, -1, 0, 0.3, 0, -1, 0, both)
        s.fist[j] = Math.max(s.fist[j], 0.45 * both)
      }
      break
    }
    case 'help':
      if (strong && s.touch) {
        s.hand(side, s.touch, 0.5, -0.5, -0.3, w)
        s.face(side, 0, 0.3, 0.9, -1, 0, 0, w)
        s.fist[j] = Math.max(s.fist[j], 0.6 * smooth((time - 0.5) / 0.3) * w)
      } else if (strong) s.arm(side, 0.2, -0.62, 0.7, 0.05, -0.5, 0.9, w)
      else s.arm(side, 0.6, -0.55, -0.2, 0.5, -0.4, 0.45, both * 0.8)
      break
    case 'helped':
      if (strong && s.touch) {
        s.hand(side, s.touch, 0.4, -0.7, -0.2, w)
        s.face(side, 0, 0.3, 0.9, -1, 0, 0, w)
        s.fist[j] = Math.max(s.fist[j], 0.6 * w)
      } else s.arm(side, 0.5, -0.8, -0.2, 0.4, -0.5, 0.4, both * 0.8)
      break
    case 'pat':
      if (strong && s.touch) {
        goal.copy(s.touch).addScaledVector(up, 0.035 * beat)
        s.hand(side, goal, 0.55, -0.6, -0.2, w)
        s.face(side, 0, -0.35, 0.9, 0, -1, 0, w)
        s.spread[j] = 0.6 * w
      } else if (!strong) s.arm(side, 0.4, -0.85, 0.15, 0.3, -0.2, 0.6, both * 0.5)
      break
    case 'pull':
      if (s.touch) {
        goal.copy(s.touch).addScaledVector(up, strong ? 0.02 : -0.2).addScaledVector(dir, strong ? 0 : 0.06)
        s.hand(side, goal, 0.6, -0.5, -0.2, strong ? w : both * 0.85)
        s.face(side, -0.1, -0.35, 0.9, 0, -1, 0, strong ? w : both * 0.85)
      } else s.arm(side, 0.5, -0.2, 0.7, 0.2, 0.1, 0.95, both)
      break
    case 'leg': {
      const shin = leg[s.id % 2 ? 0 : 1]
      goal.copy(body.pos(shin + 1)).lerp(body.pos(shin + 2), 0.3 + (strong ? 0.1 : 0) + 0.05 * Math.sin(time * 1.7))
        .addScaledVector(left, side * 0.05 * s.scale).addScaledVector(up, 0.055 * s.scale)
      s.hand(side, goal, 0.7, -0.3, -0.35, both)
      // Both hands closed round the shin.
      fingers.subVectors(body.pos(shin + 2), body.pos(shin + 1)).normalize().multiplyScalar(0.4).addScaledVector(left, -side * 0.7)
      normal.copy(left).multiplyScalar(-side * 0.6).addScaledVector(up, -0.8)
      s.palm(side, fingers, normal, both)
      s.fist[j] = Math.max(s.fist[j], 0.35 * both)
      break
    }
    case 'call':
      if (side < 0) {
        // Come here: the fingers do it twice, then once more.
        const curl = smooth(Math.sin(time * 6.4) * 1.4)
        s.arm(side, 0.3, -0.42, 0.72, 0.02, 0.2 + 0.62 * curl, 0.85 - 0.55 * curl, w)
        s.spread[j] = w * (1 - curl)
      } else s.arm(side, 0.34, -0.9, 0.05, 0.12, -0.7, 0.5, both * 0.5)
      break
    case 'waveback':
      s.arm(side, 0.42 + 0.06 * life, -0.42, 0.62, 0.16, 0.24, 0.72 + 0.22 * beat, both)
      fingers.copy(up).addScaledVector(dir, 0.35).addScaledVector(left, side * 0.2)
      s.palm(side, fingers, normal.copy(dir), both)
      s.spread[j] = both
      break
    case 'reach':
      if (side < 0) {
        s.near(goal, Spine2, side, -0.045, 0.0, 0.135)
        s.hand(side, goal, 0.75, -0.6, 0.2, w)
        s.face(side, -0.8, 0.35, 0, 0, 0, -1, w)
      } else s.arm(side, 0.36, -0.9, 0.08, 0.14, -0.6, 0.5, both * 0.5)
      break
    case 'write':
      if (side > 0) {
        s.near(goal, Spine2, side, 0.02, -0.16, 0.29)
        s.hand(side, goal, 0.72, -0.72, 0, both)
        s.palm(side, fingers.copy(dir).addScaledVector(left, -side * 0.7), up, both)
      } else {
        s.near(goal, Spine2, side, -0.01 + 0.03 * Math.sin(time * 9), -0.105 + 0.012 * Math.sin(time * 23), 0.3)
        s.hand(side, goal, 0.8, -0.5, 0, w)
        s.face(side, -0.6, -0.25, 0.8, -0.3, -1, 0, w)
        s.fist[j] = Math.max(s.fist[j], 0.55 * w)
      }
      break
    case 'toss':
      if (side < 0) {
        // The coin goes up off the thumb and is caught on the back of the hand.
        const flick = Math.exp(-(((time - 0.75) / 0.12) ** 2))
        s.near(goal, Spine2, side, 0.02, -0.12 + 0.16 * flick, 0.36)
        s.hand(side, goal, 0.6, -0.75, 0, w)
        s.face(side, -0.35, 0.1, 1, 0, 1, 0, w)
        s.fist[j] = 0.5 * w
      } else {
        const cover = smooth((time - 1.35) / 0.2)
        s.near(goal, Spine2, side, -0.02 + 0.2 * (1 - cover), -0.08 - 0.12 * (1 - cover), 0.35)
        s.hand(side, goal, 0.6, -0.75, 0, w * (0.35 + 0.65 * cover))
        // The palm turns over inwards on its way to the coin.
        s.face(side, -0.6, 0, 0.8, -4 * cover * (1 - cover), 1 - 2 * cover, 0, w * (0.35 + 0.65 * cover))
      }
      break
    case 'raise':
      s.arm(side, 0.5, 0.95 + 0.08 * beat, 0.12, 0.24, 1, 0.02, w)
      s.face(side, 0.2, 1, 0.05, -0.6, 0, 0.8, w * 0.7)
      s.spread[j] = w
      break
    case 'jump':
      s.arm(side, 0.5, 0.45 + 0.45 * beat, 0.35, 0.1, 1, 0.2, w)
      s.fist[j] = Math.max(s.fist[j], w)
      break
    case 'pump':
      if (strong) {
        s.arm(side, 0.42, -0.35 + 0.8 * beat, 0.5, -0.1, 0.9, 0.55 - 0.3 * beat, w)
        s.fist[j] = Math.max(s.fist[j], w)
      }
      break
    case 'point':
      if (side === s.signSide()) {
        if (s.touch) aimAt(s, side, 0.14, w)
        else s.arm(side, 0.3, 0.55 + 0.05 * beat, 0.7, 0.16, 0.7, 0.75, w)
        s.point[j] = w
      }
      break
    case 'beckon':
      s.arm(side, 0.7, -0.35, 0.4, 0.35, 0.2 + 0.7 * beat, 0.6 - 0.35 * beat, w)
      s.spread[j] = w
      break
    case 'hips':
      onHips(s, side, w)
      break
    case 'head':
      onHead(s, side, w, restInverse, 0.6)
      break
    case 'knees':
      onKnees(s, side, w)
      break
    case 'crouch':
    case 'kneel':
    case 'sit':
      // Forearms resting across the thighs, head low.
      s.near(goal, leg[j] + 1, -side, 0.02, 0.05, 0.02)
      s.hand(side, goal, 0.8, -0.2, -0.3, w)
      s.palm(side, fore().addScaledVector(left, -side * 0.35), normal.copy(up).negate(), w * 0.7)
      break
    case 'lift': {
      // Both hands round the cup at the waist, then up over the head on the cue.
      const high = smooth((time - liftCue) / 0.44)
      s.near(goal, Head, side, 0.12, -0.52 + 0.98 * high + 0.04 * high * Math.sin(time * 5.4),
        0.3 - 0.16 * high + 0.14 * Math.sin(Math.PI * high))
      s.hand(side, goal, 0.8, -0.1 - 0.5 * (1 - high), 0.5 * high, w)
      fingers.copy(up).multiplyScalar(0.3 + 0.7 * high).addScaledVector(s.dir, 1 - high)
      normal.copy(s.left).multiplyScalar(-side)
      s.palm(side, fingers, normal, w)
      break
    }
    case 'hug':
      embrace(s, side, w, beat)
      break
    case 'circle':
      {
        // An arm round the neck of the man on either side, elbows bent and hanging. Where nobody stands it rests.
        const to = side > 0 ? s.touch : s.touch2
        if (!to) {
          resting(s, side, w)
          break
        }
        goal.copy(to).addScaledVector(up, s.air + (side > 0 ? 0.03 : -0.07))
        s.hand(side, goal, 0.2, -0.3, -0.9, w)
        s.face(side, 0.75, -0.55, -0.2, -0.2, -1, 0.35, w * 0.85)
        s.spread[j] = 0.3 * w
      }
      break
    case 'shake':
      if (side < 0) {
        const pump = Math.sin(time * 11) * Math.exp(-(((time - 0.7) / 0.5) ** 2))
        if (s.touch) s.hand(side, goal.copy(s.touch).addScaledVector(up, 0.035 * pump), 0.4, -0.85, -0.2, w)
        else s.arm(side, 0.2, -0.75, 0.55, -0.12, 0.02 + 0.06 * pump, 1, w)
        s.face(side, -0.12, 0.05 + 0.1 * pump, 1, -1, 0, 0, w)
        s.fist[j] = Math.max(s.fist[j], 0.55 * w)
      }
      break
    case 'clap':
      // The arms are captured; only the hands are missing from it.
      s.spread[j] = 0.7 * w
      break
    case 'wave':
      s.spread[j] = 0.9 * w
      break
    case 'armup':
      if (side === s.signSide()) {
        // Up past the front of him, and held there until they have all seen it.
        const high = smooth(time / 0.36)
        s.arm(side, 0.16, -0.25 + 1.25 * high, 0.08 + 0.7 * (1 - high), 0.03, 0.55 + 0.45 * high, 0.05 + 0.5 * (1 - high), w)
        s.face(side, -0.05, 1, 0.1 + 0.4 * (1 - high), -0.3, 0, 1, w * 0.85)
        s.spread[j] = 0.75 * w
      } else resting(s, side, both)
      break
    case 'armout':
      if (side === s.signSide()) {
        const out = smooth(time / 0.32)
        if (s.touch) aimAt(s, side, 0.05, w)
        else s.arm(side, 0.96, -0.5 + 0.58 * out, 0.02 + 0.5 * (1 - out), 0.95, 0.06, 0.26 + 0.5 * (1 - out), w)
        s.palm(side, fore(), normal.copy(up).negate().addScaledVector(dir, 0.35), w * 0.85)
        s.spread[j] = 0.5 * w
      } else resting(s, side, both)
      break
    case 'flagup':
    case 'flagout':
      // The flag is in the right hand. It goes up in front of him, never through him.
      if (side < 0) {
        const high = smooth(time / 0.3)
        const wide = kind === 'flagout' ? 0.6 : 0
        s.arm(side, 0.16 + wide, -0.2 + (1.2 - 0.5 * wide) * high, 0.08 + 0.6 * (1 - high),
          0.03 + wide, 0.4 + (0.6 - 0.35 * wide) * high, 0.06 + 0.5 * (1 - high), w)
        s.palm(side, fore(), normal.copy(dir).addScaledVector(left, -side * 0.3), w * 0.8)
        s.fist[j] = w
      } else resting(s, side, both)
      break
    case 'flagdown':
      if (side < 0) {
        // Held low and a little away from the leg, so that the cloth hangs clear.
        s.arm(side, 0.22, -0.97, 0.02, 0.17, -0.94, 0.2, w * 0.9)
        s.palm(side, fore(), normal.copy(left).multiplyScalar(-side), w * 0.8)
        s.fist[j] = w
      } else resting(s, side, both)
      break
    // Captured, but on the run, or with a file that lacks the clip, these have to do.
    case 'headsave':
      onHead(s, side, w * smooth(time / 0.3), restInverse, 0.85 - 0.45 * smooth((time - 0.7) / 0.8))
      break
    case 'doubled': {
      const low = smooth((time - 0.55) / 0.4)
      onHead(s, side, w * (1 - low), restInverse, 0.5)
      onKnees(s, side, both * low)
      break
    }
    case 'clapfor': {
      // Over his head towards the man who played it: a few claps, a breath, a few more.
      const apart = 0.5 - 0.5 * Math.cos(time * (22 + 3 * hash(s.id, 32)))
      const on = 0.35 + 0.65 * smooth(Math.sin(time * 2.1 + 0.7) * 3 + 1.8)
      s.near(goal, Head, side, 0.022 + 0.12 * apart * on, 0.02 + (strong ? 0.02 : 0), 0.32)
      s.hand(side, goal, 0.75, -0.55, -0.1, w)
      s.face(side, -0.15, 0.85, 0.45, -1, 0, 0.1, w)
      s.spread[j] = 0.7 * w
      break
    }
    case 'turnaway': {
      // Throws the chance away with one hand, then a hand on the hip.
      const flung = smooth((time - 0.15) / 0.22)
      if (strong) {
        s.arm(side, 0.42, -0.05 - 0.8 * flung, 0.5 - 0.45 * flung, 0.2, 0.55 - 1.25 * flung, 0.7 - 0.3 * flung, w * smooth(time / 0.15))
        s.spread[j] = 0.5 * w * (1 - smooth((time - 0.8) / 0.4))
      } else onHips(s, side, w * smooth((time - 0.7) / 0.5))
      break
    }
    case 'watchshot': {
      const hope = smooth(time / 0.4) * (1 - smooth((time - 1.6) / 0.45))
      s.arm(side, 0.5, -0.72 + 0.3 * hope, 0.32, 0.12, 0.35 + 0.4 * hope, 0.72, both * (0.3 + 0.7 * hope))
      s.palm(side, fore().addScaledVector(up, 0.25), normal.copy(dir).multiplyScalar(0.5).addScaledVector(left, -side), both * hope)
      s.spread[j] = both * hope
      break
    }
    case 'rage': {
      const high = swung(time - (strong ? 0 : 0.05))
      s.arm(side, 0.36, -0.82 + (strong ? 1.15 : 0.6) * high, 0.25 + 0.3 * high, -0.05, 0.05 + 0.85 * high, 0.75 - 0.35 * high, both)
      s.fist[j] = Math.max(s.fist[j], w)
      break
    }
  }
}

/** The arm that has nothing to say hangs where it would. */
function resting(s: Stage, side: number, w: number) {
  s.arm(side, 0.2, -0.96, 0.03, 0.12, -0.9, 0.3, w * 0.6)
}
/** A straight arm at whatever he means, a little above it so that it reads from afar. */
function aimAt(s: Stage, side: number, above: number, w: number) {
  u.subVectors(s.touch!, s.body.pos(arm[side > 0 ? 0 : 1] + 1)).normalize()
  u.y = Math.max(-0.7, u.y) + above
  const ahead = u.dot(s.dir), out = u.dot(s.left) * side
  s.arm(side, out, u.y, ahead + 0.08, out, u.y + 0.04, ahead - 0.04, w)
}

export type Reaction = 'appeal' | 'protest' | 'calm' | 'hurt' | 'warn' | 'disbelief' | 'dismiss'

export function reactTorso(s: Stage, kind: Reaction, age: number, w: number) {
  const turnSide = s.id % 2 ? -1 : 1
  const beat = 0.5 + 0.5 * Math.sin(age * 5.4 + s.id * 0.8 + 0.7 * Math.sin(age * 2.9))
  const pitch = kind === 'hurt' ? 0.7 + 0.07 * beat
    : kind === 'disbelief' ? -0.15 + 0.25 * smooth((age - 1) / 1.4)
      : kind === 'appeal' ? -0.09 : 0.055 + 0.095 * beat
  s.pitch(Spine1, pitch * w * 0.65)
  s.pitch(Spine2, pitch * w * 0.35)
  s.yaw(Spine1, turnSide * (beat - 0.5) * 0.27 * w)
  s.roll(Spine2, -turnSide * ((kind === 'hurt' ? 0.16 : 0) + 0.04 * beat) * w)
}

export function reactArms(s: Stage, kind: Reaction, age: number, w: number, side: number, signal: number, restInverse: Q) {
  const j = side > 0 ? 0 : 1
  const { body, dir, left } = s
  const main = side === (s.id % 2 ? -1 : 1)
  const beat = 0.5 + 0.5 * Math.sin(age * 5.4 + s.id * 0.8 + 0.7 * Math.sin(age * 2.9))
  const pulse = 0.5 + 0.5 * Math.sin(age * 5.4 + side * 0.48 + s.id * 0.8)
  const emphasis = smooth(age / 0.38) * (1 - smooth((age - 0.54) / 0.48))
  const along = () => fingers.subVectors(body.pos(arm[j] + 3), body.pos(arm[j] + 2))
  switch (kind) {
    case 'appeal': {
      const settle = smooth((age - 0.92) / 0.86)
      const lift = main ? 0.8 + 0.16 * pulse - 0.75 * settle : 0.16 + 0.45 * beat + 0.18 * emphasis - 0.98 * settle
      s.arm(side, 0.65, lift, 0.36, 0.11, 0.91 - 0.55 * settle, 0.28 + 0.55 * settle + 0.2 * pulse, w)
      normal.copy(left).multiplyScalar(-side).addScaledVector(dir, 0.8)
      s.palm(side, along(), normal, w)
      s.spread[j] = w
      break
    }
    case 'protest':
      s.arm(side, 0.58 + 0.27 * emphasis, -0.74 + 0.35 * pulse, 0.39,
        0.26 - 0.46 * pulse, 0.18 + 0.52 * pulse + 0.26 * emphasis, 0.82, w)
      s.palm(side, along(), up, w)
      s.spread[j] = w
      break
    case 'calm':
      s.arm(side, 0.42, -0.65 - 0.12 * pulse, 0.45, 0.15, -0.15 - 0.28 * beat, 0.92, w)
      fingers.copy(dir).addScaledVector(up, -0.12 * beat)
      normal.copy(up).negate()
      s.palm(side, fingers, normal, w)
      s.spread[j] = w
      break
    case 'warn':
      if (side === 1) {
        s.arm(side, 0.24, -0.64 + 0.29 * beat, 0.66, -0.05, 0.52 + 0.42 * pulse, 0.63, w)
        s.point[j] = w
      } else s.arm(side, 0.31, -0.97, -0.21, -0.18, -0.72, 0.43, w * (1 - signal))
      s.spread[j] = w
      break
    case 'dismiss':
      if (side === 1) {
        s.arm(side, 0.89, 0.13 + 0.09 * emphasis, 0.42, 0.72, 0.18, 0.72, w)
        s.point[j] = w
      }
      break
    case 'hurt':
      if (main) {
        goal.copy(body.pos(leg[j])).lerp(body.pos(leg[j] + 1), 0.2)
          .addScaledVector(left, side * 0.06 * s.scale).addScaledVector(dir, 0.085 * s.scale)
        s.hand(side, goal, 1, 0, -0.48, w)
        s.face(side, -0.25, -1, 0.1, -0.4, 0, -0.9, w)
      } else s.arm(side, 0.44, -0.87, -0.33, -0.31, -0.68, 0.61, w)
      break
    case 'disbelief':
      onHead(s, side, w, restInverse, 0.64 + 0.28 * beat)
      break
  }
}

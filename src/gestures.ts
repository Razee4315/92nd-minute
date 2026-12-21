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
const fingers = new V()
const normal = new V()
const headQ = new Q()

export type Performance =
  | 'raise' | 'pump' | 'clap' | 'wave' | 'hips' | 'head' | 'knees' | 'crouch' | 'sit'
  | 'jump' | 'lift' | 'hug' | 'circle' | 'shake' | 'point' | 'kneel' | 'beckon'

/** Everything a gesture needs to know about the player for this frame. */
export class Stage {
  dir = new V()
  left = new V()
  scale = 1
  id = 0
  /** 0 open hand, 1 fist, per side. */
  fist: [number, number] = [0, 0]
  spread: [number, number] = [0, 0]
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
    s.pitch(Spine1, (-0.07 + 0.05 * Math.sin(phase)) * w)
    s.roll(Spine2, 0.07 * Math.sin(phase * 0.5) * w)
  }
}

export function cheerArms(s: Stage, c: Cheer, side: number, restInverse: Q) {
  const { id } = s
  const t = c.time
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
      s.spread[j] = w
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
        goal.set(side * 0.176, 0.033, -0.021).applyQuaternion(q).multiplyScalar(s.scale).add(s.body.pos(Head))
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
  const close = 1 - smooth((c.near - 1.05) / 0.75)
  const kind = Math.floor(hash(id, 21) * 5)
  const beat = 0.5 + 0.5 * Math.sin(t * (6 + hash(id, 22)) + id)
  // Once he pulls up, the captured cheers take over from these running signals.
  const free = w * (1 - close) * c.running
  if (kind === 0) {
    s.arm(side, 0.55, 0.85 + 0.2 * beat, 0.25, 0.12, 1, 0.12, free)
    s.fist[j] = Math.max(s.fist[j], free)
  } else if (kind === 1 && strong) {
    s.arm(side, 0.45, -0.1 + 0.95 * beat, 0.5, -0.05, 1, 0.45 - 0.4 * beat, free)
    s.fist[j] = Math.max(s.fist[j], free)
  } else if (kind === 2) {
    s.arm(side, 0.95, 0.12 + 0.1 * beat, 0.05, 0.9, 0.3, 0.1, free)
    s.spread[j] = free
  } else if (kind === 3) {
    s.arm(side, 0.5, -0.4 + 0.2 * beat, 0.5 - 0.2 * beat, -0.25, 0.75, 0.6 - 0.2 * beat, free)
    s.fist[j] = Math.max(s.fist[j], free)
  } else if (kind === 4 && strong) {
    s.arm(side, 0.12, 0.35, 0.9, 0.02, 0.4 + 0.12 * beat, 1, free)
  }
  if (close > 0.001) embrace(s, side, close * w, beat)
}

function embrace(s: Stage, side: number, w: number, beat: number) {
  const high = side === (s.id % 2 ? 1 : -1)
  s.arm(side, 0.62, high ? 0.25 + 0.08 * beat : -0.32, 0.75, -0.42, high ? 0.12 : 0.05, 0.9, w)
}

/** Seconds into 'lift' when the cup goes up. */
export const liftCue = 2.4

/** Standing performances shared by the opening and full-time scenes. */
export function performTorso(s: Stage, kind: Performance, time: number, w: number) {
  const beat = Math.sin(time * 5.4 + s.id)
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
  switch (kind) {
    case 'raise':
      s.arm(side, 0.5, 0.95 + 0.08 * beat, 0.12, 0.24, 1, 0.02, w)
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
      if (strong) s.arm(side, 0.3, 0.55 + 0.05 * beat, 0.7, 0.16, 0.7, 0.75, w)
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
      s.arm(side, 0.96, 0.05, 0.22, 0.86, 0.06, 0.32, w)
      break
    case 'shake':
      if (side < 0) {
        s.arm(side, 0.2, -0.75, 0.55, -0.12, 0.02 + 0.06 * Math.sin(time * 11), 1, w)
      }
      break
    case 'clap':
    case 'wave':
      break
  }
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
        s.fist[j] = 0.6 * w
      } else s.arm(side, 0.31, -0.97, -0.21, -0.18, -0.72, 0.43, w * (1 - signal))
      s.spread[j] = w
      break
    case 'dismiss':
      if (side === 1) {
        s.arm(side, 0.89, 0.13 + 0.09 * emphasis, 0.42, 0.72, 0.18, 0.72, w)
        s.fist[j] = 0.88 * w
      }
      break
    case 'hurt':
      if (main) {
        goal.copy(body.pos(leg[j])).lerp(body.pos(leg[j] + 1), 0.2)
          .addScaledVector(left, side * 0.06 * s.scale).addScaledVector(dir, 0.085 * s.scale)
        s.hand(side, goal, 1, 0, -0.48, w)
        body.aim(arm[j] + 3, fingers.copy(up).negate(), w)
      } else s.arm(side, 0.44, -0.87, -0.33, -0.31, -0.68, 0.61, w)
      break
    case 'disbelief':
      onHead(s, side, w, restInverse, 0.64 + 0.28 * beat)
      break
  }
}

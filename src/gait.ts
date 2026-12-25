import { Quaternion as Q, Vector3 as V } from 'three'
import { blendPose, motionLibrary, rowSize, samplePose, type MotionClip } from './motionLibrary'
import { loop01, wrapAngle } from './motionHelpers'
import { leg, Neck, Pelvis, type Body } from './skeleton'

// Walking and running. Captured strides are blended by speed and stretched to the distance the
// player really covers; each boot is then held to the spot where it landed until it lifts off.

const up = new V(0, 1, 0)
/** Share of the remaining distance to cover in `dt`. Nothing moves while time stands still. */
export const ease = (dt: number, tau: number) => (dt > 0 ? 1 - Math.exp(-dt / tau) : 0)
const ramp = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
export const hash = (id: number, salt: number) => loop01(Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453)

/** Each stride at the speed it was captured at. */
const nodes = [
  { v: 1, names: ['walk_a', 'walk_b'] },
  { v: 2.5, names: ['jog_a', 'jog_b'] },
  { v: 3.4, names: ['run_a', 'run_b'] },
  { v: 5.2, names: ['sprint_a', 'sprint_b'] },
]
/** How far the trunk leans in a stride, in radians, and how high the ankle comes up behind him. */
type Carriage = { lean: number; heel: number }
const carriages = new WeakMap<MotionClip, Carriage>()
// Metres covered by a full stride (two steps) at each speed, for a 1.82 m player.
const strides = [
  [0, 0.7], [0.6, 0.95], [1.3, 1.4], [2.7, 2.08], [4.2, 2.86], [5.5, 3.32], [7, 3.72], [8.5, 4.05], [12, 4.6],
]
function naturalStride(v: number) {
  let i = 1
  while (i < strides.length - 1 && v > strides[i][0]) i++
  const [v0, s0] = strides[i - 1]
  const [v1, s1] = strides[i]
  return s0 + (s1 - s0) * Math.min(1, (v - v0) / (v1 - v0))
}

export type Step = {
  /** Ankle target and boot orientation in the world. */
  ankle: V
  q: Q
  /** 1 while the boot carries weight. */
  down: number
  pole: V
  toeBend: number
  /** 1 while he stands on the toes of this boot with the heel up and they lie bent on the turf. */
  curl: number
  age: number
}
type Boot = {
  locked: boolean
  lock: V
  lockYaw: number
  off: V
  offYaw: number
  shown: V
  shownYaw: number
  step: number
  pace: number
  from: V
  fromYaw: number
  lift: number
}

const toe = new V()
const rel = new V()
const home = new V()
const flat = new Q()
const spin = new Q()
const hold = new Float32Array(rowSize)

export class Gait {
  phase = 0
  /** -1 when the feet run backwards under a player still facing the ball. */
  gear = 1
  standing = true
  stand = 1
  /** Travel direction relative to the facing, folded into the front half. */
  slant = 0
  rate = 0.9
  readonly row = new Float32Array(rowSize)
  readonly steps: [Step, Step]
  private readonly boots: [Boot, Boot]
  private readonly picks: MotionClip[]
  private readonly drive: MotionClip
  private readonly idle: MotionClip
  private readonly ready: MotionClip
  private readonly seed: number
  private readonly stagger: number
  private readonly width: number
  /** How far each leg is taken over by an action such as a kick or a trap. */
  readonly free: [number, number] = [0, 0]
  private restless = 0
  private resync = true
  private pull = 0
  private pullTo = 0
  /** Lean and heel of the stride being played, and how much of it is a man pushing off. */
  lean = 0
  pushed = 0
  private heel = 0.45
  private window: [number, number] = [-0.2, 0.2]
  private clipStride = 1.3
  /** A goalkeeper, whose feet close and open but never pass each other. */
  private square = false

  constructor(id: number) {
    const { live } = motionLibrary()
    this.seed = hash(id, 1)
    this.picks = nodes.map(({ names }, i) => live[names[hash(id, 3 + i) > 0.5 ? 1 : 0]])
    this.drive = live.drive
    this.idle = live[hash(id, 9) > 0.45 ? 'idle_b' : 'idle_a']
    this.ready = live.ready
    this.stagger = (hash(id, 11) > 0.5 ? 1 : -1) * (0.02 + 0.05 * hash(id, 12))
    this.width = 0.115 + 0.035 * hash(id, 13)
    const step = (): Step => ({ ankle: new V(), q: new Q(), down: 1, pole: new V(), toeBend: 0, curl: 0, age: 0 })
    const boot = (): Boot => ({
      locked: false, lock: new V(), lockYaw: 0, off: new V(), offYaw: 0, shown: new V(), shownYaw: 0,
      step: 0, pace: 4, from: new V(), fromYaw: 0, lift: 0,
    })
    this.steps = [step(), step()]
    this.boots = [boot(), boot()]
  }

  reset(phase: number, speed: number, standing: boolean) {
    this.phase = phase
    this.gear = 1
    this.slant = 0
    this.pull = 0
    this.free[0] = this.free[1] = 0
    this.standing = standing
    this.stand = standing ? 1 : 0
    this.rate = speed / naturalStride(speed)
    this.restless = 2 + 5 * this.seed
    for (const b of this.boots) {
      b.locked = false
      b.step = 0
      b.lift = 0
      b.off.set(0, 0, 0)
      b.offYaw = 0
      b.shown.set(NaN, 0, 0)
    }
  }

  /** Learns how each captured stride is carried. No two of the men who were captured run alike. */
  study(body: Body) {
    body.place(home.set(0, 0, 0), 0, 1)
    for (const clip of [...this.picks, this.drive]) {
      if (carriages.has(clip)) continue
      let lean = 0
      let heel = 0
      for (let i = 0; i < clip.count; i++) {
        body.load(samplePose(hold, clip, i))
        const { y, z } = body.pos(Pelvis)
        const neck = body.pos(Neck)
        lean += Math.atan2(neck.z - z, neck.y - y) / clip.count
        heel = Math.max(heel, body.pos(leg[0] + 2).y, body.pos(leg[1] + 2).y)
      }
      carriages.set(clip, { lean, heel })
    }
  }

  /** Steer the stride so that `phase` is reached now, for a strike or a landing. */
  guide(phase: number, weight: number) {
    this.pull = weight
    this.pullTo = phase
  }

  advance(
    dt: number, speed: number, angle: number, scale: number,
    cycle: number | undefined, follow: boolean, stop: boolean, dir: V,
  ) {
    // Backwards travel plays the stride in reverse, with a dead band so the feet never dither.
    const back = Math.abs(angle)
    if (speed > 0.3) {
      if (this.gear > 0 && back > 1.95) this.gear = -1
      else if (this.gear < 0 && back < 1.3) this.gear = 1
    } else if (speed < 0.1) this.gear = 1
    const slant = speed < 0.3 ? 0 : this.gear > 0 ? angle : wrapAngle(angle + Math.PI)
    const bounded = Math.max(-1.7, Math.min(1.7, slant))
    this.slant += (bounded - this.slant) * ease(dt, 0.07)

    const leave = stop || speed < (this.standing ? 0.42 : 0.26)
    if (leave !== this.standing) {
      this.standing = leave
      this.resync = true
      if (leave) this.settle()
      else {
        // Push off from the front boot: whichever trails swings through first.
        const [l, r] = this.boots
        const lead = (l.shown.x - r.shown.x) * dir.x + (l.shown.z - r.shown.z) * dir.z
        this.phase = Math.floor(this.phase) + (lead * this.gear >= 0 ? 0.06 : 0.56)
        for (const b of this.boots) b.step = 0
      }
    }
    this.stand += ((this.standing ? 1 : 0) - this.stand) * ease(dt, this.standing ? 0.085 : 0.05)
    if (this.standing && this.stand > 0.995) this.stand = 1
    else if (!this.standing && this.stand < 0.005) this.stand = 0

    const side = Math.abs(Math.sin(this.slant))
    // Side steps are short and quick. Only at a run is there room to cross over.
    const quick = 0.13 * (1 - ramp((speed - 3.2) / 1.2)) + (this.square ? 0.05 : 0)
    const reach = naturalStride(speed) * (1 - (0.42 + quick) * side) * (this.gear < 0 ? 0.72 : 1) * scale
    let rate = speed / reach
    if (follow) rate = 0.62 + 0.536 * Math.sqrt(speed)
    this.rate += (rate - this.rate) * ease(dt, 0.09)
    this.phase += this.gear * this.rate * dt
    if (follow && cycle !== undefined && this.gear > 0) {
      // The ball is pushed on every step, so either foot may take the touch.
      const miss = (cycle - this.phase) * 2
      this.phase += ((miss - Math.round(miss)) / 2) * ease(dt, 0.12)
    }
    if (this.pull > 0) {
      const miss = this.pullTo - this.phase
      this.phase += (miss - Math.round(miss)) * this.pull
      this.pull = 0
    }
    if (this.phase < 0) this.phase += 1000
  }

  /** Blend the stride for this speed into `row`. */
  sample(speed: number, push: number) {
    const { row, picks, phase } = this
    if (this.stand < 1) {
      let i = 0
      while (i < 2 && speed > nodes[i + 1].v) i++
      const u = ramp((speed - nodes[i].v) / (nodes[i + 1].v - nodes[i].v))
      const a = picks[i], b = picks[i + 1]
      samplePose(row, u < 0.99 ? a : b, loop01(phase) * (u < 0.99 ? a : b).count)
      const s0 = i ? a.stance[0] : Math.max(-0.24, a.stance[0])
      const s1 = i ? a.stance[1] : Math.min(0.3, a.stance[1])
      this.window[0] = s0 + (b.stance[0] - s0) * u
      this.window[1] = s1 + (b.stance[1] - s1) * u
      this.clipStride = a.stride + (b.stride - a.stride) * u
      const ca = carriages.get(a)!, cb = carriages.get(b)!
      this.lean = ca.lean + (cb.lean - ca.lean) * u
      this.heel = ca.heel + (cb.heel - ca.heel) * u
      this.pushed = 0
      if (u > 0.01 && u < 0.99) blendPose(row, samplePose(hold, b, loop01(phase) * b.count), u)
      const w = push * ramp((speed - 1.2) / 1.6) * (1 - ramp((speed - 5.2) / 2))
      if (w > 0.02) {
        blendPose(row, samplePose(hold, this.drive, loop01(phase) * this.drive.count), w)
        this.clipStride += (this.drive.stride - this.clipStride) * w
        const c = carriages.get(this.drive)!
        this.lean += (c.lean - this.lean) * w
        this.heel += (c.heel - this.heel) * w
        this.pushed = w
      }
    }
  }

  /** Relaxed standing, loosening into a balanced ready stance as play comes closer. */
  rest(out: Float32Array, clock: number, alert: number) {
    const swing = (clip: MotionClip, speed: number) => {
      const span = clip.count - 1
      const t = loop01((clock * clip.fps * speed) / (2 * span) + this.seed) * 2 * span
      return t > span ? 2 * span - t : t
    }
    samplePose(out, this.idle, swing(this.idle, 0.85 + 0.3 * this.seed), this.seed > 0.5)
    if (alert > 0.01) blendPose(out, samplePose(hold, this.ready, swing(this.ready, 0.55), this.stagger < 0), alert * 0.8)
  }

  private settle() {
    for (const b of this.boots) {
      // Just put on his spot, he has no step to finish: from nowhere the boots, and the legs with them, would be lost.
      if (b.locked || Number.isNaN(b.shown.x)) continue
      b.step = 0.35
      b.pace = 5
      b.from.copy(b.shown)
      b.fromYaw = b.shownYaw
      b.lift = 0
    }
  }

  nudge(by: V) {
    for (const b of this.boots) {
      b.shown.add(by)
      b.lock.add(by)
      b.from.add(by)
    }
  }

  /** Is this boot on its spot on the ground? */
  holds(j: number) {
    return this.boots[j].locked
  }

  /** An action has moved this boot: carry on from there when the stride takes it back. */
  adopt(j: number, ankle: V, q: Q, toeOffset: V, scale: number, low: number) {
    const b = this.boots[j]
    rel.copy(toeOffset).multiplyScalar(scale).applyQuaternion(q)
    const x = ankle.x + rel.x
    const z = ankle.z + rel.z
    b.off.x += x - b.shown.x
    b.off.z += z - b.shown.z
    b.shown.set(x, 0, z)
    b.locked = false
    if (!this.standing) return
    const up2 = Math.max(0, ankle.y - low)
    // Down already, it stays where it is until it is that foot's turn. Two boots never leave together.
    if (up2 < 0.012) {
      b.locked = true
      b.lock.copy(b.shown)
      b.lockYaw = b.shownYaw
      b.step = 0
      return
    }
    b.step = 1e-3
    b.pace = 4.4
    b.from.copy(b.shown)
    b.fromYaw = b.shownYaw
    b.lift = up2
  }

  /**
   * Work out where both boots belong. `body` holds the plain stride pose; `shift` moves the feet
   * out from under a leaning player. `square` keeps a goalkeeper's feet from ever crossing.
   */
  feet(
    body: Body, dt: number, speed: number, at: V, dir: V, left: V, heading: number, travel: V,
    scale: number, restFoot: Q[], restToe: V[], level: number, support: V[][],
    shift: V, ground: number, spread: number, alert: number, twist: number, square = false,
  ) {
    this.square = square
    const resync = this.resync
    this.resync = false
    const stretch = speed / Math.max(0.2, this.rate) / (this.clipStride * scale)
    const other = this.window
    // A leg can only trail so far: at speed the boot leaves the ground sooner.
    const half = scale / Math.max(0.4, speed / Math.max(0.2, this.rate))
    const s0 = Math.max(other[0], -0.4 * half)
    const s1 = Math.min(other[1], 0.52 * half)
    const strafe = Math.abs(Math.sin(this.slant))
    // At a run the heel comes up to the knee behind him, and at a sprint nearly to the shorts.
    const onward = this.gear > 0 ? (1 - this.stand) * (1 - strafe) * (square ? 0.4 : 1) : 0
    const kickUp = onward * Math.max(0, 0.36 + 0.15 * ramp((speed - 2.5) / 2.7) + 0.1 * ramp((speed - 5.4) / 2.8) - this.heel)
    const drives = 0.07 * onward * ramp((speed - 4.6) / 3)
    const across = travel.dot(left)
    const sideways = ramp((Math.abs(across) - 0.3) / 0.4)
    const shuffle = sideways * (1 - ramp((speed - (square ? 4.4 : 3.3)) / 1.1))
    if (this.standing) this.restless -= dt
    const fidget = this.standing && this.restless < 0 && speed < 0.12
    if (fidget) this.restless = 5 + 6 * hash(this.seed * 97, Math.floor(at.x + at.z + this.phase * 7))
    for (let j = 0; j < 2; j++) {
      const b = this.boots[j]
      const o = this.steps[j]
      const side = j ? -1 : 1
      const cycle = this.phase + 0.5 * j
      const age = cycle - Math.round(cycle)
      o.age = age
      const foot = leg[j] + 2
      let ankleY = 0
      let yaw = heading
      const footYaw = this.slant * 0.42 + twist
      let down = 1
      let clear = 0
      if (this.stand < 1) {
        const a = body.pos(foot)
        const t = body.pos(foot + 1)
        ankleY = a.y
        rel.subVectors(a, t).setY(0)
        const fwd = (t.x - at.x) * dir.x + (t.z - at.z) * dir.z
        const lat = (t.x - at.x) * left.x + (t.z - at.z) * left.z
        let run = fwd * stretch
        const most = 0.62 * scale
        if (Math.abs(run) > most * 0.7) run = Math.sign(run) * (most * 0.7 + most * 0.3 * Math.tanh((Math.abs(run) - most * 0.7) / (most * 0.3)))
        const wide = lat + side * (spread + (0.075 + 0.05 * ramp(speed / 3)) * strafe) * scale
        toe.copy(at).addScaledVector(left, wide)
          .addScaledVector(travel, run * this.gear)
        o.q.copy(body.rot(foot))
        if (Math.abs(footYaw) > 1e-4) {
          spin.setFromAxisAngle(up, footYaw)
          o.q.premultiply(spin)
          rel.applyQuaternion(spin)
        }
        down = ramp((age - s0 + 0.012) / 0.05) * (1 - ramp((age - s1 + 0.01) / 0.07))
        // Carry the swinging boot clear of the turf.
        const swing = loop01(age - s1) / (1 - s1 + s0)
        if (swing < 1) {
          clear = Math.min(1, swing / 0.2, (1 - swing) / 0.24)
          const fold = 1 - Math.min(1, Math.abs(swing - 0.36) / 0.34)
          const drive = 1 - Math.min(1, Math.abs(swing - 0.66) / 0.3)
          const up2 = ramp(fold), on = ramp(drive)
          ankleY += (kickUp * up2 + drives * on) * scale
          toe.addScaledVector(travel, 0.55 * kickUp * up2 * scale)
        }
      }
      const w = 0.5 * alert
      const out = (this.width + 0.05 * w + spread) * scale
      const back = this.stagger * (1 + 1.4 * w)
      home.copy(at).addScaledVector(left, side * out).addScaledVector(dir, (side * back + 0.15) * scale)
      const free = this.free[j]
      const homeYaw = heading + side * (0.13 + 0.1 * this.seed) + twist
      if (this.stand >= 1) {
        toe.copy(home)
        rel.copy(restToe[j]).multiplyScalar(-scale).setY(0).applyQuaternion(spin.setFromAxisAngle(up, homeYaw))
      } else if (this.stand > 0) {
        toe.lerp(home, this.stand)
        home.copy(restToe[j]).multiplyScalar(-scale).setY(0).applyQuaternion(spin.setFromAxisAngle(up, homeYaw))
        rel.lerp(home, this.stand)
      }
      if (this.standing) yaw = homeYaw
      // Set for a shot but still drifting, he puts each boot down ahead of him.
      if (this.standing && speed > 0.6) toe.addScaledVector(travel, 0.12 * (speed - 0.6) * scale)
      toe.add(shift)
      toe.y = 0
      // The leading leg of a side step lets go before the body has gone right over it.
      const early = shuffle > 0.01 && !this.standing && !Number.isNaN(b.shown.x)
        ? shuffle * ramp((0.04 - (side * ((b.shown.x - at.x) * left.x + (b.shown.z - at.z) * left.z)) / scale) / 0.12) : 0
      down *= 1 - early
      if (Number.isNaN(b.shown.x)) {
        b.shown.copy(toe)
        b.shownYaw = yaw
        b.off.set(0, 0, 0)
        b.offYaw = 0
      } else if (resync) {
        b.off.subVectors(b.shown, toe)
        b.offYaw = wrapAngle(b.shownYaw - yaw)
      }
      let lift = 0
      if (this.standing) {
        const mate = this.boots[1 - j]
        if (free > 0.3) {
          down = 0
        } else if (b.step > 0) {
          b.step = Math.min(1, b.step + dt * b.pace)
          const u = ramp(b.step)
          const px = b.from.x + (toe.x - b.from.x) * u
          const pz = b.from.z + (toe.z - b.from.z) * u
          const reach = Math.hypot(toe.x - b.from.x, toe.z - b.from.z)
          b.shown.set(px, 0, pz)
          b.shownYaw = b.fromYaw + wrapAngle(yaw - b.fromYaw) * u
          lift = Math.sin(Math.PI * u) * (0.028 + 0.1 * Math.min(0.5, reach)) * scale + b.lift * (1 - u)
          down = Math.max(1 - 4 * u * (1 - u), 0)
          if (b.step >= 1) {
            b.step = 0
            b.lift = 0
            b.locked = true
            b.lock.copy(b.shown)
            b.lockYaw = b.shownYaw
          }
        } else {
          if (!b.locked) {
            b.locked = true
            b.lock.copy(b.shown)
            b.lockYaw = b.shownYaw
          }
          b.shown.copy(b.lock)
          b.shownYaw = b.lockYaw
          down = 1
          const miss = Math.hypot(b.lock.x - toe.x, b.lock.z - toe.z) / scale
          const twisted = Math.abs(wrapAngle(yaw - b.lockYaw))
          const urge = miss / 0.13 + twisted / 0.5 + (fidget && j === (this.seed > 0.5 ? 1 : 0) ? 0.5 : 0)
          const mateUrge = mate.locked
            ? Math.hypot(mate.lock.x - at.x, mate.lock.z - at.z) / scale / 0.2 : 0
          // On the move it is always the boot left behind that goes.
          const behind = speed < 0.6 || !mate.locked ||
            Math.hypot(b.lock.x - at.x, b.lock.z - at.z) >= Math.hypot(mate.lock.x - at.x, mate.lock.z - at.z)
          if (mate.step === 0 && urge > 1 && behind && urge * 1.6 > mateUrge * 0.4) {
            b.step = 1e-3
            b.pace = 1 / (0.31 - 0.13 * ramp((urge - 1) / 2) - 0.05 * ramp((speed - 0.6) / 1.2))
            b.from.copy(b.shown)
            b.fromYaw = b.shownYaw
            b.lift = 0
            b.locked = false
          }
        }
        b.off.subVectors(b.shown, toe)
        b.offYaw = wrapAngle(b.shownYaw - yaw)
      } else {
        const carries = age > s0 && age < s1 && free < 0.3 && ground < 0.02 && early < 0.5
        if (carries) {
          if (!b.locked) {
            b.locked = true
            b.lock.copy(toe).add(b.off)
            b.lockYaw = yaw + b.offYaw
          }
          b.off.subVectors(b.lock, toe)
          b.offYaw = wrapAngle(b.lockYaw - yaw)
          // Give way rather than overstretch when the body has left the boot behind.
          const slip = Math.hypot(b.off.x, b.off.z)
          const most = 0.36 * scale
          if (slip > most) {
            b.off.multiplyScalar(most / slip)
            b.lock.copy(toe).add(b.off)
          }
          if (Math.abs(b.offYaw) > 0.75) {
            b.offYaw = Math.sign(b.offYaw) * 0.75
            b.lockYaw = yaw + b.offYaw
          }
        } else {
          b.locked = false
          const keep = free > 0.3 ? 1 : 1 - ease(dt, 0.06)
          b.off.multiplyScalar(keep)
          b.offYaw *= keep
          if (sideways > 0.01 && free < 0.3) this.apart(j, side, dir, left, shuffle, sideways - shuffle, Math.sign(across), scale)
        }
        b.shown.copy(toe).add(b.off)
        b.shownYaw = yaw + b.offYaw
      }
      if (Math.abs(b.offYaw) > 1e-4) rel.applyQuaternion(spin.setFromAxisAngle(up, b.offYaw))
      if (this.stand < 1 && Math.abs(b.offYaw) > 1e-4) o.q.premultiply(spin)
      if (this.stand > 0) {
        flat.setFromAxisAngle(up, b.shownYaw).multiply(restFoot[j])
        if (this.stand >= 1) o.q.copy(flat)
        else o.q.slerp(flat, this.stand)
        ankleY += (-level * scale - ankleY) * this.stand
      }
      // Rest the lowest stud on the ground while the boot carries weight, and never below it.
      const low = sole(o.q, support[j], scale)
      if (down > 0) ankleY += (low - ankleY) * down
      ankleY = Math.max(ankleY, low + (1 - down) * (0.004 + 0.026 * clear) * scale) + lift
      o.ankle.copy(b.shown).add(rel)
      o.ankle.y = ankleY + ground
      o.down = down
      o.pole.copy(body.hinge(leg[j], home))
      if (Math.abs(footYaw + b.offYaw * 0.5) > 1e-3) o.pole.applyQuaternion(spin.setFromAxisAngle(up, footYaw + b.offYaw * 0.5))
      if (this.stand > 0) o.pole.lerp(home.set(Math.sin(b.shownYaw), 0, Math.cos(b.shownYaw)), this.stand)
    }
  }

  /**
   * Keep a swinging boot off the leg it passes. In a side step it closes up to the other boot and
   * stops there; at a run it may cross, the trailing leg in front and the leading one behind.
   */
  private apart(j: number, side: number, dir: V, left: V, shuffle: number, cross: number, way: number, scale: number) {
    const b = this.boots[j]
    if (Number.isNaN(this.boots[1 - j].shown.x)) return
    // Ankle to ankle: that is where the shins meet.
    const mate = this.steps[1 - j].ankle
    const x = toe.x + rel.x + b.off.x - mate.x
    const z = toe.z + rel.z + b.off.z - mate.z
    const gap = side * (x * left.x + z * left.z)
    const ahead = x * dir.x + z * dir.z
    const room = (this.square ? 0.21 : 0.17) * scale * (1 - 0.4 * ramp(Math.abs(ahead) / (0.35 * scale)))
    if (gap < room) b.off.addScaledVector(left, side * (room - gap) * shuffle)
    if (cross < 0.01) return
    const clear = 0.2 * scale * cross * Math.max(0, Math.min(1, (0.24 * scale - gap) / (0.2 * scale)))
    if (Math.abs(ahead) >= clear) return
    const front = Math.abs(ahead) > 0.04 * scale ? Math.sign(ahead) : side === way ? -1 : 1
    b.off.addScaledVector(dir, front * clear - ahead)
  }
}

/** Height of the ankle when the lowest stud of a boot turned to `q` touches the ground. */
export function sole(q: Q, support: V[], scale: number) {
  const x = 2 * (q.x * q.y + q.w * q.z)
  const y = 1 - 2 * (q.x * q.x + q.z * q.z)
  const z = 2 * (q.y * q.z - q.w * q.x)
  let low = 0
  for (let i = 0; i < support.length; i++) {
    const p = support[i]
    const d = p.x * x + p.y * y + p.z * z
    if (d < low) low = d
  }
  return -low * scale
}

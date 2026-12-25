import * as T from 'three'
import { Quaternion as Q, Vector3 as V } from 'three'
import { dampAlpha, shareForearmTwist, softClampReach, wrapAngle } from './motionHelpers'

// A light copy of the body's bones with cached world transforms. Posing works on this and
// writes the finished rotations to the real bones once, which avoids both repeated walks up
// the hierarchy and the Euler angles Three keeps in step with every bone quaternion.

export const names = [
  '_Pelvis', '_Spine', '_Spine1', '_Spine2', '_Neck', '_Head',
  '_L_Clavicle', '_L_UpperArm', '_L_Forearm', '_L_Hand',
  '_R_Clavicle', '_R_UpperArm', '_R_Forearm', '_R_Hand',
  '_L_Thigh', '_L_Calf', '_L_Foot', '_L_Toe0',
  '_R_Thigh', '_R_Calf', '_R_Foot', '_R_Toe0',
]
export const Pelvis = 0, Spine = 1, Spine1 = 2, Spine2 = 3, Neck = 4, Head = 5
export const arm = [6, 10]
export const leg = [14, 18]
const parentOf = [-1, 0, 1, 2, 3, 4, 4, 6, 7, 8, 4, 10, 11, 12, 1, 14, 15, 16, 1, 18, 19, 20]
// Children always follow their parent, so a joint's whole subtree is one run of indices.
const until = [22, 22, 14, 14, 14, 6, 10, 10, 10, 10, 14, 14, 14, 14, 18, 18, 18, 18, 22, 22, 22, 22]

type Raw = { _x: number; _y: number; _z: number; _w: number }
const up = new V(0, 1, 0)
const dq = new Q()
const lq = new Q()
const pq = new Q()
const axis = new V()
const from = new V()
const to = new V()
const pole = new V()
const bend = new V()
const hy = new V()
const hz = new V()
const basis = new T.Matrix4()
const px = new V()
const py = new V()
const pz = new V()
const fy = new V()
const fz = new V()

export class Body {
  readonly q: Q[]
  readonly rest: Q[]
  readonly offset: V[]
  /** Finger direction in the hand's own space. */
  readonly palm: [V, V]
  /** Roll of an unturned hand against its forearm. A natural wrist is a quarter turn, not zero. */
  readonly neutral: [number, number]
  readonly hips = new V()
  readonly at = new V()
  readonly turnQ = new Q()
  readonly root: Q
  readonly rootInverse: Q
  scale = 1
  readonly bones: T.Bone[]
  readonly base: T.Bone
  private readonly wq: Q[]
  private readonly wp: V[]
  private readonly dirty = new Uint8Array(22)
  readonly thigh: number
  readonly calf: number
  readonly upper: number
  readonly fore: number

  constructor(lookup: Record<string, T.Bone>, base: T.Bone, rest: Q) {
    this.bones = names.map((n) => lookup[n])
    this.base = base
    this.root = rest.clone()
    this.rootInverse = rest.clone().invert()
    this.rest = this.bones.map((b, i) => (i ? b.quaternion.clone() : rest.clone().multiply(b.quaternion)))
    this.q = this.rest.map((q) => q.clone())
    this.offset = this.bones.map((b) => b.position.clone())
    this.palm = [lookup._L_Finger2.position.clone().normalize(), lookup._R_Finger2.position.clone().normalize()]
    this.neutral = [rollOf(this.rest[9]), rollOf(this.rest[13])]
    this.wq = this.bones.map(() => new Q())
    this.wp = this.bones.map(() => new V())
    this.thigh = this.offset[15].length()
    this.calf = this.offset[16].length()
    this.upper = this.offset[8].length()
    this.fore = this.offset[9].length()
    this.hips.copy(base.position)
  }

  place(at: V, heading: number, scale: number) {
    this.at.copy(at)
    this.scale = scale
    this.turnQ.setFromAxisAngle(up, heading)
    this.dirty.fill(1)
  }
  moved() {
    this.dirty.fill(1)
  }
  touch(i: number) {
    if (this.dirty[i]) return
    for (let k = i; k < until[i]; k++) this.dirty[k] = 1
  }
  private solve(i: number) {
    const p = parentOf[i]
    if (p < 0) {
      this.wq[0].copy(this.turnQ).multiply(this.q[0])
      this.wp[0].copy(this.hips).multiplyScalar(this.scale).applyQuaternion(this.turnQ).add(this.at)
    } else {
      if (this.dirty[p]) this.solve(p)
      this.wq[i].copy(this.wq[p]).multiply(this.q[i])
      this.wp[i].copy(this.offset[i]).multiplyScalar(this.scale).applyQuaternion(this.wq[p]).add(this.wp[p])
    }
    this.dirty[i] = 0
  }
  /** World position of a joint. Read only; valid until something above it moves. */
  pos(i: number) {
    if (this.dirty[i]) this.solve(i)
    return this.wp[i]
  }
  rot(i: number) {
    if (this.dirty[i]) this.solve(i)
    return this.wq[i]
  }
  private above(i: number) {
    const p = parentOf[i]
    return p < 0 ? this.turnQ : this.rot(p)
  }
  load(row: Float32Array) {
    this.hips.set(row[0], row[1], row[2])
    for (let i = 0, o = 3; i < 22; i++, o += 4) {
      this.q[i].set(row[o], row[o + 1], row[o + 2], row[o + 3]).normalize()
    }
    this.moved()
  }
  /** Turn a joint about a world axis. */
  turn(i: number, about: V, amount: number) {
    if (Math.abs(amount) < 1e-6) return
    axis.copy(about).applyQuaternion(pq.copy(this.above(i)).conjugate())
    this.q[i].premultiply(dq.setFromAxisAngle(axis, amount))
    this.touch(i)
  }
  /** Turn a joint about its own axis, for forearm roll and toe bend. */
  roll(i: number, x: number, y: number, z: number, amount: number) {
    if (Math.abs(amount) < 1e-6) return
    this.q[i].multiply(dq.setFromAxisAngle(axis.set(x, y, z), amount))
    this.touch(i)
  }
  setWorld(i: number, q: Q, w = 1) {
    if (w <= 0) return
    lq.copy(this.above(i)).conjugate().multiply(q)
    if (w >= 1) this.q[i].copy(lq)
    else this.q[i].slerp(lq, w)
    this.touch(i)
  }
  settle(i: number, w: number) {
    if (w <= 0) return
    this.q[i].slerp(this.rest[i], Math.min(1, w))
    this.touch(i)
  }
  /** Point a limb segment along a world direction by the shortest turn. */
  aim(i: number, target: V, w = 1) {
    if (w <= 0 || target.lengthSq() < 1e-10) return
    if (i === 9 || i === 13) from.copy(this.palm[i === 9 ? 0 : 1])
    else from.set(1, 0, 0)
    from.applyQuaternion(this.q[i])
    to.copy(target).normalize().applyQuaternion(pq.copy(this.above(i)).conjugate())
    if (from.dot(to) < -0.9995) {
      axis.set(0, 0, 1).cross(from)
      if (axis.lengthSq() < 1e-5) axis.set(0, 1, 0).cross(from)
      dq.setFromAxisAngle(axis.normalize(), Math.PI)
    } else dq.setFromUnitVectors(from, to)
    dq.multiply(this.q[i])
    if (w >= 1) this.q[i].copy(dq)
    else this.q[i].slerp(dq, w)
    this.touch(i)
  }
  /** Which way a knee or elbow folds: across the hinge, away from the straight limb. */
  hinge(i: number, out: V) {
    return out.set(0, 1, 0).applyQuaternion(this.rot(i))
  }
  /**
   * Two-segment reach with a true hinge at the middle joint. `poleIn` is where the knee or
   * elbow should point. `ground` pulls a kneeling joint on to the turf at height `floor`.
   */
  reach(i: number, dest: V, poleIn: V, w = 1, soft = false, ground = 0, floor = 0.084) {
    if (w <= 0) return
    const start = this.pos(i)
    const parent = this.above(i)
    const isLeg = i >= 14
    const a = (isLeg ? this.thigh : this.upper) * this.scale
    const b = (isLeg ? this.calf : this.fore) * this.scale
    to.subVectors(dest, start)
    const raw = to.length()
    if (raw < 1e-5) return
    to.divideScalar(raw)
    const most = a + b - 0.0005
    // A heel meets the seat before the knee can fold any further.
    const least = isLeg ? 0.33 * this.scale : Math.abs(a - b) + 0.002
    const len = soft ? softClampReach(raw, least, most, 0.045) : Math.min(most, Math.max(least, raw))
    const x = (a * a + len * len - b * b) / (2 * len)
    pole.copy(poleIn).addScaledVector(to, -poleIn.dot(to))
    if (pole.lengthSq() < 1e-6) pole.set(0, 1, 0).addScaledVector(to, -to.y)
    pole.normalize()
    const radius = Math.sqrt(Math.max(0, a * a - x * x))
    if (ground && radius > 0.001 && Math.abs(to.y) < 0.995) {
      hy.copy(up).addScaledVector(to, -to.y).normalize()
      hz.crossVectors(to, hy)
      const v = Math.max(-1, Math.min(1, (floor * this.scale - start.y - to.y * x) / (radius * hy.y)))
      const sign = pole.dot(hz) < 0 ? -1 : 1
      hy.multiplyScalar(v).addScaledVector(hz, sign * Math.sqrt(1 - v * v))
      pole.lerp(hy, ground).normalize()
    }
    bend.copy(to).multiplyScalar(x).addScaledVector(pole, radius).normalize()
    hz.crossVectors(to, pole).normalize()
    hy.crossVectors(hz, bend)
    dq.setFromRotationMatrix(basis.makeBasis(bend, hy, hz))
    dq.premultiply(lq.copy(parent).conjugate())
    const half = -0.5 * Math.acos(Math.max(-1, Math.min(1, (len * len - a * a - b * b) / (2 * a * b))))
    lq.set(0, 0, Math.sin(half), Math.cos(half))
    if (w >= 1) {
      this.q[i].copy(dq)
      this.q[i + 1].copy(lq)
    } else {
      this.q[i].slerp(dq, w)
      this.q[i + 1].slerp(lq, w)
    }
    this.touch(i)
  }
  /**
   * Move a hand the last few centimetres without turning it. A plain reach throws the roll of the
   * forearm away, and the palm would swing off the ball just as it gets there.
   */
  shift(side: 0 | 1, dest: V, poleIn: V, w = 1) {
    if (w <= 0) return
    const upper = arm[side] + 1
    const fore = upper + 1
    keepQ.copy(this.rot(fore + 1))
    const before = rollOf(this.q[fore])
    this.reach(upper, dest, poleIn, w)
    this.roll(fore, 1, 0, 0, wrapAngle(before - rollOf(this.q[fore])))
    this.setWorld(fore + 1, keepQ)
  }
  /** Point upper arm along `u` and forearm along `f`, folding the elbow only about its hinge. */
  limb(i: number, u: V, f: V, w = 1) {
    if (w <= 1e-4) return
    to.copy(u).normalize()
    bend.copy(f).normalize()
    const c = Math.max(-1, Math.min(1, to.dot(bend)))
    pole.copy(to).multiplyScalar(c).sub(bend)
    if (pole.lengthSq() < 1e-5) pole.copy(this.hinge(i, hy)).addScaledVector(to, -hy.dot(to))
    pole.normalize()
    hz.crossVectors(to, pole).normalize()
    dq.setFromRotationMatrix(basis.makeBasis(to, pole, hz))
    dq.premultiply(lq.copy(this.above(i)).conjugate())
    const half = -0.5 * Math.min(2.6, Math.acos(c))
    lq.set(0, 0, Math.sin(half), Math.cos(half))
    this.q[i].slerp(dq, w)
    this.q[i + 1].slerp(lq, w)
    this.touch(i)
  }
  /** Lay the fingers along `fingers` with the palm facing `normal`, sharing roll with the forearm. */
  palmTo(side: number, fingers: V, normal: V, w: number) {
    if (w <= 1e-4 || fingers.lengthSq() < 1e-8) return
    const hand = arm[side] + 3
    px.copy(fingers).normalize()
    pz.crossVectors(px, normal)
    if (pz.lengthSq() < 1e-5) pz.crossVectors(px, up)
    if (pz.lengthSq() < 1e-5) pz.set(1, 0, 0)
    pz.normalize()
    py.crossVectors(pz, px).normalize()
    const fore = this.rot(hand - 1)
    fy.set(0, 1, 0).applyQuaternion(fore)
    fz.set(0, 0, 1).applyQuaternion(fore)
    const twist = Math.atan2(py.dot(fz) - pz.dot(fy), py.dot(fy) + pz.dot(fz))
    bendQ.setFromRotationMatrix(basis.makeBasis(px, py, pz))
    // Only what a relaxed wrist would not give is wrung out of the arm, and the skin shares it.
    this.roll(hand - 1, 1, 0, 0, 0.65 * shareForearmTwist(wrapAngle(twist - this.neutral[side])) * w)
    bendQ.premultiply(lq.copy(this.rot(hand - 1)).conjugate())
    this.bound(side, bendQ)
    if (w >= 1) this.q[hand].copy(bendQ)
    else this.q[hand].slerp(bendQ, w)
    this.touch(hand)
  }
  /** Bring a hand back to what a wrist can do, whatever the poses before have made of it. */
  wrist(side: number) {
    const hand = arm[side] + 3
    if (this.bound(side, this.q[hand])) this.touch(hand)
  }
  /** Hold a hand's turn against its forearm inside the reach of a wrist. True when it had to give. */
  private bound(side: number, q: Q) {
    const rest = this.rest[arm[side] + 3]
    // Swing away from the bind pose, apart from the roll along the hand.
    lq.copy(rest).conjugate().multiply(q)
    const n = Math.hypot(lq.x, lq.w)
    if (n < 1e-4) return false
    dq.set(-lq.x / n, 0, 0, lq.w / n)
    lq.multiply(dq)
    const s = Math.hypot(lq.y, lq.z)
    if (s < 1e-5) return false
    const angle = (2 * Math.atan2(s, lq.w)) / s
    const out = side ? -1 : 1
    const flex = lq.z * angle
    const tilt = lq.y * angle * out
    // Folded towards the palm a little further than back, and towards the little finger further
    // than towards the thumb.
    const flexed = within(flex, -1.2, 1.3)
    const tilted = within(tilt, -0.7, 0.55)
    if (flexed === flex && tilted === tilt) return false
    const size = Math.hypot(flexed, tilted)
    const k = size > 1e-6 ? Math.sin(size / 2) / size : 0
    lq.set(0, tilted * out * k, flexed * k, Math.cos(size / 2))
    q.copy(rest).multiply(lq).multiply(dq.set(-dq.x, 0, 0, dq.w))
    return true
  }
  write() {
    this.base.position.copy(this.hips)
    put(this.base, this.root)
    put(this.bones[0], dq.copy(this.rootInverse).multiply(this.q[0]))
    for (let i = 1; i < 22; i++) put(this.bones[i], this.q[i])
  }
}
const bendQ = new Q()
const keepQ = new Q()
/** How far a joint is rolled about its own length. */
const rollOf = (q: Q) => 2 * Math.atan2(q.x, q.w)
/** Clamp that gives over its last 0.15 radians instead of stopping dead. */
const within = (x: number, low: number, high: number) => {
  const over = x > 0 ? x - high + 0.15 : low + 0.15 - x
  if (over <= 0) return x
  const held = 0.15 * (1 - Math.exp(-over / 0.15))
  return x > 0 ? high - 0.15 + held : low + 0.15 - held
}

/** Set a bone's rotation without refreshing the Euler copy nobody reads. */
export function put(bone: T.Bone, q: Q) {
  const raw = bone.quaternion as unknown as Raw
  raw._x = q.x
  raw._y = q.y
  raw._z = q.z
  raw._w = q.w
}

/**
 * Inertialised output. Whatever a pose switch would throw at a joint in one frame is taken up
 * as an offset and let go over about a fifth of a second, so the body carries its momentum
 * from one action into the next.
 */
export class Inertia {
  private readonly target = new Float32Array(22 * 4)
  private readonly offset = new Float32Array(22 * 3)
  private readonly live = new Uint8Array(22)
  private ready = false
  private readonly hip = { last: 0, off: 0 }

  reset() {
    this.ready = false
    this.live.fill(0)
    this.offset.fill(0)
    this.hip.off = 0
  }
  height(value: number, dt: number, fastest: number) {
    const { hip } = this
    if (!this.ready) hip.off = 0
    else if (dt > 0) {
      const jump = value - hip.last
      const most = fastest * dt
      if (Math.abs(jump) > most) hip.off -= jump - Math.sign(jump) * most
      hip.off *= 1 - dampAlpha(dt, 0.07)
    }
    hip.last = value
    return value + hip.off
  }
  apply(body: Body, first: number, last: number, dt: number, fastest: number, tau: number) {
    const { target, offset, live } = this
    for (let i = first; i < last; i++) {
      const q = body.q[i]
      const t = i * 4
      const o = i * 3
      if (this.ready && dt > 0) {
        let dot = q.x * target[t] + q.y * target[t + 1] + q.z * target[t + 2] + q.w * target[t + 3]
        const sign = dot < 0 ? -1 : 1
        dot = Math.min(1, dot * sign)
        const most = fastest * dt
        // Small angle test first: cos(most/2) is cheap to bound.
        if (dot < 1 - most * most * 0.125) {
          // offset rotation = previous target * inverse(new target), scaled to the excess
          const ax = target[t] * sign, ay = target[t + 1] * sign, az = target[t + 2] * sign, aw = target[t + 3] * sign
          const x = -aw * q.x + ax * q.w - ay * q.z + az * q.y
          const y = -aw * q.y + ax * q.z + ay * q.w - az * q.x
          const z = -aw * q.z - ax * q.y + ay * q.x + az * q.w
          const s = Math.hypot(x, y, z)
          const angle = 2 * Math.atan2(s, dot)
          if (angle > most && s > 1e-6) {
            const k = (angle - most) / s
            offset[o] += x * k
            offset[o + 1] += y * k
            offset[o + 2] += z * k
            live[i] = 1
          }
        }
        if (live[i]) {
          // Large offsets leave at a steady rate, then ease out.
          const held = Math.hypot(offset[o], offset[o + 1], offset[o + 2])
          const keep = 1 - Math.min(dampAlpha(dt, tau), (11 * dt) / Math.max(1e-6, held))
          offset[o] *= keep
          offset[o + 1] *= keep
          offset[o + 2] *= keep
        }
      }
      target[t] = q.x
      target[t + 1] = q.y
      target[t + 2] = q.z
      target[t + 3] = q.w
      if (!live[i]) continue
      const size = Math.hypot(offset[o], offset[o + 1], offset[o + 2])
      if (size < 1e-4) {
        live[i] = 0
        offset[o] = offset[o + 1] = offset[o + 2] = 0
        continue
      }
      const s = Math.sin(Math.min(size, 2.6) / 2) / size
      q.premultiply(dq.set(offset[o] * s, offset[o + 1] * s, offset[o + 2] * s, Math.cos(Math.min(size, 2.6) / 2)))
      body.touch(i)
    }
  }
  done() {
    this.ready = true
  }
}

import type { Bone, BufferGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import type { Frame } from './replayMotion'

type Shadow = Mesh<BufferGeometry, MeshBasicMaterial>
export interface PoseTarget {
  root: Group
  bones: Bone[]
  morph: number[]
  params: Float32Array
  shade: Shadow
  feet: { occlusion: Shadow }[]
}

// Preserve the result of the live IK, *after* foot locking, recovery, hand
// constraints, blinking, etc. Local rotations keep limb lengths invariant even
// between pictures. The model already owns its bind offsets and glove scales.
// 744 bytes per visible player (81 joints + root + 22 scalar channels).
const scalars = 22
const wrap = (d: number) => d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d
function pack(v: number) {
  return Math.round(v * 32767)
}
class Samples {
  readonly values: Float32Array
  readonly joints: Int16Array
  readonly slots: (PoseTarget | undefined)[] = []
  constructor(count: number, public readonly stride: number) {
    this.values = new Float32Array(count * scalars)
    this.joints = new Int16Array(count * stride)
  }
  write(i: number, target: PoseTarget) {
    this.slots[i] = target
    const { root, bones, morph, params, shade, feet } = target
    const p = this.values, start = i * scalars
    root.position.toArray(p, start)
    bones[0].position.toArray(p, start + 3)
    for (let j = 0; j < 4; j++) p[start + 6 + j] = morph[j]
    p[start + 10] = params[34]
    p[start + 11] = params[35]
    p[start + 12] = params[13]
    p[start + 13] = shade.material.opacity
    for (let j = 0; j < 2; j++) {
      const s = feet[j].occlusion, base = start + 14 + j * 4
      p[base] = s.position.x
      p[base + 1] = s.position.z
      p[base + 2] = s.rotation.z
      p[base + 3] = s.visible ? s.material.opacity : 0
    }
    const q = this.joints
    for (let j = -1, base = i * this.stride; j < bones.length; j++, base += 4) {
      const r = (j < 0 ? root : bones[j]).quaternion
      q[base] = pack(r.x)
      q[base + 1] = pack(r.y)
      q[base + 2] = pack(r.z)
      q[base + 3] = pack(r.w)
    }
  }

  show(i: number, target: PoseTarget, next: Samples, u: number) {
    const { root, bones, morph, params, shade, feet } = target
    const from = this.values, to = next.values, start = i * scalars
    const value = (k: number) => from[start + k] + u * (to[start + k] - from[start + k])
    const angle = (k: number) => from[start + k] + u * wrap(to[start + k] - from[start + k])
    root.position.set(value(0), value(1), value(2))
    bones[0].position.set(value(3), value(4), value(5))
    for (let j = 0; j < 4; j++) morph[j] = value(6 + j)
    params[34] = value(10)
    params[35] = angle(11)
    params[13] = value(12)
    shade.material.opacity = value(13)
    shade.position.set(root.position.x, 0.005, root.position.z)
    for (let j = 0; j < 2; j++) {
      const s = feet[j].occlusion, base = 14 + j * 4
      s.position.set(value(base), 0.008, value(base + 1))
      s.rotation.z = angle(base + 2)
      s.material.opacity = value(base + 3)
      s.visible = s.material.opacity > 0.01
    }
    const a = this.joints, b = next.joints, v = 1 - u
    for (let j = -1, base = i * this.stride; j < bones.length; j++, base += 4) {
      const r = (j < 0 ? root : bones[j]).quaternion
      const dot = a[base]*b[base] + a[base+1]*b[base+1] + a[base+2]*b[base+2] + a[base+3]*b[base+3]
      const t = dot < 0 ? -u : u
      const x = v*a[base] + t*b[base], y = v*a[base+1] + t*b[base+1]
      const z = v*a[base+2] + t*b[base+2], w = v*a[base+3] + t*b[base+3]
      const k = 1 / Math.sqrt(x*x + y*y + z*z + w*w)
      r.set(x*k, y*k, z*k, w*k)
    }
  }
}

/** One slab per picture in the existing rolling buffer. A runner outside
 * the live frustum can still appear in another angle, using his match data. */
export class PoseTape {
  private readonly frames = new WeakMap<Frame, Samples>()
  private readonly live = new Map<PoseTarget, Samples>()
  private left?: Samples
  private right?: Samples
  private mix = 0

  record(frame: Frame, actors: ({ group: Group; pose: PoseTarget } | undefined)[], ref: { group: Group; pose: PoseTarget }) {
    const count = frame.runners.length, stride = (1 + ref.pose.bones.length) * 4
    let row = this.frames.get(frame)
    if (!row) {
      row = new Samples(count + 1, stride)
      this.frames.set(frame, row)
    }
    for (let i = 0; i <= count; i++) {
      const actor = i === count ? ref : actors[i]
      if (actor?.group.visible && (i === count || !frame.runners[i].sentOff)) row.write(i, actor.pose)
      else row.slots[i] = undefined
    }
  }

  seek(a: Frame, b: Frame, t: number) {
    this.left = this.frames.get(a)
    this.right = this.frames.get(b)
    this.mix = b.time > a.time ? Math.min(1, Math.max(0, (t - a.time) / (b.time - a.time))) : 0
  }

  show(i: number, target: PoseTarget) {
    if (!this.live.has(target)) {
      const saved = new Samples(1, (1 + target.bones.length) * 4)
      saved.write(0, target)
      this.live.set(target, saved)
    }
    const a = this.left, b = this.right, t = this.mix
    if (a?.slots[i] === target && b?.slots[i] === target) a.show(i, target, b, t)
    else if (a?.slots[i] === target && t <= 1e-6) a.show(i, target, a, 0)
    else if (b?.slots[i] === target && t >= 1 - 1e-6) b.show(i, target, b, 0)
    else return false
    return true
  }

  finish() {
    for (const [target, saved] of this.live) saved.show(0, target, saved, 0)
    this.live.clear()
    this.left = this.right = undefined
  }
}

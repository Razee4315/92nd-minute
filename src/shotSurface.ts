import { Triangle, Vector3 as V, type BufferGeometry, type Object3D, type Skeleton } from 'three'
import { R } from './play'

// Scratch shared across players. A shot only asks about nearby bodies,
// and one intersection is complete before the next player's is tested.
const origin = new V(), delta = new V(), point = new V(), normal = new V()
const triangle = new Triangle()
const outward = new V()
let overlapSq = Infinity
const vertices: V[] = []
let mask = new Uint8Array()
const radius = R + .001

/** Sweep a sphere against a convex triangle. The closest point defines
 * a separating plane. March to that plane and repeat, so edges, corners
 * and glancing contacts are included without discrete stepping. */
function firstHit(limit: number) {
  let u = 0
  for (let i = 0; i < 8; i++) {
    point.copy(origin).addScaledVector(delta, u)
    triangle.closestPointToPoint(point, normal).sub(point)
    const d2 = normal.lengthSq()
    if (d2 <= (radius + .00006) ** 2) return u
    const closing = normal.dot(delta)
    if (closing <= 1e-9) return limit
    u += (d2 - radius * Math.sqrt(d2)) / closing
    if (u >= limit || u > 1) return limit
  }
  return limit
}

/** Apply the same four joint weights as the match shader. Compute the
 * vertex outcodes in the same pass and reject distant faces cheaply. */
function surface(geo: BufferGeometry, pose: Float32Array, best: number) {
  const {position, skinIndex, skinWeight} = geo.attributes
  const v = position.array, joint = skinIndex.array, w = skinWeight.array
  const count = position.count
  if (mask.length < count) {
    mask = new Uint8Array(count)
    while (vertices.length < count) vertices.push(new V())
  }
  const x0 = origin.x + Math.min(0, delta.x) - radius, x1 = origin.x + Math.max(0, delta.x) + radius
  const y0 = origin.y + Math.min(0, delta.y) - radius, y1 = origin.y + Math.max(0, delta.y) + radius
  const z0 = origin.z + Math.min(0, delta.z) - radius, z1 = origin.z + Math.max(0, delta.z) + radius
  let outside = 63
  for (let i = 0; i < count; i++) {
    const x = v[3*i], y = v[3*i+1], z = v[3*i+2]
    let a = 0, b = 0, c = 0, total = 0
    for (let j = 4*i; j < 4*i+4; j++) {
      const k = w[j]
      if (!k) continue
      const e = joint[j] * 16
      a += k * (pose[e] * x + pose[e+4] * y + pose[e+8] * z + pose[e+12])
      b += k * (pose[e+1] * x + pose[e+5] * y + pose[e+9] * z + pose[e+13])
      c += k * (pose[e+2] * x + pose[e+6] * y + pose[e+10] * z + pose[e+14])
      total += k
    }
    const p = vertices[i].set(a / total, b / total, c / total)
    const out = (p.x < x0 ? 1 : p.x > x1 ? 2 : 0) |
      (p.y < y0 ? 4 : p.y > y1 ? 8 : 0) | (p.z < z0 ? 16 : p.z > z1 ? 32 : 0)
    mask[i] = out
    outside &= out
  }
  if (outside) return best
  const ids = geo.index!.array
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i], b = ids[i+1], c = ids[i+2]
    if (mask[a] & mask[b] & mask[c]) continue
    triangle.a = vertices[a]
    triangle.b = vertices[b]
    triangle.c = vertices[c]
    if (best === 0) {
      const d2 = triangle.closestPointToPoint(origin, normal).sub(origin).lengthSq()
      if (d2 < overlapSq) {
        overlapSq = d2
        outward.copy(normal).normalize().negate()
      }
      continue
    }
    const hit = firstHit(best)
    if (hit < best) {
      best = hit
      if (hit === 0) overlapSq = normal.lengthSq()
      outward.copy(normal).normalize().negate()
    }
  }
  return best
}

/** Pose used over the short interval between successive pictures. The
 * shape travels with the player's root. Replays and stale samples never
 * supply collisions. An absent pose leaves the standalone sim in charge. */
export class ShotSurface {
  readonly normal = new V()
  private readonly feet = new V()
  private readonly travel = new V()
  private readonly impact = new V()
  private sampled = -9
  private updated = -9
  private contact = -9
  constructor(private readonly root: Object3D, private readonly skeleton: Skeleton,
    private readonly kit: BufferGeometry, private readonly face: () => BufferGeometry) {}

  track(now: number, position: V) {
    this.feet.copy(position)
    this.sampled = now
    this.updated = -9
    return this
  }

  invalidate() { this.sampled = this.contact = -9 }

  sweep(from: V, to: V, at: V, now: number, h: number) {
    const age = now - this.sampled
    if (age <= 0 || age > .081 || at.distanceToSquared(this.feet) > 1.21) return undefined
    if (this.updated !== this.sampled) {
      this.root.updateMatrixWorld(true)
      this.skeleton.update()
      this.updated = this.sampled
    }
    this.travel.subVectors(at, this.feet)
    const share = Math.min(1, h / age)
    origin.copy(from).addScaledVector(this.travel, share - 1)
    delta.subVectors(to, this.travel).sub(origin)
    const pose = this.skeleton.boneMatrices
    if (!pose) return undefined
    let hit = surface(this.kit, pose, 2)
    if (Math.max(to.y, from.y) > .4 && hit > 0) hit = surface(this.face(), pose, hit)
    if (hit > 1) return -1
    this.impact.copy(this.root.position).addScaledVector(this.travel, 1 - (1 - hit) * share)
    if (hit === 0 && delta.lengthSq() > 1e-6) {
      // A shoulder or a toe may have swung into the ball between
      // samples. Give at the nearest point of contact. Keep this
      // correction horizontal so a boot never pushes into the turf.
      if (Math.abs(outward.y) < .94 && overlapSq > 1e-7)
        delta.copy(outward).setY(0).negate()
      delta.setLength(.09)
      origin.sub(delta)
      let start = surface(this.kit, pose, 2)
      if (origin.y > .4 && start > 0) start = surface(this.face(), pose, start)
      if (start <= 1) this.impact.addScaledVector(delta, 1 - start)
    }
    this.normal.copy(outward)
    return hit
  }

  stop(now: number) { this.contact = now }

  /** Show the exact pose at which the shot changed direction for one
   * picture. The recoil animates from that pose on the next picture. */
  atImpact(now: number) {
    if (this.contact === now) return this.impact
    // Redrawing the impact frame is valid. Once play advances, a reused
    // shirt must not repeat the block at the same clock in another match.
    this.contact = -9
    return undefined
  }
}

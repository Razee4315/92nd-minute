import { Quaternion, Vector3, type BufferGeometry, type Skeleton } from 'three'
import { R } from './play'
import { arm, type Body } from './skeleton'
import type { Fingers } from './hands'

/** One hull for the palm and one for each of the 15 phalanges, in bone
 * space. This is shared by the whole cast, including the keepers. */
export type GripSurface = Vector3[][][]
const cache = new WeakMap<BufferGeometry, GripSurface>()

export function gripSurface(geometry: BufferGeometry, rig: Skeleton): GripSurface {
  const known = cache.get(geometry)
  if (known) return known
  const skin = geometry.attributes
  const byJoint = rig.bones.map(b => {
    const match = /^_([LR])_(?:Hand|Finger([0-4])([12])?)$/.exec(b.name)
    if (!match) return null
    const [, side, finger, joint] = match
    return { j: side === 'L' ? 0 : 1, index: finger === undefined ? 0 : 1 + Number(finger) * 3 + Number(joint || 0) }
  })
  const grouped: GripSurface = [0, 1].map(() => Array.from({ length: 16 }, () => []))
  for (let i = 0; i < skin.position.count; i++) {
    let strong = 0
    for (let k = 1; k < 4; k++) {
      if (skin.skinWeight.getComponent(i, k) > skin.skinWeight.getComponent(i, strong)) strong = k
    }
    const id = skin.skinIndex.getComponent(i, strong), slot = byJoint[id]
    if (slot) grouped[slot.j][slot.index].push(new Vector3().fromBufferAttribute(skin.position, i).applyMatrix4(rig.boneInverses[id]))
  }
  const axis = new Vector3()
  const surface = grouped.map(side => side.map(vertices => {
    if (vertices.length <= 26) return vertices
    const hull = new Set<Vector3>()
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      if (!x && !y && !z) continue
      axis.set(x, y, z)
      hull.add(vertices.reduce((a, b) => a.dot(axis) > b.dot(axis) ? a : b))
    }
    return Array.from(hull)
  }))
  cache.set(geometry, surface)
  return surface
}

const v = new Vector3(), centre = new Vector3(), move = new Vector3(), pole = new Vector3()
const orientation = new Quaternion(), wristSpace = new Vector3()
const closest = new Vector3(), beam = new Vector3(), bendAxis = new Vector3()
const tangent = new Vector3(), radial = new Vector3(), across = new Vector3()
const pointCloud: Vector3[] = []

/**
 * A fingertip can slip inside the ball on the frame that the elbow locks.
 * At that point moving the wrist farther away may be impossible. Rotate
 * the chain about the collarbone instead. For each direction, intersect
 * every penetrating point's circular arc with the sphere. Choose the
 * shortest correction that clears the whole glove without hitting the
 * floor. Only runs if the ordinary arm solve left an overlap at impact.
 */
function clearFingers(body: Body, pivot: number, wrist: Vector3, ball: Vector3,
  count: number, radius: number, preferred: Vector3) {
  const centre = body.pos(pivot)
  const d = radial.subVectors(ball, centre).length()
  if (d < 0.12) return
  radial.multiplyScalar(1 / d)
  tangent.copy(preferred).addScaledVector(radial, -preferred.dot(radial))
  if (tangent.lengthSq() < .00001) tangent.set(-radial.z, 0, radial.x)
  tangent.normalize()
  across.crossVectors(radial, tangent)
  const r2 = radius * radius
  // t is tan(half the angle). At any point with coordinates (x, y)
  // along radial and v, clearance gives (2*x-k)t² + 2*y*t - k >= 0.
  // A vertex initially OUTSIDE can enter while we move another one out.
  // If that happens, advance to its exit and recheck earlier vertices.
  const limit = Math.tan(.135)
  let best = limit
  beam.subVectors(wrist, centre)
  for (let choice = 0; choice < 16; choice++) {
    const angle = choice * Math.PI / 8
    v.copy(tangent).multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle))
    let t = 0, valid = false
    for (let pass = 0; pass < 6 && t < best; pass++) {
      const before = t
      for (let i = 0; i < count; i++) {
        const point = pointCloud[i]
        const k = (r2 - point.lengthSq()) / (2 * d)
        const a = 2 * (d + point.dot(radial)) - k, b = point.dot(v)
        if ((a * t + 2 * b) * t >= k - 1e-8) continue
        if (a <= 0) { t = best; break }
        t = (Math.sqrt(Math.max(0, b*b + a*k)) - b) / a
        if (t >= best) break
      }
      if (t === before) { valid = true; break }
    }
    if (!valid || !t || t >= best) continue
    const x = beam.dot(radial), y = beam.dot(v)
    const delta = 2 * t * (v.y * (x - y * t) - radial.y * (y + x * t)) / (1 + t * t)
    if (wrist.y + delta < Math.min(wrist.y, .048 * body.scale)) continue
    bendAxis.crossVectors(radial, v).normalize()
    best = t
  }
  if (best < limit) body.turn(pivot, bendAxis, 2 * Math.atan(best))
}

/** Ball centre in a throwing glove. Keep this the same in the IK and
 * when drawing the ball as the keeper winds his arm back. */
export const gloveReach = 0.082, gloveDepth = 0.169
const scoop = new Vector3(), desired = new Vector3(), face = new Vector3()
export function throwGrip(body: Body, ball: Vector3, forward: Vector3, overhead: boolean, weight: number) {
  const upper = arm[1] + 1, hand = upper + 2
  // Keep the elbow on the outside of the ball and let the wrist lead
  // the fingers until release. A direction based on the wrist-to-ball
  // vector can reverse abruptly as the wrist crosses that line.
  face.copy(forward).addScaledVector(scoop.set(forward.z, 0, -forward.x), overhead ? 0.06 : 0.48)
  face.setY(overhead ? 0.19 : -0.36).normalize()
  scoop.set(0, overhead ? 1 : -1, 0).addScaledVector(face, -Math.abs(face.y)).normalize()
  desired.copy(ball).addScaledVector(face, -gloveDepth).addScaledVector(scoop, -gloveReach)
  const bend = body.hinge(upper, pole)
  body.shift(1, desired, bend, weight)
  body.palmTo(1, scoop, face, weight)
  desired.set(-gloveReach, -gloveDepth, 0).applyQuaternion(body.rot(hand)).add(ball)
  body.shift(1, desired, body.hinge(upper, pole), weight)
}

/**
 * Find the smallest wrist translation that gets the articulated palm and
 * fingers out of the ball along a specified normal. Preserve wrist roll
 * and the elbow's hinge plane. Only evaluated within reach of the ball.
 */
export function seatHand(surface: GripSurface, fingers: Fingers, body: Body, j: number,
  ball: Vector3, normal: Vector3, memory: Vector3, dt: number, weight: number, impact = false, clavicle = false, final = false) {
  const upper = arm[j] + 1, hand = upper + 2
  const wrist = body.pos(hand)
  if (weight <= 0.001 || wrist.distanceToSquared(ball) > 0.21 || normal.lengthSq() < 0.001) {
    if (!clavicle) memory.setScalar(0)
    return
  }
  normal.normalize()
  if (clavicle) {
    // With the elbow locked, a correction along the forearm would
    // stretch a bone. Find the tangent to the shoulder arc instead.
    beam.subVectors(ball, body.pos(upper - 1)).normalize()
    normal.addScaledVector(beam, -normal.dot(beam)).normalize()
  }
  const radius = R + 0.001
  const bones = fingers[j].bones
  // The keeper's glove is cut larger than a bare hand. Its nonuniform
  // scale is inherited by the finger chains, in the wrist's local basis.
  const size = bones[0].parent!.scale
  const turn = body.rot(hand)
  wristSpace.copy(wrist).sub(ball)
  let distance = 0, near = Infinity, count = 0
  for (let i = 0; i < surface[j].length; i++) {
    if (!i || (i - 1) % 3 === 0) {
      centre.setScalar(0)
      orientation.identity()
    }
    if (i) {
      const joint = bones[i - 1]
      centre.add(v.copy(joint.position).applyQuaternion(orientation))
      orientation.multiply(joint.quaternion)
    }
    for (const local of surface[j][i]) {
      v.copy(local).applyQuaternion(orientation).add(centre).multiply(size)
        .applyQuaternion(turn).multiplyScalar(body.scale).add(wristSpace)
      if (final) (pointCloud[count++] ??= new Vector3()).copy(v)
      const proj = normal.dot(v)
      const length2 = v.lengthSq()
      if (impact && length2 < near) {
        closest.copy(v)
        near = length2
      }
      const rad = radius * radius - length2
      if (rad > 0) distance = Math.max(distance, Math.sqrt(rad + proj * proj) - proj)
    }
  }
  if (final) {
    if (near < (radius - .0015) ** 2) clearFingers(body, upper - 1, wrist, ball, count, radius, normal)
    return
  }
  move.copy(normal).multiplyScalar(Math.min(0.235, distance) * weight)
  if (impact && !distance && near < .23 ** 2) {
    const gap = Math.sqrt(near) - radius
    move.copy(closest).setLength(-Math.min(0.076, gap) * weight)
  }
  if (clavicle) {
    beam.subVectors(wrist, body.pos(upper - 1))
    move.y = Math.max(move.y, 0.065 * body.scale - wrist.y)
    bendAxis.crossVectors(beam, move)
    const angle = Math.min(0.123, bendAxis.length() / Math.max(.1, beam.lengthSq()))
    if (angle > .0001) body.turn(upper - 1, bendAxis.normalize(), angle)
    return
  }
  // Let the hand trail off the ball after a parry. On a cut or rewind
  // solve at the new instant without dragging the previous pose along.
  if (dt > 0 && !impact && move.lengthSq() < memory.lengthSq()) {
    move.lerp(memory, Math.exp(-dt / 0.027))
  }
  memory.copy(move)
  if (move.lengthSq() < 1e-7) return
  move.add(wrist)
  move.y = Math.max(0.053 * body.scale, move.y)
  body.shift(j as 0 | 1, move, body.hinge(upper, pole), 1)
}

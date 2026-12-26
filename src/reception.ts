import { MathUtils, Quaternion, Triangle, Vector3 as V, type BufferGeometry, type Skeleton } from 'three'
import { R } from './play'
import { Head, Spine, Spine1, Spine2, arm, leg, names, type Body } from './skeleton'

const { clamp } = MathUtils

/** The sim forecasts in 1/30s steps. Refine the final few frames against
 * the same interception radius used for possession. Otherwise the pose
 * alternates between getting close and being a full stride away. */
export function anticipate(ball: V, at: V, previous: V, from: V, dt: number, estimate: number,
  scale: number, part: string, offset: V) {
  const x = ball.x - at.x, z = ball.z - at.z
  const vx = (x - previous.x + from.x) / dt, vz = (z - previous.z + from.z) / dt
  const speed2 = vx * vx + vz * vz
  const b = x * vx + z * vz
  let t = Math.max(0, estimate)
  if (speed2 > 1 && b < 0) {
    const zone = (part === 'foot' ? 0.46 : part === 'thigh' ? 0.42 : 0.29) * scale
    const c = x * x + z * z - zone * zone
    const lead = Math.max(0, (-b - Math.sqrt(Math.max(0, b * b - speed2 * c))) / speed2)
    // A sharp turn over a ball already between the knees can leave
    // the coarse forecast a whole stride ahead, across the wrong hip.
    const inside = part === 'thigh' && c <= 0 && t < .24 && ball.y >= .55 && ball.y < 1.2
    if (inside || Math.abs(lead - t) < 0.12 || (lead < .09 && t < .35 && part === 'foot' && ball.y < .56)) t = lead
  }
  // A high pass already inside reach can be moving sideways past this hip.
  if (part === 'thigh' && t < .15 && ball.y > 1 && ball.y < 1.2 && x*x + z*z < (.42 * scale) ** 2) t = 0
  const vy = ball.y > R + 0.005 ? (ball.y - previous.y) / dt - 4.905 * dt : 0
  // Let a low outside touch finish on the thigh before folding the
  // knee for a hypothetical foot trap below the interception height.
  if (part === 'thigh' && vy < -.6 && ball.y >= .55 && ball.y < .72 && t < .08)
    t = Math.min(t, (ball.y - .55) / -vy)
  const y = Math.max(R, ball.y + vy * t - 4.905 * t * t)
  offset.set(x + vx * t, y - at.y, z + vz * t)
  return t
}

type Point = { local: V; bone: number; weight: number }
type Patch = { vertices: Point[][]; triangles: number[]; world: V[] }
export type ReceivingSurface = { chest: Patch; thigh: Patch[]; boot: Patch[]; sleeve: Patch[] }
const cache = new WeakMap<BufferGeometry, ReceivingSurface>()

/** Actual shirt and shorts, local to their influencing bones. Only these
 * small patches are skinned on CPU, and only during an aerial reception. */
export function receivingSurface(geo: BufferGeometry, rig: Skeleton) {
  const entry = cache.get(geo)
  if (entry) return entry
  const { position, skinIndex, skinWeight } = geo.attributes
  const index = geo.index!
  const joints = rig.bones.map(b => names.indexOf(b.name))
  const patch = (low: number, high: number): Patch => {
    const vertices: Point[][] = [], triangles: number[] = [], world: V[] = []
    const used = new Map<number, number>()
    const include = (i: number) => {
      let strong = 0
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i,k) > skinWeight.getComponent(i,strong)) strong = k
      const bone = joints[skinIndex.getComponent(i,strong)]
      return bone >= low && bone <= high
    }
    const vertex = (i: number) => {
      const known = used.get(i)
      if (known !== undefined) return known
      const slot = vertices.length, points: Point[] = []
      let total = 0
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(i,k)
        const id = skinIndex.getComponent(i,k), bone = joints[id]
        if (weight <= 0 || bone < 0) continue
        const local = new V().fromBufferAttribute(position, i).applyMatrix4(rig.boneInverses[id])
        points.push({ local, bone, weight })
        total += weight
      }
      for (const p of points) p.weight /= total
      vertices.push(points)
      world.push(new V())
      used.set(i, slot)
      return slot
    }
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i+1), c = index.getX(i+2)
      if (include(a) || include(b) || include(c)) triangles.push(vertex(a),vertex(b),vertex(c))
    }
    return { vertices, triangles, world }
  }
  const surface = {
    chest: patch(0, 4), thigh: leg.map(i => patch(i, i+1)),
    boot: leg.map(i => patch(i+1, i+3)), sleeve: arm.map(i => patch(i+1, i+2)),
  }
  cache.set(geo, surface)
  return surface
}

const tmp = new V(), near = new V(), hit = new V(), normal = new V(), tri = new Triangle()
const velocity = new V(), rotation = new V()
const supporting = new V(), pole = new V()
const orientation = new Quaternion(), inverse = new Quaternion()
let closestFace = 0
function probe(body: Body, patch: Patch, ball: V, signed = false) {
  const { vertices, triangles, world } = patch
  for (let i = 0; i < vertices.length; i++) {
    const p = world[i].setScalar(0)
    for (const { local, bone, weight } of vertices[i]) {
      tmp.copy(local).multiplyScalar(body.scale).applyQuaternion(body.rot(bone)).add(body.pos(bone))
      p.addScaledVector(tmp, weight)
    }
  }
  let best = Infinity
  for (let k = 0; k < triangles.length; k += 3) {
    tri.set(world[triangles[k]], world[triangles[k+1]], world[triangles[k+2]])
    tri.closestPointToPoint(ball, near)
    const d = near.distanceToSquared(ball)
    if (d < best) {
      best = d
      closestFace = k
      hit.copy(near)
    }
  }
  normal.subVectors(ball, hit).normalize()
  // For an embedded ball, the nearest point points inward. Use the outside
  // of the triangle to guide the receiving knee back out of the sphere.
  if (signed && best < R * R) {
    tri.set(world[triangles[closestFace]], world[triangles[closestFace + 1]], world[triangles[closestFace + 2]])
    if (tri.getNormal(tmp).dot(normal) < -.5) {
      normal.negate()
      return -Math.sqrt(best) - (R + .001)
    }
  }
  return Math.sqrt(best) - (R + 0.001)
}

/** An interception can arrive while the support leg is still in
 * mid-stride. Check its shin and shoe too, preserving the ankle roll. */
export function clearReceivingLeg(body: Body, surface: ReceivingSurface, j: number, ball: V, playing: boolean, weight: number) {
  const thigh = leg[j], foot = thigh + 2
  if (body.pos(foot).distanceToSquared(ball) > .58 ** 2) return false
  const patch = surface.boot[j]
  let adjusted = false
  for (let i = 0; i < 3; i++) {
    const gap = probe(body, patch, ball)
    if (Math.abs(gap) < .002 || gap > (playing ? .105 : 0) || !Number.isFinite(gap)) break
    const ankle = body.pos(foot)
    supporting.copy(ankle)
    orientation.copy(body.rot(foot))
    // A foot on the pitch gives sideways. In the air it can also lift.
    if (ankle.y < .155 && normal.y * gap < 0) normal.setY(0).normalize()
    const share = clamp(1 - body.pos(foot).distanceTo(hit) / (body.calf * body.scale), .52, 1)
    supporting.addScaledVector(normal, clamp(gap / share, -.086, .075) * weight)
    supporting.y = Math.max(.072 * body.scale, supporting.y)
    body.reach(thigh, supporting, body.hinge(thigh, pole))
    body.setWorld(foot, orientation)
    adjusted = true
    if (weight < .92) break
  }
  return adjusted
}

// A loose ball can arrive mid-stride, before the normal inside-foot
// pose is available. Correct that residual on the articulated leg.
// The two constraints are the boot's skin against the sphere and the
// lowest stud against the grass. Preserve the knee hinge and angular
// allowance of this frame, even if a target cannot be reached.
const stud = new V(), vertical = new V(0, 1, 0)
const contactSlope = [new V(), new V(), new V()]
const turfSlope = [new V(), new V(), new V()]
const savedLeg = [new Quaternion(), new Quaternion(), new Quaternion()]
const beforeBounce = [new Quaternion(), new Quaternion(), new Quaternion()]
const delta = new Quaternion(), jointAxis = new V()
const surfaceWeights = new V()
type LegFrame = { thigh: Quaternion; calf: Quaternion; foot: Quaternion }

/** Differentiate the skinned point, including the ankle seam. An
 * ankle turn cannot move a ball that actually meets the shin. */
function skinSlope(body: Body, patch: Patch, start: number, joint: number, result: V) {
  const { vertices, triangles } = patch
  result.setScalar(0)
  for (let corner = 0; corner < 3; corner++) {
    const bary = surfaceWeights.getComponent(corner)
    if (bary < 1e-6) continue
    for (const { local, bone, weight } of vertices[triangles[closestFace + corner]]) {
      if (bone < joint || bone >= start + 4) continue
      tmp.copy(local).multiplyScalar(body.scale).applyQuaternion(body.rot(bone))
        .add(body.pos(bone)).sub(body.pos(joint))
      result.addScaledVector(tmp, bary * weight)
    }
  }
  return result.cross(normal)
}

function lowestStud(body: Body, foot: number, support: V[]) {
  const q = body.rot(foot)
  const y = tmp.copy(vertical).applyQuaternion(inverse.copy(q).conjugate())
  let low = -.064
  stud.copy(y).multiplyScalar(low)
  for (const p of support) {
    const level = p.dot(y)
    if (level < low) {
      low = level
      stud.copy(p)
    }
  }
  return stud.multiplyScalar(body.scale).applyQuaternion(q).add(body.pos(foot)).y
}

export function seatBoot(body: Body, surface: ReceivingSurface, j: number, ball: V, playing: boolean,
  previous: LegFrame, limit: number, support: V[], airborneStrike = false) {
  const hip = leg[j], foot = hip + 2
  const ankleNear = body.pos(foot).distanceToSquared(ball) <= .57 ** 2
  const kneeNear = ball.y > .25 && body.pos(hip + 1).distanceToSquared(ball) < .34 ** 2
  if (!ankleNear && !kneeNear) return
  // A sharp bounce can put the centre of the ball *inside* the bent
  // knee. The closest triangle then points the wrong way. Back off
  // along this frame's swing before solving the outside surface.
  let floorLimit = -Infinity
  if (playing && kneeNear && body.pos(hip + 1).distanceToSquared(ball) < .11 ** 2) {
    const q = body.q[hip]
    const start = body.pos(hip + 1).distanceToSquared(ball)
    const floor = lowestStud(body, foot, support)
    for (let k = 0; k < 3; k++) beforeBounce[k].copy(body.q[hip + k])
    q.rotateTowards(previous.thigh, .22)
    body.touch(hip)
    if (body.pos(hip + 1).distanceToSquared(ball) <= start ||
        lowestStud(body, foot, support) < Math.min(floor, -.025)) {
      q.copy(beforeBounce[0])
      body.touch(hip)
    } else floorLimit = Math.min(floor, -.001)
  }
  // A bent knee exposes the seam between the calf and shorts. Select
  // the closest skin patch, keeping the planted foot on the turf.
  let patch = surface.boot[j]
  let gap = ankleNear ? probe(body, patch, ball) : Infinity
  if (kneeNear) {
    const knee = probe(body, surface.thigh[j], ball)
    if (knee <= gap) {
      patch = surface.thigh[j]
      gap = knee
    } else gap = probe(body, patch, ball)
  }
  // A hard volley already compensates for the compressed football.
  // Rescue a real miss without undoing that built-in contact depth.
  if (airborneStrike && gap < .005 && floorLimit === -Infinity) return
  if (floorLimit === -Infinity && (gap > (playing ? .23 : 0) || Math.abs(gap) < .002)) return
  let floor = lowestStud(body, foot, support)
  for (let iteration = 0; iteration < 6; iteration++) {
    // d(position) / d(rotation) dotted with each surface normal.
    let aa = 0, ab = 0, bb = 0
    const { triangles, world } = patch
    tri.set(world[triangles[closestFace]], world[triangles[closestFace+1]], world[triangles[closestFace+2]])
    if (!tri.getBarycoord(hit, surfaceWeights)) break
    for (let k = 0; k < 3; k++) {
      const bone = hip + k
      const a = skinSlope(body, patch, hip, bone, contactSlope[k])
      const b = turfSlope[k].subVectors(stud, body.pos(bone)).cross(vertical)
      if (k === 1) {
        jointAxis.set(0, 0, 1).applyQuaternion(body.rot(bone))
        a.projectOnVector(jointAxis)
        b.projectOnVector(jointAxis)
      }
      // With a joint already up against its angular stop, only motion
      // tangential to the limit or back towards the last pose is usable.
      const last = k === 0 ? previous.thigh : k === 1 ? previous.calf : previous.foot
      const current = savedLeg[k].copy(body.q[bone])
      delta.copy(last).conjugate().multiply(current)
      if (Math.abs(delta.w) < Math.cos(Math.max(0, limit - .012) / 2)) {
        jointAxis.set(delta.x, delta.y, delta.z).normalize().applyQuaternion(body.rot(bone))
        if (delta.w < 0) jointAxis.negate()
        if (a.dot(jointAxis) * gap > 0) {
          a.projectOnPlane(jointAxis)
          b.projectOnPlane(jointAxis)
        }
      }
      aa += a.lengthSq()
      ab += a.dot(b)
      bb += b.lengthSq()
    }
    if (aa < .0001) break
    let travel = gap / aa, lift = 0
    if (ab * travel + floor < .001 && bb > .0001) {
      const det = Math.max(.0001, aa * bb - ab * ab)
      lift = (aa * (.001 - floor) - ab * gap) / det
      travel = (gap - ab * lift) / aa
    }
    for (let k = 0; k < 3; k++) {
      const bone = hip + k
      const step = tmp.copy(contactSlope[k]).multiplyScalar(travel).addScaledVector(turfSlope[k], lift)
      const angle = Math.min(step.length(), .145)
      if (k === 1) {
        jointAxis.set(0, 0, 1).applyQuaternion(body.rot(bone))
        const q = body.q[bone]
        const flex = Math.atan2(2 * q.w * q.z, 1 - 2 * q.z * q.z)
        body.roll(bone, 0, 0, 1, clamp(clamp(step.dot(jointAxis), -2.35 - flex, -.03 - flex), -angle, angle))
      } else body.turn(bone, step.normalize(), angle)
      const last = k === 0 ? previous.thigh : k === 1 ? previous.calf : previous.foot
      const q = body.q[bone]
      q.rotateTowards(last, Math.max(0, last.angleTo(q) - limit))
      body.touch(bone)
    }
    const next = probe(body, patch, ball)
    const below = lowestStud(body, foot, support)
    if (Math.abs(next) + 2 * Math.max(0, -below) >= Math.abs(gap) + 2 * Math.max(0, -floor)) {
      for (let k = 0; k < 3; k++) body.q[hip + k].copy(savedLeg[k])
      body.touch(hip)
      break
    }
    gap = next
    floor = below
    if (Math.abs(gap) < .001 && floor >= -.0004) break
  }
  // An intermediate tilt may have lowered the toe. Only commit the
  // recovery if the final, constrained pose also cleared the ground.
  if (floor < floorLimit) {
    for (let k = 0; k < 3; k++) body.q[hip + k].copy(beforeBounce[k])
    body.touch(hip)
  }
}

/** In a low catch the ball can still brush a knee as the keeper crouches.
 * Swivel around the line between the hip and ankle. This keeps the sole
 * planted and leaves the knee hinge and all bone lengths unchanged. */
export function makeRoomToScoop(body: Body, surface: ReceivingSurface, j: number, ball: V, weight: number) {
  const thigh = leg[j], foot = thigh + 2
  const shifted = clearReceivingLeg(body, surface, j, ball, false, weight)
  if (body.pos(thigh + 1).distanceToSquared(ball) > .45 ** 2) return shifted
  const hip = body.pos(thigh)
  rotation.subVectors(body.pos(foot), hip).normalize()
  orientation.copy(body.rot(foot))
  let limit = .23 * weight
  for (let i = 0; i < 3 && limit > .001; i++) {
    const gap = probe(body, surface.thigh[j], ball)
    if (gap >= -.001) break
    const slope = tmp.subVectors(hit, hip).cross(rotation).dot(normal)
    if (Math.abs(slope) < .045) break
    const swivel = clamp(-gap * weight / slope, -limit, limit)
    body.turn(thigh, rotation, swivel)
    body.setWorld(foot, orientation)
    limit -= Math.abs(swivel)
  }
  return shifted
}

/** Give a goalkeeper room to scoop a low, bouncing ball. Move the
 * shoulders and hips while the planted ankles are still constrained. */
export function clearShirt(body: Body, surface: ReceivingSurface, ball: V, forward: V, weight: number) {
  const gap = probe(body, surface.chest, ball)
  if (gap >= 0) return
  const distance = clamp((gap - .004) / Math.max(.42, normal.dot(forward)), -.105, 0)
  body.hips.z += distance * weight / body.scale
  body.moved()
}

/** A player turning after a blind deflection may bring a shoulder
 * back into the path. Clear only the measured overlap, translating
 * across the pitch before the ankles are planted. */
export function clearTurningShirt(body: Body, surface: ReceivingSurface, ball: V, forward: V) {
  const gap = probe(body, surface.chest, ball, true)
  if (gap >= 0) return
  const distance = Math.max(-.07, (gap - .003) / Math.max(.45, 1 - normal.y * normal.y)) / body.scale
  body.hips.x += distance * (normal.x * forward.z - normal.z * forward.x)
  body.hips.z += distance * normal.dot(forward)
  body.moved()
}

/** Solve the final centimetres along the chest normal before planting
 * the legs. Keep his feet where the stride placed them. */
export function cushionChest(body: Body, surface: ReceivingSurface, ball: V, forward: V, weight: number) {
  // Open the upper chest and rise onto the toes for a high ball. Looking
  // down over it brings the chin into the flight path ahead of the shirt.
  rotation.set(forward.z, 0, -forward.x)
  tmp.subVectors(body.pos(Head), body.pos(Spine2))
  const tilt = Math.atan2(tmp.dot(forward), Math.max(0.05, tmp.y))
  const lift = clamp(-0.33 - tilt, -0.65, 0.12) * weight
  body.turn(Spine, rotation, lift * 0.4)
  body.turn(Spine1, rotation, lift * 0.6)
  body.turn(Head, rotation, -lift * 0.38)
  const height = ball.y + 0.214 * body.scale - body.pos(Head).y
  if (height > 0) {
    body.hips.y += Math.min(0.155, height / body.scale) * weight
    body.moved()
  }
  for (let i = 0; i < 2; i++) {
    const gap = probe(body, surface.chest, ball)
    if (Math.abs(gap) < 0.0005 || !Number.isFinite(gap)) break
    const along = clamp(gap / Math.max(0.45, normal.dot(forward)), -0.091, 0.091)
    body.hips.z += weight * along / body.scale
    body.moved()
    if (weight < 0.98) break
  }
  // A high pass over a shoulder may still be out to one side.
  // Lean into the last few centimetres along the kit normal.
  if (weight > .6 && ball.y - body.at.y > 1.32) {
    const gap = probe(body, surface.chest, ball)
    if (gap > .003 && Number.isFinite(gap)) {
      rotation.copy(normal).applyQuaternion(inverse.copy(body.turnQ).conjugate())
      const nearSleeve = Math.min(probe(body, surface.sleeve[0], ball), probe(body, surface.sleeve[1], ball))
      if (nearSleeve <= .001) return
      body.hips.addScaledVector(rotation, Math.min(.055, gap, nearSleeve) * weight / body.scale)
      body.moved()
    }
  }
}

/** Lift the knee about the hip until the top of the thigh reaches the
 * dropping ball. The ankle gives with it. No bone length changes. */
export function cushionThigh(body: Body, surface: ReceivingSurface, j: number, ball: V, axis: V, weight: number, receiving = false, clearance = 0) {
  const thigh = leg[j]
  rotation.copy(axis).normalize()
  let used = 0
  for (let i = 0; i < 4; i++) {
    const gap = probe(body, surface.thigh[j], ball, receiving) - clearance
    if (Math.abs(gap) < 0.0005 || !Number.isFinite(gap)) break
    // Prefer sagittal flexion. Near the outside of a knee the normal
    // can be perpendicular to that arc. Open the hip a little there.
    velocity.subVectors(hit, body.pos(thigh)).cross(normal)
    if (i > 0 || Math.abs(velocity.dot(rotation)) < 0.12) rotation.copy(velocity).normalize()
    const speed = velocity.dot(rotation)
    if (Math.abs(speed) < 0.02) break
    const change = clamp(gap / speed, used - 0.56, 0.56 - used)
    body.turn(thigh, rotation, change * weight)
    if (receiving) {
      // The hip can open sideways. The knee only folds around its
      // own hinge, even when contact lies outside the straight arc.
      const knee = body.q[thigh + 1]
      const axisShare = tmp.set(0, 0, 1).applyQuaternion(body.rot(thigh)).dot(rotation)
      const sign = knee.w < 0 ? -1 : 1
      const half = clamp(Math.atan2(sign * knee.z, sign * knee.w) - .405 * change * weight * axisShare, -1.215, 0)
      knee.set(0, 0, Math.sin(half), Math.cos(half))
      body.touch(thigh + 1)
    } else body.turn(thigh + 1, rotation, -change * weight * .81)
    used += Math.abs(change)
    if (weight < 0.95 || Math.abs(change) < 0.002) break
  }
}

/** On a cross-body trap the trailing arm can sweep through the falling
 * ball. Open the shoulder just enough to keep the sleeve clear. Rotate
 * the entire chain so the elbow bend and palm shape stay intact. */
export function clearSleeve(body: Body, surface: ReceivingSurface, j: number, ball: V, weight: number, onThigh = false, departing = false) {
  const upper = arm[j] + 1
  if (body.pos(upper + 1).distanceToSquared(ball) > .55 ** 2) return
  let budget = (departing ? .46 : .32) * weight
  if (onThigh || departing) {
    // Keep a little daylight between the hand and the ball as the
    // opposite leg swings through. Folded fingers stay inside this
    // short capsule running from the wrist to the middle fingertip.
    const hand = upper + 2, wrist = body.pos(hand)
    tmp.copy(body.palm[j]).applyQuaternion(body.rot(hand))
    const span = clamp(near.subVectors(ball, wrist).dot(tmp), 0, .16 * body.scale)
    hit.copy(wrist).addScaledVector(tmp, span)
    const depth = R + .073 * body.scale - normal.subVectors(hit, ball).length()
    if (depth > 0) {
      rotation.subVectors(hit, body.pos(upper)).cross(normal.normalize())
      const rate = rotation.length()
      if (rate > .025) {
        const turn = Math.min(budget, depth * weight / rate)
        body.turn(upper, rotation.normalize(), turn)
        budget -= turn
      }
    }
  }
  for (let i = 0; i < 3 && budget > .001; i++) {
    const gap = probe(body, surface.sleeve[j], ball)
    if (gap >= -.0005) break
    rotation.subVectors(hit, body.pos(upper)).cross(normal)
    const rate = rotation.length()
    if (rate < .025) break
    const turn = Math.min(budget, (.002 - gap) * weight / rate)
    body.turn(upper, rotation.normalize(), -turn)
    budget -= turn
  }
}

/** Beyond the top of the knee, a few more degrees of flexion won't
 * close the gap. Rise on the supporting leg instead. */
export function riseToBall(body: Body, surface: ReceivingSurface, j: number, ball: V, weight: number, onStuds = false, clearance = 0) {
  const patch = surface.thigh[j]
  const gap = probe(body, patch, ball) - clearance
  if (Math.abs(gap) >= .002 && Math.abs(gap) < .245) {
    const planted = leg[1 - j], foot = planted + 2
    supporting.copy(body.pos(foot))
    orientation.copy(body.rot(foot))
    body.hinge(planted, pole)
    // At a low outside trap leave the planted studs where they are.
    // Sliding the hips a little sideways avoids pushing the ankle
    // underground and then unfolding the knee again to clear it.
    const ankle = body.pos(leg[j] + 2)
    // A high trap can finish on the toes. A low ricochet needs room
    // sideways to let the ball clear the knee while the studs stay put.
    const height = ball.y - body.at.y
    const reach = height >= 1 && normal.y > .15 ? .115 : .064
    const give = height < .75 && ankle.y < .27 * body.scale ? .115 : .07
    let room = (gap < 0 ? give : reach) * weight
    let distance = gap
    for (let pass = 0; pass < 3; pass++) {
      tmp.copy(normal)
      if (distance * normal.y < 0) tmp.y *= onStuds ? 0 : clamp((ankle.y / body.scale - .145) / .095, .08, 1)
      tmp.multiplyScalar(distance * weight / Math.max(.18, normal.dot(tmp))).clampLength(0, room)
      // On a grounded trap a downward correction is immediately
      // undone by the sole constraint. Move across instead and
      // recheck the curved surface before using the full allowance.
      if (onStuds && distance < 0 && normal.y > 0 && pass === 0) tmp.multiplyScalar(.65)
      room -= tmp.length()
      tmp.applyQuaternion(inverse.copy(body.turnQ).conjugate())
      body.hips.addScaledVector(tmp, 1 / body.scale)
      body.moved()
      // On a bent knee the nearest triangle can change as the hips
      // move. Clear any remaining overlap within the same travel budget.
      if (gap >= 0 || weight < .95 || room < .001 || pass === 2) break
      distance = probe(body, patch, ball) - clearance
      if (distance >= -.001) break
    }
    body.reach(planted, supporting, pole)
    body.setWorld(foot, orientation)
  }
  // At the upper end of a thigh trap, leave room below the sternum.
  // This affects the torso only, so the knee stays at the contact point.
  if (ball.y - body.at.y > .78) {
    let budget = .27 * weight
    for (let i = 0; i < 3 && budget > .001; i++) {
      const shirt = probe(body, surface.chest, ball)
      if (shirt >= 0) break
      rotation.subVectors(hit, body.pos(Spine1)).cross(normal)
      const rate = rotation.length()
      if (rate < .02) break
      const turn = Math.min(budget, (.002 - shirt) * weight / rate)
      body.turn(Spine1, rotation.normalize(), -turn)
      budget -= turn
    }
  }
}

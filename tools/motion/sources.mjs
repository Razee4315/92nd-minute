// Offline readers for the two capture sources. Both return the same thing:
// { fps, frames: [{ pelvis:[x,y,z], q:[22 world-space-correct local quaternions] }] } on
// the Rocketbox skeleton, in metres, Y up, facing +Z.
import * as T from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { readFileSync } from 'node:fs'

const { Quaternion: Q, Vector3: V } = T
globalThis.window ??= { URL, innerWidth: 1, innerHeight: 1 }
globalThis.document ??= {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }),
}

// Bones that carry body motion, parent first. The unnamed root and the pelvis share an
// origin, so the root keeps its bind rotation and the pelvis takes the whole turn.
export const core = [
  '_Pelvis', '_Spine', '_Spine1', '_Spine2', '_Neck', '_Head',
  '_L_Clavicle', '_L_UpperArm', '_L_Forearm', '_L_Hand',
  '_R_Clavicle', '_R_UpperArm', '_R_Forearm', '_R_Hand',
  '_L_Thigh', '_L_Calf', '_L_Foot', '_L_Toe0',
  '_R_Thigh', '_R_Calf', '_R_Foot', '_R_Toe0',
]

export function skeleton(rig) {
  const byName = new Map(rig.map((r, i) => [r[0], i]))
  const bones = core.map((n) => byName.get(n))
  const parent = bones.map((b) => bones.indexOf(rig[b][1]))
  const offset = bones.map((b) => new V(...rig[b].slice(2, 5)))
  const local = rig.map((r) => new Q(...r.slice(5)).normalize())
  const root = local[0]
  const restWorld = []
  const restPos = []
  bones.forEach((b, i) => {
    const pq = parent[i] < 0 ? root : restWorld[parent[i]]
    const pp = parent[i] < 0 ? new V(...rig[0].slice(2, 5)) : restPos[parent[i]]
    restWorld.push(pq.clone().multiply(local[b]))
    restPos.push(offset[i].clone().applyQuaternion(pq).add(pp))
  })
  return { bones, parent, offset, root, restWorld, restPos, local: bones.map((b) => local[b]) }
}

const toLocal = (sk, world) =>
  world.map((q, i) =>
    (sk.parent[i] < 0 ? sk.root : world[sk.parent[i]]).clone().invert().multiply(q).normalize(),
  )

// Rocketbox clips use this very skeleton. Read local rotations straight off the nodes.
export function readRocketbox(file, sk, fps = 60) {
  const data = readFileSync(file)
  const g = new FBXLoader().parse(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    '',
  )
  g.updateMatrixWorld(true)
  const action = g.animations[0]
  const mixer = new T.AnimationMixer(g)
  mixer.clipAction(action).setLoop(T.LoopOnce, 1).play().clampWhenFinished = true
  const node = (n) => g.getObjectByName('Bip01' + n) ?? g.getObjectByName('Bip01 ' + n)
  const root = g.getObjectByName('Bip01')
  const nodes = core.map(node)
  const frames = []
  const n = Math.round(action.duration * fps)
  for (let i = 0; i <= n; i++) {
    mixer.setTime(Math.min(action.duration, i / fps))
    const q = nodes.map((b) => b.quaternion.clone())
    q[0] = sk.root.clone().invert().multiply(root.quaternion).multiply(q[0]).normalize()
    frames.push({ pelvis: root.position.clone().multiplyScalar(0.01), q })
  }
  return { fps, frames }
}

function parseBvh(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  const joints = []
  const stack = []
  let i = 0
  let channels = 0
  for (; i < lines.length && lines[i] !== 'MOTION'; i++) {
    const [word, ...rest] = lines[i].split(/\s+/)
    if (word === 'ROOT' || word === 'JOINT') {
      joints.push({ name: rest[0], parent: stack.at(-1) ?? -1, offset: null, channels: [], at: 0 })
      stack.push(joints.length - 1)
    } else if (word === 'End') stack.push(-2)
    else if (word === '}') stack.pop()
    else if (word === 'OFFSET' && stack.at(-1) >= 0)
      joints[stack.at(-1)].offset = new V(...rest.map(Number))
    else if (word === 'CHANNELS') {
      const j = joints[stack.at(-1)]
      j.channels = rest.slice(1)
      j.at = channels
      channels += j.channels.length
    }
  }
  const count = Number(lines[i + 1].split(/\s+/)[1])
  const dt = Number(lines[i + 2].split(/\s+/).at(-1))
  const rows = lines.slice(i + 3, i + 3 + count).map((l) => l.split(/\s+/).map(Number))
  if (rows.some((r) => r.length !== channels || r.some((v) => !Number.isFinite(v))))
    throw Error('Malformed BVH motion block')
  return { joints, rows, fps: Math.round(1 / dt) }
}

const axes = { X: new V(1, 0, 0), Y: new V(0, 1, 0), Z: new V(0, 0, 1) }
function poseBvh({ joints }, row) {
  const pos = [], rot = []
  joints.forEach((j, i) => {
    const q = new Q()
    const p = j.offset.clone()
    j.channels.forEach((c, k) => {
      const v = row[j.at + k]
      if (c.endsWith('position')) p[c[0].toLowerCase()] += v
      else q.multiply(new Q().setFromAxisAngle(axes[c[0]], (v * Math.PI) / 180))
    })
    if (j.parent >= 0) {
      p.applyQuaternion(rot[j.parent]).add(pos[j.parent])
      q.premultiply(rot[j.parent])
    }
    pos[i] = p
    rot[i] = q
  })
  return { pos, rot }
}

// Which capture joint drives which bone, and the child that defines the bone's direction.
const map = {
  _Pelvis: ['Hips'], _Spine: ['LowerBack'], _Spine1: ['Spine'], _Spine2: ['Spine1'],
  _Neck: ['Neck1'], _Head: ['Head'],
  _L_Clavicle: ['LeftShoulder'], _L_UpperArm: ['LeftArm', 'LeftForeArm'],
  _L_Forearm: ['LeftForeArm', 'LeftHand'], _L_Hand: ['LeftHand', 'LeftHandIndex1'],
  _R_Clavicle: ['RightShoulder'], _R_UpperArm: ['RightArm', 'RightForeArm'],
  _R_Forearm: ['RightForeArm', 'RightHand'], _R_Hand: ['RightHand', 'RightHandIndex1'],
  _L_Thigh: ['LeftUpLeg', 'LeftLeg'], _L_Calf: ['LeftLeg', 'LeftFoot'], _L_Foot: ['LeftFoot'],
  _L_Toe0: ['LeftToeBase'],
  _R_Thigh: ['RightUpLeg', 'RightLeg'], _R_Calf: ['RightLeg', 'RightFoot'], _R_Foot: ['RightFoot'],
  _R_Toe0: ['RightToeBase'],
}

// Carry each joint's world rotation since the T-pose over to the bone, after first turning
// the bone's bind direction to match the capture subject's T-pose limb.
export function readCmu(file, sk, fps = 60) {
  const bvh = parseBvh(readFileSync(file, 'latin1'))
  const id = new Map(bvh.joints.map((j, i) => [j.name, i]))
  const ref = poseBvh(bvh, bvh.rows[0])
  const joint = core.map((n) => id.get(map[n][0]))
  const child = core.map((n) => id.get(map[n][1]))
  const next = { _UpperArm: 1, _Forearm: 1, _Thigh: 1, _Calf: 1 }
  const align = core.map((n, i) => {
    const q = sk.restWorld[i].clone()
    if (child[i] === undefined) return q
    const source = ref.pos[child[i]].clone().sub(ref.pos[joint[i]]).normalize()
    const kind = n.slice(2)
    const own = next[kind]
      ? sk.restPos[i + 1].clone().sub(sk.restPos[i]).normalize()
      : new V(1, 0, 0).applyQuaternion(sk.restWorld[i])
    return q.premultiply(new Q().setFromUnitVectors(own, source))
  })
  const inverse = joint.map((j) => ref.rot[j].clone().invert())
  const L = (a, b) => ref.pos[id.get(a)].distanceTo(ref.pos[id.get(b)])
  const legs =
    (L('LeftUpLeg', 'LeftLeg') + L('LeftLeg', 'LeftFoot') + L('RightUpLeg', 'RightLeg') +
      L('RightLeg', 'RightFoot')) / 2
  const mine = sk.offset[15].length() + sk.offset[16].length()
  const scale = mine / legs
  // The capture skeleton hangs its thighs well in front of the hips. Keep the hips where the
  // subject's weight was and bring the ankles to their recorded spots with two-link solves.
  const step = bvh.fps / fps
  const raw = []
  for (let f = 1; f <= bvh.rows.length - 1; f += step) raw.push(poseBvh(bvh, bvh.rows[Math.round(f)]))
  const ankles = ['LeftFoot', 'RightFoot'].map((n) => id.get(n))
  const heights = raw.flatMap(({ pos }) => ankles.map((j) => pos[j].y)).sort((a, b) => a - b)
  const ground = heights[Math.floor(heights.length * 0.06)] * scale - sk.restPos[16].y
  const lead = 0.8 * ref.pos[id.get('LeftUpLeg')].clone().add(ref.pos[id.get('RightUpLeg')])
    .multiplyScalar(0.5 * scale).sub(ref.pos[0].clone().multiplyScalar(scale)).z
  const frames = raw.map(({ pos, rot }) => {
    const world = joint.map((j, i) => rot[j].clone().multiply(inverse[i]).multiply(align[i]))
    const mid = pos[id.get('LeftUpLeg')].clone().add(pos[id.get('RightUpLeg')]).multiplyScalar(0.5 * scale)
    mid.y -= ground
    mid.addScaledVector(new V(0, 0, 1).applyQuaternion(rot[0].clone().multiply(ref.rot[0].clone().invert())), -lead)
    const hip = sk.offset[1].clone().applyQuaternion(world[0]).add(
      sk.offset[14].clone().add(sk.offset[18]).multiplyScalar(0.5).applyQuaternion(world[1]),
    )
    const frame = { pelvis: mid.sub(hip), q: toLocal(sk, world) }
    legs2(sk, frame, ankles.map((j) => pos[j].clone().multiplyScalar(scale).setY(pos[j].y * scale - ground)))
    return frame
  })
  return { fps, frames, scale }
}

// Bend each leg so its ankle reaches the goal, keeping the knee's plane and the foot's tilt.
export function legs2(sk, frame, goals) {
  const { pos, rot } = forward(sk, frame)
  for (const [side, thigh] of [14, 18].entries()) {
    if (!goals[side]) continue
    const hip = pos[thigh], knee = pos[thigh + 1], foot = pos[thigh + 2]
    const a = knee.distanceTo(hip), b = foot.distanceTo(knee)
    const axis = goals[side].clone().sub(hip)
    const len = Math.min(axis.length(), (a + b) * 0.9985)
    axis.normalize()
    const pole = knee.clone().sub(hip).addScaledVector(foot.clone().sub(hip).normalize(), -0.02)
    pole.addScaledVector(new V(1, 0, 0).applyQuaternion(rot[thigh + 3]), 0.04)
    pole.addScaledVector(axis, -pole.dot(axis)).normalize()
    const x = (a * a + len * len - b * b) / (2 * len)
    const bend = axis.clone().multiplyScalar(x).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - x * x)))
    const shin = axis.clone().multiplyScalar(len).sub(bend)
    const t = new Q().setFromUnitVectors(knee.clone().sub(hip).normalize(), bend.normalize()).multiply(rot[thigh])
    const calfNow = t.clone().multiply(frame.q[thigh + 1])
    const dir = new V(1, 0, 0).applyQuaternion(calfNow)
    const c = new Q().setFromUnitVectors(dir, shin.normalize()).multiply(calfNow)
    const parent = rot[sk.parent[thigh]]
    const keep = rot[thigh + 2]
    frame.q[thigh] = parent.clone().invert().multiply(t).normalize()
    frame.q[thigh + 1] = t.clone().invert().multiply(c).normalize()
    frame.q[thigh + 2] = c.clone().invert().multiply(keep).normalize()
  }
}

// World transforms of one frame, for contact work and checks.
export function forward(sk, frame) {
  const rot = [], pos = []
  frame.q.forEach((q, i) => {
    const pq = sk.parent[i] < 0 ? sk.root : rot[sk.parent[i]]
    const pp = sk.parent[i] < 0 ? frame.pelvis : pos[sk.parent[i]]
    rot.push(pq.clone().multiply(q))
    pos.push(sk.offset[i].clone().applyQuaternion(pq).add(pp))
  })
  return { pos, rot }
}

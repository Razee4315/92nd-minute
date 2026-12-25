import * as T from 'three'
import { expression } from './expressions'
import { Vector3 as V, Quaternion as Q } from 'three'
import { playerFile } from './looks'
import { mobileGpu, scene } from './stage'
import { BONES, PARAM_TEXELS, addActor, pack, printCell, useBody, useHead } from './playerBatch'
import { HEAD_CALIBRATION, type HeadId, type PlayerIdentity } from './rosterIdentities'
import { teams } from './clubs'
import { officialKits, type OfficialKit } from './officialKit'
import {
  ball,
  clamp,
  flights,
  hits,
  passes,
  position,
  reaction,
  R,
  smooth,
  velocity,
  type Player,
} from './play'
import { contact, finishCrush, finishPose } from './finish'
import { gripSurface } from './gripSurface'
import { receivingSurface } from './reception'
import { ShotSurface } from './shotSurface'
import { keeperPose } from './keeper'
import { animateLive, createLiveState, type GoalkeepingPose, type LivePose } from './liveMotion'
import { loadMotion, type RigRow as Rig } from './motionLibrary'

export type { GoalkeepingPose, LivePose }

const url = './players/'
const motion = loadMotion(url + 'motion.bin')
const geoCache = new Map<string, Promise<T.BufferGeometry>>(),
  texCache = new Map<string, Promise<T.Texture>>()
async function geometry(name: string) {
  if (!geoCache.has(name))
    geoCache.set(
      name,
      fetch(url + name + '.bin')
        .then((r) => r.arrayBuffer())
        .then((data) => {
          const [count, indexCount] = new Uint32Array(data, 0, 2)
          const g = new T.BufferGeometry()
          let offset = 8
          for (const [key, n, Type] of [
            ['position', 3, Float32Array],
            ['normal', 3, Float32Array],
            ['uv', 2, Float32Array],
            ['skinIndex', 4, Uint16Array],
            ['skinWeight', 4, Float32Array],
          ] as const) {
            const a = new Type(data, offset, count * n)
            offset += a.byteLength
            g.setAttribute(key, new T.BufferAttribute(a, n))
          }
          g.setIndex(new T.BufferAttribute(new Uint16Array(data, offset, indexCount), 1))
          return g
        }),
    )
  return geoCache.get(name)!
}
function texture(name: string) {
  if (!texCache.has(name))
    texCache.set(
      name,
      new T.TextureLoader().loadAsync(playerFile(name + '.webp')).catch(() => new T.TextureLoader().loadAsync(url + name + '.webp')).then((tex) => {
        tex.colorSpace = name.includes('normal') ? T.NoColorSpace : T.SRGBColorSpace
        tex.anisotropy = mobileGpu ? 1 : 4
        return tex
      }),
    )
  return texCache.get(name)!
}
/**
 * The model hangs its boot collar and tongue on the foot and the sock beside them on the shin, so
 * they part as soon as the ankle bends. Here both follow one curve, from the foot up to the shin.
 */
function joinAnkles(g: T.BufferGeometry) {
  const at = g.getAttribute('position'), uv = g.getAttribute('uv'), joints = g.getAttribute('skinIndex'), weights = g.getAttribute('skinWeight')
  const foot = [-1, -1], calf = [-1, -1], thigh = [-1, -1]
  const strongest = (i: number) => [0, 1, 2, 3].reduce((a, b) => (weights.getComponent(i, b) > weights.getComponent(i, a) ? b : a))
  for (let i = 0; i < at.count; i++) {
    const side = at.getX(i) > 0 ? 1 : 0
    if (at.getY(i) > 0.03 && at.getY(i) < 0.06 && at.getZ(i) < -0.04) foot[side] = joints.getComponent(i, strongest(i))
    if (at.getY(i) > 0.6 && at.getY(i) < 0.66) thigh[side] = joints.getComponent(i, strongest(i))
    if (at.getY(i) > 0.2 && at.getY(i) < 0.3) calf[side] = joints.getComponent(i, strongest(i))
  }
  for (let i = 0; i < at.count; i++) {
    const h = at.getY(i), side = at.getX(i) > 0 ? 1 : 0
    // Spread the centre seam's thigh weights across the shorts instead of
    // switching to a single thigh one edge away from the centre line.
    const x = at.getX(i)
    if (h > 0.69 && h < 0.86 && Math.abs(x) < 0.08 &&
        (joints.getY(i) === thigh[0] || joints.getY(i) === thigh[1])) {
      const share = T.MathUtils.smoothstep(h, 0.69, 0.753) * (1 - T.MathUtils.smoothstep(h, 0.8, 0.86))
      const left = T.MathUtils.clamp(0.5 + x / 0.16, 0, 1)
      const total = 1 - weights.getX(i)
      const priorLeft = joints.getY(i) === thigh[1] ? weights.getY(i) : weights.getZ(i)
      const w = T.MathUtils.lerp(priorLeft, total * left, 0.7 * share)
      joints.setXYZ(i, joints.getX(i), thigh[1], thigh[0])
      // The very middle hangs from the hips as much as from the legs. With one thigh folded and the other down it
      // would otherwise stand up in front of him like a board. The number beside it keeps to its leg.
      const hips = weights.getX(i) + total * 0.5 * share * Math.max(0, 1 - Math.abs(x) / 0.045)
      const legs = (1 - hips) / Math.max(1e-4, total)
      weights.setXYZ(i, hips, w * legs, (total - w) * legs)
    }
    if (h < 0.08 || h > 0.17) continue
    // The tongue stood four centimetres proud of the laces. Cut it down and lay it against the sock.
    if ((1 - uv.getY(i)) * 1024 > 860 && h > 0.112) {
      at.setY(i, 0.112 + (h - 0.112) * 0.5)
      at.setZ(i, at.getZ(i) - 0.012 * T.MathUtils.smoothstep(h, 0.112, 0.15))
    }
    const t = T.MathUtils.smoothstep(at.getY(i), 0.085, 0.16)
    joints.setXYZW(i, calf[side], foot[side], 0, 0)
    weights.setXYZW(i, t, 1 - t, 0, 0)
  }
  return g
}
const bodyAssets = Promise.all([
  geometry('m301_body').then(joinAnkles),
  texture('fabric'),
  texture('body_normal'),
  texture('head_normal'),
  motion,
])
const luminance = (c: T.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
function blob(size: number) {
  // A plain holder: the motion code moves and fades it, playerBatch draws it.
  const o = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial())
  o.scale.set(size, size, 1)
  o.rotation.x = -Math.PI / 2
  return o
}
const up = new V(0, 1, 0)
function actorBones(rig: Rig[]) {
  const bones = rig.map(([name, , x, y, z, ...q]) => {
    const b = new T.Bone()
    b.name = name
    b.position.set(x, y, z)
    b.quaternion.fromArray(q).normalize()
    return b
  })
  rig.forEach(([, parent], i) => {
    if (parent >= 0) bones[parent].add(bones[i])
  })
  return bones
}
const world = (b: T.Object3D) => b.getWorldPosition(new V())
const rot = (b: T.Object3D) => b.getWorldQuaternion(new Q())
function setWorld(b: T.Bone, q: Q, w = 1) {
  const local = rot(b.parent!).invert().multiply(q)
  b.quaternion.slerp(local, w)
}
function turn(b: T.Bone, axis: V, amount: number) {
  setWorld(b, new Q().setFromAxisAngle(axis, amount).multiply(rot(b)))
}
function aim(b: T.Bone, child: T.Bone, target: V, w = 1) {
  const dir = world(child).sub(world(b)).normalize()
  const q = new Q().setFromUnitVectors(dir, target.normalize())
  setWorld(b, q.multiply(rot(b)), w)
}
// Position the ankle by solving a two-link chain in world space, keeping
// the bend plane forward of the pelvis even as the player turns.
function solve(hip: T.Bone, knee: T.Bone, foot: T.Bone, dest: V, pole: V) {
  const start = world(hip),
    link = dest.clone().sub(start),
    a = world(knee).distanceTo(start),
    b = world(foot).distanceTo(world(knee))
  const len = Math.min(link.length(), a + b - 0.0001),
    axis = link.normalize()
  const x = (a * a + len * len - b * b) / (2 * len)
  pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  const bend = axis
    .clone()
    .multiplyScalar(x)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - x * x)))
  aim(hip, knee, bend)
  aim(knee, foot, dest.clone().sub(world(knee)))
}
function cadence(p: Player) {
  const cycles = [p.id * 0.381966]
  const stride = (1.8 / p.height) ** 0.55 * (1 + 0.036 * Math.sin(p.id * 4.3))
  for (let i = 1; i <= 1800; i++) {
    const speed = velocity(p, i / 100 - 15).length()
    cycles.push(cycles[i - 1] + Math.min(2.21, (0.57 + 0.53 * Math.sqrt(speed)) * stride) / 100)
  }
  return (t: number) => {
    const f = (t + 15) * 100,
      i = Math.floor(f)
    return T.MathUtils.lerp(cycles[i], cycles[i + 1], f - i)
  }
}
// Every actor uses the same boot mesh and unscaled bind pose.
const soles: { points: V[]; level: number; support: V[] }[] = []
function sole(index: number, foot: T.Bone, bodyGeo: T.BufferGeometry) {
  if (soles[index]) return soles[index]
  const base = world(foot)
  const points: V[] = []
  const a = bodyGeo.getAttribute('position')
  for (let j = 0; j < a.count; j++) {
    if (a.getY(j) < 0.157 && Math.sign(a.getX(j)) === (index === 0 ? 1 : -1))
      points.push(new V().fromBufferAttribute(a, j).sub(base))
  }
  // Store the small set of extremal vertices that can meet the ground at
  // different pitch/roll angles. This works through a tumble as well as a run.
  const level = Math.min(...points.map((v) => v.y))
  const hull = new Set<V>()
  for (let pitch = -1.5; pitch <= 1.5; pitch += 0.09) {
    for (let roll = -1; roll <= 1; roll += 0.2) {
      const axis = new V(roll, Math.cos(pitch), -Math.sin(pitch))
      hull.add(points.reduce((a, b) => (a.dot(axis) < b.dot(axis) ? a : b)))
    }
  }
  const toLocal = rot(foot).invert()
  const support = Array.from(hull, (p) => p.clone().applyQuaternion(toLocal))
  return (soles[index] = { points, level, support })
}

/** Strong in the middle, light on the wings. */
const BUILD: Partial<Record<PlayerIdentity['position'], number>> = { GK: 0.3, CB: 0.35, DF: 0.2, DM: 0.15, LB: -0.1, RB: -0.1, LW: -0.35, RW: -0.35 }

let officialKit = officialKits[3]
/** What men with the number 0 wear from their next setClub on. */
export function dressOfficials(kit: OfficialKit) {
  officialKit = kit
}
export async function athlete(p: Player, head = 'm301', tone = 0xffffff) {
  // Request each distinct face while the shared rig and kit download. All
  // players with the same head reuse the cached geometry and texture promises.
  const [[bodyGeo, cloth, normal, faceNormal, { rig, clips }], face, faceMap, plainHead] =
    await Promise.all([
      bodyAssets,
      geometry(head + '_head'),
      texture(head + '_head'),
      geometry('m301_head'),
    ])
  const root = new T.Group(),
    bones = actorBones(rig),
    lookup = Object.fromEntries(bones.map((b) => [b.name, b]))
  root.add(bones[0])
  root.updateMatrixWorld(true)
  root.name = 'player-' + p.id
  const rest = bones.map((b) => b.quaternion.clone())
  const headRestQ = rot(lookup._Head)
  // In bind space the face looks down +Z. Sweep a regulation ball
  // towards the brow. Every mesh has its own forehead, hairline and
  // scale, so a fixed offset from the neck leaves some headers floating.
  const browCentre = lookup._Head.getWorldPosition(new V())
  function browDepth(shape: T.BufferGeometry) {
    const vertices = shape.attributes.position
    const radius = (R + .001) * 1.821 / p.height
    let depth = .172
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i) - browCentre.x
      const y = vertices.getY(i) - browCentre.y - .2
      const square = radius * radius - x * x - y * y
      if (square > 0) depth = Math.max(depth, vertices.getZ(i) - browCentre.z + Math.sqrt(square))
    }
    return Math.min(.263, depth)
  }
  const stockBrow = browDepth(face)
  let brow = stockBrow
  const feet = ['_L_', '_R_'].map((s, i) => {
    const foot = lookup[s + 'Foot']
    return {
      s,
      foot,
      q: rot(foot),
      print: { clearance: 1, heading: 0 },
      ...sole(i, foot, bodyGeo),
      // A boot is 30 centimetres long. Anything much wider looks like a puddle around it.
      occlusion: blob(0.44),
      thigh: lookup[s + 'Thigh'],
      calf: lookup[s + 'Calf'],
      toe: lookup[s + 'Toe0'],
    }
  })
  const cal = HEAD_CALIBRATION[head as HeadId]
  await Promise.all([
    useBody(bodyGeo, cloth, normal, plainHead),
    useHead(
      head,
      face,
      faceMap,
      faceNormal,
      cal.normalScale,
      cal.hairGate,
      bones.indexOf(lookup._MUpperLip),
    ),
  ])
  const sk = new T.Skeleton(bones)
  const inverse = new Float32Array(BONES * 12)
  sk.boneInverses.forEach(({ elements: e }, i) => {
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 4; c++) inverse[i * 12 + r * 4 + c] = e[c * 4 + r]
  })
  const keeperKit = Math.abs(p.id) === 1,
    official = p.id === 0
  const params = new Float32Array(PARAM_TEXELS * 4)
  const { cell, setName } = printCell(Math.abs(p.id))
  setName('')
  const hue = (hex: number) => {
    const c = new T.Color(hex)
    return pack(c.r, c.g, c.b)
  }
  params[10] = cell
  function setClub(index: number) {
    const club = teams[index]
    if (!club) return
    const jersey = new T.Color(official ? officialKit.shirt : keeperKit ? club.keeperPrimary : club.primary)
    const trim = new T.Color(official ? officialKit.shorts : keeperKit ? club.keeperSecondary : club.secondary)
    const ink = new T.Color(
      official ? officialKit.ink : keeperKit ? (luminance(jersey) > 0.22 ? '#141929' : '#ffffff') : club.ink,
    )
    params[0] = pack(jersey.r, jersey.g, jersey.b)
    params[1] = pack(trim.r, trim.g, trim.b)
    params[2] = pack(ink.r, ink.g, ink.b)
    params[9] = official ? -2 : keeperKit ? -1 : index
  }
  // Until an identity arrives (the film's cast has none) derive a plain look from the number.
  {
    const c = new T.Color(1, 0.98, 0.96).multiplyScalar(0.91 + 0.14 * Math.cos(p.id * 2.7))
    const body = new T.Color(tone).multiply(c)
    params[3] = pack(body.r, body.g, body.b)
    params[4] = hue([0xe5f252, 0xee401b, 0x1a1d29, 0xf8f5e3, 0xe05123][Math.abs(p.id) % 5])
    params[5] = hue(0x18202c)
    params[8] = pack(0.2, 0.08, 0.045)
    params[11] = keeperKit ? 8 : 0
    params[12] = 0.65
    params[14] = hue(0x141929)
    params[16] = pack(c.r, c.g, c.b)
    params[17] = pack(1, 1, 1)
    params[18] = hue([0xc4dfe1, 0xb99265, 0x928272, 0xacc6a4][Math.abs(p.id * 7) % 4])
    params[20] = 0.035
    params[21] = 0.25
    params[22] = Math.max(0, Math.sin(p.id * 4.2)) * 0.68
    params[23] = Math.max(0, Math.cos(p.id * 1.47)) * 0.045
    params[28] = 0.082 * Math.sin(p.id * 7.1 + 1)
    params[29] = 0.058 * Math.cos(p.id * 4.3)
    params[30] = 0.013 * (0.5 + 0.5 * Math.sin(p.id * 3.6))
    params[31] = Math.sin(p.id * 5.8)
    params[32] = 0.007 * Math.cos(p.id * 2.5)
    params[33] = build(Math.sin(p.id * 2.3 + 0.7), keeperKit ? 0.3 : 0)
  }
  /** From -1, a lean winger, to 1, a strong centre-back. */
  function build(chance: number, bias: number) {
    return T.MathUtils.clamp(0.8 * chance + (p.height - 1.82) * 3 + bias, -1, 1)
  }
  setClub(p.id < 0 ? 1 : 0)
  let currentHead = head
  let faceShape = face
  let request = 0
  const stockShape = params.slice(28, 33)
  const stockLight = params[23]
  function setLook({ look, position: place, fullName, featured }: PlayerIdentity, clubSecondary?: string) {
    const version = ++request
    currentHead = head
    faceShape = face
    brow = stockBrow
    params.set(stockShape, 28)
    params[23] = stockLight
    // Every club has its own men, so the same shirt number is not the same figure everywhere.
    let hash = 0
    for (let i = 0; i < fullName.length; i++) hash = (hash * 31 + fullName.charCodeAt(i)) % 9973
    params[33] = build(Math.sin(hash), BUILD[place] ?? 0)
    const t = new T.Color(tone),
      m = look.bodySkinMul
    params[3] = pack(t.r * m[0], t.g * m[1], t.b * m[2])
    params[4] = hue(look.bootHex)
    params[5] = hue(look.bootAccentHex)
    params[6] = hue(look.armbandPrimary)
    params[7] = hue(look.armbandAccent)
    params[8] = pack(...look.sssTint)
    params[11] = (look.captain ? 1 : 0) + 2 * look.wristTape + (keeperKit ? 8 : 0)
    params[12] = look.skinSheen
    if (clubSecondary) {
      const c = new T.Color(clubSecondary)
      params[14] = pack(c.r, c.g, c.b)
    }
    params[16] = pack(...look.skinShift)
    params[17] = pack(...look.hairTint)
    params[18] = hue(look.irisHex)
    params[20] = look.flush
    params[21] = look.hairSheen
    params[22] = look.beard
    if (!featured) return
    const id = featured.mesh
    // Keep an intact, calibrated fallback until both parts are ready. The
    // most recent team selection owns the shirt, even on a slow device.
    return Promise.all([geometry(id + '_head'), texture(id + '_head')]).then(async ([shape, diffuse]) => {
      await useHead(id, shape, diffuse, faceNormal, .36, .116, bones.indexOf(lookup._MUpperLip))
      if (request !== version) return
      currentHead = id
      faceShape = shape
      brow = browDepth(shape)
      const [r,g,b] = featured.body
      params[3] = pack(r,g,b)
      params[8] = pack(.19,.071,.042)
      params[16] = params[17] = pack(1,1,1)
      params[18] = hue(0x694733)
      params[20] = .024
      params[21] = .27
      params[22] = params[23] = 0
      // Shape, colour, beard and hairline are already authored for this head.
      params.fill(0,28,33)
      params[33] = featured.build
    }).catch((e) => {
      console.warn('Using the base head for ' + fullName, e)
    })
  }
  /** 0 is a clean kit, 1 a full match on a dirt pitch. */
  const setDust = (amount: number) => {
    params[13] = amount
  }
  const morph = [0, 0, 0, 0]
  const jaw = lookup._MJaw
  const jawRest = rest[bones.indexOf(jaw)]
  const lids = [lookup._LEyeBlinkTop, lookup._REyeBlinkTop].map((bone) => ({
    bone,
    neutral: rest[bones.indexOf(bone)],
  }))
  function emote(t: number, live?: LivePose, cheer = 0, exertion = 0) {
    const weights = morph
    if (live?.light && !live.reaction && !live.anthem && live.celebrate === undefined) {
      weights.fill(0)
      jaw.quaternion.copy(jawRest)
      for (const { bone, neutral } of lids) bone.quaternion.copy(neutral)
      return
    }
    expression(weights, p.id, t, live, cheer, exertion)
    // Replace the clip's jaw and lid rotations so two expressions never stack.
    const open = weights[0]
    const roarBoost = open > 0.55 ? (open - 0.55) * 0.085 : 0
    jaw.quaternion.copy(jawRest)
    jaw.rotateZ(0.145 * open + roarBoost)
    for (const { bone, neutral } of lids) bone.quaternion.copy(neutral)
  }
  if (Math.abs(p.id) === 1) {
    for (const s of ['_L_', '_R_']) lookup[s + 'Hand'].scale.set(1.14, 1.45, 1.28)
  }
  let filmCadence: ReturnType<typeof cadence> | undefined
  const scale = p.height / 1.821,
    shade = blob(1.45),
    phaseAt = (t: number) => (filmCadence ??= cadence(p))(t),
    contacts = hits
      // The film's terminal ball marker also uses zero, the live official's ID.
      .filter((h) => p.id !== 0 && h.id === p.id && h.t !== 0)
      .map((h) => {
        const forward = flights[hits.indexOf(h)].initial.clone().setY(0).normalize()
        const axis = new V(forward.z, 0, -forward.x)
        const pass = passes.some((e) => Math.abs(h.t - e.t) < 0.05)
        const offset = contact(
          feet[h.side === 1 ? 1 : 0].points,
          scale,
          -h.side,
          0.38,
          -0.09,
          0.149,
          -0.04,
        )
        return { ...h, forward, axis, pass, offset, yaw: Math.atan2(forward.x, forward.z) }
      })
  root.scale.setScalar(scale)
  const impactX = contact(feet[0].points, scale, 1, 0.4, -0.09, 0.143, -0.045, finishCrush)
  const temp = new Q(),
    dest = new Q()
  function clip(name: string, f: number, w = 1) {
    if (w <= 0) return
    const { frames, ids } = clips[name],
      u = clamp(f) * (frames.length - 1),
      j = Math.floor(u),
      frac = u - j
    const a = frames[j],
      b = frames[Math.min(j + 1, frames.length - 1)]
    const full = w >= 1
    for (let n = 0; n < ids.length; n++) {
      const q = temp
        .fromArray(a, 1 + n * 4)
        .slerp(dest.fromArray(b, 1 + n * 4), frac)
        .normalize()
      if (full) bones[ids[n]].quaternion.copy(q)
      else bones[ids[n]].quaternion.slerp(q, w)
    }
    const py = T.MathUtils.lerp(a[0], b[0], frac)
    bones[0].position.y = full ? py : T.MathUtils.lerp(bones[0].position.y, py, w)
  }
  const group = new T.Group()
  // The skeleton stays out of the scene graph: playerBatch turns the pose into skin matrices
  // itself, so Three never walks 81 bones per player. World-space queries still climb to group.
  root.parent = group
  scene.add(group)
  let probe: T.SkinnedMesh | undefined
  const find = group.getObjectByProperty
  group.getObjectByProperty = function (this: T.Object3D, name: string, value: unknown) {
    if (name === 'name' && value === 'kit-' + p.id && !probe) {
      // Tools measure skinned vertices on the CPU; build that mesh only when asked.
      probe = new T.SkinnedMesh(bodyGeo)
      probe.name = 'kit-' + p.id
      probe.bind(sk, new T.Matrix4())
      root.add(probe)
      group.updateMatrixWorld(true)
    }
    return find.call(this, name, value) ?? root.getObjectByProperty(name, value)
  } as typeof group.getObjectByProperty
  const update = group.updateMatrixWorld
  group.updateMatrixWorld = function (force?: boolean) {
    update.call(group, force)
    if (force) root.updateMatrixWorld(true)
  }
  addActor({
    group,
    root,
    bones,
    parents: Int16Array.from(rig, ([, parent]) => parent),
    inverse,
    get head() { return currentHead },
    params,
    morph,
    blobs: [shade, ...feet.map((f) => f.occlusion)].map((mesh) => ({ mesh })),
  })
  const liveState = createLiveState()
  // A review camera can see runners outside the original field of view.
  // Their reconstructed motion must never advance the live gait integrator.
  let replayState: typeof liveState | undefined
  const pelvisRestX = bones[0].position.x
  const liveRig = {
    player: p,
    palms: gripSurface(bodyGeo, sk),
    get brow() { return brow },
    receiving: receivingSurface(bodyGeo, sk),
    root,
    bones,
    lookup,
    rest,
    feet,
    headRestQ,
    shade,
    scale,
    impactX,
    clip,
    phaseAt,
  }
  const animate = (t: number, live?: LivePose, state = liveState) => {
    // The keeper's weight shift is an offset from bind pose on every frame.
    bones[0].position.x = pelvisRestX
    if (live) {
      const freekickApproach =
        p.id === 10 &&
        t > -0.65 &&
        t < -0.45 &&
        live.pace === undefined &&
        live.cycle === undefined &&
        live.kicking === undefined &&
        live.celebrate === undefined &&
        live.goalkeeping === undefined &&
        !live.wall &&
        !live.watch &&
        !live.lead
      const approachFinish = freekickApproach
        ? finishPose(t, impactX, -feet[1].level * scale)
        : undefined
      animateLive(liveRig, state, t, live, approachFinish)
      emote(t, live, 0, state.exertion)
      return
    }
    const v = velocity(p, t),
      speed = v.length(),
      loc = position(p, t),
      target = ball(t).p.sub(loc)
    const keeper = p.id === -1 ? keeperPose(p, t) : undefined
    const stop = p.id < -1 ? smooth((t - reaction(p.id)) / 0.62) : 0
    const facing = stop ? velocity(p, Math.min(t, reaction(p.id) + 0.25)) : v
    const finish =
      p.id === 10 && t > -0.65 && t < 0.53
        ? finishPose(t, impactX, -feet[1].level * scale)
        : undefined
    const w = finish?.weight ?? 0
    const kick = contacts.find((h) => Math.abs(h.t - t) < 0.34),
      dt = kick ? t - kick.t : 1
    const weight = 1 - smooth((Math.abs(dt) - 0.04) / (kick?.pass ? 0.26 : 0.14))
    let heading = finish
      ? T.MathUtils.lerp(Math.atan2(v.x, v.z), Math.PI / 2, w)
      : keeper
        ? -Math.PI / 2 +
          Math.atan2(target.z, Math.max(5, -target.x)) * 0.65 * (1 - smooth((t + 0.38) / 0.55))
        : Math.atan2(facing.x, facing.z)
    if (kick?.pass) heading = T.MathUtils.lerp(heading, kick.yaw, weight * 0.65)
    const dir = new V(Math.sin(heading), 0, Math.cos(heading)),
      left = new V(dir.z, 0, -dir.x)
    root.rotation.set(0, heading, 0, 'YXZ')
    root.position.copy(loc)
    if (kick?.pass) {
      const hip = kick.p
        .clone()
        .setY(0)
        .addScaledVector(kick.forward, -0.42)
        .addScaledVector(kick.axis, kick.side * 0.116)
      root.position.addScaledVector(hip.sub(position(p, kick.t)), weight * 0.78)
    }
    if (keeper) root.position.copy(keeper.center)
    if (finish) root.position.lerp(finish.root, w)
    shade.position.copy(root.position).y = 0.005
    bones.forEach((b, i) => b.quaternion.copy(rest[i]))
    const phase = phaseAt(t),
      loop = (x: number) => x - Math.floor(x)
    clip('run_slow_01', loop(phase + 0.9))
    const run = smooth((speed - 2.5) / 2.2),
      sprint = smooth((speed - 4.6) / 2.25)
    if (run) clip('run_neutral_01', loop(phase + 0.94), run)
    if (sprint)
      clip(p.id % 2 ? 'run_fast_01' : 'run_fast_02', loop(phase + (p.id % 2 ? 0.92 : 0.47)), sprint)
    if (speed < 2.3)
      clip('run_start', 0.06 + 0.042 * Math.sin(t * 3 + p.id), 1 - smooth((speed - 0.6) / 1.7))
    if (speed < 1.2)
      clip('idle_breathe_01', 0.35 + 0.28 * Math.sin(t * 0.49 + p.id), 1 - smooth(speed / 1.2))
    const dv = velocity(p, t + 0.08)
      .sub(velocity(p, t - 0.08))
      .multiplyScalar(6.25)
    const change = T.MathUtils.clamp(dv.dot(dir) / 5, -1, 1)
    if (speed < 3.4 && Math.abs(change) > 0.1) {
      const w = (1 - smooth((speed - 1.4) / 2)) * Math.abs(change) * 0.44
      clip(change > 0 ? 'walk_to_run' : 'run_to_walk', change > 0 ? 0.52 : 0.48, w)
      if (change < 0) clip('run_stop', 0.76, w)
    }
    const hero = p.id === 10
    const cheer = p.id > 1 ? smooth((t - reaction(p.id) - 0.12) / 0.36) : 0
    if (cheer && !hero) clip('cheer_02', 0.115 + 0.063 * (t - reaction(p.id)), cheer * 0.16)
    const actionTime = t
    const pump =
      smooth((actionTime - 0.76) / 0.46) * (1 - smooth((actionTime - 1.26) / 0.32)) +
      0.55 * smooth((actionTime - 1.57) / 0.25)
    const pelvis = bones[0]
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y + 0.014,
      0.827 + 0.032 * smooth(dt / 0.18),
      weight,
    )
    pelvis.position.y += 0.005 * Math.sin(t * 5 + p.id)
    if (kick?.pass) bones.forEach((b, i) => b.quaternion.slerp(rest[i], weight * 0.86))
    if (finish) {
      bones.forEach((b, i) => b.quaternion.slerp(rest[i], w))
      pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, finish.h / scale, w)
    }
    if (keeper) {
      bones.forEach((b, i) => b.quaternion.copy(rest[i]))
      pelvis.position.y = keeper.height / scale
    }
    root.updateMatrixWorld(true)
    turn(pelvis, up, weight * (kick?.side || 0) * (-0.35 + 0.73 * smooth((dt + 0.121) / 0.186)))
    if (!keeper)
      turn(
        lookup._Spine1,
        dir,
        -(kick?.side ?? 0) * 0.16 * weight -
          T.MathUtils.clamp(dv.dot(left) * 0.028, -0.18, 0.18) * (1 - weight),
      )
    if (!keeper)
      turn(
        lookup._Spine1,
        left,
        0.39 * weight +
          (0.135 * change + 0.07 * sprint) * (1 - weight) * (1 - w) +
          0.012 * Math.cos(t * 3),
      )
    if (keeper) {
      turn(pelvis, dir, keeper.roll)
      turn(lookup._Spine, left, keeper.lean)
      turn(lookup._Head, left, -keeper.lean * 0.92)
      turn(lookup._Neck, dir, -keeper.roll * 0.21)
    }
    const bodyAngle = Math.atan2(target.dot(left), target.dot(dir))
    turn(
      lookup._Head,
      up,
      T.MathUtils.clamp(bodyAngle, -0.86, 0.86) *
        (keeper ? 0.32 : 0.8) *
        (1 - weight) *
        (1 - w) *
        (1 - cheer) *
        (1 - stop) +
        (hero ? 0.13 * Math.sin(actionTime * 6) : 0.49 * Math.sin(p.id * 2)) * cheer,
    )
    turn(lookup._Head, left, 0.18 * weight + 0.065 + 0.61 * stop - (hero ? 0.21 : 0.08) * cheer)
    turn(lookup._Spine, left, 0.18 * stop)
    if (finish) {
      turn(pelvis, up, w * finish.hips)
      turn(lookup._Spine, up, w * (finish.chest - finish.hips) * 0.58)
      turn(lookup._Spine1, up, w * (finish.chest - finish.hips) * 0.42)
      turn(lookup._Spine, dir, w * finish.bank)
      turn(lookup._Spine, left, w * finish.bend * 0.56)
      turn(lookup._Spine1, left, w * finish.bend * 0.44)
      turn(lookup._Head, up, w * (-finish.chest + 0.27 * (1 - finish.release)))
      turn(lookup._Head, left, w * (0.24 + 0.21 * finish.spread - 0.52 * finish.release))
    }
    emote(t, undefined, cheer)
    for (const side of ['L', 'R']) {
      lookup['_' + side + 'Eye'].rotateY(0.06 * Math.sin(4 * t + p.id))
    }
    for (const [j, { s, foot, thigh, calf, toe, q, level, occlusion }] of feet.entries()) {
      const side = j ? -1 : 1,
        cycle = phase + 0.5 * j,
        age = cycle - Math.round(cycle)
      const rate = (phaseAt(t + 0.005) - phaseAt(t - 0.005)) * 100
      const planted = Math.max(
        stop,
        1 -
          smooth(
            (Math.abs(age) - Math.min(0.24, (0.28 * scale * rate) / Math.max(speed, 1))) / 0.13,
          ),
      )
      const current = world(foot),
        normal = rot(foot)
      const stand = position(p, t - age / rate).addScaledVector(left, side * (keeper ? 0.23 : 0.11))
      stand.y = -scale * level
      const dest = current.clone().lerp(stand, planted)
      const flat = new Q().setFromAxisAngle(up, heading).multiply(q)
      const footQ = normal.slerp(flat, planted)
      if (kick) {
        const { forward, axis, yaw, offset, pass } = kick
        const goal = kick.p.clone()
        let angle = yaw,
          pitch = 0
        if (kick.side === -side) {
          const load = smooth((-dt - 0.016) / 0.12),
            release = smooth((dt - 0.012) / 0.128)
          const swing = pass ? 1 : 0.53
          const travel = (pass ? 0.77 : 0.49) * Math.tanh(dt / (pass ? 0.064 : 0.055))
          goal
            .addScaledVector(forward, offset + travel)
            .addScaledVector(axis, side * (-0.04 + 0.13 * load - 0.16 * release) * swing)
          goal.y = 0.149 + (0.37 * load + 0.24 * release) * swing
          if (!pass) goal.addScaledVector(axis, -0.04 * side * (1 - swing))
          // Recover into the incoming stride, especially on the square cut-back.
          const heel = root.position
            .clone()
            .addScaledVector(dir, -0.52)
            .addScaledVector(left, 0.16 * side)
            .setY(goal.y)
          goal.lerp(heel, load)
          angle += side * (0.38 - 0.32 * release)
          pitch = -0.09 + 1.19 * load - 0.14 * release
        } else {
          goal.addScaledVector(forward, -0.261).addScaledVector(axis, (pass ? 0.25 : 0.19) * side)
          goal.y = -level * scale
          angle = heading + 0.07 * side
        }
        const drive = new Q().setFromEuler(new T.Euler(pitch, angle, 0, 'YXZ')).multiply(q)
        footQ.slerp(drive, weight)
        dest.lerp(goal, weight)
      }
      if (keeper) {
        const { goal, angle } = keeper.ankle(side, -scale * level)
        dest.copy(goal)
        footQ.copy(flat).premultiply(new Q().setFromAxisAngle(dir, angle))
      }
      if (finish) {
        const f = finish.feet[j]
        dest.lerp(f.goal, w)
        footQ.slerp(
          new Q().setFromEuler(new T.Euler(f.pitch, heading + f.yaw, 0, 'YXZ')).multiply(q),
          w,
        )
      }
      dest.y = Math.max(dest.y, 0.091 * scale)
      solve(thigh, calf, foot, dest, dir.clone().addScaledVector(left, 0.1 * side))
      setWorld(foot, footQ)
      toe.quaternion.slerp(rest[bones.indexOf(toe)], keeper ? 1 : Math.max(weight, planted, w))
      const anchor = world(foot)
      occlusion.position.copy(anchor).addScaledVector(dir, 0.065).y = 0.008
      occlusion.rotation.z = heading
      occlusion.material.opacity = 1 - smooth((anchor.y - 0.115) / 0.26)
      occlusion.visible = occlusion.material.opacity > 0.01
      const upper = lookup[s + 'UpperArm'],
        fore = lookup[s + 'Forearm'],
        hand = lookup[s + 'Hand']
      const fist = hero && side === -1 ? cheer : 0
      if (kick?.pass) {
        const push = side * kick.side * (0.76 - 1.31 * smooth((dt + 0.027) / 0.19))
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * 0.75)
            .addScaledVector(up, -0.59)
            .addScaledVector(dir, push - 0.16),
          weight,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * 0.44)
            .addScaledVector(up, -0.32 + push * 0.35)
            .addScaledVector(dir, 0.77 + push),
          weight,
        )
      }
      if (fist) {
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(-0.48)
            .addScaledVector(up, -0.97 + 1.44 * pump)
            .addScaledVector(dir, 0.22 + 0.41 * pump),
          fist,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(0.22)
            .addScaledVector(up, 0.81)
            .addScaledVector(dir, 0.61 - 0.86 * pump),
          fist,
        )
        aim(hand, lookup[s + 'Finger2'], world(hand).sub(world(fore)), fist)
      } else if (cheer && !hero && side === (p.id % 2 ? -1 : 1)) {
        const lift = 0.21 + 0.37 * Math.sin(actionTime * 6.4 + p.id)
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(0.66 * side)
            .addScaledVector(up, lift)
            .addScaledVector(dir, 0.43),
          cheer,
        )
        aim(
          fore,
          hand,
          up
            .clone()
            .addScaledVector(left, -side * 0.11)
            .addScaledVector(dir, 0.22),
          cheer,
        )
      }
      if (stop) {
        const hip = world(thigh)
          .addScaledVector(left, side * 0.093)
          .addScaledVector(up, 0.094)
          .addScaledVector(dir, 0.067)
        const old = [upper.quaternion.clone(), fore.quaternion.clone()]
        solve(upper, fore, hand, hip, left.clone().multiplyScalar(side).addScaledVector(dir, -0.66))
        upper.quaternion.slerp(old[0], 1 - stop)
        fore.quaternion.slerp(old[1], 1 - stop)
        aim(hand, lookup[s + 'Finger2'], up.clone().negate().addScaledVector(dir, 0.34), stop)
      }
      if (finish) {
        const { drive, lift, curl } = finish,
          swing = -side * drive
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * (0.22 + lift * 0.97))
            .addScaledVector(up, -1 + lift + 0.19 * side * lift)
            .addScaledVector(dir, swing - 0.21),
          w,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * (0.04 + lift * 0.88))
            .addScaledVector(up, curl * 0.82 + 0.29 * swing - 0.24 - lift * 0.57)
            .addScaledVector(dir, 0.87 + swing * 0.94),
          w,
        )
      }
      if (keeper) {
        const { shoulder, elbow } = keeper.arms(side)
        aim(upper, fore, shoulder)
        aim(fore, hand, elbow)
        aim(hand, lookup[s + 'Finger2'], elbow)
      }
      for (let k = 1; k <= 4; k++) {
        const finger = s + 'Finger' + k
        lookup[finger].rotateZ(0.04 + 0.78 * fist)
        lookup[finger + '1'].rotateZ(0.1 + 0.93 * fist)
        lookup[finger + '2'].rotateZ(0.08 + 0.54 * fist)
      }
      lookup[s + 'Finger0'].rotateZ(0.46 * fist)
    }
  }
  const deflector = new ShotSurface(root, sk, bodyGeo, () => faceShape)
  const step = (t: number, live?: LivePose, replay = false) => {
    const state = replay ? (replayState ??= createLiveState()) : liveState
    if (replay || !live) deflector.invalidate()
    const stop = live && !replay ? deflector.atImpact(live.clock) : undefined
    if (stop && live) {
      const dx = stop.x - root.position.x, dz = stop.z - root.position.z
      root.position.copy(stop)
      for (const foot of feet) {
        foot.occlusion.position.x += dx
        foot.occlusion.position.z += dz
      }
      shade.position.x += dx
      shade.position.z += dz
      state.clock = live.clock
      state.pos.copy(stop)
      if (live.watch) state.seen.copy(live.watch)
    } else animate(t, live, state)
    if (live) {
      // How hard the air pulls at the kit, and where its folds have got to.
      const inAir = live.at.y > 0.15 || Math.abs(live.goalkeeping?.dive ?? 0) > 0.1
      const pull = Math.min(1, Math.max(state.speed / 8, inAir ? 0.6 : 0))
      params[34] += (pull - params[34]) * 0.2
      params[35] = (Math.max(0, live.clock || 0) * 11 + Math.abs(p.id) * 1.7) % (Math.PI * 2)
    }
    // A tool holding the inspection mesh reads it straight after posing.
    if (probe) group.updateMatrixWorld(true)
  }
  const pose = { root, bones, shade, feet, morph, params }
  return Object.assign(step, { group, pose, deflector, setClub, setName, setLook, setDust, headId: () => currentHead })
}

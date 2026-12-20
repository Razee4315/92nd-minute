import * as T from 'three'
import { Vector3 as V, Quaternion as Q } from 'three'
import { clamp, smooth, velocity, slideDuration, throwCenter, type Player } from './play'
import { type finishPose } from './finish'
import {
  applyDribbleTouch,
  computeFootRoll,
  createHeaderKinematics,
  createKickKinematics,
  dampAlpha,
  defaultStrideRate,
  dominantFoot,
  evaluateHeader,
  evaluateKick,
  evaluateStandingTackle,
  loop01,
  runningBounceOffset,
  shareForearmTwist,
  softClampReach,
  wrapAngle,
  type FootRollOut,
} from './motionHelpers'

const up = new V(0, 1, 0)
const pFallbackX = new V(1, 0, 0)

// Layer 3: dedicated scratch registers for low-level kinematics primitives (never aliased by callers).
const pParentQ = new Q()
const pDeltaQ = new Q()
const pLocalAxis = new V()
const pLocalDir = new V()
const pPalmX = new V()
const pPalmY = new V()
const pPalmZ = new V()
const pPalmQ = new Q()
const pForeQ = new Q()
const pForeY = new V()
const pForeZ = new V()
const pStart = new V()
const pAxis = new V()
const pPole = new V()
const pBend = new V()
const pLower = new V()
const pVert = new V()
const pTang = new V()
const pHingeM = new T.Matrix4()
const pHingeZ = new V()
const pHingeY = new V()
const pHingeQ = new Q()
const pPrevUpper = new Q()
const pPrevFore = new Q()
const pIkParentQ = new Q()
const pIkHipQ = new Q()
const pIkCalfQ = new Q()
const pPelvisW = new V()
const pPelvisQ = new Q()
const pThighW = new V()
const pCalfW = new V()
const pFootQ = new Q()
const pToeW = new V()
const defaultGk: GoalkeepingPose = { dive: 0, height: 1 }

// Layer 1: per-frame kinematic axes & world anchors.
const vDir = new V()
const vLeft = new V()
const vMoveDir = new V()
const vBodyDown = new V()
const vBodyLeft = new V()
const vDiveAxis = new V()
const vHipW = new V()
const vChestW = new V()
const vHeadW = new V()
const vInstVel = new V()
const vInstAccel = new V()
const vToWatch = new V()
const vUseVel = new V()
const qHeadTarget = new Q()
const qHeadDelta = new Q()
const eHeadTarget = new T.Euler(0, 0, 0, 'YXZ')

// Layer 2: per-side leg/arm solver scratch registers.
const vCurr = new V()
const vIdeal = new V()
const vSwing = new V()
const vDest = new V()
const vPole = new V()
const vGoal = new V()
const vGoal2 = new V()
const vAux1 = new V()
const vAux2 = new V()
const vAux3 = new V()
const vAux4 = new V()
const vShoulder = new V()
const vFingers = new V()
const vInward = new V()
const vAnchor = new V()
const qNorm = new Q()
const qFlat = new Q()
const qFoot = new Q()
const qAux1 = new Q()
const qAux2 = new Q()
const eAux = new T.Euler(0, 0, 0, 'YXZ')

const kickOut = createKickKinematics()
const headerOut = createHeaderKinematics()
const footRollOut: FootRollOut = { pitch: 0, roll: 0, toeFlex: 0 }

export type GoalkeepingPose = {
  dive: number
  height: number
  recovery?: number
}

export type LivePose = {
  at: V
  heading: number
  clock: number
  wall?: boolean
  idle: number
  walk?: boolean
  reaction?: 'appeal' | 'protest' | 'calm' | 'hurt' | 'warn' | 'disbelief' | 'dismiss'
  reactionTime?: number
  pace?: number
  cycle?: number
  kicking?: number
  shotLoad?: number
  approach?: number
  celebrate?: number
  celebrationStyle?: number
  lead?: boolean
  bank?: number
  watch?: V
  defeat?: number
  load?: number
  throwing?: number
  distribute?: number
  slide?: number
  fall?: number
  holding?: boolean
  ballTarget?: V
  signal?: number
  anthem?: number
  light?: boolean
  goalkeeping?: GoalkeepingPose
  jockey?: number
  shield?: number
  shieldSide?: number
  trap?: number
  trapHeight?: number
  kickStyle?: number
  strikeHeight?: number
  header?: number
  frustrated?: number
  relief?: number
}

export type LiveFoot = {
  s: string
  foot: T.Bone
  q: Q
  level: number
  support: V[]
  occlusion: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  thigh: T.Bone
  calf: T.Bone
  toe: T.Bone
}

export type LiveRig = {
  player: Player
  root: T.Group
  bones: T.Bone[]
  lookup: Record<string, T.Bone>
  rest: Q[]
  feet: LiveFoot[]
  headRestQ: Q
  shade: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  scale: number
  impactX: number
  clip: (name: string, f: number, w?: number) => void
  phaseAt: (t: number) => number
}

type FootLock = {
  locked: boolean
  pos: V
  yaw: number
  pivot: number
  releasePos: V
  releaseYaw: number
  releaseBlend: number
}

export type LiveState = {
  initialized: boolean
  clock: number
  pos: V
  vel: V
  smoothVel: V
  accel: V
  heading: number
  visualHeading: number
  yawRate: number
  cycle: number
  cycleRate: number
  gaitSpeed: number
  walkBlend: number
  standBlend: number
  kickDrive: number
  shotLoad: number
  approach: number
  bank: number
  headYaw: number
  headPitch: number
  headRoll: number
  grip: number
  gkSmoothH: number
  exertion: number
  slideCooldown: number
  jockeyBlend: number
  shieldBlend: number
  shieldSide: number
  trapBlend: number
  trapSide: number
  frustratedBlend: number
  reliefBlend: number
  feet: [FootLock, FootLock]
}

export function createLiveState(): LiveState {
  return {
    initialized: false,
    clock: 0,
    pos: new V(),
    vel: new V(),
    smoothVel: new V(),
    accel: new V(),
    heading: 0,
    visualHeading: 0,
    yawRate: 0,
    cycle: 0,
    cycleRate: 1.2,
    gaitSpeed: 0,
    walkBlend: 1,
    standBlend: 1,
    kickDrive: 0,
    shotLoad: 0,
    approach: 0,
    bank: 0,
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    grip: 0,
    gkSmoothH: 1,
    exertion: 0,
    slideCooldown: 0,
    jockeyBlend: 0,
    shieldBlend: 0,
    shieldSide: 1,
    trapBlend: 0,
    trapSide: 0,
    frustratedBlend: 0,
    reliefBlend: 0,
    feet: [
      {
        locked: false,
        pos: new V(),
        yaw: 0,
        pivot: 0,
        releasePos: new V(),
        releaseYaw: 0,
        releaseBlend: 0,
      },
      {
        locked: false,
        pos: new V(),
        yaw: 0,
        pivot: 0,
        releasePos: new V(),
        releaseYaw: 0,
        releaseBlend: 0,
      },
    ],
  }
}

type SideCache = {
  footIdx: number
  toeIdx: number
  thighLen: number
  calfLen: number
  clavicle: T.Bone
  clavicleIdx: number
  upper: T.Bone
  upperIdx: number
  fore: T.Bone
  foreIdx: number
  hand: T.Bone
  handIdx: number
  finger0: T.Bone
  finger2: T.Bone
  fingers: [T.Bone, T.Bone, T.Bone][]
}

type RigCache = {
  sides: [SideCache, SideCache]
  headRestInv: Q
  spine: T.Bone
  spine1: T.Bone
  spine2: T.Bone
  head: T.Bone
  lEye: T.Bone
  rEye: T.Bone
}

const rigCaches = new WeakMap<LiveRig, RigCache>()

function getRigCache(rig: LiveRig): RigCache {
  let cached = rigCaches.get(rig)
  if (cached) return cached
  const { bones, lookup, feet, headRestQ } = rig
  const makeSide = (j: 0 | 1): SideCache => {
    const f = feet[j]
    const s = f.s
    const clavicle = lookup[s + 'Clavicle']
    const upper = lookup[s + 'UpperArm']
    const fore = lookup[s + 'Forearm']
    const hand = lookup[s + 'Hand']
    const fingers: [T.Bone, T.Bone, T.Bone][] = []
    for (let k = 1; k <= 4; k++) {
      const base = s + 'Finger' + k
      fingers.push([lookup[base], lookup[base + '1'], lookup[base + '2']])
    }
    return {
      footIdx: bones.indexOf(f.foot),
      toeIdx: bones.indexOf(f.toe),
      thighLen: f.calf.position.length(),
      calfLen: f.foot.position.length(),
      clavicle,
      clavicleIdx: bones.indexOf(clavicle),
      upper,
      upperIdx: bones.indexOf(upper),
      fore,
      foreIdx: bones.indexOf(fore),
      hand,
      handIdx: bones.indexOf(hand),
      finger0: lookup[s + 'Finger0'],
      finger2: lookup[s + 'Finger2'],
      fingers,
    }
  }
  cached = {
    sides: [makeSide(0), makeSide(1)],
    headRestInv: headRestQ.clone().invert(),
    spine: lookup._Spine,
    spine1: lookup._Spine1,
    spine2: lookup._Spine2,
    head: lookup._Head,
    lEye: lookup._LEye,
    rEye: lookup._REye,
  }
  rigCaches.set(rig, cached)
  return cached
}

// Animate synchronously in local space. Walk just the requested chain so the renderer
// can update the full skeleton once after posing. Scale is uniform above hands.
function world(b: T.Object3D, out: V) {
  out.copy(b.position)
  for (let parent = b.parent; parent; parent = parent.parent) {
    const ps = parent.scale
    if (ps.x !== 1 || ps.y !== 1 || ps.z !== 1) out.multiply(ps)
    const pq = parent.quaternion
    if (pq.w !== 1 || pq.x !== 0 || pq.y !== 0 || pq.z !== 0) out.applyQuaternion(pq)
    const pp = parent.position
    if (pp.x !== 0 || pp.y !== 0 || pp.z !== 0) out.add(pp)
  }
  return out
}

function rot(b: T.Object3D, out: Q) {
  out.copy(b.quaternion)
  for (let parent = b.parent; parent; parent = parent.parent) {
    const pq = parent.quaternion
    if (pq.w !== 1 || pq.x !== 0 || pq.y !== 0 || pq.z !== 0) out.premultiply(pq)
  }
  return out
}

function worldAndRot(b: T.Object3D, outPos: V, outRot: Q) {
  outPos.copy(b.position)
  outRot.copy(b.quaternion)
  for (let parent = b.parent; parent; parent = parent.parent) {
    const ps = parent.scale
    if (ps.x !== 1 || ps.y !== 1 || ps.z !== 1) outPos.multiply(ps)
    const pq = parent.quaternion
    if (pq.w !== 1 || pq.x !== 0 || pq.y !== 0 || pq.z !== 0) {
      outPos.applyQuaternion(pq)
      outRot.premultiply(pq)
    }
    const pp = parent.position
    if (pp.x !== 0 || pp.y !== 0 || pp.z !== 0) outPos.add(pp)
  }
}

function worldAndParentRot(b: T.Object3D, outPos: V, outParentQ: Q): number {
  outPos.copy(b.position)
  outParentQ.identity()
  let scale = b.scale.x
  for (let parent = b.parent; parent; parent = parent.parent) {
    const ps = parent.scale
    if (ps.x !== 1 || ps.y !== 1 || ps.z !== 1) outPos.multiply(ps)
    scale *= ps.x
    const pq = parent.quaternion
    if (pq.w !== 1 || pq.x !== 0 || pq.y !== 0 || pq.z !== 0) {
      outPos.applyQuaternion(pq)
      outParentQ.premultiply(pq)
    }
    const pp = parent.position
    if (pp.x !== 0 || pp.y !== 0 || pp.z !== 0) outPos.add(pp)
  }
  return scale
}

function setWorldWithParent(b: T.Bone, parentQ: Q, q: Q, w = 1) {
  pParentQ.copy(parentQ).invert().multiply(q)
  if (w >= 1) b.quaternion.copy(pParentQ)
  else b.quaternion.slerp(pParentQ, w)
}

function setWorld(b: T.Bone, q: Q, w = 1) {
  rot(b.parent!, pParentQ).invert().multiply(q)
  if (w >= 1) b.quaternion.copy(pParentQ)
  else b.quaternion.slerp(pParentQ, w)
}

// Aim the fingers along the surface and turn the palm toward it. Share continuous
// pronation/supination twist along the forearm so wrists never snap across +/-pi.
function orientPalm(hand: T.Bone, fingers: V, normal: V, weight: number) {
  if (weight <= 1e-4 || fingers.lengthSq() < 1e-8) return
  pPalmX.copy(fingers).normalize()
  pPalmZ.crossVectors(pPalmX, normal)
  if (pPalmZ.lengthSq() < 1e-5) {
    pPalmZ.crossVectors(pPalmX, up)
    if (pPalmZ.lengthSq() < 1e-5) pPalmZ.crossVectors(pPalmX, pFallbackX)
  }
  pPalmZ.normalize()
  pPalmY.crossVectors(pPalmZ, pPalmX).normalize()
  pPalmQ.setFromRotationMatrix(pHingeM.makeBasis(pPalmX, pPalmY, pPalmZ))
  const fore = hand.parent!
  rot(fore, pForeQ)
  pForeY.set(0, 1, 0).applyQuaternion(pForeQ)
  pForeZ.set(0, 0, 1).applyQuaternion(pForeQ)
  const twist = Math.atan2(
    pPalmY.dot(pForeZ) - pPalmZ.dot(pForeY),
    pPalmY.dot(pForeY) + pPalmZ.dot(pForeZ),
  )
  const appliedTwist = shareForearmTwist(twist) * weight
  fore.rotateX(appliedTwist)
  if (Math.abs(appliedTwist) > 1e-7) {
    pForeQ.multiply(pDeltaQ.setFromAxisAngle(pFallbackX, appliedTwist))
  }
  setWorldWithParent(hand, pForeQ, pPalmQ, weight)
}

function turn(b: T.Bone, axis: V, amount: number) {
  if (Math.abs(amount) < 1e-6) return
  pLocalAxis.copy(axis).applyQuaternion(rot(b.parent!, pParentQ).invert())
  b.quaternion.premultiply(pDeltaQ.setFromAxisAngle(pLocalAxis, amount))
}

function aimWithParent(b: T.Bone, child: T.Bone, target: V, parentQ: Q, w = 1) {
  if (w <= 0 || target.lengthSq() < 1e-10) return
  pLocalDir.copy(child.position)
  const bs = b.scale
  if (bs.x !== 1 || bs.y !== 1 || bs.z !== 1) pLocalDir.multiply(bs)
  pLocalDir.normalize().applyQuaternion(b.quaternion)
  pLocalAxis.copy(target).normalize().applyQuaternion(pParentQ.copy(parentQ).invert())
  if (pLocalDir.dot(pLocalAxis) < -0.9995) {
    pVert.set(0, 0, 1).cross(pLocalDir)
    if (pVert.lengthSq() < 1e-5) pVert.set(0, 1, 0).cross(pLocalDir)
    pDeltaQ.setFromAxisAngle(pVert.normalize(), Math.PI).multiply(b.quaternion)
  } else {
    pDeltaQ.setFromUnitVectors(pLocalDir, pLocalAxis).multiply(b.quaternion)
  }
  if (w >= 1) b.quaternion.copy(pDeltaQ)
  else b.quaternion.slerp(pDeltaQ, w)
}

function aim(b: T.Bone, child: T.Bone, target: V, w = 1) {
  if (w <= 0 || target.lengthSq() < 1e-10) return
  pLocalDir.copy(child.position)
  const bs = b.scale
  if (bs.x !== 1 || bs.y !== 1 || bs.z !== 1) pLocalDir.multiply(bs)
  pLocalDir.normalize().applyQuaternion(b.quaternion)
  pLocalAxis.copy(target).normalize().applyQuaternion(rot(b.parent!, pParentQ).invert())
  if (pLocalDir.dot(pLocalAxis) < -0.9995) {
    pVert.set(0, 0, 1).cross(pLocalDir)
    if (pVert.lengthSq() < 1e-5) pVert.set(0, 1, 0).cross(pLocalDir)
    pDeltaQ.setFromAxisAngle(pVert.normalize(), Math.PI).multiply(b.quaternion)
  } else {
    pDeltaQ.setFromUnitVectors(pLocalDir, pLocalAxis).multiply(b.quaternion)
  }
  if (w >= 1) b.quaternion.copy(pDeltaQ)
  else b.quaternion.slerp(pDeltaQ, w)
}

// Keep the elbow outside the ribcage. Aim from an open shoulder so an
// overhead reach never interpolates through the back of the shoulder.
function applyGesture(
  clavicle: T.Bone,
  upper: T.Bone,
  fore: T.Bone,
  hand: T.Bone,
  finger2: T.Bone,
  dir: V,
  left: V,
  side: number,
  signal: number,
  out: number,
  height: number,
  forward: number,
  wristOut: number,
  wristHeight: number,
  wristForward: number,
  amount: number,
) {
  turn(clavicle, dir, side * Math.max(0, height + 0.18) * 0.19 * amount)
  vAux1
    .copy(left)
    .multiplyScalar(side * (signal ? 0.35 : 1))
    .addScaledVector(dir, signal ? 0.8 : 0.24)
  aim(upper, fore, vAux1, amount * smooth((height + 0.3) / 0.8))
  vAux1
    .copy(left)
    .multiplyScalar(side * out)
    .addScaledVector(up, height)
    .addScaledVector(dir, forward)
  aim(upper, fore, vAux1, amount)
  vAux2
    .copy(left)
    .multiplyScalar(side * wristOut)
    .addScaledVector(up, wristHeight)
    .addScaledVector(dir, wristForward)
  aim(fore, hand, vAux2, amount)
  aim(hand, finger2, vAux2, amount * 0.88)
}

function solveIKWithParent(
  hip: T.Bone,
  knee: T.Bone,
  foot: T.Bone,
  hipWorld: V,
  parentQ: Q,
  scale: number,
  aLocal: number,
  bLocal: number,
  dest: V,
  poleIn: V,
  plantKnee = 0,
  hinge = false,
  soft = false,
  kneeFloor = 0.084,
): boolean {
  pStart.copy(hipWorld)
  pIkParentQ.copy(parentQ)
  pAxis.subVectors(dest, pStart)
  const a = aLocal * scale
  const b = bLocal * scale
  const rawLen = pAxis.length()
  if (rawLen < 1e-5 || a < 1e-4 || b < 1e-4) return false
  const minLen = Math.abs(a - b) + 0.002
  const maxLen = a + b - 0.0005
  const len = soft
    ? softClampReach(rawLen, minLen, maxLen, 0.068)
    : T.MathUtils.clamp(rawLen, minLen, maxLen)
  pAxis.divideScalar(rawLen)
  const x = (a * a + len * len - b * b) / (2 * len)
  pPole.copy(poleIn).addScaledVector(pAxis, -poleIn.dot(pAxis))
  if (pPole.lengthSq() < 1e-6) {
    pPole.set(0, 1, 0).addScaledVector(pAxis, -pAxis.y)
    if (pPole.lengthSq() < 1e-6) pPole.set(1, 0, 0).addScaledVector(pAxis, -pAxis.x)
  }
  const radius = Math.sqrt(Math.max(0, a * a - x * x))
  pPole.normalize()
  if (plantKnee && radius > 0.001 && Math.abs(pAxis.y) < 0.995) {
    pVert.copy(up).addScaledVector(pAxis, -pAxis.y).normalize()
    pTang.crossVectors(pAxis, pVert)
    const rawV = (kneeFloor * scale - pStart.y - pAxis.y * x) / (radius * pVert.y)
    const v = T.MathUtils.clamp(rawV, -1, 1)
    const sign = pPole.dot(pTang) < 0 ? -1 : 1
    pVert.multiplyScalar(v).addScaledVector(pTang, sign * Math.sqrt(1 - v * v))
    pPole.lerp(pVert, plantKnee).normalize()
  }
  pBend.copy(pAxis).multiplyScalar(x).addScaledVector(pPole, radius)
  if (hinge) {
    pHingeZ.crossVectors(pAxis, pPole).normalize()
    pHingeY.crossVectors(pHingeZ, pBend.normalize())
    setWorldWithParent(
      hip,
      pIkParentQ,
      pHingeQ.setFromRotationMatrix(pHingeM.makeBasis(pBend, pHingeY, pHingeZ)),
      1,
    )
    pIkHipQ.copy(pIkParentQ).multiply(hip.quaternion)
    const half =
      -0.5 * Math.acos(T.MathUtils.clamp((len * len - a * a - b * b) / (2 * a * b), -1, 1))
    knee.quaternion.set(0, 0, Math.sin(half), Math.cos(half))
    pIkCalfQ.copy(pIkHipQ).multiply(knee.quaternion)
    return true
  }
  aimWithParent(hip, knee, pBend, pIkParentQ, 1)
  pIkHipQ.copy(pIkParentQ).multiply(hip.quaternion)
  aimWithParent(knee, foot, pLower.copy(pAxis).multiplyScalar(len).sub(pBend), pIkHipQ, 1)
  pIkCalfQ.copy(pIkHipQ).multiply(knee.quaternion)
  return true
}

function solveIK(
  hip: T.Bone,
  knee: T.Bone,
  foot: T.Bone,
  dest: V,
  poleIn: V,
  plantKnee = 0,
  hinge = false,
  soft = false,
): boolean {
  const scale = worldAndParentRot(hip, pStart, pIkParentQ)
  return solveIKWithParent(
    hip,
    knee,
    foot,
    pStart,
    pIkParentQ,
    scale,
    knee.position.length(),
    foot.position.length(),
    dest,
    poleIn,
    plantKnee,
    hinge,
    soft,
  )
}

function solveBlendedArmIK(
  upper: T.Bone,
  fore: T.Bone,
  hand: T.Bone,
  dest: V,
  pole: V,
  w: number,
  hinge = false,
) {
  if (w <= 0) return
  if (w >= 0.999) {
    solveIK(upper, fore, hand, dest, pole, 0, hinge, false)
    return
  }
  pPrevUpper.copy(upper.quaternion)
  pPrevFore.copy(fore.quaternion)
  solveIK(upper, fore, hand, dest, pole, 0, hinge, false)
  upper.quaternion.slerp(pPrevUpper, 1 - w)
  fore.quaternion.slerp(pPrevFore, 1 - w)
}

export function animateLive(
  rig: LiveRig,
  state: LiveState,
  t: number,
  live: LivePose,
  finish?: ReturnType<typeof finishPose>,
) {
  const {
    player: p,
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
  } = rig
  const cache = getRigCache(rig)
  const clock = Number.isFinite(live.clock) ? live.clock : 0
  const rawHeading = Number.isFinite(live.heading) ? live.heading : 0
  const w = finish?.weight ?? 0
  const stop = clamp(live.defeat ?? 0)
  const hero = Boolean(live.lead)
  const light = live.light === true
  const anthem = smooth(live.anthem ?? 0)
  const signal = smooth(live.signal ?? 0)
  const fall = clamp(live.fall ?? 0)
  const stumble = smooth(fall / 0.085) * (1 - smooth((fall - 0.09) / 0.11))
  const impact = smooth((fall - 0.16) / 0.09) * (1 - smooth((fall - 0.25) / 0.14))
  const collapse = smooth((fall - 0.035) / 0.22)
  const push = smooth((fall - 0.4) / 0.18)
  const kneel = smooth((fall - 0.55) / 0.18)
  const grounded = collapse * (1 - kneel)
  const rising = kneel * (1 - smooth((fall - 0.74) / 0.26))
  const fallSide = p.id % 2 ? -1 : 1
  const slideTime = live.slide ?? 0
  const slideAge = slideDuration - slideTime
  const slide = smooth(slideTime / 0.24) * smooth(slideAge / 0.165)
  const strike = smooth(slideAge / 0.2) * smooth(slideTime / 0.31)
  // Plant the tucked boot before lifting the hips out of the slide.
  const pushUp = slide * smooth((0.31 - slideTime) / 0.16)
  const down = Math.max(grounded + rising, slide)
  const gk = live.goalkeeping ?? (live.holding ? defaultGk : undefined)
  const diveRaw = gk ? T.MathUtils.clamp(Number.isFinite(gk.dive) ? gk.dive : 0, -1, 1) : 0
  const diveMag = Math.abs(diveRaw)
  const diveSign = diveRaw >= 0 ? 1 : -1
  const gkRawH = gk
    ? T.MathUtils.clamp(Number.isFinite(gk.height) ? gk.height : 1.0, 0.12, 2.65)
    : 1.0
  const gkReach = diveMag * (1.25 - 0.25 * diveMag)

  // Determine locomotion speed and cycle phase without leaking film speed onto live gameplay actors.
  const idleRaw = clamp(live.idle)
  const isGameplayT = Math.abs(t + 1.3) < 0.01
  const dt = state.initialized ? clock - state.clock : 0
  const dispSq = state.initialized ? state.pos.distanceToSquared(live.at) : 0
  const maxStepDisp = dt > 1e-5 ? Math.max(0.95, 22 * dt) : 3
  const jumped =
    !state.initialized || dt < -1e-4 || dt > 0.25 || dispSq > Math.min(9, maxStepDisp * maxStepDisp)

  const holding = live.holding ? 1 : 0
  if (jumped || !gk) {
    state.grip = holding
    state.gkSmoothH = gkRawH
  } else if (dt > 0) {
    state.grip += (holding - state.grip) * dampAlpha(dt, holding ? 0.045 : 0.085)
    state.gkSmoothH += (gkRawH - state.gkSmoothH) * dampAlpha(dt, 0.028)
  }
  const gkTargetH = gk ? state.gkSmoothH : 1.0
  const gkRelH = T.MathUtils.clamp(gkTargetH - live.at.y, 0.1, 2.55)
  const gkLow = 1 - smooth((gkRelH - 0.35) / 0.55)
  const gkHigh = smooth((gkRelH - 1.25) / 0.85)

  // Biomechanical kick kinematics (both left- and right-footed players; #10 remains left-footed).
  const k = live.kicking ?? 1
  const kickFootIdx = dominantFoot(p.id)
  const kickSign = kickFootIdx === 0 ? 1 : -1
  evaluateKick(k, Boolean(gk), scale, kickSign, kickOut, live.kickStyle ?? 0, live.strikeHeight)
  const rawDrive = kickOut.drive
  // Remember the incoming side until the cushion ends, even if the ball
  // crosses the body on the next frame. Central balls favour the strong foot.
  if (jumped || state.trapBlend < 0.001) state.trapSide = 0
  if (!state.trapSide && live.trap && live.watch) {
    const lateral = (live.watch.x - live.at.x) * Math.cos(rawHeading) -
      (live.watch.z - live.at.z) * Math.sin(rawHeading)
    state.trapSide = Math.abs(lateral) > 0.115 ? Math.sign(lateral) : kickSign
  }
  const receiveSide = state.trapSide || kickSign
  if (jumped) state.kickDrive = rawDrive
  else if (dt > 1e-5) {
    state.kickDrive = T.MathUtils.lerp(
      state.kickDrive,
      rawDrive,
      dampAlpha(dt, rawDrive >= state.kickDrive ? 0.03 : 0.036),
    )
  }
  // A moving player takes the next stride sooner. Leave the contact frame
  // untouched, then give the run cycle the limbs back as the body travels on.
  const runThrough = gk || live.kickStyle === 4 ? 0 : smooth(((live.pace ?? 0) - 1.5) / 3.3)
  const drive = Math.max(state.kickDrive, rawDrive * smooth((k + 0.078) / 0.06)) *
    (1 - runThrough * smooth((k - 0.052) / 0.185))
  const puntPrep = kickOut.puntPrep
  const follow = kickOut.follow

  // Aerial header leap & neck-snap kinematics (-0.24..+0.36s, contact at 0).
  evaluateHeader(live.header, headerOut)
  const headerEnv = headerOut.env * (1 - down) * (1 - anthem) * (1 - w) * (live.wall || gk ? 0 : 1)
  const headerJumpLift =
    headerEnv > 0.001 ? Math.max(0, 0.46 * headerOut.jumpArc - Math.max(0, live.at.y)) * headerEnv : 0

  const rawJockey = clamp(live.jockey ?? 0)
  const rawShield = clamp(live.shield ?? 0)
  const rawShieldSide =
    live.shieldSide && Number.isFinite(live.shieldSide) ? (live.shieldSide > 0 ? 1 : -1) : -kickSign
  const rawTrap = clamp(live.trap ?? 0)
  const rawFrustrated = clamp(live.frustrated ?? 0)
  const rawRelief = clamp(live.relief ?? 0)

  // Goalkeeper distribution throw (continuous wind-up -0.28..0 -> release & follow-through 0..+0.33).
  const send = live.distribute ?? 2
  const tossing = smooth((send + 0.28) / 0.16) * (1 - smooth((send - 0.11) / 0.22))
  const tossArc = smooth((send + 0.18) / 0.27)
  const tossWindup = tossing * (1 - tossArc)
  const tossRelease = tossing * tossArc
  const grip = state.grip * (1 - drive) * (1 - tossing * smooth((send + 0.28) / 0.15))
  const recovery = gk?.recovery ?? -1
  const brace = smooth((recovery - 0.18) / 0.22) * (1 - smooth((recovery - 0.49) / 0.34))
  const shift = Math.sin(2.55 * clock + p.id * 1.61) * Math.cos(1.74 * clock + p.id)

  const throwing = live.throwing ?? 2
  const throwWeight = 1 - smooth((throwing - 0.13) / 0.2)
  const release = smooth((throwing + 0.16) / 0.31)

  const rawDispSpeed =
    !jumped && dt > 1e-5
      ? Math.hypot(live.at.x - state.pos.x, live.at.z - state.pos.z) / dt
      : state.initialized
        ? Math.hypot(state.smoothVel.x, state.smoothVel.z)
        : 0
  const fallbackSpeed =
    live.wall || idleRaw >= 0.99
      ? 0
      : isGameplayT
        ? rawDispSpeed
        : velocity(p, t).length() * (1 - idleRaw)
  const speed = Math.max(0, live.pace ?? fallbackSpeed)
  let phase = live.cycle ?? (isGameplayT ? state.cycle : phaseAt(t))

  // Update per-athlete kinematics (velocity, acceleration, visual heading, stride, exertion).
  const strictHeading =
    Boolean(live.wall) ||
    down > 0.01 ||
    throwWeight > 0.01 ||
    anthem > 0.01 ||
    w > 0.01 ||
    (Boolean(gk) && diveMag > 0.12)

  if (jumped) {
    state.initialized = true
    state.clock = clock
    state.pos.copy(live.at)
    vDir.set(Math.sin(rawHeading), 0, Math.cos(rawHeading))
    state.vel.copy(vDir).multiplyScalar(speed)
    state.smoothVel.copy(state.vel)
    state.accel.set(0, 0, 0)
    state.heading = rawHeading
    state.visualHeading = rawHeading
    state.yawRate = 0
    state.cycle = live.cycle ?? (isGameplayT ? p.id * 0.381966 : phaseAt(t))
    phase = state.cycle
    state.cycleRate = defaultStrideRate(speed)
    state.gaitSpeed = speed
    state.walkBlend = live.wall || gk ? 0 : live.walk ? 1 : 1 - smooth((speed - 1.45) / 1.55)
    state.standBlend = live.wall
      ? 1
      : Math.max(anthem, clamp(idleRaw * (1 - smooth((speed - 0.15) / 0.55))))
    state.kickDrive = rawDrive
    state.bank = live.bank ?? 0
    state.exertion = smooth((speed - 5.2) / 3.5) * 0.35
    state.slideCooldown = slide > 0.01 ? 0.55 : 0
    state.jockeyBlend = rawJockey
    state.shieldBlend = rawShield
    state.shieldSide = rawShieldSide
    state.trapBlend = rawTrap
    state.frustratedBlend = rawFrustrated
    state.reliefBlend = rawRelief
    for (let j = 0; j < 2; j++) {
      state.feet[j].locked = false
      state.feet[j].pivot = 0
      state.feet[j].releaseBlend = 0
    }
  } else if (dt > 1e-5) {
    vInstVel.set((live.at.x - state.pos.x) / dt, 0, (live.at.z - state.pos.z) / dt)
    vInstAccel.copy(vInstVel).sub(state.vel).divideScalar(dt).clampLength(0, 16)
    state.smoothVel.lerp(vInstVel, dampAlpha(dt, 0.06))
    state.accel.lerp(vInstAccel, dampAlpha(dt, 0.1))
    state.vel.copy(vInstVel)

    // Smooth visual facing so 1-frame low-speed or pass-start heading snaps turn athletically,
    // while locking tightly onto exact heading for kicks, dives, slides, falls, throws & wall.
    const prevVisH = state.visualHeading
    if (strictHeading) {
      state.visualHeading = rawHeading
    } else {
      const hDiff = wrapAngle(rawHeading - state.visualHeading)
      const hTau =
        kickOut.alignHeading > 0.05
          ? 0.016
          : speed > 1.4
            ? 0.036
            : 0.058
      state.visualHeading = wrapAngle(state.visualHeading + hDiff * dampAlpha(dt, hTau))
      if (kickOut.alignHeading > 0.01) {
        const rem = wrapAngle(rawHeading - state.visualHeading)
        state.visualHeading = wrapAngle(state.visualHeading + rem * kickOut.alignHeading)
      }
    }

    const dHeading = wrapAngle(state.visualHeading - prevVisH)
    const instYawRate = T.MathUtils.clamp(dHeading / dt, -10, 10)
    state.yawRate = T.MathUtils.lerp(state.yawRate, instYawRate, dampAlpha(dt, 0.08))

    if (live.cycle !== undefined) {
      const dCycle = phase - state.cycle
      if (dCycle >= 0 && dCycle < 1.2) {
        const instRate = T.MathUtils.clamp(dCycle / dt, 0.35, 3.4)
        state.cycleRate = T.MathUtils.lerp(state.cycleRate, instRate, dampAlpha(dt, 0.08))
      }
      state.cycle = phase
    } else if (isGameplayT) {
      const stepRate = defaultStrideRate(speed)
      state.cycleRate = stepRate
      if (speed > 0.08) state.cycle += dt * stepRate
      phase = state.cycle
    } else {
      state.cycleRate = defaultStrideRate(speed)
      state.cycle = phase
    }

    // Smooth gaitSpeed so 1-frame physics velocity drops (e.g. kick start / brief stun)
    // do not snap legs & arms into standing idle before kick drive engages.
    const kickFreeze = k > -0.16 && k < 0.14
    const targetGaitSpeed =
      live.pace !== undefined ? speed : isGameplayT ? Math.hypot(state.smoothVel.x, state.smoothVel.z) : speed
    const speedTau =
      targetGaitSpeed >= state.gaitSpeed ? 0.042 : kickFreeze ? 0.15 : 0.072
    state.gaitSpeed = T.MathUtils.lerp(state.gaitSpeed, targetGaitSpeed, dampAlpha(dt, speedTau))

    // Track exertion from sprinting (frame-rate independent ODE) for post-sprint breathing heave.
    const sprintWork = smooth((state.gaitSpeed - 5.0) / 3.2)
    if (sprintWork > 0.05) {
      state.exertion = T.MathUtils.lerp(state.exertion, 1, dampAlpha(dt, 3.2 / sprintWork))
    } else {
      state.exertion *= Math.exp(-dt / 4.2)
    }

    if (slide > 0.01) state.slideCooldown = 0.58
    else if (state.slideCooldown > 0) state.slideCooldown = Math.max(0, state.slideCooldown - dt)

    if (rawJockey > 0 || state.jockeyBlend > 1e-4) {
      state.jockeyBlend = T.MathUtils.lerp(state.jockeyBlend, rawJockey, dampAlpha(dt, 0.095))
    } else state.jockeyBlend = 0
    if (rawShield > 0 || state.shieldBlend > 1e-4) {
      state.shieldBlend = T.MathUtils.lerp(state.shieldBlend, rawShield, dampAlpha(dt, 0.075))
    } else state.shieldBlend = 0
    if (state.shieldBlend < 0.05) {
      state.shieldSide = rawShieldSide
    } else {
      state.shieldSide = T.MathUtils.lerp(state.shieldSide, rawShieldSide, dampAlpha(dt, 0.075))
    }
    if (rawTrap > 0 || state.trapBlend > 1e-4) {
      state.trapBlend = T.MathUtils.lerp(state.trapBlend, rawTrap, dampAlpha(dt, rawTrap > state.trapBlend ? 0.038 : 0.085))
    } else state.trapBlend = 0
    if (rawFrustrated > 0 || state.frustratedBlend > 1e-4) {
      state.frustratedBlend = T.MathUtils.lerp(state.frustratedBlend, rawFrustrated, dampAlpha(dt, 0.1))
    } else state.frustratedBlend = 0
    if (rawRelief > 0 || state.reliefBlend > 1e-4) {
      state.reliefBlend = T.MathUtils.lerp(state.reliefBlend, rawRelief, dampAlpha(dt, 0.11))
    } else state.reliefBlend = 0

    vDir.set(Math.sin(state.visualHeading), 0, Math.cos(state.visualHeading))
    vLeft.set(vDir.z, 0, -vDir.x)
    const groundSpd = Math.hypot(state.smoothVel.x, state.smoothVel.z)
    const derivedBank = T.MathUtils.clamp(
      state.accel.dot(vLeft) * 0.032 + state.yawRate * Math.min(groundSpd, 8.5) * 0.016,
      -0.34,
      0.34,
    )
    const targetBank = live.bank !== undefined ? live.bank : derivedBank
    state.bank = T.MathUtils.lerp(state.bank, targetBank, dampAlpha(dt, 0.07))

    state.pos.copy(live.at)
    state.heading = rawHeading
    state.clock = clock
  } else {
    if (live.bank !== undefined) state.bank = live.bank
    state.shieldSide = rawShieldSide
  }

  const heading = strictHeading ? rawHeading : state.visualHeading
  const headingLag = wrapAngle(rawHeading - heading)
  vDir.set(Math.sin(heading), 0, Math.cos(heading))
  vLeft.set(vDir.z, 0, -vDir.x)
  const dir = vDir
  const left = vLeft

  const moveVel = state.smoothVel
  const moveSpeed = Math.hypot(moveVel.x, moveVel.z)
  const effectiveSpeed = isGameplayT ? state.gaitSpeed : live.pace !== undefined ? speed : speed
  const rawWalk = live.wall || gk ? 0 : live.walk ? 1 : 1 - smooth((effectiveSpeed - 1.45) / 1.55)
  if (jumped || live.wall || gk || live.walk || dt <= 1e-5) {
    state.walkBlend = rawWalk
  } else {
    state.walkBlend = T.MathUtils.lerp(state.walkBlend, rawWalk, dampAlpha(dt, 0.085))
  }
  const walk = state.walkBlend
  const strideAngle = phase * Math.PI * 2
  const rate = Math.max(0.35, state.cycleRate || defaultStrideRate(effectiveSpeed))
  const accelForward = T.MathUtils.clamp(state.accel.dot(dir) / 6, -1, 1)
  const burst = smooth((accelForward - 0.14) / 0.68) * smooth(effectiveSpeed / 0.8)
  const brake = smooth((-accelForward - 0.12) / 0.7) * smooth(effectiveSpeed / 1.35)
  // Match and attack controllers use opposite steering signs. Use measured
  // motion for direction and the controller input for extra lean in a cut.
  const lateral = state.accel.dot(left) * 0.016 + state.yawRate * Math.min(moveSpeed, 8) * 0.009
  const bank =
    isGameplayT && live.bank !== undefined
      ? T.MathUtils.clamp(lateral * (0.75 + Math.abs(state.bank)), -0.34, 0.34)
      : state.bank

  // Smooth standing weight prevents 1-frame snapping into idle on sudden kick/stun stops.
  const rawStandWeight = live.wall
    ? 1
    : Math.max(anthem, clamp(idleRaw * (1 - smooth((effectiveSpeed - 0.15) / 0.58))))
  if (jumped || live.wall || anthem > 0.99 || dt <= 1e-5) {
    state.standBlend = rawStandWeight
  } else {
    const standTau = drive > 0.02 ? 0.14 : 0.06
    state.standBlend = T.MathUtils.lerp(state.standBlend, rawStandWeight, dampAlpha(dt, standTau))
  }
  const standWeight = live.wall ? 1 : state.standBlend
  const gkReady = gk
    ? Math.max(smooth(diveMag / 0.12), (1 - grip) * (1 - smooth((effectiveSpeed - 1.8) / 2.2))) *
      (1 - anthem) *
      (1 - drive) *
      (1 - tossing)
    : 0
  const gkPoseBlend = gk ? smooth(diveMag / 0.42) * (1 - anthem) : 0

  // Standing tackle lunge (non-wall outfield lunge when live.load pulses, not after a slide).
  const tackleLunge = evaluateStandingTackle(
    live.load ?? 0,
    Boolean(live.wall),
    Boolean(gk),
    down,
    drive,
    state.slideCooldown,
  )

  // Travel alignment: separate sideways defensive jockeying from forward running.
  if (moveSpeed > 0.15) vMoveDir.copy(moveVel).divideScalar(moveSpeed)
  else vMoveDir.copy(dir)
  const travel = vMoveDir
  const nonSpecial =
    (1 - down) * (1 - anthem) * (1 - drive) * (1 - w) * (1 - gkReady * smooth(diveMag / 0.18))
  const travelDot = travel.dot(dir)
  const shuffle = smooth((1 - travelDot) / 0.72) * smooth(moveSpeed / 1.45) * nonSpecial
  const backpedal = smooth((-travelDot - 0.18) / 0.65) * smooth(moveSpeed / 1.1) * nonSpecial

  // Place root and ground shadow.
  root.rotation.set(0, heading, 0, 'YXZ')
  root.position.copy(live.at)
  if (finish) root.position.lerp(finish.root, w)
  shade.position.copy(root.position).y = 0.005
  shade.material.opacity = T.MathUtils.clamp(1 - Math.max(0, live.at.y) * 1.75, 0.15, 1)

  // Reset bones and blend locomotion clips using live.clock.
  for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(rest[i])
  const run = smooth((effectiveSpeed - 2.2) / 2.35)
  const sprint = smooth((effectiveSpeed - 4.75) / 2.4)
  const lightLocomotion = light && !live.wall && !gk && down < 0.01
  if (standWeight < 0.999 && (lightLocomotion || walk < 0.999)) {
    if (run < 1) clip('run_slow_01', loop01(phase + 0.9))
    if (run && sprint < 1) clip('run_neutral_01', loop01(phase + 0.94), run)
    if (sprint) {
      clip(
        p.id % 2 ? 'run_fast_01' : 'run_fast_02',
        loop01(phase + (p.id % 2 ? 0.92 : 0.47)),
        sprint,
      )
    }
    if (!light && effectiveSpeed < 2.25) {
      clip(
        'run_start',
        0.06 + 0.042 * Math.sin(clock * 2.4 + p.id),
        (1 - smooth((effectiveSpeed - 0.55) / 1.7)) * 0.44,
      )
    }
    if (!light && Math.abs(accelForward) > 0.12) {
      if (effectiveSpeed < 3.8) {
        const transW = (1 - smooth((effectiveSpeed - 1.2) / 2.6)) * Math.abs(accelForward) * 0.34
        clip(accelForward > 0 ? 'walk_to_run' : 'run_to_walk', accelForward > 0 ? 0.52 : 0.48, transW)
      }
      if (brake > 0.08) {
        clip('run_stop', 0.68, brake * 0.32 * (1 - sprint * 0.35))
      }
    }
  }
  const idleClipWeight = live.wall
    ? 1
    : lightLocomotion
      ? clamp(Math.max(standWeight, 1 - smooth((effectiveSpeed - 0.15) / 1.45)))
      : clamp(
          Math.max(
            walk,
            standWeight,
            down,
            idleRaw * 0.52 * (1 - smooth(effectiveSpeed / 2.2)),
          ),
        )
  if (idleClipWeight > 0.001) {
    clip('idle_breathe_01', 0.5 + 0.42 * Math.sin(clock * 1.18 + p.id * 1.37), idleClipWeight)
  }

  // Celebrations & standing alertness envelopes.
  const celebTime = live.celebrate
  const cheer = celebTime !== undefined ? smooth(celebTime / 0.32) : 0
  const cTime = celebTime ?? 0
  const style = live.celebrationStyle ?? Math.abs(p.id) % 5
  const listen = hero && cheer > 0.001 && style === 1 ? smooth((cTime - 1.32) / 0.46) * cheer : 0
  const kneeSlide =
    hero && cheer > 0.001 && style === 3
      ? smooth((cTime - 0.52) / 0.34) * (1 - smooth((cTime - 1.85) / 0.42)) * cheer
      : 0
  let celebJump = 0
  if (hero && cheer > 0.001 && style === 4) {
    const celebJump1 =
      smooth((cTime - 0.36) / 0.16) *
      (1 - smooth((cTime - 1.18) / 0.2)) *
      Math.sin(Math.PI * clamp((cTime - 0.36) / 0.84))
    const celebJump2 =
      smooth((cTime - 1.52) / 0.16) *
      (1 - smooth((cTime - 2.18) / 0.2)) *
      Math.sin(Math.PI * clamp((cTime - 1.52) / 0.68)) *
      0.68
    celebJump = (celebJump1 + celebJump2) * cheer
  }
  const rhythm = 6.5 + 0.85 * Math.sin(p.id * 2.3)
  const pumpCycle = cTime > 0 ? Math.sin(cTime * rhythm) : 0

  // Semantic posture envelopes (defensive jockey, ball shield, first-touch trap, near-miss frustration, keeper relief).
  const jockeyEnv =
    state.jockeyBlend > 1e-4 && !live.wall && !gk
      ? state.jockeyBlend * nonSpecial * (1 - cheer) * (1 - stop) * (1 - headerEnv)
      : 0
  const shieldEnv =
    state.shieldBlend > 1e-4 && !live.wall && !gk
      ? state.shieldBlend * nonSpecial * (1 - cheer) * (1 - stop) * (1 - headerEnv)
      : 0
  const shieldSide = state.shieldSide
  const trapEnv =
    state.trapBlend > 1e-4 && !live.wall && !gk
      ? state.trapBlend *
        (1 - down) *
        (1 - drive) *
        (1 - w) *
        (1 - anthem) *
        (1 - headerEnv) *
        (1 - cheer) *
        (1 - stop)
      : 0
  const trapH = trapEnv > 0.001 ? T.MathUtils.clamp(live.trapHeight ?? 0.3, 0, 2) : 0.3
  const cushion = smooth((1 - rawTrap) / 0.78)
  const footTrap = trapEnv > 0.001 ? trapEnv * (1 - smooth((trapH - 0.55) / 0.35)) : 0
  const thighTrap =
    trapEnv > 0.001 ? trapEnv * smooth((trapH - 0.35) / 0.3) * (1 - smooth((trapH - 1.05) / 0.35)) : 0
  const chestTrap = trapEnv > 0.001 ? trapEnv * smooth((trapH - 0.95) / 0.35) : 0
  // Let the upper body start the wind-up while both legs still run. A set
  // piece also supplies a known contact time before the final plant step.
  const ready = live.wall || gk || live.reaction ? 0 :
    nonSpecial * (1 - throwWeight) * (1 - headerEnv) * (1 - cheer) * (1 - stop) *
      (1 - trapEnv) * (1 - tackleLunge)
  const runUp = smooth((k + 0.41) / 0.24) * (1 - smooth((k + 0.165) / 0.05))
  const winding = Math.max(smooth((live.shotLoad ?? 0) / 0.71), runUp)
  const closing = clamp(live.approach ?? 0)
  if (jumped) {
    state.shotLoad = winding
    state.approach = closing
  } else if (dt > 1e-5) {
    state.shotLoad += (winding - state.shotLoad) * dampAlpha(dt, 0.072)
    state.approach += (closing - state.approach) * dampAlpha(dt, 0.105)
  }
  const coil = state.shotLoad * ready
  const chase = state.approach * ready * (1 - coil)
  // Change from a forward push to an open, balanced receiving stance as
  // the pass arrives. Follow actual ball distance as the runner cuts across it.
  const meet = chase > 0.001 && live.watch
    ? chase * (1 - smooth((Math.hypot(live.watch.x - live.at.x, live.watch.z - live.at.z) - 1.2) / 3.6))
    : 0
  const pursuit = (chase - meet) * (1 - backpedal) * (1 - 0.6 * shuffle)
  const frustEnv =
    state.frustratedBlend > 1e-4 && !live.wall
      ? state.frustratedBlend *
        (1 - down) *
        (1 - drive) *
        (1 - cheer) *
        (1 - anthem) *
        (1 - headerEnv) *
        (1 - stop)
      : 0
  const reliefEnv =
    state.reliefBlend > 1e-4
      ? state.reliefBlend * (1 - down) * (1 - drive) * (1 - cheer) * (1 - anthem) * (1 - gkReach)
      : 0
  const defeatVariant = gk ? 0 : Math.abs(p.id) % 3

  // Keeper attacking-third alertness for athletic toe-bounce readiness.
  let gkAlert = 0
  if (gk && live.watch && !anthem && !stop) {
    const d = Math.hypot(live.watch.x - live.at.x, live.watch.z - live.at.z)
    gkAlert = (1 - smooth((d - 10) / 22)) * (1 - gkReach) * (1 - grip)
  }
  if (headerJumpLift > 0.001 || celebJump > 0.001) {
    shade.material.opacity = T.MathUtils.clamp(
      1 - Math.max(0, live.at.y + headerJumpLift + celebJump * 0.31) * 1.65,
      0.15,
      1,
    )
  }

  // Athletic standing alertness when the ball is nearby vs relaxed when play is far away.
  let alert = 0
  if (live.watch && !live.wall && !gk && !anthem && !stop && !down && !cheer) {
    const ballDistSq =
      (live.watch.x - live.at.x) ** 2 + (live.watch.z - live.at.z) ** 2
    alert = (1 - smooth((Math.sqrt(ballDistSq) - 4.5) / 11)) * standWeight
  }

  // Pelvis height & posture overrides (all smooth weights — zero boolean pops!).
  const pelvis = bones[0]
  pelvis.position.y += 0.012 + 0.005 * Math.sin(clock * 4.2 + p.id)
  if (standWeight > 0) {
    const breathHeave = (0.005 + 0.006 * state.exertion) * Math.sin(clock * (1.9 + 1.4 * state.exertion) + p.id)
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y,
      0.887 - 0.022 * alert + breathHeave,
      standWeight,
    )
  }
  const walking =
    walk * smooth(effectiveSpeed / 0.62) * (1 - standWeight) * (1 - down) * (1 - drive) * (1 - w)
  // Smooth continuous running bounce & athletic stance height (replaces hard !drive/!down gates!).
  const runPelvisW =
    gk || live.wall
      ? 0
      : (1 - standWeight) * (1 - walk) * (1 - down) * (1 - drive) * (1 - w)
  if (runPelvisW > 0.001) {
    const y = pelvis.position.y + (p.id % 2 ? 0.025 * sprint : 0)
    const bounceTarget =
      0.836 - 0.024 * burst - 0.018 * sprint + runningBounceOffset(strideAngle, sprint, burst)
    pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, Math.min(y, bounceTarget), runPelvisW)
  }
  const strideLength = Math.min(1.62, effectiveSpeed / (rate * scale))
  const weightShift = Math.sin(clock * 1.32 + p.id * 2.6)
  const acting = live.reaction
  const elapsed = Math.max(0, live.reactionTime ?? clock)
  const expression = acting ? smooth(elapsed / 0.24) * (1 - down) * (1 - anthem) : 0
  const beat = acting
    ? 0.5 + 0.5 * Math.sin(elapsed * 5.4 + p.id * 0.8 + 0.7 * Math.sin(elapsed * 2.9))
    : 0
  const emphasis = smooth(elapsed / 0.38) * (1 - smooth((elapsed - 0.54) / 0.48))
  const pain = acting === 'hurt' ? expression : 0
  const standing = standWeight * (1 - anthem) * (1 - down) * (1 - drive) * (live.wall || gk ? 0 : 1)
  if (walking > 0.001) {
    // The hips pass highest over the supporting boot and settle into double support.
    const step = smooth((strideLength - 0.65) / 1.26)
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y,
      0.862 - step * (0.042 - 0.035 * Math.cos(2 * strideAngle)),
      walking,
    )
    turn(pelvis, up, 0.14 * Math.sin(strideAngle) * walking)
    turn(lookup._Spine1, up, -0.24 * Math.sin(strideAngle) * walking)
    turn(lookup._Spine2, dir, 0.035 * Math.cos(strideAngle) * walking)
  }
  // Lateral weight shift + subtle centripetal pelvis shift into sharp cuts.
  const cutShift = -bank * 0.085 * smooth(effectiveSpeed / 2.4) * nonSpecial * (1 - walk)
  const sway =
    (0.023 * walking * Math.cos(strideAngle) +
      standing * (0.024 * weightShift + fallSide * (0.012 - 0.065 * pain)) +
      cutShift +
      (0.014 - 0.006 * sprint) * Math.cos(strideAngle) * run * nonSpecial * (1 - shuffle) -
      0.038 * receiveSide * footTrap -
      0.032 * shieldSide * shieldEnv -
      kickSign * (0.036 * drive + 0.031 * coil)) *
    scale
  root.position.addScaledVector(left, sway)
  pelvis.position.y -= standing * (0.016 + 0.008 * weightShift + pain * 0.1)
  pelvis.position.y -= 0.032 * coil + 0.023 * pursuit + 0.041 * meet
  if (expression > 0.001) {
    const pitch =
      acting === 'hurt'
        ? 0.7 + 0.07 * beat
        : acting === 'disbelief'
          ? -0.15 + 0.25 * smooth((elapsed - 1) / 1.4)
          : acting === 'appeal'
            ? -0.09
            : 0.055 + 0.095 * beat
    turn(lookup._Spine1, left, pitch * expression * 0.65)
    turn(lookup._Spine2, left, pitch * expression * 0.35)
    turn(lookup._Spine1, up, fallSide * (beat - 0.5) * 0.27 * expression)
    turn(lookup._Spine2, dir, -fallSide * (0.16 * pain + 0.04 * expression * beat))
  }
  // Drop hips naturally during sharp cuts, hard braking, defensive jockeying, shielding, traps, and tackles.
  const turnDrop = Math.abs(bank) * smooth(effectiveSpeed / 2.1) * 0.076
  const brakeDrop = brake * 0.06
  const jockeyDrop = jockeyEnv * (0.076 + 0.018 * smooth(effectiveSpeed / 2.5))
  const shuffleDrop = Math.max(shuffle * 0.044, jockeyDrop)
  if (!light) pelvis.position.y -= turnDrop + brakeDrop + shuffleDrop
  else if (jockeyDrop > 0.001) pelvis.position.y -= jockeyDrop
  if (shieldEnv > 0.001) pelvis.position.y -= shieldEnv * 0.045
  if (trapEnv > 0.001) pelvis.position.y -= trapEnv * (0.044 + 0.024 * chestTrap)
  if (stop > 0.001 && defeatVariant === 1) pelvis.position.y -= 0.055 * stop
  if (reliefEnv > 0.001) pelvis.position.y -= 0.015 * reliefEnv
  if (live.wall && live.load) pelvis.position.y -= live.load * 0.093
  else if (tackleLunge > 0.001) pelvis.position.y -= tackleLunge * 0.105
  if (drive > 0.001) {
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y,
      0.865 - kickOut.pelvisDip,
      drive,
    )
  }
  if (cheer > 0.001 && effectiveSpeed > 1.2 && kneeSlide < 0.01) {
    const surgeBounce = (1 + 0.45 * (1 - smooth((cTime - 0.35) / 1.1))) * 0.02
    pelvis.position.y += surgeBounce * cheer * Math.abs(Math.sin(strideAngle))
  }
  if (kneeSlide > 0.001) {
    pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, 0.106 / scale + 0.368, kneeSlide)
  }
  if (celebJump > 0.001) {
    pelvis.position.y += (0.31 * celebJump) / scale
  }
  if (headerEnv > 0.001) {
    const headerDip = (0.082 * headerOut.crouch + 0.078 * headerOut.landAbsorb) * headerEnv
    pelvis.position.y += headerJumpLift / scale - headerDip
  }

  // Goalkeeper base rest blend & pelvis crouch / dive height.
  if (gk && gkReady > 0.001) {
    if (gkPoseBlend > 0.001) {
      for (let i = 0; i < bones.length; i++) bones[i].quaternion.slerp(rest[i], gkPoseBlend)
    }
    const gkBounce = (0.01 + 0.011 * gkAlert) * Math.abs(Math.sin(clock * 4.8 + p.id)) - 0.005
    const readyPelvisY =
      0.773 - 0.058 * gkLow + 0.03 * gkHigh + gkBounce - 0.036 * brace
    const divePelvisY =
      0.63 - 0.35 * gkLow + 0.59 * gkHigh - Math.min(0.32, Math.max(0, live.at.y) * 0.42)
    const targetGkPelvisY = T.MathUtils.lerp(readyPelvisY, Math.max(0.25, divePelvisY), gkReach)
    // Compress through the push-off and again as the legs come back underneath.
    const compress = 0.039 * Math.sin(Math.PI * gkReach)
    pelvis.position.x += 0.029 * shift * gkReady * (1 - gkReach)
    turn(lookup._Spine2, dir, 0.036 * shift * gkReady * (1 - gkReach))
    pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, targetGkPelvisY - compress, gkReady)
  }

  // Free kick approach handoff into film finishPose (only when arena.ts hands off at t in (-0.65,-0.49)).
  if (finish && w > 0) {
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.slerp(rest[i], w)
    pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, finish.h / scale, w)
  }

  if (down > 0.001) {
    // Transfer weight from the palms to one planted boot before standing.
    const landing = 0.238 - 0.035 * impact + 0.116 * push
    pelvis.position.y +=
      (landing - pelvis.position.y) * grounded + (0.51 - pelvis.position.y) * rising
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y,
      0.205 - 0.045 * strike + 0.11 * pushUp,
      slide,
    )
    // Pitch the whole body into the landing. Bending at the upper spine alone
    // leaves the hips upright and the shoulder more than an arm above the grass.
    turn(pelvis, left, (1.04 + 0.08 * impact - 0.18 * push) * grounded + 0.32 * rising)
    turn(pelvis, dir, -fallSide * (0.075 * grounded + 0.29 * slide))
    turn(
      lookup._Spine1,
      left,
      (0.27 + 0.05 * impact) * grounded +
        0.43 * rising +
        0.93 * pushUp -
        (0.57 + 0.48 * strike) * slide,
    )
    turn(lookup._Spine2, up, fallSide * (0.07 * grounded - 0.3 * slide))
  }
  if (stumble > 0.001) turn(lookup._Spine2, left, 0.32 * stumble)
  if (throwWeight > 0.001) {
    // Load both knees, extend through release and absorb the follow-through.
    pelvis.position.y -= throwWeight * (0.045 * (1 - release) + 0.055 * smooth(throwing / 0.16))
    // Athletic back-arch on cocking -> crisp snap forward on throw-in release.
    const throwPitch = (release * 0.64 - 0.24) * throwWeight
    turn(lookup._Spine, left, throwPitch * 0.65)
    turn(lookup._Spine1, left, throwPitch * 0.35)
  }

  // Spine, pelvis, turning & action torso rotations.
  const turnWeight = smooth(effectiveSpeed / 2.0) * nonSpecial
  if (Math.abs(bank) > 0.001 && turnWeight > 0.001) {
    turn(pelvis, dir, -bank * 0.42 * turnWeight)
    turn(lookup._Spine1, dir, -bank * 0.66 * turnWeight)
  }
  // Transfer weight onto the stance leg and counter-rotate the shoulders cleanly.
  const strideWeight = turnWeight * (1 - cheer) * (1 - gkReady) * (1 - 0.7 * shuffle)
  const strideTwist = Math.sin(strideAngle) * strideWeight
  if (strideWeight > 0.001) {
    turn(pelvis, up, -(0.032 + 0.025 * sprint) * strideTwist * (1 - walk))
    turn(lookup._Spine1, up, (0.048 + 0.036 * sprint) * Math.sin(strideAngle - 0.32) * strideWeight)
    turn(lookup._Spine2, dir, -0.028 * strideTwist)
  }
  // Shoulder/chest anticipation lead into cuts & sudden turns (head -> chest -> hips chain!).
  const turnLead =
    T.MathUtils.clamp(state.yawRate * 0.08 + headingLag * 0.42, -0.28, 0.28) *
    (turnWeight + 0.45 * standWeight * nonSpecial) *
    (1 - stop) *
    (1 - cheer)
  if (Math.abs(turnLead) > 0.001) {
    turn(lookup._Spine1, up, turnLead * 0.35)
    turn(lookup._Spine2, up, turnLead * 0.65)
  }

  // Running / accelerating / braking / backpedaling torso pitch (and compensate run_fast_02 slump).
  if (nonSpecial > 0.001) {
    const fast02Fix = (p.id % 2 === 0 ? -0.2 : 0.1) * sprint
    const breathPitch =
      (0.012 + 0.022 * state.exertion) * Math.cos(clock * (2.8 + 1.5 * state.exertion) + p.id)
    const spinePitch =
      (0.145 * accelForward +
        0.055 * burst +
        0.055 * sprint -
        0.135 * brake -
        0.085 * backpedal +
        0.06 * shuffle +
        fast02Fix) *
        (1 - standWeight) +
      breathPitch
    const liveSpineW = nonSpecial * (1 - gkReady)
    turn(lookup._Spine1, left, spinePitch * liveSpineW)
    if (brake > 0.01) {
      turn(lookup._Spine, left, -0.045 * brake * (1 - standWeight) * liveSpineW)
    }
    // Subtle athletic ribcage expansion on post-sprint heavy breathing.
    if (state.exertion > 0.08 && !light) {
      const heave = state.exertion * 0.026 * Math.sin(clock * 4.4 + p.id) * liveSpineW
      turn(lookup._Spine2, left, -heave)
    }
  }

  if (standWeight > 0.001 && !gk) {
    const idleBreath =
      (0.014 + 0.024 * state.exertion) * Math.sin(clock * (1.9 + 1.8 * state.exertion) + p.id)
    const wallLoadPitch = live.wall ? (live.load ?? 0) * 0.21 : 0
    turn(
      lookup._Spine,
      left,
      (0.032 + 0.09 * alert + wallLoadPitch + idleBreath) * standWeight * (1 - stop),
    )
  }

  // Track lateral travel with the lead shoulder and keep the chest facing play.
  const jockeyLead = jockeyEnv > 0.001 ? T.MathUtils.clamp(moveVel.dot(left) / 2.6, -1, 1) : 0
  // Defensive jockey / contain posture: side-angled hips, athletic forward torso readiness.
  if (jockeyEnv > 0.001) {
    turn(pelvis, up, (fallSide * 0.08 + 0.21 * jockeyLead) * jockeyEnv)
    turn(lookup._Spine, left, 0.16 * jockeyEnv)
    turn(lookup._Spine1, left, 0.12 * jockeyEnv)
    turn(lookup._Spine2, up, -(fallSide * 0.06 + 0.16 * jockeyLead) * jockeyEnv)
  }

  // Ball-shielding posture: side-angled torso leaning subtly away from shieldSide challenger.
  if (shieldEnv > 0.001) {
    turn(pelvis, up, -shieldSide * 0.22 * shieldEnv)
    turn(lookup._Spine, left, 0.14 * shieldEnv)
    turn(lookup._Spine1, up, -shieldSide * 0.18 * shieldEnv)
    turn(lookup._Spine1, dir, shieldSide * 0.13 * shieldEnv)
    turn(lookup._Spine2, up, -shieldSide * 0.08 * shieldEnv)
    turn(lookup._Spine2, dir, shieldSide * 0.06 * shieldEnv)
  }

  // First-touch trap torso absorption (forward balance on low/thigh traps, open chest cushion on high balls).
  if (trapEnv > 0.001) {
    const lowTrap = footTrap + thighTrap
    if (lowTrap > 0.001) {
      turn(pelvis, up, receiveSide * 0.17 * lowTrap)
      turn(lookup._Spine1, left, (0.08 + 0.12 * cushion) * lowTrap)
    }
    if (chestTrap > 0.001) {
      turn(lookup._Spine, left, -0.18 * chestTrap)
      turn(lookup._Spine1, left, (-0.22 + 0.32 * cushion) * chestTrap)
    }
  }

  // Standing tackle lunge torso mechanics.
  if (tackleLunge > 0.001) {
    turn(pelvis, up, -kickSign * 0.24 * tackleLunge)
    turn(lookup._Spine1, left, 0.28 * tackleLunge)
    turn(lookup._Spine2, up, kickSign * 0.22 * tackleLunge)
  }

  if (coil > 0.001) {
    turn(pelvis, up, -kickSign * 0.16 * coil)
    turn(lookup._Spine1, up, kickSign * 0.31 * coil)
    turn(lookup._Spine1, dir, kickSign * 0.11 * coil)
    turn(lookup._Spine1, left, 0.095 * coil)
  }
  if (chase > 0.001) {
    turn(lookup._Spine1, left, (0.11 + 0.055 * burst) * pursuit + 0.045 * meet)
  }
  // Kicking torso mechanics (hip-leads-chest torque whip, mirrored cleanly by kickSign, styled per kickStyle!).
  if (drive > 0.001) {
    turn(pelvis, up, drive * kickSign * (-0.38 + 0.78 * follow) * kickOut.hipWhip)
    turn(lookup._Spine1, up, drive * kickSign * (0.62 - 0.88 * smooth((k + 0.082) / 0.21)) * kickOut.hipWhip)
    turn(lookup._Spine1, left, kickOut.trunkPitch * drive)
    turn(lookup._Spine, dir, kickSign * kickOut.trunkLean * 0.65 * drive)
    turn(lookup._Spine1, dir, kickSign * kickOut.trunkLean * 0.35 * drive)
  } else if (puntPrep > 0.001) {
    turn(lookup._Spine1, left, 0.14 * puntPrep)
  }

  // Aerial header leap torso crouch -> wind-back -> forward snap -> soft landing absorb!
  if (headerEnv > 0.001) {
    const headerPitch =
      0.15 * (headerOut.crouch + headerOut.landAbsorb) * headerEnv -
      0.34 * headerOut.windBack +
      0.38 * headerOut.snap
    turn(lookup._Spine, left, headerPitch * 0.45)
    turn(lookup._Spine1, left, headerPitch * 0.55)
    turn(lookup._Spine2, up, kickSign * (-0.12 * headerOut.windBack + 0.16 * headerOut.snap))
  }

  // Celebration torso expression (proud open chest, rhythmic pump twist, airplane bank, knee-slide roar, triumph jump).
  if (cheer > 0.001 && !gk) {
    const proudArch = (hero ? -0.15 : -0.1) * cheer
    turn(lookup._Spine1, left, proudArch)
    turn(lookup._Spine2, left, proudArch * 0.55)
    if (hero) {
      const airBank = style === 2 ? 0.16 * Math.sin(cTime * 2.8) : 0
      const twist = (0.14 * Math.sin(cTime * 3.8) + 0.09 * pumpCycle) * cheer * (1 - kneeSlide * 0.75)
      turn(lookup._Spine1, up, twist * (1 - (style === 2 ? 0.45 : 0)))
      turn(lookup._Spine2, dir, (-0.06 * Math.sin(cTime * 3.8) + airBank) * cheer)
      if (kneeSlide > 0.001) {
        turn(pelvis, left, -0.14 * kneeSlide)
        turn(lookup._Spine1, left, -0.22 * kneeSlide)
        turn(lookup._Spine2, left, -0.16 * kneeSlide)
      }
      if (celebJump > 0.001) {
        turn(lookup._Spine1, left, -0.14 * celebJump)
      }
    } else {
      const mateStyle = Math.abs(p.id) % 4
      const sway = (mateStyle === 2 ? 0.1 : 0.06) * Math.sin(cTime * 5.2 + p.id) * cheer
      turn(lookup._Spine2, up, sway)
      if (mateStyle === 2) turn(lookup._Spine2, dir, 0.09 * Math.sin(cTime * 3.6 + p.id) * cheer)
    }
  }

  if (listen > 0.001) {
    turn(lookup._Spine2, up, -fallSide * 0.24 * listen)
    turn(lookup._Spine1, left, -0.075 * listen)
  }

  // Defeat slouch & heavy breathing (hands-on-hips / hands-on-knees / head-drop slump variations).
  if (stop > 0.001) {
    const heave = 0.025 * Math.sin(clock * 3.2 + p.id) * stop
    if (defeatVariant === 1) {
      turn(lookup._Spine, left, 0.38 * stop + heave)
      turn(lookup._Spine1, left, 0.3 * stop + heave)
    } else if (defeatVariant === 2) {
      turn(lookup._Spine, left, 0.26 * stop + heave)
      turn(lookup._Spine1, left, 0.22 * stop + heave)
      turn(lookup._Spine2, left, 0.12 * stop)
    } else {
      turn(lookup._Spine, left, 0.22 * stop + heave)
      turn(lookup._Spine1, left, 0.14 * stop + heave)
    }
  }

  // Near-miss / woodwork frustration & keeper big-save relief exhale.
  if (frustEnv > 0.001) {
    turn(lookup._Spine1, left, -0.09 * frustEnv)
  }
  if (reliefEnv > 0.001) {
    turn(lookup._Spine1, left, (0.06 + 0.04 * Math.sin(clock * 2.5 + p.id)) * reliefEnv)
  }

  // Goalkeeper ready crouch lean, dive chest twist & body roll (apply local lean/twist before pelvis roll).
  let gkRoll = 0
  if (gk && gkReady > 0.001) {
    const readyLean = (0.3 + 0.13 * gkLow - 0.08 * gkHigh) * gkReady
    const diveLean = readyLean * (1 - 0.82 * gkReach)
    turn(lookup._Spine, left, diveLean * 0.48 * (1 - gkReach))
    turn(lookup._Spine1, left, diveLean * 0.62)
    turn(lookup._Spine1, up, -diveSign * 0.15 * gkReach * gkReady)
    const rollMag = (1.34 + 0.14 * gkLow - 0.48 * gkHigh) * gkReach
    // Positive rotation around dir (+Z) tilts up (+Y) toward -left (right).
    // Positive dive targets +left, so roll is negative for dive > 0.
    gkRoll = -diveSign * rollMag * gkReady
    turn(pelvis, dir, gkRoll)
  }

  if (gk && brace > 0.001) {
    turn(lookup._Spine1, left, 0.36 * brace)
    turn(lookup._Spine2, up, diveSign * 0.2 * brace)
  }
  if (tossing > 0.001) {
    // Wind-up shoulder coil -> athletic release snap on keeper distribution throw.
    const throwSide = -1 // right throwing arm
    turn(lookup._Spine1, left, (0.08 + 0.18 * tossRelease) * tossing)
    turn(lookup._Spine1, up, throwSide * (-0.34 * tossWindup + 0.28 * tossRelease))
  }
  // Free kick approach handoff spine.
  if (finish && w > 0) {
    turn(pelvis, up, w * finish.hips)
    turn(lookup._Spine, up, w * (finish.chest - finish.hips) * 0.58)
    turn(lookup._Spine1, up, w * (finish.chest - finish.hips) * 0.42)
    turn(lookup._Spine, dir, w * finish.bank)
    turn(lookup._Spine, left, w * finish.bend * 0.56)
    turn(lookup._Spine1, left, w * finish.bend * 0.44)
  }

  // World-stabilized, natural head & gaze controller.
  world(lookup._Head, vHeadW)
  let targetHeadYaw = T.MathUtils.clamp(state.yawRate * 0.15 + headingLag * 0.55, -0.42, 0.42)
  let targetHeadPitch = 0.03
  let targetHeadRoll = 0
  let eyeBiasYaw = 0

  if (live.watch) {
    vToWatch.copy(live.watch).sub(vHeadW)
    const horizDist = Math.hypot(vToWatch.x, vToWatch.z)
    const rawYaw = Math.atan2(vToWatch.dot(left), vToWatch.dot(dir))
    const rawPitch = Math.atan2(-vToWatch.y, Math.max(0.65, horizDist))
    // Smooth behind-the-back falloff eliminates +/-180 deg neck snaps when the ball crosses behind.
    const behindFade = 1 - smooth((Math.abs(rawYaw) - 1.35) / 1.25)
    const watchYaw = T.MathUtils.clamp(rawYaw * 0.86, -0.82, 0.82) * behindFade
    const watchPitch = T.MathUtils.clamp(rawPitch, -0.44, 0.36) * (0.35 + 0.65 * behindFade)
    eyeBiasYaw = T.MathUtils.clamp(rawYaw - watchYaw, -0.25, 0.25) * behindFade

    if (hero && !gk) {
      // Ball carrier looks mostly downfield with subtle turn anticipation & peripheral glance at ball;
      // once the ball leaves their feet (> 2.1m), smoothly track the pass/shot!
      const farBall = smooth((horizDist - 2.1) / 2.0)
      const dribbleYaw =
        T.MathUtils.clamp(state.yawRate * 0.15 + headingLag * 0.45, -0.36, 0.36) +
        watchYaw * 0.24 +
        0.065 * Math.sin(clock * 1.45 + p.id)
      const dribblePitch = 0.09 + 0.04 * smooth(effectiveSpeed / 5)
      targetHeadYaw = T.MathUtils.lerp(dribbleYaw, watchYaw, farBall)
      targetHeadPitch = T.MathUtils.lerp(dribblePitch, watchPitch, farBall)
    } else {
      targetHeadYaw = watchYaw + 0.035 * Math.sin(clock * 1.15 + p.id) * standWeight * (1 - jockeyEnv)
      targetHeadPitch = watchPitch
    }
  } else {
    targetHeadYaw += 0.11 * Math.sin(clock * 0.92 + p.id * 1.3) * (0.4 + 0.6 * standWeight)
    targetHeadPitch = 0.04
  }

  // Action-specific head gaze blending.
  targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, 0.29, coil)
  targetHeadYaw *= 1 - 0.55 * coil
  if (drive > 0.001) {
    targetHeadPitch = T.MathUtils.lerp(
      targetHeadPitch,
      0.22 * kickOut.load - 0.07 * kickOut.release,
      drive,
    )
    targetHeadYaw *= 1 - 0.68 * drive
  } else if (puntPrep > 0.001) {
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, 0.24, puntPrep)
    targetHeadYaw *= 1 - 0.55 * puntPrep
  }
  if (trapEnv > 0.001) {
    const trapPitch = 0.2 * (footTrap + thighTrap) - 0.16 * chestTrap
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, trapPitch, trapEnv * 0.65)
  }
  if (headerEnv > 0.001) {
    targetHeadPitch = T.MathUtils.lerp(
      targetHeadPitch,
      -0.22 * headerOut.windBack + 0.34 * headerOut.snap,
      headerEnv,
    )
    targetHeadYaw *= 1 - 0.72 * headerEnv
  }
  if (cheer > 0.001) {
    const celebYaw = hero
      ? 0.26 * Math.sin(cTime * 2.7) + 0.11 * Math.sin(cTime * 6.2)
      : T.MathUtils.lerp(targetHeadYaw, 0.34 * Math.sin(cTime * 2.4 + p.id * 1.7), 0.55)
    const celebPitch = hero
      ? -0.17 - 0.09 * Math.sin(cTime * 3.6) - 0.14 * kneeSlide
      : -0.12 - 0.06 * Math.sin(cTime * 4.1 + p.id)
    const celebRoll = hero ? 0.08 * Math.sin(cTime * 2.9) : 0.06 * Math.sin(cTime * 3.2 + p.id)
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, celebYaw, cheer)
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, -fallSide * 0.46, listen)
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, celebPitch, cheer)
    targetHeadRoll = T.MathUtils.lerp(targetHeadRoll, celebRoll, cheer) - fallSide * 0.19 * listen
  }
  if (stop > 0.001) {
    const shake = 0.15 * Math.sin(clock * 2.2 + p.id)
    const defeatPitch = defeatVariant === 2 ? 0.64 : defeatVariant === 1 ? 0.58 : 0.52
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, shake, stop)
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, defeatPitch, stop)
    targetHeadRoll = T.MathUtils.lerp(targetHeadRoll, 0.05 * Math.sin(clock * 1.6 + p.id), stop)
  }
  if (frustEnv > 0.001) {
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, 0.16 * Math.sin(clock * 5.2 + p.id), frustEnv * 0.75)
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, -0.14, frustEnv * 0.7)
  }
  if (reliefEnv > 0.001) {
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, 0.14, reliefEnv * 0.55)
  }
  if (gk && gkReady > 0.001) {
    // Keep goalkeeper's eyes locked toward the dive catch zone & partially level against body roll.
    const diveYaw = T.MathUtils.lerp(targetHeadYaw, diveSign * 0.32, gkReach * 0.55)
    const divePitch = T.MathUtils.lerp(
      targetHeadPitch,
      0.06 - 0.24 * gkHigh + 0.14 * gkLow,
      gkReach * 0.65,
    )
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, diveYaw, gkReady)
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, divePitch, gkReady)
    targetHeadRoll = T.MathUtils.lerp(targetHeadRoll, gkRoll * 0.44, gkReady * gkReach)
  }

  if (expression > 0.001) {
    const objection = 1 - smooth((elapsed - 0.68) / 0.48)
    const shake = acting === 'protest' || acting === 'disbelief'
    const nod = acting === 'warn' || acting === 'calm'
    targetHeadYaw +=
      expression *
      (shake ? (0.055 + 0.16 * objection) * Math.sin(8 * elapsed) : 0.06 * (2 * beat - 1))
    const pitch =
      acting === 'hurt'
        ? 0.62 - 0.38 * smooth((elapsed - 0.82) / 0.86) + 0.045 * beat
        : acting === 'disbelief'
          ? -0.39 + 0.62 * smooth((elapsed - 1.1) / 1.3)
          : nod
            ? 0.09 * Math.sin(10 * elapsed)
            : -0.11 * beat
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, pitch, expression * 0.86)
    targetHeadRoll += expression * fallSide * (shake ? 0.13 : 0.055) * beat
  }
  targetHeadYaw *= (1 - anthem) * (1 - grounded)
  targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, -0.055, anthem)
  targetHeadPitch = T.MathUtils.lerp(
    targetHeadPitch,
    0.33 + 0.4 * grounded + 0.18 * impact,
    Math.max(grounded, rising),
  )
  targetHeadRoll -= fallSide * grounded * 0.1

  // Smooth gaze temporally (snap on init/jump so frame-0 & replays have zero lag).
  if (jumped) {
    state.headYaw = targetHeadYaw
    state.headPitch = targetHeadPitch
    state.headRoll = targetHeadRoll
  } else if (dt > 1e-5) {
    const headAlpha = dampAlpha(dt, gk ? 0.055 : 0.082)
    state.headYaw = T.MathUtils.lerp(state.headYaw, targetHeadYaw, headAlpha)
    state.headPitch = T.MathUtils.lerp(state.headPitch, targetHeadPitch, headAlpha)
    state.headRoll = T.MathUtils.lerp(state.headRoll, targetHeadRoll, headAlpha)
  }

  // Share subtle upper-chest yaw before stabilizing the head.
  if (nonSpecial > 0.001 && !gk) {
    turn(lookup._Spine2, up, state.headYaw * 0.22 * nonSpecial * (1 - stop) * (1 - cheer))
  }

  // Apply world-stabilized head orientation (prevents staring at grass during sprints or rolling with turns).
  qHeadTarget
    .setFromEuler(eHeadTarget.set(state.headPitch, heading + state.headYaw, state.headRoll, 'YXZ'))
    .multiply(headRestQ)
  const stabilizeWeight = (1 - w) * (gk && gkReach > 0.2 ? 0.92 : 0.86)
  if (stabilizeWeight > 0.001) {
    setWorld(lookup._Head, qHeadTarget, stabilizeWeight)
  }
  if (finish && w > 0) {
    turn(lookup._Head, up, w * (-finish.chest + 0.27 * (1 - finish.release)))
    turn(lookup._Head, left, w * (0.24 + 0.21 * finish.spread - 0.52 * finish.release))
  }

  // The portrait controller owns jaw and eyelids after the skeleton is posed.
  if (!light) {
    const glance = 0.052 * Math.sin(clock * 2.9 + p.id * 2.1) + eyeBiasYaw * 0.35
    lookup._LEye.rotateY(glance)
    lookup._REye.rotateY(glance)
  }

  // Precompute rolled body axes for goalkeeper dive limbs (zero alloc).
  if (gk) {
    vBodyDown.copy(up).applyAxisAngle(dir, gkRoll).negate()
    vBodyLeft.copy(left).applyAxisAngle(dir, gkRoll)
    vDiveAxis.copy(left).multiplyScalar(diveSign)
    world(pelvis, vHipW)
  } else {
    vBodyDown.copy(up)
    vBodyLeft.copy(left)
    vDiveAxis.copy(left)
    vHipW.copy(live.at)
  }
  if (gk || anthem) world(lookup._Spine2, vChestW)
  else vChestW.copy(live.at)

  const clipLegs =
    light &&
    !gk &&
    !live.wall &&
    drive < 0.01 &&
    tackleLunge < 0.01 &&
    down < 0.01 &&
    w < 0.01 &&
    stop < 0.01 &&
    anthem < 0.01 &&
    headerEnv < 0.01 &&
    trapEnv < 0.01 &&
    kneeSlide < 0.01 &&
    celebJump < 0.01 &&
    !live.load

  // Compute leg parent (_Spine) world transform once and reuse for both legs (eliminates redundant ancestor walks).
  worldAndRot(feet[0].thigh.parent!, pPelvisW, pPelvisQ)

  if (clipLegs) {
    // Fast O(1) turf-clearance guard for distant mocap legs: lift pelvis just enough so neither
    // heel nor toe tip ever penetrates the grass without running 2-leg IK or stud-hull projection.
    let lift = 0
    for (let j = 0; j < feet.length; j++) {
      const f = feet[j]
      pThighW.copy(f.thigh.position).multiplyScalar(scale).applyQuaternion(pPelvisQ).add(pPelvisW)
      pIkHipQ.copy(pPelvisQ).multiply(f.thigh.quaternion)
      pCalfW.copy(f.calf.position).multiplyScalar(scale).applyQuaternion(pIkHipQ).add(pThighW)
      pIkCalfQ.copy(pIkHipQ).multiply(f.calf.quaternion)
      vCurr.copy(f.foot.position).multiplyScalar(scale).applyQuaternion(pIkCalfQ).add(pCalfW)
      pFootQ.copy(pIkCalfQ).multiply(f.foot.quaternion)
      pToeW.copy(f.toe.position).multiplyScalar(scale).applyQuaternion(pFootQ).add(vCurr)
      const safeAnkle = (-f.level + 0.024) * scale
      const safeToe = 0.068 * scale
      const needAnkle = safeAnkle - vCurr.y
      const needToe = safeToe - pToeW.y
      if (needAnkle > lift) lift = needAnkle
      if (needToe > lift) lift = needToe
    }
    if (lift > 0) {
      pelvis.position.y += lift / scale
      pPelvisW.y += lift
    }
  }

  const openRunGaitW =
    gk || live.wall
      ? 0
      : (1 - down) *
        (1 - drive) *
        (1 - w) *
        (1 - stop) *
        (1 - standWeight) *
        (1 - tackleLunge) *
        (1 - headerEnv) *
        (1 - trapEnv) *
        (1 - kneeSlide) *
        (1 - celebJump)

  // Solve legs (world-space anti-slide foot locking with smooth release) and arms for both sides.
  for (let j = 0; j < feet.length; j++) {
    const { s, foot, thigh, calf, toe, q, level, support: studs, occlusion } = feet[j]
    const sc = cache.sides[j]
    const side = j ? -1 : 1
    // For distant runners keep the mocap stride and omit contact solves and tiny foot shadows.
    if (clipLegs) {
      state.feet[j].locked = false
      state.feet[j].pivot = 0
      state.feet[j].releaseBlend = 0
      occlusion.visible = false
    } else {
      const cycle = phase + 0.5 * j
      const age = cycle - Math.round(cycle)
      const stanceHalf = T.MathUtils.lerp(
        T.MathUtils.clamp(0.195 - 0.0155 * effectiveSpeed, 0.068, 0.195),
        0.215,
        walk,
      )
      const rawPlanted = 1 - smooth((Math.abs(age) - stanceHalf) / (0.105 - 0.025 * sprint))
      const planted = Math.max(
        stop,
        standWeight,
        rawPlanted * (1 - 0.28 * shuffle),
        gkPoseBlend * gkReady,
      )

      // Direct forward kinematics from cached pelvis world transform (zero ancestor walks).
      pThighW.copy(thigh.position).multiplyScalar(scale).applyQuaternion(pPelvisQ).add(pPelvisW)
      pIkHipQ.copy(pPelvisQ).multiply(thigh.quaternion)
      pCalfW.copy(calf.position).multiplyScalar(scale).applyQuaternion(pIkHipQ).add(pThighW)
      pIkCalfQ.copy(pIkHipQ).multiply(calf.quaternion)
      vCurr.copy(foot.position).multiplyScalar(scale).applyQuaternion(pIkCalfQ).add(pCalfW)
      qNorm.copy(pIkCalfQ).multiply(foot.quaternion)
      // Redirect the swing along actual travel during cuts and defensive shuffles.
      // Preserve stance width so the feet do not cross on a sideways step.
      if (shuffle > 0.001) {
        const stride = (vCurr.x - live.at.x) * dir.x + (vCurr.z - live.at.z) * dir.z
        vCurr.addScaledVector(dir, -stride * shuffle).addScaledVector(travel, stride * shuffle)
        const lat = (vCurr.x - live.at.x) * left.x + (vCurr.z - live.at.z) * left.z
        vCurr.addScaledVector(left, side * Math.max(0, 0.075 * scale - side * lat) * shuffle)
      }
      // Match the position and velocity of the planted foot at both ends of swing.
      // A bent ankle clears the grass early, then presents the heel for contact.
      if (walking > 0.001) {
        const swingTime = clamp((loop01(cycle) - 0.2) / 0.6)
        const arc = Math.sin(Math.PI * swingTime)
        const swingPitch = 0.54 * Math.sin(2 * Math.PI * swingTime) * (1 - swingTime)
        const step = (smooth(swingTime) - loop01(cycle)) * strideLength
        vSwing
          .copy(live.at)
          .addScaledVector(left, side * (0.102 + arc * 0.023) * scale)
          .addScaledVector(travel, step * scale)
        vSwing.y =
          scale * (-level + arc * (0.102 - 0.061 * swingTime) + 0.055 * Math.max(0, swingPitch))
        vCurr.lerp(vSwing, walking)
        vCurr.y = Math.max(vCurr.y, vSwing.y * walking)
        qNorm.slerp(
          qAux1.setFromEuler(eAux.set(swingPitch, heading + side * 0.07, 0, 'YXZ')).multiply(q),
          walking,
        )
      }
      const sole = -scale * level + (live.wall ? live.at.y : 0)

      // Ideal analytical stance foot target (asymmetric outside plant widening on sharp cuts).
      const outsideCut = Math.sign(bank) === -side ? 0.115 : 0.048
      const baseWidth =
        0.102 +
        outsideCut * Math.abs(bank) +
        0.048 * brake +
        Math.max(0.068 * shuffle, 0.075 * jockeyEnv) +
        0.028 * alert
      const stanceWidth =
        T.MathUtils.lerp(
          T.MathUtils.lerp(baseWidth, 0.138 + 0.026 * alert + 0.065 * jockeyEnv, standWeight),
          0.235,
          gkReady * (1 - gkReach),
        ) * scale
      if (moveSpeed > 0.15) vUseVel.copy(moveVel)
      else vUseVel.copy(dir).multiplyScalar(effectiveSpeed)
      vIdeal
        .copy(live.at)
        .addScaledVector(left, side * stanceWidth)
        .addScaledVector(
          vUseVel,
          (-age / rate) *
            (1 - standWeight) *
            (1 - walk + walk * Math.min(1, (1.62 * scale * rate) / Math.max(0.01, moveSpeed))),
        )
        .addScaledVector(
          dir,
          (side * (live.wall ? 0.025 : 0.072 + 0.03 * alert) * standWeight +
            side * fallSide * 0.055 * jockeyEnv) *
            scale,
        )
      vIdeal.y = sole
      if (shuffle > 0.001) {
        const width = (vIdeal.x - live.at.x) * left.x + (vIdeal.z - live.at.z) * left.z
        vIdeal.addScaledVector(left, side * Math.max(0, 0.07 * scale - side * width) * shuffle)
      }

      // World-space foot locking with smooth swing-departure release prevents turf sliding & knee pops.
      const lock = state.feet[j]
      const canLock =
        !live.wall &&
        shuffle < 0.85 &&
        down < 0.01 &&
        drive < 0.08 &&
        tackleLunge < 0.08 &&
        headerEnv < 0.05 &&
        trapEnv < 0.08 &&
        kneeSlide < 0.05 &&
        celebJump < 0.05 &&
        w < 0.08 &&
        gkReach < 0.06 &&
        planted > 0.64
      const pivoting = canLock && standWeight > 0.62 && !gk && anthem < 0.05 && stop < 0.05
      if (!pivoting || !lock.locked) lock.pivot = 0
      if (canLock) {
        if (!lock.locked) {
          // Land smoothly near the clip's touch-down foot projection blended with ideal stride.
          const clipMix = 0.35 * (1 - walk) * (1 - shuffle * 0.65)
          const landX = T.MathUtils.lerp(vIdeal.x, vCurr.x, clipMix)
          const landZ = T.MathUtils.lerp(vIdeal.z, vCurr.z, clipMix)
          const dx = landX - live.at.x
          const dz = landZ - live.at.z
          const maxLandR = 0.48 * scale
          const landR = Math.hypot(dx, dz)
          const clampRatio = landR > maxLandR ? maxLandR / landR : 1
          lock.pos.set(live.at.x + dx * clampRatio, sole, live.at.z + dz * clampRatio)
          lock.yaw = heading
          lock.locked = true
          lock.releaseBlend = 0
        } else {
          lock.pos.y = sole
          const hipX = live.at.x + left.x * side * 0.09 * scale
          const hipZ = live.at.z + left.z * side * 0.09 * scale
          const dist = Math.hypot(lock.pos.x - hipX, lock.pos.z - hipZ)
          const delta = wrapAngle(heading - lock.yaw)
          // Step one boot at a time through a standing turn. Finish the step
          // even when steering stops, keeping the other boot planted.
          if (
            pivoting &&
            !state.feet[1 - j].pivot &&
            (lock.pivot || Math.abs(delta) > 0.36 || dist > 0.28 * scale)
          ) {
            const previous = lock.pivot
            const next = Math.min(1, previous + Math.max(0, dt) / 0.165)
            const pull = (smooth(next) - smooth(previous)) / Math.max(1e-5, 1 - smooth(previous))
            lock.pos.lerp(vIdeal, pull)
            lock.yaw = wrapAngle(lock.yaw + delta * pull)
            lock.pivot = next === 1 ? 0 : next
          } else if (dist > 0.56 * scale && dt > 0) {
            // Soft leash before leg nears full extension, preventing over-stretch pops.
            const pull = dampAlpha(dt, 0.065)
            lock.pos.lerp(vIdeal, pull)
            lock.yaw = wrapAngle(lock.yaw + delta * pull)
          }
        }
      } else {
        if (
          lock.locked &&
          (down >= 0.01 ||
            shuffle >= 0.85 ||
            planted < 0.46 ||
            drive >= 0.08 ||
            tackleLunge >= 0.08 ||
            headerEnv >= 0.05 ||
            trapEnv >= 0.08 ||
            kneeSlide >= 0.05 ||
            celebJump >= 0.05 ||
            gkReach >= 0.06 ||
            live.wall)
        ) {
          lock.releasePos.copy(lock.pos)
          lock.releaseYaw = lock.yaw
          lock.releaseBlend = 1
          lock.locked = false
        }
      }

      if (!lock.locked && lock.releaseBlend > 0 && dt > 0) {
        lock.releaseBlend = Math.max(0, lock.releaseBlend - dt / 0.115)
      }

      const standTarget = lock.locked ? lock.pos : vIdeal
      vDest.copy(vCurr).lerp(standTarget, planted)
      // Smoothly glide horizontal position & yaw out of the last locked foot anchor on unlock.
      const rb =
        !lock.locked && lock.releaseBlend > 0
          ? smooth(lock.releaseBlend) *
            (1 - down) *
            (1 - drive) *
            (1 - w) *
            (1 - gkReach) *
            (1 - tackleLunge) *
            (1 - headerEnv) *
            (1 - trapEnv) *
            (1 - kneeSlide) *
            (1 - celebJump)
          : 0
      if (rb > 0.001) {
        const horizKeep = rb * 0.68 * (1 - planted * 0.5)
        vDest.x = T.MathUtils.lerp(vDest.x, lock.releasePos.x, horizKeep)
        vDest.z = T.MathUtils.lerp(vDest.z, lock.releasePos.z, horizKeep)
      }

      // Smooth swing foot clearance lift (no boolean pops!).
      if (openRunGaitW > 0.001) {
        const lift = Math.sin(Math.PI * clamp((Math.abs(age) - stanceHalf) / (0.5 - stanceHalf)))
        const targetLiftY = sole + lift * (0.086 + 0.072 * sprint + 0.018 * burst) * scale
        vDest.y = Math.max(vDest.y, T.MathUtils.lerp(vDest.y, targetLiftY, openRunGaitW))
      }
      if (lock.pivot) vDest.y += 0.055 * scale * Math.sin(Math.PI * lock.pivot)

      // Heel-strike -> flat -> toe-off pitch, cut edge roll, and inverse toe dorsiflexion.
      computeFootRoll(
        age,
        moveSpeed,
        standWeight,
        Boolean(live.wall),
        bank,
        brake,
        walk,
        sprint,
        footRollOut,
      )
      let footPitch = footRollOut.pitch
      const footRoll = footRollOut.roll
      if (live.wall && live.at.y > 0.015) {
        const airborne = smooth(live.at.y / 0.11)
        footPitch = airborne * 0.41
        vDest.y += (0.037 * smooth((live.at.y - 0.16) / 0.15) - 0.034 * airborne) * scale
      }

      // A runner launching in a different direction pivots on the ball
      // of the foot. Don't let a stale foot lock twist the knee backwards.
      let stanceYaw = heading
      if (lock.locked || rb > 0.001) {
        const key = lock.locked ? 'yaw' : 'releaseYaw'
        const twist = T.MathUtils.clamp(wrapAngle(lock[key] - heading), -0.78, 0.78)
        lock[key] = heading + twist
        stanceYaw += twist * (lock.locked ? 1 : rb)
      }
      qFlat
        .setFromEuler(
          eAux.set(
            footPitch,
            stanceYaw + side * (0.075 * walking + 0.14 * standing + 0.06 * shuffle),
            footRoll,
            'YXZ',
          ),
        )
        .multiply(q)
      qFoot.copy(qNorm).slerp(qFlat, planted)

      // Standing tackle lunge leg & anchor foot.
      if (tackleLunge > 0.001) {
        const isLungeFoot = j === kickFootIdx
        vGoal
          .copy(live.at)
          .addScaledVector(dir, (isLungeFoot ? 0.54 : -0.26) * scale)
          .addScaledVector(left, side * (isLungeFoot ? 0.08 : 0.18) * scale)
        vGoal.y = isLungeFoot ? sole + 0.045 * scale : sole
        vDest.lerp(vGoal, tackleLunge)
        qAux1
          .setFromEuler(
            eAux.set(
              isLungeFoot ? -0.18 : 0.18,
              heading + (isLungeFoot ? side * 0.48 : side * 0.14),
              0,
              'YXZ',
            ),
          )
          .multiply(q)
        qFoot.slerp(qAux1, tackleLunge)
      }

      // Live kicking leg & firm plant foot (supports both left- and right-footed strikers!).
      if (drive > 0.001) {
        const swing = j === kickFootIdx
        vGoal
          .copy(live.at)
          .addScaledVector(dir, swing ? 0.56 + impactX + kickOut.swingFwd : kickOut.plantFwd)
          .addScaledVector(left, swing ? kickOut.swingLat : kickOut.plantLat)
        vGoal.y = swing ? kickOut.swingY : -level * scale
        // Through impact the stance boot stays on the turf as the hip
        // advances over it. Roll off the toe into the next running step.
        const pushOff = runThrough * smooth((k - 0.033) / 0.108)
        if (!swing && runThrough > 0) {
          const plantedTime = T.MathUtils.clamp(k, -0.034, 0.084)
          vGoal.addScaledVector(dir, (0.09 * scale - kickOut.plantFwd) * runThrough)
          vGoal.addScaledVector(moveVel, -plantedTime * runThrough)
          vGoal.y += 0.19 * scale * pushOff
        }
        vDest.lerp(vGoal, drive)
        qAux1
          .setFromEuler(
            eAux.set(
              swing ? kickOut.swingPitch : 0.62 * pushOff,
              heading + (swing ? kickOut.swingYaw : 0.06 * -kickSign),
              0,
              'YXZ',
            ),
          )
          .multiply(q)
        qFoot.slerp(qAux1, drive)
      }

      // First-touch trap cushion leg (lifts/withdraws proportionally to trapHeight on receiving leg).
      if (trapEnv > 0.001 && side === receiveSide) {
        if (footTrap > 0.001) {
          vGoal
            .copy(live.at)
            .addScaledVector(dir, (0.37 - 0.17 * cushion) * scale)
            .addScaledVector(left, side * 0.14 * scale)
          vGoal.y = sole + T.MathUtils.clamp(trapH * 0.62, 0.055, 0.42) * (1 - 0.54 * cushion) * scale
          vDest.lerp(vGoal, footTrap)
          qAux1.setFromEuler(eAux.set(-0.14, heading + side * 0.62, 0, 'YXZ')).multiply(q)
          qFoot.slerp(qAux1, footTrap)
        }
        if (thighTrap > 0.001) {
          vGoal
            .copy(live.at)
            .addScaledVector(dir, 0.22 * scale)
            .addScaledVector(left, side * 0.14 * scale)
          vGoal.y = sole + 0.37 * scale
          vDest.lerp(vGoal, thighTrap)
          qAux1.setFromEuler(eAux.set(0.42, heading + side * 0.18, 0, 'YXZ')).multiply(q)
          qFoot.slerp(qAux1, thighTrap)
        }
      }

      // Goalkeeper dive legs.
      vPole
        .set(Math.sin(stanceYaw), 0, Math.cos(stanceYaw))
        .lerp(dir, 1 - planted * 0.65)
        .addScaledVector(left, (gkReady > 0.5 ? 0.22 : 0.11 + 0.06 * shuffle + 0.06 * jockeyEnv) * side)
      if (thighTrap > 0.001 && j === kickFootIdx) {
        vPole.addScaledVector(up, 0.35 * thighTrap)
      }
      if (drive > 0.001 && j === kickFootIdx && kickOut.volleyLift > 0.001) {
        const volleyPoleW = drive * kickOut.volleyLift
        // Keep the knee ahead of the hip as the foot swings out to the side.
        vAux1
          .copy(up)
          .multiplyScalar(1.2)
          .addScaledVector(left, side * 0.3)
          .addScaledVector(dir, 0.65)
        vPole.lerp(vAux1, volleyPoleW)
      }
      if (gk && gkReach > 0.001) {
        const isLead = side === diveSign
        // Low collapses tuck the lead knee slightly more cleanly; high dives stretch longer.
        const legReach = isLead ? 0.7 + 0.06 * gkHigh : 0.84 + 0.06 * gkHigh
        vGoal
          .copy(vHipW)
          .addScaledVector(vBodyDown, legReach * scale)
          .addScaledVector(vBodyLeft, side * (isLead ? 0.11 : 0.22) * scale)
          .addScaledVector(dir, (isLead ? -0.15 : 0.06) * scale)
        vGoal.y = Math.max(vGoal.y, 0.095 * scale)
        // The trailing leg drives off the turf after the leading knee folds.
        const liftOff = isLead ? gkReach : smooth((gkReach - 0.16) / 0.84)
        vDest.lerp(vGoal, liftOff)
        qAux1
          .setFromEuler(eAux.set(0.72 * gkReach, heading, 0, 'YXZ'))
          .multiply(q)
          .premultiply(qAux2.setFromAxisAngle(dir, gkRoll * 0.85))
        qFoot.slerp(qAux1, liftOff)
        vPole.copy(dir).addScaledVector(vBodyLeft, side * 0.18)
      }

      // Aerial header legs: planted crouch-to-takeoff -> tucked airborne leap -> soft landing absorb.
      if (headerEnv > 0.001) {
        const isLeadJump = j === kickFootIdx
        const tuck = headerOut.tuck
        const stanceLoad = Math.max(headerOut.crouch, headerOut.landAbsorb) * headerEnv
        const legBlend = Math.max(tuck, stanceLoad * 0.72)
        vGoal
          .copy(live.at)
          .addScaledVector(dir, (isLeadJump ? 0.12 : -0.22) * tuck * scale)
          .addScaledVector(left, side * (0.14 + 0.03 * stanceLoad) * scale)
        vGoal.y = sole + headerJumpLift + (isLeadJump ? 0.18 : 0.12) * tuck * scale
        vDest.lerp(vGoal, legBlend)
        vPole.lerp(
          vAux1.copy(dir).addScaledVector(left, side * 0.18).addScaledVector(up, 0.25 * tuck),
          legBlend,
        )
        qAux1.setFromEuler(eAux.set(0.48 * tuck, heading + side * 0.08, 0, 'YXZ')).multiply(q)
        qFoot.slerp(qAux1, legBlend)
      }

      // Celebration style 3: grounded knee-slide legs (glides knees cleanly on grass with boots clearing turf).
      if (kneeSlide > 0.001) {
        vGoal
          .copy(live.at)
          .addScaledVector(dir, (-0.34 + (side > 0 ? 0.03 : -0.03)) * scale)
          .addScaledVector(left, side * 0.16 * scale)
        vGoal.y = 0.145 * scale
        vDest.lerp(vGoal, kneeSlide)
        vPole.lerp(
          vAux1.copy(dir).addScaledVector(left, side * 0.22).addScaledVector(up, -0.18),
          kneeSlide,
        )
        qAux1.setFromEuler(eAux.set(0.98 * kneeSlide, heading + side * 0.14, 0, 'YXZ')).multiply(q)
        qFoot.slerp(qAux1, kneeSlide)
      }

      // Celebration style 4: fist-pump triumph jump legs.
      if (celebJump > 0.001) {
        const isLeadJump = j === kickFootIdx
        vGoal
          .copy(live.at)
          .addScaledVector(dir, (isLeadJump ? 0.14 : -0.18) * celebJump * scale)
          .addScaledVector(left, side * 0.14 * scale)
        vGoal.y = sole + (0.31 + (isLeadJump ? 0.16 : 0.1)) * celebJump * scale
        vDest.lerp(vGoal, celebJump)
        qAux1.setFromEuler(eAux.set(0.45 * celebJump, heading + side * 0.1, 0, 'YXZ')).multiply(q)
        qFoot.slerp(qAux1, celebJump)
      }

      // Free kick approach handoff feet.
      if (finish && w > 0) {
        const f = finish.feet[j]
        vDest.lerp(f.goal, w)
        qAux1.setFromEuler(eAux.set(f.pitch, heading + f.yaw, 0, 'YXZ')).multiply(q)
        qFoot.slerp(qAux1, w)
      }

      vDest.y = Math.max(vDest.y, 0.091 * scale)
      let plantKnee = 0
      let kneeFloor = 0.084
      if (kneeSlide > 0.001 && grounded <= 0.001 && rising <= 0.001) {
        plantKnee = smooth((kneeSlide - 0.35) / 0.55)
        kneeFloor = Math.max(0.108 / scale, 0.106)
      }
      if (grounded > 0.001 || rising > 0.001) {
        const support = side !== fallSide
        vGoal
          .copy(live.at)
          .addScaledVector(left, side * (support ? 0.23 : 0.16) * scale)
          .addScaledVector(dir, (support ? -0.64 : -0.73) * scale)
        vGoal.y = (0.224 + (support ? 0.08 : 0) * (1 - push)) * scale
        vGoal2
          .copy(live.at)
          .addScaledVector(left, side * 0.18 * scale)
          .addScaledVector(dir, (support ? 0.31 : -0.45) * scale)
        vGoal2.y = sole + (support ? 0 : 0.122 * scale)
        plantKnee =
          smooth((fall - 0.13) / 0.09) * (support ? 1 - kneel : 1 - smooth((fall - 0.7) / 0.14))
        vDest.lerp(vGoal.lerp(vGoal2, kneel), grounded + rising)
        if (support) vDest.y += 0.084 * scale * Math.sin(Math.PI * kneel)
        vPole.addScaledVector(left, side * 0.95 * grounded).addScaledVector(up, -0.43 * grounded)
        const tuck = grounded * (1 - rising) + (support ? 0 : rising)
        qAux1.setFromEuler(eAux.set(1.08 * tuck, heading + side * 0.24, 0, 'YXZ')).multiply(q)
        qFoot.slerp(qAux1, grounded + rising)
      }
      if (slide > 0.001) {
        vGoal
          .copy(live.at)
          .addScaledVector(
            dir,
            (side === fallSide ? 0.68 + 0.12 * strike - 0.24 * pushUp : 0.31 - 0.29 * pushUp) *
              scale,
          )
          .addScaledVector(left, side * (side === fallSide ? 0.155 : 0.34) * scale)
        vGoal.y = (side === fallSide ? 0.12 + 0.047 * strike : 0.121) * scale
        vDest.lerp(vGoal, slide)
        vPole
          .lerp(up, slide)
          .addScaledVector(left, side * (side === fallSide ? 0.25 : 1.65) * slide)
        qAux1
          .setFromEuler(
            eAux.set(
              (side === fallSide ? -1.12 : -0.44) * (1 - pushUp),
              heading + side * 0.2,
              0,
              'YXZ',
            ),
          )
          .multiply(q)
        qFoot.slerp(qAux1, slide)
      }
      // Close-control & sprint dribbling foot guidance.
      if (
        hero &&
        live.watch &&
        !gk &&
        cheer < 0.01 &&
        drive < 0.01 &&
        down < 0.01 &&
        w < 0.01 &&
        tackleLunge < 0.01 &&
        headerEnv < 0.01 &&
        trapEnv < 0.01
      ) {
        const touchW = applyDribbleTouch(
          vDest,
          live.at,
          live.watch,
          dir,
          left,
          side,
          age,
          sole,
          scale,
          effectiveSpeed,
          vAux1,
          vAux2,
        )
        if (touchW > 0.01) {
          // Open the instep subtly toward the ball on the touch.
          qAux1
            .setFromEuler(eAux.set(-0.08, heading + side * 0.24, 0, 'YXZ'))
            .multiply(q)
          qFoot.slerp(qAux1, touchW * 0.65)
        }
      }
      if (vDest.y < 0.26 * scale) {
        let clearance = sole
        if (!light || kneeSlide > 0.001) {
          const qx = qFoot.x,
            qy = qFoot.y,
            qz = qFoot.z,
            qw = qFoot.w
          const ux = 2 * (qx * qy + qw * qz)
          const uy = 1 - 2 * (qx * qx + qz * qz)
          const uz = 2 * (qy * qz - qw * qx)
          let minDot = 0
          for (let si = 0; si < studs.length; si++) {
            const st = studs[si]
            const d = st.x * ux + st.y * uy + st.z * uz
            if (d < minDot) minDot = d
          }
          clearance = -minDot * scale
        }
        // Lift the sole before translating a planted foot into the next stride (smoothly gated!).
        if (openRunGaitW > 0.001) clearance += scale * 0.036 * (1 - rawPlanted) * openRunGaitW
        if (drive > 0.001 && j !== kickFootIdx && k < 0) {
          clearance += scale * 0.052 * Math.sin(Math.PI * drive)
        }
        if (vDest.y < clearance) vDest.y = clearance
      }

      const useSoftKnee = !fall && !slide && !live.wall && w < 0.01 && plantKnee === 0
      let solvedLeg = solveIKWithParent(
        thigh,
        calf,
        foot,
        pThighW,
        pPelvisQ,
        scale,
        sc.thighLen,
        sc.calfLen,
        vDest,
        vPole,
        plantKnee,
        !!fall,
        useSoftKnee,
        kneeFloor,
      )
      if (gk && gkReach > 0.01) {
        if (solvedLeg) qAux1.copy(pIkCalfQ).multiply(rest[sc.footIdx])
        else rot(calf, qAux1).multiply(rest[sc.footIdx])
        const angle = qAux1.angleTo(qFoot)
        if (angle > 0.76) qFoot.slerp(qAux1, (1 - 0.76 / angle) * smooth(gkReach / 0.42))
      }
      if (gk && gkReach > 0.01) {
        // The ankle limit can rotate the toe back into the ground.
        const qx = qFoot.x,
          qy = qFoot.y,
          qz = qFoot.z,
          qw = qFoot.w
        const ux = 2 * (qx * qy + qw * qz)
        const uy = 1 - 2 * (qx * qx + qz * qz)
        const uz = 2 * (qy * qz - qw * qx)
        let minDot = 0
        for (let si = 0; si < studs.length; si++) {
          const st = studs[si]
          const d = st.x * ux + st.y * uy + st.z * uz
          if (d < minDot) minDot = d
        }
        const floor = -minDot * scale
        if (solvedLeg) {
          vAnchor.copy(calf.position).multiplyScalar(scale).applyQuaternion(pIkHipQ).add(pStart)
          vAux1.copy(foot.position).multiplyScalar(scale).applyQuaternion(pIkCalfQ)
          vAnchor.add(vAux1)
        } else {
          world(foot, vAnchor)
        }
        if (vAnchor.y < floor - 0.001) {
          vDest.y = Math.max(vDest.y, floor)
          solvedLeg = solveIKWithParent(
            thigh,
            calf,
            foot,
            pThighW,
            pPelvisQ,
            scale,
            sc.thighLen,
            sc.calfLen,
            vDest,
            vPole,
            0,
            false,
            false,
          )
        }
      }
      if (solvedLeg) setWorldWithParent(foot, pIkCalfQ, qFoot, 1)
      else setWorld(foot, qFoot)
      toe.quaternion.slerp(
        rest[sc.toeIdx],
        gk && gkReach > 0.1 ? 1 : Math.max(planted * (1 - smooth((age - 0.05) / 0.14)), w, kneeSlide),
      )
      // Natural forefoot dorsiflexion as the heel peels off the grass at push-off.
      if (footRollOut.toeFlex > 0.01 && openRunGaitW > 0.01) {
        toe.rotateZ(footRollOut.toeFlex * planted * openRunGaitW)
      }

      if (light) {
        occlusion.visible = false
      } else {
        if (solvedLeg) {
          vAnchor.copy(calf.position).multiplyScalar(scale).applyQuaternion(pIkHipQ).add(pStart)
          vAux1.copy(foot.position).multiplyScalar(scale).applyQuaternion(pIkCalfQ)
          vAnchor.add(vAux1)
        } else {
          world(foot, vAnchor)
        }
        occlusion.position.copy(vAnchor).addScaledVector(dir, 0.065).y = 0.008
        occlusion.rotation.z = stanceYaw
        occlusion.material.opacity = 1 - smooth((vAnchor.y - 0.115) / 0.26)
        occlusion.visible = occlusion.material.opacity > 0.01
      }
    }

    // --- Arms & Hands ---
    const clavicle = sc.clavicle
    const upper = sc.upper
    const fore = sc.fore
    const hand = sc.hand
    const finger2 = sc.finger2
    let fistAmt = 0
    let handSpread = 0

    // 1. Free-kick wall protective stance (with subtle alive tension & jump tuck).
    if (live.wall && !stop) {
      const tuck = smooth(live.at.y / 0.25)
      world(pelvis, vGoal)
        .addScaledVector(dir, (0.205 + 0.028 * tuck + 0.031 * side) * scale)
        .addScaledVector(left, side * 0.076 * scale)
        .addScaledVector(up, (0.045 + side * 0.022) * scale)
      vPole.copy(left).multiplyScalar(side).addScaledVector(up, -0.74)
      solveIK(upper, fore, hand, vGoal, vPole, 0, true, false)
      vFingers.copy(up).negate().addScaledVector(left, -side * 0.35)
      vInward.copy(dir).negate()
      orientPalm(hand, vFingers, vInward, 1)
    } else if (!gk || gkReady < 0.99) {
      // 2. Natural fluid arms during running, turning, braking, jockeying & standing.
      const turnAmt = clamp(Math.abs(bank) * 3.1) * smooth(effectiveSpeed / 1.7)
      const flare =
        Math.max(turnAmt * 0.88, brake * 0.72, shuffle * 0.62, tackleLunge * 0.75) *
        (1 - drive) *
        (1 - cheer) *
        (1 - stop) *
        (1 - w)
      if (flare > (light ? 0.35 : 0.02)) {
        const outsideBonus = Math.sign(bank) === -side ? 1.3 : 0.76
        const armSwingPhase = Math.sin(strideAngle + (side > 0 ? 0 : Math.PI))
        turn(clavicle, dir, side * flare * 0.08 * outsideBonus)
        vAux1
          .copy(left)
          .multiplyScalar(side * (0.48 * outsideBonus + 0.14 * shuffle))
          .addScaledVector(up, -0.8 + 0.12 * brake)
          .addScaledVector(dir, 0.18 * armSwingPhase)
        aim(upper, fore, vAux1, flare * 0.48)
        vAux2
          .copy(left)
          .multiplyScalar(side * (0.24 + 0.16 * shuffle))
          .addScaledVector(up, -0.32 + 0.15 * brake)
          .addScaledVector(dir, 0.72 + 0.18 * armSwingPhase)
        aim(fore, hand, vAux2, flare * 0.4)
      }
      // Subtle punchier arm drive during explosive acceleration bursts.
      if (!light && burst > 0.08 && !cheer && !stop && !drive && !gk && down < 0.01) {
        const driveSwing = Math.sin(strideAngle + (side > 0 ? Math.PI : 0))
        vAux1
          .copy(left)
          .multiplyScalar(side * 0.24)
          .addScaledVector(up, -0.78 + 0.22 * Math.max(0, driveSwing))
          .addScaledVector(dir, 0.62 * driveSwing)
        aim(upper, fore, vAux1, burst * 0.28)
      }
      // Subtle athletic elbow softness when standing idle (alert ready arms when ball is close).
      if (!light && standWeight > 0.05 && !cheer && !stop && !drive && !gk) {
        const sway = 0.05 * Math.sin(clock * 1.65 + p.id + j * 1.4)
        vAux1
          .copy(left)
          .multiplyScalar(side * (0.12 + 0.12 * alert))
          .addScaledVector(up, -0.88 + 0.16 * alert)
          .addScaledVector(dir, 0.42 + 0.22 * alert + sway)
        aim(fore, hand, vAux1, standWeight * (0.28 + 0.16 * alert))
      }
      // Defensive jockey / contain wide balance arms for lateral agility.
      if (jockeyEnv > 0.01 && !cheer && !stop && !gk && down < 0.01) {
        turn(clavicle, dir, side * jockeyEnv * 0.07)
        vAux1
          .copy(left)
          .multiplyScalar(side * (0.68 + 0.12 * side * jockeyLead))
          .addScaledVector(up, -0.58 + 0.13 * side * jockeyLead)
          .addScaledVector(dir, 0.26 - 0.18 * side * jockeyLead)
        aim(upper, fore, vAux1, jockeyEnv * 0.72)
        vAux2
          .copy(left)
          .multiplyScalar(side * 0.34)
          .addScaledVector(up, -0.14)
          .addScaledVector(dir, 0.86)
        aim(fore, hand, vAux2, jockeyEnv * 0.72)
        handSpread = Math.max(handSpread, jockeyEnv * 0.65)
      }
      // Ball-shielding protective arm-bar on shieldSide (toward challenger), compact balance on far side.
      if (shieldEnv > 0.01 && !cheer && !stop && !gk && down < 0.01) {
        const armBarW = clamp(side * shieldSide) * shieldEnv
        const offArmW = clamp(-side * shieldSide) * shieldEnv
        if (armBarW > 0.005) {
          turn(clavicle, dir, side * armBarW * 0.14)
          vAux1
            .copy(left)
            .multiplyScalar(side * 0.94)
            .addScaledVector(up, -0.05)
            .addScaledVector(dir, -0.22)
          aim(upper, fore, vAux1, armBarW * 0.92)
          vAux2
            .copy(left)
            .multiplyScalar(side * 0.56)
            .addScaledVector(up, -0.04)
            .addScaledVector(dir, 0.58)
          aim(fore, hand, vAux2, armBarW * 0.92)
          handSpread = Math.max(handSpread, armBarW * 0.85)
        }
        if (offArmW > 0.005) {
          vAux1
            .copy(left)
            .multiplyScalar(side * 0.38)
            .addScaledVector(up, -0.72)
            .addScaledVector(dir, 0.42)
          aim(upper, fore, vAux1, offArmW * 0.55)
          vAux2
            .copy(left)
            .multiplyScalar(side * 0.18)
            .addScaledVector(up, -0.18)
            .addScaledVector(dir, 0.88)
          aim(fore, hand, vAux2, offArmW * 0.55)
        }
      }
      // First-touch trap open balance arms.
      if (trapEnv > 0.01 && !cheer && !stop && !gk && down < 0.01) {
        vAux1
          .copy(left)
          .multiplyScalar(side * (0.68 + 0.18 * chestTrap))
          .addScaledVector(up, -0.46 + 0.24 * chestTrap)
          .addScaledVector(dir, 0.24 - 0.18 * chestTrap)
        aim(upper, fore, vAux1, trapEnv * 0.78)
        vAux2
          .copy(left)
          .multiplyScalar(side * (0.44 + 0.26 * chestTrap))
          .addScaledVector(up, -0.05 + 0.28 * chestTrap)
          .addScaledVector(dir, 0.74 - 0.26 * chestTrap)
        aim(fore, hand, vAux2, trapEnv * 0.78)
        handSpread = Math.max(handSpread, trapEnv * 0.65)
      }
    }

    if (walking > 0.001 && !gk && !clipLegs) {
      const swing = side * Math.sin(strideAngle - 0.14) * Math.min(1, strideLength / 1.5)
      vAux1
        .copy(left)
        .multiplyScalar(side * 0.16)
        .addScaledVector(up, -1)
        .addScaledVector(dir, 0.39 * swing - 0.12)
      aim(upper, fore, vAux1, walking)
      vAux2
        .copy(left)
        .multiplyScalar(-side * 0.055)
        .addScaledVector(up, -1)
        .addScaledVector(dir, 0.44 * swing + 0.37)
      aim(fore, hand, vAux2, walking)
    }

    if (chase > 0.001) {
      // Pump the arms with the accelerating stride, then open the elbows
      // for balance just before the first touch.
      const pump = -side * Math.sin(strideAngle) * pursuit
      turn(upper, left, 0.22 * pump)
      turn(clavicle, dir, 0.1 * side * meet)
      if (meet > 0.001) {
        vAux1.copy(left).multiplyScalar(0.76 * side).addScaledVector(up, -0.62).addScaledVector(dir, -0.12)
        aim(upper, fore, vAux1, 0.58 * meet)
      }
    }
    if (coil > 0.001) {
      const balance = side === -kickSign
      turn(clavicle, dir, side * (balance ? 0.13 : 0.064) * coil)
      vAux1.copy(left).multiplyScalar(0.8 * side).addScaledVector(up, -0.62)
        .addScaledVector(dir, balance ? 0.68 : -0.59)
      aim(upper, fore, vAux1, (balance ? 0.75 : 0.48) * coil)
    }
    // 3. Kicking counter-balance arms (mirrored by kickSign, natural bent elbows & clavicle lift, volley lift!).
    if (drive > 0.001) {
      const reach = side * kickSign * (1.38 * follow - 0.94)
      const isCounterArm = side === -kickSign
      const vLift = kickOut.volleyLift * (isCounterArm ? 0.56 : 0.22)
      turn(clavicle, dir, side * drive * (0.06 + 0.08 * (isCounterArm ? 1 : 0.4) + 0.12 * vLift))
      vAux1
        .copy(left)
        .multiplyScalar(side * (0.74 + 0.12 * (isCounterArm ? 1 - follow : follow) + 0.22 * vLift))
        .addScaledVector(up, -0.54 + 0.12 * Math.max(0, reach) + 0.82 * vLift)
        .addScaledVector(dir, reach * (1 - 0.35 * vLift))
      aim(upper, fore, vAux1, drive)
      vAux2
        .copy(left)
        .multiplyScalar(-side * (0.14 - 0.54 * vLift))
        .addScaledVector(up, 0.32 + 0.14 * follow + 0.44 * vLift)
        .addScaledVector(dir, 0.79 + reach * 0.36 - 0.32 * vLift)
      aim(fore, hand, vAux2, drive)
    } else if (puntPrep > 0.001 && gk) {
      // Keeper gently opens guide hands ahead while dropping the ball onto the boot.
      vAux1
        .copy(left)
        .multiplyScalar(side * 0.38)
        .addScaledVector(up, -0.68)
        .addScaledVector(dir, 0.56)
      aim(upper, fore, vAux1, puntPrep * 0.65)
      vAux2
        .copy(left)
        .multiplyScalar(side * 0.12)
        .addScaledVector(up, -0.18)
        .addScaledVector(dir, 0.94)
      aim(fore, hand, vAux2, puntPrep * 0.65)
      handSpread = Math.max(handSpread, puntPrep * 0.8)
    }

    // 3b. Aerial header arms: crouch takeoff pump -> wide aerial balance -> snap -> soft landing.
    if (headerEnv > 0.001 && !gk) {
      const crouchArm = headerOut.crouch * headerEnv
      const airArm = headerOut.tuck
      turn(clavicle, dir, side * airArm * 0.15)
      vAux1
        .copy(left)
        .multiplyScalar(side * (0.52 + 0.4 * airArm))
        .addScaledVector(
          up,
          -0.55 * crouchArm + (0.06 + 0.14 * headerOut.windBack - 0.16 * headerOut.snap) * airArm,
        )
        .addScaledVector(dir, -0.34 * crouchArm - 0.26 * headerOut.windBack + 0.34 * headerOut.snap)
      aim(upper, fore, vAux1, headerEnv * (0.45 + 0.45 * airArm))
      vAux2
        .copy(left)
        .multiplyScalar(side * (0.32 + 0.32 * airArm))
        .addScaledVector(up, -0.26 * crouchArm + (-0.14 + 0.1 * headerOut.windBack) * airArm)
        .addScaledVector(dir, 0.42 + 0.32 * headerOut.snap)
      aim(fore, hand, vAux2, headerEnv * (0.42 + 0.43 * airArm))
      handSpread = Math.max(handSpread, airArm * 0.72)
    }

    // Keep the arms moving through the tracking shot.
    if (cheer > 0.001 && !gk) {
      // Remove alternating sprint arm swing before layering the celebration.
      clavicle.quaternion.slerp(rest[sc.clavicleIdx], cheer)
      upper.quaternion.slerp(rest[sc.upperIdx], cheer)
      fore.quaternion.slerp(rest[sc.foreIdx], cheer)
      hand.quaternion.slerp(rest[sc.handIdx], cheer)
      const reachUp =
        hero && style === 0 ? 1 - smooth((cTime - 0.85) / 0.46) * (0.74 - 0.26 * pumpCycle) : 0
      turn(clavicle, dir, side * cheer * (0.08 + 0.16 * reachUp))
      if (hero && style === 0) {
        // Both hands skyward, then pull the elbows down toward the ribs.
        const lift = reachUp
        vAux1.copy(left).multiplyScalar(side).addScaledVector(dir, 0.24)
        aim(upper, fore, vAux1, cheer * lift)
        vAux1
          .copy(left)
          .multiplyScalar(side * 0.48)
          .addScaledVector(up, 1.55 * lift - 0.74)
          .addScaledVector(dir, 0.24)
        aim(upper, fore, vAux1, cheer)
        vAux2
          .copy(up)
          .addScaledVector(dir, 0.55 - 0.43 * lift)
          .addScaledVector(left, -side * 0.16)
        aim(fore, hand, vAux2, cheer)
        fistAmt = cheer * (1 - 0.74 * lift)
      } else if (hero && style === 3) {
        // Style 3: Athletic knee-slide deceleration into wide-open arms roar!
        const roarWave = 0.16 * Math.sin(cTime * 4.2)
        vAux1
          .copy(left)
          .multiplyScalar(side * (0.82 + 0.16 * kneeSlide))
          .addScaledVector(up, 0.48 * (1 - kneeSlide) + (0.28 + roarWave) * kneeSlide)
          .addScaledVector(dir, 0.14 * (1 - kneeSlide) - 0.18 * kneeSlide)
        aim(upper, fore, vAux1, cheer)
        vAux2
          .copy(left)
          .multiplyScalar(side * (0.58 + 0.36 * kneeSlide))
          .addScaledVector(up, 0.62 * (1 - kneeSlide) + (0.34 + roarWave) * kneeSlide)
          .addScaledVector(dir, 0.18 * (1 - kneeSlide) - 0.12 * kneeSlide)
        aim(fore, hand, vAux2, cheer)
        fistAmt = cheer * (0.88 * kneeSlide + 0.45 * (1 - kneeSlide))
      } else if (hero && style === 4) {
        // Style 4: Fist-pump jump / explosive double-arm triumph!
        const sky = clamp(0.68 + 0.55 * celebJump + 0.22 * pumpCycle)
        vAux1.copy(left).multiplyScalar(side).addScaledVector(dir, 0.24)
        aim(upper, fore, vAux1, cheer * sky * 0.65)
        vAux1
          .copy(left)
          .multiplyScalar(side * (0.44 + 0.14 * celebJump))
          .addScaledVector(up, -0.35 + 1.55 * sky)
          .addScaledVector(dir, 0.26)
        aim(upper, fore, vAux1, cheer)
        vAux2
          .copy(left)
          .multiplyScalar(side * (0.14 * celebJump - 0.1 * (1 - celebJump)))
          .addScaledVector(up, 1.05 + 0.25 * celebJump)
          .addScaledVector(dir, 0.44 - 0.36 * sky)
        aim(fore, hand, vAux2, cheer)
        fistAmt = cheer * 0.96
      } else if (hero) {
        // Multi-beat hero celebration:
        // Beat 1 & 2 (0..1.65s): energetic fist pumps with the opposite arm extended
        // Beat 3 (>1.65s): transitions smoothly into triumphant wide-open airplane run!
        const openRun = style === 2 ? smooth(cTime / 0.4) : smooth((cTime - 1.65) / 0.45)
        const pump = 0.5 + 0.5 * Math.sin(cTime * rhythm - 0.6)
        if (side === (p.id % 2 ? 1 : -1)) {
          vAux1
            .copy(left)
            .multiplyScalar(side * (0.56 + 0.44 * openRun))
            .addScaledVector(up, -0.25 + 1.05 * pump * (1 - openRun) + 0.35 * openRun)
            .addScaledVector(dir, 0.48 * (1 - openRun) + 0.08 * openRun)
          vAux2
            .copy(left)
            .multiplyScalar(side * (-0.18 * (1 - openRun) + 0.95 * openRun))
            .addScaledVector(up, 0.88 * (1 - openRun) + 0.32 * openRun)
            .addScaledVector(dir, (0.58 - 0.76 * pump) * (1 - openRun) + 0.05 * openRun)
          aim(upper, fore, vAux1, cheer)
          aim(fore, hand, vAux2, cheer)
          vAux3.subVectors(world(hand, vAux3), world(fore, vAux4))
          aim(hand, finger2, vAux3, cheer)
          fistAmt = cheer * (1 - openRun * 0.7)
        } else {
          const lift = 0.12 + 0.24 * Math.sin(cTime * 4.5) + 0.25 * openRun
          vAux1
            .copy(left)
            .multiplyScalar(side * (0.88 + 0.16 * openRun))
            .addScaledVector(up, lift)
            .addScaledVector(dir, -0.14 + 0.22 * Math.sin(cTime * 4.5))
          aim(upper, fore, vAux1, cheer)
          vAux2
            .copy(left)
            .multiplyScalar(side * (0.72 + 0.26 * openRun))
            .addScaledVector(up, lift + 0.28)
            .addScaledVector(dir, 0.28 * (1 - openRun))
          aim(fore, hand, vAux2, cheer)
          fistAmt = cheer * 0.35 * (1 - openRun)
        }
      } else {
        // Teammates: 4 distinct celebration styles by player ID so 11v11 teammates don't clone!
        const mateStyle = Math.abs(p.id) % 4
        const wave = Math.sin(cTime * rhythm + p.id * 1.3 + j * 0.5)
        if (mateStyle === 0) {
          // Double-arm high V fist pumps!
          vAux1
            .copy(left)
            .multiplyScalar(side * 0.62)
            .addScaledVector(up, 0.52 + 0.34 * wave)
            .addScaledVector(dir, 0.36)
          aim(upper, fore, vAux1, cheer)
          vAux2
            .copy(left)
            .multiplyScalar(side * 0.28)
            .addScaledVector(up, 0.92)
            .addScaledVector(dir, 0.18 - 0.24 * wave)
          aim(fore, hand, vAux2, cheer)
          fistAmt = cheer * 0.9
        } else if (mateStyle === 1) {
          // Single-arm emphatic pump + dynamic balance arm
          const mainSide = p.id % 2 ? -1 : 1
          if (side === mainSide) {
            vAux1
              .copy(left)
              .multiplyScalar(side * 0.58)
              .addScaledVector(up, 0.32 + 0.48 * wave)
              .addScaledVector(dir, 0.44)
            aim(upper, fore, vAux1, cheer)
            vAux2
              .copy(left)
              .multiplyScalar(-side * 0.12)
              .addScaledVector(up, 0.95)
              .addScaledVector(dir, 0.34 - 0.42 * wave)
            aim(fore, hand, vAux2, cheer)
            fistAmt = cheer * 0.95
          } else {
            vAux1
              .copy(left)
              .multiplyScalar(side * 0.65)
              .addScaledVector(up, -0.35 + 0.15 * wave)
              .addScaledVector(dir, -0.18)
            aim(upper, fore, vAux1, cheer * 0.65)
            vAux2
              .copy(left)
              .multiplyScalar(side * 0.42)
              .addScaledVector(up, 0.12)
              .addScaledVector(dir, 0.62)
            aim(fore, hand, vAux2, cheer * 0.65)
          }
        } else if (mateStyle === 2) {
          // Wide soaring airplane celebration!
          const wingRoll = 0.22 * Math.sin(cTime * 4.2 + p.id) * side
          vAux1
            .copy(left)
            .multiplyScalar(side * 0.98)
            .addScaledVector(up, 0.16 + wingRoll)
            .addScaledVector(dir, -0.12)
          aim(upper, fore, vAux1, cheer)
          vAux2
            .copy(left)
            .multiplyScalar(side * 0.96)
            .addScaledVector(up, 0.22 + wingRoll)
            .addScaledVector(dir, 0.04)
          aim(fore, hand, vAux2, cheer)
        } else {
          // Joyful low double fist-pull pump at chest height!
          const pull = 0.5 + 0.5 * Math.sin(cTime * (rhythm * 0.92) + p.id)
          vAux1
            .copy(left)
            .multiplyScalar(side * (0.48 + 0.14 * pull))
            .addScaledVector(up, -0.45 + 0.28 * pull)
            .addScaledVector(dir, 0.45 - 0.24 * pull)
          aim(upper, fore, vAux1, cheer)
          vAux2
            .copy(left)
            .multiplyScalar(-side * 0.24)
            .addScaledVector(up, 0.62 + 0.26 * pull)
            .addScaledVector(dir, 0.66 - 0.34 * pull)
          aim(fore, hand, vAux2, cheer)
          fistAmt = cheer * 0.92
        }
      }
    }

    // Turn toward the stand and cup the near ear after the first two fist pumps.
    if (listen > 0.001 && side === fallSide && !gk) {
      rot(lookup._Head, qHeadDelta).multiply(cache.headRestInv)
      vGoal
        .set(side * 0.176, 0.033, -0.021)
        .applyQuaternion(qHeadDelta)
        .multiplyScalar(scale)
        .add(vHeadW)
      vPole.copy(up).negate().addScaledVector(dir, 0.39).addScaledVector(left, side * 0.55)
      solveBlendedArmIK(upper, fore, hand, vGoal, vPole, listen, true)
      vFingers.set(0, 1, 0.12).applyQuaternion(qHeadDelta)
      vInward.set(-side, 0, 0).applyQuaternion(qHeadDelta)
      orientPalm(hand, vFingers, vInward, listen)
      fistAmt *= 1 - listen
      handSpread = listen
    }

    // 5. Defeat slump variations (hands-on-hips, hands-on-knees, head-drop heavy arms).
    if (stop > 0.001) {
      if (defeatVariant === 1) {
        world(thigh, vGoal)
          .lerp(world(calf, vAux1), 0.72)
          .addScaledVector(left, side * 0.04 * scale)
          .addScaledVector(up, 0.075 * scale)
          .addScaledVector(dir, 0.045 * scale)
        vPole.copy(left).multiplyScalar(side).addScaledVector(dir, -0.52)
        solveBlendedArmIK(upper, fore, hand, vGoal, vPole, stop)
        vAux1.copy(up).negate().addScaledVector(dir, 0.45)
        aim(hand, finger2, vAux1, stop)
      } else if (defeatVariant === 2) {
        turn(clavicle, dir, -side * 0.08 * stop)
        vAux1
          .copy(left)
          .multiplyScalar(side * 0.18)
          .addScaledVector(up, -0.96)
          .addScaledVector(dir, 0.22)
        aim(upper, fore, vAux1, stop * 0.85)
        vAux2
          .copy(left)
          .multiplyScalar(-side * 0.08)
          .addScaledVector(up, -0.92)
          .addScaledVector(dir, 0.36)
        aim(fore, hand, vAux2, stop * 0.85)
      } else {
        world(thigh, vGoal)
          .addScaledVector(left, side * 0.095 * scale)
          .addScaledVector(up, 0.092 * scale)
          .addScaledVector(dir, 0.068 * scale)
        vPole.copy(left).multiplyScalar(side).addScaledVector(dir, -0.68)
        solveBlendedArmIK(upper, fore, hand, vGoal, vPole, stop)
        vAux1.copy(up).negate().addScaledVector(dir, 0.34)
        aim(hand, finger2, vAux1, stop)
      }
    }

    // 5b. Near-miss / woodwork / big-save frustrated palms-up exasperation.
    if (frustEnv > 0.001 && !gk && expression < 0.05) {
      const fPulse = 0.5 + 0.5 * Math.sin(clock * 4.8 + p.id + side * 0.35)
      applyGesture(
        clavicle,
        upper,
        fore,
        hand,
        finger2,
        dir,
        left,
        side,
        signal,
        0.72,
        -0.22 + 0.28 * fPulse,
        0.34,
        0.36,
        0.48 + 0.24 * fPulse,
        0.62,
        frustEnv * 0.85,
      )
      handSpread = Math.max(handSpread, frustEnv * 0.82)
      vFingers.subVectors(world(hand, vAux3), world(fore, vAux4))
      orientPalm(hand, vFingers, up, frustEnv * 0.8)
    }

    // 6. Goalkeeper ready stance & diving reach arms (preserves challengeKeeper.ts glove reach!).
    if (gk && gkReady > 0.001) {
      const breathHand = (0.012 + 0.01 * gkAlert) * Math.sin(clock * 5.2 + p.id) * (1 - gkReach)
      vGoal
        .copy(live.at)
        .addScaledVector(left, side * (0.305 + 0.025 * gkLow + side * shift * 0.02) * scale)
        .addScaledVector(dir, (0.3 + 0.02 * gkAlert) * scale)
        .addScaledVector(
          up,
          (0.97 - 0.14 * gkLow + 0.16 * gkHigh + 0.022 * gkAlert + side * shift * 0.023) * scale +
            breathHand,
        )

      world(upper, vShoulder)
      vGoal
        .sub(vShoulder)
        .clampLength(0, 0.49 * scale)
        .add(vShoulder)
      const isLeadArm = side === diveSign
      const catchHeight = Math.max(0.16, gkTargetH)
      vGoal2
        .copy(vChestW)
        .addScaledVector(vDiveAxis, (0.72 - 0.27 * gkHigh + (isLeadArm ? 0.062 : 0.012)) * scale)
        .addScaledVector(dir, (isLeadArm ? 0.26 : 0.33) * scale)
      vGoal2.y =
        T.MathUtils.lerp(vChestW.y, catchHeight, 0.96) + (isLeadArm ? -0.055 : 0.14) * scale
      vGoal2.y = Math.max(vGoal2.y, 0.14)

      const reach = 1 - (1 - gkReach) ** (isLeadArm ? 1.48 : 1.18)
      vGoal.lerp(vGoal2, reach)
      vPole
        .copy(left)
        .multiplyScalar(side * 0.54)
        .addScaledVector(up, -0.82)
        .addScaledVector(dir, -0.37)
      if (isLeadArm) {
        vAux1.copy(vBodyLeft).multiplyScalar(side * 0.42).addScaledVector(dir, -0.36)
      } else {
        // Keep the trailing elbow sweeping smoothly outward/downward-to-lateral instead of flipping 180 deg.
        vAux1
          .copy(vBodyLeft)
          .multiplyScalar(side * 0.86)
          .addScaledVector(dir, 0.28)
          .addScaledVector(up, -0.26)
      }
      vPole.lerp(vAux1, gkReach)
      const support = isLeadArm ? brace * (1 - grip) : 0
      if (support > 0.001) {
        vAux2.copy(vShoulder).addScaledVector(dir, 0.16)
        vAux2.y = Math.max(0.045, vShoulder.y - 0.46 * scale)
        vGoal.lerp(vAux2, support)
      }
      solveBlendedArmIK(upper, fore, hand, vGoal, vPole, gkReady, true)
      vFingers.subVectors(world(hand, vAux3), world(fore, vAux4)).normalize()
      vFingers.lerp(dir, 0.38 * (1 - gkReach) + 0.36 * support)
      vInward
        .copy(vBodyLeft)
        .multiplyScalar(-side)
        .addScaledVector(dir, isLeadArm ? 0.8 + 1.5 * gkReach : 0.22 + 0.95 * gkReach * gkReach)
        .lerp(vAux2.copy(up).negate(), support)
      orientPalm(hand, vFingers, vInward, gkReady)
      handSpread = gkReady
      fistAmt = 0
    }

    if (gk && grip > 0.001 && !anthem) {
      // Wrap the gloves around the lower sides of the ball. Use the rolled
      // shoulder axis so a diving keeper can secure it while getting up.
      if (live.ballTarget) vAux1.copy(live.ballTarget)
      else vAux1.copy(vChestW).addScaledVector(dir, 0.31 * scale)
      vGoal
        .copy(vAux1)
        .addScaledVector(vBodyLeft, side * 0.145)
        .addScaledVector(dir, -0.076)
        .addScaledVector(vBodyDown, 0.046)
      vPole
        .copy(vBodyLeft)
        .multiplyScalar(side * 0.78)
        .addScaledVector(vBodyDown, 0.94)
        .addScaledVector(dir, -0.45)
      solveBlendedArmIK(upper, fore, hand, vGoal, vPole, grip, true)
      vFingers.copy(dir).addScaledVector(vBodyDown, -0.4)
      const lower = smooth((vChestW.y - vAux1.y - 0.22) / 0.32)
      vFingers.lerp(vAux2.subVectors(world(hand, vAux3), world(fore, vAux4)).normalize(), 0.68 * lower)
      vInward.copy(vBodyLeft).multiplyScalar(-side).addScaledVector(vBodyDown, -0.25)
      orientPalm(hand, vFingers, vInward, grip)
      handSpread = grip
    }

    // Goalkeeper short distribution throw (continuous right-arm cocking -> sling release -> follow-through).
    if (tossing > 0.001) {
      const isThrowArm = side === -1
      const arcLift = Math.sin(Math.PI * tossArc)
      world(upper, vShoulder)
      if (isThrowArm) {
        turn(clavicle, dir, side * tossing * (0.06 + 0.14 * arcLift))
        const fwd = T.MathUtils.lerp(-0.32, 0.52, tossArc)
        const liftY = T.MathUtils.lerp(0.05, 0.08, tossArc) + 0.34 * arcLift
        const lat = T.MathUtils.lerp(0.32, -0.02, tossArc) + 0.12 * arcLift
        vGoal
          .copy(vShoulder)
          .addScaledVector(dir, fwd * scale)
          .addScaledVector(up, liftY * scale)
          .addScaledVector(left, side * lat * scale)
        vPole
          .copy(left)
          .multiplyScalar(side * (0.72 - 0.34 * tossArc))
          .addScaledVector(up, -0.35 + 0.42 * arcLift)
          .addScaledVector(dir, -0.45 + 0.35 * tossArc)
        solveBlendedArmIK(upper, fore, hand, vGoal, vPole, tossing, true)
        vFingers
          .copy(dir)
          .multiplyScalar(T.MathUtils.lerp(-0.35, 0.92, tossArc))
          .addScaledVector(up, T.MathUtils.lerp(0.68, 0.14, tossArc) + 0.2 * arcLift)
          .addScaledVector(left, side * 0.36 * (1 - tossArc))
        vInward
          .copy(left)
          .multiplyScalar(-side * 0.55)
          .addScaledVector(dir, 0.65 + 0.25 * tossArc)
          .addScaledVector(up, 0.42 - 0.26 * tossArc)
        orientPalm(hand, vFingers, vInward, tossing)
      } else {
        const fwd = T.MathUtils.lerp(0.42, 0.16, tossArc)
        const liftY = T.MathUtils.lerp(-0.04, -0.26, tossArc)
        const lat = T.MathUtils.lerp(0.18, 0.34, tossArc)
        vGoal
          .copy(vShoulder)
          .addScaledVector(dir, fwd * scale)
          .addScaledVector(up, liftY * scale)
          .addScaledVector(left, side * lat * scale)
        vPole
          .copy(left)
          .multiplyScalar(side * 0.58)
          .addScaledVector(up, -0.78)
          .addScaledVector(dir, -0.24)
        const offW = tossing * 0.78
        solveBlendedArmIK(upper, fore, hand, vGoal, vPole, offW, true)
        vFingers.copy(dir).addScaledVector(up, -0.1)
        vInward.copy(left).multiplyScalar(-side).addScaledVector(up, 0.22)
        orientPalm(hand, vFingers, vInward, offW)
      }
      handSpread = Math.max(handSpread, tossing)
    }

    // 7. Free kick approach handoff arms.
    if (finish && w > 0) {
      const { drive: fDrive, lift, curl } = finish
      const swing = -side * fDrive
      vAux1
        .copy(left)
        .multiplyScalar(side * (0.22 + lift * 0.97))
        .addScaledVector(up, -1 + lift + 0.19 * side * lift)
        .addScaledVector(dir, swing - 0.21)
      aim(upper, fore, vAux1, w)
      vAux2
        .copy(left)
        .multiplyScalar(side * (0.04 + lift * 0.88))
        .addScaledVector(up, curl * 0.82 + 0.29 * swing - 0.24 - lift * 0.57)
        .addScaledVector(dir, 0.87 + swing * 0.94)
      aim(fore, hand, vAux2, w)
    }

    if (throwWeight > 0.001) {
      // Palms peel away after release and the elbows drop ahead of recovery.
      const peel = smooth(throwing / 0.17)
      throwCenter(vAux1, live.at, dir, scale, throwing)
      vGoal
        .copy(vAux1)
        .addScaledVector(left, side * (0.136 + 0.18 * peel))
        .addScaledVector(up, -0.112 + 0.03 * release - 0.29 * peel)
        .addScaledVector(dir, -0.07 * release)
      vPole.copy(left).multiplyScalar(side).addScaledVector(up, 0.42 - 0.76 * release)
      solveBlendedArmIK(upper, fore, hand, vGoal, vPole, throwWeight)
      vFingers.copy(up).addScaledVector(dir, 0.12 + release + 1.4 * peel)
      vInward.copy(left).multiplyScalar(-side)
      orientPalm(hand, vFingers, vInward, throwWeight)
      handSpread = throwWeight
    }

    if (expression > 0.001) {
      const main = side === fallSide
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.4 + side * 0.48 + p.id * 0.8)
      switch (acting) {
        case 'appeal': {
          const settle = smooth((elapsed - 0.92) / 0.86)
          const lift = main
            ? 0.8 + 0.16 * pulse - 0.75 * settle
            : 0.16 + 0.45 * beat + 0.18 * emphasis - 0.98 * settle
          applyGesture(
            clavicle,
            upper,
            fore,
            hand,
            finger2,
            dir,
            left,
            side,
            signal,
            0.65,
            lift,
            0.36,
            0.11,
            0.91 - 0.55 * settle,
            0.28 + 0.55 * settle + 0.2 * pulse,
            expression,
          )
          handSpread = expression
          vFingers.subVectors(world(hand, vAux3), world(fore, vAux4))
          vInward.copy(left).multiplyScalar(-side).addScaledVector(dir, 0.8)
          orientPalm(hand, vFingers, vInward, expression)
          break
        }
        case 'protest':
          applyGesture(
            clavicle,
            upper,
            fore,
            hand,
            finger2,
            dir,
            left,
            side,
            signal,
            0.58 + 0.27 * emphasis,
            -0.74 + 0.35 * pulse,
            0.39,
            0.26 - 0.46 * pulse,
            0.18 + 0.52 * pulse + 0.26 * emphasis,
            0.82,
            expression,
          )
          handSpread = expression
          vFingers.subVectors(world(hand, vAux3), world(fore, vAux4))
          orientPalm(hand, vFingers, up, expression)
          break
        case 'calm':
          applyGesture(
            clavicle,
            upper,
            fore,
            hand,
            finger2,
            dir,
            left,
            side,
            signal,
            0.42,
            -0.65 - 0.12 * pulse,
            0.45,
            0.15,
            -0.15 - 0.28 * beat,
            0.92,
            expression,
          )
          handSpread = expression
          vFingers.copy(dir).addScaledVector(up, -0.12 * beat)
          vInward.copy(up).negate()
          orientPalm(hand, vFingers, vInward, expression)
          break
        case 'warn':
          if (side === 1) {
            applyGesture(
              clavicle,
              upper,
              fore,
              hand,
              finger2,
              dir,
              left,
              side,
              signal,
              0.24,
              -0.64 + 0.29 * beat,
              0.66,
              -0.05,
              0.52 + 0.42 * pulse,
              0.63,
              expression,
            )
            handSpread = expression
            fistAmt = 0.6 * expression
          } else {
            const warnAmt = expression * (1 - signal)
            applyGesture(
              clavicle,
              upper,
              fore,
              hand,
              finger2,
              dir,
              left,
              side,
              signal,
              0.31,
              -0.97,
              -0.21,
              -0.18,
              -0.72,
              0.43,
              warnAmt,
            )
            handSpread = warnAmt
          }
          break
        case 'dismiss':
          if (side === 1) {
            applyGesture(
              clavicle,
              upper,
              fore,
              hand,
              finger2,
              dir,
              left,
              side,
              signal,
              0.89,
              0.13 + 0.09 * emphasis,
              0.42,
              0.72,
              0.18,
              0.72,
              expression,
            )
            handSpread = expression
            fistAmt = 0.88 * expression
          }
          break
        case 'hurt':
          if (main) {
            world(thigh, vGoal)
              .lerp(world(calf, vAux1), 0.2)
              .addScaledVector(left, side * 0.06 * scale)
              .addScaledVector(dir, 0.085 * scale)
            vPole.copy(left).multiplyScalar(side).addScaledVector(dir, -0.48)
            solveBlendedArmIK(upper, fore, hand, vGoal, vPole, expression)
            vAux2.copy(up).negate()
            aim(hand, finger2, vAux2, expression)
          } else {
            applyGesture(
              clavicle,
              upper,
              fore,
              hand,
              finger2,
              dir,
              left,
              side,
              signal,
              0.44,
              -0.87,
              -0.33,
              -0.31,
              -0.68,
              0.61,
              expression,
            )
            handSpread = expression
          }
          break
        case 'disbelief': {
          rot(lookup._Head, qHeadDelta).multiply(cache.headRestInv)
          vGoal
            .set(side * 0.153, 0.164, 0.02)
            .applyQuaternion(qHeadDelta)
            .multiplyScalar(scale)
            .add(vHeadW)
          vPole
            .copy(left)
            .multiplyScalar(side)
            .addScaledVector(dir, 0.64 + 0.28 * beat)
          solveBlendedArmIK(upper, fore, hand, vGoal, vPole, expression, true)
          vFingers.set(-side * 0.43, 0.79, -0.12).applyQuaternion(qHeadDelta)
          vInward.set(-side, -0.5, 0).applyQuaternion(qHeadDelta)
          orientPalm(hand, vFingers, vInward, expression)
          break
        }
      }
    }
    if (stumble > 0.001) {
      applyGesture(
        clavicle,
        upper,
        fore,
        hand,
        finger2,
        dir,
        left,
        side,
        signal,
        0.86,
        0.02,
        0.46,
        0.31,
        0.18,
        0.88,
        stumble,
      )
      handSpread = stumble
    }
    const contact =
      smooth((fall - 0.106) / 0.104) *
      (1 - smooth((fall - (side === fallSide ? 0.49 : 0.46)) / 0.14))
    const palmDown = smooth(contact / 0.52)
    if (contact > 0.001) {
      // The palms touch ahead of the shoulders, with the elbows folding
      // outwards and back as the torso absorbs the impact.
      vGoal
        .copy(live.at)
        .addScaledVector(left, (side * 0.285 + fallSide * 0.035) * scale)
        .addScaledVector(dir, (side === fallSide ? 0.6 : 0.58) * scale)
      vGoal.y = (0.034 + 0.14 * (1 - contact)) * scale
      world(upper, vShoulder)
      const reach = scale * (fore.position.length() + hand.position.length() - 0.009)
      // Keep the horizontal anchor fixed. Once beyond reach, lift the
      // hand off the turf rather than dragging it back underneath the chest.
      const dx = vShoulder.x - vGoal.x
      const dz = vShoulder.z - vGoal.z
      vGoal.y = Math.max(
        vGoal.y,
        vShoulder.y - Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz)),
      )
      vPole.copy(left).multiplyScalar(side * 0.56).addScaledVector(dir, -1)
      solveBlendedArmIK(upper, fore, hand, vGoal, vPole, contact, true)
      // In this skeleton X points down the fingers and Y out of the palm.
      // Constrain both axes so the palms cannot turn upwards on contact.
      fore.rotateX(-side * 0.48 * contact)
      setWorld(
        hand,
        qAux1.setFromEuler(eAux.set(Math.PI, heading - Math.PI / 2 - side * 0.07, 0, 'YXZ')),
        palmDown,
      )
      handSpread = contact
    } else if (rising > 0.001 && side !== fallSide) {
      const prop = smooth((fall - 0.63) / 0.09) * rising
      world(thigh, vGoal)
        .lerp(world(calf, vAux1), 0.73)
        .addScaledVector(up, 0.096 * scale)
      vPole.copy(left).multiplyScalar(side).addScaledVector(dir, -0.6)
      solveBlendedArmIK(upper, fore, hand, vGoal, vPole, prop)
      vAux2.copy(dir).addScaledVector(up, -0.56)
      aim(hand, finger2, vAux2, prop)
    } else if (slide > 0.001) {
      const braceArm = side === fallSide
      if (!braceArm) {
        applyGesture(
          clavicle,
          upper,
          fore,
          hand,
          finger2,
          dir,
          left,
          side,
          signal,
          0.91,
          0.05 + 0.32 * strike,
          0.24,
          0.61,
          0.46,
          0.59,
          slide,
        )
        handSpread = slide
      } else {
        vGoal
          .copy(live.at)
          .addScaledVector(left, side * 0.38 * scale)
          .addScaledVector(dir, -0.34 * scale)
        vGoal.y = (0.034 + 0.12 * pushUp) * scale
        vPole
          .copy(left)
          .multiplyScalar(side)
          .addScaledVector(dir, -0.64)
          .addScaledVector(up, 0.36)
        solveBlendedArmIK(upper, fore, hand, vGoal, vPole, slide)
        setWorld(
          hand,
          qAux1.setFromEuler(eAux.set(Math.PI, heading - Math.PI / 2 + side * 1.25, 0, 'YXZ')),
          slide,
        )
        handSpread = slide
      }
    }
    if (side === -1 && anthem > 0.001) {
      vGoal
        .copy(vChestW)
        .addScaledVector(left, 0.025 * scale)
        .addScaledVector(dir, 0.204 * scale)
        .addScaledVector(up, 0.055 * scale)
      vPole.copy(up).multiplyScalar(-0.8).addScaledVector(left, -0.55).addScaledVector(dir, 0.55)
      solveBlendedArmIK(upper, fore, hand, vGoal, vPole, anthem, true)
      vFingers.copy(left).addScaledVector(up, 0.35).addScaledVector(dir, -0.07)
      vInward.copy(dir).negate()
      orientPalm(hand, vFingers, vInward, anthem)
    }
    if (side === -1 && signal > 0.001) {
      applyGesture(
        clavicle,
        upper,
        fore,
        hand,
        finger2,
        dir,
        left,
        side,
        signal,
        0.25,
        1,
        0.18,
        -0.045,
        1,
        0.08,
        signal,
      )
      handSpread = signal
      // Rotate through the forearm so the face of the wrist-mounted card
      // stays visible to the player being cautioned.
      turn(fore, up, -0.54 * signal)
      aim(hand, finger2, up, signal)
      fistAmt = 0.48 * signal
    }
    if (light) continue
    // Finger articulation (relaxed curve, clenched fist on celebrations, open catching gloves for keepers).
    const baseCurl = gk && gkReach > 0.35 ? 0.02 : handSpread > 0.5 ? 0.12 : 0.06
    const flat = Math.max(palmDown, side === fallSide ? slide : 0)
    for (let fIdx = 0; fIdx < 4; fIdx++) {
      if (side === 1 && expression > 0.001 && fIdx === 0 && (acting === 'warn' || acting === 'dismiss'))
        continue
      const [f0, f1, f2] = sc.fingers[fIdx]
      f0.rotateZ(baseCurl + 0.76 * fistAmt)
      f1.rotateZ(baseCurl * 1.4 + 0.92 * fistAmt)
      f2.rotateZ(baseCurl * 1.2 + 0.54 * fistAmt)
      if (flat > 0.001) {
        f0.quaternion.slerp(
          qAux1.setFromEuler(eAux.set(0, -side * (fIdx - 1) * 0.055, 0.095, 'YXZ')),
          flat,
        )
        f1.quaternion.slerp(qAux1.identity(), flat)
        f2.quaternion.slerp(qAux1, flat)
      }
    }
    sc.finger0.rotateZ(0.46 * fistAmt + 0.12 * handSpread)
  }
}

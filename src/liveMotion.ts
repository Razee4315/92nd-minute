import * as T from 'three'
import { Vector3 as V, Quaternion as Q } from 'three'
import { clamp, smooth, velocity, slideDuration, throwCenter, type Player } from './play'
import { type finishPose } from './finish'

const up = new V(0, 1, 0)
const tmpV = new V()
const tmpV2 = new V()
const tmpQ = new Q()
const tmpE = new T.Euler(0, 0, 0, 'YXZ')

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
}

export type LiveState = {
  initialized: boolean
  clock: number
  pos: V
  vel: V
  smoothVel: V
  accel: V
  heading: number
  yawRate: number
  cycle: number
  cycleRate: number
  bank: number
  headYaw: number
  headPitch: number
  headRoll: number
  grip: number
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
    yawRate: 0,
    cycle: 0,
    cycleRate: 1.2,
    bank: 0,
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    grip: 0,
    feet: [
      { locked: false, pos: new V(), yaw: 0, pivot: 0 },
      { locked: false, pos: new V(), yaw: 0, pivot: 0 },
    ],
  }
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const loop = (x: number) => x - Math.floor(x)
const defaultStrideRate = (speed: number) => 0.62 + 0.536 * Math.sqrt(Math.max(0, speed))
const dampAlpha = (dt: number, tau: number) => (dt > 0 ? 1 - Math.exp(-dt / tau) : 1)

// Animate synchronously in local space. Walk just the requested chain so the renderer
// can update the full skeleton once after posing. Scale is uniform above hands.
function world(b: T.Object3D, out = new V()) {
  out.copy(b.position)
  for (let parent = b.parent; parent; parent = parent.parent) {
    out.multiply(parent.scale).applyQuaternion(parent.quaternion).add(parent.position)
  }
  return out
}

function rot(b: T.Object3D, out = new Q()) {
  out.copy(b.quaternion)
  for (let parent = b.parent; parent; parent = parent.parent) out.premultiply(parent.quaternion)
  return out
}

const parentQ = new Q()
const deltaQ = new Q()
const localAxis = new V()
const localDir = new V()

function setWorld(b: T.Bone, q: Q, w = 1) {
  b.quaternion.slerp(rot(b.parent!, parentQ).invert().multiply(q), w)
}

// Aim the fingers along the surface and turn the palm toward it. Share
// rotation along the forearm instead of twisting the wrist at contact.
function orientPalm(hand: T.Bone, fingers: V, normal: V, weight: number) {
  const x = fingers.normalize()
  const z = new V().crossVectors(x, normal)
  if (z.lengthSq() < 1e-6) return
  const y = new V().crossVectors(z.normalize(), x)
  const target = new Q().setFromRotationMatrix(hingeBasis.makeBasis(x, y, z))
  const fore = hand.parent!
  const local = rot(fore).invert().multiply(target)
  const sign = local.w < 0 ? -1 : 1
  fore.rotateX(
    T.MathUtils.clamp(2 * Math.atan2(local.x * sign, local.w * sign), -1.48, 1.48) * weight,
  )
  setWorld(hand, target, weight)
}

function turn(b: T.Bone, axis: V, amount: number) {
  if (Math.abs(amount) < 1e-6) return
  localAxis.copy(axis).applyQuaternion(rot(b.parent!, parentQ).invert())
  b.quaternion.premultiply(deltaQ.setFromAxisAngle(localAxis, amount))
}

function aim(b: T.Bone, child: T.Bone, target: V, w = 1) {
  if (w <= 0 || target.lengthSq() < 1e-10) return
  localDir.copy(child.position).multiply(b.scale).normalize().applyQuaternion(b.quaternion)
  localAxis.copy(target).normalize().applyQuaternion(rot(b.parent!, parentQ).invert())
  deltaQ.setFromUnitVectors(localDir, localAxis).multiply(b.quaternion)
  b.quaternion.slerp(deltaQ, w)
}

const start = new V()
const axis = new V()
const pole = new V()
const bend = new V()
const lower = new V()
const hingeBasis = new T.Matrix4()
const hingeZ = new V()
const hingeY = new V()
const hingeQ = new Q()
const prevUpper = new Q()
const prevFore = new Q()

function solveIK(
  hip: T.Bone,
  knee: T.Bone,
  foot: T.Bone,
  dest: V,
  poleIn: V,
  plantKnee = 0,
  hinge = false,
) {
  world(hip, start)
  axis.subVectors(dest, start)
  let scale = 1
  for (let node: T.Object3D | null = hip; node; node = node.parent) scale *= node.scale.x
  const a = knee.position.length() * scale
  const b = foot.position.length() * scale
  const rawLen = axis.length()
  if (rawLen < 1e-5 || a < 1e-4 || b < 1e-4) return
  const len = T.MathUtils.clamp(rawLen, Math.abs(a - b) + 0.002, a + b - 0.0005)
  axis.divideScalar(rawLen)
  const x = (a * a + len * len - b * b) / (2 * len)
  pole.copy(poleIn).addScaledVector(axis, -poleIn.dot(axis))
  if (pole.lengthSq() < 1e-6) {
    pole.set(0, 1, 0).addScaledVector(axis, -axis.y)
    if (pole.lengthSq() < 1e-6) pole.set(1, 0, 0).addScaledVector(axis, -axis.x)
  }
  const radius = Math.sqrt(Math.max(0, a * a - x * x))
  pole.normalize()
  if (plantKnee && radius > 0.001 && Math.abs(axis.y) < 0.995) {
    // A bent knee traces a circle around the hip-ankle axis. Move along that
    // circle to touch the grass without stretching the shin or thigh.
    const vertical = up.clone().addScaledVector(axis, -axis.y).normalize()
    const tangent = axis.clone().cross(vertical)
    const v = T.MathUtils.clamp(
      (0.084 * scale - start.y - axis.y * x) / (radius * vertical.y),
      -1,
      1,
    )
    const sign = pole.dot(tangent) < 0 ? -1 : 1
    pole
      .lerp(
        vertical.multiplyScalar(v).addScaledVector(tangent, sign * Math.sqrt(1 - v * v)),
        plantKnee,
      )
      .normalize()
  }
  bend.copy(axis).multiplyScalar(x).addScaledVector(pole, radius)
  if (hinge) {
    // Local X follows the segment. Orient local Z perpendicular to the bend
    // plane, so the elbow/knee can flex around its actual hinge axis.
    hingeZ.crossVectors(axis, pole).normalize()
    hingeY.crossVectors(hingeZ, bend.normalize())
    setWorld(hip, hingeQ.setFromRotationMatrix(hingeBasis.makeBasis(bend, hingeY, hingeZ)))
    const half =
      -0.5 * Math.acos(T.MathUtils.clamp((len * len - a * a - b * b) / (2 * a * b), -1, 1))
    knee.quaternion.set(0, 0, Math.sin(half), Math.cos(half))
    return
  }
  aim(hip, knee, bend)
  aim(knee, foot, lower.copy(axis).multiplyScalar(len).sub(bend))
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
    solveIK(upper, fore, hand, dest, pole, 0, hinge)
    return
  }
  prevUpper.copy(upper.quaternion)
  prevFore.copy(fore.quaternion)
  solveIK(upper, fore, hand, dest, pole, 0, hinge)
  upper.quaternion.slerp(prevUpper, 1 - w)
  fore.quaternion.slerp(prevFore, 1 - w)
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
  const clock = Number.isFinite(live.clock) ? live.clock : 0
  const heading = Number.isFinite(live.heading) ? live.heading : 0
  const dir = new V(Math.sin(heading), 0, Math.cos(heading))
  const left = new V(dir.z, 0, -dir.x)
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
  const gk = live.goalkeeping ?? (live.holding ? { dive: 0, height: 1 } : undefined)
  const diveRaw = gk ? T.MathUtils.clamp(Number.isFinite(gk.dive) ? gk.dive : 0, -1, 1) : 0
  const diveMag = Math.abs(diveRaw)
  const diveSign = diveRaw >= 0 ? 1 : -1
  const gkTargetH = gk
    ? T.MathUtils.clamp(Number.isFinite(gk.height) ? gk.height : 1.0, 0.12, 2.65)
    : 1.0
  const gkReach = diveMag * (1.25 - 0.25 * diveMag)
  const gkRelH = T.MathUtils.clamp(gkTargetH - live.at.y, 0.1, 2.55)
  const gkLow = 1 - smooth((gkRelH - 0.35) / 0.55)
  const gkHigh = smooth((gkRelH - 1.25) / 0.85)

  // Determine locomotion speed and cycle phase without leaking film speed onto live gameplay actors.
  const idleRaw = clamp(live.idle)
  const isGameplayT = Math.abs(t + 1.3) < 0.01
  const dt = state.initialized ? clock - state.clock : 0
  const jumped =
    !state.initialized || dt < -1e-4 || dt > 0.25 || state.pos.distanceToSquared(live.at) > 9

  const holding = live.holding ? 1 : 0
  if (jumped || !gk) state.grip = holding
  else if (dt > 0) state.grip += (holding - state.grip) * dampAlpha(dt, holding ? 0.045 : 0.085)
  const k = live.kicking ?? 1
  const drive = smooth((k + 0.112) / 0.072) * (1 - smooth((k - 0.114) / 0.179))
  const send = live.distribute ?? 2
  const tossing = smooth((send + 0.28) / 0.22) * (1 - smooth((send - 0.08) / 0.25))
  const grip = state.grip * (1 - drive) * (1 - smooth(send / 0.075) * tossing)
  const recovery = gk?.recovery ?? -1
  const brace = smooth((recovery - 0.18) / 0.22) * (1 - smooth((recovery - 0.49) / 0.34))
  const shift = Math.sin(2.55 * clock + p.id * 1.61) * Math.cos(1.74 * clock + p.id)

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

  // Update per-athlete kinematics (velocity, acceleration, yaw rate, stride rate, bank).
  if (jumped) {
    state.initialized = true
    state.clock = clock
    state.pos.copy(live.at)
    state.vel.copy(dir).multiplyScalar(speed)
    state.smoothVel.copy(state.vel)
    state.accel.set(0, 0, 0)
    state.heading = heading
    state.yawRate = 0
    state.cycle = live.cycle ?? (isGameplayT ? p.id * 0.381966 : phaseAt(t))
    phase = state.cycle
    state.cycleRate = defaultStrideRate(speed)
    state.bank = live.bank ?? 0
    state.feet[0].locked = false
    state.feet[1].locked = false
  } else if (dt > 1e-5) {
    const instVel = tmpV.set((live.at.x - state.pos.x) / dt, 0, (live.at.z - state.pos.z) / dt)
    const instAccel = tmpV2.copy(instVel).sub(state.vel).divideScalar(dt).clampLength(0, 16)
    state.smoothVel.lerp(instVel, dampAlpha(dt, 0.06))
    state.accel.lerp(instAccel, dampAlpha(dt, 0.1))
    state.vel.copy(instVel)

    const dHeading = wrapAngle(heading - state.heading)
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

    const groundSpd = Math.hypot(state.smoothVel.x, state.smoothVel.z)
    const derivedBank = T.MathUtils.clamp(
      state.accel.dot(left) * 0.032 + state.yawRate * Math.min(groundSpd, 8.5) * 0.016,
      -0.34,
      0.34,
    )
    const targetBank = live.bank !== undefined ? live.bank : derivedBank
    state.bank = T.MathUtils.lerp(state.bank, targetBank, dampAlpha(dt, 0.07))

    state.pos.copy(live.at)
    state.heading = heading
    state.clock = clock
  } else if (live.bank !== undefined) {
    state.bank = live.bank
  }

  const moveVel = state.smoothVel
  const moveSpeed = Math.hypot(moveVel.x, moveVel.z)
  const effectiveSpeed = live.pace !== undefined ? speed : isGameplayT ? moveSpeed : speed
  const walk = live.wall || gk ? 0 : live.walk ? 1 : 1 - smooth((effectiveSpeed - 1.8) / 0.48)
  const strideAngle = phase * Math.PI * 2
  const rate = Math.max(0.35, state.cycleRate || defaultStrideRate(effectiveSpeed))
  const accelForward = T.MathUtils.clamp(state.accel.dot(dir) / 6, -1, 1)
  const brake = smooth((-accelForward - 0.12) / 0.7) * smooth(effectiveSpeed / 1.4)
  // Match and attack controllers use opposite steering signs. Use measured
  // motion for direction and the controller input for extra lean in a cut.
  const lateral = state.accel.dot(left) * 0.016 + state.yawRate * Math.min(moveSpeed, 8) * 0.009
  const bank =
    isGameplayT && live.bank !== undefined
      ? T.MathUtils.clamp(lateral * (0.75 + Math.abs(state.bank)), -0.34, 0.34)
      : state.bank

  // Standing weight: only treat legs as standing-idle when actually slow,
  // avoiding dragging the swinging foot when callers pass idle = 1 - smooth(pace / 2.6).
  const standWeight = live.wall
    ? 1
    : Math.max(anthem, clamp(idleRaw * (1 - smooth((effectiveSpeed - 0.15) / 0.55))))
  const gkReady = gk
    ? Math.max(smooth(diveMag / 0.12), (1 - grip) * (1 - smooth((effectiveSpeed - 1.8) / 2.2))) *
      (1 - anthem) *
      (1 - drive) *
      (1 - tossing)
    : 0
  const gkPoseBlend = gk ? smooth(diveMag / 0.42) * (1 - anthem) : 0

  // Place root and ground shadow.
  root.rotation.set(0, heading, 0, 'YXZ')
  root.position.copy(live.at)
  if (finish) root.position.lerp(finish.root, w)
  shade.position.copy(root.position).y = 0.005
  shade.material.opacity = T.MathUtils.clamp(1 - Math.max(0, live.at.y) * 1.75, 0.15, 1)

  // Reset bones and blend locomotion clips using live.clock.
  for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(rest[i])
  const run = smooth((effectiveSpeed - 2.3) / 2.3)
  const sprint = smooth((effectiveSpeed - 4.8) / 2.35)
  if (standWeight < 1 && walk < 1) {
    if (run < 1) clip('run_slow_01', loop(phase + 0.9))
    if (run && sprint < 1) clip('run_neutral_01', loop(phase + 0.94), run)
    if (sprint) {
      clip(p.id % 2 ? 'run_fast_01' : 'run_fast_02', loop(phase + (p.id % 2 ? 0.92 : 0.47)), sprint)
    }
    if (effectiveSpeed < 2.2) {
      clip(
        'run_start',
        0.06 + 0.042 * Math.sin(clock * 2.4 + p.id),
        (1 - smooth((effectiveSpeed - 0.55) / 1.65)) * 0.45,
      )
    }
    if (!light && effectiveSpeed < 3.6 && Math.abs(accelForward) > 0.12) {
      const transW = (1 - smooth((effectiveSpeed - 1.2) / 2.4)) * Math.abs(accelForward) * 0.36
      clip(accelForward > 0 ? 'walk_to_run' : 'run_to_walk', accelForward > 0 ? 0.52 : 0.48, transW)
      if (accelForward < -0.18) clip('run_stop', 0.72, transW * 0.85)
    }
  }
  const idleClipWeight = live.wall
    ? 1
    : clamp(
        Math.max(
          walk * walk,
          standWeight,
          down,
          idleRaw * 0.55 * (1 - smooth(effectiveSpeed / 2.2)),
        ),
      )
  if (idleClipWeight > 0.001) {
    clip('idle_breathe_01', 0.5 + 0.42 * Math.sin(clock * 1.18 + p.id * 1.37), idleClipWeight)
  }

  // Celebrations & kicking envelopes.
  const celebTime = live.celebrate
  const cheer = celebTime !== undefined ? smooth(celebTime / 0.32) : 0
  const follow = smooth((k + 0.075) / 0.165)

  const throwing = live.throwing ?? 2
  const throwWeight = 1 - smooth((throwing - 0.13) / 0.2)
  const release = smooth((throwing + 0.16) / 0.31)
  // Pelvis height & posture overrides.
  const pelvis = bones[0]
  pelvis.position.y += 0.012 + 0.005 * Math.sin(clock * 4.2 + p.id)
  if (standWeight > 0) {
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y,
      0.887 + 0.006 * Math.sin(clock * 1.9 + p.id),
      standWeight,
    )
  }
  const walking =
    walk * smooth(effectiveSpeed / 0.65) * (1 - standWeight) * (1 - down) * (1 - drive) * (1 - w)
  // Preserve flex in stance without flattening the vertical bounce of the run.
  if (!gk && !live.wall && !down && !drive && !w) {
    const gait = (1 - standWeight) * (1 - walk)
    const y = pelvis.position.y + (p.id % 2 ? 0.025 * sprint : 0)
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y,
      Math.min(y, 0.841 + 0.013 * Math.cos(2 * strideAngle)),
      gait,
    )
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
  if (walking) {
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
  const sway =
    (0.023 * walking * Math.cos(strideAngle) +
      standing * (0.024 * weightShift + fallSide * (0.012 - 0.065 * pain))) *
    scale
  root.position.addScaledVector(left, sway)
  pelvis.position.y -= standing * (0.016 + 0.008 * weightShift + pain * 0.1)
  if (expression) {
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
  // Drop hips naturally during sharp cuts and hard braking.
  const turnDrop = Math.abs(bank) * smooth(effectiveSpeed / 2.2) * 0.055
  pelvis.position.y -= turnDrop + brake * 0.036
  if (live.load) pelvis.position.y -= live.load * 0.093
  if (drive) pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, 0.801 + 0.039 * follow, drive)
  if (cheer && effectiveSpeed > 1.5) {
    pelvis.position.y += 0.018 * cheer * Math.abs(Math.sin(phase * Math.PI * 2))
  }

  // Goalkeeper base rest blend & pelvis crouch / dive height.
  if (gk && gkReady > 0.001) {
    if (gkPoseBlend > 0.001) {
      bones.forEach((b, i) => b.quaternion.slerp(rest[i], gkPoseBlend))
    }
    const readyPelvisY =
      0.773 - 0.058 * gkLow + 0.03 * gkHigh + 0.013 * Math.sin(clock * 4.6 + p.id) - 0.036 * brace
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
    bones.forEach((b, i) => b.quaternion.slerp(rest[i], w))
    pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, finish.h / scale, w)
  }

  if (down) {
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
  if (stumble) turn(lookup._Spine2, left, 0.32 * stumble)
  if (throwWeight) turn(lookup._Spine, left, (release * 0.62 - 0.22) * throwWeight)

  // Spine, pelvis, turning & action torso rotations.
  const nonSpecial =
    (1 - down) * (1 - anthem) * (1 - drive) * (1 - w) * (1 - gkReady * smooth(diveMag / 0.18))
  const turnWeight = smooth(effectiveSpeed / 2.2) * nonSpecial
  if (Math.abs(bank) > 0.001 && turnWeight > 0.001) {
    turn(pelvis, dir, -bank * 0.35 * turnWeight)
    turn(lookup._Spine1, dir, -bank * 0.65 * turnWeight)
  }
  // Transfer weight onto the stance leg and counter-rotate the shoulders.
  const strideTwist = Math.sin(phase * Math.PI * 2) * turnWeight * (1 - cheer) * (1 - gkReady)
  if (Math.abs(strideTwist) > 0.001) {
    turn(lookup._Spine1, up, (0.034 + 0.028 * sprint) * strideTwist)
    turn(lookup._Spine2, dir, -0.024 * strideTwist)
  }
  // Subtle shoulder/chest lead into turns.
  const turnLead = T.MathUtils.clamp(state.yawRate * 0.075, -0.22, 0.22) * turnWeight * (1 - stop)
  if (Math.abs(turnLead) > 0.001) {
    turn(lookup._Spine2, up, turnLead)
  }

  // Running / accelerating / braking torso pitch (and compensate run_fast_02 heavy slump).
  if (nonSpecial > 0.001) {
    const fast02Fix = (p.id % 2 === 0 ? -0.2 : 0.1) * sprint
    const spinePitch =
      (0.125 * accelForward + 0.055 * sprint - 0.075 * brake + fast02Fix) * (1 - standWeight) +
      0.012 * Math.cos(clock * 2.8 + p.id)
    turn(lookup._Spine1, left, spinePitch * nonSpecial * (1 - gkReady))
  }

  if (standWeight > 0.001 && !gk) {
    turn(
      lookup._Spine,
      left,
      (0.032 + (live.load ?? 0) * 0.21 + 0.014 * Math.sin(clock * 1.9 + p.id)) *
        standWeight *
        (1 - stop),
    )
  }

  // Kicking torso mechanics.
  if (drive > 0.001) {
    turn(pelvis, up, drive * (-0.34 + 0.69 * follow))
    turn(lookup._Spine1, up, drive * (0.59 - 0.82 * follow))
    turn(lookup._Spine1, left, 0.3 * drive)
    turn(lookup._Spine, dir, -0.14 * drive)
  }

  // Celebration torso expression (proud open chest, rhythmic pump twist).
  const cTime = celebTime ?? 0
  const style = live.celebrationStyle ?? Math.abs(p.id) % 4
  const listen = hero && style === 1 ? smooth((cTime - 1.32) / 0.46) * cheer : 0
  const rhythm = 6.5 + 0.85 * Math.sin(p.id * 2.3)
  const pumpCycle = cTime > 0 ? Math.sin(cTime * rhythm) : 0
  if (cheer > 0.001 && !gk) {
    const proudArch = (hero ? -0.14 : -0.09) * cheer
    turn(lookup._Spine1, left, proudArch)
    turn(lookup._Spine2, left, proudArch * 0.55)
    if (hero) {
      const twist = (0.14 * Math.sin(cTime * 3.8) + 0.09 * pumpCycle) * cheer
      turn(lookup._Spine1, up, twist)
      turn(lookup._Spine2, dir, -0.06 * Math.sin(cTime * 3.8) * cheer)
    } else {
      const style = Math.abs(p.id) % 3
      const sway = (style === 2 ? 0.08 : 0.05) * Math.sin(cTime * 5.2 + p.id) * cheer
      turn(lookup._Spine2, up, sway)
    }
  }

  if (listen) {
    turn(lookup._Spine2, up, -fallSide * 0.24 * listen)
    turn(lookup._Spine1, left, -0.075 * listen)
  }

  // Defeat slouch & heavy breathing.
  if (stop > 0.001) {
    const heave = 0.025 * Math.sin(clock * 3.2 + p.id) * stop
    turn(lookup._Spine, left, 0.2 * stop + heave)
    turn(lookup._Spine1, left, 0.12 * stop + heave)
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

  if (gk && brace) {
    turn(lookup._Spine1, left, 0.36 * brace)
    turn(lookup._Spine2, up, diveSign * 0.2 * brace)
  }
  if (tossing) turn(lookup._Spine1, left, 0.16 * tossing)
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
  const headPos = world(lookup._Head)
  let targetHeadYaw = T.MathUtils.clamp(state.yawRate * 0.14, -0.35, 0.35)
  let targetHeadPitch = 0.03
  let targetHeadRoll = 0
  let eyeBiasYaw = 0

  if (live.watch) {
    const toWatch = tmpV.copy(live.watch).sub(headPos)
    const horizDist = Math.hypot(toWatch.x, toWatch.z)
    const rawYaw = Math.atan2(toWatch.dot(left), toWatch.dot(dir))
    const rawPitch = Math.atan2(-toWatch.y, Math.max(0.65, horizDist))
    // Smooth behind-the-back falloff eliminates ±180° neck snaps when the ball crosses behind.
    const behindFade = 1 - smooth((Math.abs(rawYaw) - 1.35) / 1.25)
    const watchYaw = T.MathUtils.clamp(rawYaw * 0.86, -0.82, 0.82) * behindFade
    const watchPitch = T.MathUtils.clamp(rawPitch, -0.44, 0.36) * (0.35 + 0.65 * behindFade)
    eyeBiasYaw = T.MathUtils.clamp(rawYaw - watchYaw, -0.25, 0.25) * behindFade

    if (hero && !gk) {
      // Ball carrier looks mostly downfield with subtle turn anticipation & peripheral glance at ball;
      // once the ball leaves their feet (> 2.3m), smoothly track the pass/shot!
      const farBall = smooth((horizDist - 2.1) / 2.0)
      const dribbleYaw =
        T.MathUtils.clamp(state.yawRate * 0.14, -0.34, 0.34) +
        watchYaw * 0.24 +
        0.07 * Math.sin(clock * 1.45 + p.id)
      const dribblePitch = 0.09 + 0.04 * smooth(effectiveSpeed / 5)
      targetHeadYaw = T.MathUtils.lerp(dribbleYaw, watchYaw, farBall)
      targetHeadPitch = T.MathUtils.lerp(dribblePitch, watchPitch, farBall)
    } else {
      targetHeadYaw = watchYaw + 0.035 * Math.sin(clock * 1.15 + p.id) * standWeight
      targetHeadPitch = watchPitch
    }
  } else {
    targetHeadYaw += 0.11 * Math.sin(clock * 0.92 + p.id * 1.3) * (0.4 + 0.6 * standWeight)
    targetHeadPitch = 0.04
  }

  // Action-specific head gaze blending.
  if (drive > 0.001) {
    const kickLoad = smooth(-k / 0.126)
    const kickRel = smooth(k / 0.138)
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, 0.2 * kickLoad - 0.06 * kickRel, drive)
    targetHeadYaw *= 1 - 0.65 * drive
  }
  if (cheer > 0.001) {
    const celebYaw = hero
      ? 0.26 * Math.sin(cTime * 2.7) + 0.11 * Math.sin(cTime * 6.2)
      : T.MathUtils.lerp(targetHeadYaw, 0.34 * Math.sin(cTime * 2.4 + p.id * 1.7), 0.55)
    const celebPitch = hero
      ? -0.17 - 0.09 * Math.sin(cTime * 3.6)
      : -0.12 - 0.06 * Math.sin(cTime * 4.1 + p.id)
    const celebRoll = hero ? 0.08 * Math.sin(cTime * 2.9) : 0.06 * Math.sin(cTime * 3.2 + p.id)
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, celebYaw, cheer)
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, -fallSide * 0.46, listen)
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, celebPitch, cheer)
    targetHeadRoll = T.MathUtils.lerp(targetHeadRoll, celebRoll, cheer) - fallSide * 0.19 * listen
  }
  if (stop > 0.001) {
    const shake = 0.15 * Math.sin(clock * 2.2 + p.id)
    targetHeadYaw = T.MathUtils.lerp(targetHeadYaw, shake, stop)
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, 0.52, stop)
    targetHeadRoll = T.MathUtils.lerp(targetHeadRoll, 0.05 * Math.sin(clock * 1.6 + p.id), stop)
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

  if (expression) {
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
    const headAlpha = dampAlpha(dt, gk ? 0.055 : 0.085)
    state.headYaw = T.MathUtils.lerp(state.headYaw, targetHeadYaw, headAlpha)
    state.headPitch = T.MathUtils.lerp(state.headPitch, targetHeadPitch, headAlpha)
    state.headRoll = T.MathUtils.lerp(state.headRoll, targetHeadRoll, headAlpha)
  }

  // Share subtle upper-chest yaw before stabilizing the head.
  if (nonSpecial > 0.001 && !gk) {
    turn(lookup._Spine2, up, state.headYaw * 0.22 * nonSpecial * (1 - stop) * (1 - cheer))
  }

  // Apply world-stabilized head orientation (prevents staring at grass during sprints or rolling with turns).
  const headTargetQ = tmpQ
    .setFromEuler(tmpE.set(state.headPitch, heading + state.headYaw, state.headRoll, 'YXZ'))
    .multiply(headRestQ)
  const stabilizeWeight = (1 - w) * (gk && gkReach > 0.2 ? 0.92 : 0.86)
  if (stabilizeWeight > 0.001) {
    setWorld(lookup._Head, headTargetQ, stabilizeWeight)
  }
  if (finish && w > 0) {
    turn(lookup._Head, up, w * (-finish.chest + 0.27 * (1 - finish.release)))
    turn(lookup._Head, left, w * (0.24 + 0.21 * finish.spread - 0.52 * finish.release))
  }

  // The portrait controller owns jaw and eyelids after the skeleton is posed.
  if (!light) {
    const glance = 0.055 * Math.sin(clock * 2.9 + p.id * 2.1) + eyeBiasYaw * 0.35
    lookup._LEye.rotateY(glance)
    lookup._REye.rotateY(glance)
  }

  // Precompute rolled body axes for goalkeeper dive limbs.
  const bodyDown = gk ? up.clone().applyAxisAngle(dir, gkRoll).negate() : up
  const bodyLeft = gk ? left.clone().applyAxisAngle(dir, gkRoll) : left
  const diveAxis = gk ? left.clone().multiplyScalar(diveSign) : left
  const hipWorld = gk ? world(pelvis) : live.at
  const chestWorld = gk || anthem ? world(lookup._Spine2) : live.at
  const travel = moveSpeed > 0.15 ? tmpV2.copy(moveVel).divideScalar(moveSpeed) : dir
  const shuffle = smooth((1 - travel.dot(dir)) / 0.75) * smooth(moveSpeed / 1.8) * nonSpecial
  const clipLegs =
    light &&
    !gk &&
    !live.wall &&
    !drive &&
    !down &&
    !w &&
    !stop &&
    !anthem &&
    !live.load &&
    !walk &&
    effectiveSpeed > 2.3 &&
    Math.abs(bank) < 0.19 &&
    brake < 0.4 &&
    shuffle < 0.2

  // Solve legs (world-space anti-slide foot locking) and arms for both sides.
  for (let j = 0; j < feet.length; j++) {
    const { s, foot, thigh, calf, toe, q, level, support: studs, occlusion } = feet[j]
    const side = j ? -1 : 1
    // For distant runners keep the mocap stride and omit contact solves and tiny foot shadows.
    if (clipLegs) {
      state.feet[j].locked = false
      state.feet[j].pivot = 0
      occlusion.visible = false
    } else {
      const cycle = phase + 0.5 * j
      const age = cycle - Math.round(cycle)
      const stanceHalf = T.MathUtils.lerp(
        T.MathUtils.clamp(0.215 - 0.017 * effectiveSpeed, 0.072, 0.215),
        0.22,
        walk,
      )
      const rawPlanted = 1 - smooth((Math.abs(age) - stanceHalf) / (0.076 - 0.028 * sprint))
      const planted = Math.max(
        stop,
        standWeight,
        rawPlanted * (1 - 0.65 * shuffle),
        gkPoseBlend * gkReady,
      )

      const current = world(foot)
      // Redirect the swing along actual travel during cuts and keeper shuffles.
      // Preserve stance width so the feet do not cross on a sideways step.
      if (shuffle > 0.001) {
        const stride = (current.x - live.at.x) * dir.x + (current.z - live.at.z) * dir.z
        current.addScaledVector(dir, -stride * shuffle).addScaledVector(travel, stride * shuffle)
        const lateral = (current.x - live.at.x) * left.x + (current.z - live.at.z) * left.z
        current.addScaledVector(left, side * Math.max(0, 0.065 * scale - side * lateral) * shuffle)
      }
      const normal = rot(foot)
      // Match the position and velocity of the planted foot at both ends of swing.
      // A bent ankle clears the grass early, then presents the heel for contact.
      if (walking) {
        const swingTime = clamp((loop(cycle) - 0.2) / 0.6)
        const arc = Math.sin(Math.PI * swingTime)
        const swingPitch = 0.54 * Math.sin(2 * Math.PI * swingTime) * (1 - swingTime)
        const step = (smooth(swingTime) - loop(cycle)) * strideLength
        const swingFoot = live.at
          .clone()
          .addScaledVector(left, side * (0.102 + arc * 0.023) * scale)
          .addScaledVector(travel, step * scale)
        swingFoot.y =
          scale * (-level + arc * (0.102 - 0.061 * swingTime) + 0.055 * Math.max(0, swingPitch))
        current.lerp(swingFoot, walking)
        current.y = Math.max(current.y, swingFoot.y * walking)
        normal.slerp(
          tmpQ.setFromEuler(tmpE.set(swingPitch, heading + side * 0.07, 0)).multiply(q),
          walking,
        )
      }
      const sole = -scale * level + (live.wall ? live.at.y : 0)

      // Ideal analytical stance foot target (continuous across speed -> 0, uses actual travel velocity).
      const stanceWidth =
        T.MathUtils.lerp(
          T.MathUtils.lerp(0.102 + 0.09 * Math.abs(bank) + 0.038 * brake, 0.138, standWeight),
          0.235,
          gkReady * (1 - gkReach),
        ) * scale
      const useVel = moveSpeed > 0.15 ? moveVel : tmpV.copy(dir).multiplyScalar(effectiveSpeed)
      const idealStand = live.at
        .clone()
        .addScaledVector(left, side * stanceWidth)
        .addScaledVector(
          useVel,
          (-age / rate) *
            (1 - standWeight) *
            (1 - walk + walk * Math.min(1, (1.62 * scale * rate) / Math.max(0.01, moveSpeed))),
        )
        .addScaledVector(dir, side * (live.wall ? 0.025 : 0.072) * scale * standWeight)
      idealStand.y = sole
      if (shuffle > 0.001) {
        const width = (idealStand.x - live.at.x) * left.x + (idealStand.z - live.at.z) * left.z
        idealStand.addScaledVector(left, side * Math.max(0, 0.06 * scale - side * width) * shuffle)
      }

      // World-space foot locking prevents turf sliding during running, turns, acceleration & braking.
      const lock = state.feet[j]
      const canLock =
        !live.wall &&
        shuffle < 0.5 &&
        !down &&
        drive < 0.08 &&
        w < 0.08 &&
        gkReach < 0.06 &&
        rawPlanted + standWeight > 0.62
      const pivoting = canLock && standWeight > 0.65 && !gk && !anthem && !stop
      if (!pivoting || !lock.locked) lock.pivot = 0
      if (canLock) {
        if (!lock.locked) {
          // Land smoothly near the clip's touch-down foot projection blended with ideal stride.
          const landX = T.MathUtils.lerp(idealStand.x, current.x, 0.3 * (1 - walk))
          const landZ = T.MathUtils.lerp(idealStand.z, current.z, 0.3 * (1 - walk))
          const dx = landX - live.at.x
          const dz = landZ - live.at.z
          const maxLandR = 0.52 * scale
          const landR = Math.hypot(dx, dz)
          const clampRatio = landR > maxLandR ? maxLandR / landR : 1
          lock.pos.set(live.at.x + dx * clampRatio, sole, live.at.z + dz * clampRatio)
          lock.yaw = heading
          lock.locked = true
        } else {
          lock.pos.y = sole
          // Safety leash: if sharp pivot or burst stretches past comfortable leg reach, step smoothly.
          const hipX = live.at.x + left.x * side * 0.09 * scale
          const hipZ = live.at.z + left.z * side * 0.09 * scale
          const dist = Math.hypot(lock.pos.x - hipX, lock.pos.z - hipZ)
          const delta = wrapAngle(heading - lock.yaw)
          // Step one boot at a time through a standing turn. Finish the step
          // even when steering stops, keeping the other boot planted.
          if (
            pivoting &&
            !state.feet[1 - j].pivot &&
            (lock.pivot || Math.abs(delta) > 0.38 || dist > 0.29 * scale)
          ) {
            const previous = lock.pivot
            const next = Math.min(1, previous + Math.max(0, dt) / 0.155)
            const pull = (smooth(next) - smooth(previous)) / (1 - smooth(previous))
            lock.pos.lerp(idealStand, pull)
            lock.yaw += delta * pull
            lock.pivot = next === 1 ? 0 : next
          } else if (dist > 0.61 * scale && dt > 0) {
            const pull = dampAlpha(dt, 0.07)
            lock.pos.lerp(idealStand, pull)
            lock.yaw += delta * pull
          }
        }
      } else if (
        down ||
        shuffle >= 0.5 ||
        rawPlanted + standWeight < 0.32 ||
        drive >= 0.08 ||
        gkReach >= 0.06 ||
        live.wall
      ) {
        lock.locked = false
      }

      const standTarget = lock.locked ? lock.pos : idealStand
      const dest = current.lerp(standTarget, planted)
      if (!gk && !down && !drive && !w && !live.wall && !stop && !standWeight) {
        const lift = Math.sin(Math.PI * clamp((Math.abs(age) - stanceHalf) / (0.5 - stanceHalf)))
        dest.y = Math.max(dest.y, sole + lift * (0.085 + 0.072 * sprint) * scale)
      }
      if (lock.pivot) dest.y += 0.055 * scale * Math.sin(Math.PI * lock.pivot)

      // Heel-strike -> flat -> toe-off foot pitch during moving stance.
      let footPitch = 0
      if (moveSpeed > 0.45 && standWeight < 0.65 && !live.wall) {
        const heelStrike = smooth((-age - 0.04) / 0.13)
        const pushOff = smooth((age - 0.045) / 0.14)
        footPitch = -0.16 * heelStrike + 0.32 * pushOff
      }
      if (live.wall && live.at.y > 0.015) {
        const airborne = smooth(live.at.y / 0.11)
        footPitch = airborne * 0.41
        dest.y += (0.037 * smooth((live.at.y - 0.16) / 0.15) - 0.034 * airborne) * scale
      }

      const stanceYaw = lock.locked ? lock.yaw : heading
      const flat = tmpQ
        .setFromEuler(
          tmpE.set(footPitch, stanceYaw + side * (0.075 * walking + 0.14 * standing), 0, 'YXZ'),
        )
        .multiply(q)
      const footQ = normal.slerp(flat, planted)

      // Live kicking leg & plant foot.
      if (drive > 0.001) {
        const kickLoad = smooth(-k / 0.126)
        const kickRelease = smooth(k / 0.138)
        const swing = j === 0
        const contactPos = live.at
          .clone()
          .addScaledVector(
            dir,
            swing ? 0.56 + impactX + scale * (-0.78 * kickLoad + 0.36 * kickRelease) : 0.24 * scale,
          )
          .addScaledVector(
            left,
            scale * (swing ? -0.045 + 0.16 * kickLoad - 0.15 * kickRelease : -0.197),
          )
        contactPos.y = swing
          ? 0.143 + scale * (0.412 * kickLoad + 0.398 * kickRelease)
          : -level * scale
        dest.lerp(contactPos, drive)
        footQ.slerp(
          new Q()
            .setFromEuler(
              new T.Euler(
                swing ? -0.09 + kickLoad * 1.12 - 0.26 * kickRelease : 0,
                heading + (swing ? 0.4 - 0.3 * kickRelease : 0),
                0,
                'YXZ',
              ),
            )
            .multiply(q),
          drive,
        )
      }

      // Goalkeeper dive legs.
      let kneePole = new V(Math.sin(stanceYaw), 0, Math.cos(stanceYaw))
        .lerp(dir, 1 - planted * 0.65)
        .addScaledVector(left, (gkReady > 0.5 ? 0.22 : 0.11) * side)
      if (gk && gkReach > 0.001) {
        const isLead = side === diveSign
        const diveFoot = hipWorld
          .clone()
          .addScaledVector(bodyDown, (isLead ? 0.72 : 0.84) * scale)
          .addScaledVector(bodyLeft, side * (isLead ? 0.11 : 0.22) * scale)
          .addScaledVector(dir, (isLead ? -0.15 : 0.06) * scale)
        diveFoot.y = Math.max(diveFoot.y, 0.095 * scale)
        // The trailing leg drives off the turf after the leading knee folds.
        const liftOff = isLead ? gkReach : smooth((gkReach - 0.16) / 0.84)
        dest.lerp(diveFoot, liftOff)
        const diveFootQ = new Q()
          .setFromEuler(new T.Euler(0.72 * gkReach, heading, 0, 'YXZ'))
          .multiply(q)
          .premultiply(new Q().setFromAxisAngle(dir, gkRoll * 0.85))
        footQ.slerp(diveFootQ, liftOff)
        kneePole = dir.clone().addScaledVector(bodyLeft, side * 0.18)
      }

      // Free kick approach handoff feet.
      if (finish && w > 0) {
        const f = finish.feet[j]
        dest.lerp(f.goal, w)
        footQ.slerp(
          new Q().setFromEuler(new T.Euler(f.pitch, heading + f.yaw, 0, 'YXZ')).multiply(q),
          w,
        )
      }

      dest.y = Math.max(dest.y, 0.091 * scale)
      let plantKnee = 0
      if (grounded || rising) {
        const support = side !== fallSide
        const groundedFoot = live.at
          .clone()
          .addScaledVector(left, side * (support ? 0.23 : 0.16) * scale)
          .addScaledVector(dir, (support ? -0.64 : -0.73) * scale)
        groundedFoot.y = (0.224 + (support ? 0.08 : 0) * (1 - push)) * scale
        const step = live.at
          .clone()
          .addScaledVector(left, side * 0.18 * scale)
          .addScaledVector(dir, (support ? 0.31 : -0.45) * scale)
        step.y = sole + (support ? 0 : 0.122 * scale)
        plantKnee =
          smooth((fall - 0.13) / 0.09) * (support ? 1 - kneel : 1 - smooth((fall - 0.7) / 0.14))
        dest.lerp(groundedFoot.lerp(step, kneel), grounded + rising)
        if (support) dest.y += 0.084 * scale * Math.sin(Math.PI * kneel)
        kneePole.addScaledVector(left, side * 0.95 * grounded).addScaledVector(up, -0.43 * grounded)
        const tuck = grounded * (1 - rising) + (support ? 0 : rising)
        footQ.slerp(
          tmpQ.setFromEuler(tmpE.set(1.08 * tuck, heading + side * 0.24, 0, 'YXZ')).multiply(q),
          grounded + rising,
        )
      }
      if (slide) {
        const extended = live.at
          .clone()
          .addScaledVector(
            dir,
            (side === fallSide ? 0.68 + 0.12 * strike - 0.24 * pushUp : 0.31 - 0.29 * pushUp) *
              scale,
          )
          .addScaledVector(left, side * (side === fallSide ? 0.155 : 0.34) * scale)
        extended.y = (side === fallSide ? 0.12 + 0.047 * strike : 0.121) * scale
        dest.lerp(extended, slide)
        kneePole
          .lerp(up, slide)
          .addScaledVector(left, side * (side === fallSide ? 0.25 : 1.65) * slide)
        footQ.slerp(
          new Q()
            .setFromEuler(
              tmpE.set(
                (side === fallSide ? -1.12 : -0.44) * (1 - pushUp),
                heading + side * 0.2,
                0,
                'YXZ',
              ),
            )
            .multiply(q),
          slide,
        )
      }
      if (
        hero &&
        live.watch &&
        !gk &&
        !cheer &&
        !drive &&
        !down &&
        !w &&
        effectiveSpeed > 1 &&
        live.watch.y < 0.25
      ) {
        // Bring the leading instep into the lane of the next touch.
        const touch = smooth(1 - Math.abs(age + 0.17) / 0.14)
        if (touch && live.watch.distanceToSquared(live.at) < 1) {
          const tap = live.watch.clone().addScaledVector(dir, -0.265 * scale)
          tap.y = sole + 0.048 * scale
          dest.lerp(tap, touch * 0.77)
        }
      }
      if (dest.y < 0.26 * scale) {
        const localUp = tmpV.copy(up).applyQuaternion(tmpQ.copy(footQ).invert())
        let clearance = 0
        for (const point of studs) clearance = Math.max(clearance, -point.dot(localUp) * scale)
        // Lift the sole before translating a planted foot into the next stride.
        if (!down && !gk && !live.wall && !w && !stop && !standWeight && !drive)
          clearance += scale * 0.036 * (1 - rawPlanted)
        if (drive && j === 1 && k < 0) clearance += scale * 0.052 * Math.sin(Math.PI * drive)
        dest.y = Math.max(dest.y, clearance)
      }
      solveIK(thigh, calf, foot, dest, kneePole, plantKnee, !!fall)
      if (gk && gkReach > 0.01) {
        const neutral = rot(calf).multiply(rest[bones.indexOf(foot)])
        const angle = neutral.angleTo(footQ)
        if (angle > 0.76) footQ.slerp(neutral, (1 - 0.76 / angle) * smooth(gkReach / 0.42))
      }
      if (gk && gkReach > 0.01) {
        // The ankle limit can rotate the toe back into the ground.
        const localUp = tmpV.copy(up).applyQuaternion(tmpQ.copy(footQ).invert())
        let floor = 0
        for (const point of studs) floor = Math.max(floor, -point.dot(localUp) * scale)
        if (world(foot).y < floor - 0.001) {
          dest.y = Math.max(dest.y, floor)
          solveIK(thigh, calf, foot, dest, kneePole)
        }
      }
      setWorld(foot, footQ)
      toe.quaternion.slerp(
        rest[bones.indexOf(toe)],
        gk && gkReach > 0.1 ? 1 : Math.max(planted * (1 - smooth((age - 0.05) / 0.14)), w),
      )

      const anchor = world(foot)
      occlusion.position.copy(anchor).addScaledVector(dir, 0.065).y = 0.008
      occlusion.rotation.z = stanceYaw
      occlusion.material.opacity = 1 - smooth((anchor.y - 0.115) / 0.26)
      occlusion.visible = occlusion.material.opacity > 0.01
    }

    // --- Arms & Hands ---
    const upper = lookup[s + 'UpperArm']
    const fore = lookup[s + 'Forearm']
    const hand = lookup[s + 'Hand']
    const finger2 = lookup[s + 'Finger2']
    let fistAmt = 0
    let handSpread = 0

    // 1. Free-kick wall protective stance (with subtle alive tension & jump tuck).
    if (live.wall && !stop) {
      const tuck = smooth(live.at.y / 0.25)
      const shield = world(pelvis)
        .addScaledVector(dir, (0.205 + 0.028 * tuck + 0.031 * side) * scale)
        .addScaledVector(left, side * 0.076 * scale)
        .addScaledVector(up, (0.045 + side * 0.022) * scale)
      solveIK(
        upper,
        fore,
        hand,
        shield,
        left.clone().multiplyScalar(side).addScaledVector(up, -0.74),
        0,
        true,
      )
      orientPalm(
        hand,
        up
          .clone()
          .negate()
          .addScaledVector(left, -side * 0.35),
        dir.clone().negate(),
        1,
      )
    } else if (!gk || gkReady < 0.99) {
      // 2. Natural fluid arms during running, turning, braking & standing (NO stiff static idle lock!).
      const turnAmt = clamp(Math.abs(bank) * 3.1) * smooth(effectiveSpeed / 1.8)
      const flare =
        Math.max(turnAmt * 0.85, brake * 0.7) * (1 - drive) * (1 - cheer) * (1 - stop) * (1 - w)
      if (flare > (light ? 0.35 : 0.02)) {
        const outsideBonus = Math.sign(bank) === -side ? 1.25 : 0.8
        const armSwingPhase = Math.sin(phase * Math.PI * 2 + (side > 0 ? 0 : Math.PI))
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * (0.48 * outsideBonus))
            .addScaledVector(up, -0.82)
            .addScaledVector(dir, 0.18 * armSwingPhase),
          flare * 0.46,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * 0.24)
            .addScaledVector(up, -0.35)
            .addScaledVector(dir, 0.72 + 0.18 * armSwingPhase),
          flare * 0.38,
        )
      }
      // Subtle athletic elbow softness when standing idle (keeps idle_breathe_01 natural & relaxed).
      if (!light && standWeight > 0.05 && !cheer && !stop && !drive && !gk) {
        const sway = 0.05 * Math.sin(clock * 1.65 + p.id + j * 1.4)
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * 0.12)
            .addScaledVector(up, -0.88)
            .addScaledVector(dir, 0.42 + sway),
          standWeight * 0.28,
        )
      }
    }

    if (walking && !gk) {
      const swing = side * Math.sin(strideAngle - 0.14) * Math.min(1, strideLength / 1.5)
      aim(
        upper,
        fore,
        tmpV
          .copy(left)
          .multiplyScalar(side * 0.16)
          .addScaledVector(up, -1)
          .addScaledVector(dir, 0.39 * swing - 0.12),
        walking,
      )
      aim(
        fore,
        hand,
        tmpV
          .copy(left)
          .multiplyScalar(-side * 0.055)
          .addScaledVector(up, -1)
          .addScaledVector(dir, 0.44 * swing + 0.37),
        walking,
      )
    }

    // 3. Kicking counter-balance arms (natural bent elbows, not stiff rods).
    if (drive > 0.001) {
      const reach = side * (1.35 * follow - 0.92)
      aim(
        upper,
        fore,
        left
          .clone()
          .multiplyScalar(side * 0.74)
          .addScaledVector(up, -0.56)
          .addScaledVector(dir, reach),
        drive,
      )
      aim(
        fore,
        hand,
        left
          .clone()
          .multiplyScalar(-side * 0.14)
          .addScaledVector(up, 0.32 + 0.12 * follow)
          .addScaledVector(dir, 0.79 + reach * 0.36),
        drive,
      )
    }

    // Keep the arms moving through the tracking shot.
    if (cheer > 0.001 && !gk) {
      // Remove alternating sprint arm swing before layering the celebration.
      for (const joint of [lookup[s + 'Clavicle'], upper, fore, hand])
        joint.quaternion.slerp(rest[bones.indexOf(joint)], cheer)
      const reachUp =
        hero && style === 0 ? 1 - smooth((cTime - 0.85) / 0.46) * (0.74 - 0.26 * pumpCycle) : 0
      turn(lookup[s + 'Clavicle'], dir, side * cheer * (0.07 + 0.15 * reachUp))
      if (hero && style === 0) {
        // Both hands skyward, then pull the elbows down toward the ribs.
        const lift = reachUp
        aim(upper, fore, left.clone().multiplyScalar(side).addScaledVector(dir, 0.24), cheer * lift)
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * 0.48)
            .addScaledVector(up, 1.55 * lift - 0.74)
            .addScaledVector(dir, 0.24),
          cheer,
        )
        aim(
          fore,
          hand,
          up
            .clone()
            .addScaledVector(dir, 0.55 - 0.43 * lift)
            .addScaledVector(left, -side * 0.16),
          cheer,
        )
        fistAmt = cheer * (1 - 0.74 * lift)
      } else if (hero) {
        // Multi-beat hero celebration:
        // Beat 1 & 2 (0..1.75s): energetic fist pumps with the opposite arm extended
        // Beat 3 (>1.75s): transitions smoothly into triumphant wide-open airplane run!
        const openRun = style === 2 ? smooth(cTime / 0.4) : smooth((cTime - 1.65) / 0.45)
        const pump = 0.5 + 0.5 * Math.sin(cTime * rhythm - 0.6)
        if (side === (p.id % 2 ? 1 : -1)) {
          // Pump arm: vigorous fist pumps -> triumphant wide wing
          const pumpUpper = left
            .clone()
            .multiplyScalar(side * (0.56 + 0.44 * openRun))
            .addScaledVector(up, -0.25 + 1.05 * pump * (1 - openRun) + 0.35 * openRun)
            .addScaledVector(dir, 0.48 * (1 - openRun) + 0.08 * openRun)
          const pumpFore = left
            .clone()
            .multiplyScalar(side * (-0.18 * (1 - openRun) + 0.95 * openRun))
            .addScaledVector(up, 0.88 * (1 - openRun) + 0.32 * openRun)
            .addScaledVector(dir, (0.58 - 0.76 * pump) * (1 - openRun) + 0.05 * openRun)
          aim(upper, fore, pumpUpper, cheer)
          aim(fore, hand, pumpFore, cheer)
          aim(hand, finger2, world(hand).sub(world(fore)), cheer)
          fistAmt = cheer * (1 - openRun * 0.7)
        } else {
          // Opposite arm: open wing and balance sweep
          const lift = 0.12 + 0.24 * Math.sin(cTime * 4.5) + 0.25 * openRun
          aim(
            upper,
            fore,
            left
              .clone()
              .multiplyScalar(side * (0.88 + 0.16 * openRun))
              .addScaledVector(up, lift)
              .addScaledVector(dir, -0.14 + 0.22 * Math.sin(cTime * 4.5)),
            cheer,
          )
          aim(
            fore,
            hand,
            left
              .clone()
              .multiplyScalar(side * (0.72 + 0.26 * openRun))
              .addScaledVector(up, lift + 0.28)
              .addScaledVector(dir, 0.28 * (1 - openRun)),
            cheer,
          )
          fistAmt = cheer * 0.35 * (1 - openRun)
        }
      } else {
        // Teammates: 3 distinct celebration styles by player ID so 11v11 teammates don't clone!
        const style = Math.abs(p.id) % 3
        const wave = Math.sin(cTime * rhythm + p.id * 1.3 + j * 0.5)
        if (style === 0) {
          // Double-arm high V fist pumps!
          aim(
            upper,
            fore,
            left
              .clone()
              .multiplyScalar(side * 0.62)
              .addScaledVector(up, 0.52 + 0.34 * wave)
              .addScaledVector(dir, 0.36),
            cheer,
          )
          aim(
            fore,
            hand,
            left
              .clone()
              .multiplyScalar(side * 0.28)
              .addScaledVector(up, 0.92)
              .addScaledVector(dir, 0.18 - 0.24 * wave),
            cheer,
          )
          fistAmt = cheer * 0.9
        } else if (style === 1) {
          // Single-arm emphatic pump + dynamic balance arm
          const mainSide = p.id % 2 ? -1 : 1
          if (side === mainSide) {
            aim(
              upper,
              fore,
              left
                .clone()
                .multiplyScalar(side * 0.58)
                .addScaledVector(up, 0.32 + 0.48 * wave)
                .addScaledVector(dir, 0.44),
              cheer,
            )
            aim(
              fore,
              hand,
              left
                .clone()
                .multiplyScalar(-side * 0.12)
                .addScaledVector(up, 0.95)
                .addScaledVector(dir, 0.34 - 0.42 * wave),
              cheer,
            )
            fistAmt = cheer * 0.95
          } else {
            aim(
              upper,
              fore,
              left
                .clone()
                .multiplyScalar(side * 0.65)
                .addScaledVector(up, -0.35 + 0.15 * wave)
                .addScaledVector(dir, -0.18),
              cheer * 0.65,
            )
            aim(
              fore,
              hand,
              left
                .clone()
                .multiplyScalar(side * 0.42)
                .addScaledVector(up, 0.12)
                .addScaledVector(dir, 0.62),
              cheer * 0.65,
            )
          }
        } else {
          // Wide soaring airplane celebration!
          const wingRoll = 0.22 * Math.sin(cTime * 4.2 + p.id) * side
          aim(
            upper,
            fore,
            left
              .clone()
              .multiplyScalar(side * 0.98)
              .addScaledVector(up, 0.16 + wingRoll)
              .addScaledVector(dir, -0.12),
            cheer,
          )
          aim(
            fore,
            hand,
            left
              .clone()
              .multiplyScalar(side * 0.96)
              .addScaledVector(up, 0.22 + wingRoll)
              .addScaledVector(dir, 0.04),
            cheer,
          )
        }
      }
    }

    // Turn toward the stand and cup the near ear after the first two fist pumps.
    if (listen && side === fallSide && !gk) {
      const head = rot(lookup._Head).multiply(headRestQ.clone().invert())
      const ear = headPos
        .clone()
        .add(new V(side * 0.176, 0.033, -0.021).applyQuaternion(head).multiplyScalar(scale))
      solveBlendedArmIK(
        upper,
        fore,
        hand,
        ear,
        up
          .clone()
          .negate()
          .addScaledVector(dir, 0.39)
          .addScaledVector(left, side * 0.55),
        listen,
      )
      orientPalm(
        hand,
        new V(0, 1, 0.12).applyQuaternion(head),
        new V(-side, 0, 0).applyQuaternion(head),
        listen,
      )
      fistAmt *= 1 - listen
      handSpread = listen
    }

    // 5. Defeat hands-on-hips with natural heavy breathing.
    if (stop > 0.001) {
      const hipTarget = world(thigh)
        .addScaledVector(left, side * 0.095 * scale)
        .addScaledVector(up, 0.092 * scale)
        .addScaledVector(dir, 0.068 * scale)
      solveBlendedArmIK(
        upper,
        fore,
        hand,
        hipTarget,
        left.clone().multiplyScalar(side).addScaledVector(dir, -0.68),
        stop,
      )
      aim(hand, finger2, up.clone().negate().addScaledVector(dir, 0.34), stop)
    }

    // 6. Goalkeeper ready stance & diving reach arms (2-link IK for clean, non-snapping extension).
    if (gk && gkReady > 0.001) {
      const breathHand = 0.014 * Math.sin(clock * 5.2 + p.id) * (1 - gkReach)
      const readyHand = live.at
        .clone()
        .addScaledVector(left, side * (0.305 + 0.025 * gkLow + side * shift * 0.02) * scale)
        .addScaledVector(dir, 0.3 * scale)
        .addScaledVector(
          up,
          (0.97 - 0.14 * gkLow + 0.16 * gkHigh + side * shift * 0.023) * scale + breathHand,
        )

      const shoulder = world(upper)
      readyHand
        .sub(shoulder)
        .clampLength(0, 0.49 * scale)
        .add(shoulder)
      const isLeadArm = side === diveSign
      const catchHeight = Math.max(0.16, gkTargetH)
      const diveHand = chestWorld
        .clone()
        .addScaledVector(diveAxis, (0.72 - 0.27 * gkHigh + (isLeadArm ? 0.04 : 0)) * scale)
        .addScaledVector(dir, (isLeadArm ? 0.26 : 0.33) * scale)
      diveHand.y =
        T.MathUtils.lerp(chestWorld.y, catchHeight, 0.96) + (isLeadArm ? -0.055 : 0.14) * scale
      diveHand.y = Math.max(diveHand.y, 0.14)

      const reach = 1 - (1 - gkReach) ** (isLeadArm ? 1.48 : 1.18)
      const handGoal = readyHand.lerp(diveHand, reach)
      const readyPole = left
        .clone()
        .multiplyScalar(side * 0.54)
        .addScaledVector(up, -0.82)
        .addScaledVector(dir, -0.37)
      const divePole = isLeadArm
        ? bodyLeft
            .clone()
            .multiplyScalar(side * 0.42)
            .addScaledVector(dir, -0.36)
        : dir
            .clone()
            .multiplyScalar(0.55)
            .addScaledVector(up, 0.55)
            .addScaledVector(diveAxis, -0.25)
      const armPole = readyPole.lerp(divePole, gkReach)
      const support = isLeadArm ? brace * (1 - grip) : 0
      if (support) {
        const palm = shoulder.clone().addScaledVector(dir, 0.16)
        palm.y = Math.max(0.055, shoulder.y - 0.46 * scale)
        handGoal.lerp(palm, support)
      }
      solveBlendedArmIK(upper, fore, hand, handGoal, armPole, gkReady)
      const fingers = world(hand).sub(world(fore)).normalize()
      fingers.lerp(dir, 0.38 * (1 - gkReach) + 0.36 * support)
      const inward = bodyLeft
        .clone()
        .multiplyScalar(-side)
        .addScaledVector(dir, 0.8 + 1.5 * gkReach)
      orientPalm(hand, fingers, inward.lerp(up.clone().negate(), support), gkReady)
      handSpread = gkReady
      fistAmt = 0
    }

    if (gk && grip > 0.001 && !anthem) {
      // Wrap the gloves around the lower sides of the ball. Use the rolled
      // shoulder axis so a diving keeper can secure it while getting up.
      const center = live.ballTarget ?? chestWorld.clone().addScaledVector(dir, 0.31 * scale)
      const wrist = center
        .clone()
        .addScaledVector(bodyLeft, side * 0.145)
        .addScaledVector(dir, -0.076)
        .addScaledVector(bodyDown, 0.046)
      const elbow = bodyLeft
        .clone()
        .multiplyScalar(side * 0.78)
        .addScaledVector(bodyDown, 0.94)
        .addScaledVector(dir, -0.45)
      solveBlendedArmIK(upper, fore, hand, wrist, elbow, grip, true)
      const tangent = dir.clone().addScaledVector(bodyDown, -0.4)
      const lower = smooth((chestWorld.y - center.y - 0.22) / 0.32)
      tangent.lerp(world(hand).sub(world(fore)).normalize(), 0.68 * lower)
      orientPalm(
        hand,
        tangent,
        bodyLeft.clone().multiplyScalar(-side).addScaledVector(bodyDown, -0.25),
        grip,
      )
      handSpread = grip
    }
    if (tossing && send > 0) {
      const extend = tossing * smooth(send / 0.09)
      const reach = world(upper)
        .addScaledVector(dir, 0.51 * scale)
        .addScaledVector(up, 0.065 * scale)
        .addScaledVector(left, side * 0.056)
      solveBlendedArmIK(upper, fore, hand, reach, up.clone().negate(), extend)
      orientPalm(hand, dir.clone(), left.clone().multiplyScalar(-side), extend)
      handSpread = extend
    }

    // 7. Free kick approach handoff arms.
    if (finish && w > 0) {
      const { drive: fDrive, lift, curl } = finish
      const swing = -side * fDrive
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

    if (throwWeight) {
      const center = throwCenter(new V(), live.at, dir, scale, throwing)
      const goal = center
        .clone()
        .addScaledVector(left, side * 0.136)
        .addScaledVector(up, -0.112 + 0.03 * release)
        .addScaledVector(dir, -0.07 * release)
      solveBlendedArmIK(
        upper,
        fore,
        hand,
        goal,
        left.clone().multiplyScalar(side).addScaledVector(up, 0.32),
        throwWeight,
      )
      orientPalm(
        hand,
        up.clone().addScaledVector(dir, 0.12 + release),
        left.clone().multiplyScalar(-side),
        throwWeight,
      )
      handSpread = throwWeight
    }
    // Keep the elbow outside the ribcage. Aim from an open shoulder so an
    // overhead reach never interpolates through the back of the shoulder.
    function gesture(
      out: number,
      height: number,
      forward: number,
      wristOut: number,
      wristHeight: number,
      wristForward: number,
      amount: number,
    ) {
      turn(lookup[s + 'Clavicle'], dir, side * Math.max(0, height + 0.18) * 0.19 * amount)
      aim(
        upper,
        fore,
        tmpV
          .copy(left)
          .multiplyScalar(side * (signal ? 0.35 : 1))
          .addScaledVector(dir, signal ? 0.8 : 0.24),
        amount * smooth((height + 0.3) / 0.8),
      )
      aim(
        upper,
        fore,
        tmpV
          .copy(left)
          .multiplyScalar(side * out)
          .addScaledVector(up, height)
          .addScaledVector(dir, forward),
        amount,
      )
      aim(
        fore,
        hand,
        tmpV
          .copy(left)
          .multiplyScalar(side * wristOut)
          .addScaledVector(up, wristHeight)
          .addScaledVector(dir, wristForward),
        amount,
      )
      aim(hand, finger2, tmpV, amount * 0.88)
      handSpread = amount
    }
    if (expression) {
      const main = side === fallSide
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.4 + side * 0.48 + p.id * 0.8)
      switch (acting) {
        case 'appeal': {
          const settle = smooth((elapsed - 0.92) / 0.86)
          const lift = main
            ? 0.8 + 0.16 * pulse - 0.75 * settle
            : 0.16 + 0.45 * beat + 0.18 * emphasis - 0.98 * settle
          gesture(
            0.65,
            lift,
            0.36,
            0.11,
            0.91 - 0.55 * settle,
            0.28 + 0.55 * settle + 0.2 * pulse,
            expression,
          )
          orientPalm(
            hand,
            world(hand).sub(world(fore)),
            left.clone().multiplyScalar(-side).addScaledVector(dir, 0.8),
            expression,
          )
          break
        }
        case 'protest':
          gesture(
            0.58 + 0.27 * emphasis,
            -0.74 + 0.35 * pulse,
            0.39,
            0.26 - 0.46 * pulse,
            0.18 + 0.52 * pulse + 0.26 * emphasis,
            0.82,
            expression,
          )
          orientPalm(hand, world(hand).sub(world(fore)), up, expression)
          break
        case 'calm':
          gesture(0.42, -0.65 - 0.12 * pulse, 0.45, 0.15, -0.15 - 0.28 * beat, 0.92, expression)
          orientPalm(
            hand,
            dir.clone().addScaledVector(up, -0.12 * beat),
            up.clone().negate(),
            expression,
          )
          break
        case 'warn':
          if (side === 1) {
            gesture(0.24, -0.64 + 0.29 * beat, 0.66, -0.05, 0.52 + 0.42 * pulse, 0.63, expression)
            fistAmt = 0.6 * expression
          } else {
            gesture(0.31, -0.97, -0.21, -0.18, -0.72, 0.43, expression * (1 - signal))
          }
          break
        case 'dismiss':
          if (side === 1) {
            gesture(0.89, 0.13 + 0.09 * emphasis, 0.42, 0.72, 0.18, 0.72, expression)
            fistAmt = 0.88 * expression
          }
          break
        case 'hurt':
          if (main) {
            const leg = world(thigh)
              .lerp(world(calf), 0.2)
              .addScaledVector(left, side * 0.06 * scale)
              .addScaledVector(dir, 0.085 * scale)
            solveBlendedArmIK(
              upper,
              fore,
              hand,
              leg,
              tmpV.copy(left).multiplyScalar(side).addScaledVector(dir, -0.48),
              expression,
            )
            aim(hand, finger2, tmpV.copy(up).negate(), expression)
          } else {
            gesture(0.44, -0.87, -0.33, -0.31, -0.68, 0.61, expression)
          }
          break
        case 'disbelief': {
          const head = rot(lookup._Head).multiply(headRestQ.clone().invert())
          const temple = headPos
            .clone()
            .add(new V(side * 0.153, 0.164, 0.02).applyQuaternion(head).multiplyScalar(scale))
          solveBlendedArmIK(
            upper,
            fore,
            hand,
            temple,
            left
              .clone()
              .multiplyScalar(side)
              .addScaledVector(dir, 0.64 + 0.28 * beat),
            expression,
            true,
          )
          orientPalm(
            hand,
            new V(-side * 0.43, 0.79, -0.12).applyQuaternion(head),
            new V(-side, -0.5, 0).applyQuaternion(head),
            expression,
          )
          break
        }
      }
    }
    if (stumble) gesture(0.86, 0.02, 0.46, 0.31, 0.18, 0.88, stumble)
    const contact =
      smooth((fall - 0.106) / 0.104) *
      (1 - smooth((fall - (side === fallSide ? 0.49 : 0.46)) / 0.14))
    const palmDown = smooth(contact / 0.52)
    if (contact) {
      // The palms touch ahead of the shoulders, with the elbows folding
      // outwards and back as the torso absorbs the impact.
      const wrist = live.at
        .clone()
        .addScaledVector(left, (side * 0.285 + fallSide * 0.035) * scale)
        .addScaledVector(dir, (side === fallSide ? 0.6 : 0.58) * scale)
      wrist.y = (0.034 + 0.14 * (1 - contact)) * scale
      const shoulder = world(upper)
      const reach = scale * (fore.position.length() + hand.position.length() - 0.009)
      // Keep the horizontal anchor fixed. Once beyond reach, lift the
      // hand off the turf rather than dragging it back underneath the chest.
      const dx = shoulder.x - wrist.x,
        dz = shoulder.z - wrist.z
      wrist.y = Math.max(
        wrist.y,
        shoulder.y - Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz)),
      )
      solveBlendedArmIK(
        upper,
        fore,
        hand,
        wrist,
        left
          .clone()
          .multiplyScalar(side * 0.56)
          .addScaledVector(dir, -1),
        contact,
        true,
      )
      // In this skeleton X points down the fingers and Y out of the palm.
      // Constrain both axes so the palms cannot turn upwards on contact.
      fore.rotateX(-side * 0.48 * contact)
      setWorld(
        hand,
        tmpQ.setFromEuler(tmpE.set(Math.PI, heading - Math.PI / 2 - side * 0.07, 0, 'YXZ')),
        palmDown,
      )
      handSpread = contact
    } else if (rising && side !== fallSide) {
      const prop = smooth((fall - 0.63) / 0.09) * rising
      const knee = world(thigh)
        .lerp(world(calf), 0.73)
        .addScaledVector(up, 0.096 * scale)
      solveBlendedArmIK(
        upper,
        fore,
        hand,
        knee,
        left.clone().multiplyScalar(side).addScaledVector(dir, -0.6),
        prop,
      )
      aim(hand, finger2, dir.clone().addScaledVector(up, -0.56), prop)
    } else if (slide) {
      const brace = side === fallSide
      if (!brace) {
        gesture(0.91, 0.05 + 0.32 * strike, 0.24, 0.61, 0.46, 0.59, slide)
      } else {
        const palm = live.at
          .clone()
          .addScaledVector(left, side * 0.38 * scale)
          .addScaledVector(dir, -0.34 * scale)
        palm.y = (0.034 + 0.12 * pushUp) * scale
        const weight = slide
        solveBlendedArmIK(
          upper,
          fore,
          hand,
          palm,
          tmpV
            .copy(left)
            .multiplyScalar(side)
            .addScaledVector(dir, -0.64)
            .addScaledVector(up, 0.36),
          weight,
        )
        setWorld(
          hand,
          tmpQ.setFromEuler(tmpE.set(Math.PI, heading - Math.PI / 2 + side * 1.25, 0, 'YXZ')),
          weight,
        )
        handSpread = weight
      }
    }
    if (side === -1 && anthem) {
      const heart = chestWorld
        .clone()
        .addScaledVector(left, 0.025 * scale)
        .addScaledVector(dir, 0.204 * scale)
        .addScaledVector(up, 0.055 * scale)
      solveBlendedArmIK(
        upper,
        fore,
        hand,
        heart,
        up.clone().multiplyScalar(-0.8).addScaledVector(left, -0.55).addScaledVector(dir, 0.55),
        anthem,
        true,
      )
      orientPalm(
        hand,
        left.clone().addScaledVector(up, 0.35).addScaledVector(dir, -0.07),
        dir.clone().negate(),
        anthem,
      )
    }
    if (side === -1 && signal) {
      gesture(0.25, 1, 0.18, -0.045, 1, 0.08, signal)
      // Rotate through the forearm so the face of the wrist-mounted card
      // stays visible to the player being cautioned.
      turn(fore, up, -0.54 * signal)
      aim(hand, finger2, up, signal)
      fistAmt = 0.48 * signal
    }
    if (light) continue
    // Finger articulation (relaxed curve, clenched fist on celebrations, open catching gloves for keepers).
    const baseCurl = handSpread > 0.5 ? 0.12 : 0.06
    for (let fIdx = 1; fIdx <= 4; fIdx++) {
      const finger = s + 'Finger' + fIdx
      if (side === 1 && expression && fIdx === 1 && (acting === 'warn' || acting === 'dismiss'))
        continue
      lookup[finger].rotateZ(baseCurl + 0.76 * fistAmt)
      lookup[finger + '1'].rotateZ(baseCurl * 1.4 + 0.92 * fistAmt)
      lookup[finger + '2'].rotateZ(baseCurl * 1.2 + 0.54 * fistAmt)
      const flat = Math.max(palmDown, side === fallSide ? slide : 0)
      if (flat) {
        lookup[finger].quaternion.slerp(
          tmpQ.setFromEuler(tmpE.set(0, -side * (fIdx - 2) * 0.055, 0.095)),
          flat,
        )
        lookup[finger + '1'].quaternion.slerp(tmpQ.identity(), flat)
        lookup[finger + '2'].quaternion.slerp(tmpQ, flat)
      }
    }
    lookup[s + 'Finger0'].rotateZ(0.46 * fistAmt + 0.12 * handSpread)
  }
}

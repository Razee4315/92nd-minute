import * as T from 'three'
import { Vector3 as V, Quaternion as Q } from 'three'
import { clamp, smooth, velocity, type Player } from './play'
import { type finishPose } from './finish'

const up = new V(0, 1, 0)
const tmpV = new V()
const tmpV2 = new V()
const tmpQ = new Q()
const tmpE = new T.Euler(0, 0, 0, 'YXZ')

export type GoalkeepingPose = {
  dive: number
  height: number
}

export type LivePose = {
  at: V
  heading: number
  clock: number
  wall?: boolean
  idle: number
  pace?: number
  cycle?: number
  kicking?: number
  celebrate?: number
  lead?: boolean
  bank?: number
  watch?: V
  defeat?: number
  load?: number
  throwing?: number
  slide?: number
  goalkeeping?: GoalkeepingPose
}

export type LiveFoot = {
  s: string
  foot: T.Bone
  q: Q
  level: number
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
    feet: [
      { locked: false, pos: new V(), yaw: 0 },
      { locked: false, pos: new V(), yaw: 0 },
    ],
  }
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const loop = (x: number) => x - Math.floor(x)
const defaultStrideRate = (speed: number) => 0.62 + 0.536 * Math.sqrt(Math.max(0, speed))
const dampAlpha = (dt: number, tau: number) => (dt > 0 ? 1 - Math.exp(-dt / tau) : 1)

const world = (b: T.Object3D) => b.getWorldPosition(new V())
const rot = (b: T.Object3D) => b.getWorldQuaternion(new Q())

function setWorld(b: T.Bone, q: Q, w = 1) {
  const local = rot(b.parent!).invert().multiply(q)
  b.quaternion.slerp(local, w)
}

function turn(b: T.Bone, axis: V, amount: number) {
  if (Math.abs(amount) < 1e-6) return
  setWorld(b, tmpQ.setFromAxisAngle(axis, amount).multiply(rot(b)))
}

function aim(b: T.Bone, child: T.Bone, target: V, w = 1) {
  if (w <= 0) return
  const tLenSq = target.lengthSq()
  if (tLenSq < 1e-10) return
  const dir = world(child).sub(world(b))
  if (dir.lengthSq() < 1e-10) return
  dir.normalize()
  const desired = tmpV.copy(target).divideScalar(Math.sqrt(tLenSq))
  const dot = T.MathUtils.clamp(dir.dot(desired), -1, 1)
  if (dot < -0.9995) {
    const ortho = Math.abs(dir.y) < 0.9 ? tmpV2.set(0, 1, 0) : tmpV2.set(1, 0, 0)
    ortho.cross(dir).normalize()
    tmpQ.setFromAxisAngle(ortho, Math.PI)
  } else {
    tmpQ.setFromUnitVectors(dir, desired)
  }
  setWorld(b, tmpQ.multiply(rot(b)), w)
}

function solveIK(hip: T.Bone, knee: T.Bone, foot: T.Bone, dest: V, poleIn: V) {
  const start = world(hip)
  const link = dest.clone().sub(start)
  const a = world(knee).distanceTo(start)
  const b = world(foot).distanceTo(world(knee))
  const rawLen = link.length()
  if (rawLen < 1e-5 || a < 1e-4 || b < 1e-4) return
  const minLen = Math.abs(a - b) + 0.002
  const maxLen = a + b - 0.0005
  const len = T.MathUtils.clamp(rawLen, minLen, maxLen)
  const axis = link.divideScalar(rawLen)
  const x = (a * a + len * len - b * b) / (2 * len)
  const pole = poleIn.clone().addScaledVector(axis, -poleIn.dot(axis))
  if (pole.lengthSq() < 1e-6) {
    pole.set(0, 1, 0).addScaledVector(axis, -axis.y)
    if (pole.lengthSq() < 1e-6) pole.set(1, 0, 0).addScaledVector(axis, -axis.x)
  }
  pole.normalize()
  const bend = axis
    .clone()
    .multiplyScalar(x)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - x * x)))
  aim(hip, knee, bend)
  aim(knee, foot, dest.clone().sub(world(knee)))
}

function solveBlendedArmIK(upper: T.Bone, fore: T.Bone, hand: T.Bone, dest: V, pole: V, w: number) {
  if (w <= 0) return
  if (w >= 0.999) {
    solveIK(upper, fore, hand, dest, pole)
    return
  }
  const prevUpper = upper.quaternion.clone()
  const prevFore = fore.quaternion.clone()
  solveIK(upper, fore, hand, dest, pole)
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
  const gk = live.goalkeeping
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
  const rate = Math.max(0.35, state.cycleRate || defaultStrideRate(effectiveSpeed))
  const accelForward = T.MathUtils.clamp(state.accel.dot(dir) / 6, -1, 1)
  const brake = smooth((-accelForward - 0.12) / 0.7) * smooth(effectiveSpeed / 1.4)
  const bank = state.bank

  // Standing weight: only treat legs as standing-idle when actually slow,
  // avoiding dragging the swinging foot when callers pass idle = 1 - smooth(pace / 2.6).
  const standWeight = live.wall ? 1 : clamp(idleRaw * (1 - smooth((effectiveSpeed - 0.15) / 0.55)))
  const gkReady = gk
    ? Math.max(smooth(diveMag / 0.12), 1 - smooth((effectiveSpeed - 1.8) / 2.2))
    : 0
  const gkPoseBlend = gk ? Math.max(smooth(diveMag / 0.22), 0) : 0

  // Place root and ground shadow.
  root.rotation.set(0, heading, 0, 'YXZ')
  root.position.copy(live.at)
  if (finish) root.position.lerp(finish.root, w)
  shade.position.copy(root.position).y = 0.005
  shade.material.opacity = T.MathUtils.clamp(1 - Math.max(0, live.at.y) * 1.75, 0.15, 1)

  // Reset bones and blend locomotion clips using live.clock.
  bones.forEach((b, i) => b.quaternion.copy(rest[i]))
  clip('run_slow_01', loop(phase + 0.9))
  const run = smooth((effectiveSpeed - 2.3) / 2.3)
  const sprint = smooth((effectiveSpeed - 4.8) / 2.35)
  if (run) clip('run_neutral_01', loop(phase + 0.94), run)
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
  if (effectiveSpeed < 3.6 && Math.abs(accelForward) > 0.12) {
    const transW = (1 - smooth((effectiveSpeed - 1.2) / 2.4)) * Math.abs(accelForward) * 0.36
    clip(accelForward > 0 ? 'walk_to_run' : 'run_to_walk', accelForward > 0 ? 0.52 : 0.48, transW)
    if (accelForward < -0.18) clip('run_stop', 0.72, transW * 0.85)
  }

  const idleClipWeight = live.wall
    ? 1
    : clamp(Math.max(standWeight, idleRaw * 0.55 * (1 - smooth(effectiveSpeed / 2.2))))
  if (idleClipWeight > 0.001) {
    clip('idle_breathe_01', 0.5 + 0.42 * Math.sin(clock * 1.18 + p.id * 1.37), idleClipWeight)
  }

  // Celebrations & kicking envelopes.
  const celebTime = live.celebrate
  const cheer = celebTime !== undefined ? smooth(celebTime / 0.32) : 0
  const k = live.kicking ?? 1
  const drive = smooth((k + 0.17) / 0.068) * (1 - smooth((k - 0.114) / 0.179))
  const follow = smooth((k + 0.075) / 0.165)

  const slide = smooth((live.slide ?? 0) / 0.22) * smooth((0.59 - (live.slide ?? 0)) / 0.12)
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
      0.768 - 0.065 * gkLow + 0.03 * gkHigh + 0.009 * Math.sin(clock * 5.2 + p.id)
    const divePelvisY =
      0.66 - 0.3 * gkLow + 0.38 * gkHigh - Math.min(0.32, Math.max(0, live.at.y) * 0.42)
    const targetGkPelvisY = T.MathUtils.lerp(readyPelvisY, Math.max(0.32, divePelvisY), gkReach)
    pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, targetGkPelvisY, gkReady)
  }

  // Free kick approach handoff into film finishPose (only when arena.ts hands off at t in (-0.65,-0.49)).
  if (finish && w > 0) {
    bones.forEach((b, i) => b.quaternion.slerp(rest[i], w))
    pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, finish.h / scale, w)
  }

  if (slide) pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, 0.245, slide)
  root.updateMatrixWorld(true)
  if (slide) turn(lookup._Spine, left, -0.67 * slide)
  if (throwWeight) turn(lookup._Spine, left, (release * 0.62 - 0.22) * throwWeight)

  // Spine, pelvis, turning & action torso rotations.
  const nonSpecial = (1 - drive) * (1 - w) * (1 - gkReady * smooth(diveMag / 0.18))
  const turnWeight = smooth(effectiveSpeed / 2.2) * nonSpecial
  if (Math.abs(bank) > 0.001 && turnWeight > 0.001) {
    turn(pelvis, dir, -bank * 0.35 * turnWeight)
    turn(lookup._Spine1, dir, -bank * 0.65 * turnWeight)
  }
  // Subtle shoulder/chest lead into turns.
  const turnLead = T.MathUtils.clamp(state.yawRate * 0.075, -0.22, 0.22) * turnWeight * (1 - stop)
  if (Math.abs(turnLead) > 0.001) {
    turn(lookup._Spine2, up, turnLead)
  }

  // Running / accelerating / braking torso pitch (and compensate run_fast_02 heavy slump).
  if (nonSpecial > 0.001) {
    const fast02Fix = p.id % 2 === 0 ? -0.14 * sprint : 0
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
  const pumpCycle = cTime > 0 ? Math.sin(cTime * 7.2) : 0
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
  root.updateMatrixWorld(true)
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
    targetHeadPitch = T.MathUtils.lerp(targetHeadPitch, celebPitch, cheer)
    targetHeadRoll = T.MathUtils.lerp(targetHeadRoll, celebRoll, cheer)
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
    root.updateMatrixWorld(true)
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

  // Eyes, blinks, and jaw driven by live.clock (never frozen at t = -1.3).
  const blink = Math.pow(Math.max(0, Math.cos(clock * 1.92 + p.id)), 85)
  const eyeSaccade = 0.055 * Math.sin(clock * 2.9 + p.id * 2.1) + eyeBiasYaw * 0.35
  for (const side of ['L', 'R']) {
    lookup['_' + side + 'EyeBlinkTop'].rotateZ(0.31 * blink)
    lookup['_' + side + 'Eye'].rotateY(eyeSaccade)
  }
  lookup._MJaw.rotateZ(
    0.04 + 0.024 * Math.sin(clock * 4.4 + p.id) + 0.045 * sprint + (hero ? 0.31 : 0.21) * cheer,
  )

  // Precompute rolled body axes for goalkeeper dive limbs.
  const bodyUp = up.clone().applyAxisAngle(dir, gkRoll)
  const bodyDown = bodyUp.clone().negate()
  const bodyLeft = left.clone().applyAxisAngle(dir, gkRoll)
  const diveAxis = left.clone().multiplyScalar(diveSign)
  const hipWorld = world(pelvis)
  const chestWorld = world(lookup._Spine2)

  // Solve legs (world-space anti-slide foot locking) and arms for both sides.
  for (const [j, { s, foot, thigh, calf, toe, q, level, occlusion }] of feet.entries()) {
    const side = j ? -1 : 1
    const cycle = phase + 0.5 * j
    const age = cycle - Math.round(cycle)
    const stanceHalf = T.MathUtils.clamp(0.24 - 0.012 * effectiveSpeed, 0.13, 0.24)
    const rawPlanted = 1 - smooth((Math.abs(age) - stanceHalf) / 0.095)
    const planted = Math.max(stop, standWeight, rawPlanted)

    const current = world(foot)
    const normal = rot(foot)
    const sole = -scale * level + (live.wall ? live.at.y : 0)

    // Ideal analytical stance foot target (continuous across speed -> 0, uses actual travel velocity).
    const stanceWidth =
      T.MathUtils.lerp(
        T.MathUtils.lerp(0.102, 0.138, standWeight),
        0.235,
        gkReady * (1 - gkReach),
      ) * scale
    const useVel = moveSpeed > 0.15 ? moveVel : tmpV.copy(dir).multiplyScalar(effectiveSpeed)
    const idealStand = live.at
      .clone()
      .addScaledVector(left, side * stanceWidth)
      .addScaledVector(useVel, (-age / rate) * (1 - standWeight))
      .addScaledVector(dir, side * (live.wall ? 0.025 : 0.072) * scale * standWeight)
    idealStand.y = sole

    // World-space foot locking prevents turf sliding during running, turns, acceleration & braking.
    const lock = state.feet[j]
    const canLock =
      !live.wall && drive < 0.08 && w < 0.08 && gkReach < 0.06 && rawPlanted + standWeight > 0.62
    if (canLock) {
      if (!lock.locked) {
        // Land smoothly near the clip's touch-down foot projection blended with ideal stride.
        const landX = T.MathUtils.lerp(idealStand.x, current.x, 0.3)
        const landZ = T.MathUtils.lerp(idealStand.z, current.z, 0.3)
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
        const yawDiff = Math.abs(wrapAngle(heading - lock.yaw))
        const maxReach = (standWeight > 0.65 ? 0.32 : 0.64) * scale
        if (dist > maxReach || (standWeight > 0.65 && yawDiff > 0.52)) {
          const pull = dampAlpha(Math.max(dt, 0.016), 0.07)
          lock.pos.lerp(idealStand, pull)
          lock.yaw = lock.yaw + wrapAngle(heading - lock.yaw) * pull
        }
      }
    } else if (rawPlanted + standWeight < 0.32 || drive >= 0.08 || gkReach >= 0.06 || live.wall) {
      lock.locked = false
    }

    const standTarget = lock.locked ? lock.pos : idealStand
    const dest = current.clone().lerp(standTarget, planted)

    // Heel-strike -> flat -> toe-off foot pitch during moving stance.
    let footPitch = 0
    if (moveSpeed > 0.45 && standWeight < 0.65 && !live.wall) {
      const heelStrike = smooth((-age - 0.04) / 0.13)
      const pushOff = smooth((age - 0.045) / 0.14)
      footPitch = -0.16 * heelStrike + 0.32 * pushOff
      dest.y += 0.024 * scale * pushOff * planted
    }
    if (live.wall && live.at.y > 0.015) {
      // Slight athletic knee tuck during free-kick wall jump.
      dest.y += 0.075 * scale * smooth(live.at.y / 0.26)
    }

    const stanceYaw = lock.locked ? lock.yaw : heading
    const flat = new Q().setFromEuler(new T.Euler(footPitch, stanceYaw, 0, 'YXZ')).multiply(q)
    const footQ = normal.slerp(flat, planted)

    // Live kicking leg & plant foot.
    if (drive > 0.001) {
      const kickLoad = smooth(-k / 0.126)
      const kickRelease = smooth(k / 0.138)
      const swing = j === 0
      const contactPos = live.at
        .clone()
        .addScaledVector(dir, swing ? 0.56 + impactX - 0.78 * kickLoad + 0.36 * kickRelease : 0.261)
        .addScaledVector(left, swing ? -0.045 + 0.16 * kickLoad - 0.15 * kickRelease : -0.207)
      contactPos.y = swing ? 0.143 + 0.412 * kickLoad + 0.398 * kickRelease : -level * scale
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
      dest.lerp(diveFoot, gkReach)
      const diveFootQ = new Q()
        .setFromEuler(new T.Euler(0.42 * gkReach, heading, 0, 'YXZ'))
        .multiply(q)
        .premultiply(new Q().setFromAxisAngle(dir, gkRoll * 0.85))
      footQ.slerp(diveFootQ, gkReach)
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
    if (slide) {
      const extended = live.at
        .clone()
        .addScaledVector(dir, side > 0 ? 0.88 : 0.53)
        .addScaledVector(left, side * 0.16)
      extended.y = 0.122
      dest.lerp(extended, slide)
      kneePole.lerp(up, slide)
      footQ.slerp(new Q().setFromAxisAngle(left, -1.2).multiply(flat), slide)
    }
    solveIK(thigh, calf, foot, dest, kneePole)
    setWorld(foot, footQ)
    toe.quaternion.slerp(
      rest[bones.indexOf(toe)],
      gk && gkReach > 0.1 ? 1 : Math.max(planted * (1 - smooth((age - 0.05) / 0.14)), w),
    )

    const anchor = world(foot)
    occlusion.position.copy(anchor).addScaledVector(dir, 0.065).y = 0.008
    occlusion.rotation.z = stanceYaw
    occlusion.material.opacity = 1 - smooth((anchor.y - 0.115) / 0.26)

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
      const breathe = 0.03 * Math.sin(clock * 2.1 + p.id)
      aim(
        upper,
        fore,
        left
          .clone()
          .multiplyScalar(side * (0.24 - 0.06 * tuck))
          .addScaledVector(up, -1)
          .addScaledVector(dir, 0.22 + 0.12 * tuck + breathe),
        1,
      )
      aim(
        fore,
        hand,
        left
          .clone()
          .multiplyScalar(-side * (0.78 + 0.12 * tuck))
          .addScaledVector(up, -0.45 + 0.18 * tuck)
          .addScaledVector(dir, 0.28 + 0.1 * tuck),
        1,
      )
    } else if (!gk || gkReady < 0.99) {
      // 2. Natural fluid arms during running, turning, braking & standing (NO stiff static idle lock!).
      const turnAmt = clamp(Math.abs(bank) * 3.1) * smooth(effectiveSpeed / 1.8)
      const flare =
        Math.max(turnAmt * 0.85, brake * 0.7) * (1 - drive) * (1 - cheer) * (1 - stop) * (1 - w)
      if (flare > 0.02) {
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
          flare * 0.28,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * 0.24)
            .addScaledVector(up, -0.35)
            .addScaledVector(dir, 0.72 + 0.18 * armSwingPhase),
          flare * 0.24,
        )
      }
      // Subtle athletic elbow softness when standing idle (keeps idle_breathe_01 natural & relaxed).
      if (standWeight > 0.05 && !cheer && !stop && !drive && !gk) {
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
          .multiplyScalar(side * 0.28)
          .addScaledVector(up, -0.08 + 0.18 * follow)
          .addScaledVector(dir, reach + 0.58),
        drive,
      )
    }

    // 4. Expressive, non-freezing goal celebrations!
    if (cheer > 0.001 && !gk) {
      if (hero) {
        // Multi-beat hero celebration:
        // Beat 1 & 2 (0..1.75s): energetic right-arm fist pumps + left-arm soaring wing
        // Beat 3 (>1.75s): transitions smoothly into triumphant wide-open airplane run!
        const openRun = smooth((cTime - 1.65) / 0.45)
        const pump = 0.5 + 0.5 * Math.sin(cTime * 7.2 - 0.6)
        if (side === -1) {
          // Right arm: vigorous fist pumps -> triumphant wide wing
          const pumpUpper = left
            .clone()
            .multiplyScalar(-0.56 - 0.44 * openRun)
            .addScaledVector(up, -0.25 + 1.05 * pump * (1 - openRun) + 0.35 * openRun)
            .addScaledVector(dir, 0.48 * (1 - openRun) + 0.08 * openRun)
          const pumpFore = left
            .clone()
            .multiplyScalar(0.18 * (1 - openRun) - 0.95 * openRun)
            .addScaledVector(up, 0.88 * (1 - openRun) + 0.32 * openRun)
            .addScaledVector(dir, (0.58 - 0.76 * pump) * (1 - openRun) + 0.05 * openRun)
          aim(upper, fore, pumpUpper, cheer)
          aim(fore, hand, pumpFore, cheer)
          aim(hand, finger2, world(hand).sub(world(fore)), cheer)
          fistAmt = cheer * (1 - openRun * 0.7)
        } else {
          // Left arm: athletic open wing / triumphant balance sweep
          const lift = 0.12 + 0.24 * Math.sin(cTime * 4.5) + 0.25 * openRun
          aim(
            upper,
            fore,
            left
              .clone()
              .multiplyScalar(0.88 + 0.16 * openRun)
              .addScaledVector(up, lift)
              .addScaledVector(dir, -0.14 + 0.22 * Math.sin(cTime * 4.5)),
            cheer,
          )
          aim(
            fore,
            hand,
            left
              .clone()
              .multiplyScalar(0.72 + 0.26 * openRun)
              .addScaledVector(up, lift + 0.28)
              .addScaledVector(dir, 0.28 * (1 - openRun)),
            cheer,
          )
          fistAmt = cheer * 0.35 * (1 - openRun)
        }
      } else {
        // Teammates: 3 distinct celebration styles by player ID so 11v11 teammates don't clone!
        const style = Math.abs(p.id) % 3
        const wave = Math.sin(cTime * 6.5 + p.id * 1.3 + j * 0.5)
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
        .addScaledVector(left, side * 0.25 * scale)
        .addScaledVector(dir, 0.35 * scale)
        .addScaledVector(up, (0.94 - 0.24 * gkLow + 0.3 * gkHigh) * scale + breathHand)

      const isLeadArm = side === diveSign
      const catchHeight = Math.max(0.16, gkTargetH)
      const diveHand = chestWorld
        .clone()
        .addScaledVector(diveAxis, (0.82 + 0.08 * (1 - gkHigh)) * scale)
        .addScaledVector(dir, (isLeadArm ? 0.24 : 0.21) * scale)
      diveHand.y =
        T.MathUtils.lerp(chestWorld.y, catchHeight, 0.96) + (isLeadArm ? -0.06 : 0.08) * scale
      diveHand.y = Math.max(diveHand.y, 0.14)

      const handGoal = readyHand.lerp(diveHand, gkReach)
      const readyPole = left
        .clone()
        .multiplyScalar(side * 0.85)
        .addScaledVector(up, -0.45)
        .addScaledVector(dir, -0.58)
      const divePole = dir
        .clone()
        .multiplyScalar(-0.48)
        .addScaledVector(bodyLeft, side * 0.42)
        .addScaledVector(up, -0.22)
      const armPole = readyPole.lerp(divePole, gkReach)

      solveBlendedArmIK(upper, fore, hand, handGoal, armPole, gkReady)

      const readyPalm = dir
        .clone()
        .multiplyScalar(0.86)
        .addScaledVector(left, -side * 0.26)
        .addScaledVector(up, 0.22)
      const divePalm = handGoal.clone().sub(world(fore))
      aim(hand, finger2, readyPalm.lerp(divePalm, gkReach), gkReady)
      handSpread = gkReady
      fistAmt = 0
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
      const goal = live.at
        .clone()
        .addScaledVector(dir, -0.2 + release * 0.83)
        .addScaledVector(left, side * 0.136)
      goal.y = 1.99 + 0.09 * Math.sin(release * Math.PI) - 0.27 * release
      solveBlendedArmIK(
        upper,
        fore,
        hand,
        goal,
        left.clone().multiplyScalar(side).addScaledVector(up, 0.32),
        throwWeight,
      )
      handSpread = throwWeight
    }
    if (slide) {
      aim(
        upper,
        fore,
        left
          .clone()
          .multiplyScalar(side * 0.64)
          .addScaledVector(up, -0.65)
          .addScaledVector(dir, -0.57),
        slide,
      )
      aim(fore, hand, dir.clone().multiplyScalar(-0.83).addScaledVector(up, -0.43), slide)
    }
    // Finger articulation (relaxed curve, clenched fist on celebrations, open catching gloves for keepers).
    const baseCurl = handSpread > 0.5 ? 0.12 : 0.06
    for (let fIdx = 1; fIdx <= 4; fIdx++) {
      const finger = s + 'Finger' + fIdx
      lookup[finger].rotateZ(baseCurl + 0.76 * fistAmt)
      lookup[finger + '1'].rotateZ(baseCurl * 1.4 + 0.92 * fistAmt)
      lookup[finger + '2'].rotateZ(baseCurl * 1.2 + 0.54 * fistAmt)
    }
    lookup[s + 'Finger0'].rotateZ(0.46 * fistAmt + 0.12 * handSpread)
  }
}

import assert from 'node:assert/strict'
import { decodeMotion } from './src/motionLibrary'
import fs from 'node:fs'
import * as T from 'three'
import { Vector3 as V, Quaternion as Q } from 'three'
import {
  animateLive,
  createLiveState,
  type LiveFoot,
  type LivePose,
  type LiveRig,
} from './src/liveMotion'
import { createKickKinematics, evaluateKick, dominantFoot, shareForearmTwist, softClampReach } from './src/motionHelpers'
import { expression } from './src/expressions'
import { riseAt, riseSeconds } from './src/captured'
import { Match } from './src/match'
import { kneesFrom, kneesTo } from './src/moments'
import { players, slideDuration, smooth, throwCenter, throwLoad } from './src/play'

const packed = fs.readFileSync(process.env.MOTION_BIN ?? 'public/players/motion.bin')
const motion = decodeMotion(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) as ArrayBuffer)
const bodyBin = fs.readFileSync('public/players/m301_body.bin')

function loadBodyGeo() {
  const buf = bodyBin.buffer.slice(bodyBin.byteOffset, bodyBin.byteOffset + bodyBin.byteLength)
  const [count, indexCount] = new Uint32Array(buf, 0, 2)
  const g = new T.BufferGeometry()
  let offset = 8
  for (const [key, n, Type] of [
    ['position', 3, Float32Array],
    ['normal', 3, Float32Array],
    ['uv', 2, Float32Array],
    ['skinIndex', 4, Uint16Array],
    ['skinWeight', 4, Float32Array],
  ] as const) {
    const a = new Type(buf, offset, count * n)
    offset += a.byteLength
    g.setAttribute(key, new T.BufferAttribute(a, n))
  }
  g.setIndex(new T.BufferAttribute(new Uint16Array(buf, offset, indexCount), 1))
  return g
}

const bodyGeo = loadBodyGeo()
const bodyPosAttr = bodyGeo.getAttribute('position')
const handVerts: [number[], number[]] = [[], []]
const bootVerts: number[] = []
for (let i = 0; i < bodyPosAttr.count; i++) {
  const x = bodyPosAttr.getX(i)
  if (Math.abs(x) > 0.59) handVerts[Number(x < 0)].push(i)
  if (bodyPosAttr.getY(i) < 0.15) bootVerts.push(i)
}

function buildRig(playerId: number) {
  const player = players.find((p) => p.id === playerId) ?? { ...players[0], id: playerId }
  const root = new T.Group()
  const bones: T.Bone[] = motion.rig.map(
    ([name, , x, y, z, ...q]) => {
      const b = new T.Bone()
      b.name = name
      b.position.set(x, y, z)
      b.quaternion.fromArray(q).normalize()
      return b
    },
  )
  motion.rig.forEach(([, parent], i) => {
    if (parent >= 0) bones[parent].add(bones[i])
  })
  root.add(bones[0])
  root.updateMatrixWorld(true)
  const lookup: Record<string, T.Bone> = Object.fromEntries(bones.map((b) => [b.name, b]))
  const rest = bones.map((b) => b.quaternion.clone())
  const headRestQ = lookup._Head.getWorldQuaternion(new Q())

  const feet: LiveFoot[] = ['_L_', '_R_'].map((s, index) => {
    const foot = lookup[s + 'Foot']
    const base = foot.getWorldPosition(new V())
    const pts: V[] = []
    for (let j = 0; j < bodyPosAttr.count; j++) {
      if (bodyPosAttr.getY(j) < 0.157 && Math.sign(bodyPosAttr.getX(j)) === (index === 0 ? 1 : -1))
        pts.push(new V().fromBufferAttribute(bodyPosAttr, j).sub(base))
    }
    const level = Math.min(...pts.map((v) => v.y))
    const hull = new Set<V>()
    for (let pitch = -1.5; pitch <= 1.5; pitch += 0.09) {
      for (let roll = -1; roll <= 1; roll += 0.2) {
        const axis = new V(roll, Math.cos(pitch), -Math.sin(pitch))
        hull.add(pts.reduce((a, b) => (a.dot(axis) < b.dot(axis) ? a : b)))
      }
    }
    const toLocal = foot.getWorldQuaternion(new Q()).invert()
    const support = Array.from(hull, (p) => p.clone().applyQuaternion(toLocal))
    const occlusion = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
    return {
      s,
      foot,
      q: foot.getWorldQuaternion(new Q()),
      level,
      support,
      occlusion,
      thigh: lookup[s + 'Thigh'],
      calf: lookup[s + 'Calf'],
      toe: lookup[s + 'Toe0'],
    }
  })

  const sk = new T.Skeleton(bones)
  const body = new T.SkinnedMesh(bodyGeo, new T.MeshBasicMaterial())
  root.add(body)
  body.bind(sk, new T.Matrix4())
  const scale = player.height / 1.821
  root.scale.setScalar(scale)
  const shade = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
  const pelvisRestX = bones[0].position.x

  const temp = new Q()
  const dest = new Q()
  function clip(name: string, f: number, w = 1) {
    if (w <= 0) return
    const { frames, ids } = motion.clips[name]
    const u = Math.max(0, Math.min(1, f)) * (frames.length - 1)
    const j = Math.floor(u)
    const frac = u - j
    const a = frames[j]
    const b = frames[Math.min(j + 1, frames.length - 1)]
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

  const rig: LiveRig = {
    player,
    root,
    bones,
    lookup,
    rest,
    feet,
    headRestQ,
    shade,
    scale,
    impactX: -0.264,
    clip,
    phaseAt: () => 0,
  }
  const state = createLiveState()
  const step = (pose: LivePose) => {
    bones[0].position.x = pelvisRestX
    animateLive(rig, state, -1.3, pose)
    root.updateMatrixWorld(true)
    sk.update()
  }
  const pos = (name: string) => lookup['_' + name].getWorldPosition(new V())
  const minY = (indices: number[]) => {
    const pt = new V()
    let y = Infinity
    for (const i of indices) {
      pt.fromBufferAttribute(bodyPosAttr, i)
      body.applyBoneTransform(i, pt).applyMatrix4(body.matrixWorld)
      y = Math.min(y, pt.y)
    }
    return y
  }
  return { rig, state, body, pelvisRestX, step, pos, minY }
}

// --- 1. Pure Math Helper Invariants ---
{
  // shareForearmTwist: 3rd-order match near 0, bounded, C-infinity continuous across +/-pi
  assert.ok(Math.abs(shareForearmTwist(0)) < 1e-12)
  assert.ok(Math.abs(shareForearmTwist(0.4) - 0.4) < 0.002)
  assert.ok(Math.abs(shareForearmTwist(Math.PI)) < 1e-12)
  assert.ok(Math.abs(shareForearmTwist(Math.PI - 1e-4) - shareForearmTwist(-Math.PI + 1e-4)) < 1e-3)
  for (let a = -Math.PI; a <= Math.PI; a += 0.05) {
    assert.ok(Math.abs(shareForearmTwist(a)) < 1.45)
  }

  // softClampReach: monotonic, exact when flexed, cushioned near full extension
  let prev = 0
  for (let r = 0.05; r <= 1.2; r += 0.01) {
    const c = softClampReach(r, 0.02, 0.8, 0.068)
    assert.ok(c >= prev - 1e-9 && c < 0.8)
    if (r < 0.74) assert.ok(Math.abs(c - r) < 1e-9)
    prev = c
  }
  assert.equal(dominantFoot(10), 0)
  assert.equal(dominantFoot(9), 1)
}

// --- 2. Skinned-Mesh Geometric Invariants (Mirrors tools/pose-test.mjs) ---
{
  let lowest = Infinity
  let palmGap = 0
  let kneeGap = 0
  let braceGap = 0
  let palmDrift = 0
  let elbow = Infinity

  for (const id of [-6, 9]) {
    const actor = buildRig(id)
    for (const heading of [-Math.PI / 2, 0.78]) {
      const at = new V(37, 0, 6)
      const sample = (pose: Partial<LivePose>) => {
        actor.step({ at, heading, idle: 1, pace: 0, clock: 0, ...pose })
        for (const b of actor.rig.bones) {
          assert.ok(Number.isFinite(b.matrixWorld.elements[13]), 'Invalid transform ' + b.name)
        }
        const heights = handVerts.map((v) => actor.minY(v))
        lowest = Math.min(lowest, ...heights, actor.minY(bootVerts))
        return heights
      }

      const anchors: (V | undefined)[] = [undefined, undefined]
      for (let i = 0; i <= 90; i++) {
        const fall = i / 90
        const clock = fall * 2.25
        const heights = sample({ fall, clock, reaction: 'hurt', reactionTime: clock - 0.2 })
        if (fall < 0.25 || fall > 0.42) continue
        palmGap = Math.max(palmGap, ...heights)
        for (const [index, side] of ['L_', 'R_'].entries()) {
          for (const joint of ['Calf', 'Forearm']) {
            const q = actor.rig.lookup['_' + side + joint].quaternion
            const segment = new V(1, 0, 0).applyQuaternion(q)
            assert.ok(
              Math.abs(segment.z) <= 0.02 &&
                segment.y <= 0.02 &&
                (joint !== 'Calf' || Math.abs(q.x) <= 0.02),
              `Off-axis bend in ${side}${joint} at fall=${fall}`,
            )
          }
          const hand = actor.pos(side + 'Hand')
          anchors[index] ??= hand
          palmDrift = Math.max(palmDrift, hand.distanceTo(anchors[index]!))
          const arm = actor.pos(side + 'UpperArm')
          const elb = actor.pos(side + 'Forearm')
          elbow = Math.min(elbow, arm.clone().sub(elb).angleTo(hand.clone().sub(elb)))
          kneeGap = Math.max(kneeGap, actor.pos(side + 'Calf').y)
          const facing = new V(0, 1, 0).transformDirection(
            actor.rig.lookup['_' + side + 'Hand'].matrixWorld,
          )
          assert.ok(facing.y <= -0.94, `Palm turned away from turf at fall=${fall}: ${facing.y}`)
        }
      }

      for (let i = 58; i >= 0; i--) {
        const slide = i / 100
        const heights = sample({ slide, clock: 4 - slide })
        if (slide >= 0.31 && slide <= 0.39) {
          braceGap = Math.max(braceGap, motion.live.tackle_slide ? Math.min(...heights) : heights[id % 2 ? 1 : 0])
        }
      }

      const forward = new V(Math.sin(heading), 0, Math.cos(heading))
      const checks: Partial<LivePose>[] = [
        { reaction: 'disbelief', reactionTime: 1 },
        { reaction: 'hurt', reactionTime: 0.6 },
        { celebrate: 3.1, celebrationStyle: 1, lead: true, pace: 5.5, cycle: 0.3 },
        { anthem: 1 },
        { wall: true },
        { throwing: -0.3 },
        { throwing: 0 },
        { reaction: 'warn', signal: 1, reactionTime: 1 },
      ]
      for (const [index, pose] of checks.entries()) {
        sample({ ...pose, clock: 6 + index })
        const wrists = ['L_', 'R_'].map((side) => actor.pos(side + 'Hand'))
        if (pose.wall) assert.ok(wrists[0].distanceTo(wrists[1]) >= 0.11, 'Wall wrists overlap')
        if (pose.reaction === 'disbelief') {
          assert.ok(
            wrists.every((h) => h.distanceTo(actor.pos('Head')) >= 0.18),
            'Disbelief hands inside head',
          )
        }
        if (pose.celebrate) {
          const side = id % 2 ? 'R_' : 'L_'
          assert.ok(
            actor.pos(side + 'Forearm').y <= actor.pos(side + 'Hand').y,
            'Inverted elbow at ear',
          )
        }
        if (pose.throwing !== undefined) {
          const center = throwLoad(throwCenter(new V(), at, forward, actor.rig.scale, pose.throwing), forward, actor.rig.scale, pose.throwing)
          assert.ok(
            wrists.every((h) => h.distanceTo(center) <= 0.215),
            'Throw-in out of reach',
          )
        }
      }
    }
  }

  assert.ok(lowest > -0.008, `Hand or boot penetrated turf: ${lowest}`)
  // A captured slide may keep its hand just off the grass; the coded one always leans on it.
  assert.ok(palmGap < 0.008 && braceGap < (motion.live.tackle_slide ? 0.14 : 0.008), `Floating palm: ${palmGap}, ${braceGap}`)
  assert.ok(kneeGap < (motion.live.fall ? 0.3 : 0.12), `Floating knee: ${kneeGap}`)
  assert.ok(palmDrift < 0.01, `Planted hand drifted: ${palmDrift}`)
  assert.ok(elbow > 0.72, `Elbow folded too tightly: ${elbow}`)

  // Keeper sway amplitude & outfield handoff reset across 30/60/120 Hz
  const keeper = buildRig(-1)
  const pelvis = keeper.rig.bones[0]
  const basePose: Omit<LivePose, 'clock'> = {
    at: new V(),
    heading: 0,
    idle: 1,
    pace: 0,
    goalkeeping: { dive: 0, height: 1 },
  }
  let peak = 0
  for (const fps of [30, 60, 120]) {
    for (let frame = 0; frame < 5 * fps; frame++) {
      keeper.step({ ...basePose, clock: frame / fps })
      peak = Math.max(peak, Math.abs(pelvis.position.x - keeper.pelvisRestX))
    }
  }
  assert.ok(peak > 0.01 && peak <= 0.02901, `Keeper sway out of range: ${peak}`)
  // Relaxed players sway with their own capture, so compare with one who never kept goal.
  const plain = { at: basePose.at, heading: 0, idle: 1, pace: 0, clock: 6 }
  const outfield = buildRig(-1)
  outfield.step(plain)
  keeper.step(plain)
  assert.ok(Math.abs(pelvis.position.x - outfield.rig.bones[0].position.x) < 1e-9, 'Keeper sway leaked to outfield pose')
}

// --- 3. Gait Smoothness, Cuts, Pivots, Shuffles & Toe Articulation ---
{
  const dt = 1 / 60
  // 3a. Full speed ramp 0 -> 8.5 -> 0 m/s
  const runner = buildRig(10)
  let x = 30
  let cycle = 0
  let maxBoneVel = 0
  let maxPelvisVel = 0
  let maxKnee = 0
  let maxToeFlex = 0
  let prevQ: Q[] = []
  let prevPy = 0
  const toeRest = runner.rig.rest[runner.rig.bones.indexOf(runner.rig.lookup._L_Toe0)]
  for (let i = 0; i < 360; i++) {
    const t = i * dt
    const speed =
      t < 0.5
        ? 0
        : t < 3.0
          ? ((t - 0.5) / 2.5) * 8.5
          : t < 4.0
            ? 8.5
            : t < 4.8
              ? 8.5 * (1 - (t - 4.0) / 0.8)
              : 0
    x += speed * dt
    cycle += dt * (0.62 + 0.536 * Math.sqrt(speed))
    runner.step({
      at: new V(x, 0, 0),
      heading: Math.PI / 2,
      clock: t,
      idle: 1 - Math.min(1, speed / 2.9),
      pace: speed,
      cycle,
      watch: new V(50, 0.11, 2),
    })
    maxToeFlex = Math.max(maxToeFlex, runner.rig.lookup._L_Toe0.quaternion.angleTo(toeRest))
    for (const s of ['L_', 'R_']) {
      const hip = runner.pos(s + 'Thigh')
      const knee = runner.pos(s + 'Calf')
      const foot = runner.pos(s + 'Foot')
      maxKnee = Math.max(maxKnee, hip.sub(knee).angleTo(foot.sub(knee)))
    }
    const py = runner.rig.bones[0].position.y
    if (i > 0) {
      maxPelvisVel = Math.max(maxPelvisVel, Math.abs(py - prevPy) / dt)
      for (let b = 0; b < runner.rig.bones.length; b++) {
        maxBoneVel = Math.max(maxBoneVel, runner.rig.bones[b].quaternion.angleTo(prevQ[b]) / dt)
      }
    }
    prevQ = runner.rig.bones.map((b) => b.quaternion.clone())
    prevPy = py
  }
  assert.ok(maxBoneVel < 42, `Ramp bone velocity spike: ${maxBoneVel}`)
  assert.ok(maxPelvisVel < 2.1, `Ramp pelvis velocity spike: ${maxPelvisVel}`)
  assert.ok((maxKnee * 180) / Math.PI < 168, `Knee hyperextension during ramp: ${maxKnee}`)
  assert.ok(maxToeFlex > 0.12, `Expected push-off toe dorsiflexion, got ${maxToeFlex}`)
  assert.ok(runner.state.exertion > 0.1, 'Expected exertion accumulation after sprinting')

  // 3b. Sharp 90-degree dribble cut
  const cutter = buildRig(10)
  let cx = 30
  let cz = 0
  let vx = 6.5
  let vz = 0
  let heading = Math.PI / 2
  let cCycle = 0
  let cutMaxVel = 0
  let cutMaxKnee = 0
  prevQ = []
  for (let i = 0; i < 180; i++) {
    const t = i * dt
    const wishX = t < 1.0 ? 6.5 : 0
    const wishZ = t < 1.0 ? 0 : 6.5
    const dvx = wishX - vx
    const dvz = wishZ - vz
    const dlen = Math.hypot(dvx, dvz)
    const maxD = 24 * dt
    if (dlen > maxD) {
      vx += (dvx * maxD) / dlen
      vz += (dvz * maxD) / dlen
    } else {
      vx = wishX
      vz = wishZ
    }
    cx += vx * dt
    cz += vz * dt
    const spd = Math.hypot(vx, vz)
    const targetH = Math.atan2(vx, vz)
    const diff = Math.atan2(Math.sin(targetH - heading), Math.cos(targetH - heading))
    heading += Math.max(-11 * dt, Math.min(11 * dt, diff))
    cCycle += dt * (0.62 + 0.536 * Math.sqrt(spd))
    const bank = Math.max(
      -0.29,
      Math.min(0.29, (Math.sin(heading) * wishZ - Math.cos(heading) * wishX) * 0.054),
    )
    cutter.step({
      at: new V(cx, 0, cz),
      heading,
      clock: t,
      idle: 1 - Math.min(1, spd / 2.9),
      pace: spd,
      cycle: cCycle,
      bank,
      lead: true,
      watch: new V(cx + 0.7, 0.11, cz + 0.2),
    })
    for (const s of ['L_', 'R_']) {
      cutMaxKnee = Math.max(
        cutMaxKnee,
        cutter.pos(s + 'Thigh').sub(cutter.pos(s + 'Calf')).angleTo(
          cutter.pos(s + 'Foot').sub(cutter.pos(s + 'Calf')),
        ),
      )
    }
    if (i > 0) {
      for (let b = 0; b < cutter.rig.bones.length; b++) {
        cutMaxVel = Math.max(cutMaxVel, cutter.rig.bones[b].quaternion.angleTo(prevQ[b]) / dt)
      }
    }
    prevQ = cutter.rig.bones.map((b) => b.quaternion.clone())
  }
  assert.ok(cutMaxVel < 48, `Cut bone spike: ${cutMaxVel}`)
  assert.ok((cutMaxKnee * 180) / Math.PI < 168, `Cut knee pop: ${cutMaxKnee}`)

  // 3c. Standing 180-degree pivot & Defender lateral shuffle
  const pivoter = buildRig(10)
  let pivMaxVel = 0
  prevQ = []
  for (let i = 0; i < 120; i++) {
    const t = i * dt
    const h = Math.PI * Math.min(1, t / 0.8)
    pivoter.step({
      at: new V(50, 0, 0),
      heading: h,
      clock: t,
      idle: 1,
      pace: 0,
      cycle: 0,
      watch: new V(50 + Math.sin(h) * 5, 0.11, Math.cos(h) * 5),
    })
    if (i > 0) {
      for (let b = 0; b < pivoter.rig.bones.length; b++) {
        pivMaxVel = Math.max(pivMaxVel, pivoter.rig.bones[b].quaternion.angleTo(prevQ[b]) / dt)
      }
    }
    prevQ = pivoter.rig.bones.map((b) => b.quaternion.clone())
  }
  assert.ok(pivMaxVel < 16, `Standing pivot spike: ${pivMaxVel}`)

  const jockey = buildRig(-6)
  let jz = 0
  let jCycle = 0
  let shufMaxVel = 0
  prevQ = []
  for (let i = 0; i < 180; i++) {
    const t = i * dt
    const vz = 3.2 * Math.sin(t * 2.5)
    jz += vz * dt
    const spd = Math.abs(vz)
    jCycle += dt * (0.62 + 0.536 * Math.sqrt(spd))
    jockey.step({
      at: new V(80, 0, jz),
      heading: -Math.PI / 2,
      clock: t,
      idle: 1 - Math.min(1, spd / 2.9),
      pace: spd,
      cycle: jCycle,
      watch: new V(70, 0.11, jz + 1),
    })
    if (i > 0) {
      for (let b = 0; b < jockey.rig.bones.length; b++) {
        shufMaxVel = Math.max(shufMaxVel, jockey.rig.bones[b].quaternion.angleTo(prevQ[b]) / dt)
      }
    }
    prevQ = jockey.rig.bones.map((b) => b.quaternion.clone())
  }
  assert.ok(shufMaxVel < 35, `Defender shuffle spike: ${shufMaxVel}`)
}

// --- 4. Live Kicking (Left & Right Footed), Impact Velocity & Standing Tackle ---
{
  const dt = 1 / 60
  for (const [id, kickSideName, plantSideName] of [
    [10, 'L_', 'R_'],
    [9, 'R_', 'L_'],
  ] as const) {
    const kicker = buildRig(id)
    let x = 70
    let cycle = 0
    let maxKickBoneVel = 0
    let maxKickPelvisVel = 0
    let prevQ: Q[] = []
    let prevPy = 0
    let footAtBefore = new V()
    let footAtContact = new V()
    let footAtAfter = new V()
    let plantAtContact = new V()
    let kickerXAtContact = 0

    for (let i = 0; i < 180; i++) {
      const t = i * dt
      const k = t - 1.5
      // Check an abrupt stop for a stationary shot as well as the running strike below.
      const speed = k > -0.145 && k < 0.08 ? 0 : 6.2
      x += speed * dt
      cycle += dt * (0.62 + 0.536 * Math.sqrt(speed))
      kicker.step({
        at: new V(x, 0, 0),
        heading: Math.PI / 2,
        clock: t,
        idle: 1 - Math.min(1, speed / 2.9),
        pace: speed,
        cycle,
        kicking: k,
        lead: true,
        watch: new V(x + 0.6, 0.11, 0),
      })
      const py = kicker.rig.bones[0].position.y
      if (i > 0) {
        maxKickPelvisVel = Math.max(maxKickPelvisVel, Math.abs(py - prevPy) / dt)
        for (let b = 0; b < kicker.rig.bones.length; b++) {
          maxKickBoneVel = Math.max(
            maxKickBoneVel,
            kicker.rig.bones[b].quaternion.angleTo(prevQ[b]) / dt,
          )
        }
      }
      if (i === 89) footAtBefore.copy(kicker.pos(kickSideName + 'Foot'))
      if (i === 90) {
        footAtContact.copy(kicker.pos(kickSideName + 'Foot'))
        plantAtContact.copy(kicker.pos(plantSideName + 'Foot'))
        kickerXAtContact = x
      }
      if (i === 91) footAtAfter.copy(kicker.pos(kickSideName + 'Foot'))
      prevQ = kicker.rig.bones.map((b) => b.quaternion.clone())
      prevPy = py
    }

    const impactSpeed = (footAtAfter.x - footAtBefore.x) / (2 * dt)
    const contactFwd = footAtContact.x - kickerXAtContact
    assert.ok(maxKickBoneVel < 48, `#${id} kick bone spike: ${maxKickBoneVel}`)
    assert.ok(maxKickPelvisVel < 1.8, `#${id} kick pelvis spike: ${maxKickPelvisVel}`)
    assert.ok(impactSpeed > 5.0, `#${id} kicking foot paused at contact! speed=${impactSpeed}`)
    assert.ok(
      Math.abs(contactFwd - (0.56 + kicker.rig.impactX)) < 0.04,
      `#${id} boot contact offset mismatch: ${contactFwd}`,
    )
    assert.ok(Math.abs(footAtContact.y - 0.143) < 0.035, `#${id} boot height mismatch: ${footAtContact.y}`)
    assert.ok(plantAtContact.y < 0.135, `#${id} plant foot floating at contact: ${plantAtContact.y}`)

    // The runner continues at 7 m/s while charging, planting and following
    // through. A boot attached to the root would slide 35 cm in these 50 ms.
    const moving = buildRig(id)
    const normal = buildRig(id)
    for (let i = -42; i <= 18; i++) {
      const k = i * dt
      const base = {
        at: new V(60 + 7 * k, 0, 0), heading: Math.PI / 2, idle: 0, pace: 7, clock: 1 + k,
        cycle: 2 + 2.04 * k, lead: true, watch: new V(60.56 + 7 * k, 0.11, 0),
      }
      moving.step({
        ...base, shotLoad: k < -0.145 ? k + 0.7 : 0,
        kicking: k >= -0.145 ? k : 3, kickStyle: 1,
      })
      const support = moving.pos(plantSideName + 'Foot')
      if (i === -10) {
        normal.step(base)
        const coil = moving.rig.lookup._Spine1.quaternion.angleTo(normal.rig.lookup._Spine1.quaternion)
        assert.ok(coil > 0.12, `#${id} did not wind up before releasing shoot: ${coil}`)
      }
      if (i >= -1 && i <= 2) {
        assert.ok(Math.abs(support.x - (60 + 0.09 * moving.rig.scale)) < 0.04, `#${id} support foot slipped: ${support.x}`)
        assert.ok(support.y < 0.135, `#${id} airborne support foot: ${support.y}`)
      }
      if (i === 0) {
        const boot = moving.pos(kickSideName + 'Foot')
        assert.ok(Math.abs(boot.x - (60.56 + moving.rig.impactX)) < 0.04)
      }
      if (i === 9) assert.ok(support.y > 0.16, `#${id} did not push off into the next step`)
    }

    // A high volley used to fold the knee back through the hip during the swing.
    for (const strikeHeight of [0.65, 0.9, 1, 1.15]) {
      const actor = buildRig(id)
      const leg = ['Thigh', 'Calf', 'Foot'].map(name => actor.rig.lookup['_' + kickSideName + name])
      const prior = leg.map(bone => bone.quaternion.clone())
      let peak = 0
      for (let i = -24; i <= 24; i++) {
        actor.step({
          at: new V(), heading: Math.PI / 2, clock: 1 + i * dt, idle: 1, pace: 0,
          kicking: i * dt, kickStyle: 4, strikeHeight,
        })
        leg.forEach((bone, j) => {
          if (i > -24) peak = Math.max(peak, bone.quaternion.angleTo(prior[j]) / dt)
          prior[j].copy(bone.quaternion)
        })
        if (i === 0) assert.ok(actor.pos(plantSideName + 'Foot').y < 0.135)
      }
      assert.ok(peak < 45, `#${id} volley at ${strikeHeight}m spiked to ${peak} rad/s`)
    }
  }

  // The receiver leans into the run, then drops their hips and opens
  // the shoulders before the pass arrives, without changing stride phase.
  const receiver = buildRig(9)
  const runner = buildRig(9)
  for (let i = 0; i <= 36; i++) {
    const pose = {
      at: new V(30 + 6 * i * dt, 0, 0), heading: Math.PI / 2, idle: 0, pace: 6,
      cycle: i * dt * 2, clock: i * dt, watch: new V(42 - 12 * i * dt, 0.11, 0),
    }
    receiver.step({ ...pose, approach: i > 0 ? 1 : 0 })
    runner.step(pose)
    if (i === 20) assert.ok(receiver.pos('Head').x > runner.pos('Head').x + 0.03)
  }
  assert.ok(receiver.rig.bones[0].position.y < runner.rig.bones[0].position.y - 0.035)
  assert.ok(receiver.rig.lookup._L_UpperArm.quaternion.angleTo(runner.rig.lookup._L_UpperArm.quaternion) > 0.1)
  assert.equal(receiver.state.cycle, runner.state.cycle)

  // Standing tackle lunge vs post-slide cooldown
  const tackler = buildRig(9)
  tackler.step({ at: new V(40, 0, 0), heading: Math.PI / 2, clock: 0, idle: 1, pace: 0, load: 0 })
  const baseRightX = tackler.pos('R_Foot').x
  const basePy = tackler.rig.bones[0].position.y
  tackler.step({ at: new V(40, 0, 0), heading: Math.PI / 2, clock: 0.05, idle: 0.4, pace: 2.5, load: 0.36 })
  assert.ok(tackler.pos('R_Foot').x - baseRightX > 0.28, 'Standing tackle did not lunge foot forward')
  assert.ok(tackler.rig.bones[0].position.y < basePy - 0.06, 'Standing tackle did not drop hips')

  // Post-slide cooldown suppresses false standing tackle lunge
  const slider = buildRig(9)
  const quiet = buildRig(9)
  for (const [actor, load] of [[slider, 1], [quiet, 0]] as const) {
    actor.step({ at: new V(40, 0, 0), heading: Math.PI / 2, clock: 1.0, idle: 0, pace: 4, slide: 0.25, load: 0.4 * load })
    actor.step({ at: new V(40.1, 0, 0), heading: Math.PI / 2, clock: 1.05, idle: 0.5, pace: 1, slide: 0, load: 0.32 * load })
  }
  assert.ok(slider.state.slideCooldown > 0.4, 'Expected post-slide cooldown active')
  // The sliding boot is still coming back, but the leftover tackle must add nothing to it.
  assert.ok(Math.abs(slider.pos('R_Foot').x - quiet.pos('R_Foot').x) < 0.01, 'False standing lunge fired during post-slide cooldown')
}

// Check the continuous targets as well as the sampled rig at ball contact.
{
  const pass = createKickKinematics()
  const shot = createKickKinematics()
  for (const sign of [-1, 1]) {
    evaluateKick(0.09, false, 1, sign, pass)
    evaluateKick(0.09, false, 1, sign, shot, 1)
    assert.ok(pass.swingY < shot.swingY - 0.12, 'Short pass should stay low')
    const peak = pass.swingY
    evaluateKick(0.23, false, 1, sign, pass)
    assert.ok(pass.swingY < peak - 0.1, 'Pass should recover before the running blend')
    for (const style of [0, 1, 2, 3, 4]) {
      evaluateKick(0.312, false, 1, sign, pass, style)
      evaluateKick(0.314, false, 1, sign, shot, style)
      assert.ok(Math.abs(pass.swingFwd - shot.swingFwd) < 0.01)
      assert.ok(Math.abs(pass.follow - shot.follow) < 0.01)
    }

    const actor = buildRig(9)
    const at = new V()
    for (let i = 0; i <= 6; i++) {
      actor.step({
        at, heading: 0, clock: i / 60, idle: 1, pace: 0, cycle: 0,
        trap: 1 - i / 20, trapHeight: 0.28,
        watch: new V((i < 4 ? sign : -sign) * 0.25, 0.28, 0.42),
      })
      assert.equal(actor.state.trapSide, sign, 'Receiving leg switched mid-touch')
    }
    assert.ok(sign * (actor.pos('L_Foot').y - actor.pos('R_Foot').y) > 0.05)
  }

  const thrower = buildRig(10)
  let gripWidth = 0
  for (let i = -12; i <= 10; i++) {
    thrower.step({
      at: new V(), heading: 0, clock: 1 + i / 60, idle: 1, pace: 0, cycle: 0, throwing: i / 60,
    })
    const gap = thrower.pos('L_Hand').distanceTo(thrower.pos('R_Hand'))
    if (i === 0) gripWidth = gap
    if (i === 10) assert.ok(gap > gripWidth + 0.15, 'Thrower still cradling released ball')
  }
}

// --- 5. Goalkeeper Dive Reach Compatibility, Recovery, Distribution & Punt ---
{
  // Verify glove lateral reach remains aligned with challengeKeeper.ts expectations
  const gk = buildRig(-1)
  const scale = gk.rig.scale
  for (const [dive, height] of [
    [0.9, 0.35],
    [0.9, 1.15],
    [0.9, 2.1],
    [-0.9, 1.15],
  ] as const) {
    gk.step({
      at: new V(104.5, height > 1.6 ? 0.2 : 0, 0),
      heading: -Math.PI / 2,
      clock: 5 + height + (dive > 0 ? 0 : 10),
      idle: 1,
      pace: 0,
      goalkeeping: { dive, height },
      watch: new V(95, height, dive * 1.3),
    })
    const leadHand = gk.pos(dive > 0 ? 'L_Hand' : 'R_Hand')
    const relH = T.MathUtils.clamp(height - (height > 1.6 ? 0.2 : 0), 0.1, 2.55)
    const gkLow = 1 - smooth((relH - 0.35) / 0.55)
    const gkHigh = smooth((relH - 1.25) / 0.85)
    const gkReach = Math.abs(dive) * (1.25 - 0.25 * Math.abs(dive))
    const rollMag = (1.34 + 0.14 * gkLow - 0.48 * gkHigh) * gkReach
    const expectedLat = 0.42 * scale * Math.sin(rollMag) + (0.76 - 0.27 * gkHigh) * scale
    // Heading is -pi/2 (-X), so +left is +Z; dive > 0 reaches toward +Z.
    const actualLat = Math.abs(leadHand.z)
    assert.ok(
      Math.abs(actualLat - expectedLat) < 0.24,
      `GK dive(${dive},h=${height}) glove lateral mismatch: actual=${actualLat.toFixed(3)}, expected=${expectedLat.toFixed(3)}`,
    )
  }

  // Continuous dive -> recovery -> upright must have zero 180-deg hand/forearm flips!
  const gkRec = buildRig(-1)
  const dt = 1 / 60
  let maxArmVel = 0
  let prevArmQ: Q[] = []
  const armBones = ['_L_UpperArm', '_L_Forearm', '_L_Hand', '_R_UpperArm', '_R_Forearm', '_R_Hand']
  for (let i = 0; i < 180; i++) {
    const t = i * dt
    const dive = t < 0.5 ? 0 : t < 0.9 ? (t - 0.5) / 0.4 : t < 1.9 ? 1 - (t - 0.9) / 1.0 : 0
    const rec = t >= 0.9 && t < 1.9 ? (t - 0.9) / 1.0 : -1
    const z = t < 0.5 ? t * 2.0 : 1.0 + dive * 1.1
    const y = t > 0.55 && t < 1.05 ? 0.22 * Math.sin((Math.PI * (t - 0.55)) / 0.5) : 0
    const pace = 2.0 * (1 - smooth((Math.abs(dive) - 0.08) / 0.18))
    gkRec.step({
      at: new V(104.2, y, z),
      heading: -Math.PI / 2,
      clock: t,
      idle: 1 - smooth((pace - 0.12) / 1.45),
      pace,
      goalkeeping: { dive, height: t < 0.5 ? 0.95 : 0.45, recovery: rec },
      watch: new V(95, 0.5, z + 1),
    })
    const curArmQ = armBones.map((n) => gkRec.rig.lookup[n].quaternion.clone())
    if (i > 0) {
      for (let b = 0; b < armBones.length; b++) {
        maxArmVel = Math.max(maxArmVel, curArmQ[b].angleTo(prevArmQ[b]) / dt)
      }
    }
    prevArmQ = curArmQ
  }
  assert.ok(maxArmVel < 55, `GK dive/recovery arm flip detected: ${maxArmVel} rad/s`)

  // Keeper holding ball + distribution throw + punt drop
  const gkDist = buildRig(1)
  const ballAt = new V(4.4, 1.14, 0)
  gkDist.step({
    at: new V(4, 0, 0),
    heading: Math.PI / 2,
    clock: 1,
    idle: 1,
    pace: 0,
    holding: true,
    ballTarget: ballAt,
    goalkeeping: { dive: 0, height: 1.14 },
  })
  assert.ok(gkDist.pos('L_Hand').distanceTo(ballAt) < 0.24, 'GK left hand off held ball')
  assert.ok(gkDist.pos('R_Hand').distanceTo(ballAt) < 0.24, 'GK right hand off held ball')
  for (let i = 0; i <= 36; i++) {
    const send = -0.28 + i * (0.6 / 36)
    gkDist.step({
      at: new V(4, 0, 0),
      heading: Math.PI / 2,
      clock: 2 + i / 60,
      idle: 1,
      pace: 0,
      holding: send < 0,
      distribute: send,
      ballTarget: send < 0 ? ballAt : undefined,
      goalkeeping: { dive: 0, height: 1.14 },
    })
    assert.ok(Number.isFinite(gkDist.pos('R_Hand').y))
  }
  for (let i = 0; i <= 54; i++) {
    const k = -0.54 + i * (0.9 / 54)
    gkDist.step({
      at: new V(4, 0, 0),
      heading: Math.PI / 2,
      clock: 4 + i / 60,
      idle: 1,
      pace: 0,
      holding: k < -0.46,
      kicking: k,
      goalkeeping: { dive: 0, height: 1.14 },
      watch: new V(4.56, Math.max(0.11, 1.14 - 4.9 * Math.max(0, k + 0.46) ** 2), 0),
    })
    assert.ok(Number.isFinite(gkDist.pos('R_Foot').y))
  }
}

// --- 6. Celebrations (All Hero & Teammate Styles) & Facial Expressions ---
{
  const dt = 1 / 60
  for (const style of [0, 1, 2, 3, 4]) {
    const celeb = buildRig(10)
    let x = 90
    let cycle = 0
    let maxVel = 0
    let prevQ: Q[] = []
    for (let i = 0; i < 300; i++) {
      const t = i * dt
      const speed = 6.5 * (1 - Math.max(0, Math.min(1, (t - 3.2) / 0.6)))
      x -= speed * dt
      cycle += dt * (0.62 + 0.536 * Math.sqrt(speed))
      celeb.step({
        at: new V(x, 0, 2),
        heading: -Math.PI / 2,
        clock: t,
        idle: 1 - Math.min(1, speed / 2.9),
        pace: speed,
        cycle,
        lead: true,
        celebrate: t,
        celebrationStyle: style,
      })
      // His own clock starts a quarter of a second after that of the match.
      if (style === 3 && t >= kneesFrom + 0.15 && t <= kneesTo - 0.3) {
        for (const side of ['L_', 'R_']) {
          const height = celeb.pos(side + 'Calf').y
          assert.ok(height > 0.1 && height < 0.12, `Knee slide lost turf contact at ${t}s: ${height}`)
        }
      }
      if (i > 0) {
        for (let b = 0; b < celeb.rig.bones.length; b++) {
          maxVel = Math.max(maxVel, celeb.rig.bones[b].quaternion.angleTo(prevQ[b]) / dt)
        }
      }
      prevQ = celeb.rig.bones.map((b) => b.quaternion.clone())
    }
    assert.ok(maxVel < 42, `Hero celebration style ${style} spike: ${maxVel} rad/s`)
  }

  // Facial expressions coverage & safe bounds
  const w = [0, 0, 0, 0]
  const checkBounds = (label: string) => {
    assert.ok(w[0] >= 0 && w[0] <= 1.05, `${label} open OOB: ${w[0]}`)
    assert.ok(w[1] >= -0.75 && w[1] <= 1.15, `${label} smile OOB: ${w[1]}`)
    assert.ok(w[2] >= -0.95 && w[2] <= 1.15, `${label} brow OOB: ${w[2]}`)
    assert.ok(w[3] >= 0 && w[3] <= 1.05, `${label} blink OOB: ${w[3]}`)
  }

  // Neutral vs Goalkeeper Dive
  expression(w, -1, 0, { at: new V(), heading: 0, clock: 1, idle: 1, pace: 0 })
  checkBounds('neutral')
  const neutralBrow = w[2]
  expression(w, -1, 0, {
    at: new V(),
    heading: 0,
    clock: 1,
    idle: 1,
    pace: 0,
    goalkeeping: { dive: 0.9, height: 0.5 },
  })
  checkBounds('gkDive')
  assert.ok(w[2] > neutralBrow + 0.35, `Expected intense GK dive brow: ${w[2]} vs ${neutralBrow}`)

  // Wall bracing & jump squint
  expression(w, -6, 0, { at: new V(), heading: 0, clock: 1, idle: 1, wall: true, load: 0.9 })
  checkBounds('wallJump')
  assert.ok(w[2] > 0.5 && w[3] > 0.25, `Expected wall tension & squint: ${w}`)

  // Hero celebration joy
  expression(w, 10, 0, {
    at: new V(),
    heading: 0,
    clock: 1,
    idle: 0,
    pace: 6,
    lead: true,
    celebrate: 0.9,
  })
  checkBounds('heroCelebrate')
  assert.ok(w[1] > 0.95 && w[0] > 0.35, `Expected joyful celebration face: ${w}`)

  // Protest vs Surprise opposing brows
  expression(w, 9, 0, {
    at: new V(),
    heading: 0,
    clock: 2,
    idle: 1,
    reaction: 'protest',
    reactionTime: 0.5,
  })
  checkBounds('protest')
  const protestBrow = w[2]
  expression(w, 9, 0, {
    at: new V(),
    heading: 0,
    clock: 2,
    idle: 1,
    reaction: 'disbelief',
    reactionTime: 0.5,
  })
  checkBounds('disbelief')
  assert.ok(protestBrow > 0.5 && w[2] < -0.2, `Expected opposing brows: ${protestBrow} vs ${w[2]}`)

  // Post-sprint exertion recovery breathing
  expression(w, 10, 0, { at: new V(), heading: 0, clock: 0.35, idle: 1, pace: 0 }, 0, 0)
  const restOpen = w[0]
  expression(w, 10, 0, { at: new V(), heading: 0, clock: 0.35, idle: 1, pace: 0 }, 0, 0.95)
  checkBounds('exertion')
  assert.ok(w[0] > restOpen + 0.08, `Expected heavier breathing with exertion: ${w[0]} vs ${restOpen}`)
}

// --- 7. Real 11v11 Match Stress Test, Rewind Determinism & Mobile Performance ---
{
  const m = new Match(4, 1, '4-3-3', true)
  const actors = m.players.map((p) => ({
    ...buildRig(p.number),
    prevQ: [] as Q[],
  }))
  const dt = 1 / 60
  let spikesOver45 = 0
  let kickStartSpikes = 0
  let minFootY = Infinity
  let totalFrames = 0

  const t0 = performance.now()
  for (let s = 0; s < 900; s++) {
    m.tick(dt)
    for (let i = 0; i < m.players.length; i++) {
      const p = m.players[i]
      if (p.sentOff) continue
      const a = actors[i]
      const keeper = !m.incident && p.role === 0 && (i !== m.owner || p.holding)
      const kicking = m.time - p.kick
      a.step({
        at: p.pos,
        heading: Math.atan2(p.face.x, p.face.z),
        pace: p.vel.length(),
        cycle: p.cycle,
        bank: p.bank,
        kicking,
        throwing:
          m.phase === 'restart' && m.restart === 'Throw-in' && p === m.holder
            ? -0.3
            : m.time - p.throwing,
        distribute: m.time - p.distribute,
        slide: p.slide,
        fall: p.fall,
        holding: p.holding,
        wall: p.wall,
        clock: m.time,
        watch: m.ball.p,
        idle: 1 - Math.min(1, p.vel.length() / 2.9),
        lead: i === m.owner,
        approach: m.owner < 0 && i === m.target ? 1 : 0,
        kickStyle: p.kickStyle,
        ballTarget: p.holding ? m.ball.p : undefined,
        goalkeeping: keeper ? { dive: p.dive, height: p.height, recovery: p.recovery } : undefined,
        load: p.tackle * 0.7,
      })
      totalFrames++
      minFootY = Math.min(minFootY, a.pos('L_Foot').y, a.pos('R_Foot').y)
      if (a.prevQ.length) {
        let maxV = 0
        for (let b = 0; b < a.rig.bones.length; b++) {
          const av = a.rig.bones[b].quaternion.angleTo(a.prevQ[b]) / dt
          if (av > maxV) maxV = av
        }
        if (maxV > 45) {
          spikesOver45++
          if (Math.abs(kicking + 0.112) < 0.02) kickStartSpikes++
        }
      }
      a.prevQ = a.rig.bones.map((b) => b.quaternion.clone())
    }
  }
  const elapsedMs = performance.now() - t0
  const msPer22Actors = (elapsedMs / 900)
  assert.ok(minFootY > 0.085, `Foot sank into turf during 11v11: ${minFootY}`)
  assert.equal(kickStartSpikes, 0, `Kick-start snaps still occurred: ${kickStartSpikes}`)
  assert.ok(spikesOver45 <= 25, `Too many angular velocity spikes in 11v11: ${spikesOver45}/${totalFrames}`)

  // Hands and boots stay above the turf through dives, performances and slides, for every build.
  {
    let deepest = 0
    let where = ''
    const at = new V(37, 0, 6)
    const play = (id: number, name: string, seconds: number, pose: (t: number) => Partial<LivePose>) => {
      const actor = buildRig(id)
      for (let i = 0; i <= seconds * 30; i++) {
        actor.step({ at, heading: 0.6, idle: 1, pace: 0, clock: i / 30, ...pose(i / 30) })
        const low = Math.min(...handVerts.map((v) => actor.minY(v)), actor.minY(bootVerts))
        if (low < deepest) {
          deepest = low
          where = `${name} #${id} at ${(i / 30).toFixed(2)}s`
        }
      }
    }
    for (const id of [1, -1])
      for (const side of [-1, 1])
        for (const height of [0.1, 1, 2])
          play(id, `dive ${height}`, 1.5, (t) => ({
            goalkeeping: {
              dive: side * Math.min(1, t / 0.4, Math.max(0, 1.5 - t) / 0.4),
              height,
              recovery: t > 0.67 ? (t - 0.67) / 0.83 : -1,
            },
          }))
    // The same as the match plays them: planned, held on the ground, and up through a knee.
    for (const id of [1, -1])
      for (const side of [-1, 1])
        for (const height of [0.1, 1, 2])
          play(id, `planned dive ${height}`, 2.2, (t) => {
            const recovery = t > 0.62 ? Math.min(1, (t - 0.62) / riseSeconds(1)) : -1
            return {
              seed: height + side,
              goalkeeping: {
                dive: side * (t < 0.6 ? Math.exp((t - 0.6) / 0.115) : 1 - riseAt(1, Math.max(0, recovery))),
                height, recovery, due: t < 0.6 ? 0.6 - t : 9, full: t < 0.6 ? side : 0,
              },
            }
          })
    for (const { id } of players)
      for (const perform of ['crouch', 'sit', 'kneel', 'knees', 'lift', 'helped'] as const)
        play(id, perform, 1.2, (t) => ({ perform, performTime: t }))
    // The first moment after a slide, with the legs still on their way back.
    for (const id of [2, 9, 10]) play(id, 'slide', 1.5, (t) => ({ slide: Math.max(0, slideDuration - t), watch: new V(38, 0.11, 6) }))
    assert.ok(deepest > -0.008, `Hand or boot under the turf: ${deepest.toFixed(4)}, ${where}`)
  }

  // Planted boots hold the ground at every steady speed, instead of skating under the body.
  for (const [speed, limit] of [[1.5, 0.06], [3, 0.1], [5, 0.1], [7.5, 0.14]] as const) {
    const a = buildRig(9)
    const at = new V(20, 0, 0)
    const last = [new V(), new V(), new V(), new V()]
    const now = new V()
    const ball = new V()
    let slid = 0
    let planted = 0
    for (let i = 0; i < 300; i++) {
      at.x += speed * dt
      a.step({ at, heading: Math.PI / 2, clock: i * dt, idle: 0, pace: speed })
      a.rig.root.updateMatrixWorld(true)
      a.rig.feet.forEach((foot, f) => {
        foot.foot.getWorldPosition(now)
        a.rig.bones.find((b) => b.name === (f ? '_R_Toe0' : '_L_Toe0'))!.getWorldPosition(ball)
        // A boot rolls over its ball, so it is planted while either end of it stays put.
        const travel = Math.min(
          Math.hypot(now.x - last[f].x, now.z - last[f].z),
          Math.hypot(ball.x - last[f + 2].x, ball.z - last[f + 2].z),
        ) / dt
        const level = Math.abs(now.y - last[f].y) / dt
        // The middle of stance: low, and neither landing nor peeling off.
        if (i > 90 && now.y < 0.135 && level < 0.3) {
          slid += travel
          planted++
        }
        last[f].copy(now)
        last[f + 2].copy(ball)
      })
    }
    if (process.env.V) console.log(speed, planted, (slid / planted).toFixed(3))
    assert.ok(planted > 15, `Boots never settle at ${speed} m/s: ${planted}`)
    assert.ok(slid / planted < limit, `Planted boot slides ${(slid / planted).toFixed(3)} m/s at ${speed} m/s`)
  }

  // A side step closes one boot up to the other, it never puts one leg through the other.
  for (const speed of [1.5, 2.5, 3.5]) {
    const a = buildRig(9)
    const at = new V(20, 0, 0)
    let nearest = 9
    for (let i = 0; i < 240; i++) {
      at.z += speed * dt
      a.step({ at, heading: Math.PI / 2, clock: i * dt, idle: 0, pace: speed, watch: new V(30, 0.11, at.z) })
      if (i > 30) nearest = Math.min(nearest, a.pos('L_Foot').distanceTo(a.pos('R_Foot')))
    }
    if (process.env.V) console.log('side step', speed, nearest.toFixed(3))
    assert.ok(nearest > 0.1, `Ankles ${nearest.toFixed(3)} m apart in a side step at ${speed} m/s`)
  }

  // Starting, cutting, stopping and going to ground must flow: no bone may jump between frames.
  {
    const a = buildRig(9)
    const at = new V(30, 0, 0)
    let heading = Math.PI / 2
    let before: Q[] = []
    let worst = 0
    let where = ''
    for (let i = 0; i < 420; i++) {
      const t = i * dt
      const pace = t < 0.5 ? 0 : t < 2.5 ? Math.min(6.5, (t - 0.5) * 6) : t < 3.4 ? 6.5 : Math.max(0, 6.5 - (t - 3.4) * 7)
      if (t > 2 && t < 2.35) heading += 3.2 * dt
      at.x += Math.sin(heading) * pace * dt
      at.z += Math.cos(heading) * pace * dt
      const pose: LivePose = { at, heading, clock: t, idle: 1 - smooth(pace / 2.9), pace }
      if (t > 5.2) {
        pose.perform = t < 6.1 ? 'crouch' : 'raise'
        pose.performTime = t < 6.1 ? t - 5.2 : t - 6.1
      }
      a.step(pose)
      a.rig.bones.forEach((b, n) => {
        const speed = before.length ? b.quaternion.angleTo(before[n]) / dt : 0
        if (speed > worst) {
          worst = speed
          where = `${b.name} at ${t.toFixed(2)}s`
        }
      })
      before = a.rig.bones.map((b) => b.quaternion.clone())
    }
    if (process.env.V) console.log(worst.toFixed(1), where)
    assert.ok(worst < 30, `Pose jumps between actions: ${worst.toFixed(1)} rad/s, ${where}`)
  }

  // Everybody leans into a run, whoever was captured for it, and the heel comes up behind him.
  for (const [speed, low, high, heel] of [[3, 5, 13, 0.36], [5, 8, 17, 0.45], [8, 11, 20, 0.5]] as const) for (const id of [2, 7, 9, 10, 17]) {
    const a = buildRig(id)
    const at = new V(20, 0, 0)
    let lean = 0
    let top = 0
    for (let i = 0; i < 180; i++) {
      at.x += speed * dt
      a.step({ at, heading: Math.PI / 2, clock: i * dt, idle: 0, pace: speed })
      if (i < 60) continue
      const hips = a.pos('Pelvis'), neck = a.pos('Neck')
      lean += (Math.atan2(neck.x - hips.x, neck.y - hips.y) * 180) / Math.PI / 120
      top = Math.max(top, a.pos('L_Foot').y, a.pos('R_Foot').y)
    }
    if (process.env.V) console.log(`#${id} at ${speed} m/s leans ${lean.toFixed(1)}, heel ${top.toFixed(2)}`)
    assert.ok(lean > low && lean < high, `#${id} leans ${lean.toFixed(1)} degrees at ${speed} m/s`)
    assert.ok(top > heel * a.rig.scale, `#${id} drags his heels at ${speed} m/s: ${top.toFixed(2)} m`)
  }

  // Arms swing at a jog as well as at a sprint, instead of being carried.
  {
    const a = buildRig(9)
    const at = new V(20, 0, 0)
    let front = -9
    let back = 9
    for (let i = 0; i < 180; i++) {
      at.x += 3 * dt
      a.step({ at, heading: Math.PI / 2, clock: i * dt, idle: 0, pace: 3 })
      if (i < 60) continue
      const ahead = a.pos('L_Hand').x - a.pos('L_UpperArm').x
      front = Math.max(front, ahead)
      back = Math.min(back, ahead)
    }
    assert.ok(front - back > 0.2, `Arms are carried, not swung: ${(front - back).toFixed(2)} m at a jog`)
  }

  // Rewind determinism: jumping backward resets LiveState cleanly to match fresh state
  const fresh = buildRig(10)
  const rewound = buildRig(10)
  const probe: LivePose = {
    at: new V(50, 0, 2),
    heading: 0.7,
    clock: 1.2,
    idle: 0.1,
    pace: 5.5,
    cycle: 1.4,
    watch: new V(60, 0.11, 0),
  }
  fresh.step(probe)
  rewound.step({ ...probe, at: new V(65, 0, 5), clock: 5.0, pace: 8.0 })
  rewound.step(probe)
  for (let b = 0; b < fresh.rig.bones.length; b++) {
    assert.ok(
      fresh.rig.bones[b].quaternion.angleTo(rewound.rig.bones[b].quaternion) < 1e-6,
      `Rewind mismatch on bone ${fresh.rig.bones[b].name}`,
    )
  }

  // Distant players keep the shadow under a planted boot. Without it they seem to float.
  const distant = buildRig(9)
  distant.step({
    at: new V(50, 0, 0),
    heading: Math.PI / 2,
    clock: 1,
    idle: 0,
    pace: 6.5,
    cycle: 0.5,
    light: true,
  })
  assert.ok(distant.rig.feet.some((f) => f.occlusion.visible))

  console.log(
    `Motion regression passed: ${totalFrames} 11v11 actor-frames, spikes>45rad/s=${spikesOver45}, kickSpikes=${kickStartSpikes}, fullRig+skin=${msPer22Actors.toFixed(2)}ms/frame(22 actors)`,
  )
}

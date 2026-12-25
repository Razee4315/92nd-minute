import assert from 'node:assert/strict'
import * as T from 'three'
import { Vector3 as V } from 'three'
import { castDead, deadShot, type DeadCause } from './src/deadBall'
import { chargeSeconds, Match, neutral } from './src/match'
import { foulCues, foulShot } from './src/foulScene'
import { goalCut } from './src/moments'
import { R, slideDuration } from './src/play'
import { framingGrid } from './tools/camera-grid'
import { passCameraGrid } from './tools/pass-camera'
import { createEmptyFrame, interpolateFrame, type Frame } from './src/replayMotion'
import {
  createCameraRig,
  goalSceneLength,
  goalVersions,
  goalView,
  resetCameraRig,
  snapShadowTarget,
  stepSpring1D,
  stepSpring3D,
  updateCameraRig,
  type Angle,
  type CameraInput,
} from './src/cameraRig'

// Both ends, every live angle and five viewports. Keep the shooting
// lane inside the HUD margins during the charge, without a camera cut.
for (const shot of framingGrid()) {
  assert.ok(shot.early < .9 && shot.full < .85 && shot.player < .85, 'Unframed shot '+JSON.stringify(shot))
  assert.ok(shot.actorStep < .085 && shot.visibleStep < .115 && shot.maxStep < 3.1,
    'Abrupt pan '+JSON.stringify(shot))
}

for (const route of passCameraGrid()) {
  assert.ok(route.worst < .88 && route.star < .96 && route.foot < .96 && route.meet < .8,
    'Unframed reception ' + JSON.stringify(route))
  assert.ok(route.jump < .16 && route.change < 3.5, 'Abrupt reception ' + JSON.stringify(route))
}

function captureFromMatch(m: Match, frame = createEmptyFrame(m.players.length)): Frame {
  frame.time = m.time
  frame.goal = m.phase === 'goal' ? m.timer : -1
  frame.scorer = m.scoredBy
  frame.side = m.goalSide
  frame.owner = m.owner
  frame.shot = m.shot
  frame.trailAge = m.trailAge
  frame.hit.copy(m.hit)
  frame.ball.copy(m.ball.p)
  frame.spin.copy(m.ball.q)
  frame.velocity.copy(m.ball.v)
  frame.official.at.copy(m.referee.pos)
  frame.official.vel.copy(m.referee.vel)
  frame.official.heading = Math.atan2(m.referee.face.x, m.referee.face.z)
  frame.official.pace = m.referee.vel.length()
  frame.official.cycle = m.referee.cycle
  for (const p of m.players) {
    const r = frame.runners[p.i]
    r.number = p.number
    r.at.copy(p.pos)
    r.vel.copy(p.vel)
    r.heading = Math.atan2(p.face.x, p.face.z)
    r.pace = p.vel.length()
    r.cycle = p.cycle
    r.bank = p.bank
    r.dive = p.dive
    r.height = p.height
    r.kicking = m.time - p.kick
    r.throwing =
      m.phase === 'restart' && m.restart === 'Throw-in' && p === m.holder
        ? -0.3
        : m.time - p.throwing
    r.distribute = m.time - p.distribute
    r.recovery = p.recovery
    r.tackle = p.tackle * 0.7
    r.slide = p.slide
    r.fall = p.fall
    r.holding = p.holding
    r.wall = p.wall
    r.sentOff = p.sentOff && m.incident?.offender !== p.i
  }
  return frame
}

function makeInput(m: Match, frame: Frame, overrides: Partial<CameraInput> = {}): CameraInput {
  return {
    frame,
    angle: 'Broadcast',
    aspect: 16 / 9,
    replay: false,
    reducedMotion: false,
    phase: m.phase,
    restart: m.restart,
    live: m.live,
    control: m.control,
    charge: m.charge,
    aim: m.aim,
    keeperAI: m.keeperAI,
    held: m.held,
    pendingPunt: Boolean(m.pending?.punt),
    attackDir0: m.dir(0),
    ownerTeamDir: frame.owner >= 0 ? m.dir(m.players[frame.owner].team) : 0,
    celebrationRun: m.celebrationRun,
    incident: m.incident,
    ...overrides,
  }
}

function projectPoint(eye: V, focus: V, fov: number, aspect: number, near: number, world: V) {
  const cam = new T.PerspectiveCamera(fov, aspect, near, 300)
  cam.position.copy(eye)
  cam.lookAt(focus)
  cam.updateProjectionMatrix()
  cam.updateMatrixWorld()
  return world.clone().project(cam)
}

// ---------------------------------------------------------------------------
// 1. Analytical spring exact frame-rate independence & zero overshoot
// ---------------------------------------------------------------------------
{
  const results1D: number[] = []
  const results3D: V[] = []
  for (const hz of [30, 60, 90, 120, 240]) {
    const s1 = { x: 10, v: -3.5 }
    const s3 = { x: 10, y: 2, z: -15, vx: 4, vy: -1, vz: 6 }
    let maxOvershoot = -Infinity
    for (let i = 0; i < hz; i++) {
      stepSpring1D(s1, 25, 8.5, 1 / hz)
      stepSpring3D(s3, 25, 10, 12, 8.5, 1 / hz)
      maxOvershoot = Math.max(maxOvershoot, s1.x - 25)
    }
    assert.ok(maxOvershoot <= 1e-9, `Spring overshot target at ${hz}Hz: ${maxOvershoot}`)
    results1D.push(s1.x)
    results3D.push(new V(s3.x, s3.y, s3.z))
  }
  for (let i = 1; i < results1D.length; i++) {
    assert.ok(
      Math.abs(results1D[i] - results1D[0]) < 1e-10,
      `1D spring drifted across frame rates: ${results1D[i]} vs ${results1D[0]}`,
    )
    assert.ok(
      results3D[i].distanceTo(results3D[0]) < 1e-10,
      `3D spring drifted across frame rates: ${results3D[i].distanceTo(results3D[0])}`,
    )
  }
}

// ---------------------------------------------------------------------------
// 2. Full broadcast camera rig frame-rate independence (30 vs 60 vs 120 vs 240 Hz)
// ---------------------------------------------------------------------------
{
  const runAtHz = (hz: number) => {
    const m = new Match()
    m.phase = 'play'
    const rig = createCameraRig()
    const total = 1.6
    const steps = Math.round(total * hz)
    let lastEye = new V()
    let lastFocus = new V()
    for (let i = 0; i <= steps; i++) {
      const t = i / hz
      const f = createEmptyFrame(22)
      f.time = t
      // Smooth accelerating diagonal run + curved pass
      const px = 48 + 7.5 * t + 2.2 * t * t
      const pz = Math.sin(t * 2.1) * 9
      const vx = 7.5 + 4.4 * t
      const vz = Math.cos(t * 2.1) * 9 * 2.1
      f.owner = t < 1.1 ? 9 : -1
      f.shot = t >= 1.1
      f.ball.set(px, t < 1.1 ? R : R + 3.2 * (t - 1.1) - 4.9 * (t - 1.1) ** 2, pz)
      f.velocity.set(t < 1.1 ? vx : 24, t < 1.1 ? 0 : 3.2 - 9.8 * (t - 1.1), vz)
      f.runners[9].at.set(px - 0.4, 0, pz)
      f.runners[9].vel.set(vx, 0, vz)
      f.runners[9].pace = Math.hypot(vx, vz)
      const out = updateCameraRig(rig, makeInput(m, f, { phase: 'play', live: true }))
      lastEye.copy(out.eye)
      lastFocus.copy(out.focus)
    }
    return { eye: lastEye, focus: lastFocus }
  }
  const ref = runAtHz(240)
  for (const hz of [30, 60, 90, 120]) {
    const cur = runAtHz(hz)
    assert.ok(
      cur.eye.distanceTo(ref.eye) < 0.12,
      `Eye trajectory differed too much at ${hz}Hz: ${cur.eye.distanceTo(ref.eye).toFixed(4)}m`,
    )
    assert.ok(
      cur.focus.distanceTo(ref.focus) < 0.12,
      `Focus trajectory differed too much at ${hz}Hz: ${cur.focus.distanceTo(ref.focus).toFixed(4)}m`,
    )
  }
}

// ---------------------------------------------------------------------------
// 3. Replay interpolation: curved shot accuracy, turf bounce, impulse safety,
//    runner C1 velocity continuity, monotonic stride cycle, sub-frame events,
//    non-aliasing & zero-allocation pooled output
// ---------------------------------------------------------------------------
{
  // 3a. Real Match curled shot: compare 32Hz Hermite vs linear against 90Hz ground truth
  const m = new Match()
  m.phase = 'play'
  for (const p of m.players) p.pos.set(40, 0, p.i - 10)
  m.holder.pos.set(80, 0, 6)
  m.ball.p.set(80.5, R, 6)
  m.spin = 1
  m.time = 1
  m.press('shot')
  m.aim = -2.2
  m.charge = m.time - chargeSeconds * 0.72
  m.release()

  const truth: Frame[] = []
  const keys32: Frame[] = []
  for (let i = 0; i < 95; i++) {
    m.tick(1 / 90)
    const snap = captureFromMatch(m)
    truth.push(snap)
    if (!keys32.length || snap.time - keys32.at(-1)!.time > 1 / 32) {
      keys32.push(captureFromMatch(m))
    }
  }

  let hermiteSq = 0
  let linearSq = 0
  let hermiteMax = 0
  let samples = 0
  let ki = 0
  const pool = createEmptyFrame(22)
  for (const gt of truth) {
    if (gt.owner >= 0 || gt.time < keys32[0].time || gt.time > keys32.at(-1)!.time) continue
    while (ki < keys32.length - 2 && keys32[ki + 1].time < gt.time) ki++
    const a = keys32[ki]
    const b = keys32[ki + 1]
    if (a.owner >= 0 || b.owner >= 0) continue
    const interp = interpolateFrame(a, b, gt.time, pool)
    const u = (gt.time - a.time) / (b.time - a.time)
    const lin = a.ball.clone().lerp(b.ball, u)
    const eh = interp.ball.distanceTo(gt.ball)
    const el = lin.distanceTo(gt.ball)
    hermiteSq += eh * eh
    linearSq += el * el
    hermiteMax = Math.max(hermiteMax, eh)
    samples++
  }
  assert.ok(samples > 20, 'Expected sufficient airborne samples')
  const rmseH = Math.sqrt(hermiteSq / samples)
  const rmseL = Math.sqrt(linearSq / samples)
  assert.ok(
    rmseH < rmseL * 0.25 && hermiteMax < 0.015,
    `Expected Hermite ball RMSE (${rmseH.toFixed(5)}) << linear (${rmseL.toFixed(5)}), max ${hermiteMax.toFixed(5)}`,
  )

  // 3b. Turf bounce between 32Hz keyframes touches R cleanly without sinking underground
  const ba = createEmptyFrame(2)
  const bb = createEmptyFrame(2)
  ba.time = 1.0
  bb.time = 1.032
  ba.ball.set(50, 0.21, 0)
  ba.velocity.set(14, -6.4, 0.8)
  bb.ball.set(50.44, 0.16, 0.025)
  bb.velocity.set(13.5, 3.0, 0.77)
  let minY = Infinity
  for (let i = 0; i <= 32; i++) {
    const f = interpolateFrame(ba, bb, ba.time + ((bb.time - ba.time) * i) / 32)
    minY = Math.min(minY, f.ball.y)
    assert.ok(f.ball.y >= R - 1e-9, `Ball dipped underground during bounce: ${f.ball.y}`)
    assert.ok(Number.isFinite(f.ball.y) && Number.isFinite(f.velocity.y))
  }
  assert.ok(minY < R + 0.005, `Expected bounce interpolation to kiss turf (y=R), minY was ${minY}`)

  // 3c. Post rebound / net impact reversal has zero overshoot or backward loop
  const ra = createEmptyFrame(2)
  const rb = createEmptyFrame(2)
  ra.time = 2.0
  rb.time = 2.032
  ra.ball.set(104.5, 1.2, 0)
  ra.velocity.set(25, 0.5, 0)
  rb.ball.set(104.7, 1.21, 0)
  rb.velocity.set(-13.5, 0.3, 0)
  for (let i = 0; i <= 16; i++) {
    const f = interpolateFrame(ra, rb, ra.time + ((rb.time - ra.time) * i) / 16)
    assert.ok(f.ball.x >= 104.49 && f.ball.x <= 104.71, `Rebound overshot: x=${f.ball.x}`)
  }

  // 3d. Runner C1 velocity continuity across 32Hz boundaries in 0.55x slow-mo (eliminates liveMotion accel spikes)
  const runMatch = new Match()
  runMatch.phase = 'play'
  runMatch.press('pass')
  const runKeys: Frame[] = []
  for (let i = 0; i < 160; i++) {
    const steer = {
      x: Math.cos(i * 0.03),
      z: Math.sin(i * 0.04),
      sprint: true,
      press: false,
    }
    runMatch.tick(1 / 90, steer)
    if (!runKeys.length || runMatch.time - runKeys.at(-1)!.time > 1 / 32) {
      runKeys.push(captureFromMatch(runMatch))
    }
  }
  const measureMaxAccelJump = (useHermite: boolean, fps: number) => {
    const dtSlow = (1 / fps) * 0.55
    const idx = runMatch.control
    let prevPos: V | null = null
    let prevVel: V | null = null
    let maxAccel = 0
    let k = 0
    const startT = runKeys[4].time
    const endT = runKeys.at(-2)!.time
    for (let t = startT; t < endT; t += dtSlow) {
      while (k < runKeys.length - 2 && runKeys[k + 1].time < t) k++
      const a = runKeys[k]
      const b = runKeys[k + 1]
      let pos: V
      if (useHermite) {
        pos = interpolateFrame(a, b, t).runners[idx].at
      } else {
        const u = (t - a.time) / Math.max(1e-5, b.time - a.time)
        pos = a.runners[idx].at.clone().lerp(b.runners[idx].at, u)
      }
      if (prevPos) {
        const vel = pos.clone().sub(prevPos).divideScalar(dtSlow)
        if (prevVel) {
          const acc = vel.distanceTo(prevVel) / dtSlow
          if (acc > maxAccel) maxAccel = acc
        }
        prevVel = vel
      }
      prevPos = pos.clone()
    }
    return maxAccel
  }
  const accelHermite120 = measureMaxAccelJump(true, 120)
  const accelHermite240 = measureMaxAccelJump(true, 240)
  const accelLinear120 = measureMaxAccelJump(false, 120)
  const accelLinear240 = measureMaxAccelJump(false, 240)
  // C1 Hermite stays bounded as playback fps doubles (no 1/dt keyframe kink), while linear doubles!
  assert.ok(
    accelHermite120 < accelLinear120 * 0.45 && accelHermite240 < accelLinear240 * 0.25,
    `Expected Hermite C1 continuity: H120=${accelHermite120.toFixed(1)}, H240=${accelHermite240.toFixed(1)} vs L120=${accelLinear120.toFixed(1)}, L240=${accelLinear240.toFixed(1)}`,
  )
  assert.ok(
    accelHermite240 < accelHermite120 * 1.15,
    `Hermite max accel should remain fps-invariant: 120Hz=${accelHermite120.toFixed(1)}, 240Hz=${accelHermite240.toFixed(1)}`,
  )

  // 3e. Sub-frame goal crossing, kick windup, slide onset/end, recovery, trailAge & monotonic cycle
  const ea = createEmptyFrame(3)
  const eb = createEmptyFrame(3)
  ea.time = 10.0
  eb.time = 10.032
  ea.goal = -1
  eb.goal = 0.012 // crossed at t = 10.020
  eb.scorer = 2
  eb.side = -1
  eb.hit.set(0, 1.3, 2.1)
  ea.trailAge = 0
  eb.trailAge = 0.016 // launched at t = 10.016
  ea.runners[0].number = eb.runners[0].number = 10
  ea.runners[0].kicking = 9.5
  eb.runners[0].kicking = -0.09 // kick started before eb -> smooth windup
  ea.runners[0].cycle = 4.2
  eb.runners[0].cycle = 4.28
  ea.runners[0].pace = 7.5
  eb.runners[0].pace = 8.0
  ea.runners[1].number = eb.runners[1].number = 4
  ea.runners[1].slide = 0
  eb.runners[1].slide = slideDuration - 0.014 // slide began at t = 10.018
  ea.runners[2].number = eb.runners[2].number = 1
  ea.runners[2].recovery = -1
  eb.runners[2].recovery = 0.03

  const beforeCross = interpolateFrame(ea, eb, 10.01)
  const afterCross = interpolateFrame(ea, eb, 10.025)
  assert.equal(beforeCross.goal, -1)
  assert.ok(Math.abs(afterCross.goal - 0.005) < 1e-6)
  assert.equal(afterCross.scorer, 2)
  assert.equal(afterCross.side, -1)
  assert.ok(afterCross.hit.distanceTo(eb.hit) < 1e-6)
  assert.equal(beforeCross.trailAge, 0)
  assert.ok(Math.abs(afterCross.trailAge - 0.009) < 1e-6)
  assert.ok(beforeCross.runners[0].kicking < -0.1 && beforeCross.runners[0].kicking > -0.12)
  assert.equal(beforeCross.runners[1].slide, 0)
  assert.ok(afterCross.runners[1].slide > eb.runners[1].slide && afterCross.runners[1].slide <= slideDuration)

  let prevCycle = ea.runners[0].cycle
  for (let i = 1; i <= 20; i++) {
    const f = interpolateFrame(ea, eb, ea.time + ((eb.time - ea.time) * i) / 20)
    assert.ok(f.runners[0].cycle >= prevCycle - 1e-9, 'Stride cycle moved backward')
    prevCycle = f.runners[0].cycle
  }

  // 3f. Non-aliasing default API & zero-allocation pooled API
  const f1 = interpolateFrame(ea, eb, 10.008)
  const f2 = interpolateFrame(ea, eb, 10.028)
  assert.notEqual(f1, f2)
  assert.notEqual(f1.ball, f2.ball)
  assert.notEqual(f1.runners[0], f2.runners[0])
  const pooled = createEmptyFrame(3)
  const r0Ref = pooled.runners[0]
  const ballRef = pooled.ball
  const res = interpolateFrame(ea, eb, 10.015, pooled)
  assert.equal(res, pooled)
  assert.equal(res.ball, ballRef)
  assert.equal(res.runners[0], r0Ref)
}

// ---------------------------------------------------------------------------
// 4. Broadcast camera composition, stadium clearance & mobile safe framing
// ---------------------------------------------------------------------------
{
  const viewports: [string, number, number][] = [
    ['desktop-768', 1366, 768],
    ['desktop-1080', 1920, 1080],
    ['iphone-portrait', 390, 844],
    ['se-portrait', 320, 568],
    ['phone-landscape', 844, 390],
  ]
  const angles: Angle[] = ['Broadcast', 'Close', 'Wide']
  const testPoints: [number, number, number][] = [
    [52.5, R, 0],
    [10, R, 0],
    [95, R, 0],
    [52.5, R, 33.5],
    [52.5, R, -33.5],
    [104, R, 33.5],
    [1, R, -33.5],
    [52.5, 6.2, 12],
    [96, 2.3, -2],
  ]

  for (const [label, w, h] of viewports) {
    const aspect = w / h
    // Once with the stadium's stands close behind, once at the open ground.
    for (const [angle, open] of angles.flatMap((a) => [[a, false], [a, true]] as const)) {
      for (const [bx, by, bz] of testPoints) {
        const m = new Match()
        m.phase = 'play'
        const rig = createCameraRig()
        const f = createEmptyFrame(22)
        f.time = 5
        f.owner = -1
        f.ball.set(bx, by, bz)
        f.runners[m.control].at.set(T.MathUtils.clamp(bx - 3, 2, 103), 0, T.MathUtils.clamp(bz, -32, 32))
        const out = updateCameraRig(rig, makeInput(m, f, { angle, aspect, open, small: h < 480, phase: 'play', live: true }))

        // Stadium bowl clearance: never clip Tier 1/2 overhangs (z=54..72) or roof lip (y=40).
        assert.ok(
          out.eye.z <= (open ? 60.15 : 52.35),
          `${label}/${angle} at (${bx},${by},${bz}) clipped near stands: eye.z=${out.eye.z}`,
        )
        assert.ok(
          open || out.eye.y <= 37.0,
          `${label}/${angle} at (${bx},${by},${bz}) clipped stadium roof: eye.y=${out.eye.y}`,
        )
        // Sightline ray from eye to focus must clear perimeter boards (z=40.6, y=1.06) and lower wall (z=44, y=2.1).
        if (out.eye.z > 40.6 && out.focus.z < 40.6) {
          const tBoard = (40.6 - out.focus.z) / (out.eye.z - out.focus.z)
          const yBoard = T.MathUtils.lerp(out.focus.y, out.eye.y, tBoard)
          assert.ok(yBoard > 2.2, `${label}/${angle} sightline blocked by perimeter board: y=${yBoard}`)
        }
        if (out.eye.z > 44 && out.focus.z < 44) {
          const tWall = (44 - out.focus.z) / (out.eye.z - out.focus.z)
          const yWall = T.MathUtils.lerp(out.focus.y, out.eye.y, tWall)
          assert.ok(yWall > 4.0, `${label}/${angle} sightline blocked by lower stand wall: y=${yWall}`)
        }

        // Ball must remain cleanly inside the visible frustum on every device including portrait phones.
        const ndc = projectPoint(out.eye, out.focus, out.fov, aspect, out.near, f.ball)
        assert.ok(
          Math.abs(ndc.x) < 0.85 && Math.abs(ndc.y) < 0.82 && ndc.z < 1,
          `${label}/${angle} ball out of safe viewport at (${bx},${by},${bz}): ndc=(${ndc.x.toFixed(2)},${ndc.y.toFixed(2)})`,
        )
      }
    }
  }

  // The ground looks as big as it is: a wide screen shows as much of it as a television picture does,
  // and as much near the stand as in the middle, where the gantry has no room to move back.
  for (const [angle, least, most] of [['Close', 26, 36], ['Broadcast', 36, 46], ['Wide', 46, 60]] as const)
    for (const [z, open] of [[-20, false], [0, false], [12, false], [24, false], [-20, true], [0, true], [12, true], [24, true]] as const) {
      const m = new Match()
      m.phase = 'play'
      const f = createEmptyFrame(22)
      f.time = 5
      f.owner = -1
      f.ball.set(52.5, R, z)
      f.runners[m.control].at.set(52.5, 0, z)
      const out = updateCameraRig(createCameraRig(), makeInput(m, f, { angle, aspect: 16 / 9, open, phase: 'play', live: true }))
      const a = projectPoint(out.eye, out.focus, out.fov, 16 / 9, out.near, new V(47.5, R, z))
      const b = projectPoint(out.eye, out.focus, out.fov, 16 / 9, out.near, new V(57.5, R, z))
      const metres = 20 / Math.abs(b.x - a.x)
      assert.ok(metres > least && metres < most, `${angle} shows ${metres.toFixed(1)} m across at z=${z}`)
      // A long lens: a man fifteen metres nearer than the ball is not much more than twice one at the far line.
      if (angle !== 'Broadcast' || z !== 0) continue
      const tall = (at: number) => {
        const [feet, crown] = [0, 1.8].map((y) => projectPoint(out.eye, out.focus, out.fov, 16 / 9, out.near, new V(52.5, y, at)).y)
        return crown - feet
      }
      assert.ok(tall(15) / tall(-30) < 2.3, `Near men are ${(tall(15) / tall(-30)).toFixed(2)} times the size of far ones`)
    }

  // Penalty framing: both penalty taker AND goalkeeper must fit inside screen on desktop AND portrait phone!
  for (const [label, w, h] of [
    ['desktop', 1366, 768],
    ['iphone-portrait', 390, 844],
    ['se-portrait', 320, 568],
  ] as const) {
    for (const angle of angles) {
      const m = new Match()
      m.phase = 'restart'
      m.restart = 'Penalty'
      const f = createEmptyFrame(22)
      f.time = 10
      f.owner = 9
      f.ball.set(94, R, 0)
      f.runners[9].at.set(93.46, 0, 0)
      f.runners[11].at.set(104.75, 0, 0)
      const rig = createCameraRig()
      const out = updateCameraRig(
        rig,
        makeInput(m, f, { angle, aspect: w / h, phase: 'restart', restart: 'Penalty' }),
      )
      const takerNdc = projectPoint(out.eye, out.focus, out.fov, w / h, out.near, new V(93.46, 1, 0))
      const keeperNdc = projectPoint(out.eye, out.focus, out.fov, w / h, out.near, new V(104.75, 1, 0))
      assert.ok(
        Math.abs(takerNdc.x) < 0.9 && Math.abs(keeperNdc.x) < 0.94,
        `${label}/${angle} penalty framing cut off taker (${takerNdc.x.toFixed(2)}) or keeper (${keeperNdc.x.toFixed(2)})`,
      )
    }
  }

  // Restart compositions mirror at both ends. Track the delivery into the live gantry.
  for (const aspect of [390 / 844, 16 / 9, 844 / 390]) {
    for (const angle of angles) {
      for (const d of [-1, 1]) {
        for (const side of [-1, 1]) {
          for (const [restart, depth, width, targetDepth, targetWidth] of [
            ['Corner', 0.3, 33.67, 9, 0],
            ['Throw-in', 45, 34, 39, 28],
            ['Goal kick', 99.5, 6, 72, 0],
            ['Free kick', 23, 8, 0, 3.66],
            ['Free kick', 5, 33, 0, 3.66],
            ['Free kick', 102, 29, 79, 21],
            ['Free kick', 104, 2, 99, 2],
          ] as const) {
            const label = [restart, depth, side, d, angle, aspect].join('/')
            const rig = createCameraRig()
            const m = new Match()
            const f = createEmptyFrame(22)
            const goalX = d > 0 ? 105 : 0
            const start = new V(goalX - depth * d, restart === 'Throw-in' ? 2 : R, width * side)
            const target = new V(goalX - targetDepth * d, 1, targetWidth * side)
            const input = makeInput(m, f, { angle, aspect, phase: 'restart', restart, ownerTeamDir: d })
            f.ball.copy(start)
            f.time = 1
            f.owner = 9
            const shot = updateCameraRig(rig, input)
            assert.ok(shot.eye.y < 37 && Math.abs(shot.eye.z) < 52, label + ' outside bowl')
            if (depth === 104) assert.ok((shot.eye.x - (105 - goalX)) * d > 0, label + ' behind net')
            if (shot.eye.z > 40.6) {
              const t = (40.6 - start.z) / (shot.eye.z - start.z)
              assert.ok(T.MathUtils.lerp(start.y, shot.eye.y, t) > 2.2, label + ' boards')
            }
            assert.ok(shot.fov < 85, label + ' excessive fov ' + shot.fov)
            for (const point of [start, start.clone().setY(0), target]) {
              const ndc = projectPoint(shot.eye, shot.focus, shot.fov, aspect, shot.near, point)
              assert.ok(Math.abs(ndc.x) < 0.94 && Math.abs(ndc.y) < 0.9 && ndc.z < 1,
                label + ' lost subject ' + ndc.toArray())
            }
            if (restart === 'Throw-in' && side < 0 && angle === 'Broadcast' && aspect > 1) {
              // He has to see where he is throwing to.
              for (const [along, z] of [[4, -14], [15.3, -21], [-15.3, -21]]) {
                const lands = projectPoint(shot.eye, shot.focus, shot.fov, aspect, shot.near, new V(start.x + along * d, 0, z))
                assert.ok(Math.abs(lands.x) < 0.95 && Math.abs(lands.y) < 0.95, label + ' cannot see the target ' + along + ' ' + lands.toArray())
              }
            }
            input.phase = 'play'
            f.owner = -1
            f.velocity.subVectors(target, start).setY(0).divideScalar(1.5)
            const forward = shot.focus.clone().sub(shot.eye).normalize()
            for (let i = 1; i <= 90; i++) {
              f.time = 1 + i / 60
              f.ball.lerpVectors(start, target, i / 90)
              f.ball.y += Math.sin(Math.PI * i / 90) * 5
              const out = updateCameraRig(rig, input)
              const ndc = projectPoint(out.eye, out.focus, out.fov, aspect, out.near, f.ball)
              assert.ok(Math.abs(ndc.x) < 0.93 && Math.abs(ndc.y) < 0.93 && ndc.z < 1,
                label + ' lost delivery at ' + i + ' ' + ndc.toArray())
              const next = out.focus.clone().sub(out.eye).normalize()
              assert.ok(forward.angleTo(next) < 0.08, label + ' rotation at ' + i)
              forward.copy(next)
            }
            assert.equal(rig.inputYaw, 0)
            assert.equal(rig.out.mode, angle)
          }
        }
      }
    }
  }

  // Smooth angle switching (Broadcast -> Close -> Wide) and possession turnover: zero teleport jumps!
  {
    const m = new Match()
    m.phase = 'play'
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.owner = 9
    f.ball.set(52.5, R, 0)
    f.runners[9].at.set(52, 0, 0)
    f.runners[9].vel.set(6, 0, 0)
    f.runners[16].at.set(53, 0, 0)
    f.runners[16].vel.set(-5, 0, 0)

    let prevEye: V | null = null
    for (let i = 0; i < 120; i++) {
      f.time = 1 + i / 60
      const angle: Angle = i < 30 ? 'Broadcast' : i < 60 ? 'Close' : 'Wide'
      // Turnover at frame 45
      f.owner = i < 45 ? 9 : 16
      const out = updateCameraRig(
        rig,
        makeInput(m, f, {
          angle,
          phase: 'play',
          live: true,
          ownerTeamDir: i < 45 ? 1 : -1,
        }),
      )
      if (prevEye) {
        const jump = out.eye.distanceTo(prevEye)
        assert.ok(jump < 1.2, `Camera jumped ${jump.toFixed(2)}m at frame ${i} (${angle})`)
      }
      prevEye = out.eye.clone()
    }
  }

  // Dribble micro-oscillation rejection: gantry focus stays much smoother than raw ball wobble
  {
    const m = new Match()
    m.phase = 'play'
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.owner = 9
    let ballJitter = 0
    let focusJitter = 0
    let prevBallX = 52.5
    let prevFocusX = 52.5
    for (let i = 0; i < 120; i++) {
      const t = i / 60
      f.time = 2 + t
      const baseX = 52.5 + t * 5
      const wobble = 0.22 * Math.sin(t * 25)
      f.ball.set(baseX + wobble, R, 0.1 * Math.cos(t * 12.5))
      f.runners[9].at.set(baseX - 0.5, 0, 0)
      f.runners[9].vel.set(5, 0, 0)
      const out = updateCameraRig(rig, makeInput(m, f, { phase: 'play', live: true }))
      if (i > 20) {
        ballJitter += Math.abs(f.ball.x - prevBallX - 5 / 60)
        focusJitter += Math.abs(out.focus.x - prevFocusX - 5 / 60)
      }
      prevBallX = f.ball.x
      prevFocusX = out.focus.x
    }
    assert.ok(
      focusJitter < ballJitter * 0.25,
      `Expected gantry to damp dribble wobble: focusJitter=${focusJitter.toFixed(3)} vs ball=${ballJitter.toFixed(3)}`,
    )
  }

  // Rematch time reset (time drops from 180s back to 0.016s) recovers cleanly on first frame
  {
    const m = new Match()
    m.phase = 'play'
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.time = 180
    f.ball.set(95, R, 10)
    updateCameraRig(rig, makeInput(m, f, { phase: 'play', live: true }))
    f.time = 0.016
    f.ball.set(52.5, R, 0)
    const afterReset = updateCameraRig(rig, makeInput(m, f, { phase: 'play', live: true }))
    assert.ok(Math.abs(afterReset.focus.x - 52.5) < 4, 'Camera failed to reset on rematch time rewind')
    resetCameraRig(rig)
  }
}

// ---------------------------------------------------------------------------
// 5. Replay, Foul, Save & Goal cutaway cameras: perimeter safety, no flips, fades
// ---------------------------------------------------------------------------
{
  // 5a. Replay camera stays strictly inside perimeter even on far-side corners & both ends
  for (const aspect of [16 / 9, 390 / 844]) {
    for (const [side, bx, bz] of [
      [1, 98, 2],
      [-1, 7, -2],
      [1, 104.5, -33.5],
      [1, 104.5, 33.5],
      [-1, 0.5, -33.5],
    ] as const) {
      const m = new Match()
      const rig = createCameraRig()
      const f = createEmptyFrame(22)
      f.side = side
      for (let i = 0; i < 60; i++) {
        f.time = 5 + (i / 60) * 0.55
        f.ball.set(
          T.MathUtils.clamp(bx + side * i * 0.04, 0, 106.5),
          R + Math.max(0, 1.5 * Math.sin((i / 60) * Math.PI)),
          bz * (1 - i / 120),
        )
        const out = updateCameraRig(rig, makeInput(m, f, { replay: true, aspect }))
        assert.ok(
          Math.abs(out.eye.z) <= 36.5 && out.eye.x >= -3.6 && out.eye.x <= 108.6,
          `Replay camera clipped stadium perimeter: (${out.eye.x.toFixed(1)}, ${out.eye.z.toFixed(1)})`,
        )
        const ndc = projectPoint(out.eye, out.focus, out.fov, aspect, out.near, f.ball)
        assert.ok(
          Math.abs(ndc.x) < 0.92 && Math.abs(ndc.y) < 0.92,
          `Replay lost ball at aspect=${aspect.toFixed(2)}: ndc=(${ndc.x.toFixed(2)},${ndc.y.toFixed(2)})`,
        )
      }
    }
  }

  // 5b. Interactive replay scrubbing (backward/forward seek) preserves locked replaySide without flipping
  {
    const m = new Match()
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.side = 1
    // Start deep on far wing -> replaySide locks to +1
    f.time = 10.0
    f.ball.set(104, R, -30)
    const startOut = updateCameraRig(rig, makeInput(m, f, { replay: true }))
    assert.ok(startOut.eye.z > f.ball.z, 'Expected inward side (+1) for deep far-wing corner')
    // Advance into the box (ball.z = -4)
    f.time = 10.6
    f.ball.set(99, 1.5, -4)
    const midOut = updateCameraRig(rig, makeInput(m, f, { replay: true }))
    assert.ok(midOut.eye.z > f.ball.z, 'Expected locked inward side (+1) during forward play')
    // Scrub backward while ball is at z = -5 (would flip to -1 if replaySide unlocked on scrub!)
    f.time = 10.45
    f.ball.set(100, 1.8, -5)
    const scrubOut = updateCameraRig(rig, makeInput(m, f, { replay: true }))
    assert.ok(
      scrubOut.eye.z > f.ball.z,
      `Backward scrub flipped replay camera across pitch: eye.z=${scrubOut.eye.z}, ball.z=${f.ball.z}`,
    )
  }

  // 5c. Foul booking camera never flips 180 deg across collinear referee/victim/offender, and fades cleanly
  {
    const m = new Match()
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.runners[9].at.set(50, 0, 32.5) // touchline foul!
    f.runners[17].at.set(48, 0, 32.5)
    f.official.at.set(54, 0, 32.45)

    let prevBookingEye: V | null = null
    let shot = -1
    let cuts = 0
    const { end } = foulCues('yellow')
    for (let i = 0; i < end * 60; i++) {
      const age = i / 60
      f.time = 20 + age
      // Move referee slightly across z = 32.5 so cross product flips sign mid-shot!
      f.official.at.set(52.2, 0, 32.45 + i * 0.0006)
      const out = updateCameraRig(
        rig,
        makeInput(m, f, {
          aspect: 390 / 844,
          incident: { offender: 9, victim: 17, card: 'yellow', age },
        }),
      )
      assert.ok(Math.abs(out.eye.z) <= 36.5, `Touchline foul camera clipped boards: z=${out.eye.z}`)
      if (foulShot('yellow', age) !== shot) {
        // A planned cut. In between the picture may only drift.
        shot = foulShot('yellow', age)
        cuts++
      } else if (prevBookingEye) {
        assert.ok(
          out.eye.distanceTo(prevBookingEye) < 0.1,
          `Booking camera flipped mid-shot! jump=${out.eye.distanceTo(prevBookingEye).toFixed(2)}m`,
        )
      }
      prevBookingEye = out.eye.clone()
    }
    assert.ok(cuts >= 3 && cuts <= 5, `A booking has ${cuts} shots`)
    // Transition from foul -> restart triggers fade-in from 0 -> 1
    f.time = 20 + end + 0.01
    const fadeStart = updateCameraRig(
      rig,
      makeInput(m, f, { phase: 'restart', restart: 'Free kick', incident: null }),
    )
    assert.ok(fadeStart.fade < 0.15, `Expected fade-in after foul, got ${fadeStart.fade}`)
    f.time += 0.22
    const fadeDone = updateCameraRig(
      rig,
      makeInput(m, f, { phase: 'restart', restart: 'Free kick', incident: null }),
    )
    assert.ok(fadeDone.fade > 0.99, `Expected full fade-in after 0.22s, got ${fadeDone.fade}`)
  }

  // 5c. Save cutaway camera never teleports when keeper steps across z = 8
  {
    const m = new Match()
    m.phase = 'play'
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.owner = 0
    f.runners[0].holding = true
    let prevEye: V | null = null
    for (let i = 0; i < 40; i++) {
      f.time = 30 + i / 60
      f.runners[0].at.set(3 + i * 0.05, 0, 7.6 + i * 0.025)
      f.ball.set(3.3 + i * 0.05, 1.14, 7.6 + i * 0.025)
      const out = updateCameraRig(
        rig,
        makeInput(m, f, { phase: 'play', keeperAI: true, held: 0.2 + i / 60, ownerTeamDir: 1 }),
      )
      assert.equal(out.mode, 'save')
      if (prevEye) {
        assert.ok(
          out.eye.distanceTo(prevEye) < 0.4,
          `Save camera teleported across z=8: jump=${out.eye.distanceTo(prevEye).toFixed(2)}m`,
        )
      }
      prevEye = out.eye.clone()
    }
  }

  // 5d. The look at their keeper is over before he plays the ball, and the pitch is back
  {
    const m = new Match()
    m.phase = 'play'
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.owner = 11
    f.runners[11].holding = true
    f.runners[11].at.set(100, 0, 2)
    f.ball.set(99.6, 1.14, 2)
    const at = (held: number, extra: Partial<CameraInput> = {}) => {
      f.time = 30 + held
      return updateCameraRig(rig, makeInput(m, f, { phase: 'play', keeperAI: true, held, ownerTeamDir: -1, ...extra })).mode
    }
    assert.equal(at(0.6), 'save')
    assert.equal(at(0.9, { pendingPunt: true }), 'Broadcast')
    assert.equal(at(1.3), 'Broadcast')
  }

  // 5e. The ball is dead: the gantry stays on, or cuts to the right man, inside the ground and with him in the picture
  for (const aspect of [16 / 9, 390 / 844, 844 / 390])
    for (const cause of ['side', 'wide', 'near', 'post', 'save', 'offside'] as DeadCause[])
      for (let seed = 0; seed < 5; seed++) {
        const label = `${cause}/${seed}/${aspect.toFixed(2)}`
        const m = new Match()
        const x = 90 + seed * 2.6
        m.players[9].pos.set(x, 0, -9 + seed * 6)
        m.players[9].face.set(1, 0, 0)
        m.players[11].pos.set(103, 0, 1)
        const dead = castDead({
          players: m.players, referee: m.referee, kind: cause === 'side' ? 'Throw-in' : cause === 'offside' ? 'Offside' : cause === 'save' ? 'Corner' : 'Goal kick',
          team: cause === 'save' ? 0 : 1, x: cause === 'side' ? 70 : 99.5, z: cause === 'side' ? 34 : 6, reason: '', taker: 12, cause, by: 9, other: 11,
          from: 20, dir: -1, seed: seed * 3.7, heat: 0.4,
        })
        const flag = new V(88, 0, seed % 2 ? 35.1 : -35.1)
        const rig = createCameraRig()
        const f = createEmptyFrame(22)
        captureFromMatch(m, f)
        f.owner = -1
        let cuts = 0
        let last: V | null = null
        let n = -1
        for (dead.age = 0; dead.age < dead.length; dead.age += 1 / 60) {
          f.time = 20 + dead.age
          f.ball.set(106, R, 5 + dead.age)
          const shot = deadShot(dead)
          const out = updateCameraRig(rig, makeInput(m, f, { aspect, phase: 'play', restart: dead.kind, live: false, dead, flag }))
          assert.equal(out.mode, shot.kind === 'follow' ? 'Broadcast' : 'dead', label)
          if (shot.kind === 'follow') continue
          assert.ok(Math.abs(out.eye.z) <= 36.5 && out.eye.x >= -3.6 && out.eye.x <= 108.6, label + ' left the ground')
          const about = shot.kind === 'flag' ? flag : f.runners[shot.man].at
          for (const y of [0.75, 1.75]) {
            const ndc = projectPoint(out.eye, out.focus, out.fov, aspect, out.near, about.clone().setY(y))
            assert.ok(Math.abs(ndc.x) < 0.6 && Math.abs(ndc.y) < 0.9 && ndc.z < 1, `${label} lost him at ${dead.age.toFixed(2)}: ${ndc.toArray()}`)
          }
          if (shot.n !== n) cuts++
          else assert.ok(out.eye.distanceTo(last!) < 0.1, label + ' jumped inside a shot')
          n = shot.n
          last = out.eye.clone()
        }
        assert.ok(cause === 'side' ? !cuts : cause === 'wide' ? cuts < 2 : cuts > 0 && cuts < 3, `${label} has ${cuts} cuts`)
        // Whoever prefers less motion keeps the same view throughout.
        dead.age = 1.2
        assert.equal(updateCameraRig(createCameraRig(), makeInput(m, f, { reducedMotion: true, phase: 'play', dead })).mode, 'Broadcast')
      }

  // 5f. A throw-in is reached without a cut: the gantry has glided to its place by the time it is set.
  // Unless the taker cannot be there in time: then it stays where it is and cuts, so nobody sees him put there.
  for (const late of [false, true]) {
    const m = new Match()
    const dead = castDead({
      players: m.players, referee: m.referee, kind: 'Throw-in', team: 0, x: 60, z: 34, reason: '', taker: 2, cause: 'side', by: 16, other: -1, from: 5, dir: 1, seed: 2, heat: 0,
    })
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.owner = -1
    f.runners[2].at.set(late ? 40 : 57, 0, 33)
    let last = new V()
    for (dead.age = 0; dead.age < dead.length; dead.age += 1 / 60) {
      f.time = 5 + dead.age
      f.ball.set(60, R, 34 + dead.age)
      const out = updateCameraRig(rig, makeInput(m, f, { phase: 'play', restart: 'Throw-in', live: false, dead }))
      if (dead.age) assert.ok(out.eye.distanceTo(last) < 0.6, `Glide jumped ${out.eye.distanceTo(last).toFixed(2)} m`)
      last = out.eye.clone()
    }
    f.time += 1 / 60
    f.owner = 2
    f.ball.set(60, 2, 34)
    const set = updateCameraRig(rig, makeInput(m, f, { phase: 'restart', restart: 'Throw-in', ownerTeamDir: 1 }))
    if (late) assert.ok(set.eye.distanceTo(last) > 5, `Glided ${set.eye.distanceTo(last).toFixed(2)} m short of a taker who is not there`)
    else assert.ok(set.eye.distanceTo(last) < 0.6, `Restart cut by ${set.eye.distanceTo(last).toFixed(2)} m`)
    // He is a man in this picture, at least a sixth of its height, and in the near half of it.
    const [feet, crown] = [0, 1.8].map((y) => projectPoint(set.eye, set.focus, set.fov, 16 / 9, set.near, new V(60, y, 34)).y)
    assert.ok(crown - feet > 0.34 && feet > -0.95, `The thrower takes ${((crown - feet) / 2).toFixed(2)} of the picture`)
    assert.equal(set.fade, 1)
  }

  // 5g. Every way of showing a goal keeps its man in the picture, on a wide screen and an upright phone
  for (const aspect of [16 / 9, 390 / 844])
    for (let version = 0; version < goalVersions; version++)
      for (const side of [1, -1]) {
        const m = new Match()
        const rig = createCameraRig()
        const f = createEmptyFrame(22)
        const run = new V(-side * 0.57, 0, 0.82)
        f.scorer = 9
        f.side = side
        f.ball.set(52.5 + side * 54, R, 0)
        f.runners[11].at.set(52.5 + side * 50, 0, -1)
        f.runners[11].height = 1
        let seen = ''
        // The net, the beaten keeper and the stand come first.
        f.goal = goalCut - 0.05
        assert.equal(updateCameraRig(createCameraRig(), makeInput(m, f, { phase: 'goal', aspect, celebrationRun: run, goalVersion: version })).mode, 'Broadcast')
        for (let t = goalCut + 0.01; t < goalSceneLength(version); t += 1 / 60) {
          f.time = 60 + t
          f.goal = t
          f.runners[9].at.copy(run).multiplyScalar(6.2 * Math.min(t, 2.6)).add(new V(52.5 + side * 42, 0, 2))
          const out = updateCameraRig(rig, makeInput(m, f, { phase: 'goal', aspect, celebrationRun: run, goalVersion: version }))
          assert.equal(out.mode, 'goal')
          assert.ok(Math.abs(out.eye.z) <= 36.5 && out.eye.x >= -3.6 && out.eye.x <= 108.6)
          const view = goalView(version, t)
          seen += view[0]
          const man = f.runners[view === 'keeper' ? 11 : 9].at
          for (const y of [0.7, 1.7]) {
            const ndc = projectPoint(out.eye, out.focus, out.fov, aspect, out.near, man.clone().setY(y))
            assert.ok(Math.abs(ndc.x) < 0.9 && Math.abs(ndc.y) < 0.95 && ndc.z < 1, `${view} at ${t.toFixed(2)} on ${aspect.toFixed(2)}: ${ndc.toArray()}`)
          }
        }
        assert.equal(new Set(seen).size, version === 1 || version === 3 ? 2 : 1)
      }

  // 5h. The blow of a hard shot moves the picture a little and leaves nothing behind
  {
    const look = (strikeAt: number, reducedMotion = false) => {
      const m = new Match()
      m.phase = 'play'
      const rig = createCameraRig()
      const f = createEmptyFrame(22)
      f.ball.set(60, R, 0)
      f.owner = -1
      let most = 0
      const still = new V()
      for (let i = 0; i < 60; i++) {
        f.time = 10 + i / 60
        const { focus } = updateCameraRig(rig, makeInput(m, f, { phase: 'play', reducedMotion, strikeAt, strikePower: 1 }))
        if (!i) still.copy(focus)
        most = Math.max(most, focus.distanceTo(still))
        if (i === 59) assert.ok(focus.distanceTo(still) < 1e-6, 'The picture did not settle')
      }
      return most
    }
    const felt = look(10.2)
    assert.ok(felt > 0.02 && felt < 0.15, `Shaken by ${felt.toFixed(3)} m`)
    assert.ok(look(10.2, true) < 1e-6)
  }

  // 5i. Reduced motion preserves live broadcast framing and fade = 1
  {
    const m = new Match()
    const rig = createCameraRig()
    const f = createEmptyFrame(22)
    f.time = 40
    f.goal = 1.2
    f.scorer = 9
    f.ball.set(105.5, 0.5, 0)
    const out = updateCameraRig(rig, makeInput(m, f, { reducedMotion: true, phase: 'goal' }))
    assert.equal(out.mode, 'Broadcast')
    assert.equal(out.fade, 1)
  }
}

// ---------------------------------------------------------------------------
// 6. Shadow texel snapping: exact integer light-space steps & determinism
// ---------------------------------------------------------------------------
{
  const offsets: [number, number][] = [
    [-49, 38],
    [49, -38],
    [49, 38],
    [-49, -38],
  ]
  const outA = new V()
  const outB = new V()
  for (const mapSize of [768, 1024, 1536]) {
    const span = 44
    const texel = span / mapSize
    for (const [ox, oz] of offsets) {
      const oy = 54
      const hLen = Math.hypot(ox, oz)
      const len = Math.hypot(hLen, oy)
      const lx = new V(oz / hLen, 0, -ox / hLen)
      const ly = new V(-(ox * oy) / (len * hLen), hLen / len, -(oz * oy) / (len * hLen))

      snapShadowTarget(52.5, 0, ox, oy, oz, span, mapSize, outA)
      const baseU = outA.dot(lx)
      const baseV = outA.dot(ly)

      for (let i = 1; i <= 200; i++) {
        const px = 40 + i * 0.13
        const pz = -12 + i * 0.11
        snapShadowTarget(px, pz, ox, oy, oz, span, mapSize, outB)
        const du = (outB.dot(lx) - baseU) / texel
        const dv = (outB.dot(ly) - baseV) / texel
        assert.ok(
          Math.abs(du - Math.round(du)) < 1e-8 && Math.abs(dv - Math.round(dv)) < 1e-8,
          `Shadow snap drifted off texel grid: du=${du}, dv=${dv}`,
        )
        const err = Math.hypot(outB.x - px, outB.z - pz)
        assert.ok(err < texel * 1.1, `Snapped shadow target too far from focus: ${err}m`)
      }
      // Determinism check
      const again = snapShadowTarget(61.3, 4.7, ox, oy, oz, span, mapSize, new V())
      const first = snapShadowTarget(61.3, 4.7, ox, oy, oz, span, mapSize, new V())
      assert.deepEqual(again, first)
    }
  }
}

console.log(
  'Broadcast camera composition, phone framing, spring frame-rate invariance, Hermite replay interpolation, cutaways and shadow texel snapping passed',
)

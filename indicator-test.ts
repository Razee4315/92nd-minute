import assert from 'node:assert/strict'
import { Quaternion, Vector3 as V } from 'three'
import {
  classifyMatchContext,
  clampArrowLengthToPitch,
  computeRibbonSideVectors,
  computeViewScale,
  createAimTrackerState,
  createFlightPath,
  createReleasePulseState,
  createTrailHistoryState,
  sampleLiveTrail,
  sampleFlightPath,
  sampleReleasePulse,
  shortestAngleDelta,
  stepAimTracker,
  triggerReleasePulse,
  traceFlightPath,
  wrapAngle,
} from './src/indicatorMath'
import { stepBallPhysics, type BallBody, type SpinState } from './src/matchPhysics'
import { R } from './src/play'
import { restartVelocity } from './src/restartStrike'

const flight = createFlightPath()
const flightOrigin = new V(40, R, 0)
const heading = { x: 0.8, z: 0.6, elevation: 24, speed: 62 }
traceFlightPath(flight, flightOrigin, restartVelocity(heading), 'grass')
const landing = sampleFlightPath(flight, flight.length, new V())
assert.equal(flight.out, false)
assert.ok(Math.abs(landing.y - R) < 1e-6)
assert.ok(Math.abs((landing.x - 40) * heading.z - landing.z * heading.x) < 1e-6)
assert.ok(sampleFlightPath(flight, flight.length / 2, new V()).y > R + 1)

traceFlightPath(flight, new V(40, 2, 34.4), new V(0, 5, -10), 'grass')
assert.equal(flight.out, false)
assert.ok(flight.length > 5)
traceFlightPath(flight, new V(40, 2, 33.9), new V(0, 5, 10), 'grass')
assert.equal(flight.out, true)
assert.ok(Math.abs(sampleFlightPath(flight, flight.length, new V()).z - (34 + R)) < 1e-6)
traceFlightPath(flight, flightOrigin, new V(6, 0, 0), 'grass')
assert.ok(flight.length > 5)
assert.equal(sampleFlightPath(flight, flight.length / 2, new V()).y, R)

// 1. Angle wrapping & shortest-delta seam handling.
assert.ok(Math.abs(wrapAngle(Math.PI * 3) - Math.PI) < 1e-6)
assert.ok(Math.abs(wrapAngle(-Math.PI * 3) - Math.PI) < 1e-6)
assert.ok(Math.abs(shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-6)
assert.ok(Math.abs(shortestAngleDelta(-Math.PI + 0.1, Math.PI - 0.1) + 0.2) < 1e-6)

// 2. View-scale legibility across Close, Broadcast, Wide, and Portrait Mobile.
const scaleClose = computeViewScale(24, 37.5, 16 / 9, false)
const scaleBroadcast = computeViewScale(35, 37.5, 16 / 9, false)
const scaleWide = computeViewScale(44, 37.5, 16 / 9, false)
const scaleMobilePortrait = computeViewScale(48, 49.7, 390 / 844, true)
assert.ok(scaleClose >= 0.92 && scaleClose < scaleBroadcast)
assert.ok(scaleBroadcast >= 0.96 && scaleBroadcast <= 1.04)
assert.ok(scaleWide > scaleBroadcast)
assert.ok(scaleMobilePortrait > scaleWide && scaleMobilePortrait <= 1.32)

// 3. Aim smoothing: smooth monotonic 45-deg sweep, frame-rate consistency, zero overshoot.
function simulateStepTurn(fps: number, turnAngle: number, totalSec: number) {
  const state = createAimTrackerState()
  const ctx = classifyMatchContext(50.5, R, 0, 50, 0, 0, true)
  const dt = 1 / fps
  // Initial frame along +Z (yaw = 0)
  stepAimTracker(state, 50.5, 0, 50, 0, 0, 1, 1.0, true, false, ctx, 1.0)
  const dx = Math.sin(turnAngle)
  const dz = Math.cos(turnAngle)
  let prevDelta = Math.abs(shortestAngleDelta(state.yaw, turnAngle))
  let firstStepDelta = 0
  const steps = Math.round(totalSec * fps)
  for (let i = 1; i <= steps; i++) {
    const res = stepAimTracker(state, 50.5, 0, 50, 0, dx, dz, 1.0 + i * dt, true, false, ctx, 1.0)
    assert.equal(res.snapped, false)
    const rem = Math.abs(shortestAngleDelta(res.yaw, turnAngle))
    // Monotonic convergence with zero overshoot.
    assert.ok(rem <= prevDelta + 1e-9, `Overshoot detected at frame ${i}: ${rem} > ${prevDelta}`)
    if (i === 1) firstStepDelta = prevDelta - rem
    prevDelta = rem
  }
  return { finalRemaining: prevDelta, firstStepDelta, finalYaw: state.yaw }
}

const turn60 = simulateStepTurn(60, Math.PI / 4, 0.1)
const turn120 = simulateStepTurn(120, Math.PI / 4, 0.1)
const turn30 = simulateStepTurn(30, Math.PI / 4, 0.1)
// Responsive first frame at 60Hz (>25% of 45deg immediately) and >90% settled within 100ms.
assert.ok(turn60.firstStepDelta > (Math.PI / 4) * 0.28)
assert.ok(turn60.finalRemaining < (Math.PI / 4) * 0.1)
// Tight frame-rate invariance across 30/60/120 Hz.
assert.ok(Math.abs(turn60.finalYaw - turn120.finalYaw) < 0.02)
assert.ok(Math.abs(turn60.finalYaw - turn30.finalYaw) < 0.03)

// 4. Zero lag on release, player switch, reduced motion, and hide->show.
{
  const state = createAimTrackerState()
  const onBallCtx = classifyMatchContext(50.5, R, 0, 50, 0, 0, true)
  assert.equal(onBallCtx.onBall, true)
  stepAimTracker(state, 50.5, 0, 50, 0, 1, 0, 2.0, true, false, onBallCtx, 1.0)
  // Pass release: onBall flips false AND m.control switches to receiver 18m away.
  const offBallCtx = classifyMatchContext(68, 0, 4, 68, 0, 4, true)
  assert.equal(offBallCtx.onBall, false)
  const relRes = stepAimTracker(state, 68, 4, 68, 4, 0, -1, 2.016, true, false, offBallCtx, 1.0)
  assert.equal(relRes.snapped, true, 'Must snap with zero lag on pass release')
  assert.ok(Math.abs(shortestAngleDelta(relRes.yaw, Math.PI)) < 1e-6)
  assert.ok(relRes.releaseEvent !== null, 'Must emit releaseEvent even when m.control switches')
  assert.ok(Math.abs(relRes.releaseEvent.x - 50.175) < 0.25)

  // Shot-charge cancel / release snaps immediately without firing a false pre-launch pulse.
  const chargeCtx = classifyMatchContext(80.5, R, 2, 80, 0, 2, true, {
    onBall: true,
    charging: true,
    chargePower: 0.72,
    sweetSpot: true,
  })
  stepAimTracker(state, 80.5, 2, 80, 2, 1, 0, 3.0, true, false, chargeCtx, 1.0)
  const cancelCtx = classifyMatchContext(80.5, R, 2, 80, 0, 2, true, {
    onBall: true,
    charging: false,
    chargePower: 0,
    sweetSpot: false,
  })
  const cancelRes = stepAimTracker(state, 80.5, 2, 80, 2, 0, 1, 3.016, true, false, cancelCtx, 1.0)
  assert.equal(cancelRes.snapped, true, 'Releasing/cancelling charge must snap immediately')
  assert.equal(cancelRes.releaseEvent, null, 'Cancelled charge while still on-ball must not emit release pulse')

  // Reduced motion always snaps immediately.
  const rmRes = stepAimTracker(state, 68, 4, 68, 4, 1, 0, 3.033, true, true, offBallCtx, 1.0)
  assert.equal(rmRes.snapped, true)
  assert.ok(Math.abs(shortestAngleDelta(rmRes.yaw, Math.PI / 2)) < 1e-6)
}

// 5. Corners & Throw-ins detection, touchline anchoring, and pitch-edge trimming.
{
  const throwCtx = classifyMatchContext(72, 1.98, -34.0, 72, 0, -34.02, true)
  assert.equal(throwCtx.onBall, true)
  assert.equal(throwCtx.isThrowIn, true)
  assert.equal(throwCtx.isCorner, false)

  const state = createAimTrackerState()
  // Aiming inward onto pitch from far touchline: full crisp sightline.
  const inward = stepAimTracker(state, 72, -34.0, 72, -34.02, 0, 1, 5.0, true, false, throwCtx, 1.0)
  assert.ok(inward.anchorZ >= -33.86 && inward.anchorZ <= -33.84)
  assert.ok(inward.arrowLength >= 2.3)

  // Aiming outward off touchline: neatly trimmed before ad boards while keeping readable minimum.
  const outwardLen = clampArrowLengthToPitch(72, -33.85, 0, -1, 0.78, 2.45, 0.88)
  assert.ok(outwardLen >= 0.88 && outwardLen < 1.1)

  // Corner detection & box sightline.
  const cornerCtx = classifyMatchContext(104.7, R, 33.67, 104.9, 0, 34.1, true)
  assert.equal(cornerCtx.onBall, true)
  assert.equal(cornerCtx.isCorner, true)
  assert.equal(cornerCtx.isThrowIn, false)
  const cornerRes = stepAimTracker(
    state,
    104.7,
    33.67,
    104.9,
    34.1,
    -0.36,
    -0.93,
    6.0,
    true,
    false,
    cornerCtx,
    1.15,
  )
  assert.ok(Math.abs(cornerRes.anchorX - 104.7) < 1e-4)
  assert.ok(Math.abs(cornerRes.anchorZ - 33.67) < 1e-4)
  assert.ok(cornerRes.arrowLength > 2.35)
}

// 6. Release feedback pulse lifecycle & reduced motion safety.
{
  const pulse = createReleasePulseState()
  triggerReleasePulse(pulse, 50, 2, Math.PI / 2, 'shot', 10.0)
  const mid = sampleReleasePulse(pulse, 10.08, false)
  assert.equal(mid.active, true)
  assert.ok(mid.radius > 0.64 && mid.opacity > 0.1)
  const end = sampleReleasePulse(pulse, 10.3, false)
  assert.equal(end.active, false)

  triggerReleasePulse(pulse, 50, 2, Math.PI / 2, 'pass', 11.0)
  const rm = sampleReleasePulse(pulse, 11.05, true)
  assert.equal(rm.active, false)
}

// 7. Live ball trail history: true Magnus curl accuracy + bounce/deflection/seek resets.
{
  const history = createTrailHistoryState()
  const body: BallBody = {
    p: new V(78, R, -12),
    v: new V(22, 6.5, 5.2),
    q: new Quaternion(),
  }
  const spin: SpinState = { side: -10.5, top: 1.4, rate: 1, knuckle: 0 }
  const truePath: { age: number; p: V }[] = []
  const outPts = Array.from({ length: 18 }, () => new V())

  const simDt = 1 / 240
  const frameStep = 8 // 30 fps mobile sampling stress test
  let age = 0
  let lastFade = 0
  for (let step = 1; step <= 72; step++) {
    stepBallPhysics(body, spin, simDt, false)
    age += simDt
    truePath.push({ age, p: body.p.clone() })
    if (step % frameStep === 0) {
      lastFade = sampleLiveTrail(history, body.p, body.v, age, 'star', spin.side, outPts, outPts.length)
    }
  }
  assert.ok(lastFade > 0.9)
  // Verify every resampled point along the curled 30fps Hermite trail hugs the continuous
  // 240Hz simulated trajectory segments closely (sub-centimeter accuracy).
  let maxErr = 0
  const seg = new V()
  const rel = new V()
  const proj = new V()
  for (const pt of outPts) {
    let best = Infinity
    for (let j = 0; j < truePath.length - 1; j++) {
      const a = truePath[j].p
      const b = truePath[j + 1].p
      seg.subVectors(b, a)
      const lenSq = seg.lengthSq()
      rel.subVectors(pt, a)
      const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, rel.dot(seg) / lenSq)) : 0
      proj.copy(a).addScaledVector(seg, t)
      const d = pt.distanceTo(proj)
      if (d < best) best = d
    }
    if (best > maxErr) maxErr = best
  }
  assert.ok(maxErr < 0.015, `Curved 30fps Hermite trail drifted ${maxErr.toFixed(4)}m from true ball path`)

  // Sharp deflection (post hit / keeper parry): must reset cleanly without smearing backward.
  const deflectedVel = new V(-14, 3, -6)
  const defFade = sampleLiveTrail(
    history,
    body.p,
    deflectedVel,
    age + 1 / 60,
    'power',
    0,
    outPts,
    outPts.length,
  )
  assert.ok(defFade > 0)
  assert.equal(history.count, 1, 'Sharp deflection must truncate pre-impact history cleanly')

  // Replay rewind / age <= 0 resets cleanly.
  assert.equal(sampleLiveTrail(history, body.p, deflectedVel, 0, 'power', 0, outPts, outPts.length), 0)
  assert.equal(history.count, 0)
}

// 8. Ribbon side vector continuity (no bowtie twist even when flying straight toward camera).
{
  const camPos = new V(52.5, 1.5, 12)
  const pts = Array.from({ length: 12 }, (_, i) => new V(52.5 + Math.sin(i * 0.25) * 0.05, 1.5, 10 - i * 0.4))
  const sides = Array.from({ length: 12 }, () => new V())
  computeRibbonSideVectors(pts, pts.length, camPos, sides)
  for (let i = 1; i < sides.length; i++) {
    assert.ok(
      sides[i].dot(sides[i - 1]) >= 0,
      `Ribbon side vector flipped at vertex ${i} (bowtie twist)`,
    )
    assert.ok(Math.abs(sides[i].length() - 1) < 1e-5)
  }
}

console.log(
  'Aim smoothing, zero-lag release, mobile view scaling, corners/throws, release pulse, Hermite ball trails and ribbon continuity passed.',
)

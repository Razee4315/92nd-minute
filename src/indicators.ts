import * as T from 'three'
import { Vector3 as V } from 'three'
import { scene, mesh, canvas, camera, mobileGpu, weather } from './stage'
import { sampleShot, sweet, type Shot } from './freekick'
import { turfSpray } from './grass'
import { hideFlightGuide } from './flightGuide'
import { clamp } from './play'
import {
  classifyMatchContext,
  computeRibbonSideVectors,
  computeViewScale,
  createAimTrackerState,
  createReleasePulseState,
  createTrailHistoryState,
  liveTrailStyleSpec,
  resetAimTrackerState,
  resetReleasePulseState,
  resetTrailHistoryState,
  sampleLiveTrail,
  sampleReleasePulse,
  stepAimTracker,
  triggerReleasePulse,
  type AimStepResult,
  type IndicatorOptions,
  type IndicatorRestart,
  type MatchContext,
  type ReleaseEvent,
  type ReleaseKind,
  type ReleasePulseSample,
} from './indicatorMath'

export type TrailStyle = 'power' | 'star' | 'cross'
export type { IndicatorOptions, IndicatorRestart }

// Free-kick 3D pitched launch arrow (used when runner is omitted, e.g. arena.ts).
// Crisp silhouette with a dark contrast rim so it remains legible over white box lines.
const tex = canvas(256, 512)
const pen = tex.ctx
pen.beginPath()
pen.moveTo(128, 8)
pen.lineTo(244, 184)
pen.lineTo(164, 154)
pen.lineTo(148, 492)
pen.lineTo(108, 492)
pen.lineTo(92, 154)
pen.lineTo(12, 184)
pen.closePath()
pen.lineJoin = 'round'
pen.lineWidth = 10
pen.strokeStyle = '#14201cb8'
pen.stroke()
pen.fillStyle = '#f4efe4'
pen.fill()
const pointer = mesh(
  new T.PlaneGeometry(1, 1),
  new T.MeshBasicMaterial({
    map: tex.tex,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  }),
)
pointer.visible = false
pointer.renderOrder = 4

// Project a tapered aiming line and a separate chevron. The dark keyline
// holds its contrast across the earth, grass and snow. A charged strike
// fills from the ball out towards the point.
const groundArrowMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  uniforms: {
    uColor: { value: new T.Color(0xf4efe4) },
    uChargeColor: { value: new T.Color(0xf2b82e) },
    uOutlineColor: { value: new T.Color(0x14201c) },
    uSize: { value: new T.Vector2(0.7, 2.0) },
    uOpacity: { value: 0.92 },
    uPower: { value: 0.0 },
    uSweet: { value: 0.0 },
    uSweetColor: { value: new T.Color(0x4fe08a) },
    uSpin: { value: 0.0 },
    uStrokeBoost: { value: 1.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    uniform vec3 uChargeColor;
    uniform vec3 uOutlineColor;
    uniform vec2 uSize;
    uniform float uOpacity;
    uniform float uPower;
    uniform float uSweet;
    uniform vec3 uSweetColor;
    uniform float uSpin;
    uniform float uStrokeBoost;
    varying vec2 vUv;

    void main() {
      float L = uSize.y;
      float boost = uStrokeBoost;
      float yn = vUv.y;
      float y = yn * L;
      float ax = abs((vUv.x - 0.5) * uSize.x - uSpin * 0.24 * yn * yn);
      float aa = max(fwidth(ax), fwidth(y)) * 0.75 + 0.004;

      float yTip = L - 0.11 * boost;
      float headH = min(L * .42, .414 * boost);
      float headW = .255 * boost;
      float yBase = yTip - headH;
      float head = max((ax * headH + (y - yTip) * headW) / length(vec2(headW, headH)), yBase - y);
      head = max(head, yBase + .185 * boost - ax * .79 - y);
      float stem = max(ax - (.034 + .045 * yn) * boost, y - yBase + .012);
      float d = min(head, stem);
      float body = 1.0 - smoothstep(-aa, aa, d);
      float rim = 1.0 - smoothstep(.036 * boost - aa, .036 * boost + aa, d);

      vec3 col = uColor;
      if (uPower > 0.001) {
        float filled = 1.0 - smoothstep(uPower - 0.02, uPower + 0.02, yn);
        col = mix(mix(uColor, uOutlineColor, 0.62), mix(uChargeColor, uSweetColor, uSweet), filled);
      }
      float taper = mix(.36, 1., smoothstep(.02, .76, yn));
      float alpha = max(body, rim * .88) * smoothstep(.0, .14, yn) * uOpacity * (uPower > .001 ? 1. : taper);
      if (alpha < 0.004) discard;
      gl_FragColor = vec4(mix(uOutlineColor, col, body), alpha);
      #include <colorspace_fragment>
    }
  `,
})
// Yellow reads on grass, soil and in rain. On white it has to be dark.
const arrowOnPitch = new T.Color(0xffd23c)
const arrowOnSnow = new T.Color(0x0a48c2)
const ringOnSnow = new T.Color(0x0f7fd4)
const groundArrow = mesh(new T.PlaneGeometry(1, 1), groundArrowMat)
groundArrow.visible = false
groundArrow.renderOrder = 4

// The controlled player's marker: a thin ring whose arc is his stamina, with a small pointer on the
// outside for his heading. It carries everything the old off-ball arrow did, so that one is gone.
const circleMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  uniforms: {
    uColor: { value: new T.Color(0x56c2e0) },
    uOpacity: { value: 0.95 },
    uEnergy: { value: 1.0 },
    uPointer: { value: 1.0 },
    uCheck: { value: 0.0 },
    uStrokeBoost: { value: 1.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uEnergy;
    uniform float uPointer;
    uniform float uCheck;
    uniform float uStrokeBoost;
    varying vec2 vUv;

    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float aa = max(fwidth(r), 0.012);
      float half_ = .042 * uStrokeBoost;
      float d = abs(r - 0.62) - half_;
      // Stamina drains evenly from the back of the ring toward the heading.
      float turn = abs(atan(p.x, p.y)) / 3.14159265;
      float ta = aa / 3.14159265 / max(r, 0.2);
      float lit = uEnergy > 0.985 ? 1.0 : 1.0 - smoothstep(uEnergy - ta, uEnergy + ta, turn);
      // Pointer: a small solid triangle clear of the ring.
      float w = (.13 + .052 * uCheck) * uStrokeBoost;
      float tri = max((abs(p.x) * 0.17 + (p.y - 0.95) * w) / length(vec2(0.17, w)), 0.78 - p.y);
      tri = mix(1.0, tri, uPointer);
      float body = max((1.0 - smoothstep(-aa, aa, d)) * mix(0.0, 1.0, lit), 1.0 - smoothstep(-aa, aa, tri));
      float rim = max(1.0 - smoothstep(0.035 - aa, 0.035 + aa, d), 1.0 - smoothstep(0.035 - aa, 0.035 + aa, tri));
      float alpha = max(body, rim * 0.8) * uOpacity;
      if (alpha < 0.004) discard;
      vec3 accent = mix(uColor, vec3(.98,.95,.81),uCheck * (1. - smoothstep(-aa,aa,tri)));
      gl_FragColor = vec4(mix(vec3(0.007, 0.014, 0.012), accent, body), alpha);
      #include <colorspace_fragment>
    }
  `,
})
const circle = mesh(new T.PlaneGeometry(2, 2), circleMat)
circle.name = 'Controlled player direction'
circle.visible = false
circle.renderOrder = 2

// Restrained single-draw-call turf release feedback ring (hidden when idle).
const releaseMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  side: T.DoubleSide,
  uniforms: {
    uColor: { value: new T.Color(0xf4efe4) },
    uOpacity: { value: 0.0 },
    uProgress: { value: 0.0 },
    uStrokeBoost: { value: 1.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uProgress;
    uniform float uStrokeBoost;
    varying vec2 vUv;

    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float boost = clamp(uStrokeBoost, 0.9, 1.32);
      float halfW = mix(0.052, 0.022, uProgress) * boost;
      float aa = 0.022 * boost;
      float ring = 1.0 - smoothstep(halfW - aa, halfW + aa, abs(r - 0.86));
      float fwd = p.y / max(r, 1e-4);
      float dirWeight = 0.44 + 0.56 * smoothstep(-0.2, 0.88, fwd);
      float alpha = ring * dirWeight * uOpacity;
      if (alpha < 0.003) discard;
      gl_FragColor = vec4(uColor * alpha, alpha);
      #include <colorspace_fragment>
    }
  `,
})
const releaseMesh = mesh(new T.PlaneGeometry(1, 1), releaseMat)
releaseMesh.visible = false
releaseMesh.renderOrder = 3

// Single-draw-call aerodynamic slipstream / curl arc ribbon.
const MAX_TRAIL_PTS = mobileGpu ? 16 : 24
const trailPoints = Array.from({ length: MAX_TRAIL_PTS }, () => new V())
const trailSides = Array.from({ length: MAX_TRAIL_PTS }, () => new V())
const trailPositions = new Float32Array(MAX_TRAIL_PTS * 2 * 3)
const trailUvs = new Float32Array(MAX_TRAIL_PTS * 2 * 2)
const trailIndices = new Uint16Array((MAX_TRAIL_PTS - 1) * 6)
for (let i = 0; i < MAX_TRAIL_PTS - 1; i++) {
  const v0 = i * 2
  const idx = i * 6
  trailIndices[idx] = v0
  trailIndices[idx + 1] = v0 + 1
  trailIndices[idx + 2] = v0 + 2
  trailIndices[idx + 3] = v0 + 1
  trailIndices[idx + 4] = v0 + 3
  trailIndices[idx + 5] = v0 + 2
}
const trailGeo = new T.BufferGeometry()
const trailPosAttr = new T.BufferAttribute(trailPositions, 3)
trailPosAttr.setUsage(T.DynamicDrawUsage)
const trailUvAttr = new T.BufferAttribute(trailUvs, 2)
trailUvAttr.setUsage(T.DynamicDrawUsage)
trailGeo.setAttribute('position', trailPosAttr)
trailGeo.setAttribute('uv', trailUvAttr)
trailGeo.setIndex(new T.BufferAttribute(trailIndices, 1))
trailGeo.setDrawRange(0, 0)

const trailMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  side: T.DoubleSide,
  uniforms: {
    uHeadColor: { value: new T.Color(0xf4efe4) },
    uTailColor: { value: new T.Color(0xa3947e) },
    uOpacity: { value: 0.46 },
    uPhase: { value: 0 },
    uSpin: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uHeadColor;
    uniform vec3 uTailColor;
    uniform float uOpacity;
    uniform float uPhase;
    uniform float uSpin;
    varying vec2 vUv;
    void main() {
      float signedAcross = (vUv.y - 0.5) * 2.0;
      float across = abs(signedAcross);
      float sheath = exp(-across * across * 3.6);
      float core = exp(-across * across * 16.5);
      float contrail = 0.24 * exp(-pow((across - 0.66) * 5.2, 2.0));
      // Subtle aerodynamic outer-edge highlight when whipped with curl.
      float spinSide = smoothstep(0.0, 0.75, signedAcross * sign(uSpin + 1e-5)) * min(abs(uSpin), 1.0);
      float profile = sheath * 0.60 + core * 0.56 + contrail * (1.0 + 0.35 * spinSide);

      float headFade = smoothstep(0.0, 0.075, vUv.x);
      float tailFade = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.55);
      float streak = 0.90 + 0.10 * sin(vUv.x * 18.0 - uPhase * 24.0 + across * 2.2);

      vec3 col = mix(uHeadColor, uTailColor, smoothstep(0.06, 0.88, vUv.x));
      col += vec3(0.30, 0.34, 0.40) * core * (1.0 - vUv.x) * 0.55;
      float alpha = profile * headFade * tailFade * streak * uOpacity;
      if (alpha < 0.002) discard;
      gl_FragColor = vec4(col * alpha, alpha);
      #include <colorspace_fragment>
    }
  `,
})
const trailMesh = new T.Mesh(trailGeo, trailMat)
trailMesh.visible = false
trailMesh.frustumCulled = false
trailMesh.renderOrder = 5
scene.add(trailMesh)

const reduce =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }
const cap = T.MathUtils.clamp

const scratchNormal = new V()
const limewash = new T.Color(0xf4efe4)
const saffron = new T.Color(0xf2b82e)
const heart = new T.Color(0xe23b2e)
const turquoise = new T.Color(0x56c2e0)
const stone = new T.Color(0xa3947e)

const aimState = createAimTrackerState()
const pulseState = createReleasePulseState()
const trailHistory = createTrailHistoryState()
const matchCtx: MatchContext = {
  isMatch11v11: false,
  onBall: false,
  isThrowIn: false,
  isCorner: false,
  isSetPiece: false,
  charging: false,
  chargePower: 0,
  sweetSpot: false,
  spin: 0,
  offside: false,
}
const aimStep: AimStepResult = {
  yaw: Math.PI * 0.5,
  snapped: true,
  dt: 0,
  anchorX: 0,
  anchorZ: 0,
  arrowStart: 0.9,
  arrowLength: 2.0,
  releaseEvent: null,
}
const pulseSample: ReleasePulseSample = {
  active: false,
  progress: 0,
  radius: 0.65,
  opacity: 0,
  x: 0,
  z: 0,
  yaw: 0,
  kind: 'pass',
}

let pendingRelease: (ReleaseEvent & { clock: number; strokeBoost: number }) | null = null
let lastIndicatorClock = -Infinity

/** Resets internal aim smoothing, release pulse, and ball trail history immediately. */
export function resetIndicators() {
  hideFlightGuide()
  resetAimTrackerState(aimState)
  resetReleasePulseState(pulseState)
  resetTrailHistoryState(trailHistory)
  pendingRelease = null
  lastIndicatorClock = -Infinity
  pointer.visible = false
  groundArrow.visible = false
  circle.visible = false
  releaseMesh.visible = false
  trailMesh.visible = false
}

function updateReleasePulseVisual(clock: number, strokeBoost: number) {
  const sample = sampleReleasePulse(pulseState, clock, reduce.matches, pulseSample)
  if (!sample.active) {
    releaseMesh.visible = false
    return
  }
  const color = sample.kind === 'star' || sample.kind === 'shot' ? saffron : limewash
  releaseMat.uniforms.uColor.value.copy(color)
  releaseMat.uniforms.uOpacity.value = sample.opacity
  releaseMat.uniforms.uProgress.value = sample.progress
  releaseMat.uniforms.uStrokeBoost.value = strokeBoost
  const size = sample.radius * 2.2
  releaseMesh.scale.set(size, size, 1)
  releaseMesh.position.set(sample.x, 0.042, sample.z)
  releaseMesh.rotation.set(Math.PI / 2, sample.yaw, 0, 'YXZ')
  releaseMesh.visible = true
}

function buildSlipstreamRibbon(
  count: number,
  maxHalfWidth: number,
  headColor: T.Color,
  tailColor: T.Color,
  opacity: number,
  phase: number,
  spin = 0,
) {
  if (count < 2 || opacity <= 0.004) {
    trailMesh.visible = false
    return
  }
  computeRibbonSideVectors(trailPoints, count, camera.position, trailSides)

  const invCountM1 = 1 / (count - 1)
  for (let i = 0; i < count; i++) {
    const p = trailPoints[i]
    const side = trailSides[i]

    const u = i * invCountM1
    const swell = 0.66 + 0.34 * Math.min(1, u / 0.13)
    const taper = swell * Math.pow(1 - u, 0.7) + 0.035 * (1 - u)
    const hw = maxHalfWidth * taper

    const vBase = i * 6
    trailPositions[vBase] = p.x + side.x * hw
    trailPositions[vBase + 1] = p.y + side.y * hw
    trailPositions[vBase + 2] = p.z + side.z * hw
    trailPositions[vBase + 3] = p.x - side.x * hw
    trailPositions[vBase + 4] = p.y - side.y * hw
    trailPositions[vBase + 5] = p.z - side.z * hw

    const uvBase = i * 4
    trailUvs[uvBase] = u
    trailUvs[uvBase + 1] = 0
    trailUvs[uvBase + 2] = u
    trailUvs[uvBase + 3] = 1
  }
  trailGeo.setDrawRange(0, (count - 1) * 6)
  trailPosAttr.needsUpdate = true
  trailUvAttr.needsUpdate = true
  trailMat.uniforms.uHeadColor.value.copy(headColor)
  trailMat.uniforms.uTailColor.value.copy(tailColor)
  trailMat.uniforms.uOpacity.value = opacity
  trailMat.uniforms.uPhase.value = phase
  trailMat.uniforms.uSpin.value = cap(spin / 10, -1, 1)
  trailMesh.visible = true
}

// Sleek aerodynamic slipstream / curl arc behind powerful strikes & whipped crosses.
export function liveTrail(
  ball: V,
  velocity: V,
  age: number,
  style?: TrailStyle,
  spin = 0,
) {
  const speed = velocity.length()

  // Same-frame handoff from indicators(): confirm release feedback using real launch kinematics
  // and ball proximity so passes, throws, corners, and shots trigger crisp turf confirmation
  // without false cues on tackles or restart teleports.
  if (pendingRelease !== null) {
    const rel = pendingRelease
    pendingRelease = null
    const nearReleaseSpot = Math.hypot(ball.x - rel.x, ball.z - rel.z) < 5.0
    if (!reduce.matches && nearReleaseSpot && (age > 0 || speed > 8.0)) {
      const resolvedForPulse: TrailStyle = style ?? (speed >= 23.5 ? 'star' : 'power')
      const kind: ReleaseKind =
        age > 0 && resolvedForPulse === 'star'
          ? 'star'
          : age > 0 && resolvedForPulse === 'power'
            ? 'shot'
            : (age > 0 && resolvedForPulse === 'cross') || rel.wasSetPiece || velocity.y > 2.2
              ? 'cross'
              : 'pass'
      const launchYaw =
        Math.hypot(velocity.x, velocity.z) > 1e-3 ? Math.atan2(velocity.x, velocity.z) : rel.yaw
      triggerReleasePulse(pulseState, rel.x, rel.z, launchYaw, kind, rel.clock)
      updateReleasePulseVisual(rel.clock, rel.strokeBoost)
    }
  }

  if (reduce.matches || age <= 0 || speed < 4) {
    resetTrailHistoryState(trailHistory)
    trailMesh.visible = false
    return
  }

  const resolvedStyle: TrailStyle = style ?? (speed >= 23.5 ? 'star' : 'power')
  const count = MAX_TRAIL_PTS
  const fade = sampleLiveTrail(trailHistory, ball, velocity, age, resolvedStyle, spin, trailPoints, count)
  if (fade <= 0.004) {
    trailMesh.visible = false
    return
  }

  const isStar = resolvedStyle === 'star'
  const isCross = resolvedStyle === 'cross'
  const spec = liveTrailStyleSpec(resolvedStyle)
  const camDist = camera.position.distanceTo(ball)
  const viewScale = computeViewScale(camDist, camera.fov, camera.aspect, mobileGpu)
  const widthScale = cap(0.95 + (viewScale - 0.92) * 0.78, 0.95, 1.26)

  const tail = isStar ? saffron : isCross ? turquoise : stone
  buildSlipstreamRibbon(
    count,
    spec.halfWidth * widthScale,
    limewash,
    tail,
    spec.opacity * fade,
    age,
    spin,
  )
}

export function indicators(
  origin: V,
  velocity: V,
  time: number,
  shot: Shot | null,
  clock: number,
  runner?: V,
  hide = false,
  energy?: number,
  options?: IndicatorOptions,
) {
  hideFlightGuide()
  turfSpray(reduce.matches ? -1 : time, shot)

  // Reset transient feedback if clock jumps backward or we hide the overlay (replay/walkout/pause).
  if (clock < lastIndicatorClock - 0.01 || clock - lastIndicatorClock > 0.35) {
    resetReleasePulseState(pulseState)
    pendingRelease = null
  }
  lastIndicatorClock = clock

  const showAim = !shot && !hide
  if (!showAim) {
    pointer.visible = false
    groundArrow.visible = false
    circle.visible = false
    pendingRelease = null
    stepAimTracker(
      aimState,
      origin.x,
      origin.z,
      runner ? runner.x : origin.x,
      runner ? runner.z : origin.z,
      velocity.x,
      velocity.z,
      clock,
      false,
      reduce.matches,
      matchCtx,
      1,
      true,
      aimStep,
    )
    if (hide) {
      resetReleasePulseState(pulseState)
      releaseMesh.visible = false
    } else {
      updateReleasePulseVisual(clock, 1)
    }
  } else if (!runner) {
    // Free-kick 3D launch vector (arena.ts): keep exact 1:1 alignment with dotted trajectory guide.
    groundArrow.visible = false
    circle.visible = false
    releaseMesh.visible = false
    pendingRelease = null
    pointer.visible = true

    scratchNormal.copy(velocity)
    if (scratchNormal.lengthSq() > 1e-8) scratchNormal.normalize()
    else scratchNormal.set(1, 0, 0)
    const pitch = Math.atan2(velocity.y, Math.hypot(velocity.x, velocity.z))
    const yaw = Math.atan2(velocity.x, velocity.z)
    pointer.rotation.set(Math.PI / 2 - pitch, yaw, 0, 'YXZ')
    pointer.scale.set(0.47, 1.67, 1)
    pointer.position
      .copy(origin)
      .addScaledVector(scratchNormal, 1.16 + (reduce.matches ? 0 : 0.042 * Math.sin(clock * 5)))
  } else {
    // 11v11 match or breakaway ground aiming arrow + runner stamina/heading ring.
    pointer.visible = false
    const camDist = camera.position.distanceTo(runner)
    const viewScale = computeViewScale(camDist, camera.fov, camera.aspect, mobileGpu)
    const strokeBoost = cap(viewScale, 0.94, 1.3)

    const ctx = classifyMatchContext(
      origin.x,
      origin.y,
      origin.z,
      runner.x,
      runner.y,
      runner.z,
      energy !== undefined,
      options,
      matchCtx,
    )

    const step = stepAimTracker(
      aimState,
      origin.x,
      origin.z,
      runner.x,
      runner.z,
      velocity.x,
      velocity.z,
      clock,
      true,
      reduce.matches,
      ctx,
      viewScale,
      Boolean(options?.snap),
      aimStep,
    )

    // Arm same-frame handoff to liveTrail() in 11v11 so pass/cross/throw/shot release feedback
    // fires cleanly at boot/hand release without false cues on tackles or cancelled shot charges.
    pendingRelease = null
    if (step.releaseEvent && !reduce.matches && ctx.isMatch11v11) {
      pendingRelease = {
        x: step.releaseEvent.x,
        z: step.releaseEvent.z,
        yaw: step.releaseEvent.yaw,
        wasSetPiece: step.releaseEvent.wasSetPiece,
        wasCharging: step.releaseEvent.wasCharging,
        clock,
        strokeBoost,
      }
    }
    updateReleasePulseVisual(clock, strokeBoost)

    // Position and style ground aiming arrow.
    const smoothDirX = Math.sin(step.yaw)
    const smoothDirZ = Math.cos(step.yaw)
    const compactOffBall = ctx.isMatch11v11 && !ctx.onBall
    const baseWidth = 0.86
    const spinPad = ctx.charging ? Math.abs(ctx.spin) * 0.56 : 0
    const quadWidth = baseWidth * cap(viewScale, 0.94, 1.28) + spinPad
    const subtleBreath =
      !reduce.matches && (ctx.isCorner || ctx.isThrowIn) ? 0.025 * Math.sin(clock * 4.2) : 0
    const centerDist = step.arrowStart + step.arrowLength * 0.5 + subtleBreath

    // Off the ball the pointer on the ring already shows the heading.
    groundArrow.visible = !options?.suppressGroundArrow && !compactOffBall
    groundArrow.rotation.set(Math.PI / 2, step.yaw, 0, 'YXZ')
    groundArrow.scale.set(quadWidth, step.arrowLength, 1)
    groundArrow.position.set(
      step.anchorX + smoothDirX * centerDist,
      ctx.isThrowIn || ctx.isCorner ? 0.068 : 0.06,
      step.anchorZ + smoothDirZ * centerDist,
    )

    const dirSign = smoothDirX < -1e-4 ? -1 : 1
    groundArrowMat.uniforms.uColor.value.copy(ctx.offside && !ctx.charging ? heart : weather.value === 'snow' ? arrowOnSnow : arrowOnPitch)
    groundArrowMat.uniforms.uSize.value.set(quadWidth, step.arrowLength)
    groundArrowMat.uniforms.uOpacity.value = ctx.isCorner || ctx.isThrowIn || ctx.charging ? 1 : 0.94
    groundArrowMat.uniforms.uPower.value = ctx.charging ? ctx.chargePower : 0.0
    groundArrowMat.uniforms.uSweet.value = ctx.charging && ctx.sweetSpot ? 1.0 : 0.0
    groundArrowMat.uniforms.uSpin.value = ctx.charging ? -dirSign * ctx.spin : 0.0
    groundArrowMat.uniforms.uStrokeBoost.value = strokeBoost

    // Position and style runner stamina + heading ring.
    circle.visible = true
    circle.position.set(runner.x, 0.032, runner.z)
    circle.rotation.set(Math.PI / 2, step.yaw, 0, 'YXZ')
    const ringScale = 1 + (viewScale - 1) * 0.16
    circle.scale.set(ringScale, ringScale, 1)

    const stamina = energy === undefined ? 1 : clamp(energy)
    const ringColor = circleMat.uniforms.uColor.value as T.Color
    if (stamina < 0.35) ringColor.lerpColors(heart, saffron, stamina / 0.35)
    else ringColor.lerpColors(saffron, weather.value === 'snow' ? ringOnSnow : turquoise, clamp((stamina - 0.35) / 0.2))
    circleMat.uniforms.uEnergy.value = stamina
    circleMat.uniforms.uPointer.value = compactOffBall ? 1 : 0
    circleMat.uniforms.uCheck.value = options?.checking ? 1 : 0
    circleMat.uniforms.uStrokeBoost.value = strokeBoost
  }

  const show = !!shot && time > 0 && time < shot.event + 0.2 && !reduce.matches
  if (!show || !shot) {
    trailMesh.visible = false
    return
  }

  const bright = sweet(shot.power)
  const headTime = Math.min(time, shot.event)
  const span = Math.min(headTime, bright ? 0.17 : 0.098)
  if (span < 0.008) {
    trailMesh.visible = false
    return
  }

  const count = bright ? MAX_TRAIL_PTS : Math.min(14, MAX_TRAIL_PTS)
  const invCountM1 = 1 / (count - 1)
  for (let i = 0; i < count; i++) {
    const tSample = Math.max(0, headTime - i * invCountM1 * span)
    trailPoints[i].copy(sampleShot(shot, tSample).p)
  }
  const shotCamDist = camera.position.distanceTo(trailPoints[0])
  const shotViewScale = computeViewScale(shotCamDist, camera.fov, camera.aspect, mobileGpu)
  const shotWidthScale = cap(0.95 + (shotViewScale - 0.92) * 0.65, 0.95, 1.2)

  buildSlipstreamRibbon(
    count,
    (bright ? 0.21 : 0.138) * shotWidthScale,
    limewash,
    bright ? saffron : stone,
    bright ? 0.8 : 0.44,
    time,
    0,
  )
}

import * as T from 'three'
import { Vector3 as V } from 'three'
import { scene, mesh, canvas, camera, mobileGpu } from './stage'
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
const fill = pen.createLinearGradient(0, 28, 0, 498)
fill.addColorStop(0, '#fff9c4')
fill.addColorStop(0.36, '#ffd230')
fill.addColorStop(0.78, '#ffae14a8')
fill.addColorStop(1, '#ff9d0000')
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
pen.strokeStyle = '#181108b8'
pen.stroke()
pen.fillStyle = fill
pen.fill()
pen.lineWidth = 3
pen.strokeStyle = '#fff9d6cc'
pen.stroke()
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

// Single-draw-call procedural ground aiming arrow for 11v11 and breakaway modes.
// Uses exact Euclidean world-meter SDF edges for uniform isotropic contrast outlines,
// razor-sharp mobile & broadcast readability, dark grounding contrast over white lines /
// corners / touchlines, compact off-ball steering, set-piece precision ticks, and
// optional shot-charge power/sweet-spot/curl feedback.
const groundArrowMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  uniforms: {
    uTipColor: { value: new T.Color(0xfff7c8) },
    uTailColor: { value: new T.Color(0xffc928) },
    uOutlineColor: { value: new T.Color(0x0b120e) },
    uSize: { value: new T.Vector2(0.7, 2.0) },
    uOpacity: { value: 0.92 },
    uMode: { value: 1.0 },
    uGuide: { value: 0.0 },
    uPower: { value: 0.0 },
    uSweet: { value: 0.0 },
    uSpin: { value: 0.0 },
    uStrokeBoost: { value: 1.0 },
    uClock: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uTipColor;
    uniform vec3 uTailColor;
    uniform vec3 uOutlineColor;
    uniform vec2 uSize;
    uniform float uOpacity;
    uniform float uMode;
    uniform float uGuide;
    uniform float uPower;
    uniform float uSweet;
    uniform float uSpin;
    uniform float uStrokeBoost;
    uniform float uClock;
    varying vec2 vUv;

    void main() {
      float W = max(uSize.x, 0.2);
      float L = max(uSize.y, 0.4);
      float boost = clamp(uStrokeBoost, 0.9, 1.32);

      // World-space coordinates on the ground arrow quad (meters).
      float y = vUv.y * L;
      float yn = vUv.y;
      float bend = uSpin * 0.24 * yn * yn;
      float ax = abs((vUv.x - 0.5) * W - bend);

      float aa = 0.015 * boost;
      float yTip = L - 0.055 * boost;
      float dShape;
      float tailFade;
      float sheen = 1.0;

      if (uMode > 0.5) {
        // On-ball precision tactical arrow: swept chevron head + tapered stem (world meters).
        float headH = min(L * 0.62, 0.54 * boost);
        float headW = min(W * 0.43, 0.275 * boost);
        float yBase = yTip - headH;
        float notchH = headH * 0.26;
        float yNotch = yBase + notchH;

        float outerLen = length(vec2(headW, headH));
        float dOuter = (ax * headH + (y - yTip) * headW) / outerLen;
        float rearLen = length(vec2(headW, notchH));
        float dRear = (-ax * notchH - (y - yNotch) * headW) / rearLen;
        float dHead = max(dOuter, dRear);

        float stemT = clamp(y / max(yNotch, 0.12), 0.0, 1.0);
        float stemW = mix(0.048, 0.082, stemT) * boost;
        float stemTop = yNotch + 0.045 * boost;
        float dStem = max(ax - stemW, max(0.04 - y, y - stemTop));
        dShape = min(dHead, dStem);

        float stemFade = smoothstep(0.03, min(0.36, L * 0.34), y);
        tailFade = mix(stemFade, 1.0, smoothstep(yBase - 0.04, yNotch, y));

        // Subtle segmented precision ticks along stem for corners, throw-ins & shot aim.
        if (uGuide > 0.01 && y > 0.16 && y < yBase) {
          float tick = 0.85 + 0.15 * smoothstep(0.05, 0.55, sin(y * 14.5));
          sheen *= mix(1.0, tick, uGuide);
        }
      } else {
        // Compact off-ball directional chevron (world meters).
        float headH = min(L * 0.66, 0.42 * boost);
        float headW = min(W * 0.43, 0.24 * boost);
        float thick = 0.135 * boost;
        float yBase = yTip - headH;
        float edgeLen = length(vec2(headW, headH));
        float dOuter = (ax * headH + (y - yTip) * headW) / edgeLen;
        float dInner = -(ax * headH + (y - (yTip - thick)) * headW) / edgeLen;
        float dCut = max(ax - headW, (yBase - thick * 0.25) - y);
        dShape = max(max(dOuter, dInner), dCut);
        tailFade = smoothstep(max(0.02, yBase - thick * 0.4), yBase + 0.06, y);
      }

      float borderW = (uMode > 0.5 ? 0.036 : 0.032) * boost;
      float fillMask = 1.0 - smoothstep(-aa, aa, dShape);
      float outlineMask = 1.0 - smoothstep(borderW - aa * 1.25, borderW + aa * 1.25, dShape);

      vec3 bodyCol = mix(uTailColor, uTipColor, smoothstep(0.14, 0.86, yn));
      // Subtle central ridge highlight for crisp depth on floodlit grass.
      float coreLine = exp(-pow(ax / (0.042 * boost), 2.0)) * smoothstep(0.18, 0.84, yn);
      bodyCol += vec3(0.15, 0.14, 0.11) * coreLine * uMode;

      // Optional shot-charge fill progress & sweet-spot glow along the shaft.
      if (uPower > 0.001 && uMode > 0.5) {
        float chargeFill = smoothstep(uPower + 0.07, uPower - 0.04, yn);
        vec3 chargeCol = mix(vec3(1.0, 0.72, 0.18), vec3(1.0, 0.98, 0.82), uSweet);
        bodyCol = mix(bodyCol * 0.72, chargeCol, chargeFill);
        if (uSweet > 0.01) {
          float pulse = 0.94 + 0.06 * sin(uClock * 12.0);
          bodyCol *= mix(1.0, 1.12 * pulse, uSweet);
        }
      }
      bodyCol *= sheen;

      float rimAlpha = clamp(outlineMask - fillMask, 0.0, 1.0) * (uMode > 0.5 ? 0.64 : 0.54);
      float bodyAlpha = fillMask;
      float combined = bodyAlpha + rimAlpha;
      float totalAlpha = clamp(combined, 0.0, 1.0) * tailFade * uOpacity;
      if (totalAlpha < 0.003) discard;

      vec3 col = mix(uOutlineColor, bodyCol, bodyAlpha / max(combined, 1e-4));
      gl_FragColor = vec4(col, totalAlpha);
    }
  `,
})
const groundArrow = mesh(new T.PlaneGeometry(1, 1), groundArrowMat)
groundArrow.visible = false
groundArrow.renderOrder = 4

// Single-draw-call procedural runner ring with grounding contrast halo & directional arc accent.
const circleMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  uniforms: {
    uColor: { value: new T.Color(0xffd63d) },
    uAccentColor: { value: new T.Color(0xfff6cf) },
    uOpacity: { value: 0.9 },
    uOnBall: { value: 1.0 },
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
    uniform vec3 uAccentColor;
    uniform float uOpacity;
    uniform float uOnBall;
    uniform float uStrokeBoost;
    varying vec2 vUv;

    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float boost = clamp(uStrokeBoost, 0.9, 1.32);
      float fwd = p.y / max(r, 1e-4);
      float headingArc = smoothstep(0.76, 0.95, fwd);

      float halfW = (0.036 + 0.011 * headingArc * uOnBall) * boost;
      float d = abs(r - 0.72);
      float aa = 0.018 * boost;

      float ringFill = 1.0 - smoothstep(halfW - aa, halfW + aa, d);
      float haloW = halfW + 0.044 * boost;
      float halo = (1.0 - smoothstep(haloW - aa * 2.0, haloW + aa * 2.0, d)) * 0.44;

      float rimAlpha = clamp(halo - ringFill, 0.0, 1.0);
      float combined = ringFill + rimAlpha;
      float totalAlpha = clamp(combined, 0.0, 1.0) * uOpacity;
      if (totalAlpha < 0.003) discard;

      vec3 ringCol = mix(uColor, uAccentColor, headingArc * (0.28 + 0.42 * uOnBall));
      vec3 col = mix(vec3(0.04, 0.07, 0.06), ringCol, ringFill / max(combined, 1e-4));
      gl_FragColor = vec4(col, totalAlpha);
    }
  `,
})
const circle = mesh(new T.PlaneGeometry(1.88, 1.88), circleMat)
circle.visible = false
circle.renderOrder = 2

// Restrained single-draw-call turf release feedback ring (hidden when idle).
const releaseMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  side: T.DoubleSide,
  uniforms: {
    uColor: { value: new T.Color(0xdff2ff) },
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
    uHeadColor: { value: new T.Color(0xf4f9ff) },
    uTailColor: { value: new T.Color(0x82b4e8) },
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
const ringMint = new T.Color(0x5eeeb1)
const ringGold = new T.Color(0xffd63d)
const ringCoral = new T.Color(0xff5f4d)
const ringAccentOnBall = new T.Color(0xfff8dc)
const ringAccentOffBall = new T.Color(0xdcf0ff)

const arrowGoldTip = new T.Color(0xfff8cf)
const arrowGoldTail = new T.Color(0xffc928)
const arrowSetTip = new T.Color(0xffffff)
const arrowSetTail = new T.Color(0xffd447)
const arrowOffBallTip = new T.Color(0xeef6ff)
const arrowOffBallTail = new T.Color(0x9bc4e8)
const arrowOffsideTip = new T.Color(0xffe4b5)
const arrowOffsideTail = new T.Color(0xff9f38)
const arrowChargeTip = new T.Color(0xfff6cf)
const arrowChargeTail = new T.Color(0xffa629)

const pulsePassColor = new T.Color(0xdcf1ff)
const pulseCrossColor = new T.Color(0xb8ecff)
const pulseShotColor = new T.Color(0xffcf54)
const pulseStarColor = new T.Color(0xfff4c2)

const starHeadColor = new T.Color(0xfff7dc)
const starTailColor = new T.Color(0xff6a1e)
const powerHeadColor = new T.Color(0xf4f9ff)
const powerTailColor = new T.Color(0x82b4e8)
const crossHeadColor = new T.Color(0xf0f9ff)
const crossTailColor = new T.Color(0x6ec4f2)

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
  const color =
    sample.kind === 'star'
      ? pulseStarColor
      : sample.kind === 'shot'
        ? pulseShotColor
        : sample.kind === 'cross'
          ? pulseCrossColor
          : pulsePassColor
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

  const head = isStar ? starHeadColor : isCross ? crossHeadColor : powerHeadColor
  const tail = isStar ? starTailColor : isCross ? crossTailColor : powerTailColor
  buildSlipstreamRibbon(
    count,
    spec.halfWidth * widthScale,
    head,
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
    const baseWidth = compactOffBall ? 0.66 : 0.76
    const spinPad = ctx.charging ? Math.abs(ctx.spin) * 0.56 : 0
    const quadWidth = baseWidth * cap(viewScale, 0.94, 1.28) + spinPad
    const subtleBreath =
      !reduce.matches && (ctx.isCorner || ctx.isThrowIn) ? 0.025 * Math.sin(clock * 4.2) : 0
    const centerDist = step.arrowStart + step.arrowLength * 0.5 + subtleBreath

    groundArrow.visible = !options?.suppressGroundArrow
    groundArrow.rotation.set(Math.PI / 2, step.yaw, 0, 'YXZ')
    groundArrow.scale.set(quadWidth, step.arrowLength, 1)
    groundArrow.position.set(
      step.anchorX + smoothDirX * centerDist,
      ctx.isThrowIn || ctx.isCorner ? 0.068 : 0.06,
      step.anchorZ + smoothDirZ * centerDist,
    )

    const tipCol = compactOffBall
      ? arrowOffBallTip
      : ctx.charging
        ? arrowChargeTip
        : ctx.offside
          ? arrowOffsideTip
          : ctx.isCorner || ctx.isThrowIn
            ? arrowSetTip
            : arrowGoldTip
    const tailCol = compactOffBall
      ? arrowOffBallTail
      : ctx.charging
        ? arrowChargeTail
        : ctx.offside
          ? arrowOffsideTail
          : ctx.isCorner || ctx.isThrowIn
            ? arrowSetTail
            : arrowGoldTail

    const dirSign = smoothDirX < -1e-4 ? -1 : 1
    groundArrowMat.uniforms.uTipColor.value.copy(tipCol)
    groundArrowMat.uniforms.uTailColor.value.copy(tailCol)
    groundArrowMat.uniforms.uSize.value.set(quadWidth, step.arrowLength)
    groundArrowMat.uniforms.uOpacity.value = compactOffBall
      ? 0.66
      : ctx.isCorner || ctx.isThrowIn || ctx.charging
        ? 0.96
        : 0.9
    groundArrowMat.uniforms.uMode.value = compactOffBall ? 0.0 : 1.0
    groundArrowMat.uniforms.uGuide.value = ctx.isCorner || ctx.isThrowIn || ctx.charging ? 1.0 : 0.0
    groundArrowMat.uniforms.uPower.value = ctx.charging ? ctx.chargePower : 0.0
    groundArrowMat.uniforms.uSweet.value = ctx.charging && ctx.sweetSpot ? 1.0 : 0.0
    groundArrowMat.uniforms.uSpin.value = ctx.charging ? -dirSign * ctx.spin : 0.0
    groundArrowMat.uniforms.uStrokeBoost.value = strokeBoost
    groundArrowMat.uniforms.uClock.value = clock

    // Position and style runner stamina + heading ring.
    circle.visible = true
    circle.position.set(runner.x, 0.032, runner.z)
    circle.rotation.set(Math.PI / 2, step.yaw, 0, 'YXZ')
    const ringScale = 1 + (viewScale - 1) * 0.16
    circle.scale.set(ringScale, ringScale, 1)

    const ringColor = circleMat.uniforms.uColor.value as T.Color
    let ringOpacity = compactOffBall ? 0.78 : 0.92
    if (energy === undefined) {
      ringColor.copy(ringGold)
    } else if (energy < 0.35) {
      ringColor.lerpColors(ringCoral, ringGold, clamp(energy / 0.35))
      if (energy < 0.22 && !reduce.matches) {
        ringOpacity = (compactOffBall ? 0.72 : 0.84) + 0.1 * Math.sin(clock * 7)
      }
    } else {
      ringColor.lerpColors(ringGold, ringMint, clamp((energy - 0.35) / 0.45))
    }
    circleMat.uniforms.uAccentColor.value.copy(
      compactOffBall ? ringAccentOffBall : ringAccentOnBall,
    )
    circleMat.uniforms.uOpacity.value = ringOpacity
    circleMat.uniforms.uOnBall.value = compactOffBall ? 0.0 : 1.0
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
    bright ? starHeadColor : powerHeadColor,
    bright ? starTailColor : powerTailColor,
    bright ? 0.8 : 0.44,
    time,
    0,
  )
}

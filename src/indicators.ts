import * as T from 'three'
import { Vector3 as V } from 'three'
import { scene, mesh, canvas, camera, mobileGpu } from './stage'
import { sampleShot, sweet, type Shot } from './freekick'
import { turfSpray } from './grass'
import { clamp } from './play'

export type TrailStyle = 'power' | 'star' | 'cross'

// A pitched arrow follows the initial velocity, even when a bent shot
// starts away from its destination. The outline stays visible on white lines.
const tex = canvas(256, 512)
const pen = tex.ctx
const fill = pen.createLinearGradient(0, 40, 0, 504)
fill.addColorStop(0, '#fff694')
fill.addColorStop(0.4, '#ffcd20')
fill.addColorStop(1, '#ffaa0020')
pen.beginPath()
pen.moveTo(128, 4)
pen.lineTo(251, 190)
pen.lineTo(167, 159)
pen.lineTo(151, 497)
pen.lineTo(105, 497)
pen.lineTo(89, 159)
pen.lineTo(5, 190)
pen.closePath()
pen.lineJoin = 'round'
pen.lineWidth = 8
pen.strokeStyle = '#2d1709aa'
pen.stroke()
pen.fillStyle = fill
pen.fill()
pen.lineWidth = 3
pen.strokeStyle = '#fff7c5'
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
const circle = mesh(
  new T.RingGeometry(0.66, 0.72, 64),
  new T.MeshBasicMaterial({
    color: 0xffd63d,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: T.DoubleSide,
  }),
)
circle.rotation.x = -Math.PI / 2

// Single-draw-call aerodynamic slipstream / curl arc ribbon (replaces 30 individual sprites).
const MAX_TRAIL_PTS = mobileGpu ? 14 : 22
const trailPoints = Array.from({ length: MAX_TRAIL_PTS }, () => new V())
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
    uHeadColor: { value: new T.Color(0xf2f8ff) },
    uTailColor: { value: new T.Color(0x90bce8) },
    uOpacity: { value: 0.44 },
    uPhase: { value: 0 },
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
    varying vec2 vUv;
    void main() {
      float across = abs(vUv.y - 0.5) * 2.0;
      float sheath = exp(-across * across * 3.8);
      float core = exp(-across * across * 16.0);
      float contrail = 0.22 * exp(-pow((across - 0.68) * 5.5, 2.0));
      float profile = sheath * 0.62 + core * 0.55 + contrail;

      float headFade = smoothstep(0.0, 0.085, vUv.x);
      float tailFade = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.65);
      float streak = 0.88 + 0.12 * sin(vUv.x * 20.0 - uPhase * 26.0 + across * 2.4);

      vec3 col = mix(uHeadColor, uTailColor, smoothstep(0.05, 0.88, vUv.x));
      col += vec3(0.32, 0.35, 0.42) * core * (1.0 - vUv.x) * 0.55;
      float alpha = profile * headFade * tailFade * streak * uOpacity;
      gl_FragColor = vec4(col * alpha, alpha);
    }
  `,
})
const trailMesh = new T.Mesh(trailGeo, trailMat)
trailMesh.visible = false
trailMesh.frustumCulled = false
scene.add(trailMesh)

const reduce =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }
const cap = T.MathUtils.clamp
const scratchNormal = new V()
const segTangent = new V()
const segView = new V()
const segSide = new V()
const worldUp = new V(0, 1, 0)
const ringMint = new T.Color(0x5eeeb1)
const ringGold = new T.Color(0xffd63d)
const ringCoral = new T.Color(0xff5f4d)
const starHeadColor = new T.Color(0xfff6d4)
const starTailColor = new T.Color(0xff681c)
const powerHeadColor = new T.Color(0xf2f8ff)
const powerTailColor = new T.Color(0x8cb8e8)
const crossHeadColor = new T.Color(0xeef8ff)
const crossTailColor = new T.Color(0x7ac8f4)

function buildSlipstreamRibbon(
  count: number,
  maxHalfWidth: number,
  headColor: T.Color,
  tailColor: T.Color,
  opacity: number,
  phase: number,
) {
  if (count < 2) {
    trailMesh.visible = false
    return
  }
  const invCountM1 = 1 / (count - 1)
  for (let i = 0; i < count; i++) {
    const p = trailPoints[i]
    if (i === 0) segTangent.subVectors(trailPoints[0], trailPoints[1])
    else if (i === count - 1) segTangent.subVectors(trailPoints[count - 2], trailPoints[count - 1])
    else segTangent.subVectors(trailPoints[i - 1], trailPoints[i + 1])

    segView.subVectors(camera.position, p)
    segSide.crossVectors(segTangent, segView)
    if (segSide.lengthSq() < 1e-6) {
      segSide.crossVectors(segTangent, worldUp)
      if (segSide.lengthSq() < 1e-6) segSide.set(1, 0, 0)
    }
    segSide.normalize()

    const u = i * invCountM1
    const swell = 0.68 + 0.32 * Math.min(1, u / 0.14)
    const taper = swell * Math.pow(1 - u, 0.72) + 0.04 * (1 - u)
    const hw = maxHalfWidth * taper

    const vBase = i * 6
    trailPositions[vBase] = p.x + segSide.x * hw
    trailPositions[vBase + 1] = p.y + segSide.y * hw
    trailPositions[vBase + 2] = p.z + segSide.z * hw
    trailPositions[vBase + 3] = p.x - segSide.x * hw
    trailPositions[vBase + 4] = p.y - segSide.y * hw
    trailPositions[vBase + 5] = p.z - segSide.z * hw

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
  if (reduce.matches || age <= 0) {
    trailMesh.visible = false
    return
  }
  const speed = velocity.length()
  if (speed < 4) {
    trailMesh.visible = false
    return
  }

  const resolvedStyle: TrailStyle = style ?? (speed >= 23.5 ? 'star' : 'power')
  const isStar = resolvedStyle === 'star'
  const isCross = resolvedStyle === 'cross'
  const span = Math.min(age, isStar ? 0.135 : isCross ? 0.115 : 0.098)
  if (span < 0.008) {
    trailMesh.visible = false
    return
  }

  const horizLen = Math.hypot(velocity.x, velocity.z)
  const dirSign = velocity.x < -1e-4 ? -1 : 1
  const perpX = horizLen > 1e-4 ? (-dirSign * velocity.z) / horizLen : 0
  const perpZ = horizLen > 1e-4 ? (dirSign * velocity.x) / horizLen : 1
  const curlAccel = spin ? cap(spin, -16, 16) * cap(speed / 22, 0.25, 1.32) : 0

  const count = MAX_TRAIL_PTS
  const invCountM1 = 1 / (count - 1)
  for (let i = 0; i < count; i++) {
    const dt = 0.004 + i * invCountM1 * span
    const dtSqHalf = 0.5 * dt * dt
    const pt = trailPoints[i]
    pt.set(
      ball.x - velocity.x * dt + perpX * curlAccel * dtSqHalf,
      Math.max(0.11, ball.y - velocity.y * dt - 4.905 * dt * dt),
      ball.z - velocity.z * dt + perpZ * curlAccel * dtSqHalf,
    )
  }

  const head = isStar ? starHeadColor : isCross ? crossHeadColor : powerHeadColor
  const tail = isStar ? starTailColor : isCross ? crossTailColor : powerTailColor
  const halfWidth = isStar ? 0.2 : isCross ? 0.125 : 0.145
  const opacity = isStar ? 0.78 : isCross ? 0.36 : 0.44
  buildSlipstreamRibbon(count, halfWidth, head, tail, opacity, age)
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
) {
  turfSpray(reduce.matches ? -1 : time, shot)
  pointer.visible = !shot && !hide
  circle.visible = !shot && !!runner && !hide
  if (!shot) {
    scratchNormal.copy(velocity)
    if (scratchNormal.lengthSq() > 1e-8) scratchNormal.normalize()
    else scratchNormal.set(1, 0, 0)
    const size = runner ? 1.65 : 1
    const pitch = runner ? 0.035 : Math.atan2(velocity.y, Math.hypot(velocity.x, velocity.z))
    const yaw = Math.atan2(velocity.x, velocity.z)
    pointer.rotation.set(Math.PI / 2 - pitch, yaw, 0, 'YXZ')
    if (runner) {
      scratchNormal.y = 0
      if (scratchNormal.lengthSq() > 1e-8) scratchNormal.normalize()
      else scratchNormal.set(1, 0, 0)
    }
    pointer.scale.set(0.47 * size, 1.67 * size, 1)
    pointer.position
      .copy(origin)
      .addScaledVector(
        scratchNormal,
        size * ((runner ? 1.72 : 1.16) + (reduce.matches ? 0 : 0.052 * Math.sin(clock * 5))),
      )
    if (runner) {
      pointer.position.y = 0.084
      circle.position.copy(runner).y = 0.031
      if (energy === undefined) {
        circle.material.color.copy(ringGold)
        circle.material.opacity = 0.9
      } else if (energy < 0.35) {
        circle.material.color.lerpColors(ringCoral, ringGold, clamp(energy / 0.35))
        circle.material.opacity =
          energy < 0.22 && !reduce.matches ? 0.84 + 0.1 * Math.sin(clock * 7) : 0.9
      } else {
        circle.material.color.lerpColors(ringGold, ringMint, clamp((energy - 0.35) / 0.45))
        circle.material.opacity = 0.9
      }
    }
  }

  const show = !!shot && time > 0 && time < shot.event + 0.2 && !reduce.matches
  if (!show || !shot) {
    trailMesh.visible = false
    return
  }

  const bright = sweet(shot.power)
  const headTime = Math.min(time, shot.event)
  const span = Math.min(headTime, bright ? 0.165 : 0.09)
  if (span < 0.008) {
    trailMesh.visible = false
    return
  }

  const count = bright ? MAX_TRAIL_PTS : Math.min(12, MAX_TRAIL_PTS)
  const invCountM1 = 1 / (count - 1)
  for (let i = 0; i < count; i++) {
    const tSample = Math.max(0, headTime - i * invCountM1 * span)
    trailPoints[i].copy(sampleShot(shot, tSample).p)
  }
  buildSlipstreamRibbon(
    count,
    bright ? 0.21 : 0.135,
    bright ? starHeadColor : powerHeadColor,
    bright ? starTailColor : powerTailColor,
    bright ? 0.8 : 0.42,
    time,
  )
}

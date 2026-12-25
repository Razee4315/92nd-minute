import { BufferAttribute, Color, DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, MeshBasicMaterial, Object3D, PlaneGeometry, ShaderMaterial } from 'three'
import type { Frame } from './matchView'
import { burst, powderLight, stirGround } from './powder'
import { mobileGpu, scene, soil, weather } from './stage'
import { rollTrail } from './weatherView'
import { clamp, slideDuration } from './play'

export type TurfBurstKind = 'kick' | 'cut' | 'net'

const MAX_SLIDE_SHARDS = 96
const MAX_INSTANCES = 144
const MAX_BURSTS = 8
const MAX_PARTICLES_PER_BURST = 22

// A lump of earth. Some of its sides are darker than others, so that it is a crumb and not a flat scrap.
const crumb = new IcosahedronGeometry(1)
{
  const at = crumb.getAttribute('position')
  const shades = new Float32Array(at.count * 3)
  for (let i = 0; i < at.count; i++) shades.fill([1.12, 0.7, 0.92, 0.6, 1][Math.floor(i / 3) % 5], i * 3, i * 3 + 3)
  crumb.setAttribute('color', new BufferAttribute(shades, 3))
}
const flecks = new InstancedMesh(crumb, new MeshBasicMaterial({ vertexColors: true }), MAX_INSTANCES)
const shard = new Object3D()
flecks.frustumCulled = flecks.visible = false
for (let i = 0; i < MAX_INSTANCES; i++) {
  flecks.setColorAt(i, new Color([0x8ca756, 0x4f6d29, 0x795338, 0x2d4d23][i % 4]))
}
scene.add(flecks)

// Dry earth smokes a little as well. Place, size, strength and turn of a puff all travel in its matrix.
const MAX_DUST = mobileGpu ? 14 : 30
const dust = new InstancedMesh(new PlaneGeometry(2, 2), new ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { light: powderLight },
  vertexShader: `
    varying vec2 vAt; varying float vAlpha; flat varying float vSeed;
    void main() {
      vec4 view = viewMatrix * vec4(instanceMatrix[3].xyz, 1.);
      float size = instanceMatrix[0][0], turn = instanceMatrix[2][2], s = sin(turn), c = cos(turn);
      view.xy += mat2(c, s, -s, c) * position.xy * size;
      // Step towards the eye by the size, so a puff does not cut into the ground.
      view.xyz *= 1. - min(.2, size / max(-view.z, .1));
      vAt = position.xy; vSeed = turn * 17.; vAlpha = instanceMatrix[1][1] * smoothstep(.4, 1.2, -view.z);
      gl_Position = projectionMatrix * view;
    }`,
  fragmentShader: `
    uniform vec3 light;
    varying vec2 vAt; varying float vAlpha; flat varying float vSeed;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vSeed) * 4375.5); }
    float cloud(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
    }
    void main() {
      float r = length(vAt);
      if (r > 1.) discard;
      float body = smoothstep(1., .05, r + (cloud(vAt * 2.6) - .5) * .8);
      gl_FragColor = vec4(light * mix(vec3(.3, .215, .145), vec3(.47, .36, .255), smoothstep(-.8, .7, vAt.y)), body * vAlpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}), MAX_DUST)
dust.name = 'Dust'
dust.frustumCulled = dust.visible = false
dust.renderOrder = 1
dust.instanceMatrix.setUsage(DynamicDrawUsage)
scene.add(dust)
let puffs = 0
function puff(x: number, y: number, z: number, size: number, strength: number, turn: number) {
  if (puffs >= MAX_DUST || strength < 0.01) return
  shard.rotation.set(0, 0, 0)
  shard.position.set(x, y, z)
  shard.scale.set(size, strength, turn)
  shard.updateMatrix()
  dust.setMatrixAt(puffs++, shard.matrix)
}

const reduced =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }

const clayColors = [0x5d4330, 0x7b5c43, 0x4a3527, 0x6c4f38].map(hex => new Color(hex))
const slideColors = [
  new Color(0x5b7a30),
  new Color(0x3b5422),
  new Color(0x4f3a28),
  new Color(0x2b4320),
]
const kickColors = [
  new Color(0x5d8d2a),
  new Color(0x80a637),
  new Color(0x6d4d2e),
  new Color(0xd6eeff),
]
const cutColors = [
  new Color(0x4e7924),
  new Color(0x85a846),
  new Color(0x745034),
  new Color(0x345b23),
]
const netDewColors = [
  new Color(0xe3f4ff),
  new Color(0xbde2ff),
  new Color(0xf6fbff),
  new Color(0x90cbff),
]

const snowColors = [0xf6f9fc, 0xdfe8f0, 0xffffff, 0xc4d2e0].map(hex => new Color(hex))
// Mud or grass with every other fleck a drop of water.
const wetGrass = [0x8fa3ad, 0x3b5422, 0x3f3122, 0x4a3a28].map(hex => new Color(hex))
const wetClay = [0x868b8b, 0x4f3a2b, 0x3d2e23, 0x5c4635].map(hex => new Color(hex))
const groundColors = (dry: Color[]) =>
  weather.value === 'snow' ? snowColors
    : weather.value === 'rain' ? (soil.value ? wetClay : wetGrass)
    : soil.value ? clayColors : dry

// Deterministic pre-computed particle dispersion table (zero runtime allocations or RNG calls).
let seed = 41927
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const burstSpecs = Array.from({ length: MAX_PARTICLES_PER_BURST }, (_, i) => ({
  along: 0.42 + rnd() * 3.1,
  across: (rnd() - 0.5) * 2.2,
  up: 0.58 + rnd() * 2.05,
  size: 0.0085 + rnd() * 0.014,
  phase: rnd() * 6.2831,
  colorIdx: i % 4,
}))

// The bits a slide throws up: mostly grains, now and then a clod.
const slideShards = mobileGpu ? 32 : 48
const slideSpecs = Array.from({ length: slideShards }, (_, i) => ({
  born: 0.05 + 0.34 * ((i * 0.618) % 1),
  along: 0.3 + 2.4 * rnd(),
  from: (rnd() - 0.5) * 0.3,
  across: (rnd() - 0.5) * 3.2,
  up: 0.7 + 1.7 * rnd(),
  size: 0.0035 + 0.011 * rnd() ** 3,
  spin: 6 + 12 * rnd(),
}))
const slidePuffs = mobileGpu ? 5 : 10

type PooledBurst = {
  active: boolean
  kind: TurfBurstKind
  x: number
  y: number
  z: number
  dirX: number
  dirZ: number
  intensity: number
  startTime: number
  duration: number
  count: number
  seedOffset: number
}

const burstPool: PooledBurst[] = Array.from({ length: MAX_BURSTS }, () => ({
  active: false,
  kind: 'kick',
  x: 0,
  y: 0,
  z: 0,
  dirX: 1,
  dirZ: 0,
  intensity: 1,
  startTime: -1,
  duration: 0.5,
  count: 0,
  seedOffset: 0,
}))

let nextBurstSlot = 0
let lastFrameTime = -1

/**
 * Trigger a pooled turf/dew spray burst reusing the existing instanced crumbs
 * (zero heap allocations).
 */
export function emitTurfBurst(
  kind: TurfBurstKind,
  x: number,
  y: number,
  z: number,
  dirX = 1,
  dirZ = 0,
  intensity = 1,
  time?: number,
) {
  if (reduced.matches) return
  const len = Math.hypot(dirX, dirZ)
  const nx = len > 1e-4 ? dirX / len : 1
  const nz = len > 1e-4 ? dirZ / len : 0
  const power = Math.max(0.25, Math.min(1.65, intensity))
  if (kind !== 'net') burst(x, y, z, nx, nz, power * (kind === 'kick' ? 0.9 : 0.6), time ?? lastFrameTime)

  const b = burstPool[nextBurstSlot]
  nextBurstSlot = (nextBurstSlot + 1) % MAX_BURSTS
  b.active = true
  b.kind = kind
  b.x = x
  b.y = kind === 'net' ? Math.max(0.12, y) : Math.max(0.015, y)
  b.z = z
  b.dirX = nx
  b.dirZ = nz
  b.intensity = power
  b.startTime = time !== undefined ? time : lastFrameTime
  b.duration = kind === 'net' ? 0.62 : kind === 'kick' ? 0.52 : 0.38
  const baseCount =
    kind === 'net'
      ? mobileGpu
        ? 14
        : 22
      : kind === 'kick'
        ? mobileGpu
          ? 12
          : 18
        : mobileGpu
          ? 8
          : 12
  b.count = Math.min(MAX_PARTICLES_PER_BURST, Math.max(6, Math.round(baseCount * Math.min(1.2, power))))
  b.seedOffset = (nextBurstSlot * 7) % MAX_PARTICLES_PER_BURST
}

export function clearTurfBursts() {
  for (let i = 0; i < MAX_BURSTS; i++) burstPool[i].active = false
  lastFrameTime = -1
}

// Recreate the same ballistic spray from the recorded pose during slow motion,
// plus render any active pooled kick, sprint-cut, or wet-net dew bursts in the same single draw call.
export function slideSpray(frame?: Frame) {
  flecks.visible = dust.visible = false
  puffs = 0
  if (!frame) {
    clearTurfBursts()
    flecks.count = 0
    return
  }
  const now = frame.time
  lastFrameTime = now
  if (weather.value !== 'sunny') {
    stirGround(frame)
    rollTrail(frame.ball, frame.velocity.x, frame.velocity.z, now)
  }
  let n = 0
  const slidePalette = groundColors(slideColors)
  const dry = soil.value && weather.value === 'sunny'

  for (const p of frame.runners) {
    if (!p.slide || p.sentOff || n >= MAX_SLIDE_SHARDS) continue
    const x = Math.sin(p.heading),
      z = Math.cos(p.heading)
    const age = slideDuration - p.slide
    for (let j = 0; j < slideShards && n < MAX_SLIDE_SHARDS; j++) {
      const { born, along, from, across, up, size, spin } = slideSpecs[j]
      const t = age - born
      const y = t * (up - 4.905 * t)
      if (t <= 0 || y < 0) continue
      // It comes off the ground where he was then, and he slides on without it.
      const far = 0.5 + along * t, wide = from + across * t
      shard.position.set(p.at.x - p.vel.x * t + x * far - z * wide, y + size, p.at.z - p.vel.z * t + z * far + x * wide)
      shard.rotation.set(j + t * spin, j * 2, -t * spin)
      shard.scale.set(size, size * 0.68, size * 0.86)
      shard.updateMatrix()
      flecks.setColorAt(n, slidePalette[j % 4])
      flecks.setMatrixAt(n++, shard.matrix)
    }
    if (dry) for (let j = 0; j < slidePuffs; j++) {
      const t = age - 0.06 - (0.32 * j) / slidePuffs, part = t / 0.42
      if (t <= 0 || part >= 1) continue
      const { from, across, along } = slideSpecs[j]
      const far = 0.3 + 0.35 * along * t, wide = 1.4 * from + 0.25 * across * t
      puff(p.at.x - p.vel.x * t + x * far - z * wide, 0.05 + 0.32 * t, p.at.z - p.vel.z * t + z * far + x * wide,
        0.07 + 0.3 * Math.sqrt(part), 0.34 * (1 - part) * clamp(part / 0.12), j * 1.7 + t)
    }
  }

  for (let bi = 0; bi < MAX_BURSTS && n < MAX_INSTANCES; bi++) {
    const b = burstPool[bi]
    if (!b.active) continue
    if (b.startTime < 0) b.startTime = now
    const age = now - b.startTime
    if (age > b.duration) {
      b.active = false
      continue
    }
    if (age < 0) continue

    const perpX = -b.dirZ
    const perpZ = b.dirX
    const isNet = b.kind === 'net'
    const isCut = b.kind === 'cut'
    const dragK = isNet ? 3.2 : isCut ? 2.9 : 2.3
    const drag = (1 - Math.exp(-dragK * age)) / dragK
    const fade = clamp(1 - (age - b.duration * 0.56) / (b.duration * 0.44))
    const palette = isNet && !soil.value ? netDewColors : groundColors(isCut ? cutColors : kickColors)
    const grav = isNet ? 4.2 : 4.905
    const speedScale = (isNet ? 1.15 : isCut ? 0.72 : 1.05) * b.intensity
    const upScale = (isNet ? 0.62 : isCut ? 0.56 : 0.96) * b.intensity

    if (dry && !isNet) for (let j = 0; j < 2; j++) {
      const part = age / b.duration
      puff(b.x + b.dirX * (0.1 + 0.5 * j) * speedScale * drag, 0.05 + 0.2 * age, b.z + b.dirZ * (0.1 + 0.5 * j) * speedScale * drag,
        (0.05 + 0.2 * Math.sqrt(part)) * (0.6 + 0.4 * b.intensity), 0.26 * (1 - part) * clamp(part / 0.1), bi + j * 2.3 + age)
    }

    for (let j = 0; j < b.count && n < MAX_INSTANCES; j++) {
      const spec = burstSpecs[(j + b.seedOffset) % MAX_PARTICLES_PER_BURST]
      const upVel = isNet ? (spec.up - 1.15) * upScale : spec.up * upScale
      const py = b.y + age * (upVel - grav * age)
      if (py <= 0.004) continue

      const forwardDist = (isCut ? -0.08 : 0.0) + spec.along * speedScale * drag
      const lateralDist = spec.across * (isCut ? 1.18 : isNet ? 1.32 : 0.88) * speedScale * drag
      shard.position.set(
        b.x + b.dirX * forwardDist + perpX * lateralDist,
        py,
        b.z + b.dirZ * forwardDist + perpZ * lateralDist,
      )
      shard.rotation.set(
        spec.phase + age * (isNet ? 14 : 20),
        spec.phase * 1.7 - age * 9,
        age * 18 - spec.phase,
      )
      const s = spec.size * (0.65 + 0.45 * b.intensity) * fade
      if (isNet) {
        // Fine glistening water-dew droplets off the wet night net.
        shard.scale.set(s * 0.62, s * 0.62, s * 0.85)
      } else if (isCut) {
        // Low skidding blades of turf, or crumbs of earth.
        if (soil.value) shard.scale.set(s * 0.55, s * 0.4, s * 0.48)
        else shard.scale.set(s * 0.3, s * 0.2, s * 1.3)
      } else {
        // Bits of grass and drops of dew, or crumbs of earth.
        const round = soil.value || spec.colorIdx === 3
        shard.scale.set(s * (round ? 0.52 : 0.28), s * (round ? 0.42 : 0.2), s * (round ? 0.5 : 1.25))
      }
      shard.updateMatrix()
      flecks.setColorAt(n, palette[spec.colorIdx])
      flecks.setMatrixAt(n++, shard.matrix)
    }
  }

  dust.count = puffs
  dust.visible = puffs > 0
  if (puffs > 0) dust.instanceMatrix.needsUpdate = true
  flecks.count = n
  flecks.visible = n > 0
  if (n > 0) {
    flecks.instanceMatrix.needsUpdate = true
    if (flecks.instanceColor) flecks.instanceColor.needsUpdate = true
  }
}

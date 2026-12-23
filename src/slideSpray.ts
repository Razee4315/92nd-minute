import { Color, InstancedMesh, MeshBasicMaterial, Object3D, TetrahedronGeometry } from 'three'
import type { Frame } from './matchView'
import { burst, stirGround } from './powder'
import { mobileGpu, scene, soil, weather } from './stage'
import { rollTrail } from './weatherView'
import { clamp, slideDuration } from './play'

export type TurfBurstKind = 'kick' | 'cut' | 'net'

const MAX_SLIDE_SHARDS = 96
const MAX_INSTANCES = 144
const MAX_BURSTS = 8
const MAX_PARTICLES_PER_BURST = 22

const flecks = new InstancedMesh(new TetrahedronGeometry(), new MeshBasicMaterial(), MAX_INSTANCES)
const shard = new Object3D()
flecks.frustumCulled = flecks.visible = false
for (let i = 0; i < MAX_INSTANCES; i++) {
  flecks.setColorAt(i, new Color([0x8ca756, 0x4f6d29, 0x795338, 0x2d4d23][i % 4]))
}
scene.add(flecks)

const reduced =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }

const clayColors = [0x9a6e4c, 0xd2aa7d, 0x795338, 0xb78e64].map(hex => new Color(hex))
const slideColors = [
  new Color(0x8ca756),
  new Color(0x4f6d29),
  new Color(0x795338),
  new Color(0x2d4d23),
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
const wetGrass = [0x9fb4bf, 0x4f6d29, 0xc7d6de, 0x5b4a30].map(hex => new Color(hex))
const wetClay = [0x9a9c98, 0x6d4d36, 0xb9c0c2, 0x57402f].map(hex => new Color(hex))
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
 * Trigger a pooled turf/dew spray burst reusing the existing instanced tetrahedra mesh
 * (zero new draw calls, zero heap allocations).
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
  flecks.visible = false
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

  for (const p of frame.runners) {
    if (!p.slide || p.sentOff || n >= MAX_SLIDE_SHARDS) continue
    const x = Math.sin(p.heading),
      z = Math.cos(p.heading)
    for (let j = 0; j < 48 && n < MAX_SLIDE_SHARDS; j++) {
      const t = slideDuration - p.slide - 0.06 - (j % 9) * 0.026
      const y = t * (1.65 + 1.24 * Math.sin(j * 47) - 4.905 * t)
      if (t <= 0 || y < 0) continue
      const along = 0.42 - t * (3 + 2.3 * Math.sin(j))
      const across = (0.27 + 2.5 * t) * Math.cos(j * 12)
      shard.position.set(p.at.x + x * along - z * across, y + 0.02, p.at.z + z * along + x * across)
      shard.rotation.set(j + t * 22, j * 2, -t * 19)
      shard.scale.set(0.023, 0.012, 0.035 + 0.022 * Math.cos(j))
      shard.updateMatrix()
      flecks.setColorAt(n, slidePalette[j % 4])
      flecks.setMatrixAt(n++, shard.matrix)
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
        // Low skidding turf blades & soil clods.
        shard.scale.set(s * 0.82, s * 0.46, s * 1.68)
      } else {
        // Crisp laced-kick grass flecks & dew specks.
        const isDew = spec.colorIdx === 3
        shard.scale.set(
          s * (isDew ? 0.64 : 0.74),
          s * (isDew ? 0.64 : 0.42),
          s * (isDew ? 0.88 : 1.56),
        )
      }
      shard.updateMatrix()
      flecks.setColorAt(n, palette[spec.colorIdx])
      flecks.setMatrixAt(n++, shard.matrix)
    }
  }

  flecks.count = n
  flecks.visible = n > 0
  if (n > 0) {
    flecks.instanceMatrix.needsUpdate = true
    if (flecks.instanceColor) flecks.instanceColor.needsUpdate = true
  }
}

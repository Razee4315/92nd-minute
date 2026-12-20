import * as T from 'three'
import { mesh, mobileGpu } from './stage'

const { lerp, smoothstep } = T.MathUtils
const centreX = 52.5

function hash(x: number, y: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function noise(x: number, y: number, period = 0) {
  let i = Math.floor(x)
  const j = Math.floor(y)
  const u = smoothstep(x - i, 0, 1)
  const v = smoothstep(y - j, 0, 1)
  if (period) i = T.MathUtils.euclideanModulo(i, period)
  const next = period && i + 1 === period ? 0 : i + 1
  return lerp(lerp(hash(i, j), hash(next, j), u), lerp(hash(i, j + 1), hash(next, j + 1), u), v)
}

function bakedTexture(
  width: number,
  height: number,
  colorAt: (u: number, v: number, color: T.Color) => void,
  colorSpace: T.ColorSpace,
) {
  const pixels = new Uint8Array(width * height * 4)
  const color = new T.Color()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      colorAt((x + 0.5) / width, (y + 0.5) / height, color)
      const p = 4 * (y * width + x)
      pixels[p] = Math.round(255 * color.r)
      pixels[p + 1] = Math.round(255 * color.g)
      pixels[p + 2] = Math.round(255 * color.b)
      pixels[p + 3] = 255
    }
  }
  const texture = new T.DataTexture(pixels, width, height)
  texture.colorSpace = colorSpace
  texture.wrapS = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

function buildSky(parent: T.Group) {
  const horizon = new T.Color(0xc3daea)
  const blue = new T.Color(0x74add9)
  const zenith = new T.Color(0x3a7cb8)
  const cloudShade = new T.Color(0xb4c8d9)
  const cloudLight = new T.Color(0xeff2ed)
  const cloud = new T.Color()
  // Small, separate cloud banks leave the skyline and most of the sky clear.
  const banks = [
    [0.19, 0.568, 0.037, 0.026],
    [0.44, 0.557, 0.057, 0.018],
    [0.70, 0.591, 0.038, 0.027],
    [0.86, 0.621, 0.046, 0.032],
    [0.98, 0.546, 0.026, 0.012],
  ]
  const map = bakedTexture(mobileGpu ? 768 : 1024, 384, (u, v, tint) => {
    tint.copy(horizon)
      .lerp(blue, smoothstep(v, 0.49, 0.63))
      .lerp(zenith, smoothstep(v, 0.59, 0.91))

    let envelope = 0
    for (const [x, y, width, height] of banks) {
      const offset = Math.abs(u - x)
      const dx = Math.min(offset, 1 - offset) / width
      const dy = (v - y) / height
      envelope = Math.max(envelope, 1 - dx * dx - dy * dy)
    }
    if (envelope > 0) {
      const billows = 0.56 * noise(u * 109, v * 118, 109)
        + 0.29 * noise(u * 259, v * 269, 259)
        + 0.15 * noise(u * 521, v * 542, 521)
      const density = smoothstep(envelope * 0.53 + billows, 0.53, 0.93)
      cloud.copy(cloudShade).lerp(cloudLight, smoothstep(billows + (v - 0.55) * 4, 0.18, 0.8))
      tint.lerp(cloud, density * 0.94)
    }
    tint.convertLinearToSRGB()
  }, T.SRGBColorSpace)

  const dome = mesh(
    new T.SphereGeometry(275, 48, 32),
    new T.MeshBasicMaterial({ map, side: T.BackSide, depthWrite: false, fog: false }),
    centreX,
    0,
    0,
    parent,
  )
  dome.renderOrder = -10
  dome.frustumCulled = false
  dome.onBeforeRender = (_, __, camera) => {
    dome.position.copy(camera.position)
    dome.updateMatrixWorld()
  }
}

// Landmarks in degrees around the pitch. The north face follows the photograph's
// broad crest, steep right shoulder, deep drainage notch and lower outcrop.
type Crest = readonly [azimuth: number, height: number]
const valleyWalls: readonly Crest[] = [
  [-180, 19], [-163, 11], [-144, 17], [-128, 33],
  [-115, 42], [-109, 45], [-105, 44], [-100, 48], [-96, 44], [-90, 47],
  [-82, 43], [-78, 39], [-75, 33], [-69, 22], [-64, 32], [-59, 31], [-54, 30],
  [-46, 24], [-35, 14], [-29, 10], [-21, 17], [-14, 25], [-9, 23], [-5, 24],
  [3, 16], [9, 13], [16, 21], [25, 28], [30, 26], [35, 29], [46, 22],
  [58, 12], [72, 10], [83, 19], [93, 32], [103, 38],
  [114, 34], [122, 38], [134, 29], [149, 16], [163, 12], [173, 19], [180, 19],
]

// Low passes reveal separate higher ranges in a few directions across the valley.
const highRange: readonly Crest[] = [
  [-180, 21], [-165, 24], [-156, 36], [-150, 48], [-145, 43], [-140, 47],
  [-133, 31], [-127, 25], [-100, 19], [-71, 22], [-53, 24], [-42, 38],
  [-35, 52], [-30, 48], [-25, 56], [-19, 41], [-12, 34], [1, 19],
  [18, 19], [40, 20], [54, 32], [63, 47], [67, 52], [72, 46], [78, 49],
  [84, 33], [96, 20], [131, 19], [152, 24], [165, 31], [174, 23], [180, 21],
]

function crestAt(crest: readonly Crest[], angle: number) {
  for (let i = 1; i < crest.length; i++) {
    const [to, high] = crest[i]
    if (angle <= to) {
      const [from, low] = crest[i - 1]
      const t = (angle - from) / (to - from)
      return lerp(low, high, lerp(t, smoothstep(t, 0, 1), 0.45))
    }
  }
  return crest[0][1]
}

function makeRockMap() {
  const size = mobileGpu ? 256 : 512
  // Irregular bedding breaks into angular, finer fractures. Mipmaps keep them
  // from sparkling when the camera pans or the match runs at reduced resolution.
  const map = bakedTexture(size, size, (u, v, tint) => {
    const bend = noise(u * 11, v * 10, 11)
    const slab = noise(12 * u + 8 * v + 0.9 * bend, 26 * v + bend, 12)
    const split = noise(36 * u - 25 * v + 1.3 * slab, 22 * v, 36)
    const grain = noise(103 * u + 71 * v, 89 * v, 103)
    // Diagonal fault lines interrupt the vertical gullies. Light one lip and
    // darken its opposite so the cliff reads as fractured stone from pitch level.
    const fault = split + 0.21 * (grain - 0.5) - 0.46
    const shadow = 1 - smoothstep(Math.abs(fault), 0.008, 0.096)
    const lip = 1 - smoothstep(Math.abs(fault - 0.11), 0, 0.085)
    const strata = noise(55 * u - 98 * v + 2 * slab, 53 * v + 2 * split, 55)
    const value = Math.min(1, 0.49 + 0.34 * slab + 0.21 * grain + 0.17 * strata
      - 0.31 * shadow + 0.16 * lip)
    tint.setRGB(value, value, value)
  }, T.NoColorSpace)
  // Only horizontal UVs repeat. Elevation and runout span one tile vertically.
  return map
}

function buildRock(parent: T.Group) {
  const sun = new T.Vector3(-0.84, 0.43, 0.38).normalize()
  const normal = new T.Vector3()
  const rockShade = new T.Color(0x584951)
  const rockSun = new T.Color(0xffd8b2)
  const scree = new T.Color(0xba9d80)
  const distantShade = new T.Color(0x747b8c)
  const distantSun = new T.Color(0xc3b7a7)
  const haze = new T.Color(0xb6cadb)
  const snow = new T.Color(0xe3e7e5)
  const tint = new T.Color()
  const cols = mobileGpu ? 360 : 640
  const walls = { crest: valleyWalls, radius: 151, rows: mobileGpu ? 20 : 30, distant: false }
  const peaks = { crest: highRange, radius: 214, rows: mobileGpu ? 9 : 15, distant: true }
  const positions: number[] = []
  const indices: number[] = []
  const colors: number[] = []
  const uvs: number[] = []
  const geometry = new T.BufferGeometry()

  for (const { crest, radius, rows, distant } of [walls, peaks]) {
    const base = positions.length / 3
    const last = rows + 2
    const stride = last + 1
    for (let i = 0; i <= cols; i++) {
      const u = (i % cols) / cols
      const degrees = (u - 0.5) * 360
      const angle = (u - 0.5) * 2 * Math.PI
      const x = Math.cos(angle)
      const z = Math.sin(angle)
      const height = crestAt(crest, degrees)
        + (distant ? 2.4 : 3.4) * (noise(x * 38, z * 38) - 0.5)
        + 1.15 * (noise(x * 114, z * 114) - 0.5)
      const ridgeRadius = radius + (noise(x * 3 + 7, z * 3) - 0.5) * (distant ? 9 : 24)
      const foot = Math.max(122, ridgeRadius - (distant ? 29 : 35))
      for (let j = 0; j <= last; j++) {
        const t = Math.min(j / rows, 1)
        // Angled gullies branch into finer cuts. The apron widens towards town.
        const shift = (1 - t) * (0.16 * Math.sin(3 * angle + 0.7) + 0.093)
        const faceAngle = angle + shift
        const faceX = Math.cos(faceAngle)
        const faceZ = Math.sin(faceAngle)
        const spur = noise(9 * faceX + t * 2, 9 * faceZ - t * 2.3)
        const crag = noise(23 * faceX + t * 9 + 3 * spur, 23 * faceZ + t * 8)
        const branch = noise(41 * faceX - t * 13 + 2 * crag, 41 * faceZ + t * 10)
        const fractures = noise(91 * faceX + t * 35, 91 * faceZ - t * 30)
        const ravine = 1 - smoothstep(Math.abs(spur + 0.22 * crag - 0.54), 0.015, 0.17)
        const cut = distant ? 0.45 : 1
        const relief = cut * (5 * crag - 8 * ravine + 4 * branch + 2.4 * fractures - 3)
        const face = Math.pow(t, 1.3)
        const weathering = smoothstep(t, 0.04, 0.31) * (1 - smoothstep(t, 0.79, 1))
        const ledges = cut * weathering * (10 * (spur - 0.54) + 5 * (crag - 0.5))
        // Two rows behind the crest give the ridge thickness in oblique shots.
        const back = (j - rows) / 2
        const r = j <= rows ? Math.max(122, lerp(foot, ridgeRadius, t) + ledges) : ridgeRadius + 12 * back
        const y = j <= rows
          ? -3 + face * (height + 3) + weathering * relief
          : height * (1 - 0.48 * back)
        positions.push(x * r, y, z * r)
        uvs.push(distant ? 0.5 : i / cols * 23, distant ? 0.5 : t * 0.94 + 0.03)
        if (i < cols && j < last) {
          const here = base + i * stride + j
          const next = here + stride
          indices.push(here, next, here + 1, next, next + 1, here + 1)
        }
      }
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const normals = geometry.attributes.normal
  const firstRangeCount = (cols + 1) * (walls.rows + 3)
  for (let i = 0; i < normals.count; i++) {
    const distant = i >= firstRangeCount
    const x = positions[3 * i]
    const y = positions[3 * i + 1]
    const z = positions[3 * i + 2]
    normal.fromBufferAttribute(normals, i)
    const lit = smoothstep(normal.dot(sun), -0.09, 0.82)
    const sediment = 0.65 * noise(x * 0.18 + y * 0.22, z * 0.18 - y * 0.14)
      + 0.35 * noise(x * 0.34 + y * 0.28, z * 0.34 + y * 0.27)
    if (distant) {
      const snowLine = y + 8 * sediment + 6 * normal.y
      const cover = smoothstep(snowLine, 44, 55) * smoothstep(normal.y, 0.01, 0.53)
      tint.copy(distantShade).lerp(distantSun, lit).lerp(snow, cover * (0.46 + lit * 0.48))
    } else {
      const dust = (1 - smoothstep(y, 1, 21)) * smoothstep(normal.y, 0.32, 0.83)
      tint.copy(rockShade).lerp(rockSun, lit).lerp(scree, dust * 0.58)
        .multiplyScalar(0.79 + 0.32 * sediment)
    }
    const lowHaze = 1 - smoothstep(y, -3, 28)
    tint.lerp(haze, distant ? 0.35 + 0.26 * lowHaze : 0.04 + 0.22 * lowHaze)
    colors.push(tint.r, tint.g, tint.b)
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  mesh(geometry, new T.MeshBasicMaterial({ map: makeRockMap(), vertexColors: true, fog: false }),
    centreX, 0, 0, parent)
}

export function buildRange(parent: T.Group) {
  buildSky(parent)
  buildRock(parent)
}

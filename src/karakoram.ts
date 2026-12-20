import * as T from 'three'
import { mesh, mobileGpu } from './stage'

// The ridge profiles are periodic. Noise sampled on a circle joins without a
// seam, even in end-on replay shots that pan through the full valley.
function hash(i: number, j: number) {
  let n = Math.imul(i, 374761393) + Math.imul(j, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y)
  const u = x - i,
    v = y - j
  const mix = T.MathUtils.lerp
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}

export function buildRange(parent: T.Group) {
  const sky = new T.SphereGeometry(275, 48, 32)
  const skyTint: number[] = []
  const tint = new T.Color()
  const zenith = new T.Color(0x2262a3)
  const horizon = new T.Color(0xffedcc)
  const lowSky = new T.Color(0x98c7df)
  for (let i = 0; i < sky.attributes.position.count; i++) {
    const y = sky.attributes.position.getY(i) / 275
    tint
      .copy(horizon)
      .lerp(lowSky, T.MathUtils.smoothstep(y, -0.1, 0.32))
      .lerp(zenith, T.MathUtils.smoothstep(y, 0.21, 0.88))
    skyTint.push(tint.r, tint.g, tint.b)
  }
  sky.setAttribute('color', new T.Float32BufferAttribute(skyTint, 3))
  const dome = mesh(
    sky,
    new T.MeshBasicMaterial({
      side: T.BackSide,
      vertexColors: true,
      depthWrite: false,
      fog: false,
    }),
    52.5,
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

  const stone = new T.Color(0xad8669),
    shade = new T.Color(0x474158)
  const snow = new T.Color(0xfff5e5),
    ice = new T.Color(0x99b5ce)
  const haze = new T.Color(0xa8bfd5)
  const sun = new T.Vector3(-0.76, 0.42, 0.48).normalize()
  const normal = new T.Vector3()
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = []
  const cols = mobileGpu ? 384 : 768,
    rows = mobileGpu ? 16 : 26
  for (let layer = 0; layer < 3; layer++) {
    const base = positions.length / 3
    for (let i = 0; i < cols; i++) {
      const a = (2 * Math.PI * i) / cols,
        x = Math.cos(a),
        z = Math.sin(a)
      const phase = 77 * layer
      const ridge = (s: number) => 1 - Math.abs(2 * noise(x * s + phase, z * s) - 1)
      const height =
        [47, 23, 9][layer] +
        [55, 44, 22][layer] *
          (0.54 * ridge(4) + 0.29 * ridge(13) + 0.12 * ridge(34) + 0.05 * ridge(91))
      for (let j = 0; j <= rows; j++) {
        const t = j / rows,
          slope = 1 - t
        // Spurs widen towards the scree at the foot of each cliff.
        const fissure = (s: number) =>
          Math.abs(2 * noise(x * s + phase + slope * s * 0.09, z * s + slope * s * 0.12) - 1)
        const fold = fissure(9) * 13 + fissure(26) * 5.5 + fissure(63) * 2.8 + fissure(118) * 1.4
        const radius =
          [192, 151, 111][layer] -
          slope * [29, 30, 18][layer] +
          (fold - 9) * (0.4 + 0.6 * Math.sin(t * 2.6))
        const y = -5 + t * height + (hash(i, j) - 0.5) * 1.5
        positions.push(x * radius, y, z * radius)
        if (j === rows) continue
        const here = base + i * (rows + 1) + j,
          next = base + ((i + 1) % cols) * (rows + 1) + j
        indices.push(here, next, here + 1, next, next + 1, here + 1)
      }
    }
  }
  const rock = new T.BufferGeometry()
  rock.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  rock.setIndex(indices)
  rock.computeVertexNormals()
  for (let i = 0; i < rock.attributes.position.count; i++) {
    const layer = Math.floor(i / (cols * (rows + 1)))
    normal.fromBufferAttribute(rock.attributes.normal, i)
    const y = positions[3 * i + 1]
    const lit = T.MathUtils.smoothstep(normal.dot(sun), -0.14, 0.72)
    const cap = T.MathUtils.smoothstep(y + normal.y * 11 + hash(i, 71) * 7, 63, 73)
    tint
      .copy(shade)
      .lerp(stone, lit)
      .multiplyScalar(0.7 + 0.44 * hash(i, 17))
      .lerp(ice, cap)
      .lerp(snow, cap * lit)
      .lerp(haze, [0.31, 0.14, 0.03][layer] + 0.24 * (1 - T.MathUtils.smoothstep(y, 0, 56)))
    colors.push(tint.r, tint.g, tint.b)
  }
  rock.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  mesh(rock, new T.MeshBasicMaterial({ vertexColors: true, fog: false }), 52.5, 0, 0, parent)
}

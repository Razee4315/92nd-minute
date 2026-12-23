// A small path tracer for checking the exported layout without Blender or a GPU.
//   node tools/gpu/looks/bake-cpu.mjs <export folder> <ground> <out.npy> [sky rays]
// It writes the same three planes as colab/bake.py (direct sun or lamps, open sky, bounce),
// with one bounce instead of many, at phone size. The notebook's bake replaces it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { readGlb } from './glb.mjs'

const size = 1024

function buildTree(tri) {
  // tri: 9 floats per triangle. A plain median split is plenty here.
  const n = tri.length / 9, order = Uint32Array.from({ length: n }, (_, i) => i)
  const mid = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mid[i * 3 + k] = (tri[i * 9 + k] + tri[i * 9 + 3 + k] + tri[i * 9 + 6 + k]) / 3
  const box = new Float32Array(n * 2 * 6), left = new Int32Array(n * 2), many = new Int32Array(n * 2)
  let nodes = 1
  const stack = [[0, 0, n]]
  while (stack.length) {
    const [id, from, to] = stack.pop()
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], cl = [1e9, 1e9, 1e9], ch = [-1e9, -1e9, -1e9]
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
      const t = order[i]
      for (let c = 0; c < 3; c++) { const v = tri[t * 9 + c * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v }
      const m = mid[t * 3 + k]; if (m < cl[k]) cl[k] = m; if (m > ch[k]) ch[k] = m
    }
    box.set([...lo, ...hi], id * 6)
    if (to - from <= 4) { left[id] = from; many[id] = to - from; continue }
    const axis = [0, 1, 2].reduce((a, b) => (ch[b] - cl[b] > ch[a] - cl[a] ? b : a))
    order.subarray(from, to).sort((a, b) => mid[a * 3 + axis] - mid[b * 3 + axis])
    const half = (from + to) >> 1
    left[id] = nodes; many[id] = 0
    stack.push([nodes, from, half], [nodes + 1, half, to])
    nodes += 2
  }
  const packed = new Float32Array(n * 9)
  order.forEach((t, i) => packed.set(tri.subarray(t * 9, t * 9 + 9), i * 9))
  return { box, left, many, tri: packed, order }
}

const stack = new Int32Array(64)
let hitT = 0, hitId = -1
function trace(tree, ox, oy, oz, dx, dy, dz, any) {
  const { box, left, many, tri } = tree
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz
  hitT = 1e9; hitId = -1
  let top = 0
  stack[top++] = 0
  while (top) {
    const id = stack[--top], b = id * 6
    let a = (box[b] - ox) * ix, c = (box[b + 3] - ox) * ix, near = Math.min(a, c), far = Math.max(a, c)
    a = (box[b + 1] - oy) * iy; c = (box[b + 4] - oy) * iy; near = Math.max(near, Math.min(a, c)); far = Math.min(far, Math.max(a, c))
    a = (box[b + 2] - oz) * iz; c = (box[b + 5] - oz) * iz; near = Math.max(near, Math.min(a, c)); far = Math.min(far, Math.max(a, c))
    if (far < Math.max(near, 0) || near > hitT) continue
    if (!many[id]) { stack[top++] = left[id]; stack[top++] = left[id] + 1; continue }
    for (let i = left[id]; i < left[id] + many[id]; i++) {
      const p = i * 9
      const e1x = tri[p + 3] - tri[p], e1y = tri[p + 4] - tri[p + 1], e1z = tri[p + 5] - tri[p + 2]
      const e2x = tri[p + 6] - tri[p], e2y = tri[p + 7] - tri[p + 1], e2z = tri[p + 8] - tri[p + 2]
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x
      const det = e1x * px + e1y * py + e1z * pz
      if (Math.abs(det) < 1e-9) continue
      const f = 1 / det, tx = ox - tri[p], ty = oy - tri[p + 1], tz = oz - tri[p + 2]
      const u = (tx * px + ty * py + tz * pz) * f
      if (u < 0 || u > 1) continue
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x
      const v = (dx * qx + dy * qy + dz * qz) * f
      if (v < 0 || u + v > 1) continue
      const t = (e2x * qx + e2y * qy + e2z * qz) * f
      if (t > 1e-3 && t < hitT) { hitT = t; hitId = i; if (any) return true }
    }
  }
  return hitId >= 0
}

/** Position and normal of every covered texel. */
export function texels(meshes) {
  const place = new Float32Array(size * size * 3), normal = new Float32Array(size * size * 3), near = new Float32Array(size * size).fill(1e9)
  for (const m of meshes) for (let t = 0; t < m.index.length; t += 3) {
    const v = [m.index[t], m.index[t + 1], m.index[t + 2]]
    const [a, b, c] = v.map((i) => [m.uv[i * 2] * size - 0.5, m.uv[i * 2 + 1] * size - 0.5])
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if (Math.abs(area) < 1e-9) continue
    for (let y = Math.floor(Math.min(a[1], b[1], c[1]) - 1); y <= Math.max(a[1], b[1], c[1]) + 1; y++)
      for (let x = Math.floor(Math.min(a[0], b[0], c[0]) - 1); x <= Math.max(a[0], b[0], c[0]) + 1; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue
        let w1 = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area, w2 = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area
        w1 = Math.min(1, Math.max(0, w1)); w2 = Math.min(1 - w1, Math.max(0, w2))
        const w0 = 1 - w1 - w2
        const away = Math.hypot(w0 * a[0] + w1 * b[0] + w2 * c[0] - x, w0 * a[1] + w1 * b[1] + w2 * c[1] - y), i = y * size + x
        // Texels in the margin copy the light at the edge they belong to.
        if (away > 1.45 || away >= near[i]) continue
        near[i] = away
        for (let k = 0; k < 3; k++) {
          place[i * 3 + k] = w0 * m.position[v[0] * 3 + k] + w1 * m.position[v[1] * 3 + k] + w2 * m.position[v[2] * 3 + k]
          normal[i * 3 + k] = m.normal[v[0] * 3 + k]
        }
      }
  }
  return { place, normal, near }
}

export function npy(array, shape) {
  let head = `{'descr': '<f4', 'fortran_order': False, 'shape': (${shape.join(', ')}), }`
  head += ' '.repeat(63 - ((10 + head.length) % 64)) + '\n'
  const start = Buffer.from([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, head.length & 255, head.length >> 8])
  return Buffer.concat([start, Buffer.from(head), Buffer.from(array.buffer, array.byteOffset, array.byteLength)])
}

function light({ folder, ground, rays, part, parts }) {
  const parts3 = readGlb(readFileSync(join(folder, ground + '.glb'))), info = JSON.parse(readFileSync(join(folder, ground + '.json')))
  const casters = ['solid', 'people', 'crowns', 'field'].map((n) => parts3[n]).filter(Boolean)
  const total = casters.reduce((s, m) => s + m.index.length / 3, 0), tri = new Float32Array(total * 9), paint = new Float32Array(total)
  let n = 0
  for (const m of casters) for (let t = 0; t < m.index.length; t += 3, n++) for (let c = 0; c < 3; c++) {
    const i = m.index[t + c]
    for (let k = 0; k < 3; k++) tri[n * 9 + c * 3 + k] = m.position[i * 3 + k]
    paint[n] += (m.color[i * 4] * 0.22 + m.color[i * 4 + 1] * 0.69 + m.color[i * 4 + 2] * 0.09) / 255 / 3
  }
  const tree = buildTree(tri)
  const { place, normal, near } = texels(['solid', 'decal'].map((k) => parts3[k]).filter(Boolean))
  const night = info.lamps.length > 0
  const long = Math.hypot(...info.sun), sun = info.sun.map((v) => v / long)
  const lamps = []
  // Pylons carry most of the light and aim at the centre spot; roof trays only wash the stand.
  for (let i = 0; i < info.lamps.length; i += 4) { const [x, y, z, s] = info.lamps.slice(i, i + 4); lamps.push([x, y, z, s > 10 ? 2600 : 26]) }
  let seed = 12345 + part
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const direct = (x, y, z, nx, ny, nz, some) => {
    if (!night) {
      const c = nx * sun[0] + ny * sun[1] + nz * sun[2]
      if (c <= 0) return 0
      let seen = 0
      for (let i = 0; i < some; i++) if (!trace(tree, x, y, z, sun[0] + (rand() - 0.5) * 0.02, sun[1] + (rand() - 0.5) * 0.02, sun[2] + (rand() - 0.5) * 0.02, true)) seen++
      return (c * seen) / some
    }
    let sum = 0
    for (const [lx, ly, lz, power] of lamps) {
      let dx = lx - x, dy = ly - y, dz = lz - z
      const d = Math.hypot(dx, dy, dz); dx /= d; dy /= d; dz /= d
      const c = nx * dx + ny * dy + nz * dz
      if (c <= 0 || (power * c) / d / d < (some > 1 ? 0.01 : 0.05)) continue
      if (!trace(tree, x, y, z, dx, dy, dz, true) || hitT > d) sum += (power * c) / d / d
    }
    return sum
  }
  const out = new Float32Array(size * size * 3)
  for (let i = part; i < size * size; i += parts) {
    if (near[i] > 1e8) continue
    const nx = normal[i * 3], ny = normal[i * 3 + 1], nz = normal[i * 3 + 2]
    const x = place[i * 3] + nx * 0.006, y = place[i * 3 + 1] + ny * 0.006, z = place[i * 3 + 2] + nz * 0.006
    out[i * 3] = direct(x, y, z, nx, ny, nz, 6)
    const tx = Math.abs(ny) < 0.9 ? [-nz, 0, nx] : [0, nz, -ny], l = Math.hypot(...tx), ux = tx[0] / l, uy = tx[1] / l, uz = tx[2] / l
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux
    let open = 0, bounce = 0
    for (let r = 0; r < rays; r++) {
      const a = rand() * Math.PI * 2, s = Math.sqrt((r + rand()) / rays), c = Math.sqrt(1 - s * s), ca = Math.cos(a) * s, sa = Math.sin(a) * s
      const dx = ux * ca + vx * sa + nx * c, dy = uy * ca + vy * sa + ny * c, dz = uz * ca + vz * sa + nz * c
      if (!trace(tree, x, y, z, dx, dy, dz, false)) { open++; continue }
      const t = hitT, id = hitId, albedo = paint[tree.order[id]], p = id * 9, q = tree.tri
      open += albedo * 0.55
      let hx = (q[p + 4] - q[p + 1]) * (q[p + 8] - q[p + 2]) - (q[p + 5] - q[p + 2]) * (q[p + 7] - q[p + 1])
      let hy = (q[p + 5] - q[p + 2]) * (q[p + 6] - q[p]) - (q[p + 3] - q[p]) * (q[p + 8] - q[p + 2])
      let hz = (q[p + 3] - q[p]) * (q[p + 7] - q[p + 1]) - (q[p + 4] - q[p + 1]) * (q[p + 6] - q[p])
      const m = Math.hypot(hx, hy, hz) * (hx * dx + hy * dy + hz * dz > 0 ? -1 : 1)
      hx /= m; hy /= m; hz /= m
      bounce += albedo * direct(x + dx * t + hx * 0.006, y + dy * t + hy * 0.006, z + dz * t + hz * 0.006, hx, hy, hz, 1)
    }
    out[i * 3 + 1] = open / rays
    out[i * 3 + 2] = bounce / rays
  }
  return out
}

if (!isMainThread) parentPort.postMessage(light(workerData))
else if (process.argv[1]?.endsWith('bake-cpu.mjs')) {
  const [folder, ground, file, rays = '24'] = process.argv.slice(2)
  if (!file) throw new Error('Usage: node tools/gpu/looks/bake-cpu.mjs <export folder> <ground> <out.npy> [sky rays]')
  const parts = 2, began = Date.now()
  const results = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((done, fail) => {
    new Worker(new URL(import.meta.url), { workerData: { folder, ground, rays: +rays, part, parts } }).once('message', done).once('error', fail)
  })))
  const sum = results[0].map((v, i) => v + results[1][i])
  writeFileSync(file, npy(sum, [size, size, 3]))
  console.log(ground, 'baked in', ((Date.now() - began) / 1000).toFixed(0), 's')
}

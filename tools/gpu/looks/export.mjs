// Takes the static scenery of the three grounds out of the running game for light baking.
//   node tools/gpu/looks/export.mjs <out folder> [--layout=tools/gpu/looks/ready/phone]
//
// --layout keeps the lightmap coordinates of an earlier export. Use it whenever walls moved
// a little: light baked before and after then fits the same uv file.
//
// For each ground it writes
//   <ground>.glb       geometry with lightmap coordinates in TEXCOORD_0 and paint in COLOR_0
//   uv-<ground>.bin    the same coordinates for the game: "LUV1", vertex count, position hash,
//                      then two uint16 per vertex, in the exact order Kit.build() writes them
//   <ground>.json      lamps, sun direction, atlas size and what the checks found
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packCharts } from './charts.mjs'
import { writeGlb } from './glb.mjs'
import { openGame } from './game.mjs'

const grounds = { skardu: 'skardu ground', night: 'Night stadium' }

export function hash(bytes) {
  let h = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193)
  return h >>> 0
}

/** Reads the raw buffers of every ground out of the page. */
export async function readGrounds(page) {
  const out = {}
  for (const [id, name] of Object.entries(grounds)) {
    const raw = await page.evaluate(([id, name]) => {
      looks.ground_(id)
      const { scene } = looks.stage
      const pack = (a) => {
        const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
        let s = ''
        for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
        return btoa(s)
      }
      const g = scene.getObjectByName(name).geometry
      const root = id === 'night' ? looks.stage.nightStands : scene.getObjectByName('Skardu')
      const crowds = [], trees = [], lamps = []
      root.traverse((o) => {
        const a = o.geometry?.attributes
        if (!a) return
        if (a.lamp) lamps.push(...a.lamp.array)
        if (a.spot && a.stance) {
          for (let i = 0; i < a.spot.count; i++)
            if (!a.stance.getY(i) && !a.stance.getZ(i)) trees.push(a.spot.getX(i), a.spot.getY(i), a.spot.getZ(i), a.spot.getW(i), a.stance.getX(i))
        } else if (a.spot) {
          for (let i = 0; i < a.spot.count; i++) {
            const cell = a.pose ? a.pose.getX(i) : 0
            // Legs that dangle a hand's breadth from a wall would burn black patches into it,
            // and those patches would stay when the people climb up to cheer.
            if (a.dye && a.dye.array[i * 4 + 3] >= 4) continue
            crowds.push(a.spot.getX(i), a.spot.getY(i), a.spot.getZ(i), (cell < 18 ? 1.2 : 1.72) * a.spot.getW(i))
          }
        }
      })
      const index = g.index.array
      return {
        position: pack(g.attributes.position.array), paint: pack(g.attributes.paint.array), face: pack(g.attributes.face.array),
        index: pack(new Uint32Array(index)), crowds, trees, lamps,
      }
    }, [id, name])
    const bytes = (s) => new Uint8Array(Buffer.from(s, 'base64'))
    const position = bytes(raw.position)
    out[id] = {
      ...raw,
      positionHash: hash(position),
      position: new Float32Array(position.buffer),
      paint: bytes(raw.paint),
      face: new Int8Array(bytes(raw.face).buffer),
      index: new Uint32Array(bytes(raw.index).buffer),
    }
  }
  return out
}

const linear = (v) => Math.round(255 * (v / 255) ** 2.2)

/** People as boxes and trees as round crowns, so steps under a crowd go dark. */
export function blockers(crowds, trees) {
  const people = { position: [], normal: [], color: [], index: [] }, crowns = { position: [], normal: [], color: [], index: [] }
  const face = (m, corners, n, c) => {
    const i = m.position.length / 3
    for (const p of corners) { m.position.push(...p); m.normal.push(...n); m.color.push(...c, 255) }
    m.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  for (let i = 0; i < crowds.length; i += 4) {
    const [x, y, z, h] = crowds.slice(i, i + 4), w = 0.21, d = 0.15, b = y + 0.06, t = y + h, c = [28, 25, 24]
    face(people, [[x - w, b, z + d], [x + w, b, z + d], [x + w, t, z + d], [x - w, t, z + d]], [0, 0, 1], c)
    face(people, [[x + w, b, z - d], [x - w, b, z - d], [x - w, t, z - d], [x + w, t, z - d]], [0, 0, -1], c)
    face(people, [[x - w, b, z - d], [x - w, b, z + d], [x - w, t, z + d], [x - w, t, z - d]], [-1, 0, 0], c)
    face(people, [[x + w, b, z + d], [x + w, b, z - d], [x + w, t, z - d], [x + w, t, z + d]], [1, 0, 0], c)
    face(people, [[x - w, t, z + d], [x + w, t, z + d], [x + w, t, z - d], [x - w, t, z - d]], [0, 1, 0], c)
  }
  for (let i = 0; i < trees.length; i += 5) {
    const [x, y, z, h, half] = trees.slice(i, i + 5), r = half * 0.8, cy = y + h * 0.58, ry = h * 0.4, base = crowns.position.length / 3
    const rows = 5, turns = 9
    for (let j = 0; j <= rows; j++) for (let k = 0; k < turns; k++) {
      const a = (j / rows) * Math.PI, b = (k / turns) * Math.PI * 2, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]
      crowns.position.push(x + n[0] * r, cy + n[1] * ry, z + n[2] * r)
      crowns.normal.push(...n)
      crowns.color.push(38, 46, 14, 255)
    }
    for (let j = 0; j < rows; j++) for (let k = 0; k < turns; k++) {
      const a = base + j * turns + k, b = base + j * turns + ((k + 1) % turns)
      crowns.index.push(a, b, b + turns, a, b + turns, a + turns)
    }
  }
  return { people, crowns }
}

export function uvFile(count, positionHash, uv) {
  const out = new Uint8Array(12 + count * 4)
  out.set([76, 85, 86, 49])
  const view = new DataView(out.buffer)
  view.setUint32(4, count, true)
  view.setUint32(8, positionHash, true)
  uv.forEach((v, i) => view.setUint16(12 + i * 2, Math.round(Math.min(1, Math.max(0, v)) * 65535), true))
  return out
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2]
  if (!out) throw new Error('Usage: node tools/gpu/looks/export.mjs <out folder>')
  const layout = process.argv.find((a) => a.startsWith('--layout='))?.slice(9)
  mkdirSync(out, { recursive: true })
  // The bake is shared, so both kinds of device must build exactly the same walls.
  const desk = await openGame()
  let data
  try { data = await readGrounds(desk.page) } finally { await desk.close() }
  const handheld = await openGame({ width: 844, height: 390, phone: true, port: 4393 })
  try {
    for (const [id, g] of Object.entries(await readGrounds(handheld.page)))
      if (g.positionHash !== data[id].positionHash) throw new Error(`${id} differs between phone and desktop`)
  } finally { await handheld.close() }

  for (const [id, g] of Object.entries(data)) {
    const count = g.position.length / 3
    const charts = packCharts(g, 1024)
    if (layout) {
      const old = readFileSync(join(layout, `uv-${id}.bin`))
      if (old.readUInt32LE(4) !== count) throw new Error(`${id}: the old layout has ${old.readUInt32LE(4)} corners, the ground has ${count}`)
      charts.uv = Float32Array.from({ length: count * 2 }, (_, i) => old.readUInt16LE(12 + i * 2) / 65535)
    }
    const color = new Uint8Array(count * 4), normal = new Float32Array(count * 3), moved = Float32Array.from(g.position)
    for (let i = 0; i < count; i++) {
      const n = [0, 1, 2].map((k) => g.face[i * 4 + k] / 127), long = Math.hypot(...n) || 1
      for (let k = 0; k < 3; k++) {
        color[i * 4 + k] = linear(g.paint[i * 4 + k])
        normal[i * 3 + k] = n[k] / long
        // The two sides of a sheet share a plane; part them or they shade each other black.
        if (charts.twoSided[i]) moved[i * 3 + k] += (n[k] / long) * 0.004
      }
      color[i * 4 + 3] = 255
    }
    const split = { solid: [], decal: [], glow: [] }
    for (let t = 0; t < g.index.length; t += 3) {
      const layer = g.paint[g.index[t] * 4 + 3] >> 4
      const kind = layer > 14 ? null : layer > 13 ? 'glow' : charts.decal[g.index[t]] ? 'decal' : 'solid'
      if (kind) split[kind].push(g.index[t], g.index[t + 1], g.index[t + 2])
    }
    const shared = { position: moved, normal, uv: charts.uv, color }
    const { people, crowns } = blockers(g.crowds, g.trees)
    const field = { position: [-7.5, 0, 37.5, 112.5, 0, 37.5, 112.5, 0, -37.5, -7.5, 0, -37.5], normal: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], color: Array(4).fill(id === 'skardu' ? [150, 122, 88, 255] : [38, 74, 20, 255]).flat(), index: [0, 1, 2, 0, 2, 3] }
    writeFileSync(join(out, id + '.glb'), writeGlb({
      solid: { ...shared, index: split.solid }, decal: { ...shared, index: split.decal }, glow: { ...shared, index: split.glow },
      people, crowns, field,
    }))
    writeFileSync(join(out, `uv-${id}.bin`), uvFile(count, g.positionHash, charts.uv))
    const info = {
      ground: id, vertices: count, triangles: g.index.length / 3, positionHash: g.positionHash, charts: charts.count,
      texelsPerMetre: charts.density, filled: charts.filled, decals: split.decal.length / 3, people: g.crowds.length / 4, trees: g.trees.length / 5,
      sun: [-49, 54, 38], lamps: g.lamps,
    }
    writeFileSync(join(out, id + '.json'), JSON.stringify(info))
    console.log(id, JSON.stringify({ ...info, lamps: g.lamps.length / 4 }))
  }
}

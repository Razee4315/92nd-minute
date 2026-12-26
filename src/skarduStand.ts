import * as T from 'three'
import { flagLean, Kit, Layer, makeRandom, mixHex, shadeHex, type P } from './skarduKit'
import { heart, letter, textWidth } from './skarduLetters'
import type { Crowd } from './skarduCrowd'

// The main stand of Shaheen Ground: a limewashed wall, a packed lower terrace,
// eleven stone tiers with the painted section, LONG LIVE PAKISTAN on its green
// band, and the I love SKARDU letters on the plateau with the monument and library.

export const stand = {
  wall: -38.2,
  left: 3,
  right: 102,
  /** The stair divides the bare stone on the left from the painted section. */
  stair: [34.2, 37.6],
  base: 2.45,
  tiers: 11,
  rise: 0.45,
  tread: 0.92,
  front: -41.6,
} as const
const top = stand.base + stand.tiers * stand.rise
const back = stand.front - stand.tiers * stand.tread
export const plateau = top + 1.55
// Middle of the I love SKARDU letters.
const signX = 59.6
const bandZ = back - 1.3
// Face of the freestanding board. Kept just clear of the baked brown backing.
export const skarduScreen = { x: 88.5, y: plateau + 3.4, z: bandZ - 1.48, w: 6.6, h: 2.4 }
// Players come out of a gateway cut through the wall on the halfway line.
const gate = { x: 52.5, half: 2.15, top: 2.95, front: -37.75, back: -41.6 }

const paint = {
  sky: 0x5cc6ea, blue: 0x3f8fd0, deep: 0x2f6fb4, yellow: 0xf3ae1c, orange: 0xec8a2c, red: 0xd4405a,
  purple: 0x7446ab, leaf: 0x3aa65a, teal: 0x2f9f92, pine: 0x17473f, cream: 0xeedfb6, lilac: 0xa88fd4,
  rose: 0xd9707c, mint: 0x8fd0a4,
}
const triangles = [
  paint.leaf, paint.yellow, paint.purple, paint.sky, paint.orange, paint.rose, paint.blue, paint.cream,
  paint.lilac, paint.teal, paint.mint, paint.deep, paint.yellow, paint.sky,
]
const bare = [0xb9a78a, 0xb19f83, 0xc2b195, 0xa99879]
const concrete = 0xb7ab97

/** Colour of a painted riser, or null where the triangle pattern goes. */
function band(row: number, x: number): number | null {
  if (row >= 9) return paint.yellow
  if (row === 1 || row === 2) return row === 1 ? 0x57bfe6 : paint.sky
  if (row === 0) {
    const u = x - stand.stair[1]
    if (u < 1.7) return paint.sky
    if (u < 3.8) return paint.yellow
    if (u < 5.6) return paint.red
    if (u < 7.2) return paint.purple
    return u < 30 ? null : 0x57bfe6
  }
  // Stepped columns of solid colour lean across the middle rows.
  for (const [start, lean, colors] of [
    [62.6, 0.62, [paint.purple, paint.red, paint.yellow, paint.pine]],
    [93.4, 0, [paint.purple, paint.red, paint.yellow, paint.deep]],
  ] as const) {
    const u = x - start + (row - 3) * lean
    if (u >= 0 && u < colors.length * 1.55) return colors[Math.floor(u / 1.55)]
  }
  return row === 3 && x > 80 ? paint.sky : null
}

export function buildStand(kit: Kit, crowd: Crowd) {
  const random = makeRandom(7241)
  const { left, right, stair, base, tiers, rise, tread, front, wall } = stand
  const stone = { layer: Layer.cutstone }
  const white = { layer: Layer.limewash }

  // --- limewashed pitch-side wall, split by the gateway
  const wallHex = 0xf3ecdd
  for (const [x0, x1] of [[left - 2, gate.x - gate.half - 0.55], [gate.x + gate.half + 0.55, right + 2]]) {
    const n = Math.ceil((x1 - x0) / 6)
    for (let i = 0; i < n; i++) {
      const a = x0 + ((x1 - x0) * i) / n, b = x0 + ((x1 - x0) * (i + 1)) / n
      const high = 1.95 + 0.05 * Math.sin(a * 1.7)
      const c = mixHex(wallHex, 0xd9c9ab, random() * 0.14)
      // Dust splashed up from the pitch fades out half a metre above it.
      kit.quad([a, 0, wall], [b, 0, wall], [b, 0.5, wall], [a, 0.5, wall], mixHex(c, 0xa98d6c, 0.55), { ...white, ao: [0.5, 0.9] }, a, 0)
      kit.quad([a, 0.5, wall], [b, 0.5, wall], [b, high, wall], [a, high, wall], c, { ...white, ao: [0.9, 1] }, a, 0.5)
      kit.quad([a, high, wall], [b, high, wall], [b, high, wall - 0.5], [a, high, wall - 0.5], 0xcfc0a4, { layer: Layer.concrete }, a, 0)
      // Lower terrace: three broad steps for the packed standing crowd.
      for (let s = 0; s < 3; s++) {
        const z0 = wall - 0.5 - s * 0.97, y0 = 1.62 + s * 0.27
        kit.quad([a, y0, z0], [b, y0, z0], [b, y0, z0 - 0.97], [a, y0, z0 - 0.97], shadeHex(concrete, 0.8), { layer: Layer.concrete, ao: [0.75, 0.5] }, a, z0)
        if (s) kit.quad([a, y0 - 0.27, z0], [b, y0 - 0.27, z0], [b, y0, z0], [a, y0, z0], 0x9c8c72, { ...stone, ao: [0.5, 0.8] }, a, y0)
      }
    }
  }
  for (const [end, s] of [[left - 2, -1], [right + 2, 1]] as const) {
    const a: P = [end, 0, s < 0 ? front : wall], b: P = [end, 0, s < 0 ? wall : front]
    kit.quad(a, b, [end, 2, b[2]], [end, 2, a[2]], 0xe2d6bf, { ...white, ao: [0.6, 1] })
  }

  // --- gateway
  {
    const { x, half, top: high, front: f, back: b } = gate
    const frame = { ...white, ao: [0.62, 1] as const }
    for (const s of [-1, 1]) {
      const inner = x + s * half, outer = x + s * (half + 0.75)
      kit.box(Math.min(inner, outer), Math.max(inner, outer), 0, high, b, f, wallHex, frame, 'tu' + (s < 0 ? 'r' : 'l'))
      // Dim passage walls, brightest at the mouth.
      const [near, far] = [f, b]
      const dark = 0x9a8f80
      for (let i = 0; i < 3; i++) {
        const z0 = near + ((far - near) * i) / 3, z1 = near + ((far - near) * (i + 1)) / 3
        const k = 0.75 - i * 0.2
        const p: [P, P, P, P] = [[inner, 0, z1], [inner, 0, z0], [inner, high, z0], [inner, high, z1]]
        if (s < 0) kit.quad(p[1], p[0], p[3], p[2], dark, { ...white, ao: [k * 0.7, k], lit: [0, 0] }, z0)
        else kit.quad(p[0], p[1], p[2], p[3], dark, { ...white, ao: [k * 0.7, k], lit: [0, 0] }, z0)
      }
    }
    kit.box(x - half - 0.9, x + half + 0.9, high, high + 0.95, b - 0.3, f + 0.12, 0x12432f, { ao: [0.8, 1] }, '', concrete, Layer.concrete)
    kit.box(x - half - 1, x + half + 1, high + 0.95, high + 1.05, b - 0.3, f + 0.22, 0xf4efe4, {}, '')
    const words = 'SHAHEEN GROUND'
    const size = 0.52
    letter(kit, words, { at: [x - (textWidth(words) * size) / 2, high + 0.22, f + 0.15], right: [1, 0, 0], height: size, color: 0xf6f0e2, steps: 3 })
    // Turquoise doors stand open against the back wall.
    kit.quad([x - half, 0, b + 0.02], [x + half, 0, b + 0.02], [x + half, high, b + 0.02], [x - half, high, b + 0.02], 0x2c2a26, { ao: [0.3, 0.45], lit: [0, 0] })
    for (const s of [-1, 1]) {
      const a = x + s * 0.06, c = x + s * (half - 0.15)
      kit.quad([Math.min(a, c), 0.05, b + 0.06], [Math.max(a, c), 0.05, b + 0.06], [Math.max(a, c), 2.55, b + 0.06], [Math.min(a, c), 2.55, b + 0.06], 0x3aa9b8, { layer: Layer.tin, ao: [0.35, 0.55], lit: [0, 0] })
    }
    kit.quad([x - half, 0.006, f + 0.6], [x + half, 0.006, f + 0.6], [x + half, 0.006, b], [x - half, 0.006, b], 0xa08a6c, { layer: Layer.earth, ao: [0.95, 0.35], lit: [0.9, 0] })
    for (let i = 0; i < 9; i++) crowd.stand(x - half - 0.4 + i * 0.6 + random() * 0.2, high + 1.05, f - 0.35, 0)
    for (let i = 0; i < 8; i++) crowd.stand(x - half - 0.2 + i * 0.62 + random() * 0.2, high + 1.05, f - 1.3, 0)
  }

  // --- tiers. Each row is one long step, coloured in runs.
  const inset = (row: number) => row * 0.62
  for (let row = 0; row < tiers; row++) {
    const y0 = base + row * rise, y1 = y0 + rise
    const z = front - row * tread
    const x0 = left + inset(row), x1 = right - inset(row) * 0.35
    const under: readonly [number, number] = [0.55, 1]
    // Bare stone left of the stair.
    for (let x = x0; x < stair[0] - 0.01;) {
      const e = Math.min(stair[0], x + 4 + random() * 5)
      const c = bare[Math.floor(random() * bare.length)]
      kit.quad([x, y0, z], [e, y0, z], [e, y1, z], [x, y1, z], c, { ...stone, ao: under }, x, y0)
      kit.quad([x, y1, z], [e, y1, z], [e, y1, z - tread], [x, y1, z - tread], mixHex(c, concrete, 0.6), { layer: Layer.concrete, ao: [1, 0.6] }, x, z)
      x = e
    }
    // Painted section, riser by riser.
    const paintRow = { ...white, ao: [0.66, 1.0] as const }
    for (let x: number = stair[1]; x < x1 - 0.01;) {
      const color = band(row, x + 0.02)
      if (color !== null) {
        let e = x + 0.31
        while (e < x1 && band(row, e + 0.02) === color) e += 0.31
        e = Math.min(e, x1)
        kit.quad([x, y0, z], [e, y0, z], [e, y1, z], [x, y1, z], color, paintRow, x, y0)
        kit.quad([x, y1, z], [e, y1, z], [e, y1, z - tread], [x, y1, z - tread], mixHex(concrete, color, 0.42), { layer: Layer.concrete, ao: [1, 0.62] }, x, z)
        x = e
        continue
      }
      const e = Math.min(x + 0.86, x1)
      const m = (x + e) / 2
      const pick = () => triangles[Math.floor(random() * triangles.length)]
      const uv = (px: number, py: number) => [px / 2, -py / 2]
      const up = pick()
      let down = pick()
      if (down === up) down = paint.sky
      // An upright triangle between two hanging halves, as painted.
      kit.triangle([x, y0, z], [e, y0, z], [m, y1, z], up, paintRow, [...uv(x, y0), ...uv(e, y0), ...uv(m, y1)])
      kit.triangle([m, y1, z], [e, y0, z], [e, y1, z], down, paintRow, [...uv(m, y1), ...uv(e, y0), ...uv(e, y1)])
      kit.triangle([x, y0, z], [m, y1, z], [x, y1, z], down, paintRow, [...uv(x, y0), ...uv(m, y1), ...uv(x, y1)])
      kit.quad([x, y1, z], [e, y1, z], [e, y1, z - tread], [x, y1, z - tread], mixHex(concrete, up, 0.3), { layer: Layer.concrete, ao: [1, 0.62] }, x, z)
      x = e
    }
    // Open ends show the stepped side of the stone.
    kit.quad([x0, 0, z - tread], [x0, 0, z], [x0, y1, z], [x0, y1, z - tread], 0xa6957a, { ...stone, ao: [0.6, 1] }, z, 0)
    kit.quad([x1, 0, z], [x1, 0, z - tread], [x1, y1, z - tread], [x1, y1, z], 0xa6957a, { ...stone, ao: [0.5, 0.9] }, -z, 0)
  }

  // --- central stair with rails: two steps for every tier
  const steps = tiers * 2
  for (let i = 0; i < steps; i++) {
    const y0 = base + (i * rise) / 2, y1 = y0 + rise / 2
    const z = front - (i * tread) / 2
    kit.quad([stair[0], y0, z], [stair[1], y0, z], [stair[1], y1, z], [stair[0], y1, z], 0xb8a98e, { layer: Layer.concrete, ao: [0.5, 0.85] }, stair[0], y0)
    kit.quad([stair[0], y1, z], [stair[1], y1, z], [stair[1], y1, z - tread / 2], [stair[0], y1, z - tread / 2], 0xcabda5, { layer: Layer.concrete, ao: [1, 0.75] }, stair[0], z)
  }
  for (const x of [stair[0] - 0.04, stair[1] + 0.04]) {
    const slope = (h: number): [P, P] => [[x, base + h, front], [x, top + h, back]]
    for (const h of [0.95, 0.55]) {
      const [a, b] = slope(h)
      for (const s of [-1, 1])
        kit.quad([a[0] + s * 0.03, a[1], a[2]], [b[0] + s * 0.03, b[1], b[2]], [b[0] + s * 0.03, b[1] + 0.06, b[2]], [a[0] + s * 0.03, a[1] + 0.06, a[2]], 0x7fa9b8, { ao: [0.9, 0.9] })
    }
    for (let i = 0; i <= tiers; i++) {
      const y = base + i * rise, z = front - i * tread + 0.02
      kit.box(x - 0.03, x + 0.03, y, y + 1, z - 0.03, z + 0.03, 0x7fa9b8, {}, 'ub')
    }
  }

  // --- walkway, green band and plateau edge
  const tl = left + inset(tiers), tr = right - inset(tiers) * 0.35
  kit.quad([tl, top, back], [tr, top, back], [tr, top, bandZ], [tl, top, bandZ], concrete, { layer: Layer.concrete, ao: [1, 0.6] }, 0, 0)
  const green = 0x0f4a33
  kit.quad([stair[1] - 1, top, bandZ], [tr, top, bandZ], [tr, plateau, bandZ], [stair[1] - 1, plateau, bandZ], green, { layer: Layer.plaster, ao: [0.7, 1] })
  kit.quad([tl, top, bandZ], [stair[1] - 1, top, bandZ], [stair[1] - 1, plateau - 0.35, bandZ], [tl, plateau - 0.35, bandZ], 0xeae0cb, { ...white, ao: [0.6, 1] }, tl, 0)
  kit.box(tl, stair[1] - 1, plateau - 0.35, plateau, bandZ - 0.4, bandZ + 0.05, 0xf4ecdc, white, 'ub')
  kit.box(stair[1] - 1, tr, plateau - 0.02, plateau + 0.08, bandZ - 0.45, bandZ + 0.06, 0x1a5a40, {}, 'ub')
  const slogan = 'LONG LIVE PAKISTAN'
  const slogH = 1.08
  letter(kit, slogan, { at: [43.6, top + 0.25, bandZ + 0.04], right: [1, 0, 0], height: slogH, color: 0xf3eee0, gap: 0.24, steps: 3, finish: { ao: [0.95, 1] } })
  // The painted crest at the start of the band.
  disc(kit, 41.3, top + 0.78, bandZ + 0.045, 0.52, 0xf3eee0)
  disc(kit, 41.3, top + 0.78, bandZ + 0.06, 0.42, 0x2d7a55)
  star(kit, 41.3, top + 0.78, bandZ + 0.075, 0.3, 0xf3eee0)
  const flagX = 43.6 + textWidth(slogan, 0.24) * slogH + 6
  painted(kit, flagX, top + 0.14, bandZ + 0.05, 1.92, 1.28)

  // --- I love SKARDU, facing the pitch
  const big = 3.15, thick = 0.62
  const z = bandZ - 1.0
  const cream = 0xf7ecd2, edge = 0x9c9484
  const word = textWidth('SKARDU', 0.3) * big
  const heartWide = big * 1.12
  const total = 0.2 * big + 0.9 + heartWide + 0.9 + word
  let pen = signX - total / 2
  letter(kit, 'I', { at: [pen, plateau + 0.08, z], right: [1, 0, 0], height: big, color: cream, side: edge, depth: thick })
  pen += 0.2 * big + 0.9
  heart(kit, [pen + heartWide / 2, plateau + 0.02, z], big * 1.04, thick, 0xe0392b, 0x7e2a22)
  pen += heartWide + 0.9
  letter(kit, 'SKARDU', { at: [pen, plateau + 0.08, z], right: [1, 0, 0], height: big, color: cream, side: edge, depth: thick, gap: 0.3, steps: 6 })
  // Steel props behind each letter.
  for (let x = signX - total / 2 + 0.6; x < signX + total / 2; x += 3.4)
    kit.quad([x, plateau, z - 1.7], [x + 0.08, plateau, z - 1.7], [x + 0.08, plateau + big * 0.72, z], [x, plateau + big * 0.72, z], 0x55524c)

  // --- railings along the plateau
  const rail = (x0: number, x1: number, rz: number, y: number, hex: number) => {
    kit.mesh(x0, rz, x1, rz, y, y + 1.05, true)
    kit.box(x0, x1, y + 1.02, y + 1.1, rz - 0.03, rz + 0.03, hex, {}, 'ub')
    for (let x = x0; x <= x1 + 0.01; x += 3) kit.box(x - 0.05, x + 0.05, y, y + 1.16, rz - 0.05, rz + 0.05, hex, {}, 'ub')
  }
  rail(tl, 40.2, bandZ - 0.2, plateau, 0xd6d2c8)
  rail(signX + total / 2 + 1, tr, bandZ - 0.25, plateau, 0x4c4a45)

  // --- score board on two posts
  kit.box(86.4, 86.6, plateau, plateau + 4.4, z - 0.9, z - 0.7, 0x57534c, {}, 'ub')
  kit.box(90.4, 90.6, plateau, plateau + 4.4, z - 0.9, z - 0.7, 0x57534c, {}, 'ub')
  kit.box(85, 92, plateau + 2, plateau + 4.8, z - 0.72, z - 0.5, 0x6b6456, {}, 'ub', 0x8b8272)
  kit.quad([85.2, plateau + 2.2, z - 0.48], [91.8, plateau + 2.2, z - 0.48], [91.8, plateau + 4.6, z - 0.48], [85.2, plateau + 4.6, z - 0.48], 0x4a4439)

  // --- behind the sign
  const py = plateau
  kit.blockers.push([8.6, 31.4, py + 5.6, -75, -60.5], [34.4, 41.6, py + 9, -66, -60], [64, 78, py + 4, -90, -78])
  obelisk(kit, 38, py, -62.5)
  library(kit, crowd, 20, py, -61)
  pavilion(kit, 33.4, py, -57.6)
  const paving = (x: number, zz: number) => (zz > bandZ - 7 ? 0xbcae95 : mixHex(0xae9a7b, 0x8d8a5e, 0.5 + 0.5 * Math.sin(x * 0.21) * Math.cos(zz * 0.17)))
  kit.ground(tl, tr, -92, bandZ - 0.2, py, 3.2, paving, Layer.earth)
  kit.quad([tl, 0, -92], [tl, 0, bandZ], [tl, py, bandZ], [tl, py, -92], 0xa89a80, { layer: Layer.drystone, ao: [0.6, 1] })
  kit.quad([tr, 0, bandZ], [tr, 0, -92], [tr, py, -92], [tr, py, bandZ], 0xa89a80, { layer: Layer.drystone, ao: [0.6, 1] })

  // --- flags along the plateau
  const pole = (x: number, fz: number, h: number, stripes: [number, number][], emblem = 0) => {
    kit.box(x - 0.045, x + 0.045, py, py + h, fz - 0.045, fz + 0.045, 0xd9d6cc, {}, 'ub')
    kit.cloth([x + 0.05, py + h - 1.45, fz], [1, 0, 0], 2.1, 1.4, stripes, emblem)
  }
  const pakistan: [number, number][] = [[0.25, 0xfbfaf4], [1, 0x01411c]]
  pole(44.4, z - 3, 7.4, pakistan, 0xf6f4ec)
  pole(74.4, z - 3, 7.4, pakistan, 0xf6f4ec)
  pole(5.6 + inset(tiers), z - 0.6, 4.6, [[1, 0xd8382c]])
  pole(32.6, z - 0.6, 4.6, [[1, 0xf2b82e]])
  pole(80.6, z - 0.6, 5, [[1, 0x3f86c4]])
  pole(95.4, z - 0.6, 5, [[1, 0x3e9c5c]])

  // --- people. The lower terrace is packed; the painted tiers keep gaps so the
  // pattern shows, with knots of friends rather than an even scatter.
  const inGate = (x: number, pad = 1.2) => Math.abs(x - gate.x) < gate.half + pad
  for (let s = 0; s < 3; s++) {
    const y = 1.62 + s * 0.27, rowZ = wall - 0.82 - s * 0.97
    for (let x = left - 1.4; x < right + 1.4; x += 0.4 + random() * 0.1) {
      if (inGate(x) || random() < 0.03) continue
      if (s === 0 && random() < 0.4) crowd.sit(x, 1.4, wall + 0.14, 4, 0.98)
      else crowd.stand(x, y, rowZ + random() * 0.3, 0, 0.72 + s * 0.06)
    }
  }
  for (let row = 0; row < tiers; row++) {
    const y = base + row * rise, seat = front - row * tread + 0.3
    const x0 = left + inset(row), x1 = right - inset(row) * 0.35
    for (let x = x0 + 0.4; x < x1 - 0.3; x += 0.45 + random() * 0.12) {
      if (inGate(x, 0.9) && row === 0) continue
      const onStair = x > stair[0] - 0.2 && x < stair[1] + 0.2
      if (onStair) continue
      const nearHorse = row > 2 && row < 8 && Math.abs(x - 18.5) < 3.2
      if (nearHorse) continue
      const painted = x > stair[1]
      const knot = Math.sin(x * 0.31 + row * 0.8) + Math.sin(x * 0.13 - row * 0.45 + 2)
      const density = painted ? (row < 1 ? 0.8 : knot > 0.55 ? 0.6 : knot > -0.4 ? 0.14 : 0.03) * (x < 56 ? 1.25 : 0.72) : 0.9
      // The top rows below the slogan stay nearly empty.
      if (random() > (painted && row > 8 && x < 66 ? 0.05 : density)) continue
      if (random() < 0.9) crowd.sit(x, y, seat - 0.02, 0, 0.9)
      else crowd.stand(x, y + rise, seat - 0.75, 0, 0.92)
    }
  }
  for (let i = 0; i < 13; i++) crowd.stand(stair[0] + 0.5 + random() * 2.5, base + Math.floor(i * 0.85) * rise, front - Math.floor(i * 0.85) * tread + 0.2, 0, 0.95)
  // Top walkway and among the letters.
  for (let x = tl + 1; x < tr - 1; x += 0.62 + random() * 0.7) {
    // Leave the slogan readable.
    if (random() < (x > 42.5 && x < 66 ? 0.03 : 0.5)) crowd.stand(x, top, back - 0.55 - random() * 0.4, 0, 0.9)
  }
  for (let x = tl + 0.6; x < tr - 0.6; x += 0.55 + random() * 0.35) {
    const sign = x > signX - total / 2 - 0.6 && x < signX + total / 2 + 0.6
    if (random() < (sign ? 0.13 : 0.86)) crowd.stand(x, py, sign ? z + 0.72 : bandZ - 0.6 - random() * 0.9, 0, 0.95)
    if (!sign && random() < 0.4) crowd.stand(x + 0.3, py, bandZ - 1.7 - random(), 0, 0.85)
  }
  // The leaping horse, on its pale green plinth among the left tiers.
  const hy = base + 3 * rise, hz = front - 4 * tread
  kit.box(16.9, 20.1, hy, hy + 1.35, hz - 0.8, hz + 0.75, 0xa9d8b4, { layer: Layer.plaster, ao: [0.7, 1] }, 'ub')
  kit.box(16.75, 20.25, hy + 1.35, hy + 1.45, hz - 0.95, hz + 0.9, 0xc9ead0, {}, 'b')
  return { horse: [18.4, hy + 1.4, hz] as P }
}

function disc(kit: Kit, x: number, y: number, z: number, r: number, hex: number) {
  kit.flat(Array.from({ length: 18 }, (_, i) => [Math.cos((i / 18) * Math.PI * 2) * r, Math.sin((i / 18) * Math.PI * 2) * r] as const), [x, y, z], [1, 0, 0], [0, 1, 0], hex)
}
function star(kit: Kit, x: number, y: number, z: number, r: number, hex: number, turn = 0) {
  kit.flat(Array.from({ length: 10 }, (_, i) => {
    const a = turn + (i / 10) * Math.PI * 2 + Math.PI / 2, k = i % 2 ? r * 0.4 : r
    return [Math.cos(a) * k, Math.sin(a) * k] as const
  }), [x, y, z], [1, 0, 0], [0, 1, 0], hex)
}

/** The national flag painted flat on the band. */
function painted(kit: Kit, x: number, y: number, z: number, w: number, h: number) {
  const white = 0xfbfaf4, green = 0x01411c
  kit.quad([x, y, z], [x + w * 0.25, y, z], [x + w * 0.25, y + h, z], [x, y + h, z], white)
  kit.quad([x + w * 0.25, y, z], [x + w, y, z], [x + w, y + h, z], [x + w * 0.25, y + h, z], green)
  // Same construction as the cloth flags in Kit.cloth.
  const cx = x + w * 0.625, cy = y + h / 2, dx = Math.cos(flagLean) * h, dy = Math.sin(flagLean) * h
  disc(kit, cx, cy, z + 0.015, h * 0.3, white)
  disc(kit, cx + dx * 0.1026, cy + dy * 0.1026, z + 0.03, h * 0.275, green)
  star(kit, cx + dx * 0.2, cy + dy * 0.2, z + 0.045, h * 0.1, white, flagLean - Math.PI / 2)
}

/** White tiered monument with the eagle on top. */
function obelisk(kit: Kit, x: number, y: number, z: number) {
  const white = 0xf2ede0, shade = 0xd9d2c1
  const lime = { layer: Layer.limewash, ao: [0.8, 1] as const }
  kit.box(x - 3.4, x + 3.4, y, y + 0.35, z - 3.4, z + 3.4, shade, lime)
  kit.box(x - 2.1, x + 2.1, y + 0.35, y + 3.9, z - 2.1, z + 2.1, white, lime)
  arch(kit, x, y + 0.4, z + 2.12, 1.3, 2.7, 0x4c463e)
  for (const s of [-1, 1]) kit.box(x + s * 2.1 - 0.22, x + s * 2.1 + 0.22, y + 0.35, y + 3.9, z + 1.9, z + 2.25, 0xfbf7ec, lime)
  // Five flared roofs step in towards the shaft.
  let cy = y + 3.9
  for (const [r, h] of [[3.1, 0.5], [2.75, 0.5], [2.4, 0.48], [2.05, 0.46], [1.75, 0.44]]) {
    kit.column(x, z, cy, cy + 0.12, r * 0.96, r, 8, shade, { ao: [0.55, 0.8] }, false, Math.PI / 8)
    kit.column(x, z, cy + 0.12, cy + h, r, r * 0.68, 8, white, { ao: [1, 0.85] }, false, Math.PI / 8)
    cy += h
  }
  kit.column(x, z, cy, cy + 1.3, 1.24, 1.2, 8, white, lime, false, Math.PI / 8)
  cy += 1.3
  kit.column(x, z, cy, cy + 0.22, 1.42, 1.42, 8, white, { ao: [0.7, 1] }, true, Math.PI / 8)
  cy += 0.22
  const courses = 7
  for (let i = 0; i < courses; i++) {
    const r0 = 1.12 - i * 0.082, r1 = r0 - 0.075
    kit.column(x, z, cy, cy + 1.32, r0, r1, 8, i % 2 ? 0xede7d8 : white, lime, false, Math.PI / 8)
    cy += 1.32
  }
  kit.column(x, z, cy, cy + 0.16, 0.72, 0.72, 8, white, { ao: [0.7, 1] }, true, Math.PI / 8)
  kit.column(x, z, cy + 0.16, cy + 0.75, 0.44, 0.2, 8, shade, {}, true)
  cy += 0.75
  const eagle = 0x4a3a2c
  kit.column(x, z, cy, cy + 0.75, 0.16, 0.24, 6, eagle)
  kit.column(x, z + 0.06, cy + 0.72, cy + 1.02, 0.2, 0.06, 6, 0x5a4a38, {}, true)
  for (const s of [-1, 1]) {
    const w: P[] = [[x + s * 0.1, cy + 0.4, z], [x + s * 0.95, cy + 0.82, z - 0.1], [x + s * 1.75, cy + 0.72, z - 0.2], [x + s * 0.12, cy + 0.72, z]]
    kit.triangle(w[0], w[1], w[3], eagle); kit.triangle(w[0], w[3], w[1], eagle)
    kit.triangle(w[0], w[2], w[1], eagle); kit.triangle(w[0], w[1], w[2], eagle)
  }
}

function arch(kit: Kit, x: number, y: number, z: number, w: number, h: number, hex: number) {
  // Pointed, as on every public building in Skardu.
  const pts: [number, number][] = [[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.62], [w * 0.36, h * 0.8], [w * 0.16, h * 0.93], [0, h], [-w * 0.16, h * 0.93], [-w * 0.36, h * 0.8], [-w / 2, h * 0.62]]
  kit.flat(pts, [x, y, z], [1, 0, 0], [0, 1, 0], hex, { ao: [0.8, 0.7], lit: [0.5, 0.2] })
}

function library(kit: Kit, crowd: Crowd, x: number, y: number, z: number) {
  const stone = { layer: Layer.cutstone, ao: [0.75, 0.95] as const }
  const grey = 0x9a998c, cream = 0xeedcb8, pale = 0xe4ddcd
  const half = 10.6, deep = 12, floor = y + 0.75, eave = floor + 4.1
  // Pale marble steps run across the front.
  for (let i = 0; i < 4; i++)
    kit.box(x - half - 0.6, x + half + 0.6, y + i * 0.1875, y + (i + 1) * 0.1875, z - 2.2, z + 1.5 - i * 0.42, pale, { ao: [0.7, 1] }, 'ub')
  // Wings step forward to the columns, the middle sits back under the verandah.
  for (const s of [-1, 1]) {
    const a = x + s * 5.3, b = x + s * half
    const x0 = Math.min(a, b), x1 = Math.max(a, b)
    kit.box(x0, x1, floor, eave, z - deep, z - 0.4, grey, stone, 'utb')
    for (let i = 0; i < 3; i++) {
      const cx = x0 + 0.95 + i * 1.7
      arch(kit, cx, floor + 0.75, z - 0.37, 1.32, 2.6, 0xf4ead2)
      arch(kit, cx, floor + 0.86, z - 0.34, 1.04, 2.36, 0x33404a)
      kit.box(cx - 0.03, cx + 0.03, floor + 0.86, floor + 3.1, z - 0.34, z - 0.31, 0xf4ead2, {}, 'utb')
    }
    kit.box(x0, x1, floor + 0.5, floor + 0.66, z - 0.4, z - 0.3, cream, {}, 'ub')
  }
  kit.quad([x - 5.3, floor, z - 3], [x + 5.3, floor, z - 3], [x + 5.3, eave, z - 3], [x - 5.3, eave, z - 3], cream, { layer: Layer.plaster, ao: [0.6, 0.5], lit: [0.8, 0] })
  for (const s of [-1, 1]) {
    kit.box(x + s * 3.4 - 1, x + s * 3.4 + 1, floor + 0.9, floor + 2.9, z - 2.98, z - 2.93, 0xf3efe6, { ao: [0.7, 0.6] }, 'utb')
    kit.box(x + s * 3.4 - 0.9, x + s * 3.4 + 0.9, floor + 1, floor + 2.8, z - 2.92, z - 2.9, 0x3e4b55, {}, 'utb')
  }
  kit.box(x - 0.9, x + 0.9, floor, floor + 2.7, z - 2.98, z - 2.9, 0xf3efe6, {}, 'utb')
  kit.box(x - 0.75, x + 0.75, floor, floor + 2.5, z - 2.89, z - 2.86, 0x2d2b29, {}, 'utb')
  kit.quad([x - half, floor, z + 0.24], [x + half, floor, z + 0.24], [x + half, floor, z - 3], [x - half, floor, z - 3], pale, { ao: [1, 0.55], lit: [1, 0.2] })
  for (let i = 0; i < 8; i++) kit.column(x - half + 0.45 + (i * (half * 2 - 0.9)) / 7, z + 0.02, floor, eave, 0.21, 0.19, 10, cream, { ao: [0.85, 0.8] })
  // Fascia with the name, then the low hipped tin roof.
  kit.box(x - half - 0.7, x + half + 0.7, eave, eave + 0.72, z - deep - 0.5, z + 0.45, cream, { layer: Layer.plaster, ao: [0.75, 1] }, 't')
  const name = 'MUNICIPAL LIBRARY SKARDU'
  letter(kit, name, { at: [x - (textWidth(name) * 0.46) / 2, eave + 0.14, z + 0.49], right: [1, 0, 0], height: 0.46, color: 0x2a2520, steps: 3 })
  const r0 = eave + 0.72, r1 = r0 + 1.75
  const L = x - half - 1.1, R = x + half + 1.1, F = z + 0.95, B = z - deep - 0.9, M = (F + B) / 2, run = 6
  const tin = { layer: Layer.tin, ao: [1, 1] as const }
  const roof = 0xaeb6b8
  kit.box(L, R, r0 - 0.1, r0, B, F, 0x8b9294, {}, 't')
  kit.quad([L, r0, F], [R, r0, F], [R - run, r1, M], [L + run, r1, M], roof, tin)
  kit.quad([R, r0, B], [L, r0, B], [L + run, r1, M], [R - run, r1, M], roof, tin)
  kit.triangle([L, r0, B], [L, r0, F], [L + run, r1, M], roof, tin, [0, 0, 5.6, 0, 2.8, 2.6])
  kit.triangle([R, r0, F], [R, r0, B], [R - run, r1, M], roof, tin, [0, 0, 5.6, 0, 2.8, 2.6])
  for (let i = 0; i < 9; i++) crowd.stand(x - 7.6 + i * 1.9, floor, z - 0.9 - (i % 3) * 0.4, 0, 0.75)
}

/** The little shelter with the red tin roof. */
function pavilion(kit: Kit, x: number, y: number, z: number) {
  const red = 0xd0452f
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    kit.box(x + sx * 1.6 - 0.09, x + sx * 1.6 + 0.09, y, y + 2.7, z + sz * 1.3 - 0.09, z + sz * 1.3 + 0.09, 0x6d3b2a, {}, 'u')
  kit.box(x - 1.65, x + 1.65, y, y + 0.9, z - 1.35, z - 1.25, 0xb5502f, {}, 'u')
  const e = 2.3, h = y + 2.7, f = 1.9
  const tin = { layer: Layer.tin }
  kit.quad([x - e, h, z + f], [x + e, h, z + f], [x + e, h + 1, z], [x - e, h + 1, z], red, tin)
  kit.quad([x + e, h, z - f], [x - e, h, z - f], [x - e, h + 1, z], [x + e, h + 1, z], red, tin)
  kit.triangle([x - e, h, z - f], [x - e, h, z + f], [x - e, h + 1, z], 0xb23a28)
  kit.triangle([x + e, h, z + f], [x + e, h, z - f], [x + e, h + 1, z], 0xb23a28)
}

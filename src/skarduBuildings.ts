import { facades, Kit, Layer, makeRandom, mixHex, shadeHex, type P } from './skarduKit'
import { letter } from './skarduLetters'
import type { Crowd } from './skarduCrowd'
import type { Cutouts } from './skarduTrees'

// The near side, both ends and the town around the ground.

type House = {
  y?: number
  /** Quarter turns: the front looks to +z, +x, -z or -x. */
  turn?: 0 | 1 | 2 | 3
  hex: number
  layer?: number
  trim?: number
  storeys?: number
  roof?: number
  shutters?: boolean
  people?: number
  tank?: boolean
}
const facingOf = [0, 2, 1, 3]

/** A flat-roofed or tin-roofed town block, about sixty triangles. */
export function house(kit: Kit, crowd: Crowd | null, random: () => number, x: number, z: number, w: number, d: number, h: number, o: House) {
  const { y = 0, turn = 0, hex, layer = Layer.plaster, trim = 0xe7dfcf, storeys = Math.max(1, Math.round(h / 3.3)), roof, shutters, people = 0, tank } = o
  const wall = { layer, ao: [0.62, 1] as const }
  const side = turn % 2 ? [d, w] : [w, d]
  kit.blockers.push([x - side[0] / 2, x + side[0] / 2, y + h, z - side[1] / 2, z + side[1] / 2])
  kit.local(x, y, z, (turn * Math.PI) / 2, () => {
    const l = -w / 2, r = w / 2, f = d / 2, b = -d / 2
    kit.box(l, r, 0, h, b, f, hex, wall, 'ut')
    const floor = h / storeys
    for (let s = 0; s < storeys; s++) {
      const y0 = s * floor
      if (s) kit.box(l - 0.12, r + 0.12, y0 - 0.1, y0 + 0.08, b - 0.1, f + 0.16, trim, { ao: [0.75, 1] }, 'b')
      const n = Math.max(1, Math.floor(w / 2.9))
      for (let i = 0; i < n; i++) {
        const cx = l + ((i + 0.5) * w) / n
        const shop = s === 0 && shutters
        const door = s === 0 && !shutters && i === Math.floor(n / 2)
        const ww = shop ? (w / n) * 0.78 : door ? 1.1 : 1.5, y1 = y0 + (shop || door ? 0.08 : 0.95), y2 = y0 + (shop || door ? 2.45 : 2.35)
        kit.quad([cx - ww / 2 - 0.12, y1 - 0.08, f + 0.02], [cx + ww / 2 + 0.12, y1 - 0.08, f + 0.02], [cx + ww / 2 + 0.12, y2 + 0.12, f + 0.02], [cx - ww / 2 - 0.12, y2 + 0.12, f + 0.02], shop ? shadeHex(trim, 0.8) : mixHex(trim, 0x6d4630, 0.55))
        const glass = shop ? [0x8f9aa0, 0x5f8f96, 0xa58a5c][i % 3] : door ? 0x5a3d2b : [0x33414b, 0x2b333a, 0x47555c][Math.floor(random() * 3)]
        // Every house has its own kind of window, and now and then one that was replaced.
        const kind = Math.abs(Math.floor(x * 3 + z * 5)) + (glass === 0x47555c ? 1 : 0)
        const at = [[cx - ww / 2, y1, f + 0.04], [cx + ww / 2, y1, f + 0.04], [cx + ww / 2, y2, f + 0.04], [cx - ww / 2, y2, f + 0.04]] as const
        if (facades()) kit.panel(...at, shop || door ? Layer.door : Layer.window, shop ? 2 + ((i + kind) % 2) : door ? kind % 2 : kind % 4)
        else kit.quad(...at, glass, shop ? { layer: Layer.tin, ao: [0.8, 0.9] } : { ao: [1, 0.7] })
        if (!shop && !door) for (const m of [-0.25, 0.25])
          if (facades()) kit.panel([cx + m - 0.04, y1, f + 0.05], [cx + m + 0.04, y1, f + 0.05], [cx + m + 0.04, y2, f + 0.05], [cx + m - 0.04, y2, f + 0.05], Layer.window, kind % 4, [(m - 0.04) / ww + 0.5, 0, (m + 0.04) / ww + 0.5, 1])
          else kit.quad([cx + m - 0.04, y1, f + 0.05], [cx + m + 0.04, y1, f + 0.05], [cx + m + 0.04, y2, f + 0.05], [cx + m - 0.04, y2, f + 0.05], mixHex(trim, 0x6d4630, 0.4))
      }
      for (const [px, sign] of [[l, -1], [r, 1]] as const) {
        if (d < 5) continue
        const cz = (random() - 0.5) * d * 0.4
        const q: P[] = [[px + sign * 0.03, y0 + 0.95, cz - 0.7], [px + sign * 0.03, y0 + 0.95, cz + 0.7], [px + sign * 0.03, y0 + 2.3, cz + 0.7], [px + sign * 0.03, y0 + 2.3, cz - 0.7]]
        const side = sign < 0 ? [q[0], q[1], q[2], q[3]] as const : [q[1], q[0], q[3], q[2]] as const
        if (facades()) kit.panel(...side, Layer.window, Math.abs(Math.floor(x * 3 + z * 5)) % 4)
        else kit.quad(...side, 0x343f47)
      }
    }
    if (roof !== undefined) {
      const e = 0.55, rise = Math.min(1.7, d * 0.2)
      const tin = { layer: Layer.tin }
      kit.quad([l - e, h, f + e], [r + e, h, f + e], [r + e, h + rise, 0], [l - e, h + rise, 0], roof, tin)
      kit.quad([r + e, h, b - e], [l - e, h, b - e], [l - e, h + rise, 0], [r + e, h + rise, 0], roof, tin)
      kit.triangle([l, h, b], [l, h, f], [l, h + rise, 0], shadeHex(hex, 0.9), { layer })
      kit.triangle([r, h, f], [r, h, b], [r, h + rise, 0], shadeHex(hex, 0.9), { layer })
      return
    }
    kit.quad([l, h, f], [r, h, f], [r, h, b], [l, h, b], 0xb9b0a0, { layer: Layer.concrete }, x, z)
    const rim = 0.55
    kit.box(l - 0.15, r + 0.15, h - 0.12, h + rim, f - 0.12, f + 0.15, trim, { layer: Layer.plaster, ao: [0.8, 1] }, '')
    kit.box(l - 0.15, l + 0.1, h - 0.12, h + rim, b, f - 0.12, trim, { layer: Layer.plaster, ao: [0.8, 1] }, 'f')
    kit.box(r - 0.1, r + 0.15, h - 0.12, h + rim, b, f - 0.12, trim, { layer: Layer.plaster, ao: [0.8, 1] }, 'f')
    kit.box(l, r, h - 0.12, h + rim, b, b + 0.2, trim, { layer: Layer.plaster, ao: [0.8, 1] }, '')
    if (tank) {
      kit.box(l + 0.8, l + 3.4, h, h + 2.3, b + 0.6, b + 3, shadeHex(hex, 1.05), { layer: Layer.plaster, ao: [0.7, 1] })
      kit.column(l + 2.1, b + 1.8, h + 2.3, h + 3.4, 0.62, 0.62, 10, 0x2f6ea8, {}, true)
    }
  })
  const f = facingOf[turn], out = d / 2 - 0.75
  if (crowd) for (let i = 0; i < people; i++) {
    const along = (random() - 0.5) * (w - 1.4)
    const px = turn === 0 ? x + along : turn === 2 ? x - along : turn === 1 ? x + out : x - out
    const pz = turn === 0 ? z + out : turn === 2 ? z - out : turn === 1 ? z - along : z + along
    crowd.stand(px, y + h, pz, f, 1)
  }
}

function car(kit: Kit, x: number, z: number, turn: number, hex: number) {
  kit.blockers.push([x - 2, x + 2, 1.2, z - 1.6, z + 1.6])
  kit.local(x, 0.02, z, turn, () => {
    kit.box(-2.1, 2.1, 0.32, 0.92, -0.85, 0.85, hex, { ao: [0.6, 1] })
    kit.box(-1.25, 0.95, 0.92, 1.42, -0.74, 0.74, 0x2e373d, { ao: [0.8, 1] }, 'u', hex)
    for (const wx of [-1.35, 1.35]) kit.box(wx - 0.32, wx + 0.32, 0, 0.6, -0.88, 0.88, 0x1c1b1a, {}, 'ut')
  })
}

function pylon(kit: Kit, x: number, y: number, z: number, h: number) {
  const steel = 0x5f5a53
  kit.box(x - 0.09, x + 0.09, y, y + h, z - 0.09, z + 0.09, steel, {}, 'u')
  for (const k of [0.82, 0.92]) kit.box(x - 0.9, x + 0.9, y + h * k, y + h * k + 0.08, z - 0.05, z + 0.05, steel)
}

export function buildTown(kit: Kit, crowd: Crowd, cuts: Cutouts, fence: Kit) {
  const random = makeRandom(3307)

  // ------------------------------------------------ near side: broad pale steps
  const kerb = 38.25, rise = 0.33, tread = 1.28, rows = 8, y0 = 0.5
  const pale = 0xcfc4b0
  const L = -5, R = 110
  kit.quad([R, 0, kerb], [L, 0, kerb], [L, y0, kerb], [R, y0, kerb], 0xe9dfca, { layer: Layer.limewash, ao: [0.55, 1], lit: [0.2, 0.2] })
  kit.quad([L, y0, kerb + 0.45], [R, y0, kerb + 0.45], [R, y0, kerb], [L, y0, kerb], 0xe6dcc8, { layer: Layer.concrete })
  for (let i = 0; i < rows; i++) {
    const a = y0 + i * rise, b = a + rise, z = kerb + 0.45 + i * tread
    for (let k = 0; k < 9; k++) {
      const x0 = L + ((R - L) * k) / 9, x1 = L + ((R - L) * (k + 1)) / 9
      const c = mixHex(pale, 0xb9aa91, random() * 0.6)
      kit.quad([x1, a, z], [x0, a, z], [x0, b, z], [x1, b, z], shadeHex(c, 0.92), { layer: Layer.concrete, ao: [0.6, 1] }, -x1, 0)
      kit.quad([x0, b, z + tread], [x1, b, z + tread], [x1, b, z], [x0, b, z], c, { layer: Layer.concrete, ao: [0.8, 1] }, x0, -z)
    }
  }
  const high = y0 + rows * rise, zEnd = kerb + 0.45 + rows * tread
  // Walkway, then the terrace drops to a street at the same height as the steps.
  kit.ground(-60, 165, zEnd, 112, high - 0.01, 5, (x, z) => (z < zEnd + 5 ? pale : mixHex(0xa9967a, 0x8f8770, 0.5 + 0.5 * Math.sin(x * 0.09 + z * 0.13))), Layer.earth)
  for (const [x, s] of [[L, -1], [R, 1]] as const) {
    for (let i = 0; i < rows; i++) {
      const z = kerb + 0.45 + i * tread, b = y0 + (i + 1) * rise
      const q: P[] = [[x, 0, z], [x, 0, z + tread], [x, b, z + tread], [x, b, z]]
      if (s < 0) kit.quad(q[0], q[1], q[2], q[3], 0xb5a78f, { layer: Layer.cutstone, ao: [0.6, 1] })
      else kit.quad(q[1], q[0], q[3], q[2], 0xb5a78f, { layer: Layer.cutstone, ao: [0.6, 1] })
    }
  }
  kit.quad([-60, 0, zEnd], [L, 0, zEnd], [L, high, zEnd], [-60, high, zEnd], 0xb3a58c, { layer: Layer.drystone, ao: [0.6, 1] })
  kit.quad([L, 0, zEnd], [-60, 0, zEnd], [-60, high, zEnd], [L, high, zEnd], 0xb3a58c, { layer: Layer.drystone, ao: [0.6, 1] })
  kit.quad([165, 0, zEnd], [R, 0, zEnd], [R, high, zEnd], [165, high, zEnd], 0xb3a58c, { layer: Layer.drystone, ao: [0.6, 1] })
  // The broad aisles stay open; people gather between them.
  for (let i = 0; i < rows; i++) {
    const b = y0 + (i + 1) * rise, z = kerb + 0.45 + i * tread
    for (let x = L + 0.7; x < R - 0.5; x += 0.48 + random() * 0.26) {
      const aisle = Math.abs(((x + 200) % 28.7) - 14) < 1.3
      const knot = Math.sin(x * 0.27 + i * 1.3) + Math.sin(x * 0.11 + i * 0.4)
      if (aisle || random() > (knot > 0.2 ? 0.86 : 0.5)) continue
      if (random() < 0.72) crowd.sit(x, b - rise, z - 0.22, 1, 0.95)
      else crowd.stand(x, b, z + 0.5 + random() * 0.4, 1, 0.95)
    }
  }
  for (let i = 0; i < 130; i++) crowd.stand(L + 2 + random() * (R - L - 4), high, zEnd + 0.5 + random() * 2.6, 1, 0.95)

  // The tall block, plastered like its neighbours. It used to be bright green, which looked
  // like a texture that had failed to load.
  {
    const x = 84, z = 78, w = 18, d = 15, h = 13.2, y = high
    const plaster = 0xe2d6bd, dark = 0x2f3a33
    kit.blockers.push([x - w / 2, x + w / 2, y + h, z - d / 2, z + d / 2])
    kit.local(x, y, z, Math.PI, () => {
      const l = -w / 2, r = w / 2, f = d / 2, b = -d / 2
      kit.box(l, r, 0, h, b, f, plaster, { layer: Layer.plaster, ao: [0.7, 1] }, 'u', 0xc9c4b8, Layer.concrete)
      for (let s = 0; s < 4; s++) {
        const y1 = s * 3.3
        kit.box(l - 0.3, r + 0.3, y1 + 2.95, y1 + 3.3, b - 0.1, f + 0.55, 0xdaf3cf, { ao: [0.6, 1] })
        for (let i = 0; i < 5; i++) {
          const cx = l + 1.9 + i * 3.55
          kit.quad([cx - 1.25, y1 + 0.5, f + 0.03], [cx + 1.25, y1 + 0.5, f + 0.03], [cx + 1.25, y1 + 2.75, f + 0.03], [cx - 1.25, y1 + 2.75, f + 0.03], i % 2 ? 0xb98d62 : dark, { ao: [0.9, 0.65] })
          const pane = [[cx - 0.95, y1 + 0.8, f + 0.05], [cx + 0.95, y1 + 0.8, f + 0.05], [cx + 0.95, y1 + 2.6, f + 0.05], [cx - 0.95, y1 + 2.6, f + 0.05]] as const
          if (facades()) kit.panel(...pane, Layer.window, (i * 3 + s) % 5 === 0 ? 0 : 1)
          else kit.quad(...pane, 0x33444a, { ao: [1, 0.7] })
        }
        for (const s2 of [-1, 1]) for (let i = 0; i < 3; i++) {
          const cz = b + 2.6 + i * 4.6, px = s2 * (w / 2 + 0.03)
          const q: P[] = [[px, y1 + 0.8, cz - 1], [px, y1 + 0.8, cz + 1], [px, y1 + 2.6, cz + 1], [px, y1 + 2.6, cz - 1]]
          const side = s2 < 0 ? [q[0], q[1], q[2], q[3]] as const : [q[1], q[0], q[3], q[2]] as const
          if (facades()) kit.panel(...side, Layer.window, 1)
          else kit.quad(...side, 0x33444a)
        }
      }
      kit.box(-3, 2, h, h + 2.6, b + 1, b + 6, 0xd4cfc3, { layer: Layer.plaster, ao: [0.7, 1] })
      kit.box(l, r, h, h + 0.8, f - 0.2, f, 0xcfc2a8, {}, 'u')
    })
    for (let i = 0; i < 16; i++) crowd.stand(x - w / 2 + 1 + random() * (w - 2), y + h, z - d / 2 + 0.7, 1)
  }
  const near: [number, number, number, number, number, House][] = [
    [-34, 80, 16, 11, 6.6, { hex: 0xd8c9ab, shutters: true, tank: true }],
    [-12, 77, 17, 10, 7, { hex: 0xefe7d6, shutters: true, people: 7 }],
    [8, 80, 15, 12, 4.2, { hex: 0xa79c8a, layer: Layer.cutstone, roof: 0xa9b1b4 }],
    [26, 77, 16, 10, 9.8, { hex: 0xb8d6d6, trim: 0xf3efe6, tank: true, people: 9 }],
    [44.5, 79, 15, 11, 6.6, { hex: 0xe8c79c, shutters: true, people: 6 }],
    [62, 81, 15, 12, 4.4, { hex: 0xe9e1d0, roof: 0xc4452f }],
    [108, 79, 20, 12, 6.8, { hex: 0xc7bca8, layer: Layer.cutstone, shutters: true, tank: true, people: 8 }],
    [131, 82, 17, 12, 4.4, { hex: 0xdcd3bf, roof: 0x6fa0b4 }],
  ]
  for (const [x, z, w, d, h, o] of near) house(kit, crowd, random, x, z, w, d, h, { y: high, turn: 2, ...o })
  for (const x of [2, 36, 70, 121]) pylon(kit, x, high, 68, 9)

  // ------------------------------------------------ left end: the lettered wall
  const wx = -8.4
  const whiteWall = { layer: Layer.limewash }
  for (let i = 0; i < 14; i++) {
    const z0 = 38.2 - (i * 78) / 14, z1 = 38.2 - ((i + 1) * 78) / 14
    const c = mixHex(0xf3ecdd, 0xdccdb0, random() * 0.16)
    const h = 2.45
    kit.quad([wx, 0, z0], [wx, 0, z1], [wx, 0.5, z1], [wx, 0.5, z0], mixHex(c, 0xa98d6c, 0.5), { ...whiteWall, ao: [0.5, 0.9] }, -z0, 0)
    kit.quad([wx, 0.5, z0], [wx, 0.5, z1], [wx, h, z1], [wx, h, z0], c, { ...whiteWall, ao: [0.92, 1] }, -z0, 0.5)
    kit.quad([wx - 0.4, h, z0], [wx, h, z0], [wx, h, z1], [wx - 0.4, h, z1], 0xd8ccb4, { layer: Layer.concrete })
  }
  const cup = 'UNITY FOOTBALL TOURNAMENT'
  const size = 0.98
  letter(kit, cup, { at: [wx + 0.03, 0.92, -9.5], right: [0, 0, -1], height: size, color: 0x5a1f1c, gap: 0.17, steps: 3 })
  letter(kit, 'SKARDU', { at: [wx + 0.03, 0.85, 26], right: [0, 0, -1], height: 1.1, color: 0x1d6f7d, steps: 3 })
  for (let row = 0; row < 3; row++) {
    const x = wx - 0.9 - row * 0.9, y = 1.15 + row * 0.22
    kit.box(x - 0.45, x + 0.45, 0, y, -39.5, 38, 0x9f8d72, { layer: Layer.earth, ao: [0.5, 0.8] }, 'ulbr')
    for (let z = -39; z < 37; z += 0.46 + random() * 0.14) if (random() < 0.88) crowd.stand(x + random() * 0.3, y, z, 2, 0.9)
  }
  const west: [number, number, number, number, number, House][] = [
    [-23, 24, 16, 9, 4.2, { hex: 0xf0e8d8, people: 9 }],
    [-25, 6, 17, 10, 4.4, { hex: 0xa99e8c, layer: Layer.cutstone, people: 8, trim: 0xd8cfbd }],
    [-24, -13, 15, 9, 7, { hex: 0xd9e4e2, trim: 0xf7f3ea, people: 8, tank: true }],
    [-27, -31, 14, 10, 4.2, { hex: 0xcdbf9f, roof: 0xb9c0c2 }],
    [-46, 14, 17, 12, 6.8, { hex: 0xe5cfa7, roof: 0xc4452f }],
    [-48, -8, 16, 12, 7, { hex: 0xb6cfae, trim: 0xf2eee2, tank: true }],
    [-45, -34, 15, 11, 4.4, { hex: 0xefe8da, roof: 0x9fb0b6 }],
  ]
  for (const [x, z, w, d, h, o] of west) house(kit, crowd, random, x, z, w, d, h, { turn: 1, ...o })

  // ------------------------------------------------ right end: chain-link fence
  const fx = 113.2, fh = 4.5
  kit.box(fx - 0.18, fx + 0.18, 0, 0.42, -44, 38, 0xd9cdb6, { layer: Layer.limewash, ao: [0.55, 1] })
  for (let z = -44; z <= 38.1; z += 4.1) {
    fence.box(fx - 0.05, fx + 0.05, 0.4, fh + 0.1, z - 0.05, z + 0.05, 0x77756f, {}, 'u')
    if (z < 37) fence.mesh(fx, z, fx, z + 4.1, 0.42, fh)
  }
  for (const y of [0.5, 2.4, fh]) fence.box(fx - 0.035, fx + 0.035, y - 0.035, y + 0.035, -44, 38, 0x82807a, {}, 'fb')
  for (let row = 0; row < 6; row++) {
    const x = fx + 1.1 + row * 0.95, y = row * 0.24
    kit.box(x - 0.45, x + 0.5, 0, y + 0.02, -44, 38, 0xa8967a, { layer: Layer.earth, ao: [0.5, 0.8] }, 'ubfr')
    for (let z = -43; z < 37; z += 0.46 + random() * 0.18) {
      if (random() > 0.86) continue
      if (row < 2 && random() < 0.75) crowd.sit(x + 0.2, y, z, 3, 0.92)
      else crowd.stand(x + random() * 0.4, y, z, 3, 0.86)
    }
  }
  const east: [number, number, number, number, number, House][] = [
    [139, -30, 13, 10, 9.6, { hex: 0xe9dfca, tank: true, trim: 0xf6f1e6 }],
    [141, 20, 15, 10, 4.4, { hex: 0xc4b699, layer: Layer.cutstone, roof: 0x9aa8ab }],
    [160, -6, 18, 12, 6.8, { hex: 0xe3b98a, roof: 0xb9c0c2 }],
  ]
  for (const [x, z, w, d, h, o] of east) house(kit, crowd, random, x, z, w, d, h, { turn: 3, ...o })
  for (const z of [-34, -20, -6, 8, 22, 33]) cuts.add('broadleaf', 124 + random() * 5, 0, z, 12.5 + random() * 3.5, 0xb4bcaa, undefined, random() < 0.5, 0.6)

  // ------------------------------------------------ far corners
  // White canopy and parked cars at the road by the left end of the stand.
  {
    const x = -4.5, z = -50
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(x + sx * 2.6 - 0.07, x + sx * 2.6 + 0.07, 0, 2.9, z + sz * 2.6 - 0.07, z + sz * 2.6 + 0.07, 0xf2eee4, {}, 'u')
    const top: P = [x, 4.6, z], e = 3.1
    const c: P[] = [[x - e, 2.9, z + e], [x + e, 2.9, z + e], [x + e, 2.9, z - e], [x - e, 2.9, z - e]]
    for (let i = 0; i < 4; i++) kit.triangle(c[i], c[(i + 1) % 4], top, 0xf5f2ea)
  }
  car(kit, -10, -46, 0.3, 0x2c5a63); car(kit, -13.5, -52, 1.2, 0xe9e6de); car(kit, 107, -48, 0.1, 0xf0ede4); car(kit, 108, -53, 0.2, 0x8f2f2a)
  const corner: [number, number, number, number, number, House][] = [
    [-22, -62, 14, 10, 4.2, { hex: 0xefe7d6, roof: 0xc4452f }],
    [116, -64, 16, 11, 6.8, { hex: 0xe4ecec, trim: 0xf6f3ec, shutters: true, people: 5, tank: true }],
    [133, -70, 15, 11, 4.4, { hex: 0xa99e8c, layer: Layer.cutstone, shutters: true }],
    [150, -66, 15, 11, 7, { hex: 0xe9d3ae, roof: 0xc4452f }],
  ]
  for (const [x, z, w, d, h, o] of corner) house(kit, crowd, random, x, z, w, d, h, o)
  pylon(kit, 105.5, 0, -56, 10); pylon(kit, -16, 0, -58, 10)

  // ------------------------------------------------ groves and distant streets
  const leafy = (tint = 0xd8dccb) => shadeHex(tint, 0.86 + random() * 0.22)
  const tree = (x: number, z: number, y = 0, gold = 0.16) => {
    const r = random()
    const cut = r < gold ? 'gold' : r < 0.62 ? 'poplar' : 'clump'
    cuts.add(cut, x, y, z, 12 + random() * 8, leafy(), undefined, random() < 0.5)
  }
  // Tall poplars frame the sign. The gap between them keeps the gorge in view.
  for (const [x, z] of [[84, -97], [88, -101], [92.5, -96], [97, -100], [101, -95], [105, -99], [110, -94], [115, -90], [121, -97], [127, -92], [134, -98], [141, -94], [149, -99], [158, -93], [166, -100], [2, -97], [-3, -94], [-9, -98], [-15, -92], [-21, -96], [-28, -90], [-36, -97], [-44, -91], [-53, -96], [-62, -90], [9, -99]]) tree(x, z)
  for (const [x, z] of [[77, -84], [81.5, -80], [96, -83], [99, -73], [90, -88], [33.5, -86]]) cuts.add('apricot', x, 9, z, 4.6 + random() * 1.8, leafy(0xcfd2be), undefined, random() < 0.5, 0.6)
  // A clipped hedge behind the letters gives them a dark ground to stand out on.
  for (let x = 43; x < 77; x += 2.7 + random()) cuts.add('broadleaf', x, 9, -65.5 - random() * 2, 3.3 + random() * 0.9, 0x86917c, undefined, random() < 0.5, 0.3)
  for (const [x, z] of [[-12, -70], [-18, -76], [-34, -72], [-30, -52], [-40, -50], [118, -78], [126, -82], [143, -80]]) cuts.add('broadleaf', x, 0, z, 9 + random() * 4, 0xa9b29c, undefined, random() < 0.5, 0.6)
  for (let i = 0; i < 15; i++) tree(-36 - random() * 34, -44 + i * 7.5 + random() * 4)
  for (let i = 0; i < 16; i++) tree(134 + random() * 34, -50 + i * 7 + random() * 4)
  for (let i = 0; i < 20; i++) tree(-50 + i * 11 + random() * 5, 92 + random() * 16, 2)
  const street: [number, number, number, number, readonly [number, number], boolean][] = [
    [-52, -118, 0, 23, [1, 0], false], [20, -132, 0, 23, [1, 0], true], [118, -122, 0, 23, [1, 0], false], [186, -116, 0, 23, [1, 0], true],
    [-88, -66, 0, 23, [0, -1], true], [-92, 4, 0, 23, [0, -1], false], [-88, 74, 0, 23, [0, -1], true],
    [196, -56, 0, 23, [0, 1], false], [198, 14, 0, 23, [0, 1], true], [192, 84, 0, 23, [0, 1], false],
    [-42, 124, 2, 23, [-1, 0], false], [30, 128, 2, 23, [-1, 0], true], [102, 124, 2, 23, [-1, 0], false], [172, 126, 2, 23, [-1, 0], true],
  ]
  for (const [x, z, y, h, along, flip] of street) cuts.add('town', x, y, z, h, 0xdcd6ca, along, flip)

  // ------------------------------------------------ open ground around it all
  kit.shades.push(...cuts.shades)
  apron(kit, (x, z) => {
    const far = Math.max(Math.abs(x - 52.5) - 66, Math.abs(z) - 44, 0)
    const field = 0.5 + 0.5 * Math.sin(x * 0.043 + Math.sin(z * 0.05) * 2) * Math.cos(z * 0.061)
    return mixHex(0xa8916f, mixHex(0xa99678, 0x7f8250, field), Math.min(1, far / 26))
  }, Layer.earth)
}

/** Level ground from the edge of the playing surface out into the haze. */
export function apron(kit: Kit, colour: (x: number, z: number) => number, layer: number) {
  const edge = { x0: -7.5, x1: 112.5, z: 37.5 }
  const ring = (x0: number, x1: number, z: number, X0: number, X1: number, Z: number, step: number, y: number) => {
    kit.ground(X0, X1, -Z, -z, y, step, colour, layer)
    kit.ground(X0, X1, z, Z, y, step, colour, layer)
    kit.ground(X0, x0, -z, z, y, step, colour, layer)
    kit.ground(x1, X1, -z, z, y, step, colour, layer)
  }
  ring(edge.x0, edge.x1, edge.z, -31.5, 136.5, 61.5, 4, -0.012)
  ring(-31.5, 136.5, 61.5, -231.5, 336.5, 261.5, 20, -0.014)
}

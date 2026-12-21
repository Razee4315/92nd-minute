import { Kit, Layer, makeRandom, mixHex, shadeHex } from './skarduKit'
import { letter, textWidth } from './skarduLetters'
import type { Crowd } from './skarduCrowd'
import type { Cutouts } from './skarduTrees'
import { apron, house } from './skarduBuildings'

// Valley Park: an orchard field down by the turquoise river. The same kit as
// Skardu with no stand and no sign, only dry-stone walls, apricots and grass.

export function buildValleyPark(kit: Kit, crowd: Crowd, cuts: Cutouts) {
  const random = makeRandom(1881)
  const stone = { layer: Layer.drystone }
  const hue = 0xb9ae9c
  const gate = 52.5, gap = 2.9

  // A wall of river stones runs all the way round, lower on the sides.
  const wall = (x0: number, z0: number, x1: number, z1: number, h: number) => {
    const long = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(long / 5)
    const dx = (x1 - x0) / long, dz = (z1 - z0) / long
    // The side that faces the pitch is on the left of the direction of travel.
    const ix = dz * 0.55, iz = -dx * 0.55
    for (let i = 0; i < n; i++) {
      const ax = x0 + ((x1 - x0) * i) / n, az = z0 + ((z1 - z0) * i) / n
      const bx = x0 + ((x1 - x0) * (i + 1)) / n, bz = z0 + ((z1 - z0) * (i + 1)) / n
      const c = shadeHex(hue, 0.98 + random() * 0.05)
      kit.quad([ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az], c, { ...stone, ao: [0.5, 1] }, (long * i) / n, 0)
      kit.quad([ax, h, az], [bx, h, bz], [bx + ix, h, bz + iz], [ax + ix, h, az + iz], shadeHex(c, 1.06), stone, (long * i) / n, 0)
      kit.quad([bx + ix, 0, bz + iz], [ax + ix, 0, az + iz], [ax + ix, h, az + iz], [bx + ix, h, bz + iz], c, { ...stone, ao: [0.5, 1] }, 0, 0)
    }
  }
  // The far wall has a gap where the players come through, between two pillars.
  wall(-8.3, -38.3, gate - gap, -38.3, 1.25)
  wall(gate + gap, -38.3, 113.3, -38.3, 1.25)
  for (const s of [-1, 1]) {
    const x = gate + s * (gap + 0.35)
    kit.box(x - 0.45, x + 0.45, 0, 1.75, -39.1, -38.15, shadeHex(hue, 1.04), { ...stone, ao: [0.55, 1] }, '')
    kit.box(x - 0.55, x + 0.55, 1.75, 1.9, -39.2, -38.05, 0xd9cfbb, { layer: Layer.concrete }, '')
  }
  wall(113.3, 38.3, -8.3, 38.3, 0.95)
  wall(-8.3, 38.3, -8.3, -38.3, 1.25)
  wall(113.3, -38.3, 113.3, 38.3, 1.25)

  // Three grassy steps faced with stone make the only stand.
  for (let i = 0; i < 3; i++) {
    const z = -40.4 - i * 1.5, y = 0.6 + i * 0.5, x0 = 24 + i * 2, x1 = 81 - i * 2
    for (const [a, b] of [[x0, gate - gap], [gate + gap, x1]]) {
      kit.quad([a, y - 0.5, z], [b, y - 0.5, z], [b, y, z], [a, y, z], hue, { ...stone, ao: [0.6, 1] }, a, y)
      kit.quad([a, y, z], [b, y, z], [b, y, z - 1.5], [a, y, z - 1.5], 0x58702f, { layer: Layer.grass, ao: [1, 0.8] }, a, z)
    }
    for (const [x, s] of [[x0, -1], [x1, 1], [gate - gap, 1], [gate + gap, -1]] as const) {
      if (s < 0) kit.quad([x, 0, z - 1.5], [x, 0, z], [x, y, z], [x, y, z - 1.5], hue, stone)
      else kit.quad([x, 0, z], [x, 0, z - 1.5], [x, y, z - 1.5], [x, y, z], hue, stone)
    }
    for (let x = x0 + 0.6; x < x1 - 0.5; x += 0.62 + random() * 0.4) {
      if (Math.abs(x - gate) < gap + 0.4) continue
      const knot = Math.sin(x * 0.4 + i) + Math.sin(x * 0.17 + 2 * i)
      if (random() > (knot > 0 ? 0.92 : 0.6)) continue
      if (random() < 0.7) crowd.sit(x, y - 0.42, z + 0.24, 0, 1)
      else crowd.stand(x, y, z - 0.6, 0, 1, 0.3)
    }
  }
  const name = 'VALLEY PARK'
  letter(kit, name, { at: [gate + gap + 2.4, 0.24, -38.26], right: [1, 0, 0], height: 0.72, color: 0xf6f0e2, steps: 4 })
  // Families along the walls.
  const line = (x0: number, z0: number, x1: number, z1: number, facing: number, step: number, y = 0) => {
    const n = Math.floor(Math.hypot(x1 - x0, z1 - z0) / step)
    for (let i = 0; i < n; i++) {
      const t = (i + random() * 0.8) / n
      if (Math.sin(i * 0.37 + x0) + Math.sin(i * 0.11 + z0) < -0.15) continue
      crowd.stand(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t, facing, 1, 0.35)
    }
  }
  line(-6, -39.9, 23, -39.9, 0, 0.55)
  line(82, -39.9, 111, -39.9, 0, 0.55)
  line(-10, -36, -10, 36, 2, 0.6)
  line(115, -36, 115, 36, 3, 0.6)
  line(-4, 40, 109, 40, 1, 0.5)
  line(6, 41.4, 100, 41.4, 1, 0.8)

  // Two old stone houses and a barn between the trees.
  house(kit, null, random, -4, -56, 13, 9, 6.6, { hex: 0xb5a68c, layer: Layer.drystone, trim: 0x8a5e3c, roof: 0x9d8f7c })
  house(kit, null, random, 112, -58, 14, 9, 6.4, { hex: 0xe9dcc2, trim: 0x8a5e3c, roof: 0xa94f38 })
  house(kit, null, random, 97, -66, 9, 7, 3.6, { hex: 0xb5a68c, layer: Layer.drystone, trim: 0x8a5e3c })
  house(kit, null, random, 30, 72, 15, 10, 6.6, { hex: 0xe6d6b8, trim: 0x8a5e3c, roof: 0x9d8f7c, turn: 2 })
  house(kit, null, random, 82, 76, 14, 10, 3.6, { hex: 0xb5a68c, layer: Layer.drystone, trim: 0x8a5e3c, turn: 2 })

  // The river, milky turquoise with melted ice, between pale gravel banks.
  const bank = (z: number, k: number) => z + 5 * Math.sin(k * 0.9) + 3 * Math.sin(k * 2.1 + 1)
  for (let i = 0; i < 26; i++) {
    const x0 = -180 + i * 18, x1 = x0 + 18
    const strip = (far: number, near: number, y: number, hex: number, layer: number, wobble: number) => {
      const a = bank(near, i * wobble), b = bank(near, (i + 1) * wobble), c = bank(far, (i + 1) * wobble + 0.6), d = bank(far, i * wobble + 0.6)
      kit.quad([x0, y, a], [x1, y, b], [x1, y, c], [x0, y, d], hex, { layer }, x0, 0)
    }
    strip(-141, -91, 0.02, 0xd2c8b4, Layer.concrete, 0.7)
    strip(-134, -99, 0.06, 0x55bdbf, Layer.plaster, 0.8)
    if (i % 2) strip(-118, -115.4, 0.09, 0xd9eee6, Layer.plaster, 1.3)
  }
  // Low terraced field walls lead the eye down to the water.
  for (const [x0, x1, z] of [[-40, 18, -72], [28, 92, -76], [100, 170, -78], [-70, 6, -86], [40, 120, -87]])
    kit.box(x0, x1, 0, 0.8, z - 0.5, z, hue, { ...stone, ao: [0.6, 1] })

  const warm = () => shadeHex([0xe6d6bd, 0xd6d8bb, 0xe9cfae][Math.floor(random() * 3)], 0.84 + random() * 0.2)
  for (let row = 0; row < 3; row++) {
    for (let x = -34; x < 146; x += 9.5 + random() * 3) {
      const z = -50 - row * 10 - random() * 3
      if (Math.abs(x - 52.5) < 26 - row * 4 || (row < 2 && (Math.abs(x + 4) < 9 || Math.abs(x - 105) < 13))) continue
      cuts.add('apricot', x, 0, z, 5.6 + random() * 2.2, warm(), undefined, random() < 0.5, 0.7)
    }
  }
  for (const [x, z] of [[34, -66], [44, -70], [61, -69], [73, -65]]) cuts.add('apricot', x, 0, z, 5 + random(), warm(), undefined, random() < 0.5, 0.7)
  for (let i = 0; i < 9; i++) for (const x of [-22 - random() * 5, 128 + random() * 5]) cuts.add('apricot', x, 0, -34 + i * 9, 6 + random() * 2, warm(), undefined, random() < 0.5, 0.7)
  for (let i = 0; i < 15; i++) cuts.add('apricot', -18 + i * 10, 0, 53 + random() * 8, 6 + random() * 2, warm(), undefined, random() < 0.5, 0.7)
  // Golden poplars on the far bank and at the ends.
  for (let i = 0; i < 40; i++) {
    // Bunched, the way windbreaks grow, with a gap onto the mountains.
    const x = -110 + Math.floor(i / 4) * 34 + (i % 4) * 4.4 + random() * 5
    const gap = Math.abs(x - 58) < 20
    cuts.add(random() < 0.62 ? 'gold' : 'clump', x, 0, -146 - random() * 14, (gap ? 8 : 13) + random() * 6, warm(), undefined, random() < 0.5)
  }
  for (let i = 0; i < 12; i++) for (const x of [-42 - random() * 12, 148 + random() * 12]) cuts.add(random() < 0.6 ? 'gold' : 'poplar', x, 0, -70 + i * 13, 13 + random() * 6, warm(), undefined, random() < 0.5)
  for (let i = 0; i < 18; i++) cuts.add(random() < 0.6 ? 'gold' : 'clump', -40 + i * 11, 0, 88 + random() * 12, 13 + random() * 6, warm(), undefined, random() < 0.5)

  kit.shades.push(...cuts.shades)
  apron(kit, (x, z) => {
    const field = 0.5 + 0.5 * Math.sin(x * 0.06 + Math.sin(z * 0.08) * 1.6) * Math.cos(z * 0.09)
    const far = Math.min(1, Math.max(Math.abs(x - 52.5) - 66, Math.abs(z) - 44, 0) / 30)
    return mixHex(0x4d6a2c, mixHex(0x8d8444, 0x5d7030, field), 0.35 * field + 0.65 * far)
  }, Layer.grass)
}

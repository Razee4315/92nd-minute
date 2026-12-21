import type { Kit, Finish, P } from './skarduKit'

// Sign-painter capitals built from strokes, so every word at the ground is
// crisp geometry at any distance and needs no font or texture.

type Point = readonly [number, number]
type Glyph = {
  width: number
  /** Centre lines with rounded corners. */
  lines?: { points: Point[]; round?: number; closed?: boolean }[]
  /** Straight-sided pieces such as the legs of K and A. */
  shapes?: Point[][]
}

const stroke = 0.2
const a = stroke / 2
const top = 1 - a
const bar = (x: number): Point[] => [[x, 0], [x, 1]]
const tall = (w: number, round: number): Point[] => [[w - a, 0.74], [w - a, top], [a, top], [a, a], [w - a, a], [w - a, round]]

const glyphs: Record<string, Glyph> = {
  ' ': { width: 0.42 },
  I: { width: stroke, lines: [{ points: bar(a) }] },
  L: { width: 0.56, lines: [{ points: bar(a) }, { points: [[a, a], [0.56, a]] }] },
  T: { width: 0.66, lines: [{ points: [[0, top], [0.66, top]] }, { points: bar(0.33) }] },
  E: { width: 0.58, lines: [{ points: bar(a) }, { points: [[a, top], [0.58, top]] }, { points: [[a, a], [0.58, a]] }, { points: [[a, 0.51], [0.52, 0.51]] }] },
  F: { width: 0.56, lines: [{ points: bar(a) }, { points: [[a, top], [0.56, top]] }, { points: [[a, 0.51], [0.5, 0.51]] }] },
  H: { width: 0.68, lines: [{ points: bar(a) }, { points: bar(0.58) }, { points: [[a, 0.5], [0.58, 0.5]] }] },
  O: { width: 0.72, lines: [{ points: [[a, a], [0.62, a], [0.62, top], [a, top]], round: 0.24, closed: true }] },
  D: { width: 0.7, lines: [{ points: bar(a) }, { points: [[a, top], [0.6, top], [0.6, a], [a, a]], round: 0.28 }] },
  U: { width: 0.7, lines: [{ points: [[a, 1], [a, a], [0.6, a], [0.6, 1]], round: 0.24 }] },
  C: { width: 0.66, lines: [{ points: tall(0.66, 0.26), round: 0.22 }] },
  G: { width: 0.7, lines: [{ points: tall(0.7, 0.52), round: 0.22 }, { points: [[0.7, 0.47], [0.4, 0.47]] }] },
  S: { width: 0.64, lines: [{ points: [[0.54, 0.72], [0.54, top], [a, top], [a, 0.5], [0.54, 0.5], [0.54, a], [a, a], [a, 0.28]], round: 0.19 }] },
  P: { width: 0.66, lines: [{ points: bar(a) }, { points: [[a, top], [0.56, top], [0.56, 0.44], [a, 0.44]], round: 0.21 }] },
  B: { width: 0.68, lines: [{ points: bar(a) }, { points: [[a, top], [0.54, top], [0.54, 0.52], [a, 0.52]], round: 0.18 }, { points: [[a, 0.52], [0.58, 0.52], [0.58, a], [a, a]], round: 0.2 }] },
  R: {
    width: 0.7,
    lines: [{ points: bar(a) }, { points: [[a, top], [0.57, top], [0.57, 0.47], [a, 0.47]], round: 0.2 }],
    shapes: [[[0.28, 0.42], [0.5, 0.42], [0.7, 0], [0.47, 0]]],
  },
  K: {
    width: 0.72,
    lines: [{ points: bar(a) }],
    shapes: [[[0.18, 0.32], [0.18, 0.62], [0.47, 1], [0.71, 1]], [[0.26, 0.56], [0.42, 0.7], [0.72, 0], [0.48, 0]]],
  },
  A: {
    width: 0.76,
    lines: [{ points: [[0.2, 0.29], [0.56, 0.29]] }],
    shapes: [[[0, 0], [0.21, 0], [0.45, 1], [0.27, 1]], [[0.55, 0], [0.76, 0], [0.49, 1], [0.31, 1]]],
  },
  V: { width: 0.74, shapes: [[[0, 1], [0.21, 1], [0.46, 0], [0.28, 0]], [[0.53, 1], [0.74, 1], [0.46, 0], [0.28, 0]]] },
  N: { width: 0.7, lines: [{ points: bar(a) }, { points: bar(0.6) }], shapes: [[[0, 1], [0.22, 1], [0.7, 0], [0.48, 0]]] },
  M: { width: 0.86, lines: [{ points: bar(a) }, { points: bar(0.76) }], shapes: [[[0, 1], [0.22, 1], [0.52, 0.2], [0.34, 0.2]], [[0.64, 1], [0.86, 1], [0.52, 0.2], [0.34, 0.2]]] },
  Y: { width: 0.72, lines: [{ points: [[0.36, 0], [0.36, 0.46]] }], shapes: [[[0, 1], [0.22, 1], [0.46, 0.4], [0.26, 0.4]], [[0.5, 1], [0.72, 1], [0.46, 0.4], [0.26, 0.4]]] },
}

/** Replaces each corner of a line with a short arc. */
function rounded(points: Point[], radius: number, closed: boolean, steps: number): Point[] {
  if (!radius) return points
  const out: Point[] = []
  const n = points.length
  for (let i = 0; i < n; i++) {
    const p = points[i]
    if (!closed && (i === 0 || i === n - 1)) { out.push(p); continue }
    const before = points[(i + n - 1) % n], after = points[(i + 1) % n]
    const l0 = Math.hypot(before[0] - p[0], before[1] - p[1]), l1 = Math.hypot(after[0] - p[0], after[1] - p[1])
    const r = Math.min(radius, l0 * 0.5, l1 * 0.5)
    const from: Point = [p[0] + ((before[0] - p[0]) / l0) * r, p[1] + ((before[1] - p[1]) / l0) * r]
    const to: Point = [p[0] + ((after[0] - p[0]) / l1) * r, p[1] + ((after[1] - p[1]) / l1) * r]
    const centre: Point = [from[0] + to[0] - p[0], from[1] + to[1] - p[1]]
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * Math.PI * 0.5
      const u = 1 - Math.sin(t), w = 1 - Math.cos(t)
      out.push([
        centre[0] + (from[0] - centre[0]) * (1 - w) + (to[0] - centre[0]) * (1 - u),
        centre[1] + (from[1] - centre[1]) * (1 - w) + (to[1] - centre[1]) * (1 - u),
      ])
    }
  }
  return out
}

export function textWidth(text: string, gap = 0.16) {
  return [...text].reduce((w, c) => w + glyphs[c].width + gap, -gap)
}

export type Lettering = {
  /** Lower left corner of the text. */
  at: P
  right: P
  up?: P
  height: number
  color: number
  side?: number
  depth?: number
  gap?: number
  steps?: number
  finish?: Finish
}

export function letter(kit: Kit, text: string, { at: o, right, up = [0, 1, 0], height, color, side = color, depth = 0, gap = 0.16, steps = 4, finish = {} }: Lettering) {
  const out: P = [
    right[1] * up[2] - right[2] * up[1],
    right[2] * up[0] - right[0] * up[2],
    right[0] * up[1] - right[1] * up[0],
  ]
  let pen = 0
  const point = (x: number, y: number, z: number): P => [
    o[0] + (right[0] * (x + pen) + up[0] * y) * height + out[0] * z,
    o[1] + (right[1] * (x + pen) + up[1] * y) * height + out[1] * z,
    o[2] + (right[2] * (x + pen) + up[2] * y) * height + out[2] * z,
  ]
  const edge = (p: Point, q: Point) =>
    depth && kit.quad(point(...p, 0), point(...q, 0), point(...q, depth), point(...p, depth), side, finish)
  for (const char of text) {
    const glyph = glyphs[char]
    for (const { points, round = 0, closed = false } of glyph.lines ?? []) {
      const path = rounded(points, round, closed, steps)
      const n = path.length
      // Offset each point along the mitre of its two neighbours.
      const rails = path.map((p, i): [Point, Point] => {
        const q = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)], r = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]
        let ax = p[0] - q[0], ay = p[1] - q[1], bx = r[0] - p[0], by = r[1] - p[1]
        if (!ax && !ay) { ax = bx; ay = by }
        if (!bx && !by) { bx = ax; by = ay }
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by)
        let nx = -ay / la - by / lb, ny = ax / la + bx / lb
        const l = Math.hypot(nx, ny)
        nx /= l; ny /= l
        const k = a / Math.max(0.5, nx * (-ay / la) + ny * (ax / la))
        return [[p[0] + nx * k, p[1] + ny * k], [p[0] - nx * k, p[1] - ny * k]]
      })
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [l0, r0] = rails[i], [l1, r1] = rails[(i + 1) % n]
        kit.quad(point(...r0, depth), point(...r1, depth), point(...l1, depth), point(...l0, depth), color, finish)
        edge(r0, r1)
        edge(l1, l0)
      }
      if (!closed) {
        edge(rails[0][0], rails[0][1])
        edge(rails[n - 1][1], rails[n - 1][0])
      }
    }
    for (const shape of glyph.shapes ?? []) {
      const area = shape.reduce((s, p, i) => { const q = shape[(i + 1) % shape.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)
      const ring = area < 0 ? [...shape].reverse() : shape
      kit.quad(point(...ring[0], depth), point(...ring[1], depth), point(...ring[2], depth), point(...ring[3], depth), color, finish)
      ring.forEach((p, i) => edge(p, ring[(i + 1) % ring.length]))
    }
    pen += glyph.width + gap
  }
}

/** The big red heart between I and SKARDU. */
export function heart(kit: Kit, o: P, size: number, depth: number, color: number, side: number) {
  const ring: Point[] = []
  const n = 36
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2
    // Lower tip at y = 0, widest at about two thirds.
    const x = 16 * Math.sin(t) ** 3
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
    ring.push([(-x / 32) * size * 1.08, ((y + 17) / 29) * size])
  }
  kit.flat(ring, [o[0], o[1], o[2] + depth], [1, 0, 0], [0, 1, 0], color, { ao: [0.9, 1] })
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % n]
    kit.quad([o[0] + p[0], o[1] + p[1], o[2]], [o[0] + q[0], o[1] + q[1], o[2]], [o[0] + q[0], o[1] + q[1], o[2] + depth], [o[0] + p[0], o[1] + p[1], o[2] + depth], side)
  })
}

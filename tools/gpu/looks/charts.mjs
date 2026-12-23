// Gives every flat piece of scenery its own rectangle in one square lightmap.
// Sizes are whole texels of the phone atlas; the HD bake uses the same layout, larger.

// One texel of margin is enough because the game reads the map without mipmaps.
const pad = 1

/** How finely a surface deserves to be lit: full detail by the touchline, little in the haze. */
const nearness = (x, z) => {
  const away = Math.max(Math.abs(x - 52.5) - 62, Math.abs(z) - 40, 0)
  return 1 / (1 + (away / 22) ** 1.5)
}

export function packCharts({ position, face, paint, index }, size) {
  const count = position.length / 3
  // Vertices joined by triangles form one piece.
  const parent = Uint32Array.from({ length: count }, (_, i) => i)
  const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a }
  for (let t = 0; t < index.length; t += 3) {
    const a = find(index[t])
    parent[find(index[t + 1])] = a
    parent[find(index[t + 2])] = a
  }
  const pieces = new Map()
  const at = (i) => [position[i * 3], position[i * 3 + 1], position[i * 3 + 2]]
  for (let i = 0; i < count; i++) {
    if (paint[i * 4 + 3] >> 4 > 13) continue // Lamps glow and flags move: no light to bake.
    const r = find(i)
    if (!pieces.has(r)) pieces.set(r, { verts: [], tris: [], n: [0, 0, 0] })
    const p = pieces.get(r)
    p.verts.push(i)
    for (let k = 0; k < 3; k++) p.n[k] += face[i * 4 + k] / 127
  }
  for (let t = 0; t < index.length; t += 3) pieces.get(find(index[t]))?.tris.push(index[t], index[t + 1], index[t + 2])

  const list = [...pieces.values()].filter((p) => p.tris.length)
  for (const p of list) {
    const long = Math.hypot(...p.n) || 1
    const n = (p.n = p.n.map((v) => v / long))
    // The first long edge gives the direction, so slanted steps still fill their rectangle.
    let u = [1, 0, 0], best = 0
    const o = at(p.verts[0])
    for (let k = 0; k < 3; k++) {
      const a = at(p.tris[k]), b = at(p.tris[(k + 1) % 3]), e = b.map((v, j) => v - a[j])
      const flat = e.map((v, j) => v - n[j] * (e[0] * n[0] + e[1] * n[1] + e[2] * n[2])), d = Math.hypot(...flat)
      const axis = Math.max(...flat.map(Math.abs)) / (d || 1)
      if (d * axis ** 4 > best) { best = d * axis ** 4; u = flat.map((v) => v / d) }
    }
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    p.flat = p.verts.map((i) => { const q = at(i).map((c, j) => c - o[j]); return [q[0] * u[0] + q[1] * u[1] + q[2] * u[2], q[0] * v[0] + q[1] * v[1] + q[2] * v[2]] })
    p.x0 = Math.min(...p.flat.map((q) => q[0])); p.y0 = Math.min(...p.flat.map((q) => q[1]))
    p.w = Math.max(...p.flat.map((q) => q[0])) - p.x0; p.h = Math.max(...p.flat.map((q) => q[1])) - p.y0
    const mid = [0, 1, 2].map((k) => p.verts.reduce((s, i) => s + position[i * 3 + k], 0) / p.verts.length)
    p.mid = mid
    p.d = mid[0] * n[0] + mid[1] * n[1] + mid[2] * n[2]
    p.want = Math.max(...p.verts.map((i) => nearness(position[i * 3], position[i * 3 + 2])))
    // Open ground only carries soft shade, and there is a lot of it.
    if (n[1] > 0.9 && p.w * p.h > 400) p.want *= 0.55
  }

  // Window panes float a finger in front of their wall: lit normally, but they must not
  // darken the wall behind. Sheets with both sides on one plane are parted by the exporter.
  const planes = new Map()
  const key = (n, s = 1) => n.map((v) => Math.round(v * s * 50) + 0).join()
  for (const p of list) { const k = key(p.n); if (!planes.has(k)) planes.set(k, []); planes.get(k).push(p) }
  const covers = (p, [x, y, z]) => {
    for (let t = 0; t < p.tris.length; t += 3) {
      const [a, b, c] = [at(p.tris[t]), at(p.tris[t + 1]), at(p.tris[t + 2])]
      let inside = true
      for (const [s, e] of [[a, b], [b, c], [c, a]]) {
        const f = [e[0] - s[0], e[1] - s[1], e[2] - s[2]], g = [x - s[0], y - s[1], z - s[2]]
        const side = (f[1] * g[2] - f[2] * g[1]) * p.n[0] + (f[2] * g[0] - f[0] * g[2]) * p.n[1] + (f[0] * g[1] - f[1] * g[0]) * p.n[2]
        if (side < -1e-6) { inside = false; break }
      }
      if (inside) return true
    }
    return false
  }
  for (const p of list) {
    for (const q of planes.get(key(p.n))) {
      const gap = p.d - q.d
      if (gap > 0.004 && gap < 0.09 && q.w * q.h > p.w * p.h && covers(q, p.mid)) { p.decal = true; break }
    }
    for (const q of planes.get(key(p.n, -1)) ?? []) if (Math.abs(p.d + q.d) < 0.004 && covers(q, p.mid)) { p.twoSided = q.twoSided = true; break }
  }

  // Search for the largest density at which all rectangles still fit.
  const tryPack = (density) => {
    for (const p of list) {
      const s = density * p.want
      let a = Math.max(2, Math.min(size - 2 * pad, Math.ceil(p.w * s) + 1)), b = Math.max(2, Math.min(size - 2 * pad, Math.ceil(p.h * s) + 1))
      // Two texels across a step are enough to hold the dark at its foot; a little more helps.
      if (p.w > 3 && p.h > 0.25) b = Math.max(b, 4)
      if (p.h > 3 && p.w > 0.25) a = Math.max(a, 4)
      p.turned = b > a
      ;[p.pw, p.ph] = p.turned ? [b, a] : [a, b]
    }
    const order = [...list].sort((a, b) => b.ph - a.ph || b.pw - a.pw)
    const shelves = []
    let top = 0
    for (const p of order) {
      const w = p.pw + 2 * pad, h = p.ph + 2 * pad
      let s = shelves.find((q) => q.h >= h && q.h <= h * 1.35 + 2 && q.x + w <= size)
      if (!s) {
        if (top + h > size) {
          s = shelves.find((q) => q.h >= h && q.x + w <= size)
          if (!s) return false
        } else shelves.push((s = { y: top, h, x: 0 })), (top += h)
      }
      p.px = s.x + pad; p.py = s.y + pad
      s.x += w
    }
    return true
  }
  let low = 0.05, high = 32
  if (!tryPack(low)) throw new Error('The scenery has too many pieces for a ' + size + ' lightmap')
  for (let i = 0; i < 18; i++) { const mid = (low + high) / 2; if (tryPack(mid)) low = mid; else high = mid }
  tryPack(low)

  const uv = new Float32Array(count * 2), decal = new Uint8Array(count), twoSided = new Uint8Array(count)
  let used = 0
  for (const p of list) {
    used += p.pw * p.ph
    p.verts.forEach((i, k) => {
      let a = p.w ? (p.flat[k][0] - p.x0) / p.w : 0.5, b = p.h ? (p.flat[k][1] - p.y0) / p.h : 0.5
      if (p.turned) [a, b] = [b, a]
      // From the middle of the first texel to the middle of the last one.
      uv[i * 2] = (p.px + 0.5 + a * (p.pw - 1)) / size
      uv[i * 2 + 1] = (p.py + 0.5 + b * (p.ph - 1)) / size
      decal[i] = p.decal ? 1 : 0
      twoSided[i] = p.twoSided ? 1 : 0
    })
  }
  return { uv, decal, twoSided, count: list.length, density: +low.toFixed(2), filled: +(used / size / size).toFixed(3), pieces: list }
}

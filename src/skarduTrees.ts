import * as T from 'three'
import { mobileGpu, renderer } from './stage'

// Deterministic LCG PRNG so Skardu groves stay consistent across sessions.
function makeRng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function range(rng: () => number, min: number, max: number) {
  return min + (max - min) * rng()
}

function pick<A>(rng: () => number, list: readonly A[]): A {
  return list[Math.floor(rng() * list.length)]
}

class MeshBatch {
  readonly pos: number[] = []
  readonly norm: number[] = []
  readonly uv: number[] = []
  readonly col: number[] = []
  readonly idx: number[] = []

  vertexCount() {
    return this.pos.length / 3
  }

  pushVertex(
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    r: number,
    g: number,
    b: number,
  ) {
    const i = this.pos.length / 3
    this.pos.push(px, py, pz)
    this.norm.push(nx, ny, nz)
    this.uv.push(u, v)
    this.col.push(r, g, b)
    return i
  }

  pushTri(a: number, b: number, c: number) {
    this.idx.push(a, b, c)
  }

  toGeometry() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    geo.setAttribute('normal', new T.Float32BufferAttribute(this.norm, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.col, 3))
    geo.setIndex(this.idx)
    geo.computeBoundingSphere()
    return geo
  }
}

type TreePalette = {
  base: T.Color
  mid: T.Color
  tip: T.Color
}

function makePalette(baseHex: number, midHex: number, tipHex: number): TreePalette {
  return {
    base: new T.Color(baseHex),
    mid: new T.Color(midHex),
    tip: new T.Color(tipHex),
  }
}

// Natural Baltistan valley palettes matched to Skardu sunlight & Karakoram rock backdrop.
// Leaf textures carry high-value neutral luminance (~0.70 linear), so palettes stay true
// without double-darkening or oversaturating in linear-space multiplication.
const POPLAR_PALETTES: readonly TreePalette[] = [
  makePalette(0x4b6132, 0x738844, 0xa2ae58), // lush valley poplar
  makePalette(0x5b6c34, 0x8b974a, 0xbdb95e), // sunlit olive-gold poplar
  makePalette(0x697336, 0xa0a04e, 0xcfc264), // warm autumn-kissed poplar
  makePalette(0x4e603b, 0x748850, 0x9ca862), // dusty sage-olive poplar
]

const APRICOT_PALETTES: readonly TreePalette[] = [
  makePalette(0x324926, 0x4f6a34, 0x788e44), // deep lush Skardu apricot
  makePalette(0x3b542a, 0x5d7839, 0x899b4a), // rich orchard olive-green
  makePalette(0x4a5b2e, 0x73813e, 0xa4a650), // sun-warmed orchard green
  makePalette(0x58572d, 0x887f3c, 0xba9f4b), // subtle autumn-bronze apricot
]

// Dilate RGB into fully transparent pixels and upload via DataTexture so Chromium's
// premultiplied Canvas2D never re-introduces dark fringes around mipmapped leaf edges.
function createCutoutTexture(
  src: HTMLCanvasElement,
  fallbackRgb: readonly [number, number, number],
  aniso: number,
  repeat = false,
) {
  const w = src.width
  const h = src.height
  const ctx = src.getContext('2d')!
  const img = ctx.getImageData(0, 0, w, h)
  const data = new Uint8Array(img.data)

  if (!repeat) {
    const known = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) {
      const a = data[i * 4 + 3]
      if (a > 18) {
        // Gently preserve coverage on fine leaf tips across lower mip levels.
        const boosted = Math.min(255, Math.round(Math.pow(a / 255, 0.72) * 255))
        data[i * 4 + 3] = boosted
        known[i] = 1
      } else {
        data[i * 4 + 3] = 0
      }
    }

    // 6-pass RGB edge dilation into transparent neighbors while keeping alpha = 0.
    const nextKnown = new Uint8Array(w * h)
    const offsets = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]
    for (let pass = 0; pass < 6; pass++) {
      nextKnown.set(known)
      for (let y = 1; y < h - 1; y++) {
        const row = y * w
        for (let x = 1; x < w - 1; x++) {
          const idx = row + x
          if (known[idx]) continue
          let sr = 0
          let sg = 0
          let sb = 0
          let count = 0
          for (let k = 0; k < 8; k++) {
            const ni = idx + offsets[k]
            if (known[ni]) {
              const p = ni * 4
              sr += data[p]
              sg += data[p + 1]
              sb += data[p + 2]
              count++
            }
          }
          if (count > 0) {
            const p = idx * 4
            data[p] = (sr / count) | 0
            data[p + 1] = (sg / count) | 0
            data[p + 2] = (sb / count) | 0
            nextKnown[idx] = 1
          }
        }
      }
      known.set(nextKnown)
    }

    for (let i = 0; i < w * h; i++) {
      if (!known[i]) {
        const p = i * 4
        data[p] = fallbackRgb[0]
        data[p + 1] = fallbackRgb[1]
        data[p + 2] = fallbackRgb[2]
      }
    }
  }

  const tex = new T.DataTexture(data, w, h, T.RGBAFormat)
  tex.colorSpace = T.SRGBColorSpace
  tex.flipY = true
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.anisotropy = aniso
  if (repeat) {
    tex.wrapS = T.RepeatWrapping
    tex.wrapT = T.RepeatWrapping
  } else {
    tex.wrapS = T.ClampToEdgeWrapping
    tex.wrapT = T.ClampToEdgeWrapping
  }
  tex.needsUpdate = true
  return tex
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, ctx: c.getContext('2d')! }
}

function createBarkTexture(aniso: number) {
  const size = mobileGpu ? 128 : 256
  const { c, ctx } = makeCanvas(size, size)
  const rng = makeRng(4409)

  // Neutral bright-mid weathered bark base so vertex color tints poplar vs apricot naturally.
  ctx.fillStyle = '#c4bdb2'
  ctx.fillRect(0, 0, size, size)

  // Vertical bark ridges and pale weathered streaks (wrapped vertically for seamless tiling).
  for (let i = 0; i < size * 1.4; i++) {
    const x = rng() * size
    const y = rng() * size
    const len = size * range(rng, 0.14, 0.48)
    const width = range(rng, 0.9, 3.2) * (size / 256)
    const shade = rng()
    ctx.strokeStyle =
      shade < 0.38
        ? `rgba(68,60,51,${range(rng, 0.25, 0.52).toFixed(2)})`
        : shade < 0.72
          ? `rgba(138,130,118,${range(rng, 0.2, 0.42).toFixed(2)})`
          : `rgba(216,208,195,${range(rng, 0.16, 0.34).toFixed(2)})`
    ctx.lineWidth = width
    for (const dy of [-size, 0, size]) {
      ctx.beginPath()
      ctx.moveTo(x, y + dy)
      ctx.quadraticCurveTo(
        x + range(rng, -4, 4) * (size / 256),
        y + dy + len * 0.5,
        x + range(rng, -2.5, 2.5) * (size / 256),
        y + dy + len,
      )
      ctx.stroke()
    }
  }

  // Deep dark bark fissures.
  for (let i = 0; i < size * 0.45; i++) {
    const x = rng() * size
    const y = rng() * size
    const len = size * range(rng, 0.18, 0.42)
    ctx.strokeStyle = `rgba(42,36,30,${range(rng, 0.35, 0.65).toFixed(2)})`
    ctx.lineWidth = range(rng, 0.7, 1.8) * (size / 256)
    for (const dy of [-size, 0, size]) {
      ctx.beginPath()
      ctx.moveTo(x, y + dy)
      ctx.lineTo(x + range(rng, -2, 2) * (size / 256), y + dy + len)
      ctx.stroke()
    }
  }

  // Subtle horizontal lenticels typical of Himalayan poplar & apricot bark.
  for (let i = 0; i < size * 0.6; i++) {
    const x = rng() * size
    const y = rng() * size
    const w = range(rng, 4, 13) * (size / 256)
    ctx.fillStyle = `rgba(55,47,40,${range(rng, 0.18, 0.38).toFixed(2)})`
    ctx.fillRect(x, y, w, Math.max(1, 1.1 * (size / 256)))
  }

  return createCutoutTexture(c, [140, 132, 120], aniso, true)
}

function drawDeltoidLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  wid: number,
  angle: number,
  fill: string,
  highlight: string,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.bezierCurveTo(-wid * 0.85, -len * 0.25, -wid * 0.62, -len * 0.72, 0, -len)
  ctx.bezierCurveTo(wid * 0.62, -len * 0.72, wid * 0.85, -len * 0.25, 0, 0)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()

  // Subtle sunlit half-blade highlight for fine leafy texture.
  ctx.beginPath()
  ctx.moveTo(0, -len * 0.08)
  ctx.bezierCurveTo(wid * 0.45, -len * 0.28, wid * 0.42, -len * 0.68, 0, -len * 0.96)
  ctx.closePath()
  ctx.fillStyle = highlight
  ctx.fill()
  ctx.restore()
}

function drawApricotLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  wid: number,
  angle: number,
  fill: string,
  highlight: string,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  // Broad heart-ovate apricot leaf tapering to a pointed acuminate tip.
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.bezierCurveTo(-wid * 1.05, -len * 0.16, -wid * 0.92, -len * 0.66, 0, -len)
  ctx.bezierCurveTo(wid * 0.92, -len * 0.66, wid * 1.05, -len * 0.16, 0, 0)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()

  ctx.beginPath()
  ctx.moveTo(0, -len * 0.06)
  ctx.bezierCurveTo(wid * 0.62, -len * 0.2, wid * 0.56, -len * 0.64, 0, -len * 0.95)
  ctx.closePath()
  ctx.fillStyle = highlight
  ctx.fill()

  // Fine midrib vein.
  ctx.strokeStyle = 'rgba(232,238,200,0.22)'
  ctx.lineWidth = Math.max(0.6, len * 0.045)
  ctx.beginPath()
  ctx.moveTo(0, -len * 0.05)
  ctx.lineTo(0, -len * 0.84)
  ctx.stroke()
  ctx.restore()
}

// 2x2 atlas of feathery upright Lombardy/Himalayan poplar sprigs.
function createPoplarFoliageTexture(aniso: number) {
  const size = mobileGpu ? 512 : 1024
  const tile = size / 2
  const { c, ctx } = makeCanvas(size, size)
  const rng = makeRng(8123)

  const leafTones = [
    ['#9ba48a', 'rgba(182,190,162,0.34)'],
    ['#b4bca0', 'rgba(206,214,184,0.36)'],
    ['#cad2b4', 'rgba(228,235,204,0.40)'],
    ['#dce2c6', 'rgba(244,248,224,0.44)'],
    ['#ecefd8', 'rgba(255,255,240,0.46)'],
  ] as const

  const drawTile = (tx: number, ty: number, mode: number) => {
    const ox = tx * tile
    const oy = ty * tile
    const s = tile / 512

    ctx.save()
    ctx.beginPath()
    ctx.rect(ox + 6 * s, oy + 6 * s, tile - 12 * s, tile - 12 * s)
    ctx.clip()

    // Ascending slender poplar stems & acute forked twigs.
    const stems: { x0: number; y0: number; cx: number; cy: number; x1: number; y1: number; w: number }[] = []
    const cx = ox + tile * 0.5
    const baseY = oy + tile * 0.94
    const topY = oy + tile * (mode === 0 ? 0.05 : mode === 2 ? 0.1 : 0.08)

    const stemCount = mode === 0 ? 4 : mode === 3 ? 7 : 6
    for (let i = 0; i < stemCount; i++) {
      const f = stemCount > 1 ? i / (stemCount - 1) - 0.5 : 0
      const spread = mode === 0 ? 0.22 : mode === 3 ? 0.48 : 0.38
      const x0 = cx + f * tile * 0.12 + range(rng, -10, 10) * s
      const y0 = baseY - Math.abs(f) * tile * 0.12
      const tipX = cx + f * tile * spread + range(rng, -24, 24) * s
      const tipY = topY + Math.abs(f) * tile * (mode === 0 ? 0.42 : 0.28) + range(rng, 0, 38) * s
      const midX = (x0 + tipX) * 0.5 + f * tile * 0.09 + range(rng, -14, 14) * s
      const midY = (y0 + tipY) * 0.5
      stems.push({ x0, y0, cx: midX, cy: midY, x1: tipX, y1: tipY, w: (4.2 - Math.abs(f) * 2.4) * s })
    }

    // Paint thin woody stems first.
    ctx.lineCap = 'round'
    for (const st of stems) {
      ctx.strokeStyle = '#9a9280'
      ctx.lineWidth = st.w
      ctx.beginPath()
      ctx.moveTo(st.x0, st.y0)
      ctx.quadraticCurveTo(st.cx, st.cy, st.x1, st.y1)
      ctx.stroke()

      // Fine ascending sub-twigs.
      const subCount = mode === 2 ? 4 : 6
      for (let k = 1; k <= subCount; k++) {
        const t = k / (subCount + 1)
        const inv = 1 - t
        const px = inv * inv * st.x0 + 2 * inv * t * st.cx + t * t * st.x1
        const py = inv * inv * st.y0 + 2 * inv * t * st.cy + t * t * st.y1
        const side = k % 2 === 0 ? 1 : -1
        const subLen = tile * (0.14 + (1 - t) * 0.14) * (mode === 0 ? 0.72 : 1)
        const ang = -Math.PI * 0.5 + side * range(rng, 0.22, 0.56)
        ctx.strokeStyle = '#a8a08c'
        ctx.lineWidth = Math.max(1.1 * s, st.w * 0.48)
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(px + Math.cos(ang) * subLen, py + Math.sin(ang) * subLen)
        ctx.stroke()
      }
    }

    // Layered passes of fine fluttery poplar leaves: dark interior -> mid -> bright sunlit tips.
    const leafLayers = mode === 2 ? [110, 125, 95] : [145, 165, 120]
    for (let layer = 0; layer < 3; layer++) {
      const count = leafLayers[layer]
      for (let i = 0; i < count; i++) {
        const st = stems[Math.floor(rng() * stems.length)]
        const t = Math.pow(rng(), mode === 0 ? 0.85 : 0.92)
        const inv = 1 - t
        const sx = inv * inv * st.x0 + 2 * inv * t * st.cx + t * t * st.x1
        const sy = inv * inv * st.y0 + 2 * inv * t * st.cy + t * t * st.y1

        // Taper leaf envelope neatly toward the wispy top of each plume.
        const env = (mode === 0 ? 0.55 : 0.95) * (1 - t * 0.72) + 0.16
        const spreadX = (18 + 66 * env) * s
        const spreadY = (14 + 34 * env) * s
        const lx = sx + (rng() + rng() - 1) * spreadX
        const ly = sy + (rng() + rng() - 1) * spreadY

        // Keep leaves inside safe margin so atlas edges stay clean.
        if (lx < ox + 22 * s || lx > ox + tile - 22 * s || ly < oy + 22 * s || ly > oy + tile - 20 * s) {
          continue
        }

        const leafLen = range(rng, 16, 33) * (0.62 + 0.48 * (1 - t * 0.55)) * s
        const leafWid = leafLen * range(rng, 0.42, 0.62)
        // Ascending feathery orientation: point mainly upward with natural flutter.
        const sideBias = (lx - cx) / (tile * 0.5)
        const angle = sideBias * 0.42 + range(rng, -0.68, 0.68)

        const toneIdx = Math.min(
          leafTones.length - 1,
          Math.max(0, layer + (t > 0.62 ? 1 : 0) + (rng() > 0.58 ? 1 : 0)),
        )
        const [fill, hi] = leafTones[toneIdx]
        drawDeltoidLeaf(ctx, lx, ly, leafLen, leafWid, angle, fill, hi)
      }
    }

    ctx.restore()
  }

  drawTile(0, 0, 0) // narrow wispy spire tip
  drawTile(1, 0, 1) // ascending feathery flank spray
  drawTile(0, 1, 2) // airy lacy mid-crown tuft
  drawTile(1, 1, 3) // fuller lower-mid ascending plume

  return createCutoutTexture(c, [196, 204, 174], aniso, false)
}

// 2x2 atlas of irregular, finely-serrated broadleaf apricot / mulberry leafy sprays.
function createApricotFoliageTexture(aniso: number) {
  const size = mobileGpu ? 512 : 1024
  const tile = size / 2
  const { c, ctx } = makeCanvas(size, size)
  const rng = makeRng(9241)

  const leafTones = [
    ['#929e84', 'rgba(170,184,154,0.32)'],
    ['#adb89c', 'rgba(198,210,178,0.36)'],
    ['#c5cfb2', 'rgba(222,232,200,0.40)'],
    ['#d7e0c4', 'rgba(238,246,220,0.44)'],
    ['#e8eed6', 'rgba(252,255,238,0.46)'],
  ] as const

  const drawTile = (tx: number, ty: number, mode: number) => {
    const ox = tx * tile
    const oy = ty * tile
    const s = tile / 512
    const cx = ox + tile * 0.5
    const cy = oy + tile * (mode === 0 ? 0.56 : 0.52)

    ctx.save()
    ctx.beginPath()
    ctx.rect(ox + 6 * s, oy + 6 * s, tile - 12 * s, tile - 12 * s)
    ctx.clip()

    // Organic forked woody twigs radiating into 5-8 scalloped leaf rosettes.
    const clusters: { x: number; y: number; r: number; lift: number }[] = []
    const boughCount = mode === 2 ? 5 : mode === 3 ? 8 : 7
    ctx.lineCap = 'round'

    for (let b = 0; b < boughCount; b++) {
      const a =
        mode === 0
          ? -Math.PI * 0.88 + (b / (boughCount - 1)) * Math.PI * 0.76 + range(rng, -0.1, 0.1)
          : (b / boughCount) * Math.PI * 2 + range(rng, -0.25, 0.25)
      const dist = tile * range(rng, mode === 2 ? 0.2 : 0.14, mode === 0 ? 0.34 : 0.32)
      const x1 = cx + Math.cos(a) * dist
      const y1 = cy + Math.sin(a) * dist * (mode === 0 ? 0.82 : 0.94)
      const mx = (cx + x1) * 0.5 + range(rng, -16, 16) * s
      const my = (cy + y1) * 0.5 + range(rng, -16, 16) * s

      ctx.strokeStyle = '#8b7e6b'
      ctx.lineWidth = range(rng, 2.2, 4.4) * s
      ctx.beginPath()
      ctx.moveTo(cx, cy + (mode === 0 ? 45 * s : 12 * s))
      ctx.quadraticCurveTo(mx, my, x1, y1)
      ctx.stroke()

      clusters.push({
        x: x1,
        y: y1,
        r: tile * range(rng, mode === 2 ? 0.1 : 0.12, mode === 3 ? 0.19 : 0.17),
        lift: Math.max(0, (cy - y1) / (tile * 0.35)),
      })

      // Sub-twig branching near tip for irregular scalloped silhouette.
      const subA = a + range(rng, -0.65, 0.65)
      const subD = dist * range(rng, 0.35, 0.58)
      const sx = mx + Math.cos(subA) * subD
      const sy = my + Math.sin(subA) * subD
      ctx.lineWidth = 1.8 * s
      ctx.beginPath()
      ctx.moveTo(mx, my)
      ctx.lineTo(sx, sy)
      ctx.stroke()

      clusters.push({
        x: sx,
        y: sy,
        r: tile * range(rng, 0.08, 0.14),
        lift: Math.max(0, (cy - sy) / (tile * 0.35)),
      })
    }

    if (mode !== 2) {
      clusters.push({ x: cx, y: cy, r: tile * 0.15, lift: 0.2 })
    }

    // Paint layered broad ovate apricot leaves in rosettes with natural gaps between lobes.
    const counts = mode === 2 ? [11, 12, 9] : mode === 3 ? [16, 17, 12] : [13, 15, 11]
    for (let layer = 0; layer < 3; layer++) {
      for (const cl of clusters) {
        const n = counts[layer]
        for (let i = 0; i < n; i++) {
          const ang = rng() * Math.PI * 2
          const rad = Math.sqrt(rng()) * cl.r * (0.72 + layer * 0.16)
          const lx = cl.x + Math.cos(ang) * rad
          const ly = cl.y + Math.sin(ang) * rad
          if (lx < ox + 26 * s || lx > ox + tile - 26 * s || ly < oy + 26 * s || ly > oy + tile - 26 * s) {
            continue
          }

          const len = range(rng, 22, 42) * (layer === 2 ? 0.88 : 1.04) * s
          const wid = len * range(rng, 0.58, 0.78)
          // Point leaves naturally outward from their sub-rosette center with organic flutter.
          const leafAng = Math.atan2(ly - cl.y, lx - cl.x) + Math.PI * 0.5 + range(rng, -0.55, 0.55)
          const toneIdx = Math.min(
            leafTones.length - 1,
            Math.max(0, layer + (cl.lift > 0.35 ? 1 : 0) + (rng() > 0.62 ? 1 : 0)),
          )
          const [fill, hi] = leafTones[toneIdx]
          drawApricotLeaf(ctx, lx, ly, len, wid, leafAng, fill, hi)
        }
      }
    }

    ctx.restore()
  }

  drawTile(0, 0, 0) // spreading leafy bough fan
  drawTile(1, 0, 1) // full irregular billowing cluster
  drawTile(0, 1, 2) // airy fine-tipped outer silhouette spray
  drawTile(1, 1, 3) // dense layered inner canopy cluster

  return createCutoutTexture(c, [188, 198, 170], aniso, false)
}

// 2-tile earthy contact shadow texture: left half = dense trunk AO, right half = softer dappled canopy shade.
function createContactShadeTexture() {
  const w = 256
  const h = 128
  const { c, ctx } = makeCanvas(w, h)
  const rng = makeRng(6617)

  const drawPatch = (ox: number, coreAlpha: number, midAlpha: number, outerAlpha: number, mottles: number) => {
    const cx = ox + h * 0.5
    const cy = h * 0.5
    ctx.save()
    ctx.beginPath()
    ctx.rect(ox, 0, h, h)
    ctx.clip()

    const grad = ctx.createRadialGradient(cx, cy, h * 0.04, cx, cy, h * 0.47)
    grad.addColorStop(0, `rgba(28,20,13,${coreAlpha})`)
    grad.addColorStop(0.38, `rgba(32,23,15,${midAlpha})`)
    grad.addColorStop(0.7, `rgba(36,26,17,${outerAlpha})`)
    grad.addColorStop(1, 'rgba(36,26,17,0)')
    ctx.fillStyle = grad
    ctx.fillRect(ox, 0, h, h)

    for (let i = 0; i < mottles; i++) {
      const a = rng() * Math.PI * 2
      const d = Math.sqrt(rng()) * h * 0.34
      const r = range(rng, 5, 16)
      const bx = cx + Math.cos(a) * d
      const by = cy + Math.sin(a) * d
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, r)
      g.addColorStop(0, `rgba(26,19,12,${(range(rng, 0.07, 0.18) * (coreAlpha / 0.54)).toFixed(2)})`)
      g.addColorStop(1, 'rgba(26,19,12,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(bx, by, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  drawPatch(0, 0.54, 0.35, 0.14, 28)
  drawPatch(h, 0.34, 0.24, 0.1, 36)

  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

const _tan = new T.Vector3()
const _nrm = new T.Vector3()
const _bin = new T.Vector3()
const _tmpA = new T.Vector3()
const _tmpB = new T.Vector3()
const _tmpC = new T.Vector3()
const _col = new T.Color()

// Smooth tapered curved wood tube with parallel-transport framing and optional root flare.
function addBranchTube(
  wood: MeshBatch,
  points: readonly T.Vector3[],
  rStart: number,
  rEnd: number,
  radialSegs: number,
  baseColor: T.Color,
  tipColor: T.Color,
  rootFlare: boolean,
) {
  const rings = points.length
  if (rings < 2) return

  // Compute initial tangent and orthogonal frame.
  _tan.subVectors(points[1], points[0]).normalize()
  _tmpA.set(Math.abs(_tan.x) < 0.85 ? 1 : 0, Math.abs(_tan.x) < 0.85 ? 0 : 1, 0)
  _nrm.crossVectors(_tan, _tmpA).normalize()
  _bin.crossVectors(_tan, _nrm).normalize()

  let vCoord = 0
  const ringStarts: number[] = []

  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1)
    if (i > 0) {
      vCoord += points[i].distanceTo(points[i - 1]) * 0.45
      if (i < rings - 1) {
        _tan.subVectors(points[i + 1], points[i - 1]).normalize()
      } else {
        _tan.subVectors(points[i], points[i - 1]).normalize()
      }
      // Parallel transport previous normal to avoid twist.
      const dot = _nrm.dot(_tan)
      _nrm.addScaledVector(_tan, -dot)
      if (_nrm.lengthSq() < 1e-6) {
        _tmpA.set(Math.abs(_tan.x) < 0.85 ? 1 : 0, Math.abs(_tan.x) < 0.85 ? 0 : 1, 0)
        _nrm.crossVectors(_tan, _tmpA)
      }
      _nrm.normalize()
      _bin.crossVectors(_tan, _nrm).normalize()
    }

    let radius = T.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.88))
    if (rootFlare && i === 0) radius *= 1.52
    else if (rootFlare && i === 1) radius *= 1.12

    // Bake subtle ground-contact AO darkening near roots.
    _col.copy(baseColor).lerp(tipColor, t)
    if (rootFlare && i === 0) _col.multiplyScalar(0.56)
    else if (rootFlare && i === 1) _col.multiplyScalar(0.84)

    const p = points[i]
    ringStarts.push(wood.vertexCount())
    for (let s = 0; s <= radialSegs; s++) {
      const a = (s / radialSegs) * Math.PI * 2
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      // Gentle organic fluting at root collar.
      const flute = rootFlare && i === 0 ? 1 + 0.14 * Math.sin(a * 3) : 1
      const nx = _nrm.x * ca + _bin.x * sa
      const ny = _nrm.y * ca + _bin.y * sa
      const nz = _nrm.z * ca + _bin.z * sa
      wood.pushVertex(
        p.x + nx * radius * flute,
        p.y + ny * radius * flute,
        p.z + nz * radius * flute,
        nx,
        ny,
        nz,
        s / radialSegs,
        vCoord,
        _col.r,
        _col.g,
        _col.b,
      )
    }
  }

  for (let i = 0; i < rings - 1; i++) {
    const a0 = ringStarts[i]
    const b0 = ringStarts[i + 1]
    for (let s = 0; s < radialSegs; s++) {
      const v0 = a0 + s
      const v1 = a0 + s + 1
      const v2 = b0 + s
      const v3 = b0 + s + 1
      wood.pushTri(v0, v1, v3)
      wood.pushTri(v0, v3, v2)
    }
  }
}

// 5-vertex gently domed/cupped foliage cluster (4 front tris + 4 back tris sharing
// the exact same blended outward canopy normal so FrontSide lighting never dark-flips).
function addCuppedFoliageCard(
  batch: MeshBatch,
  center: T.Vector3,
  right: T.Vector3,
  up: T.Vector3,
  forward: T.Vector3,
  width: number,
  height: number,
  cupDepth: number,
  tileIdx: number,
  crownCenter: T.Vector3,
  crownRx: number,
  crownRy: number,
  crownRz: number,
  lobeCenter: T.Vector3 | null,
  palette: TreePalette,
  cardShade: number,
  normalBlend: number,
) {
  const tx = tileIdx & 1
  const ty = (tileIdx >> 1) & 1
  const pad = 0.004
  const u0 = tx * 0.5 + pad
  const u1 = (tx + 1) * 0.5 - pad
  const v0 = (1 - ty) * 0.5 + pad
  const v1 = (2 - ty) * 0.5 - pad
  const um = (u0 + u1) * 0.5
  const vm = (v0 + v1) * 0.5

  const hw = width * 0.5
  const hh = height * 0.5

  // 4 perimeter corners + 1 bowed center vertex so cards never vanish edge-on.
  const pts: [number, number, number, number, number][] = [
    [
      center.x - right.x * hw - up.x * hh,
      center.y - right.y * hw - up.y * hh,
      center.z - right.z * hw - up.z * hh,
      u0,
      v0,
    ],
    [
      center.x + right.x * hw - up.x * hh,
      center.y + right.y * hw - up.y * hh,
      center.z + right.z * hw - up.z * hh,
      u1,
      v0,
    ],
    [
      center.x + right.x * hw + up.x * hh,
      center.y + right.y * hw + up.y * hh,
      center.z + right.z * hw + up.z * hh,
      u1,
      v1,
    ],
    [
      center.x - right.x * hw + up.x * hh,
      center.y - right.y * hw + up.y * hh,
      center.z - right.z * hw + up.z * hh,
      u0,
      v1,
    ],
    [
      center.x + forward.x * cupDepth,
      center.y + forward.y * cupDepth,
      center.z + forward.z * cupDepth,
      um,
      vm,
    ],
  ]

  const frontIdx: number[] = []
  const backIdx: number[] = []

  for (let i = 0; i < 5; i++) {
    const [px, py, pz, u, v] = pts[i]
    const dx = (px - crownCenter.x) / crownRx
    const dy = (py - crownCenter.y) / crownRy
    const dz = (pz - crownCenter.z) / crownRz

    // Volumetric crown-outward normal with subtle upward sky bias.
    _tmpA.set(dx, dy + 0.34, dz)
    if (_tmpA.lengthSq() < 1e-5) _tmpA.set(0, 1, 0)
    else _tmpA.normalize()

    if (lobeCenter) {
      _tmpB.set(px - lobeCenter.x, py - lobeCenter.y + 0.45, pz - lobeCenter.z)
      if (_tmpB.lengthSq() > 1e-5) {
        _tmpB.normalize()
        _tmpA.lerp(_tmpB, 0.34).normalize()
      }
    }

    // Blend subtle per-card directional breakup so the canopy doesn't look overly smooth.
    _tmpC.copy(forward).multiplyScalar(i === 4 ? 1 : 0.65)
    _tmpA.lerp(_tmpC, 1 - normalBlend).normalize()

    // Interior AO + height gradient from deep shaded core to warm sunlit outer crown.
    const radialDist = Math.min(1.25, Math.sqrt(dx * dx + dy * dy * 0.72 + dz * dz))
    const heightFactor = T.MathUtils.clamp((dy + 0.95) * 0.54, 0, 1)
    const ao = T.MathUtils.clamp(0.5 + 0.48 * radialDist, 0.48, 1.06) * (0.76 + 0.32 * heightFactor)

    if (heightFactor < 0.5) {
      _col.copy(palette.base).lerp(palette.mid, heightFactor * 2)
    } else {
      _col.copy(palette.mid).lerp(palette.tip, (heightFactor - 0.5) * 2)
    }
    _col.multiplyScalar(ao * cardShade)

    frontIdx.push(batch.pushVertex(px, py, pz, _tmpA.x, _tmpA.y, _tmpA.z, u, v, _col.r, _col.g, _col.b))
    backIdx.push(batch.pushVertex(px, py, pz, _tmpA.x, _tmpA.y, _tmpA.z, u, v, _col.r, _col.g, _col.b))
  }

  // Front fan (CCW) around raised center vertex 4.
  batch.pushTri(frontIdx[0], frontIdx[1], frontIdx[4])
  batch.pushTri(frontIdx[1], frontIdx[2], frontIdx[4])
  batch.pushTri(frontIdx[2], frontIdx[3], frontIdx[4])
  batch.pushTri(frontIdx[3], frontIdx[0], frontIdx[4])

  // Back fan (CW) sharing the same outward canopy normal.
  batch.pushTri(backIdx[1], backIdx[0], backIdx[4])
  batch.pushTri(backIdx[2], backIdx[1], backIdx[4])
  batch.pushTri(backIdx[3], backIdx[2], backIdx[4])
  batch.pushTri(backIdx[0], backIdx[3], backIdx[4])
}

// Grounded contact shade on the valley dirt (ground top is y = -0.07 in ground.ts).
// Sun direction from lights[0] offset (-49, 54, +38) casts shadows toward (+0.79, -0.61).
const SUN_SHADOW_X = 0.79
const SUN_SHADOW_Z = -0.61
const SHADE_Y = -0.042

function addContactShade(
  shade: MeshBatch,
  x: number,
  z: number,
  baseRadius: number,
  canopyRadius: number,
  treeHeight: number,
  rng: () => number,
) {
  const pushDisc = (cx: number, cz: number, rx: number, rz: number, rot: number, tile: 0 | 1) => {
    const cr = Math.cos(rot)
    const sr = Math.sin(rot)
    const base = shade.vertexCount()
    const u0 = tile === 0 ? 0.01 : 0.51
    const u1 = tile === 0 ? 0.49 : 0.99
    const corners: readonly [number, number, number, number][] = [
      [-rx, -rz, u0, 0.01],
      [rx, -rz, u1, 0.01],
      [rx, rz, u1, 0.99],
      [-rx, rz, u0, 0.99],
    ]
    for (const [lx, lz, u, v] of corners) {
      const wx = cx + lx * cr - lz * sr
      const wz = cz + lx * sr + lz * cr
      shade.pushVertex(wx, SHADE_Y, wz, 0, 1, 0, u, v, 1, 1, 1)
    }
    shade.pushTri(base, base + 2, base + 1)
    shade.pushTri(base, base + 3, base + 2)
  }

  // Tight ambient-occlusion shadow directly beneath trunk and lower canopy.
  pushDisc(x, z, baseRadius, baseRadius * range(rng, 0.88, 1.12), rng() * Math.PI, 0)

  // Softly offset canopy ground shadow along the valley sunlight direction.
  const shift = Math.min(3.8, treeHeight * 0.17)
  const stretch = canopyRadius * range(rng, 1.18, 1.48)
  const cross = canopyRadius * range(rng, 0.85, 1.06)
  const sunAngle = Math.atan2(SUN_SHADOW_Z, SUN_SHADOW_X)
  pushDisc(
    x + SUN_SHADOW_X * shift,
    z + SUN_SHADOW_Z * shift,
    stretch,
    cross,
    sunAngle + range(rng, -0.14, 0.14),
    1,
  )
}

const _cardRight = new T.Vector3()
const _cardUp = new T.Vector3()
const _cardFwd = new T.Vector3()
const _cardPos = new T.Vector3()
const _crownCenter = new T.Vector3()

// Tall slender Himalayan / Lombardy Poplar with feathery irregular silhouette.
function buildPoplar(
  x: number,
  z: number,
  height: number,
  maxRadius: number,
  rng: () => number,
  wood: MeshBatch,
  poplarLeaves: MeshBatch,
  shade: MeshBatch,
) {
  const palette = pick(rng, POPLAR_PALETTES)
  const barkBase = new T.Color(0x938978).offsetHSL(range(rng, -0.02, 0.02), 0, range(rng, -0.05, 0.05))
  const barkTip = new T.Color(0xb0a795)

  const leanX = range(rng, -0.045, 0.045) * height
  const leanZ = range(rng, -0.045, 0.045) * height
  const bendX = range(rng, -0.22, 0.22)
  const bendZ = range(rng, -0.22, 0.22)

  // Slender tapering sinuous trunk rising to 86% of total height.
  const trunkTopY = height * 0.86
  const trunkPts: T.Vector3[] = []
  const trunkSteps = mobileGpu ? 5 : 6
  for (let i = 0; i <= trunkSteps; i++) {
    const t = i / trunkSteps
    const py = i === 0 ? -0.24 : t * trunkTopY
    const sway = Math.sin(t * Math.PI)
    trunkPts.push(
      new T.Vector3(
        x + leanX * t + bendX * sway,
        py,
        z + leanZ * t + bendZ * sway,
      ),
    )
  }

  const trunkR = T.MathUtils.clamp(height * 0.0145, 0.14, 0.26)
  addBranchTube(wood, trunkPts, trunkR, trunkR * 0.14, mobileGpu ? 4 : 5, barkBase, barkTip, true)

  const sampleTrunk = (frac: number) => {
    const t = T.MathUtils.clamp(frac / 0.86, 0, 1)
    const sway = Math.sin(t * Math.PI)
    return new T.Vector3(
      x + leanX * t + bendX * sway,
      frac * height,
      z + leanZ * t + bendZ * sway,
    )
  }

  // Steep ascending poplar branches peeking naturally through gaps in the feathery crown.
  const branchCount = mobileGpu ? Math.floor(range(rng, 5, 8)) : Math.floor(range(rng, 8, 12))
  const goldenAngle = 2.39996323
  const phase = rng() * Math.PI * 2
  for (let i = 0; i < branchCount; i++) {
    const frac = range(rng, 0.17, 0.78)
    const start = sampleTrunk(frac)
    const az = phase + i * goldenAngle + range(rng, -0.35, 0.35)
    const ca = Math.cos(az)
    const sa = Math.sin(az)

    const env = Math.pow(Math.sin(Math.pow(frac, 0.76) * Math.PI), 0.72)
    const bLen = height * range(rng, 0.16, 0.28) * (0.45 + 0.65 * env)
    const spread = maxRadius * range(rng, 0.42, 0.78) * (0.45 + 0.65 * env)

    const p1 = new T.Vector3(
      start.x + ca * spread * 0.62,
      start.y + bLen * 0.48,
      start.z + sa * spread * 0.62,
    )
    const p2 = new T.Vector3(
      start.x + ca * spread * 0.86,
      start.y + bLen,
      start.z + sa * spread * 0.86,
    )
    const r0 = trunkR * (0.36 - frac * 0.22)
    addBranchTube(wood, [start, p1, p2], Math.max(0.032, r0), 0.015, 3, barkBase, barkTip, false)
  }

  // Feathery ascending foliage column with wispy irregular silhouette.
  const crownBase = height * range(rng, 0.15, 0.21)
  const crownH = height - crownBase
  _crownCenter.set(x + leanX * 0.62, crownBase + crownH * 0.46, z + leanZ * 0.62)

  const cardCount = mobileGpu ? Math.floor(range(rng, 18, 24)) : Math.floor(range(rng, 28, 39))
  const irregularityPhase = rng() * Math.PI * 2
  const spireCount = mobileGpu ? 2 : 3

  for (let i = 0; i < cardCount; i++) {
    const t = i / (cardCount - 1)
    const y = crownBase + t * crownH * 0.96
    const centerAtY = sampleTrunk(Math.min(0.86, y / height))

    // Lombardy flame envelope with organic bumps so crown silhouette is naturally irregular.
    const baseEnv = Math.pow(Math.sin(Math.pow(Math.max(0.04, t), 0.74) * Math.PI), 0.72)
    const bump = 1 + 0.22 * Math.sin(t * 11.5 + irregularityPhase)
    const rEnv = maxRadius * Math.max(0.18, baseEnv * bump)

    const az = phase + i * goldenAngle + range(rng, -0.4, 0.4)
    const radialFrac = t > 0.84 ? range(rng, 0.05, 0.35) : range(rng, 0.22, 0.82)
    const ox = Math.cos(az) * rEnv * radialFrac
    const oz = Math.sin(az) * rEnv * radialFrac

    _cardPos.set(
      centerAtY.x + ox + range(rng, -0.18, 0.18),
      y + range(rng, -0.22, 0.22),
      centerAtY.z + oz + range(rng, -0.18, 0.18),
    )

    // Orient cards largely upright with varied azimuths so feathery leaves point skyward.
    const faceAz = az + range(rng, -0.85, 0.85)
    const tiltOut = t > 0.84 ? range(rng, 0.02, 0.14) : range(rng, 0.12, 0.36)
    const cf = Math.cos(faceAz)
    const sf = Math.sin(faceAz)
    _cardRight.set(-sf, 0, cf)
    _cardUp.set(cf * Math.sin(tiltOut), Math.cos(tiltOut), sf * Math.sin(tiltOut)).normalize()
    _cardFwd.crossVectors(_cardRight, _cardUp).normalize()

    const tile =
      t > 0.76 ? 0 : t < 0.24 ? (rng() < 0.65 ? 3 : 1) : rng() < 0.48 ? 1 : rng() < 0.78 ? 2 : 3
    const cardW = rEnv * range(rng, 1.32, 1.85) + (t > 0.82 ? 0.55 : 0.35)
    const cardH = cardW * range(rng, 1.25, 1.65)
    const shadeJitter = range(rng, 0.9, 1.09)

    addCuppedFoliageCard(
      poplarLeaves,
      _cardPos,
      _cardRight,
      _cardUp,
      _cardFwd,
      cardW,
      cardH,
      cardW * 0.22,
      tile,
      _crownCenter,
      maxRadius * 1.15,
      crownH * 0.56,
      maxRadius * 1.15,
      null,
      palette,
      shadeJitter,
      0.8,
    )
  }

  // Wispy crossed spire plumes right at the top so the poplar crown tapers finely to the sky.
  const tipPos = sampleTrunk(0.86)
  for (let s = 0; s < spireCount; s++) {
    const az = phase + (s / spireCount) * Math.PI + range(rng, -0.2, 0.2)
    _cardPos.set(
      tipPos.x + range(rng, -0.14, 0.14),
      height - maxRadius * 0.65 + s * 0.18,
      tipPos.z + range(rng, -0.14, 0.14),
    )
    _cardRight.set(-Math.sin(az), 0, Math.cos(az))
    _cardUp.set(range(rng, -0.08, 0.08), 1, range(rng, -0.08, 0.08)).normalize()
    _cardFwd.crossVectors(_cardRight, _cardUp).normalize()
    const w = maxRadius * range(rng, 0.95, 1.28)
    const h = w * range(rng, 1.65, 2.05)
    addCuppedFoliageCard(
      poplarLeaves,
      _cardPos,
      _cardRight,
      _cardUp,
      _cardFwd,
      w,
      h,
      w * 0.18,
      0,
      _crownCenter,
      maxRadius * 1.15,
      crownH * 0.56,
      maxRadius * 1.15,
      null,
      palette,
      range(rng, 1.0, 1.12),
      0.84,
    )
  }

  addContactShade(shade, x, z, Math.max(1.3, maxRadius * 0.92), maxRadius * 1.2, height, rng)
}

// Broad gnarled Baltistan apricot / mulberry orchard tree with forked boughs & billowing leafy canopy.
function buildApricot(
  x: number,
  z: number,
  height: number,
  crownRadius: number,
  rng: () => number,
  wood: MeshBatch,
  apricotLeaves: MeshBatch,
  shade: MeshBatch,
) {
  const palette = pick(rng, APRICOT_PALETTES)
  const barkBase = new T.Color(0x6c594a).offsetHSL(range(rng, -0.02, 0.02), 0, range(rng, -0.05, 0.04))
  const barkTip = new T.Color(0x887462)

  const forkY = height * range(rng, 0.25, 0.34)
  const leanX = range(rng, -0.35, 0.35)
  const leanZ = range(rng, -0.35, 0.35)
  const trunkR = T.MathUtils.clamp(crownRadius * 0.078 + height * 0.012, 0.16, 0.33)

  // Crooked gnarled lower trunk with flared roots.
  const p0 = new T.Vector3(x, -0.25, z)
  const p1 = new T.Vector3(x + leanX * 0.28 + range(rng, -0.1, 0.1), forkY * 0.38, z + leanZ * 0.28 + range(rng, -0.1, 0.1))
  const p2 = new T.Vector3(x + leanX * 0.72 + range(rng, -0.12, 0.12), forkY * 0.74, z + leanZ * 0.72 + range(rng, -0.12, 0.12))
  const forkPt = new T.Vector3(x + leanX, forkY, z + leanZ)
  addBranchTube(wood, [p0, p1, p2, forkPt], trunkR, trunkR * 0.74, mobileGpu ? 5 : 6, barkBase, barkTip, true)

  // Forked primary limbs & secondary branches creating natural leafy sub-crowns.
  const limbCount = mobileGpu ? Math.floor(range(rng, 3, 5)) : Math.floor(range(rng, 4, 6))
  const baseAz = rng() * Math.PI * 2
  const lobes: { center: T.Vector3; radius: number }[] = []

  const crownMidY = forkY + (height - forkY) * 0.56
  _crownCenter.set(x + leanX, crownMidY, z + leanZ)

  for (let i = 0; i < limbCount; i++) {
    const az = baseAz + (i / limbCount) * Math.PI * 2 + range(rng, -0.36, 0.36)
    const ca = Math.cos(az)
    const sa = Math.sin(az)

    const reach = crownRadius * range(rng, 0.52, 0.84)
    const rise = (height - forkY) * range(rng, 0.48, 0.78)
    const mid = new T.Vector3(
      forkPt.x + ca * reach * 0.48 + range(rng, -0.22, 0.22),
      forkPt.y + rise * 0.56 + range(rng, -0.12, 0.16),
      forkPt.z + sa * reach * 0.48 + range(rng, -0.22, 0.22),
    )
    const tip = new T.Vector3(
      forkPt.x + ca * reach,
      forkPt.y + rise,
      forkPt.z + sa * reach,
    )

    const limbR = trunkR * range(rng, 0.46, 0.62)
    addBranchTube(wood, [forkPt, mid, tip], limbR, limbR * 0.26, mobileGpu ? 3 : 4, barkBase, barkTip, false)
    lobes.push({ center: tip.clone(), radius: crownRadius * range(rng, 0.44, 0.62) })

    // Secondary forks radiating outward and upward from each primary limb.
    const subCount = mobileGpu ? 2 : rng() < 0.55 ? 3 : 2
    for (let j = 0; j < subCount; j++) {
      const origin = j === 0 ? mid : mid.clone().lerp(tip, range(rng, 0.45, 0.85))
      const subAz = az + (j === 0 ? -1 : j === 1 ? 1 : 0.15) * range(rng, 0.42, 0.88)
      const subReach = crownRadius * range(rng, 0.34, 0.56)
      const subRise = (height - forkY) * range(rng, 0.22, 0.48)
      const subMid = new T.Vector3(
        origin.x + Math.cos(subAz) * subReach * 0.52,
        origin.y + subRise * 0.55,
        origin.z + Math.sin(subAz) * subReach * 0.52,
      )
      const subTip = new T.Vector3(
        origin.x + Math.cos(subAz) * subReach,
        origin.y + subRise,
        origin.z + Math.sin(subAz) * subReach,
      )
      addBranchTube(wood, [origin, subMid, subTip], limbR * 0.45, 0.022, 3, barkBase, barkTip, false)
      lobes.push({ center: subTip, radius: crownRadius * range(rng, 0.34, 0.5) })
    }
  }

  // Central upper crown leader limb for organic billowing top profile.
  const leaderMid = new T.Vector3(
    forkPt.x + range(rng, -0.35, 0.35),
    forkPt.y + (height - forkY) * 0.46,
    forkPt.z + range(rng, -0.35, 0.35),
  )
  const leaderTip = new T.Vector3(
    forkPt.x + range(rng, -0.5, 0.5),
    height * range(rng, 0.82, 0.92),
    forkPt.z + range(rng, -0.5, 0.5),
  )
  addBranchTube(wood, [forkPt, leaderMid, leaderTip], trunkR * 0.48, 0.03, 3, barkBase, barkTip, false)
  lobes.push({ center: leaderTip, radius: crownRadius * range(rng, 0.46, 0.62) })

  // Populate leafy spray cards around every sub-crown lobe + shaded interior core.
  const crownRy = Math.max(1.5, (height - forkY) * 0.55)
  const cardsPerLobe = mobileGpu ? 2 : 3

  for (let li = 0; li < lobes.length; li++) {
    const lobe = lobes[li]
    const nCards = li < limbCount ? cardsPerLobe + (mobileGpu ? 0 : 1) : cardsPerLobe
    for (let k = 0; k < nCards; k++) {
      const theta = rng() * Math.PI * 2
      const phi = range(rng, -0.45, 0.95)
      const dist = lobe.radius * range(rng, 0.12, 0.72)

      _cardPos.set(
        lobe.center.x + Math.cos(theta) * Math.cos(phi) * dist,
        lobe.center.y + Math.sin(phi) * dist * 0.76,
        lobe.center.z + Math.sin(theta) * Math.cos(phi) * dist,
      )

      // Clamp canopy underside safely above lower trunk so gnarled limbs stay readable.
      const minLeafY = Math.max(forkY * 0.84, 1.55)
      if (_cardPos.y < minLeafY) _cardPos.y = minLeafY + range(rng, 0, 0.35)

      // Varied 3D card orientations (mix of horizontal umbrella sprays and angled side clusters).
      const outX = _cardPos.x - _crownCenter.x
      const outZ = _cardPos.z - _crownCenter.z
      const faceAz = Math.atan2(outZ, outX) + range(rng, -1.1, 1.1)
      const pitch = range(rng, -0.55, 0.88)

      const cf = Math.cos(faceAz)
      const sf = Math.sin(faceAz)
      const cp = Math.cos(pitch)
      const sp = Math.sin(pitch)
      _cardFwd.set(cf * cp, sp, sf * cp).normalize()
      _tmpA.set(0, 1, 0)
      _cardRight.crossVectors(_tmpA, _cardFwd)
      if (_cardRight.lengthSq() < 1e-4) _cardRight.set(1, 0, 0)
      else _cardRight.normalize()
      _cardUp.crossVectors(_cardFwd, _cardRight).normalize()

      // Outer cards use airy scalloped tiles; deeper cards use fuller tiles.
      const isOuter = dist > lobe.radius * 0.45
      const tile = isOuter ? (rng() < 0.55 ? 2 : 0) : rng() < 0.5 ? 1 : 3
      const cardW = lobe.radius * range(rng, 1.25, 1.78)
      const cardH = cardW * range(rng, 0.85, 1.18)

      addCuppedFoliageCard(
        apricotLeaves,
        _cardPos,
        _cardRight,
        _cardUp,
        _cardFwd,
        cardW,
        cardH,
        cardW * 0.24,
        tile,
        _crownCenter,
        crownRadius * 1.08,
        crownRy,
        crownRadius * 1.08,
        lobe.center,
        palette,
        range(rng, 0.88, 1.1),
        0.82,
      )
    }
  }

  // Shaded inner core cards to give rich volume without dark gaps right at the fork.
  const coreCount = mobileGpu ? 3 : 5
  for (let i = 0; i < coreCount; i++) {
    const az = (i / coreCount) * Math.PI * 2 + range(rng, -0.4, 0.4)
    _cardPos.set(
      _crownCenter.x + Math.cos(az) * crownRadius * 0.24,
      _crownCenter.y + range(rng, -0.45, 0.35),
      _crownCenter.z + Math.sin(az) * crownRadius * 0.24,
    )
    _cardRight.set(-Math.sin(az), 0, Math.cos(az))
    _cardUp.set(Math.cos(az) * 0.35, 0.93, Math.sin(az) * 0.35).normalize()
    _cardFwd.crossVectors(_cardRight, _cardUp).normalize()
    const w = crownRadius * range(rng, 0.78, 1.05)
    addCuppedFoliageCard(
      apricotLeaves,
      _cardPos,
      _cardRight,
      _cardUp,
      _cardFwd,
      w,
      w * 0.95,
      w * 0.2,
      3,
      _crownCenter,
      crownRadius * 1.08,
      crownRy,
      crownRadius * 1.08,
      null,
      palette,
      0.82,
      0.85,
    )
  }

  addContactShade(shade, x, z, crownRadius * 0.86, crownRadius * 1.12, height, rng)
}

type TreeSpec = {
  kind: 'poplar' | 'apricot'
  x: number
  z: number
  height: number
  radius: number
}

// Plan organic groves behind both end walls and along the stand-to-house verges.
function planSkarduTrees(rng: () => number): TreeSpec[] {
  const specs: TreeSpec[] = []
  const cx = 52.5

  const fits = (x: number, z: number, minGap: number) => {
    // Keep clear of the 5-story green building around x ≈ 30 on negative z.
    if (z < 0 && Math.abs(x - 30) < 10.2) return false
    for (let i = 0; i < specs.length; i++) {
      const o = specs[i]
      const dx = x - o.x
      const dz = z - o.z
      if (dx * dx + dz * dz < minGap * minGap) return false
    }
    return true
  }

  // Landmark apricot tree framing the corner just right of the green building (as in reference).
  specs.push({ kind: 'apricot', x: 41.6, z: -51.1, height: 7.9, radius: 2.75 })
  // Pair of tall poplars visible behind the terraces on the negative-z skyline.
  specs.push({ kind: 'poplar', x: 14.5, z: -51.6, height: 15.8, radius: 1.75 })
  specs.push({ kind: 'poplar', x: 17.4, z: -52.2, height: 13.6, radius: 1.55 })

  // 1. Primary groves behind both end walls: x = 52.5 +/- (66..75), |z| < 46.
  for (const end of [-1, 1]) {
    // Natural windbreak clusters of tall feathery poplars (mostly slightly further back 68..75).
    const poplarClusters = mobileGpu ? 5 : 6
    for (let c = 0; c < poplarClusters; c++) {
      const cz = -39 + (c + 0.5) * (78 / poplarClusters) + range(rng, -3.5, 3.5)
      const clusterSize = rng() < 0.55 ? 3 : 2
      const baseDist = range(rng, 68.2, 73.6)
      for (let k = 0; k < clusterSize; k++) {
        for (let tries = 0; tries < 14; tries++) {
          const dist = T.MathUtils.clamp(baseDist + range(rng, -2.4, 2.4), 66.2, 74.9)
          const px = cx + end * dist
          const pz = T.MathUtils.clamp(cz + range(rng, -4.6, 4.6), -45.2, 45.2)
          if (!fits(px, pz, 2.45)) continue
          const h = range(rng, 11.8, 18.6) - k * range(rng, 0.4, 1.4)
          const r = range(rng, 1.32, 2.08) * (h / 15)
          specs.push({ kind: 'poplar', x: px, z: pz, height: Math.max(9.8, h), radius: r })
          break
        }
      }
    }

    // Broad, irregular apricot / mulberry orchard trees weaving across 66..74.5 behind the wall.
    const apricotTarget = mobileGpu ? 15 : 20
    let placedApricots = 0
    for (let tries = 0; tries < apricotTarget * 12 && placedApricots < apricotTarget; tries++) {
      const dist = range(rng, 66.2, 74.8)
      const ax = cx + end * dist
      const az = range(rng, -45.2, 45.2)
      const young = rng() < 0.22
      const minGap = young ? 2.8 : 4.1
      if (!fits(ax, az, minGap)) continue
      const h = young ? range(rng, 4.4, 5.9) : range(rng, 6.2, 9.6)
      // Keep crowns right near x = 52.5 +/- 66 from clipping the 2m end wall at +/- 62.
      const wallClearance = Math.max(2.1, dist - 62.6)
      const rawR = young ? range(rng, 1.8, 2.5) : range(rng, 2.7, 4.15)
      specs.push({
        kind: 'apricot',
        x: ax,
        z: az,
        height: h,
        radius: Math.min(rawR, wallClearance),
      })
      placedApricots++
    }

    // A few extra individual poplars filling rhythmic gaps along the end grove.
    const extraPoplars = mobileGpu ? 3 : 5
    for (let e = 0; e < extraPoplars; e++) {
      for (let tries = 0; tries < 14; tries++) {
        const dist = range(rng, 66.4, 74.8)
        const px = cx + end * dist
        const pz = range(rng, -45.0, 45.0)
        if (!fits(px, pz, 2.7)) continue
        const h = range(rng, 10.6, 17.4)
        specs.push({ kind: 'poplar', x: px, z: pz, height: h, radius: range(rng, 1.25, 1.92) })
        break
      }
    }
  }

  // 2. Sideline trees between stands (|z| <= 49) and houses (|z| >= 53): |z| in [50, 53].
  for (const side of [-1, 1]) {
    const sideCount = mobileGpu ? 16 : 22
    let placed = 0
    for (let tries = 0; tries < sideCount * 14 && placed < sideCount; tries++) {
      const x = range(rng, -16, 121)
      const z = side * range(rng, 50.2, 52.8)
      const isPoplar = rng() < 0.64
      if (!fits(x, z, isPoplar ? 3.2 : 4.2)) continue
      if (isPoplar) {
        const h = range(rng, 11.0, 18.0)
        specs.push({
          kind: 'poplar',
          x,
          z,
          height: h,
          radius: range(rng, 1.2, 1.78),
        })
      } else {
        const h = range(rng, 5.5, 8.3)
        specs.push({
          kind: 'apricot',
          x,
          z,
          height: h,
          radius: range(rng, 2.15, 2.85),
        })
      }
      placed++
    }
  }

  return specs
}

export function buildTrees(root: T.Group): void {
  const rng = makeRng(2741)
  const aniso = Math.min(mobileGpu ? 2 : 4, renderer.capabilities.getMaxAnisotropy())

  const barkTex = createBarkTexture(aniso)
  const poplarTex = createPoplarFoliageTexture(aniso)
  const apricotTex = createApricotFoliageTexture(aniso)
  const shadeTex = createContactShadeTexture()

  const wood = new MeshBatch()
  const poplarLeaves = new MeshBatch()
  const apricotLeaves = new MeshBatch()
  const shade = new MeshBatch()

  const specs = planSkarduTrees(rng)
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]
    if (s.kind === 'poplar') {
      buildPoplar(s.x, s.z, s.height, s.radius, rng, wood, poplarLeaves, shade)
    } else {
      buildApricot(s.x, s.z, s.height, s.radius, rng, wood, apricotLeaves, shade)
    }
  }

  const group = new T.Group()
  group.name = 'Skardu trees'

  // 1. Grounded contact shadows (1 draw call).
  const shadeMat = new T.MeshBasicMaterial({
    map: shadeTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const shadeMesh = new T.Mesh(shade.toGeometry(), shadeMat)
  shadeMesh.name = 'Tree contact shade'
  shadeMesh.renderOrder = 1
  group.add(shadeMesh)

  // 2. Merged trunks, forks and branches (1 draw call).
  const woodMat = new T.MeshLambertMaterial({
    map: barkTex,
    vertexColors: true,
  })
  const woodMesh = new T.Mesh(wood.toGeometry(), woodMat)
  woodMesh.name = 'Tree wood'
  group.add(woodMesh)

  // 3. Feathery Himalayan / Lombardy poplar foliage (1 draw call).
  const poplarMat = new T.MeshLambertMaterial({
    map: poplarTex,
    vertexColors: true,
    alphaTest: 0.42,
    side: T.FrontSide,
  })
  const poplarMesh = new T.Mesh(poplarLeaves.toGeometry(), poplarMat)
  poplarMesh.name = 'Poplar foliage'
  group.add(poplarMesh)

  // 4. Leafy apricot / mulberry orchard foliage (1 draw call).
  const apricotMat = new T.MeshLambertMaterial({
    map: apricotTex,
    vertexColors: true,
    alphaTest: 0.42,
    side: T.FrontSide,
  })
  const apricotMesh = new T.Mesh(apricotLeaves.toGeometry(), apricotMat)
  apricotMesh.name = 'Apricot foliage'
  group.add(apricotMesh)

  root.add(group)
}

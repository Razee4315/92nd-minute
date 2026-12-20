import * as THREE from 'three'

// ---------------------------------------------------------------------------
// Deterministic PRNG & color helpers (zero external assets, zero DOM required)
// ---------------------------------------------------------------------------

function makeRng(initialSeed: number) {
  let s = initialSeed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const isMobileGpu =
  typeof window !== 'undefined' &&
  (Boolean(window.matchMedia?.('(any-pointer: coarse)').matches) ||
    (typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)))

const tmpColor = new THREE.Color()

function shiftHex(hex: number, mul: number): number {
  tmpColor.setHex(hex)
  tmpColor.r = Math.min(1, Math.max(0, tmpColor.r * mul))
  tmpColor.g = Math.min(1, Math.max(0, tmpColor.g * mul))
  tmpColor.b = Math.min(1, Math.max(0, tmpColor.b * mul))
  return tmpColor.getHex()
}

// ---------------------------------------------------------------------------
// Procedural CanvasTextures (cached once, lightweight 256x256, mobile-safe)
// ---------------------------------------------------------------------------

interface BuildingMaterials {
  plaster: THREE.MeshLambertMaterial
  stone: THREE.MeshLambertMaterial
  roof: THREE.MeshStandardMaterial
  glass: THREE.MeshStandardMaterial
  wood: THREE.MeshLambertMaterial
  metal: THREE.MeshStandardMaterial
}

let cachedMaterials: BuildingMaterials | undefined

function makeCanvasTex(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeat = true,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) return null
  draw(ctx, size)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
  }
  tex.anisotropy = isMobileGpu ? 2 : 4
  return tex
}

function getMaterials(): BuildingMaterials {
  if (cachedMaterials) return cachedMaterials

  // 1. Weathered Skardu lime plaster / hand-troweled stucco
  const plasterTex = makeCanvasTex(256, (ctx, n) => {
    const rand = makeRng(4109)
    ctx.fillStyle = '#ebe8e2'
    ctx.fillRect(0, 0, n, n)
    // Soft tonal clouds / plaster patchiness
    for (let i = 0; i < 140; i++) {
      const x = rand() * n
      const y = rand() * n
      const r = 10 + rand() * 34
      const v = Math.floor(210 + rand() * 40)
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.12)`
      for (const ox of [-n, 0, n]) {
        for (const oy of [-n, 0, n]) {
          ctx.beginPath()
          ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
    // Faint vertical rain-wash weathering streaks
    for (let i = 0; i < 42; i++) {
      const x = rand() * n
      const w = 1 + rand() * 3.2
      const dark = rand() < 0.7
      ctx.fillStyle = dark ? 'rgba(95,88,80,0.055)' : 'rgba(255,252,245,0.05)'
      ctx.fillRect(x, 0, w, n)
    }
    // Fine stucco sand grain
    for (let i = 0; i < 900; i++) {
      const v = rand() < 0.5 ? 165 : 252
      ctx.fillStyle = `rgba(${v},${v},${v},0.08)`
      ctx.fillRect(rand() * n, rand() * n, 2, 2)
    }
  })

  // 2. Coursed Skardu river-stone & raw concrete-block masonry
  const stoneTex = makeCanvasTex(256, (ctx, n) => {
    const rand = makeRng(8821)
    ctx.fillStyle = '#c8c3bb'
    ctx.fillRect(0, 0, n, n)
    const rows = 10
    const rowH = n / rows
    for (let r = 0; r < rows; r++) {
      const y = r * rowH
      let x = (r % 2) * -14
      while (x < n) {
        const w = 22 + rand() * 26
        const shade = Math.floor(195 + rand() * 52)
        const warm = Math.floor((rand() - 0.5) * 14)
        ctx.fillStyle = `rgb(${Math.min(255, shade + warm)},${shade},${Math.max(0, shade - warm)})`
        ctx.fillRect(x + 1.5, y + 1.5, w - 2.6, rowH - 2.6)
        // Subtle top highlight and bottom shadow on each stone/block
        ctx.fillStyle = 'rgba(255,255,255,0.12)'
        ctx.fillRect(x + 2, y + 1.8, w - 3.6, 2)
        ctx.fillStyle = 'rgba(55,50,46,0.16)'
        ctx.fillRect(x + 1.5, y + rowH - 3, w - 2.6, 2)
        x += w
      }
      // Mortar bed line
      ctx.fillStyle = 'rgba(72,66,60,0.28)'
      ctx.fillRect(0, y, n, 1.8)
    }
    // Grit & dust speckles
    for (let i = 0; i < 550; i++) {
      const v = rand() < 0.5 ? 110 : 245
      ctx.fillStyle = `rgba(${v},${v},${v},0.08)`
      ctx.fillRect(rand() * n, rand() * n, 2, 2)
    }
  })

  // 3. Corrugated galvanized-iron (GI) roofing sheet with weathering & sheet seams
  const roofTex = makeCanvasTex(256, (ctx, n) => {
    const rand = makeRng(6317)
    ctx.fillStyle = '#dedede'
    ctx.fillRect(0, 0, n, n)
    const ribs = 32
    const ribW = n / ribs
    for (let i = 0; i < ribs; i++) {
      const x = i * ribW
      const g = ctx.createLinearGradient(x, 0, x + ribW, 0)
      g.addColorStop(0.0, '#b5b7ba')
      g.addColorStop(0.32, '#f2f3f5')
      g.addColorStop(0.62, '#d9dcdf')
      g.addColorStop(1.0, '#a6a9ad')
      ctx.fillStyle = g
      ctx.fillRect(x, 0, ribW + 0.5, n)
    }
    // Horizontal sheet overlap seams
    for (const sy of [n * 0.34, n * 0.71]) {
      ctx.fillStyle = 'rgba(40,42,46,0.28)'
      ctx.fillRect(0, sy, n, 2.2)
      ctx.fillStyle = 'rgba(255,255,255,0.18)'
      ctx.fillRect(0, sy + 2.2, n, 1.2)
    }
    // Subtle weathering & oxidation speckles
    for (let i = 0; i < 160; i++) {
      const x = rand() * n
      const y = rand() * n
      const r = 2 + rand() * 8
      ctx.fillStyle = rand() < 0.6 ? 'rgba(95,78,66,0.07)' : 'rgba(255,255,255,0.05)'
      ctx.fillRect(x, y, r * 0.5, r * 2.2)
    }
  })

  // 4. Reflective glazed window pane (sky reflection top, dark interior bottom)
  const glassTex = makeCanvasTex(
    128,
    (ctx, n) => {
      const g = ctx.createLinearGradient(0, 0, 0, n)
      g.addColorStop(0.0, '#c2d8ea')
      g.addColorStop(0.38, '#7a95ab')
      g.addColorStop(0.72, '#435869')
      g.addColorStop(1.0, '#2c3a47')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, n, n)
      // Subtle diagonal sky glint
      ctx.fillStyle = 'rgba(235,245,255,0.18)'
      ctx.beginPath()
      ctx.moveTo(0, n * 0.28)
      ctx.lineTo(n * 0.65, 0)
      ctx.lineTo(n * 0.92, 0)
      ctx.lineTo(0, n * 0.55)
      ctx.closePath()
      ctx.fill()
      // Dark inner frame vignette
      ctx.strokeStyle = 'rgba(18,22,28,0.42)'
      ctx.lineWidth = 8
      ctx.strokeRect(4, 4, n - 8, n - 8)
    },
    false,
  )

  cachedMaterials = {
    plaster: new THREE.MeshLambertMaterial({
      map: plasterTex ?? undefined,
      vertexColors: true,
    }),
    stone: new THREE.MeshLambertMaterial({
      map: stoneTex ?? undefined,
      vertexColors: true,
    }),
    roof: new THREE.MeshStandardMaterial({
      map: roofTex ?? undefined,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.28,
    }),
    glass: new THREE.MeshStandardMaterial({
      map: glassTex ?? undefined,
      vertexColors: true,
      roughness: 0.15,
      metalness: 0.34,
    }),
    wood: new THREE.MeshLambertMaterial({
      vertexColors: true,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.42,
    }),
  }
  return cachedMaterials
}

// ---------------------------------------------------------------------------
// Batched Indexed Geometry Accumulator (6 draw calls total for entire town)
// ---------------------------------------------------------------------------

interface Vec3 {
  x: number
  y: number
  z: number
}

interface LocalFrame {
  ox: number
  oy: number
  oz: number
  cos: number
  sin: number
}

class MeshBucket {
  readonly pos: number[] = []
  readonly norm: number[] = []
  readonly uv: number[] = []
  readonly col: number[] = []
  readonly idx: number[] = []
  readonly uvTile: number

  constructor(uvTile = 3.2) {
    this.uvTile = uvTile
  }

  private pushVert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    r: number,
    g: number,
    b: number,
  ): number {
    const i = this.pos.length / 3
    this.pos.push(x, y, z)
    this.norm.push(nx, ny, nz)
    this.uv.push(u, v)
    this.col.push(r, g, b)
    return i
  }

  /**
   * Add a CCW outward-facing quad (p0=BL, p1=BR, p2=TR, p3=TL in world coords).
   * Normal is computed directly from (p1-p0) x (p3-p0) so lighting & winding match.
   */
  addWorldQuad(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    hex: number,
    shadeBottom = 1,
    shadeTop = 1,
  ) {
    const e1x = p1.x - p0.x,
      e1y = p1.y - p0.y,
      e1z = p1.z - p0.z
    const e2x = p3.x - p0.x,
      e2y = p3.y - p0.y,
      e2z = p3.z - p0.z
    let nx = e1y * e2z - e1z * e2y
    let ny = e1z * e2x - e1x * e2z
    let nz = e1x * e2y - e1y * e2x
    const len = Math.hypot(nx, ny, nz)
    if (len < 1e-7) return
    nx /= len
    ny /= len
    nz /= len

    tmpColor.setHex(hex)
    const br = tmpColor.r * shadeBottom,
      bg = tmpColor.g * shadeBottom,
      bb = tmpColor.b * shadeBottom
    const tr = tmpColor.r * shadeTop,
      tg = tmpColor.g * shadeTop,
      tb = tmpColor.b * shadeTop

    const i0 = this.pushVert(p0.x, p0.y, p0.z, nx, ny, nz, u0, v0, br, bg, bb)
    const i1 = this.pushVert(p1.x, p1.y, p1.z, nx, ny, nz, u1, v0, br, bg, bb)
    const i2 = this.pushVert(p2.x, p2.y, p2.z, nx, ny, nz, u1, v1, tr, tg, tb)
    const i3 = this.pushVert(p3.x, p3.y, p3.z, nx, ny, nz, u0, v1, tr, tg, tb)
    this.idx.push(i0, i1, i2, i0, i2, i3)
  }

  /**
   * Add a CCW outward-facing triangle (p0, p1, p2 in world coords).
   */
  addWorldTri(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    u2: number,
    v2: number,
    hex: number,
    s0 = 1,
    s1 = 1,
    s2 = 1,
  ) {
    const e1x = p1.x - p0.x,
      e1y = p1.y - p0.y,
      e1z = p1.z - p0.z
    const e2x = p2.x - p0.x,
      e2y = p2.y - p0.y,
      e2z = p2.z - p0.z
    let nx = e1y * e2z - e1z * e2y
    let ny = e1z * e2x - e1x * e2z
    let nz = e1x * e2y - e1y * e2x
    const len = Math.hypot(nx, ny, nz)
    if (len < 1e-7) return
    nx /= len
    ny /= len
    nz /= len

    tmpColor.setHex(hex)
    const r = tmpColor.r,
      g = tmpColor.g,
      b = tmpColor.b
    const i0 = this.pushVert(p0.x, p0.y, p0.z, nx, ny, nz, u0, v0, r * s0, g * s0, b * s0)
    const i1 = this.pushVert(p1.x, p1.y, p1.z, nx, ny, nz, u1, v1, r * s1, g * s1, b * s1)
    const i2 = this.pushVert(p2.x, p2.y, p2.z, nx, ny, nz, u2, v2, r * s2, g * s2, b * s2)
    this.idx.push(i0, i1, i2)
  }

  toMesh(material: THREE.Material, name: string): THREE.Mesh | null {
    if (this.idx.length === 0) return null
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    geo.setIndex(this.idx)
    geo.computeBoundingSphere()
    const mesh = new THREE.Mesh(geo, material)
    mesh.name = name
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    return mesh
  }
}

interface Buckets {
  plaster: MeshBucket
  stone: MeshBucket
  roof: MeshBucket
  glass: MeshBucket
  wood: MeshBucket
  metal: MeshBucket
}

// ---------------------------------------------------------------------------
// Local-Space Architectural Primitive Builder
// (Local +Z always faces the pitch; y0 is the bottom of every element)
// ---------------------------------------------------------------------------

interface BoxOpts {
  bottomShade?: number
  topShade?: number
  skipBottom?: boolean
  skipTop?: boolean
  skipBack?: boolean
  uvClamp?: boolean
  tiltX?: number
  localYaw?: number
}

class Builder {
  readonly b: Buckets
  frame: LocalFrame = { ox: 0, oy: 0, oz: 0, cos: 1, sin: 0 }

  constructor(b: Buckets) {
    this.b = b
  }

  setFrame(ox: number, oy: number, oz: number, yaw = 0) {
    this.frame = { ox, oy, oz, cos: Math.cos(yaw), sin: Math.sin(yaw) }
  }

  pt(lx: number, ly: number, lz: number): Vec3 {
    const f = this.frame
    return {
      x: f.ox + lx * f.cos + lz * f.sin,
      y: f.oy + ly,
      z: f.oz - lx * f.sin + lz * f.cos,
    }
  }

  quad(
    bucket: MeshBucket,
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    hex: number,
    uSpan = 1,
    vSpan = 1,
    shadeBottom = 1,
    shadeTop = 1,
  ) {
    bucket.addWorldQuad(
      this.pt(p0.x, p0.y, p0.z),
      this.pt(p1.x, p1.y, p1.z),
      this.pt(p2.x, p2.y, p2.z),
      this.pt(p3.x, p3.y, p3.z),
      0,
      0,
      uSpan,
      vSpan,
      hex,
      shadeBottom,
      shadeTop,
    )
  }

  tri(
    bucket: MeshBucket,
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    hex: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    u2: number,
    v2: number,
    s0 = 1,
    s1 = 1,
    s2 = 1,
  ) {
    bucket.addWorldTri(
      this.pt(p0.x, p0.y, p0.z),
      this.pt(p1.x, p1.y, p1.z),
      this.pt(p2.x, p2.y, p2.z),
      u0,
      v0,
      u1,
      v1,
      u2,
      v2,
      hex,
      s0,
      s1,
      s2,
    )
  }

  /**
   * Axis-aligned (or locally rotated/tilted) box centered in X/Z at (cx, cz),
   * resting on y0 with height h.
   */
  box(
    bucket: MeshBucket,
    cx: number,
    y0: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    hex: number,
    opts: BoxOpts = {},
  ) {
    const hw = w * 0.5
    const hd = d * 0.5
    const bs = opts.bottomShade ?? 0.93
    const ts = opts.topShade ?? 1.0
    const tile = bucket.uvTile
    const uw = opts.uvClamp ? 1 : w / tile
    const uh = opts.uvClamp ? 1 : h / tile
    const ud = opts.uvClamp ? 1 : d / tile

    const tiltX = opts.tiltX ?? 0
    const localYaw = opts.localYaw ?? 0
    const hasLocalRot = tiltX !== 0 || localYaw !== 0
    const cy = y0 + h * 0.5
    const cT = Math.cos(tiltX),
      sT = Math.sin(tiltX)
    const cY = Math.cos(localYaw),
      sY = Math.sin(localYaw)

    const corner = (dx: number, dy: number, dz: number): Vec3 => {
      if (!hasLocalRot) return this.pt(cx + dx, y0 + dy, cz + dz)
      // Rotate around box center: tiltX then localYaw
      let rx = dx
      let ry = dy - h * 0.5
      let rz = dz
      if (tiltX !== 0) {
        const ny = ry * cT - rz * sT
        const nz = ry * sT + rz * cT
        ry = ny
        rz = nz
      }
      if (localYaw !== 0) {
        const nx = rx * cY + rz * sY
        const nz = -rx * sY + rz * cY
        rx = nx
        rz = nz
      }
      return this.pt(cx + rx, cy + ry, cz + rz)
    }

    // 8 corners: 0..3 bottom, 4..7 top
    const bFL = corner(-hw, 0, hd)
    const bFR = corner(hw, 0, hd)
    const bBR = corner(hw, 0, -hd)
    const bBL = corner(-hw, 0, -hd)
    const tFL = corner(-hw, h, hd)
    const tFR = corner(hw, h, hd)
    const tBR = corner(hw, h, -hd)
    const tBL = corner(-hw, h, -hd)

    // Front (+Z)
    bucket.addWorldQuad(bFL, bFR, tFR, tFL, 0, 0, uw, uh, hex, bs, ts)
    // Back (-Z)
    if (!opts.skipBack) {
      bucket.addWorldQuad(bBR, bBL, tBL, tBR, 0, 0, uw, uh, hex, bs * 0.96, ts * 0.96)
    }
    // Right (+X)
    bucket.addWorldQuad(bFR, bBR, tBR, tFR, 0, 0, ud, uh, hex, bs * 0.97, ts * 0.97)
    // Left (-X)
    bucket.addWorldQuad(bBL, bFL, tFL, tBL, 0, 0, ud, uh, hex, bs * 0.97, ts * 0.97)
    // Top (+Y)
    if (!opts.skipTop) {
      bucket.addWorldQuad(tFL, tFR, tBR, tBL, 0, 0, uw, ud, hex, ts, ts)
    }
    // Bottom (-Y)
    if (!opts.skipBottom && opts.skipBottom !== undefined) {
      bucket.addWorldQuad(bBL, bBR, bFR, bFL, 0, 0, uw, ud, hex, bs * 0.72, bs * 0.72)
    }
  }

  /**
   * Vertical prism / cylinder centered at (cx, cz), base at y0, height h.
   */
  cylinder(
    bucket: MeshBucket,
    cx: number,
    y0: number,
    cz: number,
    rBottom: number,
    rTop: number,
    h: number,
    segs: number,
    hex: number,
    topCap = true,
  ) {
    const step = (Math.PI * 2) / segs
    const topPts: Vec3[] = []
    for (let i = 0; i < segs; i++) {
      const a0 = i * step
      const a1 = (i + 1) * step
      const c0 = Math.cos(a0),
        s0 = Math.sin(a0)
      const c1 = Math.cos(a1),
        s1 = Math.sin(a1)
      // Outward CCW around +Y: from angle a0 to a1 going +Z -> +X is clockwise from above,
      // so p0=(sin a0, cos a0) -> p1=(sin a1, cos a1) gives outward normal!
      const p0 = this.pt(cx + s0 * rBottom, y0, cz + c0 * rBottom)
      const p1 = this.pt(cx + s1 * rBottom, y0, cz + c1 * rBottom)
      const p2 = this.pt(cx + s1 * rTop, y0 + h, cz + c1 * rTop)
      const p3 = this.pt(cx + s0 * rTop, y0 + h, cz + c0 * rTop)
      bucket.addWorldQuad(p0, p1, p2, p3, i / segs, 0, (i + 1) / segs, 1, hex, 0.92, 1.0)
      topPts.push(p3)
    }
    if (topCap && rTop > 0.005) {
      const center = this.pt(cx, y0 + h, cz)
      for (let i = 0; i < segs; i++) {
        const a = topPts[i]
        const b = topPts[(i + 1) % segs]
        bucket.addWorldTri(center, a, b, 0.5, 0.5, 0, 0, 1, 0, hex, 1.0, 0.96, 0.96)
      }
    }
  }

  /**
   * Pitched corrugated gable roof with solid overhanging eaves, triangular gable walls,
   * fascia bargeboards, and ridge cap.
   */
  gableRoof(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    d: number,
    ridgeH: number,
    overhang: number,
    roofHex: number,
    gableBucket: MeshBucket,
    gableHex: number,
    ridgeAlongX = true,
    fasciaHex = 0x4b443c,
  ) {
    const hw = w * 0.5
    const hd = d * 0.5
    const oh = overhang
    const tile = this.b.roof.uvTile
    const gTile = gableBucket.uvTile

    if (ridgeAlongX) {
      // Ridge runs parallel to local X (front & back slopes)
      const slopeHalf = hd + oh
      const slopeLen = Math.hypot(slopeHalf, ridgeH)
      const pitch = Math.atan2(ridgeH, slopeHalf)
      const thick = 0.14
      const eaveDrop = oh * (ridgeH / hd)
      const roofW = w + oh * 2

      // Left & right gable end triangles in wall material
      this.tri(
        gableBucket,
        { x: cx + hw, y: y0, z: cz + hd },
        { x: cx + hw, y: y0, z: cz - hd },
        { x: cx + hw, y: y0 + ridgeH, z: cz },
        gableHex,
        0,
        0,
        d / gTile,
        0,
        hd / gTile,
        ridgeH / gTile,
        0.96,
        0.96,
        0.86,
      )
      this.tri(
        gableBucket,
        { x: cx - hw, y: y0, z: cz - hd },
        { x: cx - hw, y: y0, z: cz + hd },
        { x: cx - hw, y: y0 + ridgeH, z: cz },
        gableHex,
        0,
        0,
        d / gTile,
        0,
        hd / gTile,
        ridgeH / gTile,
        0.96,
        0.96,
        0.86,
      )

      // Front sloped roof plane (+Z) and Back sloped roof plane (-Z)
      const eaveY = y0 - eaveDrop
      const topY = y0 + ridgeH
      // Front upper & underside soffit
      const fBL = { x: cx - hw - oh, y: eaveY + thick, z: cz + slopeHalf }
      const fBR = { x: cx + hw + oh, y: eaveY + thick, z: cz + slopeHalf }
      const fTR = { x: cx + hw + oh, y: topY + thick, z: cz }
      const fTL = { x: cx - hw - oh, y: topY + thick, z: cz }
      this.quad(this.b.roof, fBL, fBR, fTR, fTL, roofHex, roofW / tile, slopeLen / tile, 0.92, 1.0)

      // Back slope
      const bBL = { x: cx + hw + oh, y: eaveY + thick, z: cz - slopeHalf }
      const bBR = { x: cx - hw - oh, y: eaveY + thick, z: cz - slopeHalf }
      const bTR = { x: cx - hw - oh, y: topY + thick, z: cz }
      const bTL = { x: cx + hw + oh, y: topY + thick, z: cz }
      this.quad(this.b.roof, bBL, bBR, bTR, bTL, roofHex, roofW / tile, slopeLen / tile, 0.9, 0.98)

      // Solid front & back eaves fascia + dark underside soffit strips
      this.box(
        this.b.wood,
        cx,
        eaveY - 0.04,
        cz + slopeHalf - 0.08,
        roofW,
        thick + 0.06,
        0.18,
        fasciaHex,
        { skipBottom: false },
      )
      this.box(
        this.b.wood,
        cx,
        eaveY - 0.04,
        cz - slopeHalf + 0.08,
        roofW,
        thick + 0.06,
        0.18,
        fasciaHex,
        { skipBottom: false },
      )
      // Shadowed eaves soffit under front overhang
      this.quad(
        this.b.wood,
        { x: cx + hw + oh, y: eaveY, z: cz + slopeHalf },
        { x: cx - hw - oh, y: eaveY, z: cz + slopeHalf },
        { x: cx - hw - oh, y: y0, z: cz + hd },
        { x: cx + hw + oh, y: y0, z: cz + hd },
        fasciaHex,
        1,
        1,
        0.58,
        0.52,
      )
      // Gable bargeboard trims on left & right eaves
      for (const sx of [-1, 1]) {
        const bx = cx + sx * (hw + oh - 0.06)
        this.box(
          this.b.wood,
          bx,
          eaveY + ridgeH * 0.5 - 0.02,
          cz + slopeHalf * 0.5,
          0.14,
          0.18,
          slopeLen + 0.06,
          fasciaHex,
          { tiltX: pitch, skipBottom: false },
        )
        this.box(
          this.b.wood,
          bx,
          eaveY + ridgeH * 0.5 - 0.02,
          cz - slopeHalf * 0.5,
          0.14,
          0.18,
          slopeLen + 0.06,
          fasciaHex,
          { tiltX: -pitch, skipBottom: false },
        )
      }
      // Ridge cap beam
      this.box(this.b.metal, cx, topY + thick - 0.02, cz, roofW + 0.06, 0.14, 0.24, shiftHex(roofHex, 0.82))
    } else {
      // Ridge runs parallel to local Z (front triangular gable facing pitch!)
      const slopeHalf = hw + oh
      const slopeLen = Math.hypot(slopeHalf, ridgeH)
      const thick = 0.14
      const eaveDrop = oh * (ridgeH / hw)
      const roofD = d + oh * 2
      const eaveY = y0 - eaveDrop
      const topY = y0 + ridgeH

      // Front & Back gable end triangles
      this.tri(
        gableBucket,
        { x: cx - hw, y: y0, z: cz + hd },
        { x: cx + hw, y: y0, z: cz + hd },
        { x: cx, y: topY, z: cz + hd },
        gableHex,
        0,
        0,
        w / gTile,
        0,
        hw / gTile,
        ridgeH / gTile,
        0.96,
        0.96,
        0.86,
      )
      this.tri(
        gableBucket,
        { x: cx + hw, y: y0, z: cz - hd },
        { x: cx - hw, y: y0, z: cz - hd },
        { x: cx, y: topY, z: cz - hd },
        gableHex,
        0,
        0,
        w / gTile,
        0,
        hw / gTile,
        ridgeH / gTile,
        0.95,
        0.95,
        0.85,
      )

      // Right slope (+X)
      this.quad(
        this.b.roof,
        { x: cx + slopeHalf, y: eaveY + thick, z: cz + hd + oh },
        { x: cx + slopeHalf, y: eaveY + thick, z: cz - hd - oh },
        { x: cx, y: topY + thick, z: cz - hd - oh },
        { x: cx, y: topY + thick, z: cz + hd + oh },
        roofHex,
        roofD / tile,
        slopeLen / tile,
        0.92,
        1.0,
      )
      // Left slope (-X)
      this.quad(
        this.b.roof,
        { x: cx - slopeHalf, y: eaveY + thick, z: cz - hd - oh },
        { x: cx - slopeHalf, y: eaveY + thick, z: cz + hd + oh },
        { x: cx, y: topY + thick, z: cz + hd + oh },
        { x: cx, y: topY + thick, z: cz - hd - oh },
        roofHex,
        roofD / tile,
        slopeLen / tile,
        0.92,
        1.0,
      )
      // Eaves fascias along left & right
      for (const sx of [-1, 1]) {
        this.box(
          this.b.wood,
          cx + sx * (slopeHalf - 0.08),
          eaveY - 0.04,
          cz,
          0.18,
          thick + 0.06,
          roofD,
          fasciaHex,
          { skipBottom: false },
        )
      }
      // Front gable timber fascia rafters
      for (const sx of [-1, 1]) {
        const midX = cx + sx * slopeHalf * 0.5
        const midY = (eaveY + topY) * 0.5 + 0.05
        const pA = { x: cx + sx * slopeHalf, y: eaveY, z: cz + hd + oh }
        const pB = { x: cx, y: topY, z: cz + hd + oh }
        const pC = { x: cx, y: topY + 0.2, z: cz + hd + oh }
        const pD = { x: cx + sx * slopeHalf, y: eaveY + 0.2, z: cz + hd + oh }
        if (sx > 0) this.quad(this.b.wood, pB, pA, pD, pC, fasciaHex, 1, 1, 0.85, 0.92)
        else this.quad(this.b.wood, pA, pB, pC, pD, fasciaHex, 1, 1, 0.85, 0.92)
        void midX
        void midY
      }
      // Ridge cap
      this.box(this.b.metal, cx, topY + thick - 0.02, cz, 0.24, 0.14, roofD + 0.06, shiftHex(roofHex, 0.82))
    }
  }

  /**
   * 4-sided hipped corrugated metal roof with crisp overhanging eaves & dark soffit fascia.
   */
  hipRoof(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    d: number,
    ridgeH: number,
    overhang: number,
    roofHex: number,
    fasciaHex = 0x3b3835,
  ) {
    const ew = w * 0.5 + overhang
    const ed = d * 0.5 + overhang
    const ridgeHalf = Math.max(0.25, ew - ed * 0.82)
    const tile = this.b.roof.uvTile
    const thick = 0.16
    const eaveY = y0
    const topY = y0 + ridgeH

    // Solid fascia rim & dark soffit underside box
    this.box(this.b.wood, cx, eaveY - 0.08, cz, ew * 2, thick + 0.12, ed * 2, fasciaHex, {
      bottomShade: 0.55,
      topShade: 0.78,
      skipBottom: false,
    })

    const fl = { x: cx - ew, y: eaveY + thick, z: cz + ed }
    const fr = { x: cx + ew, y: eaveY + thick, z: cz + ed }
    const br = { x: cx + ew, y: eaveY + thick, z: cz - ed }
    const bl = { x: cx - ew, y: eaveY + thick, z: cz - ed }
    const rl = { x: cx - ridgeHalf, y: topY + thick, z: cz }
    const rr = { x: cx + ridgeHalf, y: topY + thick, z: cz }

    const slopeLen = Math.hypot(ed, ridgeH)
    // Front trapezoidal slope (+Z)
    this.quad(this.b.roof, fl, fr, rr, rl, roofHex, (ew * 2) / tile, slopeLen / tile, 0.92, 1.0)
    // Back trapezoidal slope (-Z)
    this.quad(this.b.roof, br, bl, rl, rr, roofHex, (ew * 2) / tile, slopeLen / tile, 0.88, 0.96)
    // Right hip triangle (+X)
    this.tri(
      this.b.roof,
      fr,
      br,
      rr,
      roofHex,
      0,
      0,
      (ed * 2) / tile,
      0,
      ed / tile,
      slopeLen / tile,
      0.9,
      0.9,
      0.98,
    )
    // Left hip triangle (-X)
    this.tri(
      this.b.roof,
      bl,
      fl,
      rl,
      roofHex,
      0,
      0,
      (ed * 2) / tile,
      0,
      ed / tile,
      slopeLen / tile,
      0.9,
      0.9,
      0.98,
    )
    // Ridge cap
    this.box(
      this.b.metal,
      cx,
      topY + thick - 0.02,
      cz,
      ridgeHalf * 2 + 0.25,
      0.13,
      0.24,
      shiftHex(roofHex, 0.82),
    )
  }

  /**
   * Mono-pitch / shed corrugated metal roof sloping toward +Z (front) with side gable wedges.
   */
  shedRoof(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    d: number,
    frontRise: number,
    backRise: number,
    overhang: number,
    roofHex: number,
    wallBucket: MeshBucket,
    wallHex: number,
  ) {
    const hw = w * 0.5
    const hd = d * 0.5
    const ew = hw + overhang
    const ed = hd + overhang
    const tile = this.b.roof.uvTile
    const wTile = wallBucket.uvTile
    const dy = backRise - frontRise
    const slope = dy / d
    const frontY = y0 + frontRise - overhang * slope
    const backY = y0 + backRise + overhang * slope
    const slopeLen = Math.hypot(ed * 2, backY - frontY)

    // Back wall rise
    if (backRise > 0.05) {
      this.quad(
        wallBucket,
        { x: cx + hw, y: y0, z: cz - hd },
        { x: cx - hw, y: y0, z: cz - hd },
        { x: cx - hw, y: y0 + backRise, z: cz - hd },
        { x: cx + hw, y: y0 + backRise, z: cz - hd },
        wallHex,
        w / wTile,
        backRise / wTile,
        0.94,
        0.88,
      )
    }
    // Side wedges
    this.quad(
      wallBucket,
      { x: cx + hw, y: y0, z: cz + hd },
      { x: cx + hw, y: y0, z: cz - hd },
      { x: cx + hw, y: y0 + backRise, z: cz - hd },
      { x: cx + hw, y: y0 + frontRise, z: cz + hd },
      wallHex,
      d / wTile,
      backRise / wTile,
      0.95,
      0.88,
    )
    this.quad(
      wallBucket,
      { x: cx - hw, y: y0, z: cz - hd },
      { x: cx - hw, y: y0, z: cz + hd },
      { x: cx - hw, y: y0 + frontRise, z: cz + hd },
      { x: cx - hw, y: y0 + backRise, z: cz - hd },
      wallHex,
      d / wTile,
      backRise / wTile,
      0.95,
      0.88,
    )
    // Corrugated metal top plane + fascia lip
    this.quad(
      this.b.roof,
      { x: cx - ew, y: frontY + 0.12, z: cz + ed },
      { x: cx + ew, y: frontY + 0.12, z: cz + ed },
      { x: cx + ew, y: backY + 0.12, z: cz - ed },
      { x: cx - ew, y: backY + 0.12, z: cz - ed },
      roofHex,
      (ew * 2) / tile,
      slopeLen / tile,
      0.92,
      1.0,
    )
    this.box(this.b.wood, cx, frontY - 0.04, cz + ed - 0.08, ew * 2, 0.18, 0.18, 0x47413b, {
      skipBottom: false,
    })
  }
}

// ---------------------------------------------------------------------------
// Reusable Skardu / Baltistan Architectural Detail Assemblies
// ---------------------------------------------------------------------------

interface WindowOpts {
  frameHex?: number
  sillHex?: number
  chajjaHex?: number
  glassHex?: number
  chajja?: boolean
  bars?: boolean
  panes?: 1 | 2 | 4
}

/**
 * Detailed window on the front (+Z) facade at plane zFace.
 * Uses clean >= 0.07m layer separation to prevent any distant z-fighting.
 */
function addWindow(
  g: Builder,
  cx: number,
  yBottom: number,
  zFace: number,
  w: number,
  h: number,
  opts: WindowOpts = {},
) {
  const frameHex = opts.frameHex ?? 0xded8cc
  const sillHex = opts.sillHex ?? 0xb8b1a4
  const chajjaHex = opts.chajjaHex ?? 0x9c9589
  const glassHex = opts.glassHex ?? 0x3b5369
  const panes = opts.panes ?? 2
  const fw = 0.085

  // Outer surround casing proud of wall (+0.07m)
  g.box(g.b.wood, cx, yBottom, zFace + 0.055, w, fw, 0.11, frameHex, { skipBack: true })
  g.box(g.b.wood, cx, yBottom + h - fw, zFace + 0.055, w, fw, 0.11, frameHex, { skipBack: true })
  g.box(g.b.wood, cx - w * 0.5 + fw * 0.5, yBottom, zFace + 0.055, fw, h, 0.11, frameHex, {
    skipBack: true,
  })
  g.box(g.b.wood, cx + w * 0.5 - fw * 0.5, yBottom, zFace + 0.055, fw, h, 0.11, frameHex, {
    skipBack: true,
  })

  // Glazed pane sitting inside the casing (+0.07m in front of wall, recessed behind outer lip)
  g.quad(
    g.b.glass,
    { x: cx - w * 0.5 + fw, y: yBottom + fw, z: zFace + 0.068 },
    { x: cx + w * 0.5 - fw, y: yBottom + fw, z: zFace + 0.068 },
    { x: cx + w * 0.5 - fw, y: yBottom + h - fw, z: zFace + 0.068 },
    { x: cx - w * 0.5 + fw, y: yBottom + h - fw, z: zFace + 0.068 },
    glassHex,
    1,
    1,
    0.85,
    1.05,
  )

  // Center mullion / transom bars (+0.115m)
  if (panes >= 2) {
    g.box(g.b.wood, cx, yBottom + fw, zFace + 0.105, 0.065, h - fw * 2, 0.055, frameHex, {
      skipBack: true,
    })
  }
  if (panes === 4) {
    g.box(g.b.wood, cx, yBottom + h * 0.64, zFace + 0.105, w - fw * 2, 0.06, 0.055, frameHex, {
      skipBack: true,
    })
  }

  // Optional ground-floor iron security grill bars
  if (opts.bars && !isMobileGpu) {
    const count = Math.max(2, Math.floor(w / 0.34))
    for (let i = 1; i < count; i++) {
      const bx = cx - w * 0.5 + (w * i) / count
      g.box(g.b.metal, bx, yBottom + fw, zFace + 0.135, 0.032, h - fw * 2, 0.032, 0x26292e, {
        skipBack: true,
      })
    }
  }

  // Projecting stone/concrete sill
  g.box(g.b.stone, cx, yBottom - 0.09, zFace + 0.11, w + 0.22, 0.11, 0.24, sillHex, {
    bottomShade: 0.78,
    skipBottom: false,
  })

  // Projecting concrete chajja (sun/rain hood) above window
  if (opts.chajja !== false) {
    g.box(g.b.stone, cx, yBottom + h + 0.01, zFace + 0.22, w + 0.36, 0.13, 0.46, chajjaHex, {
      bottomShade: 0.68,
      topShade: 0.96,
      skipBottom: false,
    })
  }
}

/**
 * Simple window on the side (+X or -X) wall of a building for 3/4 corner views.
 */
function addSideWindow(
  g: Builder,
  xFace: number,
  sideSign: 1 | -1,
  yBottom: number,
  cz: number,
  w: number,
  h: number,
  frameHex = 0xd6cfc2,
  glassHex = 0x364d63,
) {
  const off = sideSign * 0.075
  const fw = 0.08
  // Glass quad facing +X or -X
  if (sideSign > 0) {
    g.quad(
      g.b.glass,
      { x: xFace + off, y: yBottom + fw, z: cz + w * 0.5 - fw },
      { x: xFace + off, y: yBottom + fw, z: cz - w * 0.5 + fw },
      { x: xFace + off, y: yBottom + h - fw, z: cz - w * 0.5 + fw },
      { x: xFace + off, y: yBottom + h - fw, z: cz + w * 0.5 - fw },
      glassHex,
      1,
      1,
      0.86,
      1.04,
    )
  } else {
    g.quad(
      g.b.glass,
      { x: xFace + off, y: yBottom + fw, z: cz - w * 0.5 + fw },
      { x: xFace + off, y: yBottom + fw, z: cz + w * 0.5 - fw },
      { x: xFace + off, y: yBottom + h - fw, z: cz + w * 0.5 - fw },
      { x: xFace + off, y: yBottom + h - fw, z: cz - w * 0.5 + fw },
      glassHex,
      1,
      1,
      0.86,
      1.04,
    )
  }
  // Frame & lintel
  g.box(g.b.wood, xFace + sideSign * 0.055, yBottom - 0.06, cz, 0.14, 0.1, w + 0.18, frameHex)
  g.box(g.b.stone, xFace + sideSign * 0.13, yBottom + h, cz, 0.28, 0.12, w + 0.26, 0x9b9488, {
    skipBottom: false,
  })
}

/**
 * Wall-mounted split AC outdoor condenser unit (iconic Skardu hotel detail).
 */
function addACUnit(g: Builder, cx: number, yBottom: number, zFace: number) {
  // Weathered off-white metal casing
  g.box(g.b.metal, cx, yBottom, zFace + 0.2, 0.82, 0.56, 0.36, 0xd8d6cf, {
    bottomShade: 0.84,
    skipBottom: false,
  })
  // Dark circular/octagonal fan grille recess on front-left of casing
  g.box(g.b.wood, cx - 0.12, yBottom + 0.09, zFace + 0.395, 0.4, 0.38, 0.04, 0x26292d, {
    skipBack: true,
  })
  // Mounting L-brackets beneath
  for (const sx of [-0.26, 0.26]) {
    g.box(g.b.metal, cx + sx, yBottom - 0.16, zFace + 0.12, 0.05, 0.18, 0.24, 0x52575e)
  }
}

/**
 * Wrought-iron balcony railing segment spanning x0..x1 at zPos, base at yBase.
 */
function addIronRailing(
  g: Builder,
  x0: number,
  x1: number,
  yBase: number,
  zPos: number,
  height = 0.96,
  hex = 0x23272c,
) {
  const len = x1 - x0
  if (len <= 0.15) return
  const cx = (x0 + x1) * 0.5
  // Top handrail & lower rail
  g.box(g.b.metal, cx, yBase + height - 0.06, zPos, len, 0.065, 0.075, hex)
  g.box(g.b.metal, cx, yBase + 0.12, zPos, len, 0.045, 0.05, hex)
  // Mid decorative bar
  g.box(g.b.metal, cx, yBase + height * 0.55, zPos, len, 0.035, 0.045, hex)
  // Vertical pickets
  const spacing = isMobileGpu ? 0.56 : 0.34
  const count = Math.max(2, Math.round(len / spacing))
  for (let i = 1; i < count; i++) {
    const px = x0 + (len * i) / count
    g.box(g.b.metal, px, yBase + 0.12, zPos, 0.036, height - 0.18, 0.036, hex)
  }
}

/**
 * Traditional Balti projecting carved deodar-wood balcony on front (+Z) wall.
 */
function addBaltiBalcony(
  g: Builder,
  cx: number,
  yFloor: number,
  zFace: number,
  w: number,
  depth = 1.05,
  canopyH = 2.45,
) {
  const woodDark = 0x4e3524
  const woodMid = 0x674730
  const hw = w * 0.5

  // Protruding timber floor joists / corbel brackets underneath
  const joists = Math.max(3, Math.round(w / 1.15))
  for (let i = 0; i < joists; i++) {
    const jx = cx - hw + 0.25 + ((w - 0.5) * i) / Math.max(1, joists - 1)
    g.box(g.b.wood, jx, yFloor - 0.18, zFace + depth * 0.55, 0.14, 0.16, depth + 0.2, woodDark, {
      skipBottom: false,
    })
  }
  // Wooden floor deck
  g.box(g.b.wood, cx, yFloor, zFace + depth * 0.5, w, 0.16, depth, woodMid, { skipBottom: false })
  // Solid lower timber balustrade & open rail above
  g.box(g.b.wood, cx, yFloor + 0.16, zFace + depth - 0.06, w, 0.58, 0.1, woodMid)
  g.box(g.b.wood, cx, yFloor + 0.92, zFace + depth - 0.06, w + 0.08, 0.09, 0.13, woodDark)
  for (const sx of [-1, 1]) {
    g.box(g.b.wood, cx + sx * (hw - 0.06), yFloor + 0.16, zFace + depth * 0.5, 0.1, 0.62, depth, woodMid)
    // Full-height timber balcony corner posts
    g.box(g.b.wood, cx + sx * (hw - 0.08), yFloor + 0.16, zFace + depth - 0.08, 0.14, canopyH, 0.14, woodDark)
  }
  if (w > 3.6) {
    g.box(g.b.wood, cx, yFloor + 0.16, zFace + depth - 0.08, 0.13, canopyH, 0.13, woodDark)
  }
  // Recessed timber balcony door on wall behind
  g.box(g.b.wood, cx, yFloor + 0.16, zFace + 0.055, 1.32, 2.05, 0.09, woodDark, { skipBack: true })
  g.quad(
    g.b.glass,
    { x: cx - 0.52, y: yFloor + 0.95, z: zFace + 0.11 },
    { x: cx + 0.52, y: yFloor + 0.95, z: zFace + 0.11 },
    { x: cx + 0.52, y: yFloor + 2.08, z: zFace + 0.11 },
    { x: cx - 0.52, y: yFloor + 2.08, z: zFace + 0.11 },
    0x33495c,
    1,
    1,
    0.85,
    1.0,
  )
  // Small sloped corrugated tin canopy over balcony
  g.box(g.b.roof, cx, yFloor + canopyH + 0.1, zFace + depth * 0.56, w + 0.4, 0.1, depth + 0.36, 0x6e7378, {
    tiltX: 0.22,
    skipBottom: false,
  })
}

/**
 * Rooftop structures authentic to Skardu: stairwell mumty, plastic water tank,
 * tilted solar panels, satellite dish, stove chimney, or unfinished rebar stubs.
 */
interface RoofFeatureOpts {
  mumty?: boolean
  mumtyHex?: number
  tank?: 'black' | 'blue' | 'none'
  solar?: boolean
  dish?: boolean
  chimney?: boolean
  rebarStubs?: boolean
}

function addRooftopStructures(
  g: Builder,
  cx: number,
  yRoof: number,
  cz: number,
  w: number,
  d: number,
  opts: RoofFeatureOpts,
) {
  const segs = isMobileGpu ? 8 : 12

  // 1. Rooftop Stairwell Mumty (small access room)
  if (opts.mumty) {
    const mw = Math.min(3.1, w * 0.34)
    const md = Math.min(2.7, d * 0.4)
    const mh = 2.25
    const mx = cx - w * 0.24
    const mz = cz - d * 0.12
    const mHex = opts.mumtyHex ?? 0xc8beb0
    g.box(g.b.plaster, mx, yRoof, mz, mw, mh, md, mHex, { bottomShade: 0.88 })
    // Overhanging thin concrete/metal cap
    g.box(g.b.roof, mx, yRoof + mh, mz, mw + 0.42, 0.14, md + 0.42, 0x5c6066, { skipBottom: false })
    // Small door/ventilator on front face
    g.box(g.b.wood, mx + 0.25, yRoof + 0.08, mz + md * 0.5 + 0.04, 0.85, 1.75, 0.08, 0x4b3d33, {
      skipBack: true,
    })
  }

  // 2. Pakistani plastic cylindrical water storage tank on concrete plinth
  if (opts.tank && opts.tank !== 'none') {
    const tx = cx + w * 0.26
    const tz = cz - d * 0.12
    const tankHex = opts.tank === 'blue' ? 0x265f96 : 0x282b30
    // Concrete block plinth
    g.box(g.b.stone, tx, yRoof, tz, 1.36, 0.42, 1.36, 0x8a847c)
    // Tank cylinder + ribbed collar + top cap
    g.cylinder(g.b.metal, tx, yRoof + 0.42, tz, 0.58, 0.56, 1.34, segs, tankHex, true)
    g.cylinder(g.b.metal, tx, yRoof + 0.92, tz, 0.61, 0.61, 0.14, segs, shiftHex(tankHex, 0.88), false)
    g.cylinder(g.b.metal, tx, yRoof + 1.76, tz, 0.22, 0.22, 0.12, segs, shiftHex(tankHex, 1.1), true)
  }

  // 3. Tilted photovoltaic solar panel array (very common in Skardu!)
  if (opts.solar) {
    const sx = cx + w * 0.04
    const sz = cz + d * 0.12
    const pw = Math.min(2.6, w * 0.3)
    // Rear & front steel frame legs
    for (const dx of [-pw * 0.36, pw * 0.36]) {
      g.box(g.b.metal, sx + dx, yRoof, sz - 0.42, 0.06, 0.92, 0.06, 0x707780)
      g.box(g.b.metal, sx + dx, yRoof, sz + 0.42, 0.06, 0.34, 0.06, 0x707780)
    }
    // Silver aluminum frame + dark indigo solar glass tilted at ~28 deg
    g.box(g.b.metal, sx, yRoof + 0.58, sz, pw + 0.12, 0.07, 1.22, 0xbec5cc, {
      tiltX: 0.48,
      skipBottom: false,
    })
    g.box(g.b.glass, sx, yRoof + 0.64, sz + 0.015, pw, 0.03, 1.1, 0x1a3057, {
      tiltX: 0.48,
      uvClamp: true,
    })
  }

  // 4. Small parabolic satellite dish
  if (opts.dish) {
    const dx = cx - w * 0.32
    const dz = cz + d * 0.22
    g.cylinder(g.b.metal, dx, yRoof, dz, 0.045, 0.045, 0.95, 6, 0x6f757c, false)
    g.box(g.b.metal, dx, yRoof + 0.72, dz + 0.08, 0.88, 0.88, 0.1, 0xc9cdd1, {
      tiltX: -0.52,
      localYaw: 0.35,
      skipBottom: false,
    })
    g.box(g.b.metal, dx + 0.08, yRoof + 0.95, dz + 0.34, 0.06, 0.06, 0.48, 0x454a50, {
      tiltX: -0.4,
    })
  }

  // 5. Metal wood-stove chimney pipe (Skardu winter heating)
  if (opts.chimney) {
    const px = cx + w * 0.34
    const pz = cz + d * 0.18
    g.cylinder(g.b.metal, px, yRoof, pz, 0.09, 0.09, 1.55, 6, 0x484c52, false)
    g.box(g.b.metal, px, yRoof + 1.56, pz, 0.32, 0.06, 0.32, 0x3b3f45, { skipBottom: false })
  }

  // 6. Unfinished concrete column stubs along parapet (classic northern Pakistan skyline)
  if (opts.rebarStubs) {
    const xs = [-w * 0.46, 0, w * 0.46]
    for (const sx of xs) {
      for (const sz of [-d * 0.44, d * 0.44]) {
        g.box(g.b.stone, cx + sx, yRoof, cz + sz, 0.3, 0.62, 0.3, 0x827d77)
        if (!isMobileGpu) {
          g.box(g.b.metal, cx + sx - 0.07, yRoof + 0.62, cz + sz, 0.035, 0.45, 0.035, 0x3b3532)
          g.box(g.b.metal, cx + sx + 0.07, yRoof + 0.62, cz + sz, 0.035, 0.38, 0.035, 0x3b3532)
        }
      }
    }
  }
}

/**
 * Low Balti river-stone & whitewashed plaster compound / retaining wall.
 */
function addCompoundWall(
  g: Builder,
  ox: number,
  oz: number,
  yaw: number,
  length: number,
  height: number,
  upperHex: number,
  stoneBaseH = 1.15,
) {
  g.setFrame(ox, 0, oz, yaw)
  const baseH = Math.min(stoneBaseH, height * 0.55)
  g.box(g.b.stone, 0, -0.1, 0, length, baseH + 0.1, 0.58, 0x7c756c, { bottomShade: 0.85 })
  if (height > baseH + 0.2) {
    g.box(g.b.plaster, 0, baseH, 0, length, height - baseH, 0.48, upperHex, { bottomShade: 0.9 })
  }
  // Coping cap & piers
  g.box(g.b.stone, 0, height, 0, length + 0.1, 0.12, 0.58, 0x9b948a)
  const piers = Math.max(2, Math.round(length / 4.2) + 1)
  for (let i = 0; i < piers; i++) {
    const px = -length * 0.5 + (length * i) / (piers - 1)
    g.box(g.b.stone, px, -0.1, 0, 0.56, height + 0.24, 0.66, 0x8d867c, { bottomShade: 0.86 })
  }
}

// ---------------------------------------------------------------------------
// HERO LANDMARK 1: The Iconic Prominent Skardu Green Building (x=30, z=-58)
// Directly replicated from artifacts/skardu-ref.jpg!
// ---------------------------------------------------------------------------

function buildGreenHotel(g: Builder, ox: number, oz: number) {
  g.setFrame(ox, 0, oz, 0)

  const w = 17.6
  const d = 9.2
  const hw = w * 0.5
  const hd = d * 0.5

  // Calibrated rich emerald-kelly green plaster from skardu-ref.jpg
  const greenMain = 0x227a3d
  const greenDeep = 0x165229
  const greenPier = 0x268243
  const slabGrey = 0x62666b
  const ironDark = 0x1f2428
  const roofCharcoal = 0x3b4046

  // 1. Stone foundation plinth + Lower Solid Green Podium (y = 0 .. 7.6)
  // Lower 4.2m sits behind the terrace steps; 4.2..7.6m is the unmistakable
  // bright green solid wall rising right behind the whitewashed terrace in the photo.
  g.box(g.b.stone, 0, -0.12, 0, w + 0.16, 1.35, d + 0.16, 0x6d6a64, { bottomShade: 0.82 })
  g.box(g.b.plaster, 0, 1.23, 0, w, 6.37, d, greenMain, {
    bottomShade: 0.85,
    topShade: 0.94,
  })

  // Dark grilled basement/lower shop vent openings along the podium wall (y ~ 4.7..5.4)
  for (const vx of [-5.2, -1.6, 2.2, 5.8]) {
    g.box(g.b.wood, vx, 4.75, hd + 0.04, 2.1, 0.72, 0.08, 0x1d2522, { skipBack: true })
    for (let k = -2; k <= 2; k++) {
      g.box(g.b.metal, vx + k * 0.4, 4.78, hd + 0.095, 0.035, 0.66, 0.035, 0x3c4347)
    }
  }

  // Iconic clusters of wall-mounted AC outdoor condenser units (exactly like skardu-ref.jpg!)
  // Left cluster of 3, right cluster of 3
  for (const ax of [-6.4, -5.25, -4.1, 2.9, 4.05, 5.2]) {
    addACUnit(g, ax, 5.25, hd)
  }

  // Distinct square glazed window with silver-grey frame in upper-mid solid green wall
  addWindow(g, 0.4, 5.85, hd, 1.55, 1.42, {
    frameHex: 0xcbd0d4,
    sillHex: 0x8f9499,
    chajja: false,
    glassHex: 0x385269,
    panes: 2,
  })
  // Secondary small square window on left bay
  addWindow(g, -6.2, 6.1, hd, 1.25, 1.18, {
    frameHex: 0xcbd0d4,
    sillHex: 0x8f9499,
    chajja: false,
    glassHex: 0x324b60,
    panes: 2,
  })

  // 2. Three Upper Deep-Recessed Veranda / Loggia Stories (y = 7.6 .. 16.3)
  // Each floor has an inset inner structural block (recessed 1.25m from front),
  // outer projecting concrete floor slab, emerald-green masonry piers dividing 5 bays,
  // deep recessed glazed doors & windows inside each bay, and thin dark wrought-iron railings!
  const loggiaDepth = 1.22
  const innerD = d - loggiaDepth
  const innerZ = -loggiaDepth * 0.5
  const floorH = 2.9
  const numUpper = 3
  const upperBaseY = 7.6
  const bays = 5
  const bayW = (w - 0.8) / bays
  const pierW = 0.64

  // Inner recessed core behind all 3 veranda stories (shaded darker emerald inside loggias!)
  g.box(g.b.plaster, 0, upperBaseY, innerZ, w - 0.16, floorH * numUpper, innerD, greenDeep, {
    bottomShade: 0.62,
    topShade: 0.72,
  })

  for (let f = 0; f < numUpper; f++) {
    const fy = upperBaseY + f * floorH

    // Projecting concrete floor slab / cornice band wrapping front and east corner balcony
    g.box(g.b.stone, 0.18, fy - 0.14, 0.18, w + 0.92, 0.24, d + 0.68, slabGrey, {
      bottomShade: 0.72,
      topShade: 0.96,
      skipBottom: false,
    })

    // Shadowed ceiling soffit under next slab inside front loggia
    g.quad(
      g.b.plaster,
      { x: hw, y: fy + floorH - 0.14, z: hd },
      { x: -hw, y: fy + floorH - 0.14, z: hd },
      { x: -hw, y: fy + floorH - 0.14, z: hd - loggiaDepth },
      { x: hw, y: fy + floorH - 0.14, z: hd - loggiaDepth },
      greenDeep,
      1,
      1,
      0.52,
      0.46,
    )

    // Front vertical green masonry piers (6 piers creating 5 deep veranda bays)
    for (let p = 0; p <= bays; p++) {
      const px = -hw + 0.4 + p * bayW
      const pw = p === 0 || p === bays ? 0.78 : pierW
      g.box(g.b.plaster, px, fy + 0.1, hd - 0.22, pw, floorH - 0.24, 0.44, greenPier, {
        bottomShade: 0.88,
        topShade: 0.96,
      })
      // Subtle recessed dark window/vent niche inside each wide pier (seen in skardu-ref.jpg!)
      if (p > 0 && p < bays) {
        g.box(g.b.wood, px, fy + 1.55, hd + 0.04, 0.34, 0.44, 0.06, 0x16221c, { skipBack: true })
      }
    }

    // Inside each bay: dark recessed glazed balcony door + adjacent window + wrought-iron railing
    for (let i = 0; i < bays; i++) {
      const xLeft = -hw + 0.4 + i * bayW + pierW * 0.5
      const xRight = -hw + 0.4 + (i + 1) * bayW - pierW * 0.5
      const bx = (xLeft + xRight) * 0.5
      const innerFrontZ = hd - loggiaDepth

      // Dark bronze/timber glazed balcony doorway on inner wall
      g.box(g.b.wood, bx - 0.42, fy + 0.1, innerFrontZ + 0.05, 1.06, 2.22, 0.09, 0x222624, {
        skipBack: true,
      })
      g.quad(
        g.b.glass,
        { x: bx - 0.84, y: fy + 0.85, z: innerFrontZ + 0.105 },
        { x: bx + 0.0, y: fy + 0.85, z: innerFrontZ + 0.105 },
        { x: bx + 0.0, y: fy + 2.18, z: innerFrontZ + 0.105 },
        { x: bx - 0.84, y: fy + 2.18, z: innerFrontZ + 0.105 },
        0x223442,
        1,
        1,
        0.7,
        0.9,
      )
      // Adjacent glazed room window inside bay
      g.box(g.b.wood, bx + 0.56, fy + 0.96, innerFrontZ + 0.05, 0.96, 1.24, 0.09, 0x262d2b, {
        skipBack: true,
      })
      g.quad(
        g.b.glass,
        { x: bx + 0.16, y: fy + 1.04, z: innerFrontZ + 0.105 },
        { x: bx + 0.96, y: fy + 1.04, z: innerFrontZ + 0.105 },
        { x: bx + 0.96, y: fy + 2.12, z: innerFrontZ + 0.105 },
        { x: bx + 0.16, y: fy + 2.12, z: innerFrontZ + 0.105 },
        0x2a4052,
        1,
        1,
        0.74,
        0.95,
      )

      // Crisp dark wrought-iron balcony railing across front of bay
      addIronRailing(g, xLeft, xRight, fy + 0.1, hd - 0.06, 0.98, ironDark)
    }

    // Wrap-around right-hand (+X) corner balcony railing (clearly visible in skardu-ref.jpg!)
    const sideX = hw + 0.54
    g.box(g.b.metal, sideX, fy + 1.02, 0.2, 0.07, 0.07, d + 0.4, ironDark)
    g.box(g.b.metal, sideX, fy + 0.26, 0.2, 0.05, 0.05, d + 0.4, ironDark)
    for (let kz = -3; kz <= 4; kz++) {
      g.box(g.b.metal, sideX, fy + 0.1, kz * 1.1, 0.045, 0.95, 0.045, ironDark)
    }
    // Side windows on east (+X) & west (-X) walls
    addSideWindow(g, hw, 1, fy + 0.95, -1.2, 1.35, 1.3, 0x2c3632, 0x2b4152)
    addSideWindow(g, -hw, -1, fy + 0.95, -1.2, 1.35, 1.3, 0x2c3632, 0x2b4152)
  }

  // 3. Top Recessed Clerestory / Attic Gallery Strip (y = 16.3 .. 17.35)
  const atticY = upperBaseY + numUpper * floorH
  g.box(g.b.stone, 0.18, atticY - 0.14, 0.18, w + 0.96, 0.24, d + 0.72, slabGrey, {
    skipBottom: false,
  })
  g.box(g.b.plaster, 0, atticY + 0.1, -0.1, w - 0.5, 0.95, d - 0.5, greenDeep, {
    bottomShade: 0.72,
    topShade: 0.62,
  })
  // Clerestory continuous dark-mullioned glazed gallery band
  for (let i = 0; i < bays; i++) {
    const bx = -hw + 0.4 + (i + 0.5) * bayW
    g.quad(
      g.b.glass,
      { x: bx - bayW * 0.42, y: atticY + 0.22, z: hd - 0.28 },
      { x: bx + bayW * 0.42, y: atticY + 0.22, z: hd - 0.28 },
      { x: bx + bayW * 0.42, y: atticY + 0.96, z: hd - 0.28 },
      { x: bx - bayW * 0.42, y: atticY + 0.96, z: hd - 0.28 },
      0x293f52,
      1,
      1,
      0.75,
      0.92,
    )
    addIronRailing(g, bx - bayW * 0.46, bx + bayW * 0.46, atticY + 0.1, hd + 0.08, 0.65, ironDark)
  }

  // 4. Crisp Overhanging Pitched Hipped Corrugated Dark Metal Roof (y = 17.35 .. 19.3)
  g.hipRoof(0, atticY + 1.05, 0, w + 0.2, d + 0.2, 1.95, 1.15, roofCharcoal, 0x26292d)
}

// ---------------------------------------------------------------------------
// HERO LANDMARK 2: Raw Grey Concrete-Block 2-Story Building (from skardu-ref.jpg)
// ---------------------------------------------------------------------------

function buildGreyConcreteBlock(g: Builder, ox: number, oz: number) {
  g.setFrame(ox, 0, oz, 0)
  const w = 11.4
  const d = 7.8
  const hw = w * 0.5
  const hd = d * 0.5
  const h = 10.6

  const rawGrey = 0x73706b
  const rawDark = 0x575450
  const slabGrey = 0x85817a

  // Lower solid stone/concrete foundation + ground level (y = 0..4.5)
  g.box(g.b.stone, 0, -0.1, 0, w, 4.6, d, rawGrey, { bottomShade: 0.82 })

  // Mid concrete band & recessed dark veranda gallery along front (y = 4.5..7.5)
  g.box(g.b.stone, 0, 4.5, -0.5, w, 3.1, d - 1.0, rawDark, { bottomShade: 0.68, topShade: 0.72 })
  g.box(g.b.stone, 0, 4.42, 0.08, w + 0.26, 0.22, d + 0.24, slabGrey, { skipBottom: false })
  g.box(g.b.stone, 0, 7.52, 0.08, w + 0.26, 0.22, d + 0.24, slabGrey, { skipBottom: false })

  // Concrete colonnade pilasters across the recessed veranda gallery
  for (let i = 0; i <= 5; i++) {
    const px = -hw + 0.32 + ((w - 0.64) * i) / 5
    g.box(g.b.stone, px, 4.64, hd - 0.18, 0.42, 2.88, 0.36, rawGrey)
  }
  // Low concrete parapet rail along gallery
  g.box(g.b.stone, 0, 4.64, hd - 0.12, w - 0.2, 0.92, 0.22, rawGrey)

  // Recessed glazed windows inside the gallery
  for (const wx of [-3.4, -1.1, 1.2, 3.5]) {
    g.quad(
      g.b.glass,
      { x: wx - 0.65, y: 5.55, z: hd - 0.92 },
      { x: wx + 0.65, y: 5.55, z: hd - 0.92 },
      { x: wx + 0.65, y: 6.95, z: hd - 0.92 },
      { x: wx - 0.65, y: 6.95, z: hd - 0.92 },
      0x222c34,
      1,
      1,
      0.7,
      0.85,
    )
  }

  // Upper concrete-block story (y = 7.74..10.6) with dark unfinished corner bay opening
  // (matching the distinctive grey unfinished upper floor right of the green building in the photo!)
  g.box(g.b.stone, 1.35, 7.74, 0, w - 2.7, h - 7.74, d, rawGrey, { bottomShade: 0.9 })
  // Left corner unfinished open structural frame bay
  g.box(g.b.stone, -hw + 1.35, 7.74, -0.5, 2.7, h - 7.74, d - 1.0, 0x363432, {
    bottomShade: 0.55,
    topShade: 0.62,
  })
  g.box(g.b.stone, -hw + 0.25, 7.74, hd - 0.25, 0.45, h - 7.74, 0.45, rawGrey)
  g.box(g.b.stone, -hw + 1.35, h - 0.45, hd - 0.2, 2.7, 0.45, 0.4, rawGrey)

  // Upper facade raw windows & concrete piers
  for (const wx of [-0.6, 1.8, 4.0]) {
    addWindow(g, wx, 8.5, hd, 1.25, 1.22, {
      frameHex: 0x454340,
      sillHex: 0x86827b,
      chajja: false,
      glassHex: 0x283846,
      panes: 2,
    })
  }

  // Flat concrete roof slab + low parapet + unfinished concrete column stubs + black tank + solar
  g.box(g.b.stone, 0, h, 0, w + 0.24, 0.22, d + 0.24, slabGrey, { skipBottom: false })
  g.box(g.b.stone, 0, h + 0.22, hd - 0.14, w, 0.58, 0.26, rawGrey)
  g.box(g.b.stone, 0, h + 0.22, -hd + 0.14, w, 0.58, 0.26, rawGrey)
  g.box(g.b.stone, -hw + 0.14, h + 0.22, 0, 0.26, 0.58, d, rawGrey)
  g.box(g.b.stone, hw - 0.14, h + 0.22, 0, 0.26, 0.58, d, rawGrey)

  addRooftopStructures(g, 0, h + 0.22, 0, w, d, {
    tank: 'black',
    solar: true,
    rebarStubs: true,
  })
}

// ---------------------------------------------------------------------------
// HERO LANDMARK 3: Whitewashed Pavilion with Crimson-Red Fascia (from photo)
// ---------------------------------------------------------------------------

function buildWhiteRedPavilion(g: Builder, ox: number, oz: number) {
  g.setFrame(ox, 0, oz, 0)
  const w = 10.2
  const d = 6.6
  const hd = d * 0.5
  const h = 7.6

  const limeWhite = 0xd6d0c4
  const crimsonTrim = 0x992b24

  // Stone base plinth + crisp whitewashed plaster walls
  g.box(g.b.stone, 0, -0.1, 0, w + 0.12, 1.2, d + 0.12, 0x7c766d, { bottomShade: 0.85 })
  g.box(g.b.plaster, 0, 1.1, 0, w, h - 1.1, d, limeWhite, { bottomShade: 0.9, topShade: 0.98 })

  // Bold crimson-red painted roof fascia band wrapping front & sides (just like skardu-ref.jpg!)
  g.box(g.b.plaster, 0, h - 0.72, 0.08, w + 0.28, 0.62, d + 0.24, crimsonTrim, {
    bottomShade: 0.88,
    topShade: 1.0,
    skipBottom: false,
  })
  // Thin projecting eave cap above red fascia
  g.box(g.b.stone, 0, h - 0.1, 0.16, w + 0.55, 0.18, d + 0.46, 0x8f8a82, { skipBottom: false })

  // Shaded veranda / dark shopfront openings along upper terrace level
  for (const sx of [-3.1, 0.0, 3.1]) {
    g.box(g.b.wood, sx, 4.4, hd + 0.045, 2.25, 2.1, 0.09, 0x26292d, { skipBack: true })
    // Corrugated shutter / dark recessed glazed transom
    g.box(g.b.roof, sx, 4.45, hd + 0.1, 2.05, 1.45, 0.06, 0x5c6872, { skipBack: true })
    g.quad(
      g.b.glass,
      { x: sx - 0.98, y: 5.95, z: hd + 0.11 },
      { x: sx + 0.98, y: 5.95, z: hd + 0.11 },
      { x: sx + 0.98, y: 6.42, z: hd + 0.11 },
      { x: sx - 0.98, y: 6.42, z: hd + 0.11 },
      0x2b3e50,
      1,
      1,
      0.8,
      0.96,
    )
  }

  // Low whitewashed roof parapet + blue water tank + satellite dish
  g.box(g.b.plaster, 0, h + 0.08, hd - 0.14, w, 0.55, 0.24, limeWhite)
  g.box(g.b.plaster, 0, h + 0.08, -hd + 0.14, w, 0.55, 0.24, limeWhite)
  addRooftopStructures(g, 0, h + 0.08, 0, w, d, {
    tank: 'blue',
    dish: true,
    chimney: true,
  })
}

// ---------------------------------------------------------------------------
// HERO DETAIL 4 & 5: Pale Mint Utility Kiosk & Red Shed + Cobalt Blue Wall
// ---------------------------------------------------------------------------

function buildMintKiosk(g: Builder, ox: number, oz: number) {
  g.setFrame(ox, 0, oz, 0)
  const w = 4.6
  const d = 4.4
  const hd = d * 0.5
  const h = 6.9
  g.box(g.b.stone, 0, -0.1, 0, w + 0.1, 1.0, d + 0.1, 0x7a756d)
  g.box(g.b.plaster, 0, 0.9, 0, w, h - 0.9, d, 0x9abaa6, { bottomShade: 0.88 })
  g.box(g.b.stone, 0, h, 0.06, w + 0.34, 0.2, d + 0.34, 0x8e8a82, { skipBottom: false })
  // Rust-red wooden door & small square window (straight out of skardu-ref.jpg!)
  g.box(g.b.wood, 0.25, 4.65, hd + 0.055, 1.02, 1.85, 0.09, 0x7c3626, { skipBack: true })
  addWindow(g, -1.25, 5.25, hd, 0.88, 0.88, {
    frameHex: 0xdfd9cc,
    chajja: false,
    glassHex: 0x2c3f50,
    panes: 1,
  })
}

function buildRedShedAndBlueWall(g: Builder, ox: number, oz: number) {
  g.setFrame(ox, 0, oz, 0)
  // Weathered red-oxide shed with mono-pitch corrugated tin roof
  const w = 4.5
  const d = 4.2
  const hd = d * 0.5
  const h = 6.4
  g.box(g.b.plaster, 0, -0.1, 0, w, h + 0.1, d, 0x8a342c, { bottomShade: 0.84 })
  g.shedRoof(0, h, 0, w, d, 0.1, 0.95, 0.42, 0x7c8287, g.b.plaster, 0x8a342c)
  g.box(g.b.wood, 0, 4.4, hd + 0.05, 1.4, 1.75, 0.08, 0x3b2822, { skipBack: true })

  // Adjacent cobalt-blue painted compound wall panel (visible on lower right of skardu-ref.jpg!)
  g.box(g.b.stone, 4.5, -0.1, 1.2, 4.4, 1.4, 0.56, 0x78736a)
  g.box(g.b.plaster, 4.5, 1.3, 1.2, 4.3, 4.7, 0.48, 0x2e5f96, { bottomShade: 0.86, topShade: 0.96 })
  g.box(g.b.stone, 4.5, 6.0, 1.2, 4.5, 0.16, 0.58, 0xc9c3b6)
}

// ---------------------------------------------------------------------------
// Parametric Skardu / Baltistan Vernacular & Commercial Building Builder
// ---------------------------------------------------------------------------

type RoofStyle = 'gableX' | 'gableZ' | 'hip' | 'flatParapet' | 'shed'

interface BuildingSpec {
  x: number
  z: number
  yaw: number
  w: number
  d: number
  floors: number
  floorH?: number
  wallHex: number
  stoneLower?: boolean
  stoneFull?: boolean
  timberLacing?: boolean
  roof: RoofStyle
  roofHex?: number
  fasciaHex?: number
  loggiaTop?: boolean
  baltiBalcony?: boolean
  sideWing?: 'left' | 'right'
  shopFront?: boolean
  acUnits?: boolean
  rooftop?: RoofFeatureOpts
  seed: number
}

function buildSkarduBuilding(g: Builder, spec: BuildingSpec) {
  const rand = makeRng(spec.seed)
  g.setFrame(spec.x, 0, spec.z, spec.yaw)

  const w = spec.w
  const d = spec.d
  const hw = w * 0.5
  const hd = d * 0.5
  const floorH = spec.floorH ?? 3.15
  // Ground podium slightly taller so upper stories stand proud above the 5m terrace
  const baseExtra = spec.floors === 1 ? 1.85 : 1.15
  const totalH = baseExtra + spec.floors * floorH

  const wallBucket = spec.stoneFull ? g.b.stone : g.b.plaster
  const wallHex = spec.wallHex
  const plinthH = spec.stoneLower ? baseExtra + floorH * 0.85 : 1.45
  const stoneHex = shiftHex(0x837b72, 0.92 + rand() * 0.16)
  const trimHex = shiftHex(0xdad2c2, 0.94 + rand() * 0.1)
  const frameHex = rand() < 0.55 ? 0xe0d9cb : rand() < 0.7 ? 0x4e3929 : 0x3b4248
  const glassBase = rand() < 0.5 ? 0x344d63 : 0x2c4254

  // 1. Foundation / Stone Plinth & Main Wall Massing
  if (spec.stoneFull) {
    g.box(g.b.stone, 0, -0.12, 0, w, totalH + 0.12, d, wallHex, {
      bottomShade: 0.82,
      topShade: 0.94,
    })
  } else {
    g.box(g.b.stone, 0, -0.12, 0, w + 0.14, plinthH + 0.12, d + 0.14, stoneHex, {
      bottomShade: 0.82,
      topShade: 0.96,
    })
    const topBodyH = spec.loggiaTop ? totalH - plinthH - floorH : totalH - plinthH
    if (topBodyH > 0.1) {
      g.box(g.b.plaster, 0, plinthH, 0, w, topBodyH, d, wallHex, {
        bottomShade: 0.89,
        topShade: 0.96,
      })
    }
  }

  // Optional Balti horizontal timber seismic lacing (cator / kriaj) on stone/mud houses
  if (spec.timberLacing) {
    for (let ly = 2.6; ly < totalH - 0.6; ly += 2.2) {
      g.box(g.b.wood, 0, ly, 0, w + 0.14, 0.14, d + 0.14, 0x4f3726)
    }
  }

  // Subtle corner pilasters on 2-3 story plastered commercial/modern blocks
  if (!spec.stoneFull && spec.floors >= 2 && rand() < 0.65) {
    const pilHex = shiftHex(wallHex, 1.08)
    for (const sx of [-1, 1]) {
      g.box(g.b.plaster, sx * (hw - 0.16), plinthH, hd - 0.14, 0.44, totalH - plinthH, 0.44, pilHex, {
        bottomShade: 0.9,
      })
    }
  }

  // Optional attached 1-story side wing (adds real vernacular silhouette variety!)
  if (spec.sideWing) {
    const dir = spec.sideWing === 'right' ? 1 : -1
    const ww = 3.2 + rand() * 1.4
    const wd = d * 0.78
    const wh = Math.min(6.3, baseExtra + floorH * 0.95)
    const wx = dir * (hw + ww * 0.5 - 0.15)
    const wz = -d * 0.08
    g.box(g.b.stone, wx, -0.1, wz, ww + 0.08, 1.2, wd + 0.08, stoneHex)
    g.box(g.b.plaster, wx, 1.1, wz, ww, wh - 1.1, wd, shiftHex(wallHex, 0.95), { bottomShade: 0.88 })
    g.box(g.b.stone, wx, wh, wz, ww + 0.24, 0.16, wd + 0.24, 0x8f887f, { skipBottom: false })
    g.box(g.b.plaster, wx, wh + 0.16, wz + wd * 0.5 - 0.12, ww, 0.45, 0.22, shiftHex(wallHex, 0.96))
    addWindow(g, wx, wh - 1.75, wz + wd * 0.5, 1.1, 1.05, {
      frameHex,
      glassHex: glassBase,
      chajja: true,
      panes: 2,
    })
  }

  // 2. Story Bands, Windows, Shopfronts, Balconies & Top-Floor Loggia
  const winCount = Math.max(2, Math.min(5, Math.round((w - 1.4) / 2.45)))
  const winSpacing = (w - 1.8) / winCount

  for (let f = 0; f < spec.floors; f++) {
    const fy = baseExtra + f * floorH
    const isTop = f === spec.floors - 1

    // Horizontal concrete floor stringcourse band on multi-story plastered blocks
    if (f > 0 && !spec.stoneFull) {
      g.box(g.b.stone, 0, fy - 0.12, 0.06, w + 0.22, 0.18, d + 0.22, trimHex, {
        bottomShade: 0.82,
        skipBottom: false,
      })
    }

    // Recessed Top-Floor Veranda / Loggia Arcade (common in Skardu lodges/hotels!)
    if (isTop && spec.loggiaTop && !spec.stoneFull) {
      const lDepth = 1.15
      g.box(g.b.plaster, 0, fy, -lDepth * 0.5, w - 0.12, floorH, d - lDepth, shiftHex(wallHex, 0.62), {
        bottomShade: 0.72,
        topShade: 0.66,
      })
      // Projecting floor slab
      g.box(g.b.stone, 0, fy - 0.14, 0.16, w + 0.38, 0.22, d + 0.44, 0x8b867e, {
        bottomShade: 0.74,
        skipBottom: false,
      })
      // Outer piers & iron railings
      const bays = Math.max(3, winCount)
      const bw = (w - 0.7) / bays
      for (let p = 0; p <= bays; p++) {
        const px = -hw + 0.35 + p * bw
        g.box(g.b.plaster, px, fy + 0.08, hd - 0.2, 0.48, floorH - 0.08, 0.4, wallHex)
      }
      for (let b = 0; b < bays; b++) {
        const xl = -hw + 0.35 + b * bw + 0.24
        const xr = -hw + 0.35 + (b + 1) * bw - 0.24
        const bx = (xl + xr) * 0.5
        // Inner glazed door/window
        g.quad(
          g.b.glass,
          { x: bx - 0.58, y: fy + 0.65, z: hd - lDepth + 0.08 },
          { x: bx + 0.58, y: fy + 0.65, z: hd - lDepth + 0.08 },
          { x: bx + 0.58, y: fy + 2.15, z: hd - lDepth + 0.08 },
          { x: bx - 0.58, y: fy + 2.15, z: hd - lDepth + 0.08 },
          0x263848,
          1,
          1,
          0.72,
          0.92,
        )
        addIronRailing(g, xl, xr, fy + 0.08, hd - 0.06, 0.94, 0x262b30)
      }
      continue
    }

    // Ground/Lower bazar shopfront roller shutters
    if (f === 0 && spec.shopFront) {
      const shops = Math.max(2, Math.floor(w / 3.1))
      const sw = (w - 1.2) / shops
      for (let s = 0; s < shops; s++) {
        const sx = -hw + 0.6 + (s + 0.5) * sw
        g.box(g.b.wood, sx, fy + 0.35, hd + 0.05, sw - 0.55, 2.05, 0.09, 0x2b2e33, { skipBack: true })
        g.box(g.b.roof, sx, fy + 0.4, hd + 0.1, sw - 0.72, 1.85, 0.06, 0x62707a, { skipBack: true })
      }
      // Painted fascia band above shops
      if (spec.fasciaHex) {
        g.box(g.b.plaster, 0, fy + 2.55, hd + 0.12, w + 0.18, 0.5, 0.22, spec.fasciaHex, {
          skipBottom: false,
        })
      }
      continue
    }

    // Optional projecting Balti carved wooden balcony on mid/upper floor
    const hasBaltiHere = Boolean(spec.baltiBalcony && f === Math.min(1, spec.floors - 1))
    if (hasBaltiHere) {
      const balW = Math.min(4.4, w * 0.52)
      addBaltiBalcony(g, 0, fy, hd, balW, 1.05, Math.min(2.45, floorH - 0.45))
    }

    // Facade windows with chajjas & glazing
    for (let i = 0; i < winCount; i++) {
      const wx = -hw + 0.9 + (i + 0.5) * winSpacing
      if (hasBaltiHere && Math.abs(wx) < Math.min(2.5, w * 0.28)) continue
      const ww = Math.min(1.42, winSpacing * 0.56)
      const wh = Math.min(1.52, floorH * 0.5)
      addWindow(g, wx, fy + 0.88, hd, ww, wh, {
        frameHex,
        sillHex: trimHex,
        chajjaHex: shiftHex(trimHex, 0.84),
        glassHex: shiftHex(glassBase, 0.92 + rand() * 0.22),
        chajja: !spec.stoneFull || rand() < 0.5,
        bars: f === 0 && rand() < 0.5,
        panes: ww > 1.15 ? 4 : 2,
      })
    }

    // Side windows on visible +X / -X elevations
    if (d >= 6.0 && f >= 1) {
      addSideWindow(g, hw, 1, fy + 0.92, 0.4, 1.15, 1.25, frameHex, glassBase)
      addSideWindow(g, -hw, -1, fy + 0.92, 0.4, 1.15, 1.25, frameHex, glassBase)
    }

    // Optional split AC outdoor unit on modern commercial facades
    if (spec.acUnits && f === 1 && !hasBaltiHere) {
      addACUnit(g, hw - 1.3, fy + 0.22, hd)
      if (w > 9.5) addACUnit(g, -hw + 1.3, fy + 0.22, hd)
    }
  }

  // 3. Roof Line (authentic Skardu variety: pitched GI gables, hips, sheds, or flat Balti parapets)
  const roofHex = spec.roofHex ?? 0x7c8388
  const fasciaHex = spec.fasciaHex ?? 0x4b443c

  if (spec.roof === 'gableX') {
    const ridgeH = Math.min(2.65, d * 0.31)
    g.gableRoof(0, totalH, 0, w, d, ridgeH, 0.62, roofHex, wallBucket, wallHex, true, fasciaHex)
    if (spec.rooftop?.chimney) {
      g.cylinder(g.b.metal, w * 0.28, totalH + ridgeH * 0.55, d * 0.14, 0.09, 0.09, 1.35, 6, 0x44484e)
    }
  } else if (spec.roof === 'gableZ') {
    const ridgeH = Math.min(2.55, w * 0.25)
    g.gableRoof(0, totalH, 0, w, d, ridgeH, 0.58, roofHex, wallBucket, wallHex, false, fasciaHex)
    // Attic round/square gable vent window on front gable triangle
    g.box(g.b.wood, 0, totalH + ridgeH * 0.34, hd + 0.05, 0.78, 0.62, 0.08, frameHex, {
      skipBack: true,
    })
    g.quad(
      g.b.glass,
      { x: -0.32, y: totalH + ridgeH * 0.34 + 0.06, z: hd + 0.1 },
      { x: 0.32, y: totalH + ridgeH * 0.34 + 0.06, z: hd + 0.1 },
      { x: 0.32, y: totalH + ridgeH * 0.34 + 0.56, z: hd + 0.1 },
      { x: -0.32, y: totalH + ridgeH * 0.34 + 0.56, z: hd + 0.1 },
      0x263848,
      1,
      1,
      0.8,
      0.95,
    )
  } else if (spec.roof === 'hip') {
    const ridgeH = Math.min(2.45, d * 0.3)
    g.hipRoof(0, totalH, 0, w, d, ridgeH, 0.68, roofHex, fasciaHex)
  } else if (spec.roof === 'shed') {
    g.shedRoof(0, totalH, 0, w, d, 0.15, 1.35, 0.55, roofHex, wallBucket, wallHex)
  } else {
    // Traditional Balti flat roof with stepped masonry parapet, coping & protruding wooden rafters
    const paraH = 0.72 + rand() * 0.22
    // Protruding cedar roof-beam ends (rafters) along front eaves!
    if (spec.timberLacing || spec.stoneFull || rand() < 0.55) {
      const rafters = Math.max(5, Math.round(w / 1.05))
      for (let i = 0; i < rafters; i++) {
        const rx = -hw + 0.45 + ((w - 0.9) * i) / Math.max(1, rafters - 1)
        g.box(g.b.wood, rx, totalH - 0.24, hd + 0.16, 0.12, 0.14, 0.38, 0x4c3424, {
          skipBottom: false,
        })
      }
    }
    // Roof cornice slab
    g.box(g.b.stone, 0, totalH - 0.08, 0, w + 0.32, 0.18, d + 0.32, 0x948d82, { skipBottom: false })
    // 4 parapet walls
    const paraBucket = spec.stoneFull ? g.b.stone : g.b.plaster
    const paraHex = shiftHex(wallHex, 0.97)
    g.box(paraBucket, 0, totalH + 0.1, hd - 0.16, w, paraH, 0.3, paraHex)
    g.box(paraBucket, 0, totalH + 0.1, -hd + 0.16, w, paraH, 0.3, paraHex)
    g.box(paraBucket, -hw + 0.16, totalH + 0.1, 0, 0.3, paraH, d - 0.6, paraHex)
    g.box(paraBucket, hw - 0.16, totalH + 0.1, 0, 0.3, paraH, d - 0.6, paraHex)
    // Stepped corner piers & coping stone along front parapet
    for (const sx of [-1, 1]) {
      g.box(paraBucket, sx * (hw - 0.22), totalH + 0.1, hd - 0.18, 0.52, paraH + 0.24, 0.42, trimHex)
    }
    g.box(g.b.stone, 0, totalH + 0.1 + paraH, hd - 0.16, w + 0.12, 0.1, 0.38, trimHex)

    // Rooftop structures (mumty, tanks, solar panels, dish, rebar stubs)
    if (spec.rooftop) {
      addRooftopStructures(g, 0, totalH + 0.1, 0, w, d, {
        mumtyHex: shiftHex(wallHex, 1.03),
        ...spec.rooftop,
      })
    }
  }
}

// ---------------------------------------------------------------------------
// Master Skardu Town Layout
// Pitch centered (52.5, 0, 0), terraces to |z|=49, poplars at |z|=50..53
// and X=52.5+/-(66..75), |z|<46. Mountain skirt >= radius 89m from (52.5,0,0).
// ---------------------------------------------------------------------------

export function buildBuildings(root: THREE.Group): void {
  const buckets: Buckets = {
    plaster: new MeshBucket(3.6),
    stone: new MeshBucket(2.8),
    roof: new MeshBucket(2.2),
    glass: new MeshBucket(1.0),
    wood: new MeshBucket(2.5),
    metal: new MeshBucket(2.0),
  }
  const g = new Builder(buckets)

  // Curated Skardu / Baltistan authentic palette
  const C = {
    cream: 0xd4c8b4,
    limestone: 0xc9beaa,
    sand: 0xc6af8f,
    ochre: 0xbf9f78,
    terracotta: 0xa46d58,
    clayPink: 0xb2826c,
    mudPlaster: 0xa8967f,
    sageGrey: 0x899b93,
    baltiTeal: 0x6f8b8d,
    rawStone: 0x857d73,
    greyBlock: 0x7a7670,
    // Corrugated metal roof colors
    roofZinc: 0x8b9298,
    roofRed: 0x7e372f,
    roofGreen: 0x355e4a,
    roofSlate: 0x45494f,
    roofRust: 0x6f4335,
  }

  // =========================================================================
  // ZONE A: NORTH SIDE (z < 0, facing +Z) — Hero Broadcast & Corner Backdrop
  // =========================================================================

  // 1. Iconic prominent Skardu Green Hotel near x=30, z=-58
  buildGreenHotel(g, 30.0, -58.0)

  // 2. Whitewashed retaining walls flanking the Green Hotel (as in skardu-ref.jpg)
  addCompoundWall(g, 19.2, -55.2, 0, 3.8, 4.9, 0xd4cec2, 1.8)
  addCompoundWall(g, 42.0, -54.0, 0, 6.2, 5.1, 0xd8d2c6, 2.2)

  // 3. Pale mint utility kiosk with rust-red door (from skardu-ref.jpg)
  buildMintKiosk(g, 42.2, -56.4)

  // 4. Raw grey concrete-block 2-story building right behind central terrace gap (from skardu-ref.jpg)
  buildGreyConcreteBlock(g, 50.8, -59.8)

  // 5. Whitewashed flat-roofed pavilion with crimson-red roof fascia (from skardu-ref.jpg)
  buildWhiteRedPavilion(g, 62.6, -57.2)

  // 6. Red tin shed & cobalt-blue compound wall panel (from skardu-ref.jpg)
  buildRedShedAndBlueWall(g, 70.6, -56.0)

  // 7. Mixed Skardu low-rise & mid-rise buildings along North front row (west & east of hero cluster)
  const northFront: BuildingSpec[] = [
    {
      x: -7.6,
      z: -57.2,
      yaw: 0.03,
      w: 8.4,
      d: 6.0,
      floors: 2,
      wallHex: C.mudPlaster,
      stoneFull: true,
      timberLacing: true,
      roof: 'flatParapet',
      rooftop: { tank: 'blue', chimney: true },
      seed: 101,
    },
    {
      x: 2.0,
      z: -60.4,
      yaw: -0.02,
      w: 9.4,
      d: 7.2,
      floors: 2,
      wallHex: C.terracotta,
      stoneLower: true,
      roof: 'gableX',
      roofHex: C.roofGreen,
      baltiBalcony: true,
      rooftop: { chimney: true },
      seed: 102,
    },
    {
      x: 12.6,
      z: -58.2,
      yaw: 0,
      w: 9.8,
      d: 7.4,
      floors: 3,
      wallHex: C.ochre,
      stoneLower: true,
      roof: 'gableX',
      roofHex: C.roofRed,
      acUnits: true,
      rooftop: { chimney: true },
      seed: 103,
    },
    {
      x: 79.8,
      z: -60.6,
      yaw: 0,
      w: 10.4,
      d: 7.6,
      floors: 3,
      wallHex: C.cream,
      stoneLower: false,
      loggiaTop: true,
      roof: 'hip',
      roofHex: C.roofZinc,
      acUnits: true,
      seed: 104,
    },
    {
      x: 90.4,
      z: -57.6,
      yaw: 0.02,
      w: 9.2,
      d: 6.8,
      floors: 2,
      wallHex: C.rawStone,
      stoneFull: true,
      timberLacing: true,
      baltiBalcony: true,
      roof: 'flatParapet',
      rooftop: { mumty: true, tank: 'black', chimney: true },
      seed: 105,
    },
    {
      x: 100.8,
      z: -61.0,
      yaw: -0.02,
      w: 10.0,
      d: 7.6,
      floors: 3,
      wallHex: C.clayPink,
      stoneLower: true,
      roof: 'gableZ',
      roofHex: C.roofGreen,
      seed: 106,
    },
    {
      x: 110.6,
      z: -57.8,
      yaw: 0.03,
      w: 8.2,
      d: 6.2,
      floors: 2,
      wallHex: C.limestone,
      stoneLower: true,
      sideWing: 'right',
      roof: 'flatParapet',
      rooftop: { tank: 'blue', rebarStubs: true, solar: true },
      seed: 107,
    },
  ]

  // 8. North second-row stepped rooflines (creates real Skardu valley town depth behind gaps!)
  const northRear: BuildingSpec[] = [
    {
      x: 19.6,
      z: -69.4,
      yaw: 0,
      w: 9.0,
      d: 6.6,
      floors: 3,
      wallHex: C.limestone,
      roof: 'gableX',
      roofHex: C.roofZinc,
      seed: 121,
    },
    {
      x: 42.4,
      z: -68.6,
      yaw: 0.02,
      w: 9.2,
      d: 6.6,
      floors: 2,
      wallHex: C.sand,
      roof: 'gableX',
      roofHex: C.roofRed,
      seed: 122,
    },
    {
      x: 64.6,
      z: -68.6,
      yaw: -0.02,
      w: 10.2,
      d: 6.8,
      floors: 3,
      wallHex: C.sageGrey,
      roof: 'hip',
      roofHex: C.roofSlate,
      seed: 123,
    },
    {
      x: 89.8,
      z: -69.0,
      yaw: 0,
      w: 9.4,
      d: 6.6,
      floors: 3,
      wallHex: C.sand,
      roof: 'gableX',
      roofHex: C.roofRust,
      seed: 124,
    },
  ]

  // =========================================================================
  // ZONE B: SOUTH SIDE (z > 0, facing -Z) — Hero Walkout & Reverse Backdrop
  // =========================================================================

  const southFront: BuildingSpec[] = [
    {
      x: -7.2,
      z: 57.4,
      yaw: Math.PI - 0.03,
      w: 8.4,
      d: 6.0,
      floors: 2,
      wallHex: C.rawStone,
      stoneFull: true,
      timberLacing: true,
      roof: 'flatParapet',
      rooftop: { tank: 'blue', chimney: true },
      seed: 201,
    },
    {
      x: 2.8,
      z: 60.2,
      yaw: Math.PI + 0.02,
      w: 9.6,
      d: 7.2,
      floors: 2,
      wallHex: C.ochre,
      stoneLower: true,
      baltiBalcony: true,
      roof: 'gableX',
      roofHex: C.roofRed,
      seed: 202,
    },
    {
      x: 13.4,
      z: 57.8,
      yaw: Math.PI,
      w: 9.0,
      d: 6.6,
      floors: 2,
      wallHex: C.sageGrey,
      stoneLower: true,
      roof: 'gableZ',
      roofHex: C.roofZinc,
      seed: 203,
    },
    {
      x: 24.6,
      z: 61.0,
      yaw: Math.PI,
      w: 11.2,
      d: 7.8,
      floors: 3,
      wallHex: C.cream,
      loggiaTop: true,
      acUnits: true,
      roof: 'hip',
      roofHex: C.roofSlate,
      seed: 204,
    },
    {
      x: 35.8,
      z: 57.6,
      yaw: Math.PI - 0.02,
      w: 8.8,
      d: 6.4,
      floors: 2,
      wallHex: C.mudPlaster,
      stoneFull: true,
      timberLacing: true,
      roof: 'flatParapet',
      rooftop: { mumty: true, dish: true, tank: 'black' },
      seed: 205,
    },
    {
      x: 46.2,
      z: 59.8,
      yaw: Math.PI,
      w: 9.4,
      d: 7.0,
      floors: 2,
      wallHex: C.greyBlock,
      stoneLower: true,
      roof: 'flatParapet',
      rooftop: { tank: 'blue', solar: true, rebarStubs: true },
      seed: 206,
    },
    {
      x: 57.4,
      z: 57.6,
      yaw: Math.PI,
      w: 9.6,
      d: 6.4,
      floors: 2,
      floorH: 2.85,
      wallHex: C.cream,
      shopFront: true,
      fasciaHex: 0x2a695c,
      roof: 'flatParapet',
      rooftop: { tank: 'black', solar: true, dish: true },
      seed: 207,
    },
    {
      x: 69.6,
      z: 61.2,
      yaw: Math.PI,
      w: 11.6,
      d: 8.0,
      floors: 3,
      wallHex: C.terracotta,
      stoneLower: true,
      loggiaTop: true,
      acUnits: true,
      roof: 'gableX',
      roofHex: C.roofRed,
      seed: 208,
    },
    {
      x: 81.2,
      z: 57.8,
      yaw: Math.PI + 0.02,
      w: 9.0,
      d: 6.6,
      floors: 2,
      wallHex: C.sand,
      stoneLower: true,
      baltiBalcony: true,
      roof: 'hip',
      roofHex: C.roofGreen,
      seed: 209,
    },
    {
      x: 92.0,
      z: 60.8,
      yaw: Math.PI,
      w: 10.0,
      d: 7.4,
      floors: 3,
      wallHex: C.limestone,
      roof: 'flatParapet',
      rooftop: { mumty: true, tank: 'black', solar: true, dish: true },
      seed: 210,
    },
    {
      x: 102.4,
      z: 57.8,
      yaw: Math.PI - 0.02,
      w: 8.6,
      d: 6.4,
      floors: 2,
      wallHex: C.clayPink,
      stoneLower: true,
      sideWing: 'left',
      roof: 'flatParapet',
      rooftop: { tank: 'blue', chimney: true },
      seed: 211,
    },
    {
      x: 111.2,
      z: 58.0,
      yaw: Math.PI + 0.03,
      w: 7.8,
      d: 6.0,
      floors: 1,
      wallHex: C.cream,
      stoneLower: true,
      roof: 'shed',
      roofHex: C.roofZinc,
      seed: 212,
    },
  ]

  const southRear: BuildingSpec[] = [
    {
      x: 16.0,
      z: 69.2,
      yaw: Math.PI,
      w: 9.4,
      d: 6.6,
      floors: 3,
      wallHex: C.cream,
      roof: 'gableX',
      roofHex: C.roofSlate,
      seed: 221,
    },
    {
      x: 40.6,
      z: 69.0,
      yaw: Math.PI,
      w: 9.8,
      d: 6.6,
      floors: 3,
      wallHex: C.sand,
      roof: 'gableX',
      roofHex: C.roofRed,
      seed: 222,
    },
    {
      x: 58.6,
      z: 69.0,
      yaw: Math.PI,
      w: 10.4,
      d: 6.8,
      floors: 3,
      wallHex: C.baltiTeal,
      roof: 'hip',
      roofHex: C.roofGreen,
      seed: 223,
    },
    {
      x: 84.6,
      z: 69.2,
      yaw: Math.PI,
      w: 9.6,
      d: 6.6,
      floors: 3,
      wallHex: C.terracotta,
      roof: 'gableX',
      roofHex: C.roofZinc,
      seed: 224,
    },
  ]

  // =========================================================================
  // ZONE C: BEHIND BOTH GOALS (beyond goal poplars X=52.5+/-(66..75), |z|<46)
  // Low-rise Skardu valley compounds peeking through the golden poplars!
  // =========================================================================

  const behindGoals: BuildingSpec[] = [
    // West end (x ~ -28, facing +X, clear of poplars at x=-22.5..-13.5 and mountain >= 89m)
    {
      x: -28.0,
      z: -13.8,
      yaw: Math.PI * 0.5 + 0.03,
      w: 8.2,
      d: 5.6,
      floors: 2,
      wallHex: C.ochre,
      stoneLower: true,
      roof: 'gableX',
      roofHex: C.roofZinc,
      seed: 301,
    },
    {
      x: -27.8,
      z: -2.2,
      yaw: Math.PI * 0.5 - 0.02,
      w: 8.8,
      d: 5.6,
      floors: 2,
      floorH: 2.8,
      wallHex: C.cream,
      stoneLower: true,
      timberLacing: true,
      roof: 'flatParapet',
      rooftop: { tank: 'blue', chimney: true },
      seed: 302,
    },
    {
      x: -28.2,
      z: 10.0,
      yaw: Math.PI * 0.5,
      w: 8.4,
      d: 5.6,
      floors: 2,
      wallHex: C.greyBlock,
      stoneLower: true,
      roof: 'gableX',
      roofHex: C.roofRed,
      seed: 303,
    },

    // East end (x ~ +133, facing -X, clear of poplars at x=118.5..127.5 and mountain >= 89m)
    {
      x: 133.0,
      z: -13.6,
      yaw: -Math.PI * 0.5 - 0.02,
      w: 8.4,
      d: 5.6,
      floors: 2,
      wallHex: C.clayPink,
      stoneLower: true,
      roof: 'gableX',
      roofHex: C.roofGreen,
      seed: 401,
    },
    {
      x: 132.8,
      z: -1.4,
      yaw: -Math.PI * 0.5 + 0.02,
      w: 9.0,
      d: 5.6,
      floors: 2,
      wallHex: C.rawStone,
      stoneFull: true,
      timberLacing: true,
      baltiBalcony: true,
      roof: 'flatParapet',
      rooftop: { tank: 'black', dish: true, chimney: true },
      seed: 402,
    },
    {
      x: 133.2,
      z: 11.2,
      yaw: -Math.PI * 0.5,
      w: 8.2,
      d: 5.6,
      floors: 2,
      floorH: 2.8,
      wallHex: C.cream,
      stoneLower: true,
      roof: 'shed',
      roofHex: C.roofZinc,
      seed: 403,
    },
  ]

  // Build all front, rear, and behind-goal buildings
  for (const spec of [...northFront, ...northRear, ...southFront, ...southRear, ...behindGoals]) {
    buildSkarduBuilding(g, spec)
  }

  // Connecting low Balti stone & whitewash compound walls between setbacks
  addCompoundWall(g, 5.8, -55.4, 0, 5.2, 2.5, C.cream)
  addCompoundWall(g, 85.2, -55.2, 0, 5.6, 2.6, C.limestone)
  addCompoundWall(g, 95.6, -55.6, 0, 4.8, 2.4, C.sand)
  addCompoundWall(g, 8.2, 55.6, Math.PI, 5.2, 2.5, C.cream)
  addCompoundWall(g, 51.8, 55.6, Math.PI, 4.8, 2.4, C.limestone)
  addCompoundWall(g, 75.8, 55.6, Math.PI, 5.4, 2.6, C.sand)
  addCompoundWall(g, -25.8, -8.0, Math.PI * 0.5, 4.6, 2.2, C.cream)
  addCompoundWall(g, -25.8, 4.0, Math.PI * 0.5, 4.8, 2.3, C.limestone)
  addCompoundWall(g, 130.8, -7.6, -Math.PI * 0.5, 4.8, 2.2, C.cream)
  addCompoundWall(g, 130.8, 5.0, -Math.PI * 0.5, 4.6, 2.3, C.limestone)

  // Assemble the batched static meshes (6 draw calls total)
  const mats = getMaterials()
  const group = new THREE.Group()
  group.name = 'Skardu buildings'

  const entries: readonly [MeshBucket, THREE.Material, string][] = [
    [buckets.plaster, mats.plaster, 'Skardu plaster walls'],
    [buckets.stone, mats.stone, 'Skardu stone and concrete'],
    [buckets.roof, mats.roof, 'Skardu corrugated roofs'],
    [buckets.glass, mats.glass, 'Skardu glazing'],
    [buckets.wood, mats.wood, 'Skardu timber and frames'],
    [buckets.metal, mats.metal, 'Skardu metalwork and tanks'],
  ]

  for (const [bucket, mat, name] of entries) {
    const mesh = bucket.toMesh(mat, name)
    if (mesh) group.add(mesh)
  }

  root.add(group)
}

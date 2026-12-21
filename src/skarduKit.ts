import * as T from 'three'
import { mobileGpu, renderer } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

// Everything solid at the outdoor grounds goes through one builder and one
// unlit material. Sun, sky and contact shade are worked out per vertex, so a
// whole town costs a phone a single cheap draw.

/** Points at the low western sun. It matches the main match light in stage.ts. */
export const sunDirection = new T.Vector3(-49, 54, 38).normalize()

/** Light and haze shared by every outdoor material. setGround picks the values. */
export const air = {
  time: stadiumUniforms.time,
  sunDir: { value: sunDirection as T.Vector3 },
  sun: { value: new T.Color() },
  sky: { value: new T.Color() },
  bounce: { value: new T.Color() },
  haze: { value: new T.Color() },
  density: { value: 0.0026 },
}

export const airGlsl = `
  uniform vec3 haze; uniform float density;
  vec3 throughAir(vec3 color, float distance) {
    float d = distance * density;
    return mix(haze, color, exp(-d * d));
  }
`

/** Slices of the surface array, in the order tools/art/build-world.py stacks them. */
export const Layer = {
  plain: 0,
  limewash: 1,
  cutstone: 2,
  drystone: 3,
  concrete: 4,
  plaster: 5,
  tin: 6,
  earth: 7,
  grass: 8,
  /** Glows by itself, whatever the time of day. */
  lamp: 14,
} as const
const layers = 9
// Metres covered by one repeat of each surface.
const tile = [1, 2, 1.9, 2.2, 3, 3.4, 2.4, 3.4, 2.6]
const clothLayer = 15

/** Deterministic, so both teams of a replayed match see the same people. */
export function makeRandom(seed: number) {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
}

// ---------------------------------------------------------------- textures

export const worldFile = (name: string) => `./world/${name}${mobileGpu ? '-m' : ''}.webp`

const bitmaps = new T.ImageBitmapLoader().setOptions({
  imageOrientation: 'none',
  premultiplyAlpha: 'none',
  colorSpaceConversion: 'none',
})

function flat(r: number, g: number, b: number, a: number) {
  const t = new T.DataTexture(new Uint8Array([r, g, b, a]), 1, 1)
  t.colorSpace = T.SRGBColorSpace
  t.needsUpdate = true
  return t
}

/**
 * A texture uniform that starts as one flat colour and swaps to the real image
 * when it has loaded. Images keep their top row at v = 0.
 */
export function lateTexture(
  name: string,
  first: [number, number, number, number],
  set?: (texture: T.Texture) => void,
) {
  const uniform = { value: flat(...first) as T.Texture }
  bitmaps.load(
    name,
    (image) => {
      const texture = new T.Texture(image)
      texture.flipY = false
      texture.colorSpace = T.SRGBColorSpace
      texture.anisotropy = mobileGpu ? 2 : 4
      set?.(texture)
      texture.needsUpdate = true
      renderer.initTexture(texture)
      uniform.value.dispose()
      uniform.value = texture
    },
    undefined,
    () => console.warn('World art missing: ' + name),
  )
  return uniform
}

// The slices are stacked top to bottom in one image, which is exactly the byte
// order of a texture array.
function surfaceArray() {
  const grey = new Uint8Array(layers * 4).fill(188)
  const first = new T.DataArrayTexture(grey, 1, 1, layers)
  first.colorSpace = T.SRGBColorSpace
  first.needsUpdate = true
  const uniform = { value: first }
  bitmaps.load(worldFile('surfaces'), (image) => {
    const size = image.width
    const page = document.createElement('canvas')
    page.width = size
    page.height = image.height
    const ctx = page.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(image, 0, 0)
    image.close()
    const data = new Uint8Array(ctx.getImageData(0, 0, size, page.height).data.buffer)
    const array = new T.DataArrayTexture(data, size, size, layers)
    array.colorSpace = T.SRGBColorSpace
    array.wrapS = array.wrapT = T.RepeatWrapping
    array.magFilter = T.LinearFilter
    array.minFilter = T.LinearMipmapLinearFilter
    array.generateMipmaps = true
    array.anisotropy = mobileGpu ? 2 : 6
    // The pixels live on the GPU from here on.
    array.onUpdate = () => { array.image.data = new Uint8Array(0) }
    array.needsUpdate = true
    uniform.value.dispose()
    uniform.value = array
  })
  return uniform
}

// --------------------------------------------------------------- materials

let solid: T.ShaderMaterial | undefined
export function solidMaterial() {
  return (solid ??= new T.ShaderMaterial({
    uniforms: { ...air, surfaces: surfaceArray() },
    vertexShader: `
      attribute vec4 paint;
      attribute vec4 face;
      uniform vec3 sunDir, sun, sky, bounce;
      uniform float time;
      varying vec3 vPaint; varying vec2 vUv; varying float vAway;
      flat varying float vLayer;
      void main() {
        float code = floor(paint.a * 255. + .5);
        float layer = floor(code / 16.);
        float lit = (code - layer * 16.) / 15.;
        vec3 p = position;
        vUv = uv;
        if (layer > 14.5) {
          // Flags: u runs from the pole to the fly.
          float w = uv.x;
          float a = time * 4.6 - w * 5.2 + p.x * .7 + p.y * .4;
          p.z += sin(a) * .2 * w;
          p.y += sin(a * .7 + 1.) * .07 * w - .16 * w * w;
          layer = 0.;
        }
        vec3 n = face.xyz;
        float occlusion = face.w;
        vec3 light = mix(bounce, sky, n.y * .5 + .5) * occlusion
          + sun * max(0., dot(n, sunDir)) * lit;
        if (layer > 13.5) { light = vec3(2.6); layer = 0.; }
        vPaint = pow(paint.rgb, vec3(2.2)) * light;
        vLayer = layer;
        vec4 view = viewMatrix * vec4(p, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform sampler2DArray surfaces;
      varying vec3 vPaint; varying vec2 vUv; varying float vAway;
      flat varying float vLayer;
      ${airGlsl}
      void main() {
        vec3 color = vPaint * texture(surfaces, vec3(vUv, vLayer)).rgb * 2.;
        gl_FragColor = vec4(throughAir(color, vAway), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

let wire: T.ShaderMaterial | undefined
/** Chain-link and railings, drawn as a pattern that melts into a tint far away. */
export function wireMaterial() {
  return (wire ??= new T.ShaderMaterial({
    uniforms: air,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute float bars;
      varying vec2 vUv; varying float vAway; flat varying float vBars;
      void main() {
        vUv = uv; vBars = bars;
        vec4 view = viewMatrix * vec4(position, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vAway; flat varying float vBars;
      ${airGlsl}
      float line(float x, float width) {
        float w = max(fwidth(x), 1e-4);
        float near = 1. - smoothstep(width - w * .5, width + w * .5, abs(fract(x) - .5));
        return mix(near, width * 2., smoothstep(.35, .8, w));
      }
      void main() {
        float a; vec3 tint;
        if (vBars > .5) {
          a = line(vUv.x / .15, .1);
          tint = vec3(.16, .15, .14);
        } else {
          vec2 q = vec2(vUv.x + vUv.y, vUv.x - vUv.y) / .13;
          a = max(line(q.x, .05), line(q.y, .05)) * .85;
          tint = vec3(.34, .34, .33);
        }
        gl_FragColor = vec4(throughAir(tint, vAway), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

// ----------------------------------------------------------------- builder

export type P = readonly [x: number, y: number, z: number]
export type Finish = {
  layer?: number
  /** Ambient light at the bottom and top edge, 0 to 1. */
  ao?: readonly [bottom: number, top: number]
  /** Direct sun at the bottom and top edge, 0 to 1. */
  lit?: readonly [bottom: number, top: number]
}
const open: readonly [number, number] = [1, 1]
const paintColor = new T.Color()
const e1 = new T.Vector3(), e2 = new T.Vector3(), normal = new T.Vector3()
const at = new T.Vector3()
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255)

export class Kit {
  private pos: number[] = []
  private uv: number[] = []
  private paint: number[] = []
  private face: number[] = []
  private index: number[] = []
  private wirePos: number[] = []
  private wireUv: number[] = []
  private wireBars: number[] = []
  private wireIndex: number[] = []
  private place: T.Matrix4 | null = null
  /** Boxes that throw baked shade on open ground. */
  readonly blockers: [x0: number, x1: number, y1: number, z0: number, z1: number][] = []

  /** Round patches of shade under trees. */
  readonly shades: [x: number, z: number, radius: number][] = []

  /** Builds everything in `make` around a local origin. */
  local(x: number, y: number, z: number, turn: number, make: () => void) {
    const before = this.place
    this.place = new T.Matrix4().makeRotationY(turn).setPosition(x, y, z)
    make()
    this.place = before
  }

  vertex(p: P, n: T.Vector3, u: number, v: number, hex: number, layer: number, ao: number, lit: number) {
    at.set(...p)
    if (this.place) at.applyMatrix4(this.place)
    this.pos.push(at.x, at.y, at.z)
    this.uv.push(u, v)
    this.paint.push((hex >> 16) & 255, (hex >> 8) & 255, hex & 255, layer * 16 + Math.round(Math.min(1, Math.max(0, lit)) * 15))
    this.face.push(Math.round(n.x * 127), Math.round(n.y * 127), Math.round(n.z * 127), Math.round(Math.min(1, ao) * 127))
    return this.pos.length / 3 - 1
  }

  private faceNormal(a: P, b: P, c: P) {
    e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])
    normal.crossVectors(e1, e2).normalize()
    if (this.place) normal.transformDirection(this.place)
    return normal
  }

  /** Corners run bottom left, bottom right, top right, top left as seen from outside. */
  quad(a: P, b: P, c: P, d: P, hex: number, finish: Finish = {}, u0 = 0, v0 = 0) {
    const { layer = 0, ao = open, lit = open } = finish
    const n = this.faceNormal(a, b, d)
    const size = tile[layer] ?? 1
    const across = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / size
    const up = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / size
    const u = u0 / size, v = -v0 / size
    const i = this.vertex(a, n, u, v, hex, layer, ao[0], lit[0])
    this.vertex(b, n, u + across, v, hex, layer, ao[0], lit[0])
    this.vertex(c, n, u + across, v - up, hex, layer, ao[1], lit[1])
    this.vertex(d, n, u, v - up, hex, layer, ao[1], lit[1])
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }

  triangle(a: P, b: P, c: P, hex: number, finish: Finish = {}, uvs?: readonly number[]) {
    const { layer = 0, ao = open, lit = open } = finish
    const n = this.faceNormal(a, b, c)
    const size = tile[layer] ?? 1
    const low = Math.min(a[1], b[1], c[1])
    const i = this.pos.length / 3
    ;[a, b, c].forEach((p, k) => {
      const top = p[1] > low + 1e-4 ? 1 : 0
      this.vertex(p, n, uvs ? uvs[k * 2] : (p[0] + p[2]) / size, uvs ? uvs[k * 2 + 1] : -p[1] / size, hex, layer, ao[top], lit[top])
    })
    this.index.push(i, i + 1, i + 2)
  }

  /** An upright box. `skip` lists hidden sides: f(+z) b(-z) l(-x) r(+x) t u(nder). */
  box(
    x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
    hex: number, finish: Finish = {}, skip = 'u', topHex = hex, topLayer = finish.layer ?? 0,
  ) {
    if (!skip.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex, finish, x0, y0)
    if (!skip.includes('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex, finish, -x1, y0)
    if (!skip.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex, finish, z0, y0)
    if (!skip.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex, finish, -z1, y0)
    if (!skip.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], topHex, { layer: topLayer, lit: [finish.lit?.[1] ?? 1, finish.lit?.[1] ?? 1] }, x0, z0)
    if (!skip.includes('u')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], hex, { ...finish, ao: [0.5, 0.5] }, x0, z0)
  }

  /** A round or many-sided tapering column. */
  column(x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number, hex: number, finish: Finish = {}, cap = false, turn = 0) {
    const { layer = 0, ao = open, lit = open } = finish
    const n = new T.Vector3()
    const smooth = sides > 8
    const size = tile[layer] ?? 1
    for (let i = 0; i < sides; i++) {
      const start = this.pos.length / 3
      for (let k = 0; k < 2; k++) {
        const a = turn + ((i + k) / sides) * Math.PI * 2
        const m = smooth ? a : turn + ((i + 0.5) / sides) * Math.PI * 2
        n.set(Math.sin(m), (r0 - r1) / (y1 - y0), Math.cos(m)).normalize()
        const u = ((i + k) / sides) * Math.PI * 2 * r0 / size
        this.vertex([x + Math.sin(a) * r0, y0, z + Math.cos(a) * r0], n, u, -y0 / size, hex, layer, ao[0], lit[0])
        this.vertex([x + Math.sin(a) * r1, y1, z + Math.cos(a) * r1], n, u, -y1 / size, hex, layer, ao[1], lit[1])
      }
      this.index.push(start, start + 2, start + 3, start, start + 3, start + 1)
      if (cap) {
        const a = turn + (i / sides) * Math.PI * 2, b = turn + ((i + 1) / sides) * Math.PI * 2
        this.triangle([x, y1, z], [x + Math.sin(a) * r1, y1, z + Math.cos(a) * r1], [x + Math.sin(b) * r1, y1, z + Math.cos(b) * r1], hex, finish)
      }
    }
  }

  /** A flat polygon in the plane through `o` spanned by `right` and `up`. */
  flat(points: readonly (readonly [number, number])[], o: P, right: P, up: P, hex: number, finish: Finish = {}) {
    const outline = points.map(([x, y]) => new T.Vector2(x, y))
    if (T.ShapeUtils.isClockWise(outline)) outline.reverse()
    const place = (q: T.Vector2): P => [
      o[0] + right[0] * q.x + up[0] * q.y,
      o[1] + right[1] * q.x + up[1] * q.y,
      o[2] + right[2] * q.x + up[2] * q.y,
    ]
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(outline, []))
      this.triangle(place(outline[a]), place(outline[b]), place(outline[c]), hex, finish)
  }

  /** Any three.js geometry, in one colour. */
  add(geometry: T.BufferGeometry, matrix: T.Matrix4, hex: number, finish: Finish = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    const p = g.attributes.position, n = g.attributes.normal
    const turn = new T.Matrix3().getNormalMatrix(matrix)
    const q = new T.Vector3(), m = new T.Vector3()
    for (let i = 0; i < p.count; i++) {
      q.fromBufferAttribute(p, i).applyMatrix4(matrix)
      m.fromBufferAttribute(n, i).applyMatrix3(turn).normalize()
      this.index.push(this.vertex([q.x, q.y, q.z], m, 0, 0, hex, finish.layer ?? 0, finish.ao?.[1] ?? 1, finish.lit?.[1] ?? 1))
    }
  }

  /** Cloth that flies from the pole towards `right`. */
  cloth(o: P, right: P, width: number, height: number, stripes: readonly (readonly [until: number, hex: number])[], emblem = 0) {
    const steps = 8
    let from = 0
    for (const [until, hex] of stripes) {
      const n = Math.max(1, Math.round((until - from) * steps))
      for (let i = 0; i < n; i++) {
        const u0 = from + ((until - from) * i) / n, u1 = from + ((until - from) * (i + 1)) / n
        const p = (u: number, v: number): P => [o[0] + right[0] * u * width, o[1] + v * height, o[2] + right[2] * u * width]
        const start = this.pos.length / 3
        normal.set(right[2] * 0.4, 0.3, 0.85).normalize()
        for (const [u, v] of [[u0, 0], [u1, 0], [u1, 1], [u0, 1]])
          this.vertex(p(u, v), normal, u, v, hex, clothLayer, 1, 0.85)
        this.index.push(start, start + 1, start + 2, start, start + 2, start + 3)
        this.index.push(start, start + 2, start + 1, start, start + 3, start + 2)
      }
      from = until
    }
    if (!emblem) return
    // Crescent and star, a finger in front of the cloth on both sides.
    normal.set(0, 0.3, 0.95)
    for (const side of [-1, 1]) {
      const put = (x: number, y: number) =>
        this.vertex([o[0] + right[0] * x * width, o[1] + y * height, o[2] + right[2] * x * width + side * 0.03], normal, x, y, emblem, clothLayer, 1, 0.9)
      const wind = (a: number, b: number, c: number) => (side > 0 ? this.index.push(a, b, c) : this.index.push(a, c, b))
      const k = height / width
      let last = [0, 0]
      for (let i = 0; i <= 10; i++) {
        const a = -2.3 + (i / 10) * 4.6 + 2.45
        const thin = 0.115 * Math.sin((i / 10) * Math.PI)
        const pair = [put(0.62 + Math.cos(a) * 0.3 * k, 0.5 + Math.sin(a) * 0.3), put(0.62 + Math.cos(a) * (0.3 - thin) * k, 0.5 + Math.sin(a) * (0.3 - thin))]
        if (i) { wind(last[0], pair[0], pair[1]); wind(last[0], pair[1], last[1]) }
        last = pair
      }
      const s = put(0.72, 0.62)
      const ring = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? 0.045 : 0.115, a = 0.6 + (i / 10) * Math.PI * 2
        return put(0.72 + Math.cos(a) * r * k, 0.62 + Math.sin(a) * r)
      })
      ring.forEach((p, i) => wind(s, p, ring[(i + 1) % 10]))
    }
  }

  /** See-through fence or railing between two points. */
  mesh(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, bars = false) {
    const i = this.wirePos.length / 3
    const long = Math.hypot(x1 - x0, z1 - z0)
    this.wirePos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0)
    this.wireUv.push(0, 0, long, 0, long, y1 - y0, 0, y1 - y0)
    for (let k = 0; k < 4; k++) this.wireBars.push(bars ? 1 : 0)
    this.wireIndex.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }

  /** Baked soft shade from the blockers, 1 in full sun. */
  sunAt(x: number, y: number, z: number, soft = 1.2) {
    let light = 1
    const { x: sx, y: sy, z: sz } = sunDirection
    for (const [x0, x1, y1, z0, z1] of this.blockers) {
      if (y >= y1) continue
      // Walk to the height of the roof and see how far inside the box the ray passes.
      let inside = -Infinity
      for (let k = 0; k < 4; k++) {
        const t = ((y1 - y) / sy) * (0.12 + k * 0.29)
        const px = x + sx * t, pz = z + sz * t
        inside = Math.max(inside, Math.min(px - x0, x1 - px, pz - z0, z1 - pz))
      }
      light = Math.min(light, 1 - T.MathUtils.smoothstep(inside, -soft, soft))
    }
    return light
  }

  /** Level ground split into cells so shade and colour can vary across it. */
  ground(x0: number, x1: number, z0: number, z1: number, y: number, step: number, hexAt: (x: number, z: number) => number, layer: number, aoAt: (x: number, z: number) => number = () => 1) {
    const nx = Math.max(1, Math.round((x1 - x0) / step)), nz = Math.max(1, Math.round((z1 - z0) / step))
    const up = new T.Vector3(0, 1, 0)
    const size = tile[layer]
    const base = this.pos.length / 3
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz
        let shade = 1
        for (const [sx, sz, r] of this.shades) {
          const d = ((x - sx) ** 2 + (z - sz) ** 2) / (r * r)
          if (d < 4) shade = Math.min(shade, 1 - 0.55 * Math.exp(-d * 1.4))
        }
        this.vertex([x, y, z], up, x / size, z / size, hexAt(x, z), layer, aoAt(x, z) * shade, Math.min(shade * shade, this.sunAt(x, y, z)))
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = base + j * (nx + 1) + i
        this.index.push(a, a + nx + 1, a + nx + 2, a, a + nx + 2, a + 1)
      }
    }
  }

  build(parent: T.Object3D, name: string) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('paint', new T.BufferAttribute(new Uint8Array(this.paint), 4, true))
    g.setAttribute('face', new T.BufferAttribute(new Int8Array(this.face), 4, true))
    g.setIndex(this.index)
    const mesh = still(new T.Mesh(g, solidMaterial()), parent)
    mesh.name = name
    if (this.wireIndex.length) {
      const w = new T.BufferGeometry()
      w.setAttribute('position', new T.Float32BufferAttribute(this.wirePos, 3))
      w.setAttribute('uv', new T.Float32BufferAttribute(this.wireUv, 2))
      w.setAttribute('bars', new T.Float32BufferAttribute(this.wireBars, 1))
      w.setIndex(this.wireIndex)
      still(new T.Mesh(w, wireMaterial()), parent).name = name + ' wire'
    }
  }
}

/** Scenery never moves and never takes part in real-time shadows. */
export function still<O extends T.Mesh>(mesh: O, parent: T.Object3D) {
  mesh.matrixAutoUpdate = false
  mesh.castShadow = mesh.receiveShadow = false
  parent.add(mesh)
  return mesh
}

export function mixHex(a: number, b: number, t: number) {
  return paintColor.setHex(a).lerp(new T.Color(b), t).getHex()
}
export function shadeHex(hex: number, by: number) {
  const f = (s: number) => byte((((hex >> s) & 255) / 255) * by)
  return (f(16) << 16) | (f(8) << 8) | f(0)
}

import * as T from 'three'
import { Vector3 as V } from 'three'
import { canvas, mesh, scene, camera, detail, renderer, mobileGpu } from './stage'
import { crush } from './strike'
import { R } from './play'

const tau = 2 * Math.PI
let seed = 987
export const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
let finishSeed = 92117
const ballRand = () =>
  (finishSeed = (Math.imul(1664525, finishSeed) + 1013904223) >>> 0) / 4294967296

// A repeating, staggered emboss. Store the slope so it softens naturally
// through the mip levels, without paying for height derivatives per pixel.
const maxAniso = Math.min(mobileGpu ? 1 : 4, renderer.capabilities.getMaxAnisotropy())
const leather = (() => {
  const { ctx, tex } = canvas(256, 256)
  const data = ctx.createImageData(256, 256)
  for (let y = 0; y < 256; y++) {
    const row = Math.floor(y / 8)
    for (let x = 0; x < 256; x++) {
      const dx = (((x + (row % 2) * 4) % 8) - 3.5) / 4
      const dy = (3.5 - (y % 8)) / 4
      const slope = Math.max(0, 1 - dx * dx - dy * dy) * (0.42 + 0.18 * random())
      const i = (y * 256 + x) * 4
      data.data[i] = 128 + 128 * dx * slope + 12 * (random() - 0.5)
      data.data[i + 1] = 128 + 128 * dy * slope + 12 * (random() - 0.5)
      data.data[i + 2] = 253
      data.data[i + 3] = 255
    }
  }
  ctx.putImageData(data, 0, 0)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(4, 4)
  tex.anisotropy = maxAniso
  tex.colorSpace = T.NoColorSpace
  return tex
})()

// One sweep of the artwork crosses a seam between a pentagon and a hexagon.
// The four print plates fit in one atlas, including the unprinted panels.
const print = canvas(1024, 1024)
const ink = print.ctx
// Paired roughness atlas differentiates glossy gold foil, semi-gloss inks, satin leather and matte seams.
const finish = canvas(512, 512)
const rCtx = finish.ctx
finish.tex.colorSpace = T.NoColorSpace

function paint(
  path: string,
  color: string | CanvasGradient,
  edge?: string | CanvasGradient,
  width = 2,
  roughHex = '#4d4d4d',
  edgeRoughHex = '#2e2e2e',
) {
  const p = new Path2D(path)
  ink.fillStyle = color
  ink.fill(p)
  rCtx.fillStyle = roughHex
  rCtx.fill(p)
  if (edge) {
    ink.lineWidth = width
    ink.strokeStyle = edge
    ink.stroke(p)
    rCtx.lineWidth = width + 1
    rCtx.strokeStyle = edgeRoughHex
    rCtx.stroke(p)
  }
}
function foil(colors: string[]) {
  const g = ink.createLinearGradient(-180, 100, 160, -150)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}
ink.fillStyle = '#f4f3ef'
ink.fillRect(0, 0, 1024, 1024)
// Base satin synthetic leather roughness (~0.45) with subtle tactile scuff grain.
rCtx.fillStyle = '#737373'
rCtx.fillRect(0, 0, 512, 512)
for (let i = 0; i < 420; i++) {
  const gx = ballRand() * 512
  const gy = ballRand() * 512
  const gr = 3 + ballRand() * 14
  const shade = Math.round(104 + ballRand() * 34)
  rCtx.fillStyle = `rgba(${shade},${shade},${shade},0.16)`
  rCtx.beginPath()
  rCtx.arc(gx, gy, gr, 0, tau)
  rCtx.fill()
}
for (let tile = 0; tile < 4; tile++) {
  const cx = 256 + (tile % 2) * 512
  const cy = 256 + Math.floor(tile / 2) * 512
  ink.save()
  ink.translate(cx, cy)
  ink.beginPath()
  ink.rect(-256, -256, 512, 512)
  ink.clip()

  rCtx.save()
  rCtx.scale(0.5, 0.5)
  rCtx.translate(cx, cy)
  rCtx.beginPath()
  rCtx.rect(-256, -256, 512, 512)
  rCtx.clip()

  // Subtle matte recessed seam halo near outer perimeter of each panel plate.
  const seamGrad = rCtx.createRadialGradient(0, 0, 184, 0, 0, 242)
  seamGrad.addColorStop(0, 'rgba(130,130,130,0)')
  seamGrad.addColorStop(0.75, 'rgba(175,175,175,0.45)')
  seamGrad.addColorStop(1, 'rgba(218,218,218,0.92)')
  rCtx.fillStyle = seamGrad
  rCtx.fillRect(-256, -256, 512, 512)

  if (tile === 0) {
    // Authentic match-ball subtle valve ring & technical specification micro-mark on unprinted panels.
    ink.strokeStyle = 'rgba(42, 58, 84, 0.24)'
    ink.lineWidth = 2.4
    ink.beginPath()
    ink.arc(0, 0, 26, 0, tau)
    ink.stroke()
    ink.beginPath()
    ink.arc(0, 0, 14, 0, tau)
    ink.stroke()
    ink.fillStyle = 'rgba(34, 44, 62, 0.42)'
    ink.beginPath()
    ink.arc(0, 0, 5.5, 0, tau)
    ink.fill()
    // Fine thermal-bond seam grip micro-dots around panel periphery.
    ink.fillStyle = 'rgba(85, 98, 118, 0.14)'
    for (let k = 0; k < 24; k++) {
      const a = (tau * k) / 24
      ink.beginPath()
      ink.arc(Math.cos(a) * 196, Math.sin(a) * 196, 2.2, 0, tau)
      ink.fill()
    }
    rCtx.fillStyle = '#a8a8a8'
    rCtx.beginPath()
    rCtx.arc(0, 0, 16, 0, tau)
    rCtx.fill()
  } else if (tile === 1) {
    // Draw the mark as outlines for identical, sharply angled figures on every OS.
    const blue = foil(['#050e21', '#05244d', '#06122b'])
    const goldAccent = foil(['#8a5c1d', '#fff0b2', '#be8628'])
    ink.transform(1, 0, -0.31, 1, 0, 0)
    rCtx.transform(1, 0, -0.31, 1, 0, 0)
    paint(
      'M-130 63H-32L-12 43V-49L-26 -63H-112L-128 -47V6L-114 20H-50V32H-117ZM-92 -32H-50V-10H-92Z',
      blue,
      undefined,
      2,
      '#424242',
    )
    paint(
      'M0 -30L11 -63H108L124 -47V-16L111 0L39 24V32H125L114 63H2V15L17 -3L88 -26V-32Z',
      blue,
      undefined,
      2,
      '#424242',
    )
    // Glossy metallic gold match-edition underline bar below the 92 emblem.
    paint('M-118 76H118V87H-118Z', goldAccent, undefined, 1, '#2b2b2b')
  } else if (tile > 1) {
    // Unfold both panels against the same edge so the curves meet exactly.
    const a = tile === 2 ? Math.PI / 6 : -Math.PI / 10
    const scale = tile === 2 ? 1 : 2 * Math.sin(Math.PI / 5)
    const radius = 1024 * 0.224
    const tx = tile === 2 ? -radius * 0.5 : radius * Math.sin(Math.PI / 5)
    const ty = tile === 2 ? -radius * Math.cos(Math.PI / 6) : -radius * Math.cos(Math.PI / 5)
    ink.translate(tx, ty)
    ink.rotate(a)
    ink.scale(scale, scale)
    rCtx.translate(tx, ty)
    rCtx.rotate(a)
    rCtx.scale(scale, scale)
    const blue = foil(['#050e21', '#072650', '#0754a7', '#051b38', '#02091e'])
    const red = foil(['#730723', '#df1236', '#ba002a', '#81001b'])
    const gold = foil(['#83561d', '#fff1b9', '#be8628', '#ffea9e', '#895c24'])
    paint(
      'M-322 152Q-232 56 -84 30Q-130 56 -155 90Q67 -46 365 70Q269 49 132 90Q246 117 334 204Q96 69 -86 155Q-68 122 -37 100Q-210 119 -257 219Q-254 168 -188 101Q-264 111 -322 152Z',
      blue,
      gold,
      3,
      '#4a4a4a',
      '#2c2c2c',
    )
    paint(
      'M-243 236Q-7 17 327 220Q127 152 -24 191Q-149 205 -243 236Z',
      red,
      gold,
      3,
      '#4d4d4d',
      '#2c2c2c',
    )
    paint('M-100 87Q106 2 316 62Q103 22 -100 87Z', '#0c8bd2', undefined, 2, '#404040')
    paint('M-80 131Q98 50 310 187Q92 70 -80 131Z', '#031733', undefined, 2, '#525252')
    paint('M-214 199Q-15 6 355 182Q84 66 -91 138Z', gold, undefined, 2, '#2d2d2d')
    paint('M-172 239Q100 147 286 234Q66 168 -172 239Z', gold, undefined, 2, '#2d2d2d')
  }
  ink.restore()
  rCtx.restore()
}
print.tex.anisotropy = maxAniso
finish.tex.anisotropy = maxAniso
export const football = new T.Group(),
  bladder = football,
  panels = new T.Group()
scene.add(bladder)
bladder.add(panels)
const base = new T.IcosahedronGeometry(1, 0).getAttribute('position')
const points: V[] = [],
  faces: V[][] = []
for (let i = 0; i < base.count; i += 3) {
  const tri = [0, 1, 2].map((j) => {
    const a = new V().fromBufferAttribute(base, i + j)
    const p = points.find((b) => b.equals(a))
    if (!p) points.push(a)
    return p || a
  })
  const hex: V[] = []
  tri.forEach((p, j) => {
    const q = tri[(j + 1) % 3]
    hex.push(p.clone().lerp(q, 1 / 3), p.clone().lerp(q, 2 / 3))
  })
  faces.push(hex)
}
for (const p of points) {
  const u = new V(0, 1, 0).cross(p).normalize(),
    v = p.clone().cross(u)
  const angle = (q: V) => Math.atan2(q.dot(v), q.dot(u))
  faces.push(
    points
      .filter((q) => q !== p && q.distanceTo(p) < 1.1)
      .sort((a, b) => angle(a) - angle(b))
      .map((q) => p.clone().lerp(q, 1 / 3)),
  )
}
// The four alternating cube diagonals touch four non-adjacent hexagons.
// Each forms a rosette of exactly six unique neighbours. Turn the common
// edge of each neighbour towards its badge before looking up the print.
const badges = faces.filter((face) => {
  const n = face.reduce((a, b) => a.add(b), new V())
  return n.x * n.y * n.z > 0.01
})
const plates = faces.map((face) => {
  if (badges.includes(face)) return { tile: 1, rotation: 0 }
  const common = face.findIndex((v, i) =>
    badges.some(
      (badge) =>
        badge.some((a) => a.distanceToSquared(v) < 1e-8) &&
        badge.some((b) => b.distanceToSquared(face[(i + 1) % face.length]) < 1e-8),
    ),
  )
  const rotation = Math.PI / 2 - (tau * (common + 0.5)) / face.length
  return { tile: common < 0 ? 0 : face.length === 6 ? 2 : 3, rotation }
})
const front = badges[0].reduce((a, b) => a.add(b), new V()).normalize()
const right = badges[0][0].clone().projectOnPlane(front).normalize()
const upright = new T.Matrix4().makeBasis(right, front.clone().cross(right), front).transpose()

// Radial rings roll down into a recessed seam. Duplicate the UV boundary
// only between panels, sharing every vertex inside a panel.
function shell(close: boolean) {
  const pts: number[] = [],
    uv: number[] = [],
    tint: number[] = [],
    ids: number[] = []
  const steps = close ? 8 : 3
  const rings = close ? [0.2, 0.4, 0.6, 0.8, 0.93, 0.97, 0.992, 1] : [0.5, 0.95, 1]
  faces.forEach((face, k) => {
    const center = face.reduce((a, b) => a.add(b), new V()).divideScalar(face.length)
    const { tile, rotation } = plates[k]
    const u = 0.25 + 0.5 * (tile % 2),
      v = 0.75 - 0.5 * Math.floor(tile / 2)
    const origin = pts.length / 3,
      count = steps * face.length
    pts.push(...center.clone().setLength(R).toArray())
    uv.push(u, v)
    tint.push(1, 1, 1)
    rings.forEach((r, row) => {
      for (let i = 0; i < count; i++) {
        const j = Math.floor(i / steps),
          f = (i % steps) / steps
        const edge = face[j].clone().lerp(face[(j + 1) % face.length], f)
        const inset = r === 1 ? 0.00135 : r > 0.99 ? 0.00072 : r > 0.96 ? 0.00019 : 0
        const seam = r === 1 ? (close ? 0.34 : 0.84) : r > 0.99 ? 0.79 : 1
        tint.push(seam, seam, seam)
        pts.push(
          ...center
            .clone()
            .lerp(edge, r)
            .setLength(R - inset)
            .toArray(),
        )
        const a = (tau * j) / face.length + rotation,
          b = (tau * (j + 1)) / face.length + rotation
        uv.push(
          u + 0.224 * r * ((1 - f) * Math.cos(a) + f * Math.cos(b)),
          v + 0.224 * r * ((1 - f) * Math.sin(a) + f * Math.sin(b)),
        )
        const x = origin + 1 + row * count + i,
          y = i + 1 === count ? x - count + 1 : x + 1
        if (!row) ids.push(origin, x, y)
        else ids.push(x - count, x, y, x - count, y, y - count)
      }
    })
  })
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(tint, 3))
  g.setIndex(ids)
  g.applyMatrix4(upright)
  g.computeVertexNormals()
  const o = mesh(
    g,
    new T.MeshStandardMaterial({
      map: print.tex,
      roughness: close ? 1.0 : 0.48,
      roughnessMap: close ? finish.tex : null,
      metalness: close ? 0.08 : 0.04,
      normalMap: close ? leather : null,
      vertexColors: true,
    }),
    0,
    0,
    0,
    panels,
  )
  o.castShadow = o.receiveShadow = true
  return o
}
const detailed = shell(true),
  distant = shell(false)
/** A bright ball for snow. White keeps the print as it is. */
export function tintBall(hex: number) {
  for (const o of [detailed, distant]) (o.material as T.MeshStandardMaterial).color.setHex(hex)
}
export function matchBall(p: V, q: T.Quaternion, t: number) {
  const near = camera.position.distanceToSquared(p) < (detail.value === 0 ? 16 : 36)
  detailed.visible = near
  distant.visible = !near
  bladder.position.copy(p)
  panels.quaternion.copy(q)
  const c = crush(t)
  bladder.scale.set(1 - c, 1, 1 + c * 0.58)
}

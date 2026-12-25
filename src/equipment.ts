import * as T from 'three'
import { Vector3 as V } from 'three'
import { loader, mesh, scene, camera, detail, renderer, mobileGpu } from './stage'
import { crush } from './strike'
import { R } from './play'

const tau = 2 * Math.PI
// Baked from the very same unfolded panel coordinates, including clear
// coat, embossed polyurethane and a separate high-visibility print. The
// far ball only samples its colour map. No per-pixel painting at startup.
const maxAniso = Math.min(mobileGpu ? 1 : 4, renderer.capabilities.getMaxAnisotropy())
function panelMap(name: string, color = false) {
  const tex = loader.load('./ball/' + name + '.webp')
  tex.anisotropy = maxAniso
  tex.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace
  return tex
}
const print = panelMap('summit', true)
const leather = panelMap('grain')
const finish = panelMap('finish')
let snowPrint: T.Texture | undefined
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
      map: print,
      roughness: close ? 1 : 0.52,
      roughnessMap: close ? finish : null,
      metalness: close ? 0.045 : 0.02,
      normalMap: close ? leather : null,
      normalScale: new T.Vector2(0.82, 0.82),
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
/** Keep the ink and embroidery legible on the orange winter panels. */
export function tintBall(hex: number) {
  const map = hex === 0xffffff ? print : (snowPrint ??= panelMap('snow', true))
  for (const o of [detailed, distant]) (o.material as T.MeshStandardMaterial).map = map
}
const localX = new V(1,0,0)
const strikeDirection = new V()
export function matchBall(p: V, q: T.Quaternion, t: number, impulse?: V) {
  const near = camera.position.distanceToSquared(p) < (detail.value === 0 ? 16 : 36)
  detailed.visible = near
  distant.visible = !near
  bladder.position.copy(p)
  // Squash along the strike direction, including crosses and headers.
  // Undo the parent rotation on the print, preserving physical spin.
  const c = crush(t) * (impulse ? T.MathUtils.clamp(impulse.length() / 24, 0.18, 1) : 1)
  if (c > 0 && impulse && impulse.lengthSq() > 0.1) {
    bladder.quaternion.setFromUnitVectors(localX, strikeDirection.copy(impulse).normalize())
    panels.quaternion.copy(bladder.quaternion).invert().multiply(q)
  } else {
    bladder.quaternion.identity()
    panels.quaternion.copy(q)
  }
  const spread = 1 / Math.sqrt(1 - c)
  bladder.scale.set(1 - c, spread, spread)
}

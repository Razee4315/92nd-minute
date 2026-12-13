import * as T from 'three'
import { Vector3 as V } from 'three'
import { canvas, mesh, scene } from './stage'
import { crush } from './strike'
import { R } from './play'

const tau = 2 * Math.PI
const leather = canvas(512, 512)
let seed = 987
export const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
leather.ctx.fillStyle = '#babeae'
leather.ctx.fillRect(0, 0, 512, 512)
for (let y = 0; y < 512; y += 3)
  for (let x = 0; x < 512; x += 3) {
    const c = leather.ctx
    c.fillStyle = 'hsl(0 0% ' + (49 + random() * 43) + '%)'
    c.fillRect(x, y, 2, 2)
  }
for (const { tex } of [leather]) {
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.anisotropy = 8
  tex.colorSpace = T.NoColorSpace
}

function material(color: number, texture = leather.tex, bumpScale = 0.00055) {
  return new T.MeshStandardMaterial({
    color,
    roughness: 0.55,
    bumpMap: texture,
    bumpScale,
    side: T.DoubleSide,
  })
}
function surface(
  parent: T.Object3D,
  mat: T.Material,
  u: number,
  v: number,
  point: (i: number, j: number) => V,
) {
  const pts: number[] = [],
    uv: number[] = [],
    ids: number[] = []
  for (let j = 0; j <= v; j++)
    for (let i = 0; i <= u; i++) {
      const k = pts.length / 3
      pts.push(...point(i, j).toArray())
      uv.push(i / u, j / v)
      if (i && j) ids.push(k - u - 2, k - u - 1, k, k - u - 2, k, k - 1)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(ids)
  g.computeVertexNormals()
  const o = mesh(g, mat, 0, 0, 0, parent)
  o.castShadow = true
  o.receiveShadow = true
  return o
}
export const football = new T.Group(), bladder = football,
  panels = new T.Group()
scene.add(bladder)
bladder.add(panels)
mesh(new T.SphereGeometry(R - 0.0011, 80, 48), material(0x48454a), 0, 0, 0, panels)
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
const white = material(0xe7e8dc),
  navy = material(0x172338),
  red = material(0xce4028)
for (const mat of [white, navy, red]) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 localP;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlocalP=position;')
    shader.fragmentShader =
      'varying vec3 localP;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
     #include <color_fragment>
     vec3 d=sin(localP*3150.);
     diffuseColor.rgb*=.93+.062*(d.x*d.y+d.z*d.y);
   `,
      )
  }
}
faces.forEach((face, k) => {
  const center = face.reduce((a, b) => a.add(b), new V()).divideScalar(face.length)
  const radius = [0, 0.18, 0.36, 0.54, 0.72, 0.87, 0.95, 0.976, 0.986]
  surface(
    panels,
    k < 20 ? white : k % 4 === 0 ? red : navy,
    face.length * 10,
    radius.length - 1,
    (i, j) => {
      const a = Math.floor(i / 10) % face.length
      const edge = face[a].clone().lerp(face[(a + 1) % face.length], (i % 10) / 10)
      return center
        .clone()
        .lerp(edge, radius[j])
        .normalize()
        .multiplyScalar(R - [0, 0, 0, 0, 0, 0, 0.00006, 0.00028, 0.00085][j])
    },
  )
})
export function matchBall(p: V, q: T.Quaternion, t: number) {
  bladder.position.copy(p)
  panels.quaternion.copy(q)
  const c = crush(t)
  bladder.scale.set(1 - c, 1, 1 + c * 0.58)
}

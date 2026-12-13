import * as T from 'three'
import { scene, mesh, camera } from './stage'
import type { Shot } from './freekick'

let seed = 902
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

// A close strip of cut turf around the ball. Bake the taper, blade lean,
// root shadow and tip colour once. Keep it fixed through the tracking shot.
export function cutGrass() {
  const count = 96000
  const pos = new Float32Array(count * 9),
    rgb = new Float32Array(count * 9)
  for (let i = 0; i < count; i++) {
    const x = rand() * 14 - 9,
      z = rand() * 12 - 6
    const lean = rand() * 0.019 - 0.011
    const height = (0.009 + rand() * 0.024) * Math.min(1, 6 - Math.abs(z), x + 9, 5 - x)
    const w = 0.002 + rand() * 0.004
    const tone = 0.72 + 0.55 * rand()
    pos.set([x, 0.001, z, x + w, 0.001, z + w * 0.38, x + lean, height, z + lean * 0.62], 9 * i)
    rgb.set([0.04, 0.107, 0.023, 0.055, 0.13, 0.033, 0.1 * tone, 0.28 * tone, 0.058 * tone], 9 * i)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
  const strip = mesh(
    geo,
    new T.MeshBasicMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    }),
  )
  return (spot: T.Vector3) => {
    strip.visible = camera.position.y < 3.4
    strip.position.copy(spot).y = 0
  }
}
const flecks = new T.InstancedMesh(new T.TetrahedronGeometry(1), new T.MeshBasicMaterial(), 38)
flecks.frustumCulled = false
scene.add(flecks)
const marker = new T.Object3D()
const specs = Array.from({ length: flecks.count }, (_, i) => {
  flecks.setColorAt(i, new T.Color(i % 4 === 0 ? 0x795834 : 0x80a334).multiplyScalar(0.36 + rand()))
  return {
    x: 0.4 + rand() * 3.6,
    z: rand() * 2.4 - 1.2,
    y: 0.55 + rand() * 2.07,
    r: 0.006 + rand() * 0.013,
  }
})
export function turfSpray(t: number, shot: Shot | null) {
  flecks.visible = !!shot && t > 0 && t < 0.54
  if (!shot || !flecks.visible) return
  const start = shot.frames[0].p
  specs.forEach(({ x, y, z, r }, i) => {
    const altitude = 0.008 + t * (y - 4.905 * t)
    marker.position.set(start.x - 0.18 + x * t, altitude, start.z + t * z)
    marker.scale.set(r * 0.57, r * 0.33, r * 1.44)
    marker.rotation.set(i + 12 * t, i * 4 - t * 5, t * 22 - i)
    marker.updateMatrix()
    flecks.setMatrixAt(i, marker.matrix)
  })
  flecks.instanceMatrix.needsUpdate = true
}

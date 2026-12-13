import * as T from 'three'
import { Vector3 as V } from 'three'
import { random } from './equipment'
import { mesh, scene } from './stage'
import { net } from './stadium'
import { ball, smooth, clamp } from './play'
import { strike } from './strike'
const pos: number[] = [],
  color: number[] = []
for (let i = 0; i < 44000; i++) {
  const x = (random() - 0.5) * 2.4,
    z = (random() - 0.5) * 2.4,
    w = 0.001 + random() * 0.003
  const h =
    (1 - smooth((Math.hypot(x, z) - 0.58) / 0.61)) *
    (0.005 + 0.019 * random()) *
    (1 - 0.66 * Math.exp(-24 * (x * x + z * z)))
  const a = random() * 6.28,
    dx = Math.cos(a) * w,
    dz = Math.sin(a) * w
  pos.push(x, 0, z, x + dx, 0, z + dz, x + 0.009 * Math.sin(3 * a), h, z + 0.009 * Math.cos(a))
  const green = 0.055 + random() * 0.10
  color.push(0.016, 0.067, 0.006, 0.019, 0.071, 0.008, green * 0.47, green, green * 0.14)
}
const g = new T.BufferGeometry()
g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
g.computeVertexNormals()
const tuft = mesh(
  g,
  new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true, emissive: 0x142512 }),
  strike.x,
  0.001,
  strike.z,
)
tuft.receiveShadow = true
const temp = new T.Object3D()
const water = new T.MeshPhysicalMaterial({
  color: 0xbce6fa,
  metalness: 0.42,
  roughness: 0.1,
  clearcoat: 0.9,
  transparent: true,
  opacity: 0.74,
})
function spray(count: number, grass: boolean) {
  const particles = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1),
    grass ? new T.MeshStandardMaterial({ color: 0x649f24 }) : water,
    count,
  )
  scene.add(particles)
  particles.frustumCulled = false
  const data = Array.from({ length: count }, () => ({
    v: new V(random() * 6 - 1, 0.4 + random() * 4, random() * 5 - 2.5),
    offset: new V(random() - 0.5, random(), random() - 0.5),
    size: 0.00065 + random() * 0.0019,
  }))
  return (shot: number, t: number) => {
    const kick = shot === 4
    particles.visible = kick || (!grass && shot === 7)
    if (!particles.visible) return
    data.forEach(({ v, offset, size }, i) => {
      const dt = kick ? t + 0.019 + offset.x * 0.031 : t - 0.751 - offset.y * 0.023
      const k = kick ? 1 : 1.8
      if (kick) temp.position.set(strike.x - 0.12 + offset.x * 0.28, 0.015, strike.z + offset.z * 0.25)
      else temp.position.set(106.77, 0.36 + offset.y * 0.62, -3.08 + offset.z * 0.78)
      temp.position.addScaledVector(v, Math.max(0, dt) * k)
      temp.position.y -= 4.9 * Math.max(0, dt) ** 2
      const r = size * k * (dt < 0 || temp.position.y < 0 ? 0 : 1)
      temp.scale.set(r, grass ? 4 * r : r * 1.32, grass ? r * 0.2 : r)
      temp.rotation.set(dt * 42 + i, dt * 13 + i, dt * 36 + i)
      temp.updateMatrix()
      particles.setMatrixAt(i, temp.matrix)
    })
    particles.instanceMatrix.needsUpdate = true
  }
}
const drops = spray(280, false),
  debris = spray(82, true)
const a = net.geometry.getAttribute('position')
const rope = new T.InstancedMesh(
  new T.CylinderGeometry(0.0028, 0.0028, 1, 6),
  new T.MeshStandardMaterial({ color: 0xe7eced, roughness: 0.86 }),
  a.count / 2,
)
scene.add(rope)
rope.frustumCulled = false
const front = new V(),
  back = new V(),
  axis = new V(),
  up = new V(0, 1, 0)
const original = Float32Array.from(a.array)
function thread(v: V, i: number, t: number, p: V) {
  v.fromArray(original, i * 3)
  if (v.x < 106.79) return
  const r = Math.hypot(v.y - 0.62, v.z + 3.09),
    s = t - 0.758
  const edge = clamp(Math.min(v.y, v.z + 3.66) * 4)
  const hit = Math.max(0, p.x + 0.116 - 106.8)
  const pulse = Math.max(0, s - r * 0.084)
  const ripple = 0.084 * Math.sin(47 * pulse) * Math.exp(-3.5 * pulse - r * 0.88)
  const dist = Math.hypot(v.y - p.y, v.z - p.z)
  const envelope = 1 - smooth((dist - 0.13) / 0.92)
  v.x += edge * (hit * envelope + ripple * smooth((dist - 0.16) / 0.48))
}
export function effects(shot: number, t: number) {
  tuft.visible = shot === 4
  drops(shot, t)
  debris(shot, t)
  rope.visible = shot === 6 || shot === 7
  net.visible = !rope.visible
  if (!rope.visible) return
  const p = ball(t).p
  for (let i = 0; i < a.count; i += 2) {
    thread(front, i, t, p)
    thread(back, i + 1, t, p)
    axis.subVectors(front, back)
    temp.position.lerpVectors(front, back, 0.5)
    temp.scale.set(1, axis.length() + 0.003, 1)
    temp.quaternion.setFromUnitVectors(up, axis.normalize())
    temp.updateMatrix()
    rope.setMatrixAt(i / 2, temp.matrix)
  }
  rope.instanceMatrix.needsUpdate = true
}

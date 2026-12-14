import { Color, InstancedMesh, MeshBasicMaterial, Object3D, TetrahedronGeometry } from 'three'
import type { Frame } from './matchView'
import { scene } from './stage'
import { slideDuration } from './play'

const flecks = new InstancedMesh(new TetrahedronGeometry(), new MeshBasicMaterial(), 96)
const shard = new Object3D()
flecks.frustumCulled = flecks.visible = false
for (let i = 0; i < flecks.count; i++) {
  flecks.setColorAt(i, new Color([0x8ca756, 0x4f6d29, 0x795338, 0x2d4d23][i % 4]))
}
scene.add(flecks)

// Recreate the same ballistic spray from the recorded pose during slow motion.
export function slideSpray(frame?: Frame) {
  flecks.visible = false
  if (!frame) return
  let n = 0
  for (const p of frame.runners) {
    if (!p.slide || p.sentOff || n >= 96) continue
    const x = Math.sin(p.heading),
      z = Math.cos(p.heading)
    for (let j = 0; j < 48 && n < 96; j++) {
      const t = slideDuration - p.slide - 0.06 - (j % 9) * 0.026
      const y = t * (1.65 + 1.24 * Math.sin(j * 47) - 4.905 * t)
      if (t <= 0 || y < 0) continue
      const along = 0.42 - t * (3 + 2.3 * Math.sin(j))
      const across = (0.27 + 2.5 * t) * Math.cos(j * 12)
      shard.position.set(p.at.x + x * along - z * across, y + 0.02, p.at.z + z * along + x * across)
      shard.rotation.set(j + t * 22, j * 2, -t * 19)
      shard.scale.set(0.023, 0.012, 0.035 + 0.022 * Math.cos(j))
      shard.updateMatrix()
      flecks.setMatrixAt(n++, shard.matrix)
    }
  }
  flecks.count = n
  flecks.visible = n > 0
  if (n) flecks.instanceMatrix.needsUpdate = true
}

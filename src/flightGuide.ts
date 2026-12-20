import * as T from 'three'
import { camera, mobileGpu, renderer, scene } from './stage'
import { computeViewScale, createFlightPath, sampleFlightPath, traceFlightPath } from './indicatorMath'
import { restartVelocity, type RestartAim } from './restartStrike'

const path = createFlightPath()
const guide = new T.Group()
guide.visible = false
scene.add(guide)

const arrowSections = 12
const arrowGeometry = new T.BufferGeometry()
const arrowPositions = new T.BufferAttribute(new Float32Array(arrowSections * 6), 3)
const arrowUv: number[] = []
const indices: number[] = []
for (let i = 0; i < arrowSections; i++) {
  arrowUv.push(0, i / (arrowSections - 1), 1, i / (arrowSections - 1))
  const j = i * 2
  if (i > 0) indices.push(j - 2, j - 1, j, j, j - 1, j + 1)
}
arrowGeometry.setAttribute('position', arrowPositions.setUsage(T.DynamicDrawUsage))
arrowGeometry.setAttribute('uv', new T.Float32BufferAttribute(arrowUv, 2))
arrowGeometry.setIndex(indices)
const arrow = new T.Mesh(arrowGeometry, new T.ShaderMaterial({
  side: T.DoubleSide,
  transparent: true,
  depthWrite: false,
  vertexShader: `
    varying vec2 shape;
    void main() {
      shape = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
  `,
  fragmentShader: `
    varying vec2 shape;
    void main() {
      float edge = abs(shape.x * 2. - 1.);
      float aa = max(fwidth(edge), .015);
      vec3 gold = mix(vec3(.98,.63,.16), vec3(1.,.96,.75), shape.y);
      vec3 color = mix(gold, vec3(.08,.065,.035), smoothstep(.72-aa,.82+aa,edge));
      float alpha = (1. - smoothstep(1.-aa, 1., edge)) * smoothstep(0., .30, shape.y);
      gl_FragColor = vec4(color, alpha);
    }
  `,
}))
arrow.frustumCulled = false
arrow.renderOrder = 5
guide.add(arrow)

const maxDots = 72
const dotGeometry = new T.BufferGeometry()
const dotPositions = new T.BufferAttribute(new Float32Array(maxDots * 3), 3)
const dotOpacity = new T.BufferAttribute(new Float32Array(maxDots), 1)
dotGeometry.setAttribute('position', dotPositions.setUsage(T.DynamicDrawUsage))
dotGeometry.setAttribute('opacity', dotOpacity.setUsage(T.DynamicDrawUsage))
const dotMaterial = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { size: { value: 5 } },
  vertexShader: `
    uniform float size;
    attribute float opacity;
    varying float alpha;
    void main() {
      alpha = opacity;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      gl_PointSize = size;
    }
  `,
  fragmentShader: `
    varying float alpha;
    void main() {
      float radius = length(gl_PointCoord - .5);
      vec3 color = mix(vec3(1.,.95,.78), vec3(.09,.08,.05), smoothstep(.26,.34,radius));
      gl_FragColor = vec4(color, alpha * (1. - smoothstep(.37,.5,radius)));
    }
  `,
})
const dots = new T.Points(dotGeometry, dotMaterial)
dots.frustumCulled = false
dots.renderOrder = 4
guide.add(dots)

const marker = new T.Group()
const markerFill = new T.Mesh(new T.RingGeometry(0.33, 0.39, 40), new T.MeshBasicMaterial({
  color: 0xffedb6, transparent: true, opacity: 0.95, depthWrite: false,
}))
const markerRim = new T.Mesh(new T.RingGeometry(0.29, 0.43, 40), new T.MeshBasicMaterial({
  color: 0x211908, transparent: true, opacity: 0.72, depthWrite: false,
}))
markerRim.renderOrder = 3
markerFill.renderOrder = 4
marker.add(markerRim, markerFill)
marker.rotation.x = -Math.PI / 2
guide.add(marker)

const center = new T.Vector3()
const tangent = new T.Vector3()
const ahead = new T.Vector3()
const view = new T.Vector3()
const side = new T.Vector3()
const previousSide = new T.Vector3()
const up = new T.Vector3(0, 1, 0)

export function hideFlightGuide() {
  guide.visible = false
}

export function drawFlightGuide(origin: T.Vector3, aim: RestartAim, surface: 'grass' | 'soil') {
  const velocity = restartVelocity(aim)
  traceFlightPath(path, origin, velocity, surface)
  guide.visible = path.length > 0.3
  if (!guide.visible) return

  const scale = computeViewScale(camera.position.distanceTo(origin), camera.fov, camera.aspect, mobileGpu)
  const arrowEnd = Math.min(path.length, scale * (1.5 + velocity.length() * 0.055))
  const start = Math.min(0.24, arrowEnd * 0.25)
  const shoulder = start + (arrowEnd - start) * 0.72
  const width = Math.min(scale, (arrowEnd - start) / 0.9)
  for (let i = 0; i < arrowSections; i++) {
    const head = i >= arrowSections - 2
    const t = Math.min(1, i / (arrowSections - 3))
    const distance = i === arrowSections - 1 ? arrowEnd : T.MathUtils.lerp(start, shoulder, t)
    const halfWidth = width * (i === arrowSections - 1 ? 0 : head ? 0.23 : 0.045 + 0.045 * t)
    sampleFlightPath(path, distance, center)
    sampleFlightPath(path, distance + 0.08, ahead)
    sampleFlightPath(path, distance - 0.08, tangent)
    tangent.subVectors(ahead, tangent)
    view.subVectors(camera.position, center)
    side.crossVectors(tangent, view)
    if (side.lengthSq() < 1e-7) side.crossVectors(tangent, up)
    side.normalize()
    if (i > 0 && side.dot(previousSide) < 0) side.negate()
    previousSide.copy(side)
    arrowPositions.setXYZ(i * 2, center.x - side.x * halfWidth, center.y - side.y * halfWidth, center.z - side.z * halfWidth)
    arrowPositions.setXYZ(i * 2 + 1, center.x + side.x * halfWidth, center.y + side.y * halfWidth, center.z + side.z * halfWidth)
  }
  arrowPositions.needsUpdate = true

  const spacing = Math.max(1.15 * scale, path.length / maxDots)
  const firstDot = arrowEnd + spacing * 0.65
  let count = 0
  for (let d = firstDot; d < path.length && count < maxDots; d += spacing) {
    sampleFlightPath(path, d, center)
    dotPositions.setXYZ(count, center.x, center.y, center.z)
    dotOpacity.setX(count, 0.88 * T.MathUtils.smoothstep(path.length - d, 0.25 * scale, spacing))
    count++
  }
  dotPositions.needsUpdate = true
  dotOpacity.needsUpdate = true
  dotGeometry.setDrawRange(0, count)
  dotMaterial.uniforms.size.value = (mobileGpu ? 5.5 : 5) * renderer.getPixelRatio()

  marker.position.copy(path.points[path.count - 1]).y = 0.066
  marker.scale.setScalar(scale)
  markerFill.material.color.setHex(path.out ? 0xffb25c : 0xffedb6)
}

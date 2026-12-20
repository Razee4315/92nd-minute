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
      vec3 gold = mix(vec3(.99,.54,.04), vec3(1.,.94,.42), shape.y);
      vec3 color = mix(gold, vec3(.035,.07,.12), smoothstep(.60-aa,.77+aa,edge));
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
      vec3 color = mix(vec3(1.,.96,.64), vec3(.035,.07,.12), smoothstep(.22,.33,radius));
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
  color: 0xffedb6, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false,
}))
const markerRim = new T.Mesh(new T.RingGeometry(0.29, 0.43, 40), new T.MeshBasicMaterial({
  color: 0x07132b, transparent: true, opacity: 0.82, depthWrite: false, depthTest: false,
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
  dotMaterial.uniforms.size.value = (mobileGpu ? 6.5 : 6) * renderer.getPixelRatio()

  // A shot crossing the goal line must show its height at the net. Keep the
  // target legible even when viewed almost edge-on from the corner flag.
  const end = path.points[path.count - 1]
  marker.position.copy(end)
  const atGoal = path.out && Math.abs(end.z) < 3.66 && end.y < 2.5
  const distance = camera.position.distanceTo(end)
  const unitsPerPixel = 2 * distance * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, innerHeight)
  marker.quaternion.copy(camera.quaternion)
  if (path.out) {
    marker.scale.setScalar(26 * unitsPerPixel)
  } else {
    marker.position.y = 0.066
    // A true horizontal ring collapses to a hairline behind the corner flag.
    // Keep its apparent pitch angle, with a minimum readable height.
    const tilt = T.MathUtils.clamp((camera.position.y - marker.position.y) / distance, 0.43, 1)
    const diameter = Math.max(scale * 1.45, 37 * unitsPerPixel)
    marker.scale.set(diameter, diameter * tilt, 1)
  }
  markerFill.material.color.setHex(atGoal ? 0x5effcf : path.out ? 0xff9d36 : 0xffdf57)
}

import * as T from 'three'
import { camera, mobileGpu, scene } from './stage'
import { computeViewScale, createFlightPath, sampleFlightPath, traceFlightPath } from './indicatorMath'
import { restartRoll, restartVelocity, type RestartAim } from './restartStrike'
import { air } from './skarduKit'
import type { Surface } from './weather'

// Two draw calls: one mesh for the shadow, dotted flight and launch arrow, one target mark.
const path = createFlightPath()
const guide = new T.Group()
guide.visible = false
scene.add(guide)

const SECTIONS = 48
const ARROW_SECTIONS = 14
const ARROW_OFFSET = SECTIONS * 2
const STRIP_SECTIONS = ARROW_OFFSET + ARROW_SECTIONS
const positions = new T.BufferAttribute(new Float32Array(STRIP_SECTIONS * 6), 3).setUsage(T.DynamicDrawUsage)
const shapes = new T.BufferAttribute(new Float32Array(STRIP_SECTIONS * 6), 3).setUsage(T.DynamicDrawUsage)
const ribbonGeometry = new T.BufferGeometry()
const indices: number[] = []
let stripOffset = 0
for (const sections of [SECTIONS, SECTIONS, ARROW_SECTIONS]) {
  for (let i = 1; i < sections; i++) {
    const j = (stripOffset + i) * 2
    indices.push(j - 2, j - 1, j, j, j - 1, j + 1)
  }
  stripOffset += sections
}
ribbonGeometry.setAttribute('position', positions)
ribbonGeometry.setAttribute('shape', shapes)
ribbonGeometry.setIndex(indices)
const ribbonMaterial = new T.ShaderMaterial({
  side: T.DoubleSide,
  transparent: true,
  depthWrite: false,
  uniforms: { length: { value: 1 }, dash: { value: 1 }, arrowTip: { value: 0 }, snow: air.snow },
  // shape: across the strip (-1 to 1), distance along it, and strip kind (shadow, flight or arrow).
  vertexShader: `
    attribute vec3 shape;
    varying vec3 s;
    void main() {
      s = shape;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
  `,
  fragmentShader: `
    uniform float length;
    uniform float dash;
    uniform float arrowTip;
    uniform float snow;
    varying vec3 s;
    void main() {
      float edge = abs(s.x);
      float aa = max(fwidth(edge), .02);
      float ends = smoothstep(.15, 1.1, s.y) * smoothstep(0., .5, length - s.y);
      if (s.z < .5) {
        gl_FragColor = vec4(.003, .006, .005, .3 * (1. - smoothstep(.2, 1., edge)) * ends);
      } else if (s.z > 1.5) {
        float core = 1. - smoothstep(.69 - aa, .69 + aa, edge);
        float rim = 1. - smoothstep(1. - aa, 1., edge);
        vec3 gold = mix(vec3(.80, .39, .035), vec3(1., .79, .29), s.y);
        gl_FragColor = vec4(mix(vec3(.035, .020, .009), gold, core), rim * smoothstep(0., .15, s.y));
      } else {
        float afterTip = s.y - arrowTip;
        float along = abs(fract(afterTip / dash) - .5) * 2.;
        float da = max(fwidth(s.y / dash) * 2., .02);
        float gap = 1. - smoothstep(.62 - da, .62 + da, along);
        float core = 1. - smoothstep(.56 - aa, .56 + aa, edge);
        float rim = 1. - smoothstep(1. - aa, 1., edge);
        float alpha = max(core, rim * .55) * gap * ends * step(0., afterTip);
        gl_FragColor = vec4(mix(vec3(.007, .014, .012), mix(vec3(.905, .863, .776), vec3(.012, .05, .12), snow), core), alpha);
      }
      if (gl_FragColor.a < .004) discard;
      #include <colorspace_fragment>
    }
  `,
})
const ribbon = new T.Mesh(ribbonGeometry, ribbonMaterial)
ribbon.frustumCulled = false
ribbon.renderOrder = 4
guide.add(ribbon)

const onPitch = new T.Color(0xf2b82e)
const inGoal = new T.Color(0x56c2e0)
const offTarget = new T.Color(0xe23b2e)
const markMaterial = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  depthTest: false,
  uniforms: { tint: { value: new T.Color() } },
  vertexShader: `
    varying vec2 p;
    void main() {
      p = uv * 2. - 1.;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
  `,
  fragmentShader: `
    uniform vec3 tint;
    varying vec2 p;
    void main() {
      float r = length(p);
      float aa = max(fwidth(r), .02);
      float line = 1. - smoothstep(.1 - aa, .1 + aa, abs(r - .74));
      line = max(line, 1. - smoothstep(.17 - aa, .17 + aa, r));
      float rim = 1. - smoothstep(.19 - aa, .19 + aa, abs(r - .74));
      rim = max(rim, 1. - smoothstep(.27 - aa, .27 + aa, r));
      float alpha = max(line, rim * .6);
      if (alpha < .01) discard;
      gl_FragColor = vec4(mix(vec3(.007, .014, .012), tint, line), alpha);
      #include <colorspace_fragment>
    }
  `,
})
const mark = new T.Mesh(new T.PlaneGeometry(1, 1), markMaterial)
mark.frustumCulled = false
mark.renderOrder = 6
guide.add(mark)

const velocity = new T.Vector3()
const center = new T.Vector3()
const ahead = new T.Vector3()
const tangent = new T.Vector3()
const view = new T.Vector3()
const side = new T.Vector3()
const previousSide = new T.Vector3()
const up = new T.Vector3(0, 1, 0)
const traced = { x: NaN, y: 0, z: 0, ax: 0, az: 0, speed: 0, elevation: 0, curve: 0, dip: 0, surface: '' }

export function hideFlightGuide() {
  guide.visible = false
}

/** Traces again only when something about the kick changed. */
function trace(origin: T.Vector3, aim: RestartAim, surface: Surface) {
  const curve = aim.curve ?? 0
  const dip = aim.dip ?? 0
  if (traced.x === origin.x && traced.y === origin.y && traced.z === origin.z && traced.ax === aim.x &&
      traced.az === aim.z && traced.speed === aim.speed && traced.elevation === aim.elevation &&
      traced.curve === curve && traced.dip === dip && traced.surface === surface) return
  traced.x = origin.x
  traced.y = origin.y
  traced.z = origin.z
  traced.ax = aim.x
  traced.az = aim.z
  traced.speed = aim.speed
  traced.elevation = aim.elevation
  traced.curve = curve
  traced.dip = dip
  traced.surface = surface
  restartVelocity(aim, velocity)
  traceFlightPath(path, origin, velocity, surface, curve, restartRoll(velocity), dip)
}

function orientStrip(distance: number, first: boolean) {
  sampleFlightPath(path, distance, center)
  sampleFlightPath(path, distance + 0.08, ahead)
  sampleFlightPath(path, distance - 0.08, tangent)
  tangent.subVectors(ahead, tangent)
  view.subVectors(camera.position, center)
  side.crossVectors(tangent, view)
  if (side.lengthSq() < 1e-7) side.crossVectors(tangent, up)
  side.normalize()
  if (!first && side.dot(previousSide) < 0) side.negate()
  previousSide.copy(side)
}

function writeStripPair(section: number, width: number, distance: number, kind: number) {
  const j = section * 2
  positions.setXYZ(j, center.x - side.x * width, center.y - side.y * width, center.z - side.z * width)
  positions.setXYZ(j + 1, center.x + side.x * width, center.y + side.y * width, center.z + side.z * width)
  shapes.setXYZ(j, -1, distance, kind)
  shapes.setXYZ(j + 1, 1, distance, kind)
}

export function drawFlightGuide(origin: T.Vector3, aim: RestartAim, surface: Surface) {
  trace(origin, aim, surface)
  // A pass along the ground is drawn to the chosen place, not to where it would finally stop.
  const rolling = aim.elevation < 2 && aim.reach !== undefined
  const length = rolling ? Math.min(path.length, aim.reach!) : path.length
  guide.visible = length > 0.3
  if (!guide.visible) return

  const perPixel = 2 * Math.tan((camera.fov * Math.PI) / 360) / Math.max(1, innerHeight)
  const scale = computeViewScale(camera.position.distanceTo(origin), camera.fov, camera.aspect, mobileGpu)
  const halfPixels = mobileGpu ? 3.6 : 3
  for (let i = 0; i < SECTIONS; i++) {
    const distance = (length * i) / (SECTIONS - 1)
    orientStrip(distance, i === 0)
    writeStripPair(SECTIONS + i, halfPixels * perPixel * view.length(), distance, 1)
    // The shadow tells the eye how high the ball is.
    const flat = Math.hypot(tangent.x, tangent.z) || 1
    const nx = (-tangent.z / flat) * 0.11, nz = (tangent.x / flat) * 0.11
    const k = i * 2
    positions.setXYZ(k, center.x - nx, 0.035, center.z - nz)
    positions.setXYZ(k + 1, center.x + nx, 0.035, center.z + nz)
    shapes.setXYZ(k, -1, distance, 0)
    shapes.setXYZ(k + 1, 1, distance, 0)
  }

  const arrowTip = Math.min(length * 0.72, scale * (1.65 + velocity.length() * 0.065))
  const arrowStart = Math.min(0.23, arrowTip * 0.2)
  const arrowLength = arrowTip - arrowStart
  const shoulder = 0.72
  for (let i = 0; i < ARROW_SECTIONS; i++) {
    const tip = i === ARROW_SECTIONS - 1
    const head = i === ARROW_SECTIONS - 2
    const shaft = Math.min(1, i / (ARROW_SECTIONS - 3))
    const progress = tip ? 1 : shoulder * shaft
    orientStrip(arrowStart + arrowLength * progress, i === 0)
    const maxWidth = Math.min((mobileGpu ? 12 : 10) * perPixel * view.length(), arrowLength * 0.32)
    const halfWidth = maxWidth * (tip ? 0 : head ? 1 : T.MathUtils.lerp(0.2, 0.42, shaft))
    writeStripPair(ARROW_OFFSET + i, halfWidth, progress, 2)
  }
  positions.needsUpdate = shapes.needsUpdate = true
  ribbonMaterial.uniforms.length.value = length
  ribbonMaterial.uniforms.dash.value = Math.max(1.15 * scale, length / 40)
  ribbonMaterial.uniforms.arrowTip.value = arrowTip

  // A shot crossing the goal line shows its height at the net; a cross its landing place.
  sampleFlightPath(path, length, mark.position)
  const end = mark.position
  const out = path.out && !rolling
  const goal = out && Math.abs(end.z) < 3.6 && end.y < 2.42
  const distance = camera.position.distanceTo(end)
  mark.quaternion.copy(camera.quaternion)
  if (out) mark.scale.setScalar(30 * perPixel * distance)
  else {
    end.y = 0.06
    // Flattened with the pitch, but never to a hairline behind the corner flag.
    const tilt = T.MathUtils.clamp((camera.position.y - end.y) / distance, 0.42, 1)
    const diameter = Math.max(1.5, 40 * perPixel * distance)
    mark.scale.set(diameter, diameter * tilt, 1)
  }
  markMaterial.uniforms.tint.value.copy(goal ? inGoal : out ? offTarget : onPitch)
}

const eye = new T.Vector3()
const ray = new T.Vector3()

/**
 * What a screen point is over: the goal mouth in the plane `goalX`, or the pitch.
 * Writes the place to `out` and returns which, or null above the horizon.
 */
export function pickTarget(x: number, y: number, goalX: number, out: T.Vector3): 'goal' | 'pitch' | null {
  eye.setFromMatrixPosition(camera.matrixWorld)
  ray.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(camera).sub(eye)
  const toGoal = (goalX - eye.x) / ray.x
  if (toGoal > 0 && Number.isFinite(toGoal)) {
    out.copy(eye).addScaledVector(ray, toGoal)
    // A little room round the frame lets a drag settle on a post instead of dropping off it.
    if (out.y > 0.02 && out.y < 4.2 && Math.abs(out.z) < 5.4) return 'goal'
  }
  if (ray.y > -1e-5) return null
  out.copy(eye).addScaledVector(ray, -eye.y / ray.y)
  return 'pitch'
}

const screenPoint = { x: 0, y: 0 }
export function targetScreen(place: T.Vector3) {
  ray.copy(place).project(camera)
  screenPoint.x = ((ray.x + 1) * innerWidth) / 2
  screenPoint.y = ((1 - ray.y) * innerHeight) / 2
  return screenPoint
}

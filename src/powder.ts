import * as T from 'three'
import type { Frame } from './matchView'
import { air } from './skarduKit'
import { camera, mobileGpu, scene, weather } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

// Snow that people kick up, water they splash through, and breath in the cold. A puff is written once, when it is
// born, and the shader does the rest, so the whole pitch costs one small draw.

const most = mobileGpu ? 160 : 420
const stride = 12
const data = new Float32Array(most * stride)
const buffer = new T.InstancedInterleavedBuffer(data, stride)
buffer.setUsage(T.DynamicDrawUsage)
const now = { value: 0 }
/** Light on the snow: daylight, or floodlight by night. weatherView sets it. */
export const powderLight = { value: new T.Color(0.9, 0.94, 1) }
let mesh: T.Mesh | undefined
let next = 0
let dirty = false

enum Kind { puff, grain, breath }

function buildPowder() {
  data.fill(-99)
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.setAttribute('born', new T.InterleavedBufferAttribute(buffer, 4, 0))
  g.setAttribute('push', new T.InterleavedBufferAttribute(buffer, 4, 4))
  g.setAttribute('look', new T.InterleavedBufferAttribute(buffer, 4, 8))
  g.instanceCount = most
  mesh = new T.Mesh(g, new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { now, light: powderLight, windDir: stadiumUniforms.windDir, haze: air.haze },
    vertexShader: `
      attribute vec4 born;  // place, time
      attribute vec4 push;  // speed, size
      attribute vec4 look;  // seconds to live, kind, strength, seed
      uniform float now; uniform vec2 windDir;
      varying vec2 vAt; varying float vAlpha, vHigh, vSoft; flat varying float vSeed;
      void main() {
        float age = now - born.w, part = age / look.x;
        bool grain = look.y > .5 && look.y < 1.5, breath = look.y > 1.5;
        float drag = grain ? .9 : breath ? 2.2 : 3.4;
        vec3 p = born.xyz + push.xyz * (1. - exp(-drag * age)) / drag;
        p.y += grain ? -3.6 * age * age : breath ? .16 * age : -.22 * age * age;
        p.xz += windDir * age * age * (grain ? .1 : .35);
        float size = push.w * (grain ? 1. : .45 + 1.9 * sqrt(max(part, 0.)));
        vec4 view = viewMatrix * vec4(p, 1.);
        float turn = look.w * 6.3 + age * (grain ? 9. : .7) * (look.w - .5), s = sin(turn), c = cos(turn);
        vAt = position.xy;
        view.xy += mat2(c, s, -s, c) * position.xy * size;
        // Step towards the eye by the size, so a puff does not cut into the ground.
        view.xyz *= 1. - min(.2, size / max(-view.z, .1));
        vAlpha = look.z * (1. - part) * smoothstep(0., .06, part) * smoothstep(.4, 1.2, -view.z);
        vHigh = p.y; vSeed = look.w * 91.; vSoft = grain ? 0. : 1.;
        gl_Position = age < 0. || part > 1. || (grain && p.y < 0.) ? vec4(0., 0., 2., 1.) : projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform vec3 light;
      varying vec2 vAt; varying float vAlpha, vHigh, vSoft; flat varying float vSeed;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vSeed) * 4375.5); }
      float cloud(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
      }
      void main() {
        float r = length(vAt);
        if (r > 1.) discard;
        float body = vSoft > .5 ? smoothstep(1., .1, r + (cloud(vAt * 2.6) - .5) * .9) : smoothstep(1., .55, r);
        // White on top and blue below, or it could not be seen against a white pitch.
        vec3 c = light * mix(vec3(.58, .67, .82), vec3(1.05), smoothstep(-.7, .6, vAt.y));
        gl_FragColor = vec4(c, body * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name = 'Powder'
  mesh.frustumCulled = mesh.matrixAutoUpdate = false
  mesh.renderOrder = 66
  // Everything is uploaded in one go, and only in frames that raised something.
  mesh.onBeforeRender = () => {
    if (dirty) buffer.needsUpdate = true
    dirty = false
  }
  scene.add(mesh)
}
/** Called with the weather, so the shader compiles before kick-off. */
export function showPowder(on: boolean) {
  if (on && !mesh) buildPowder()
  if (mesh) mesh.visible = on
  clearPowder()
}

// Where water stands, read from the same picture that the pitch shader uses.
const wetWide = 120, wetDeep = 75
let wet: Uint8Array | undefined
export function readPuddles(image: ImageBitmap) {
  const page = document.createElement('canvas')
  page.width = wetWide
  page.height = wetDeep
  const ctx = page.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  ctx.drawImage(image, 0, 0, wetWide, wetDeep)
  const from = ctx.getImageData(0, 0, wetWide, wetDeep).data
  wet = new Uint8Array(wetWide * wetDeep)
  for (let i = 0; i < wet.length; i++) wet[i] = from[i * 4]
}
/** 0 on firm ground to 1 in the middle of a puddle. The first row lies along the near touchline. */
function puddle(x: number, z: number) {
  if (!wet) return 0
  const i = Math.floor(x + 7.5), j = Math.floor(37.5 - z)
  if (i < 0 || j < 0 || i >= wetWide || j >= wetDeep) return 0
  return Math.min(1, Math.max(0, (wet[j * wetWide + i] / 255 - 0.56) * 7))
}

let seed = 77
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

function raise(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, strength: number, time: number) {
  const i = next * stride
  next = (next + 1) % most
  data[i] = x; data[i + 1] = y; data[i + 2] = z; data[i + 3] = time
  data[i + 4] = vx; data[i + 5] = vy; data[i + 6] = vz; data[i + 7] = size
  data[i + 8] = life; data[i + 9] = kind; data[i + 10] = strength; data[i + 11] = random()
  dirty = true
}

/** A cloud thrown forward: a shot, a hard stop or a landing ball. `force` from 0 to about 1.5. */
export function burst(x: number, y: number, z: number, dx: number, dz: number, force: number, time: number) {
  if (!mesh || !mesh.visible) return
  if (weather.value === 'rain') {
    splash(x, z, dx, dz, force * (0.35 + 0.9 * puddle(x, z)), time)
    return
  }
  const puffs = mobileGpu ? 2 : 4, grains = mobileGpu ? 4 : 10
  for (let i = 0; i < puffs; i++) {
    const s = random() - 0.5
    raise(Kind.puff, x, y + 0.05, z, (dx * (1 + random() * 1.8) - dz * s) * force, 0.5 + random() * 0.9 * force, (dz * (1 + random() * 1.8) + dx * s) * force, 0.13 + 0.12 * force, 0.75 + random() * 0.6, 0.5, time)
  }
  for (let i = 0; i < grains; i++) {
    const s = (random() - 0.5) * 1.6, f = 1.2 + random() * 3
    raise(Kind.grain, x, y + 0.03, z, (dx * f - dz * s) * force, 1 + random() * 2.2 * force, (dz * f + dx * s) * force, 0.012 + random() * 0.016, 0.9, 0.95, time)
  }
}

/** Water thrown up in a ragged crown. No two are alike. */
function splash(x: number, z: number, dx: number, dz: number, force: number, time: number) {
  if (force < 0.12) return
  const drops = Math.round((mobileGpu ? 4 : 9) * Math.min(1.5, force) + random() * 2)
  for (let i = 0; i < drops; i++) {
    const a = random() * 6.283, out = 0.5 + random() * 1.5
    raise(Kind.grain, x + Math.cos(a) * 0.08, 0.03, z + Math.sin(a) * 0.08, (Math.cos(a) * out + dx * (0.6 + random() * 1.6)) * force, 0.9 + random() * 2.1 * force, (Math.sin(a) * out + dz * (0.6 + random() * 1.6)) * force, 0.007 + random() * 0.013, 0.9, 0.55 + random() * 0.35, time)
  }
  raise(Kind.puff, x, 0.05, z, dx * force, 0.4, dz * force, 0.10 + 0.10 * force, 0.4 + random() * 0.25, 0.22, time)
}

const lastStep = new Int32Array(32).fill(-1)
const lastSlide = new Float32Array(32)
const lastBreath = new Float32Array(32)
let lastTime = -1
let lastBall = -99

function clearPowder() {
  for (let i = 0; i < most; i++) data[i * stride + 3] = -99
  lastStep.fill(-1)
  lastSlide.fill(-99)
  lastBreath.fill(-99)
  lastTime = -1
  lastBall = -99
  dirty = true
}

/** One drawn frame, live or replayed. The same frames raise the same snow. */
export function stirGround(frame: Frame) {
  if (!mesh || !mesh.visible) return
  const time = frame.time
  if (time < lastTime - 0.05 || time > lastTime + 0.6) clearPowder()
  lastTime = time
  now.value = time
  const eye = camera.position, runners = frame.runners
  if (weather.value === 'rain') {
    stirWater(frame, time)
    return
  }
  for (let i = 0; i < runners.length && i < 32; i++) {
    const r = runners[i]
    if (r.sentOff) continue
    const dx = Math.sin(r.heading), dz = Math.cos(r.heading)
    const near = Math.hypot(r.at.x - eye.x, r.at.z - eye.z)
    if (r.slide > 0 && r.pace > 1) {
      // A bow wave either side of the sliding leg.
      if (time - lastSlide[i] > (mobileGpu ? 0.05 : 0.026)) {
        lastSlide[i] = time
        const side = random() < 0.5 ? -1 : 1, force = Math.min(1.4, r.pace / 5)
        const x = r.at.x + dx * 0.5, z = r.at.z + dz * 0.5
        raise(Kind.puff, x, 0.08, z, (dx * 1.4 - dz * side * (0.8 + random())) * force, 0.7 + random() * 0.8, (dz * 1.4 + dx * side * (0.8 + random())) * force, 0.17, 0.9 + random() * 0.5, 0.55, time)
        for (let k = 0; k < (mobileGpu ? 1 : 3); k++)
          raise(Kind.grain, x, 0.05, z, (dx * (1 + random() * 3) - dz * side * (1 + random() * 2)) * force, 1.2 + random() * 1.8, (dz * (1 + random() * 3) + dx * side * (1 + random() * 2)) * force, 0.012 + random() * 0.016, 0.9, 0.95, time)
      }
      continue
    }
    const step = Math.floor(r.cycle * 2)
    if (step !== lastStep[i]) {
      const first = lastStep[i] < 0
      lastStep[i] = step
      if (!first && r.pace > 2.6 && near < 60) {
        const side = step & 1 ? 0.11 : -0.11, force = Math.min(1, r.pace / 8)
        const x = r.at.x + dz * side - dx * 0.12, z = r.at.z - dx * side - dz * 0.12
        raise(Kind.puff, x, 0.04, z, -dx * 0.9 * force, 0.35 + 0.5 * force, -dz * 0.9 * force, 0.07 + 0.06 * force, 0.6, 0.42 * force + 0.1, time)
        if (r.pace > 4.5) raise(Kind.grain, x, 0.03, z, -dx * (0.8 + random() * 1.4) + (random() - 0.5), 1 + random(), -dz * (0.8 + random() * 1.4) + (random() - 0.5), 0.013, 0.7, 0.9, time)
      }
    }
    // Breath is for close-ups: too small to see from the stand.
    if (near < 13 && time - lastBreath[i] > (r.pace > 3 ? 1.1 : 2.3) + (i % 5) * 0.13) {
      lastBreath[i] = time
      const x = r.at.x + dx * 0.17, z = r.at.z + dz * 0.17
      for (let k = 0; k < 2; k++)
        raise(Kind.breath, x, r.at.y + 1.6 * (0.98 + (i % 4) * 0.012), z, dx * (0.75 + k * 0.3) + r.vel.x * 0.75, 0.02, dz * (0.75 + k * 0.3) + r.vel.z * 0.75, 0.055 + k * 0.02, 1.2 + k * 0.3, 0.2, time)
    }
  }
}

/** Boots, slides and the ball through standing water. */
function stirWater(frame: Frame, time: number) {
  const { ball, velocity, runners } = frame, eye = camera.position
  const speed = Math.hypot(velocity.x, velocity.z)
  if (ball.y < 0.2 && speed > 3 && time - lastBall > 0.09 + random() * 0.08) {
    const deep = puddle(ball.x, ball.z)
    if (deep > 0.1) {
      lastBall = time
      splash(ball.x, ball.z, velocity.x / speed, velocity.z / speed, deep * Math.min(1.3, speed / 13), time)
    }
  }
  for (let i = 0; i < runners.length && i < 32; i++) {
    const r = runners[i]
    if (r.sentOff) continue
    const dx = Math.sin(r.heading), dz = Math.cos(r.heading)
    if (r.slide > 0 && r.pace > 1) {
      if (time - lastSlide[i] > (mobileGpu ? 0.07 : 0.035)) {
        lastSlide[i] = time
        const side = random() < 0.5 ? -0.5 : 0.5
        splash(r.at.x + dx * 0.5, r.at.z + dz * 0.5, dx - dz * side, dz + dx * side, Math.min(1.2, r.pace / 6) * (0.45 + 0.6 * puddle(r.at.x, r.at.z)), time)
      }
      continue
    }
    const step = Math.floor(r.cycle * 2)
    if (step === lastStep[i]) continue
    const first = lastStep[i] < 0
    lastStep[i] = step
    if (first || r.pace < 1.5 || Math.hypot(r.at.x - eye.x, r.at.z - eye.z) > 65) continue
    const deep = puddle(r.at.x, r.at.z)
    // Now and then a boot finds more water than the last one did.
    if (deep > 0.1) splash(r.at.x, r.at.z, -dx * 0.4, -dz * 0.4, deep * Math.min(1, r.pace / 7.5) * (0.45 + 0.75 * random()), time)
  }
}

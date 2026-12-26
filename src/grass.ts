import * as T from 'three'
import { scene, mesh, camera, detail, pitchMarkings, matchNight, mobileGpu, soil } from './stage'
import { football } from './equipment'
import { clamp } from './play'
import { air } from './skarduKit'
import { stadiumUniforms } from './stadiumAtmosphere'
import { groundDetail } from './groundDetail'
import type { Shot } from './freekick'
export { emitTurfBurst, clearTurfBursts, type TurfBurstKind } from './slideSpray'

let seed = 902
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

// A single instanced triangle per blade, eight bytes of placement data.
// Wrap two patches in world space to keep the roots still as the camera moves.
export function cutGrass() {
  const looseSoil = groundDetail()
  const count = mobileGpu ? 32000 : 68000
  const roots = new Uint16Array(count * 4)
  for (let i = 0; i < roots.length; i++) roots[i] = rand() * 65536
  const geo = new T.InstancedBufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  geo.setAttribute('seed', new T.InstancedBufferAttribute(roots, 4, true))
  const center = new T.Vector3()
  const heightFade = { value: 1 }
  const strip = mesh(
    geo,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: {
        center: { value: center },
        ball: { value: football.position },
        markings: { value: pitchMarkings },
        time: stadiumUniforms.time,
        motion: stadiumUniforms.motion,
        windDir: stadiumUniforms.windDir,
        windStrength: stadiumUniforms.windStrength,
        matchNight,
        heightFade,
        snow: air.snow,
      },
      vertexShader: `
        uniform vec3 center, ball;
        uniform sampler2D markings;
        uniform float time, motion, windStrength, heightFade, snow;
        uniform vec2 windDir;
        uniform bool matchNight;
        attribute vec4 seed;
        varying vec3 tint;
        void main() {
          float size = seed.w < 0.55 ? 2.1 : 6.8;
          vec2 local = fract(seed.xy - center.xz / size + 0.5) - 0.5;
          float fade = (1.0 - smoothstep(0.33, 0.5, length(local))) * heightFade;
          vec2 root = center.xz + local * size;
          // Clip blades cleanly to the turf rectangle so they never poke through the perimeter apron.
          float inTurf = step(-7.35, root.x) * step(root.x, 112.35) * step(abs(root.y), 37.35);
          fade *= inTurf;

          // Match stage.ts mowing lanes (52.5 / 9.5, counted from the goal line) and cross-cut
          // (4.25m, counted from the touchline) plus goalmouth wear.
          vec2 field = root - vec2(52.5, 0.0);
          float stripeParity = mod(floor((52.5 - abs(field.x)) / 5.5263), 2.0);
          float crossParity = 1.0 - mod(floor((34.0 - abs(field.y)) / 4.25), 2.0);
          float napDir = mix(-1.0, 1.0, stripeParity);
          vec2 mouth = (abs(field) - vec2(51.0, 0.0)) * vec2(0.46, 0.31);
          float wear = exp(-dot(mouth, mouth));

          vec2 slope = fract(seed.zw * vec2(73.0, 161.0)) * 2.0 - 1.0;
          slope.x = mix(slope.x, napDir * 0.85, 0.38);

          // Coherent stadium night breeze wave across the pitch turf.
          float gustPhase = dot(root, windDir) * 0.34 + seed.x * 6.2831;
          float gust = (sin(time * 1.7 + gustPhase) * 0.72 + sin(time * 3.1 - gustPhase * 1.35) * 0.28)
                     * 0.0072 * windStrength * motion;
          vec2 windOffset = windDir * gust * position.y;

          // Ball footprint interaction: blades radially part & press flat under a grounded/low ball.
          vec2 fromBall = root - ball.xz;
          float ballDist = length(fromBall);
          float ballLow = 1.0 - smoothstep(0.12, 0.36, ball.y);
          float press = (1.0 - smoothstep(0.06, 0.25, ballDist)) * ballLow;
          vec2 pushDir = fromBall / max(0.015, ballDist);
          vec2 ballBend = pushDir * press * 0.022 * position.y;
          float crushHeight = mix(1.0, 0.22, (1.0 - smoothstep(0.05, 0.145, ballDist)) * ballLow);

          float height = (0.012 + 0.022 * seed.z) * fade * crushHeight * (1.0 - 0.34 * wear);
          float width = (0.0011 + 0.0019 * fract(seed.w * 15.0)) * position.x;
          vec2 xz = root + vec2(-slope.y, slope.x) * width + slope * position.y * 0.011 + windOffset + ballBend;
          vec3 world = vec3(xz.x, height * position.y, xz.y);

          float chalk = textureLod(markings, vec2((root.x + 7.5) / 60.0, root.y / 37.5), 0.0).r;
          float shade = smoothstep(0.075, 0.23, length(vec3(fromBall, ball.y - 0.11)));
          float sun = fract(seed.x * 7.0 + seed.y * 79.0);
          // The same pools of floodlight as on the pitch picture, one on average.
          vec2 bank = (abs(field) - vec2(34.0, 16.0)) / vec2(19.0, 14.0);
          float endBand = (abs(field.x) - 42.0) / 12.0;
          float flood = (0.46 + 0.72 * exp(-dot(bank, bank)) + 0.45 * exp(-dot(field, field) * 0.00165)
                      + 0.19 * exp(-(endBand * endBand + field.y * field.y * 0.003))) * 1.05;
          float mowTone = mix(0.88, 1.12, stripeParity) * mix(0.98, 1.02, crossParity) * flood;
          // A blade starts in the colour of the pitch it stands on. With a dark foot all that
          // showed from a low camera was a scatter of black specks.
          vec3 body = mix(vec3(0.052, 0.150, 0.034), vec3(0.120, 0.088, 0.044), wear * 0.62) * mowTone;
          vec3 tip = mix(body * 0.92, vec3(0.120, 0.255, 0.052) * mowTone, sun * sun * (1.0 - 0.6 * wear));
          // Crisp night-dew floodlight glints on grazing blade tips.
          float viewGrazing = 1.0 - clamp(normalize(cameraPosition - world).y, 0.0, 1.0);
          float dewGlint = smoothstep(0.958, 1.0, sun) * (0.75 + 0.55 * viewGrazing);
          tip += vec3(0.20, 0.28, 0.36) * dewGlint;
          tint = mix(body * 0.80, tip, position.y);
          // Blades at the rim of the patch melt into the picture under them.
          tint = mix(body, tint, fade);
          tint = mix(tint, vec3(0.48 + 0.28 * position.y), smoothstep(0.16, 0.69, chalk));
          // Frosted blades, a few of them still green.
          tint = mix(tint, vec3(0.4, 0.43, 0.48), snow * (0.45 + 0.5 * step(0.12, sun)));
          tint *= 0.21 + 0.79 * shade;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: `
        varying vec3 tint;
        void main() {
          gl_FragColor = vec4(tint, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  strip.visible = false
  strip.name = 'Grass around the ball'
  strip.frustumCulled = false
  const forward = new T.Vector3()
  return (spot?: T.Vector3) => {
    const q = detail.value
    const blades = mobileGpu ? [0, 12000, count][q] : [6000, 32000, count][q]
    if (!spot || blades <= 0) {
      strip.visible = false
      looseSoil()
      return
    }
    const maxY = q === 0 ? 3.2 : 4.4
    const fade = clamp((maxY - camera.position.y) / 1.1)
    heightFade.value = fade
    strip.visible = fade > 0.01 && !soil.value
    if (fade <= .01) {
      looseSoil()
      return
    }
    camera.getWorldDirection(forward)
    const range = camera.position.distanceTo(spot)
    center.copy(camera.position).addScaledVector(forward, Math.max(2.2, camera.position.y * 3.2))
    // A smooth handoff avoids an entire patch switching at the 3.5 metre boundary.
    if (range < 6.5 && spot.y < 1.5) center.lerp(spot, 1 - T.MathUtils.smoothstep(range, 2.5, 6.5))
    looseSoil(soil.value ? center : undefined, fade)
    geo.instanceCount = blades
  }
}

const flecks = new T.InstancedMesh(new T.TetrahedronGeometry(1), new T.MeshBasicMaterial(), 44)
flecks.frustumCulled = false
scene.add(flecks)
const marker = new T.Object3D()
const specs = Array.from({ length: flecks.count }, (_, i) => {
  const isDew = i % 6 === 0
  const isSoil = i % 4 === 1
  const hex = isDew ? 0xd2ebff : isSoil ? 0x6f4f2f : i % 2 === 0 ? 0x568127 : 0x80a334
  const gain = isDew ? 0.85 + 0.3 * rand() : 0.38 + 0.9 * rand()
  flecks.setColorAt(i, new T.Color(hex).multiplyScalar(gain))
  return {
    along: 0.45 + rand() * 3.8,
    across: rand() * 2.2 - 1.1,
    up: 0.62 + rand() * 2.15,
    r: (isDew ? 0.0045 : 0.006) + rand() * (isDew ? 0.008 : 0.013),
    isDew,
  }
})

export function turfSpray(t: number, shot: Shot | null) {
  flecks.visible = !!shot && t > 0 && t < 0.56
  if (!shot || !flecks.visible) return
  const start = shot.frames[0].p
  const probe = shot.frames[Math.min(4, shot.frames.length - 1)].p
  let dirX = probe.x - start.x
  let dirZ = probe.z - start.z
  const len = Math.hypot(dirX, dirZ)
  if (len > 0.001) {
    dirX /= len
    dirZ /= len
  } else {
    dirX = 1
    dirZ = 0
  }
  const perpX = -dirZ
  const perpZ = dirX
  const drag = (1 - Math.exp(-2.1 * t)) / 2.1

  for (let i = 0; i < specs.length; i++) {
    const { along, across, up, r, isDew } = specs[i]
    const altitude = 0.01 + t * (up - 4.905 * t)
    if (altitude <= 0.004) {
      marker.scale.setScalar(0)
      marker.updateMatrix()
      flecks.setMatrixAt(i, marker.matrix)
      continue
    }
    const forwardDist = -0.16 + along * drag
    const lateralDist = across * drag
    marker.position.set(
      start.x + dirX * forwardDist + perpX * lateralDist,
      altitude,
      start.z + dirZ * forwardDist + perpZ * lateralDist,
    )
    const fade = clamp(1 - (t - 0.34) / 0.22)
    const s = r * fade
    marker.scale.set(s * (isDew ? 0.72 : 0.57), s * (isDew ? 0.72 : 0.33), s * (isDew ? 0.95 : 1.44))
    marker.rotation.set(i + 12 * t, i * 4 - t * 5, t * 22 - i)
    marker.updateMatrix()
    flecks.setMatrixAt(i, marker.matrix)
  }
  flecks.instanceMatrix.needsUpdate = true
}

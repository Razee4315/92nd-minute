import * as T from 'three'
import {
  camera,
  daylight,
  detail,
  matchNight,
  mesh,
  mobileGpu,
  nightStands,
  scene,
} from './stage'
import { clamp } from './play'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  stadiumUniforms,
  stepAtmosphere,
  setLateDrama,
  setScoringClub,
  type MoodNetHit,
} from './stadiumAtmosphere'
import { buildFilmBowl } from './filmBowl'
import { buildRange } from './karakoram'
import { buildNightStadium, lightNight } from './nightStadium'
import { buildCornerFlags, buildScreens, updateJumbotron } from './stadiumDetails'

export { updateJumbotron, setLateDrama, setScoringClub }

let seed = 74731
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const reduced =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }

const bladeCount = mobileGpu ? 9000 : 15000
const blades = new Float32Array(bladeCount * 9)
const colors = new Uint8Array(bladeCount * 9)
for (let i = 0; i < bladeCount; i++) {
  const x = rnd() * 24 - 12,
    z = rnd() * 24 - 12,
    y = 0.012 + rnd() * 0.024
  const lean = 0.42 - y * 19
  blades.set([x, 0, z, x + 0.012, 0, z + 0.008, x + lean * 0.04, y, z - 0.005], 9 * i)
  colors.set([9, 23, 4, 10, 27, 5, 18, 39 + rnd() * 21, 11], 9 * i)
}
const bg = new T.BufferGeometry()
bg.setAttribute('position', new T.BufferAttribute(blades, 3))
bg.setAttribute('color', new T.BufferAttribute(colors, 3, true))
const lawnMat = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true })
lawnMat.customProgramCacheKey = () => 'stadium-lawn-v2'
lawnMat.onBeforeCompile = (shader) => {
  shader.uniforms.matchNight = matchNight
  shader.uniforms.uTime = stadiumUniforms.time
  shader.uniforms.uMotion = stadiumUniforms.motion
  shader.uniforms.uWindDir = stadiumUniforms.windDir
  shader.uniforms.uWindStrength = stadiumUniforms.windStrength
  shader.vertexShader =
    'uniform bool matchNight; uniform float uTime, uMotion, uWindStrength; uniform vec2 uWindDir;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      if (matchNight) {
        vec4 wPos = modelMatrix * vec4(transformed, 1.0);
        // Keep blades strictly inside the playable turf so they never poke through the walkout tunnel floor.
        float inPitch = step(-1.0, wPos.x) * step(wPos.x, 106.0) * step(abs(wPos.z), 34.35);
        float tip = smoothstep(0.001, 0.012, transformed.y);
        float gust = sin(uTime * 1.65 + dot(wPos.xz, uWindDir) * 0.38) * 0.0085 * uWindStrength * uMotion * tip;
        transformed.x += uWindDir.x * gust;
        transformed.z += uWindDir.y * gust;
        transformed.y *= inPitch;
      }
      `,
    )
}
export const lawn = mesh(bg, lawnMat, 0, 0, 0, nightStands)

buildCornerFlags(scene)

// Subdivide all four net panels, allowing tension to spread from the impact.
// Exact vertex layout is preserved for film mode and effects.ts.
const strands: number[] = []
function grid(o: number[], a: number[], b: number[], m: number, n: number) {
  const push = (i: number, j: number) =>
    strands.push(...o.map((x, k) => x + (a[k] * i) / m + (b[k] * j) / n))
  for (let i = 0; i <= m; i++)
    for (let j = 0; j <= n; j++) {
      if (i < m) {
        push(i, j)
        push(i + 1, j)
      }
      if (j < n) {
        push(i, j)
        push(i, j + 1)
      }
    }
}
grid([106.8, 0, -3.66], [0, 2.44, 0], [0, 0, 7.32], 19, 55)
for (const z of [-3.66, 3.66]) grid([105, 0, z], [1.8, 0, 0], [0, 2.44, 0], 14, 19)
grid([105, 2.44, -3.66], [1.8, 0, 0], [0, 0, 7.32], 14, 55)
const ng = new T.BufferGeometry(),
  attr = new T.Float32BufferAttribute(strands, 3)
attr.setUsage(T.DynamicDrawUsage)
ng.setAttribute('position', attr)
let netMoving = false
const forward = new T.Vector3()

const netMat = new T.LineBasicMaterial({
  color: 0xf7fcff,
  opacity: 0.44,
  transparent: true,
  depthWrite: false,
})
netMat.customProgramCacheKey = () => 'stadium-net-v3'
netMat.onBeforeCompile = (shader) => {
  shader.uniforms.matchNight = matchNight
  shader.uniforms.uTime = stadiumUniforms.time
  shader.uniforms.uMotion = stadiumUniforms.motion
  shader.uniforms.uWindDir = stadiumUniforms.windDir
  shader.uniforms.uWindStrength = stadiumUniforms.windStrength
  shader.uniforms.uNetHit = stadiumUniforms.netHit
  shader.uniforms.uNetHitEnd = stadiumUniforms.netHitEnd
  shader.vertexShader =
    `uniform bool matchNight;
     uniform float uTime, uMotion, uWindStrength, uNetHitEnd;
     uniform vec2 uWindDir;
     uniform vec4 uNetHit;
     varying float vNetSheen;\n` +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vNetSheen = 0.0;
      if (matchNight) {
        // Local net coordinates run x in [105, 106.8], y in [0, 2.44], z in [-3.66, 3.66]
        // (automatically mirrors outward on the opposite cloned goal in 11v11!).
        vec4 netWorld = modelMatrix * vec4(position, 1.0);
        float thisEnd = netWorld.x >= 52.5 ? 1.0 : -1.0;
        float hitThisGoal = step(0.0, thisEnd * uNetHitEnd);

        float backPin = clamp((position.x - 105.0) / 1.8, 0.0, 1.0);
        float groundPin = clamp(position.y * 2.8, 0.0, 1.0);
        float sideEdge = clamp((3.66 - abs(position.z)) * 2.1, 0.0, 1.0);
        float isRoof = smoothstep(2.40, 2.44, position.y);
        float isBack = smoothstep(106.74, 106.80, position.x);
        float isSide = smoothstep(3.62, 3.66, abs(position.z));

        // Subtle gravity catenary drape so the woven mesh sits naturally instead of rigid wireframe.
        float roofSag = -0.036 * isRoof * sin(backPin * 3.14159) * (0.45 + 0.55 * sideEdge);
        float backBelly = 0.022 * isBack * sin(clamp(position.y / 2.44, 0.0, 1.0) * 3.14159) * sideEdge;
        transformed.y += roofSag;
        transformed.x += backBelly;

        // Gentle night breeze coherent with corner flags and pitch grass.
        float windFlex = backPin * groundPin * (0.35 + 0.65 * max(isBack, max(isRoof, isSide)));
        float breezeWave = sin(uTime * 2.35 + position.z * 0.95 + position.y * 1.25) * 0.017
                         + cos(uTime * 3.9 - position.z * 1.65) * 0.007;
        float breeze = breezeWave * uWindStrength * uMotion * windFlex;
        transformed.x += breeze * (0.85 * isBack + 0.25 * isSide);
        transformed.y += breeze * 0.55 * isRoof;
        transformed.z += breeze * 0.55 * isSide * sign(position.z);

        // Per-goal isolated multi-axis elastic impact pocket + harmonic stanchion wave + realistic damping.
        float strain = 0.0;
        if (hitThisGoal > 0.5 && uNetHit.x >= 0.0 && (uNetHit.x < 2.8 || abs(uNetHit.w) > 0.0001)) {
          float age = uNetHit.x;
          float hitY = uNetHit.y;
          float hitZ = uNetHit.z;
          float depth = uNetHit.w;
          float dx = 106.8 - position.x;
          float dy = position.y - hitY;
          float dz = position.z - hitZ;
          float r2d = length(vec2(dy, dz));
          float r = r2d + dx * 0.72;

          // Primary impact pocket + high-frequency cord flutter + heavy low-frequency mesh recoil.
          float pulse = max(0.0, age - 0.068 * r);
          float pocket = depth * exp(-1.38 * r * r);
          float fastRipple = 0.148 * sin(pulse * 34.0) * exp(-3.2 * pulse - 0.78 * r);
          float heavyRecoil = 0.078 * sin(pulse * 13.5) * exp(-1.75 * pulse - 0.48 * r);

          // Secondary harmonic ripple traveling across the stanchion frame + edge reflection echo.
          float frameWave = max(0.0, age - 0.105 * r);
          float stanchionHarmonic =
            0.044 * sin(frameWave * 21.0 - r * 3.1) * cos(position.z * 0.85 + position.y * 1.15) *
            exp(-1.55 * frameWave - 0.28 * r) * smoothstep(0.18, 0.95, r);
          float edgeDist = min(abs(3.66 - abs(position.z)), abs(2.44 - position.y));
          float echoPulse = max(0.0, age - 0.13 * max(0.0, 2.6 - edgeDist));
          float frameEcho = 0.026 * sin(echoPulse * 19.0) * exp(-2.1 * echoPulse - 0.45 * edgeDist);

          float mask = backPin * clamp(min(position.y, 3.66 - abs(position.z) + 0.35 * isSide) * 3.4, 0.0, 1.0);
          float pushX = mask * (pocket + fastRipple + heavyRecoil + stanchionHarmonic + frameEcho);
          transformed.x += pushX;

          // Inward elastic tension pull on neighboring cords as the pocket stretches backward.
          float pull = clamp(pocket * 0.24 + abs(fastRipple) * 0.18 + abs(stanchionHarmonic) * 0.15, 0.0, 0.15)
                     * mask * smoothstep(0.06, 0.45, r) * exp(-0.85 * r);
          vec2 toHit = vec2(-dy, -dz) / max(0.18, r2d);
          transformed.y += toHit.x * pull * groundPin;
          transformed.z += toHit.y * pull * sideEdge;

          // Coupled roof droop & side-panel billow flex during net recoil.
          transformed.y -= isRoof * clamp(abs(pushX) * 0.24, 0.0, 0.10);
          transformed.z += isSide * sign(position.z) * clamp(pushX * 0.18, -0.06, 0.08);
          strain = clamp(abs(pushX) * 2.8 + abs(stanchionHarmonic) * 3.5, 0.0, 1.0);
        }
        vNetSheen = clamp(position.y / 2.44, 0.0, 1.0) * 0.45 + strain * 0.55;
      }
      `,
    )
  shader.fragmentShader =
    'uniform bool matchNight; varying float vNetSheen;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      if (matchNight) {
        diffuseColor.rgb *= 0.88 + 0.24 * vNetSheen;
        diffuseColor.a = clamp(diffuseColor.a * (0.86 + 0.34 * vNetSheen), 0.0, 0.62);
      }
      `,
    )
}
export const net = new T.LineSegments(ng, netMat)
scene.add(net)
// One mesh holds the net poles of both goals.
mesh(
  mergeGeometries([107.16, -2.16].flatMap((x) => [3.74, -3.74].map((z) => new T.BoxGeometry(0.055, 2.88, 0.055).translate(x, 1.44, z)))),
  new T.MeshLambertMaterial({ color: 0x8b99ad }),
)

const response = new Float32Array(strands.length / 3)
for (let i = 0; i < response.length; i++) {
  const x = attr.getX(i),
    y = attr.getY(i),
    z = attr.getZ(i)
  response[i] =
    clamp((x - 105) / 1.8) *
    Math.exp(-1.55 * ((y - 0.91) ** 2 + (z + 3.05) ** 2)) *
    Math.min(1, 1.9 * y, 1.8 * (3.66 + z))
}

let twinkle: T.PointsMaterial | undefined
let built = false
let range = false

/** The mountains stand behind every ground, by day and as a dark ridge at night. */
export function raiseRange() {
  if (!range) buildRange(scene)
  range = true
}

/** Builds the stands on first use. Outdoor grounds never pay for them. */
export function openNight() {
  if (!built) {
    built = true
    buildNightStadium(nightStands)
    buildScreens(nightStands)
  }
  raiseRange()
  lightNight()
}

export type NetHit = MoodNetHit
export function stadium(t: number, hit?: NetHit, lateDrama?: number) {
  const filmMode = !matchNight.value
  if (!built && !daylight.value) {
    if (filmMode) {
      built = true
      twinkle = buildFilmBowl(nightStands)
    } else openNight()
  }
  const roar = stepAtmosphere(t, hit, filmMode, reduced.matches, camera.position, lateDrama)
  if (twinkle) twinkle.size = 0.51 + roar * 0.34
  const q = detail.value

  // Preserve exact CPU net deformation for Film Mode; Match Night runs multi-axis net physics on the GPU.
  if (filmMode) {
    const h = Math.max(0, t - 0.758),
      deflect = 0.98 * Math.sin(h * 15) * Math.exp(-h * 5.7)
    const moving = hit ? hit.age >= 0 && (hit.age < 2 || Math.abs(hit.depth) > 0.0001) : h > 0 && h < 2
    if (moving || netMoving) {
      netMoving = moving
      for (let i = 0; i < response.length; i++) {
        const x = strands[i * 3],
          y = strands[i * 3 + 1],
          z = strands[i * 3 + 2]
        if (hit && moving) {
          const r = Math.hypot(y - hit.y, z - hit.z)
          const pulse = Math.max(0, hit.age - 0.075 * r)
          const ripple = 0.145 * Math.sin(pulse * 32) * Math.exp(-3.6 * pulse - 0.92 * r)
          attr.setX(
            i,
            x +
              clamp((x - 105) / 1.8) *
                clamp(Math.min(y, 3.66 - Math.abs(z)) * 4) *
                (hit.depth * Math.exp(-1.6 * r * r) + ripple),
          )
        } else attr.setX(i, x + (hit || !moving ? 0 : response[i] * deflect))
      }
      attr.needsUpdate = true
    }
  } else if (netMoving) {
    netMoving = false
    for (let i = 0; i < response.length; i++) attr.setX(i, strands[i * 3])
    attr.needsUpdate = true
  }

  const showLawn = !hit && camera.position.y < 6 && (mobileGpu ? q >= 2 : q > 0)
  lawn.visible = showLawn
  if (showLawn) {
    camera.getWorldDirection(forward)
    lawn.position.set(
      Math.round((camera.position.x + forward.x * 7) / 24) * 24,
      0,
      Math.round((camera.position.z + forward.z * 7) / 24) * 24,
    )
    bg.setDrawRange(0, (q === 2 ? bladeCount : 9000) * 3)
  }
  const behindNet = camera.position.x > 105 || camera.position.x < 0
  net.material.opacity = behindNet ? 0.12 : 0.3
}

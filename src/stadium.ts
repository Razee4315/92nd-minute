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
  skyShift,
  weather,
} from './stage'
import {
  stadiumUniforms,
  stepAtmosphere,
  setLateDrama,
  setScoringClub,
  type MoodNetHit,
} from './stadiumAtmosphere'
import { buildRange } from './karakoram'
import { buildNightStadium, lightNight } from './nightStadium'
import { buildCornerFlags, buildScreens, updateJumbotron } from './stadiumDetails'
import { stepGoals } from './goalNet'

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
  // Roots in the colour of the pitch, or a low camera sees only black specks.
  colors.set([13, 37, 8, 14, 40, 9, 17, 43 + rnd() * 22, 12], 9 * i)
}
const bg = new T.BufferGeometry()
bg.setAttribute('position', new T.BufferAttribute(blades, 3))
bg.setAttribute('color', new T.BufferAttribute(colors, 3, true))
const lawnMat = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true })
lawnMat.customProgramCacheKey = () => 'stadium-lawn-v3'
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
        // The stripes and the pools of floodlight of the pitch picture.
        vec2 spot = abs(wPos.xz - vec2(52.5, 0.0));
        vec2 bank = (spot - vec2(34.0, 16.0)) / vec2(19.0, 14.0);
        float flood = 0.48 + 0.76 * exp(-dot(bank, bank)) + 0.47 * exp(-dot(spot, spot) * 0.00165);
        vColor.rgb *= flood * mix(0.88, 1.12, mod(floor((52.5 - spot.x) / 5.5263), 2.0));
      }
      `,
    )
}
export const lawn = mesh(bg, lawnMat, 0, 0, 0, nightStands)

buildCornerFlags(scene)

const forward = new T.Vector3()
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
  if (!built && !daylight.value) {
    openNight()
  }
  stepAtmosphere(t, hit, false, reduced.matches, camera.position, lateDrama)
  const shift = reduced.matches ? 0 : Math.sin(t * .012)
  skyShift.value.set(.18 + .16 * shift, .16 + .11 * shift)
  const q = detail.value

  // Under snow only the pitch shader shows what grass is left.
  const showLawn = weather.value !== 'snow' && !hit && camera.position.y < 6 && (mobileGpu ? q >= 2 : q > 0)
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
  stepGoals(t)
}

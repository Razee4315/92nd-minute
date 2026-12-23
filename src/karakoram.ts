import * as T from 'three'
import { flat, has, picture, readJson } from './looks'
import { air, airGlsl, lateTexture, still, worldFile } from './skarduKit'
import type { Weather } from './weather'

// The Karakoram and the sky share one dome that is always centred on the
// camera. It is drawn after everything solid, so hidden sky costs nothing.

export const backdrop = {
  /** Turns the panorama, in quarter turns. Zero puts the Indus gorge behind the far stand. */
  turn: { value: 0 },
  light: { value: new T.Color(1, 1, 1) },
  low: { value: new T.Color() },
  mid: { value: new T.Color() },
  high: { value: new T.Color() },
  cloud: { value: new T.Color(1, 1, 1) },
  /** The valley floor beyond the modelled ground. */
  floor: { value: new T.Color() },
  /** Height that the haze climbs up the mountains. */
  veil: { value: 0.2 },
  /** Forked lightning: the turn it strikes at, its brightness and its shape. Zero brightness draws nothing. */
  strike: { value: new T.Vector4() },
  /** Light inside the clouds, around the same turn. */
  sheet: { value: 0 },
  /** Takes the sunset out of the clouds under an overcast sky, 0 to 1. */
  grey: { value: 0 },
}

// ---------------------------------------------------------------- real skies

type SkyFacts = { range: number }
const photo = { dome: { value: flat(0, 0, 0) as T.Texture }, domeTop: { value: 1 }, domeOn: { value: 0 } }
const black = photo.dome.value
let range: { value: T.Texture } | undefined
let summer: T.Texture | undefined
export const skyFiles = (sky: Weather) => [`sky/${sky}.webp`, 'sky/sky.json']
let asked = 0

/** Hangs a photographed sky, or takes it down for null. Snow brings its own mountains. */
export async function hangSky(sky: Weather | null) {
  const mine = ++asked
  photo.domeOn.value = 0
  photo.dome.value = black
  if (range && summer) range.value = summer
  if (sky === 'snow' && range && has('world/range-snow.webp')) {
    const white = await picture('world/range-snow.webp', true, false)
    if (mine !== asked) return
    if (white) {
      summer ??= range.value
      range.value = white.texture
    }
  }
  if (!sky || !has(...skyFiles(sky))) return
  const [art, facts] = await Promise.all([picture(`sky/${sky}.webp`, false, true), readJson<Record<Weather, SkyFacts>>('sky/sky.json')])
  if (!art || mine !== asked) return
  photo.dome.value = art.texture
  // The photograph of a rain sky is brighter than the storm that a match under it needs.
  photo.domeTop.value = facts[sky].range * (sky === 'rain' ? 0.5 : sky === 'snow' ? 0.86 : 1)
  photo.domeOn.value = 1
}

const quarters = 4
const columns = 12
// The strip is square-pixelled: 2048 px per quarter turn, 512 px tall.
const height = (Math.PI / 2) * (502 / 2048)
const foot = -0.022

export function buildRange(parent: T.Object3D) {
  const position: number[] = [], uv: number[] = [], turn: number[] = [], index: number[] = []
  // Below the strip, the strip itself, then sky up to the zenith.
  const rings = [-1.2, foot, foot + height, 0.62, 1.1, 2.2, 8]
  for (let q = 0; q < quarters; q++) {
    for (let i = 0; i < columns; i++) {
      const start = position.length / 3
      for (let k = 0; k < 2; k++) {
        const u = (i + k) / columns
        // The left edge of the strip looks towards +z and it runs clockwise.
        const angle = ((q + u) / quarters) * Math.PI * 2
        for (const y of rings) {
          position.push(-Math.sin(angle), y, Math.cos(angle))
          const v = y <= foot ? 0.997 : y >= foot + height ? 10 / 512 : 0
          uv.push(0.001 + u * 0.998, (q + v) / quarters)
          turn.push((q + u) / quarters)
        }
      }
      const n = rings.length
      for (let j = 0; j < n - 1; j++) {
        const a = start + j, b = start + n + j
        index.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  const real = (['sunny', 'rain', 'snow'] as const).some((sky) => has(...skyFiles(sky)))
  range = lateTexture(worldFile('range'), [150, 150, 158, 0], (t) => { summer = t })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('turn', new T.Float32BufferAttribute(turn, 1))
  geometry.setIndex(index)
  const dome = still(
    new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        side: T.DoubleSide,
        depthWrite: false,
        defines: real ? { PHOTO: 1 } : {},
        uniforms: {
          ...backdrop,
          haze: air.haze,
          density: air.density,
          time: air.time,
          range,
          ...photo,
          clouds: lateTexture(worldFile('clouds'), [255, 255, 255, 0], (t) => { t.wrapS = T.RepeatWrapping }),
        },
        vertexShader: `
          attribute float turn;
          uniform float turnBy;
          varying vec2 vUv; varying float vTurn, vRise;
          void main() {
            vUv = uv; vTurn = turn; vRise = position.y;
            float s = sin(turnBy), c = cos(turnBy);
            vec3 p = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c);
            vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * p * 100., 1.);
            // Pinned to the far plane.
            gl_Position = clip.xyww;
          }`,
        fragmentShader: `
          uniform sampler2D range, clouds;
          uniform vec3 light, low, mid, high, cloud, valley;
          uniform float time, veil, grey, sheet, turnBy;
          uniform vec4 strike;
#ifdef PHOTO
          uniform sampler2D dome; uniform float domeTop, domeOn;
#endif
          ${airGlsl}
          varying vec2 vUv; varying float vTurn, vRise;
          // Nothing of the strip may smear up into the sky.
          const float crest = ${(foot + height).toFixed(5)};
          float jag(float y, float seed) {
            float at = y * 9. + seed * 37., n = floor(at);
            float a = fract(sin(n * 91.7 + seed * 11.) * 4375.5), b = fract(sin((n + 1.) * 91.7 + seed * 11.) * 4375.5);
            float fine = y * 41. + seed * 13., m = floor(fine);
            float c = fract(sin(m * 47.3 + seed) * 9631.7), d = fract(sin((m + 1.) * 47.3 + seed) * 9631.7);
            return (mix(a, b, at - n) - .5) * .10 + (mix(c, d, fine - m) - .5) * .022;
          }
          // Light inside the clouds and, for a near strike, a forked bolt down to the skyline.
          vec3 storm(float turned, float cloudy) {
            float x = turned * 6.28318;
            float far = x * x * 2.2 + (vRise - .34) * (vRise - .34) * 3.;
            vec3 light = vec3(.60, .68, 1.) * sheet * (.10 + 1.15 * exp(-far * 2.4)) * (.35 + 1.2 * cloudy);
            if (strike.y > 0. && vRise < .62) {
              float w = max(fwidth(x), .0009);
              float trunk = abs(x - jag(vRise, strike.z));
              float split = .16 + .2 * strike.w, away = split - vRise;
              float limb = away > 0. ? abs(x - jag(split, strike.z) - away * (.7 - 1.4 * step(.5, strike.w)) - jag(vRise, strike.z + 3.7) * .8 + jag(split, strike.z + 3.7) * .8) : 9.;
              float core = max(1. - smoothstep(w * .6, w * 2.2, trunk), .55 * (1. - smoothstep(w * .5, w * 1.6, limb)));
              float halo = exp(-min(trunk, limb * 1.6) * 34.);
              light += (vec3(1.5, 1.6, 1.9) * core + vec3(.34, .38, .62) * halo) * strike.y * smoothstep(.62, .45, vRise);
            }
            return light;
          }
          void main() {
            vec3 sky = mix(low, mid, smoothstep(0., .3, vRise));
            sky = mix(sky, high, smoothstep(.22, 1.5, vRise));
            // Two slow sheets of the same clouds, the far one smaller and paler.
            float lift = (vRise - .1) / .52;
            float cloudy = .5;
#ifdef PHOTO
            if (domeOn > .5) {
              // Fixed to the world, not to the mountains, so the sun stays over the same stand.
              vec2 up = vec2(vTurn + turnBy * .159155, 1. / (1. + max(vRise, 0.)));
              vec3 seen = textureGrad(dome, up, dFdx(vec2(vTurn, up.y)), dFdy(vec2(vTurn, up.y))).rgb;
              sky = seen * seen * domeTop;
              cloudy = seen.g;
            } else
#endif
            if (lift > 0. && lift < 1.) {
              vec4 c = texture2D(clouds, vec2(vTurn * 3. + time * .00055, 1. - lift));
              vec3 puff = mix(c.rgb, vec3(dot(c.rgb, vec3(.3, .55, .15))), grey);
              sky = mix(sky, puff * cloud, c.a * (.85 - .3 * grey) * smoothstep(0., .12, lift));
              cloudy = c.a * dot(puff, vec3(.33));
            }
            if (sheet + strike.y > 0.) sky += storm(fract(vTurn + turnBy * .159155 - strike.x + .5) - .5, cloudy);
            vec4 rock = texture2D(range, vUv);
            float rise = clamp(vRise / .36, 0., 1.);
            vec3 hill = mix(haze, rock.rgb * light, mix(1. - veil, 1., smoothstep(-.08, .55, rise)));
            hill = mix(haze, hill, smoothstep(-.025, .035, vRise));
            // Below the horizon the valley floor runs on for ever.
            if (vRise < -.004) hill = throughAir(valley, cameraPosition.y / -vRise);
            gl_FragColor = vec4(mix(sky, hill, rock.a * step(vRise, crest)), 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    ),
    parent,
  )
  const material = dome.material as T.ShaderMaterial
  material.uniforms.turnBy = backdrop.turn
  material.uniforms.valley = backdrop.floor
  dome.name = 'Karakoram'
  dome.frustumCulled = false
  dome.renderOrder = 60
}

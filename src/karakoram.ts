import * as T from 'three'
import { air, airGlsl, lateTexture, still, worldFile } from './skarduKit'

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
        uniforms: {
          ...backdrop,
          haze: air.haze,
          density: air.density,
          time: air.time,
          range: lateTexture(worldFile('range'), [150, 150, 158, 0]),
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
          uniform float time, veil;
          ${airGlsl}
          varying vec2 vUv; varying float vTurn, vRise;
          // Nothing of the strip may smear up into the sky.
          const float crest = ${(foot + height).toFixed(5)};
          void main() {
            vec3 sky = mix(low, mid, smoothstep(0., .3, vRise));
            sky = mix(sky, high, smoothstep(.22, 1.5, vRise));
            // Two slow sheets of the same clouds, the far one smaller and paler.
            float lift = (vRise - .1) / .52;
            if (lift > 0. && lift < 1.) {
              vec4 c = texture2D(clouds, vec2(vTurn * 3. + time * .00055, 1. - lift));
              sky = mix(sky, c.rgb * cloud, c.a * .85 * smoothstep(0., .12, lift));
            }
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

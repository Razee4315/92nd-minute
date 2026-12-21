import * as T from 'three'
import { air, makeRandom } from './skarduKit'
import { mobileGpu } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

/** Thin veils of dust drifting low across the dirt, wrapped around the camera. */
export function buildDust(parent: T.Object3D) {
  const count = mobileGpu ? 14 : 34
  const random = makeRandom(515)
  const seed = new Float32Array(count * 4)
  for (let i = 0; i < seed.length; i++) seed[i] = random()
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.setAttribute('seed', new T.InstancedBufferAttribute(seed, 4))
  g.instanceCount = count
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...air, windDir: stadiumUniforms.windDir, motion: stadiumUniforms.motion },
    vertexShader: `
      attribute vec4 seed;
      uniform float time, motion; uniform vec2 windDir;
      varying vec2 vUv; varying float vFade;
      void main() {
        vec2 span = vec2(150., 96.);
        vec2 at = fract(seed.xy + windDir * time * motion * (.0045 + .005 * seed.z)) - .5;
        vec3 centre = vec3(52.5 + at.x * span.x, .55 + seed.w * 1.1, at.y * span.y);
        float size = 3.5 + seed.z * 6.;
        vec4 view = viewMatrix * vec4(centre, 1.);
        float away = -view.z;
        vFade = smoothstep(.5, .36, abs(at.x)) * smoothstep(.5, .36, abs(at.y))
          * smoothstep(5., 16., away) * (.55 + .45 * sin(time * .3 + seed.x * 40.));
        vUv = position.xy;
        view.xy += position.xy * vec2(size, size * .3);
        // Nothing to draw: collapse the quad instead of blending empty pixels.
        gl_Position = vFade < .02 ? vec4(0., 0., 2., 1.) : projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform vec3 sun, sky;
      varying vec2 vUv; varying float vFade;
      void main() {
        float d = max(0., 1. - dot(vUv, vUv));
        gl_FragColor = vec4(vec3(.56, .46, .34) * (sky * .6 + sun * .5), d * d * vFade * .085);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name = 'Dust'
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.renderOrder = 4
  parent.add(mesh)
}

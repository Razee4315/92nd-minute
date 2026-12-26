import * as T from 'three'
import { air, makeRandom } from './skarduKit'
import { soilUniforms } from './skarduPitch'
import { detail, mesh, mobileGpu, pitchMarkings, scene, weather } from './stage'
import { football } from './equipment'
import { stadiumUniforms } from './stadiumAtmosphere'

// Close shots at Shaheen Ground. Small stones, straw and two blades of
// grass at a shared root, with the same meter scale as the pitch. Positions
// wrap outside the camera patch so the stones stay put during a dolly.
export function groundDetail() {
  let patch: ReturnType<typeof build> | undefined
  return (center?: T.Vector3, fade = 0) => {
    if (!center || !detail.value || weather.value === 'snow' || fade < .01) {
      if (patch) patch.strip.visible = false
      return
    }
    patch ??= build()
    patch.strip.visible = true
    patch.mid.value.copy(center)
    patch.fade.value = fade
    patch.wet.value = weather.value === 'rain' ? 1 : 0
    patch.geom.instanceCount = detail.value > 1 ? patch.count : Math.floor(patch.count * .48)
  }
}

function build() {
  const random = makeRandom(1978)
  const count = mobileGpu ? 4200 : 12700
  const roots = new Uint16Array(count * 4)
  for (let i = 0; i < roots.length; i++) roots[i] = random() * 65536
  const geom = new T.InstancedBufferGeometry()
  // Four sides of a grain, or two crossed, slightly bent leaves.
  geom.setAttribute('position', new T.Float32BufferAttribute([
    -.75, 0, -.81, .85, 0, -.60, .78, 0, .73, -.47, 0, .84, -.19, 1, .15,
  ], 3))
  geom.setIndex([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4])
  geom.setAttribute('seed', new T.InstancedBufferAttribute(roots, 4, true))
  const u = stadiumUniforms
  const mid = { value: new T.Vector3() }, fade = { value: 1 }, wet = { value: 0 }
  const strip = mesh(geom, new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      mid, fade, wet, ball: { value: football.position }, marks: { value: pitchMarkings },
      soilWorn: soilUniforms().soilWorn,
      time: u.time, wind: u.windStrength, sun: air.sun, sky: air.sky,
    },
    vertexShader: `
      attribute vec4 seed;
      uniform vec3 mid, ball, sun, sky;
      uniform float time, wind, wet, fade;
      uniform sampler2D soilWorn, marks;
      varying vec3 shade;
      void main() {
        float width = seed.w < .31 ? 3.15 : 8.2;
        vec2 local = fract(seed.xy - mid.xz / width + .5) - .5;
        vec2 root = mid.xz + local * width;
        float size = fade * (1. - smoothstep(.32,.49,length(local)));
        size *= step(-7.32,root.x) * step(root.x,112.32) * step(abs(root.y),37.3);
        vec2 uv = vec2(root.x + 7.5, 37.5 - root.y) / vec2(120.,75.);
        vec3 ground = textureLod(soilWorn,uv,0.).rgb;
        float chalk = textureLod(marks,vec2(uv.x * 2.,1. - uv.y * 2.),1.).r;
        float grain = fract(seed.w * 81.1);
        vec2 axis = vec2(cos(seed.z * 6.2832),sin(seed.z * 6.2832));
        vec2 normal = vec2(-axis.y,axis.x);
        vec2 fromBall = root - ball.xz;
        float clear = smoothstep(.075,.20,length(vec3(fromBall,ball.y-.11)));
        float tip = position.y;
        vec3 earth = mix(vec3(.10,.061,.033),vec3(.28,.209,.128),fract(seed.x*51.4));
        vec3 tint;
        float high;
        vec2 offset;
        if (fract(seed.x * 81.3) < .48) {
          // Two and a half to twelve millimetres, with an occasional larger chip.
          float radius = .0022 + .0084 * grain * grain * grain;
          high = tip * radius * (.25 + .48 * seed.y);
          offset = (axis * position.x * (1.13 + .71 * seed.w) + normal * position.z) * radius;
          tint = earth * mix(.55,1.45,tip) * (1. + .38 * dot(offset/radius, vec2(-.31,.79)));
        } else {
          // The centre circle and the goalmouths are too bare for dense stems.
          float growth = smoothstep(.06,.62,ground.r + .12 * seed.w);
          size *= step(fract(seed.z * 12.7), .073 + .85 * growth) * clear;
          float sway = sin(time * 2.7 + dot(root,vec2(.64,.3))) * .007 * wind;
          offset = normal * position.z * .003 + axis * position.x * .0036;
          // Opposite corners diverge into two blades. The centre sits at the root.
          float leaf = step(.0,position.x);
          high = (.012 + .022 * grain) * leaf * (.44 + .66 * growth);
          offset += leaf * (axis * (.033 * position.z) + vec2(sway, .009));
          tint = mix(vec3(.24,.16,.081),vec3(.107,.133,.034),growth);
          tint *= .64 + leaf * (.76 + .9 * grain);
        }
        tint = mix(tint,vec3(.55,.515,.415),.72 * smoothstep(.16,.61,chalk));
        shade = tint * (sky + .72 * sun) * (.42 + .58 * clear) * (1. - .48 * wet);
        vec3 world = vec3(root.x + offset.x * size,high * size - .00035,root.y + offset.y * size);
        gl_Position = size < .03 ? vec4(0.,0.,2.,1.) : projectionMatrix * viewMatrix * vec4(world,1.);
      }`,
    fragmentShader: `
      varying vec3 shade;
      void main() {
        gl_FragColor = vec4(shade,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), 0, 0, 0, scene)
  strip.name = 'Grains and stems'
  strip.frustumCulled = false
  return { mid, fade, wet, count, geom, strip }
}

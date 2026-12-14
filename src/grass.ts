import * as T from 'three'
import { scene, mesh, camera, detail, pitchMarkings } from './stage'
import { football } from './equipment'
import type { Shot } from './freekick'

let seed = 902
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

// A single instanced triangle per blade, eight bytes of placement data.
// Wrap two patches in world space to keep the roots still as the camera moves.
export function cutGrass() {
  const count = 68000
  const roots = new Uint16Array(count * 4)
  for (let i = 0; i < roots.length; i++) roots[i] = rand() * 65536
  const geo = new T.InstancedBufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  geo.setAttribute('seed', new T.InstancedBufferAttribute(roots, 4, true))
  const center = new T.Vector3()
  const strip = mesh(
    geo,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: {
        center: { value: center },
        ball: { value: football.position },
        markings: { value: pitchMarkings },
      },
      vertexShader: `
        uniform vec3 center, ball;
        uniform sampler2D markings;
        attribute vec4 seed;
        varying vec3 tint;
        void main() {
          float size = seed.w < .55 ? 2.1 : 6.8;
          vec2 local = fract(seed.xy - center.xz / size + .5) - .5;
          float fade = 1. - smoothstep(.33, .5, length(local));
          vec2 root = center.xz + local * size;
          vec2 slope = fract(seed.zw * vec2(73., 161.)) * 2. - 1.;
          float height = (.012 + .021 * seed.z) * fade;
          float width = (.0011 + .0019 * fract(seed.w * 15.)) * position.x;
          vec2 xz = root + vec2(-slope.y, slope.x) * width + slope * position.y * .011;
          vec3 world = vec3(xz.x, height * position.y, xz.y);
          float chalk = textureLod(markings, vec2((root.x + 7.5)/60., root.y/37.5), 0.).r;
          float shade = smoothstep(.075, .22, length(vec3(root - ball.xz, ball.y - .11)));
          float sun = fract(seed.x * 7. + seed.y * 79.);
          vec3 tip = mix(vec3(.036,.116,.021), vec3(.155,.31,.046), sun);
          tip += vec3(.37,.51,.68) * smoothstep(.966,1.,sun);
          tint = mix(vec3(.006,.023,.003), tip, position.y);
          tint = mix(tint, vec3(.28 + .49 * position.y), smoothstep(.16,.69,chalk));
          tint *= .21 + .79 * shade;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
        }`,
      fragmentShader: `
        varying vec3 tint;
        void main() {
          gl_FragColor = vec4(tint, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  strip.visible = false
  strip.frustumCulled = false
  const forward = new T.Vector3()
  return (spot?: T.Vector3) => {
    strip.visible = !!spot && camera.position.y < 3.4
    if (!spot || !strip.visible) return
    camera.getWorldDirection(forward)
    if (camera.position.distanceToSquared(spot) < 12) center.copy(spot)
    else center.copy(camera.position).addScaledVector(forward, Math.max(3, camera.position.y * 3.5))
    geo.instanceCount = [7500, 40000, count][detail.value]
  }
}
const flecks = new T.InstancedMesh(new T.TetrahedronGeometry(1), new T.MeshBasicMaterial(), 38)
flecks.frustumCulled = false
scene.add(flecks)
const marker = new T.Object3D()
const specs = Array.from({ length: flecks.count }, (_, i) => {
  flecks.setColorAt(i, new T.Color(i % 4 === 0 ? 0x795834 : 0x80a334).multiplyScalar(0.36 + rand()))
  return {
    x: 0.4 + rand() * 3.6,
    z: rand() * 2.4 - 1.2,
    y: 0.55 + rand() * 2.07,
    r: 0.006 + rand() * 0.013,
  }
})
export function turfSpray(t: number, shot: Shot | null) {
  flecks.visible = !!shot && t > 0 && t < 0.54
  if (!shot || !flecks.visible) return
  const start = shot.frames[0].p
  specs.forEach(({ x, y, z, r }, i) => {
    const altitude = 0.008 + t * (y - 4.905 * t)
    marker.position.set(start.x - 0.18 + x * t, altitude, start.z + t * z)
    marker.scale.set(r * 0.57, r * 0.33, r * 1.44)
    marker.rotation.set(i + 12 * t, i * 4 - t * 5, t * 22 - i)
    marker.updateMatrix()
    flecks.setMatrixAt(i, marker.matrix)
  })
  flecks.instanceMatrix.needsUpdate = true
}

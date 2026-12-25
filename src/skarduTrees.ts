import * as T from 'three'
import { has, picture } from './looks'
import { air, airGlsl, lateTexture, outlineGlsl, softCutout, worldFile } from './skarduKit'
import { softEdges } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

// Trees, distant streets and the horse statue are photographic cut-outs in one
// instanced draw. Trees turn to the camera and sway; the rest stand still.

// Pixel boxes printed by tools/art/build-world.py.
const pageW = 2048, pageH = 1728
const cuts = {
  poplar: [42, 4, 215, 1020],
  gold: [310, 4, 240, 1020],
  clump: [564, 38, 392, 986],
  broadleaf: [964, 13, 536, 527],
  apricot: [1508, 4, 536, 536],
  horse: [969, 552, 526, 360],
  town: [0, 1042, 2048, 682],
} as const
export type Cut = keyof typeof cuts

let page: { value: T.Texture } | undefined
let green: T.Texture | undefined
let season = 0
/** Trees and the far street in winter dress, when that picture was shipped. */
export async function dressTrees(snowy: boolean) {
  const mine = ++season
  if (page && green) page.value = green
  if (!snowy || !page || !has('world/cutouts-snow.webp')) return
  const white = await picture('world/cutouts-snow.webp', true, false)
  if (!white || mine !== season) return
  green ??= page.value
  page.value = white.texture
}

let material: T.ShaderMaterial | undefined
function cutMaterial() {
  return (material ??= new T.ShaderMaterial({
    ...softCutout(),
    side: T.DoubleSide,
    uniforms: {
      ...air,
      softEdges,
      motion: stadiumUniforms.motion,
      page: (page = lateTexture(worldFile('cutouts'), [86, 92, 58, 0], (t) => { green = t })),
    },
    vertexShader: `
      attribute vec4 spot;   // foot of the cut-out and its height
      attribute vec4 box;    // atlas rectangle
      attribute vec4 dye;    // tint, sway
      attribute vec4 stance; // half width, fixed axis x and z, phase
      uniform float time, motion;
      uniform vec3 sun, sky;
      varying vec2 vUv; varying vec3 vLight; varying float vAway, vRise;
      void main() {
        vec3 right;
        if (stance.y == 0. && stance.z == 0.) {
          vec2 d = normalize(cameraPosition.xz - spot.xz);
          right = vec3(d.y, 0., -d.x);
        } else right = vec3(stance.y, 0., stance.z);
        float h = position.y;
        float bend = motion * dye.a * h * h * spot.w * .017
          * (sin(time * .9 + stance.w) + .45 * sin(time * 2.3 + stance.w * 2.7) + .8);
        vec3 p = spot.xyz + right * (position.x * stance.x + bend) + vec3(0., h * spot.w, 0.);
        vUv = vec2(mix(box.x, box.z, position.x * .5 + .5), mix(box.w, box.y, h));
        vRise = h;
        vLight = dye.rgb * dye.rgb * 1.3 * (sky * .8 + sun * .74);
        vec4 view = viewMatrix * vec4(p, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform sampler2D page;
      varying vec2 vUv; varying vec3 vLight; varying float vAway, vRise;
      ${airGlsl}
      ${outlineGlsl}
      void main() {
        vec4 c = texture2D(page, vUv);
        float a = outline(c.a * (1. + min(vAway, 160.) * .005));
        gl_FragColor = vec4(throughAir(c.rgb * vLight * mix(.55, 1., smoothstep(0., .22, vRise)), vAway), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

export class Cutouts {
  /** Where trees stand, for shade on the ground. Leans away from the sun. */
  readonly shades: [x: number, z: number, radius: number][] = []
  private spot: number[] = []
  private box: number[] = []
  private dye: number[] = []
  private stance: number[] = []

  /** `along` fixes the direction of the cut-out's width; without it, it turns to the camera. */
  add(cut: Cut, x: number, y: number, z: number, height: number, tint = 0xe2e2e2, along?: readonly [number, number], flip = false, sway = 1) {
    const [px, py, w, h] = cuts[cut]
    if (!along && y < 3) this.shades.push([x + height * 0.12, z - height * 0.1, Math.max(3.4, (height * w) / h * 0.42)])
    this.spot.push(x, y, z, height)
    const l = (px + 1) / pageW, r = (px + w - 1) / pageW
    this.box.push(flip ? r : l, (py + 1) / pageH, flip ? l : r, (py + h - 1) / pageH)
    this.dye.push((tint >> 16) & 255, (tint >> 8) & 255, tint & 255, along ? 0 : 255 * sway)
    this.stance.push((height * w) / h / 2, along?.[0] ?? 0, along?.[1] ?? 0, (x * 1.7 + z * 0.9) % 6.28)
  }

  build(parent: T.Object3D, name: string) {
    // Nearest to the pitch first, so far trees are rejected by depth.
    const n = this.spot.length / 4
    const order = Array.from({ length: n }, (_, i) => i)
    const reach = (i: number) => Math.hypot(this.spot[i * 4] - 52.5, this.spot[i * 4 + 2])
    order.sort((a, b) => reach(a) - reach(b))
    const sorted = (list: number[]) => order.flatMap((i) => list.slice(i * 4, i * 4 + 4))
    const g = new T.InstancedBufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.instanceCount = n
    g.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(sorted(this.spot)), 4))
    g.setAttribute('box', new T.InstancedBufferAttribute(new Float32Array(sorted(this.box)), 4))
    g.setAttribute('dye', new T.InstancedBufferAttribute(new Uint8Array(sorted(this.dye)), 4, true))
    g.setAttribute('stance', new T.InstancedBufferAttribute(new Float32Array(sorted(this.stance)), 4))
    const mesh = new T.Mesh(g, cutMaterial())
    mesh.name = name
    mesh.matrixAutoUpdate = false
    // The groves ring the pitch, so some are always in view.
    mesh.frustumCulled = false
    parent.add(mesh)
  }
}

import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { camera, daylight, detail, lights, mesh, mobileGpu, scene, skylight, soil, weather } from './stage'
import { stadiumMood, stadiumUniforms } from './stadiumAtmosphere'
import {
  cells, codedNet, conditionOf, decodeNet, halfCount, halfIndex, halfSide, knotAt, knotCells, knotCount, netDepth, netHalf, netHeight,
  NetMotion, ringing, slackness, type NetData,
} from './netShape'

// Both goals: one mesh for all the woodwork and one for each net. A net is a sheet with the cords
// drawn by its shader. Cords keep the same share of the picture at any distance, so they neither
// flicker far away nor vanish. The vertex shader adds up the shapes from src/netShape.ts.

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
const most = mobileGpu ? 16 : 40

// ---- nets
let data: NetData = codedNet()
const motion = new NetMotion(data)

function sheet() {
  const [nx, ny, nz] = cells
  const knots: number[] = [], uv: number[] = [], face: number[] = [], index: number[] = []
  const panel = (m: number, n: number, at: (i: number, j: number) => number, out: [number, number, number], u0: number, v0: number) => {
    const first = knots.length
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= m; i++) {
        knots.push(at(i, j))
        uv.push(u0 + i, v0 + j)
        face.push(...out)
        if (i < m && j < n) {
          const a = first + j * (m + 1) + i
          index.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1)
        }
      }
  }
  // The pattern runs on over the edges: up the back, forward over the roof, and round the sides.
  panel(nz, ny, (i, j) => knotAt(nx, j, i), [1, 0, 0], 0, 0)
  panel(nz, nx, (i, j) => knotAt(nx - j, ny, i), [0, 1, 0], 0, ny)
  panel(nx, ny, (i, j) => knotAt(nx - i, j, nz), [0, 0, 1], nz, 0)
  panel(nx, ny, (i, j) => knotAt(i, j, 0), [0, 0, -1], -nx, 0)
  const count = knots.length
  const g = new T.BufferGeometry()
  const knot = new Float32Array(count * 3)
  for (let v = 0; v < count; v++) {
    const k = knots[v]
    knot.set([halfIndex[k], halfSide[k], slackness[k]], v * 3)
    // A knot on an edge belongs to both panels, as in the simulation.
    const a = knotCells[k * 3], b = knotCells[k * 3 + 1], c = knotCells[k * 3 + 2]
    const sides = Number(a === nx) + Number(b === ny) + Number(c === 0 || c === nz)
    if (sides > 1) face.splice(v * 3, 3, Number(a === nx) / sides, Number(b === ny) / sides, (c === 0 ? -1 : c === nz ? 1 : 0) / sides)
  }
  g.setAttribute('position', new T.Float32BufferAttribute(count * 3, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('knot', new T.Float32BufferAttribute(knot, 3))
  g.setAttribute('face', new T.Float32BufferAttribute(face, 3))
  g.setIndex(index)
  g.boundingSphere = new T.Sphere(new T.Vector3(1.1, 1.3, 0), 4.9)
  return { g, knots }
}
const { g: sheetGeometry, knots: sheetKnots } = sheet()

/** One row a shape, one column a knot of the right half. */
function shapeTexture(net: NetData) {
  const pixels = new Uint8Array(halfCount * most * 4)
  const scale = new Float32Array(most)
  for (let k = 0; k < Math.min(most, net.shapes); k++) {
    const from = k * halfCount * 3
    let top = 1e-6
    for (let i = 0; i < halfCount * 3; i++) top = Math.max(top, Math.abs(net.half[from + i]))
    scale[k] = top
    for (let i = 0; i < halfCount; i++)
      for (let q = 0; q < 3; q++) pixels[(k * halfCount + i) * 4 + q] = Math.round((net.half[from + i * 3 + q] / top) * 127) + 128
  }
  const texture = new T.DataTexture(pixels, halfCount, most, T.RGBAFormat, T.UnsignedByteType)
  texture.needsUpdate = true
  return { texture, scale }
}
let shapes = shapeTexture(data)

const shared = {
  shapes: { value: shapes.texture },
  fall: { value: new T.Vector2(...data.fall) },
  light: { value: new T.Color(1, 1, 1) },
  tint: { value: new T.Color(1, 1, 1) },
  /** Six-sided mesh or square, wet, snow, cord width as a share of a square. */
  look: { value: new T.Vector4(0, 0, 0, 0.045) },
  /** Shadow drawn beside every cord, and what is left of the net when seen from behind. */
  against: { value: new T.Vector2(0, 0.4) },
  fogColor: { value: new T.Color() },
  fogDensity: { value: 0 },
}
const vertex = `
#define SHAPES ${most}
uniform highp sampler2D shapes;
uniform float amount[SHAPES], parity[SHAPES];
uniform int count;
uniform vec2 fall;
uniform vec3 ball, sway;
uniform vec4 deep;
attribute vec3 knot, face;
varying vec2 vCell;
varying vec3 vFace, vPlace;
varying float vFar, vHeight, vPull;
void main() {
  vec3 p = position;
  int column = int(knot.x + .5);
  for (int k = 0; k < SHAPES; k++) {
    if (k >= count) break;
    vec3 m = (texelFetch(shapes, ivec2(column, k), 0).xyz * 255. - 128.) / 127.;
    if (knot.y < 0.) m *= parity[k] * vec3(1., 1., -1.);
    p += m * amount[k];
  }
  // The pocket: full depth where the ball leans on the net, falling away around it.
  if (deep.x + deep.y + deep.z + deep.w > 0.) {
    vec3 gap = position - ball;
    vec3 across = max(vec3(length(gap.yz), length(gap.xz), length(gap.xy)) - .1, 0.) / fall.x;
    vec3 near = exp(-pow(across, vec3(fall.y)));
    p.x += knot.z * face.x * near.x * deep.x;
    p.y += knot.z * face.y * near.y * deep.y;
    p.z += knot.z * face.z * near.z * (face.z > 0. ? deep.z : deep.w);
    // Cords are stiff, so the net is also drawn in towards the ball from all around it.
    vec3 lean = face.x > .4 ? vec3(0., 1., 1.) : abs(face.y) > .4 ? vec3(1., 0., 1.) : vec3(1., 1., 0.);
    vec3 to = -gap * lean;
    float away = length(to), deepest = max(face.x * deep.x, max(face.y * deep.y, max(face.z * deep.z, -face.z * deep.w)));
    p += to / max(away, .05) * knot.z * deepest * .3 * smoothstep(.05, .32, away) * exp(-max(away - .3, 0.) / .42);
    vPull = max(near.x * deep.x * face.x, max(near.y * deep.y * face.y, near.z * max(deep.z, deep.w) * abs(face.z)));
  } else vPull = 0.;
  p += sway * max(0., 1. - position.x / ${netDepth.toFixed(1)}) * smoothstep(0., 2., position.y);
  vCell = uv;
  vFace = face;
  vHeight = position.y;
  vPlace = p;
  vec4 view = modelViewMatrix * vec4(p, 1.);
  vFar = -view.z;
  gl_Position = projectionMatrix * view;
}`
const fragment = `
uniform vec3 light, tint, fogColor;
uniform vec4 look;
uniform vec2 against;
uniform float behind, fogDensity;
varying vec2 vCell;
varying vec3 vFace, vPlace;
varying float vFar, vHeight, vPull;
#include <common>
// Share of the picture covered by square netting with cords this wide, and the place across a cord.
float squares(vec2 cell, vec2 step2, vec2 wide, float fat, out vec2 side) {
  vec2 drawn = clamp(wide, step2, vec2(.5)), soft = step2 * 1.3;
  side = abs(fract(cell + .5) - .5) * 2.;
  vec2 line = 1. - smoothstep(drawn - soft, drawn + soft, side - fat);
  line *= clamp(wide / drawn, 0., 1.);
  line = mix(line, wide, clamp(step2 * 2. - 1., 0., 1.));
  side /= drawn;
  return 1. - (1. - line.x) * (1. - line.y);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 dx = dFdx(vCell), dy = dFdy(vCell);
  vec2 step2 = max(vec2(length(vec2(dx.x, dy.x)), length(vec2(dx.y, dy.y))), vec2(1e-5));
  float close = 1. - smoothstep(.012, .05, max(step2.x, step2.y));
  // Snow lies on cords that run sideways, most of all on the roof.
  float roof = smoothstep(.45, .9, vFace.y);
  vec2 lying = look.z * vec2(roof, max(roof, .18));
  // Far away a cord is thinner than a pixel. It is then drawn a pixel wide and fainter, and once
  // whole squares are that small the sheet takes their average.
  vec2 wide = look.w * (1. + lying * .9) * (1. + .75 * smoothstep(.05, .45, step2));
  float cover;
  vec2 side;
  float knotty = 0.;
  if (look.x < .5) {
    // Cords are a little thicker where they are knotted.
    knotty = close * (1. - smoothstep(look.w * 1.1, look.w * 2.6, length(abs(fract(vCell + .5) - .5) * 2.)));
    cover = squares(vCell, step2, wide, knotty * look.w * .55, side);
  } else {
    const vec2 s = vec2(1., 1.7320508);
    vec2 a = mod(vCell, s) - s * .5, b = mod(vCell - s * .5, s) - s * .5;
    vec2 q = abs(dot(a, a) < dot(b, b) ? a : b);
    float edge = 1. - 2. * max(dot(q, s * .5), q.x);
    float grain = max(step2.x, step2.y), w = max(wide.x, wide.y) * 1.05;
    float drawn = clamp(w, grain, .5);
    cover = (1. - smoothstep(drawn - grain * 1.3, drawn + grain * 1.3, edge)) * clamp(w / drawn, 0., 1.);
    cover = mix(cover, 2. * w, clamp(grain * 2. - 1., 0., 1.));
    side = vec2(edge / drawn);
  }
  // The border rope along the ground, the rear corners and the top edges.
  vec2 hem = min(abs(vCell), abs(vCell - vec2(${cells[2]}., ${cells[1]}.)));
  float rope = min(hem.x / max(step2.x, .055), hem.y / max(step2.y, .055));
  float thick = (1. - smoothstep(.6, 1.4, rope)) * clamp(.13 / max(step2.x, step2.y), .25, 1.);
  cover = max(cover, thick);
  side = mix(side, vec2(rope), step(rope, 1.2));
  // Round, twisted cords from close by.
  float across = min(side.x, side.y);
  float round_ = sqrt(max(0., 1. - min(1., across * across)));
  float twist = .5 + .5 * sin((vCell.x + vCell.y) * 62. + across * 2.6);
  float shade = mix(.92, (.52 + .48 * round_) * (.84 + .16 * twist) * (1. + .12 * knotty), close);
  // Deeper parts of the net are a little darker, which keeps the box readable.
  shade *= dot(abs(vFace), vec3(.86, 1., .93)) * (.86 + .14 * smoothstep(0., 1.6, vHeight));
  // Relief: light from above and one side picks out every bulge and dent.
  vec3 n = normalize(cross(dFdx(vPlace), dFdy(vPlace)) + 1e-12), flat_ = normalize(vFace);
  n *= dot(n, flat_) < 0. ? -1. : 1.;
  shade *= clamp(1. + 1.35 * dot(n - flat_, vec3(.35, .85, .42)), .42, 1.6) * (1. + .35 * vPull);
  vec3 color = tint * shade;
  // Wet cords are darker and catch the light in drops.
  if (look.y > 0.) {
    color *= 1. - .2 * look.y;
    vec2 drop = floor(vCell * 3. + .5);
    color += look.y * close * step(.72, hash(drop)) * smoothstep(.5, 0., length(fract(vCell * 3. + .5) - .5)) * .9;
  }
  if (look.z > 0.) {
    float patchy = mix(.75, hash(floor(vCell * 2.)), close * .7);
    float laid = clamp(max(lying.x, lying.y) * (.35 + patchy) + look.z * smoothstep(.3, .02, vHeight), 0., 1.);
    color = mix(color, vec3(1.05, 1.08, 1.14), laid);
    cover = max(cover, look.z * .5 * smoothstep(.16, .0, vHeight));
  }
  color *= light;
  // Against pale ground a white cord shows by the shadow beside it.
  if (against.x > 0. && look.x < .5) {
    // Further off the two would only average to the colour of the ground, so there it stays white.
    vec2 unused;
    float nearby = 1. - smoothstep(.06, .22, max(step2.x, step2.y));
    float under = squares(vCell + vec2(.05, -.045), step2, wide * 1.1, 0., unused) * against.x * nearby;
    float both = cover + under * (1. - cover);
    color = mix(vec3(.05, .045, .05), color, cover / max(both, 1e-4));
    cover = both;
  }
  // Seen from behind, the net steps back from the play in front of it.
  cover *= mix(1., against.y * smoothstep(.3, 6., vFar), behind);
  if (cover < .004) discard;
  float fog = 1. - exp(-fogDensity * fogDensity * vFar * vFar);
  gl_FragColor = vec4(mix(color, fogColor, fog), min(cover, 1.));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

function hangNet(end: 1 | -1) {
  const own = {
    amount: { value: new Float32Array(most) },
    parity: { value: new Float32Array(most) },
    count: { value: 0 },
    ball: { value: new T.Vector3() },
    deep: { value: new T.Vector4() },
    sway: { value: new T.Vector3() },
    behind: { value: 0 },
  }
  const material = new T.ShaderMaterial({
    uniforms: { ...shared, ...own },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  })
  const net = new T.Mesh(sheetGeometry, material)
  net.name = end > 0 ? 'net right' : 'net left'
  net.position.x = end > 0 ? 105 : 0
  net.scale.x = end
  net.updateMatrix()
  net.matrixAutoUpdate = false
  scene.add(net)
  return { end, net, own }
}
const nets = [hangNet(1), hangNet(-1)]

let dressed = ''
function dress() {
  const wet = weather.value === 'rain', snowy = weather.value === 'snow'
  const rest = data.rest[conditionOf(weather.value)]
  const at = sheetGeometry.getAttribute('position')
  for (let v = 0; v < sheetKnots.length; v++) at.setXYZ(v, rest[sheetKnots[v] * 3], rest[sheetKnots[v] * 3 + 1], rest[sheetKnots[v] * 3 + 2])
  at.needsUpdate = true
  // Six-sided netting at the big stadium, plain squares on the village grounds.
  const village = daylight.value || soil.value
  shared.look.value.set(village ? 0 : 1, wet ? 1 : 0, snowy ? 1 : 0, snowy || village ? 0.078 : 0.045)
  shared.against.value.set(village && !snowy && detail.value > 0 ? 0.6 : 0, snowy ? 0.6 : village ? 0.85 : 0.4)
  // White cords vanish in front of snow, so a dark blue winter net goes up instead.
  if (snowy) shared.tint.value.copy(winter)
  else if (village) shared.tint.value.setRGB(1.5, 1.5, 1.5)
  else shared.tint.value.setRGB(1.08, 1.08, 1.05)
  for (const n of nets)
    for (let k = 0; k < most; k++) n.own.parity.value[k] = data.parity[k] ?? 1
}
const winter = new T.Color(0x123a78)

// ---- woodwork
const ring = {
  sway: { value: [new T.Vector3(), new T.Vector3()] },
  flash: { value: new T.Vector4(0, -9, 0, 0) },
  weather: { value: new T.Vector2() },
}
function buildFrame() {
  const parts: T.BufferGeometry[] = []
  const paint = new T.Color()
  const add = (g: T.BufferGeometry, color: number) => {
    paint.setHex(color)
    const n = g.getAttribute('position').count
    const colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) paint.toArray(colors, i * 3)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    g.deleteAttribute('uv')
    parts.push(g)
  }
  const rod = (a: T.Vector3, b: T.Vector3, r: number, sides: number, color: number) => {
    const along = b.clone().sub(a)
    const g = new T.CylinderGeometry(r, r, along.length(), sides, 1, true)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), along.clone().normalize()))
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
    add(g, color)
  }
  const white = 0xf6f8ff, steel = 0x9aa6b6, dark = 0x2c3138, sides = mobileGpu ? 18 : 28
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
  for (const end of [1, -1]) {
    const at = (depth: number) => (end > 0 ? 105 + depth : -depth)
    rod(v(at(0), 2.5, -netHalf), v(at(0), 2.5, netHalf), 0.06, sides, white)
    for (const s of [-1, 1]) {
      const z = s * netHalf
      rod(v(at(0), 0, z), v(at(0), 2.5, z), 0.06, sides, white)
      // The corner casting: a rounded elbow with a sleeve on each pipe.
      add(new T.SphereGeometry(0.0605, sides, 12).translate(at(0), 2.5, z), white)
      add(new T.CylinderGeometry(0.0645, 0.0645, 0.075, sides).translate(at(0), 2.395, z), 0xe4e8ef)
      add(new T.CylinderGeometry(0.0645, 0.0645, 0.075, sides).rotateX(Math.PI / 2).translate(at(0), 2.5, z - s * 0.105), 0xe4e8ef)
      // The socket in the ground, with a steel lip.
      add(new T.CylinderGeometry(0.095, 0.115, 0.014, sides).translate(at(0), 0.007, z), dark)
      add(new T.CylinderGeometry(0.074, 0.078, 0.034, sides).translate(at(0), 0.017, z), steel)
      // A stanchion behind holds the rear corner of the net on two lines.
      const back = s * 3.74
      rod(v(at(2.16), 0, back), v(at(2.16), 2.84, back), 0.032, 12, steel)
      add(new T.SphereGeometry(0.036, 12, 8).translate(at(2.16), 2.84, back), steel)
      add(new T.CylinderGeometry(0.1, 0.12, 0.02, 14).translate(at(2.16), 0.01, back), dark)
      rod(v(at(netDepth), netHeight, z), v(at(2.16), 2.8, back), 0.006, 5, 0xdfe3e8)
      rod(v(at(netDepth), netHeight, z), v(at(2.16), 1.2, back), 0.004, 5, 0xdfe3e8)
    }
  }
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.36 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { ringSway: ring.sway, ringFlash: ring.flash, ringWeather: ring.weather })
    shader.vertexShader =
      'uniform vec3 ringSway[2]; varying vec3 vWood; varying vec3 vUp;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWood = position;
        vUp = normal;
        float goalDepth = position.x > 52.5 ? position.x - 105. : -position.x;
        transformed += ringSway[position.x > 52.5 ? 0 : 1] * smoothstep(0., 2.5, position.y) * (1. - smoothstep(.1, .3, goalDepth));`,
      )
    shader.fragmentShader =
      `uniform vec4 ringFlash; uniform vec2 ringWeather; varying vec3 vWood; varying vec3 vUp;
      float woodNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
        #define H(q) fract(sin(dot(q, vec2(41.3, 289.1))) * 43758.5)
        return mix(mix(H(i), H(i + vec2(1., 0.)), f.x), mix(H(i + vec2(0., 1.)), H(i + vec2(1., 1.)), f.x), f.y);
      }\n` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if (min(abs(vWood.x), abs(vWood.x - 105.)) < .068) {
            float turn = atan(vUp.x, vUp.z + vUp.y);
            // Splashes from the goalmouth, thick at the foot and gone by knee height.
            float splash = woodNoise(vec2(turn * 3.2 + vWood.z, vWood.y * 9.)) * .6 + woodNoise(vec2(turn * 11., vWood.y * 41. + vWood.z)) * .4;
            float dirt = smoothstep(.22, .75, splash + exp(-vWood.y * 6.5) * .95 - .55) * exp(-vWood.y * 1.9);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.20, .155, .085), dirt * (1. - .5 * ringWeather.y) * .82);
            // Scuffs where balls and studs have worn the paint.
            vec2 along = vec2(vWood.z * 2.3 + vWood.y * 2.9, turn * 2.);
            float worn = smoothstep(.8, .95, woodNoise(along * vec2(4., 1.7))) * smoothstep(.45, .8, woodNoise(along * vec2(31., 9.)));
            diffuseColor.rgb *= 1. - .3 * worn;
          }
          float lid = ringWeather.y * smoothstep(.55, .85, vUp.y + (woodNoise(vWood.zx * 9.) - .5) * .35) * step(.05, vWood.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .96, 1.), lid);`,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .16, ringWeather.x);')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          vec3 fromHit = vWood - ringFlash.xyz;
          totalEmissiveRadiance += vec3(1., .96, .86) * ringFlash.w * exp(-dot(fromHit, fromHit) * 5.5);`,
        )
  }
  const frame = mesh(mergeGeometries(parts), material)
  frame.name = 'woodwork'
  frame.receiveShadow = true
  frame.castShadow = true
  frame.updateMatrix()
  frame.matrixAutoUpdate = false
  return frame
}
export const woodwork = buildFrame()

// ---- every frame
const breeze = new Float32Array(64)
function lightNets() {
  // The light a white upright thread gets, so the net brightens and dims with the posts.
  const c = shared.light.value.copy(skylight.color).lerp(skylight.groundColor, 0.4).multiplyScalar(skylight.intensity)
  for (const l of lights) if (l.visible) {
    c.r += l.color.r * l.intensity * 0.46
    c.g += l.color.g * l.intensity * 0.46
    c.b += l.color.b * l.intensity * 0.46
  }
  c.multiplyScalar(1.12 / Math.PI)
  const fog = scene.fog as T.FogExp2 | null
  if (fog) {
    shared.fogColor.value.copy(fog.color)
    shared.fogDensity.value = fog.density
  }
}
const smooth = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n * n * (3 - 2 * n))

/** Moves both nets and the frame to time t, with the ball where it was last drawn. */
export function stepGoals(t: number) {
  const key = weather.value + soil.value + daylight.value + (detail.value > 0)
  if (key !== dressed) {
    dressed = key
    dress()
    motion.reset()
    ring.weather.value.set(weather.value === 'rain' ? 1 : 0, weather.value === 'snow' ? 1 : 0)
  }
  lightNets()
  const m = stadiumMood
  const condition = conditionOf(weather.value)
  if (m.hasBall) motion.step(t, m.ballX, m.ballY, m.ballZ, condition)
  const still = reduced.matches
  const wind = still ? 0 : stadiumUniforms.windStrength.value * (weather.value === 'sunny' ? 0.6 : 0.95)
  const count = Math.min(most, data.shapes)
  for (const { end, own } of nets) {
    const mine = end === motion.end && m.hasBall
    const moving = mine && motion.moving
    // A net far from the camera that nothing touches does not need its breeze.
    const goalX = end > 0 ? 105 : 0
    const far = Math.abs(camera.position.x - goalX) > 75
    own.count.value = moving || (wind > 0 && !far && detail.value > 0) ? count : 0
    if (own.count.value) {
      if (wind > 0) data.breeze(condition, t + (end > 0 ? 0 : 5.3), wind, breeze)
      else breeze.fill(0)
      const live = moving ? 1 : 0
      for (let k = 0; k < count; k++) own.amount.value[k] = (breeze[k] + live * motion.amounts[k] * (still ? 0.35 : 1)) * shapes.scale[k]
    }
    if (mine) {
      own.deep.value.fromArray(motion.deep)
      own.ball.value.fromArray(motion.ball)
    } else own.deep.value.set(0, 0, 0, 0)
    const depth = end > 0 ? camera.position.x - 105 : -camera.position.x
    own.behind.value = smooth((depth - 1.2) / 1.4)
    const k = motion.knock
    const shake = mine && !still ? 0.05 * k.strength * ringing(k.age) : 0
    own.sway.value.set(k.ax * shake, k.ay * shake, k.az * shake)
    ring.sway.value[end > 0 ? 0 : 1].set(k.ax * shake * end, k.ay * shake, k.az * shake)
  }
  const k = motion.knock
  ring.flash.value.set(motion.end > 0 ? 105 : 0, k.y, k.z, k.age < 0.5 ? 1.5 * k.strength * Math.exp(-k.age * 11) * (still ? 0.4 : 1) : 0)
}
export const netState = { motion, nets, knots: knotCount }

/** Swap in the simulated net. */
export function hangData(next: NetData) {
  data = next
  motion.use(next)
  const old = shapes.texture
  shapes = shapeTexture(next)
  shared.shapes.value = shapes.texture
  old.dispose()
  shared.fall.value.set(...next.fall)
  dressed = ''
}
// The coded net plays until the simulated one is here, and for good if it never comes.
fetch(`./net/net-${mobileGpu ? 'phone' : 'hd'}.bin`)
  .then(async (reply) => {
    if (!reply.ok) throw new Error(String(reply.status))
    hangData(decodeNet(await reply.arrayBuffer()))
  })
  .catch((error) => console.info('Goal nets: coded movement in use.', String(error)))

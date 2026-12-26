import * as T from 'three'
import { football, tintBall } from './equipment'
import { powderLight, showPowder } from './powder'
import { air } from './skarduKit'
import { camera, detail, mobileGpu, renderer, scene, weather } from './stage'
import { stadiumMood, stadiumUniforms } from './stadiumAtmosphere'
import type { LiveFoot } from './liveMotion'
import type { Weather } from './weather'

// Falling rain or snow, and the prints players leave behind them. Everything
// moves in the shaders: a frame costs one draw for what falls and one for the prints.

const reduced =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
/** How much falls at each graphics level, one draw for either. */
const drops = {
  rain: mobileGpu ? [520, 1100, 1700] : [900, 1900, 3000],
  snow: mobileGpu ? [1500, 2900, 4200] : [2600, 6500, 10000],
}

// Everything that falls hangs in three boxes around the camera: a few large blurred
// flakes right in front of it, most of them over the near half of the pitch, and a
// fine drift far away. A flake that leaves its box comes back on the other side, so it
// stays put in the world while the camera moves. Three speeds in every box keep the
// flakes from marching in step.
const spans = [[9, 6, 9], [34, 20, 34], [104, 46, 104]] as const
const reach = [5, 17, 47] as const
const paces = [0.72, 1, 1.34] as const
const u = {
  time: stadiumUniforms.time,
  eyeBox: { value: [new T.Vector3(), new T.Vector3(), new T.Vector3()] },
  /** Where each of the nine streams has got to, as a part of its box. */
  streams: { value: Array.from({ length: 9 }, () => new T.Vector3()) },
  fall: { value: new T.Vector3(0, -1, 0) },
  pixel: { value: 0.002 },
  amount: { value: 0.7 },
  /** Light on what falls, and how much of it comes from the floodlights. */
  tint: { value: new T.Color() },
  lamps: { value: 0 },
  /** Something pale lies behind: a white pitch, a grey sky. */
  paleGround: { value: 0 },
  paleSky: { value: 0 },
  ball: { value: new T.Vector4() },
  ballAt: { value: new T.Vector3() },
}

function quad(corners: number[]) {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(corners, 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

const shared = `
  attribute vec4 seed;
  uniform vec3 eyeBox[3], streams[9], fall, tint, ballAt; uniform vec4 ball;
  uniform float time, pixel, amount, lamps, paleGround, paleSky;
  const vec3 spans[3] = vec3[3](vec3(9., 6., 9.), vec3(34., 20., 34.), vec3(104., 46., 104.));
  float hash(float n) { return fract(sin(n * 91.345) * 4375.545); }
  vec3 hang(int box, out float edge) {
    int stream = box * 3 + int(fract(seed.w * 37.) * 2.999);
    vec3 local = fract(seed.xyz + streams[stream] - eyeBox[box] / spans[box]) - .5;
    vec3 e = smoothstep(.5, .40, abs(local));
    edge = e.x * e.y * e.z;
    return eyeBox[box] + local * spans[box];
  }
  // Heavier weather fades more of them in. None of them pops.
  float present() { return smoothstep(0., .07, amount - fract(seed.w * 113.)); }
  // The four pylons aim at the centre spot. Snow and rain shine in their beams, most of
  // all when the lamp is behind them.
  float beams(vec3 p) {
    float sum = 0.;
    vec3 look = normalize(p - cameraPosition);
    for (int i = 0; i < 4; i++) {
      vec3 lamp = vec3(i < 2 ? -21. : 126., 35., (i & 1) == 0 ? -54. : 54.);
      vec3 ray = p - lamp; float away = length(ray); ray /= away;
      float cone = smoothstep(.72, .96, dot(ray, normalize(vec3(52.5, 0., 0.) - lamp)));
      sum += cone * (30. / (away + 18.)) * (.30 + 2.1 * pow(max(dot(normalize(lamp - cameraPosition), look), 0.), 18.));
    }
    return sum;
  }
  // 0 in front of dark stands and mountains, 1 in front of white ground or pale sky.
  float paleBehind(vec3 p) {
    vec3 look = normalize(p - cameraPosition);
    if (look.y < -.002) {
      vec2 at = cameraPosition.xz - look.xz * cameraPosition.y / look.y;
      vec2 beyond = abs(at - vec2(52.5, 0.)) - vec2(60., 37.5);
      return paleGround * (1. - smoothstep(-1., 3., max(beyond.x, beyond.y)));
    }
    return paleSky * smoothstep(.16, .34, look.y);
  }
  // Nothing large may cross the ball or the player who has it.
  float clearOfBall(vec4 clip, float wide) {
    vec2 gap = clip.xy / clip.w - ballAt.xy;
    gap.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
    return clip.w < ballAt.z ? smoothstep(.035 * wide, .14 * wide, length(gap)) : 1.;
  }
`
const tail = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`

const snowVertex = `
  varying vec2 vUv; varying float vAlpha; varying vec3 vWhite; flat varying vec4 vShape; flat varying float vSpeck;
  void main() {
    float pick = fract(seed.w * 7.);
    int box = pick < .010 ? 0 : pick < .78 ? 1 : 2;
    // Part of the middle distance falls as small flurries, or it could never be dense enough.
    bool flurry = pick > .66;
    float edge, r = hash(seed.w + seed.x);
    vec3 p = hang(box, edge);
    // Each flake rocks on its way down, and wider eddies turn in front of the stands.
    float own = seed.y * 40.;
    float lee = 1. + 1.5 * smoothstep(28., 41., abs(p.z)) + 1.2 * smoothstep(50., 63., abs(p.x - 52.5));
    p.xz += vec2(sin(time * (.8 + r) + own), cos(time * (.6 + r) + own * 1.3)) * (.10 + .16 * r);
    p.xz += vec2(sin(p.z * .23 + time * .55) + .5 * sin(p.y * .5 - time * .8), cos(p.x * .21 - time * .47) + .5 * cos(p.y * .6 + time * .7)) * .34 * lee;
    p.y += .22 * lee * sin(p.x * .31 + p.z * .27 + time * .6);
    // The air a hard shot pushes aside.
    vec3 off = p - ball.xyz; float d = length(off);
    p += off / max(d, .05) * ball.w * exp(-d * d * 1.6);
    vec4 view = viewMatrix * vec4(p, 1.);
    float away = -view.z, line = pixel / projectionMatrix[1][1] * away;
    float size = box == 0 ? .030 + .050 * r : flurry ? (box == 1 ? .34 : 1.2) : .014 + .020 * r * r;
    // Never thinner than a few pixels, or distant snow would only flicker.
    float grown = max(size, (box == 0 ? 9. + 10. * r : flurry ? 22. : 2.3 + 2.9 * r * r * r) * line);
    // Out of focus close to the lens.
    float blur = box == 0 ? 1. : flurry ? 0. : smoothstep(5., 2., away) * .8;
    grown *= 1. + .8 * blur;
    vAlpha = edge * present() * (p.y < .01 ? 0. : 1.);
    vAlpha *= box == 0 ? .42 * smoothstep(.9, 2.2, away) : box == 1 ? smoothstep(1.2, 3.5, away) * (1. - .45 * blur) : .85;
    // One distant quad carries a whole flurry of specks.
    vSpeck = flurry ? max(1.7 * line, box == 1 ? .011 : .022) / grown : 0.;
    float turn = time * (.5 + 1.6 * r) * (r > .5 ? 1. : -1.) + own;
    vShape = vec4(turn, .5 + .5 * abs(cos(time * (.9 + r) + own * 2.)), fract(seed.z * 53.), blur);
    vUv = position.xy;
    // The eye, like a lens, draws each flake out along its way. A gust lays them over.
    vec2 way = (viewMatrix * vec4(fall, 0.)).xy;
    float pull = length(way); way = pull > .001 ? way / pull : vec2(0., 1.);
    float drawn = flurry ? 0. : (box == 0 ? .12 : .30 + .55 * hash(seed.x * 3.)) * pull;
    view.xy += vec2(way.y, -way.x) * position.x * grown + way * position.y * grown * (1. + drawn);
    vec4 clip = projectionMatrix * view;
    vAlpha *= box == 2 ? 1. : clearOfBall(clip, box == 0 ? 2.6 : flurry ? .5 : 1.);
    vWhite = tint * (1. + (lamps > 0. ? beams(p) * lamps : 0.));
    // Pure white, so it shows best against stands, trees and night, and softly on the
    // off-white of a snowy pitch.
    float pale = paleBehind(p);
    vAlpha *= mix(1., box == 0 ? .55 : .80, pale);
    vWhite *= 1. + .5 * pale;
    gl_Position = vAlpha < .01 ? vec4(0., 0., 2., 1.) : clip;
  }`
const snowFragment = `
  varying vec2 vUv; varying float vAlpha; varying vec3 vWhite; flat varying vec4 vShape; flat varying float vSpeck;
  void main() {
    float a = 0.;
    vec3 color = vWhite;
    if (vSpeck > 0.) {
      for (float i = 1.; i < 11.; i++) {
        float n = vShape.z * 61. + i * 17.3, b = fract(sin(n * 3.1) * 917.3);
        // They drift through each other instead of moving as one card.
        vec2 at = (fract(sin(vec2(n, n + 4.7)) * 4375.5) - .5) * 1.6 + .14 * vec2(sin(vShape.x * (1. + b) + n), cos(vShape.x * (1.3 - b) + n));
        a = max(a, smoothstep(1.2, .3, length((vUv - at) * vec2(1., .8)) / (vSpeck * (.7 + .7 * b))) * (.5 + .5 * b));
      }
    } else {
      float r = length(vUv);
      if (r > 1.) discard;
      float s = sin(vShape.x), c = cos(vShape.x);
      vec2 p = mat2(c, s, -s, c) * vUv;
      // It tumbles: seen edge-on it is narrow. A clump is a handful of crystals stuck together.
      p.x /= vShape.y;
      float body = 0.;
      for (float i = 0.; i < 4.; i++) {
        float t = (i + vShape.z) * 2.4 + vShape.z * 9., far = .12 + .26 * fract(vShape.z * 7.3 + i * .37);
        vec2 q = (p - far * vec2(cos(t), sin(t))) / (.32 + .16 * fract(vShape.z * 3.1 + i * .61));
        body += exp(-dot(q, q));
      }
      a = smoothstep(mix(.22, .02, vShape.w), mix(.75, 1.7, vShape.w), body) * smoothstep(1., .8, r);
      // Only the thin rim is a little cooler. A flake is never grey.
      color *= mix(vec3(.90, .94, 1.), vec3(1.), smoothstep(.3, 1.2, body));
    }
    gl_FragColor = vec4(color, a * vAlpha);
    ${tail}
  }`

const rainVertex = `
  varying vec2 vUv; varying float vAlpha; varying vec3 vWhite; flat varying float vKind;
  void main() {
    float pick = fract(seed.w * 7.), r = hash(seed.w + seed.x), edge;
    vec4 view; vec3 p;
    vUv = position.xy;
    if (pick < .24) {
      // Drops landing on the pitch: a ring that opens, with a crown in the middle.
      vKind = 1.;
      float beat = time * 2.6 + seed.y * 9., age = fract(beat);
      vec2 at = fract(seed.xz + floor(beat) * vec2(.381, .617) - eyeBox[1].xz / spans[1].xz) - .5;
      p = vec3(eyeBox[1].x + at.x * spans[1].x, .016, eyeBox[1].z + at.y * spans[1].z);
      view = viewMatrix * vec4(p, 1.);
      float size = max(.05 + .13 * age, 2.2 * pixel / projectionMatrix[1][1] * -view.z);
      vec3 flatX = (viewMatrix * vec4(1., 0., 0., 0.)).xyz, flatZ = (viewMatrix * vec4(0., 0., 1., 0.)).xyz;
      view.xyz += (flatX * position.x + flatZ * (position.y * 2. - 1.)) * size;
      vUv = vec2(position.x, position.y * 2. - 1.);
      vAlpha = (1. - age) * .75 * present();
    } else {
      vKind = 0.;
      int box = pick < .29 ? 0 : pick < .74 ? 1 : 2;
      p = hang(box, edge);
      vec3 way = normalize(fall + vec3(sin(seed.x * 50.) * .05, 0., cos(seed.z * 50.) * .05));
      view = viewMatrix * vec4(p, 1.);
      vec3 along = mat3(viewMatrix) * way * (box == 0 ? .55 : box == 1 ? .55 + .5 * r : 1.3 + .8 * r);
      vec2 side = normalize(vec2(-along.y, along.x) + vec2(1e-5, 0.));
      float wide = max(box == 0 ? .007 : .0055, (box == 0 ? 1.5 : box == 1 ? .75 + .5 * r : .6) * pixel / projectionMatrix[1][1] * -view.z);
      view.xyz += along * position.y;
      view.xy += side * position.x * wide;
      vAlpha = edge * present() * (p.y < .05 ? 0. : 1.) * smoothstep(1., 4., -view.z) * (box == 0 ? .30 : box == 1 ? .62 : .34);
    }
    vec4 clip = projectionMatrix * view;
    if (vKind < .5) vAlpha *= clearOfBall(clip, 1.);
    float lit = lamps > 0. ? beams(p) * lamps : 0.;
    // A streak is a bent bit of sky: pale against the ground and dark against the clouds.
    vWhite = tint * (1. + 1.3 * lit) * mix(1., .38, paleBehind(p));
    gl_Position = vAlpha < .01 ? vec4(0., 0., 2., 1.) : clip;
  }`
const rainFragment = `
  varying vec2 vUv; varying float vAlpha; varying vec3 vWhite; flat varying float vKind;
  void main() {
    float a;
    if (vKind > .5) {
      float r = length(vUv);
      a = smoothstep(1., .82, r) * smoothstep(.52, .8, r) + .8 * smoothstep(.24, .05, r);
    } else a = smoothstep(0., .35, vUv.y) * smoothstep(1., .75, vUv.y) * (1. - vUv.x * vUv.x * .7);
    gl_FragColor = vec4(vWhite, a * vAlpha);
    ${tail}
  }`

function build(kind: 'rain' | 'snow') {
  const most = drops[kind][2]
  const seeds = new Float32Array(most * 4)
  let s = kind === 'rain' ? 8191 : 40503
  for (let i = 0; i < seeds.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    seeds[i] = s / 4294967296
  }
  const g = quad(kind === 'rain' ? [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0] : [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0])
  g.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4))
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: u,
    vertexShader: shared + (kind === 'rain' ? rainVertex : snowVertex),
    fragmentShader: kind === 'rain' ? rainFragment : snowFragment,
  }))
  mesh.name = kind === 'rain' ? 'Rain' : 'Snow'
  mesh.frustumCulled = mesh.matrixAutoUpdate = false
  mesh.renderOrder = 70
  scene.add(mesh)
  return { mesh, g }
}
const falling: { rain?: ReturnType<typeof build>; snow?: ReturnType<typeof build> } = {}

// How far the wind has carried things by this moment. Slow waves of different lengths make
// gusts and lulls. It follows from the time alone, so a replay shows the same snow.
const waves = [[0.55, 0.23, 0], [0.45, 0.11, 2], [0.28, 0.53, 1]] as const
function breeze(t: number) {
  let v = 0.75
  for (let i = 0; i < 3; i++) v += waves[i][0] * Math.sin(waves[i][1] * t + waves[i][2])
  return v
}
function carried(t: number) {
  let d = 0.75 * t
  for (let i = 0; i < 3; i++) d -= (waves[i][0] / waves[i][1]) * Math.cos(waves[i][1] * t + waves[i][2])
  return d
}
/** Weather comes in long waves: it opens moderate, builds, and now and then a heavy spell passes. */
function heaviness(t: number) {
  const build = Math.min(1, t / 240)
  const wave = Math.sin(t * 0.034 + 4.4), squall = Math.max(0, Math.sin(t * 0.0127 + 0.4)) ** 6
  return Math.min(1, 0.60 + 0.14 * build + 0.13 * wave + 0.24 * squall)
}
const part = (v: number) => v - Math.floor(v)
const windX = 0.88, windZ = 0.47

function blow(t: number, kind: 'rain' | 'snow', pace: number) {
  const speed = kind === 'snow' ? 1.12 : 15
  const push = kind === 'snow' ? 1 : 2.2
  const far = carried(t) * push * pace, across = Math.sin(t * 0.19 + 0.7) * 1.6 * push * pace
  const x = far * windX - across * windZ, z = far * windZ + across * windX
  for (let box = 0; box < 3; box++) for (let k = 0; k < 3; k++) {
    const own = paces[k], span = spans[box]
    u.streams.value[box * 3 + k].set(part((x * (0.8 + 0.2 * own)) / span[0]), part((-speed * own * t * pace) / span[1]), part((z * (0.8 + 0.2 * own)) / span[2]))
  }
  const now = breeze(t) * push
  u.fall.value.set(now * windX, -speed, now * windZ)
  if (kind === 'rain') u.fall.value.normalize()
}

// ------------------------------------------------------------------ prints

const most = mobileGpu ? 1600 : 4200
const spots = new T.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(T.DynamicDrawUsage)
const newest = { value: 0 }
const lasts = { value: 1 }
let printed: { mesh: T.Mesh; g: T.InstancedBufferGeometry } | undefined
let next = 0
let filled = 0
let lastTread = -1
const compact = { value: new T.Color() }
const lifted = new Uint8Array(64)
const lastBoot = new Float32Array(64).fill(-10)
const lastSeen = new Float32Array(32).fill(-10)
/** Where each player's slide last left a mark. */
const smears = new Float32Array(64)
const smearStep = 0.42
// One reused range: only what was trodden this frame goes to the GPU.
const range = { start: 0, count: 0 }

function buildPrints() {
  const g = quad([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1])
  g.setAttribute('spot', spots)
  g.instanceCount = 0
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Pressed soil, flattened grass and snow darken the existing light.
    blending: T.CustomBlending,
    blendSrc: T.ZeroFactor,
    blendDst: T.SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { newest, lasts, compact },
    vertexShader: `
      attribute vec4 spot; // x, z, heading, when. A slide adds ten to its heading, the ball twenty.
      uniform float newest, lasts;
      varying vec2 vUv; varying float vDeep; flat varying float vSlid;
      void main() {
        bool rolled = spot.z > 15., slid = spot.z > 5.;
        float age = newest - spot.w;
        // In a replay nobody has trodden yet where they are about to run.
        vDeep = age < 0. ? 0. : (1. - smoothstep(lasts * .6, lasts, age)) * (rolled ? .42 : slid ? .85 : 1.);
        float a = rolled ? spot.z - 20. : slid ? spot.z - 10. : spot.z;
        vec2 size = rolled ? vec2(.055, .26) : slid ? vec2(.26, .42) : vec2(.072, .162);
        vec2 q = position.xz * size;
        vUv = position.xz;
        vSlid = float(slid);
        vec3 p = vec3(spot.x + q.x * cos(a) + q.y * sin(a), .002, spot.y - q.x * sin(a) + q.y * cos(a));
        vDeep *= 1. - smoothstep(23., 55., length(cameraPosition - p));
        gl_Position = vDeep < .01 ? vec4(0., 0., 2., 1.) : projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vDeep; flat varying float vSlid;
      uniform vec3 compact;
      float ellipse(vec2 at, vec2 size) {
        vec2 q = (vec2(abs(vUv.x), vUv.y) - at) / size;
        return 1. - smoothstep(.44, 1., dot(q,q));
      }
      void main() {
        float d;
        if (vSlid > .5) {
          // Overlapping patches make one continuous track.
          d = (1. - smoothstep(.54, 1., abs(vUv.x))) * (1. - abs(vUv.y));
        } else {
          float heel = ellipse(vec2(0.,-.54),vec2(.67,.41));
          float pad = ellipse(vec2(0.,.28),vec2(.85,.69));
          float studs = ellipse(vec2(.41,-.64),vec2(.23,.11))
                      + ellipse(vec2(.43,-.4),vec2(.23,.11))
                      + ellipse(vec2(.55,.1),vec2(.23,.10))
                      + ellipse(vec2(.56,.39),vec2(.23,.10))
                      + ellipse(vec2(.39,.67),vec2(.23,.10));
          float near = 1. - smoothstep(.09,.46,fwidth(vUv.y));
          d = mix(.71, .44, near) * max(pad,heel) + .56 * near * studs;
        }
        gl_FragColor = vec4(mix(vec3(1.), compact, min(1., d * vDeep)), 1.);
      }`,
  }))
  mesh.name = 'Footprints'
  mesh.frustumCulled = mesh.matrixAutoUpdate = false
  scene.add(mesh)
  return { mesh, g }
}

function press(x: number, z: number, heading: number, time: number) {
  const room = detail.value < 1 ? most >> 1 : most
  if (next >= room) next = 0
  spots.setXYZW(next, x, z, heading, time)
  if (spots.updateRanges.length) {
    // Two frames between uploads, or the ring came round: send the span that covers both.
    const start = Math.min(range.start, next * 4)
    range.count = Math.max(range.start + range.count, next * 4 + 4) - start
    range.start = start
  } else {
    range.start = next * 4
    range.count = 4
    spots.updateRanges.push(range)
  }
  spots.needsUpdate = true
  next++
  filled = Math.max(filled, next)
  lasts.value = Math.min(room / 72, weather.value === 'snow' ? 56 : 24)
}

/** Read the two final boot solves. No marks in mid-air, on a camera cut
 * into an already grounded pose or when viewing a recorded frame. */
export function tread(i: number, at: T.Vector3, heading: number, feet: LiveFoot[], speed: number, sliding: boolean, time: number) {
  if (weather.value !== 'snow' && detail.value < 1) return
  if (time < lastTread - .05) clearPrints()
  lastTread = time
  const fresh = time - lastSeen[i] > .24
  lastSeen[i] = time
  if (sliding) {
    lifted[i * 2] = lifted[i * 2 + 1] = 0
    if (Math.hypot(at.x - smears[i * 2], at.z - smears[i * 2 + 1]) < smearStep) return
    smears[i * 2] = at.x
    smears[i * 2 + 1] = at.z
    press(at.x + Math.sin(heading) * 0.3, at.z + Math.cos(heading) * 0.3, heading + 10, time)
    return
  }
  for (let j = 0; j < 2; j++) {
    const k = i * 2 + j, foot = feet[j], contact = foot.print
    if (!contact) continue
    if (fresh) lifted[k] = 0
    if (contact.clearance > .036) lifted[k] = 1
    if (!lifted[k] || contact.clearance > .004) continue
    lifted[k] = 0
    if (time - lastBoot[k] < .17 || speed < .22) continue
    const { x, z } = foot.occlusion.position
    press(x, z, contact.heading, time)
    lastBoot[k] = time
  }
}

export function clearPrints() {
  next = filled = 0
  lastTread = -1
  lastSeen.fill(-10)
  lifted.fill(0)
  lastBoot.fill(-10)
  smears.fill(-100)
  if (printed) printed.g.instanceCount = 0
}

/** The ball rolls a faint line into the snow. Called for every drawn frame; replays add nothing. */
let rolledTo = -1, rolledX = 0, rolledZ = 0
export function rollTrail(at: T.Vector3, vx: number, vz: number, time: number) {
  if (weather.value !== 'snow' || time < rolledTo) return
  rolledTo = time
  if (at.y > 0.17 || Math.hypot(vx, vz) < 1.2 || Math.hypot(at.x - rolledX, at.z - rolledZ) < 0.34) return
  rolledX = at.x
  rolledZ = at.z
  press(at.x, at.z, Math.atan2(vx, vz) + 20, time)
}

// ------------------------------------------------------------------- both

// Four shafts of lit snow or rain from the pylons down to the pitch, in one draw.
let cones: T.Mesh | undefined
let coneNight = false
let clearAir = 0.004
function buildCones() {
  const g = quad([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0])
  g.setAttribute('lamp', new T.InstancedBufferAttribute(new Float32Array([-21, 35, -54, 126, 35, -54, -21, 35, 54, 126, 35, 54]), 3))
  g.instanceCount = 4
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    uniforms: { time: u.time, amount: u.amount },
    vertexShader: `
      attribute vec3 lamp; varying vec2 vAt; varying float vWide, vNear; flat varying float vOwn;
      void main() {
        vec3 aim = normalize(vec3(52.5, 0., 0.) + vec3(lamp.x < 52. ? -9. : 9., 0., lamp.z * .16) - lamp);
        float along = position.y * 46.;
        vec3 p = lamp + aim * along;
        // Turned about its own axis to face the camera.
        vec3 side = normalize(cross(aim, cameraPosition - p));
        vWide = 1.6 + along * .30;
        p += side * position.x * vWide;
        vAt = vec2(position.x, along); vOwn = lamp.x + lamp.z;
        vNear = smoothstep(6., 22., length(cameraPosition - p));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      uniform float time, amount; varying vec2 vAt; varying float vWide, vNear; flat varying float vOwn;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vOwn) * 4375.5); }
      float cloud(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
      }
      void main() {
        float across = exp(-vAt.x * vAt.x * 3.4) - .034;
        float down = smoothstep(46., 20., vAt.y) * 9. / (vAt.y + 7.);
        // Thicker and thinner sheets of snow drift through the light.
        float sheets = .45 + .8 * cloud(vec2(vAt.x * vWide * .16 + time * .22, vAt.y * .15 - time * .42)) * cloud(vec2(vAt.x * vWide * .05 - time * .1, vAt.y * .05 + 3.));
        gl_FragColor = vec4(vec3(.70, .82, 1.) * max(across, 0.) * down * sheets * vNear * (.42 + .60 * amount), 1.);
      }`,
  }))
  mesh.name = 'Lit shafts'
  mesh.frustumCulled = mesh.matrixAutoUpdate = false
  mesh.renderOrder = 62
  scene.add(mesh)
  return mesh
}

const baseTint = new T.Color()
/** Called by setGround once the light of the venue is in place. */
export function dressWeather(kind: Weather, night: boolean) {
  if (kind !== 'sunny') falling[kind] ??= build(kind)
  printed ??= buildPrints()
  if (kind === 'snow') compact.value.setRGB(.46, .53, .61)
  else if (kind === 'rain') compact.value.setRGB(.64,.66,.69)
  else if (night) compact.value.setRGB(.96,.81,.85)
  else compact.value.setRGB(.75,.71,.665)
  if (falling.rain) falling.rain.mesh.visible = kind === 'rain'
  if (falling.snow) falling.snow.mesh.visible = kind === 'snow'
  showPowder(kind !== 'sunny')
  coneNight = night && kind !== 'sunny'
  if (coneNight) cones ??= buildCones()
  if (cones) cones.visible = coneNight
  clearAir = air.density.value
  clearPrints()
  rolledTo = -1
  if (kind === 'rain') baseTint.setHex(night ? 0x8fa3b6 : 0xc9d3da)
  else baseTint.setHex(night ? 0xc8d4e4 : 0xffffff).multiplyScalar(night ? 1 : 1.12)
  u.tint.value.copy(baseTint)
  if (kind === 'rain') powderLight.value.setHex(night ? 0x9fb0c0 : 0xc4d0d8)
  else powderLight.value.setHex(night ? 0xc3d0e0 : 0xeef4fb)
  // Daylight comes from everywhere. By night the beams do the work.
  u.lamps.value = night ? 1 : 0
  u.paleGround.value = kind === 'snow' ? 1 : 0
  u.paleSky.value = night ? 0 : kind === 'snow' ? 1 : 0.8
  air.snow.value = kind === 'snow' ? 1 : 0
  air.mist.value = kind === 'sunny' ? 0 : 1
  tintBall(kind === 'snow' ? 0xff7a1c : 0xffffff)
}
/** Lightning shows every drop for a moment. */
export function lightFall(flash: number) {
  u.tint.value.copy(baseTint).multiplyScalar(1 + flash * 1.6)
}

const forward = new T.Vector3()
const ballSpot = new T.Vector3()
let lastDraw = 0
/** Every frame, just before the scene is drawn. `moment` is set for a replay or a cutscene. */
export function stepWeather(moment = false) {
  const kind = weather.value
  const t = stadiumUniforms.time.value
  if (printed) {
    printed.g.instanceCount = filled
    newest.value = t
    printed.mesh.visible = filled > 0 && (kind === 'snow' || (detail.value > 0 && camera.position.y < 14))
  }
  if (kind === 'sunny') return
  const fall = falling[kind]
  if (!fall) return
  camera.getWorldDirection(forward)
  for (let i = 0; i < 3; i++) u.eyeBox.value[i].copy(camera.position).addScaledVector(forward, reach[i])
  // About one pixel, and a little more on a dense phone screen.
  u.pixel.value = 1.1 / Math.min(640, Math.max(1, renderer.domElement.height))
  // Calmer and thinner for people who asked for less movement.
  blow(t, kind, reduced.matches ? 0.5 : 1)
  // The walkout, a goal and its replay get the thick of it. Play stays easy to read.
  const wall = performance.now(), dt = Math.min(0.1, (wall - lastDraw) / 1000)
  lastDraw = wall
  const full = moment || stadiumMood.walkoutActive || stadiumUniforms.roar.value > 0.25
  const spell = heaviness(t)
  const want = Math.min(1.08, spell + (full ? 0.3 : 0)) * (reduced.matches ? 0.35 : 1)
  u.amount.value += (want - u.amount.value) * (1 - Math.exp(-dt * 1.6))
  fall.g.instanceCount = drops[kind][detail.value]
  // The far side comes and goes in the veil. Gusts and heavy spells thicken it.
  const thick = clearAir * (reduced.matches ? 1 : 0.84 + 0.34 * spell + 0.16 * Math.max(-0.5, breeze(t) - 0.75))
  air.density.value = thick
  if (scene.fog) (scene.fog as T.FogExp2).density = thick
  if (cones) cones.visible = coneNight && detail.value > 0
  football.getWorldPosition(ballSpot)
  u.ball.value.set(ballSpot.x, ballSpot.y, ballSpot.z, Math.min(0.7, stadiumMood.ballSpeed * 0.028))
  ballSpot.applyMatrix4(camera.matrixWorldInverse)
  const depth = -ballSpot.z
  ballSpot.applyMatrix4(camera.projectionMatrix)
  u.ballAt.value.set(ballSpot.x, ballSpot.y, depth)
}

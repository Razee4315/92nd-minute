import * as T from 'three'
import { wordmark } from './brand'
import { paintStore, storeName } from './storeBoards'
import { teams } from './clubs'
import { crest } from './crests'
import { backdrop } from './karakoram'
import { livingGlsl, livingUniforms, Neighbours, peopleAcross, peopleRows, personCard } from './livingCrowd'
import { counted, flat, has, picture, slot } from './looks'
import { facades, Kit, Layer, air, airGlsl, lateTexture, makeRandom, mixHex, outlineGlsl, shadeHex, softCutout, still, worldFile } from './skarduKit'
import { canvas, mobileGpu, modestGpu, scene, softEdges } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'
import { buildSupporters } from './supporters'

// The night stadium: four single-tier stands with steel roofs, corner pylons
// and open sky. Solid parts share one mesh, each stand's crowd is one
// instanced draw, and all light is painted in, so it costs about ten draws.

type Block = 'home' | 'away' | 'mixed'
type Stand = { x: number; z: number; turn: number; long: number; rows: number; roof: 'full' | 'back'; fans: Block; gate?: boolean }

// Fronts sit just behind the boards. The near stand is flatter, so the
// broadcast gantry above it never enters the crowd.
const stands: Stand[] = [
  { x: 52.5, z: -42, turn: 0, long: 124, rows: 17, roof: 'full', fans: 'mixed', gate: true },
  { x: 52.5, z: 41.4, turn: Math.PI, long: 124, rows: 15, roof: 'back', fans: 'mixed' },
  { x: 116.2, z: 0, turn: -Math.PI / 2, long: 78, rows: 14, roof: 'full', fans: 'home' },
  { x: -11.2, z: 0, turn: Math.PI / 2, long: 78, rows: 14, roof: 'full', fans: 'away' },
]
const wall = 1.45, tread = 0.86
const riseOf = (s: Stand) => (s.roof === 'back' ? 0.4 : 0.5)
const aisleEvery = 13.6, aisleHalf = 0.62
const inAisle = (x: number) => Math.abs(((x + 1000 * aisleEvery) % aisleEvery) - aisleEvery / 2) < aisleHalf

/** Photographers, stewards, coaches, camera and ball boys: x, z, person and metres tall. */
const touchline: readonly (readonly [number, number, number, number])[] = [
  [-6.6, -9.5, 0, 1.5], [-6.9, 7.4, 1, 1.78], [-6.8, 13, 8, 1.8], [111.7, 8.6, 12, 1.5], [111.9, -7.2, 13, 1.76], [111.6, -14, 10, 1.48],
  [12, -38.9, 2, 1.8], [27, -39, 6, 1.45], [36.2, -38.2, 5, 1.8], [46.2, -38.6, 9, 1.7], [59.6, -38.2, 4, 1.78], [69.4, -38.6, 20, 1.8],
  [80, -39, 7, 1.42], [95, -38.9, 3, 1.78], [103, -39, 11, 1.76],
]

const concrete = 0xa9a79f, steel = 0x6f7672, seat = 0x23704f, ink = 0x14201c

/** Light for the unlit night scenery. Also restyles fog and the mountain dome. */
export function lightNight() {
  scene.fog = new T.FogExp2(0x18222b, 0.0042)
  air.haze.value.setHex(0x18222b)
  air.density.value = 0.0042
  // Banks of lamps on every side: light from above, a little back off the grass.
  air.sunDir.value = overhead
  air.sun.value.setRGB(0.3, 0.31, 0.32)
  air.sky.value.setRGB(0.36, 0.39, 0.43)
  air.bounce.value.setRGB(0.4, 0.43, 0.38)
  backdrop.turn.value = 0
  backdrop.light.value.setRGB(0.045, 0.06, 0.088)
  backdrop.low.value.setHex(0x26343f)
  backdrop.mid.value.setHex(0x101b27)
  backdrop.high.value.setHex(0x070d15)
  backdrop.cloud.value.setRGB(0.05, 0.065, 0.085)
  backdrop.veil.value = 0.12
  backdrop.floor.value.setRGB(0.012, 0.016, 0.018)
}
const overhead = new T.Vector3(0, 1, 0)

// ------------------------------------------------------------------- crowd

/** The larger page: today's sixteen people on top, sixteen new ones below. */
const posed = has('world/people-club.webp')
export const clubPeople = slot('world/people-club.webp', true, flat(0, 0, 0, 0, true))
const manyFans = !posed && has('world/fans-more.webp')
function fansPage() {
  if (posed) return clubPeople.uniform
  if (!manyFans) return lateTexture(worldFile('fans'), [70, 66, 66, 255])
  const uniform = lateTexture(worldFile('fans'), [70, 66, 66, 255])
  void picture('world/fans-more.webp', true, false).then((more) => {
    if (!more) return
    uniform.value = more.texture
    fanRows.value = 4
  })
  return uniform
}
const fanRows = { value: 2 }

let fansMaterial: T.ShaderMaterial | undefined
function crowdMaterial() {
  const u = stadiumUniforms
  return (fansMaterial ??= new T.ShaderMaterial({
    ...softCutout(),
    defines: posed ? { POSED: 1 } : {},
    uniforms: {
      ...air,
      ...livingUniforms,
      softEdges,
      roar: u.roar, surge: u.surge, tension: u.tension, motion: u.motion, goalWave: u.goalWave,
      celebrationEnd: u.celebrationEnd,
      homePrimary: u.homePrimary, homeSecondary: u.homeSecondary, awayPrimary: u.awayPrimary, awaySecondary: u.awaySecondary,
      people: fansPage(),
      rows: fanRows,
    },
    vertexShader: `
      attribute vec4 spot;   // position, size
      attribute vec4 fan;    // atlas cell, club colour, phase, light
      uniform float time, roar, surge, tension, motion, goalWave, celebrationEnd, rows;
      varying float vSeated;
      uniform vec3 homePrimary, homeSecondary, awayPrimary, awaySecondary, sun, sky;
      varying vec2 vUv; varying vec3 vClub; varying vec3 vLight; varying float vAway, vRise;
      ${livingGlsl}
      void main() {
        float phase = fan.z * .0246;
        float nerve = fract(phase * 7.31 + spot.x * .173 + spot.z * .31);
        bool guest = fan.y == 2. || fan.y == 4.;
        bool staff = fan.y == 3.;
        vec4 reaction = staff ? vec4(0.) : react(spot.xz, guest, phase, nerve);
        float up = reaction.x;
        vec2 corner = position.xy;
#ifdef POSED
        // In the club atlas row two duplicates row one. The seated row,
        // leaning forward, reads better when a chance does not go in.
        float row = doing(staff ? 4. : 0., up, phase, nerve, reaction.y, surge);
        if (!staff && (reaction.z > .12 || (row > 1.5 && reaction.y < .2))) row = 0.;
        if (row == 2.) row = 1.;
        float cut = 0., tall = tallOf(row) * spot.w;
        float rise = riseSize(up, 0., row, reaction.z, phase);
        if (row < .5) rise += .088 * up * (1. - reaction.z);
#else
        up = step(.5, up);
        float rise = 1.;
        // The half-length portraits start at the lap.
        float cut = 1. - step(5.5, fan.x);
        float tall = mix(mix(1.36, .98, cut), 2.2, up) * spot.w;
#endif
        float beat = time * (3.65 + nerve * 1.2) + phase * 6.28318;
        float lift = motion * up * reaction.w + cut * (1. - up) * .34;
        vec2 toEye = cameraPosition.xz - spot.xz;
        toEye /= max(length(toEye), .001);
        vec3 right = vec3(toEye.y, 0., -toEye.x);
        float sway = motion * (2. * living(corner.y, phase, nerve, spot.xz, right.xz, up) + up * sin(beat * .5) * .07 * corner.y);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 lean = normalize(mix(vec3(0., 1., 0.), camUp, .42));
        float clear = step(3.4, length(cameraPosition - spot.xyz - vec3(0., 1., 0.)));
        vec3 p = spot.xyz + (right * (corner.x + sway) * tall * .5 + lean * corner.y * tall * rise + vec3(0., lift, 0.)) * clear;
        float side = nerve > .5 ? -1. : 1.;
#ifdef POSED
        if (staff) side = 1.;
        vUv = vec2((fan.x + .5 + position.x * side * .97) / ${peopleAcross}., (row + 1. - .004 - corner.y * .99) / ${peopleRows}.);
        // Hair and beards may be grey too. They sit where the head is in each pose.
        vSeated = row < .5 ? 1. : 0.;
#else
        // The second sixteen sit two rows further down. Until their page is here they borrow the first.
        float more = step(15.5, fan.x), column = fan.x - 16. * more;
        vUv = vec2((column + .5 + corner.x * side * .96) / 16., (up + 1. + (rows > 3. ? 2. * more : 0.) - .006 - corner.y * .985) / rows);
        vSeated = 1. - up;
#endif
        vRise = corner.y;
        vec3 first = guest ? awayPrimary : homePrimary, second = guest ? awaySecondary : homeSecondary;
        // Some wear the second colour and some just came in a grey coat.
        vec3 coat = vec3(.5, .52, .55) * (.35 + .8 * nerve);
#ifdef POSED
        // Those who came in their own coat: navy, brown, wine, olive, black or grey.
        float dye = floor(dice(phase * 37.) * 6.);
        coat = dye < 1. ? vec3(.10, .14, .27) : dye < 2. ? vec3(.27, .17, .10) : dye < 3. ? vec3(.30, .07, .09) : dye < 4. ? vec3(.17, .19, .10) : dye < 5. ? vec3(.07, .07, .08) : vec3(.38, .39, .41);
        if (staff) coat = vec3(.435);
#endif
        vClub = fan.y < .5 || fan.y > 2.5 ? coat : fract(nerve * 13.7) > .72 ? second : first;
        vLight = (sky + sun * .8) * (fan.w / 255.) * mix(vec3(1.04, 1., .94), vec3(.94, 1., 1.07), fract(nerve * 5.3));
        vec4 view = viewMatrix * vec4(p, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform sampler2D people;
      varying vec2 vUv; varying vec3 vClub; varying vec3 vLight; varying float vAway, vRise, vSeated;
      ${airGlsl}
      ${outlineGlsl}
      void main() {
        vec4 c = texture2D(people, vUv);
        float a = outline(c.a * (1. + min(vAway, 140.) * .006));
        // Only plain grey cloth takes the club colour. Faces and jeans keep theirs.
        float high = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b));
        float cloth = (1. - smoothstep(.12, .3, (high - low) / max(high, .01))) * smoothstep(.1, .2, high) * (1. - (vSeated > .75 ? smoothstep(.70, .76, vRise) : vSeated > .25 ? smoothstep(.85, .89, vRise) : 0.));
        vec3 color = mix(c.rgb, high * 2.3 * vClub, cloth) * vLight * mix(.38, 1., smoothstep(0., .6, vRise));
        gl_FragColor = vec4(throughAir(color, vAway), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

function fillStand(s: Stand, parent: T.Object3D, seed: number, extra?: typeof touchline) {
  const random = makeRandom(seed)
  const neighbours = new Neighbours(16)
  const spot: number[] = [], fan: number[] = []
  const place = new T.Matrix4().makeRotationY(s.turn).setPosition(s.x, 0, s.z)
  const p = new T.Vector3()
  const bounds = new T.Box3()
  const keep = mobileGpu ? 0.66 : 1
  for (let row = 0; row < s.rows; row++) {
    const y = wall + row * riseOf(s) - 0.02, z = -0.75 - row * tread
    const half = s.long / 2 - 0.6
    for (let x = -half + random() * 0.3; x < half; x += 0.52 + random() * 0.07) {
      if (inAisle(x) || (s.gate && row < 5 && Math.abs(x) < 3.4)) continue
      // Few empty seats, more of them towards the far corners.
      if (random() > 0.95 - 0.16 * (Math.abs(x) / half) ** 3 || random() > keep) continue
      p.set(x, y, z + 0.1 * random()).applyMatrix4(place)
      bounds.expandByPoint(p)
      spot.push(p.x, p.y, p.z, 0.95 + random() * 0.12)
      const guest = s.fans === 'away' || (s.fans === 'mixed' && p.x < 21.5)
      const loyal = random() < (s.fans === 'home' ? 0.86 : guest ? 0.92 : 0.56)
      const grey = random() < (loyal ? 0.74 : 0.42)
      let cell = grey ? Math.floor(random() * 6) : 6 + Math.floor(random() ** 1.6 * 9.99)
      if (posed) cell = neighbours.pick(cell)
      // Most club coats go to the new faces, so nobody sits next to their double.
      if (manyFans && grey) { const r = (p.x * 7.13 + p.z * 3.77 + row * 0.61) % 1; const pick = Math.floor(Math.abs(r) * 22); cell = pick < 6 ? pick : 10 + pick }
      // Under the roof it gets dimmer row by row.
      const light = (1 - 0.42 * (row / s.rows) ** 1.4) * (0.82 + 0.18 * random())
      // Keep the visiting section even for someone in a plain coat.
      fan.push(cell, loyal ? (guest ? 2 : 1) : guest ? 4 : 0, Math.floor(random() * 256), light * 255)
    }
  }
  if (extra) for (const [sx, sz, who, tall] of extra) {
    p.set(sx, 0, sz)
    bounds.expandByPoint(p)
    spot.push(sx, 0, sz, tall / 1.8)
    fan.push(who, 3, Math.floor(random() * 256), 236)
  }
  const g = personCard()
  g.instanceCount = spot.length / 4
  g.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(spot), 4))
  g.setAttribute('fan', new T.InstancedBufferAttribute(new Uint8Array(fan), 4))
  g.boundingSphere = bounds.expandByScalar(2).getBoundingSphere(new T.Sphere())
  still(new T.Mesh(g, crowdMaterial()), parent).name = 'Night crowd ' + s.fans
}

// ------------------------------------------------------------ architecture

const lamps: { x: number; y: number; z: number; size: number }[] = []

function buildStand(kit: Kit, s: Stand) {
  const random = makeRandom(s.long + s.rows)
  const rise = riseOf(s), L = s.long / 2, top = wall + s.rows * rise, back = -0.4 - s.rows * tread
  kit.local(s.x, 0, s.z, s.turn, () => {
    const c = { layer: Layer.concrete }
    // Front wall with the way out to the pitch cut into the main stand.
    const doors = s.gate ? [[-L, -2.75], [2.75, L]] : [[-L, L]]
    for (const [a, b] of doors) {
      kit.quad([a, 0, 0], [b, 0, 0], [b, wall, 0], [a, wall, 0], concrete, { ...c, ao: [0.45, 0.9] }, a, 0)
      kit.quad([a, wall, 0], [b, wall, 0], [b, wall, -0.4], [a, wall, -0.4], 0xd4d0c4, c)
      kit.quad([a, wall - 0.26, 0.02], [b, wall - 0.26, 0.02], [b, wall - 0.08, 0.02], [a, wall - 0.08, 0.02], 0xf4efe4, { ao: [0.9, 0.9] })
    }
    for (let row = 0; row < s.rows; row++) {
      const y = wall + row * rise, z = -0.4 - row * tread
      const dim = 1 - 0.45 * (row / s.rows)
      const gap = s.gate && row < 4 ? 2.75 : 0
      for (const [a, b] of gap ? [[-L, -gap], [gap, L]] : [[-L, L]]) {
        kit.quad([a, y, z], [b, y, z], [b, y + rise, z], [a, y + rise, z], row % 4 === 3 ? 0x2f8a63 : seat, { ao: [0.35 * dim, 0.95 * dim], lit: [0.2, 0.6 * dim] })
        if (facades()) kit.seatRow(a, b)
        kit.quad([a, y + rise, z], [b, y + rise, z], [b, y + rise, z - tread], [a, y + rise, z - tread], 0x8c8b84, { ...c, ao: [0.8 * dim, 0.4 * dim], lit: [0.7 * dim, 0.2] }, a, z)
      }
    }
    // Aisles. The ridges of the sheet pattern read as steps when it lies sideways.
    for (let x = Math.ceil(-L / aisleEvery) * aisleEvery + aisleEvery / 2; x < L; x += aisleEvery) {
      if (x - aisleHalf < -L || x + aisleHalf > L) continue
      const l = x - aisleHalf, r = x + aisleHalf, z1 = -0.38, z2 = back
      kit.quad([r, wall + rise * 1.04, z1], [r, top + rise * 1.04, z2], [l, top + rise * 1.04, z2], [l, wall + rise * 1.04, z1], 0xc9c4b6, { layer: Layer.tin, ao: [0.75, 0.75], lit: [0.6, 0.6] })
      for (const e of [l, r]) kit.quad([e - 0.04, wall + rise * 1.04, z1], [e + 0.04, wall + rise * 1.04, z1], [e + 0.04, top + rise * 1.04 + 0.02, z2], [e - 0.04, top + rise * 1.04 + 0.02, z2], 0xf2b82e, { ao: [0.9, 0.6] })
    }
    if (s.gate) {
      // The gate: dark inside, a pale frame and the green lintel of the club.
      const h = 3.05
      kit.quad([-2.75, 0, -3.4], [2.75, 0, -3.4], [2.75, h, -3.4], [-2.75, h, -3.4], 0x1c2622, { ao: [0.4, 0.2] })
      kit.quad([-2.75, 0, 0], [-2.75, 0, -3.4], [-2.75, h, -3.4], [-2.75, h, 0], concrete, { ...c, ao: [0.4, 0.4], lit: [0, 0] })
      kit.quad([2.75, 0, -3.4], [2.75, 0, 0], [2.75, h, 0], [2.75, h, -3.4], concrete, { ...c, ao: [0.4, 0.4], lit: [0, 0] })
      kit.box(-2.95, 2.95, h, h + 0.55, -3.4, 0.15, 0x0d3b2a, { ao: [0.9, 1] }, '', 0x7c7b74, Layer.concrete)
      kit.quad([-2.2, h - 0.03, -0.6], [-2.2, h - 0.03, -0.9], [2.2, h - 0.03, -0.9], [2.2, h - 0.03, -0.6], 0xfff1d8, { layer: Layer.lamp })
      for (const x of [-2.85, 2.85]) kit.box(x - 0.12, x + 0.12, 0, h, -0.2, 0.14, 0xe9e3d4, { ao: [0.6, 1] }, 'ub')
    }
    // Side walls, open steps in profile.
    for (const [x, sign] of [[-L, -1], [L, 1]] as const) {
      const n = 4
      for (let k = 0; k < n; k++) {
        const za = -0.4 + ((back + 0.4) * k) / n, zb = -0.4 + ((back + 0.4) * (k + 1)) / n
        const ya = wall + ((top - wall) * k) / n + 0.9, yb = wall + ((top - wall) * (k + 1)) / n + 0.9
        const q = [[x, 0, zb], [x, 0, za], [x, ya, za], [x, yb, zb]] as const
        if (sign < 0) kit.quad(q[0], q[1], q[2], q[3], concrete, { ...c, ao: [0.3, 0.7] })
        else kit.quad(q[1], q[0], q[3], q[2], concrete, { ...c, ao: [0.3, 0.7] })
        if (sign < 0) kit.quad(q[1], q[0], q[3], q[2], concrete, { ...c, ao: [0.3, 0.6] })
        else kit.quad(q[0], q[1], q[2], q[3], concrete, { ...c, ao: [0.3, 0.6] })
      }
    }
    // Concourse behind the last row: kiosks and boxes with the lights on.
    const roofBack = top + 4.1
    kit.quad([-L, top, back], [L, top, back], [L, roofBack, back], [-L, roofBack, back], 0x4d5551, { layer: Layer.plaster, ao: [0.55, 0.4], lit: [0, 0] })
    const step = 5.2
    for (let x = -L + 2; x < L - 3; x += step) {
      if (random() < 0.16) continue
      const warm = [0xffd9a0, 0xffe7c2, 0xf6c987, 0xcfe3e6][Math.floor(random() * 4)]
      kit.quad([x, top + 0.95, back + 0.05], [x + 3.6, top + 0.95, back + 0.05], [x + 3.6, top + 2.55, back + 0.05], [x, top + 2.55, back + 0.05], shadeHex(warm, 0.3 + random() * 0.2), { layer: Layer.lamp })
      for (const m of [1.2, 2.4]) kit.quad([x + m - 0.05, top + 0.95, back + 0.08], [x + m + 0.05, top + 0.95, back + 0.08], [x + m + 0.05, top + 2.55, back + 0.08], [x + m - 0.05, top + 2.55, back + 0.08], 0x27302c)
    }
    // Roof: corrugated sheet on tapering steel, lifted towards the pitch.
    const front = s.roof === 'full' ? -1.2 : back + 7.5
    const lipY = roofBack + (s.roof === 'full' ? 3 : 1.6), rear = back - 1.2
    kit.quad([-L, roofBack, rear], [L, roofBack, rear], [L, lipY, front], [-L, lipY, front], 0x8f9692, { layer: Layer.tin, ao: [0.4, 0.95], lit: [0, 0] })
    kit.quad([-L, lipY + 0.5, front], [L, lipY + 0.5, front], [L, roofBack + 0.5, rear], [-L, roofBack + 0.5, rear], 0x39423f, { ao: [0.4, 0.3], lit: [0.15, 0.1] })
    kit.quad([-L, lipY - 0.28, front + 0.04], [L, lipY - 0.28, front + 0.04], [L, lipY + 0.62, front + 0.04], [-L, lipY + 0.62, front + 0.04], 0x0f4a34, { ao: [1, 0.8] })
    kit.quad([-L, lipY + 0.5, front + 0.07], [L, lipY + 0.5, front + 0.07], [L, lipY + 0.62, front + 0.07], [-L, lipY + 0.62, front + 0.07], 0xf4efe4)
    for (const x of [-L, L]) {
      const a = [x, roofBack, rear] as const, b = [x, lipY, front] as const
      for (const flip of [0, 1]) {
        const e = [a, b, [x, lipY + 0.62, front], [x, roofBack + 0.5, rear]] as const
        if (flip) kit.quad(e[1], e[0], e[3], e[2], 0x0f4a34)
        else kit.quad(e[0], e[1], e[2], e[3], 0x0f4a34)
      }
    }
    const bays = Math.round(s.long / 10.4)
    for (let i = 0; i <= bays; i++) {
      const x = -L + 0.3 + ((s.long - 0.6) * i) / bays
      // A rafter hangs under the sheet and is deepest at the back.
      for (const sign of [-1, 1]) {
        const px = x + sign * 0.11
        const q = [[px, roofBack - 1.25, back + 0.1], [px, lipY - 0.32, front + 0.3], [px, lipY, front + 0.3], [px, roofBack, back + 0.1]] as const
        if (sign > 0) kit.quad(q[1], q[0], q[3], q[2], steel, { ao: [0.5, 0.9], lit: [0, 0] })
        else kit.quad(q[0], q[1], q[2], q[3], steel, { ao: [0.5, 0.9], lit: [0, 0] })
      }
      kit.quad([x - 0.11, roofBack - 1.25, back + 0.1], [x + 0.11, roofBack - 1.25, back + 0.1], [x + 0.11, lipY - 0.32, front + 0.3], [x - 0.11, lipY - 0.32, front + 0.3], 0x8d9591, { ao: [0.5, 1] })
      if (i === bays) continue
      // One lamp tray per bay near the lip.
      const m = x + s.long / bays / 2, t = 0.16
      const ly = lipY + (roofBack - lipY) * t - 0.16, lz = front + (rear - front) * t
      kit.quad([m - 1.7, ly, lz - 0.3], [m + 1.7, ly, lz - 0.3], [m + 1.7, ly + 0.1, lz + 0.35], [m - 1.7, ly + 0.1, lz + 0.35], 0xfffaf0, { layer: Layer.lamp })
      const w = new T.Vector3(m, ly - 0.1, lz + 0.5).applyMatrix4(new T.Matrix4().makeRotationY(s.turn).setPosition(s.x, 0, s.z))
      lamps.push({ x: w.x, y: w.y, z: w.z, size: 3.4 })
    }
  })
}

function buildPylon(kit: Kit, x: number, z: number) {
  const turn = Math.atan2(52.5 - x, -z)
  kit.local(x, 0, z, turn, () => {
    kit.column(0, 0, 0, 33, 0.75, 0.34, 8, 0x8b918d, { ao: [0.4, 0.8] })
    kit.box(-3.6, 3.6, 32, 37.4, -0.25, 0.1, 0x59615d, { ao: [0.7, 0.7] }, 'u')
    for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) {
      const cx = -2.95 + i * 1.18, cy = 32.75 + r * 1.28
      kit.quad([cx - 0.44, cy - 0.42, 0.14], [cx + 0.44, cy - 0.42, 0.14], [cx + 0.44, cy + 0.42, 0.14], [cx - 0.44, cy + 0.42, 0.14], 0xffffff, { layer: Layer.lamp })
    }
  })
  lamps.push({ x: x + Math.sin(turn) * 0.6, y: 34.7, z: z + Math.cos(turn) * 0.6, size: 17 })
}

function buildDugout(kit: Kit, x: number, hex: number) {
  kit.local(x, 0, -39.3, 0, () => {
    kit.box(-4.2, 4.2, 0, 0.1, -0.8, 0.85, concrete, { layer: Layer.concrete }, 'ub')
    kit.quad([-4.2, 0.1, -0.75], [4.2, 0.1, -0.75], [4.2, 1.95, -0.75], [-4.2, 1.95, -0.75], 0x2a3a34, { ao: [0.5, 0.8] })
    kit.box(-4.3, 4.3, 1.95, 2.05, -0.85, 0.75, 0xe9e3d4, {}, '')
    for (const s of [-4.2, 4.2]) kit.box(s - 0.05, s + 0.05, 0.1, 1.95, -0.75, 0.6, 0x55605b, { ao: [0.6, 1] }, 'ut')
    for (let i = 0; i < 9; i++) {
      const c = -3.6 + i * 0.9
      kit.box(c - 0.27, c + 0.27, 0.35, 0.5, -0.55, -0.05, hex, { ao: [0.6, 1] }, 'b')
      kit.box(c - 0.27, c + 0.27, 0.5, 1.2, -0.62, -0.5, hex, { ao: [0.7, 1] }, 'ub')
    }
  })
}

// The five reserves per team share a single draw. Each row is rendered
// directly from their rig and club strip by tools/player-stills.mjs.
function fillDugouts(parent: T.Object3D) {
  const u = stadiumUniforms
  const g = personCard()
  const seats = []
  for (let side = 0; side < 2; side++) {
    const order = side ? [4, 1, 3, 2, 0] : [1, 3, 0, 4, 2]
    for (let n = 0; n < 5; n++)
      seats.push((side ? 64 : 41) + (n - 2) * .9, order[n], side, .43 + n * 2.37 + side * 5.4)
  }
  g.setAttribute('seat', new T.InstancedBufferAttribute(new Float32Array(seats), 4))
  g.instanceCount = seats.length / 4
  const people = lateTexture('./world/touchline.webp', [0, 0, 0, 0])
  const material = new T.ShaderMaterial({
    ...softCutout(),
    uniforms: { ...air, people, clubs: u.clubs, available: u.available, softEdges, motion: u.motion,
      scorer: u.scoringClubSide, response: u.ledGoal },
    vertexShader: `
      attribute vec4 seat;
      uniform vec2 clubs, available;
      uniform float time, motion, scorer, response;
      varying vec2 vUv;
      varying float vAway, light;
      void main(){
        float mask = mix(available.x, available.y, seat.z);
        if (mod(floor(mask / exp2(seat.y)), 2.) < .5) {
          gl_Position = vec4(2., 2., 2., 1.);
          return;
        }
        float club = mix(clubs.x, clubs.y, seat.z);
        float clap = scorer * (1. - 2. * seat.z) > 0. ? step(.18 + .64 * fract(seat.w), response) : 0.;
        vec2 t = position.xy;
        float sway = sin(2.86 * time + seat.w) * motion;
        float lean = sin(time + seat.w * 2.) * .031;
        vec3 p = vec3(seat.x + t.x * 1.086, t.y * 1.76 - .055, -39.18);
        p.z += (1. - smoothstep(0., .4, t.y)) * .185 + t.y * lean * motion;
        p.y += (.011 + .022 * clap) * sway * smoothstep(.38, 1., t.y);
        vUv = vec2((seat.y + 6. * clap + .5 + t.x * .98) / 12., (club + .99 - t.y * .98) / 6.);
        light = (.28 + .28 * smoothstep(.12, .72, t.y)) * (1. + .055 * sin(seat.w));
        vec4 v = viewMatrix * vec4(p, 1.);
        vAway = length(v.xyz);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform sampler2D people;
      varying vec2 vUv;
      varying float vAway, light;
      ${airGlsl}
      ${outlineGlsl}
      void main(){
        vec4 c = texture2D(people, vUv);
        float a = outline(c.a);
        gl_FragColor = vec4(throughAir(c.rgb * light, vAway), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const bench = new T.Mesh(g, material)
  bench.name = 'Substitutes'
  bench.frustumCulled = false
  bench.matrixAutoUpdate = false
  parent.add(bench)
}

// --------------------------------------------------------- boards and glow

const boardLong = 16

/** One strip per design, chosen by the existing stadium uniforms. Resolve
 * the vector art once, well before any change of score or fixture. */
function boardArt() {
  const width = mobileGpu || modestGpu ? 1024 : 2048
  const { ctx: c, tex } = canvas(width, 9 * width / 16)
  tex.name = 'Night boards'
  tex.userData.advertiser = storeName
  tex.flipY = false
  const k = c.canvas.width / 2048
  const palette = ['#56c2e0', '#f2b82e', '#e23b2e', '#3e9c5c', '#7a4fa3', '#3f86c4']
  const triangles = (x: number, y: number, n: number, size: number) => {
    for (let i = 0; i < n; i++) for (let r = 0; r < 2; r++) {
      c.fillStyle = palette[(i * 5 + r * 3) % 6]
      const up = (i + r) % 2, a = x + i * size * 0.5, b = y + r * size
      c.beginPath()
      c.moveTo(a, b + (up ? size : 0))
      c.lineTo(a + size, b + (up ? size : 0))
      c.lineTo(a + size / 2, b + (up ? 0 : size))
      c.fill()
    }
  }
  const draw = (mark?: HTMLImageElement, badges: HTMLImageElement[] = []) => {
    c.setTransform(k, 0, 0, k, 0, 0)
    c.fillStyle = '#0f1b17'
    c.fillRect(0, 0, 2048, 256)
    c.textBaseline = 'alphabetic'
    for (let i = 0; i < 2; i++) {
      const x = i * 1024
      if (mark) c.drawImage(mark, x + 70, 32, 560, 64)
      triangles(x + 700, 24, 8, 40)
      c.fillStyle = i ? '#0d3b2a' : '#f4efe4'
      c.fillRect(x + 900, 0, 124, 128)
      c.fillStyle = i ? '#f4efe4' : '#0d3b2a'
      c.font = "800 62px Archivo, 'Segoe UI', sans-serif"
      c.textAlign = 'center'
      c.fillText('92', x + 962, 86)
    }
    c.font = "850 104px Archivo, 'Segoe UI', sans-serif"
    for (let i = 0; i < 4; i++) {
      c.fillStyle = '#ffffff'
      c.fillText('GOAL', 180 + i * 512, 229)
      c.fillStyle = '#808080'
      c.beginPath()
      c.moveTo(370 + i * 512, 256)
      c.lineTo(434 + i * 512, 128)
      c.lineTo(498 + i * 512, 256)
      c.fill()
    }
    const ridge = [0, 23, 51, 44, 69, 60, 105, 72, 82, 56, 41, 63, 34, 30, 19, 11, 0]
    teams.forEach(({ name, tagline, primary, secondary, ink }, i) => {
      const y = 256 + i * 128
      c.save()
      c.translate(0, y)
      c.fillStyle = '#0c1c20'
      c.fillRect(0, 0, 2048, 128)
      // Dark ridge behind the supporters' name. The alternating chevrons
      // echo the painted end of Shaheen Ground.
      for (let j = 0; j < 3; j++) {
        c.globalAlpha = .16
        c.fillStyle = ink === primary ? secondary : primary
        c.beginPath()
        ridge.forEach((v, r) => c.lineTo(1024 + j * 336 + r * 22, 128 - v))
        c.fill()
        c.globalAlpha = 1
      }
      c.fillStyle = primary
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(900, 0)
      c.lineTo(977, 64)
      c.lineTo(900, 128)
      c.lineTo(0, 128)
      c.fill()
      for (const x of [915, 971]) {
        c.fillStyle = x === 915 ? secondary : primary
        c.beginPath()
        for (const [dx, dy] of [[0, 0], [36, 0], [113, 64], [36, 128], [0, 128], [77, 64]])
          c.lineTo(x + dx, dy)
        c.fill()
      }
      c.textAlign = 'center'
      c.fillStyle = ink
      c.font = "900 97px Archivo, 'Segoe UI', sans-serif"
      c.fillText(name.toUpperCase(), 517, 100, 663)
      c.fillStyle = '#fbf7e8'
      c.font = "800 77px Archivo, 'Segoe UI', sans-serif"
      c.fillText(tagline.toUpperCase(), 1564, 92, 849)
      if (badges[i]) c.drawImage(badges[i], 42, 9, 100, 110)
      c.restore()
    })
    c.save()
    c.translate(0, 1024)
    paintStore(c)
    c.restore()
    tex.needsUpdate = true
  }
  draw()
  tex.wrapS = T.RepeatWrapping
  tex.anisotropy = 4
  const vector = async (svg: string) => {
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await img.decode()
    return img
  }
  void counted(async () => {
    const [mark, badges] = await Promise.all([
      vector(wordmark.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="128" preserveAspectRatio="xMinYMid meet" ').replace('<path d=', '<path fill="#f4efe4" d=')),
      Promise.all(teams.map((_, i) => vector(crest(i).replace('<svg ', '<svg width="200" height="220" ')))),
      document.fonts?.load('800 62px Archivo'),
    ])
    draw(mark, badges)
  }).catch(() => draw())
  return tex
}

function buildBoards(parent: T.Object3D) {
  const pos: number[] = [], uv: number[] = [], index: number[] = []
  let run = 0
  const board = (x0: number, z0: number, x1: number, z1: number) => {
    const i = pos.length / 3, long = Math.hypot(x1 - x0, z1 - z0)
    pos.push(x0, 0.03, z0, x1, 0.03, z1, x1, 0.98, z1, x0, 0.98, z0)
    // Complete signs between the corners and either side of the tunnel.
    const panels = Math.max(1, Math.round(long / boardLong))
    uv.push(run, 0, run + panels, 0, run + panels, 1, run, 1)
    index.push(i, i + 1, i + 2, i, i + 2, i + 3)
    run += panels
  }
  // Left to right as seen from the pitch, with a gap for the players.
  board(-6.5, -40.7, 49.4, -40.7)
  board(55.6, -40.7, 111.5, -40.7)
  board(114, -37.5, 114, 37.5)
  board(111.5, 39.6, -6.5, 39.6)
  board(-9, 37.5, -9, -37.5)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  const u = stadiumUniforms
  still(new T.Mesh(g, new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { ...air, art: { value: boardArt() }, ledScroll: u.ledScroll, ledGoal: u.ledGoal, clubs: u.clubs, scoringPrimary: u.scoringPrimary, scoringSecondary: u.scoringSecondary },
    vertexShader: `
      varying vec2 vUv; varying float vAway;
      void main() {
        vUv = uv;
        vec4 view = viewMatrix * vec4(position, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform sampler2D art; uniform float ledScroll, ledGoal;
      uniform vec2 clubs;
      uniform vec3 scoringPrimary, scoringSecondary;
      varying vec2 vUv; varying float vAway;
      ${airGlsl}
      void main() {
        // Across the entire bank a soft sweep moves between the club
        // names. The high-contrast goal band takes priority for either side.
        float turn = mod(ledScroll * 2., 4.);
        float panel = floor(turn);
        float from = panel < .5 ? 8. : panel < 1.5 ? 2. + clubs.x : panel < 2.5 ? 0. : 2. + clubs.y;
        float to = panel < .5 ? 2. + clubs.x : panel < 1.5 ? 0. : panel < 2.5 ? 2. + clubs.y : 8.;
        float wipe = smoothstep(.86, .96, fract(turn) - .04 * fract(vUv.x));
        float row = .968 - .936 * vUv.y;
        float scroll = vUv.x + ledScroll * .5;
        vec3 c = texture2D(art, vec2(from > 7.5 ? vUv.x : scroll, (row + from) / 9.)).rgb;
        if (wipe > .0) c = mix(c, texture2D(art, vec2(to > 7.5 ? vUv.x : scroll, (row + to) / 9.)).rgb, wipe);
        // The goal band is a mask: background, triangles and letters.
        if (ledGoal > .05) {
          float mask = texture2D(art, vec2(scroll, (row + 1.) / 9.)).g;
          vec3 party = mix(scoringPrimary * .42, mix(scoringSecondary, vec3(1., .98, .92), smoothstep(.4, .9, mask)), smoothstep(.05, .2, mask));
          c = mix(c, party, smoothstep(.05, .61, ledGoal));
        }
        // The pixels only resolve on a close sideline camera.
        vec2 led = vUv * vec2(608., 36.);
        float coverage = 1. - smoothstep(.26, .56, max(fwidth(led.x), fwidth(led.y)));
        c *= .93 + coverage * (.07 - .22 * smoothstep(.31, .49, length(fract(led) - .5)));
        // A thin pale cap finishes the board.
        c = mix(c, vec3(.55), step(.955, vUv.y));
        gl_FragColor = vec4(gl_FrontFacing ? throughAir(c, vAway) : vec3(.012), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })), parent).name = 'Perimeter boards'
}

function buildGlow(parent: T.Object3D) {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.setAttribute('lamp', new T.InstancedBufferAttribute(new Float32Array(lamps.flatMap((l) => [l.x, l.y, l.z, l.size])), 4))
  g.instanceCount = lamps.length
  const mesh = still(new T.Mesh(g, new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { mist: air.mist },
    vertexShader: `
      attribute vec4 lamp; uniform float mist;
      varying vec2 vUv; varying float vFade;
      void main() {
        vUv = position.xy;
        vec4 view = viewMatrix * vec4(lamp.xyz, 1.);
        // Step in front of the steel that carries the lamp.
        view.xyz *= 1. - min(.3, 4.5 / max(-view.z, 1.));
        view.xy += position.xy * lamp.w * (1. + .9 * mist);
        vFade = smoothstep(4., 18., -view.z);
        gl_Position = vFade < .01 ? vec4(0., 0., 2., 1.) : projectionMatrix * view;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vFade; uniform float mist;
      void main() {
        float d = length(vUv);
        if (d > 1.) discard;
        float a = (1. - d) * (1. - d);
        gl_FragColor = vec4(vec3(.82, .9, 1.) * (a * a * .52 + a * sqrt(a) * (.08 + .10 * mist)) * vFade, 1.);
      }`,
  })), parent)
  mesh.name = 'Lamp glow'
  mesh.frustumCulled = false
  mesh.renderOrder = 61
}

/** Where the two scoreboards hang: open corners on the far side. */
export const screens = [
  { x: -9.5, y: 9.4, z: -44.5 },
  { x: 114.5, y: 9.4, z: -44.5 },
]
export const screenSize = [8.4, 3.15] as const

export function buildNightStadium(parent: T.Object3D) {
  const kit = new Kit()
  stands.forEach((s, i) => {
    buildStand(kit, s)
    // The people who work beside the pitch share the draw of the main stand.
    fillStand(s, parent, 4100 + i * 77, i === 0 && posed ? touchline : undefined)
  })
  buildSupporters(parent, false)
  for (const x of [-21, 126]) for (const z of [-54, 54]) buildPylon(kit, x, z)
  buildDugout(kit, 41, 0x2f8a63)
  buildDugout(kit, 64, 0x8b918d)
  fillDugouts(parent)
  for (const { x, y, z } of screens) {
    const turn = Math.atan2(52.5 - x, -z), [w, h] = screenSize
    kit.local(x, y, z, turn, () => {
      kit.box(-w / 2 - 0.22, w / 2 + 0.22, -h / 2 - 0.22, h / 2 + 0.22, -0.7, -0.02, ink, { ao: [0.8, 1] }, '')
      for (const px of [-w * 0.32, w * 0.32]) kit.box(px - 0.16, px + 0.16, -y, -h / 2, -0.6, -0.28, steel, { ao: [0.4, 0.8] }, 'ut')
    })
  }
  // Dark track around the grass, then the forecourt out to the haze.
  const track = (x: number, z: number) => mixHex(0x4b5350, 0x39403d, 0.5 + 0.5 * Math.sin(x * 0.4 + z * 0.3))
  const shade = (x: number, z: number) => 1 - 0.75 * T.MathUtils.smoothstep(Math.max(Math.abs(x - 52.5) - 62, Math.abs(z) - 40), 0, 8)
  const ring = (x0: number, x1: number, z: number, X0: number, X1: number, Z: number, step: number) => {
    kit.ground(X0, X1, -Z, -z, -0.012, step, track, Layer.concrete, shade)
    kit.ground(X0, X1, z, Z, -0.012, step, track, Layer.concrete, shade)
    kit.ground(X0, x0, -z, z, -0.012, step, track, Layer.concrete, shade)
    kit.ground(x1, X1, -z, z, -0.012, step, track, Layer.concrete, shade)
  }
  ring(-7.5, 112.5, 37.5, -13.5, 118.5, 45.5, 6)
  ring(-13.5, 118.5, 45.5, -133.5, 238.5, 165.5, 40)
  kit.build(parent, 'Night stadium', 'night')
  buildBoards(parent)
  buildGlow(parent)
}

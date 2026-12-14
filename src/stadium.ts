import * as T from 'three'
import { matchNight, scene, mesh, canvas, loader, camera, box, detail } from './stage'
import { clamp } from './play'
let seed = 74731
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const TAU = 2 * Math.PI
const crowd = loader.load('./crowd.webp')
crowd.colorSpace = T.SRGBColorSpace
crowd.wrapS = T.MirroredRepeatWrapping
crowd.anisotropy = 2
const crowdRoar = { value: 0 }
const crowdClock = { value: 0 }
const crowdMotion = { value: 1 }
const reduced =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
function stands(material: T.MeshBasicMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = crowdClock
    shader.uniforms.roar = crowdRoar
    shader.uniforms.motion = crowdMotion
    shader.uniforms.matchNight = matchNight
    shader.vertexShader =
      'uniform float seconds, roar, motion; uniform bool matchNight; attribute vec2 rowData; varying vec3 vWorld; varying vec2 vRow;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vWorld = position;
        vRow = rowData;
        float rowPhase = rowData.x * 2.37;
        if (matchNight) {
          float ang = atan(position.z, position.x - 52.5);
          float top = rowData.y;
          float bay = floor(ang * 5. + rowData.x * .18);
          float energy = .65 + .35 * sin(bay * 2.13 + rowPhase * .35);
          float wave = sin(seconds * (1.8 + .35 * energy) + ang * 4. + rowPhase * .45);
          float swell = smoothstep(.2, .92, sin(seconds * .42 + ang * 2. + floor(rowData.x / 12.) * 1.1));
          float chant = .5 + .5 * sin(seconds * 4.1 + rowPhase * .8 + ang * 2.);
          float ambient = motion * top * energy * (.028 * wave + .024 * chant * swell);
          float surge = roar * mix(.22, 1., top) * (.16 + .13 * sin(9.8 * seconds + rowPhase + ang * 3.));
          transformed.y += ambient + surge;
          float sway = motion * top * (.016 + .022 * roar) * cos(seconds * 1.65 + rowPhase * .6 + ang * 6.);
          transformed.x -= sin(ang) * sway;
          transformed.z += cos(ang) * sway;
        } else {
          transformed.y += roar * (.2 + .12 * sin(11. * seconds + rowPhase));
        }
      `,
      )
    shader.fragmentShader =
      'uniform bool matchNight; uniform float seconds, roar, motion; varying vec3 vWorld; varying vec2 vRow;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec2 seat = vMapUv;
      float depth = gl_FragCoord.z / gl_FragCoord.w;
      if (matchNight) {
        float rowId = floor(vRow.x + .5);
        float tier = floor(rowId / 12.);
        float inTier = mod(rowId, 12.) / 11.;
        float rowSlice = mod(rowId, 6.) / 6.;
        float top = vRow.y;
        float uScaled = seat.x * 24. + rowId * 3.17;
        float uCell = floor(uScaled);
        float uFrac = smoothstep(.18, .82, fract(uScaled));
        float h0 = fract(sin(uCell * 91.61 + rowId * 17.31) * 1729.69);
        float h1 = fract(sin((uCell + 1.) * 91.61 + rowId * 17.31) * 1729.69);
        float fanId = mix(h0, h1, uFrac);
        float j0 = fract(sin(uCell * 43.17 + rowId * 29.53) * 2941.3);
        float j1 = fract(sin((uCell + 1.) * 43.17 + rowId * 29.53) * 2941.3);
        float fanId2 = mix(j0, j1, uFrac);
        float ang = atan(vWorld.z, vWorld.x - 52.5);
        float cluster = .5 + .5 * sin(seat.x * 3.1 + rowId * 1.7 + sin(ang * 7.));
        float lively = smoothstep(.26, .84, fanId * .65 + cluster * .35);
        float phase = fanId * 6.2831 + rowId * 1.9 + ang * 3.;
        float bobAmp = motion * (.0028 * lively + .0068 * roar);
        float swayAmp = motion * (.0018 * lively + .0022 * roar);
        seat.y = clamp(
          seat.y + sin(seconds * (2.1 + fanId * 1.9) + phase) * bobAmp * mix(.25, 1., top),
          rowSlice + .004,
          rowSlice + .162
        );
        seat.x += cos(seconds * (1.5 + fanId2 * 1.1) + phase) * swayAmp * mix(.3, 1., top);
        float bias = 1.25 + .55 * smoothstep(26., 115., depth);
        vec4 fans = textureGrad(map, seat, dFdx(vMapUv) * exp2(bias), dFdy(vMapUv) * exp2(bias));
        float lum = dot(fans.rgb, vec3(.299, .587, .114));
        // Lift dark midtones while softly compressing bright white coats so foreground players hold focus.
        vec3 crowdRgb = mix(fans.rgb, sqrt(max(fans.rgb, vec3(.0004))) * .48, .3);
        crowdRgb /= 1. + .55 * crowdRgb;
        // Seat dark fabrics in cool stadium night light while keeping skin & light clothing natural.
        crowdRgb *= mix(vec3(.78, .9, 1.15), vec3(1.04, 1.01, .96), smoothstep(.05, .34, lum));
        float endSplit = smoothstep(-.45, .45, cos(ang));
        vec3 homeAccent = mix(vec3(.68, .89, 1.38), vec3(1.22, 1.08, .78), smoothstep(.6, .9, fanId2));
        vec3 awayAccent = mix(vec3(1.3, .75, .76), vec3(1.2, 1.04, .75), smoothstep(.56, .88, fanId2));
        vec3 neutralTint = mix(vec3(.84, .92, 1.14), vec3(1.1, .96, .85), fanId);
        vec3 sectionAccent = mix(awayAccent, homeAccent, endSplit);
        float kitMask = smoothstep(.42, .82, fanId2 * .68 + cluster * .32) * (.32 + .34 * smoothstep(.07, .32, lum));
        crowdRgb *= mix(neutralTint, sectionAccent, kitMask);
        float headLight = mix(.7, 1.34, top);
        float floodPool = .85 + .15 * cos(ang * 4. + .55) + .06 * cos(ang * 12.);
        float tierBalance = mix(.92, 1.34, step(.5, tier)) * mix(.96, 1.12, tier / 3.);
        float dim = mix(.56, .38, smoothstep(18., 135., depth)) * (.88 + .22 * fanId);
        float bounceMask = .22 + 1.35 * lum;
        vec3 spill = vec3(.004, .008, .017) * exp(-inTier * 3.6) * (.45 + .55 * top) * bounceMask;
        vec3 rimGlow = vec3(.0038, .0068, .0135) * smoothstep(.55, 1., top) * (.45 + .55 * floodPool) * bounceMask;
        diffuseColor.rgb = diffuseColor.rgb * crowdRgb * (dim * headLight * floodPool * tierBalance) + spill + rimGlow;
      } else {
        float seed = dot(floor(seat * vec2(33., 6.)), vec2(91.61, 11.713));
        float n = fract(sin(seed) * 1729.69);
        float jump = smoothstep(.75, 1.2, seconds);
        seat.y += sin(seconds * (2.2 + n * 2.) + seed) * (.0018 + .006 * jump);
        seat.x += .0025 * cos(seconds * 1.8 + seed);
        float bias = 1.55 + smoothstep(20., 85., depth);
        vec4 fans = textureGrad(map, seat, dFdx(vMapUv) * exp2(bias), dFdy(vMapUv) * exp2(bias));
        float dim = mix(.45, .19, smoothstep(13., 86., depth)) * (.86 + n * .21);
        diffuseColor.rgb *= fans.rgb * dim * mix(vec3(.79, .9, 1.16), vec3(1.1, .9, .77), n);
      }
    `,
      )
  }
  return material
}
const led = canvas(1024, 64)
const c = led.ctx
c.fillStyle = '#121f4f'
c.fillRect(0, 0, 1024, 64)
for (let i = 0; i < 24; i++) {
  c.fillStyle = ['#173fa7', '#385bc9', '#5f88e5', '#e4ebfc', '#acc5ed', '#264fbf'][i % 6]
  c.beginPath()
  const x = i * 43
  c.moveTo(x, 0)
  c.lineTo(x + 13, 0)
  c.lineTo(x - 23, 64)
  c.lineTo(x - 36, 64)
  c.fill()
}
led.tex.wrapS = T.RepeatWrapping
// Rounded four-sided bowl, with UV distance measured along each tier.
// One indexed mesh per surface type, including all 48 moving rows.
function batch() {
  return {
    pts: [] as number[],
    uv: [] as number[],
    ids: [] as number[],
    col: [] as number[],
    phase: [] as number[],
  }
}
const masonry = batch(),
  ribbon = batch(),
  fans = batch()
let rowIndex = 0
const N = 240
function rim(i: number, d: number, y: number) {
  const a = (TAU * i) / N,
    dx = Math.sin(a),
    dz = Math.cos(a)
  const r = (Math.abs(dx) ** 6 + Math.abs(dz) ** 6) ** (-1 / 6)
  return new T.Vector3(52.5 + (63 + d) * dx * r, y, (44 + d) * dz * r)
}
function band(
  d: number,
  y: number,
  d2: number,
  y2: number,
  color: number,
  map?: T.Texture,
  tile = 20,
  offset = 0,
  v0 = 0,
  v1 = 1,
) {
  const { pts, uv, ids, col, phase } = map === crowd ? fans : map ? ribbon : masonry
  const tint = new T.Color(color)
  const rowId = map === crowd ? rowIndex++ : 0
  const first = pts.length / 3
  let u = offset
  for (let i = 0; i <= N; i++) {
    const a = rim(i, d, y),
      b = rim(i, d2, y2)
    if (i) u += a.distanceTo(rim(i - 1, d, y)) / tile
    pts.push(...a.toArray(), ...b.toArray())
    uv.push(u, v0, u, v1)
    const f = map === crowd ? 0.68 + 0.24 * Math.cos(i * 0.46) + 0.08 * Math.cos(i * 1.3) : 1
    col.push(tint.r * f, tint.g * f, tint.b * f, tint.r * f * 0.78, tint.g * f * 0.81, tint.b * f * 0.83)
    if (map === crowd) phase.push(rowId, 0, rowId, 1)
    const k = first + i * 2
    if (i) ids.push(k - 2, k - 1, k, k - 1, k + 1, k)
  }
}
function finish({ pts, uv, ids, col, phase }: ReturnType<typeof batch>, map?: T.Texture) {
  const g = new T.BufferGeometry()
  if (phase.length) g.setAttribute('rowData', new T.Float32BufferAttribute(phase, 2))
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.setIndex(ids)
  const material = new T.MeshBasicMaterial({
    map: map ?? null,
    vertexColors: true,
    side: T.DoubleSide,
  })
  mesh(g, map === crowd ? stands(material) : material)
  pts.length = uv.length = ids.length = col.length = phase.length = 0
}
band(-4, -0.35, 0, 1.6, 0x101721)
band(-3.4, 0, -3.4, 0.97, 0xffffff, led.tex, 19)
band(-3.4, 0.97, -3.38, 1.06, 0xe6edff)
band(0, 1, 0, 2.1, 0x334254)
for (const [i, h] of [2, 12.8, 24.5, 37].entries()) {
  const d = i * 10
  for (let row = 0; row < 12; row++) {
    const r = d + row * 1.08,
      y = h + row * 0.725
    const v = row % 6
    band(
      r,
      y - 0.32,
      r + 0.42,
      y + 1.12,
      i === 0 ? 0xcaccd7 : 0x9fa6b5,
      crowd,
      20 + i * 1.5,
      0.37 * i + 0.287 * row + 0.11 * Math.sin(row * 8),
      v / 6,
      (v + 1) / 6,
    )
    band(r + 0.42, y + 1.12, r + 1.09, y + 0.39, 0x111827)
  }
  band(d + 13, h + 8.7, d + 13, h + 13.5, 0x0e1625)
  band(d + 13, h + 9.6, d + 8, h + 9.9, 0x223147)
  band(d + 8, h + 9.9, d + 8, h + 10.85, 0x546498, led.tex, 17)
  band(d + 8, h + 10.85, d + 8, h + 11, 0xd6e2ff)
  band(d + 8, h + 11, d + 11, h + 12.55, 0x243147)
}
band(43, 46, 6, 40, 0x182034)
band(6, 40, 6, 41, 0x94a3b9)
// Recessed fascia, roof lip and a thin amber trim beneath the floodlights.
band(6, 39.72, 6, 40, 0x32435e)
band(6, 39.62, 6, 39.72, 0xffca72)
for (const [i, h] of [2, 12.8, 24.5, 37].entries()) {
  band(i * 10 + 7.96, h + 9.76, i * 10 + 7.96, h + 9.9, 0x8baee8)
}
finish(masonry)
finish(ribbon, led.tex)
finish(fans, crowd)
const rails: number[] = [],
  railColors: number[] = []
const aisleCol = new T.Color(0x334157),
  trussCol = new T.Color(0x708095)
for (let i = 0; i < N; i += 4) {
  for (let j = 0; j < 4; j++) {
    const h = [2, 12.8, 24.5, 37][j]
    rails.push(...rim(i, j * 10 - 0.1, h).toArray(), ...rim(i, j * 10 + 12.9, h + 8.8).toArray())
    railColors.push(aisleCol.r, aisleCol.g, aisleCol.b, aisleCol.r, aisleCol.g, aisleCol.b)
  }
  rails.push(
    ...rim(i, 6, 40).toArray(),
    ...rim(i + 2, 42, 45).toArray(),
    ...rim(i + 2, 42, 45).toArray(),
    ...rim(i + 4, 6, 40).toArray(),
  )
  for (let k = 0; k < 4; k++) railColors.push(trussCol.r, trussCol.g, trussCol.b)
}
const rg = new T.BufferGeometry()
rg.setAttribute('position', new T.Float32BufferAttribute(rails, 3))
rg.setAttribute('color', new T.Float32BufferAttribute(railColors, 3))
scene.add(new T.LineSegments(rg, new T.LineBasicMaterial({ vertexColors: true })))
const glow = canvas(128, 128),
  gradient = glow.ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
gradient.addColorStop(0, '#ffffff')
gradient.addColorStop(0.11, '#ecfaffb0')
gradient.addColorStop(0.4, '#99baff2e')
gradient.addColorStop(1, '#769fff00')
glow.ctx.fillStyle = gradient
glow.ctx.fillRect(0, 0, 128, 128)
const haloMaterial = new T.MeshBasicMaterial({
  map: glow.tex,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  fog: false,
})
// All floodlight halos face the camera in one additive draw.
haloMaterial.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <project_vertex>',
    `
    vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
    mvPosition.xy += position.xy;
    gl_Position = projectionMatrix * mvPosition;
  `,
  )
}
const halos = new T.InstancedMesh(new T.PlaneGeometry(31, 19), haloMaterial, N / 6)
scene.add(halos)
const bulbs: number[] = [],
  flashes: number[] = []
for (let i = 0; i < N; i += 6) {
  const pos = rim(i, 6, 39.4)
  halos.setMatrixAt(i / 6, new T.Matrix4().makeTranslation(pos))
  for (let z = 0; z < 3; z++)
    for (let k = -5; k <= 5; k++) bulbs.push(...rim(i + k * 0.22, 6, 38.7 + z * 0.62).toArray())
}
const flashCount = 1450
const flashColors: number[] = [],
  flashKind: number[] = []
const flashTint = new T.Color()
for (let i = 0; i < flashCount; i++) {
  const j = Math.floor(rnd() * 4),
    f = rnd(),
    angle = rnd() * N
  const p = rim(angle, j * 10 + f * 12.6 - 0.15, [2, 12.8, 24.5, 37][j] + 8.7 * f + 0.28)
  flashes.push(...p.toArray())
  const kind = rnd()
  flashKind.push(kind)
  if (kind < 0.48) {
    flashTint.setHex([0xffe5b8, 0xfff2d8, 0xffd9a0][Math.floor(rnd() * 3)])
  } else if (kind < 0.85) {
    flashTint.setHex(rnd() < 0.5 ? 0xf2f7ff : 0xd6e8ff)
  } else {
    const home = p.x > 52.5
    flashTint.setHex(home ? (rnd() < 0.55 ? 0x8bc2ff : 0xffd786) : rnd() < 0.55 ? 0xffa992 : 0xffd786)
  }
  flashColors.push(flashTint.r, flashTint.g, flashTint.b)
}
const twinkle = new T.PointsMaterial({
  color: 0xffffff,
  vertexColors: true,
  map: glow.tex,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
})
twinkle.onBeforeCompile = (shader) => {
  shader.uniforms.seconds = crowdClock
  shader.uniforms.roar = crowdRoar
  shader.uniforms.motion = crowdMotion
  shader.uniforms.matchNight = matchNight
  shader.vertexShader =
    'uniform float seconds, roar, motion; uniform bool matchNight; attribute float kind; varying float vGlow;\n' +
    shader.vertexShader
      .replace(
        '#include <project_vertex>',
        `
    float phase = dot(position, vec3(3.1, 7.3, 2.8));
    if (matchNight) {
      transformed.y += motion * .055 * sin(seconds * (2.2 + .6 * kind) + phase);
    } else {
      transformed.y += .085 * sin(seconds * 3. + phase);
    }
    #include <project_vertex>`,
      )
      .replace(
        '#include <fog_vertex>',
        `
    if (matchNight) {
      float t = seconds * motion;
      float farFade = smoothstep(24., 56., -mvPosition.z);
      if (kind < .48) {
        float breath = pow(.5 + .5 * cos(t * (.75 + .45 * sin(phase)) + phase), 3.);
        gl_PointSize *= .82 + .58 * breath + .28 * roar;
        vGlow = (.62 + .48 * breath + .32 * roar) * mix(.38, 1., farFade);
      } else if (kind < .85) {
        float pop = pow(.5 + .5 * cos(t * (1.35 + .85 * sin(phase)) + phase), 16.);
        gl_PointSize *= .38 + 2.2 * pop * (1. + .42 * roar);
        vGlow = (.1 + 1.65 * pop * (1. + .4 * roar)) * mix(.45, 1., farFade);
      } else {
        float shimmer = pow(.5 + .5 * cos(t * (1.05 + .5 * cos(phase)) + phase), 5.);
        gl_PointSize *= .76 + .68 * shimmer + .3 * roar;
        vGlow = (.48 + .52 * shimmer + .28 * roar) * mix(.38, 1., farFade);
      }
    } else {
      gl_PointSize *= .34 + 1.91 * pow(.5 + .5 * cos(seconds * (1.7 + .73 * sin(phase)) + phase), 7.);
      vGlow = 1.;
    }
    #include <fog_vertex>`,
      )
  shader.fragmentShader =
    'uniform bool matchNight; varying float vGlow;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      if (matchNight) {
        diffuseColor.rgb *= vGlow;
      } else {
        diffuseColor.rgb = vec3(.546, .738, 1.);
      }
    `,
    )
}
let flashGeo!: T.BufferGeometry
for (const a of [bulbs, flashes]) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(a, 3))
  if (a === flashes) {
    g.setAttribute('color', new T.Float32BufferAttribute(flashColors, 3))
    g.setAttribute('kind', new T.Float32BufferAttribute(flashKind, 1))
    flashGeo = g
  }
  scene.add(
    new T.Points(
      g,
      a === flashes
        ? twinkle
        : new T.PointsMaterial({
            map: glow.tex,
            size: a === bulbs ? 2.95 : 0.43,
            depthWrite: false,
            blending: T.AdditiveBlending,
            transparent: true,
            fog: false,
          }),
    ),
  )
}
const bladeCount = 42000
const blades = new Float32Array(bladeCount * 9)
const colors = new Uint8Array(bladeCount * 9)
for (let i = 0; i < bladeCount; i++) {
  const x = rnd() * 24 - 12,
    z = rnd() * 24 - 12,
    y = 0.012 + rnd() * 0.024
  const lean = 0.42 - y * 19
  blades.set([x, 0, z, x + 0.006, 0, z + 0.004, x + lean * 0.04, y, z - 0.005], 9 * i)
  colors.set([9, 23, 4, 10, 27, 5, 18, 39 + rnd() * 21, 11], 9 * i)
}
const bg = new T.BufferGeometry()
bg.setAttribute('position', new T.BufferAttribute(blades, 3))
bg.setAttribute('color', new T.BufferAttribute(colors, 3, true))
export const lawn = mesh(bg, new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true }))
for (let x of [0, 105])
  for (let z of [-34, 34]) {
    box(x, 0.76, z, 0.034, 1.52, 0.034, 0xffffff)
    box(x, 0.139e1, z, 0.29, 0.22, 0.01, 0xfbc645)
  }
// Subdivide all four net panels, allowing tension to spread from the impact.
const strands: number[] = []
function grid(o: number[], a: number[], b: number[], m: number, n: number) {
  const push = (i: number, j: number) =>
    strands.push(...o.map((x, k) => x + (a[k] * i) / m + (b[k] * j) / n))
  for (let i = 0; i <= m; i++)
    for (let j = 0; j <= n; j++) {
      if (i < m) {
        push(i, j)
        push(i + 1, j)
      }
      if (j < n) {
        push(i, j)
        push(i, j + 1)
      }
    }
}
grid([106.8, 0, -3.66], [0, 2.44, 0], [0, 0, 7.32], 19, 55)
for (const z of [-3.66, 3.66]) grid([105, 0, z], [1.8, 0, 0], [0, 2.44, 0], 14, 19)
grid([105, 2.44, -3.66], [1.8, 0, 0], [0, 0, 7.32], 14, 55)
const ng = new T.BufferGeometry(),
  attr = new T.Float32BufferAttribute(strands, 3)
attr.setUsage(T.DynamicDrawUsage)
ng.setAttribute('position', attr)
let netMoving = false
const forward = new T.Vector3()
export const net = new T.LineSegments(
  ng,
  new T.LineBasicMaterial({ color: 0xf7fcff, opacity: 0.44, transparent: true, depthWrite: false }),
)
scene.add(net)
for (const z of [3.74, -3.74]) box(107.16, 1.44, z, 0.055, 2.88, 0.055, 0x8b99ad)
const response = new Float32Array(strands.length / 3)
for (let i = 0; i < response.length; i++) {
  const x = attr.getX(i),
    y = attr.getY(i),
    z = attr.getZ(i)
  response[i] =
    clamp((x - 105) / 1.8) *
    Math.exp(-1.55 * ((y - 0.91) ** 2 + (z + 3.05) ** 2)) *
    Math.min(1, 1.9 * y, 1.8 * (3.66 + z))
}
export type NetHit = { age: number; y: number; z: number; depth: number }
export function stadium(t: number, hit?: NetHit) {
  const filmMode = !matchNight.value
  const roar = hit ? clamp(hit.age * 3) : filmMode ? clamp((t - 0.76) * 3) : 0
  crowdClock.value = t
  crowdMotion.value = reduced.matches ? 0 : 1
  twinkle.size = (filmMode ? 0.51 : 0.56) + roar * 0.34
  crowdRoar.value = roar
  flashGeo.setDrawRange(0, detail.value === 0 ? 820 : flashCount)
  const h = filmMode ? Math.max(0, t - 0.758) : 0,
    deflect = 0.98 * Math.sin(h * 15) * Math.exp(-h * 5.7)
  const moving = hit ? hit.age >= 0 && (hit.age < 2 || Math.abs(hit.depth) > 0.0001) : h > 0 && h < 2
  if (moving || netMoving) {
    netMoving = moving
    for (let i = 0; i < response.length; i++) {
      const x = strands[i * 3],
        y = strands[i * 3 + 1],
        z = strands[i * 3 + 2]
      if (hit && moving) {
        const r = Math.hypot(y - hit.y, z - hit.z)
        const pulse = Math.max(0, hit.age - 0.075 * r)
        const ripple = 0.145 * Math.sin(pulse * 32) * Math.exp(-3.6 * pulse - 0.92 * r)
        attr.setX(
          i,
          x +
            clamp((x - 105) / 1.8) *
              clamp(Math.min(y, 3.66 - Math.abs(z)) * 4) *
              (hit.depth * Math.exp(-1.6 * r * r) + ripple),
        )
      } else attr.setX(i, x + (hit || !moving ? 0 : response[i] * deflect))
    }
    attr.needsUpdate = true
  }
  camera.getWorldDirection(forward)
  lawn.position.set(
    Math.round((camera.position.x + forward.x * 7) / 24) * 24,
    0,
    Math.round((camera.position.z + forward.z * 7) / 24) * 24,
  )
  bg.setDrawRange(0, (detail.value === 2 ? bladeCount : 20000) * 3)
  lawn.visible = !hit && camera.position.y < 6
  net.material.opacity = camera.position.x > 105 ? 0.115 : hit ? 0.19 : 0.34
}

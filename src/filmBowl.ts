import * as T from 'three'
import { canvas, loader, mesh } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

// The four-tier bowl of the film page. Matches never build it.

let seed = 74731
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const TAU = 2 * Math.PI
const N = 240
const tiers = [2, 12.8, 24.5, 37]

// Rounded four-sided rim, i in 0..N around it and d metres behind the first row.
function rim(i: number, d: number, y: number) {
  const a = (TAU * i) / N,
    dx = Math.sin(a),
    dz = Math.cos(a)
  const r = (Math.abs(dx) ** 6 + Math.abs(dz) ** 6) ** (-1 / 6)
  return new T.Vector3(52.5 + (63 + d) * dx * r, y, (44 + d) * dz * r)
}

function stands(material: T.MeshBasicMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = stadiumUniforms.time
    shader.uniforms.roar = stadiumUniforms.roar
    shader.vertexShader =
      'uniform float seconds, roar; attribute vec2 rowData;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        transformed.y += roar * (0.2 + 0.12 * sin(11.0 * seconds + rowData.x * 2.37));
      `,
      )
    shader.fragmentShader =
      'uniform float seconds;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        vec2 seat = vMapUv;
        float depth = gl_FragCoord.z / gl_FragCoord.w;
        float seed = dot(floor(seat * vec2(33.0, 6.0)), vec2(91.61, 11.713));
        float n = fract(sin(seed) * 1729.69);
        float jump = smoothstep(0.75, 1.2, seconds);
        seat.y += sin(seconds * (2.2 + n * 2.0) + seed) * (0.0018 + 0.006 * jump);
        seat.x += 0.0025 * cos(seconds * 1.8 + seed);
        float bias = 1.55 + smoothstep(20.0, 85.0, depth);
        vec4 fans = textureGrad(map, seat, dFdx(vMapUv) * exp2(bias), dFdy(vMapUv) * exp2(bias));
        float dim = mix(0.45, 0.19, smoothstep(13.0, 86.0, depth)) * (0.86 + n * 0.21);
        diffuseColor.rgb *= fans.rgb * dim * mix(vec3(0.79, 0.9, 1.16), vec3(1.1, 0.9, 0.77), n);
      `,
      )
  }
  return material
}

function batch() {
  return { pts: [] as number[], uv: [] as number[], ids: [] as number[], col: [] as number[], phase: [] as number[] }
}

/** Builds the bowl and returns its camera flashes, whose size follows the noise. */
export function buildFilmBowl(parent: T.Object3D) {
  const crowd = loader.load('./crowd.webp')
  crowd.colorSpace = T.SRGBColorSpace
  crowd.wrapS = T.MirroredRepeatWrapping
  crowd.anisotropy = 2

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

  const masonry = batch(), ribbon = batch(), fans = batch()
  let rowIndex = 0
  function band(d: number, y: number, d2: number, y2: number, color: number, map?: T.Texture, tile = 20, offset = 0, v0 = 0, v1 = 1) {
    const { pts, uv, ids, col, phase } = map === crowd ? fans : map ? ribbon : masonry
    const tint = new T.Color(color)
    const rowId = map === crowd ? rowIndex++ : 0
    const first = pts.length / 3
    let u = offset
    for (let i = 0; i <= N; i++) {
      const a = rim(i, d, y), b = rim(i, d2, y2)
      if (i) u += a.distanceTo(rim(i - 1, d, y)) / tile
      pts.push(...a.toArray(), ...b.toArray())
      uv.push(u, v0, u, v1)
      const f = map === crowd ? 0.68 + 0.24 * Math.cos(i * 0.46) + 0.08 * Math.cos(i * 1.3) : 1
      col.push(tint.r * f, tint.g * f, tint.b * f, tint.r * f * 0.78, tint.g * f * 0.81, tint.b * f * 0.83)
      if (map) phase.push(rowId, 0, rowId, 1)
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
    const material = new T.MeshBasicMaterial({ map: map ?? null, vertexColors: true, side: T.DoubleSide })
    mesh(g, map === crowd ? stands(material) : material, 0, 0, 0, parent)
  }

  band(-4, -0.35, 0, 1.6, 0x101721)
  band(-3.4, 0, -3.4, 0.97, 0xffffff, led.tex, 19)
  band(-3.4, 0.97, -3.38, 1.06, 0xe6edff)
  band(0, 1, 0, 2.1, 0x334254)
  for (const [i, h] of tiers.entries()) {
    const d = i * 10
    for (let row = 0; row < 12; row++) {
      const r = d + row * 1.08, y = h + row * 0.725, v = row % 6
      band(r, y - 0.32, r + 0.42, y + 1.12, i === 0 ? 0xcaccd7 : 0x9fa6b5, crowd, 20 + i * 1.5, 0.37 * i + 0.287 * row + 0.11 * Math.sin(row * 8), v / 6, (v + 1) / 6)
      band(r + 0.42, y + 1.12, r + 1.09, y + 0.39, 0x111827)
    }
    band(d + 13, h + 8.7, d + 13, h + 13.5, 0x0e1625)
    band(d + 13, h + 9.6, d + 8, h + 9.9, 0x223147)
    band(d + 8, h + 9.9, d + 8, h + 10.85, 0x546498, led.tex, 17)
    band(d + 8, h + 10.85, d + 8, h + 11, 0xd6e2ff)
    band(d + 8, h + 11, d + 11, h + 12.55, 0x243147)
    band(d + 7.96, h + 9.76, d + 7.96, h + 9.9, 0x8baee8)
  }
  band(43, 46, 6, 40, 0x182034)
  band(6, 40, 6, 41, 0x94a3b9)
  band(6, 39.72, 6, 40, 0x32435e)
  band(6, 39.62, 6, 39.72, 0xffca72)
  finish(masonry)
  finish(ribbon, led.tex)
  finish(fans, crowd)

  const rails: number[] = [], railColors: number[] = []
  const aisle = new T.Color(0x334157), truss = new T.Color(0x708095)
  for (let i = 0; i < N; i += 4) {
    tiers.forEach((h, j) => {
      rails.push(...rim(i, j * 10 - 0.1, h).toArray(), ...rim(i, j * 10 + 12.9, h + 8.8).toArray())
      railColors.push(...aisle.toArray(), ...aisle.toArray())
    })
    rails.push(...rim(i, 6, 40).toArray(), ...rim(i + 2, 42, 45).toArray(), ...rim(i + 2, 42, 45).toArray(), ...rim(i + 4, 6, 40).toArray())
    for (let k = 0; k < 4; k++) railColors.push(...truss.toArray())
  }
  const rg = new T.BufferGeometry()
  rg.setAttribute('position', new T.Float32BufferAttribute(rails, 3))
  rg.setAttribute('color', new T.Float32BufferAttribute(railColors, 3))
  parent.add(new T.LineSegments(rg, new T.LineBasicMaterial({ vertexColors: true })))

  const glow = canvas(128, 128), gradient = glow.ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, '#ffffff')
  gradient.addColorStop(0.11, '#ecfaffb0')
  gradient.addColorStop(0.4, '#99baff2e')
  gradient.addColorStop(1, '#769fff00')
  glow.ctx.fillStyle = gradient
  glow.ctx.fillRect(0, 0, 128, 128)
  const soft = { map: glow.tex, transparent: true, depthWrite: false, blending: T.AdditiveBlending } as const
  const halo = new T.MeshBasicMaterial({ ...soft, fog: false })
  halo.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
      mvPosition.xy += position.xy;
      gl_Position = projectionMatrix * mvPosition;
    `,
    )
  }
  const halos = new T.InstancedMesh(new T.PlaneGeometry(31, 19), halo, N / 6)
  halos.frustumCulled = false
  parent.add(halos)
  const bulbs: number[] = [], flashes: number[] = []
  for (let i = 0; i < N; i += 6) {
    halos.setMatrixAt(i / 6, new T.Matrix4().makeTranslation(rim(i, 6, 39.4)))
    for (let z = 0; z < 3; z++)
      for (let k = -5; k <= 5; k++) bulbs.push(...rim(i + k * 0.22, 6, 38.7 + z * 0.62).toArray())
  }
  for (let i = 0; i < 1450; i++) {
    const j = Math.floor(rnd() * 4), f = rnd(), angle = rnd() * N
    flashes.push(...rim(angle, j * 10 + f * 12.6 - 0.15, tiers[j] + 8.7 * f + 0.28).toArray())
  }
  const twinkle = new T.PointsMaterial({ ...soft, color: 0x8bbcff })
  twinkle.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = stadiumUniforms.time
    shader.vertexShader =
      'uniform float seconds;\n' +
      shader.vertexShader
        .replace(
          '#include <project_vertex>',
          `
          float phase = dot(position, vec3(3.1, 7.3, 2.8));
          transformed.y += 0.085 * sin(seconds * 3.0 + phase);
          #include <project_vertex>`,
        )
        .replace(
          '#include <fog_vertex>',
          `
          gl_PointSize *= 0.34 + 1.91 * pow(0.5 + 0.5 * cos(seconds * (1.7 + 0.73 * sin(phase)) + phase), 7.0);
          #include <fog_vertex>`,
        )
  }
  for (const [list, material] of [
    [bulbs, new T.PointsMaterial({ ...soft, size: 2.95, fog: false })],
    [flashes, twinkle],
  ] as const) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(list, 3))
    parent.add(new T.Points(g, material))
  }
  return twinkle
}

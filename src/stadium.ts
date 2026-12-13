import * as T from 'three'
import { matchNight, scene, mesh, canvas, loader, camera, box } from './stage'
import { clamp } from './play'
let seed = 74731
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const TAU = 2 * Math.PI
const crowd = loader.load('./crowd.webp')
crowd.colorSpace = T.SRGBColorSpace
crowd.wrapS = T.MirroredRepeatWrapping
crowd.anisotropy = 2
const crowdClock = { value: 0 }
function stands(material: T.MeshBasicMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = crowdClock
    shader.uniforms.matchNight = matchNight
    shader.fragmentShader =
      'uniform bool matchNight; uniform float seconds;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec2 seat=vMapUv;
      float seed=dot(floor(seat*vec2(33.,6.)),vec2(91.61,11.713));
      float n=fract(sin(seed)*1729.69);
      if(matchNight){
        seed=sin(seat.x*101.+seat.y*36.)*2.+cos(seat.x*237.-seat.y*14.);
        n=.5+.5*sin(seed);
      }
      float depth=gl_FragCoord.z/gl_FragCoord.w;
      float jump=smoothstep(.75,1.2,seconds);
      seat.y+=sin(seconds*(2.2+n*2.)+seed)*(.0018+.006*jump);
      seat.x+=.0025*cos(seconds*1.8+seed);
      float bias=(matchNight?2.45:1.55)+smoothstep(20.,85.,depth);
      vec4 fans=textureGrad(map,seat,dFdx(vMapUv)*exp2(bias),dFdy(vMapUv)*exp2(bias));
      float dim=mix(.45,.19,smoothstep(13.,86.,depth))*(.86+n*.21);
      diffuseColor.rgb*=fans.rgb*dim*mix(vec3(.79,.9,1.16),vec3(1.1,.9,.77),n);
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
const terraces: T.Mesh[] = []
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
  const pts: number[] = [],
    uv: number[] = [],
    ids: number[] = [],
    col: number[] = []
  let u = offset
  for (let i = 0; i <= N; i++) {
    const a = rim(i, d, y),
      b = rim(i, d2, y2)
    if (i) u += a.distanceTo(rim(i - 1, d, y)) / tile
    pts.push(...a.toArray(), ...b.toArray())
    uv.push(u, v0, u, v1)
    const f = map === crowd ? 0.68 + 0.24 * Math.cos(i * 0.46) + 0.08 * Math.cos(i * 1.3) : 1
    col.push(f, f, f, f * 0.78, f * 0.81, f * 0.83)
    const k = i * 2
    if (i) ids.push(k - 2, k - 1, k, k - 1, k + 1, k)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.setIndex(ids)
  const material = new T.MeshBasicMaterial({
    map: map ?? null,
    vertexColors: true,
    color,
    side: T.DoubleSide,
  })
  return mesh(g, map === crowd ? stands(material) : material)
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
    terraces.push(
      band(
        r,
        y - 0.32,
        r + 0.25,
        y + 1.1,
        i === 0 ? 0xcaccd7 : 0x9fa6b5,
        crowd,
        20 + i * 1.5,
        0.37 * i + 0.287 * row + 0.11 * Math.sin(row * 8),
        v / 6,
        (v + 1) / 6,
      ),
    )
    band(r + 0.25, y + 1.1, r + 1.09, y + 0.39, 0x182134)
  }
  band(d + 13, h + 8.7, d + 13, h + 13.5, 0x0e1625)
  band(d + 13, h + 9.6, d + 8, h + 9.9, 0x223147)
  band(d + 8, h + 9.9, d + 8, h + 10.85, 0x546498, led.tex, 17)
  band(d + 8, h + 10.85, d + 8, h + 11, 0xd6e2ff)
  band(d + 8, h + 11, d + 11, h + 12.55, 0x243147)
}
band(43, 46, 6, 40, 0x182034)
band(6, 40, 6, 41, 0x94a3b9)
const rails: number[] = []
for (let i = 0; i < N; i += 4) {
  for (let j = 0; j < 4; j++) {
    const h = [2, 12.8, 24.5, 37][j]
    rails.push(...rim(i, j * 10 - 0.1, h).toArray(), ...rim(i, j * 10 + 12.9, h + 8.8).toArray())
  }
  rails.push(
    ...rim(i, 6, 40).toArray(),
    ...rim(i + 2, 42, 45).toArray(),
    ...rim(i + 2, 42, 45).toArray(),
    ...rim(i + 4, 6, 40).toArray(),
  )
}
const rg = new T.BufferGeometry()
rg.setAttribute('position', new T.Float32BufferAttribute(rails, 3))
scene.add(new T.LineSegments(rg, new T.LineBasicMaterial({ color: 0x708095 })))
const glow = canvas(128, 128),
  gradient = glow.ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
gradient.addColorStop(0, '#ffffff')
gradient.addColorStop(0.11, '#ecfaffb0')
gradient.addColorStop(0.4, '#99baff2e')
gradient.addColorStop(1, '#769fff00')
glow.ctx.fillStyle = gradient
glow.ctx.fillRect(0, 0, 128, 128)
const lightSprite = new T.SpriteMaterial({
  map: glow.tex,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  fog: false,
})
const bulbs: number[] = [],
  flashes: number[] = []
for (let i = 0; i < N; i += 6) {
  const pos = rim(i, 6, 39.4)
  const sprite = new T.Sprite(lightSprite)
  sprite.position.copy(pos)
  sprite.scale.set(31, 19, 1)
  scene.add(sprite)
  for (let z = 0; z < 3; z++)
    for (let k = -5; k <= 5; k++) bulbs.push(...rim(i + k * 0.22, 6, 38.7 + z * 0.62).toArray())
}
for (let i = 0; i < 1450; i++) {
  const j = Math.floor(rnd() * 4),
    f = rnd()
  flashes.push(
    ...rim(rnd() * N, j * 10 + f * 13 - 0.2, [2, 12.8, 24.5, 37][j] + 8.7 * f + 0.12).toArray(),
  )
}
const twinkle = new T.PointsMaterial({
  color: 0xc3dfff,
  map: glow.tex,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
})
twinkle.onBeforeCompile = (shader) => {
  shader.uniforms.seconds = crowdClock
  shader.vertexShader =
    'uniform float seconds;\n' +
    shader.vertexShader
      .replace(
        '#include <project_vertex>',
        `
    float phase=dot(position,vec3(3.1,7.3,2.8));
    transformed.y+=.085*sin(seconds*3.+phase);
    #include <project_vertex>`,
      )
      .replace(
        '#include <fog_vertex>',
        `
    gl_PointSize*=.34+1.91*pow(.5+.5*cos(seconds*(1.7+.73*sin(phase))+phase),7.);
    #include <fog_vertex>`,
      )
}
for (const a of [bulbs, flashes]) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(a, 3))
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
const blades: number[] = [],
  colors: number[] = []
for (let i = 0; i < 51000; i++) {
  const x = rnd() * 24 - 12,
    z = rnd() * 24 - 12,
    y = 0.012 + rnd() * 0.024
  blades.push(x, 0, z, x + 0.006, 0, z + 0.004, x - 0.01, y, z - 0.005)
  colors.push(0.042, 0.135, 0.026, 0.043, 0.139, 0.023, 0.053, 0.114 + rnd() * 0.035, 0.041)
}
const bg = new T.BufferGeometry()
bg.setAttribute('position', new T.Float32BufferAttribute(blades, 3))
bg.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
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
ng.setAttribute('position', attr)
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
  const roar = hit ? clamp(hit.age * 3) : clamp((t - 0.76) * 3)
  crowdClock.value = t
  twinkle.size = 0.51 + roar * 0.33
  terraces.forEach((row, i) => {
    row.position.y = roar * (0.2 + 0.12 * Math.sin(11 * t + i * 2.37))
  })
  const h = Math.max(0, t - 0.758),
    deflect = 0.98 * Math.sin(h * 15) * Math.exp(-h * 5.7)
  for (let i = 0; i < response.length; i++) {
    const x = strands[i * 3],
      y = strands[i * 3 + 1],
      z = strands[i * 3 + 2]
    if (hit && hit.age >= 0) {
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
    } else attr.setX(i, x + (hit ? 0 : response[i] * deflect))
  }
  attr.needsUpdate = true
  const forward = camera.getWorldDirection(new T.Vector3())
  lawn.position.set(
    Math.round((camera.position.x + forward.x * 7) / 24) * 24,
    0,
    Math.round((camera.position.z + forward.z * 7) / 24) * 24,
  )
  lawn.visible = !hit && camera.position.y < 6
  net.material.opacity = camera.position.x > 105 ? 0.115 : hit ? 0.19 : 0.34
}

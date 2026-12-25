import * as T from 'three'
import { teams } from './clubs'
import { crest } from './crests'
import { counted } from './looks'
import { air, airGlsl, makeRandom } from './skarduKit'
import { canvas, mobileGpu, modestGpu } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

// Wind, drape and folds were solved once in tools/gpu/valley/terraces.py.
// Each sample holds the local position and lighting of one vertex. The first
// sample repeats at the end of the row, for filtering across the loop.
const across = 25, down = 16, samples = 96, variants = 4
const patterns = 3
const donors = new Set<T.Mesh>()
let material: T.ShaderMaterial | undefined

function standards() {
  // One sheet holds all six clubs, so an away fixture or a change of kit
  // only swaps the row numbers in the stadium uniforms.
  const w = mobileGpu ? 192 : 320, h = w * 5 / 8
  const { tex, ctx: c } = canvas(w * patterns, h * teams.length)
  tex.anisotropy = 2
  tex.flipY = false
  tex.name = 'Club standards'
  teams.forEach(({ primary, secondary, ink }, i) => {
    for (let design = 0; design < patterns; design++) {
      c.save()
      c.translate(w * design, h * i)
      c.scale(w / 320, h / 200)
      c.beginPath()
      c.rect(0, 0, 320, 200)
      c.clip()
      c.fillStyle = primary
      c.fillRect(0, 0, 320, 200)
      c.fillStyle = secondary
      if (!design) {
        c.fillRect(0, 0, 320, 30)
        c.fillRect(0, 170, 320, 30)
        for (const y of [37, 157]) c.fillRect(0, y, 320, 6)
      } else if (design === 1) {
        // Alternating pennants mirror the painted triangles on the terrace.
        for (const sign of [-1, 1]) {
          c.save()
          c.translate(160, 100)
          c.scale(sign, 1)
          for (let j = 0; j < 3; j++) {
            c.beginPath()
            const x = 160 - j * 40
            c.moveTo(x, -100)
            c.lineTo(x - 66, 0)
            c.lineTo(x, 100)
            c.lineTo(x + 24, 100)
            c.lineTo(x - 42, 0)
            c.lineTo(x + 24, -100)
            c.fill()
          }
          c.restore()
        }
      } else {
        for (let j = 0; j < 8; j++)
          for (let r = j % 2; r < 5; r += 2) c.fillRect(40 * j, 40 * r, 40, 40)
      }
      c.beginPath()
      c.arc(160, 100, 74, 0, Math.PI * 2)
      c.fillStyle = primary
      c.fill()
      c.strokeStyle = ink
      c.lineWidth = 4
      c.stroke()
      // Double-stitched edge and hoist.
      c.strokeStyle = 'rgba(12,13,15,.5)'
      c.lineWidth = 3
      c.strokeRect(6, 5, 308, 190)
      c.strokeStyle = 'rgba(250,246,229,.55)'
      c.lineWidth = 1.7
      c.strokeRect(9, 8, 302, 184)
      c.restore()
    }
    void counted(async () => {
      const art = new Image()
      const svg = crest(i).replace('<svg ', '<svg width="200" height="220" ')
      art.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await art.decode()
      for (let design = 0; design < patterns; design++)
        c.drawImage(art, (design + .5) * w - h * .31, (i + .159) * h, h * .62, h * .682)
      tex.needsUpdate = true
    }).catch(() => { /* The colours and stitched patterns work by themselves. */ })
  })
  return tex
}

function fabric() {
  if (material) return material
  const u = stadiumUniforms
  const sheet = { value: null as T.DataTexture | null }
  void counted(async () => {
    const response = await fetch('./world/supporters.bin')
    if (!response.ok) throw new Error('Supporter motion unavailable')
    const data = new Uint16Array(await response.arrayBuffer())
    const width = across * down, height = (samples + 1) * variants
    if (data.length !== width * height * 4) throw new Error('Incomplete supporter motion')
    const map = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType)
    map.name = 'Supporter cloth motion'
    map.minFilter = map.magFilter = T.LinearFilter
    map.needsUpdate = true
    sheet.value = map
    for (const mesh of donors) mesh.visible = true
  }).catch((error) => console.warn('Supporter flags skipped', error))
  material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      ...air, clubs: u.clubs, motion: u.motion, roar: u.roar, wave: u.goalWave,
      end: u.celebrationEnd, scoring: u.scoringClubSide, scarf: u.walkoutScarf,
      surge: u.surge, wind: u.windStrength, sheet, emblems: { value: standards() },
    },
    vertexShader: `
      attribute vec4 supporter;
      attribute vec4 cloth;
      uniform float time, motion, roar, wave, end, scoring, scarf, wind, surge;
      uniform vec2 clubs;
      uniform vec3 sun, sky;
      uniform sampler2D sheet;
      varying vec2 vBadge;
      varying vec3 vLight;
      varying float vPole, vDistance;
      void main() {
        float team = supporter.w;
        float phase = cloth.x;
        float t = time * motion;
        float delay = .10 + .0055 * abs(supporter.x - (end > 0. ? 105. : 0.));
        float reach = smoothstep(delay, delay + .34, wave / 2.55) * roar;
        float yes = max(scoring * team, 0.);
        float cheer = max(reach * yes, scarf * .71);
        float slump = reach * (1. - yes);
        float angle = phase + t * (1.95 + .29 * phase);
        float flagTime = fract(phase * .92 + t * (.191 + .067 * fract(phase * 8.1)));
        // Keep the gust phase continuous even when the score changes.
        vec4 pose = texture2D(sheet, vec2((position.z + .5) / ${across * down}.,
          (cloth.y * ${samples + 1}. + .5 + flagTime * ${samples}.) / ${(samples + 1) * variants}.));
        float size = cloth.w;
        float hoist = 1.07 + 1.24 * size;
        float lean = (.04 + .085 * wind) * sin(angle) + motion * (.38 * cheer * sin(angle * 1.94) - .15 * slump);
        float yaw = cloth.z + .14 * sin(angle * .81) + .38 * cheer * motion * sin(angle);
        vec2 axis = vec2(cos(yaw), sin(yaw));
        vec2 normal = vec2(-axis.y, axis.x);
        bool pole = position.z < 0.;
        vec3 p = pole ? vec3(position.x, position.y * hoist - .28 * (1. - position.y), 0.)
                      : pose.xyz * size + vec3(0., hoist, 0.);
        p.xy = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * p.xy;
        vec3 spot = supporter.xyz;
        spot.y += motion * (.092 * sin(angle * 1.5) + .47 * cheer - .27 * slump + .09 * surge);
        vec3 world = spot;
        world.xz += axis * p.x + normal * p.z;
        world.y += p.y;
        // Hide the nearest poles if the broadcast gantry passes through a block.
        if (length(cameraPosition - supporter.xyz) < 3.5) world = supporter.xyz;
        float design = floor(fract(phase * 3.31) * ${patterns}.);
        float teamIndex = team > 0. ? clubs.x : clubs.y;
        vBadge = (vec2(design, teamIndex) + position.xy * .96 + .02) / vec2(${patterns}., ${teams.length}.);
        vLight = (sky + sun * .59) * (pole ? .86 : pose.w * .87);
        vPole = pole ? 1. : 0.;
        vDistance = length(world - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D emblems;
      varying vec2 vBadge;
      varying vec3 vLight;
      varying float vPole, vDistance;
      ${airGlsl}
      void main() {
        vec3 paint = mix(texture2D(emblems, vBadge).rgb, vec3(.56,.5,.38), vPole);
        gl_FragColor = vec4(throughAir(paint * vLight, vDistance), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  return material
}

// Select the nearest actual seat, including when an economy crowd has gaps.
// Use the same supporters' sections as the crowd, independent of attack direction.
export function buildSupporters(parent: T.Object3D, local: boolean) {
  const seats: number[] = []
  parent.traverse(o => {
    if (!(o instanceof T.Mesh) || !/crowd/i.test(o.name)) return
    const { spot, pose, fan, dye } = o.geometry.attributes
    if (!spot) return
    for (let i = 0; i < spot.count; i++) {
      if (local) {
        if (spot.getY(i) < .15 || (dye.getW(i) * 255 > 3.5) || pose.getY(i) > 3.5) continue
      } else if (fan.getY(i) === 3) continue
      const x = spot.getX(i)
      const visitor = local ? x < 34.2 : fan.getY(i) === 2 || fan.getY(i) === 4
      seats.push(x, spot.getY(i), spot.getZ(i), visitor ? -1 : 1)
    }
  })
  const random = makeRandom(local ? 8493 : 8109)
  const locations: number[] = [], cloth: number[] = []
  function choose(x: number, z: number, end = false) {
    let closest = 2.4 ** 2, ix = -1
    for (let j = 0; j < seats.length; j += 4) {
      const d = (x - seats[j]) ** 2 + (z - seats[j + 2]) ** 2
      if (d < closest) {
        closest = d
        ix = j
      }
    }
    if (ix < 0) return
    locations.push(seats[ix] + .17, seats[ix + 1] + .96, seats[ix + 2] + (z < 0 ? .12 : -.12), seats[ix + 3])
    const yaw = (end ? 1.42 : .16) + .44 * (random() - .5)
    cloth.push(random() * 6.28, Math.floor(random() * variants), yaw, .72 + random() * (local ? .386 : .49))
  }
  if (local) {
    // Leave the horse, monument, gate and the lettering on the plateau visible.
    for (const x of [5, 10, 14, 23, 26.5, 31, 39, 46, 58, 62, 69, 77, 85, 88.7, 96, 100])
      choose(x, -39 - 3 * random())
    for (const x of [12, 24, 29, 41, 76, 95]) choose(x, -46 - random() * 3)
    for (const x of [1, 14, 20, 29, 43, 51, 68, 78, 88, 98]) choose(x, 39 + random() * 7)
    for (const z of [-32, -22, -15, -8, 4, 11, 22, 32]) {
      choose(-9.45, z, true)
      choose(117.7, z + random() * 4, true)
    }
  } else {
    for (const side of [-1, 1]) {
      for (const x of [-4, 2, 13, 18.8, 25, 33, 39, 45, 55, 62, 71, 76, 80, 88, 94, 101, 109])
        choose(x, side * (43.6 + random() * 9))
      for (const z of [-35, -29, -21, -17, -9, -6, 1, 7, 11, 19, 22, 28, 34])
        choose(52.5 + side * (66 + random() * 8), z, true)
    }
  }
  if (locations.length === 0) return
  const g = new T.InstancedBufferGeometry()
  const vertices: number[] = [], triangles: number[] = []
  // The rolling folds vary fastest along the fly. Keep more columns
  // than rows, sampling evenly from the 24 × 15 simulated quads.
  const cols = mobileGpu ? 8 : !local || modestGpu ? 12 : 24
  const rows = local && !mobileGpu ? 5 : 3
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = i / cols, v = j / rows
    vertices.push(u, v, Math.round(u * (across - 1)) + across * Math.round(v * (down - 1)))
    if (!i || !j) continue
    const a = (j - 1) * (cols + 1) + i - 1, b = a + cols + 1
    triangles.push(a, b, a + 1, a + 1, b, b + 1)
  }
  // The pole shares its holder's exact rotation and the same instanced draw.
  const k = vertices.length / 3
  vertices.push(-.02, 0, -1, .02, 0, -1, -.02, 1.035, -1, .02, 1.035, -1)
  triangles.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
  g.setIndex(triangles)
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('supporter', new T.InstancedBufferAttribute(new Float32Array(locations), 4))
  g.setAttribute('cloth', new T.InstancedBufferAttribute(new Float32Array(cloth), 4))
  g.instanceCount = locations.length / 4
  const program = fabric()
  const flags = new T.Mesh(g, program)
  flags.name = 'Supporter flags'
  flags.frustumCulled = false
  flags.visible = Boolean(program.uniforms.sheet.value)
  flags.matrixAutoUpdate = false
  donors.add(flags)
  parent.add(flags)
}

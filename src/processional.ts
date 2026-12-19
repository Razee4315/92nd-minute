import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { canvas, mesh, scene } from './stage'
import { stadiumMood, stadiumUniforms } from './stadiumAtmosphere'

// The retractable canopy ends just outside the touchline. Batch the ribs,
// illuminated panels and inlaid floor markings into one vertex-coloured mesh.
export const canopy = new T.Group()
canopy.position.set(52.5, 0, -40.48)
canopy.visible = false
scene.add(canopy)
const parts: T.BoxGeometry[] = []
function panel(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  hex: number,
  brightness = 1,
) {
  const g = new T.BoxGeometry(w, h, d).translate(x, y, z)
  const c = new T.Color(hex).multiplyScalar(brightness)
  const colors = new T.Float32BufferAttribute(new Float32Array(72), 3)
  for (let i = 0; i < 24; i++) colors.setXYZ(i, c.r, c.g, c.b)
  g.setAttribute('color', colors)
  parts.push(g)
}
panel(0, 1.6, 0, 5.4, 3.2, 0.04, 0x050918)
for (let i = 0; i < 4; i++) {
  // Receding trim breaks up the blank end wall behind the procession.
  const width = 2.16 - i * 0.19
  const height = 2.73 - i * 0.14
  const glow = 0.32 ** (i + 1)
  panel(0, height, 0.03, width * 2, 0.027, 0.01, 0x92dcff, glow)
  for (const s of [-1, 1])
    panel(s * width, height / 2, 0.03, 0.027, height, 0.01, 0x92dcff, glow)
}
panel(0, 3.16, 3, 5.5, 0.32, 6, 0x0c1532)
for (const s of [-1, 1]) {
  panel(s * 2.62, 1.5, 3, 0.18, 3, 6, 0x142953)
  panel(s * 2.5, 0.39, 3, 0.1, 0.78, 6, 0x091228)
  panel(s * 2.43, 0.8, 3, 0.08, 0.045, 6, 0xffbc54, 2)
  panel(s * 2.48, 1.9, 3, 0.12, 0.09, 6, 0x609eff, 3)
  panel(s * 1.68, 3, 3, 0.14, 0.05, 6, 0xb2eaff, 5)
  panel(s * 2.1, 0.003, 3, 0.04, 0.002, 6, 0x66abff)
  for (let i = 0; i <= 5; i++) {
    const z = 0.1 + i * 1.16
    panel(s * 2.42, 1.5, z, 0.19, 3, 0.16, 0x233766)
    panel(s * 2.31, 1.5, z, 0.04, 3, 0.055, 0x92dcff, 4)
    panel(s * 1.16, 2.95, z, 2.32, 0.1, 0.16, 0x27395b)
    panel(s * 1.16, 2.89, z, 2.32, 0.025, 0.055, 0xbcefff, 4)
    panel(s * 2.44, 1.5, z + 0.09, 0.045, 3, 0.025, 0x80ceff, 4)
  }
}
mesh(mergeGeometries(parts), new T.MeshBasicMaterial({ vertexColors: true }), 0, 0, 0, canopy)
parts.length = 0
// Keep the deck above the turf but below the root and boot shadows at 5 and 8 mm.
const floor = mesh(
  new T.BoxGeometry(5.25, 0.04, 6),
  new T.MeshStandardMaterial({ color: 0x1a2542, roughness: 0.62 }),
  0,
  -0.018,
  3,
  canopy,
)
floor.receiveShadow = true
const { ctx, tex } = canvas(1024, 96)
ctx.fillStyle = '#11204a'
ctx.fillRect(0, 0, 1024, 96)
for (const s of [-1, 1]) {
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i < 3 ? '#ffce49' : '#4988ed'
    ctx.setTransform(1, 0, -0.45, 1, 512 + s * (252 + i * 30), 0)
    ctx.fillRect(0, 0, 16, 96)
  }
}
ctx.resetTransform()
ctx.fillStyle = '#fff'
ctx.font = 'italic 900 62px Arial'
ctx.textAlign = 'center'
ctx.fillText('92ND MINUTE', 512, 70)
mesh(new T.PlaneGeometry(5.5, 0.52), new T.MeshBasicMaterial({ map: tex }), 0, 3.14, 6.01, canopy)

// Only the nearest rows need silhouettes in front of the photographic bowl.
// A shared phase per spectator keeps raised hands and scarves together.
const clock = { value: 0 }
const fabric = new T.MeshBasicMaterial()
fabric.onBeforeCompile = (shader) => {
  shader.uniforms.processionClock = clock
  shader.vertexShader =
    'uniform float processionClock; attribute float seat;\n' +
    shader.vertexShader.replace(
      '#include <project_vertex>',
      `
    vec4 fan=instanceMatrix*vec4(transformed,1.);
    fan.y+=.062*sin(seat+processionClock*(2.8+sin(seat)));
    fan.x+=.048*cos(seat+2.*processionClock);
    vec4 mvPosition=modelViewMatrix*fan;
    gl_Position=projectionMatrix*mvPosition;
  `,
    )
}
const people = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), fabric, 6500)
const scarves = new T.InstancedMesh(new T.BoxGeometry(), fabric, 900)
// Per-instance scarf color role (0=homePrimary, 1=homeSecondary, 2=awayPrimary, 3=awaySecondary) and shade.
const scarfRole = new Uint8Array(900)
const scarfShade = new Float32Array(900)
let syncedClubVersion = -1
let seed = 121
const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
const pose = new T.Object3D()
const tint = new T.Color()
for (const batch of [people, scarves]) {
  batch.geometry.setAttribute(
    'seat',
    new T.InstancedBufferAttribute(new Float32Array(batch.count), 1),
  )
  batch.count = 0
  canopy.add(batch)
}
let phase = 0,
  density = 1
function shape(
  batch: T.InstancedMesh,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  angle = 0,
) {
  pose.position.set(x, y, z)
  pose.rotation.z = angle
  pose.scale.set(w, h, d)
  pose.updateMatrix()
  batch.setMatrixAt(batch.count, pose.matrix)
  const shade = (0.095 + 0.18 * random()) * density
  batch.setColorAt(batch.count, tint.setHex(color).multiplyScalar(shade))
  batch.geometry.getAttribute('seat').setX(batch.count++, phase)
  return shade
}
for (let j = 0; j < 8; j++) {
  for (let k = -82; k <= 82; k++) {
    const x = k * 0.63 + random() * 0.14,
      y = 2.4 + j * 0.725 + random() * 0.16
    const z = -2.95 - j * 1.08 - Math.pow(x / 64, 6) * 8
    phase = 100 * random()
    density = Math.min(1, (83 - Math.abs(k)) / 32, (8 - j) / 4)
    if (random() > density) continue
    const shirt = [0x293452, 0x244487, 0x933a47, 0x969eb4, 0x182033, 0x344576][
      Math.floor(random() * 6)
    ]
    const skin = [0x996651, 0xb88667, 0x634336, 0xc39781][Math.floor(random() * 4)]
    shape(people, x, y, z, 0.32, 0.47, 0.21, shirt)
    shape(people, x, y + 0.45, z, 0.151, 0.19, 0.16, skin)
    shape(people, x, y + 0.54, z - 0.025, 0.165, 0.129, 0.165, 0x241d22)
    if (random() < 0.155) {
      const angle = random() * 0.38 - 0.19
      for (const s of [-1, 1]) {
        shape(
          people,
          x + s * 0.32,
          y + 0.43 + s * 0.16 * angle,
          z + 0.07,
          0.085,
          0.41,
          0.09,
          skin,
          -s * 0.29,
        )
      }
      const alt = ((j * 31 + k * 17) & 3) === 0 ? 1 : 0
      const bodyRole = (k > 0 ? 0 : 2) + alt
      const stripeRole = bodyRole ^ 1
      const bodyIdx = scarves.count
      scarfRole[bodyIdx] = bodyRole
      scarfShade[bodyIdx] = shape(scarves, x, y + 0.8, z + 0.1, 1.04, 0.136, 0.04, 0xffffff, angle) * 1.22
      const stripeIdx = scarves.count
      scarfRole[stripeIdx] = stripeRole
      scarfShade[stripeIdx] = shape(scarves, x, y + 0.83, z + 0.125, 1.04, 0.032, 0.009, 0xffffff, angle) * 1.28
    }
  }
}

function syncScarfColors() {
  syncedClubVersion = stadiumMood.clubVersion
  const homeP = stadiumUniforms.homePrimary.value
  const homeS = stadiumUniforms.homeSecondary.value
  const awayP = stadiumUniforms.awayPrimary.value
  const awayS = stadiumUniforms.awaySecondary.value
  for (let i = 0; i < scarves.count; i++) {
    const role = scarfRole[i]
    const base = role === 0 ? homeP : role === 1 ? homeS : role === 2 ? awayP : awayS
    scarves.setColorAt(i, tint.copy(base).multiplyScalar(scarfShade[i]))
  }
  if (scarves.instanceColor) scarves.instanceColor.needsUpdate = true
}
syncScarfColors()

export function procession(time: number) {
  if (syncedClubVersion !== stadiumMood.clubVersion) syncScarfColors()
  people.visible = scarves.visible = time >= 4.6
  clock.value = time
  canopy.visible = true
}

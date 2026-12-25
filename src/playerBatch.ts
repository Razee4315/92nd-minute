import * as T from 'three'
import { camera, canvas, daylight, lights, renderer, scene, shadowFade, weather } from './stage'
import { sculpt } from './expressions'
import {
  PARAMS,
  PRINT_COLUMNS,
  PRINT_ROWS,
  RIG_WIDTH,
  faceMaterial,
  kitMaterial,
  pack,
  setRig,
  shadowMaterial,
} from './playerShaders'

/**
 * Draws the whole squad in a handful of instanced calls.
 *
 * The old path gave every player three skinned meshes with their own materials and bone
 * textures, and drew all of them again for each shadow light. That CPU work is what cooked
 * phones. Here every visible player writes one row of a shared texture, and each mesh type
 * (body, head shapes, hair, shadow, contact blobs) is submitted once.
 */
export const BONES = 81
const MAX_ROWS = 40
const PARAM_TEXELS = 9

const rig = new Float32Array(RIG_WIDTH * MAX_ROWS * 4)
const rigTexture = new T.DataTexture(rig, RIG_WIDTH, MAX_ROWS, T.RGBAFormat, T.FloatType)
rigTexture.needsUpdate = true

// One cell per player. Red holds the shorts number, green the back of the shirt.
const CELL = 256
const print = canvas(CELL * PRINT_COLUMNS, CELL * PRINT_ROWS)
print.tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
print.tex.colorSpace = T.NoColorSpace
print.ctx.fillStyle = '#000'
print.ctx.fillRect(0, 0, CELL * PRINT_COLUMNS, CELL * PRINT_ROWS)
let cells = 0
export function printCell(number: number) {
  const cell = cells++ % (PRINT_COLUMNS * PRINT_ROWS)
  const { ctx, tex } = print
  let current: string | undefined
  return {
    cell,
    setName(name: string) {
      if (name === current) return
      current = name
      ctx.save()
      ctx.translate((cell % PRINT_COLUMNS) * CELL, Math.floor(cell / PRINT_COLUMNS) * CELL)
      ctx.beginPath()
      ctx.rect(0, 0, CELL, CELL)
      ctx.clip()
      ctx.scale(CELL / 512, CELL / 512)
      ctx.textAlign = 'center'
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, 512, 512)
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = name ? '#f00' : '#fff'
      ctx.font = '800 420px Archivo, Arial, sans-serif'
      ctx.fillText(String(number), 256, 404, 470)
      if (name) {
        ctx.fillStyle = '#0f0'
        ctx.font = '750 80px Archivo, Arial, sans-serif'
        ctx.fillText(name.toUpperCase(), 256, 96, 470)
        ctx.font = '850 390px Archivo, Arial, sans-serif'
        ctx.fillText(String(number), 256, 428, 440)
      }
      ctx.restore()
      tex.needsUpdate = true
    },
  }
}
setRig(rigTexture, print.tex)

export type Actor = {
  group: T.Group
  root: T.Group
  bones: T.Bone[]
  parents: Int16Array
  inverse: Float32Array
  head: string
  /** Texels 0..8 after the matrices: packed colours and scalars (see playerShaders). */
  params: Float32Array
  morph: number[]
  blobs: { mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> }[]
}
/** The parts of a body that can lie on the ground, and how much shade each throws right under it. */
const parts = [
  { bone: '_Pelvis', strength: 0.55, width: 0.36, spread: 0.5, below: 0.75 },
  { bone: '_Spine1', strength: 0.55, width: 0.34, spread: 0.5, below: 0.75 },
  { bone: '_Head', strength: 0.4, width: 0.22, spread: 0.4, below: 0.7 },
  // A knee comes nearly this low in every stride, so only a kneeling or fallen man counts.
  { bone: '_L_Calf', strength: 0.4, width: 0.2, spread: 0.4, below: 0.35 },
  { bone: '_R_Calf', strength: 0.4, width: 0.2, spread: 0.4, below: 0.35 },
  { bone: '_L_Forearm', strength: 0.3, width: 0.18, spread: 0.4, below: 0.5 },
  { bone: '_R_Forearm', strength: 0.3, width: 0.18, spread: 0.4, below: 0.5 },
  { bone: '_L_Hand', strength: 0.3, width: 0.18, spread: 0.4, below: 0.45 },
  { bone: '_R_Hand', strength: 0.3, width: 0.18, spread: 0.4, below: 0.45 },
]
type Drawn = Actor & { lod: number; low: number[]; left: number; right: number; crown: number }
const actors: Drawn[] = []
export function addActor(actor: Actor) {
  const find = (name: string) => actor.bones.findIndex((b) => b.name === name)
  actors.push(Object.assign(actor, {
    lod: -1,
    low: parts.map((p) => find(p.bone)),
    left: find('_L_Foot'),
    right: find('_R_Foot'),
    crown: find('_Head'),
  }))
  if (actors.length > MAX_ROWS) throw new Error('Too many players for the shared rig texture')
}

type Batch = {
  mesh: T.Mesh<T.InstancedBufferGeometry, T.Material>
  rows: T.InstancedBufferAttribute
  count: number
}
function batch(geometry: T.BufferGeometry, index: T.BufferAttribute, material: T.Material, name: string): Batch {
  const g = new T.InstancedBufferGeometry()
  for (const [key, attribute] of Object.entries(geometry.attributes)) g.setAttribute(key, attribute)
  g.setIndex(index)
  const rows = new T.InstancedBufferAttribute(new Float32Array(MAX_ROWS), 1)
  rows.setUsage(T.DynamicDrawUsage)
  g.setAttribute('aRow', rows)
  g.instanceCount = 0
  const mesh = new T.Mesh(g, material)
  mesh.name = name
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.visible = false
  scene.add(mesh)
  return { mesh, rows, count: 0 }
}

// Bytes are plenty for weights and normals and halve what the vertex stage has to read.
function compact(source: T.BufferGeometry) {
  const g = new T.BufferGeometry()
  const n = source.getAttribute('position').count
  g.setAttribute('position', source.getAttribute('position'))
  g.setAttribute('uv', source.getAttribute('uv'))
  const normal = source.getAttribute('normal').array
  const normals = new Int8Array(n * 4)
  const weights = new Uint8Array(n * 4)
  const from = source.getAttribute('skinWeight').array
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) normals[i * 4 + k] = Math.round(normal[i * 3 + k] * 127)
    for (let k = 0; k < 4; k++) weights[i * 4 + k] = Math.round(from[i * 4 + k] * 255)
  }
  // Heaviest influence first, so the shader's early-outs are valid.
  const joints = Uint8Array.from(source.getAttribute('skinIndex').array)
  for (let i = 0; i < n * 4; i += 4)
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 4; b++)
        if (weights[i + b] > weights[i + a]) {
          ;[weights[i + a], weights[i + b]] = [weights[i + b], weights[i + a]]
          ;[joints[i + a], joints[i + b]] = [joints[i + b], joints[i + a]]
        }
  g.setAttribute('normal', new T.InterleavedBufferAttribute(new T.InterleavedBuffer(normals, 4), 3, 0, true))
  g.setAttribute('skinIndex', new T.BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new T.BufferAttribute(weights, 4, true))
  return g
}

const LOD_MESHES = ['m301_body', 'm001_head', 'm007_head', 'm010_head', 'm019_head', 'm021_head', 'm026_head', 'm300_head', 'm301_head']
const lods = fetch('./players/lods.bin')
  .then((r) => r.arrayBuffer())
  .then((data) => {
    const counts = new Uint32Array(data, 0, LOD_MESHES.length * 2)
    let at = counts.byteLength
    const take = (n: number) => {
      const list = new T.BufferAttribute(new Uint16Array(data, at, n), 1)
      at += n * 2
      return list
    }
    return Object.fromEntries(LOD_MESHES.map((name, i) => [name, [take(counts[i * 2]), take(counts[i * 2 + 1])]]))
  })

const bodies: Batch[] = []
const heads = new Map<string, Batch[]>()
let casters: Batch[] = []

let bodyReady: Promise<void> | undefined
export function useBody(geometry: T.BufferGeometry, cloth: T.Texture, normal: T.Texture, head: T.BufferGeometry) {
  return (bodyReady ??= lods.then((lists) => {
    const g = compact(geometry)
    const material = kitMaterial(cloth, normal)
    const [mid, far] = lists.m301_body
    for (const [i, index] of [geometry.index!, mid, far].entries())
      bodies.push(batch(g, index, material, 'players-body-' + i))
    // One silhouette mesh, body and head together, casts every player's shadow.
    const h = compact(head)
    const n = g.getAttribute('position').count
    const merged = new T.BufferGeometry()
    for (const [key, size, Type] of [
      ['position', 3, Float32Array],
      ['skinIndex', 4, Uint8Array],
      ['skinWeight', 4, Uint8Array],
    ] as const) {
      const a = g.getAttribute(key).array,
        b = h.getAttribute(key).array
      const all = new Type(a.length + b.length)
      all.set(a)
      all.set(b, a.length)
      merged.setAttribute(key, new T.BufferAttribute(all, size, key === 'skinWeight'))
    }
    casters = [0, 1].map((level) => {
      const a = lists.m301_body[level].array,
        b = lists.m301_head[level].array
      const all = new Uint16Array(a.length + b.length)
      all.set(a)
      for (let i = 0; i < b.length; i++) all[a.length + i] = b[i] + n
      const c = batch(merged, new T.BufferAttribute(all, 1), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 'players-shadow-' + level)
      c.mesh.customDepthMaterial = shadowMaterial()
      c.mesh.castShadow = true
      // Present for the shadow pass only: the main pass submits zero instances.
      c.mesh.onBeforeShadow = () => { c.mesh.geometry.instanceCount = c.count }
      c.mesh.onBeforeRender = () => { c.mesh.geometry.instanceCount = 0 }
      return c
    })
  }))
}

const headReady = new Map<string, Promise<void>>()
export function useHead(
  name: string,
  geometry: T.BufferGeometry,
  map: T.Texture,
  normal: T.Texture,
  normalScale: number,
  hairGate: number,
  upperLip: number,
) {
  if (!headReady.has(name))
    headReady.set(
      name,
      lods.then((lists) => {
        const g = compact(geometry)
        const shaped = new T.BufferGeometry()
        for (const key of ['position', 'uv', 'skinIndex', 'skinWeight']) shaped.setAttribute(key, geometry.getAttribute(key))
        const targets = sculpt(shaped, upperLip).morphAttributes.position!
        ;['aOpen', 'aSmile', 'aBrow', 'aBlink'].forEach((key, i) => g.setAttribute(key, targets[i] as T.BufferAttribute))
        const material = faceMaterial(map, normal, normalScale, hairGate)
        const [mid, far] = lists[name + '_head']
        heads.set(name, [geometry.index!, mid, far].map((index, i) => batch(g, index, material, `players-${name}-${i}`)))
      }),
    )
  return headReady.get(name)!
}

// Soft contact shadows, all in a single draw: one under the body, one per foot, one under
// whatever touches the ground in a fall, and at night the faint streaks of the other pylons.
const MAX_BLOBS = 400
const blobGeometry = new T.InstancedBufferGeometry()
{
  const quad = new T.PlaneGeometry(1, 0.6)
  blobGeometry.setIndex(quad.index)
  blobGeometry.setAttribute('position', quad.getAttribute('position'))
}
const blobPlace = new T.InstancedBufferAttribute(new Float32Array(MAX_BLOBS * 4), 4)
const blobShape = new T.InstancedBufferAttribute(new Float32Array(MAX_BLOBS * 3), 3)
blobPlace.setUsage(T.DynamicDrawUsage)
blobShape.setUsage(T.DynamicDrawUsage)
blobGeometry.setAttribute('aPlace', blobPlace)
blobGeometry.setAttribute('aShape', blobShape)
blobGeometry.instanceCount = 0
const blobs = new T.Mesh(
  blobGeometry,
  new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Darkens what lies under it, so grass stays green and earth stays brown.
    blending: T.CustomBlending,
    blendSrc: T.ZeroFactor,
    blendDst: T.SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: `
attribute vec4 aPlace; attribute vec3 aShape; varying vec2 vAt; varying float vFade, vStreak;
void main(){
  // Below zero it is a streak, which runs from the feet to the head. Below minus one it is the sun's.
  vAt=vec2(position.x,position.y/.6)*2.; vFade=abs(aPlace.w); vStreak=aPlace.w<-1.?2.:aPlace.w<0.?1.:0.;
  if(vStreak>1.5)vFade-=1.;
  vec2 p=position.xy*aShape.xy; float c=cos(aShape.z), s=sin(aShape.z);
  gl_Position=projectionMatrix*viewMatrix*vec4(aPlace.x+c*p.x-s*p.y,aPlace.y,aPlace.z-s*p.x-c*p.y,1.);
}`,
    fragmentShader: `
varying vec2 vAt; varying float vFade, vStreak;
void main(){
  float a;
  if(vStreak>1.5){
    // Legs, shoulders and a head: from across the pitch it passes for the real one.
    float t=vAt.x*.5+.5;
    float wide=mix(.34,.86,smoothstep(.12,.66,t))*(1.-.55*smoothstep(.78,.86,t));
    a=smoothstep(0.,.05,t)*(1.-smoothstep(.9,1.,t))*(1.-smoothstep(wide*.55,wide,abs(vAt.y)))*mix(1.,.8,t);
  }else if(vStreak>.5){
    // Narrow and firm at the feet, wide and lost at the head.
    float t=vAt.x*.5+.5, wide=mix(.45,1.,smoothstep(0.,.55,t));
    a=smoothstep(0.,.06,t)*(1.-smoothstep(.45,1.,t))*(1.-smoothstep(wide*.25,wide,abs(vAt.y)));
  }else{
    float r=dot(vAt,vAt); if(r>=1.)discard;
    a=pow(1.-r,2.2);
  }
  gl_FragColor=vec4(1.-a*vFade*vec3(.72,.68,.60),1.);
  // On its way straight to the screen the ground already has its final colours.
  #include <colorspace_fragment>
}`,
  }),
)
blobs.name = 'players-contact'
blobs.frustumCulled = false
blobs.matrixAutoUpdate = false
blobs.renderOrder = 1
scene.add(blobs)

const world = new Float32Array(BONES * 12)
const placed = new T.Matrix4()
const spot = new T.Vector3()

/** Pose → skin matrices, straight into the actor's row. No scene graph, no allocation. */
function writeRow(actor: Actor, row: number) {
  const { bones, parents, inverse, root, group } = actor
  group.updateWorldMatrix(true, false)
  root.updateMatrix()
  const e = placed.multiplyMatrices(group.matrixWorld, root.matrix).elements
  const base = row * RIG_WIDTH * 4
  for (let i = 0; i < BONES; i++) {
    const b = bones[i],
      q = b.quaternion,
      p = b.position,
      s = b.scale
    const x = q.x, y = q.y, z = q.z, w = q.w
    const x2 = x + x, y2 = y + y, z2 = z + z
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2
    const wx = w * x2, wy = w * y2, wz = w * z2
    const l0 = (1 - yy - zz) * s.x, l1 = (xy - wz) * s.y, l2 = (xz + wy) * s.z
    const l4 = (xy + wz) * s.x, l5 = (1 - xx - zz) * s.y, l6 = (yz - wx) * s.z
    const l8 = (xz - wy) * s.x, l9 = (yz + wx) * s.y, l10 = (1 - xx - yy) * s.z
    const o = i * 12, parent = parents[i], v = i * 12, at = base + i * 12
    for (let r = 0; r < 3; r++) {
      let a: number, c: number, d: number, t: number
      if (parent < 0) {
        a = e[r]; c = e[4 + r]; d = e[8 + r]; t = e[12 + r]
      } else {
        const k = parent * 12 + r * 4
        a = world[k]; c = world[k + 1]; d = world[k + 2]; t = world[k + 3]
      }
      const m0 = a * l0 + c * l4 + d * l8,
        m1 = a * l1 + c * l5 + d * l9,
        m2 = a * l2 + c * l6 + d * l10,
        m3 = a * p.x + c * p.y + d * p.z + t
      const n = o + r * 4
      world[n] = m0; world[n + 1] = m1; world[n + 2] = m2; world[n + 3] = m3
      const g = at + r * 4
      rig[g] = m0 * inverse[v] + m1 * inverse[v + 4] + m2 * inverse[v + 8]
      rig[g + 1] = m0 * inverse[v + 1] + m1 * inverse[v + 5] + m2 * inverse[v + 9]
      rig[g + 2] = m0 * inverse[v + 2] + m1 * inverse[v + 6] + m2 * inverse[v + 10]
      rig[g + 3] = m0 * inverse[v + 3] + m1 * inverse[v + 7] + m2 * inverse[v + 11] + m3
    }
  }
  const at = base + PARAMS * 4
  rig.set(actor.params, at)
  const morph = at + 6 * 4
  for (let k = 0; k < 4; k++) rig[morph + k] = actor.morph[k]
}

function put(b: Batch, row: number) {
  b.rows.array[b.count++] = row
}
function commit(b: Batch) {
  b.mesh.visible = b.count > 0
  b.mesh.geometry.instanceCount = b.count
  if (b.count) b.rows.needsUpdate = true
}

/** Smaller numbers keep more detail. Set by the quality tier. */
export const lodBias = { value: 1 }
export function setPlayerDetail(quality: number, mobile: boolean) {
  lodBias.value = quality === 2 ? 0.7 : quality === 1 ? (mobile ? 1.15 : 1) : 1.6
  for (const list of [bodies, ...heads.values()]) for (const b of list) b.mesh.receiveShadow = quality > 0
  fineShadows = quality > 0 && !mobile
  streaks = quality > 0
}
let fineShadows = true
let streaks = true
/** The three pylons without a real shadow. The fourth stands where the light that has one comes from. */
const pylons = [[126, -54], [-21, -54], [126, 54]] as const
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
let blob = 0
function addBlob(x: number, y: number, z: number, strength: number, long: number, wide: number, turn: number) {
  if (blob >= MAX_BLOBS) return
  blobPlace.setXYZW(blob, x, y, z, strength)
  blobShape.setXYZ(blob++, long, wide, turn)
}
/** Shade right under hips, chest, head, knees and arms. A man on his feet has none of them low enough. */
function shadeBody(actor: Drawn) {
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], o = actor.low[i] * 12
    if (o < 0) continue
    const y = Math.max(0, world[o + 7])
    if (y >= p.below) continue
    const wide = p.width + p.spread * y
    addBlob(world[o + 3], 0.007, world[o + 11], p.strength * (1 - step(0.08, p.below, y)), wide, wide / 0.6, 0)
  }
}
/** At a floodlit ground every man stands in a star of shadows. */
function shadeStar(actor: Drawn, distance: number, power: number) {
  const { left, right, crown } = actor
  if (left < 0 || right < 0 || crown < 0) return
  const x = world[3], z = world[11]
  // Off the ground his shadows leave him, and lying down they are short.
  const lift = Math.min(world[left * 12 + 7], world[right * 12 + 7])
  const tall = Math.max(0.3, world[crown * 12 + 7] + 0.14)
  const strength = power * (1 - step(0.2, 0.8, lift)) * step(2, 6, distance)
  if (strength < 0.02) return
  for (let i = 0; i < pylons.length; i++) {
    const dx = x - pylons[i][0], dz = z - pylons[i][1], away = Math.hypot(dx, dz)
    const long = Math.min(3.4, (away * tall) / (38 - tall))
    if (long < 0.3) continue
    const ux = dx / away, uz = dz / away
    addBlob(x + ux * long * 0.5, 0.006, z + uz * long * 0.5, -strength * Math.min(1, Math.max(0.35, 1.25 - away / 150)), long + 0.2, 0.95, Math.atan2(-uz, ux))
  }
}
/** The people beside the pitch are cards, which throw no shadow. x, z and height of each, set with the ground. */
export const bystanders = { list: [] as (readonly [number, number, number])[] }
/** The light that has the shadow map: the sun, or the brightest pylon. */
const sun = lights[0]
/**
 * How far a man at x, z has left the box that real shadows are kept for: 0 well inside, 1 outside.
 * The shader in stage.ts takes the real one away over the same stretch.
 */
function outsideShadow(x: number, z: number) {
  const to = sun.target.position, from = sun.position
  const ox = from.x - to.x, oz = from.z - to.z, flat = Math.hypot(ox, oz), long = Math.hypot(flat, from.y)
  const dx = x - to.x, dz = z - to.z
  const u = Math.abs(dx * oz - dz * ox) / flat
  // Half way up him, which is where the middle of his shadow comes from.
  const v = Math.abs((-(dx * ox + dz * oz) / flat) * (from.y / long) + 0.9 * (flat / long))
  const reach = sun.shadow.camera.right
  return step(shadowFade[0] * reach, shadowFade[1] * reach, Math.max(u, v))
}
function shadeSun(x: number, z: number, tall: number, strength: number) {
  if (strength < 0.02) return
  const ox = sun.target.position.x - sun.position.x, oz = sun.target.position.z - sun.position.z
  const away = Math.hypot(ox, oz), long = (tall * away) / sun.position.y
  const ux = ox / away, uz = oz / away
  addBlob(x + ux * long * 0.5, 0.006, z + uz * long * 0.5, -1 - strength, long, 0.95, Math.atan2(-uz, ux))
}
/**
 * The level of detail for a player this many pixels tall. Going to another one takes a little
 * more than reaching its limit, so nobody at the border flickers between two of them.
 */
function levelFor(height: number, was: number) {
  if (height > 330 * (was < 0 ? 1 : was === 0 ? 0.92 : 1.08)) return 0
  return height > 105 * (was < 0 ? 1 : was < 2 ? 0.92 : 1.08) ? 1 : 2
}
const headLod = new Map<string, number>()

function flush() {
  for (const b of bodies) b.count = 0
  for (const list of heads.values()) for (const b of list) b.count = 0
  for (const b of casters) b.count = 0
  headLod.clear()
  const tan = Math.tan((camera.fov * Math.PI) / 360) * lodBias.value
  const pixels = renderer.domElement.height
  const star = !streaks || daylight.value ? 0 : weather.value === 'snow' ? 0.1 : weather.value === 'rain' ? 0.18 : 0.32
  // What a real shadow takes away here, so that the drawn one is as dark.
  const dark = weather.value === 'sunny' ? (daylight.value ? 0.78 : 0.4) : 0.3
  let row = 0
  blob = 0
  if (daylight.value)
    for (const [x, z, tall] of bystanders.list) {
      shadeSun(x, z, tall, dark)
      addBlob(x, 0.006, z, 0.5, 0.7, 0.8, 0)
    }
  for (const actor of actors) {
    if (!actor.group.visible || !actor.root.visible) {
      actor.lod = -1
      continue
    }
    writeRow(actor, row)
    const m = placed.elements
    const distance = Math.hypot(m[12] - camera.position.x, m[13] + 0.9 - camera.position.y, m[14] - camera.position.z)
    const height = (0.9 * pixels) / Math.max(0.1, distance * tan)
    const lod = (actor.lod = levelFor(height, actor.lod))
    if (bodies.length) put(bodies[lod], row)
    // A head shape uses one level for everyone, chosen by its nearest owner: fewer draws.
    headLod.set(actor.head, Math.min(lod, headLod.get(actor.head) ?? 2))
    if (casters.length) put(casters[fineShadows && lod < 2 ? 0 : 1], row)
    for (const { mesh } of actor.blobs) {
      const opacity = mesh.material.opacity
      if (!mesh.visible || opacity < 0.01) continue
      spot.copy(mesh.position).applyMatrix4(actor.group.matrixWorld)
      addBlob(spot.x, spot.y, spot.z, opacity, mesh.scale.x, mesh.scale.y, mesh.rotation.z + actor.group.rotation.y)
    }
    shadeBody(actor)
    if (star > 0) shadeStar(actor, distance, star)
    if (actor.crown >= 0) {
      const gone = outsideShadow(world[3], world[11])
      if (gone > 0) shadeSun(world[3], world[11], Math.max(0.3, world[actor.crown * 12 + 7] + 0.14), dark * gone)
    }
    row++
  }
  row = 0
  for (const actor of actors) {
    if (!actor.group.visible || !actor.root.visible) continue
    const list = heads.get(actor.head)
    const lod = headLod.get(actor.head)!
    if (list) put(list[lod], row)
    row++
  }
  for (const b of bodies) commit(b)
  for (const list of heads.values()) for (const b of list) commit(b)
  for (const b of casters) commit(b)
  blobGeometry.instanceCount = blob
  blobs.visible = blob > 0
  if (blob) blobPlace.needsUpdate = blobShape.needsUpdate = true
  if (row) rigTexture.needsUpdate = true
}
// Three calls this after matrices update and before anything is culled or drawn.
scene.onBeforeRender = flush

export { pack, PARAM_TEXELS }

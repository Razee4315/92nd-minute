import * as T from 'three'
export const scene = new T.Scene()
export const camera = new T.PerspectiveCamera(36, 1, 0.05, 300)
export const renderer = new T.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
})
document.body.append(renderer.domElement)
scene.background = new T.Color(0x030509)
scene.fog = new T.FogExp2(0x263244, 0.0061)
scene.add(new T.HemisphereLight(0xe5edff, 0x827869, 0.62))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
export const lights = [
  [-49, 38],
  [49, -38],
  [49, 38],
  [-49, -38],
].map(([x, z], i) => {
  const light = new T.DirectionalLight(i % 2 ? 0xfffaf3 : 0xf1f5ff, [2.28, 1.63, 0.46, 0.62][i])
  light.position.set(x + 52.5, 54, z)
  light.target.position.x = 52.5
  scene.add(light, light.target)
  light.castShadow = i < 2
  light.shadow.mapSize.set(1536, 1536)
  Object.assign(light.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 30, far: 140 })
  light.shadow.camera.updateProjectionMatrix()
  light.shadow.bias = -0.00036
  light.shadow.normalBias = 0.006
  light.shadow.radius = 2.25
  return light
})
export function moveLights(p: T.Vector3) {
  for (const [i, l] of lights.entries()) {
    const x = i % 2 ? 49 : -49,
      z = i === 0 || i === 2 ? 38 : -38
    l.target.position.set(Math.round(p.x), 0, Math.round(p.z))
    l.position.copy(l.target.position).add(new T.Vector3(x, 54, z))
  }
}
export function mesh(
  g: T.BufferGeometry,
  m: T.Material,
  x = 0,
  y = 0,
  z = 0,
  parent: T.Object3D = scene,
) {
  const o = new T.Mesh(g, m)
  o.position.set(x, y, z)
  parent.add(o)
  return o
}
export function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
  return mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({ color }), x, y, z)
}
export function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!,
    tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return { ctx, tex }
}
const { ctx: c, tex } = canvas(4096, 2560)
c.scale(4096 / 120, 2560 / 75)
c.translate(7.5, 37.5)
c.fillStyle = '#367736'
c.fillRect(-8, -38, 121, 76)
for (let i = 0; i < 20; i++) {
  c.fillStyle = i % 2 ? '#446e36' : '#3a6032'
  c.fillRect(i * 5.25, -34, 5.26, 68)
}
c.strokeStyle = c.fillStyle = '#ecf4e5'
c.lineWidth = 0.11
function arc(x: number, y: number, r: number, a = 0, b = Math.PI * 2) {
  c.beginPath()
  c.arc(x, y, r, a, b)
  c.stroke()
}
c.strokeRect(0, -34, 105, 68)
c.beginPath()
c.moveTo(52.5, -34)
c.lineTo(52.5, 34)
c.stroke()
arc(52.5, 0, 9.15)
arc(52.5, 0, 0.1)
for (let i = 0; i < 2; i++) {
  c.strokeRect(0, -20.16, 16.5, 40.32)
  c.strokeRect(0, -9.16, 5.5, 18.32)
  c.beginPath()
  c.arc(11, 0, 0.12, 0, Math.PI * 2)
  c.fill()
  arc(11, 0, 9.15, -0.925, 0.925)
  arc(0, -34, 1, 0, Math.PI / 2)
  arc(0, 34, 1, -Math.PI / 2, 0)
  c.translate(105, 0)
  c.scale(-1, 1)
}
tex.anisotropy = 8
export const loader = new T.TextureLoader()
const grass = loader.load('/grass.webp')
grass.wrapS = grass.wrapT = T.RepeatWrapping
grass.anisotropy = 8
const turf = new T.MeshStandardMaterial({ map: tex, roughness: 0.91 })
turf.onBeforeCompile = (shader) => {
  shader.uniforms.grass = { value: grass }
  shader.fragmentShader =
    'uniform sampler2D grass;\n' +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
 #include <map_fragment>
 vec2 uvG=vMapUv*vec2(120.,75.);
 float g=texture2D(grass,uvG*.245).g;
 float m=texture2D(grass,uvG*.038).g;
 diffuseColor.rgb*=vec3(1.08,.98,.93)*clamp(1.+(g-.41)*2.2+(m-.41)*.85,.32,1.68);
 float flood=1.-.19*pow(abs(vMapUv.y-.5)*2.,1.35)+.075*cos(uvG.x*.143+uvG.y*.04);
 diffuseColor.rgb*=flood;
 `,
    )
}
const field = mesh(new T.PlaneGeometry(120, 75), turf, 52.5)
field.rotation.x = -Math.PI / 2
field.receiveShadow = true
for (const x of [0, 105]) {
  for (const z of [-3.66, 3.66]) box(x, 1.22, z, 0.12, 2.44, 0.12, 0xffffff)
  box(x, 2.5, 0, 0.12, 0.12, 7.44, 0xffffff)
}

export const football = mesh(
  new T.IcosahedronGeometry(0.11, 3),
  new T.MeshStandardMaterial({ color: 0xffffff }),
)
football.castShadow = true
const vertices = new T.IcosahedronGeometry(1, 0).attributes.position
const distinct = new Set<string>()
for (let i = 0; i < vertices.count; i++) {
  const v = new T.Vector3().fromBufferAttribute(vertices, i)
  const key = v.toArray().join()
  if (distinct.has(key)) continue
  distinct.add(key)
  const patch = mesh(
    new T.CircleGeometry(0.031, 5),
    new T.MeshStandardMaterial({ color: i % 3 ? 0x1c2244 : 0xeb4419 }),
    0,
    0,
    0,
    football,
  )
  patch.position.copy(v).multiplyScalar(0.109)
  patch.lookAt(v)
}
export function shadow(size: number) {
  const { ctx, tex } = canvas(64, 64),
    gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, '#000b')
  gradient.addColorStop(1, '#0000')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  const o = mesh(
    new T.PlaneGeometry(size, size * 0.6),
    new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  )
  o.rotation.x = -Math.PI / 2
  return o
}

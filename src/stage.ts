import * as T from 'three'
import { snapShadowTarget } from './cameraRig'
import { soilHeader, soilUniforms } from './skarduPitch'
import { drawBlades, drawClouds, pitchArt, pitchLight, pitchRelief, rainPitch, snowNoise, snowPitch, surfaceLight } from './weatherPitch'
import type { Weather } from './weather'
export const detail = { value: 2 }
const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
// An iPad calls itself a Mac, but no Mac has a touch screen.
const apple =
  /iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
// A touch screen alone does not make a phone: plenty of laptops have one too.
export const mobileGpu =
  typeof window !== 'undefined' &&
  (apple ||
    /Android|Mobile/i.test(agent) ||
    (Boolean(window.matchMedia?.('(any-pointer: coarse)').matches) &&
      Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0) < 600))
/** Few cores or little memory. Apple reports fewer cores than it has, and its phones are quick enough. */
const limited = (() => {
  if (apple || typeof navigator === 'undefined') return false
  const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return navigator.hardwareConcurrency <= 4 || (ram !== undefined && ram <= 4)
})()
/** A phone that has nothing to spare: only the cheapest of everything. */
const weakPhone = mobileGpu && limited
/** Real shadows only every other picture. */
export const throttleShadows = mobileGpu || limited
/** How much bright lamps spill over their edges on High. setGround picks it for the light of the day. */
export const glow = { value: 0.22 }
/** 1 while the picture is drawn with several samples to a pixel, so cut-outs can end softly. */
export const softEdges = { value: 0 }

/** Where real shadows fade out, as shares of the way from the middle of the shadow box to its edge. */
export const shadowFade = [0.8, 0.97] as const
// Three's own shader pieces, changed before anything compiles.
function patchChunk(name: 'tonemapping_pars_fragment' | 'shadowmap_pars_fragment', from: string, to: string) {
  const before = T.ShaderChunk[name]
  T.ShaderChunk[name] = before.replaceAll(from, to)
  // A newer three may word it differently, and the picture would be wrong without a word.
  if (T.ShaderChunk[name] === before) console.error('three.js has changed: ' + name)
}
/** One set of colours for every device, whether the picture goes through lens.ts or straight to the screen. */
export const gradeGlsl = `vec3 matchGrade(vec3 c) {
  c *= vec3(1.026, .995, 1.015) * .96;
  float l = dot(c, vec3(.22, .69, .09));
  c = max(vec3(0.), mix(vec3(l), c, 1.02));
  return clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.);
}
`
patchChunk(
  'tonemapping_pars_fragment',
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  gradeGlsl + 'vec3 CustomToneMapping( vec3 color ) { return matchGrade( color * toneMappingExposure ); }',
)
// Three turns its five shadow reads by chance in every pixel, for a later step that averages
// frames. There is no such step here, so it only left grain along the edges of shadows.
patchChunk('shadowmap_pars_fragment', 'interleavedGradientNoise( gl_FragCoord.xy ) * PI2', '0.6')
// The pitch fills the screen and most of it asks for its shadow. Three soft looks in place of five are
// hardly to be told apart, and pay for the smooth edges on phones and simple computers.
if (mobileGpu || limited) {
  const look = (i: number, n: number) => `vogelDiskSample( ${i}, ${n}, 0.6 )`
  const whole = (i: number) => `texture( shadowMap, vec3( shadowCoord.xy + ${look(i, 5)} * radius, shadowCoord.z ) ) +`
  patchChunk('shadowmap_pars_fragment', 'float phi = 0.6;', '')
  patchChunk('shadowmap_pars_fragment', ', 5, phi )', ', 5, 0.6 )')
  patchChunk('shadowmap_pars_fragment', whole(1), '')
  patchChunk('shadowmap_pars_fragment', whole(3), '')
  for (const i of [0, 2, 4]) patchChunk('shadowmap_pars_fragment', look(i, 5), look(i / 2, 3))
  patchChunk('shadowmap_pars_fragment', ') * 0.2;', ') / 3.;')
}
// Three's shadows end in a straight cut where the lit box ends. Let them fade out towards it: from
// there on players have a streak on the ground instead (playerBatch.ts).
patchChunk('shadowmap_pars_fragment', 'return mix( 1.0, shadow, shadowIntensity );', `
 vec2 rim = abs( shadowCoord.xy - .5 ) * 2.;
 return mix( 1., shadow, shadowIntensity * ( 1. - smoothstep( ${shadowFade[0].toFixed(2)}, ${shadowFade[1].toFixed(2)}, max( rim.x, rim.y ) ) ) );`)
export const scene = new T.Scene()
// The scene never moves. Leaving this on would force every child matrix to rebuild each frame.
scene.matrixAutoUpdate = false
// Match venues share the scene, floodlights, goals and player rigs.
export const nightStands = new T.Group()
scene.add(nightStands)
export const soil = { value: false }
export const daylight = { value: false }
export const weather: { value: Weather } = { value: 'sunny' }
export const camera = new T.PerspectiveCamera(36, 1, 0.05, 300)
// Phones and simple computers draw play straight to the screen, so the screen itself has to smooth
// the edges, which costs their graphics chips little. Other computers get smooth edges in lens.ts.
export const renderer = new T.WebGLRenderer({
  antialias: mobileGpu || limited,
  powerPreference: mobileGpu ? 'default' : 'high-performance',
})
// Reading shader logs forces the driver to finish compiling on the spot. Ask with ?debug.
renderer.debug.checkShaderErrors = /[?&]debug(=|&|$)/.test(location.search)
document.body.append(renderer.domElement)
// A mobile GPU can drop the drawing context while the WebView stays alive.
// Keep match state in memory while Three rebuilds its resources. Never
// resume a live match automatically after the app has been backgrounded.
let recovery: HTMLDialogElement | undefined
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault()
  window.dispatchEvent(new Event('minute-pause'))
  if (recovery) return
  recovery = document.createElement('dialog')
  recovery.id = 'graphicsRecovery'
  recovery.innerHTML = '<strong>Restoring the pitch…</strong><p>Play is paused while graphics restart.</p><a href="./">Leave game and return to menu</a>'
  recovery.oncancel = e => e.preventDefault()
  document.body.append(recovery)
  recovery.showModal()
})
// Laptops with graphics built into the processor cannot hold the top tier, however
// many cores they have.
export const modestGpu = (() => {
  const gl = renderer.getContext()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  return /Intel(?!.*\bArc\b)|Radeon(\(TM\))? (Vega|R\d|Graphics)|SwiftShader|llvmpipe|Basic Render/i.test(name)
})()
/** The graphics level a device starts on when the player leaves the choice to the game. */
export const autoQuality = () => (limited ? 0 : mobileGpu || modestGpu ? 1 : 2)
renderer.domElement.addEventListener('webglcontextrestored', () => {
  recovery?.close()
  recovery?.remove()
  recovery = undefined
  if (throttleShadows) renderer.shadowMap.needsUpdate = true
  window.dispatchEvent(new Event('resize'))
})
scene.background = new T.Color(0x030509)
scene.fog = new T.FogExp2(0x192233, 0.0053)
export const skylight = new T.HemisphereLight(0xe5edff, 0x867968, 0.53)
scene.add(skylight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
if (throttleShadows) {
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
}
const lightOffsets: readonly [number, number][] = [
  [-49, 38],
  [49, -38],
  [49, 38],
  [-49, -38],
]
export const lights = lightOffsets.map(([x, z], i) => {
  const light = new T.DirectionalLight(i % 2 ? 0xfffaf3 : 0xf1f5ff, [2.47, 1.74, 0.33, 0.46][i])
  light.position.set(x + 52.5, 54, z)
  light.target.position.x = 52.5
  scene.add(light, light.target)
  // One sun, one shadow map. Contact blobs ground the feet. The light list never changes
  // after loading, because every change would recompile every material mid-match.
  light.castShadow = i === 0
  light.visible = i < 2 || !mobileGpu
  const initialShadowSize = mobileGpu ? 1280 : 2048
  light.shadow.mapSize.set(initialShadowSize, initialShadowSize)
  Object.assign(light.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 30, far: 140 })
  light.shadow.camera.updateProjectionMatrix()
  light.shadow.bias = -0.00036
  light.shadow.normalBias = 0.006
  light.shadow.radius = 2.25
  return light
})
export function moveLights(p: T.Vector3) {
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i]
    const [x, z] = lightOffsets[i]
    if (l.castShadow) {
      const span = l.shadow.camera.right - l.shadow.camera.left
      snapShadowTarget(p.x, p.z, x, 54, z, span, l.shadow.mapSize.x, l.target.position)
    } else {
      l.target.position.set(p.x, 0, p.z)
    }
    l.position.set(l.target.position.x + x, 54, l.target.position.z + z)
  }
}
export function mesh<M extends T.Material>(
  g: T.BufferGeometry,
  m: M,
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
// Mirror one quadrant of the pitch. Both axes meet on texel boundaries,
// so the centre stripe and circle retain the same density as the sidelines.
const { ctx: c, tex } = canvas(2048, 1280)
c.scale(2048 / 60, 1280 / 37.5)
c.translate(7.5, 37.5)
c.fillStyle = '#284631'
c.fillRect(-8, -38, 61, 39)
for (let i = 0; i < 10; i++) {
  c.fillStyle = i % 2 ? '#385938' : '#314f34'
  const width = 52.5 / 9.5
  c.fillRect(i * width, -34, width + 0.03, 35)
}
// A subtler cross-cut is visible across the main mowing lanes.
c.fillStyle = 'rgba(170,204,125,.045)'
for (let z = -34; z < 0; z += 8.5) c.fillRect(0, z, 53, 4.25)
c.strokeStyle = c.fillStyle = '#edf5e8'
c.lineWidth = 0.115
function arc(x: number, y: number, r: number, a = 0, b = Math.PI * 2) {
  c.beginPath()
  c.arc(x, y, r, a, b)
  c.stroke()
}
c.strokeRect(0, -34, 52.5, 68)
c.strokeRect(0, -20.16, 16.5, 40.32)
c.strokeRect(0, -9.16, 5.5, 18.32)
arc(52.5, 0, 9.15)
arc(11, 0, 9.15, -Math.acos(5.5 / 9.15), 0)
arc(0, -34, 1, 0, Math.PI / 2)
for (const x of [11, 52.5]) {
  c.beginPath()
  c.arc(x, 0, 0.12, 0, Math.PI * 2)
  c.fill()
}
c.fillRect(9.15, -34.33, 0.115, 0.22)
c.fillRect(-0.33, -24.85, 0.22, 0.115)
// The far touchline is seen almost edge-on. The lines matter most, so a good phone sharpens those alone.
const sharpest = renderer.capabilities.getMaxAnisotropy()
const maxAniso = Math.min(mobileGpu ? 2 : modestGpu ? 8 : 16, sharpest)
tex.wrapS = tex.wrapT = T.MirroredRepeatWrapping
tex.anisotropy = mobileGpu && !weakPhone ? Math.min(4, sharpest) : maxAniso
export const pitchMarkings = tex
export const loader = new T.TextureLoader()
const grass = loader.load('./grass.webp')
grass.wrapS = grass.wrapT = T.RepeatWrapping
grass.anisotropy = maxAniso
export const matchNight = { value: false }
export const skyShift = { value: new T.Vector2(.16, .13) }
// The pitch fills most of the screen, so it decides how hot a phone gets. A flat, dry
// surface needs no gloss, and each ground compiles only its own code: leaving the
// choice to the shader made every pixel pay for all three.
const turf = new T.MeshLambertMaterial({ map: tex })
turf.defines = {}
turf.onBeforeCompile = (shader) => {
  shader.uniforms.grass = { value: grass }
  if (turf.defines!.SOIL) Object.assign(shader.uniforms, soilUniforms())
  if (turf.defines!.RAIN) Object.assign(shader.uniforms, pitchLight)
  if (turf.defines!.ART) Object.assign(shader.uniforms, pitchArt.uniforms)
  if (turf.defines!.WEATHERED) shader.uniforms.skyShift = skyShift
  if (turf.defines!.SNOW) {
    drawClouds()
    drawBlades(grass)
    Object.assign(shader.uniforms, snowNoise)
  }
  shader.fragmentShader =
    'uniform sampler2D grass;\n' +
    (turf.defines!.ART ? 'uniform sampler2D turfArt, fallMap, powderArt, troddenArt, relief;\n' : '') +
    (turf.defines!.WEATHERED ? 'uniform sampler2D traffic, sward; uniform vec2 skyShift;\n' : '') +
    (turf.defines!.SOIL ? soilHeader : '') +
    (turf.defines!.RAIN ? 'uniform vec3 mirror; uniform float lamps;\n' : '') +
    (turf.defines!.SNOW ? 'uniform sampler2D clouds, blades;\n' : '') +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
 diffuseColor *= texture2D(map, vec2(vMapUv.x*2.,1.-vMapUv.y*2.));
 float white=smoothstep(.18,.42,diffuseColor.r);
 vec2 uvG=vMapUv*vec2(120.,75.);
#ifdef ART
#if !defined(SOIL) || defined(RAIN) || defined(SNOW)
 // Over the whole field. Red: where water stands. Green: where snow is trodden away. Blue: wear.
 vec3 fall=texture2D(fallMap,uvG/vec2(120.,75.)).rgb;
#endif
#endif
#ifdef SOIL
 diffuseColor.rgb=skarduSoil(uvG, white)*1.04;
#else
#ifdef ART
 vec3 leaf=texture2D(turfArt,uvG*.5).rgb;
 float g=leaf.g;
 // The wear map takes the place of the second, coarser look at the grass.
 float m=.41+(fall.b-.5)*.55;
#else
 float g=texture2D(grass,uvG*.245).g;
 float m=texture2D(grass,uvG*.038).g;
#endif
 diffuseColor.rgb*=vec3(1.08,.98,.93)*clamp(1.+(g-.41)*2.2+(m-.41)*.85,.32,1.68);
 vec2 field=uvG-vec2(60.,37.5);
 // Directional nap reverses on either side of the halfway line.
 float lane=smoothstep(-.12,.12,field.x);
#ifdef DAYLIGHT
 float flood=1.09;
#else
 // Elliptical spill from four banks, with a separate central overlap.
 vec2 bank=(abs(field)-vec2(34.,16.))/vec2(19.,14.);
 float flood=.46+.72*exp(-dot(bank,bank))+.45*exp(-dot(field,field)*.00165);
 float endBand=(abs(field.x)-42.)/12.;
 flood+=.19*exp(-(endBand*endBand+field.y*field.y*.003));
#endif
 diffuseColor.rgb*=flood*mix(1.,mix(.96,1.04,lane),1.-white);
#ifdef MATCH_GRASS
 // Two cuts of grass, fine scuff marks, and wear in the goalmouth.
 float cut=g,nap=m;
#ifdef FINE
 vec2 fiber=mat2(.8,.6,-.6,.8)*uvG;
#ifdef ART
 cut=texture2D(turfArt,fiber*.41).g;
 nap=mix(m,texture2D(turfArt,uvG*vec2(.13,.3)).g,.6);
#else
 cut=texture2D(grass,fiber*vec2(.54,.84)).g;
 nap=texture2D(grass,uvG*vec2(.086,.22)).g;
#endif
#endif
 float recess=1.-smoothstep(.22,.32,nap*.6+cut*.4);
 vec2 mouth=(abs(field)-vec2(51.,0.))*vec2(.46,.31);
 float wear=exp(-dot(mouth,mouth));
 vec3 green=vec3(1.18,1.55,.83)*clamp(1.+(cut-.41)*1.54+(nap-.41)*.69,.48,1.48);
 green=mix(green,vec3(1.88,1.16,.68),wear*.7+recess*.29);
 diffuseColor.rgb*=mix(green,vec3(.85+cut*.23),white);
#ifdef ART
 // Living turf is warmer and less even than one green.
 float lit=dot(diffuseColor.rgb,vec3(.3,.6,.1));
 vec3 alive=mix(vec3(lit),diffuseColor.rgb,.86)*vec3(1.13,.94,.96)*(leaf/max(leaf.g,.05)*.35+.65);
 alive*=mix(vec3(.90,.97,.92),vec3(1.16,1.02,.82),fall.b);
 diffuseColor.rgb=mix(diffuseColor.rgb,alive,1.-white);
#endif
#endif
#endif
 ${surfaceLight}
 ${turf.defines!.RAIN ? rainPitch : turf.defines!.SNOW ? snowPitch : ''}`,
    )
  // Dry earth does not shine. The sky mirrored in it washed the tan out to a pale pink, and
  // the blue light of the reflections needs the warmth back that phones get from plain lights.
  if (turf.defines!.SOIL && turf.defines!.ART && !turf.defines!.RAIN && !turf.defines!.SNOW)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#ifdef USE_ENVMAP
 reflectedLight.indirectSpecular*=.12;
 reflectedLight.indirectDiffuse*=vec3(.71,.57,.36); reflectedLight.directDiffuse*=vec3(.855,.83,.805);
#endif`)
  if (turf.defines!.RELIEF)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + pitchRelief)
}
/** Pick the pitch surface. Call after changing soil, weather, matchNight, daylight or detail. */
export function resurface() {
  const ground = soil.value ? { SOIL: 1 } : { ...(daylight.value && { DAYLIGHT: 1 }), ...(matchNight.value && { MATCH_GRASS: 1 }), ...(detail.value > 1.5 && { FINE: 1 }) }
  const art = pitchArt.on && (soil.value || matchNight.value)
  const weathered = art && pitchArt.weathered
  const next = {
    ...ground,
    ...(art && { ART: 1 }),
    ...(weathered && { WEATHERED: 1 }),
    ...(weathered && detail.value > 0 && !mobileGpu && weather.value !== 'snow' && { FIBRES: 1 }),
    ...(art && pitchArt.relief && detail.value > 1.5 && weather.value !== 'snow' && { RELIEF: 1 }),
    ...(weather.value === 'rain' && { RAIN: 1 }),
    ...(weather.value === 'snow' && { SNOW: 1 }),
  }
  const key = JSON.stringify(next)
  if (key === turf.userData.key) return
  turf.userData.key = key
  // A program from an earlier match would come back without this surface's own uniforms.
  turf.dispose()
  turf.defines = next
  turf.needsUpdate = true
}
resurface()
const field = mesh(new T.PlaneGeometry(120, 75), turf, 52.5)
field.rotation.x = -Math.PI / 2
field.receiveShadow = true
const shadowGeo = new T.PlaneGeometry(1, 0.6)
const shadowTexture = (() => {
  const { ctx, tex } = canvas(64, 64),
    gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, '#000d')
  gradient.addColorStop(0.45, '#0005')
  gradient.addColorStop(1, '#0000')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  return tex
})()
export function shadow(size: number) {
  const o = mesh(
    shadowGeo,
    new T.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false }),
  )
  o.scale.set(size, size, 1)
  o.rotation.x = -Math.PI / 2
  return o
}

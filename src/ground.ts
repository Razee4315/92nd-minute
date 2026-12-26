import * as T from 'three'
import { daylight, glow, lights, mobileGpu, nightStands, renderer, resurface, scene, skylight, soil, weather } from './stage'
import { backdrop, hangSky, skyFiles } from './karakoram'
import { flat, has, keepOnly, picture, planes, readImage, readJson } from './looks'
import { buildTown } from './skarduBuildings'
import { clubPeople } from './nightStadium'
import { Crowd, localPeople } from './skarduCrowd'
import { buildDust } from './skarduDust'
import { air, bakeLight, dropLight, Kit, lightFiles, sunDirection, type Place } from './skarduKit'
import { buildStand, skarduScreen, stand } from './skarduStand'
import { addStoreBoards } from './storeBoards'
import { buildScreens } from './stadiumDetails'
import { buildSupporters } from './supporters'
import { openNight, raiseRange } from './stadium'
import { Cutouts, dressTrees } from './skarduTrees'
import { brewStorm, rememberLight } from './lightning'
import { readPuddles } from './powder'
import type { Weather } from './weather'
import { pitchArt, pitchLight } from './weatherPitch'
import { dressWeather } from './weatherView'
import { skyRim } from './playerShaders'
import { bystanders } from './playerBatch'

/** The low blue light from the right that arena.ts adds. Only a night match wants it as it is. */
let side: T.DirectionalLight | undefined
/** How much of that light is left, and the light of the sky along the outline of every player. */
const edges: Record<'night' | Weather, { side: [color: number, intensity: number]; sky: [number, number, number]; glow: number }> = {
  night: { side: [0x94ceff, 0.86], sky: [0.55, 0.66, 0.85], glow: 0.22 },
  sunny: { side: [0xcfe0f6, 0.22], sky: [0.6, 0.56, 0.48], glow: 0.12 },
  rain: { side: [0xcfe0f6, 0.1], sky: [0.3, 0.33, 0.38], glow: 0.16 },
  snow: { side: [0xcfe0f6, 0.1], sky: [0.3, 0.33, 0.38], glow: 0.06 },
}

// Arena finishes setting up the floodlights after its asynchronous model load.
function captureStadium() {
  // Only its numbers may change: adding or removing a light would compile every material again.
  side = scene.children.find((o): o is T.DirectionalLight => o instanceof T.DirectionalLight && !lights.includes(o))
  return {
    sky: skylight.color.clone(),
    earth: skylight.groundColor.clone(),
    lights: lights.map((light) => ({ color: light.color.clone(), intensity: light.intensity })),
  }
}
let stadium: ReturnType<typeof captureStadium> | undefined

type Venue = {
  /** Three.js lights on the players, ball and pitch. */
  key: [color: number, intensity: number][]
  sky: [color: number, ground: number, intensity: number]
  fog: [color: number, density: number]
  /** The same light for the unlit scenery, as linear multipliers. */
  sun: [number, number, number]
  shade: [number, number, number]
  bounce: [number, number, number]
  turn: number
  mountains: [number, number, number]
  low: number
  mid: number
  high: number
  cloud: [number, number, number]
  veil: number
  floor: [number, number, number]
}

// Late afternoon in both places: a warm low sun with cool, open shade.
const skardu: Venue = {
  key: [[0xffdfb0, 3.5], [0xbfd4ee, 0.38], [0xffe6c4, 0.2], [0xc8d8f0, 0.16]],
  sky: [0xcfe0f6, 0xb8956a, 1.12],
  fog: [0xb4c4d3, 0.0022],
  sun: [1.32, 1.06, 0.74],
  shade: [0.44, 0.52, 0.64],
  bounce: [0.4, 0.33, 0.25],
  turn: 0,
  mountains: [1.12, 1.03, 0.96],
  low: 0xbfd3e4,
  mid: 0x86b5de,
  high: 0x2f6cb0,
  cloud: [1.25, 1.17, 1.08],
  veil: 0.3,
  floor: [0.42, 0.33, 0.22],
}

// Cloud from rim to rim takes over the light.
const overcast: Record<'rain' | 'snow', Partial<Venue>> = {
  rain: {
    key: [[0xcdd8e4, 0.85], [0xc3ced8, 0.34], [0xc8d0d6, 0.2], [0xc3ced8, 0.16]],
    sky: [0xb6c4d4, 0x6c685f, 1.0],
    fog: [0x75818c, 0.0046],
    sun: [0.28, 0.29, 0.3],
    shade: [0.44, 0.48, 0.52],
    bounce: [0.26, 0.26, 0.24],
    mountains: [0.46, 0.5, 0.55],
    low: 0x75818c,
    mid: 0x6d7983,
    high: 0x515d68,
    cloud: [0.42, 0.46, 0.51],
    veil: 0.72,
    floor: [0.14, 0.15, 0.14],
  },
  snow: {
    key: [[0xe2eaf4, 1.05], [0xd0dcea, 0.30], [0xdde3e9, 0.2], [0xd6dfe8, 0.16]],
    sky: [0xd2e0f2, 0xb0bccb, 1.02],
    fog: [0xc3cad1, 0.0058],
    sun: [0.42, 0.43, 0.45],
    shade: [0.56, 0.61, 0.67],
    bounce: [0.46, 0.49, 0.53],
    mountains: [0.72, 0.76, 0.81],
    low: 0xc3cad1,
    mid: 0xa3afba,
    high: 0x8593a1,
    cloud: [0.78, 0.82, 0.88],
    veil: 0.84,
    floor: [0.42, 0.45, 0.5],
  },
}

// ------------------------------------------------- pictures made on the GPU

pitchArt.on = has('pitch/grass.webp', 'pitch/earth.webp', 'pitch/drygrass.webp', 'pitch/worn.webp', 'pitch/weather.webp', 'pitch/snow.webp', 'pitch/snow-trodden.webp')
pitchArt.relief = has('pitch/grass-detail.webp', 'pitch/earth-detail.webp')
pitchArt.weathered = has('pitch/traffic.webp', 'pitch/sward.webp')
const reflects = !mobileGpu && has('env/sunny.webp', 'sky/sky.json')
type Around = Weather | 'night'
/** How strongly each sky shows on boots, ball and posts, and what is left for the plain sky light. */
const reflection: Record<Around, [strength: number, plain: number]> = {
  sunny: [0.5, 0.62], rain: [0.8, 0.8], snow: [0.62, 0.8], night: [0.42, 0.7],
}
const arounds = new Map<Around, T.Texture>()
let mirrorTurn = 0

/** One more size of picture would mean one more set of shaders, so all of them are 256 x 128. */
function allRound(data: Float32Array) {
  const flat = new T.DataTexture(data, 256, 128, T.RGBAFormat, T.FloatType)
  flat.mapping = T.EquirectangularReflectionMapping
  flat.needsUpdate = true
  const maker = new T.PMREMGenerator(renderer)
  const texture = maker.fromEquirectangular(flat).texture
  maker.dispose()
  flat.dispose()
  return texture
}
/** Set before anything compiles, because materials without reflections are other shaders. */
if (reflects) {
  scene.environment = allRound(new Float32Array(256 * 128 * 4).fill(0.25))
  scene.environmentIntensity = 0
}
async function reflect(kind: Around) {
  const mine = ++mirrorTurn
  if (!reflects) return
  const plain = skylight.intensity
  let texture = arounds.get(kind)
  if (!texture) {
    const [image, facts] = await Promise.all([readImage(`env/${kind}.webp`), readJson<Record<Around, { env_range: number }>>('sky/sky.json')])
    const page = document.createElement('canvas')
    page.width = image.width
    page.height = image.height
    const ctx = page.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(image, 0, 0)
    image.close()
    const from = ctx.getImageData(0, 0, page.width, page.height).data, data = new Float32Array(from.length)
    const top = facts[kind].env_range, row = page.width * 4
    for (let i = 0; i < from.length; i++) {
      // The ground comes first in three.js, the zenith in the file. Values are square roots.
      const v = from[(page.height - 1 - Math.floor(i / row)) * row + (i % row)] / 255
      data[i] = i % 4 === 3 ? 1 : v * v * top
    }
    if (page.width !== 256 || page.height !== 128) throw new Error('reflections must be 256 x 128')
    if (mine !== mirrorTurn) return
    texture = allRound(data)
    arounds.set(kind, texture)
  }
  if (mine !== mirrorTurn) return
  const [strength, left] = reflection[kind]
  scene.environment = texture
  scene.environmentIntensity = strength
  skylight.intensity = plain * left
  rememberLight()
}

if (reflects)
  // Reflections are drawn by the graphics card, so they are gone with its context.
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    arounds.clear()
    if (dressed) setGround(dressed, weather.value)
  })

let pitchTurn = 0
const standIn = { grey: flat(105, 105, 105), fall: flat(90, 0, 128), powder: flat(225, 229, 236, 255, true), level: flat(128, 128, 255) }
let dressed: Place | undefined
/** Brings in the pictures of this ground and weather one after another and frees the others. */
function dressArt(place: Place, kind: Weather) {
  const sky = place === 'night' ? null : kind
  const wanted = new Set([
    'detail/fabric.webp', 'detail/skin.webp', 'world/fans-more.webp', 'world/surfaces4.webp',
    place === 'skardu' ? 'world/people-local.webp' : 'world/people-club.webp', 'pitch/earth.webp', 'pitch/drygrass.webp', 'pitch/worn.webp',
    'pitch/weather.webp', 'pitch/sward.webp', 'pitch/traffic.webp',
    'pitch/snow.webp', 'pitch/snow-trodden.webp', ...lightFiles(place), ...(sky ? skyFiles(sky) : []),
  ])
  if (place !== 'skardu') wanted.add('pitch/grass.webp')
  if (pitchArt.relief) wanted.add(place === 'skardu' ? 'pitch/earth-detail.webp' : 'pitch/grass-detail.webp')
  if (kind === 'snow' && sky) wanted.add('world/range-snow.webp').add('world/cutouts-snow.webp')
  if (dressed && dressed !== place) dropLight(dressed)
  dressed = place
  const quiet = (error: unknown) => console.warn('Plain look kept:', error instanceof Error ? error.message : error)
  if (pitchArt.on) {
    const u = pitchArt.uniforms
    // Never leave a slot on a picture that is about to be freed.
    u.turfArt.value = standIn.grey
    u.fallMap.value = standIn.fall
    u.powderArt.value = u.troddenArt.value = standIn.powder
    u.relief.value = standIn.level
    u.sward.value = u.traffic.value = standIn.grey
    const mine = ++pitchTurn
    const put = (slot: keyof typeof u, file: string, colour: boolean, repeat = true) =>
      picture(file, colour, repeat).then((art) => { if (art && mine === pitchTurn) u[slot].value = art.texture })
    if (place !== 'skardu') void put('turfArt', 'pitch/grass.webp', false)
    if (pitchArt.weathered) {
      void put('traffic', 'pitch/traffic.webp', false, false)
      if (kind !== 'snow' && !mobileGpu) void put('sward', 'pitch/sward.webp', false)
    }
    if (place !== 'skardu' || kind !== 'sunny') void put('fallMap', 'pitch/weather.webp', false, false).then(() => {
      const art = u.fallMap.value
      if (kind === 'rain' && art !== standIn.fall && art?.image instanceof ImageBitmap) readPuddles(art.image)
    })
    if (kind === 'snow') {
      void put('powderArt', 'pitch/snow.webp', true)
      void put('troddenArt', 'pitch/snow-trodden.webp', true)
    }
    if (pitchArt.relief) void planes(place === 'skardu' ? 'pitch/earth-detail.webp' : 'pitch/grass-detail.webp', true).then((art) => { if (art && mine === pitchTurn) u.relief.value = art.texture })
  }
  void localPeople.wear(place === 'skardu')
  void clubPeople.wear(place === 'night')
  bakeLight(place).catch(quiet)
  hangSky(sky).catch(quiet)
  dressTrees(kind === 'snow' && sky !== null).catch(quiet)
  reflect(place === 'night' ? 'night' : sky!).catch(quiet)
  keepOnly(wanted)
}

/**
 * Where the people who work at a match stand: x, z, person and height in metres.
 * 0 and 1 photographers, 2 and 3 stewards, 4 and 5 coaches, 8 camera, 11 groundsman.
 * Below zero are ball boys: people of the ordinary crowd, who cheer like everybody else.
 */
export const touchline: readonly (readonly [number, number, number, number])[] = [
  [-4.6, -9.5, 0, 1.5], [-4.9, 7.4, 1, 1.78], [109.7, 8.6, 12, 1.5], [109.9, -7.2, 8, 1.8],
  [14, -37.0, 2, 1.8], [31, -37.1, -8, 1.8], [43.6, -37.2, 5, 1.8], [61.6, -37.2, 4, 1.76],
  [76, -37.0, -13, 1.8], [92, -37.1, 3, 1.78], [110.4, -24, -16, 1.7], [110.6, 24, -8, 1.75], [101.5, -37.0, 11, 1.76],
]

let outdoors: T.Group | undefined
let endFence: T.Group | undefined
/** The fence behind the right-hand goal is in the way of a camera that stands behind it. */
export function clearEndFence(x: number) {
  if (endFence) endFence.visible = x < 113
}

function buildSkardu() {
  raiseRange()
  const group = new T.Group()
  group.name = 'Skardu'
  scene.add(group)
  const kit = new Kit()
  const cuts = new Cutouts()
  // Two crowds, so the one behind the camera is skipped as a whole.
  const far = new Crowd(92), near = new Crowd(1987)
  const { horse } = buildStand(kit, far)
  buildScreens(group, skarduScreen)
  addStoreBoards(group, stand.wall)
  // Photographers behind the goals, stewards along the wall, ball boys and girls between them.
  for (const [x, z, who, tall] of touchline) far.staff(x, z, who, tall)
  bystanders.list = touchline.map(([x, z, , tall]) => [x, z, tall] as const)
  cuts.add('horse', ...horse, 2.7, 0xffffff, [1, 0])
  const fence = new Kit()
  buildTown(kit, near, cuts, fence)
  group.add((endFence = new T.Group()))
  fence.build(endFence, 'End fence')
  far.build(group, 'Main stand crowd')
  near.build(group, 'Ground crowd')
  buildSupporters(group, true)
  buildDust(group)
  kit.build(group, 'skardu ground', 'skardu')
  cuts.build(group, 'skardu trees')
  return group
}

function light(v: Venue) {
  scene.fog = new T.FogExp2(v.fog[0], v.fog[1])
  skylight.color.setHex(v.sky[0])
  skylight.groundColor.setHex(v.sky[1])
  skylight.intensity = v.sky[2]
  lights.forEach((l, i) => {
    l.color.setHex(v.key[i][0])
    l.intensity = v.key[i][1]
  })
  air.haze.value.setHex(v.fog[0])
  air.density.value = v.fog[1]
  air.sunDir.value = sunDirection
  air.sun.value.setRGB(...v.sun)
  air.sky.value.setRGB(...v.shade)
  air.bounce.value.setRGB(...v.bounce)
  backdrop.turn.value = v.turn
  backdrop.light.value.setRGB(...v.mountains)
  backdrop.low.value.setHex(v.low)
  backdrop.mid.value.setHex(v.mid)
  backdrop.high.value.setHex(v.high)
  backdrop.cloud.value.setRGB(...v.cloud)
  backdrop.veil.value = v.veil
  backdrop.floor.value.setRGB(...v.floor)
}

/** Rain and snow thicken the air under the floodlights. */
function nightAir(kind: 'rain' | 'snow') {
  const [haze, density] = kind === 'rain' ? [0x222e38, 0.0068] : [0x36424e, 0.0066]
  scene.fog = new T.FogExp2(haze, density)
  air.haze.value.setHex(haze)
  air.density.value = density
  backdrop.low.value.setHex(haze)
  backdrop.veil.value = 0.6
}

/** Switches the venue and its weather. Each outdoor place is built once and then only hidden. */
export function setGround(id: string, kind: Weather = 'sunny') {
  brewStorm()
  const night = (stadium ??= captureStadium())
  // Valley Park is gone. A match saved there is played in Skardu.
  const outside = id === 'skardu' || id === 'valley' ? 'skardu' : null
  daylight.value = outside !== null
  soil.value = outside !== null
  weather.value = kind
  resurface()
  nightStands.visible = !outside
  if (outside) {
    outdoors ??= buildSkardu()
    light(kind === 'sunny' ? skardu : { ...skardu, ...overcast[kind] })
    // Nothing raises dust off wet or frozen ground.
    const dust = outdoors.getObjectByName('Dust')
    if (dust) dust.visible = kind === 'sunny'
  } else {
    openNight()
    skylight.color.copy(night.sky)
    skylight.groundColor.copy(night.earth)
    skylight.intensity = 0.53
    lights.forEach((l, i) => {
      l.color.copy(night.lights[i].color)
      l.intensity = night.lights[i].intensity
    })
    if (kind !== 'sunny') nightAir(kind)
    if (kind === 'snow') skylight.intensity = 0.72
  }
  const edge = edges[outside ? kind : 'night']
  side?.color.setHex(edge.side[0])
  if (side) side.intensity = edge.side[1]
  skyRim.value.setRGB(...edge.sky)
  // Wet turf glitters at night as well, and a white pitch must not haze over.
  glow.value = kind === 'snow' ? edges.snow.glow : edge.glow
  if (outdoors) outdoors.visible = outside !== null
  backdrop.grey.value = kind === 'sunny' ? 0 : 1
  pitchLight.mirror.value.setHex(outside ? 0xa9b6c1 : 0x2c3945)
  pitchLight.lamps.value = outside ? 0 : 0.3
  dressArt(outside ?? 'night', kind)
  dressWeather(kind, !outside)
  rememberLight(!outside)
  brewStorm()
}

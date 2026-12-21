import * as T from 'three'
import { daylight, lights, nightStands, resurface, scene, skylight, soil } from './stage'
import { backdrop } from './karakoram'
import { buildTown } from './skarduBuildings'
import { Crowd } from './skarduCrowd'
import { buildDust } from './skarduDust'
import { air, Kit, sunDirection } from './skarduKit'
import { buildStand } from './skarduStand'
import { openNight, raiseRange } from './stadium'
import { Cutouts } from './skarduTrees'
import { buildValleyPark } from './valleyPark'

// Arena finishes setting up the floodlights after its asynchronous model load.
function captureStadium() {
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
const venues: Record<'skardu' | 'valley', Venue> = {
  skardu: {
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
  },
  valley: {
    key: [[0xffc98a, 3.3], [0xc3d0ea, 0.4], [0xffd9a8, 0.22], [0xccd6ee, 0.16]],
    sky: [0xdadff0, 0x8f8a4c, 1.08],
    fog: [0xe0cbb2, 0.0022],
    sun: [1.4, 0.98, 0.58],
    shade: [0.46, 0.49, 0.58],
    bounce: [0.36, 0.34, 0.2],
    // The snow massif faces the camera instead of the gorge.
    turn: (Math.PI * 100) / 180,
    mountains: [1.2, 1.0, 0.84],
    low: 0xf0d9b8,
    mid: 0xa9c3d6,
    high: 0x4a7fb5,
    cloud: [1.35, 1.12, 0.92],
    veil: 0.4,
    floor: [0.2, 0.2, 0.08],
  },
}

let outdoors: T.Group | undefined
const places: Partial<Record<'skardu' | 'valley', T.Group>> = {}

function place(id: 'skardu' | 'valley') {
  if (!outdoors) {
    outdoors = new T.Group()
    outdoors.name = 'Skardu valley'
    scene.add(outdoors)
    raiseRange()
  }
  const existing = places[id]
  if (existing) return existing
  const group = new T.Group()
  group.name = id
  outdoors.add(group)
  const kit = new Kit()
  const cuts = new Cutouts()
  if (id === 'skardu') {
    // Two crowds, so the one behind the camera is skipped as a whole.
    const far = new Crowd(92), near = new Crowd(1987)
    const { horse } = buildStand(kit, far)
    cuts.add('horse', ...horse, 2.7, 0xffffff, [1, 0])
    buildTown(kit, near, cuts)
    far.build(group, 'Main stand crowd')
    near.build(group, 'Ground crowd')
    buildDust(group)
  } else {
    const crowd = new Crowd(311)
    buildValleyPark(kit, crowd, cuts)
    crowd.build(group, 'Valley crowd')
  }
  kit.build(group, id + ' ground')
  cuts.build(group, id + ' trees')
  return (places[id] = group)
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

/** Switches the venue. Each outdoor place is built once and then only hidden. */
export function setGround(id: string) {
  const night = (stadium ??= captureStadium())
  const outside = id === 'skardu' || id === 'valley' ? id : null
  daylight.value = outside !== null
  soil.value = id === 'skardu'
  resurface()
  nightStands.visible = !outside
  if (outside) {
    const group = place(outside)
    for (const other of Object.values(places)) other.visible = other === group
    light(venues[outside])
  } else {
    openNight()
    skylight.color.copy(night.sky)
    skylight.groundColor.copy(night.earth)
    skylight.intensity = 0.53
    lights.forEach((l, i) => {
      l.color.copy(night.lights[i].color)
      l.intensity = night.lights[i].intensity
    })
  }
  if (outdoors) outdoors.visible = outside !== null
}

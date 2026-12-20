import * as T from 'three'
import {
  canvas,
  daylight,
  lights,
  mesh,
  mobileGpu,
  nightStands,
  scene,
  skylight,
  soil,
} from './stage'
import { buildRange } from './karakoram'

// Arena finishes setting up the floodlights after its asynchronous model load.
function captureStadium() {
  return {
    fog: scene.fog,
    lights: lights.map((light) => ({ color: light.color.clone(), intensity: light.intensity })),
  }
}
let stadium: ReturnType<typeof captureStadium> | undefined
let valley: ReturnType<typeof buildValley> | undefined

export function setGround(id: string) {
  const night = (stadium ??= captureStadium())
  const outdoors = id === 'skardu' || id === 'valley'
  if (outdoors) valley ??= buildValley()
  daylight.value = outdoors
  soil.value = id === 'skardu'
  nightStands.visible = !outdoors
  if (valley) {
    valley.root.visible = outdoors
    valley.soilEnd.visible = soil.value
    valley.grassEnd.visible = !soil.value
  }
  const evening = id === 'valley'
  scene.fog = outdoors ? new T.FogExp2(evening ? 0xfbc799 : 0xbdd0db, 0.0038) : night.fog
  skylight.intensity = outdoors ? 1.15 : 0.53
  lights.forEach((light, i) => {
    light.color.copy(night.lights[i].color)
    light.intensity = night.lights[i].intensity
    if (!outdoors) return
    light.intensity = [evening ? 3.25 : 3.52, 0.45, 0.22, 0.12][i]
    if (!i) light.color.setHex(evening ? 0xffc189 : 0xffe8c8)
  })
}

// Fixed scenery is batched by primitive. A switch back to the stadium just
// hides the group. A second outdoor match reuses all geometry and textures.
function buildValley() {
  const root = new T.Group()
  root.name = 'Skardu valley'
  scene.add(root)
  buildRange(root)
  let seed = 1731
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const pick = (colors: number[]) => colors[Math.floor(random() * colors.length)]
  const paint = new T.Color()
  const transform = new T.Object3D()
  function batch(geometry: T.BufferGeometry, count: number) {
    const items = new T.InstancedMesh(geometry, new T.MeshLambertMaterial(), count)
    items.count = 0
    root.add(items)
    return (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      color: number,
      roll = 0,
    ) => {
      transform.position.set(x, y, z)
      transform.scale.set(w, h, d)
      transform.rotation.z = roll
      transform.updateMatrix()
      items.setMatrixAt(items.count, transform.matrix)
      items.setColorAt(items.count++, paint.setHex(color))
    }
  }
  const block = batch(new T.BoxGeometry(), 3200)
  const foliage = batch(new T.IcosahedronGeometry(1), 1200)
  const fan = batch(new T.IcosahedronGeometry(1), 4800)
  const stone = [0x948479, 0x827871, 0x726759, 0x87786b, 0x6f665d]
  const apricot = [0x524d22, 0x949044, 0x887029, 0xa79235, 0x536230, 0x354a23]
  const walls = [0xc6b19a, 0xd2c2a9, 0x9a866e, 0x946352, 0x778d86, 0xa59888]
  const clothes = [0x212531, 0x455462, 0xe4dfcd, 0x584a46, 0x933331, 0x355577, 0x332d2c, 0x216652]
  const people = [0xa96c4a, 0xbc855e, 0x7c513c, 0xce946a]
  block(52.5, -0.57, 0, 235, 1, 195, 0x97795d)
  // Whitewashed stone terraces have a central walkway at the tunnel.
  for (const s of [-1, 1]) {
    for (const end of [-1, 1]) {
      const mid = 52.5 + end * 32
      block(mid, 0.5, 40.4 * s, 57, 1, 1, 0xd9d2bb)
      for (let row = 0; row < 8; row++) {
        const y = 1 + row * 0.45,
          z = s * (41.3 + 0.9 * row)
        block(mid, y * 0.5, z, 57, y, 0.97, pick(stone))
        block(mid, y, z, 57, 0.08, 1, 0xb1a89a)
        for (let j = 0; j < 69; j++) {
          if (j % 17 < 2 || random() < (mobileGpu ? 0.59 : 0.36)) continue
          const x = mid - 27.6 + j * 0.8 + random() * 0.22
          const h = 0.55 + random() * 0.24
          fan(x, y + 0.27, z, 0.33, h * 0.65, 0.24, pick(clothes), random() * 0.36 - 0.18)
          fan(x, y + 0.29 + h * 0.66, z, 0.155, 0.19, 0.17, pick(people))
          if (random() < 0.7)
            fan(x, y + 0.43 + h * 0.66, z, 0.168, 0.1, 0.17, random() < 0.8 ? 0x211d1e : 0xe0d9bd)
        }
      }
      block(mid, 4.84, s * 48.6, 57, 0.94, 0.42, 0xded4bd)
      for (let j = -3; j <= 3; j++) block(mid + j * 9, 4.94, s * 48.6, 0.5, 1.2, 0.57, 0xbab098)
    }
    block(52.5 + 62 * s, 0.98, 0, 0.5, 2, 82, 0xd5cbb8)
    for (let i = -8; i <= 8; i++) block(52.5 + 62 * s, 1.04, i * 5, 0.71, 2.28, 0.7, 0x9b9081)
  }
  function house(x: number, z: number, w: number, floors: number, color: number) {
    const side = Math.sign(z),
      h = floors * 3.25
    block(x, h / 2, z, w, h, 7, color)
    block(x, h, z, w + 0.9, 0.28, 7.9, 0x51483b)
    for (let f = 0; f < floors; f++) {
      const y = 1.6 + 3.25 * f
      block(x, y - 1.37, z - 3.65 * side, w + 0.25, 0.19, 0.62, 0xe2d4bd)
      for (let j = 1; j < w - 1; j += 2.3) {
        block(x - w * 0.5 + j, y, z - 3.53 * side, 1.33, 1.68, 0.15, 0x2b353d)
        block(x - w * 0.5 + j, y + 0.76, z - 3.7 * side, 1.54, 0.14, 0.6, 0x645848)
      }
    }
  }
  for (const s of [-1, 1]) {
    for (let i = -6; i <= 6; i++) {
      const x = 52.5 + i * 11.4
      if (i === -2 && s === -1) house(x, -54, 16, 5, 0x24734f)
      else
        house(
          x,
          s * (56 + random() * 10),
          8 + random() * 5,
          1 + Math.floor(random() * 3),
          pick(walls),
        )
    }
    for (let i = 0; i < 95; i++) {
      const along = i < 65
      const x = along ? random() * 148 - 21.5 : 52.5 + s * (67 + random() * 12)
      const z = along ? s * (50 + random() * 9) : random() * 94 - 47
      if (z < 0 && Math.abs(x - 30) < 8) continue
      const h = 5 + random() * (along ? 11 : 6)
      block(x, h * 0.35, z, 0.19, h * 0.7, 0.18, 0x4c3927)
      const base = random() > 0.4 ? 1.1 : 1.9
      for (let k = 0; k < 5; k++) {
        const r = base * (1 - 0.14 * k)
        foliage(
          x + random() - 0.5,
          h * (0.4 + 0.129 * k),
          z + random() - 0.5,
          r,
          h * 0.18,
          r,
          pick(apricot),
          random() * 0.2 - 0.1,
        )
      }
    }
  }
  // Painted pitch-side boards. The two outdoor surfaces share the skyline.
  function boards(label: string, color: string) {
    const group = new T.Group()
    root.add(group)
    const { ctx, tex } = canvas(1024, 96)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1024, 96)
    ctx.fillStyle = '#f5ead2'
    ctx.font = 'italic 800 68px "Barlow Condensed", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(label, 512, 72, 790)
    for (const edge of [28, 876]) {
      ctx.beginPath()
      ctx.moveTo(edge, 76)
      ctx.lineTo(edge + 48, 13)
      ctx.lineTo(edge + 75, 49)
      ctx.lineTo(edge + 90, 30)
      ctx.lineTo(edge + 120, 76)
      ctx.fill()
    }
    const face = new T.PlaneGeometry(12, 1.1)
    const material = new T.MeshBasicMaterial({ map: tex })
    for (const s of [-1, 1]) {
      for (const x of [10, 39, 66, 95]) {
        mesh(face, material, x, 0.56, 39.8 * s, group).rotation.y = s > 0 ? Math.PI : 0
      }
      for (const z of [-16, 16]) {
        mesh(face, material, 52.5 + 61.62 * s, 1, z, group).rotation.y = (-s * Math.PI) / 2
      }
    }
    return group
  }
  return {
    root,
    soilEnd: boards('SKARDU   •   BALTISTAN', '#0d5343'),
    grassEnd: boards('VALLEY PARK', '#203659'),
  }
}

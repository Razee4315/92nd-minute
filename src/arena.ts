import * as T from 'three'
import { Vector3 as V } from 'three'
import { numbers, reserves } from './match'
import { athlete } from './athlete'
import { players, position, smooth, clamp, playerHeight } from './play'
import { strike } from './strike'
import { matchBall, football } from './equipment'
import { camera, scene, matchNight, shadow, renderer, moveLights, canvas, mesh, lights } from './stage'
import { render, quality, level } from './lens'
import './stadium'
import { cutGrass } from './grass'
import { indicators } from './indicators'
import {
  launch,
  origin,
  wall,
  jump,
  trace,
  sampleShot,
  type Setup,
  type Aim,
  type Shot,
} from './freekick'
import {
  createChallengeKeeperState,
  solveChallengeKeeper,
  type ChallengeKeeperContext,
} from './challengeKeeper'

matchNight.value = true
const heads = ['m301', 'm021', 'm019', 'm007', 'm010', 'm026', 'm001', 'm300']
const tones: Record<string, number> = {
  m007: 0x935f49,
  m300: 0xb7896b,
  m019: 0xfff5ee,
  m026: 0xffede4,
}
const attack = new URLSearchParams(location.search).has('break')
const fullMatch = !attack && !new URLSearchParams(location.search).has('kick')
for (let i = heads.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1))
  ;[heads[i], heads[j]] = [heads[j], heads[i]]
}
const turf = attack || fullMatch ? null : cutGrass()
const roster = fullMatch
  ? [...numbers.flat(), ...reserves.map((r) => r.number)]
  : attack
    ? [10, -1, -8, -6, 20, 21]
    : [10, -1, -8, -6, -2, -16, -19]
export const squad = await Promise.all(
  roster.map((id, i) =>
    athlete(
      // The supplied event contains 21 paths. The live match supplies the extra forward's movement.
      players.find((p) => p.id === id) ?? {
        ...players.find((p) => p.id === (id < 0 ? -20 : 10))!,
        id,
        height: playerHeight(id),
      },
      heads[i % heads.length],
      tones[heads[i % heads.length]],
    ),
  ),
)
export const [striker, keeper, ...line] = squad
export const byNumber = new Map(roster.map((number, i) => [number, squad[i]]))
export function setKits(ours: number, theirs: number) {
  squad.forEach((actor, i) => actor.setClub(roster[i] > 0 ? ours : theirs))
}

export const referee = await athlete({ ...players[0], id: 0, height: 1.83 }, 'm019', tones.m019)
referee.group.visible = false
const card = new T.Mesh(
  new T.BoxGeometry(0.137, 0.003, 0.091),
  new T.MeshStandardMaterial({ roughness: 0.55 }),
)
// Local X runs from the wrist through the fingers. Keep the bottom edge in the grip.
card.position.set(0.174, 0.023, 0.012)
card.rotation.x = 0.55
card.visible = false
referee.group.getObjectByName('_R_Hand')!.add(card)
export function showCard(color: 'yellow' | 'red' | null) {
  card.visible = color !== null
  card.material.color.setHex(color === 'red' ? 0xff1015 : 0xffeb00)
  card.material.emissive.copy(card.material.color).multiplyScalar(0.38)
}
export function gameBall(p: V, q: T.Quaternion, t: number, held = false) {
  matchBall(p, q, t)
  const scale = held
    ? 1
    : 1 + (fullMatch ? 0.46 : 0.23) * smooth((camera.position.distanceTo(p) - 6) / 12)
  football.scale.multiplyScalar(scale)
  football.position.y += 0.11 * (scale - 1)
  shade.position.copy(p).y = 0.013
  shade.material.opacity = 1 / (1 + Math.max(0, p.y - 0.11) * 1.7)
}
export const shade = shadow(0.52)
const zero = new V(),
  up = new V(0, 1, 0)
lights[0].shadow.radius = 1.8
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const mix = T.MathUtils.lerp
const plane = new T.Plane(new V(-1, 0, 0), 105)
const pointer = new T.Raycaster()
export function pitchPoint(x: number, y: number) {
  pointer.setFromCamera(new T.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera)
  return pointer.ray.intersectPlane(plane, new V())
}
export function screen(v: V) {
  const u = v.clone().project(camera)
  return { x: ((u.x + 1) * innerWidth) / 2, y: ((1 - u.y) * innerHeight) / 2 }
}

// A ribbon between the lower stand and the pitch, with light banks
// aimed down the pitch and a cooler rim on the players.
const ribbon = canvas(2048, 96)
const ctx = ribbon.ctx
ctx.fillStyle = '#122354'
ctx.fillRect(0, 0, 2048, 96)
for (let i = 0; i < 4; i++) {
  ctx.save()
  ctx.translate(i * 512, 0)
  ctx.fillStyle = '#a6bdec'
  ctx.font = 'italic 900 52px Arial'
  ctx.fillText('92ND MINUTE', 28, 68)
  for (let j = 0; j < 5; j++) {
    ctx.fillStyle = j % 2 ? '#236bfb' : '#e52258'
    ctx.beginPath()
    ctx.moveTo(405 + j * 22, 0)
    ctx.lineTo(422 + j * 22, 0)
    ctx.lineTo(369 + j * 22, 96)
    ctx.lineTo(352 + j * 22, 96)
    ctx.fill()
  }
  ctx.restore()
}
ribbon.tex.wrapS = T.RepeatWrapping
ribbon.tex.repeat.x = 3
ctx.fillStyle = '#0a1c3c'
ctx.fillRect(650, 0, 748, 96)
const boards = mesh(
  new T.PlaneGeometry(80, 0.87),
  new T.MeshBasicMaterial({ map: ribbon.tex }),
  111.94,
  0.47,
  0,
)
boards.rotation.y = -Math.PI / 2
const bank = canvas(1024, 384),
  c = bank.ctx
for (let row = 0; row < 3; row++)
  for (let j = 0; j < 14; j++) {
    const x = 97 + j * 64,
      y = 145 + row * 46
    const glow = c.createRadialGradient(x, y, 5, x, y, 82)
    glow.addColorStop(0, '#efffff')
    glow.addColorStop(0.28, '#bddfff9a')
    glow.addColorStop(1, '#429aff00')
    c.fillStyle = glow
    c.fillRect(x - 82, y - 82, 164, 164)
    c.fillStyle = '#fff'
    c.fillRect(x - 19, y - 12, 38, 24)
  }
for (const side of [-1, 1]) {
  const array = new T.Sprite(
    new T.SpriteMaterial({
      map: bank.tex,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      fog: false,
    }),
  )
  array.scale.set(6.8, 1.98, 1)
  array.position.set(114.7, 5.65, side * 8.36)
  scene.add(array)
  const flare = canvas(256, 128)
  const g = flare.ctx.createRadialGradient(128, 64, 0, 128, 64, 116)
  g.addColorStop(0, '#deffffaf')
  g.addColorStop(0.3, '#78bdff48')
  g.addColorStop(1, '#3283ff00')
  flare.ctx.fillStyle = g
  flare.ctx.fillRect(0, 0, 256, 128)
  const halo = new T.Sprite(
    new T.SpriteMaterial({
      map: flare.tex,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  )
  halo.position.copy(array.position)
  halo.scale.set(16, 9.1, 1)
  scene.add(halo)
}
lights[1].color.setHex(0xbfdeff)
lights[1].intensity = 1.94
lights[2].intensity = 0.87
scene.fog = new T.FogExp2(0x213459, 0.0055)
const rim = new T.DirectionalLight(0x94ceff, 0.86)
rim.position.set(25, 9, 1)
scene.add(rim)
const dotMat = new T.MeshBasicMaterial({ color: 0xfffbe1, transparent: true, opacity: 0.89 })
const guide = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), dotMat, 28)
guide.visible = false
guide.frustumCulled = false
scene.add(guide)
const marker = new T.Object3D()
let guideKey = ''
function trajectory(s: Setup, a: Aim, power: number) {
  const key = [s.distance, s.offset, a.y, a.z, a.curl, power].join()
  if (key === guideKey) return
  guideKey = key
  const path = trace(s, a, power)
  let n = 0
  for (let i = 1; i <= 22; i++) {
    const f = (0.084 + i * 0.038) * (path.length - 1)
    marker.position.lerpVectors(path[Math.floor(f)], path[Math.ceil(f)], f % 1)
    marker.scale.setScalar(0.021 + 0.00115 * i)
    marker.updateMatrix()
    guide.setMatrixAt(n++, marker.matrix)
  }
  guide.count = n
  guide.instanceMatrix.needsUpdate = true
}

export function resize() {
  const cap = [620000, 1250000, 2350000][quality]
  // An old landscape canvas must never enlarge the mobile layout viewport on rotation.
  const { clientWidth: width, clientHeight: height } = document.documentElement
  renderer.setPixelRatio(Math.min(devicePixelRatio, Math.sqrt(cap / (width * height)), 2))
  renderer.setSize(width, height, false)
  camera.aspect = width / height
}
export function graphics(q: number) {
  level(q)
  resize()
}
Object.assign(renderer.domElement.style, {
  position: 'fixed',
  inset: '0',
  width: '100%',
  height: '100%',
})
resize()

function footballers(
  s: Setup,
  clock: number,
  t: number,
  shot: Shot | null,
  spot: V,
  ball: V,
  angle: number,
  celebrating: boolean,
) {
  const idle = 1 - smooth((t + 0.87) / 0.31)
  const phone = clamp((1.27 - camera.aspect) / 0.74)
  const lane = mix(-0.84, -0.48, phone)
  for (const rig of [striker, keeper, ...line]) {
    rig.group.position.setScalar(0)
    rig.group.rotation.set(0, 0, 0)
    rig.group.scale.setScalar(1)
    rig.group.updateMatrix()
    rig.group.updateMatrixWorld()
  }
  const local = position(players[3], Math.max(-0.87, t))
  local.lerp(strike.clone().add(new V(-3.29, -0.11, lane)), idle)
  // Ease into the approach and align the strike frame with the ball.
  const step = smooth((t + 0.85) / 0.53)
  local.z = mix(strike.z + lane, local.z, step)
  const bodyYaw = Math.PI / 2 - 0.29 * idle
  if (!celebrating)
    striker(
      Math.min(t, 1.75),
      t < -0.49
        ? { at: local, heading: bodyYaw, clock, idle }
        : t > 0.53
          ? {
              at: local.lerp(position(players[3], 0.93), smooth((t - 0.53) / 0.8)),
              heading: Math.PI / 2,
              clock,
              idle: smooth((t - 0.55) / 0.7),
            }
          : undefined,
    )
  const barrier = wall(s)
  line.forEach((fn, i) => {
    fn.group.visible = i < s.count
    if (!fn.group.visible) return
    const at = barrier[i]
    const facing = Math.atan2(spot.x - at.x, spot.z - at.z)
    const delay = (i % 3) * 0.023
    const load =
      Math.max(0, 1 - Math.abs(t - 0.086 - delay) / 0.13) +
      0.58 * Math.max(0, 1 - Math.abs(t - 0.63 - delay) / 0.12)
    const defeat = shot?.scored ? smooth((t - shot.event - i * 0.073) / 0.56) : 0
    const turn = smooth((t - 0.56 - i * 0.049) / 0.68) * (i % 2 ? 1 : -1)
    at.y = jump(t, i)
    fn(-0.86 + 0.04 * Math.sin(clock * 1.13 + i), {
      at,
      heading: facing + turn * 1.1,
      clock,
      idle: 1,
      wall: true,
      load,
      defeat,
    })
  })
  animateKeeper(s.keeper, clock, t, shot, { ball, spot, setPiece: true })
}

const keeperScale = playerHeight(-1) / 1.821
const challengeKeeperState = createChallengeKeeperState()

export function animateKeeper(
  base: number,
  clock: number,
  t: number,
  shot: Shot | null,
  context?: ChallengeKeeperContext,
) {
  keeper.group.position.setScalar(0)
  keeper.group.rotation.set(0, 0, 0)
  keeper.group.scale.setScalar(1)
  keeper.group.updateMatrix()
  keeper.group.updateMatrixWorld()
  const ball =
    context?.ball ??
    (shot
      ? sampleShot(shot, Math.max(0, t)).p
      : football.position.x > 40
        ? new V(football.position.x, Math.max(0.11, football.position.y), football.position.z)
        : undefined)
  keeper(
    -1.3,
    solveChallengeKeeper(challengeKeeperState, base, clock, t, shot, keeperScale, {
      ...context,
      ball,
    }),
  )
}

export function drawGame(
  s: Setup,
  a: Aim,
  power: number,
  clock: number,
  t: number,
  shot: Shot | null,
  replay: boolean,
) {
  const spot = origin(s)
  const state = shot
    ? sampleShot(shot, t)
    : { p: spot, q: new T.Quaternion().setFromAxisAngle(up, 0.65), v: zero }
  const { p, q } = state
  const angle = Math.atan2(-s.offset, s.distance)
  const forward = new V(Math.cos(angle), 0, Math.sin(angle))
  const right = new V(-forward.z, 0, forward.x)
  const aspect = camera.aspect,
    phone = clamp((1.35 - aspect) / 0.8)
  const celebrate = shot?.scored && !replay && !reduced.matches ? Math.max(0, t - shot.event - 0.43) : 0
  const chase = shot && !reduced.matches ? smooth((t + 0.37) / (shot.event + 0.68)) : 0
  const look = new V(105, 1.05, 0)
  const eye = camera.position
  eye.copy(spot).addScaledVector(forward, -8.35 - 1.45 * phone + chase * (s.distance - 4 - 8.5 * phone))
  eye.addScaledVector(right, 0.38 - 0.24 * phone)
  eye.y = mix(1.25 + phone * 0.81, 2.91, chase) + 2.24 * Math.sin(chase * Math.PI)
  look.y = mix(-0.27 - 0.86 * phone, 1.42, chase) + 0.84 * Math.sin(chase * Math.PI)
  camera.fov = 28 + phone * 11 - 4 * chase
  if (replay && shot) {
    const blend = smooth((t + 0.005) / 0.41)
    eye.copy(spot).addScaledVector(forward, 1.8).addScaledVector(right, 4.35).setY(0.84)
    eye.lerp(new V(97, 2.55, shot.reach > 0 ? -8 : 8), blend)
    look
      .copy(spot)
      .addScaledVector(forward, mix(-2.34, -0.42, smooth((t + 0.72) / 0.68)))
      .setY(0.83)
      .lerp(p, smooth((t + 0.115) / 0.19))
    camera.fov = 31 + phone * 26 + blend * 12
  }
  footballers(s, clock, t, shot, spot, p, angle, celebrate > 0)
  if (celebrate > 0) {
    // Move from the last recovery step into a front tracking shot.
    const heading = -0.38
    const dir = new V(Math.sin(heading), 0, Math.cos(heading))
    const runner = position(players[3], 0.93)
      .setY(0)
      .addScaledVector(dir, celebrate * 6.32)
    striker(-1.3, {
      at: runner,
      heading,
      clock,
      idle: 0,
      pace: 6.32,
      cycle: 0.32 + celebrate * 1.97,
      lead: true,
      celebrate,
    })
    look.copy(runner).sub(strike).applyAxisAngle(up, -angle).add(spot).setY(1.04)
    eye.copy(look).add(new V(-3.1, 0.26, 4.95).applyAxisAngle(up, -angle))
    camera.fov = 27 + phone * 15
  }
  // Both the approach and celebration solve joints in the striker's local space.
  const group = striker.group
  group.rotation.y = -angle
  group.position.copy(spot).sub(strike.clone().applyAxisAngle(up, -angle))
  group.position.y = 0
  camera.lookAt(look)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  turf?.(spot)
  gameBall(p, q, t)
  guide.visible = !shot
  if (!shot) trajectory(s, a, power)
  indicators(spot, launch(s, a, power).v, t, shot, clock)
  moveLights(spot.clone().lerp(new V(105, 0, 0), 0.52))
  const age = shot?.netTime ? t - shot.netTime : -1
  const hit = shot?.netTime ? sampleShot(shot, shot.netTime).p : p
  const focus = celebrate ? look : shot ? p : spot.clone().addScaledVector(forward, 1)
  render(clock, focus, zero, {
    bars: 0,
    fade: 1,
    aperture: celebrate ? 7 : replay ? 5 : 1.25,
    hit: { age, y: hit.y, z: hit.z, depth: Math.max(0, p.x - 106.68) },
  })
}

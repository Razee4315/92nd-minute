import * as T from 'three'
import { Vector3 as V } from 'three'
import { numbers, reserves } from './match'
import { athlete, dressOfficials } from './athlete'
import { players, position, smooth, clamp, playerHeight } from './play'
import { strike } from './strike'
import { matchBall, football } from './equipment'
import {
  camera,
  scene,
  matchNight,
  resurface,
  nightStands,
  shadow,
  renderer,
  moveLights,
  canvas,
  lights,
  mobileGpu,
} from './stage'
import { render, quality, level } from './lens'
import { setPlayerDetail } from './playerBatch'
import './stadium'
import { teams } from './clubs'
import { readSeason, rounds as totalRounds, seasonKey, userFixture } from './league'
import {
  notifyCardEvent,
  setStadiumClubs,
  stadiumUniforms,
  updateBallTelemetry,
  updateFreeKickMood,
} from './stadiumAtmosphere'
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
import {
  assistantIdentities,
  headToneHex,
  identityForRosterSlot,
  officialIdentity,
  rosterHead,
} from './rosterIdentities'
import { enlist } from './officials'
import { chooseOfficialKit } from './officialKit'

matchNight.value = true
resurface()
const attack = new URLSearchParams(location.search).has('break')
const fullMatch = !attack && !new URLSearchParams(location.search).has('kick')
const turf = attack || fullMatch ? null : cutGrass()
const roster = fullMatch
  ? [...numbers.flat(), ...reserves.map((r) => r.number)]
  : attack
    ? [10, -1, -8, -6, 20, 21]
    : [10, -1, -8, -6, -2, -16, -19]
const rosterHeads = roster.map((id) => rosterHead(id))
export const squad = await Promise.all(
  roster.map((id, i) =>
    athlete(
      // The supplied event contains 21 paths. The live match supplies the extra forward's movement.
      players.find((p) => p.id === id) ?? {
        ...players.find((p) => p.id === (id < 0 ? -20 : 10))!,
        id,
        height: playerHeight(id),
      },
      rosterHeads[i],
      headToneHex(rosterHeads[i]),
    ),
  ),
)
export const [striker, keeper, ...line] = squad
/** The referee and his assistants, once they are here. */
const officials: { setClub: (index: number) => void }[] = []
export const byNumber = new Map(roster.map((number, i) => [number, squad[i]]))
let selectedFaces: Promise<void[]> = Promise.resolve([])
export const featuredReady = () => selectedFaces
export function setKits(homeKit: number, awayKit: number, isAway = false) {
  selectedFaces = Promise.all(squad.map((actor, i) => {
    const id = roster[i]
    const club = id > 0 ? homeKit : awayKit
    const identity = identityForRosterSlot(club, id)
    actor.setClub(club)
    actor.setName(identity.name)
    return actor.setLook(identity, teams[club]?.secondary)
  }))
  const home = teams[homeKit], away = teams[awayKit]
  if (home && away) dressOfficials(chooseOfficialKit(home, away))
  for (const man of officials) man.setClub(0)
  setStadiumClubs(isAway ? awayKit : homeKit, isAway ? homeKit : awayKit)
}
setKits(...savedKits())

function validClub(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < teams.length
}

function rivalFor(ours: number, candidate?: unknown): number {
  if (validClub(candidate) && candidate !== ours) return candidate
  return teams.length > 1 ? (ours + 1) % teams.length : 0
}

// Inherit the active unfinished Night League club (92.league.v1) or saved club preference (92.club),
// falling back cleanly to Skardu (0) vs Shigar (1) when nothing is saved.
export function savedKits(): [number, number] {
  const fallback: [number, number] = [0, Math.min(1, teams.length - 1)]
  try {
    if (typeof localStorage === 'undefined') return fallback

    let leagueKits: [number, number] | null = null
    let leagueUpdatedAt = 0
    const season = readSeason(localStorage.getItem(seasonKey))
    if (season && validClub(season.club) && season.results.length < totalRounds) {
      const next = userFixture(season)
      const opponent = next ? (next[0] === season.club ? next[1] : next[0]) : undefined
      leagueKits = [season.club, rivalFor(season.club, opponent)]
      const ts = (season as { updatedAt?: unknown }).updatedAt
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) leagueUpdatedAt = ts
    }

    let clubKits: [number, number] | null = null
    let clubUpdatedAt = 0
    const raw = localStorage.getItem('92.club')
    if (raw && raw.trim() !== '') {
      try {
        const trimmed = raw.trim()
        const direct = Number(trimmed)
        if (validClub(direct)) {
          clubKits = [direct, rivalFor(direct)]
        } else if (trimmed.includes(',') && !trimmed.startsWith('{') && !trimmed.startsWith('[')) {
          const parts = trimmed.split(',').map((s) => Number(s.trim()))
          if (validClub(parts[0])) clubKits = [parts[0], rivalFor(parts[0], parts[1])]
        } else {
          const parsed = JSON.parse(trimmed) as unknown
          if (Array.isArray(parsed) && validClub(parsed[0])) {
            clubKits = [parsed[0], rivalFor(parsed[0], parsed[1])]
          } else if (parsed && typeof parsed === 'object') {
            const obj = parsed as Record<string, unknown>
            const ours = obj.club ?? obj.ours ?? obj.home
            const theirs = obj.rival ?? obj.theirs ?? obj.away
            if (validClub(ours)) {
              clubKits = [ours, rivalFor(ours, theirs)]
              if (
                typeof obj.updatedAt === 'number' &&
                Number.isFinite(obj.updatedAt) &&
                obj.updatedAt > 0
              ) {
                clubUpdatedAt = obj.updatedAt
              }
            }
          }
        }
      } catch {
        // Ignore malformed 92.club payload so an active league still loads cleanly.
      }
    }

    if (clubKits && (!leagueKits || (clubUpdatedAt > 0 && clubUpdatedAt > leagueUpdatedAt))) {
      return clubKits
    }
    if (leagueKits) return leagueKits
  } catch {
    // Ignore storage/parse errors in restricted WebViews.
  }
  return fallback
}

export function applySavedKits(): [number, number] {
  const [ours, theirs] = savedKits()
  setKits(ours, theirs)
  return [ours, theirs]
}

const refHead = rosterHead(0)
export const referee = await athlete({ ...players[0], id: 0, height: 1.83 }, refHead, headToneHex(refHead))
referee.setLook(officialIdentity)
referee.group.visible = false
officials.push(referee)
// Two assistants run the lines, but only where there are lines to run.
if (fullMatch)
  enlist(
    await Promise.all(
      assistantIdentities.map(async (identity, i) => {
        const man = { ...players[0], id: 0, height: i ? 1.76 : 1.8 }
        const head = rosterHead(identity.number)
        const actor = await athlete(man, head, headToneHex(head))
        actor.setLook(identity)
        officials.push(actor)
        // Number 0 got him the referee's kit. A number of his own gives him habits of his own.
        man.id = identity.number
        actor.group.visible = false
        return actor
      }),
    ),
    scene,
    camera,
  )
const card = new T.Mesh(
  new T.BoxGeometry(0.137, 0.003, 0.091),
  new T.MeshStandardMaterial({ roughness: 0.55 }),
)
// Local X runs from the wrist through the fingers. Keep the bottom edge in the grip.
card.position.set(0.174, 0.023, 0.012)
card.rotation.x = 0.55
card.updateMatrix()
card.matrixAutoUpdate = false
card.frustumCulled = false
card.visible = false
scene.add(card)
const cardHand = referee.group.getObjectByName('_R_Hand')!
// The hand is not in the scene graph, so follow it just before drawing.
// Fingers turn it far enough that the lens sees its face and never just the edge.
const cardLens = new V()
const cardSeen = 0.7
card.onBeforeRender = (_renderer, _scene, lens) => {
  cardHand.updateWorldMatrix(true, false)
  cardHand.worldToLocal(cardLens.setFromMatrixPosition(lens.matrixWorld)).sub(card.position)
  let off = Math.atan2(cardLens.z, cardLens.y) - 0.55
  off -= Math.PI * Math.round(off / Math.PI)
  card.rotation.x = 0.55 + Math.sign(off) * Math.max(0, Math.abs(off) - cardSeen)
  card.updateMatrix()
  card.matrixWorld.multiplyMatrices(cardHand.matrixWorld, card.matrix)
}
export function showCard(color: 'yellow' | 'red' | null) {
  card.visible = color !== null
  card.material.color.setHex(color === 'red' ? 0xff1015 : 0xffeb00)
  card.material.emissive.copy(card.material.color).multiplyScalar(0.38)
  notifyCardEvent(color)
}
const usualLens = Math.tan((17.75 * Math.PI) / 180)
/** A phone, where the ball is only a few pixels across. */
export const smallScreen = () => mobileGpu && Math.min(innerWidth, innerHeight) < 480
export function gameBall(p: V, q: T.Quaternion, t: number, held = false, impulse?: V) {
  matchBall(p, q, t, impulse)
  updateBallTelemetry(p, t, held)
  // A ball far off is drawn a little larger, or it is lost. What counts is how large it is on the
  // screen, so a long lens counts as standing nearer.
  const far = (camera.position.distanceTo(p) * Math.tan((camera.fov * Math.PI) / 360)) / usualLens
  const scale = held
    ? 1
    : 1 + 0.22 * smooth((far - 6) / 12) + (fullMatch ? (smallScreen() ? 0.28 : 0.12) * smooth((far - 24) / 12) : 0)
  football.scale.multiplyScalar(scale)
  const height = Math.max(0, p.y - 0.11)
  // Only a ball on the ground would sink into it. In the air it has to stay where the boot and the brow are.
  football.position.y += 0.11 * (scale - 1) * (1 - smooth(height / 0.35))
  const shadowSize = 0.62 * scale * (1 + Math.min(1.45, height * 0.28))
  shade.scale.set(shadowSize, shadowSize, 1)
  shade.position.copy(p).y = 0.013
  shade.material.opacity = 0.94 / (1 + height * 1.65)
}
export const shade = shadow(0.52)
const zero = new V(),
  up = new V(0, 1, 0)
lights[0].shadow.radius = 1.8
const reduced =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
const mix = T.MathUtils.lerp
const plane = new T.Plane(new V(-1, 0, 0), 105)
const pointer = new T.Raycaster()
const pointerNdc = new T.Vector2()
const screenProj = new V()
export function pitchPoint(x: number, y: number) {
  pointerNdc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2)
  pointer.setFromCamera(pointerNdc, camera)
  return pointer.ray.intersectPlane(plane, new V())
}
export function screen(v: V) {
  screenProj.copy(v).project(camera)
  return { x: ((screenProj.x + 1) * innerWidth) / 2, y: ((1 - screenProj.y) * innerHeight) / 2 }
}

lights[1].color.setHex(0xbfdeff)
lights[1].intensity = 1.94
lights[2].intensity = 0.87
scene.fog = new T.FogExp2(0x213459, 0.0055)
// Colour and strength for each ground and sky come from setGround. It is found there as the one
// light that is not in `lights`.
const rim = new T.DirectionalLight(0x94ceff, 0.86)
rim.position.set(25, 9, 1)
rim.visible = !mobileGpu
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

let lowResolution = false
// Drop a little sharpness before dropping a whole quality tier: it is far less visible.
let sharpness = 1
export function easeResolution() {
  if (sharpness < 0.7) return false
  sharpness -= 0.17
  resize()
  return true
}
/** A slow spell must not leave the picture soft for the rest of the day. */
export function restoreResolution() {
  if (sharpness === 1) return
  sharpness = 1
  resize()
}
export function resize() {
  const cap = mobileGpu
    ? [lowResolution ? 340000 : 520000, 920000, 1650000][quality]
    : [lowResolution ? 390000 : 620000, 1250000, 2350000][quality]
  const budget = cap * sharpness
  // An old landscape canvas must never enlarge the mobile layout viewport on rotation.
  const { clientWidth: width, clientHeight: height } = document.documentElement
  if (!width || !height) return
  renderer.setPixelRatio(Math.min(devicePixelRatio, Math.sqrt(budget / (width * height)), 2))
  renderer.setSize(width, height, false)
  camera.aspect = width / height
}
export function graphics(q: number, conserve = false) {
  lowResolution = conserve
  sharpness = 1
  level(q)
  setPlayerDetail(q, mobileGpu)
  resize()
}
Object.assign(renderer.domElement.style, {
  position: 'fixed',
  inset: '0',
  width: '100%',
  height: '100%',
})
resize()

const fkStrikeIdle = new V()
const freeKickRigs = [striker, keeper, ...line]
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
  for (let i = 0; i < freeKickRigs.length; i++) {
    const rig = freeKickRigs[i]
    rig.group.position.setScalar(0)
    rig.group.rotation.set(0, 0, 0)
    rig.group.scale.setScalar(1)
    rig.group.updateMatrix()
    rig.group.updateMatrixWorld()
  }
  const local = position(players[3], Math.max(-0.87, t))
  fkStrikeIdle.set(strike.x - 3.29, strike.y - 0.11, strike.z + lane)
  local.lerp(fkStrikeIdle, idle)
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
const keeperBallBuf = new V()
const idleQuat = new T.Quaternion().setFromAxisAngle(up, 0.65)
const fkForward = new V()
const fkRight = new V()
const fkLook = new V()
const fkGoalCenter = new V(105, 0, 0)
const fkReplayTarget = new V()
const fkDir = new V()
const fkStrikeRotated = new V()
const fkOffsetRotated = new V()
const fkLightTarget = new V()
const fkFocus = new V()
const fkIdleState = { p: new V(), q: idleQuat, v: zero }
const fkHit = { age: -1, y: 0, z: 0, depth: 0 }
const fkFilm = { bars: 0, fade: 1, aperture: 1.25, hit: fkHit }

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
        ? keeperBallBuf.set(football.position.x, Math.max(0.11, football.position.y), football.position.z)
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
  let state: { p: V; q: T.Quaternion; v: V }
  if (shot) {
    state = sampleShot(shot, t)
  } else {
    fkIdleState.p.copy(spot)
    state = fkIdleState
  }
  const { p, q } = state
  const angle = Math.atan2(-s.offset, s.distance)
  fkForward.set(Math.cos(angle), 0, Math.sin(angle))
  fkRight.set(-fkForward.z, 0, fkForward.x)
  const aspect = camera.aspect,
    phone = clamp((1.35 - aspect) / 0.8)
  const celebrate = shot?.scored && !replay && !reduced.matches ? Math.max(0, t - shot.event - 0.43) : 0
  const chase = shot && !reduced.matches ? smooth((t + 0.37) / (shot.event + 0.68)) : 0
  fkLook.set(105, 1.05, 0)
  const eye = camera.position
  eye.copy(spot).addScaledVector(fkForward, -8.35 - 1.45 * phone + chase * (s.distance - 4 - 8.5 * phone))
  eye.addScaledVector(fkRight, 0.38 - 0.24 * phone)
  eye.y = mix(1.25 + phone * 0.81, 2.91, chase) + 2.24 * Math.sin(chase * Math.PI)
  fkLook.y = mix(-0.27 - 0.86 * phone, 1.42, chase) + 0.84 * Math.sin(chase * Math.PI)
  camera.fov = 28 + phone * 11 - 4 * chase
  if (replay && shot) {
    const blend = smooth((t + 0.005) / 0.41)
    eye.copy(spot).addScaledVector(fkForward, 1.8).addScaledVector(fkRight, 4.35).setY(0.84)
    fkReplayTarget.set(97, 2.55, shot.reach > 0 ? -8 : 8)
    eye.lerp(fkReplayTarget, blend)
    fkLook
      .copy(spot)
      .addScaledVector(fkForward, mix(-2.34, -0.42, smooth((t + 0.72) / 0.68)))
      .setY(0.83)
      .lerp(p, smooth((t + 0.115) / 0.19))
    camera.fov = 31 + phone * 26 + blend * 12
  }
  footballers(s, clock, t, shot, spot, p, angle, celebrate > 0)
  if (celebrate > 0) {
    // Move from the last recovery step into a front tracking shot.
    const heading = -0.38
    fkDir.set(Math.sin(heading), 0, Math.cos(heading))
    const runner = position(players[3], 0.93)
      .setY(0)
      .addScaledVector(fkDir, celebrate * 6.32)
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
    fkLook.copy(runner).sub(strike).applyAxisAngle(up, -angle).add(spot).setY(1.04)
    fkOffsetRotated.set(-3.1, 0.26, 4.95).applyAxisAngle(up, -angle)
    eye.copy(fkLook).add(fkOffsetRotated)
    camera.fov = 27 + phone * 15
  }
  // Both the approach and celebration solve joints in the striker's local space.
  const group = striker.group
  group.rotation.y = -angle
  fkStrikeRotated.copy(strike).applyAxisAngle(up, -angle)
  group.position.copy(spot).sub(fkStrikeRotated)
  group.position.y = 0
  camera.lookAt(fkLook)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  turf?.(spot)
  gameBall(p, q, t)
  updateFreeKickMood(!shot, !!shot, !!shot?.scored, replay, a.z)
  guide.visible = !shot
  if (!shot) trajectory(s, a, power)
  indicators(spot, launch(s, a, power).v, t, shot, clock)
  fkLightTarget.copy(spot).lerp(fkGoalCenter, 0.52)
  moveLights(fkLightTarget)
  const age = shot?.netTime ? t - shot.netTime : -1
  const hit = shot?.netTime ? sampleShot(shot, shot.netTime).p : p
  if (celebrate) fkFocus.copy(fkLook)
  else if (shot) fkFocus.copy(p)
  else fkFocus.copy(spot).addScaledVector(fkForward, 1)
  fkHit.age = age
  fkHit.y = hit.y
  fkHit.z = hit.z
  fkHit.depth = Math.max(0, p.x - 106.68)
  fkFilm.aperture = celebrate ? 7 : replay ? 5 : 1.25
  render(clock, fkFocus, zero, fkFilm)
}

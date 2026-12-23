import * as T from 'three'
import { Vector3 as V, Quaternion } from 'three'
import type { Match } from './match'
import { squad, byNumber, referee, gameBall, showCard } from './arena'
import { camera, moveLights, scene } from './stage'
import { quality, render } from './lens'
import { smooth, R } from './play'
import { indicators } from './indicators'
import { resetPitchEffects } from './matchView'
import type { Performance } from './liveMotion'
import { glance, liftCue, passing } from './gestures'

// What happens after the last whistle. Every pose is a function of time, so the scene can be
// skipped, replayed or scrubbed. Call `fullTime(m, seconds, champions)` once per frame.

export const fullTimeLength = 11
export const trophyLength = 17
export const finaleLength = (champions: boolean) => (champions ? trophyLength : fullTimeLength)

const gatherAt = 2.4
const podiumAt = 8.2
const liftAt = podiumAt + liftCue

const target = new V(), zero = new V(), spin = new Quaternion()
const at = new V(), ring = new V(), slot = new V(), gaze = new V(), start = new V()
const ball = new V()
const visible = new T.Frustum(), projection = new T.Matrix4(), bounds = new T.Sphere(new V(), 2)

const joy: Performance[] = ['raise', 'jump', 'pump', 'raise', 'beckon']
/** Later they get up, or go round thanking people. */
const after: (Performance | undefined)[] = ['hips', 'wipe', undefined, 'clap', 'arms', 'head', 'sleeve']
const drawn: (Performance | undefined)[] = ['hips', 'knees', 'wipe', 'hips', undefined, 'socks']
const thanks: (Performance | undefined)[] = ['clap', 'wave', 'clap', undefined, 'talk']
const way = new V()
const despair: Performance[] = ['head', 'crouch', 'hips', 'sit', 'knees', 'hips', 'kneel']

let cup: T.Group | undefined
const grip = new V()
/** The league trophy: a turned silver-gilt cup with two handles on a dark plinth. */
function trophy() {
  if (cup) return cup
  cup = new T.Group()
  const profile = [
    [0, 0.1], [0.055, 0.1], [0.05, 0.115], [0.018, 0.14], [0.014, 0.19], [0.03, 0.215], [0.075, 0.26],
    [0.098, 0.33], [0.104, 0.41], [0.116, 0.432], [0.108, 0.432], [0.094, 0.4], [0.086, 0.33], [0, 0.25],
  ].map(([x, y]) => new T.Vector2(x, y))
  const gold = new T.MeshStandardMaterial({ color: 0xe9bf55, metalness: 0.4, roughness: 0.26, emissive: 0x5c4010 })
  const base = new T.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.5 })
  cup.add(new T.Mesh(new T.LatheGeometry(profile, 28), gold))
  const plinth = new T.Mesh(new T.CylinderGeometry(0.062, 0.074, 0.1, 24), base)
  plinth.position.y = 0.05
  cup.add(plinth)
  for (const side of [-1, 1]) {
    const handle = new T.Mesh(new T.TorusGeometry(0.062, 0.009, 8, 18, Math.PI), gold)
    handle.position.set(side * 0.1, 0.335, 0)
    handle.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2
    cup.add(handle)
  }
  cup.visible = false
  scene.add(cup)
  return cup
}

/** Run from `a` to `b` starting at `begin`: fills `at`, returns speed. */
function travel(a: V, b: V, time: number, begin: number, quick: number) {
  const far = a.distanceTo(b)
  const span = Math.max(0.6, far / quick + 0.5)
  const u = Math.max(0, Math.min(1, (time - begin) / span))
  at.lerpVectors(a, b, u * u * (3 - 2 * u))
  return { speed: (far * 6 * u * (1 - u)) / span, done: begin + span }
}

let lastMatch: Match | undefined
let lastTime = Infinity

export function fullTime(m: Match, time: number, champions = false) {
  if (m !== lastMatch || time < lastTime) resetPitchEffects()
  lastMatch = m
  lastTime = time
  const [a, b] = m.stats.map((s) => s.goals)
  const winner = champions ? 0 : a === b ? -1 : a > b ? 0 : 1
  const narrow = smooth((1.45 - camera.aspect) / 0.95)
  const star = m.players.find((p) => p.team === Math.max(0, winner) && p.role === 3 && !p.sentOff) ??
    m.players.find((p) => p.team === Math.max(0, winner) && !p.sentOff)!
  const loser = m.players.find((p) => p.team === 1 - Math.max(0, winner) && p.role === 6 && !p.sentOff) ??
    m.players.find((p) => p.team !== star.team && !p.sentOff)!
  // The pile forms where the leader stood, kept clear of the touchlines.
  ring.set(Math.max(16, Math.min(89, star.pos.x)), 0, Math.max(-20, Math.min(20, star.pos.z)))
  const eye = camera.position
  let aperture = 2
  const podium = champions && time >= podiumAt
  if (time < gatherAt) {
    const t = time / gatherAt
    eye.set(star.pos.x + 2.1 - 0.9 * t, 1.05 + 0.1 * t, star.pos.z + 5.2 + 1.4 * narrow - 0.7 * t)
    target.set(star.pos.x, 1.38, star.pos.z)
    camera.fov = 32 + 10 * narrow
    aperture = 4.5
  } else if (time > 4.6 && time < 6.6 && winner >= 0) {
    // A moment with the beaten side.
    const t = (time - 4.6) / 2
    eye.set(loser.pos.x - 2.9 + 0.5 * t, 0.95, loser.pos.z + 4.6 + 1.2 * narrow)
    target.set(loser.pos.x, 0.9, loser.pos.z)
    camera.fov = 29 + 10 * narrow - 1.5 * t
    aperture = 5
  } else if (podium) {
    const t = Math.min(1, (time - podiumAt) / (trophyLength - podiumAt))
    const push = smooth((time - liftAt + 0.5) / 1.6)
    eye.set(ring.x - 1.7 + 3 * t, 0.95 + 0.3 * push, ring.z + 6.6 + 3.2 * narrow - 1.9 * push + 1.7 * t)
    target.set(ring.x, 1.32 + 0.24 * push, ring.z)
    camera.fov = 38 + 13 * narrow - 3 * push
    aperture = 2.4
  } else {
    const t = time - gatherAt
    const turn = 0.5 + t * 0.13
    const away = (winner < 0 ? 5.8 : 8.6) + 3 * narrow - 0.16 * t
    eye.set(ring.x + Math.sin(turn) * away, 1.25 + 0.16 * t, ring.z + Math.cos(turn) * away)
    target.set(ring.x, 1.12, ring.z)
    camera.fov = 40 + 13 * narrow
  }
  camera.lookAt(target)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  visible.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))

  const prize = trophy()
  prize.visible = podium
  for (const actor of squad) actor.group.visible = false
  let place = 0
  const count = m.players.reduce((n, p) => n + Number(p.team === winner && !p.sentOff && p.role > 0), 0)
  for (const p of m.players) {
    if (p.sentOff) continue
    const actor = byNumber.get(p.number)!
    const i = p.i
    const late = 0.09 * ((i * 5) % 7)
    let speed = 0
    let heading = Math.atan2(p.face.x, p.face.z)
    let perform: Performance | undefined
    let since = 0
    at.copy(p.pos)
    gaze.set(ring.x, 1.7, ring.z)
    if (p.team === winner) {
      const seat = p.role > 0 ? place++ : count
      if (podium) {
        // Two loose rows with the captain and the cup in the middle.
        const lead = p === star
        const spot = lead ? 0 : (Math.floor(seat / 2) + 1) * (seat % 2 ? 1 : -1)
        const back = lead ? 0 : Math.abs(spot) % 2 ? 0.42 : 1.02
        at.set(ring.x + (lead ? 0 : spot * 0.47 + 0.06 * Math.sin(i * 3)), 0, ring.z - back)
        heading = lead ? 0 : -spot * 0.05
        const t = time - liftAt
        since = Math.max(0, t - (lead ? 0 : late * 0.7))
        if (lead) {
          perform = 'lift'
          since = time - podiumAt
          gaze.set(ring.x, 4, ring.z + 7)
        } else {
          perform = t < 0 ? 'clap' : joy[(i * 3) % 4]
          if (t < 0) since = time - podiumAt + 0.5
          gaze.set(ring.x, t < 0 ? 1.4 : 2.4, ring.z + 0.2)
        }
      } else {
        const angle = (seat / Math.max(1, count)) * Math.PI * 2 + 0.3
        const wide = Math.max(1.5, count * 0.155)
        slot.set(ring.x + Math.sin(angle) * wide, 0, ring.z + Math.cos(angle) * wide)
        // The keeper stays on the far side of the circle, out of the camera's way.
        if (p.role === 0) slot.set(ring.x + (p.pos.x > ring.x ? 1.6 : -1.6), 0, ring.z - wide - 1.7)
        start.copy(p.pos)
        const run = travel(start, slot, time, gatherAt - 1.1 + late, 5.4)
        speed = run.speed
        const inward = Math.atan2(ring.x - slot.x, ring.z - slot.z)
        if (time < gatherAt - 1.1 + late) {
          perform = joy[(i * 3) % joy.length]
          since = Math.max(0, time - late)
        } else if (time < run.done - 0.25) {
          heading = Math.atan2(slot.x - start.x, slot.z - start.z)
          perform = i % 2 ? 'raise' : 'pump'
          since = 1
        } else {
          heading = inward
          // Whoever is first there calls the others in before the circle starts.
          const early = p.role > 0 && time < gatherAt + 1.9
          perform = p.role === 0 ? 'raise' : early ? 'beckon' : 'circle'
          since = time - gatherAt - (early || !p.role ? 0 : 1.9)
          if (p.role) since = Math.max(0, Math.min(since, time - run.done + 0.25))
        }
      }
    } else if (winner >= 0) {
      perform = despair[(i * 3) % despair.length]
      since = Math.max(0, time - 0.25 - late * 1.6)
      way.set(at.x + Math.sin(heading) * 3, 0.1, at.z + Math.cos(heading) * 3)
      gaze.copy(way)
      if (p === loser) perform = 'crouch'
      const rise = 5 + 0.42 * ((i * 5) % 9)
      if (time > rise && p !== loser) {
        // Nobody holds his grief like a statue. They look over at the others, too.
        ;({ perform, time: since } = passing(after, i, time - rise))
        glance(gaze, i, time, at.x, at.z, way.set(ring.x, 1.4, ring.z))
      }
    } else {
      // A draw: tired hands on hips, then applause for the crowd.
      const turned = 3.2 + 2 * late
      ;({ perform, time: since } = time < turned ? passing(drawn, i, Math.max(0, time - late)) : passing(thanks, i, time - turned, 3.2))
      if (time > turned) heading = Math.PI + 0.5 * Math.sin(i)
      glance(gaze, i, time, at.x, at.z, way.set(at.x, 6, at.z + (time > turned ? -40 : 8)))
    }
    bounds.center.copy(at)
    if (!visible.intersectsSphere(bounds)) continue
    actor.group.visible = true
    actor(-1.3, {
      at, clock: time, heading, idle: speed > 0.3 ? 0 : 1, pace: speed, watch: gaze,
      perform, performTime: since, relaxed: true,
      light: quality === 0 && eye.distanceToSquared(at) > 140,
    })
    if (podium && p === star) {
      // The cup rides between the captain's hands.
      actor.group.updateMatrixWorld(true)
      const l = actor.group.getObjectByName('_L_Hand')!
      const r = actor.group.getObjectByName('_R_Hand')!
      prize.position.setFromMatrixPosition(l.matrixWorld)
      grip.setFromMatrixPosition(r.matrixWorld)
      prize.position.lerp(grip, 0.5)
      prize.position.y -= 0.24 - 0.08 * smooth((time - liftAt) / 0.44)
      prize.position.z += 0.07 * (1 - smooth((time - liftAt) / 0.44))
    }
  }
  referee.group.visible = false
  showCard(null)
  ball.set(52.5, R, 0)
  gameBall(ball, spin, -1)
  indicators(ball, zero, -1, null, time, undefined, true)
  moveLights(target)
  try {
    render(time, target, zero, { bars: 0.038, fade: Math.min(1, time / 0.3), aperture })
  } finally {
    prize.visible = false
  }
}

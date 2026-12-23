import * as T from 'three'
import { Vector3 as V, Quaternion } from 'three'
import type { Footballer, Match } from './match'
import { squad, byNumber, referee, gameBall, showCard } from './arena'
import { camera, moveLights } from './stage'
import { quality, render } from './lens'
import { smooth, R } from './play'
import { indicators } from './indicators'
import { resetPitchEffects } from './matchView'
import { canopy, procession } from './processional'
import type { Performance } from './liveMotion'
import { glance, passing } from './gestures'

// The break. `off` walks both sides to the gateway after the whistle, `on` brings them back out
// and across to their kick-off places. Like full time, every pose is a function of time.

export type Break = 'off' | 'on'
export const breakLength: Record<Break, number> = { off: 9.5, on: 8 }
const whistleFor = 3.2
const outFor = 3.8

const gate = new V(52.5, 0, -37.6)
const target = new V(), zero = new V(), spin = new Quaternion()
const at = new V(), gaze = new V(), from = new V(), ball = new V()
const visible = new T.Frustum(), projection = new T.Matrix4(), bounds = new T.Sphere(new V(), 2)
const weary: (Performance | undefined)[] = ['hips', 'knees', 'wipe', 'hips', 'sleeve', undefined, 'arms', 'clap', 'socks']
const strolling: (Performance | undefined)[] = ['talk', undefined, 'wipe', 'clap', undefined, 'sleeve', 'wave']
const lively: (Performance | undefined)[] = ['clap', 'pump', undefined, 'beckon', 'sleeve', undefined]
const way = new V()

let lastMatch: Match | undefined
let lastTime = Infinity
let lastKind: Break | undefined

/** Two loose files, one a side, in the order the players reach the gateway. */
function file(p: Footballer) {
  const rank = p.role ? (p.role * 7) % 10 : 10
  return {
    x: gate.x + (p.team ? 1 : -1) * (0.95 + 0.4 * Math.abs(Math.sin(p.i * 2.7))),
    gap: 1.35 * rank + 0.7 * Math.abs(Math.sin(p.i * 1.9)) + (p.team ? 0.5 : 0),
  }
}

export function halfTime(m: Match, time: number, kind: Break) {
  if (m !== lastMatch || kind !== lastKind || time < lastTime) resetPitchEffects()
  lastMatch = m
  lastTime = time
  lastKind = kind
  procession(time)
  const narrow = smooth((1.45 - camera.aspect) / 0.95)
  const star = m.players.find((p) => !p.team && p.role === 9 && !p.sentOff) ?? m.players.find((p) => !p.team && !p.sentOff)!
  const eye = camera.position
  const close = kind === 'off' ? time < whistleFor : false
  const wide = kind === 'on' && time >= outFor
  let aperture = 2.6
  if (close) {
    // The whistle has gone: a tired face first.
    const t = time / whistleFor
    eye.set(star.pos.x + 1.7 - 0.7 * t, 1.25, star.pos.z + 4.7 + 1.3 * narrow - 0.4 * t)
    target.set(star.pos.x, 1.32, star.pos.z)
    camera.fov = 31 + 10 * narrow
    aperture = 4.5
  } else if (kind === 'off') {
    // Beside the gateway as they come past.
    const t = (time - whistleFor) / (breakLength.off - whistleFor)
    eye.set(gate.x + 4.6 - 1.2 * t, 1.5 + 0.25 * t, gate.z + 3.3 - narrow * 0.4)
    target.set(gate.x - 0.5 - 0.6 * t, 1.25, gate.z + 11 - 4 * t)
    camera.fov = 44 + 15 * narrow
  } else if (!wide) {
    // Out of the gateway and past the lens.
    const t = time / outFor
    eye.set(gate.x - 3.6 + 1.1 * t, 0.85 + 0.35 * t, gate.z + 11.5 + 1.6 * narrow)
    target.set(gate.x + 0.2, 1.2, gate.z + 1.5 + 4 * t)
    camera.fov = 38 + 14 * narrow
    aperture = 3.2
  } else {
    // Everyone finds their place for the restart.
    const t = (time - outFor) / (breakLength.on - outFor)
    eye.set(52.5 - 8 + 7 * t, 10.5 - 2 * t, 25 - 4 * t + 7 * narrow)
    target.set(52.5, 0, -5 + 3 * t)
    camera.fov = 45 + 17 * narrow
    aperture = 0.8
  }
  camera.lookAt(target)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  visible.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))

  for (const actor of squad) actor.group.visible = false
  for (const p of m.players) {
    if (p.sentOff) continue
    const i = p.i
    const late = 0.11 * ((i * 5) % 7)
    const place = file(p)
    let speed = 0
    let heading = Math.atan2(p.face.x, p.face.z)
    let perform: Performance | undefined
    let since = 0
    if (close) {
      at.copy(p.pos)
      if (time > late) ({ perform, time: since } = passing(weary, i, time - late))
      glance(gaze, i, time, at.x, at.z, way.set(gate.x, 1.5, gate.z))
    } else if (kind === 'off') {
      speed = 1.22 + 0.08 * (i % 4)
      const z = gate.z + 1.5 + place.gap * 1.2 - speed * (time - whistleFor)
      if (z < gate.z - 1.2) continue
      // Drawn together by the opening.
      at.set(gate.x + (place.x - gate.x) * (1 + 0.9 * smooth((z - gate.z - 4) / 9)), 0, z)
      heading = Math.PI + 0.1 * Math.sin(i * 2.1)
      // Some thank the terrace on the way in, some talk, some just want to sit down.
      ;({ perform, time: since } = passing(strolling, i, time))
      glance(gaze, i, time, at.x, at.z, way.set(at.x + Math.sin(i) * 3, 1.5, at.z - 8))
    } else if (!wide) {
      speed = 2.5 + 0.12 * (i % 4)
      const z = gate.z + 3 - place.gap * 1.3 + speed * time
      if (z < gate.z - 1.2) continue
      at.set(gate.x + (place.x - gate.x) * (1 + 1.5 * smooth((z - gate.z - 2) / 9)), 0, z)
      heading = 0
      ;({ perform, time: since } = passing(lively, i, time))
      glance(gaze, i, time, at.x, at.z, way.set(at.x * 0.6 + 21, 1.7, at.z + 12))
    } else {
      // Each arrives from the gateway side and settles, nearest first.
      from.copy(gate).setX(gate.x + (p.pos.x - gate.x) * 0.25).setZ(gate.z + 14).lerp(p.pos, 0.3)
      const far = from.distanceTo(p.pos)
      const span = Math.min(3.7, 1 + far / 6) - 0.15 * (i % 2)
      const u = Math.min(1, (time - outFor) / span)
      at.lerpVectors(from, p.pos, u * (2 - u))
      speed = u < 1 ? (far * 2 * (1 - u)) / span : 0
      if (speed > 0.6) heading = Math.atan2(p.pos.x - from.x, p.pos.z - from.z)
      else ({ perform, time: since } = passing(lively, i, Math.max(0, time - outFor - span)))
      glance(gaze, i, time, at.x, at.z, way.set(52.5, 0.4, 0))
    }
    bounds.center.copy(at)
    if (!visible.intersectsSphere(bounds)) continue
    const actor = byNumber.get(p.number)!
    actor.group.visible = true
    actor(-1.3, {
      at, clock: time, heading, idle: speed > 0.3 ? 0 : 1, pace: speed, watch: gaze,
      perform, performTime: since, relaxed: true,
      light: quality === 0 && eye.distanceToSquared(at) > 140,
    })
  }
  referee.group.visible = false
  showCard(null)
  ball.set(52.5, R, 0)
  gameBall(ball, spin, -1)
  indicators(ball, zero, -1, null, time, undefined, true)
  moveLights(target)
  try {
    render(time, target, zero, { bars: 0.038, fade: Math.min(1, time / 0.3, Math.max(0, (breakLength[kind] - time) / 0.25)), aperture })
  } finally {
    // The tunnel belongs to these scenes, not to the match.
    canopy.visible = false
  }
}

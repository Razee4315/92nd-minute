import { Vector3 as V, Quaternion, Frustum, Sphere, Matrix4 } from 'three'
import type { Match } from './match'
import { squad, byNumber, referee, gameBall, showCard } from './arena'
import { camera, moveLights } from './stage'
import { quality, render } from './lens'
import { smooth, R } from './play'
import { indicators } from './indicators'
import { resetPitchEffects } from './matchView'
import type { Performance } from './liveMotion'
import { canopy, procession } from './processional'
import { setWalkoutAtmosphere } from './stadiumAtmosphere'

export const anthemTime = 8
export const lineupTime = 13
export const introLength = 18
const target = new V(),
  zero = new V(),
  ball = new V(52.5, R, 0),
  spin = new Quaternion()
const visible = new Frustum(),
  projection = new Matrix4(),
  bounds = new Sphere(new V(), 1.95)
const centre = 52.5
const row = -18
const pace = 1.65
const reverseCut = 4.6
const captainsTime = 11.6
// Role 3 wears the armband (see rosterIdentities).
const captain = 3
const gaze = new V()
const from = new V()

let lastWalkoutMatch: Match | null = null
let lastWalkoutTime = Infinity

export function walkout(m: Match, time: number) {
  if (m !== lastWalkoutMatch || time < lastWalkoutTime || time - lastWalkoutTime > 1.5) {
    resetPitchEffects()
  }
  lastWalkoutMatch = m
  lastWalkoutTime = time
  const narrow = smooth((1.45 - camera.aspect) / 0.95)
  const aerial = time < 2
  const entry = time < anthemTime
  const lineup = time >= lineupTime
  // Advance the procession at the reverse cut so the last pair clears the back wall before we face them.
  const z = -37.35 + pace * (time - 2) + (time >= reverseCut ? 4.35 : 0)
  const eye = camera.position
  const tunnelFlare = smooth((time - 2.2) / 1.15) * (1 - smooth((time - 4.65) / 1.5))
  const anthemScarf =
    time < 5.0
      ? 0.14 * smooth((time - 0.5) / 2.0)
      : time < anthemTime
        ? 0.14 + 0.36 * smooth((time - 5.0) / (anthemTime - 5.0))
        : time < lineupTime
          ? 0.5 + 0.5 * smooth((time - anthemTime) / 1.5)
          : 1.0 - 0.28 * smooth((time - lineupTime) / (introLength - lineupTime))
  const anticipation =
    time < anthemTime
      ? 0.25 + 0.45 * smooth((time - 1.5) / 5.5)
      : 0.7 + 0.22 * smooth((time - anthemTime) / (introLength - anthemTime))
  let aperture = 1
  if (aerial) {
    eye.set(8 + time * 7, 32 - time * 4, 32 + time * 2)
    target.set(55, 8, 0)
    camera.fov = 66 + 12 * narrow - time * 3
  } else if (time < reverseCut) {
    const t = (time - 2) / 2.6
    eye.set(
      centre + 0.17 * (1 - narrow) * Math.sin(4 * t),
      1.16 + 0.48 * t,
      z - 2.26 + 0.52 * t - (0.48 + 0.62 * t) * narrow,
    )
    target.set(centre, 1.48 + (0.35 - 0.28 * narrow) * t, z + 2)
    camera.fov = 63 + 30 * narrow - 6 * t
    aperture = 2 + 0.65 * tunnelFlare
  } else if (entry) {
    const t = (time - reverseCut) / (anthemTime - reverseCut)
    eye.set(
      centre + (1 - narrow) * (3.4 - 5.7 * t),
      0.58 + 0.68 * t + narrow * (0.75 - 0.15 * t),
      z + 6.25 + 1.15 * narrow,
    )
    target.set(centre, 1.15 - 0.14 * t, z - 0.38)
    camera.fov = 35 + 14 * narrow - 3 * t
    aperture = 3.5 + 0.35 * tunnelFlare
  } else if (time < 10.1) {
    const t = (time - anthemTime) / 2.1
    eye.set(centre - 9 + 10 * t, 2.7 - 1.6 * t, row + 18 - 5 * t)
    target.set(centre - 2 + 2 * t, 1.1, row)
    camera.fov = 42 - 10 * t + 9 * narrow
    aperture = 2
  } else if (time < captainsTime) {
    const t = (time - 10.1) / (captainsTime - 10.1)
    const d = m.dir(0)
    const x = centre - d * (7.8 - 3.1 * t + narrow * 1.5 * t)
    eye.set(x + d * (2.18 + 0.65 * narrow), 1.49 + 0.1 * t, row + 2.45 - 0.68 * narrow)
    target.set(x, 1.54 - 0.09 * narrow, row)
    camera.fov = 21 + 8 * narrow - 1.5 * t
    aperture = 6
  } else if (!lineup) {
    // The captains meet in front of their teams.
    const t = (time - captainsTime) / (lineupTime - captainsTime)
    eye.set(centre - 1.5 + 0.9 * t, 1.34 - 0.06 * t, row + 6.4 + 0.9 * narrow - 0.3 * t)
    target.set(centre, 1.24, row + 2.3)
    camera.fov = 27 + 10 * narrow - 1.6 * t
    aperture = 4.5
  } else {
    const t = (time - lineupTime) / 5
    eye.set(centre - 12 + 22 * t, 39 + 12 * t, 49 - 9 * t)
    target.set(centre, 0, 0)
    camera.fov = 52 + 15 * narrow
    aperture = 0.65
  }
  camera.lookAt(target)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  visible.setFromProjectionMatrix(
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
  for (const actor of squad) actor.group.visible = false
  if (!aerial)
    for (const p of m.players) {
      const i = p.i
      const actor = byNumber.get(p.number)!
      const d = m.dir(p.team)
      const at = bounds.center
      const leads = p.role === captain
      let heading = 0
      let speed = 0
      let perform: Performance | undefined
      let performTime = 0
      gaze.set(centre + 2.5 * Math.sin(i * 1.7), 1.7, row + 30)
      if (entry) {
        // Nobody marches in step: each man keeps his own line, pace and thoughts.
        const drift = 0.075 * Math.sin(time * 0.62 + i * 2.1)
        at.set(
          centre - d * (1.06 - 0.2 * narrow) + 0.07 * Math.sin(i * 5.3 + time * 0.4),
          0, z - p.role * 1.11 + drift,
        )
        speed = pace + 0.0465 * Math.cos(time * 0.62 + i * 2.1)
        heading = 0.03 * Math.sin(time * 0.5 + i)
        const mood = (i * 7) % 5
        const turn = Math.sin(time * (0.55 + 0.08 * mood) + i * 1.9)
        if (mood === 0) gaze.set(at.x, 0.4, at.z + 3)
        else if (mood === 1) gaze.set(at.x + d * 1.9, 1.7, at.z + 0.9)
        else gaze.set(at.x + turn * 9, 1.8 + 3.2 * Math.max(0, turn), at.z + 9)
        if (time > 5.2 && mood === 3) {
          perform = 'clap'
          performTime = Math.min(time - 5.2 - 0.12 * (i % 3), Math.max(0, 7.7 - time))
        }
      } else if (!lineup) {
        at.set(centre - d * (1.32 + p.role * 1.08), 0, row)
        if (time >= captainsTime - 0.02 && leads) {
          at.set(centre - d * 0.44, 0, row + 2.3)
          heading = (d * Math.PI) / 2
          gaze.set(centre + d * 0.44, 1.68, row + 2.3)
          perform = 'shake'
          performTime = time - captainsTime + 0.32
        } else if (time >= captainsTime) {
          perform = i % 3 ? 'clap' : undefined
          performTime = time - captainsTime + 0.5
          gaze.set(centre, 1.4, row + 2.3)
        } else gaze.set(centre + 3 * Math.sin(i), 2.6, row + 24)
      } else {
        // Break from the huddle and jog out into the shape.
        const reach = time - lineupTime
        const huddle = from.set(centre - d * 21, 0, 0).sub(p.pos)
        const away = Math.min(huddle.length(), 13.5)
        const u = Math.min(1, Math.max(0, (reach - 0.05 * (i % 5)) / 3.9))
        const left = 1 - u * u * (3 - 2 * u)
        at.copy(p.pos).addScaledVector(huddle.normalize(), away * left)
        speed = (away * 6 * u * (1 - u)) / 3.9
        const facing = (d * Math.PI) / 2
        heading = speed > 0.7 ? Math.atan2(-huddle.x, -huddle.z) : facing
        gaze.set(centre, 0.11, 0)
        if (speed < 0.5 && u > 0.5 && i % 4 === 1) {
          perform = 'clap'
          performTime = reach - 3.4
        }
      }
      if (at.z < -40.1 || !visible.intersectsSphere(bounds)) continue
      actor.group.visible = true
      actor(-1.3, {
        at,
        clock: time,
        heading,
        idle: speed > 0.2 ? 0 : 1,
        walk: entry,
        pace: speed,
        watch: gaze,
        perform,
        performTime: Math.max(0, performTime),
        anthem: entry || lineup || time >= captainsTime ? 0 : smooth((time - anthemTime - (i % 4) * 0.065) / 0.46),
        light: quality === 0 && eye.distanceToSquared(at) > 140,
      })
    }
  referee.group.visible = !aerial
  showCard(null)
  if (!aerial)
    referee(-1.3, {
      at: lineup
        ? m.referee.pos
        : bounds.center.set(centre, 0, entry ? z + 1.45 : time >= captainsTime ? row + 1.75 : row),
      heading: 0,
      pace: entry ? pace : 0,
      walk: entry,
      clock: time,
      idle: entry ? 0 : 1,
    })
  gameBall(ball, spin, -1)
  setWalkoutAtmosphere(tunnelFlare, anthemScarf, anticipation)
  indicators(ball, zero, -1, null, time, undefined, true)
  moveLights(target)
  if (!lineup) procession(time)
  try {
    render(time, target, zero, { bars: 0.038, fade: 1, aperture })
  } finally {
    canopy.visible = false
  }
}

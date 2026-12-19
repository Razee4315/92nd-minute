import { Vector3 as V, Quaternion, Frustum, Sphere, Matrix4 } from 'three'
import type { Match } from './match'
import { squad, byNumber, referee, gameBall, showCard } from './arena'
import { camera, moveLights } from './stage'
import { quality, render } from './lens'
import { smooth, R } from './play'
import { indicators } from './indicators'
import { resetPitchEffects } from './matchView'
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
  } else if (time < 10.3) {
    const t = (time - anthemTime) / 2.3
    eye.set(centre - 9 + 10 * t, 2.7 - 1.6 * t, row + 18 - 5 * t)
    target.set(centre - 2 + 2 * t, 1.1, row)
    camera.fov = 42 - 10 * t + 9 * narrow
    aperture = 2
  } else if (!lineup) {
    const t = (time - 10.3) / 2.7
    const d = m.dir(0)
    const x = centre - d * (7.8 - 4.32 * t + narrow * 2.16 * t)
    eye.set(x + d * (2.18 + 0.65 * narrow), 1.49 + 0.1 * t, row + 2.45 - 0.68 * narrow)
    target.set(x, 1.54 - 0.09 * narrow, row)
    camera.fov = 21 + 8 * narrow - 1.5 * t
    aperture = 6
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
      if (entry)
        at.set(centre - d * (1.06 - 0.2 * narrow), 0, z - p.role * 1.11 + 0.08 * Math.sin(i))
      else if (!lineup) at.set(centre - d * (1.32 + p.role * 1.08), 0, row)
      else at.copy(p.pos)
      if (at.z < -40.1 || !visible.intersectsSphere(bounds)) continue
      actor.group.visible = true
      actor(-1.3, {
        at,
        clock: time,
        heading: lineup ? (d * Math.PI) / 2 : 0,
        idle: entry ? 0 : 1,
        walk: entry,
        pace: entry ? pace : 0,
        cycle: p.cycle + (entry ? time * 0.94 : 0),
        anthem: entry || lineup ? 0 : smooth((time - anthemTime - (i % 4) * 0.065) / 0.46),
        light: quality === 0 && eye.distanceToSquared(at) > 140,
      })
    }
  referee.group.visible = !aerial
  showCard(null)
  if (!aerial)
    referee(-1.3, {
      at: lineup ? m.referee.pos : bounds.center.set(centre, 0, entry ? z + 1.45 : row),
      heading: 0,
      pace: entry ? pace : 0,
      walk: entry,
      cycle: entry ? time * 0.94 : 0,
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

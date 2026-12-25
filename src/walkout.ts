import { MathUtils, Vector3 as V, Quaternion, Frustum, Sphere, Matrix4, Mesh, CylinderGeometry, MeshStandardMaterial } from 'three'
import type { Match } from './match'
import { squad, byNumber, referee, gameBall, showCard, restoreResolution } from './arena'
import { camera, moveLights, scene } from './stage'
import { quality, render } from './lens'
import { smooth, R } from './play'
import { indicators } from './indicators'
import { cleanKits, resetPitchEffects } from './matchView'
import type { LivePose, Performance } from './liveMotion'
import { stageAssistant } from './officials'
import { evening, luck, pick } from './tonight'
import { canopy, procession } from './processional'
import { setWalkoutAtmosphere } from './stadiumAtmosphere'

// The clock of the opening. tools/audio/score.py writes the music to these same times.
export const anthemTime = 14
export const lineupTime = 27
export const introLength = 32
const gateTime = 2.4
const reverseCut = 7.4
/** Cut to the two teams in line; the music gives them a moment before the anthem. */
const lineTime = 12.4
/** The captains step out, meet, greet the referee, and the coin goes up. */
const stepOut = 20.2
const captainsTime = 21.6
const meetTime = 23.1
const greetTime = 24.3
const tossTime = 25.1
const target = new V(),
  zero = new V(),
  ball = new V(52.5, R, 0),
  spin = new Quaternion()
const visible = new Frustum(),
  projection = new Matrix4(),
  bounds = new Sphere(new V(), 1.95)
const centre = 52.5
const row = -18
const pace = 1.45
// Role 3 wears the armband (see rosterIdentities).
const captain = 3
const gaze = new V()
const from = new V()
const hand = new V()
const cap = MathUtils.clamp
const coin = new Mesh(new CylinderGeometry(0.016, 0.016, 0.003, 18), new MeshStandardMaterial({ color: 0xf2d36b, metalness: 0.6, roughness: 0.3 }))
coin.visible = false
scene.add(coin)
/** Small things people do in a line while somebody else is the centre of attention. */
const waiting: (Performance | undefined)[] = ['clap', undefined, 'sleeve', 'arms', 'behind', 'clap', 'wipe', undefined, 'hips', 'onehip', 'talk', 'socks']
/** How a captain stands while the coin is in the air. */
const listening: Performance[] = ['hips', 'arms', 'behind', 'belt', 'onehip']
const ready: (Performance | undefined)[] = ['clap', 'jump', 'sleeve', undefined, 'beckon', 'pump', 'wipe', 'clap']
const lineman: LivePose = { at: new V(), heading: 0, clock: 0, idle: 1, relaxed: true }

let lastWalkoutMatch: Match | null = null
let lastWalkoutTime = Infinity
/** This match's own luck, and the side the cameras take: 1 or -1. The music keeps its times whatever they are. */
let night = 0
let flip = 1

export function walkout(m: Match, time: number) {
  if (m !== lastWalkoutMatch || time < lastWalkoutTime || time - lastWalkoutTime > 1.5) {
    resetPitchEffects()
    if (m !== lastWalkoutMatch) {
      restoreResolution()
      cleanKits()
    }
    night = evening(m)
    flip = luck(night, 0, 80) < 0.5 ? 1 : -1
  }
  lastWalkoutMatch = m
  lastWalkoutTime = time
  const narrow = smooth((1.45 - camera.aspect) / 0.95)
  const aerial = time < gateTime
  const entry = time < lineTime
  const lineup = time >= lineupTime
  // Advance the procession at the reverse cut so the last pair clears the back wall before we face them.
  const z = -37.35 + pace * (time - gateTime) + (time >= reverseCut ? 3.6 : 0)
  const eye = camera.position
  const tunnelFlare = smooth((time - 2.8) / 1.4) * (1 - smooth((time - 7.4) / 2))
  const anthemScarf = time < 8
    ? 0.14 * smooth((time - 0.5) / 2.5)
    : time < anthemTime
      ? 0.14 + 0.36 * smooth((time - 8) / (anthemTime - 8))
      : time < lineupTime ? 0.5 + 0.5 * smooth((time - anthemTime) / 2) : 1 - 0.28 * smooth((time - lineupTime) / (introLength - lineupTime))
  const anticipation = time < anthemTime
    ? 0.25 + 0.45 * smooth((time - 2) / 10)
    : 0.7 + 0.22 * smooth((time - anthemTime) / (introLength - anthemTime))
  let aperture = 1
  if (aerial) {
    eye.set(centre - flip * (44.5 - time * 5.6), 32 - time * 3.2, 32 + time * 1.6)
    target.set(centre + flip * 2.5, 8, 0)
    camera.fov = 66 + 12 * narrow - time * 2.4
  } else if (time < reverseCut) {
    // Out of the gate at the shoulder of the last men.
    const t = (time - gateTime) / (reverseCut - gateTime)
    eye.set(
      centre + flip * 0.2 * (1 - narrow) * Math.sin(3.2 * t),
      1.16 + 0.48 * t,
      z - 2.26 + 0.52 * t - (0.48 + 0.62 * t) * narrow,
    )
    target.set(centre, 1.48 + (0.35 - 0.28 * narrow) * t, z + 2)
    camera.fov = 63 + 30 * narrow - 6 * t
    aperture = 2 + 0.65 * tunnelFlare
  } else if (entry) {
    const t = (time - reverseCut) / (lineTime - reverseCut)
    eye.set(
      centre + flip * (1 - narrow) * (3 - 4.4 * t),
      0.62 + 0.66 * t + narrow * (0.75 - 0.15 * t),
      z + 6.4 + 1.15 * narrow,
    )
    target.set(centre, 1.18 - 0.1 * t, z - 0.38)
    camera.fov = 35 + 14 * narrow - 2.5 * t
    aperture = 3.5 + 0.35 * tunnelFlare
  } else if (time < anthemTime + 0.6) {
    // Both teams in line, settling.
    const t = (time - lineTime) / (anthemTime + 0.6 - lineTime)
    eye.set(centre - flip * (5.4 - 3 * t), 1.9 - 0.35 * t, row + 11.6 - 1.2 * t)
    target.set(centre - flip * (1 - 0.7 * t), 1.1, row)
    camera.fov = 40 - 2.5 * t + 9 * narrow
    aperture = 2
  } else if (time < stepOut - 0.2) {
    // Past the faces, one side and then the other, towards the officials or away from them.
    const first = time < 17.6
    const t = first ? (time - anthemTime - 0.6) / 3 : (time - 17.6) / (stepOut - 0.2 - 17.6)
    const d = m.dir(0) * (first ? 1 : -1) * (luck(night, 0, 81) < 0.5 ? 1 : -1)
    const x = centre - d * (luck(night, first ? 1 : 2, 82) < 0.5 ? 10.6 - 4.2 * t : 5.6 + 4.2 * t)
    eye.set(x + d * (1.75 + 0.5 * narrow), 1.52, row + 2.75 - 0.4 * narrow)
    target.set(x, 1.5 - 0.06 * narrow, row)
    camera.fov = 25 + 8 * narrow
    aperture = 5
  } else if (time < captainsTime) {
    const t = (time - stepOut + 0.2) / (captainsTime - stepOut + 0.2)
    eye.set(centre + flip * (5.6 - 0.6 * t), 1.75, row + 9.4)
    target.set(centre, 1.1, row + 0.6)
    camera.fov = 36 + 10 * narrow
    aperture = 2.4
  } else if (time < tossTime - 0.35) {
    const t = (time - captainsTime) / (tossTime - 0.35 - captainsTime)
    eye.set(centre - flip * (1.9 - 0.9 * t), 1.42 - 0.05 * t, row + 6.9 + 0.9 * narrow - 0.6 * t)
    target.set(centre, 1.2, row + 2.2)
    camera.fov = 29 + 10 * narrow - 1.5 * t
    aperture = 4
  } else if (!lineup) {
    const t = (time - tossTime + 0.35) / (lineupTime - tossTime + 0.35)
    eye.set(centre + flip * (1.1 - 0.3 * t), 1.5, row + 5.5 + 0.9 * narrow)
    target.set(centre, 1.36, row + 2)
    camera.fov = 23 + 9 * narrow
    aperture = 5
  } else {
    const t = (time - lineupTime) / (introLength - lineupTime)
    // Low enough to see them jog, stretch and clap each other on.
    const up = t * Math.sqrt(t)
    eye.set(centre - flip * (9 - 9 * t), 3.4 + 17 * up, 17 + 18 * t)
    target.set(centre - flip * (2 - 2 * t), 0.9 - 0.9 * t, -4 + 4 * t)
    camera.fov = 44 + 15 * narrow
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
      let touch: V | undefined
      // Everyone has his own habits, and does them in his own time.
      const own = luck(night, i, 83)
      if (entry) {
        // Nobody marches in step: each man keeps his own line, pace and thoughts.
        const drift = 0.12 * Math.sin(time * 0.5 + i * 2.1)
        at.set(
          centre - d * (1.06 - 0.2 * narrow) + 0.09 * Math.sin(i * 5.3 + time * 0.4),
          0, z - p.role * 1.11 + drift,
        )
        speed = pace + 0.06 * Math.cos(time * 0.5 + i * 2.1)
        heading = 0.04 * Math.sin(time * 0.5 + i)
        const mood = Math.floor(luck(night, i, 84) * 6)
        // A look lasts a while, then goes somewhere else.
        const turn = Math.sin(Math.floor(time / (1.7 + own) + i * 0.7) * 2.3 + i * 1.9 + night)
        if (mood === 0) gaze.set(at.x, 0.4, at.z + 3)
        else if (mood === 1 && turn > -0.3) gaze.set(at.x + d * 1.9, 1.7, at.z + 0.9)
        else gaze.set(at.x + turn * 9, 1.8 + 3.6 * Math.max(0, turn), at.z + 9)
        const cue = 3 + 5.5 * own
        if (time > cue && time < cue + 2.8) {
          perform = mood === 3 ? 'clap' : mood === 4 ? 'sleeve' : mood === 5 ? 'wave' : mood === 2 ? 'wipe' : mood === 1 ? 'talk' : undefined
          performTime = time - cue
        }
      } else if (!lineup) {
        const place = centre - d * (1.32 + p.role * 1.08)
        // They come to a stop one after another, and shuffle into line.
        const last = 1 - smooth((time - lineTime + 0.25 - 0.09 * p.role) / 0.9)
        at.set(place + 0.05 * Math.sin(i * 3.7), 0, row - 0.75 * last + 0.06 * Math.sin(i * 2.3))
        speed = last > 0.02 && last < 0.98 ? 0.75 : 0
        heading = 0.06 * Math.sin(i * 1.3)
        const turn = Math.sin(Math.floor(time / (1.5 + 1.4 * own) + i * 1.3) * 3.1 + i + night)
        gaze.set(at.x + 7 * turn, 2 + 2.4 * Math.max(0, turn), row + 20)
        if (time > anthemTime - 0.4 && time < stepOut) gaze.set(centre + 4 * Math.sin(i), 4.6, row + 26)
        if (leads && time >= stepOut) {
          // Four steps to the middle, a hand for the other captain, a hand for the referee.
          // Ease off the line, an even walk, ease to a stop: the feet get the true speed.
          const long = meetTime + 0.05 - stepOut - (p.team ? 0.18 : 0)
          const u = cap((time - stepOut - (p.team ? 0.18 : 0)) / long, 0, 1)
          const ease = 0.16
          const rate = Math.min(1, u / ease, (1 - u) / ease) / (1 - ease)
          const walk = (u < ease ? (u * u) / (2 * ease) : u > 1 - ease ? 1 - ease - ((1 - u) * (1 - u)) / (2 * ease) : u - ease / 2) / (1 - ease)
          from.set(place, 0, row)
          at.set(centre - d * 0.46, 0, row + 2.3)
          const far = from.distanceTo(at)
          speed = (far * rate) / long
          const to = Math.atan2(at.x - from.x, at.z - from.z)
          at.lerpVectors(from, at, walk)
          const facing = (d * Math.PI) / 2
          const refTurn = time > greetTime - 0.15 ? 0.62 * smooth((time - greetTime + 0.15) / 0.5) : 0
          heading = walk < 0.86 ? to : facing + d * refTurn
          gaze.set(centre + d * 0.46, 1.7, row + 2.3)
          if (time > meetTime && time < greetTime) {
            perform = 'shake'
            performTime = time - meetTime - (p.team ? 0.1 : 0)
            touch = hand.set(centre, 1.03, row + 2.36)
          } else if (time >= greetTime) {
            gaze.set(centre, 1.7, row + 1.6)
            const turnToShake = greetTime + 0.05 + (p.team ? 0.42 : 0)
            if (time > turnToShake && time < turnToShake + 0.72) {
              perform = 'shake'
              performTime = time - turnToShake + 0.2
              touch = hand.set(centre - d * 0.2, 1.04, row + 1.98)
            } else if (time > tossTime - 0.1) {
              gaze.set(centre, time > tossTime + 0.45 && time < tossTime + 1.05 ? 1.95 : 1.15, row + 1.92)
              perform = pick(listening, night, p.team, 85)
              performTime = time - tossTime + 0.1
              if (time > tossTime + 1.5) {
                // Whoever won the toss wishes the other luck.
                perform = p.team === Number(luck(night, 0, 86) < 0.5) ? 'clap' : 'pat'
                performTime = time - tossTime - 1.5
                touch = hand.set(centre + d * 0.4, 1.42, row + 2.28)
              }
            }
          }
        } else if (time >= stepOut) {
          const cue = stepOut + 0.5 + 3.4 * luck(night, i, 87)
          if (time > cue && time < cue + 2.6 + own) {
            perform = pick(waiting, night, i, 88)
            performTime = time - cue
          }
          if (turn > -0.35) gaze.set(centre, 1.4, row + 2.3)
          else gaze.set(at.x + (i % 2 ? 1.1 : -1.1), 1.7, row)
        }
      } else {
        // Break from the huddle and jog out into the shape, a few at a time.
        const reach = time - lineupTime
        const huddle = from.set(centre - d * 21, 0, 0).sub(p.pos)
        const away = Math.min(huddle.length(), 11.5)
        const long = 3.3 + 0.7 * own
        const u = Math.min(1, Math.max(0, (reach - 0.95 * luck(night, i, 89)) / long))
        const left = 1 - u * u * (3 - 2 * u)
        at.copy(p.pos).addScaledVector(huddle.normalize(), away * left)
        speed = (away * 6 * u * (1 - u)) / long
        const facing = (d * Math.PI) / 2
        heading = speed > 0.7 ? Math.atan2(-huddle.x, -huddle.z) : facing
        gaze.set(centre, 0.11, 0)
        if (speed < 0.6 && u > 0.5) {
          perform = pick(ready, night, i, 90)
          performTime = reach - long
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
        touch,
        relaxed: true,
        // Hands go up one after another, and come down when each of them has finished.
        anthem: entry || lineup ? 0
          : smooth((time - anthemTime + 0.3 - 0.9 * own) / 0.8) * (1 - smooth((time - stepOut + 0.9 - 0.8 * own) / 0.7)),
        light: quality === 0 && eye.distanceToSquared(at) > 140,
      })
    }
  referee.group.visible = !aerial
  const greeting = !entry && !lineup && time >= stepOut
  showCard(null)
  if (!aerial)
    referee(-1.3, {
      at: lineup
        ? m.referee.pos
        : bounds.center.set(centre, 0, entry ? z + 1.45 : row + 1.55 * smooth((time - stepOut) / 1.6)),
      heading: 0,
      pace: entry ? pace : greeting && time < stepOut + 1.5 ? 0.95 : 0,
      walk: entry || greeting,
      clock: time,
      idle: entry ? 0 : 1,
      relaxed: true,
      watch: time > tossTime ? gaze.set(centre, time > tossTime + 0.45 && time < tossTime + 1.05 ? 1.95 : 1.1, row + 1.95)
        : greeting ? gaze.set(centre + (time > greetTime + 0.45 ? 1 : -1) * m.dir(0) * 0.46, 1.68, row + 2.3) : gaze.set(centre + 3 * Math.sin(time * 0.6), 2.4, row + 22),
      perform: time >= tossTime && !lineup ? 'toss' : greeting && time > greetTime + 0.05 ? 'shake' : undefined,
      performTime: time >= tossTime ? time - tossTime : time - greetTime - (time > greetTime + 0.47 ? 0.22 : -0.15),
      touch: greeting && time < tossTime ? hand.set(centre + (time > greetTime + 0.45 ? 1 : -1) * m.dir(0) * 0.2, 1.04, row + 1.98) : undefined,
    })
  // The assistants flank the referee, flags in the left hand. The weakest phones go without.
  if (!aerial && quality > 0)
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1
      const { at } = lineman
      const settle = 1 - smooth((time - lineTime + 0.25) / 0.9)
      at.set(centre + side * 0.68, 0, entry ? z + 1 : row - 0.75 * settle)
      lineman.heading = 0
      lineman.pace = entry ? pace : settle > 0.02 && settle < 0.98 ? 0.75 : 0
      gaze.set(centre + side * 5 + 3 * Math.sin(time * 0.5 + k * 2), 2.2, at.z + 20)
      if (lineup) {
        // Off to their lines at a jog.
        const long = 4.2
        const u = cap((time - lineupTime - 0.35 * k) / long, 0, 1)
        from.copy(m.assistants[k].pos).sub(at).setY(0)
        const away = Math.min(13, from.length())
        lineman.pace = (away * 6 * u * (1 - u)) / long
        lineman.heading = Math.atan2(from.x, from.z)
        at.addScaledVector(from.normalize(), away * u * u * (3 - 2 * u))
        gaze.copy(m.assistants[k].pos).setY(1.4)
      } else if (time > stepOut + 0.6) gaze.set(centre, 1.4, row + 2.2)
      bounds.center.copy(at)
      if (!visible.intersectsSphere(bounds)) continue
      const moving = lineman.pace > 0.2
      lineman.clock = time
      lineman.idle = moving ? 0 : 1
      lineman.walk = entry
      lineman.watch = gaze
      lineman.perform = moving ? undefined : 'flagdown'
      lineman.performTime = Math.max(0, time - lineTime - 0.9)
      lineman.light = eye.distanceToSquared(at) > 420
      stageAssistant(k, lineman)
    }
  const flight = time - tossTime - 0.72
  coin.visible = !lineup && flight > 0 && flight < 0.62
  if (coin.visible) {
    coin.position.set(centre, 1.18 + 3.04 * flight - 4.9 * flight * flight, row + 1.94)
    coin.rotation.set(time * 31, 0, 0.4)
  }
  gameBall(ball, spin, -1)
  setWalkoutAtmosphere(tunnelFlare, anthemScarf, anticipation)
  indicators(ball, zero, -1, null, time, undefined, true)
  moveLights(target)
  if (!lineup) procession(time)
  try {
    render(time, target, zero, { bars: 0.038, fade: 1, aperture })
  } finally {
    coin.visible = false
    canopy.visible = false
  }
}

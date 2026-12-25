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
import type { LivePose, Performance } from './liveMotion'
import { glance, passing } from './gestures'
import { stageAssistant } from './officials'
import { evening, luck, pick } from './tonight'

// The break. `off` walks both sides to the gateway after the whistle, `on` brings them back out
// and across to their kick-off places. Like full time, every pose is a function of time, and the
// score and the luck of the evening decide who is shown, who walks with whom and in what mood.

export type Break = 'off' | 'on'
export const breakLength: Record<Break, number> = { off: 9.5, on: 8 }
const whistleFor = 3.2
const outFor = 3.8

const gate = new V(52.5, 0, -37.6)
const target = new V(), zero = new V(), spin = new Quaternion()
const at = new V(), gaze = new V(), from = new V(), ball = new V()
const visible = new T.Frustum(), projection = new T.Matrix4(), bounds = new T.Sphere(new V(), 2)
type Moods = readonly (Performance | undefined)[]
// Behind, level and ahead: how they take the whistle, and what they do on the way in and back out.
const whistled: readonly Moods[] = [
  ['head', 'hips', 'turnaway', 'no', 'wipe', 'innocent', 'knees', undefined],
  ['hips', 'knees', 'wipe', 'hips', 'sleeve', undefined, 'arms', 'clap', 'socks'],
  ['clap', 'pump', 'wipe', 'hips', 'clap', 'beckon', 'sleeve', undefined],
]
const strolling: readonly Moods[] = [
  ['wipe', 'no', undefined, 'talk', 'innocent', undefined, 'sleeve'],
  ['talk', undefined, 'wipe', 'clap', undefined, 'sleeve', 'wave'],
  ['clap', 'wave', 'talk', undefined, 'pump', 'wave', 'wipe'],
]
const lively: readonly Moods[] = [
  ['clap', 'beckon', 'pump', 'clap', undefined, 'point'],
  ['clap', 'pump', undefined, 'beckon', 'sleeve', undefined],
  ['clap', undefined, 'sleeve', 'pump', 'wipe', undefined],
]
/** The referee before the restart. */
const patient: Performance[] = ['behind', 'hips', 'arms']
const way = new V()

let lastMatch: Match | undefined
let lastTime = Infinity
let lastKind: Break | undefined

// Settled once for each scene, so that nothing is worked out twice or allocated while it runs.
let night = 0
let flip = 1
let star: Footballer
/** Each man's place in his file, 0 at the front. */
const rank = new Float32Array(32)
/** Who he walks beside and talks to, a man of the other side, or -1. */
const beside = new Int8Array(32)
const slot = { x: 0, gap: 0 }
const officials = new V(), touch = new V()
const lineman: LivePose = { at: new V(), heading: 0, clock: 0, idle: 1, relaxed: true }

function settle(m: Match, kind: Break) {
  night = evening(m, kind === 'off' ? 1 : 2)
  flip = luck(night, 0, 80) < 0.5 ? 1 : -1
  const on = (p: Footballer) => !p.sentOff
  const lately = m.scoreLog.at(-1)
  // The scorer of the last goal, a captain, a goalkeeper or the man up front, of either side.
  const wants = luck(night, 0, 81)
  const side = Number(luck(night, 0, 82) < 0.35)
  star = (wants < 0.4 && lately && m.players.find((p) => on(p) && p.team === lately.team && p.name === lately.name)) ||
    m.players.find((p) => on(p) && p.team === side && p.role === (wants < 0.6 ? 3 : wants < 0.72 ? 0 : wants < 0.88 ? 9 : 5)) ||
    m.players.find(on)!
  for (let team = 0; team < 2; team++) {
    const order = m.players.filter((p) => p.team === team && on(p))
      // Goalkeepers have the longest way.
      .sort((a, b) => luck(night, a.i, 83) + Number(!a.role) - luck(night, b.i, 83) - Number(!b.role))
    order.forEach((p, n) => { rank[p.i] = n })
  }
  beside.fill(-1)
  if (kind === 'off')
    for (let n = 1; n < 3; n++) {
      if (luck(night, n, 84) > 0.55) continue
      const a = m.players.find((p) => on(p) && !p.team && rank[p.i] === n)
      const b = m.players.find((p) => on(p) && p.team && rank[p.i] === n)
      if (!a || !b) continue
      beside[a.i] = b.i
      beside[b.i] = a.i
      break
    }
}

/** Two loose files, one a side, in the order the players reach the gateway. */
function file(p: Footballer) {
  const lead = p.team ? 1 : -1
  slot.x = gate.x + lead * (0.95 + 0.4 * Math.abs(Math.sin(p.i * 2.7 + night)))
  slot.gap = 1.35 * rank[p.i] + 0.7 * luck(night, p.i, 86) + (p.team ? 0.5 : 0)
  if (beside[p.i] >= 0) {
    slot.x = gate.x + lead * 1.02 + 0.55 * flip
    slot.gap = 1.35 * rank[p.i] + 0.3
  }
  return slot
}

export function halfTime(m: Match, time: number, kind: Break) {
  if (m !== lastMatch || kind !== lastKind || time < lastTime) {
    resetPitchEffects()
    settle(m, kind)
  }
  lastMatch = m
  lastTime = time
  lastKind = kind
  procession(time)
  const narrow = smooth((1.45 - camera.aspect) / 0.95)
  const eye = camera.position
  const close = kind === 'off' ? time < whistleFor : false
  const wide = kind === 'on' && time >= outFor
  let aperture = 2.6
  if (close) {
    // The whistle has gone: a tired face first.
    const t = time / whistleFor
    // From the pitch when he is by the near line: behind the camera there would be boards.
    const toward = star.pos.z > 24 ? -1 : 1
    eye.set(star.pos.x + flip * (1.7 - 0.7 * t), 1.25, star.pos.z + toward * (4.7 + 1.3 * narrow - 0.4 * t))
    target.set(star.pos.x, 1.32, star.pos.z)
    camera.fov = 31 + 10 * narrow
    aperture = 4.5
  } else if (kind === 'off') {
    // Beside the gateway as they come past.
    const t = (time - whistleFor) / (breakLength.off - whistleFor)
    eye.set(gate.x + flip * (4.6 - 1.2 * t), 1.5 + 0.25 * t, gate.z + 3.3 - narrow * 0.4)
    target.set(gate.x - flip * (0.5 + 0.6 * t), 1.25, gate.z + 11 - 4 * t)
    camera.fov = 44 + 15 * narrow
  } else if (!wide) {
    // Out of the gateway and past the lens.
    const t = time / outFor
    eye.set(gate.x - flip * (4.5 - 1.1 * t), 0.85 + 0.35 * t, gate.z + 11.5 + 1.6 * narrow)
    target.set(gate.x + flip * 0.2, 1.2, gate.z + 1.5 + 4 * t)
    camera.fov = 38 + 14 * narrow
    aperture = 3.2
  } else {
    // Everyone finds their place for the restart.
    const t = (time - outFor) / (breakLength.on - outFor)
    eye.set(52.5 - flip * (8 - 7 * t), 10.5 - 2 * t, 25 - 4 * t + 7 * narrow)
    target.set(52.5, 0, -5 + 3 * t)
    camera.fov = 45 + 17 * narrow
    aperture = 0.8
  }
  camera.lookAt(target)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  visible.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))

  const ahead = Math.sign(m.stats[0].goals - m.stats[1].goals)
  for (const actor of squad) actor.group.visible = false
  for (const p of m.players) {
    if (p.sentOff) continue
    const i = p.i
    const late = 0.75 * luck(night, i, 87)
    const mood = 1 + (p.team ? -ahead : ahead)
    // The lists are dealt out afresh each evening.
    const own = i + night * 13.7
    let hand: V | undefined
    const place = file(p)
    let speed = 0
    let heading = Math.atan2(p.face.x, p.face.z)
    let perform: Performance | undefined
    let since = 0
    if (close) {
      at.copy(p.pos)
      if (time > late) ({ perform, time: since } = passing(whistled[mood], own, time - late))
      glance(gaze, own, time, at.x, at.z, way.set(gate.x, 1.5, gate.z))
    } else if (kind === 'off') {
      // The first in the file are in the greatest hurry, so nobody walks through the man in front.
      speed = 1.36 - 0.02 * rank[i]
      const z = gate.z + 1.5 + place.gap * 1.2 - speed * (time - whistleFor)
      if (z < gate.z - 1.2) continue
      // Drawn together by the opening.
      at.set(gate.x + (place.x - gate.x) * (1 + 0.9 * smooth((z - gate.z - 4) / 9)), 0, z)
      heading = Math.PI + 0.1 * Math.sin(i * 2.1)
      // Some thank the terrace on the way in, some talk, some just want to sit down.
      ;({ perform, time: since } = passing(strolling[mood], own, time))
      glance(gaze, own, time, at.x, at.z, way.set(at.x + Math.sin(own) * 3, 1.5, at.z - 8))
      if (beside[i] >= 0) {
        // Two old friends from opposite sides, side by side all the way in.
        const other = m.players[beside[i]]
        const inner = p.team ? -1 : 1
        speed = 1.26
        at.set(gate.x + 0.55 * flip * (1 - smooth((gate.z + 5 - z) / 4)) - inner * 0.4, 0, gate.z + 1.5 + (1.35 * rank[i] + 0.3) * 1.2 - speed * (time - whistleFor))
        if (at.z < gate.z - 1.2) continue
        heading = Math.PI - inner * 0.14
        gaze.set(at.x + inner * 0.8, 1.62, at.z - 0.35)
        // One talks and the other listens, then the other way round, and a hand on the back at the end.
        const turn = Math.floor((time + 1.7 * night) / 2.4) % 2
        const mine = turn === p.team
        since = (time + 1.7 * night) % 2.4
        perform = mine ? 'talk' : undefined
        if (time > 7 && !p.team && other) {
          perform = 'pat'
          since = time - 7
          hand = touch.set(at.x + inner * 0.62, 1.4, at.z)
        }
      }
    } else if (!wide) {
      speed = 2.85 - 0.035 * rank[i]
      const z = gate.z + 3 - place.gap * 1.3 + speed * time
      if (z < gate.z - 1.2) continue
      at.set(gate.x + (place.x - gate.x) * (1 + 0.9 * smooth((z - gate.z - 2) / 9)), 0, z)
      heading = 0
      ;({ perform, time: since } = passing(lively[mood], own, time))
      glance(gaze, own, time, at.x, at.z, way.set(at.x * 0.6 + 21, 1.7, at.z + 12))
    } else {
      // Each arrives from the gateway side and settles, nearest first.
      from.copy(gate).setX(gate.x + (p.pos.x - gate.x) * 0.25).setZ(gate.z + 14).lerp(p.pos, 0.3)
      const far = from.distanceTo(p.pos)
      const span = Math.min(3.7, 1 + far / 6) - 0.3 * luck(night, i, 88)
      const u = Math.min(1, (time - outFor) / span)
      at.lerpVectors(from, p.pos, u * (2 - u))
      speed = u < 1 ? (far * 2 * (1 - u)) / span : 0
      if (speed > 0.6) heading = Math.atan2(p.pos.x - from.x, p.pos.z - from.z)
      else ({ perform, time: since } = passing(lively[mood], own, Math.max(0, time - outFor - span)))
      glance(gaze, own, time, at.x, at.z, way.set(52.5, 0.4, 0))
    }
    bounds.center.copy(at)
    if (!visible.intersectsSphere(bounds)) continue
    // Whoever crosses right in front of the lens would black out the picture.
    if (eye.y < 2.3 && Math.hypot(at.x - eye.x, at.z - eye.z) < 1.15) continue
    const actor = byNumber.get(p.number)!
    actor.group.visible = true
    actor(-1.3, {
      at, clock: time, heading, idle: speed > 0.3 ? 0 : 1, pace: speed, watch: gaze,
      perform, performTime: since, relaxed: true, touch: hand, zeal: 0.8 + 0.4 * luck(night, i, 89),
      light: quality === 0 && eye.distanceToSquared(at) > 140,
    })
  }
  showCard(null)
  ball.set(52.5, R, 0)
  referee.group.visible = false
  let carried = false
  if (!close) {
    // The officials keep to the lane between the two files. The referee takes the ball in with him.
    let speed = 0
    let heading = 0
    if (kind === 'off') {
      speed = 1.24
      heading = Math.PI
      carried = true
      officials.set(gate.x, 0, gate.z + 9.2 - speed * (time - whistleFor))
    } else if (!wide) {
      speed = 2.5
      officials.set(gate.x, 0, gate.z + 1.2 + speed * time)
    } else {
      officials.copy(m.referee.pos)
      heading = Math.atan2(m.referee.face.x, m.referee.face.z)
    }
    if (carried) ball.copy(officials).add(way.set(0, 1.04, -0.31))
    bounds.center.copy(officials)
    if (officials.z > gate.z - 1.2 && visible.intersectsSphere(bounds)) {
      referee.group.visible = true
      referee(-1.3, {
        at: officials, clock: time, heading, idle: speed ? 0 : 1, pace: speed, relaxed: true, holding: carried, ballTarget: carried ? ball : undefined,
        watch: gaze.set(officials.x + 3 * Math.sin(time * 0.7 + night), 1.7, officials.z + (carried ? -9 : 9)),
        perform: wide ? pick(patient, night, 0, 90) : undefined, performTime: time,
        light: quality === 0,
      })
    }
    if (quality > 0)
      for (let k = 0; k < 2; k++) {
        const { at: spot } = lineman
        if (wide) spot.copy(m.assistants[k].pos)
        else {
          // Three abreast on the grass, one behind the other through the gateway.
          const open = smooth((officials.z - gate.z - 1) / 5)
          spot.copy(officials)
          spot.x += (k ? 1 : -1) * (0.24 + 0.42 * open)
          spot.z += (kind === 'off' ? 1 : -1) * (0.75 + k * 0.85 * (1 - open))
        }
        bounds.center.copy(spot)
        if ((!wide && spot.z < gate.z - 1.2) || !visible.intersectsSphere(bounds)) continue
        lineman.clock = time
        lineman.heading = wide ? (k ? Math.PI : 0) : heading
        lineman.pace = speed
        lineman.idle = speed ? 0 : 1
        lineman.watch = wide ? way.set(52.5, 0.5, 0) : way.set(spot.x + 4 * Math.sin(time * 0.6 + k * 2 + night), 1.8, spot.z + (kind === 'off' ? -9 : 9))
        lineman.perform = speed ? undefined : 'flagdown'
        lineman.performTime = Math.max(0, time - outFor)
        lineman.light = eye.distanceToSquared(spot) > 420
        stageAssistant(k, lineman)
      }
  }
  gameBall(ball, spin, -1, carried)
  indicators(ball, zero, -1, null, time, undefined, true)
  moveLights(target)
  try {
    render(time, target, zero, { bars: 0.038, fade: Math.min(1, time / 0.3, Math.max(0, (breakLength[kind] - time) / 0.25)), aperture })
  } finally {
    // The tunnel belongs to these scenes, not to the match.
    canopy.visible = false
  }
}

import * as T from 'three'
import { Vector3 as V, Quaternion } from 'three'
import type { Footballer, Match } from './match'
import { squad, byNumber, referee, gameBall, showCard } from './arena'
import { camera, moveLights, scene } from './stage'
import { quality, render } from './lens'
import { playerHeight, smooth, R } from './play'
import { indicators } from './indicators'
import { resetPitchEffects } from './matchView'
import { hopBeat } from './liveMotion'
import type { LivePose, Performance } from './liveMotion'
import { glance, liftCue, passing } from './gestures'
import { stageAssistant } from './officials'
import { evening, luck, pick } from './tonight'

// What happens after the last whistle. Every pose is a function of time, so the scene can be
// skipped, replayed or scrubbed. Call `fullTime(m, seconds, champions)` once per frame.
// The score and the luck of the evening decide how it is won and lost: a ring, a line in front of
// the stand or a walk of thanks, who is beaten worst, who comes to console him, and in what order
// the pictures come.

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

type Moods = readonly (Performance | undefined)[]
/** A win by a single goal, and one that was never in doubt. */
const joys: readonly (readonly Performance[])[] = [
  ['raise', 'jump', 'pump', 'raise', 'beckon', 'jump', 'pump'],
  ['clap', 'raise', 'beckon', 'pump', 'clap', 'raise'],
]
const onStage: readonly Performance[] = ['raise', 'jump', 'pump', 'raise', 'clap']
/** Thanking the stand on the way past it. */
const applause: Moods = ['clap', 'wave', 'clap', 'raise', 'clap', 'beckon', 'wave']
/** Beaten by a goal, and beaten out of sight. */
const despairs: readonly (readonly Performance[])[] = [
  ['headsave', 'crouch', 'head', 'sit', 'knees', 'doubled', 'kneel', 'rage', 'hips'],
  ['hips', 'head', 'turnaway', 'knees', 'hips', 'crouch', 'no', 'sit'],
]
/** What the camera finds the worst of them doing. */
const worst: readonly (readonly Performance[])[] = [
  ['crouch', 'headsave', 'kneel', 'sit', 'doubled', 'crouch'],
  ['hips', 'crouch', 'knees', 'head', 'crouch'],
]
/** Later they get up, or go round thanking people. */
const after: Moods = ['hips', 'wipe', undefined, 'clap', 'arms', 'head', 'sleeve', 'talk', 'behind']
const drawn: Moods = ['hips', 'knees', 'wipe', 'innocent', undefined, 'socks', 'head', 'onehip']
const thanks: Moods = ['clap', 'wave', 'clap', undefined, 'talk']
const way = new V()

// --- Settled once for each scene ------------------------------------------------------------------
type Shot = 'group' | 'beaten' | 'meet' | 'stand'
type Reel = readonly (readonly [number, Shot])[]
const reels: Record<'champions' | 'won' | 'drawn', readonly Reel[]> = {
  champions: [
    [[gatherAt, 'group'], [4.6, 'beaten'], [6.6, 'group']],
    [[gatherAt, 'beaten'], [4.6, 'group']],
  ],
  won: [
    [[gatherAt, 'group'], [4.6, 'beaten'], [6.7, 'group'], [8.5, 'meet']],
    [[gatherAt, 'beaten'], [4.7, 'group'], [8.3, 'meet']],
    [[gatherAt, 'group'], [5.4, 'meet'], [8, 'beaten']],
    [[gatherAt, 'group'], [5.8, 'beaten'], [8.2, 'group']],
  ],
  drawn: [
    [[gatherAt, 'group'], [5.4, 'meet'], [8.2, 'stand']],
    [[gatherAt, 'meet'], [5.3, 'group'], [8.4, 'stand']],
  ],
}
let night = 0
let flip = 1
let reel: Reel = reels.won[0]
/** How the winners celebrate: 0 in a ring, 1 in a line before the stand, 2 on a walk past it. */
let style = 0
/** 0 when a single goal decided it, 1 otherwise. */
let easy = 0
/** Is there a cup to lift? Its pictures need the grass in front of it. */
let crowned = false
let star: Footballer
let loser: Footballer
let grief: Performance = 'crouch'
/** The winner who goes over to him, if anybody does. */
let friend: Footballer | undefined
/** One man from each side who shake hands in front of the officials. */
let hello: (Footballer | undefined)[] = []
/** The winners in the order they stand in, and the shoulders on either side of one of them. */
const ringed: Footballer[] = []
const shoulders = [new V(), new V()]
const besideMe = new V()
const loserAt = new V(), meet = new V(), beside = new V(), touch = new V()
/** Which way along z the camera stands from the beaten man. */
let toward = 1
const lineman: LivePose = { at: new V(), heading: 0, clock: 0, idle: 1, relaxed: true }

/** Nobody stands within `far` metres of a place that belongs to somebody else. */
function clear(p: V, x: number, z: number, far: number) {
  const dx = p.x - x, dz = p.z - z
  const d = Math.hypot(dx, dz)
  if (d >= far) return
  if (d < 0.05) p.x += far
  else {
    p.x = x + (dx / d) * far
    p.z = z + (dz / d) * far
  }
}
/** Room for the scenes, made before the first picture so that nobody slides out of the way in one. */
function apart(p: V, i: number) {
  if (style && Math.abs(p.x - ring.x) < 7.4 && p.z < ring.z + 1.8 && p.z > ring.z - 13)
    p.z = ring.z + 2.2 + 3.4 * luck(night, i, 91)
  if (!style) clear(p, ring.x, ring.z, 3.4)
  if (crowned) clear(p, ring.x, ring.z + 5.4, 4)
  clear(p, meet.x, meet.z, 2.7)
  clear(p, meet.x, meet.z + 3.4, 2.2)
}

function settle(m: Match, winner: number, champions: boolean) {
  night = evening(m, 3)
  flip = luck(night, 0, 80) < 0.5 ? 1 : -1
  const margin = Math.abs(m.stats[0].goals - m.stats[1].goals)
  easy = Number(margin > 1)
  const side = Math.max(0, winner)
  const on = (p: Footballer) => !p.sentOff
  const by = (team: number, role: number) => m.players.find((p) => on(p) && p.team === team && p.role === role)
  const some = (team: number) => m.players.find((p) => on(p) && p.team === team)!
  const chance = luck(night, 0, 81)
  crowned = champions
  style = winner < 0 || champions ? 0 : margin > 2 ? (chance < 0.6 ? 2 : chance < 0.85 ? 1 : 0) : chance < 0.45 ? 0 : chance < 0.75 ? 1 : 2
  const lately = m.scoreLog.at(-1)
  const hero = lately && lately.team === winner ? m.players.find((p) => on(p) && p.team === winner && p.name === lately.name) : undefined
  // The captain lifts the cup. On other evenings it may be the last scorer or the goalkeeper who is seen first.
  const first = luck(night, 0, 82)
  star = (!champions && ((first < 0.45 && hero) || (first > 0.85 && by(side, 0)))) || by(side, 3) || some(side)
  // The group forms where the leader stood, kept clear of the touchlines.
  ring.set(Math.max(16, Math.min(89, star.pos.x)), 0, Math.max(style ? -8 : -20, Math.min(20, star.pos.z)))
  meet.set(ring.x + (ring.x > 52.5 ? -11 : 11), 0, Math.max(-17, Math.min(17, ring.z + 2)))
  const near = (to: V, team: number, skip?: Footballer) => m.players
    .filter((p) => on(p) && p.team === team && p.role > 0 && p !== skip)
    .sort((a, b) => a.pos.distanceToSquared(to) - b.pos.distanceToSquared(to))
  const rivals = near(ring, 1 - side)
  loser = rivals[Math.floor(luck(night, 0, 83) * Math.min(4, rivals.length))] ?? some(1 - side)
  loserAt.copy(loser.pos).setY(0)
  apart(loserAt, loser.i)
  loserAt.x = Math.max(5, Math.min(100, loserAt.x))
  // The camera stands so that the winners are behind him, unless it would stand in the boards.
  toward = loserAt.z >= ring.z ? 1 : -1
  if (Math.abs(loserAt.z + toward * 6) > 33) toward = -toward
  grief = pick(worst[easy], night, 0, 84)
  const mates = near(loserAt, side, star)
  friend = winner >= 0 && grief !== 'sit' && luck(night, 0, 85) < 0.65 ? mates[0] : undefined
  hello = [0, 1].map((team) => {
    const role = pick([3, 3, 9, 6, 2], night, team, 86)
    const p = by(team, role)
    return p && p !== loser && p !== friend ? p : m.players.find((q) => on(q) && q.team === team && q !== loser && q !== friend)
  })
  reel = pick(reels[champions ? 'champions' : winner < 0 ? 'drawn' : 'won'], night, 0, 87)
}
/** Metres the winners have walked past the stand. */
const strolled = (time: number) => {
  const t = Math.max(0, time - gatherAt - 2.2)
  return style === 2 ? 0.95 * (t < 1 ? 0.5 * t * t : t - 0.5) : 0
}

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

/** Where the man on place `seat` stands: in the ring, or shoulder to shoulder before the stand. */
function placeOf(seat: number, count: number, time: number, out: V) {
  if (style) return out.set(ring.x + (seat - (count - 1) / 2) * (style === 1 ? 0.64 : 1.18), 0, ring.z - strolled(time))
  const angle = (seat / Math.max(1, count)) * Math.PI * 2 + 0.3
  // Close enough for an arm round the next man.
  const wide = Math.max(1, count * 0.117)
  return out.set(ring.x + Math.sin(angle) * wide, 0, ring.z + Math.cos(angle) * wide)
}
const setOff = (p: Footballer) => (p === star ? gatherAt : gatherAt - 1.1) + 0.6 * luck(night, p.i, 88)
/** The near shoulder of whoever stands on that place, seen from `from`, or nothing while he is still on his way. */
function shoulderOf(seat: number, count: number, time: number, from: V, inward: number, out: V) {
  const p = ringed[style ? seat : (seat + count) % count]
  if (!p || count < 3) return
  placeOf(style ? seat : (seat + count) % count, count, time, out)
  start.copy(p.pos)
  if (time < setOff(p) + Math.max(0.6, start.distanceTo(out) / 5.4 + 0.5) - 0.1) return
  besideMe.subVectors(from, out).normalize()
  const tall = playerHeight(p.number) / 1.821
  return out.addScaledVector(besideMe, 0.06).add(besideMe.set(-Math.sin(inward) * 0.1, 1.45 * tall, -Math.cos(inward) * 0.1))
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

/** Sets the scene for one still picture of the result and says which second of it to draw: the cup, the
    winners once they are all together, or a beaten man of his own when the player has lost. */
export function bestMoment(m: Match, champions = false) {
  const [a, b] = m.stats.map((s) => s.goals)
  const winner = champions ? 0 : a === b ? -1 : a > b ? 0 : 1
  resetPitchEffects()
  settle(m, winner, champions)
  // fullTime() goes on from here instead of drawing lots again.
  lastMatch = m
  lastTime = 0
  if (champions) return liftAt + 1.3
  if (style === 2) style = 1
  reel = [[gatherAt, winner < 0 ? 'meet' : winner ? 'beaten' : 'group']]
  // All of them on the ground between two hops of the ring.
  return winner < 0 ? gatherAt + 1.5 : winner ? gatherAt + 1.9 : Math.ceil((gatherAt + 7) / hopBeat) * hopBeat - 0.1
}

export function fullTime(m: Match, time: number, champions = false) {
  const [a, b] = m.stats.map((s) => s.goals)
  const winner = champions ? 0 : a === b ? -1 : a > b ? 0 : 1
  const narrow = smooth((1.45 - camera.aspect) / 0.95)
  if (m !== lastMatch || time < lastTime) {
    resetPitchEffects()
    settle(m, winner, champions)
  }
  lastMatch = m
  lastTime = time
  const eye = camera.position
  let aperture = 2
  const podium = champions && time >= podiumAt
  let shot: Shot | undefined
  let from = 0
  let to = champions ? podiumAt : fullTimeLength
  if (!podium)
    for (const [cue, kind] of reel) {
      if (time < cue) {
        to = cue
        break
      }
      shot = kind
      from = cue
    }
  const into = time - from
  if (time < gatherAt) {
    const t = time / gatherAt
    const back = star.pos.z > 24 ? -1 : 1
    eye.set(star.pos.x + flip * (2.1 - 0.9 * t), 1.05 + 0.1 * t, star.pos.z + back * (5.2 + 1.4 * narrow - 0.7 * t))
    target.set(star.pos.x, 1.38, star.pos.z)
    camera.fov = 32 + 10 * narrow
    aperture = 4.5
  } else if (shot === 'beaten') {
    // A moment with the beaten side.
    const t = into / (to - from)
    eye.set(loserAt.x - flip * (2.9 - 0.5 * t), 0.95, loserAt.z + toward * (4.6 + 1.2 * narrow))
    target.set(loserAt.x, 0.9 + 0.12 * Number(friend !== undefined), loserAt.z)
    camera.fov = 29 + 10 * narrow - 1.5 * t
    aperture = 5
  } else if (shot === 'meet') {
    // A hand for the other side, and for the officials' evening.
    const t = into / (to - from)
    eye.set(meet.x + flip * (2 - 0.8 * t), 1.5, meet.z + 5 + 1.2 * narrow - 0.35 * t)
    target.set(meet.x, 1.16, meet.z - 0.2)
    camera.fov = 31 + 10 * narrow
    aperture = 3.6
  } else if (shot === 'stand') {
    // From under the main stand, as they turn to thank it.
    const t = into / (to - from)
    eye.set(ring.x - flip * (4.4 - 2.2 * t), 1.35 + 0.3 * t, ring.z - 9 - 2.5 * narrow)
    target.set(ring.x, 1.15, ring.z)
    camera.fov = 40 + 13 * narrow
  } else if (podium) {
    const t = Math.min(1, (time - podiumAt) / (trophyLength - podiumAt))
    const push = smooth((time - liftAt + 0.5) / 1.6)
    eye.set(ring.x - flip * (1.7 - 3 * t), 0.95 + 0.3 * push, ring.z + 6.6 + 3.2 * narrow - 1.9 * push + 1.7 * t)
    target.set(ring.x, 1.32 + 0.24 * push, ring.z)
    camera.fov = 38 + 13 * narrow - 3 * push
    aperture = 2.4
  } else if (style) {
    // In front of them, backing away as they come.
    const t = time - gatherAt
    const front = ring.z - strolled(time)
    eye.set(ring.x - flip * (4.6 - 0.5 * t), 1.15 + 0.07 * t, front - 7.2 - 2.8 * narrow)
    target.set(ring.x - flip * 0.5, 1.12, front)
    camera.fov = 41 + 13 * narrow
  } else {
    const t = time - gatherAt
    const turn = flip * (0.5 + t * 0.13)
    const away = (winner < 0 ? 7.4 : 8.6) + 3 * narrow - 0.16 * t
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
  ringed.length = 0
  for (const p of m.players) if (p.team === winner && !p.sentOff && p.role > 0) ringed.push(p)
  const count = ringed.length
  for (const p of m.players) {
    if (p.sentOff) continue
    const actor = byNumber.get(p.number)!
    const i = p.i
    const late = 0.6 * luck(night, i, 88)
    const own = i + night * 13.7
    let hand: V | undefined
    let hand2: V | undefined
    let speed = 0
    let heading = Math.atan2(p.face.x, p.face.z)
    let perform: Performance | undefined
    let since = 0
    at.copy(p.pos)
    gaze.set(ring.x, 1.7, ring.z)
    // Counted for everyone, so that a man away for a moment leaves his place open.
    const seat = p.team === winner && p.role > 0 ? place++ : count
    const side = p === hello[0] ? -1 : p === hello[1] ? 1 : 0
    if (shot === 'meet' && side) {
      // The last steps, the hand, and something to say.
      const u = Math.min(1, into / 1.1)
      at.set(meet.x + side * (0.46 + 1.5 * (1 - u * u * (3 - 2 * u))), 0, meet.z)
      speed = (1.5 * 6 * u * (1 - u)) / 1.1
      heading = (-side * Math.PI) / 2
      gaze.set(meet.x - side * 0.5, 1.68, meet.z)
      if (into > 0.85 && into < 1.95) {
        perform = 'shake'
        since = into - 0.85
        hand = touch.set(meet.x, 1.04, meet.z + 0.05)
      } else if (into >= 1.95) {
        since = into - 1.95
        const bond = Math.floor(luck(night, 0, 89) * 3)
        perform = bond === 0 || (bond === 1) === side < 0 ? 'pat' : bond === 1 ? 'clap' : 'talk'
        if (perform === 'pat') hand = touch.set(meet.x + side * -0.4, 1.42, meet.z + side * 0.08)
      }
    } else if (shot === 'beaten' && p === friend) {
      // He leaves the others for a moment and puts a hand on the beaten man's shoulder.
      const u = Math.min(1, into / 1.2)
      beside.set(toward * 0.87 * flip, 0, 0.5).normalize()
      at.copy(loserAt).addScaledVector(beside, 0.62 + 1.6 * (1 - u * u * (3 - 2 * u)))
      speed = (1.6 * 6 * u * (1 - u)) / 1.2
      heading = Math.atan2(-beside.x, -beside.z)
      const low = grief === 'crouch' || grief === 'kneel'
      gaze.copy(loserAt).setY(low ? 1.1 : 1.6)
      if (into > 0.9) {
        perform = 'pat'
        since = into - 0.9
        hand = touch.copy(loserAt).lerp(at, 0.2).setY(low ? 0.98 : grief === 'knees' || grief === 'doubled' ? 1.2 : 1.42)
      }
    } else if (p.team === winner) {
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
          perform = t < 0 ? 'clap' : pick(onStage, night, i, 90)
          if (t < 0) since = time - podiumAt + 0.5
          gaze.set(ring.x, t < 0 ? 1.4 : 2.4, ring.z + 0.2)
        }
      } else {
        placeOf(seat, count, time, slot)
        // The keeper stays on the far side of the circle, out of the camera's way.
        if (p.role === 0) slot.set(ring.x + (p.pos.x > ring.x ? 1.6 : -1.6), 0, ring.z - Math.max(1, count * 0.117) - 1.7)
        if (style) {
          // Shoulder to shoulder before the stand, or strung out on the way past it. The keeper has an end.
          const file = (p.role ? seat - (count - 1) / 2 : flip * ((count - 1) / 2 + 1)) * (style === 1 ? 0.64 : 1.18)
          slot.set(ring.x + file, 0, ring.z - strolled(time) + (style === 1 ? 0 : 1.5 * (luck(night, i, 92) - 0.5)))
        }
        start.copy(p.pos)
        // The man in the close-up sets off when it is over.
        const go = setOff(p)
        const run = travel(start, slot, time, go, 5.4)
        speed = run.speed
        const inward = style ? Math.PI + (style === 2 ? 0.3 * Math.sin(own) : 0) : Math.atan2(ring.x - slot.x, ring.z - slot.z)
        if (time < go) {
          perform = pick(joys[easy], night, i, 93)
          since = Math.max(0, time - late)
        } else if (time < run.done - 0.25) {
          heading = Math.atan2(slot.x - start.x, slot.z - start.z)
          perform = luck(night, i, 94) < 0.5 ? 'raise' : 'pump'
          since = 1
        } else if (style === 2) {
          heading = inward
          const walked = Math.min(1, Math.max(0, time - gatherAt - 2.2))
          speed = Math.max(speed, 0.95 * walked)
          ;({ perform, time: since } = passing(applause, own, Math.max(0, time - run.done + 0.25), 3.2))
          glance(gaze, own, time, at.x, at.z, way.set(at.x + 3 * Math.sin(own), 6.5, at.z - 26))
        } else {
          heading = inward
          // Whoever is first there calls the others in before the circle starts.
          const joins = p.role > 0 || style === 1
          const early = joins && time < gatherAt + 1.9
          perform = !joins ? 'raise' : early ? 'beckon' : 'circle'
          since = time - gatherAt - (early || !joins ? 0 : 1.9)
          if (joins) since = Math.max(0, Math.min(since, time - run.done + 0.25))
          if (perform === 'circle' && p.role > 0) {
            hand = shoulderOf(seat - 1, count, time, at, heading, shoulders[0])
            hand2 = shoulderOf(seat + 1, count, time, at, heading, shoulders[1])
          }
          if (style) gaze.set(at.x * 0.6 + ring.x * 0.4, 6, at.z - 26)
        }
      }
    } else if (winner >= 0) {
      apart(at, i)
      perform = pick(despairs[easy], night, i, 95)
      since = Math.max(0, time - 0.25 - late * 1.6)
      const rise = 4.6 + 4 * luck(night, i, 96)
      if (p === loser) {
        at.copy(loserAt)
        perform = grief
        heading = Math.atan2(-flip * 2.5, toward * 4.6) + 0.45 * flip * toward
      } else {
        clear(at, loserAt.x, loserAt.z, 2.1)
        clear(at, loserAt.x - flip * 1.6, loserAt.z + toward * 3, 1.8)
      }
      way.set(at.x + Math.sin(heading) * 3, 0.1, at.z + Math.cos(heading) * 3)
      gaze.copy(way)
      if (time > rise && p !== loser) {
        // Nobody holds his grief like a statue. They look over at the others, too, and some walk away from it.
        if (luck(night, i, 97) < 0.5) {
          start.copy(at)
          slot.set(at.x + (at.x > ring.x ? 1 : -1) * (2 + 3 * luck(night, i, 98)), 0, at.z)
          speed = travel(start, slot, time, rise, 1.2).speed
          if (speed > 0.25) heading = Math.atan2(slot.x - start.x, 0)
        }
        ;({ perform, time: since } = passing(after, own, time - rise))
        glance(gaze, own, time, at.x, at.z, way.set(ring.x, 1.4, ring.z))
      }
    } else {
      // A draw: tired hands on hips, then together, and applause for the crowd.
      // The man in the opening close-up stays where the lens is looking.
      if (p !== star) apart(at, i)
      start.copy(at)
      // Three loose rows on each side of the middle, filled in another order every time.
      const turn = (p.role * 7 + Math.floor(11 * luck(night, p.team, 99))) % 11
      slot.set(
        ring.x + (p.team ? 1 : -1) * (1 + 1.5 * (turn % 4) + 0.5 * luck(night, i, 100)), 0,
        ring.z + 1.9 * (Math.floor(turn / 4) - 1) + 0.7 * (luck(night, i, 102) - 0.5),
      )
      const run = travel(start, slot, time, (p === star ? 2.5 : 1.6) + 2.4 * late, 2.6)
      speed = run.speed
      const turned = Math.max(run.done, 3.4 + 3 * late)
      if (speed > 0.25) heading = Math.atan2(slot.x - start.x, slot.z - start.z)
      ;({ perform, time: since } = time < turned ? passing(drawn, own, Math.max(0, time - late)) : passing(thanks, own, time - turned, 3.2))
      // Nobody braces his hands on his knees or pulls up his socks on the walk.
      if (speed > 0.7) perform = undefined
      if (time > turned) heading = Math.PI + 0.5 * Math.sin(own)
      glance(gaze, own, time, at.x, at.z, way.set(at.x, 6, at.z + (time > turned ? -40 : 8)))
    }
    // Nobody still on his way to the others runs through the handshake.
    if (shot === 'meet' && !side && speed > 1.2) continue
    bounds.center.copy(at)
    if (!visible.intersectsSphere(bounds)) continue
    // Whoever crosses right in front of the lens would black out the picture.
    if (eye.y < 2.3 && Math.hypot(at.x - eye.x, at.z - eye.z) < 1.15) continue
    actor.group.visible = true
    actor(-1.3, {
      at, clock: time, heading, idle: speed > 0.3 ? 0 : 1, pace: speed, watch: gaze,
      perform, performTime: since, relaxed: true, touch: hand, touch2: hand2, zeal: 0.8 + 0.4 * luck(night, i, 101),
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
  showCard(null)
  ball.set(52.5, R, 0)
  const officials = shot === 'meet'
  referee.group.visible = officials
  if (officials) {
    // The referee has the match ball, and the assistants stand by him.
    at.set(meet.x, 0, meet.z - 1.3)
    ball.set(at.x, 1.04, at.z + 0.31)
    referee(-1.3, {
      at, clock: time, heading: 0, idle: 1, pace: 0, relaxed: true, holding: true, ballTarget: ball,
      watch: gaze.set(meet.x + (Math.sin(time * 1.3 + night) > 0 ? 0.6 : -0.6), 1.65, meet.z), light: quality === 0,
    })
    if (quality > 0)
      for (let k = 0; k < 2; k++) {
        lineman.at.set(meet.x + (k ? 0.82 : -0.82), 0, meet.z - 1.55)
        lineman.clock = time
        lineman.heading = k ? -0.22 : 0.22
        lineman.watch = way.set(meet.x + 0.4 * Math.sin(time * 0.9 + k * 2 + night), 1.6, meet.z)
        lineman.perform = 'flagdown'
        lineman.performTime = 1 + into
        stageAssistant(k, lineman)
      }
  }
  gameBall(ball, spin, -1, officials)
  indicators(ball, zero, -1, null, time, undefined, true)
  moveLights(target)
  try {
    render(time, target, zero, { bars: 0.038, fade: Math.min(1, time / 0.3), aperture })
  } finally {
    prize.visible = false
  }
}

import { Vector3 as V, MathUtils } from 'three'
import { smooth } from './play'
import type { Performance, Reaction } from './gestures'

// What happens between the whistle and the free kick. The match decides the foul and the card;
// this casts everyone on the pitch around it. Each player gets places to walk to, somebody to look
// at and a loose list of gestures, all from one seed, so a scene can be skipped or drawn again.
// Nothing here touches the result: places are handed back when the scene ends.

export type Card = 'yellow' | 'second' | 'red' | null
type Body = {
  i: number; team: number; role: number; pos: V; vel: V; face: V; cycle: number
  sentOff: boolean; slide: number; fall: number; stun: number
  /** A keeper who is still down gets up by himself before he walks anywhere. */
  dive?: number; recovery?: number
}
type Official = { pos: V; vel: V; face: V; cycle: number }

/** Seconds into the scene. A time of 99 never comes. */
export type Cues = {
  /** He calls the offender over, goes to his pocket, and the first card is up. */
  call: number; reach: number; card: number; lower: number
  /** The red card, on its own or after a second yellow. */
  red: number; redLower: number
  write: number
  /** People begin to turn away; the offender starts the walk after a red. */
  leave: number
  end: number
}
const plain: Cues = { call: 1.4, reach: 99, card: 99, lower: 99, red: 99, redLower: 99, write: 99, leave: 3.5, end: 4.8 }
const yellow: Cues = { call: 2.2, reach: 4.1, card: 4.8, lower: 6.7, red: 99, redLower: 99, write: 7, leave: 7.6, end: 9.4 }
const second: Cues = { call: 2.2, reach: 3.9, card: 4.5, lower: 6.1, red: 6.9, redLower: 8.8, write: 99, leave: 9.3, end: 13.6 }
const red: Cues = { call: 2, reach: 3.7, card: 99, lower: 99, red: 4.4, redLower: 6.8, write: 99, leave: 8.4, end: 13.4 }
export const foulCues = (card: Card): Cues => (card === 'red' ? red : card === 'second' ? second : card ? yellow : plain)
/** Which card is in the air, if any, and since when the first of them has been shown. */
export const cardUp = (card: Card, age: number): 'yellow' | 'red' | null => {
  const c = foulCues(card)
  return age >= c.red ? 'red' : age >= c.card ? 'yellow' : null
}
/** The referee's raised arm, 0 to 1. */
export const cardArm = (card: Card, age: number) => {
  const c = foulCues(card)
  const arm = (up: number, down: number) => smooth((age - up + 0.42) / 0.46) * smooth((down - age) / 0.5)
  return Math.max(arm(c.card, c.lower), arm(c.red, c.redLower))
}

export type Shot = 'impact' | 'wide' | 'group' | 'card' | 'offender' | 'victim' | 'pleading' | 'walk'
/** Cuts, in seconds. Few and calm. */
const reels: Record<'plain' | 'yellow' | 'second' | 'red', [number, Shot][][]> = {
  plain: [[[0, 'impact'], [1.7, 'group']], [[0, 'impact'], [2, 'victim']]],
  yellow: [
    [[0, 'impact'], [2, 'wide'], [4, 'card'], [6.9, 'pleading']],
    [[0, 'impact'], [2, 'group'], [4, 'card'], [6.9, 'victim']],
    [[0, 'impact'], [2, 'pleading'], [4, 'card'], [6.9, 'offender']],
  ],
  second: [[[0, 'impact'], [2, 'wide'], [3.8, 'card'], [9, 'walk']]],
  red: [
    [[0, 'impact'], [1.9, 'wide'], [3.6, 'card'], [6.4, 'offender'], [8.9, 'walk']],
    [[0, 'impact'], [1.9, 'pleading'], [3.6, 'card'], [8.6, 'walk']],
  ],
}
export function foulShot(card: Card, age: number, version = 0) {
  const list = reels[card ?? 'plain']
  const reel = list[version % list.length]
  let n = 0
  while (n + 1 < reel.length && age >= reel[n + 1][0]) n++
  return n
}
export function foulShotKind(card: Card, n: number, version = 0) {
  const list = reels[card ?? 'plain']
  const reel = list[version % list.length]
  return reel[Math.min(n, reel.length - 1)][1]
}
export const foulShotStart = (card: Card, n: number, version = 0) => {
  const list = reels[card ?? 'plain']
  return list[version % list.length][n]?.[0] ?? 99
}

/** What somebody does with his hands. An empty gesture means at ease. */
export type Gesture = Performance | Reaction | ''
/** Whom or what he looks at: a player by number, or one of these. */
export type Look = 'spot' | 'ref' | 'crowd' | 'ground' | 'card' | number
type Beat<T> = { t: number; v: T }
export type Part = {
  acts: Beat<Gesture>[]
  looks: Beat<Look>[]
  /** Places to be, from a time on, at a walking or jogging pace. */
  marks: { t: number; x: number; z: number; pace: number }[]
  /** Wanted at the referee's side but far away: at the first cut he may already be this near. */
  near: number
  /** The player he has a hand on or takes by the hand. */
  touch: number
  /** How big his gestures are, 0.7 to 1.3. */
  zeal: number
  /** Where the match has him. */
  home: V
  /** How stunned he was when it happened. */
  stun: number
  /** What he is doing at this moment, kept here so that drawing needs no lists. */
  now: { act: Gesture; since: number; look: Look }
}
export type FoulScene = {
  offender: number
  victim: number
  card: Card
  at: V
  age: number
  /** Which of the camera reels and story versions is playing. */
  version: number
  /** 0 calm, 1 heated. */
  heat: number
  parts: Part[]
  official: Part
  /** Seconds the fouled man stays down. */
  up: number
  /** Drama: he is fit again the moment the card is out. */
  miracle: boolean
}

function randomFrom(seed: number) {
  let a = Math.floor(Math.abs(Math.sin(seed * 12.9898 + 4.1414) * 43758.5453) * 65536) | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const cap = MathUtils.clamp
const gap = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)

/** Gestures by the job they do. Add a name here and it joins the draw. */
export const casting = {
  deny: ['innocent', 'gotball', 'plead', 'innocent'] as Gesture[],
  plead: ['plead', 'innocent', 'protest', 'gotball', 'plead'] as Gesture[],
  demand: ['demand', 'spot', 'appeal', 'demand'] as Gesture[],
  wait: ['hips', 'arms', 'wipe', 'talk', 'socks', 'hips', '', 'knees', 'sleeve'] as Gesture[],
  /** Dealt out in turn, so that no two beside the referee do the same. The offender has his own. */
  shocked: ['innocent', 'no', 'head', 'protest', 'gotball'] as Gesture[],
  pleased: ['clap', 'pump', '', 'point'] as Gesture[],
}

export type FoulStart = {
  players: Body[]; referee: Official; offender: number; victim: number; card: Card; seed: number
  /** Metres and minutes: how close the score is and how late it is, for the temper of it all. */
  late: number; margin: number
}

export function castFoul(m: FoulStart): FoulScene {
  const { players, referee, card } = m
  const random = randomFrom(m.seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length) % list.length]
  const between = (a: number, b: number) => a + (b - a) * random()
  const c = foulCues(card)
  const serious = card === 'red' || card === 'second'
  const o = players[m.offender], v = players[m.victim]
  const spot = v.pos.clone().setY(0)
  // Level and late it boils over; early or already decided, people mostly get on with it.
  const heat = cap(0.35 + 0.45 * m.late - 0.16 * Math.max(0, m.margin - 1) + (serious ? 0.25 : card ? 0.1 : -0.1) + between(-0.1, 0.1), 0.1, 1)
  const version = Math.floor(random() * 6)
  const scene: FoulScene = {
    offender: m.offender, victim: m.victim, card, at: spot.clone(), age: 0, version, heat, parts: [], official: part(referee.pos, 1),
    up: !card ? between(1.9, 2.4) : serious ? c.leave - 0.6 : between(6.6, 7.3), miracle: Boolean(card) && random() < 0.3,
  }
  if (scene.miracle) scene.up = Math.min(c.card, c.red) + 0.9

  function part(home: V, zeal: number): Part {
    return { acts: [], looks: [], marks: [], near: 0, touch: -1, zeal, home: home.clone(), stun: 0, now: { act: '', since: 0, look: 'spot' } }
  }
  for (const p of players) {
    const own = part(p.pos, between(0.75, 1.05) + 0.25 * heat)
    own.stun = p.stun
    scene.parts.push(own)
  }
  const parts = scene.parts
  const act = (i: number, t: number, v: Gesture) => parts[i].acts.push({ t, v })
  const look = (i: number, t: number, v: Look) => parts[i].looks.push({ t, v })
  const inside = (p: V) => p.set(cap(p.x, 1.5, 103.5), 0, cap(p.z, -32, 32))
  const go = (i: number, t: number, to: V, pace: number) => {
    inside(to)
    parts[i].marks.push({ t, x: to.x, z: to.z, pace })
  }

  // --- The referee's place: a few steps off the fouled man, towards where he comes from ---------
  const away = referee.pos.clone().sub(spot).setY(0)
  if (away.lengthSq() < 0.1) away.set(1, 0, 0)
  away.normalize().multiplyScalar(0.7).add(new V(52.5 - spot.x, 0, -spot.z).normalize().multiplyScalar(0.55))
  // Stand clear of the man on the ground as seen from the offender.
  away.normalize()
  const desk = inside(spot.clone().addScaledVector(away, card ? 4 : 3))
  away.copy(desk).sub(spot).setY(0).normalize()
  /** A place round the referee: 0 is towards the foul, 180 behind him. */
  const beside = (degrees: number, metres: number, from = desk) => {
    const a = (degrees * Math.PI) / 180
    const x = -away.x, z = -away.z
    return new V(from.x + (x * Math.cos(a) - z * Math.sin(a)) * metres, 0, from.z + (x * Math.sin(a) + z * Math.cos(a)) * metres)
  }
  const step = card ? c.call + 1 : 99
  const back = inside(desk.clone().addScaledVector(away, 0.9))
  const ref = scene.official
  const arrive = Math.max(0.9, c.call - 0.1)
  ref.marks.push({ t: 0, x: desk.x, z: desk.z, pace: cap(gap(referee.pos, desk) / arrive, 2.2, 5.2) })
  ref.acts.push({ t: 0.35, v: 'spot' }, { t: 1.2, v: '' }, { t: c.call - 0.1, v: 'call' })
  ref.looks.push({ t: 0, v: m.victim }, { t: c.call - 0.4, v: m.offender })

  // --- The offender -------------------------------------------------------------------------
  const io = m.offender
  const manner = card ? pick(casting.deny) : pick([...casting.deny, 'sorry', 'sorry'] as (Gesture | 'sorry')[])
  const table = beside(between(-8, 8), 1.25)
  look(io, 0, m.victim)
  look(io, 0.9, 'ref')
  act(io, 0.95, manner === 'sorry' ? 'calm' : manner)
  if (manner === 'sorry') {
    // Holds up a hand, then goes to help him up himself.
    look(io, 1.6, m.victim)
    go(io, 1.3, spot.clone().add(new V(o.pos.z - spot.z, 0, spot.x - o.pos.x).normalize().multiplyScalar(0.8)), 1.7)
    act(io, scene.up - 0.75, 'help')
    parts[io].touch = m.victim
    act(io, scene.up + 1.1, 'clap')
  } else {
    go(io, c.call - between(0.1, 0.5), table, 1.55)
    act(io, c.call, '')
    act(io, c.call + between(0.45, 0.7), pick(casting.deny))
    look(io, c.call + 1, m.victim)
    look(io, c.call + 1.7, 'ref')
  }
  if (card === 'yellow') {
    act(io, c.reach + 0.1, 'plead')
    act(io, c.card + 0.25, pick(['head', 'innocent', 'no']))
    look(io, c.card - 0.1, 'card')
    // Accepts it, or turns his back on it.
    const accepts = random() > 0.45 * heat + 0.2
    act(io, c.lower - 0.2, accepts ? '' : 'wave')
    act(io, c.leave + 0.5, accepts ? 'sleeve' : 'hips')
    look(io, c.lower, accepts ? 'ground' : 'crowd')
    look(io, c.leave + 0.9, 'spot')
    go(io, c.lower + 0.2, beside(accepts ? 60 : -70, 5.5), 1.25)
  } else if (serious) {
    if (card === 'second') {
      look(io, c.card - 0.1, 'card')
      act(io, c.card + 0.3, 'innocent')
    }
    act(io, c.red - 0.6, 'plead')
    look(io, c.red - 0.2, 'card')
    act(io, c.red + 0.2, 'head')
    act(io, c.red + 1.6, pick(['innocent', 'kneel', 'no']))
    act(io, c.leave - 0.5, 'head')
    look(io, c.redLower - 0.4, 'crowd')
    look(io, c.leave - 0.4, 'ref')
    look(io, c.leave + 0.5, 'ground')
    // The long walk to the gateway.
    go(io, c.leave, new V(52.5, 0, -33.5), 1.35)
    act(io, c.leave + 1.7, '')
    act(io, c.leave + 2.9, pick(['sleeve', 'no', 'wipe']))
  }

  // --- The fouled man, and whoever helps him ---------------------------------------------------
  const iv = m.victim
  act(iv, 1.6, 'leg')
  if (scene.up < 3) parts[iv].acts.length = 0
  look(iv, 0, 'ground')
  if (card) look(iv, Math.min(c.card, c.red) - 0.3, 'card')
  look(iv, scene.up + 0.4, card ? 'ref' : io)
  act(iv, scene.up - 0.1, 'helped')
  act(iv, scene.up + 1, '')
  act(iv, scene.up + 1.4, scene.miracle ? 'clap' : pick(['hurt', 'socks', 'hurt']))
  look(iv, scene.up + 2, 'spot')

  const order = (team: number, to: V) => players
    .filter((p) => p.team === team && p.role && !p.sentOff && p !== o && p !== v)
    .sort((a, b) => gap(a.pos, to) - gap(b.pos, to))
  const taken = new Set<number>([io, iv])
  const friends = order(v.team, spot)
  const rivals = order(o.team, desk)
  const near = (list: Body[], within: number) => {
    const p = list.find((q) => !taken.has(q.i) && gap(q.pos, spot) < within)
    if (p) taken.add(p.i)
    return p
  }
  const cut = card ? foulShotStart(card, 1, version) : 99
  const reach = (p: Body, to: V, start: number, pace: number) => {
    const there = start + gap(p.pos, to) / pace
    const { near } = parts[p.i]
    return near ? Math.min(there, Math.max(cut, start) + near / pace) : there
  }

  const helper = manner === 'sorry' ? undefined : near(friends, 26)
  if (manner === 'sorry') parts[iv].touch = io
  if (helper) {
    parts[iv].touch = helper.i
    const side = helper.pos.clone().sub(spot).setY(0)
    if (side.dot(away) > 0) side.addScaledVector(away, -1.3 * side.dot(away))
    if (side.lengthSq() < 0.01) side.set(-away.z, 0, away.x)
    const place = spot.clone().add(side.normalize().multiplyScalar(0.95))
    const start = between(0.35, 0.7)
    go(helper.i, start, place, 3.1)
    look(helper.i, 0, iv)
    const there = reach(helper, place, start, 3.1)
    if (there < scene.up - 1.3) {
      act(helper.i, there, card ? 'crouch' : 'knees')
      if (serious) act(helper.i, there + 1.6, 'beckon')
      if (card) act(helper.i, scene.up - 2.2 > there + 2.4 ? there + 2.4 : there + 1.4, 'crouch')
    }
    look(helper.i, scene.up - 2.6, 'ref')
    look(helper.i, scene.up - 1.5, iv)
    act(helper.i, scene.up - 0.85, 'help')
    parts[helper.i].touch = iv
    act(helper.i, scene.up + 1, 'pat')
    act(helper.i, scene.up + 2.3, 'clap')
    // Finish the shoulder pat looking at the injured player. Only turn
    // away for the official when there is time for the next exchange.
    if (c.end > scene.up + 2.95) look(helper.i, scene.up + 2.4, 'ref')
  }

  // --- The delegation round the referee --------------------------------------------------------
  const want = card ? (heat > 0.45 ? 3 : 2) : heat > 0.4 ? 1 : random() < 0.6 ? 1 : 0
  const seats = [62, -66, 104, -112]
  const plead: Body[] = []
  const upset = serious ? casting.shocked.filter((g) => g !== 'head') : casting.shocked
  const deal = Math.floor(random() * upset.length)
  for (let k = 0; k < want; k++) {
    const p = near(rivals, card ? 48 : 16)
    if (!p) break
    plead.push(p)
    if (card) parts[p.i].near = 5.5 + 1.5 * k
    const angle = seats[k] + between(-9, 9)
    const place = beside(angle, between(1.55, 1.85))
    const start = 0.45 + 0.5 * k + between(0, 0.4)
    const pace = between(2.7, 3.3) + 0.5 * heat
    go(p.i, start, place, pace)
    look(p.i, 0, iv)
    look(p.i, start + 0.1, 'ref')
    const there = reach(p, place, start, pace)
    // The first shout comes on the way, the rest once he is there. Some are started and dropped.
    act(p.i, Math.max(start + 0.4, there - 1.1), pick(['innocent', 'wave', 'plead']))
    let t = there + between(0, 0.3)
    const until = Math.min(c.leave, c.card, c.red) - 0.2
    let last: Gesture = ''
    while (t < until - 0.4) {
      let next = pick(casting.plead)
      if (next === last) next = pick(casting.plead)
      act(p.i, t, next)
      last = next
      t += between(1.1, 2.1)
      if (random() < 0.45) {
        act(p.i, t, '')
        t += between(0.3, 0.7)
      }
      if (random() < 0.5) {
        look(p.i, t, pick<Look>([io, iv, 'spot']))
        look(p.i, t + between(0.5, 0.9), 'ref')
      }
    }
    // He steps back; they follow.
    if (card) go(p.i, step + between(0.35, 0.7), beside(angle, between(1.5, 1.75), back), 1.3)
    if (card) {
      const shown = Math.min(c.card, c.red)
      look(p.i, shown - between(0, 0.2), 'card')
      act(p.i, shown + between(0.2, 0.6), upset[(deal + k) % upset.length])
      act(p.i, shown + between(1.7, 2.2), pick(['no', 'protest', 'plead', '']))
      if (serious) act(p.i, c.red + between(1.4, 2.2), pick(['protest', 'plead', 'innocent']))
      go(p.i, c.leave - between(0.2, 0.9), beside(angle * 0.75, between(5, 7)), 1.2)
      act(p.i, c.leave + between(0, 0.5), pick(['', 'hips', 'wave']))
      look(p.i, c.leave + between(0.2, 0.8), serious ? io : 'spot')
    } else {
      go(p.i, c.leave - 0.3, beside(angle, 4.5), 1.4)
      act(p.i, c.leave - 0.2, pick(['', 'hips', 'no']))
      look(p.i, c.leave + 0.3, 'spot')
    }
  }
  // One of them has had enough of it and takes the loudest away.
  const puller = card && plead.length > 1 ? near(rivals, 48) : undefined
  if (puller) {
    const loud = plead[0]
    parts[puller.i].near = 9
    const start = c.reach - 1.4
    const angle = seats[0]
    const place = beside(angle + 24, 2.35, back)
    go(puller.i, start, place, 2.6)
    look(puller.i, 0, 'ref')
    look(puller.i, start, loud.i)
    act(puller.i, start + 1.2, 'pat')
    parts[puller.i].touch = loud.i
    const off = Math.min(c.card, c.red) + 1.7
    act(puller.i, off - 0.6, 'pull')
    look(loud.i, off - 0.1, puller.i)
    act(loud.i, off - 0.05, 'wave')
    const out = beside(angle + 6, 6.2), next = beside(angle + 14, 6.6)
    go(loud.i, off + 0.35, out, 1.25)
    go(puller.i, off + 0.1, next, 1.25)
    look(loud.i, off + 1, 'ref')
    act(loud.i, off + 0.9, 'no')
    act(puller.i, off + 2.4, 'hips')
    look(puller.i, off + 2.2, 'spot')
    // Whatever he had planned to do later no longer happens.
    for (const list of [parts[loud.i].acts, parts[loud.i].marks, parts[loud.i].looks] as { t: number }[][]) list.sort((a, b) => a.t - b.t)
    parts[loud.i].acts = parts[loud.i].acts.filter((a) => a.t < off || a.t > off + 2.6 || a.v === 'wave' || a.v === 'no')
    parts[loud.i].marks = parts[loud.i].marks.filter((a) => a.t <= off + 0.36)
  }

  // --- The fouled side want something done about it ---------------------------------------------
  const angry = card ? (heat > 0.5 ? 2 : 1) : heat > 0.3 ? 1 : 0
  const claims: Body[] = []
  for (let k = 0; k < angry; k++) {
    const p = near(friends, card ? 48 : 18)
    if (!p) break
    claims.push(p)
    if (card) parts[p.i].near = 6.5 + 1.5 * k
    const place = beside((k ? -1 : 1) * between(142, 160), between(1.9, 2.3), card ? back : desk)
    const start = 0.6 + 0.7 * k + between(0, 0.4)
    go(p.i, start, place, between(2.6, 3.2))
    look(p.i, 0, iv)
    look(p.i, start, 'ref')
    const there = reach(p, place, start, 2.9)
    act(p.i, Math.max(start + 0.5, there - 0.8), pick(casting.demand))
    act(p.i, there + between(1, 1.5), '')
    if (card) {
      act(p.i, there + between(1.9, 2.4), 'demand')
      look(p.i, there + 1.2, iv)
      look(p.i, there + 2, 'ref')
      const shown = Math.min(c.card, c.red)
      if (there + 2.4 < shown) act(p.i, shown + between(0.3, 0.6), pick(casting.pleased))
      look(p.i, shown, 'card')
      act(p.i, shown + between(1.8, 2.3), '')
      go(p.i, c.leave - 0.5, spot.clone().add(new V(between(-2, 2), 0, between(-2, 2))), 1.35)
      look(p.i, c.leave, iv)
      act(p.i, c.leave + 0.9, pick(['pat', 'clap', 'hips']))
      parts[p.i].touch = iv
    } else act(p.i, c.leave - 0.3, 'spot')
  }
  // Now and then two of them square up, and a third gets between them.
  if (card && heat > 0.55 && claims.length > 1 && plead.length > 2 && version % 2) {
    const a = claims[1], b = plead[2]
    const middle = beside(-128, 3.6, back)
    const t = Math.min(c.card, c.red) + 1.1
    const across = new V(-away.z, 0, away.x)
    go(a.i, t, middle.clone().addScaledVector(across, 0.42), 1.8)
    go(b.i, t + 0.1, middle.clone().addScaledVector(across, -0.42), 1.8)
    for (const [p, q] of [[a, b], [b, a]] as const) {
      parts[p.i].looks = parts[p.i].looks.filter((l) => l.t < t)
      parts[p.i].acts = parts[p.i].acts.filter((l) => l.t < t)
      parts[p.i].marks = parts[p.i].marks.filter((l) => l.t <= t + 0.11)
      look(p.i, t, q.i)
      act(p.i, t + between(0.6, 0.9), pick(['innocent', 'point', 'protest']))
      act(p.i, t + between(2, 2.5), pick(['wave', 'no', 'innocent']))
      look(p.i, c.leave + 0.4, 'ref')
    }
  }

  // --- The referee deals with all of it ---------------------------------------------------------
  if (card) {
    const loud = plead[0]
    if (loud) ref.looks.push({ t: c.call + 0.75, v: loud.i })
    ref.acts.push({ t: c.call + 0.7, v: 'no' }, { t: step - 0.15, v: 'waveback' })
    ref.marks.push({ t: step, x: back.x, z: back.z, pace: 1.15 })
    if (plead[1]) ref.looks.push({ t: step + 0.35, v: plead[1].i })
    ref.looks.push({ t: c.reach - 0.55, v: io })
    ref.acts.push({ t: c.reach - 0.05, v: 'reach' })
    if (card === 'second') ref.acts.push({ t: c.lower + 0.05, v: 'reach' })
    if (card === 'yellow') {
      ref.acts.push({ t: c.lower, v: '' }, { t: c.write, v: 'write' })
      ref.looks.push({ t: c.write + 0.1, v: 'ground' }, { t: c.write + 1.1, v: io }, { t: c.write + 1.6, v: 'ground' })
    } else {
      ref.acts.push({ t: c.redLower + 0.1, v: 'dismiss' }, { t: c.leave + 1.4, v: 'waveback' }, { t: c.leave + 2.8, v: 'write' })
      ref.looks.push({ t: c.leave + 1.3, v: loud?.i ?? 'spot' }, { t: c.leave + 2.9, v: 'ground' })
    }
  } else {
    ref.acts.push({ t: c.call + 0.9, v: 'no' }, { t: c.call + 1.7, v: pick(['calm', 'spot', 'warn']) }, { t: c.leave + 0.2, v: 'spot' })
    ref.looks.push({ t: c.call + 1.8, v: io }, { t: c.leave + 0.1, v: 'spot' })
  }

  // --- Everybody else has a life too ------------------------------------------------------------
  const rest = players.filter((p) => !p.sentOff && !taken.has(p.i))
  const paired = new Set<number>()
  for (const p of rest) {
    const i = p.i
    const far = gap(p.pos, spot)
    const start = between(0.4, 1.8)
    look(i, 0, 'spot')
    if (!p.role) {
      // Keepers come to the edge of their area to look, shout and drink.
      const out = p.pos.clone().lerp(spot, Math.min(0.12, 4 / Math.max(1, far)))
      go(i, start, out, 1.2)
      act(i, start + between(0.5, 1.5), pick(['hips', 'wipe', 'beckon', 'arms']))
      if (card) act(i, Math.min(c.card, c.red) + between(0.4, 0.8), p.team === o.team ? pick(['innocent', 'head']) : pick(['clap', 'hips', 'pump']))
      if (card) act(i, c.leave - between(0, 1), pick(['hips', 'wipe', 'sleeve']))
      continue
    }
    const mate = rest.find((q) => q !== p && q.role && !paired.has(q.i) && !paired.has(i) && q.team === p.team && gap(q.pos, p.pos) < 15 && random() < 0.7)
    const closer = cap(far * 0.62, 7.5, 24)
    const ring = p.pos.clone().sub(spot).setY(0)
    if (ring.lengthSq() < 0.1) ring.set(1, 0, 0)
    ring.normalize()
    if (mate && far > 8) {
      // Two of them stroll over together, talking behind their hands.
      paired.add(i).add(mate.i)
      const meet = p.pos.clone().add(mate.pos).multiplyScalar(0.5).sub(spot).setY(0).normalize().multiplyScalar(closer).add(spot)
      const side = new V(-ring.z, 0, ring.x).multiplyScalar(0.55)
      for (const [q, s, r] of [[p, 1, mate], [mate, -1, p]] as const) {
        go(q.i, start + 0.2 * s, meet.clone().addScaledVector(side, s), between(1.35, 1.7))
        // They have started talking before they get there.
        const there = Math.min(card ? 3.6 : 2, start + gap(q.pos, meet) / 1.5)
        act(q.i, there + (s > 0 ? 0 : between(0.7, 1.4)), 'talk')
        act(q.i, there + between(2.4, 3.2), s > 0 ? pick(['hips', 'arms', '']) : pick(['wipe', 'talk']))
        for (let t = there; t < c.end; t += between(1.6, 2.8)) {
          // Do not cue another half-turn just as the director cuts away.
          // Keep drawing the seeded timings so the rest of the cast stays in sync.
          const back = t + between(0.7, 1.2), subject = pick<Look>(['ref', 'spot', io])
          if (t < c.end - 0.47) look(q.i, t, r.i)
          if (back < c.end - 0.47) look(q.i, back, subject)
        }
        if (card) look(q.i, Math.min(c.card, c.red) - 0.1, 'card')
      }
      continue
    }
    if (paired.has(i)) continue
    go(i, start, ring.clone().multiplyScalar(closer).add(spot), between(1.2, 1.65))
    let t = start + between(0.3, 1.6)
    let first = true
    while (t < c.end) {
      act(i, t, pick(casting.wait) || (first ? 'hips' : ''))
      first = false
      look(i, t + between(0, 0.6), pick<Look>(['ref', 'spot', io, iv]))
      t += between(1.9, 3.4)
      if (random() < 0.4) act(i, t - between(0.3, 0.8), '')
    }
    if (card) {
      const shown = Math.min(c.card, c.red)
      look(i, shown + between(-0.1, 0.35), 'card')
      if (random() < 0.5) act(i, shown + between(0.3, 0.9), p.team === o.team ? pick(['head', 'innocent', 'no']) : pick(['clap', 'arms', 'hips']))
    }
  }

  const sort = (p: Part) => {
    p.acts.sort((a, b) => a.t - b.t)
    p.looks.sort((a, b) => a.t - b.t)
    p.marks.sort((a, b) => a.t - b.t)
  }
  parts.forEach(sort)
  sort(ref)
  settle(scene)
  return scene
}

function latest<T>(list: Beat<T>[], age: number) {
  let n = -1
  while (n + 1 < list.length && list[n + 1].t <= age) n++
  return n
}
function settle(scene: FoulScene) {
  for (let i = -1; i < scene.parts.length; i++) {
    const p = i < 0 ? scene.official : scene.parts[i]
    const a = latest(p.acts, scene.age), l = latest(p.looks, scene.age)
    p.now.act = a < 0 ? '' : p.acts[a].v
    p.now.since = a < 0 ? scene.age : scene.age - p.acts[a].t
    p.now.look = l < 0 ? 'spot' : p.looks[l].v
  }
}

/** The head he is looking at, or the thing. */
export function gazeOf(scene: FoulScene, look: Look, players: { pos: V; fall: number }[] | { at: V; fall: number }[], referee: V, self: V, out: V) {
  if (typeof look === 'number') {
    const p = players[look] as { pos?: V; at?: V; fall: number }
    const low = look === scene.victim && scene.age < scene.up
    return out.copy(p.pos ?? p.at!).setY(low ? 0.55 : 1.66)
  }
  if (look === 'ref') return out.copy(referee).setY(1.68)
  if (look === 'card') return out.copy(referee).setY(2.2)
  if (look === 'crowd') return out.set(self.x + 14 * Math.sin(self.z * 1.7), 5, self.z + (self.z > 0 ? 24 : -24))
  if (look === 'ground') return out.copy(scene.at).sub(self).setY(0).clampLength(0, 1.3).add(self).setY(0.1)
  return out.copy(scene.at).setY(0.4)
}

/** How far down the fouled man is, on the match's own scale: flat at 0.42, up again at 1. */
export function fallOf(scene: FoulScene) {
  const { age, up } = scene
  const flat = Math.min(0.42, age / 2.25)
  if (up < 3) return age < up ? flat : Math.min(1, 0.42 + (age - up) * 0.42)
  // Rolls up on to his seat to hold the leg; from there the pose of it takes over.
  return age < 1.15 ? flat : age < 2.1 ? 0.42 + 0.2 * smooth((age - 1.15) / 0.75) : 0
}

const to = new V(), look = new V(), wish = new V()
const speedy = (v: V) => v.x * v.x + v.z * v.z > 1
/** Walk everyone to their places at a human pace and turn them to what they watch. */
export function stepFoul(scene: FoulScene, players: Body[], referee: Official, h: number) {
  scene.age += h
  settle(scene)
  const { age } = scene
  const cut = scene.card ? foulShotStart(scene.card, 1, scene.version) : 99
  const cutting = age >= cut && age - h < cut
  for (let i = -1; i < players.length; i++) {
    const q = i < 0 ? referee : players[i]
    const p = i < 0 ? scene.official : scene.parts[i]
    if (i >= 0) {
      const b = players[i]
      if (b.sentOff && i !== scene.offender) continue
      if (i === scene.victim && age < scene.up + 0.8) {
        // He does not lie still: he turns this way and that with the pain, less and less.
        if (age > 0.6 && age < scene.up) {
          const by = Math.cos(age * 2.1 + scene.version) * 0.42 * Math.exp(-age * 0.16) * h
          q.face.set(q.face.x * Math.cos(by) + q.face.z * Math.sin(by), 0, q.face.z * Math.cos(by) - q.face.x * Math.sin(by))
        }
        continue
      }
      if (i === scene.offender && (b.slide > 0 || age < 0.9)) continue
      if ((b.recovery ?? -1) >= 0 || Math.abs(b.dive ?? 0) > 0.05) continue
      // Someone else who is down has to get up first.
      if (i !== scene.victim && (b.slide > 0 || b.fall > 0)) {
        b.pos.addScaledVector(b.vel.multiplyScalar(Math.exp(-h * 5)), h)
        continue
      }
    }
    let n = -1
    while (n + 1 < p.marks.length && p.marks[n + 1].t <= age) n++
    wish.setScalar(0)
    let left = 0
    if (n >= 0) {
      const m = p.marks[n]
      to.set(m.x - q.pos.x, 0, m.z - q.pos.z)
      left = to.length()
      if (cutting && p.near && left > p.near) {
        // An editor's trick: the picture changes, and those who had a long way to come have come most of it.
        q.pos.addScaledVector(to, 1 - p.near / left)
        q.vel.copy(to).multiplyScalar(m.pace / left)
        q.face.copy(to).divideScalar(left)
        to.multiplyScalar(p.near / left)
        left = p.near
      }
      if (left > 0.12) wish.copy(to).multiplyScalar(Math.min(m.pace, 0.25 + left * 1.7) / left)
    }
    // Room for elbows, and nobody steps on the man on the ground.
    for (let j = -1; j < players.length; j++) {
      if (j === i) continue
      const other = j < 0 ? referee : players[j]
      if (j >= 0 && players[j].sentOff && j !== scene.offender) continue
      const wide = j === scene.victim && age < scene.up ? 0.85 : 0.8
      const dx = q.pos.x - other.pos.x, dz = q.pos.z - other.pos.z
      const d = Math.hypot(dx, dz)
      // Two men running at each other both keep to their right in good time.
      const closing = d > 1e-3 && d < 2.6 ? -((q.vel.x - other.vel.x) * dx + (q.vel.z - other.vel.z) * dz) / d : 0
      if (closing > 1.2 && speedy(q.vel) && left > 1) {
        const step = Math.min(1, (closing - 1.2) / 2) * (1 - d / 2.6) * 3.4
        wish.x -= (dz / d) * step
        wish.z += (dx / d) * step
      }
      if (d < wide && d > 1e-3) {
        // Round him on one side rather than straight back.
        const push = ((wide - d) / wide) * 2
        wish.x += ((dx - 0.6 * dz) / d) * push
        wish.z += ((dz + 0.6 * dx) / d) * push
        if (d < 0.56) {
          const shove = Math.min((d < 0.46 ? 3.4 : 1.4) * h, (0.56 - d) * 0.5)
          q.pos.x += (dx / d) * shove
          q.pos.z += (dz / d) * shove
        }
      }
    }
    wish.clampLength(0, n < 0 ? 4.3 : Math.max(4.3, p.marks[n].pace))
    q.vel.lerp(wish, 1 - Math.exp(-h * (left > 2 ? 3.2 : 5)))
    if (q.vel.lengthSq() < 0.0025) q.vel.setScalar(0)
    q.pos.addScaledVector(q.vel, h)
    const speed = q.vel.length()
    q.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(speed), speed * 0.6)
    // Eyes go first, the shoulders follow, and the feet only once it is worth it.
    gazeOf(scene, p.now.look, players, referee.pos, q.pos, look).sub(q.pos).setY(0)
    const walking = speed > 0.75 && left > 0.7
    if (walking) look.copy(q.vel)
    if (look.lengthSq() < 0.01) continue
    look.normalize()
    const off = Math.abs(Math.atan2(q.face.x * look.z - q.face.z * look.x, q.face.dot(look)))
    if (!walking && off < 0.55 && speed < 0.3) continue
    const now = Math.atan2(q.face.x, q.face.z)
    const by = Math.atan2(look.x, look.z) - now
    const turn = Math.atan2(Math.sin(by), Math.cos(by)) * (1 - Math.exp(-h * (walking ? 5 : 4.4)))
    const pivot = h * (walking ? 4.2 : 5.2)
    const yaw = now + cap(turn, -pivot, pivot)
    q.face.set(Math.sin(yaw), 0, Math.cos(yaw))
  }
}

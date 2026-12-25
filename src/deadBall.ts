import { MathUtils, Vector3 as V } from 'three'
import { smooth } from './play'
import type { FoulScene, Gesture, Look, Part } from './foulScene'

// The seconds after the ball goes dead. The match has already decided the restart; this casts the
// people around it: who holds his head, who claims it, who claps the pass that never came, and where
// everyone walks meanwhile. It is built like a foul scene, so stepFoul moves it and gazeOf reads it.

export type DeadCause = 'side' | 'line' | 'wide' | 'near' | 'post' | 'save' | 'block' | 'offside' | 'time'
export type DeadKind = 'Throw-in' | 'Corner' | 'Goal kick' | 'Offside'
export type DeadBall = FoulScene & {
  kind: DeadKind
  /** The side that restarts. */
  team: number
  x: number
  z: number
  reason: string
  taker: number
  cause: DeadCause
  /** The man it is about: he shot, strayed offside or touched it last. */
  by: number
  /** Who else matters: the keeper who saved it, the man it was meant for. -1 for nobody. */
  other: number
  /** Seconds until play is set up again. */
  length: number
  /** Match time at which the ball went dead. */
  from: number
}
/** What the camera should show, and since when. `man` is a player, or -1 for the ball or the flag. */
export type DeadShot = { kind: 'follow' | 'face' | 'keeper' | 'flag'; man: number; since: number; n: number }

type Body = { i: number; team: number; role: number; pos: V; sentOff: boolean; stun: number; dive: number; recovery: number }
export type DeadStart = {
  players: Body[]
  referee: { pos: V }
  kind: DeadKind
  team: number
  x: number
  z: number
  reason: string
  taker: number
  cause: DeadCause
  by: number
  other: number
  from: number
  /** Which way the restarting side plays, 1 or -1. */
  dir: number
  seed: number
  /** Late and level, people care more. 0 to 1. */
  heat: number
}

export const deadSeconds: Record<DeadCause, number> = { side: 1.5, line: 1.5, wide: 2.3, block: 2, near: 3, post: 3, save: 2.7, offside: 2.8, time: 2.2 }
const loud = new Set<DeadCause>(['wide', 'near', 'post', 'save', 'offside'])
const cap = MathUtils.clamp
const gap = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)

function dice(seed: number) {
  let a = Math.floor(Math.abs(Math.sin(seed * 78.233 + 1.71) * 43758.5453) * 65536) | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function castDead(m: DeadStart): DeadBall {
  const { players, cause, by, other, team } = m
  const random = dice(m.seed)
  const between = (a: number, b: number) => a + (b - a) * random()
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length) % list.length]
  const part = (home: V): Part => ({
    acts: [], looks: [{ t: 0, v: 'spot' }], marks: [], near: 0, touch: -1, zeal: between(0.75, 1.05) + 0.25 * m.heat,
    home: home.clone(), stun: 0, now: { act: '', since: 0, look: 'spot' },
  })
  const parts = players.map((p) => part(p.pos))
  const official = part(m.referee.pos)
  const act = (i: number, t: number, v: Gesture) => i >= 0 && parts[i].acts.push({ t, v })
  const look = (i: number, t: number, v: Look) => i >= 0 && parts[i].looks.push({ t, v })
  const spot = new V(m.x, 0, m.z)
  const go = (i: number, t: number, x: number, z: number, pace: number) =>
    parts[i].marks.push({ t, x: cap(x, 0.6, 104.4), z: cap(z, -33.4, 33.4), pace })
  const taker = players[m.taker]
  // Long enough for him to run to the ball, so that he is there when the next picture shows him.
  const lineZ = m.kind === 'Throw-in' ? Math.sign(m.z) * 34.02 : m.z
  const need = taker ? Math.hypot(taker.pos.x - m.x, taker.pos.z - lineZ) : 0
  const length = m.kind === 'Throw-in' || m.kind === 'Corner'
    ? Math.max(deadSeconds[cause], cap(0.35 + need / 5.2 + 0.5, 1.5, 3.2)) : deadSeconds[cause]
  const scene: DeadBall = {
    offender: -1, victim: -1, card: null, at: spot.clone(), age: 0, version: Math.floor(random() * 6), heat: m.heat, parts, official, up: 0, miracle: false,
    kind: m.kind, team, x: m.x, z: m.z, reason: m.reason, taker: m.taker, cause, by, other, length, from: m.from,
  }
  const man = by >= 0 ? players[by] : undefined
  const near = (side: number, to: V, within: number, skip: number[]) => players
    .filter((p) => p.team === side && p.role && !p.sentOff && !skip.includes(p.i) && gap(p.pos, to) < within)
    .sort((a, b) => gap(a.pos, to) - gap(b.pos, to))
  const busy = [by, other, m.taker]

  // --- The man it is about, and those who saw it ------------------------------------------------
  if (man && loud.has(cause) && cause !== 'offside') {
    const wait = between(0.12, 0.3)
    const grief: Gesture[] = cause === 'post' ? ['doubled', 'headsave', 'head'] : cause === 'save' ? ['headsave', 'clap', 'head', 'turnaway']
      : cause === 'near' ? ['headsave', 'head', 'turnaway', 'doubled'] : ['turnaway', 'no', 'innocent', 'rage', 'head']
    act(by, wait, pick(grief))
    // He keeps his face to where it went, which is also where the lens is.
    look(by, 0.9, pick<Look>(['ground', 'spot']))
    if (length > 2.6) act(by, wait + between(1.7, 2.1), pick(['hips', '', 'wipe', 'clap']))
    // His friends: one feels it with him, one wanted the pass, one says never mind.
    const friends = near(man.team, man.pos, 26, busy)
    if (friends[0]) {
      act(friends[0].i, between(0.35, 0.8), pick(cause === 'wide' ? ['innocent', 'clap', 'hips'] : ['head', 'clap', 'headsave']))
      look(friends[0].i, 0.8, by)
    }
    if (friends[1] && random() < 0.7) act(friends[1].i, between(0.4, 1), pick(['clap', 'hips', 'knees', 'innocent']))
    const rivals = near(1 - man.team, man.pos, 24, busy)
    if (cause === 'save' && other >= 0) {
      act(other, between(1.1, 1.5), pick(['pump', 'beckon', 'clap']))
      if (rivals[0]) {
        look(rivals[0].i, 0.3, other)
        act(rivals[0].i, between(0.5, 0.8), pick(['clap', 'pump']))
      }
    } else {
      if (other >= 0) act(other, between(0.7, 1.2), pick(['beckon', 'clap', 'wipe', 'hips']))
      if (rivals[0] && random() < 0.6) act(rivals[0].i, between(0.5, 1.1), pick(['clap', 'point', 'wipe']))
    }
  } else if (cause === 'offside' && man) {
    act(by, between(0.4, 0.6), pick(['innocent', 'innocent', 'no', 'head', 'turnaway']))
    look(by, 0.3, 'ref')
    act(by, between(1.9, 2.2), pick(['hips', '', 'wave']))
    if (other >= 0) {
      look(other, 0.5, by)
      act(other, between(0.7, 1), pick(['hips', 'clapfor', 'innocent']))
    }
    // The back line had their arms up before the flag was.
    near(1 - man.team, man.pos, 22, busy).slice(0, 3).forEach((p, k) => {
      if (k < 2 || random() < 0.4) act(p.i, 0.04 + 0.13 * k + between(0, 0.1), 'armup')
      act(p.i, between(1.2, 1.6), pick(['clap', '', 'point']))
      look(p.i, 0.1, 'ref')
    })
    official.acts.push({ t: 0.42, v: 'armup' })
    official.looks.push({ t: 0, v: by })
  } else {
    if (man) {
      if (cause === 'side' && other >= 0 && random() < 0.75) {
        // A pass that ran away from the man it was meant for.
        look(by, 0.2, other)
        look(other, 0.3, by)
        act(other, between(0.35, 0.6), pick(['clapfor', 'clap', 'innocent']))
        act(by, between(0.5, 0.8), pick(['wave', 'innocent', 'no']))
      } else if (random() < 0.4) act(by, between(0.2, 0.5), pick(['innocent', 'no', 'hips']))
      const claimant = near(1 - man.team, man.pos, 12, busy)[0]
      if (claimant && random() < 0.5) {
        act(claimant.i, between(0.1, 0.3), 'appeal')
        look(claimant.i, 0.2, 'ref')
      }
    }
  }
  if (cause !== 'offside') {
    const way = m.kind === 'Goal kick' || m.kind === 'Corner' ? 'point' : 'armout'
    official.acts.push({ t: between(0.35, 0.6), v: way }, { t: between(1.3, 1.6), v: '' })
  }

  // --- Where people walk meanwhile --------------------------------------------------------------
  const d = m.dir
  official.marks.push({ t: 0.5, x: cap(m.x - d * 9, 5, 100), z: m.z > 0 ? m.z - 8 : m.z + 8, pace: 2.6 })
  for (const p of players) {
    if (p.sentOff) continue
    const i = p.i
    parts[i].stun = p.stun
    if (i === m.taker) {
      const pace = cap(need / Math.max(0.6, length - (i === by ? 1.45 : 1)), 1.5, 5.6)
      if (m.kind === 'Throw-in') parts[i].marks.push({ t: i === by ? 0.8 : 0.35, x: cap(m.x, 0.6, 104.4), z: lineZ, pace })
      else go(i, i === by ? 0.9 : 0.35, m.x - d * (m.kind === 'Goal kick' ? 1.9 : 0.5), m.z, pace)
      continue
    }
    // The man it is about has nowhere to be until everyone has seen him.
    const start = i === by && loud.has(cause) ? length - 0.25 : i === by ? between(1, 1.4) : between(0.45, 1.2)
    if (!p.role) {
      if (p.recovery < 0 && Math.abs(p.dive) < 0.05) go(i, start, p.pos.x + (p.pos.x < 52.5 ? 0.8 : -0.8), p.pos.z * 0.6, 1.2)
      continue
    }
    const mine = p.team === team
    let x = p.pos.x, z = p.pos.z
    if (m.kind === 'Goal kick') x += d * (mine ? between(2, 5) : between(3, 7))
    else if (m.kind === 'Corner') {
      // Only those with business in the box go there.
      const wants = (mine ? p.role > 5 : p.role < 9) && Math.abs(m.x - x) < 45
      if (wants) {
        x += (m.x - d * between(7, 13) - x) * 0.6
        z += (Math.sign(m.z) * between(-6, 6) - z) * 0.45
      }
    } else if (m.kind === 'Offside') x += (mine ? 1 : 1) * d * between(1, 5)
    else {
      const reach = gap(p.pos, spot)
      if (reach < 24) {
        x += (m.x - x) * 0.22
        z += (m.z * 0.62 - z) * 0.22
      }
    }
    go(i, start, x, z, between(1.3, 1.9) + (gap(p.pos, new V(x, 0, z)) > 8 ? 1.2 : 0))
    // The rest catch their breath in their own way.
    if (!parts[i].acts.length && random() < 0.24) act(i, between(0.5, 1.4), pick(['wipe', 'hips', 'sleeve', 'talk', 'onehip', 'beckon', 'point']))
  }
  for (const p of [official, ...parts]) {
    p.acts.sort((a, b) => a.t - b.t)
    p.looks.sort((a, b) => a.t - b.t)
  }
  return scene
}

/** The cut on screen now. Throw-ins and loose balls are never cut away from. */
export function deadShot(scene: DeadBall): DeadShot {
  const { cause, by, other, age, version } = scene
  const reel: [number, DeadShot['kind'], number][] = [[0, 'follow', -1]]
  if (by >= 0) {
    if (cause === 'offside') reel.push([0.55, 'flag', -1], [1.55, 'face', by])
    else if (cause === 'save' && other >= 0) reel.push(...(version % 2 ? [[0.75, 'keeper', other]] : [[0.75, 'keeper', other], [1.75, 'face', by]]) as typeof reel)
    else if (cause === 'near' || cause === 'post') reel.push([0.8, 'face', by])
    else if (cause === 'wide' && version % 3 === 0) reel.push([1, 'face', by])
  }
  let n = 0
  while (n + 1 < reel.length && age >= reel[n + 1][0]) n++
  return { kind: reel[n][1], man: reel[n][2], since: age - reel[n][0], n }
}
/** The referee's arm for an indirect kick, 0 to 1. */
export const deadArm = (scene: DeadBall) => (scene.cause === 'offside' ? smooth((scene.age - 0.42) / 0.3) : 0)

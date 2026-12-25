// The real match with the real body on it: at the step in which the match plays the ball, the boot, the
// thigh or the forehead that is drawn has to be on it. The rules and the picture are each tested elsewhere.
// This is about the two of them together.
import fs from 'node:fs'
import * as T from 'three'
import { Quaternion as Q, Vector3 as V } from 'three'
import { decodeMotion } from './src/motionLibrary'
import { animateLive, createLiveState, type LivePose, type LiveRig } from './src/liveMotion'
import { Match, neutral, type Footballer } from './src/match'
import { playerHeight, players, smooth } from './src/play'

const packed = fs.readFileSync('public/players/motion.bin')
const motion = decodeMotion(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) as ArrayBuffer)
const h = 1 / 60

/** A man's bones without his skin. */
function build(number: number) {
  const player = players.find((p) => p.id === number) ?? { id: number, height: playerHeight(number), path: [] }
  const root = new T.Group()
  const bones = motion.rig.map(([name, , x, y, z, ...q]) => {
    const b = new T.Bone()
    b.name = name
    b.position.set(x, y, z)
    b.quaternion.fromArray(q).normalize()
    return b
  })
  motion.rig.forEach(([, parent], i) => parent >= 0 && bones[parent].add(bones[i]))
  root.add(bones[0])
  root.updateMatrixWorld(true)
  const lookup: Record<string, T.Bone> = Object.fromEntries(bones.map((b) => [b.name, b]))
  const flat = () => new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
  const feet = ['_L_', '_R_'].map((s) => {
    const foot = lookup[s + 'Foot']
    const q = foot.getWorldQuaternion(new Q())
    const y = -foot.getWorldPosition(new V()).y
    const support = [[0.04, -0.06], [-0.04, -0.06], [0.05, 0.12], [-0.05, 0.12], [0, 0.19]]
      .map(([x, z]) => new V(x, y, z).applyQuaternion(q.clone().invert()))
    return { s, foot, q, level: y, support, occlusion: flat(), thigh: lookup[s + 'Thigh'], calf: lookup[s + 'Calf'], toe: lookup[s + 'Toe0'] }
  })
  const scale = player.height / 1.821
  root.scale.setScalar(scale)
  const headRestQ = lookup._Head.getWorldQuaternion(new Q())
  const rig: LiveRig = {
    player, root, bones, lookup, rest: bones.map((b) => b.quaternion.clone()), feet, headRestQ,
    shade: flat(), scale, impactX: -0.264, clip: () => {}, phaseAt: () => 0,
  }
  const state = createLiveState()
  const at = (name: string) => lookup['_' + name].getWorldPosition(new V())
  /** From the ball to the skin round a line between two joints. Below zero they touch. */
  const line = (ball: V, a: V, b: V, thick: number) => {
    const along = b.clone().sub(a)
    const u = T.MathUtils.clamp(ball.clone().sub(a).dot(along) / along.lengthSq(), 0, 1)
    return ball.distanceTo(a.clone().addScaledVector(along, u)) - 0.11 - thick
  }
  return {
    at,
    step(live: LivePose) {
      animateLive(rig, state, -1.3, live)
      root.updateMatrixWorld(true)
    },
    boot: (ball: V) => Math.min(...['L_', 'R_'].map((s) => {
      const ankle = at(s + 'Foot'), toe = at(s + 'Toe0')
      return line(ball, ankle.clone().setY(ankle.y - 0.035), toe.addScaledVector(toe.clone().sub(ankle).normalize(), 0.075), 0.045)
    })),
    leg: (ball: V) => Math.min(...['L_', 'R_'].map((s) => Math.min(line(ball, at(s + 'Thigh'), at(s + 'Calf'), 0.075), line(ball, at(s + 'Calf'), at(s + 'Foot'), 0.055)))),
    /** How far open a joint is, in degrees: 180 for a straight arm. */
    open(a: string, b: string, c: string) {
      const mid = at(b)
      return T.MathUtils.radToDeg(at(a).sub(mid).angleTo(at(c).sub(mid)))
    },
    /** The ball as his own face sees it, from the joint at the top of his neck. */
    seen: (ball: V) => ball.clone().sub(at('Head'))
      .applyQuaternion(lookup._Head.getWorldQuaternion(new Q()).multiply(headRestQ.clone().invert()).invert()).divideScalar(scale),
  }
}
/** What matchView.ts makes of a man, as far as it matters to somebody near the ball. */
function pose(m: Match, p: Footballer): LivePose {
  const claiming = m.time - p.claimAt, blocking = m.time - p.blockAt, pace = p.vel.length()
  return {
    at: p.pos, heading: Math.atan2(p.face.x, p.face.z), pace, idle: 1 - smooth(pace / 2.9), cycle: p.cycle, bank: p.bank, clock: m.time, seed: 3.3,
    kicking: m.time - p.kick, kickStyle: p.kickStyle, kickFoot: p.kickFoot as 0 | 1, strikeHeight: p.strikeHeight, holding: p.holding,
    slide: p.slide, slideAside: p.slideAside, load: p.tackle * 0.7, stagger: p.stun, header: p.header, headLost: p.headLost,
    trap: p.trap, trapHeight: p.trapHeight, claim: p.claim, claiming: p.claim && Math.abs(claiming) < 0.6 ? claiming : -9,
    distribute: m.time - p.distribute, windup: p.windup,
    blocking: blocking > -0.4 && blocking < 0.6 ? blocking : -9, blockSide: p.blockSide,
    watch: m.ball.p, ballTarget: p.holding ? m.ball.p : undefined, lead: p.i === m.owner,
    approach: m.owner < 0 && p.i === m.target ? 1 : 0,
    goalkeeping: !p.role && (p.i !== m.owner || p.holding) ? { dive: p.dive, height: p.height, recovery: p.recovery, due: p.diveDue, full: p.diveFull } : undefined,
  }
}
function setup() {
  const m = new Match(4, 1, '4-3-3', false, false, 1)
  m.phase = 'play'
  m.players.forEach((p, i) => {
    p.pos.set(30 + (i % 11) * 3, 0, p.team ? -26 : 26)
    p.stun = p.team ? 9 : 0
  })
  return m
}
const place = (p: Footballer, x: number, z: number, faceX: number, faceZ: number) => {
  p.pos.set(x, 0, z)
  p.vel.set(0, 0, 0)
  p.face.set(faceX, 0, faceZ).normalize()
  p.stun = 0
  return p
}
/** A ball in the air that comes down to `high` where `x` is, for him to play. */
const lob = (m: Match, x: number, z: number, far: number, high: number, seconds: number, i: number) => {
  m.owner = -1
  m.lastTouch = 5
  m['flight'] = 0.4
  m['intendedPass'] = true
  m.possession = m['kickerTeam'] = 0
  m.control = m.target = i
  m.ball.p.set(x + m.dir(0) * 0.3, 0.6, z - far)
  m.ball.v.set(0, (high - 0.6) / seconds + 4.905 * seconds, (far - 0.3) / seconds)
}
const seen: string[] = []
const cm = (v: number) => (v * 100).toFixed(0)
/** Plays on until it happens, draws these men at every step, and looks at them in that very step. */
function until(m: Match, men: Footballer[], act: (k: number) => void, done: () => boolean, what: string, input = neutral) {
  const bodies = men.map((p) => build(p.number))
  for (let k = 0; k < 160; k++) {
    act(k)
    m.tickSounds.length = 0
    m.tick(h, input)
    men.forEach((p, i) => bodies[i].step(pose(m, p)))
    if (done()) return bodies
  }
  throw Error(`${what}: it never happened`)
}


const f2 = (v: number) => (v < 0 ? '' : ' ') + v.toFixed(2)
type B = ReturnType<typeof build>
function rows(body: B, p: Footballer, m: Match, k: number) {
  const fx = p.face.x, fz = p.face.z
  const rel = (n: string) => { const v = body.at(n).sub(p.pos); return `${f2(v.x * fx + v.z * fz)}${f2(v.x * fz - v.z * fx)}${f2(v.y)}` }
  const legs = ['L_', 'R_'].map((s) => `${s} k${rel(s + 'Calf')} a${rel(s + 'Foot')} t${f2(body.at(s + 'Toe0').y)} o${body.open(s + 'Thigh', s + 'Calf', s + 'Foot').toFixed(0)}`)
  const arms = ['L_', 'R_'].map((s) => `h${rel(s + 'Hand')} o${body.open(s + 'UpperArm', s + 'Forearm', s + 'Hand').toFixed(0)}`)
  const b = m.ball.p.clone().sub(p.pos)
  console.log(`${String(k).padStart(3)} hips${rel('Pelvis')} | ${legs.join(' | ')} | ${arms.join(' | ')} | hd${rel('Head')} | sh${rel('L_UpperArm')} sh${rel('R_UpperArm')} v${p.vel.length().toFixed(1)} | ball${f2(b.x * fx + b.z * fz)}${f2(b.x * fz - b.z * fx)}${f2(b.y)}`)
}
/** Plays it twice: once to learn when the contact is, then again with the numbers of these frames. */
function show(name: string, make: () => { m: Match; p: Footballer; act: (k: number) => void; done: (k: number) => boolean; input?: (k: number) => any }, from: number, to: number, every = 1) {
  let hit = -1
  for (const pass of [0, 1]) {
    const { m, p, act, done, input } = make()
    const body = build(p.number)
    if (pass) console.log(`== ${name} #${p.number} height ${playerHeight(p.number)} contact ${hit}`)
    for (let k = 0; k < 220; k++) {
      act(k)
      m.tickSounds.length = 0
      m.tick(h, input?.(k) ?? neutral)
      body.step(pose(m, p))
      if (!pass && done(k)) { hit = k; break }
      if (pass && k - hit >= from && k - hit <= to && (k - hit - from) % every === 0) rows(body, p, m, k - hit)
      if (pass && k - hit > to) break
    }
    if (hit < 0) { console.log(name + ' never happened'); return }
  }
}
for (const away of [3.2, 3.6, 3.9, 4.1, 4.3, 4.5]) for (const roll of [0, 1.5]) {
  const m = setup(), d = m.dir(0)
  const p = place(m.players[6], 60 - d * away, 0.15, d, 0)
  p.vel.set(d * 6, 0, 0)
  m.owner = -1
  m.lastTouch = 20
  m.possession = m['kickerTeam'] = 1
  m['flight'] = 1
  m.ball.p.set(60 - d * 0.6, 0.11, 0)
  m.ball.v.set(d * roll, 0, 0)
  const body = build(p.number)
  let was = m.ball.v.clone()
  for (let k = 0; k < 60; k++) {
    m.control = p.i
    if (k === 2) m['challenge'](p, true, p.face)
    m.ball.p.y = 0.11
    was.copy(m.ball.v)
    m.tick(h, { ...neutral, x: d, sprint: true })
    body.step(pose(m, p))
    if (m.lastTouch === p.i) { console.log('late', away, roll, 'age', (0.58 - p.slide).toFixed(3), 'gap', body.boot(m.ball.p).toFixed(3)); rows(body, p, m, k); break }
  }
}

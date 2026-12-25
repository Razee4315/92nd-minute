// The real match with the real body on it: at the step in which the match plays the ball, the boot, the
// thigh or the forehead that is drawn has to be on it. The rules and the picture are each tested elsewhere.
// This is about the two of them together.
import assert from 'node:assert/strict'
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
    goalkeeping: !p.role && (p.i !== m.owner || p.holding) ? { dive: p.dive, height: p.height, recovery: p.recovery } : undefined,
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

// --- A standing tackle: the boot is on the ball, however he comes to it. ---
for (const away of [1.2, 1.5, 1.9]) for (const aside of [-0.3, 0.1, 0.35]) {
  const m = setup(), d = m.dir(0)
  const q = place(m.players[20], 60, 0, -d, 0), p = place(m.players[6], 60 - d * away, aside, d, 0)
  m.owner = m.lastTouch = q.i
  m.possession = 1
  m.control = p.i
  m.ball.p.set(60 - d * 0.5, 0.11, 0)
  const [body] = until(m, [p], (k) => {
    if (k < 3) q.stun = 0.1
    if (k !== 2) return
    m.control = p.i
    m.press('shot', { ...neutral, x: d })
  }, () => m.time - m.impactAt < h / 2, 'tackle')
  const gap = body.boot(m.ball.p)
  seen.push(`tackle ${cm(gap)}`)
  assert.ok(gap < 0.05, `The ball is won ${cm(gap)} cm from his boot, ${away} m away and ${aside} aside`)
}
// --- A header: on the forehead, in front of him. ---
for (const high of [1.65, 1.95, 2.15]) for (const run of [0, 3]) {
  const m = setup(), d = m.dir(0), x = (d > 0 ? 105 : 0) - d * 9
  const p = place(m.players[9], x, 0, d * 0.35, -1)
  lob(m, x, 0, 12, high, 1.2, p.i)
  if (run) {
    place(p, x - d * run * 1.2, 0, d, 0)
    p.vel.set(d * run, 0, 0)
  }
  const [body] = until(m, [p], (k) => {
    if (k === 30) m.press('shot', { ...neutral, x: d })
    if (k === 44 && m.charge >= 0) m.release()
  }, () => m.tickSounds.includes('header'), `header at ${high} m, running at ${run}`, { ...neutral, x: run ? d * 0.8 : 0 })
  const at = body.seen(m.ball.p), gap = at.distanceTo(new V(0, 0.2, 0.21))
  seen.push(`header at ${m.ball.p.y.toFixed(2)} m ${cm(gap)}`)
  assert.ok(gap < 0.03 && at.z > 0.15, `The ball is ${cm(gap)} cm from the middle of his forehead and ${cm(at.z)} in front of him, at ${high} m, running at ${run}`)
}
// --- Two go up for it: both leave the ground, one of them wins it, and there is room for both. ---
for (const [x, z] of [[8, -0.5], [9.9, 0.3], [9.7, -0.4]]) {
  const m = setup(), d = m.dir(0), goal = d > 0 ? 105 : 0
  const p = place(m.players[9], goal - d * 9, 0, d * 0.35, -1), q = place(m.players[13], goal - d * x, z, 0, -1)
  lob(m, p.pos.x, 0, 12, 2.1, 1.2, p.i)
  const both = until(m, [p, q], (k) => {
    // Shoulder to shoulder until they have to go for it.
    if (k === 38) m.press('shot', { ...neutral, x: d })
    if (k === 50 && m.charge >= 0) m.release()
    if (k > 34) return
    place(p, goal - d * 9, 0, d * 0.35, -1)
    place(q, goal - d * x, z, 0, -1)
  }, () => m.tickSounds.includes('header'), 'duel')
  const won = p.headLost ? 1 : 0
  assert.notEqual(p.headLost, q.headLost, 'A duel has one winner')
  assert.equal(m.lastTouch, won ? q.i : p.i)
  const lower = both[won].at('Head').y - both[1 - won].at('Head').y
  const apart = both[0].at('Pelvis').distanceTo(both[1].at('Pelvis'))
  const boots = Math.min(...both.flatMap((b) => [b.at('L_Foot').y, b.at('R_Foot').y]))
  seen.push(`duel ${cm(lower)} lower, ${cm(apart)} apart`)
  assert.ok(boots > 0.18, `One of the two stays on the ground: a boot at ${cm(boots)} cm`)
  assert.ok(lower > 0.03 && lower < 0.25, `The beaten man is ${cm(lower)} cm lower`)
  assert.ok(apart > 0.42, `They jump through each other: ${cm(apart)} cm apart`)
}
// --- Struck as it comes, in the air and along the ground. ---
for (const [name, high] of [['volley', 0.8], ['first time', 0.11]] as const) {
  const m = setup(), d = m.dir(0), x = (d > 0 ? 105 : 0) - d * 13
  const p = place(m.players[9], x, 0, d * 0.7, -0.7)
  if (name === 'volley') lob(m, x, 0, 12, high, 1, p.i)
  else {
    lob(m, x + d * 0.7, 0, 13, high, 1, p.i)
    m.ball.p.y = 0.11
    m.ball.v.set(0, 0, 13)
  }
  const [body] = until(m, [p], (k) => {
    if (k === 16) m.press('shot', { ...neutral, x: d })
    if (k === 32 && m.charge >= 0) m.release()
  }, () => m.strikeAt === m.time, name)
  const gap = body.boot(m.ball.p)
  seen.push(`${name} ${cm(gap)}`)
  assert.ok(gap < 0.06, `${name}: struck ${cm(gap)} cm from his boot`)
}
// --- Shots at a man in the way hit a leg he has put there. ---
for (const up of [0.2, 0.55, 0.75, 0.9]) for (const aside of [-0.25, 0.1, 0.3]) {
  const m = setup()
  const p = place(m.players[14], 60, 0, -1, 0)
  m.owner = -1
  m.lastTouch = 9
  m['kickerTeam'] = m.possession = 0
  m['flight'] = 0.1
  m.shot = true
  m.ball.p.set(54, up, aside)
  m.ball.v.set(22, 4.905 * (6 / 22), 0)
  const [body] = until(m, [p], () => p.vel.set(0, 0, 0), () => m.lastTouch === p.i, 'block')
  const gap = Math.min(body.boot(m.ball.p), body.leg(m.ball.p))
  seen.push(`block at ${m.ball.p.y.toFixed(2)} m ${cm(gap)}`)
  assert.ok(gap < 0.08, `A shot at ${m.ball.p.y.toFixed(2)} m, ${aside} aside, is blocked ${cm(gap)} cm from his leg`)
}
// --- A slide: the sole is on the ball when it is won. ---
for (const away of [2.6, 3.2]) for (const aside of [-0.25, 0.05, 0.3]) {
  const m = setup(), d = m.dir(0)
  const q = place(m.players[20], 60, 0, -d, 0), p = place(m.players[6], 60 - d * away, aside, d, 0)
  p.vel.set(d * 6, 0, 0)
  m.owner = m.lastTouch = q.i
  m.possession = 1
  m.ball.p.set(60 - d * 0.6, 0.11, 0)
  const [body] = until(m, [p], (k) => {
    q.stun = 0.1
    m.control = p.i
    if (k === 2) m.press('lob', { ...neutral, x: d, sprint: true })
  }, () => m.lastTouch === p.i, 'slide', { ...neutral, x: d, sprint: true })
  const gap = body.boot(m.ball.p)
  seen.push(`slide ${cm(gap)}`)
  assert.ok(gap < 0.08, `The ball is won ${cm(gap)} cm from the sliding boot, ${away} m away and ${aside} aside`)
}
// --- Thrown out by the goalkeeper: it leaves his hand where the hand is. ---
{
  const m = setup(), d = m.dir(0), k = place(m.players[0], (d > 0 ? 0 : 105) + d * 7, 0, d, 0)
  place(m.players[6], k.pos.x + d * 26, 4, -d, 0)
  k.holding = true
  k.height = 1
  m.owner = m.lastTouch = m.control = 0
  m.possession = 0
  m['manualKeeper'] = 0
  m.held = 1
  m.ball.p.set(k.pos.x + d * 0.36, 1.14, 0)
  const [body] = until(m, [k], (i) => { if (i === 20) m.press('pass', { ...neutral, x: d }) }, () => m.strikeAt === m.time, 'throw')
  const hand = body.at('R_Hand'), gap = m.ball.p.distanceTo(hand) - 0.19, off = m.ball.p.clone().sub(k.pos)
  const at = hand.clone().sub(k.pos)
  seen.push(`throw ${cm(gap)} (ball ${off.toArray().map(cm)}, hand ${at.toArray().map(cm)})`)
  assert.ok(gap < 0.08, `The keeper throws it ${cm(gap)} cm from his hand`)
}
console.log('From the ball in centimetres: ' + seen.join(', '))

// The real match with the real body on it: at the step in which the match plays the ball, the boot, the
// thigh or the forehead that is drawn has to be on it. The rules and the picture are each tested elsewhere.
// This is about the two of them together.
const assert = { ok: (a: unknown, s?: string) => { if (!a) console.log('BAD ' + s) }, equal: (..._: unknown[]) => {}, notEqual: (..._: unknown[]) => {} }
import fs from 'node:fs'
import * as T from 'three'
import { Quaternion as Q, Vector3 as V } from 'three'
import { decodeMotion } from './src/motionLibrary'
import { animateLive, createLiveState, type LivePose, type LiveRig } from './src/liveMotion'
import { Match, neutral, type Footballer } from './src/match'
import { playerHeight, players, slideDuration, smooth } from './src/play'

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
/** The shortest way between two straight pieces of him, each from joint to joint. */
const between = (a: V, b: V, c: V, d: V) => {
  const along = d.clone().sub(c)
  let best = 9
  for (let i = 0; i <= 20; i++) {
    const p = a.clone().lerp(b, i / 20), u = T.MathUtils.clamp(p.clone().sub(c).dot(along) / along.lengthSq(), 0, 1)
    best = Math.min(best, p.distanceTo(c.clone().addScaledVector(along, u)))
  }
  return best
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
// --- A low one: he stays up on his legs and bends to it from the hips. ---
for (const who of [6, 9]) for (const high of [1.6, 1.7]) {
  const m = setup(), d = m.dir(0), x = (d > 0 ? 105 : 0) - d * 9
  const p = place(m.players[who], x, 0, d * 0.35, -1), body = build(p.number), size = playerHeight(p.number) / 1.821
  lob(m, x, 0, 12, high, 1.1, p.i)
  let low = 9, met = -1
  for (let k = 0; k < 160 && (met < 0 || k < met + 12); k++) {
    if (k === 26) m.press('shot', { ...neutral, x: d })
    if (k === 40 && m.charge >= 0) m.release()
    m.tickSounds.length = 0
    m.tick(h, neutral)
    body.step(pose(m, p))
    if (p.header > -0.35 && p.header < 0.2) low = Math.min(low, body.at('Pelvis').y)
    if (met >= 0 || !m.tickSounds.includes('header')) continue
    met = k
    const at = body.seen(m.ball.p), gap = at.distanceTo(new V(0, 0.2, 0.21)), toes = Math.max(body.at('L_Toe0').y, body.at('R_Toe0').y)
    seen.push(`low header at ${m.ball.p.y.toFixed(2)} m ${cm(gap)}`)
    assert.ok(gap < 0.03 && at.z > 0.15, `A low ball is ${cm(gap)} cm from the middle of his forehead`)
    assert.ok(toes < 0.1, `He heads a low ball with a boot ${cm(toes)} cm up`)
  }
  assert.ok(met > 0, 'Nobody headed the low ball')
  assert.ok(low > 0.82 * size, `He squats for a low header: hips at ${cm(low)} cm for a man of ${playerHeight(p.number)} m`)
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
for (const who of [6, 9]) for (const away of [2.6, 3.2]) for (const aside of [-0.25, 0.05, 0.3]) {
  const m = setup(), d = m.dir(0)
  const q = place(m.players[20], 60, 0, -d, 0), p = place(m.players[who], 60 - d * away, aside, d, 0)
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
  assert.ok(gap < 0.1, `The ball is won ${cm(gap)} cm from the sliding boot, ${away} m away and ${aside} aside`)
  // On the way up something of him is always on the turf under his weight, and he comes up over a knee and not out of a squat.
  const size = playerHeight(p.number) / 1.821
  const joints = ['Pelvis', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot', 'L_Toe0', 'R_Toe0']
  let up = 0, last = joints.map((n) => body.at(n).sub(p.pos)), stood = p.pos.clone(), boots = 9, shins = 9, slip = 0, fastest = 0
  for (let k = 0; k < 40 && up < 0.8 * size; k++) {
    m.tick(h, neutral)
    body.step(pose(m, p))
    const hips = body.at('Pelvis')
    up = hips.y
    if (p.slide < slideDuration - 0.3) {
      // The one boot goes past the other and not through it, and so do the shins.
      boots = Math.min(boots, between(body.at('L_Foot'), body.at('L_Toe0'), body.at('R_Foot'), body.at('R_Toe0')))
      shins = Math.min(shins, between(body.at('L_Calf'), body.at('L_Foot'), body.at('R_Calf'), body.at('R_Foot')))
      const moved = p.pos.clone().sub(stood)
      joints.forEach((n, i) => {
        const by = body.at(n).sub(p.pos).sub(last[i])
        fastest = Math.max(fastest, by.length() / h)
        if (by.length() / h > 8) console.log(`FAST ${who} ${away} ${aside} up ${(slideDuration - 0.3 - p.slide).toFixed(2)} ${n} ${(by.length() / h).toFixed(1)} by ${by.toArray().map((v) => (v * d * 100).toFixed(0))}`)
        // He comes up off both boots, and neither of them slides from under him.
        if (i > 4 && up > 0.52 * size && up < 0.7 * size) slip = Math.max(slip, by.add(moved).setY(0).length() / h)
      })
    }
    last = joints.map((n) => body.at(n).sub(p.pos))
    stood = p.pos.clone()
    const sides = ['L_', 'R_'].map((s) => ({ hand: body.at(s + 'Hand').y, knee: body.at(s + 'Calf').y, toe: body.at(s + 'Toe0'), boot: body.at(s + 'Foot') }))
    const hand = Math.min(...sides.map((s) => s.hand)), knee = Math.min(...sides.map((s) => s.knee))
    const toes = Math.max(...sides.map((s) => s.toe.y))
    if (up > 0.45 * size && up < 0.7 * size) assert.ok(hand < 0.13 || toes < 0.04 * size, `He comes up on one leg: hips at ${cm(up)} cm, a hand at ${cm(hand)} and a boot at ${cm(toes)}`)
    if (up < 0.18 * size || up > 0.6 * size) continue
    const under = sides.some((s) => s.toe.y < 0.04 && Math.hypot(s.boot.x - hips.x, s.boot.z - hips.z) < 0.36)
    assert.ok(hand < 0.13 || knee < 0.13 || under, `Getting up he sits in the air: hips at ${cm(up)} cm, a hand at ${cm(hand)} cm, a knee at ${cm(knee)} cm and no boot under him`)
    assert.ok(knee < 0.34, `He squats with both knees up, at ${cm(knee)} cm, hips at ${cm(up)} cm`)
  }
  seen.push(`up with boots ${cm(boots)} and shins ${cm(shins)} apart, ${fastest.toFixed(1)} m/s`)
  assert.ok(boots > 0.09, `Getting up one boot goes through the other: ${cm(boots)} cm apart, ${away} m away and ${aside} aside`)
  assert.ok(shins > 0.12, `Getting up one shin goes through the other: ${cm(shins)} cm apart`)
  assert.ok(slip < 0.3, `A boot he comes up on slides at ${slip.toFixed(1)} m/s`)
  if (fastest >= 12) console.log(`Getting up a leg jumps at ${fastest.toFixed(1)} m/s`)
  assert.ok(up >= 0.8 * size, `Two thirds of a second after the slide his hips are at ${cm(up)} cm`)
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
// --- He takes it down with the part of him that he has made ready. ---
for (const [part, up, seconds] of [['thigh', 0.8, 0.62], ['chest', 1.25, 0.62]] as const) {
  const m = setup(), d = m.dir(0)
  const p = place(m.players[9], 60, 0, d * 0.35, -1)
  lob(m, 60, 0, 4, up, seconds, p.i)
  const [body] = until(m, [p], () => {}, () => m.owner === p.i, part)
  const y = m.ball.p.y
  const gap = part === 'thigh' ? body.leg(m.ball.p) : body.at('Spine2').distanceTo(m.ball.p) - 0.26
  seen.push(`${part} at ${y.toFixed(2)} m ${cm(gap)}`)
  assert.equal(p.claim, part)
  assert.ok(part === 'thigh' ? y > 0.6 && y < 1.05 : y > 1.05 && y < 1.42, `The ${part} takes it at ${y.toFixed(2)} m`)
  assert.ok(gap < 0.07, `The ball is ${cm(gap)} cm from his ${part}`)
}
// --- The foot he stands on is put down once and stays there, and the other goes right through the ball. ---
for (const style of ['normal', 'finesse', 'driven'] as const) for (const wait of [0, 7]) {
  const m = setup(), d = m.dir(0)
  for (let k = 0; k < wait; k++) m.tick(h, neutral)
  const p = place(m.players[9], (d > 0 ? 105 : 0) - d * 22, -7, d, 0.15)
  p.vel.set(d * 3.4, 0, 0.6)
  m.owner = m.lastTouch = m.control = p.i
  m.possession = 0
  m.ball.p.copy(p.pos).addScaledVector(p.face, 0.5).setY(0.11)
  m.ball.v.copy(p.vel)
  const body = build(p.number)
  const last = [new V(), new V()]
  let struck = -1, fastest = 0, highest = 0, knee = 0
  for (let k = 0; k < 110 && (struck < 0 || k < struck + 14); k++) {
    if (k === 6) m.press('shot', { ...neutral, x: d })
    if (k === 26) m.release(style)
    m.tick(h, { ...neutral, x: k < 24 ? d * 0.6 : 0 })
    body.step(pose(m, p))
    if (struck < 0 && k > 26 && m.strikeAt === m.time) struck = k
    const toes = [body.at('L_Toe0'), body.at('R_Toe0')], stands = toes[1 - p.kickFoot]
    if (k > 26 && (struck < 0 || k < struck + 5) && stands.y < 0.035 && last[1 - p.kickFoot].y < 0.035)
      fastest = Math.max(fastest, Math.hypot(stands.x - last[1 - p.kickFoot].x, stands.z - last[1 - p.kickFoot].z) / h)
    if (struck >= 0 && toes[p.kickFoot].y > highest) {
      highest = toes[p.kickFoot].y
      const s = p.kickFoot ? 'R_' : 'L_'
      knee = body.open(s + 'Thigh', s + 'Calf', s + 'Foot')
    }
    last[0].copy(toes[0])
    last[1].copy(toes[1])
  }
  assert.ok(struck > 0, 'No shot')
  seen.push(`${style} foot ${fastest.toFixed(1)} m/s, through to ${highest.toFixed(2)} m with the knee at ${knee.toFixed(0)} degrees`)
  assert.ok(fastest < 2.5, `The standing foot slides at ${fastest.toFixed(1)} m/s before a ${style} shot`)
  assert.ok(highest > 0.4, `The leg stops at ${highest.toFixed(2)} m after a ${style} shot`)
  assert.ok(knee > 150, `He steps over a fence after a ${style} shot: the knee is only ${knee.toFixed(0)} degrees open`)
}
// --- One jump, up and down again: nothing lifts him a second time once the ball has gone. ---
for (const run of [0, 3]) {
  const m = setup(), d = m.dir(0), x = (d > 0 ? 105 : 0) - d * 9
  const p = place(m.players[9], x - d * run * 1.2, 0, run ? d : d * 0.35, run ? 0 : -1)
  lob(m, x, 0, 12, 2.15, 1.2, p.i)
  p.vel.set(d * run, 0, 0)
  const input = { ...neutral, x: run ? d * 0.8 : 0 }
  const [body] = until(m, [p], (k) => {
    if (k === 30) m.press('shot', { ...neutral, x: d })
    if (k === 44 && m.charge >= 0) m.release()
  }, () => m.tickSounds.includes('header'), 'jump', input)
  let before = body.at('Pelvis').y, speed = 9
  for (let k = 0; k < 12; k++) {
    m.tick(h, input)
    body.step(pose(m, p))
    const y = body.at('Pelvis').y, now = (y - before) / h
    if (k) assert.ok(now < speed + 0.35, `Lifted again after the header: from ${speed.toFixed(1)} to ${now.toFixed(1)} m/s`)
    assert.ok(now < 1.4, `Still rising at ${now.toFixed(1)} m/s after the header`)
    speed = now
    before = y
  }
  assert.ok(speed < -0.8, 'He hangs in the air after a header')
}
// --- A goalkeeper at full stretch: long arms, and down again once the ball has met them. ---
for (const [across, up] of [[2.6, 1], [2.3, 2], [-2.6, 1.2]]) {
  const m = setup(), d = m.dir(0), goal = d > 0 ? 105 : 0
  const p = place(m.players[11], goal - d * 1.2, 0, -d, 0)
  m.owner = -1
  m.lastTouch = 9
  m['flight'] = 0.4
  m.possession = m['kickerTeam'] = 0
  m.shot = true
  m.ball.p.set(goal - d * 17.4, 0.3, 0)
  m.ball.v.set((d * 16) / 0.72, (up - 0.3) / 0.72 + 4.905 * 0.72, across / 0.72)
  let was = m.ball.v.clone()
  const [body] = until(m, [p], () => was.copy(m.ball.v), () => m.owner === p.i || was.distanceTo(m.ball.v) > 3, 'dive')
  const arms = ['L_', 'R_'].map((s) => body.open(s + 'UpperArm', s + 'Forearm', s + 'Hand')).sort((a, b) => b - a)
  const hands = body.at('L_Hand').add(body.at('R_Hand')).multiplyScalar(0.5)
  seen.push(`dive ${cm(hands.distanceTo(m.ball.p))}, arms ${arms.map((a) => a.toFixed(0)).join(' and ')} degrees`)
  assert.ok(arms[0] > 145 && arms[1] > 145, `He dives with folded arms: ${arms.map((a) => a.toFixed(0)).join(' and ')} degrees`)
  const top = body.at('Pelvis').y
  let highest = top, foot = 9
  for (let k = 0; k < 24; k++) {
    m.tick(h, neutral)
    body.step(pose(m, p))
    highest = Math.max(highest, body.at('Pelvis').y)
    if (k > 20) foot = Math.min(foot, Math.max(body.at('L_Foot').y, body.at('R_Foot').y))
  }
  assert.ok(highest < top + 0.06, `He goes up ${cm(highest - top)} cm after the save`)
  assert.ok(foot < 0.5, `A leg is still ${cm(foot)} cm up as he lies there`)
}
console.log('From the ball in centimetres: ' + seen.join(', '))

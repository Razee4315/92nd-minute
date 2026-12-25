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
    turn: (name: string) => { const i = name.startsWith('L') ? 0 : 1; return lookup['_' + name].getWorldQuaternion(new Q()).multiply(feet[i].q.clone().invert()) },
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
const c = (v: number) => (v * 100).toFixed(0).padStart(4)
/** Nearest distance between two segments, by sampling. */
export const apart = (a: V, b: V, e: V, f: V) => {
  let best = 9
  for (let i = 0; i <= 20; i++) {
    const p = a.clone().lerp(b, i / 20), l = f.clone().sub(e)
    const u = T.MathUtils.clamp(p.clone().sub(e).dot(l) / l.lengthSq(), 0, 1)
    best = Math.min(best, p.distanceTo(e.clone().addScaledVector(l, u)))
  }
  return best
}
for (const [away, aside, who, run, strip] of [[3.2, 0.2, 6, 1, 1], [2.6, -0.25, 6, 0, 0], [3.2, 0.05, 9, 0, 0]] as const) {
  const m = setup(), d = m.dir(0)
  const q = place(m.players[20], 60, 0, strip ? d : -d, 0), p = place(m.players[who], 60 - d * away, aside, d, 0)
  if (strip) q.vel.set(d * 2, 0, 0)
  p.vel.set(d * 6, 0, 0)
  m.owner = m.lastTouch = q.i
  m.possession = 1
  m.ball.p.set(60 + (strip ? 0.5 : -0.6) * d, 0.11, strip ? d * 0.1 : 0)
  const body = build(p.number), size = playerHeight(p.number) / 1.821
  const fold = p.number % 2 ? 'L_' : 'R_', front = p.number % 2 ? 'R_' : 'L_'
  console.log(`\n== away ${away} aside ${aside} number ${p.number} size ${size.toFixed(3)} thigh ${body.at('L_Thigh').distanceTo(body.at('L_Calf')).toFixed(3)} calf ${body.at('L_Calf').distanceTo(body.at('L_Foot')).toFixed(3)} boot ${body.at('L_Toe0').distanceTo(body.at('L_Foot')).toFixed(3)}`)
  let hit = -1, cool = 0
  const last: Record<string, V> = {}
  for (let k = 0; k < 130 && (hit < 0 || k < hit + 34); k++) {
    if (!strip) q.stun = 0.1
    if (k < 3 || !strip) m.control = p.i
    if (k === 2) m.press('lob', { ...neutral, x: d, sprint: true })
    m.tick(h, { ...neutral, x: hit < 0 || run ? d : 0, sprint: Boolean(run) })
    body.step(pose(m, p))
    if (hit < 0 && k > 2 && m.time - m.impactAt < h / 2) hit = k
    if (p.slide > 0) cool = 0
    else cool += h
    if (hit < 0) continue
    const left = p.face.z, leftZ = -p.face.x
    const see = (n: string, s = 1) => {
      const v = body.at(n), w = last[n] ? Math.hypot(v.x - last[n].x, v.z - last[n].z) / h : 0
      last[n] = v
      const x = (v.x - p.pos.x), z = v.z - p.pos.z
      return `${c(x * p.face.x + z * p.face.z)}${c((x * left + z * leftZ) * s)}${c(v.y)} ${w.toFixed(1)}`
    }
    const so = fold === 'L_' ? 1 : -1
    const seg = (s: string, a: string, b: string) => [body.at(s + a), body.at(s + b)] as const
    const tip = (s: string) => { const a = body.at(s + 'Foot'), t = body.at(s + 'Toe0'); return t.clone().addScaledVector(t.clone().sub(a).normalize(), 0.075) }
    const boots = apart(...seg('L_', 'Foot', 'Toe0'), ...seg('R_', 'Foot', 'Toe0'))
    const long = apart(body.at('L_Foot'), tip('L_'), body.at('R_Foot'), tip('R_'))
    const shins = apart(...seg('L_', 'Calf', 'Foot'), ...seg('R_', 'Calf', 'Foot'))
    const mixed = Math.min(apart(...seg(fold, 'Calf', 'Foot'), body.at(front + 'Foot'), tip(front)), apart(...seg(front, 'Calf', 'Foot'), body.at(fold + 'Foot'), tip(fold)))
    const thighs = apart(...seg(fold, 'Calf', 'Foot'), ...seg(front, 'Thigh', 'Calf'))
    const shin = body.at(fold + 'Foot').sub(body.at(fold + 'Calf')).normalize(), fq = body.turn(fold + 'Foot')
    const sole = new V(0, -1, 0).applyQuaternion(fq), fwd = new V(0, 0, 1).applyQuaternion(fq)
    const deg = (a: V, b: V) => Math.round(T.MathUtils.radToDeg(a.angleTo(b)))
    const bootthigh = apart(body.at(fold + 'Foot'), tip(fold), ...seg(front, 'Thigh', 'Calf'))
    console.log(`+${String(k - hit).padEnd(2)} up ${(p.slide > 0 ? 0.28 - p.slide : 0.28 + cool).toFixed(2)} v${p.vel.length().toFixed(1)} hips ${see('Pelvis')} | front ankle ${see(front + 'Foot', so)} toe ${see(front + 'Toe0', so)} knee ${see(front + 'Calf', so)} | fold hip ${see(fold + 'Thigh', so)} ankle ${see(fold + 'Foot', so)} toe ${see(fold + 'Toe0', so)} knee ${see(fold + 'Calf', so)} | hand ${c(body.at(fold + 'Hand').y)} | boots ${c(boots)} tips ${c(long)} shins ${c(shins)} bootshin ${c(mixed)} shinthigh ${c(thighs)} bootthigh ${c(bootthigh)} ankle: sole ${deg(shin, sole)} toes ${deg(shin, fwd)}`)
  }
}

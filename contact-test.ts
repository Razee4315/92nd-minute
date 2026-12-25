import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match, neutral } from './src/match'

// Where the ball is on the body when it is played. A header is met with the forehead: the ball is in front of
// him, he is already facing it, and it has not gone past him yet.
const h = 1 / 60
const setup = (variation = 0) => {
  const m = new Match(4, 1, '4-3-3', false, false, variation)
  m.phase = 'play'
  m.players.forEach((p, i) => p.pos.set(4 + (i % 11) * 2, 0, p.team ? -30 : 30))
  return m
}
/** A high ball that comes from this direction and drops to `high` where he stands. */
const cross = (m: Match, at: V, from: number, high: number, far = 13, seconds = 0.95) => {
  m.owner = -1
  m.lastTouch = 5
  m['kickerTeam'] = 0
  m.possession = 0
  m['flight'] = 0.3
  m['intendedPass'] = true
  m.ball.p.set(at.x + Math.sin(from) * far, 0.6, at.z + Math.cos(from) * far)
  m.ball.v.set((-Math.sin(from) * far) / seconds, (high - 0.6) / seconds + 4.905 * seconds, (-Math.cos(from) * far) / seconds)
}
type Seen = { from: number; high: number; ahead: number; gap: number; turn: number; closing: number; y: number }
/** Runs until he heads it and tells where the ball was on the step before. */
function watch(m: Match, i: number, from: number, high: number, input = neutral): Seen | null {
  const p = m.players[i]
  let turn = 0
  for (let k = 0; k < 100; k++) {
    const ball = m.ball.p.clone(), v = m.ball.v.clone(), pos = p.pos.clone(), face = p.face.clone()
    m.tickSounds.length = 0
    m.tick(h, input)
    const swing = Math.abs(Math.atan2(face.x * p.face.z - face.z * p.face.x, face.dot(p.face))) / h
    if (p.header > -0.2 && p.header < 0.25) turn = Math.max(turn, swing)
    if (!m.tickSounds.includes('header') && !(m.owner === i && p.header === 0)) continue
    // Where the ball had got to when he met it.
    const met = ball.clone().addScaledVector(v, h)
    const to = met.clone().sub(pos).setY(0)
    // Keep looking for a moment: he must not spin once he has headed it.
    for (let n = 0; n < 12; n++) {
      const was = p.face.clone()
      m.tick(h, neutral)
      turn = Math.max(turn, Math.abs(Math.atan2(was.x * p.face.z - was.z * p.face.x, was.dot(p.face))) / h)
    }
    return { from, high, ahead: to.lengthSq() > 1e-4 ? to.normalize().dot(face) : 1, gap: met.clone().sub(pos).setY(0).length(), turn, closing: -(v.x * (ball.x - pos.x) + v.z * (ball.z - pos.z)), y: ball.y }
  }
  return null
}

const seen: Seen[] = []
let missed = 0
let tried = 0
const none: Record<string, string> = {}
for (const kind of ['asked', 'run', 'computer', 'defender'] as const) for (let k = 0; k < 12; k++) for (const high of [1.75, 1.95, 2.1]) {
  const m = setup()
  const d = m.dir(0)
  const i = kind === 'computer' ? 20 : kind === 'defender' ? 13 : 9
  const side = m.dir(i < 11 ? 0 : 1)
  // Far enough from the lines for a ball from any side to have been in play.
  const at = new V(kind === 'defender' ? (side > 0 ? 15 : 90) : side > 0 ? 90 : 15, 0, 2)
  const p = m.players[i]
  p.pos.copy(at)
  p.face.set(side, 0, 0)
  const from = (k * Math.PI) / 6
  cross(m, at, from, high)
  if (kind === 'run') {
    // On the move across the ball, as at a real cross.
    p.pos.x -= side * 2.8
    p.vel.set(side * 3, 0, 0)
  }
  if (kind === 'computer') {
    m['kickerTeam'] = m.possession = 1
    m.lastTouch = 16
    m.target = i
  } else if (kind !== 'defender') {
    m.control = m.target = i
    m['firstTouch'] = { action: 'shot', dir: new V(d, 0, 0), power: 0.6, until: m.time + 3 }
  }
  tried++
  const s = watch(m, i, from, high, kind === 'run' ? { ...neutral, x: side * 0.6 } : neutral)
  if (!s) {
    missed++
    const key = `${kind} ${high}`
    none[key] = (none[key] ?? '') + ' ' + Math.round((from * 180) / Math.PI)
  }
  else seen.push(s)
}
const worst = (f: (s: Seen) => number) => seen.reduce((a, b) => (f(b) > f(a) ? b : a))
const back = worst((s) => -s.ahead), spin = worst((s) => s.turn), wide = worst((s) => s.gap)
const tell = (s: Seen) => `from ${Math.round((s.from * 180) / Math.PI)} degrees at ${s.high} m: ${s.ahead.toFixed(2)} ahead, ${s.gap.toFixed(2)} m away, turning ${s.turn.toFixed(1)} rad/s, ball at ${s.y.toFixed(2)} m`
console.log(`${seen.length} of ${tried} headed. Least in front: ${tell(back)}. Widest: ${tell(wide)}. Fastest turn: ${tell(spin)}`)
if (missed) console.log('Never headed:', none)
assert.ok(missed < tried * 0.12, `${missed} of ${tried} balls at head height were never headed`)
assert.ok(back.ahead > 0.4, `Headed with the back of the head: ${tell(back)}`)
assert.ok(wide.gap < 0.5, `Headed without touching it: ${tell(wide)}`)
assert.ok(spin.turn < 14.5, `Spins in the air: ${tell(spin)}`)
const gone = seen.filter((s) => s.closing < -0.4).length
assert.equal(gone, 0, `${gone} headers came after the ball had gone past him`)

// --- In whole matches as well, whoever heads it and however crowded it is. ---
{
  let headers = 0, behind = 0, far = 0
  for (const seed of [0.8, 2.6, 3.9, 5.2]) {
    const m = new Match(4, 1, '4-3-3', true, false, seed)
    for (let n = 0; n < 60 * 60 * 7 && m.phase !== 'full'; n++) {
      if (m.phase === 'interval') m.secondHalf()
      if (m.phase === 'goal' && m.timer > 1) m.resumeGoal()
      const ball = m.ball.p.clone().addScaledVector(m.ball.v, h)
      const faces = m.players.map((p) => p.face.clone())
      m.tickSounds.length = 0
      m.tick(h)
      if (!m.tickSounds.includes('header')) continue
      const p = m.players[m.lastTouch]
      const to = ball.sub(p.pos).setY(0)
      headers++
      if (to.length() > 0.62) far++
      if (to.length() > 0.12 && to.normalize().dot(faces[p.i]) < 0.1) behind++
    }
  }
  console.log(`Whole matches: ${headers} headers, ${behind} off the side or the back of the head, ${far} out of reach`)
  assert.ok(headers > 25, `Only ${headers} headers in four matches`)
  assert.ok(behind <= headers * 0.05, `${behind} of ${headers} headers off the side or the back of the head`)
  assert.ok(far <= headers * 0.05, `${far} of ${headers} headers without touching the ball`)
}
console.log('Headers are met with the forehead')

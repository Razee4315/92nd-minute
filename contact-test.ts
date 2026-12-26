import assert from 'node:assert/strict'
import { Bone, BufferGeometry, Float32BufferAttribute, Object3D, Skeleton, Vector3 as V } from 'three'
import { Match, neutral } from './src/match'
import { ShotSurface } from './src/shotSurface'
import { R } from './src/play'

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
  const at = new V(kind === 'defender' ? (side > 0 ? 15 : 90) : kind === 'computer' ? (side > 0 ? 91 : 14) : side > 0 ? 90 : 15, 0, 2)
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
    // A cross into the box. Further out and alone he lets it drop and takes it on his chest.
    m['passSpot'] = at.clone()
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
assert.ok(wide.gap < 0.7, `Headed without touching it: ${tell(wide)}`)
// The ball is in front of the hairline, not inside his skull.
const close = worst((s) => -s.gap * s.ahead)
assert.ok(close.gap * close.ahead > 0.25, `Headed with the top of the head: ${tell(close)}`)
assert.ok(spin.turn < 14.5, `Spins in the air: ${tell(spin)}`)
const gone = seen.filter((s) => s.closing < -0.4).length
assert.equal(gone, 0, `${gone} headers came after the ball had gone past him`)

const free = (m: Match, i: number, p: V, v: V, meant = true) => {
  m.owner = -1
  m.lastTouch = 5
  m['kickerTeam'] = m.possession = 0
  m['flight'] = 0.3
  m['intendedPass'] = meant
  m.ball.p.copy(p)
  m.ball.v.copy(v)
  if (meant) m.control = m.target = i
}
// --- Feet, thigh, chest, volleys, blocks and tackles: the ball changes its way only where it is played. ---
{
  type Touch = { ahead: number; aside: number; y: number; far: number; bent: number }
  /** Runs until he has played the ball, and tells where it was then and how much it had turned before it got there. */
  const until = (m: Match, i: number, input = neutral, act?: (k: number) => void, done = () => m.owner === i || m.lastTouch === i): Touch | null => {
    const p = m.players[i]
    let bent = 0
    for (let k = 0; k < 150; k++) {
      act?.(k)
      const v = m.ball.v.clone(), y = m.ball.p.y
      const free = m.owner < 0
      m.tick(h, input)
      const x = m.ball.p.x - p.pos.x, z = m.ball.p.z - p.pos.z
      if (done()) return { ahead: x * p.face.x + z * p.face.z, aside: x * p.face.z - z * p.face.x, y: m.ball.p.y, far: Math.hypot(x, z), bent }
      // In the air and on the grass only drag, gravity and the ground may change it.
      if (free && m.owner < 0 && y > 0.25) bent = Math.max(bent, Math.hypot(m.ball.v.x - v.x, m.ball.v.z - v.z))
    }
    return null
  }
  const all: string[] = []
  const say = (name: string, t: Touch | null) => {
    assert.ok(t, `${name}: nobody played the ball`)
    all.push(`${name} ${t.ahead.toFixed(2)} ahead, ${t.aside.toFixed(2)} aside, ${t.y.toFixed(2)} up`)
    return t
  }
  // Passes at different pace and from different sides: with the boot, close to him.
  for (const pace of [6, 11, 16]) for (const from of [0, 1.2, 2.4]) {
    const m = setup(), p = m.players[9]
    p.pos.set(50, 0, 0)
    p.face.set(1, 0, 0)
    free(m, 9, new V(50 + Math.cos(from) * 11, 0.11, Math.sin(from) * 11), new V(-Math.cos(from) * pace, 0, -Math.sin(from) * pace))
    const t = say(`pass ${pace} m/s from ${Math.round(from * 57)}`, until(m, 9))
    assert.ok(t.far < 0.62 && t.ahead > 0.12, `A pass is stopped out of reach of his boot: ${all.at(-1)}`)
  }
  // Dropping balls: on the thigh and on the chest, and not a hand's width in front of them.
  for (const [part, high, near, wide] of [['thigh', 0.78, 0.2, 0.55], ['chest', 1.25, 0.12, 0.44]] as const) for (const from of [0, 0.9, -0.9]) {
    const m = setup(), p = m.players[9]
    p.pos.set(50, 0, 0)
    p.face.set(1, 0, 0)
    const seconds = 0.8, far = 8
    free(m, 9, new V(50 + Math.cos(from) * far, 0.6, Math.sin(from) * far), new V((-Math.cos(from) * far) / seconds, (high - 0.6) / seconds + 4.905 * seconds, (-Math.sin(from) * far) / seconds))
    m['passSpot'] = p.pos.clone()
    const t = say(`${part} from ${Math.round(from * 57)}`, until(m, 9))
    assert.equal(p.claim, part, `He takes it with his ${p.claim}: ${all.at(-1)}`)
    assert.ok(part === 'chest' ? t.y > 1.02 && t.y < 1.46 : t.y > 0.6 && t.y < 1.05, `Not on his ${part}: ${all.at(-1)}`)
    assert.ok(t.far < wide && t.ahead > near, `The ball stops before it gets to him: ${all.at(-1)}`)
    assert.ok(t.bent < 0.5, `Something moved it in the air: ${t.bent.toFixed(2)} m/s in a step`)
  }
  // Asked for early, a shot is struck as the ball arrives: it never stops, and it is at his boot when he kicks.
  for (const [name, high] of [['first time', 0.11], ['volley', 0.85]] as const) {
    const m = setup(), p = m.players[9], d = m.dir(0)
    const x = d > 0 ? 92 : 13
    p.pos.set(x, 0, 0)
    p.face.set(d * 0.7, 0, -0.7).normalize()
    const seconds = 1, far = 11
    free(m, 9, new V(x + d * 0.6, high > 0.5 ? 0.6 : 0.11, -far), new V(0, high > 0.5 ? (high - 0.6) / seconds + 4.905 * seconds : 0, far / seconds), name === 'volley')
    if (name === 'volley') m['passSpot'] = p.pos.clone()
    let slowest = Infinity
    const t = say(name, until(m, 9, neutral, (k) => {
      if (k === 8) m.press('shot', { ...neutral, x: d })
      if (k === 20) m.release()
      if (k > 20) slowest = Math.min(slowest, Math.hypot(m.ball.v.x, m.ball.v.z))
    }, () => m.strikeAt > 0 && m.time - m.strikeAt < h * 1.01))
    assert.ok(m.shot, `${name}: he does not shoot`)
    assert.ok(slowest > 5, `${name}: the ball stops for him, ${slowest.toFixed(1)} m/s`)
    assert.ok(t.far < 1.1 && t.ahead > 0.2, `${name}: kicked from out of reach: ${all.at(-1)}`)
  }
  // A shot is blocked by the man it hits, in front of him, and never from behind his back.
  for (const pace of [15, 22, 29]) for (const off of [0, 0.2, 0.35]) {
    const m = setup(), p = m.players[14]
    p.pos.set(60, 0, off)
    p.face.set(-1, 0, 0)
    free(m, 9, new V(57, 0.5, 0), new V(pace, 1, 0), false)
    m.lastTouch = 9
    m.shot = true
    let seen = 9
    const t = say(`block ${pace} m/s`, until(m, 14, neutral, () => { p.vel.set(0, 0, 0); if (m.owner < 0 && m.lastTouch !== 14 && p.blockAt > 0) seen = Math.min(seen, p.blockAt - m.time) }))
    assert.ok(t.ahead > 0.1 && t.far < 0.75, `Blocked by nothing: ${all.at(-1)}`)
    assert.ok(seen < 9, 'he sees it coming and braces for it')
    assert.ok(m.ball.v.x < 2, 'it comes back off him')
  }
  // Tackles: won by the boot, not from a metre and a half away.
  for (const slide of [false, true]) for (const off of [-0.25, 0.05, 0.3]) {
    const m = setup(), p = m.players[9], q = m.players[17]
    q.pos.set(60, 0, 0)
    q.face.set(-1, 0, 0)
    q.stun = 0
    p.pos.set(slide ? 57 : 57.7, 0, off)
    p.face.set(1, 0, 0)
    m.owner = m.lastTouch = 17
    m.possession = 1
    m.control = 9
    m.switchTime = 9
    m.ball.p.set(59.45, 0.11, 0)
    const t = say(slide ? 'slide' : 'tackle', until(m, 9, neutral, (k) => {
      q.stun = 1
      if (!k) m.press(slide ? 'lob' : 'shot', { ...neutral, x: 1 })
    }, () => m.impactAt > 0))
    assert.equal(m.lastTouch, 9)
    assert.ok(t.ahead > 0.15 && t.far < (slide ? 1.32 : 1.12), `Won before the boot is there: ${all.at(-1)}`)
  }
  // A slide at a ball close in front of him wins it too, and the man behind the ball is not a foul.
  for (const away of [0.7, 0.9, 1.1, 1.4, 1.8, 2.1]) for (const run of [0, 3, 6]) for (const come of [0, 3]) {
    const m = setup(), p = m.players[9], q = m.players[17]
    q.pos.set(60, 0, 0)
    q.face.set(-1, 0, 0)
    p.pos.set(59.4 - away, 0, 0.05)
    p.face.set(1, 0, 0)
    p.vel.set(run, 0, 0)
    m.owner = m.lastTouch = 17
    m.possession = 1
    m.control = 9
    m.switchTime = 9
    m.ball.p.set(59.4, 0.11, 0)
    for (let k = 0; k < 40 && m.lastTouch !== 9 && !m.incident; k++) {
      q.stun = 1
      q.vel.set(0, 0, 0)
      if (!k) m.press('lob', { ...neutral, x: 1 })
      // He brings it towards the tackle.
      q.pos.set(60 - come * k * h, 0, 0)
      m.ball.p.set(q.pos.x - 0.6, 0.11, 0)
      m.tick(h, { ...neutral, x: 1 })
    }
    const name = `Slide from ${away} m at ${run} m/s, he comes at ${come}`
    assert.ok(!m.incident, `${name}: a foul`)
    // From a standing start the longest ones do not get there.
    if (away < 1.5 || run) assert.equal(m.lastTouch, 9, `${name}: the ball is missed`)
  }
  // From behind, the man comes before the ball.
  {
    const m = setup(), p = m.players[9], q = m.players[17]
    q.pos.set(60, 0, 0)
    q.face.set(1, 0, 0)
    p.pos.set(58.4, 0, 0)
    p.face.set(1, 0, 0)
    p.vel.set(6, 0, 0)
    m.owner = m.lastTouch = 17
    m.possession = 1
    m.control = 9
    m.switchTime = 9
    m.ball.p.set(60.6, 0.11, 0)
    for (let k = 0; k < 40 && !m.incident; k++) {
      q.stun = 1
      q.vel.set(0, 0, 0)
      if (!k) m.press('lob', { ...neutral, x: 1 })
      m.tick(h, { ...neutral, x: 1 })
    }
    assert.ok(m.incident, 'through the back of him is still a foul')
  }
  console.log('Touches: ' + all.join(' | '))
}

// --- A ball struck first time stays anybody's until the boot is on it. ---
{
  // Rolling in from the side to a man who has been told to shoot, 13 m out.
  const scene = (depth = 13, pace = 11) => {
    const m = setup(), p = m.players[9], d = m.dir(0), x = (d > 0 ? 105 : 0) - d * depth
    m.switchTime = 99
    for (const q of m.players) q.stun = q === p ? 0 : 1e9
    p.pos.set(x, 0, 0)
    p.face.set(d * 0.7, 0, -0.7).normalize()
    m.owner = -1
    m.lastTouch = 5
    m['kickerTeam'] = m.possession = 0
    m['flight'] = 0.3
    m['intendedPass'] = true
    m.control = m.target = 9
    m.ball.p.set(x + d * 0.6, 0.11, -11)
    m.ball.v.set(0, 0, pace)
    m['firstTouch'] = { action: 'shot', dir: new V(d, 0, 0), power: 0.6, until: m.time + 3 }
    return { m, p, d, x }
  }
  {
    const { m } = scene()
    for (let k = 0; k < 90 && !m.shot; k++) m.tick(h)
    assert.ok(m.shot && m.stats[0].shots === 1, 'with nobody in the way he shoots first time')
  }
  // A defender on the line of the ball, right in front of him: he gets it, and no shot is counted.
  {
    const { m, d, x } = scene(), q = m.players[14]
    q.pos.set(x + d * 0.6, 0, -1.5)
    q.face.set(0, 0, -1)
    for (let k = 0; k < 90 && m.lastTouch !== 14; k++) {
      q.stun = 0
      q.vel.set(0, 0, 0)
      m.tick(h)
      assert.ok(m.lastTouch === 14 || m.ball.p.z < -0.6, `The ball goes through the defender: ${m.ball.p.z.toFixed(2)}`)
    }
    assert.equal(m.lastTouch, 14)
    assert.equal(m.stats[0].shots, 0, 'a shot that never was is not counted')
  }
  // One who arrives when the leg is already swinging.
  {
    const { m, d, x } = scene(), q = m.players[14]
    let came = false
    for (let k = 0; k < 90 && m.lastTouch !== 14; k++) {
      if (!came && m.pending && m.pending.at - m.time > 0.1) {
        came = true
        q.stun = 0
        q.pos.copy(m.ball.p).setY(0).add(new V(0, 0, 0.8))
        q.face.set(0, 0, -1)
      }
      m.tick(h)
    }
    assert.ok(came, 'he swings at it')
    assert.equal(m.lastTouch, 14, 'and the other man gets there first')
    assert.ok(m.stats[0].shots === 0 && m.stats[0].completed === 0 && m.stats[0].xg < 1e-9, 'and the books say so')
    void d
    void x
  }
  // The goalkeeper beside the striker picks it up.
  {
    const { m, d, x } = scene(3), keeper = m.players[11]
    keeper.pos.set(x + d * 0.6, 0, -1.4)
    keeper.face.set(0, 0, -1)
    keeper.stun = 0
    for (let k = 0; k < 90 && m.owner !== 11; k++) {
      keeper.pos.set(x + d * 0.6, 0, -1.4)
      m.tick(h)
      assert.equal(m.stats[0].shots, 0, 'He shoots a ball that has gone through the goalkeeper')
    }
    assert.ok(keeper.holding, 'the goalkeeper has it in his hands')
  }
  // Along the goal line and against the post, with the striker waiting on the other side of it.
  {
    const { m, p, d, x } = scene(0.7)
    p.pos.z = -2.9
    m.ball.p.set(x + d * 0.68, 0.11, -9)
    let post = false
    for (let k = 0; k < 90 && !post && !m.shot; k++) {
      m.tickSounds.length = 0
      m.tick(h)
      post = m.tickSounds.includes('post')
    }
    assert.ok(post, 'the ball comes off the post, not through it')
  }
}

// --- Shoot, pressed at a ball that is nobody's: he goes for it, and so does everybody else. ---
{
  const scene = (press: boolean) => {
    const m = new Match(4, 2, '4-3-3', false, false, 0.7), d = m.dir(0), G = d > 0 ? 105 : 0
    m.phase = 'play'
    m.players.forEach((p, i) => p.pos.set(G - d * (40 + (i % 11) * 2), 0, p.team ? -24 : 24))
    const p = m.players[9], q = m.players[14], keeper = m.players[11]
    p.pos.set(G - d * 16, 0, 5)
    q.pos.set(G - d * 13, 0, -5.5)
    keeper.pos.set(G - d * 2, 0, 0)
    m.owner = m.target = -1
    m.lastTouch = 11
    m['kickerTeam'] = m.possession = 1
    m['flight'] = 0.5
    m.control = 9
    m.switchTime = 99
    m.ball.p.set(G - d * 11, 0.11, 0)
    m.ball.v.set(-d * 1.2, 0, 0)
    if (press) {
      m.press('shot', { ...neutral, x: d })
      m.release()
      assert.equal(m.target, -1, 'the ball is still nobody\'s')
    }
    const from = q.pos.distanceTo(m.ball.p), mine = p.pos.distanceTo(m.ball.p)
    for (let k = 0; k < 24; k++) m.tick(h)
    return { they: from - q.pos.distanceTo(m.ball.p), you: mine - p.pos.distanceTo(m.ball.p) }
  }
  const left = scene(false), asked = scene(true)
  assert.ok(asked.they > 0.8 && asked.they > left.they * 0.8, `They stop going for it when you press Shoot: ${asked.they.toFixed(2)} against ${left.they.toFixed(2)} m`)
  assert.ok(asked.you > 0.8, `Your own man goes for it: ${asked.you.toFixed(2)} m`)
}

// --- A ball that rolls away is run down at full pace. ---
{
  const m = setup(0.7), p = m.players[14]
  m.auto = true
  for (const q of m.players) if (q !== p) q.stun = 1e9
  p.pos.set(50, 0, 0)
  p.vel.set(6.8, 0, 0)
  p.face.set(1, 0, 0)
  free(m, 9, new V(51.3, 0.11, 0), new V(6.6, 0, 0), false)
  m.target = -1
  m.players[9].pos.set(20, 0, 20)
  let slowest = Infinity, k = 0
  for (; k < 150 && m.owner !== 14; k++) {
    m.tick(h)
    if (m.owner < 0) slowest = Math.min(slowest, p.vel.length())
  }
  assert.equal(m.owner, 14, 'he catches it')
  assert.ok(slowest > 5.9, `He slows down as he gets to it: ${slowest.toFixed(1)} m/s`)
}

// --- A goalkeeper who cannot reach the ball does not stop a header. ---
for (const down of [false, true]) {
  const m = setup(), p = m.players[20], d = m.dir(1), keeper = m.players[0]
  const at = new V((d > 0 ? 105 : 0) - d * 4, 0, 1)
  p.pos.copy(at)
  p.face.set(d, 0, 0)
  cross(m, at, Math.PI / 2, 2.1)
  m['kickerTeam'] = m.possession = 1
  m.lastTouch = 16
  m.target = 20
  m['passSpot'] = at.clone()
  let headed = false
  for (let k = 0; k < 100 && !headed && m.owner < 0; k++) {
    // Beside him in the last moment, so that he does not go round him first.
    if (p.header < 0 && p.header > -0.14) keeper.pos.set(p.pos.x + d * 0.6, 0, p.pos.z - 0.6)
    else keeper.pos.set(at.x + d * 3, 0, at.z - 3)
    if (down) keeper.stun = 1
    else {
      keeper.recovery = 0.05
      keeper.saveReach = 1
    }
    m.tickSounds.length = 0
    m.tick(h)
    headed = m.tickSounds.includes('header')
  }
  assert.ok(headed, `nobody plays the ball over a goalkeeper who is ${down ? 'out of it' : 'on the ground'}`)
}

// --- On the turn a man can still be robbed, and the pass he was about to hit is not counted. ---
{
  const m = setup(), q = m.players[17], p = m.players[9]
  for (const o of m.players) o.stun = o === p ? 0 : 1e9
  m.switchTime = 99
  q.pos.set(60, 0, 0)
  q.face.set(-1, 0, 0)
  q.stun = 0
  m.players[16].pos.set(74, 0, 3)
  p.pos.set(58.6, 0, 0.1)
  p.face.set(1, 0, 0)
  m.owner = m.lastTouch = 17
  m.possession = 1
  m.control = 9
  m.held = 1
  m.ball.p.set(59.45, 0.11, 0)
  m['kick']('pass', new V(1, 0, 0), 0.6, true, 16)
  assert.ok(m.pending && m.pending.at - m.time > 0.25 && m.stats[1].passes === 1, 'it takes him a while to turn round on it')
  m.press('shot', { ...neutral, x: 1 })
  assert.ok(p.lunge > 0, 'he puts his foot in')
  for (let k = 0; k < 14 && m.lastTouch !== 9; k++) m.tick(h)
  assert.equal(m.lastTouch, 9, 'and in that time he loses it')
  assert.ok(!m.pending && Number(m.stats[1].passes) === 0)
  // Nobody stands in the other man's legs afterwards.
  for (let k = 0; k < 18; k++) m.tick(h)
  assert.ok(p.pos.distanceTo(q.pos) > 0.7, `The two of them stand in one place: ${p.pos.distanceTo(q.pos).toFixed(2)} m`)
}

// --- Whoever made the pass that was headed down or on has the assist. ---
{
  const start = () => {
    const m = setup(), p = m.players[9]
    p.pos.set(52, 0, 0)
    free(m, 9, new V(52.3, 1.9, 0), new V(3, -2, 0))
    m['prevPasser'] = m.lastTouch = 8
    return { m, p }
  }
  const down = start()
  down.m['headDown'](down.p)
  down.m['take'](down.p)
  assert.equal(down.m['assistCandidate'], 8, 'he heads the pass down for himself: the man who passed it')
  const on = start(), mate = on.m.players[10]
  on.p.face.set(1, 0, 0)
  on.p.pos.x -= 12
  on.m.ball.p.x -= 12
  mate.pos.set(46, 0, 1)
  on.m.control = 5
  on.m.target = -1
  on.m['headIt'](on.p, true)
  assert.equal(on.m.target, 10, 'nodded on to a friend')
  assert.equal(on.m.stats[0].passes, 1)
  on.m['take'](mate)
  assert.equal(on.m['assistCandidate'], 9, 'the man who headed it on')
  assert.equal(on.m.stats[0].completed, 2)
}

// --- In whole matches as well, whoever heads it and however crowded it is. ---
{
  let headers = 0, behind = 0, far = 0, touches = 0, close = 0, wide = 0, back = 0
  for (const seed of [0.8, 2.6, 3.9, 5.2]) {
    const m = new Match(4, 1, '4-3-3', true, false, seed)
    for (let n = 0; n < 60 * 60 * 7 && m.phase !== 'full'; n++) {
      if (m.phase === 'interval') m.secondHalf()
      if (m.phase === 'goal' && m.timer > 1) m.resumeGoal()
      const ball = m.ball.p.clone().addScaledVector(m.ball.v, h)
      const faces = m.players.map((p) => p.face.clone())
      m.tickSounds.length = 0
      const free = m.owner < 0 && !m.shot && m.phase === 'play'
      m.tick(h)
      const got = m.players[m.owner]
      if (free && got && !got.holding && !m.pending && m.phase === 'play') {
        // Somebody has just taken a free ball. The rest of that step it may have rolled on a little.
        const x = m.ball.p.x - got.pos.x, z = m.ball.p.z - got.pos.z, away = Math.hypot(x, z)
        touches++
        if (away < 0.65) close++
        if (away > 0.95) wide++
        if (away > 0.2 && (x * got.face.x + z * got.face.z) / away < -0.2) back++
      }
      if (!m.tickSounds.includes('header')) continue
      const p = m.players[m.lastTouch]
      const to = ball.sub(p.pos).setY(0)
      headers++
      if (to.length() > 0.8) far++
      if (to.length() > 0.12 && to.normalize().dot(faces[p.i]) < 0.1) behind++
    }
  }
  console.log(`Whole matches: ${headers} headers, ${behind} off the side or the back of the head, ${far} out of reach`)
  console.log(`${touches} balls taken: ${close} at the boot, thigh or chest, ${wide} from further than a leg, ${back} behind his back`)
  assert.ok(touches > 60 && close > touches * 0.7 && wide <= touches * 0.02, `Only ${close} of ${touches} balls are taken where he can touch them, ${wide} from afar`)
  assert.ok(back <= touches * 0.06, `${back} of ${touches} balls are taken behind his back`)
  assert.ok(headers > 14, `Only ${headers} headers in four matches`)
  assert.ok(behind <= headers * 0.05, `${behind} of ${headers} headers off the side or the back of the head`)
  assert.ok(far <= headers * 0.05, `${far} of ${headers} headers without touching the ball`)
}
console.log('Headers are met with the forehead')

// A triangle with a moving rig. Exercise both sides of its face,
// a grazing edge and vertex, a miss, and a stale frame after a cut.
{
  const root = new Object3D(), joint = new Bone()
  root.add(joint)
  root.updateMatrixWorld(true)
  const rig = new Skeleton([joint])
  const patch = new BufferGeometry()
  patch.setAttribute('position', new Float32BufferAttribute([0,0,-1, 0,0,1, 0,1,0], 3))
  patch.setAttribute('skinIndex', new Float32BufferAttribute(new Float32Array(12), 4))
  patch.setAttribute('skinWeight', new Float32BufferAttribute([1,0,0,0, 1,0,0,0, 1,0,0,0], 4))
  patch.setIndex([0,1,2])
  const test = new ShotSurface(root, rig, patch, () => patch)
  const at = new V()
  const radius = R + .001
  for (const sign of [1,-1]) for (const y of [.25, -.08, 1.07]) {
    test.track(1, at)
    const from = new V(sign, y, 0), to = new V(-sign, y, 0)
    const edge = Math.max(0, -y, y - 1)
    const expected = (1 - Math.sqrt(radius ** 2 - edge ** 2)) / 2
    const u = test.sweep(from, to, at, 1+h, h)!
    assert.ok(Math.abs(u - expected) < .0001, 'Shot tunneled through a face, edge or corner')
    assert.ok(test.normal.x * sign > .5, 'Wrong side of the struck surface')
  }
  assert.equal(test.sweep(new V(1,1.12,0), new V(-1,1.12,0), at, 1+h, h), -1)
  const a = new V(1,.4,0), b = new V(-1,.4,0), end = new V(.08,0,0)
  const u = test.sweep(a, b, end, 1+h, h)!
  assert.ok(Math.abs(u - (1-radius)/2.08) < .0001)
  test.stop(1+h)
  assert.ok(Math.abs(test.atImpact(1+h)!.x - u*.08) < .0001)
  assert.equal(test.atImpact(1+2*h), undefined)
  assert.equal(test.sweep(a,b,end,2,h), undefined)
  test.invalidate()
  assert.equal(test.sweep(a,b,end,1+h,h), undefined)
  console.log('Swept shot contacts passed')
}

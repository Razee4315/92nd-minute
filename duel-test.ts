// Heading on request, fair corners, and defenders who stay with their man.
import assert from 'node:assert/strict'
import { RestartDial } from './src/aimControls'
import { Match, neutral } from './src/match'

const H = 1 / 60
// The set-ups reach into the running match, private parts included.
// eslint-disable-next-line
type Open = any

/** A high ball dropping onto your number nine, who is told what to do with it in the air. */
function highBallScene(depth: number, k: number) {
  const m = new Match(4, 1, '4-3-3', false, false, k * 0.41) as Open
  m.time = 3 + k
  m.phase = 'play'
  const d = m.dir(0)
  const x = d > 0 ? 105 - depth : depth
  for (const [i, p] of m.players.entries()) {
    p.pos.set(p.team ? x - d * (18 + (i % 11)) : x - d * (20 - (i % 11) * 2), 0, ((i * 7) % 40) - 20)
    if (p.team && p.role) p.stun = 9
  }
  m.players[11].pos.set(d > 0 ? 104 : 1, 0, 0)
  m.players[9].pos.set(x, 0, 0)
  m.players[8].pos.set(x + d * 5, 0, -7)
  const side = k % 2 ? 1 : -1
  m.owner = -1
  m.ball.p.set(x - d * 3, 0.3, side * 20)
  m.ball.v.set(d * 2.1, 1.07 + 4.905 * 1.5, (-side * 20) / 1.5 * 1.05)
  m.flight = 0.1
  m.kickerTeam = m.possession = 0
  m.lastTouch = 7
  m.intendedPass = true
  m.target = m.control = 9
  m.passSpot = m.players[9].pos.clone()
  return m
}
function highBall(action: 'pass' | 'shot' | 'lob' | null, depth: number, k: number) {
  const m = highBallScene(depth, k), d = m.dir(0)
  let headed = false
  let offered = false
  const shots = m.stats[0].shots
  for (let i = 0; i < 180 && !headed && m.owner !== 9; i++) {
    if (i === 45 && action) {
      m.press(action, { ...neutral, x: d })
      if (action === 'shot') m.release()
    }
    offered ||= m.headIn >= 0
    m.tickSounds.length = 0
    m.tick(H, neutral)
    headed = m.tickSounds.includes('header')
  }
  return { m, headed, offered, shot: m.stats[0].shots > shots }
}
for (const action of ['pass', 'shot', 'lob'] as const) {
  let headed = 0
  for (let k = 0; k < 10; k++) {
    const { m, headed: did, offered, shot } = highBall(action, action === 'shot' ? 9 : 45, k)
    assert.ok(offered, 'the buttons say that he can head it')
    if (!did) continue
    headed++
    assert.equal(m.lastTouch, 9)
    if (action === 'shot') assert.ok(shot, 'a header near goal is a shot')
    if (action === 'lob') assert.ok(m.ball.v.y > 5, 'a clearance goes up and away')
    if (action === 'pass') assert.ok(m.ball.v.length() > 5)
  }
  assert.ok(headed >= 7, `${action}: headed ${headed} of 10`)
}
assert.ok([0, 1, 2, 3].every((k) => !highBall(null, 45, k).headed), 'nobody heads it unasked')

// With a rival beside him he goes up for it by himself, as long as you leave the stick alone. Any stick has him back at once.
{
  const beside = (stick: (m: Open) => { x: number; z: number } | null, ask = false, crossed = false) => {
    const { m } = { m: highBallScene(45, 0) }
    const me = m.players[9], rival = m.players[14]
    // Where it comes through head height, not where it lands.
    me.pos.z = -2.6
    m.passSpot.z = -2.6
    if (crossed) {
      // The stick is still where it was for the cross.
      m.stickFree = false
      m.passStickX = 0
      m.passStickZ = 1
    }
    let headed = false, planned = false, moved = 0, held = 0, theirs = false
    for (let i = 0; i < 150 && !headed && m.owner < 0; i++) {
      if (i < 60) {
        rival.pos.set(me.pos.x + m.dir(0) * 1.1, 0, me.pos.z + 0.5)
        rival.vel.set(0, 0, 0)
        rival.stun = 0
      }
      if (ask && i === 45) {
        m.press('shot', { ...neutral, x: m.dir(0) })
        m.release()
      }
      planned ||= me.headAt > m.time
      const s = stick(m), from = me.pos.clone()
      m.tickSounds.length = 0
      m.tick(H, s ? { ...neutral, ...s } : neutral)
      if (s) {
        held++
        moved += (me.pos.x - from.x) * s.x + (me.pos.z - from.z) * s.z
        if (held === 2 && !ask && !crossed) assert.ok(!(me.headAt > m.time) && me.header < -1, 'the header is off as soon as the stick moves')
      }
      headed = m.tickSounds.includes('header') && m.lastTouch === 9
      theirs ||= m.tickSounds.includes('header') && m.lastTouch === 14
    }
    return { headed, planned, moved, held, theirs }
  }
  const left = beside(() => null)
  assert.ok(left.planned, 'left alone he gets ready for a ball only a head can reach')
  assert.ok(!beside(() => ({ x: 0, z: 1 })).planned, 'with the stick held he does not jump unasked')
  assert.ok(beside(() => ({ x: 0, z: 1 }), false, true).planned, 'with the stick still held from the cross he goes up for it')
  assert.ok(!beside(() => ({ x: 1, z: 0 }), false, true).planned, 'and not once the stick has turned')
  let going = false
  const away = beside((m) => ((going ||= m.players[9].headAt - m.time > 0.2) ? { x: 0, z: 1 } : null))
  assert.ok(away.held > 0 && !away.headed && away.moved > 0.5, `the stick takes him away: ${away.moved.toFixed(2)} m in ${away.held} steps`)
  assert.ok(away.theirs, 'the man he leaves it to heads it')
  assert.ok(beside(() => ({ x: 0.3, z: 0 }), true).planned, 'asked for with a button he goes up, stick or not')
}

// Corners with the real aiming dial, any aim and any weight: a contest, not a gift to either side.
{
  let yours = 0
  let theirs = 0
  let goals = 0
  for (let k = 0; k < 48; k++) {
    const m = new Match(4, 1, '4-3-3', false, false, k * 0.37) as Open
    m.time = 3 + k * 2.3
    m.begin('Corner', 0, m.dir(0) > 0 ? 104.8 : 0.2, k % 2 ? 33.7 : -33.7)
    const dial = new RestartDial(m)
    m.manualAim = dial.aim
    for (let i = 0; i < 45 + (k % 20); i++) {
      dial.step(H, ((k % 3) - 1) * 0.6, (((k >> 2) % 3) - 1) * 0.6, 0)
      dial.weight(false, 0)
      m.tick(H, neutral)
    }
    dial.weight(false, 0.4 + (k % 7) * 0.12)
    m.press('lob', neutral)
    let first = -1
    for (let i = 0, flown = 0; i < 360 && m.phase !== 'goal'; i++) {
      const last = m.lastTouch
      m.tick(H, neutral)
      if (m.owner < 0 && !m.pending) flown++
      if (first < 0 && flown > 4 && (m.lastTouch !== last || m.owner >= 0)) {
        first = m.players[m.owner >= 0 ? m.owner : m.lastTouch].team
        if (first) theirs++
        else yours++
      }
    }
    goals += m.stats[0].goals
  }
  assert.ok(yours >= 17 && theirs >= 9, `corners won ${yours}, lost ${theirs} of 48`)
  assert.ok(goals <= 14, 'corners are not free goals: ' + goals)
}

// Near their own goal defenders keep hold of the runners.
{
  let free = 0
  let seen = 0
  for (let k = 0; k < 3; k++) {
    const m = new Match(4, 1, '4-3-3', false, false, k * 0.73 + 0.2)
    m.auto = true
    for (let i = 0; i < 60 * 170; i++) {
      m.tick(H, neutral)
      if (i % 30 || m.phase !== 'play' || m.owner < 0) continue
      const attack = m.players[m.owner].team
      if (m.distance(attack, m.ball.p.x) > 50) continue
      for (const a of m.players) {
        if (a.team !== attack || !a.role || a.sentOff || a.i === m.owner || m.distance(attack, a.pos.x) > 33 || Math.abs(a.pos.z) > 24) continue
        seen++
        if (!m.players.some((q) => q.team !== attack && q.role && !q.sentOff && Math.hypot(q.pos.x - a.pos.x, q.pos.z - a.pos.z) < 4)) free++
      }
    }
  }
  assert.ok(seen > 20 && free / seen < 0.52, `${free} of ${seen} attackers near goal are left alone`)
}
// A header leaves the group before anybody else can head it, so the ball never hangs in the air
// between two players who keep jumping (GitHub issue 1).
{
  let longest = 0
  let headers = 0
  for (let k = 0; k < 38; k++) {
    const m = new Match(4, k % 3, '4-3-3', false, false, k * 0.61 + 0.1) as Open
    m.auto = k % 2 === 0
    let run = 0
    for (let i = 0; i < 60 * 200 && m.phase !== 'full'; i++) {
      const wander = m.auto ? neutral : { ...neutral, x: Math.sin(i / 70 + k), z: Math.cos(i / 90) }
      if (!m.auto && i % 47 === 0) m.press(i % 3 ? 'lob' : 'pass', wander)
      if (m.phase === 'interval') m.secondHalf()
      if (m.phase === 'goal' && m.timer > 1) m.resumeGoal()
      m.tick(H, wander)
      if (m.tickSounds.includes('header')) {
        run++
        headers++
        longest = Math.max(longest, run)
      }
      if (m.owner >= 0 || m.phase !== 'play' || m.tickSounds.includes('bounce') || m.ball.p.y < 0.2) run = 0
      m.tickSounds.length = 0
    }
  }
  assert.ok(headers > 40, `only ${headers} headers seen`)
  assert.ok(longest <= 3, `${longest} headers in a row`)
}

// And a headed pass can still be cut out by a defender who stands in its way.
{
  let cut = 0
  for (let k = 0; k < 8; k++) {
    const m = new Match(4, 2, '4-3-3', false, false, k * 0.41) as Open
    m.time = 3 + k
    m.phase = 'play'
    m.auto = true
    m.players.forEach((p: Open, i: number) => {
      p.pos.set(20 + i, 0, p.team ? -30 : 30)
      if (p.role) p.stun = 9
    })
    const header = m.players[5], rival = m.players[16]
    header.pos.set(50, 0, 0)
    rival.pos.set(54.5, 0, 0)
    rival.face.set(-1, 0, 0)
    rival.stun = 0
    m.owner = m.target = -1
    m.ball.p.set(50.3, 1.9, 0)
    m.ball.v.set(9, 1.6, 0)
    m.kickerTeam = m.possession = 0
    m.lastTouch = 5
    m.flight = 0
    m.markHeader()
    for (let i = 0; i < 60 && m.lastTouch === 5 && m.owner < 0; i++) m.tick(H, neutral)
    if (m.players[m.owner >= 0 ? m.owner : m.lastTouch].team === 1) cut++
  }
  assert.ok(cut >= 7, `the defender in the way got ${cut} of 8`)
}
console.log('Headers on request, contested corners, headers in a row and marking passed')

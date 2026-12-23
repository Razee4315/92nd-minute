// Heading on request, fair corners, and defenders who stay with their man.
import assert from 'node:assert/strict'
import { RestartDial } from './src/aimControls'
import { Match, neutral } from './src/match'

const H = 1 / 60
// The set-ups reach into the running match, private parts included.
// eslint-disable-next-line
type Open = any

/** A high ball dropping onto your number nine, who is told what to do with it in the air. */
function highBall(action: 'pass' | 'shot' | 'lob' | null, depth: number, k: number) {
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
console.log('Headers on request, contested corners and marking passed')

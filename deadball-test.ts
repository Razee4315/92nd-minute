import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match, neutral, type Input } from './src/match'
import { RestartDial } from './src/aimControls'
import { castDead, deadSeconds, deadShot, type DeadCause } from './src/deadBall'
import { R } from './src/play'

// The seconds after the ball goes dead, offside in full, and a goalkeeper with the ball in his hands.
const h = 1 / 60
const run = (m: Match, seconds: number, input: Input = neutral, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / h); i++) {
    m.tickSounds.length = 0
    m.tick(h, input)
    each?.()
  }
}
const fresh = (variation = 1.7, difficulty = 1) => {
  const m = new Match(4, difficulty, '4-3-3', false, false, variation)
  m.scenes = true
  m.phase = 'play'
  return m
}
/** A free ball going somewhere, last played by this man. */
const loose = (m: Match, p: [number, number, number], v: [number, number, number], by: number) => {
  m.owner = -1
  m.lastTouch = by
  m.ball.p.set(...p)
  m.ball.v.set(...v)
}
const clear = (m: Match) => m.players.forEach((p, i) => p.pos.set(30 + (i % 11) * 4, 0, p.team ? -20 : 20))

// --- Out for a throw-in: nobody jumps, the clock stands still, and the right side takes it. ---
{
  const m = fresh()
  clear(m)
  loose(m, [60, R, 33.6], [2, 0, 9], 5)
  while (!m.dead) run(m, h)
  assert.equal(m.dead.kind, 'Throw-in')
  assert.equal(m.dead.team, 1)
  assert.equal(m.live, false)
  const { elapsed } = m
  const { taker, x, z, length } = m.dead
  const last = m.players.map((p) => p.pos.clone())
  let seconds = 0
  let far = 0
  while (m.dead) {
    m.tick(h, neutral)
    seconds += h
    if (!m.dead) break
    m.players.forEach((p, i) => {
      far = Math.max(far, p.pos.distanceTo(last[i]))
      last[i].copy(p.pos)
    })
  }
  assert.ok(far < 0.12, `Somebody jumped ${far.toFixed(2)} m in one step of the dead ball`)
  assert.ok(Math.abs(seconds - length) < 0.1 && length >= deadSeconds.side && length < 3.3, `The wait lasted ${seconds.toFixed(2)} s`)
  // He ran there while the ball was dead: when play is set up he does not appear on the line from nowhere.
  assert.ok(m.takerLate || last[taker].distanceTo(m.players[taker].pos) < 0.3, `The thrower jumps ${last[taker].distanceTo(m.players[taker].pos).toFixed(2)} m to the line`)
  assert.equal(m.elapsed, elapsed)
  assert.equal(m.phase, 'restart')
  assert.equal(m.restart, 'Throw-in')
  assert.equal(m.possession, 1)
  assert.equal(m.owner, taker)
  assert.ok(Math.abs(m.ball.p.x - x) < 0.6 && Math.abs(Math.abs(m.ball.p.z) - Math.abs(z)) < 0.8)
}

// --- Skipping gives the same restart, but not before anybody has seen why. ---
{
  const m = fresh()
  clear(m)
  loose(m, [104.6, 1, 12], [9, 0, 0], 16)
  while (!m.dead) run(m, h)
  const { kind, team, taker } = m.dead
  m.skipDead()
  assert.ok(m.dead, 'A tap on the way in must not skip it')
  run(m, 0.7)
  m.skipDead()
  assert.equal(m.dead, null)
  assert.deepEqual([m.restart, m.possession, m.owner], [kind, team, taker])
}

// --- A shot past the post: the wait is longer and it is about the man who missed. ---
{
  const m = fresh()
  clear(m)
  m.players[9].pos.set(88, 0, 0)
  loose(m, [104.8, 1, 4.4], [22, 0, 0], 9)
  m.shot = true
  m.lastShot = { by: 9, at: m.time - 0.6, end: '', other: -1 }
  run(m, h * 3)
  assert.ok(m.dead)
  assert.equal(m.dead.cause, 'near')
  assert.equal(m.dead.by, 9)
  run(m, 1)
  assert.ok(m.dead.parts[9].now.act, 'The man who missed shows nothing')
  assert.equal(deadShot(m.dead).kind, 'face')
  run(m, 3)
  assert.equal(m.restart, 'Goal kick')
}

// --- Cuts come in order, and loose balls are never cut away from. ---
for (const cause of ['side', 'line', 'wide', 'near', 'post', 'save', 'offside'] as DeadCause[]) for (let seed = 0; seed < 6; seed++) {
  const m = fresh(seed + 0.3)
  const scene = castDead({
    players: m.players, referee: m.referee, kind: cause === 'offside' ? 'Offside' : cause === 'side' ? 'Throw-in' : 'Goal kick', team: 1, x: 99.5, z: 6, reason: '',
    taker: 11, cause, by: 9, other: 11, from: 0, dir: -1, seed: seed * 3.3, heat: seed / 5,
  })
  let n = 0
  for (scene.age = 0; scene.age < scene.length; scene.age += h) {
    const cut = deadShot(scene)
    assert.ok(cut.n >= n && cut.since >= -1e-6)
    n = cut.n
    if (cause === 'side' || cause === 'line') assert.equal(cut.kind, 'follow')
  }
  for (const part of scene.parts) for (const mark of part.marks) assert.ok(mark.x >= 0 && mark.x <= 105 && Math.abs(mark.z) <= 34.1 && mark.pace < 5.7)
}

// --- Offside: judged when the ball is played, flagged when he touches it, and explained. ---
{
  const m = fresh()
  const d = m.dir(0)
  const at = (x: number) => (d > 0 ? x : 105 - x)
  m.players.forEach((p) => p.pos.set(at(p.team ? (p.role ? 80 : 104) : 40), 0, (p.role - 5) * 5.5))
  m.owner = m.lastTouch = m.control = 6
  m.players[6].pos.set(at(60), 0, 0)
  m.players[8].pos.set(at(82.5), 0, 1)
  m.ball.p.set(at(60.5), R, 0)
  m.ball.v.setScalar(0)
  assert.ok(m.wouldBeOffside(8), 'Two and a half metres beyond the last man')
  m.players[8].pos.x = at(80)
  assert.ok(!m.wouldBeOffside(8), 'Level is onside')
  m.players[8].pos.x = at(82.5)
  m.press('pass', { ...neutral, x: d })
  run(m, 0.2)
  assert.ok(m.offside.has(8))
  // Read through a function, or the type checker remembers the null.
  const dead = () => m.dead
  assert.equal(dead(), null, 'No whistle before he plays it')
  loose(m, [m.players[8].pos.x, R, m.players[8].pos.z], [0, 0, 0], 6)
  run(m, 0.05)
  assert.equal(dead()?.kind, 'Offside')
  assert.equal(dead()?.team, 1)
  assert.equal(m.offsideCall?.i, 8)
  assert.ok(Math.abs(m.offsideCall!.by - 2.5) < 0.7, `By ${m.offsideCall!.by}`)
  assert.match(m.reason, /m$/)
  let whistles = 0
  for (let i = 0; i < 60 * 3.2; i++) {
    m.tickSounds.length = 0
    m.tick(h, neutral)
    whistles += m.tickSounds.filter((s) => s === 'whistle').length
  }
  assert.equal(whistles, 1)
  assert.equal(m.stats[0].offsides, 1)
}

// --- Nobody presses a goalkeeper who holds the ball, and nobody may keep it for ever. ---
{
  const m = fresh(2.3, 2)
  const d = m.dir(0)
  const keeper = m.players[0]
  keeper.pos.set(d > 0 ? 6 : 99, 0, 0)
  m.players.filter((p) => p.team && p.role).forEach((p, k) => p.pos.set(keeper.pos.x + d * (3 + k), 0, (k - 5) * 1.6))
  m.owner = m.lastTouch = m.control = 0
  m.possession = 0
  m['manualKeeper'] = 0
  keeper.holding = true
  m.held = 0
  let near = 0
  run(m, 3)
  for (const p of m.players) if (p.team && p.role && p.pos.distanceTo(keeper.pos) < 8) near++
  assert.equal(near, 0, `${near} opponents still stand on the keeper after three seconds`)
  assert.equal(m.safeKeeper, keeper)
  assert.ok(m.handsFor > 2.9 && m.handsFor < 3.1)
  run(m, 5.2)
  assert.equal(m.dead?.kind ?? m.restart, 'Corner')
  assert.equal(m.dead?.team ?? m.possession, 1)
}

// --- He stays down after a full dive and then gets up; the dive never runs backwards at once. ---
{
  const m = fresh()
  const keeper = m.players[11]
  clear(m)
  keeper.pos.set(m.dir(0) > 0 ? 103.6 : 1.4, 0, 0)
  keeper.dive = 1
  keeper.height = 0.9
  loose(m, [52, R, 0], [0, 0, 0], 5)
  run(m, 0.45)
  assert.ok(keeper.dive > 0.95, 'Half a second after the save he is still on the ground')
  let up = 0.45
  while (keeper.recovery >= 0 && up < 3) {
    run(m, h)
    up += h
  }
  assert.ok(up > 1 && up < 1.9, `On his feet after ${up.toFixed(2)} s`)
}

// --- The ninety-second minute is always played, and the bare simulation still stops on time. ---
{
  const m = fresh()
  m.half = 2
  m.elapsed = m.minutes * 29.5
  run(m, h)
  assert.ok(m.addedMinutes >= 2)
  assert.ok(m.halfEnd > m.minutes * 30)
  const bare = new Match(4, 1, '4-3-3', true, false, 1.7)
  assert.equal(bare.halfEnd, bare.minutes * 30)
  assert.equal(bare.scenes, false)
}

// --- What the reviewers found: each of these went wrong once. ---
{
  // A change made while the ball is dead waits for the restart instead of being lost.
  const m = fresh()
  clear(m)
  loose(m, [60, R, 33.6], [2, 0, 9], 5)
  while (!m.dead) run(m, h)
  const on = m.bench[0].number
  m.substitute(7, on)
  while (m.dead) run(m, h)
  run(m, 0.2)
  assert.equal(m.players[7].number, on)

  // A beaten keeper comes down and lies there. He does not hang in the air.
  const g = fresh()
  clear(g)
  const d = g.dir(0)
  const beaten = g.players[11]
  beaten.pos.set(d > 0 ? 104 : 1, 0, 0)
  beaten.dive = 1
  beaten.height = 1
  loose(g, [d > 0 ? 104.8 : 0.2, 1, 2.6], [d * 20, 0, 0], 9)
  g.shot = true
  run(g, 0.7)
  assert.equal(g.phase, 'goal')
  assert.ok(beaten.height < 0.5, `Still ${beaten.height.toFixed(2)} m up 0.7 s after the goal`)
  assert.ok(beaten.dive > 0.95, 'He is up again at once')

  // Two friends get to the scorer and hold him. The others stand off, so that no two bodies share a place.
  for (const seed of [0.4, 1.1, 1.9, 2.6, 3.3]) {
    const c = fresh(seed)
    clear(c)
    const d = c.dir(0)
    c.players.forEach((p, i) => { if (!p.team && p.role) p.pos.set(d > 0 ? 88 - (i % 4) * 2.5 : 17 + (i % 4) * 2.5, 0, i * 2 - 12) })
    loose(c, [d > 0 ? 104.8 : 0.2, 1, 1], [d * 20, 0, 0], 9)
    c.shot = true
    run(c, 5)
    const lead = c.players[c.scoredBy]
    const near = c.players.filter((p) => p.team === lead.team && p !== lead && p.role).map((p) => p.pos.distanceTo(lead.pos)).sort((a, b) => a - b)
    assert.ok(near[0] > 0.45 && near[1] < 1.3 && near[2] > 0.8, `Round the scorer stand men at ${near.slice(0, 4).map((a) => a.toFixed(2))} m`)
  }

  // A change asked for while a foul is being dealt with is made when play goes on.
  const f = fresh()
  clear(f)
  const [offender, victim] = [f.players[14], f.players[9]]
  f.owner = f.lastTouch = f.control = 9
  victim.pos.set(50, 0, 0)
  f.ball.p.set(53, R, 0)
  offender.pos.set(51.8, 0, 0)
  offender.face.set(-1, 0, 0)
  f['challenge'](offender, true, offender.face.clone())
  run(f, 0.5)
  assert.ok(f.incident, 'That was a foul')
  const fit = f.bench[0].number
  f.substitute(7, fit)
  assert.notEqual(f.players[7].number, fit)
  f.skipIncident()
  assert.equal(f.players[7].number, fit)

  // While you line up a penalty the goalkeeper keeps to his line.
  const s = fresh()
  s['begin']('Penalty', 0, s.dir(0) > 0 ? 94 : 11, 0)
  run(s, 2)
  assert.equal(s.phase, 'restart')
  assert.ok(Math.min(s.players[11].pos.x, 105 - s.players[11].pos.x) < 0.5, 'He has come off his line')

  // And it is taken, however late it was given.
  const late = fresh()
  late.half = 2
  late.addedMinutes = 2
  late.elapsed = late.halfEnd + 2.9
  late['begin']('Penalty', 0, late.dir(0) > 0 ? 94 : 11, 0)
  assert.equal(late.phase, 'restart')
  late.press('shot', { ...neutral, z: 0.5 })
  run(late, 0.3)
  late.release()
  let decided = false
  const phase = () => late.phase as string
  for (let i = 0; i < 240 && phase() !== 'full'; i++) {
    late.tick(h, neutral)
    decided ||= phase() === 'goal' || late.lastShot.end !== '' || late.dead !== null || late.players[11].holding
  }
  assert.ok(decided, 'The whistle went before the penalty was decided')
}

// --- Whole matches between computers with everything switched on: they end, and nothing breaks. ---
const causes = new Set<string>()
// Several minutes can go by with only throw-ins and missed shots. Keep
// the same seeds and check the variety across both common tick rates.
for (const step of [1 / 30, 1 / 60]) for (const seed of [0.9, 2.2, 4.4]) {
  const m = new Match(2, 1, '4-3-3', true, false, seed)
  m.scenes = true
  let ticks = 0
  while (m.phase !== 'full' && ticks++ < 60 * 900) {
    m.tickSounds.length = 0
    m.tick(step, neutral)
    if (m.dead) causes.add(m.dead.cause)
    if (m.phase === 'interval') m.secondHalf()
    if (m.phase === 'goal' && m.timer > 3) m.resumeGoal()
    if (ticks % 30 === 0) for (const p of m.players) assert.ok(Number.isFinite(p.pos.x + p.pos.z + p.face.x + p.vel.x) && Math.abs(p.pos.x - 52.5) < 58 && Math.abs(p.pos.z) < 40, `#${p.i} left the ground in match ${seed}`)
  }
  assert.equal(m.phase, 'full', `Match ${seed} never ended`)
  assert.ok(new V().copy(m.assistants[0].pos).x >= 52.4)
}
console.log('Dead-ball causes at 30 and 60 Hz', [...causes].join(', '))
assert.ok(causes.size > 2, `Only ${[...causes].join()} in six matches`)
// At a throw-in on either side the aim starts on a man who comes to show for it, not on one far away.
for (const z of [34, -34]) {
  const m = fresh()
  ;(m as unknown as { begin(kind: string, team: number, x: number, z: number): void }).begin('Throw-in', 0, 60, z)
  const dial = new RestartDial(m)
  run(m, 6, neutral, () => dial.step(h, 0, 0, 0))
  assert.ok(m.showing > 0, 'somebody shows for it')
  const man = m.players[m.showing]
  assert.ok(Math.hypot(dial.target.x - man.pos.x, dial.target.z - man.pos.z) < 5, 'the ring goes with him')
  assert.ok(Math.hypot(dial.target.x - 60, dial.target.z - z) < 16, `The ring is ${Math.hypot(dial.target.x - 60, dial.target.z - z).toFixed(1)} m away`)
}
console.log('Dead balls, offside, keeper in possession, getting up and added time passed')

// Run the match engine without WebGL or a human player. In --realtime mode
// use the wall clock between frames so timer jitter and CPU stalls are exercised.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { Match, type Shape } from '../src/match'

const real = process.argv.includes('--realtime')
const minutes = Number(process.argv.find(arg => arg.startsWith('--minutes='))?.slice(10) ?? '90')
const variation = Number(process.argv.find(arg => arg.startsWith('--seed='))?.slice(7) ?? '92')
const shapes: Shape[] = ['4-3-3', '4-4-2', '3-5-2']
assert.ok([2,4,6,10,90].includes(minutes))
assert.ok(Number.isSafeInteger(variation) && variation >= 0)
const m = new Match(minutes, variation % 3, shapes[variation % 3], true, !!(variation % 2), variation)
// The real game lives through its dead balls, restarts and added time, so this does too.
m.scenes = true
const start = performance.now()
let previous = start
let frames = 0
let lateFrames = 0
let longestTick = 0
let lastLog = -1
let lastProgress = 0
let lastClock = 0
let lastElapsed = -1
let halfway = false

function log(event: string) {
  console.log(JSON.stringify({
    event, time: new Date().toISOString(), gameTime: Math.round(m.time),
    clock: Math.floor(m.clock), frames, lateFrames, longestTick: +longestTick.toFixed(2),
    heapMB: Math.round(process.memoryUsage().heapUsed / 1048576),
    sides: m.stats.map(s => ({goals:s.goals, shots:s.shots, onTarget:s.target,
      passes:s.passes, completed:s.completed, saves:s.saves, fouls:s.fouls})),
  }))
}

log('kickoff')
while (m.phase !== 'full') {
  if (m.phase === 'interval') {
    assert.equal(halfway, false)
    assert.equal(m.clock, 2700)
    halfway = true
    log('half-time')
    m.secondHalf()
  }
  if (m.phase === 'goal' && m.timer >= 3.12) {
    log('goal')
    m.resumeGoal()
    continue
  }
  // Exercise the same match substeps at several render cadences.
  const hz = [60, 30, 45, 90][Math.floor(m.clock / 300) % 4]
  if (real) await delay(Math.max(1, previous + 1000 / hz - performance.now()))
  const now = performance.now()
  const elapsed = real ? (now - previous) / 1000 : 1 / hz
  if (elapsed > 0.095) lateFrames++
  previous = now
  for (let left = Math.min(0.095, elapsed); left > 0; left -= 1 / 90)
    m.tick(Math.min(left, 1 / 90))
  m.tickSounds.length = 0
  longestTick = Math.max(longestTick, performance.now() - now)
  frames++
  assert.ok(Number.isFinite(m.ball.p.lengthSq() + m.ball.v.lengthSq() + m.ball.q.lengthSq()))
  assert.ok(m.clock >= lastClock && m.clock <= 5400)
  // The clock stands at 45:00 and 90:00 while added time is played, so look at the seconds behind it.
  if (m.elapsed !== lastElapsed) lastProgress = m.time
  lastElapsed = m.elapsed
  assert.ok(m.time - lastProgress < 30, `clock stalled in ${m.phase} / ${m.restart} at ${m.time}`)
  lastClock = m.clock
  if (frames % 30 === 0) {
    for (const p of m.players) {
      assert.ok(Number.isFinite(p.pos.lengthSq() + p.vel.lengthSq() + p.face.lengthSq()))
      assert.ok(p.energy >= 0 && p.energy <= 1)
    }
  }
  if (Math.floor(m.clock / 300) > lastLog) {
    lastLog = Math.floor(m.clock / 300)
    log('checkpoint')
  }
}
assert.ok(halfway)
assert.equal(m.clock, 5400)
assert.equal(m.scoreLog.length, m.stats[0].goals + m.stats[1].goals)
for (const side of m.stats) {
  assert.ok(side.seconds > 0)
  assert.ok(side.passes > 0 && side.completed <= side.passes)
}
log('full-time')

import assert from 'node:assert/strict'
import { brightness, calm, Storm, strikeLasts, thunderDelay, type Strike } from './src/storm'

const dt = 1 / 60
/** Moments at which the light rises again after having fallen: what an eye would call a flash. */
function flashes(level: (t: number) => number, seconds: number) {
  const found: number[] = []
  let low = 0, high = 0, last = 0
  for (let t = 0; t < seconds; t += dt) {
    const v = level(t)
    if (v > last && v - low > 0.1 && high <= low + 0.1) { found.push(t); high = v }
    if (v < last) { if (high - v > 0.1) { low = v; high = v } else low = Math.min(low, v) }
    last = v
  }
  return found
}

for (const gentle of [false, true]) {
  let strikes = 0, bolts = 0, seconds = 0, brightest = 0
  for (let seed = 1; seed <= 24; seed++) {
    const storm = new Storm(seed * 7919)
    const starts: number[] = []
    const levels: number[] = []
    for (let t = 0; t < 600; t += dt) {
      if (storm.step(dt, false)) {
        const s = storm.strike as Strike
        starts.push(t)
        strikes++
        if (s.bolt) bolts++
        assert.ok(thunderDelay(s) >= 1 && thunderDelay(s) <= 5, 'thunder after ' + thunderDelay(s))
        assert.ok(s.again === 0 || s.again >= 0.4)
      }
      const level = storm.level(gentle)
      assert.ok(level >= 0 && level <= 1)
      brightest = Math.max(brightest, level)
      levels.push(level)
    }
    seconds += 600
    for (let i = 1; i < starts.length; i++) {
      const wait = starts[i] - starts[i - 1]
      assert.ok(wait >= calm.shortest - dt && wait <= calm.longest + dt, 'strikes ' + wait + ' s apart')
    }
    const seen = flashes((t) => levels[Math.round(t / dt)] ?? 0, 600)
    for (let i = 0; i < seen.length; i++) {
      const within = seen.filter((t) => t >= seen[i] && t < seen[i] + 1).length
      assert.ok(within <= 2, within + ' flashes in one second')
    }
    for (const start of starts) assert.ok(seen.filter((t) => t >= start && t < start + 4).length <= (gentle ? 1 : 2))
  }
  assert.ok(bolts > strikes * 0.35 && bolts < strikes * 0.75, 'both forked and hidden lightning')
  if (gentle) {
    assert.ok(brightest <= 0.4001, 'the calm glow stays low')
    const sample: Strike = { turn: 0.5, far: 0.5, bolt: true, shape: 0.2, fork: 0.7, again: 0.5 }
    for (let t = 0; t < 4; t += dt) assert.ok(Math.abs(brightness(sample, t + dt, true) - brightness(sample, t, true)) < 0.012, 'no flicker')
  }
  assert.ok(strikes / seconds > 1 / 45 && strikes / seconds < 1 / 18)
}

// Nothing begins while somebody aims, a running flash is let go, and the kick itself stays calm.
{
  const storm = new Storm(5)
  let t = 0
  while (!storm.step(dt, false)) t += dt
  storm.step(0.05, false)
  assert.ok(storm.level(false) > 0.2)
  for (let i = 0; i < 15; i++) storm.step(dt, true)
  assert.equal(storm.level(false), 0)
  for (let i = 0; i < 60 * 90; i++) assert.equal(storm.step(dt, true), false)
  let free = 0
  while (!storm.step(dt, false)) free += dt
  assert.ok(free >= 1.4, 'struck ' + free + ' s after the kick')
}
// Every strike is over before the next can come.
assert.ok(strikeLasts(false) < calm.shortest && strikeLasts(true) < calm.shortest)
assert.ok(brightness({ turn: 0, far: 0.35, bolt: true, shape: 0, fork: 0, again: 0.62 }, strikeLasts(false), false) < 0.01)
// The same seed gives the same evening.
{
  const a = new Storm(99), b = new Storm(99)
  for (let i = 0; i < 9000; i++) { assert.equal(a.step(dt, false), b.step(dt, false)); assert.equal(a.level(false), b.level(false)) }
}
console.log('Lightning keeps its distance, its limits and its calm')

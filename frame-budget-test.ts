import assert from 'node:assert/strict'
import { FrameBudget, FramePacer } from './src/frameBudget'

for (const hz of [60, 90, 120, 144]) {
  for (const fps of [0, 30, 45, 60]) {
    const pacer = new FramePacer()
    let rendered = 0
    for (let i = 0; i < hz * 10; i++) {
      if (pacer.due(Math.round(i * 10000 / hz) / 10, fps)) rendered++
    }
    assert.equal(rendered, (fps || hz) * 10, `${fps} fps at ${hz} Hz`)
  }
}
const pacer = new FramePacer()
assert.ok(pacer.due(0, 45))
assert.ok(pacer.due(500, 45))
assert.ok(!pacer.due(508, 45))
assert.ok(pacer.due(510, 30))
pacer.reset()
assert.ok(pacer.due(515, 30))

function changes(sequence: number[], seconds: number) {
  let count = 0
  const budget = new FrameBudget()
  for (let time = 0, i = 0; time < seconds; i++) {
    const interval = sequence[i % sequence.length] / 1000
    if (budget.step(interval)) count++
    time += interval
  }
  return count
}

assert.equal(changes([16.67, 16.67, 16.67, 33.33], 60), 0)
assert.equal(changes([33, 34, 33], 60), 0)
assert.equal(changes([16, 17, 16, 17, 600], 60), 0)
assert.equal(changes([18, 36, 18, 36, 18], 5), 0)
assert.equal(changes([18, 36, 18, 36, 18], 8), 1)
assert.equal(changes([50], 14), 2)
const budget = new FrameBudget()
for (let i = 0; i < 100; i++) assert.equal(budget.step(0.05), false)
budget.reset()
for (let i = 0; i < 100; i++) assert.equal(budget.step(0.05), false)
console.log('Adaptive graphics pacing, stalls, cooldown and reset passed.')

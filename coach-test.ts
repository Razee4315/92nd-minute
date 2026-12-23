// The first-match tips say one thing at a time, fit the moment, and go away for good.
import assert from 'node:assert/strict'
import { Coach, lessons, nextLesson, ready } from './src/coach'

assert.equal(nextLesson(new Set(), true, 80), 'move')
assert.equal(nextLesson(new Set(['move']), true, 80), 'pass')
assert.equal(nextLesson(new Set(['move', 'pass']), true, 80), null, 'nobody is told to shoot from his own half')
assert.equal(nextLesson(new Set(['move', 'pass']), true, 20), 'shoot')
assert.equal(nextLesson(new Set(), false, 80), 'tackle')

let ended = 0
const coach = new Coach(true, () => ended++)
coach.begin()
const h = 1 / 60
const say = (seconds: number, attacking: boolean, toGoal = 60, moving = false) => {
  let line = ''
  for (let i = 0; i < seconds * 60; i++) line = coach.step(h, 'touch', attacking, toGoal, moving)
  return line
}
assert.match(say(0.5, true), /stick/)
assert.match(say(0.5, false), /stick/, 'a line stays long enough to be read when the ball changes hands')
assert.match(say(1.5, false), /Tackle/)
assert.match(say(2, true), /stick/)
assert.match(say(1.5, true, 60, true), /Pass/, 'running for a moment is enough')
coach.did('pass')
assert.equal(say(2, true), '')
assert.match(say(0.2, true, 20), /Shoot/)
for (const lesson of lessons) coach.did(lesson)
assert.equal(say(1, true), ready)
assert.equal(say(5, true), '')
assert.equal(ended, 1)
assert.equal(coach.on, false)
coach.did('move')
assert.equal(say(1, true), '', 'finished tips stay away')

const off = new Coach(false, () => ended++)
off.begin()
assert.equal(off.step(h, 'keys', true, 10, true), '')
off.stop()
assert.equal(ended, 1)
console.log('First-match tips passed')

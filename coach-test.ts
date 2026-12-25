// The first-match tips say one thing at a time, fit the moment, and go away for good.
import assert from 'node:assert/strict'
import { Coach, lessons, nextLesson, ready } from './src/coach'
import { dressed, howToTake, keyBar, setPiece } from './src/hints'

assert.equal(nextLesson(new Set(), true, 80), 'move')
assert.equal(nextLesson(new Set(['move']), true, 80), 'pass')
assert.equal(nextLesson(new Set(['move', 'pass']), true, 80), null, 'nobody is told to shoot from his own half')
assert.equal(nextLesson(new Set(['move', 'pass']), true, 20), 'shoot')
assert.equal(nextLesson(new Set(), false, 80), 'tackle')
assert.equal(nextLesson(new Set(), true, 12), 'shoot', 'in front of goal nobody is told to pass')
assert.equal(nextLesson(new Set(['move']), true, 28), 'pass')
assert.equal(nextLesson(new Set(['move']), true, 28, 'shoot'), 'shoot', 'the line does not flicker at the edge of the area')
assert.equal(nextLesson(new Set(['shoot']), true, 12), 'move', 'he has shot already')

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

// He pressed the button at the kick-off, before anything was said about it.
const early = new Coach(true, () => {})
early.begin()
early.did('pass')
early.did('move')
assert.equal(early.step(h, 'keys', true, 60, false), '', 'the pass he has made is not asked for again')
assert.match(early.step(h, 'keys', true, 20, false), /Shoot!/, 'the chance is not kept waiting')
assert.equal(early.lesson, 'shoot')
assert.match(early.step(h, 'keys', false, 80, false), /chase/, 'and it goes with the ball')

// Every button named in a line exists, and every way of playing has its own words for each dead ball.
for (const device of ['touch', 'keys', 'pad'] as const) {
  for (const kind of ['Corner', 'Throw-in', 'Free kick', 'Goal kick', 'Penalty']) {
    assert.ok(setPiece(kind))
    const words = dressed(howToTake(device, kind))
    assert.ok(!words.includes('['), words)
    assert.equal(/<kbd>/.test(words), device === 'keys')
    assert.equal(/class="face"/.test(words), device === 'pad')
  }
  assert.equal(keyBar(device, 'attack', false) === '', device === 'touch')
}
assert.ok(!setPiece('Kick-off'))
assert.match(keyBar('keys', 'attack', false), /↑ ↓ →<\/kbd>Run/)
assert.ok(!keyBar('keys', 'attack', false).includes('Tactics'))
assert.equal(keyBar('keys', 'attack', true).split('<span').length, 4, 'three keys are enough to begin with')

const off = new Coach(false, () => ended++)
off.begin()
assert.equal(off.step(h, 'keys', true, 10, true), '')
off.stop()
assert.equal(ended, 1)
console.log('First-match tips passed')

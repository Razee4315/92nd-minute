import assert from 'node:assert/strict'
import * as T from 'three'
import { Vector3 as V } from 'three'
import { Match, neutral } from './src/match'
import { RestartDial } from './src/aimControls'
import { glovesAt, goalHalf, goalTop, penaltyShot, PenaltyDuel, runUpSeconds, zoneWide, type Dive } from './src/penaltyDuel'
import { createCameraRig, updateCameraRig, type CameraInput } from './src/cameraRig'
import { createEmptyFrame } from './src/replayMotion'

const H = 1 / 60
/** Home or away, first or second half: all four ways the player can be defending. */
const ends: readonly (readonly [boolean, number])[] = [[false, 1], [true, 1], [false, 2], [true, 2]]

function facing(difficulty: number, seed: number, away = false, half = 1, minutes = 4) {
  const m = new Match(minutes, difficulty, '4-3-3', false, away, seed)
  if (half === 2) {
    m.phase = 'interval'
    m.secondHalf()
  }
  m['begin']('Penalty', 1, m.dir(0) > 0 ? 11 : 94, 0)
  assert.ok(m.duel, 'a penalty against the player is a duel')
  return { m, duel: m.duel! }
}
/** Where the kicker is going, as the player sees it. */
const target = (duel: PenaltyDuel): Dive => ({
  side: Math.abs(duel.kick.z) < zoneWide ? 0 : duel.kick.z * duel.d > 0 ? 1 : -1,
  high: duel.kick.y > goalTop / 2,
})
function until(m: Match, stop: () => boolean, seconds = 8, hz = 60) {
  for (let i = 0; i < seconds * hz && !stop(); i++) m.tick(1 / hz, neutral)
  return stop()
}
function result(m: Match, duel: PenaltyDuel, hz = 60) {
  duel.wait > m.timer && (m.timer = duel.wait)
  const saves = m.stats[0].saves
  assert.ok(until(m, () => duel.struck && m.duel !== duel, 8, hz), 'the kick is decided')
  return m.stats[0].saves > saves ? 'save' : m.phase === 'goal' ? 'goal' : 'out'
}

// Left and right on the player's screen, at both ends and in both halves.
for (const [away, half] of ends) {
  for (const aspect of [16 / 9, 812 / 375, 375 / 812, 3 / 4]) {
    const { m, duel } = facing(1, 3, away, half)
    assert.equal(duel.d, m.dir(0))
    assert.equal(duel.goalX, m.dir(0) > 0 ? 0 : 105)
    const view = penaltyShot('save', duel.goalX, duel.d, aspect, { eye: new V(), focus: new V(), fov: 40 })
    const lens = new T.PerspectiveCamera(view.fov, aspect, 0.3, 300)
    lens.position.copy(view.eye)
    lens.lookAt(view.focus)
    lens.updateMatrixWorld()
    const seen = (x: number, y: number, z: number) => new V(x, y, z).project(lens)
    const label = `${away}/${half}/${aspect.toFixed(2)}`
    for (const z of [-goalHalf, goalHalf]) for (const y of [0, goalTop]) {
      const post = seen(duel.goalX, y, z)
      assert.ok(Math.abs(post.x) < 0.93 && Math.abs(post.y) < 0.9, label + ' the whole goal is in view')
    }
    const ball = seen(m.ball.p.x, m.ball.p.y, 0)
    const head = seen(m.holder.pos.x, 1.9, m.holder.pos.z)
    const bar = seen(duel.goalX, goalTop + 0.06, 0)
    assert.ok(ball.y > bar.y && head.y > ball.y && head.y < 0.85 && Math.abs(head.x) < 0.6, label + ' ball and kicker clear of the frame')
    if (aspect !== 375 / 812) continue
    for (const side of [-1, 0, 1] as const) {
      for (const high of [false, true]) {
        const run = facing(1, 3, away, half)
        run.duel.pick(side, high)
        run.m.timer = run.duel.wait
        const keeper = run.m.players[0]
        let far = 0, hands = { z: 0, y: 0 }
        until(run.m, () => {
          if (run.duel.struck && Math.abs(keeper.dive) > far) {
            far = Math.abs(keeper.dive)
            hands = glovesAt(keeper, run.duel.d)
          }
          return run.duel.struck && run.m.duel !== run.duel
        })
        const at = seen(run.duel.goalX, hands.y, hands.z)
        if (side) assert.ok(at.x * side > 0.1, `${label} dives to screen side ${side}, got ${at.x}`)
        else assert.ok(Math.abs(hands.z) < zoneWide, label + ' stays in the middle')
        assert.ok(high ? hands.y > 1.05 : hands.y < 1.2, `${label} ${side} ${high ? 'high' : 'low'} gloves at ${hands.y}`)
      }
    }
  }
}

// Keys step through the zones, a stick points at them, and the choice is open until the strike.
{
  const { m, duel } = facing(1, 5)
  assert.equal(duel.choice, null)
  assert.ok(!duel.nudge('KeyD') && duel.nudge('ArrowLeft'))
  assert.deepEqual(duel.choice, { side: -1, high: false })
  duel.nudge('ArrowUp')
  assert.deepEqual(duel.choice, { side: -1, high: true })
  duel.nudge('ArrowRight')
  assert.deepEqual(duel.choice, { side: 0, high: true })
  duel.nudge('ArrowRight')
  duel.nudge('ArrowRight')
  assert.deepEqual(duel.choice, { side: 1, high: true })
  duel.steer(0.1, 0.1)
  assert.deepEqual(duel.choice, { side: 1, high: true }, 'letting go keeps it')
  duel.steer(-0.9, -0.5)
  assert.deepEqual(duel.choice, { side: -1, high: false })
  duel.steer(-1, 0.05)
  assert.deepEqual(duel.choice, { side: -1, high: false }, 'straight across keeps the height')
  duel.steer(0.05, 1)
  assert.deepEqual(duel.choice, { side: 0, high: true })

  // The other buttons do nothing, and nobody else can be picked.
  for (const action of ['pass', 'lob', 'through', 'shot'] as const) m.press(action)
  m.switchPlayer()
  assert.equal(m.control, 0)
  assert.equal(m.charge, -1)

  const spots = m.players.map((p) => p.pos.clone())
  assert.ok(until(m, () => !!m.pending))
  assert.ok(m.pending!.at - m.time > runUpSeconds - 0.05, 'a run-up long enough to read')
  assert.ok(until(m, () => m.pending!.at - m.time < 0.05))
  for (const p of m.players)
    if (p !== m.holder) assert.ok(p.pos.distanceTo(spots[p.i]) < 1e-6, 'nobody moves before the strike')
  duel.pick(1, false)
  assert.ok(until(m, () => duel.struck))
  assert.deepEqual(duel.dive, { side: 1, high: false }, 'a change during the run-up counts')
  duel.pick(-1, true)
  duel.nudge('ArrowUp')
  assert.deepEqual(duel.choice, { side: 1, high: false }, 'too late once it is struck')
  assert.ok(until(m, () => !m.duel))
  assert.notEqual(m.control, 0, 'an outfield player takes over')
}

// The run-up leans the right way more often than not, more clearly on easier levels.
const honest = [0, 1, 2].map((difficulty) => {
  let right = 0, sided = 0
  for (let i = 0; i < 6000; i++) {
    const duel = new PenaltyDuel(i % 2 ? 1 : -1, difficulty, i * 1.37)
    const { side } = target(duel)
    if (!side) continue
    sided++
    if (duel.hint * duel.d * side > 0) right++
    // The run is towards the side of the hint.
    const from = duel.stance(new V(duel.goalX + duel.d * 11, 0, 0), new V())
    assert.ok(from.z * duel.hint <= 0 && Math.abs(from.z) < 1.8)
  }
  return right / sided
})
assert.ok(honest[0] > honest[1] && honest[1] > honest[2] && honest[2] > 0.56 && honest[0] < 0.9, 'hint ' + honest)

// Many kicks at every end: right guesses mostly save, wrong ones mostly do not.
const kicks = 200
const table: Record<string, number>[] = []
for (const difficulty of [0, 1, 2]) {
  const row: Record<string, number> = {}
  for (const guess of ['right', 'wrong height', 'wrong side', 'none'] as const) {
    let saves = 0, goals = 0, rebounds = 0
    const dives = new Set<string>()
    for (let i = 0; i < kicks; i++) {
      const { m, duel } = facing(difficulty, 1 + i * 0.137, ...ends[i % 4])
      const { side, high } = target(duel)
      if (guess === 'right') duel.pick(side, high)
      if (guess === 'wrong height') duel.pick(side, !high)
      if (guess === 'wrong side') duel.pick((side ? (i % 3 ? -side : 0) : i % 2 ? 1 : -1) as Dive['side'], high)
      const keeper = m.players[0]
      const end = result(m, duel)
      if (guess === 'none') dives.add(duel.dive!.side + '' + duel.dive!.high)
      if (end === 'goal') goals++
      if (end !== 'save') continue
      saves++
      // The picture agrees: the ball was on him when it was stopped.
      const from = m.holder ? 0 : m.ball.p.distanceTo(new V(keeper.pos.x, m.ball.p.y, keeper.pos.z))
      assert.ok(from < 1.75, 'saved out of reach: ' + from)
      if (m.holder) continue
      rebounds++
      assert.ok(m.phase === 'play' && !m.shot && m.lastTouch === 0 && m.ball.v.length() > 5, 'a live rebound')
      assert.ok(m.control > 0 && m.players[m.control].team === 0)
      if (i % 10 === 0) {
        assert.ok(until(m, () => m.holder !== undefined || m.phase !== 'play', 7), 'play goes on')
        assert.equal(m.duel, null)
      }
    }
    row[guess] = Math.round((saves / kicks) * 1000) / 10
    if (guess !== 'none') assert.ok(guess === 'right' ? goals < saves / 2 : goals > saves * 2, guess)
    else assert.equal(dives.size, 6, 'left alone, the keeper goes everywhere')
    if (guess === 'right') assert.ok(rebounds > 0)
  }
  table.push(row)
}
for (const [i, row] of table.entries()) {
  assert.ok(row.right > 65 && row['wrong side'] < 8 && row['wrong height'] < 35 && row['wrong height'] > row['wrong side'])
  assert.ok(row.none > row['wrong side'] && row.none < 45)
  if (i) assert.ok(row.right < table[i - 1].right, 'harder levels save less')
}

// A given kick ends the same way at any frame rate the game steps at.
for (let i = 0; i < 24; i++) {
  const results = [60, 90, 120].map((hz) => {
    const { m, duel } = facing(1, 40 + i)
    const { side, high } = target(duel)
    duel.pick(side, high)
    return result(m, duel, hz)
  })
  assert.equal(new Set(results).size, 1, 'frame rate changed the result: ' + results)
}

// The 90-minute game uses the same duel. Watching the computer, or taking one, does not.
{
  const long = facing(1, 9, false, 1, 90)
  long.duel.pick(0, false)
  assert.ok(['save', 'goal', 'out'].includes(result(long.m, long.duel)))
  const auto = new Match(4, 1, '4-3-3', true)
  auto['begin']('Penalty', 1, 11, 0)
  assert.equal(auto.duel, null)
  const start = auto.holder.pos.clone()
  assert.ok(until(auto, () => !!auto.pending, 1.3), 'AI starts its own penalty without user input')
  const run = auto.pending!.approach
  assert.ok(run && run.duration < 0.7 && run.start.distanceTo(start) < 0.01, 'short AI run-up starts in place')
  assert.ok(until(auto, () => auto.shot && auto.owner < 0, 0.7), 'AI releases without entering a keeper duel')
  assert.equal(auto.duel, null)
  const mine = new Match()
  mine['begin']('Penalty', 0, 94, 0)
  assert.equal(mine.duel, null)
  const { m } = facing(1, 9)
  m['begin']('Throw-in', 1, 40, 34)
  assert.equal(m.duel, null, 'any other restart clears it')
}

// The camera: behind the keeper or the taker, still until the kick is decided, controls to match.
for (const reducedMotion of [false, true]) {
  for (const penalty of ['save', 'score'] as const) {
    for (const [away, half] of ends) {
      const m = new Match(4, 1, '4-3-3', false, away)
      m.half = half
      const d = m.dir(0)
      const goalX = penalty === 'save' ? (d > 0 ? 0 : 105) : d > 0 ? 105 : 0
      const frame = createEmptyFrame(22)
      frame.ball.set(goalX === 0 ? 11 : 94, 0.11, 0)
      frame.owner = penalty === 'save' ? 20 : 9
      frame.time = 10
      const input: CameraInput = {
        frame, angle: 'Broadcast', aspect: 375 / 812, replay: false, reducedMotion, phase: 'restart', restart: 'Penalty',
        live: true, control: 0, charge: -1, aim: 0, keeperAI: false, held: 0, pendingPunt: false, attackDir0: d,
        ownerTeamDir: penalty === 'save' ? -d : d, celebrationRun: new V(), incident: null, penalty,
      }
      const rig = createCameraRig()
      const eye = updateCameraRig(rig, input).eye.clone()
      assert.ok((eye.x - goalX) * d < 0 && Math.abs(eye.z) < 0.01, 'behind the keeper or the taker')
      // Pushing the stick right moves right in the goal as seen: +Z when looking along +X.
      const yaw = rig.inputYaw
      assert.ok(Math.abs(Math.sin(yaw) - d) < 0.01, 'right on the stick is right on the screen')
      input.phase = 'play'
      frame.owner = -1
      frame.shot = true
      for (let i = 0; i < 25; i++) {
        frame.time += H
        frame.ball.x += (goalX - frame.ball.x) * 0.1
        assert.ok(updateCameraRig(rig, input).eye.distanceTo(eye) < 1e-6, 'the view holds through the kick')
      }
      frame.shot = false
      for (let i = 0; i < 90; i++) {
        frame.time += H
        updateCameraRig(rig, input)
      }
      assert.ok(rig.out.eye.distanceTo(eye) > 5 && rig.inputYaw === 0, 'and then returns to the match')
    }
  }
}
// Taking one: a push to the right still carries the aim to the right of the goal in that view.
for (const [away, half] of ends) {
  const m = new Match(4, 1, '4-3-3', false, away)
  m.half = half
  const d = m.dir(0)
  m['begin']('Penalty', 0, d > 0 ? 94 : 11, 0)
  const dial = new RestartDial(m)
  m.manualAim = dial.aim
  for (let i = 0; i < 20; i++) dial.step(H, 1, 0, 0)
  dial.weight(false, 0)
  assert.ok(dial.target.z * d > 0.3 && dial.aim.z * d > 0.02)
}

console.log('Penalty saves in %, ' + kicks + ' kicks each')
for (const [i, row] of table.entries())
  console.log(['Rookie ', 'Regular', 'Pro    '][i], Object.entries(row).map(([k, v]) => k + ' ' + v).join(', '), '| run-up points the right way', Math.round(honest[i] * 100) + '%')
console.log('Penalty duel view, sides, choices, timing, saves and rebounds passed')

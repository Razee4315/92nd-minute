import assert from 'node:assert/strict'
import { Quaternion, Vector3 as V } from 'three'
import { rounds } from './src/league'
import { Match, neutral } from './src/match'
import {
  groundLaunchSpeed, groundPassTime, launchHorizontalSpeed, PASS_ROLL, stepBallPhysics, type SpinState,
} from './src/matchPhysics'
import { R } from './src/play'
import { aimAt, passing, restartRoll, restartVelocity, type RestartAim } from './src/restartStrike'
import { feel, leagueWeather, surfaceOf, weathers, type Surface } from './src/weather'

const H = 1 / 90
const grounds = [false, true]
const spinOf = (roll?: number): SpinState => ({ side: 0, top: 0, rate: 0, roll })
const ballAt = (vx: number, vy = 0, y = R) => ({ p: new V(0, y, 0), v: new V(vx, vy, 0), q: new Quaternion() })

/** How far a side-footed ball runs before it stops. */
function run(surface: Surface, launch = 12) {
  const ball = ballAt(launch)
  const spin = spinOf(launch * PASS_ROLL)
  for (let i = 0; i < 3000 && ball.v.x > 0.02; i++) stepBallPhysics(ball, spin, H, false, surface)
  return ball.p.x
}

{
  // Dry multipliers stay neutral. The bouncing trace includes the new
  // sub-step turf collision. The three launch/roll references are unchanged.
  assert.equal(surfaceOf(false), 'grass')
  assert.equal(surfaceOf(true), 'soil')
  assert.equal(surfaceOf(false, 'sunny'), 'grass')
  assert.equal(surfaceOf(true, 'sunny'), 'soil')
  assert.equal(new Match(2, 1).surface, 'grass')
  for (const surface of ['grass', 'soil'] as const) {
    const { roll, skid, grip, bounce, slide } = feel[surface]
    assert.deepEqual([roll, skid, grip, bounce, slide], [1, 1, 1, 1, 1], surface)
  }
  assert.equal(launchHorizontalSpeed(20, 1.3, true), launchHorizontalSpeed(20, 1.3, true, feel.soil.roll))
  const before = {
    grass: [53.4645803671018, 0.11, 18.891342016634706, 1.7369536393938825, 0, 1.7640180899916973, 14.04296875, 1.9400000000000013, 18.39350761335928],
    soil: [52.76831292589486, 0.11, 18.060960441092746, 1.3459532199073752, 0, 1.4150551854231688, 14.65234375, 2.0200000000000014, 18.39350761335928],
  }
  for (const surface of ['grass', 'soil'] as const) {
    trace(surface).forEach((x, i) => assert.ok(Math.abs(x - before[surface][i]) < 1e-9, `${surface} is unchanged: ${x}`))
    for (const hz of [30, 60, 120, 240]) {
      const [x, y, z] = trace(surface, hz)
      assert.equal(y, R)
      const drift = Math.hypot(x - before[surface][0], z - before[surface][2])
      assert.ok(drift < (hz === 30 ? 0.19 : 0.09), `${surface} at ${hz} Hz, 4 bounces drift ${drift} m`)
    }
  }
}

/** One lofted, bouncing, skidding, curling ball and the pass speeds the match asks for. */
function trace(surface: Surface, hz = 90) {
  const ball = { p: new V(20, 1.4, -3), v: new V(17, 5.5, 4), q: new Quaternion() }
  const spin: SpinState = { side: 6, top: -1.2, rate: 1 }
  let bounces = 0
  for (let i = 0; i < 420 * hz / 90; i++)
    if (stepBallPhysics(ball, spin, 1 / hz, false, surface).bounced) bounces++
  assert.equal(bounces, 4, `same impacts on ${surface} at ${hz} Hz`)
  return [...ball.p.toArray(), ...ball.v.toArray(), groundLaunchSpeed(18, 8, surface),
    groundPassTime(18, 13, surface), launchHorizontalSpeed(20, 1.3, true)]
}

for (const soil of grounds) {
  const [dry, rain, snow] = weathers.map((w) => run(surfaceOf(soil, w.id)))
  console.log(soil ? 'soil ' : 'grass', 'a 12 m/s pass runs', dry.toFixed(1), 'm dry,', rain.toFixed(1), 'in rain,', snow.toFixed(1), 'on snow')
  // Felt at once, but the same game.
  assert.ok(rain > dry * 1.08 && rain < dry * 1.35, `rain runs longer: ${rain} against ${dry}`)
  assert.ok(snow < dry * 0.92 && snow > dry * 0.65, `snow runs shorter: ${snow} against ${dry}`)

  // A driven ball off the boot skids further through the wet.
  const skid = (surface: Surface) => {
    const ball = ballAt(20)
    const spin = spinOf(6)
    while (ball.v.x - spin.roll! > 0.1) stepBallPhysics(ball, spin, H, false, surface)
    return ball.p.x
  }
  assert.ok(skid(surfaceOf(soil, 'rain')) > skid(surfaceOf(soil)) * 1.2, 'a wet pitch lets the ball skid')

  // Snow takes the life out of a bounce.
  const hop = (surface: Surface) => {
    const ball = ballAt(6, -7, 0.3)
    const spin = spinOf(6)
    let top = 0
    for (let i = 0; i < 60; i++) {
      stepBallPhysics(ball, spin, H, false, surface)
      if (ball.v.y > 0) top = Math.max(top, ball.p.y)
      else if (top) break
    }
    return top
  }
  assert.ok(hop(surfaceOf(soil, 'snow')) < hop(surfaceOf(soil)) * 0.8)

  for (const { id } of weathers) {
    const surface = surfaceOf(soil, id)
    for (const distance of [8, 18, 30]) for (const arrive of [7, 10.5]) {
      const launch = groundLaunchSpeed(distance, arrive, surface)
      const ball = ballAt(launch)
      const spin = spinOf(launch * PASS_ROLL)
      let seconds = 0
      while (ball.p.x < distance && seconds < 8) {
        stepBallPhysics(ball, spin, H, false, surface)
        seconds += H
      }
      // Dry ground keeps the slightly short long passes it was tuned with.
      const slack = id === 'sunny' ? (distance > 20 ? 1.2 : 0.35) : 0.1
      assert.ok(Math.abs(ball.v.x - arrive) < slack, `${distance} m on ${surface} arrives at ${ball.v.x}, not ${arrive}`)
      assert.ok(Math.abs(seconds - groundPassTime(distance, launch, surface)) < (id === 'sunny' ? 0.16 : 0.03))
      assert.ok(launch < 28, `no pass needs more than a player has: ${launch} on ${surface}`)
    }

    // The restart guide lands where it was pointed, low and lofted.
    const from = new V(60, R, 0)
    for (const elevation of [0, 28]) for (const range of [14, 26]) {
      const target = new V(60 + range, R, 0)
      const aim = { x: 1, z: 0, elevation, speed: 60 } as RestartAim
      aimAt(aim, from, target, false, surface, 110)
      if (elevation === 0) {
        const past = passing(aim, from, range, surface, new V())
        const stopped = { p: from.clone(), v: restartVelocity(aim), q: new Quaternion() }
        const spin = spinOf(restartRoll(stopped.v))
        while (stopped.p.x < target.x && stopped.v.x > 0.2) stepBallPhysics(stopped, spin, H, false, surface)
        assert.ok(past.x >= target.x - 0.2 && Math.abs(stopped.v.x - 6.5) < 0.6, `short restart on ${surface}: ${stopped.v.x}`)
      } else {
        const ball = { p: from.clone(), v: restartVelocity(aim), q: new Quaternion() }
        const spin = spinOf(restartRoll(ball.v))
        let landed = false
        for (let i = 0; i < 500 && !landed; i++) landed = stepBallPhysics(ball, spin, H, false, surface).bounced
        assert.ok(Math.abs(ball.p.x - target.x) < 0.6, `lofted restart on ${surface} lands at ${ball.p.x}, not ${target.x}`)
      }
    }
  }
}

/** A through ball in the match itself: how fast it still is after its first 16 metres. */
function throughBall(surface: Surface) {
  const distance = 16
  const duration = distance / 14.6
  const launch = launchHorizontalSpeed(distance, duration, true, feel[surface].roll)
  const ball = ballAt(launch)
  const spin = spinOf(launch * 0.94)
  let seconds = 0
  while (ball.p.x < distance) {
    stepBallPhysics(ball, spin, H, false, surface)
    seconds += H
  }
  return seconds / duration
}
for (const soil of grounds) {
  const dry = throughBall(surfaceOf(soil))
  for (const { id } of weathers) {
    const late = throughBall(surfaceOf(soil, id))
    assert.ok(Math.abs(late - dry) < 0.03, `through ball timing on ${surfaceOf(soil, id)}: ${late} against ${dry}`)
  }
}

/** One of ours alone with the ball and everybody else parked out of reach. */
function alone(surface: Surface) {
  const m = new Match()
  m.surface = surface
  m.phase = 'play'
  m.time = 2
  m.owner = m.control = m.lastTouch = 9
  for (const p of m.players) {
    p.pos.set(p.team ? 100 : 6, 0, p.i * 2.6 - 28)
    if (p.team) p.stun = 1e9
  }
  m.active.pos.set(40, 0, 0)
  m.active.face.set(1, 0, 0)
  m.active.vel.setScalar(0)
  m.ball.p.set(40.5, R, 0)
  return m
}

/** Metres covered by one slide tackle in the middle of a match. */
function slide(surface: Surface) {
  const m = alone(surface)
  m.owner = m.target = -1
  m.ball.p.set(2, R, 30)
  const p = m.active
  p.vel.set(7, 0, 0)
  m['challenge'](p, true, new V(1, 0, 0))
  while (p.slide > 0) m['slideStep'](p, 1 / 120)
  return p.pos.x - 40
}
for (const soil of grounds) {
  const [dry, rain, snow] = weathers.map((w) => slide(surfaceOf(soil, w.id)))
  console.log(soil ? 'soil ' : 'grass', 'a slide carries', dry.toFixed(2), 'm dry,', rain.toFixed(2), 'in rain,', snow.toFixed(2), 'on snow')
  assert.ok(rain > dry * 1.1 && rain < dry * 1.3)
  assert.equal(snow, dry)
}

/** A pass played in the match itself: the pace of the ball when it reaches the teammate. */
function matchPass(surface: Surface) {
  const m = alone(surface)
  m.players[6].pos.set(58, 0, 0)
  m.press('pass', { ...neutral, x: 1 })
  let pace = 0
  for (let i = 0; i < 400 && m.owner !== 6; i++) {
    if (!m.holder && !m.pending) pace = m.ball.v.length()
    m.tick(1 / 120, neutral)
  }
  assert.equal(m.owner, 6, 'the pass is received on ' + surface)
  return pace
}
for (const soil of grounds) {
  const dry = matchPass(surfaceOf(soil))
  for (const { id } of weathers) {
    const pace = matchPass(surfaceOf(soil, id))
    assert.ok(pace > 7 && Math.abs(pace - dry) < 0.35, `match pass on ${surfaceOf(soil, id)} arrives at ${pace}, dry ${dry}`)
  }
}

{
  // Whole matches still run in the wet and the cold, and the teams still find each other.
  let passes = 0, completed = 0
  for (const surface of ['wet soil', 'wet grass', 'snowy soil', 'snowy grass'] as const) {
    const m = new Match(2, 1, '4-3-3', true)
    m.surface = surface
    for (let i = 0; i < 60 * 200 && m.phase !== 'full'; i++) {
      m.tick(1 / 60, neutral)
      if (!Number.isFinite(m.ball.p.x + m.ball.p.y + m.ball.p.z)) assert.fail('the ball left the world on ' + surface)
    }
    passes += m.stats[0].passes + m.stats[1].passes
    completed += m.stats[0].completed + m.stats[1].completed
  }
  console.log('four AI matches in rain and snow,', passes, 'passes,', Math.round((100 * completed) / passes) + '% complete')
  assert.ok(passes > 20 && completed / passes > 0.55, `${completed} of ${passes}`)
}

{
  // League weather is part of the fixture: the same after a reload, mostly dry, sometimes not.
  const seen = { sunny: 0, rain: 0, snow: 0 }
  for (let seed = 0; seed < 2000; seed++) for (let round = 0; round < rounds; round++) {
    const sky = leagueWeather(seed * 2654435, round)
    assert.equal(sky, leagueWeather(seed * 2654435, round))
    seen[sky]++
  }
  const total = 2000 * rounds
  assert.ok(seen.sunny / total > 0.6 && seen.sunny / total < 0.76, JSON.stringify(seen))
  assert.ok(seen.rain / total > 0.12 && seen.snow / total > 0.08, JSON.stringify(seen))
  assert.ok(leagueWeather(0xffffffff, 4) && leagueWeather(0, 0))
}
console.log('Weather passed')

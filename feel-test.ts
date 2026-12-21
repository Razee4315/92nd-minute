import assert from 'node:assert/strict'
import { Quaternion, Vector3 as V } from 'three'
import { Match, neutral } from './src/match'
import { R } from './src/play'
import { clearSpin, groundLaunchSpeed, PASS_ROLL, stepBallPhysics, type SpinState } from './src/matchPhysics'
import { RestartDial } from './src/aimControls'
import { restartRoll, restartVelocity } from './src/restartStrike'

const H = 1 / 60
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const yaw = (v: V) => Math.atan2(v.z, v.x)

/** One of ours alone with the ball, everybody else parked out of reach. */
function alone(x = 40, z = 0, i = 9) {
  const m = new Match()
  m.phase = 'play'
  m.time = 2
  m.owner = m.control = m.lastTouch = i
  for (const p of m.players) {
    p.pos.set(p.team ? 100 : 6, 0, p.i * 2.6 - 28)
    if (p.team) p.stun = 1e9
  }
  m.players[i].pos.set(x, 0, z)
  m.players[i].face.set(1, 0, 0)
  m.players[i].vel.setScalar(0)
  m.ball.p.set(x + 0.5, R, z)
  return m
}

// Movement answers at once, gathers pace like a body, and turns through a curve.
{
  const m = alone()
  const p = m.players[9]
  const right = { ...neutral, x: 1, sprint: true }
  for (let i = 0; i < 4; i++) m.tick(H, right)
  assert.ok(p.vel.x > 0.3, 'Four frames in, he is moving')
  const half = () => { for (let i = 0; i < 30; i++) m.tick(H, right); return p.vel.length() }
  const first = half(), second = half(), third = half()
  assert.ok(first > 5 && second > first && second - first > third - second, 'Acceleration tapers toward top speed')

  let lastYaw = yaw(p.face), lastRate = 0, turned = 0, sharpest = 0
  const down = { ...neutral, z: 1, sprint: true }
  for (let i = 0; i < 60; i++) {
    m.tick(H, down)
    const now = yaw(p.face), rate = wrap(now - lastYaw) / H
    sharpest = Math.max(sharpest, Math.abs(rate - lastRate) / H)
    if (i === 5) turned = Math.abs(wrap(now))
    lastYaw = now
    lastRate = rate
  }
  assert.ok(turned > 0.05, 'The hips start round straight away')
  assert.ok(sharpest < 260, 'Yaw never snaps, got ' + sharpest)
  assert.ok(p.vel.z > 6 && Math.abs(p.vel.x) < 1.2, 'and the run comes round')
}

// Stick deflection is a continuous pace.
{
  const pace = (tilt: number) => {
    const m = alone()
    for (let i = 0; i < 90; i++) m.tick(H, { ...neutral, x: tilt, analog: true })
    return m.players[9].vel.length()
  }
  const paces = [0.25, 0.5, 0.75, 1].map(pace)
  for (let i = 1; i < 4; i++) assert.ok(paces[i] > paces[i - 1] + 0.7, 'pace by deflection ' + paces)
  assert.ok(paces[0] < 2.2, 'a light touch walks')
}

// The dribbled ball is struck, rolls free and is struck again; further ahead at a sprint.
{
  const run = (sprint: boolean) => {
    const m = alone(20)
    let touches = 0, last = m.touchAt, far = 0, owned = true
    for (let i = 0; i < 240; i++) {
      m.tick(H, { ...neutral, x: 1, sprint })
      if (m.touchAt !== last) touches++
      last = m.touchAt
      if (i > 60) far = Math.max(far, Math.hypot(m.ball.p.x - m.players[9].pos.x, m.ball.p.z - m.players[9].pos.z))
      owned &&= m.owner === 9
    }
    assert.ok(owned, 'the ball stays his')
    return { touches, far }
  }
  const jog = run(false), sprint = run(true)
  assert.ok(jog.touches >= 3 && jog.touches < 24, 'separate touches, not a tether: ' + jog.touches)
  assert.ok(sprint.far > jog.far + 0.25 && sprint.far < 2, `longer touches at pace: ${jog.far} then ${sprint.far}`)
}

// A struck ball skids before it rolls, and its spin catches up with its travel.
{
  const ball = { p: new V(0, R, 0), v: new V(16, 0, 0), q: new Quaternion() }
  const spin: SpinState = { side: 0, top: 0, rate: 0, roll: 0 }
  stepBallPhysics(ball, spin, H)
  const skid = (16 - ball.v.x) / H
  while (Math.abs(ball.v.x - spin.roll!) > 0.05) stepBallPhysics(ball, spin, H)
  const before = ball.v.x
  assert.ok(before > 7.5 && before < 11, 'it settles into a roll with half its pace left, ' + before)
  stepBallPhysics(ball, spin, H)
  assert.ok(skid > ((before - ball.v.x) / H) * 1.6, 'skidding costs more than rolling')
  for (const surface of ['grass', 'soil'] as const) {
    const pass = { p: new V(0, R, 0), v: new V(groundLaunchSpeed(18, 8, surface), 0, 0), q: new Quaternion() }
    clearSpin(spin)
    spin.roll = pass.v.x * PASS_ROLL
    while (pass.p.x < 18) stepBallPhysics(pass, spin, H, false, surface)
    assert.ok(Math.abs(pass.v.x - 8) < 0.35, `a pass arrives at the weight asked for on ${surface}: ${pass.v.x}`)
  }
}

// A curling cross keeps bending one way even as its line swings past square.
{
  const ball = { p: new V(100, R, 30), v: new V(1.2, 9, -20), q: new Quaternion() }
  const spin: SpinState = { side: 7, top: 0, rate: 1 }
  let way = 0
  for (let i = 0; i < 70; i++) {
    const heading = Math.atan2(ball.v.z, ball.v.x)
    stepBallPhysics(ball, spin, H)
    const bend = Math.sign(wrap(Math.atan2(ball.v.z, ball.v.x) - heading))
    if (way) assert.equal(bend, way, 'the curl never flips')
    way = bend
  }
}

// A pass ordered while the first is still on its way is played on arrival.
{
  const m = alone(42)
  m.players[6].pos.set(54, 0, 0)
  m.players[7].pos.set(56, 0, 13)
  m.press('pass', { ...neutral, x: 1 })
  for (let i = 0; i < 30; i++) m.tick(H, neutral)
  m.press('pass', { ...neutral, z: 1 })
  let second = -1, received = false
  for (let i = 0; i < 100 && second < 0; i++) {
    m.tick(H, neutral)
    received ||= m.owner === 6
    if (received && m.owner !== 6 && m.lastTouch === 6) second = i
  }
  assert.ok(second > 0, 'the queued pass is played')
  assert.ok(m.ball.v.z > 5, 'in the direction that was asked for')
}

// The receiver steps to meet the ball rather than waiting on it.
{
  const m = alone(40)
  m.players[6].pos.set(54, 0, 0)
  m.press('pass', { ...neutral, x: 1 })
  for (let i = 0; i < 90 && m.owner !== 6; i++) m.tick(H, neutral)
  assert.equal(m.owner, 6)
  assert.ok(m.players[6].pos.x < 53.6, 'he came to it, ' + m.players[6].pos.x)
}

// Tap to finish, hold to choose the power, drag to choose the corner.
{
  const shoot = (held: number, place?: [number, number]) => {
    const m = alone(90, 3)
    m.press('shot', neutral)
    if (place) m.placeShot(...place)
    for (let i = 0; i < held; i++) m.tick(H, neutral)
    m.release()
    while (m.pending) m.tick(H, neutral)
    const speed = m.ball.v.length(), aim = m.aim
    while (m.ball.p.x < 104.9 && m.ball.v.x > 2) m.tick(H / 2, neutral)
    return { speed, aim, z: m.ball.p.z, y: m.ball.p.y }
  }
  const tap = shoot(3), full = shoot(40)
  assert.ok(tap.speed > 18, 'a tap is still a proper finish: ' + tap.speed)
  assert.ok(Math.abs(tap.aim) > 2, 'away from the middle')
  assert.ok(full.speed > tap.speed + 3)
  for (const [z, y] of [[-2.9, 0.4], [2.9, 0.4], [-2.9, 2]] as [number, number][]) {
    const hit = shoot(24, [z, y])
    assert.ok(Math.abs(hit.z - z) < 0.45 && Math.abs(hit.y - y) < 0.5, `placed ${z},${y} went ${hit.z},${hit.y}`)
  }
}

// A tap answers at once; a full shot or a driven pass has time for a real backswing.
{
  const delay = (action: 'shot' | 'pass', held: number, power = 0.65) => {
    const m = alone(85, 2)
    m.players[6].pos.set(96, 0, 8)
    for (let i = 0; i < 40; i++) m.tick(H, { ...neutral, x: 0.6, analog: true })
    m.press(action, { ...neutral, x: 1 }, 'normal', power)
    for (let i = 0; i < held; i++) m.tick(H, { ...neutral, x: 1 })
    if (action === 'shot') m.release()
    const from = m.time, before = m.strikeAt
    while (m.strikeAt === before && m.time < from + 1) m.tick(H / 4, neutral)
    return m.time - from
  }
  const tap = delay('shot', 2), full = delay('shot', 40)
  assert.ok(tap < 0.155, 'tapped shot leaves in ' + tap)
  assert.ok(full > 0.185 && full < 0.21, 'full shot winds up for ' + full)
  const quick = delay('pass', 0), firm = delay('pass', 0, 1)
  assert.ok(quick < 0.12 && firm > 0.14 && firm < 0.16, `passes leave in ${quick} and ${firm}`)
}

// Balance and pressure show up in the reticle before the shot is taken.
{
  const m = alone(85)
  m.press('shot', neutral)
  const still = m.shotSpread
  m.players[13].pos.set(85.6, 0, 0.5)
  m.players[9].vel.set(5, 0, 6)
  assert.ok(m.shotSpread > still * 2.5, `${still} grows to ${m.shotSpread}`)
}

// A tackle pressed a stride early waits for the ball; from the front it wins it, from behind it cannot.
{
  const tackle = (front: boolean, distance: number) => {
    const m = alone(20)
    const carrier = m.players[17], me = m.players[9]
    carrier.stun = 0
    carrier.pos.set(60, 0, 0)
    carrier.face.set(-1, 0, 0)
    m.owner = m.lastTouch = 17
    m.possession = 1
    m.ball.p.set(59.4, R, 0)
    const side = front ? -1 : 1
    me.pos.set(60 + side * distance, 0, 0)
    me.face.set(-side, 0, 0)
    m.switchTime = 9
    m.press('shot', { ...neutral, x: -side })
    let felt = m.impactAt > 0
    for (let i = 0; i < 30 && m.owner === 17; i++) {
      m['nextAI'] = 1e9
      m.control = 9
      m.tick(H, { ...neutral, x: -side })
      felt ||= m.impactAt > 0
    }
    return m.owner !== 17 && felt
  }
  assert.ok(tackle(true, 1.4) && tackle(true, 2.2) && tackle(true, 3.4), 'won from the front')
  assert.ok(!tackle(false, 1), 'not through his back')
}

// Dead balls: choose a place and the kick is worked out to reach it, whatever the curl.
{
  const setUp = (kind: 'Corner' | 'Free kick' | 'Penalty' | 'Goal kick' | 'Throw-in', x: number, z: number) => {
    const m = new Match()
    m['begin'](kind, 0, x, z)
    m.tick(H, neutral)
    const dial = new RestartDial(m)
    m.manualAim = dial.aim
    return { m, dial }
  }
  const flight = (m: Match, dial: RestartDial, stop: (p: V) => boolean) => {
    const v = restartVelocity(dial.aim)
    const ball = { p: m.ball.p.clone(), v, q: new Quaternion() }
    const spin: SpinState = { side: dial.aim.curve ?? 0, top: dial.aim.dip ?? 0, rate: 1, roll: restartRoll(v) }
    for (let i = 0; i < 700 && !stop(ball.p); i++) stepBallPhysics(ball, spin, 1 / 120)
    return ball.p
  }
  for (const curl of [-0.8, 0, 0.8]) {
    const { m, dial } = setUp('Free kick', 82, 6)
    dial.place(new V(105, 1.9, -2.8), true)
    dial.bend(curl)
    dial.weight(false, 0)
    const hit = flight(m, dial, (p) => p.x >= 105)
    assert.ok(Math.hypot(hit.z + 2.8, hit.y - 1.9) < 0.3, `curl ${curl} still finds the corner: ${hit.z},${hit.y}`)
  }
  for (const [x, z] of [[97, -4], [93, 6], [99, 1]]) {
    const { m, dial } = setUp('Corner', 104.8, 33.7)
    dial.place(new V(x, 0, z), false)
    dial.weight(false, 0)
    let rose = false
    const down = flight(m, dial, (p) => ((rose ||= p.y > 1), rose && p.y < R + 0.05))
    assert.ok(Math.hypot(down.x - x, down.z - z) < 0.7, `corner lands on ${x},${z}: ${down.x},${down.z}`)
  }
  // Pass plays along the ground to the same place, and holding does not move the target.
  const { m, dial } = setUp('Goal kick', 5.5, 4)
  dial.place(new V(30, 0, -12), false)
  dial.weight(false, 0)
  const lofted = dial.aim.elevation
  dial.weight(false, 1.2)
  assert.ok(dial.aim.elevation < lofted - 8, 'held kicks are flatter')
  assert.deepEqual(dial.target.toArray(), [30, 0, -12])
  dial.weight(true, 0)
  assert.equal(dial.aim.elevation, 0)
  assert.ok(Math.abs(yaw(new V(dial.aim.x, 0, dial.aim.z)) - Math.atan2(-16, 24.5)) < 0.03)
  // The sliders have the last word.
  dial.tune(22, 80)
  dial.weight(false, 1)
  assert.deepEqual([dial.aim.elevation, dial.aim.speed], [22, 80])
  assert.equal(m.manualAim, dial.aim)
}

// A header is one contact. In a crowded box the ball leaves before anyone else can head it.
{
  let headers = 0
  for (const side of [33.7, -33.7]) for (let wait = 40; wait < 72; wait += 2) {
    const m = new Match()
    m['begin']('Corner', 0, 104.8, side)
    const dial = new RestartDial(m)
    m.manualAim = dial.aim
    for (let i = 0; i < wait; i++) {
      dial.step(H, 0, 0, 0)
      dial.weight(false, 0)
      m.tick(H, neutral)
    }
    dial.weight(false, wait % 4 ? 0.5 : 1.1)
    m.press('lob', neutral)
    let last = -99
    for (let i = 0; i < 300; i++) {
      m.tickSounds.length = 0
      m.tick(H, neutral)
      const heard = m.tickSounds.filter((sound) => sound === 'header').length
      if (!heard) continue
      assert.ok(heard === 1 && i - last > 10, `headers ${i - last} ticks apart`)
      last = i
      headers++
    }
  }
  assert.ok(headers > 10, 'the box is contested: ' + headers)
}

// Whole matches stay smooth: nobody's heading snaps, and nobody vibrates on the spot.
{
  const m = new Match()
  m.auto = true
  const before = m.players.map((p) => ({ yaw: yaw(p.face), rate: 0 }))
  let snaps = 0, flips = 0, n = 0
  for (let i = 0; i < 60 * 70; i++) {
    if (m.phase === 'goal') m.resumeGoal()
    if (m.phase === 'interval') m.secondHalf()
    const phase = m.phase, owner = m.owner
    m.tick(H)
    for (const p of m.players) {
      const was = before[p.i], now = yaw(p.face), rate = wrap(now - was.yaw)
      if (phase === 'play' && m.phase === 'play' && owner === m.owner) {
        n++
        if (Math.abs(rate) > 0.33) snaps++
        if (rate * was.rate < 0 && Math.abs(rate - was.rate) > 0.07) flips++
      }
      was.yaw = now
      was.rate = rate
    }
  }
  assert.ok(n > 20000, "enough open play to judge: " + n)
  assert.ok(snaps / n < 0.0004, 'heading snaps per tick ' + snaps / n)
  assert.ok(flips / n < 0.0015, 'heading jitter per tick ' + flips / n)
}

console.log('Weighted movement, analogue pace, struck dribbling, skid and roll, buffered passes, placed shots, tackles and dead-ball targets passed')

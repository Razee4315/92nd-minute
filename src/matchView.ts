import * as T from 'three'
import { Vector3 as V } from 'three'
import { squad, byNumber, gameBall, screen, referee, showCard } from './arena'
import { scene, moveLights, camera, mesh, box } from './stage'
import { net } from './stadium'
import { render, quality } from './lens'
import { indicators, liveTrail } from './indicators'
import { clamp, smooth, R } from './play'
import { booking, type Match, type Input } from './match'
import type { LivePose } from './liveMotion'
import { slideSpray } from './slideSpray'
import { cutGrass } from './grass'

const opposite = net.clone()
opposite.position.x = 105
opposite.scale.x = -1
scene.add(opposite)
for (const z of [-3.74, 3.74]) box(-2.16, 1.44, z, 0.055, 2.88, 0.055, 0x8b99ad)
const spot = mesh(
  new T.RingGeometry(0.96, 1.04, 48),
  new T.MeshBasicMaterial({
    color: 0xf6faff,
    transparent: true,
    opacity: 0.82,
    side: T.DoubleSide,
    depthWrite: false,
  }),
)
spot.rotation.x = -Math.PI / 2
const grass = cutGrass()
const noMotion = matchMedia('(prefers-reduced-motion: reduce)')
const pitch = new V(52.5, 0, 0),
  focus = new V(),
  temp = new V()
const frustum = new T.Frustum(),
  projection = new T.Matrix4(),
  boxTest = new T.Sphere(new V(), 2.85)
const cap = T.MathUtils.clamp
const zero = new V()
export function resetPitchEffects() {
  spot.visible = false
  slideSpray()
  grass()
}
function emptyFrame(count: number) {
  return {
    time: 0,
    goal: -1,
    scorer: -1,
    side: 1,
    owner: -1,
    shot: false,
    trailAge: 0,
    official: { at: new V(), heading: 0, pace: 0, cycle: 0 },
    hit: new V(),
    ball: new V(),
    spin: new T.Quaternion(),
    velocity: new V(),
    runners: Array.from({ length: count }, () => ({
      number: 0,
      at: new V(),
      heading: 0,
      pace: 0,
      cycle: 0,
      bank: 0,
      dive: 0,
      height: 0,
      kicking: 0,
      throwing: 0,
      distribute: 0,
      recovery: 0,
      tackle: 0,
      slide: 0,
      fall: 0,
      holding: false,
      sentOff: false,
      wall: false,
    })),
  }
}
export type Frame = ReturnType<typeof emptyFrame>
// Keep the live buffer separate from any frames currently owned by a replay.
export function capture(m: Match, frame = emptyFrame(m.players.length)) {
  frame.time = m.time
  frame.goal = m.phase === 'goal' ? m.timer : -1
  frame.scorer = m.scoredBy
  frame.side = m.goalSide
  frame.owner = m.owner
  frame.shot = m.shot
  frame.trailAge = m.trailAge
  frame.hit.copy(m.hit)
  frame.ball.copy(m.ball.p)
  frame.spin.copy(m.ball.q)
  frame.velocity.copy(m.ball.v)
  const ref = m.referee
  frame.official.at.copy(ref.pos)
  frame.official.heading = Math.atan2(ref.face.x, ref.face.z)
  frame.official.pace = ref.vel.length()
  frame.official.cycle = ref.cycle
  for (const p of m.players) {
    const r = frame.runners[p.i]
    r.number = p.number
    r.at.copy(p.pos)
    r.heading = Math.atan2(p.face.x, p.face.z)
    r.pace = p.vel.length()
    r.cycle = p.cycle
    r.bank = p.bank
    r.dive = p.dive
    r.height = p.height
    r.kicking = m.time - p.kick
    r.throwing =
      m.phase === 'restart' && m.restart === 'Throw-in' && p === m.holder
        ? -0.3
        : m.time - p.throwing
    r.distribute = m.time - p.distribute
    r.recovery = p.recovery
    const wallTime = m.time - m.wallJump - (p.i % 3) * 0.023
    r.tackle = p.wall
      ? Math.max(0, 1 - Math.abs(wallTime - 0.086) / 0.13) +
        0.58 * Math.max(0, 1 - Math.abs(wallTime - 0.63) / 0.12)
      : p.tackle * 0.7
    r.slide = p.slide
    r.fall = p.fall
    r.holding = p.holding
    r.wall = p.wall
    r.sentOff = p.sentOff && m.incident?.offender !== p.i
  }
  return frame
}
const angleDelta = (d: number) => Math.atan2(Math.sin(d), Math.cos(d))
export function interpolate(a: Frame, b: Frame, t: number) {
  const u = clamp((t - a.time) / Math.max(0.00001, b.time - a.time)),
    lerp = (x: number, y: number) => T.MathUtils.lerp(x, y, u)
  return {
    ...a,
    time: t,
    goal: a.goal < 0 ? -1 : lerp(a.goal, b.goal),
    ball: a.ball.clone().lerp(b.ball, u),
    velocity: a.velocity.clone().lerp(b.velocity, u),
    official: {
      at: a.official.at.clone().lerp(b.official.at, u),
      heading: a.official.heading + u * angleDelta(b.official.heading - a.official.heading),
      pace: lerp(a.official.pace, b.official.pace),
      cycle: lerp(a.official.cycle, b.official.cycle),
    },
    spin: a.spin.clone().slerp(b.spin, u),
    runners: a.runners.map((p, i) => {
      const q = b.runners[i],
        delta = q.heading - p.heading
      return {
        ...p,
        at: p.at.clone().lerp(q.at, u),
        heading: p.heading + angleDelta(delta) * u,
        pace: lerp(p.pace, q.pace),
        cycle: lerp(p.cycle, q.cycle),
        dive: lerp(p.dive, q.dive),
        height: lerp(p.height, q.height),
        bank: lerp(p.bank, q.bank),
        slide: p.slide > 0 ? lerp(p.slide, q.slide) : 0,
        fall: lerp(p.fall, q.fall),
        tackle: lerp(p.tackle, q.tackle),
        throwing:
          Math.abs(p.throwing - q.throwing) < 0.15 ? lerp(p.throwing, q.throwing) : p.throwing,
        distribute:
          Math.abs(p.distribute - q.distribute) < 0.15
            ? lerp(p.distribute, q.distribute)
            : p.distribute,
        recovery: p.recovery >= 0 && q.recovery >= 0 ? lerp(p.recovery, q.recovery) : p.recovery,
        kicking: Math.abs(p.kicking - q.kicking) < 0.15 ? lerp(p.kicking, q.kicking) : p.kicking,
      }
    }),
  }
}
export type Angle = 'Broadcast' | 'Close' | 'Wide'
let prior = '',
  restartAt = -Infinity,
  lastTime = 0
function frameCamera(at: V) {
  camera.lookAt(at)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  frustum.setFromProjectionMatrix(
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}
export function drawMatch(m: Match, s: Frame, angle: Angle, input: Input, replay = false) {
  const { ball, time, goal } = s
  const portrait = clamp((1.3 - camera.aspect) / 0.82)
  const celebrate = goal > 0.56 && !replay && !noMotion.matches
  const foul = !replay ? m.incident : null
  const save =
    !replay &&
    !noMotion.matches &&
    angle !== 'Wide' &&
    m.phase === 'play' &&
    m.keeperAI &&
    m.held > 0.12 &&
    (m.holder.holding || m.pending?.punt)
  const mode = foul ? 'foul' : celebrate ? 'goal' : replay ? 'replay' : save ? 'save' : angle
  const step = cap(time - lastTime, 0, 0.12)
  lastTime = time
  const eye = camera.position
  const hero = s.runners[s.scorer]
  if (foul && !noMotion.matches) {
    const a = s.runners[foul.offender].at
    const b = s.runners[foul.victim].at
    const ref = s.official.at
    if (foul.card && foul.age >= booking.approach) {
      // Look across the line between the referee and the offender.
      temp.copy(a).sub(ref).setY(0)
      const distance = temp.length()
      temp.normalize()
      const close = smooth((foul.age - booking.approach) / 0.76)
      focus.lerpVectors(ref, a, 0.48).setY(1.03 + close * 0.18)
      camera.fov = 33 + portrait * 15
      const halfWidth = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect
      const reach = Math.max(6.4 - close * 1.75, (distance / 2 + 0.79) / halfWidth)
      const side = (b.x - a.x) * temp.z - (b.z - a.z) * temp.x > 0 ? -1 : 1
      const offset = reach * (0.55 + close * 0.1)
      eye.set(
        focus.x + side * temp.z * reach + temp.x * offset,
        1.58,
        focus.z - side * temp.x * reach + temp.z * offset,
      )
    } else {
      // Show the landing broadside, with space beyond the victim's hands.
      const facing = s.runners[foul.victim].heading
      const x = Math.sin(facing),
        z = Math.cos(facing)
      const push = smooth(foul.age / booking.approach)
      const reach = 5.2 - 1.1 * push + portrait * 3
      focus.lerpVectors(a, b, 0.63).setY(0.84 - 0.25 * push)
      eye.set(focus.x + z * reach + x * 0.94, 1.64 - 0.35 * push, focus.z - x * reach + z * 0.94)
      camera.fov = 31 + portrait * 20
    }
  } else if (celebrate) {
    const reach = 5.95 + 0.62 * smooth((goal - 1) / 2)
    eye.copy(hero.at).addScaledVector(m.celebrationRun, reach).setY(1.32)
    focus.copy(hero.at).setY(1.03)
    camera.fov = 26 + portrait * 16
  } else if (save) {
    // Follow a secured catch until release, leaving room for a running punt.
    const keeper = s.runners[s.owner]
    const d = m.dir(m.holder.team)
    const pull = smooth((m.held - 0.65) / 1.1)
    const reach = 4.4 + portrait * 1.65 + pull * 1.45
    const z = keeper.at.z > 8 ? -1 : 1
    focus.lerpVectors(keeper.at, ball, 0.42).setY(0.76 + 0.23 * smooth(ball.y))
    eye.set(keeper.at.x + d * reach * 0.74, 1.57 + pull * 0.42, keeper.at.z + reach * z * 0.72)
    camera.fov = 31 + portrait * 15
  } else if (replay) {
    // Track from the far touchline. Keep the shot and the goalkeeper together.
    const side = s.side
    const distance = Math.abs(ball.x - (side === 1 ? 105 : 0))
    const near = 1 - smooth((distance - 4) / 15)
    eye.set(ball.x - side * (4 + 5 * near), 3.5 + near * 1.3, -11 + ball.z * 0.59 - portrait * 8)
    if (eye.z > ball.z - 7) eye.z = ball.z - 7
    focus.copy(ball)
    focus.y = Math.max(0.88, ball.y)
    camera.fov = 34 + portrait * 20
  } else {
    const scale = angle === 'Close' ? 0.91 : angle === 'Wide' ? 1.48 : 1.195
    // Follow the carrier's momentum instead of the ball's back-and-forth foot touches.
    const vx = s.owner >= 0 ? m.players[s.owner].vel.x : s.velocity.x
    const lookAhead =
      (1 - portrait * 0.42) *
      (cap(vx * 0.24, -4.7, 4.7) + (s.owner >= 0 ? m.dir(m.players[s.owner].team) * 2.64 : 0))
    const target = temp.set(cap(ball.x + lookAhead, 5.5, 99.5), 0, cap(ball.z, -31.5, 31.5))
    if (m.live && s.owner !== m.control) {
      const active = s.runners[m.control].at
      target.x += cap((active.x - target.x) * 0.22, -2.2, 2.2)
      target.z += cap((active.z - target.z) * 0.21, -2.1, 2.1)
    }
    if (prior !== mode || m.phase === 'restart' || pitch.distanceTo(target) > 20) pitch.copy(target)
    else pitch.lerp(target, 1 - Math.exp(-step * (s.shot ? 10 : 5.9)))
    const zoom = scale * (1 + 0.34 * portrait)
    eye.set(pitch.x + (52.5 - pitch.x) * 0.072, 17.7 * zoom, pitch.z + 19.6 * zoom)
    focus.set(pitch.x, 0.2, pitch.z - 1.4)
    camera.fov = 38.5 + portrait * 15
  }
  if (prior === 'foul' && !foul && m.phase === 'restart') restartAt = time
  if (time < restartAt || m.phase !== 'restart') restartAt = -Infinity
  prior = mode
  frameCamera(focus)
  const scoreboardTeam = s.scorer < 0 ? -1 : m.players[s.scorer].team
  for (const actor of squad) actor.group.visible = false
  for (const [i, r] of s.runners.entries()) {
    const actor = byNumber.get(r.number)!,
      p = m.players[i]
    if (r.sentOff) continue
    boxTest.center.copy(r.at).y = 1
    actor.group.visible = frustum.intersectsSphere(boxTest)
    if (!actor.group.visible) continue
    const keeper = !foul && p.role === 0 && (i !== s.owner || r.holding)
    const lost = goal > 0 && p.team !== scoreboardTeam && !keeper
    const cheer = goal > 0.25 && p.team === scoreboardTeam && (p.role !== 0 || i === s.scorer)
    let reaction: LivePose['reaction']
    let reactionTime = 0
    if (foul) {
      reactionTime = foul.age - 0.12 - (i % 5) * 0.06
      if (i === foul.victim) reaction = 'hurt'
      else if (i === foul.offender) {
        const dismissal = foul.card === 'second' ? booking.red : booking.first
        const shocked = p.sentOff && foul.age >= dismissal
        reaction = shocked ? 'disbelief' : 'protest'
        reactionTime = foul.age - (shocked ? dismissal : 0.5)
      } else if (p.role === 0) {
        reaction = p.team === m.players[foul.victim].team ? 'appeal' : 'calm'
        reactionTime -= 0.22
      } else if (foul.arrivals.has(i) || r.at.distanceToSquared(foul.at) < 160) {
        reaction = p.team === m.players[foul.victim].team ? 'appeal' : i % 2 ? 'calm' : 'protest'
        if (foul.arrivals.has(i) && r.at.distanceToSquared(foul.at) > 12) reaction = undefined
        if (foul.arrivals.has(i)) reactionTime -= 0.56 + (i % 3) * 0.18
      }
    }
    const live = {
      ...r,
      reaction,
      reactionTime,
      clock: time,
      watch: foul
        ? foul.age < booking.approach || i === foul.victim
          ? foul.at
          : s.official.at
        : cheer
          ? i === s.scorer
            ? undefined
            : hero.at
          : ball,
      idle: 1 - smooth(r.pace / 2.9),
      lead: goal >= 0 ? i === s.scorer : i === s.owner,
      celebrationStyle: m.celebrationStyle,
      light:
        quality < 2 &&
        !reaction &&
        !cheer &&
        !keeper &&
        i !== m.control &&
        i !== s.owner &&
        !r.fall &&
        !r.slide &&
        eye.distanceToSquared(r.at) > (quality === 0 ? 210 : 1250),
      ballTarget: r.holding ? ball : undefined,
      goalkeeping: keeper ? { dive: r.dive, height: r.height, recovery: r.recovery } : undefined,
      load: r.tackle,
      defeat: lost ? smooth((goal - 0.18 - (i % 4) * 0.09) / 0.66) : 0,
      celebrate: cheer
        ? Math.max(0, goal - 0.25 - (i === s.scorer ? 0 : 0.1 * (i % 4)))
        : undefined,
    }
    actor(-1.3, live)
  }
  const official = s.official
  boxTest.center.copy(official.at).y = 1
  referee.group.visible = frustum.intersectsSphere(boxTest)
  if (referee.group.visible) {
    const age = foul?.age ?? 0
    const red = foul?.card === 'red' || (foul?.card === 'second' && age >= booking.red - 0.2)
    const cue = red && foul?.card === 'second' ? booking.red : booking.first
    const lower = foul?.card === 'second' && !red ? booking.red - 0.24 : booking.end - 0.13
    const signal = foul?.card ? smooth((age - cue + 0.2) / 0.33) * smooth((lower - age) / 0.26) : 0
    showCard(signal > 0.45 ? (red ? 'red' : 'yellow') : null)
    referee(-1.3, {
      ...official,
      signal,
      reaction: foul ? (red && age > cue ? 'dismiss' : 'warn') : undefined,
      reactionTime: age - (red && age > cue ? cue : booking.approach),
      clock: time,
      idle: 1 - smooth(official.pace / 3),
      watch: foul ? s.runners[foul.offender].at : ball,
      light: quality === 0 && !foul,
    })
  }
  slideSpray(noMotion.matches ? undefined : s)
  const show = m.live && !replay
  const ours = m.holder?.team === 0 && !m.keeperAI
  const direction = m.aimDirection(input)
  if (ours && m.phase === 'restart' && m.restart === 'Kick-off' && !m.players[6].sentOff)
    direction.copy(m.players[6].pos).sub(ball).setY(0).normalize()
  if (m.charge >= 0)
    direction.set((m.dir(0) > 0 ? 105 : 0) - m.active.pos.x, 0, m.aim - m.active.pos.z).normalize()
  indicators(ours ? ball : m.active.pos, direction, -1, null, time, m.active.pos, !show)
  liveTrail(ball, s.velocity, s.trailAge)
  spot.visible = show && ours && !m.pending && m.charge < 0
  if (spot.visible) {
    const id =
      m.phase === 'restart' && m.restart === 'Kick-off' && !m.players[6].sentOff
        ? 6
        : m.receiver(m.active, direction)
    if (id !== -1) spot.position.copy(m.players[id].pos).y = 0.053
    else spot.visible = false
  }
  const impact = s.runners.reduce((min, r) => Math.min(min, Math.abs(r.kicking)), 1)
  gameBall(
    ball,
    s.spin,
    impact,
    s.owner >= 0 && (s.runners[s.owner].holding || s.runners[s.owner].throwing <= 0),
  )
  grass(ball)
  moveLights(focus)
  const ripple = goal > 0 ? goal - 0.05 : -1
  render(time, focus, zero, {
    bars: 0,
    fade: noMotion.matches
      ? 1
      : foul
        ? smooth(((foul.card ? booking.end : 2.32) - foul.age) / 0.16)
        : smooth((time - restartAt) / 0.18),
    aperture: celebrate ? 6 : replay ? 2.3 : 0.64,
    hit: {
      age: ripple,
      y: s.hit.y,
      z: s.hit.z,
      depth: ripple > 0 ? 0.37 * Math.exp(-ripple * 4) : 0,
    },
  })
  return screen(s.runners[m.control].at.clone().setY(2.04))
}

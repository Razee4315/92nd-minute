import * as T from 'three'
import { Vector3 as V } from 'three'
import { squad, byNumber, gameBall, screen } from './arena'
import { scene, moveLights, camera, mesh, box } from './stage'
import { net } from './stadium'
import { render } from './lens'
import { indicators, liveTrail } from './indicators'
import { clamp, smooth, R } from './play'
import type { Match, Input } from './match'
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
export function capture(m: Match) {
  return {
    time: m.time,
    goal: m.phase === 'goal' ? m.timer : -1,
    scorer: m.scoredBy,
    side: m.goalSide,
    hit: m.hit.clone(),
    owner: m.owner,
    ball: m.ball.p.clone(),
    spin: m.ball.q.clone(),
    velocity: m.ball.v.clone(),
    shot: m.shot,
    trailAge: m.trailAge,
    runners: m.players.map((p) => ({
      number: p.number,
      at: p.pos.clone(),
      heading: Math.atan2(p.face.x, p.face.z),
      pace: p.vel.length(),
      cycle: p.cycle,
      bank: p.bank,
      dive: p.dive,
      height: p.height,
      kicking: m.time - p.kick,
      throwing:
        m.phase === 'restart' && m.restart === 'Throw-in' && p === m.holder
          ? -0.3
          : m.time - p.throwing,
      tackle: p.tackle,
      slide: p.slide,
    })),
  }
}
export type Frame = ReturnType<typeof capture>
export function interpolate(a: Frame, b: Frame, t: number) {
  const u = clamp((t - a.time) / Math.max(0.00001, b.time - a.time)),
    lerp = (x: number, y: number) => T.MathUtils.lerp(x, y, u)
  return {
    ...a,
    time: t,
    goal: a.goal < 0 ? -1 : lerp(a.goal, b.goal),
    ball: a.ball.clone().lerp(b.ball, u),
    spin: a.spin.clone().slerp(b.spin, u),
    runners: a.runners.map((p, i) => {
      const q = b.runners[i],
        delta = q.heading - p.heading
      return {
        ...p,
        at: p.at.clone().lerp(q.at, u),
        heading: p.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * u,
        pace: lerp(p.pace, q.pace),
        cycle: lerp(p.cycle, q.cycle),
        dive: lerp(p.dive, q.dive),
        height: lerp(p.height, q.height),
        bank: lerp(p.bank, q.bank),
        slide: lerp(p.slide, q.slide),
        tackle: lerp(p.tackle, q.tackle),
        throwing: lerp(p.throwing, q.throwing),
        kicking: Math.abs(p.kicking - q.kicking) < 0.15 ? lerp(p.kicking, q.kicking) : p.kicking,
      }
    }),
  }
}
export type Angle = 'Broadcast' | 'Close' | 'Wide'
let prior = '',
  lastTime = 0
function frameCamera(at: V) {
  camera.lookAt(at)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  frustum.setFromProjectionMatrix(
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}
export function cover(t: number) {
  const mobile = camera.aspect < 0.95
  const origin = new V(84.1, 0, 1.23)
  const eye = camera.position
  const travel = noMotion.matches ? 0 : Math.sin(0.37 * t)
  eye.set(79.93 + 0.104 * travel, 0.83 + 0.026 * travel, 0.15)
  focus.set(84.1, mobile ? 0.64 : 0.87, mobile ? 1.14 : 0.17)
  camera.fov = mobile ? 39 : Math.max(32, 39 / camera.aspect)
  frameCamera(focus)
  for (const [i, act] of squad.entries()) {
    act.group.visible = [9, 14, 2, 18, 11].includes(i)
    if (!act.group.visible) continue
    const hero = i === 9
    const at = hero
      ? origin
      : i === 14
        ? new V(88, 0, 3.6)
        : i === 2
          ? new V(89, 0, -1.22)
          : i === 18
            ? new V(91, 0, -3.3)
            : new V(104, 0, 0)
    const pose = {
      at,
      heading: hero ? -1.49 : -1.45,
      clock: t,
      pace: 0,
      cycle: 0,
      idle: 1,
      lead: hero,
      watch: hero ? undefined : origin,
    }
    act(-1.3, pose)
  }
  const ball = origin.clone().add(new V(-0.55, R, -0.17))
  gameBall(ball, new T.Quaternion().setFromAxisAngle(new V(0, 1, 0), 0.65), -1)
  spot.visible = false
  indicators(ball, zero, -1, null, t, undefined, true)
  grass(ball)
  moveLights(origin)
  render(t, origin.clone().setY(1), zero, {
    bars: 0,
    fade: 1,
    aperture: 6.8,
    hit: { age: -1, y: 0, z: 0, depth: 0 },
  })
  prior = ''
}
export function drawMatch(m: Match, s: Frame, angle: Angle, input: Input, replay = false) {
  const { ball, time, goal } = s
  const portrait = clamp((1.3 - camera.aspect) / 0.82)
  const celebrate = goal > 0.56 && !replay && !noMotion.matches
  const mode = celebrate ? 'goal' : replay ? 'replay' : angle
  const step = cap(time - lastTime, 0, 0.12)
  lastTime = time
  const eye = camera.position
  const hero = s.runners[s.scorer]
  if (celebrate) {
    const reach = 5.95 + 0.62 * smooth((goal - 1) / 2)
    eye.copy(hero.at).addScaledVector(m.celebrationRun, reach).setY(1.32)
    focus.copy(hero.at).setY(1.03)
    camera.fov = 26 + portrait * 16
  } else if (replay) {
    // Track from the far touchline. Keep the shot and the goalkeeper together.
    const distance = Math.abs(ball.x - (m.goalSide === 1 ? 105 : 0))
    const near = 1 - smooth((distance - 4) / 15)
    eye.set(
      ball.x - m.goalSide * (4 + 5 * near),
      3.5 + near * 1.3,
      -11 + ball.z * 0.59 - portrait * 8,
    )
    if (eye.z > ball.z - 7) eye.z = ball.z - 7
    focus.copy(ball)
    focus.y = Math.max(0.88, ball.y)
    camera.fov = 34 + portrait * 20
  } else {
    const scale = angle === 'Close' ? 0.91 : angle === 'Wide' ? 1.48 : 1.195
    const lookAhead =
      cap(s.velocity.x * 0.24, -4.7, 4.7) +
      (s.owner >= 0 ? m.dir(m.players[s.owner].team) * 2.64 : 0)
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
  prior = mode
  frameCamera(focus)
  const scoreboardTeam = s.scorer < 0 ? -1 : m.players[s.scorer].team
  for (const actor of squad) actor.group.visible = false
  for (const [i, r] of s.runners.entries()) {
    const actor = byNumber.get(r.number)!,
      p = m.players[i]
    boxTest.center.copy(r.at).y = 1
    actor.group.visible = frustum.intersectsSphere(boxTest)
    if (!actor.group.visible) continue
    const keeper = p.role === 0 && i !== s.owner
    const lost = goal > 0 && p.team !== scoreboardTeam && !keeper
    const cheer = goal > 0.25 && p.team === scoreboardTeam && (p.role !== 0 || i === s.scorer)
    const live = {
      ...r,
      clock: time,
      watch: cheer ? (i === s.scorer ? undefined : hero.at) : ball,
      idle: 1 - smooth(r.pace / 2.9),
      lead: goal >= 0 ? i === s.scorer : i === s.owner,
      goalkeeping: keeper ? { dive: r.dive, height: r.height } : undefined,
      load: r.tackle * 0.7,
      defeat: lost ? smooth((goal - 0.18 - (i % 4) * 0.09) / 0.66) : 0,
      celebrate: cheer
        ? Math.max(0, goal - 0.25 - (i === s.scorer ? 0 : 0.1 * (i % 4)))
        : undefined,
    }
    actor(-1.3, live)
  }
  const show = m.live && !replay
  const ours = m.holder?.team === 0
  const direction = m.aimDirection(input)
  if (ours && m.phase === 'restart' && m.restart === 'Kick-off')
    direction.copy(m.players[6].pos).sub(ball).setY(0).normalize()
  if (m.charge >= 0)
    direction.set((m.dir(0) > 0 ? 105 : 0) - m.active.pos.x, 0, m.aim - m.active.pos.z).normalize()
  indicators(ours ? ball : m.active.pos, direction, -1, null, time, m.active.pos, !show)
  liveTrail(ball, s.velocity, s.trailAge)
  spot.visible = show && ours && !m.pending && m.charge < 0
  if (spot.visible) {
    const id =
      m.phase === 'restart' && m.restart === 'Kick-off' ? 6 : m.receiver(m.active, direction)
    if (id !== -1) spot.position.copy(m.players[id].pos).y = 0.053
    else spot.visible = false
  }
  const impact = s.runners.reduce((min, r) => Math.min(min, Math.abs(r.kicking)), 1)
  gameBall(ball, s.spin, impact)
  grass(ball)
  moveLights(focus)
  const ripple = goal > 0 ? goal - 0.05 : -1
  render(time, focus, zero, {
    bars: 0,
    fade: 1,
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

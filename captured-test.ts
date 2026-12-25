// The captured actions in the match: gloves, boots and heads meet the ball when the match says so,
// and penalty saves are judged by the pose that is drawn.
//   node --import tsx captured-test.ts
//   MOTION_BIN=<file> node --import tsx captured-test.ts   with another motion file
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import { Quaternion as Q, Vector3 as V } from 'three'
import { decodeMotion } from './src/motionLibrary'
import { animateLive, createLiveState, type LivePose, type LiveRig } from './src/liveMotion'
import { players, smooth } from './src/play'
import { glovesAt } from './src/penaltyDuel'
import { diveStretch, diveThrown, gloveAhead, gloveHeight, riseAt, riseSeconds } from './src/captured'

const packed = fs.readFileSync(process.env.MOTION_BIN ?? 'public/players/motion.bin')
const motion = decodeMotion(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) as ArrayBuffer)
const has = (name: string) => motion.live[name] !== undefined

function buildRig(id: number) {
  const player = players.find((p) => p.id === id) ?? { ...players[0], id }
  const root = new T.Group()
  const bones = motion.rig.map(([name, , x, y, z, ...q]) => {
    const b = new T.Bone()
    b.name = name
    b.position.set(x, y, z)
    b.quaternion.fromArray(q).normalize()
    return b
  })
  motion.rig.forEach(([, parent], i) => parent >= 0 && bones[parent].add(bones[i]))
  root.add(bones[0])
  root.updateMatrixWorld(true)
  const lookup: Record<string, T.Bone> = Object.fromEntries(bones.map((b) => [b.name, b]))
  const flat = () => new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
  const feet = ['_L_', '_R_'].map((s) => {
    const foot = lookup[s + 'Foot']
    const q = foot.getWorldQuaternion(new Q())
    const back = q.clone().invert()
    // A plain boot: heel, ball and toe tip on the ground in the bind pose.
    const y = -foot.getWorldPosition(new V()).y
    const support = [[0.04, -0.06], [-0.04, -0.06], [0.05, 0.12], [-0.05, 0.12], [0, 0.19]]
      .map(([x, z]) => new V(x, y, z).applyQuaternion(back))
    return { s, foot, q, level: y, support, occlusion: flat(), thigh: lookup[s + 'Thigh'], calf: lookup[s + 'Calf'], toe: lookup[s + 'Toe0'] }
  })
  const scale = player.height / 1.821
  root.scale.setScalar(scale)
  const rig: LiveRig = {
    player, root, bones, lookup, rest: bones.map((b) => b.quaternion.clone()), feet,
    headRestQ: lookup._Head.getWorldQuaternion(new Q()), shade: flat(), scale, impactX: -0.264, clip: () => {}, phaseAt: () => 0,
  }
  const state = createLiveState()
  return {
    rig, state,
    step(live: LivePose) {
      animateLive(rig, state, -1.3, live)
      root.updateMatrixWorld(true)
    },
    pos: (name: string) => lookup['_' + name].getWorldPosition(new V()),
    gloves() {
      return this.pos('L_Hand').add(this.pos('R_Hand')).multiplyScalar(0.5)
    },
  }
}
const still = { idle: 1, pace: 0, cycle: 0 }

// --- A dive as the match plays it: planned ahead, held until he rises, and up on the shared clock. ---
/** He faces +X. The gloves meet the ball `hit` seconds in. */
const plannedSave = (side: number, height: number, size: number, hit: number, t: number): Partial<LivePose> => {
  const due = hit - t
  const recovery = t > hit + 0.02 ? (t - hit - 0.02) / riseSeconds(size) : -1
  const up = recovery < 0 ? 0 : riseAt(size, Math.min(1, recovery))
  const done = recovery >= 1
  const down = recovery < 0 ? 0 : smooth((recovery * riseSeconds(size)) / 0.36) * smooth(size)
  const dive = done ? 0 : side * size * (due > 0 ? Math.exp(-due / 0.115) : 1 - up)
  const read = smooth((0.9 - due) / 0.5)
  return {
    goalkeeping: {
      dive, recovery: done ? -1 : recovery, due: due >= 0 && due < 0.8 ? due : 9, full: side * size,
      height: done ? 1 : due > 0 ? T.MathUtils.lerp(1, height, read) : T.MathUtils.lerp(T.MathUtils.lerp(height, 0.29, down), 1, up),
    },
    watch: new V(gloveAhead + 21 * Math.abs(due), gloveHeight(height, size) + 0.3 * Math.max(0, due), -side * diveStretch(height) * diveThrown(size)),
  }
}
if (has('save_mid')) {
  let worst = 0
  let where = ''
  for (const seed of [undefined, 0.3, 4.1, 7.2]) for (const side of [1, -1]) for (const height of [0.3, 1, 1.9]) for (const size of [0.5, 1]) {
    const keeper = buildRig(1)
    const label = `side ${side}, height ${height}, size ${size}, seed ${seed}`
    let lying = 9
    let hips = 0
    for (let i = 0; i <= 330; i++) {
      const t = i / 120
      keeper.step({ at: new V(), heading: Math.PI / 2, clock: 3 + t, ...still, seed, ...plannedSave(side, height, size, 1, t) })
      hips = keeper.pos('Pelvis').y
      if (i === 120) {
        const g = keeper.gloves()
        const miss = Math.hypot(g.z + side * diveStretch(height) * diveThrown(size), g.y - gloveHeight(height, size))
        if (miss > worst) {
          worst = miss
          where = label
        }
      }
      if (i > 120) lying = Math.min(lying, hips)
    }
    if (size === 1) assert.ok(lying < 0.45, `He never comes down after a dive: hips at ${lying.toFixed(2)} m, ${label}`)
    assert.ok(hips > 0.62, `He never gets up again: hips at ${hips.toFixed(2)} m, ${label}`)
  }
  console.log(`Planned dives: gloves within ${(worst * 100).toFixed(1)} cm (${where})`)
  assert.ok(worst < 0.14, `Gloves of a planned dive miss: ${where}`)
}

// --- What glovesAt says is where the gloves are, for every side, height, end and size of dive. ---
{
  let worst = 0
  let where = ''
  for (const id of [1, -1]) for (const d of [1, -1]) for (const side of [1, -1]) for (const height of [0.3, 0.6, 1, 1.4, 1.8, 2.1]) {
    const keeper = buildRig(id)
    const pos = new V(52, 0, 0)
    const plane = pos.x + d * 0.3
    const spot = glovesAt({ pos, dive: side, height }, d)
    const flight = 0.44
    for (let i = 0; i <= 60; i++) {
      const t = i / 120
      const u = smooth(t / (flight * 0.94))
      const dive = side * u
      const goalkeeping = { dive, height: T.MathUtils.lerp(1, height, u), recovery: -1 }
      const watch = new V(plane + d * 24 * (flight - t), spot.y, spot.z)
      keeper.step({ at: pos, heading: (d * Math.PI) / 2, clock: 1 + t, ...still, goalkeeping, watch })
      if (Math.abs(t - flight) > 0.005) continue
      const g = keeper.gloves()
      const want = glovesAt({ pos, dive, height: goalkeeping.height }, d)
      const miss = Math.hypot(g.z - want.z, g.y - want.y)
      if (miss > worst) {
        worst = miss
        where = `#${id} d ${d} side ${side} height ${height}: drawn ${g.z.toFixed(2)}, ${g.y.toFixed(2)}, judged ${want.z.toFixed(2)}, ${want.y.toFixed(2)}`
      }
    }
  }
  console.log(`Gloves within ${(worst * 100).toFixed(1)} cm of the judged spot (${where})`)
  // The save allows 33 cm round the gloves. The picture must stay well inside that.
  assert.ok(worst < (has('save_mid') ? 0.12 : 0.24), `Gloves are not where the save is judged: ${where}`)
}

// --- Contacts ---
const dt = 1 / 60
const meets: string[] = []
if (has('tackle_stand')) for (const id of [9, 10]) for (const heading of [0, 1.1]) {
  const tackler = buildRig(id)
  const at = new V(30, 0, 5)
  const ball = at.clone().add(new V(Math.sin(heading), 0, Math.cos(heading)).multiplyScalar(0.85)).setY(0.11)
  let near = 9
  for (let left = 0.78; left > 0; left -= dt) {
    tackler.step({ at, heading, clock: 2 - left, ...still, load: left * 0.7, watch: ball })
    if (Math.abs(left - 0.57) < dt) for (const s of ['L_', 'R_']) near = Math.min(near, tackler.pos(s + 'Toe0').distanceTo(ball), tackler.pos(s + 'Foot').distanceTo(ball))
  }
  assert.ok(near < 0.3, `Tackle by #${id} stops ${near.toFixed(2)} m short of the ball`)
  meets.push(`tackle ${near.toFixed(2)}`)
}
if (has('header_jump')) for (const height of [1.62, 1.95, 2.2]) for (const from of [-0.8, 0, 0.8]) for (const run of [0, 3]) {
  const jumper = buildRig(9)
  const label = `at ${height} m from ${from} rad, running at ${run}`
  const at = new V(30, 0, 5)
  const ball = new V()
  let gap = 9
  let feet = 0
  let back = 9
  let through = -9
  for (let i = -36; i <= 30; i++) {
    const h = i / 60
    at.z = 5 + run * Math.min(0, h)
    const away = Math.max(0, h)
    ball.set(30 - Math.sin(from) * 9 * Math.min(0, h) + 6 * away, height - 2 * h - 4.9 * h * h, 5 + 0.43 * jumper.rig.scale - Math.cos(from) * 9 * Math.min(0, h) + 12 * away)
    jumper.step({ at, heading: 0, clock: 2 + h, idle: 1 - smooth(run / 2.9), pace: i < 0 ? run : 0, cycle: 0, header: h > -0.46 ? h : -9, watch: ball })
    const hips = jumper.pos('Pelvis'), neck = jumper.pos('Neck')
    const lean = Math.atan2(neck.z - hips.z, neck.y - hips.y)
    if (h > -0.2 && h < 0) back = Math.min(back, lean)
    if (h > 0 && h < 0.15) through = Math.max(through, lean)
    if (i === 0) {
      // Seen from his own face: the ball rests on the hairline, never on the crown, the ear or the neck.
      const head = jumper.pos('Head')
      const turn = jumper.rig.lookup._Head.getWorldQuaternion(new Q()).multiply(jumper.rig.headRestQ.clone().invert()).invert()
      const seen = ball.clone().sub(head).applyQuaternion(turn).divideScalar(jumper.rig.scale)
      gap = seen.distanceTo(new V(0, 0.2, 0.21))
      assert.ok(seen.z > 0.15 && seen.z < 0.27, `Header ${label}: the ball is ${seen.z.toFixed(2)} m in front of the head joint`)
      feet = Math.min(jumper.pos('L_Foot').y, jumper.pos('R_Foot').y)
    }
  }
  assert.ok(gap < 0.05, `Header ${label} is ${gap.toFixed(2)} m off the forehead`)
  assert.ok(through - back > 0.45, `No snap in the header ${label}: ${(through - back).toFixed(2)} rad`)
  if (height > 1.9) assert.ok(feet > 0.14, `No jump for a ball at ${height} m: boots at ${feet.toFixed(2)}`)
  if (!from && !run) meets.push(`header ${height} ${gap.toFixed(2)}`)
}
// Boot, thigh and chest are where the ball comes to them, and a leg gets in the way of a shot.
for (const [claim, y, ahead] of [['foot', 0.11, 0.46], ['foot', 0.4, 0.46], ['thigh', 0.78, 0.42], ['chest', 1.25, 0.29]] as const) for (const aside of [-0.1, 0, 0.12]) {
  const player = buildRig(9)
  const { scale } = player.rig
  let gap = 9
  for (let i = -36; i <= 24; i++) {
    const t = i / 60
    const ball = new V(aside, y - (y > 0.2 ? 1 * t + 4.905 * Math.min(0, t) ** 2 : 0), ahead * scale - 10 * Math.min(0, t))
    player.step({ at: new V(), heading: 0, clock: 4 + t, ...still, claim, claiming: t, watch: ball, approach: t < 0 ? 1 : 0, trap: t >= 0 ? Math.max(0, 1 - t / 0.26) : 0, trapHeight: y })
    if (i) continue
    if (claim === 'foot') gap = Math.min(...['L_', 'R_'].flatMap((s) => [player.pos(s + 'Foot').distanceTo(ball), player.pos(s + 'Toe0').distanceTo(ball)])) - 0.19
    else if (claim === 'chest') gap = player.pos('Spine2').distanceTo(ball) - 0.28
    else gap = Math.min(...['L_', 'R_'].map((s) => {
      const hip = player.pos(s + 'Thigh'), knee = player.pos(s + 'Calf').sub(hip)
      const u = T.MathUtils.clamp(ball.clone().sub(hip).dot(knee) / knee.lengthSq(), 0, 1)
      return ball.distanceTo(hip.addScaledVector(knee, u))
    })) - 0.19
  }
  assert.ok(gap < 0.07, `The ${claim} is ${(gap * 100).toFixed(0)} cm short of a ball at ${y} m, ${aside} aside`)
  if (!aside) meets.push(`${claim} ${y} ${gap.toFixed(2)}`)
}
for (const [aside, y] of [[0.55, 0.15], [-0.55, 0.15], [0.1, 0.35], [-0.3, 0.45], [0.2, 0.6], [-0.15, 0.8], [0.25, 0.95]] as const) {
  const player = buildRig(6)
  let gap = 9
  for (let i = -36; i <= 24; i++) {
    const t = i / 60
    const ball = new V(aside, y, 0.35 - 20 * t)
    player.step({ at: new V(), heading: 0, clock: 4 + t, ...still, blocking: t > -0.3 ? t : -9, blockSide: aside > 0 ? -1 : 1, watch: ball })
    // From the ball to the skin of the leg on that side: boot, shin or thigh, whichever it comes to.
    const s = aside > 0 ? 'L_' : 'R_'
    const line = (a: V, b: V, thick: number) => {
      const along = b.clone().sub(a)
      return ball.distanceTo(a.clone().addScaledVector(along, T.MathUtils.clamp(ball.clone().sub(a).dot(along) / along.lengthSq(), 0, 1))) - 0.11 - thick
    }
    const [hip, knee, foot, toe] = ['Thigh', 'Calf', 'Foot', 'Toe0'].map((n) => player.pos(s + n))
    if (!i) gap = Math.min(line(hip, knee, 0.075), line(knee, foot, 0.055), line(foot, toe.addScaledVector(toe.clone().sub(foot).normalize(), 0.075), 0.045))
  }
  assert.ok(gap < 0.07, `He blocks a ball ${(gap * 100).toFixed(0)} cm from his leg`)
  meets.push(`block ${aside} ${gap.toFixed(2)}`)
}
if (has('catch_chest')) for (const height of [0.2, 1.2, 2.1]) {
  const keeper = buildRig(1)
  const at = new V(3, 0, 0)
  const ball = new V()
  let gap = 9
  for (let i = -30; i <= 60; i++) {
    const t = i / 60
    if (t < 0) ball.set(3.3 - 16 * t, height, 0)
    else ball.lerp(new V(3.36, T.MathUtils.lerp(height, 1.14, smooth(t / 0.35)), 0), 0.35)
    keeper.step({ at, heading: Math.PI / 2, clock: 2 + t, ...still, holding: t >= 0, ballTarget: t >= 0 ? ball : undefined, watch: ball, goalkeeping: { dive: 0, height: t < -0.3 ? 1 : height, recovery: -1 } })
    if (i === 0) gap = keeper.gloves().distanceTo(ball)
  }
  assert.ok(gap < 0.34, `Catch at ${height} m: gloves ${gap.toFixed(2)} m from the ball`)
  assert.ok(keeper.gloves().distanceTo(ball) < 0.26, `Ball at ${height} m not held`)
  meets.push(`catch ${height} ${gap.toFixed(2)}`)
}
// A shot straight at him while he is still walking back: he takes it off both feet, not in mid-stride.
{
  const keeper = buildRig(1)
  const at = new V(4, 0, 0)
  let highest = 0
  let lowest = 9
  for (let i = -60; i <= 0; i++) {
    const t = i / 60
    at.x -= (1.9 * smooth((t + 0.9) / 0.2) * (1 - smooth((t + 0.2) / 0.2))) / 60
    const ball = new V(at.x + 0.3 - 21 * t, 1.1, 0)
    const pace = 1.9 * smooth((t + 0.9) / 0.2) * (1 - smooth((t + 0.2) / 0.2))
    keeper.step({ at, heading: Math.PI / 2, clock: 2 + t, idle: 1 - pace / 2.9, pace, watch: ball, goalkeeping: { dive: 0, height: 1, recovery: -1 } })
    if (t > -0.25) highest = Math.max(highest, keeper.pos('L_Foot').y, keeper.pos('R_Foot').y)
    if (t > -0.25) lowest = Math.min(lowest, keeper.pos('Pelvis').y)
  }
  assert.ok(lowest > 0.66, `His feet do not keep up: hips down at ${lowest.toFixed(2)} m`)
  assert.ok(highest < 0.2, `A boot is ${highest.toFixed(2)} m up as the shot arrives`)
}
// A punt as the match plays it: he lets go, the ball falls to the height of his knee, and the leg swings right through it.
for (const [kickFoot, side] of [[1, 'R_'], [0, 'L_']] as const) {
  const keeper = buildRig(1)
  const at = new V(7, 0, 0)
  const boot = (ball: V) => Math.min(keeper.pos(side + 'Foot').distanceTo(ball), keeper.pos(side + 'Toe0').distanceTo(ball))
  const seen: string[] = []
  for (let i = -60; i <= 60; i++) {
    const k = i / 60
    const falling = Math.max(0, k + 0.378)
    const ball = k < 0
      ? new V(7.36 + 0.26 * Math.min(1, falling / 0.378), 1.14 - 4.905 * falling ** 2, 0)
      : new V(7.62 + 19 * k, 0.44 + 14 * k - 4.9 * k * k, 0)
    const holding = falling <= 0
    keeper.step({
      at, heading: Math.PI / 2, clock: 5 + k, ...still, holding, ballTarget: holding ? ball : undefined, watch: ball,
      kicking: k < -0.54 ? 9 : k, kickStyle: 2, kickFoot,
      // While the ball falls he is no longer posed as a goalkeeper.
      goalkeeping: holding || k > 0 ? { dive: 0, height: 1, recovery: -1 } : undefined,
    })
    const foot = keeper.pos(side + 'Foot')
    const other = keeper.pos((side === 'R_' ? 'L_' : 'R_') + 'Foot')
    if (i >= -12 && i <= 9) assert.ok(other.y < 0.15, `He leaves the ground in a punt: ${other.y.toFixed(2)} m`)
    if (i === -9) {
      assert.ok(7.56 - foot.x > 0.35, `No backswing in a punt: ${(7.56 - foot.x).toFixed(2)} m`)
      seen.push((7.56 - foot.x).toFixed(2))
    }
    if (i === 0) {
      assert.ok(boot(ball) < 0.2, `Punt misses the ball by ${boot(ball).toFixed(2)} m`)
      seen.push(boot(ball).toFixed(2))
    }
    if (i === 9) {
      assert.ok(foot.y > 0.5, `No follow-through in a punt: ${foot.y.toFixed(2)} m`)
      seen.push(foot.y.toFixed(2))
    }
    if (i === 36) assert.ok(foot.y < 0.2, `The punting leg hangs in the air: ${foot.y.toFixed(2)} m`)
  }
  meets.push(`punt ${seen.join(' ')}`)
}
if (meets.length) console.log('Metres from the ball at contact:', meets.join(', '))

// --- Every action, at every frame rate: no pops, nothing under the grass, back to normal after. ---
{
  type Play = [string, number, (t: number) => Partial<LivePose>]
  const ramp = (t: number, s: number) => Math.min(1, 0.09 * Math.exp(10 * Math.max(0, t - s)))
  const save = (side: number, height: number): Play => [`save ${side} ${height}`, 2.6, (t) => {
    const r = t > 0.8 ? Math.min(1, (t - 0.8) / 0.9) : -1
    const rise = smooth((r - 0.23) / 0.77)
    const live = r < 1
    return { goalkeeping: { dive: !live || t < 0.4 ? 0 : side * ramp(t, 0.4) * (r < 0 ? 1 : 1 - rise), height: r < 0 ? height : T.MathUtils.lerp(0.3, 1, rise), recovery: live ? r : -1 } }
  }]
  const plays: Play[] = [
    ...[1, -1].flatMap((s) => [0.3, 1, 2].map((h) => save(s, h))),
    ...(has('save_mid') ? [1, -1].flatMap((s) => [0.3, 1, 2].flatMap((h) => [0.35, 0.6, 1].map((size): Play =>
      [`save planned ${s} ${h} ${size}`, 2.7, (t) => ({ seed: h * 3 + s, ...plannedSave(s, h, size, 1, t) })]))) : []),
    // Called off before he goes: the ball was blocked.
    ['save called off', 1.4, (t) => ({ goalkeeping: { dive: t > 0.4 && t < 0.7 ? 0.06 : 0, height: 1, due: t > 0.4 && t < 0.7 ? 0.95 - t : 9, full: t > 0.4 && t < 0.7 ? 0.9 : 0 } })],
    ['throw', 1.8, (t) => ({ goalkeeping: { dive: 0, height: 1 }, holding: t < 0.8, distribute: t - 0.8, kickStyle: 2, ballTarget: new V(0.36, 1.14, 0) })],
    ['roll', 1.8, (t) => ({ goalkeeping: { dive: 0, height: 1 }, holding: t < 0.8, distribute: t - 0.8, kickStyle: 0, ballTarget: new V(0.36, 1.14, 0) })],
    ['punt', 2, (t) => ({ goalkeeping: { dive: 0, height: 1 }, holding: t < 0.4, kicking: t - 0.86, kickStyle: 2, ballTarget: new V(0.36, 1.14, 0) })],
    ['tackle', 1.4, (t) => ({ watch: new V(0.8, 0.11, 0), load: t < 0.2 ? 0 : Math.max(0, 0.98 - t) * 0.7 })],
    // With the ball at his feet, as always before a slide: he is on his toes, not standing at ease.
    ['slide', 1.6, (t) => ({ watch: new V(0.8, 0.11, 0), slide: t < 0.2 ? 0 : Math.max(0, 0.78 - t) })],
    ['fall', 2.8, (t) => ({ fall: t < 0.2 ? 0 : t > 2.45 ? 0 : (t - 0.2) / 2.25 })],
    ['stagger', 1.4, (t) => ({ stagger: t < 0.2 ? 0 : Math.max(0, 0.67 - t) })],
    // Knocked by a man beside him, and brought down away from him, with the dice of a match.
    ['knocked', 1.4, (t) => ({ seed: 3.1, rival: new V(0.1, 0, 0.7), stagger: t < 0.2 ? 0 : Math.max(0, 0.44 - t) })],
    ['fall away', 2.8, (t) => ({ seed: 3.1, rival: t < 0.3 ? new V(0.1, 0, 0.7) : undefined, fall: t < 0.2 ? 0 : t > 2.45 ? 0 : (t - 0.2) / 2.25 })],
    ['trap', 1, (t) => ({ trap: t < 0.2 ? 0 : Math.max(0, 1 - (t - 0.2) / 0.26), trapHeight: 0.2, watch: new V(0.4, 0.2, 0.1) })],
    ['chest', 1, (t) => ({ trap: t < 0.2 ? 0 : Math.max(0, 1 - (t - 0.2) / 0.26), trapHeight: 1.4, watch: new V(0.3, 1.4, 0) })],
    ['header', 1.4, (t) => ({ header: t < 0.1 ? undefined : t - 0.5, watch: new V(0.3, 2, 0) })],
    ['throw-in', 1.6, (t) => ({ throwing: Math.max(-0.3, t - 0.9) })],
    ['despair', 3, (t) => ({ seed: 5.3, defeat: smooth((t - 0.2) / 0.6) })],
    ['reaction', 2.6, (t) => ({ seed: 2.2, perform: t < 0.2 ? undefined : t < 1.6 ? 'headsave' : 'rage', performTime: t < 1.6 ? t - 0.2 : t - 1.6 })],
    ['defeat', 3, (t) => ({ defeat: smooth((t - 0.2) / 0.6) })],
    ['protest', 2.4, (t) => ({ reaction: 'protest', reactionTime: t - 0.2 })],
    ['cheer', 3, (t) => ({ celebrate: t, celebrationStyle: 4, lead: true })],
  ]
  let fastest = 0
  let fast = ''
  let deepest = 1
  let deep = ''
  for (const rate of [30, 60, 120]) for (const [name, seconds, pose] of plays) for (const id of name.startsWith('save') || name === 'throw' || name === 'roll' || name === 'punt' ? [1] : [2, 7, 9, 10, 17]) {
    const actor = buildRig(id)
    const calm = buildRig(id)
    const last = actor.rig.bones.map(() => new Q())
    const at = new V()
    for (let i = 0; i <= (seconds + 1) * rate; i++) {
      const t = i / rate
      const live: LivePose = { at, heading: Math.PI / 2, clock: 5 + t, ...still, ...(t <= seconds ? pose(t) : name.startsWith('save') || name === 'throw' || name === 'roll' || name === 'punt' ? { goalkeeping: { dive: 0, height: 1 } } : {}) }
      actor.step(live)
      actor.rig.bones.forEach((b, k) => {
        assert.ok(Number.isFinite(b.quaternion.x) && Number.isFinite(b.position.y), `${name}: broken pose at ${t}`)
        // Knees are left out: the leg solver locks them straight in one frame, captured or not.
        // So does a slide out of a standstill, which the match never asks for.
        if (i && /Spine|Pelvis|Thigh|UpperArm/.test(b.name) && !(name === 'slide' && /Thigh/.test(b.name))) {
          const speed = b.quaternion.angleTo(last[k]) * rate
          if (speed > fastest) {
            fastest = speed
            fast = `${name} #${id} ${b.name} at ${t.toFixed(2)} s, ${rate} a second`
          }
        }
        last[k].copy(b.quaternion)
      })
      for (const part of ['L_Hand', 'R_Hand', 'L_Toe0', 'R_Toe0', 'Head']) {
        const y = actor.pos(part).y
        if (y < deepest) {
          deepest = y
          deep = `${name} #${id} ${part} at ${t.toFixed(2)} s`
        }
      }
      if (t > seconds) calm.step(live)
    }
    if (rate === 60) for (const part of ['Pelvis', 'Head', 'L_Foot', 'R_Foot', 'L_Hand', 'R_Hand']) {
      const gap = actor.pos(part).distanceTo(calm.pos(part))
      assert.ok(gap < 0.35, `${name} #${id} never settles: ${part} is ${gap.toFixed(2)} m from standing`)
    }
  }
  console.log(`Fastest joint ${fastest.toFixed(1)} rad/s (${fast}); lowest joint ${(deepest * 100).toFixed(1)} cm (${deep})`)
  if (has('save_mid')) assert.ok(fastest < 48, `Pose pops: ${fastest.toFixed(1)} rad/s, ${fast}`)
  // motion-test.ts holds the skin itself to the turf.
  assert.ok(deepest > -0.01, `Under the grass: ${(deepest * 100).toFixed(1)} cm, ${deep}`)
}

// --- The same moment looks the same however it is reached, so a replay shows what was played. ---
{
  const run = (rate: number) => {
    const keeper = buildRig(1)
    for (let i = 0; i <= 0.9 * rate; i++) {
      const t = i / rate
      const r = t > 0.7 ? (t - 0.7) / 0.9 : -1
      const size = t < 0.35 ? 0 : Math.min(1, 0.09 * Math.exp(10 * (t - 0.35)))
      keeper.step({ at: new V(), heading: 0, clock: t, ...still, goalkeeping: { dive: size * (r < 0 ? 1 : 1 - smooth((r - 0.23) / 0.77)), height: 1.1, recovery: r } })
    }
    return ['Pelvis', 'Head', 'L_Hand', 'R_Hand', 'L_Foot', 'R_Foot'].map((n) => keeper.pos(n))
  }
  const a = run(60), b = run(120)
  const gap = Math.max(...a.map((p, i) => p.distanceTo(b[i])))
  assert.ok(gap < 0.12, `A save drawn at another frame rate is ${gap.toFixed(2)} m apart`)
}
console.log(`Captured actions passed${has('save_mid') ? '' : ' with the coded poses; this motion file has no captured saves'}`)

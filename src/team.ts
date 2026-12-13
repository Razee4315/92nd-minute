import * as T from 'three'
import { Vector3 as V } from 'three'
import { players, position, velocity, smooth, clamp, hits, ball, flights, type Player } from './play'
import { shoes } from './equipment'
import { leftAnkle, tilt } from './strike'
import { model } from './model'
import { scene, shadow } from './stage'
import gait from '../data/gait.json'

const floor = new V(0, -1, 0),
  up = new V(0, 1, 0)
function gaitSample(phase: number) {
  const f = (((phase % 1) + 1) % 1) * gait.length,
    i = Math.floor(f) % gait.length
  return gait[i].map((v, j) => T.MathUtils.lerp(v, gait[(i + 1) % gait.length][j], f % 1))
}
// Integrate cadence once so seeking in either direction gives identical feet.
function cadence(p: Player) {
  const cycles = [p.id * 0.137]
  for (let i = 1; i <= 1800; i++) {
    const speed = velocity(p, i / 100 - 15).length()
    cycles.push(cycles[i - 1] + Math.min(2.14, 0.44 + Math.sqrt(speed) * 0.565) / 100)
  }
  return (t: number) => {
    const f = (t + 15) * 100,
      i = Math.floor(f)
    return T.MathUtils.lerp(cycles[i], cycles[i + 1], f - i)
  }
}
export const team = players.map((p) => {
  const { root, bones, animate } = model(p)
  const footwear = p.id === 10 ? shoes(bones) : null
  scene.add(root)
  root.castShadow = true
  root.receiveShadow = true
  const size = root.scale.x,
    phaseAt = cadence(p)
  const shade = shadow(1.25),
    keeper = p.id === -1
  const contacts = hits.filter((h) => h.id === p.id)
  function limb(i: number, a: V, b: V, length: number) {
    const v = b.clone().sub(a)
    bones[i].position.copy(a)
    bones[i].scale.y = v.length() / length
    bones[i].quaternion.setFromUnitVectors(floor, v.normalize())
  }
  return (t: number, close = false) => {
    animate(t, close)
    footwear?.(close)
    const v = velocity(p, t),
      speed = v.length(),
      run = clamp(speed / 6),
      loc = position(p, t)
    const dive = keeper ? smooth((t - 0.255) / 0.565) : 0
    const lift = keeper ? Math.sin(clamp((t - 0.25) / 0.64) * Math.PI) : 0
    const celebrate =
      p.id > 1
        ? smooth((t - 0.67 - (p.id % 5) * 0.13) / 0.6) *
          (p.id === 10 ? 1 : 0.56 + 0.35 * Math.sin(p.id * 4))
        : 0
    const target = ball(t).p.sub(loc)
    const heading = keeper
      ? -Math.PI / 2 + Math.atan2(-target.z, Math.max(5, -target.x)) * 0.65
      : Math.atan2(v.x, v.z)
    const local = (vec: V) => vec.applyAxisAngle(up, -heading)
    const look = local(target.clone())
    let phase = phaseAt(t)
    const kick = contacts.find((k) => Math.abs(k.t - t) < 0.42)
    const delta = kick ? t - kick.t : 1
    const blend = 1 - smooth((Math.abs(delta) - 0.08) / 0.26)
    if (kick) {
      const shift = (kick.side === 1 ? 0 : 0.5) - phaseAt(kick.t)
      phase += (shift - Math.round(shift)) * (1 - smooth((Math.abs(delta) - 0.1) / 0.31))
    }
    const sample = gaitSample(phase)
    const height = 0.877 + (sample[0] - 17.45) * 0.052 * run - 0.065 * blend - (keeper ? 0.13 : 0)
    const hip = new V(0, height, 0)
    root.position.copy(loc)
    // Hold the keeper's weight over the planted leg before lateral takeoff.
    if (keeper) root.position.z += 0.61 * smooth((t - 0.23) / 0.36) * (1 - smooth((t - 0.65) / 0.51))
    root.rotation.set(0, heading, dive * 1.47, 'YXZ')
    root.position.y = dive * (0.267 - height * Math.cos(dive * 1.47)) * size + 0.14 * lift
    shade.position.copy(loc).y = 0.008
    const body = bones[0]
    body.position.copy(hip)
    body.rotation.set(
      0.06 + run * 0.16 + blend * 0.12,
      (sample[10] || 0) * 1.8 + blend * (kick?.side ?? 0) * 0.23,
      -sample[10] * run,
      'YXZ',
    )
    const point = (x: number, y: number, z: number) =>
      new V(x, y, z).applyQuaternion(body.quaternion).add(hip)
    bones[1].position.copy(point(0, 0.674, 0.053))
    bones[1].rotation.set(
      0.07 + clamp(1 - look.length() / 5) * 0.33,
      T.MathUtils.clamp(Math.atan2(look.x, look.z), -0.97, 0.97),
      0,
      'YXZ',
    )
    const rate = (phaseAt(t + 0.005) - phaseAt(t - 0.005)) * 100
    for (const j of [0, 1]) {
      const dir = j ? -1 : 1,
        leg = 2 + j * 6,
        arm = leg + 3
      const cycle = phase + j * 0.5,
        age = cycle - Math.round(cycle),
        m = gaitSample(cycle)
      const stance = Math.min(0.23, (0.31 * size * rate) / Math.max(speed, 1))
      const swing = smooth((Math.abs(age) - stance) / 0.13)
      const plant = position(p, t - age / rate)
        .sub(loc)
        .divideScalar(size)
      const ankle = local(plant).add(new V(dir * (keeper ? 0.24 : 0.105), 0.085, 0))
      const air = Math.max(0, (m[2] + 15.95) * 0.046) * (0.27 + run * 0.8)
      ankle.lerp(
        new V(dir * 0.115, 0.085 + air, Math.max(-0.695, m[3] * 0.069) * (0.32 + 0.78 * run)),
        swing,
      )
      let toe = clamp(air * 3) * 0.78 * swing,
        twist = 0
      if (kick && kick.side === -dir) {
        const out = flights[hits.indexOf(kick)].initial.clone().setY(0).normalize()
        const aim = local(out)
        twist = Math.atan2(aim.x, aim.z) * blend
        const contact = local(kick.p.clone().sub(loc)).divideScalar(size)
        contact.addScaledVector(aim, -(0.191 + 0.105 / size))
        const wind = Math.sin(Math.PI * 0.5 * clamp(-delta / 0.165))
        const follow = Math.sin(Math.PI * 0.5 * clamp(delta / 0.165))
        contact.y = 0.089 + (kick.t === 0 ? 0.48 : 0.24) * wind + (kick.t === 0 ? 0.39 : 0.19) * follow
        contact.addScaledVector(aim, follow * 0.96 - wind * 1.27)
        ankle.lerp(contact, blend)
        toe *= 1 - blend
      }
      if (p.id === 10 && Math.abs(t) < 0.18) {
        const w = 1 - smooth((Math.abs(t) - 0.062) / 0.118)
        if (!j) {
          ankle.lerp(local(leftAnkle(t, size).sub(loc)).divideScalar(size), w)
          toe = T.MathUtils.lerp(toe, tilt, w)
          twist = T.MathUtils.lerp(twist, Math.PI / 2 - heading, w)
        } else {
          ankle.lerp(local(new V(91.175, 0.079, -1.99).sub(loc)).divideScalar(size), w)
          toe *= 1 - w
          twist = T.MathUtils.lerp(twist, Math.PI / 2 - heading, w)
        }
      }
      if (dive) ankle.lerp(new V(dir * 0.18, 0.03, dir * 0.31), dive)
      const a = hip.clone().add(new V(dir * 0.092, 0, 0))
      const diff = ankle.clone().sub(a),
        len = diff.length()
      if (len > 0.922) ankle.copy(a).addScaledVector(diff, 0.922 / len)
      const axis = diff.normalize()
      const bend = new V(dir * 0.12, 0, 1)
      bend.addScaledVector(axis, -bend.dot(axis)).normalize()
      const knee = a
        .clone()
        .lerp(ankle, 0.5)
        .addScaledVector(bend, Math.sqrt(Math.max(0.001, 0.425 ** 2 - len * len * 0.25)))
      limb(leg, a, knee, 0.425)
      limb(leg + 1, knee, ankle, 0.425)
      bones[leg + 2].position.copy(ankle)
      bones[leg + 2].rotation.set(toe, twist, 0, 'YXZ')
      const shoulder = point(dir * 0.209, 0.462, 0)
      const reach = keeper ? 1 : Math.max(blend * 0.75, celebrate)
      const upper = new V(dir * (Math.abs(m[4]) + 0.12), m[5], m[6] * run)
      const lower = new V(dir * m[7] * run, m[8] * run - 0.57 * (1 - run), m[9])
      upper.lerp(
        keeper
          ? new V(dir * (0.76 - 0.68 * dive), -0.7 + dive * 1.7, 0.25)
          : new V(dir, -0.24 + celebrate * (0.61 + dir * 0.25), 0.08),
        reach,
      )
      lower.lerp(
        keeper
          ? new V(dir * (0.24 - 0.28 * dive), -0.31 + dive * 1.3, 0.68)
          : new V(dir, 0.02 + celebrate * 0.27, 0.29),
        reach,
      )
      if (keeper && j === 0) {
        const extend = smooth((t - 0.41) / 0.17) * (1 - smooth((t - 0.65) / 0.24))
        const inv = root.quaternion.clone().invert()
        upper.lerp(new V(-0.12, 0.16, -0.24).applyQuaternion(inv), extend)
        lower.lerp(new V(-0.15, 0.066, -0.22).applyQuaternion(inv), extend)
      }
      const elbow = shoulder.clone().addScaledVector(upper.normalize(), 0.302)
      const hand = elbow.clone().addScaledVector(lower.normalize(), 0.264)
      limb(arm, shoulder, elbow, 0.302)
      limb(arm + 1, elbow, hand, 0.264)
      bones[arm + 2].position.copy(hand)
      bones[arm + 2].quaternion.copy(bones[arm + 1].quaternion)
    }
  }
})

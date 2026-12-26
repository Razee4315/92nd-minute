import { Vector3 } from 'three'
import { surfaceProbe } from './surface-probe.mjs'

// Follow tools/touch-cases.mjs exactly. Warm the gait with the whole tape
// even if the report only needs its last six frames. Skinning the geometry
// is the expensive part and is only necessary inside the measurement window.
const measuredJoint = /Thigh|Calf|Foot|Toe|UpperArm|Forearm|Hand|Spine|Neck|Head|Pelvis/
const round = x => Math.round(1000 * x) / 1000
const mm = x => round(1000 * x)
const vectorFields = ['at', 'watch', 'velocity', 'ballTarget', 'face', 'rival']

export function replayCases(rig, cases, { tail = 6, details = false } = {}) {
  const { byNumber, scene, crush } = rig
  const probes = new Map()
  return cases.map(c => {
    const actor = byNumber.get(c.n)
    actor.group.visible = true
    if (!probes.has(c.n)) probes.set(c.n, surfaceProbe(actor, c.n, scene))
    const measure = probes.get(c.n)
    const bones = actor.pose.bones
    const last = bones.map(b => b.quaternion.clone())
    const samples = []
    let max = 0, joint = ''
    for (const [i, input] of c.tape.entries()) {
      const p = { ...input }
      for (const key of vectorFields) if (p[key]) p[key] = new Vector3().copy(p[key])
      const ballVelocity = p.velocity
      if (p.carried) p.velocity = undefined
      if (!i) actor(-1.3, { ...p, clock: p.clock - 1 })
      actor(-1.3, p)
      p.velocity = ballVelocity
      // Start the angle measurement one pose before the requested window.
      if (i < c.tape.length - tail - 1) continue
      const dt = i ? p.clock - c.tape[i-1].clock : 0
      let step = 0, which = ''
      const leaders = []
      for (let k = 0; k < bones.length; k++) {
        const bone = bones[k]
        if (dt && measuredJoint.test(bone.name)) {
          const turn = last[k].angleTo(bone.quaternion) * 180 / Math.PI / (dt * 60)
          // Several joints can hit the same rate limit. Different V8
          // builds can select a different winner by one floating point bit.
          if (round(turn) > round(step)) leaders.length = 0
          if (round(turn) > 0 && round(turn) >= round(step)) leaders.push(bone.name)
          if (turn > step) { step = turn; which = bone.name }
        }
        last[k].copy(bone.quaternion)
      }
      if (i < c.tape.length - tail) continue
      if (step > max) { max = step; joint = which }
      const power = Math.max(.18, Math.min(1, p.velocity.length() / 24))
      const r = measure(p.watch, p.face, p.at, p.velocity, crush(Math.abs(p.kicking)) * power)
      const sample = {
        t: round(p.clock), gap: mm(r.gap), part: r.nearest, turf: mm(Math.min(...r.low)),
        joint: which, step: round(step), claim: p.claim, claiming: round(p.claiming),
        height: round(p.watch.y), ahead: round(p.watch.clone().sub(p.at).dot(p.face)),
      }
      if (![sample.gap, sample.step, sample.turf].every(Number.isFinite))
        throw Error('Invalid geometry in match ' + c.seed + ' at ' + sample.t)
      if (leaders.length > 1) sample.jointTies = leaders
      if (details) {
        // World-space positions in metres, each sole and boot gap in mm.
        Object.assign(sample, {
          ball: p.watch.toArray(), velocity: p.velocity.toArray(), at: r.pos, face: r.face,
          target: p.ballTarget?.toArray(), left: r.L, right: r.R, spine: r.spine,
          sole: r.low.map(mm), boots: r.clearance.map(mm), bank: r.bank, pitch: r.pitch,
          shoulder: r.shoulder, hips: r.hip,
        })
      }
      samples.push(sample)
    }
    actor.group.visible = false
    const lastSample = samples.at(-1)
    if (!lastSample) throw Error('Empty tape at ' + c.at)
    return {
      name: c.name, seed: c.seed, at: c.at, prev: c.mm, n: c.n,
      gap: lastSample.gap, part: lastSample.part, joint, max: round(max), samples,
    }
  })
}

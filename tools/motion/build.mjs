// Build public/players/motion.bin from the approved captures.
//   node tools/motion/build.mjs <base motion.json> <rocketbox fbx dir> <cmu bvh dir> [out]
// The base JSON is the rig plus the ten original Rocketbox clips written by tools/pack.mjs.
// Layout: uint32 header length, JSON header, padding to 2 bytes, then int16 rows of
// pelvis x,y,z (1/8192 m) followed by 22 quaternions (1/32767), one row per frame.
import * as T from 'three'
import { readFileSync, writeFileSync } from 'node:fs'
import { core, forward, readCmu, readRocketbox, skeleton } from './sources.mjs'

const { Quaternion: Q, Vector3: V } = T
const [, , base, rbDir, cmuDir, out = 'public/players/motion.bin'] = process.argv
const { rig, clips: old } = JSON.parse(readFileSync(base, 'utf8'))
const sk = skeleton(rig)
const up = new V(0, 1, 0)
const cache = new Map()
function source(name) {
  if (!cache.has(name))
    cache.set(name, name.startsWith('m_')
      ? readRocketbox(`${rbDir}/${name}.max.fbx`, sk, 60)
      : readCmu(`${cmuDir}/${name}.bvh`, sk, 60))
  return cache.get(name).frames.map((f) => ({ pelvis: f.pelvis.clone(), q: f.q.map((q) => q.clone()) }))
}
function original(name) {
  const local = rig.map((r) => new Q(...r.slice(5)).normalize())
  return old[name].frames.map((row) => {
    const all = local.map((q) => q.clone())
    old[name].ids.forEach((b, i) => all[b].fromArray(row, 1 + i * 4).normalize())
    const q = sk.bones.map((b) => all[b])
    q[0] = sk.root.clone().invert().multiply(all[0]).multiply(q[0]).normalize()
    return { pelvis: new V(0, row[0], 0), q }
  })
}
// Turn the whole performance about the vertical axis through the origin.
function yaw(frame, angle) {
  const r = new Q().setFromAxisAngle(up, angle)
  frame.pelvis.applyQuaternion(r)
  frame.q[0].premultiply(sk.root).premultiply(r).premultiply(sk.root.clone().invert()).normalize()
}
function mix(a, b, u) {
  return { pelvis: a.pelvis.clone().lerp(b.pelvis, u), q: a.q.map((q, i) => q.clone().slerp(b.q[i], u)) }
}
const at = (frames, f) => {
  const i = Math.max(0, Math.min(frames.length - 1, Math.floor(f)))
  return mix(frames[i], frames[Math.min(frames.length - 1, i + 1)], Math.max(0, f - i))
}
const facing = (frame) => {
  const f = new V(0, 0, 1).applyQuaternion(
    sk.root.clone().multiply(frame.q[0]).multiply(sk.restWorld[0].clone().invert()))
  return Math.atan2(f.x, f.z)
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * One stride, phase 0 at the left mid-stance, 0.5 at the right. `left0`, `right`, `left1` are
 * source frames of those moments. Travel is taken out so the feet treadmill beneath the hips.
 */
function cycle(frames, left0, right, left1, count, loop = false) {
  const n = frames.length - 1
  if (loop) {
    const drift = frames[n].pelvis.clone().sub(frames[0].pelvis).setY(0)
    frames.forEach((f, i) => f.pelvis.addScaledVector(drift, -i / n))
  }
  const pick = (f) => (loop ? at(frames, ((f % n) + n) % n) : at(frames, f))
  const first = pick(left0), last = pick(left1)
  const turn = loop ? 0 : wrap(facing(last) - facing(first))
  const travel = last.pelvis.clone().sub(first.pelvis).setY(0)
  const origin = first.pelvis.clone().setY(0)
  const list = []
  for (let i = 0; i < count; i++) {
    const p = i / count
    const f = p < 0.5 ? left0 + (right - left0) * p * 2 : right + (left1 - right) * (p - 0.5) * 2
    const pose = pick(f)
    if (!loop) {
      // Spread whatever fails to close at the seam over the whole stride.
      const u = (f - left0) / (left1 - left0)
      // Capture stages put the origin metres away; turn about the hips instead.
      pose.pelvis.addScaledVector(travel, -u).sub(origin)
      yaw(pose, -turn * (u - 0.5))
      pose.pelvis.y -= (last.pelvis.y - first.pelvis.y) * (u - 0.5)
      pose.q.forEach((q, j) => {
        const miss = first.q[j].clone().multiply(last.q[j].clone().invert())
        if (j === 0) {
          const spin = sk.root.clone().invert().multiply(new Q().setFromAxisAngle(up, -turn)).multiply(sk.root)
          miss.copy(first.q[0]).multiply(spin.multiply(last.q[0]).invert())
        }
        q.premultiply(new Q().slerp(miss, u - 0.5))
      })
    }
    list.push(pose)
  }
  const mean = list.reduce((a, f) => a.add(f.pelvis), new V()).divideScalar(count)
  const lean = list.reduce((a, f) => a + facing(f), 0) / count
  for (const f of list) {
    f.pelvis.x -= mean.x
    f.pelvis.z -= mean.z
    yaw(f, -lean)
  }
  return list
}
const twin = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 6, 7, 8, 9, 18, 19, 20, 21, 14, 15, 16, 17]
function mirrored(f) {
  const q = twin.map((from, j) => {
    const a = f.q[from]
    if (j) return new Q(-a.x, -a.y, a.z, a.w)
    const p = sk.root.clone().multiply(a)
    return sk.root.clone().invert().multiply(new Q(p.z, p.w, p.x, p.y))
  })
  return { pelvis: new V(-f.pelvis.x, f.pelvis.y, f.pelvis.z), q }
}
// A stroll across a studio wanders. Averaging each step with its mirror image walks it straight.
function even(frames, sway) {
  const n = frames.length
  const list = frames.map((f, i) => mix(f, mirrored(frames[(i + n / 2) % n]), 0.5))
  for (const f of list) f.pelvis.x *= sway
  return list
}
// Foot travel while planted gives the speed the treadmill was recorded at.
function gait(frames, seconds) {
  const n = frames.length
  const w = frames.map((f) => forward(sk, f).pos)
  const floor = Math.min(...w.flatMap((p) => [p[17].y, p[21].y]))
  let sum = 0, hits = 0
  const touch = []
  for (const [side, toe] of [17, 21].entries()) {
    const on = w.map((p) => p[toe].y < floor + 0.02 && p[toe - 1].y < floor + 0.17)
    // The ball of the foot is down for longer than the flat sole: it leaves last.
    for (let i = 0; i < n * 4; i++) {
      if (w[Math.floor(i / 4) % n][toe].y * (1 - (i % 4) / 4) + w[(Math.floor(i / 4) + 1) % n][toe].y * ((i % 4) / 4) > floor + 0.022) continue
      const age = i / 4 / n + 0.5 * side
      touch.push(age - Math.round(age))
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      if (!on[i] || !on[j]) continue
      const v = ((w[i][toe].z - w[j][toe].z) * n) / seconds
      if (v < 0.35) continue
      sum += v
      hits++
    }
  }
  const speed = sum / hits
  touch.sort((a, b) => a - b)
  return {
    speed: +speed.toFixed(3), stride: +(speed * seconds).toFixed(3), floor: +floor.toFixed(4),
    stance: [+touch[Math.floor(touch.length * 0.02)].toFixed(3), +touch[Math.floor(touch.length * 0.98)].toFixed(3)],
  }
}

const clips = []
function add(name, frames, fps, extra = {}) {
  clips.push({ name, fps, frames, ...extra })
}
function stride(name, frames, seconds, extra) {
  // Rest the lowest toe exactly on the bind pose's ground.
  const drop = gait(frames, seconds).floor - sk.restPos[17].y
  for (const f of frames) f.pelvis.y -= drop
  add(name, frames, +(frames.length / seconds).toFixed(3), { loop: true, ...gait(frames, seconds), ...extra })
}
const s60 = (a, b) => (b - a) / 60
stride('walk_a', even(cycle(source('16_13'), 50, 84, 118, 34), 0.2), s60(50, 118))
stride('walk_b', even(cycle(source('16_11'), 76, 110, 145, 34), 0.5), s60(76, 145))
stride('jog_a', cycle(source('16_35'), 8, 31.5, 55.5, 26), s60(8, 55.5))
stride('jog_b', cycle(source('m_run_slow_02'), 22, 45, 22 + 48, 26, true), 48 / 60)
stride('run_a', cycle(source('09_01'), 4, 25, 47, 24), s60(4, 47))
stride('run_b', cycle(source('m_run_neutral'), 21, 43.5, 21 + 46, 24, true), 46 / 60)
// The same runner a few strides out of the blocks, still leaning into the drive.
stride('drive', cycle(source('127_06'), 38.5, 57.5, 77, 24), s60(38.5, 77))
stride('sprint_a', cycle(original('run_fast_01'), -0.4, 8.7, 17.6, 22, true), 18 / 30)
stride('sprint_b', cycle(original('run_fast_02'), 8.4, 0.2 + 16, 8.4 + 16, 22, true), 16 / 30)

// Strikes: origin on the ground under the hips at contact, ball travelling along +Z.
function strike(name, file, contact, aim, before = 34, after = 48) {
  const src = source(file)
  const list = []
  for (let f = contact - before; f <= contact + after; f++) list.push(at(src, f))
  for (const f of list) yaw(f, -aim)
  const hit = forward(sk, list[before]).pos
  const o = hit[0].clone().setY(0)
  for (const f of list) f.pelvis.sub(o)
  // Path of the body itself, smoothed, so play can move the player at any other speed.
  const raw = list.map((f) => f.pelvis.clone())
  const path = raw.map((_, i) => {
    let x = 0, z = 0, w = 0
    for (let j = -16; j <= 16; j++) {
      const p = raw[Math.max(0, Math.min(raw.length - 1, i + j))]
      const k = Math.exp(-(j * j) / 72)
      x += p.x * k; z += p.z * k; w += k
    }
    return [x / w, z / w]
  })
  const zero = path[before]
  const trail = path.map(([x, z]) => [+(x - zero[0]).toFixed(4), +(z - zero[1]).toFixed(4)])
  list.forEach((f, i) => {
    f.pelvis.x -= trail[i][0]
    f.pelvis.z -= trail[i][1]
  })
  add(name, list, 60, { contact: before, trail })
}
strike('kick_pass', '10_05', 151, 0.0)
strike('kick_push', '10_03', 70, 0.05)
strike('kick_drive', '11_01', 205, 0.0)
strike('kick_power', '10_06', 206, 0.05)
strike('kick_loft', '10_01', 300, -0.02)
strike('kick_curl', '10_02', 177, 0.0)

// Standing pieces: keep the feet over the origin and the hips facing +Z.
function piece(name, frames, from, to, fps, rate = 60, extra = {}) {
  const list = []
  for (let f = from; f <= to + 1e-6; f += rate / fps) list.push(at(frames, f))
  const turn = list.reduce((a, f) => a + facing(f), 0) / list.length
  for (const f of list) yaw(f, -turn)
  const foot = list.map((f) => forward(sk, f).pos).reduce((a, p) => a.add(p[16]).add(p[20]), new V())
  foot.divideScalar(list.length * 2).setY(0)
  for (const f of list) f.pelvis.sub(foot)
  add(name, list, fps, extra)
}
piece('idle_a', original('idle_breathe_01'), 0, 82, 10, 30)
piece('idle_b', source('m_idle_breathe_02'), 0, 600, 6)
piece('ready', source('10_06'), 34, 104, 10)
piece('arms_up', source('m_cheer_04'), 24, 268, 20)
piece('crouch_clap', source('m_cheer_01'), 96, 420, 20)
piece('shout', source('m_cheer_01'), 680, 860, 20)
piece('come_on', source('m_cheer_05'), 200, 360, 20)
piece('arm_pump', source('m_cheer_01'), 1000, 1150, 20)
piece('wave', source('m_cheer_03'), 24, 200, 20)
piece('applaud', source('m_claphands_01'), 27, 276, 30)

// The opening film samples the original clips by name.
for (const name of ['run_slow_01', 'run_neutral_01', 'run_fast_01', 'run_fast_02', 'run_start', 'walk_to_run', 'run_to_walk', 'run_stop'])
  add(name, original(name), 30, { film: true })
add('idle_breathe_01', original('idle_breathe_01').filter((_, i) => i % 2 === 0), 15, { film: true })
add('cheer_02', original('cheer_02').filter((_, i) => i % 5 === 0), 6, { film: true })

// A loose hand, averaged from the running clip.
const hand = {}
const neutral = old.run_neutral_01
rig.forEach(([name], b) => {
  if (!name.includes('Finger')) return
  const i = neutral.ids.indexOf(b)
  const q = new Q(...rig[b].slice(5)).normalize()
  if (i >= 0) {
    const sum = [0, 0, 0, 0]
    for (const row of neutral.frames) for (let k = 0; k < 4; k++) sum[k] += row[1 + i * 4 + k]
    q.fromArray(sum).normalize()
  }
  hand[name] = q.toArray().map((v) => +v.toFixed(4))
})

let offset = 0
const width = 3 + core.length * 4
const rows = []
const index = clips.map(({ frames, ...meta }) => {
  let previous
  for (const f of frames) {
    const row = [f.pelvis.x, f.pelvis.y, f.pelvis.z].map((v) => Math.round(v * 8192))
    f.q.forEach((q, i) => {
      // Neighbouring frames keep the same sign, so playback can blend components directly.
      if (previous && q.dot(previous.q[i]) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      if (!previous && q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      row.push(...q.toArray().map((v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)))
    })
    previous = f
    rows.push(row)
  }
  const entry = { ...meta, at: offset, count: frames.length }
  offset += frames.length
  return entry
})
if (rows.some((r) => r.length !== width || r.some((v) => !(Math.abs(v) <= 32767)))) throw Error('Row out of range')
const compact = rig.map((r) => r.map((v, i) => (i > 1 ? +(+v).toFixed(7) : v)))
let header = Buffer.from(JSON.stringify({ version: 1, core, rig: compact, hand, clips: index }))
if (header.length % 2) header = Buffer.concat([header, Buffer.from(' ')])
const length = Buffer.alloc(4)
length.writeUInt32LE(header.length)
const body = Buffer.from(Int16Array.from(rows.flat()).buffer)
writeFileSync(out, Buffer.concat([length, header, body]))
console.log(out, ((4 + header.length + body.length) / 1024).toFixed(0) + ' kB', rows.length, 'frames')
for (const c of index) console.log(c.name.padEnd(16), c.count, c.speed ? `v ${c.speed} stride ${c.stride} stance ${c.stance} floor ${c.floor}` : '')

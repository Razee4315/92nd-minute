// Put the Colab export on the game's rig and join it to the clips already shipped.
//   node tools/gpu/motion/import.mjs <football-motion.bin> <new motion.bin> [options]
//     --base <file>        clips to join, public/players/motion.bin by default; never written to
//     --pick a=2,b=3       use another take for a clip
//     --only a,b           bring in just these clips
//     --skip a,b           leave these out
//     --failed             also bring in takes the pipeline marked as failed
// Existing rows are copied as they are and existing header entries are kept, so old clips decode to
// the same numbers. New ones follow the strikes: origin under the hips at `contact`, `trail` beside.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Matrix4, Quaternion as Q, Vector3 as V } from 'three'
import { core, forward, legs2, skeleton } from '../../motion/sources.mjs'

const live = 'public/players/motion.bin'
const width = 3 + core.length * 4

export function open(buffer) {
  const size = buffer.readUInt32LE(0)
  return { header: JSON.parse(buffer.subarray(4, 4 + size).toString()), body: buffer.subarray(4 + size) }
}

const rows = (body) => new Int16Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength))

export function retarget(sk, source, clip, data) {
  const n = source.neutral.map((p) => new V(...p))
  const limb = [7, 8, 11, 12, 14, 15, 18, 19]
  // Turn each bone from its own bind direction to SOMA's, then let it follow SOMA's turn since then.
  const align = core.map((_, i) => {
    const q = sk.restWorld[i].clone()
    const hand = i === 9 || i === 13
    if (!limb.includes(i) && !hand) return q
    const own = hand ? new V(1, 0, 0).applyQuaternion(q) : sk.restPos[i + 1].clone().sub(sk.restPos[i]).normalize()
    const aim = (hand ? n[i].clone().sub(n[i - 1]) : n[i + 1].clone().sub(n[i])).normalize()
    return q.premultiply(new Q().setFromUnitVectors(own, aim))
  })
  const legs = (a, b) => a[14].distanceTo(a[15]) + a[15].distanceTo(a[16]) + b[18].distanceTo(b[19]) + b[19].distanceTo(b[20])
  const scale = legs(sk.restPos, sk.restPos) / legs(n, n)
  // Both skeletons stand on the ground in their bind pose; their ankles sit at different heights.
  const rise = sk.restPos[16].y - (n[16].y - n[17].y + 0.028) * scale
  const middle = n[14].clone().add(n[18]).multiplyScalar(0.5)
  const thighs = sk.offset[14].clone().add(sk.offset[18]).multiplyScalar(0.5)
  const frames = []
  const roll = [0, 0]
  for (let f = 0; f < clip.count; f++) {
    const o = (clip.at + f) * 91
    const hips = new V(data[o], data[o + 1], data[o + 2]).divideScalar(4096)
    const turn = core.map((_, i) => new Q().fromArray(data, o + 3 + i * 4).normalize())
    const spot = [hips]
    for (let i = 1; i < core.length; i++) {
      const p = source.parent[i]
      spot.push(n[i].clone().sub(n[p]).applyQuaternion(turn[p]).add(spot[p]))
    }
    const world = turn.map((q, i) => q.clone().multiply(align[i]))
    const pelvis = middle.clone().applyQuaternion(turn[0]).add(hips).multiplyScalar(scale)
      .sub(sk.offset[1].clone().applyQuaternion(world[0])).sub(thighs.clone().applyQuaternion(world[1]))
    pelvis.y += rise
    const q = world.map((w, i) => (sk.parent[i] < 0 ? sk.root : world[sk.parent[i]]).clone().invert().multiply(w).normalize())
    const frame = { pelvis, q }
    legs2(sk, frame, [16, 20].map((i) => spot[i].clone().multiplyScalar(scale).setY(spot[i].y * scale + rise)))
    hinges(sk, frame, roll, f === 0)
    frames.push(frame)
  }
  ground(sk, frames)
  return frames
}

// The game's elbows and knees fold about one axis only, and its skin is made for that. Turn each
// upper bone so the fold falls on that axis, keep the forearm's own roll, and leave hands and feet
// exactly where and how they were.
function hinges(sk, frame, roll, first) {
  const { pos, rot } = forward(sk, frame)
  for (const a of [7, 11, 14, 18]) {
    const upper = pos[a + 1].clone().sub(pos[a]).normalize()
    const lower = pos[a + 2].clone().sub(pos[a + 1]).normalize()
    const bent = upper.clone().multiplyScalar(upper.dot(lower)).sub(lower)
    // A nearly straight limb has no clear fold; there the bone keeps the side it already faces.
    const sure = Math.min(1, Math.max(0, (bent.length() - 0.08) / 0.25))
    const own = new V(0, 1, 0).applyQuaternion(rot[a])
    own.addScaledVector(upper, -own.dot(upper)).normalize()
    if (bent.length() > 1e-4 && sure > 0) {
      bent.normalize()
      if (own.dot(bent) < -0.99) own.copy(bent)
      own.lerp(bent, sure).normalize()
    }
    const side = new V().crossVectors(upper, own).normalize()
    const world = new Q().setFromRotationMatrix(new Matrix4().makeBasis(upper, new V().crossVectors(side, upper), side))
    const inside = lower.clone().applyQuaternion(world.clone().invert())
    const fold = new Q().setFromUnitVectors(new V(1, 0, 0), inside)
    if (a < 14) {
      const flat = world.clone().multiply(fold)
      const was = new V(0, 1, 0).applyQuaternion(rot[a + 1]).applyQuaternion(flat.invert())
      // Follow the roll from frame to frame, so it cannot jump from one end of its range to the other.
      const j = a === 7 ? 0 : 1
      let turn = Math.atan2(was.z, was.y)
      if (!first) turn += Math.round((roll[j] - turn) / (2 * Math.PI)) * 2 * Math.PI
      roll[j] = turn
      fold.multiply(new Q().setFromAxisAngle(new V(1, 0, 0), Math.max(-1.3, Math.min(1.3, turn))))
    }
    const parent = rot[sk.parent[a]]
    frame.q[a] = parent.clone().invert().multiply(world).normalize()
    frame.q[a + 1] = fold.normalize()
    frame.q[a + 2] = world.clone().multiply(fold).invert().multiply(rot[a + 2]).normalize()
  }
}

// The game's body has its own proportions, so a hand or shoulder can end up a little under the grass.
const flesh = [0.11, 0.1, 0.11, 0.12, 0.06, 0.09, 0.06, 0.055, 0.045, 0.03, 0.06, 0.055, 0.045, 0.03, 0.08, 0.055, 0.045, 0, 0.08, 0.055, 0.045, 0]
// Lying down, the trunk rests on the turf. An arm or boot that dips a little is bent up by the game
// itself, and must not hold the whole body in the air.
const give = [0, 0, 0, 0, 0, 0, 0, 0, 0.045, 0.13, 0, 0, 0.045, 0.13, 0, 0.02, 0.09, 0.09, 0, 0.02, 0.09, 0.09]
export function lowest(sk, frame) {
  const { pos } = forward(sk, frame)
  const lying = Math.min(1, Math.max(0, (0.62 - pos[0].y) / 0.2))
  return Math.min(...pos.map((p, i) => p.y - (i === 17 || i === 21 ? sk.restPos[i].y : flesh[i]) + give[i] * lying))
}
function ground(sk, frames) {
  // Boots stand on the turf, whatever constant offset the source had.
  const standing = frames.filter((f) => f.pelvis.y > 0.62).map((f) => lowest(sk, f)).sort((a, b) => a - b)
  if (standing.length > 4) {
    const near = standing.filter((v) => v < standing[Math.floor(standing.length * 0.1)] + 0.03)
    const offset = Math.max(-0.1, Math.min(0.1, near[near.length >> 1]))
    for (const f of frames) f.pelvis.y -= offset * Math.min(1, Math.max(0, (f.pelvis.y - 0.4) / 0.22))
  }
  // Nor does anybody lie on air.
  const height = frames.map((f) => f.pelvis.y)
  const hover = frames.map((f, i) => {
    const speed = Math.abs(height[Math.min(height.length - 1, i + 1)] - height[Math.max(0, i - 1)]) / 2
    return Math.max(0, lowest(sk, f) - 0.005) * Math.min(1, Math.max(0, (0.5 - height[i]) / 0.12)) * Math.max(0, 1 - speed / 0.02)
  })
  soft(hover.map((v) => [v]), 2).forEach(([v], i) => (frames[i].pelvis.y -= v))
  const need = frames.map((f) => Math.max(0, -lowest(sk, f)))
  const wide = need.map((_, i) => Math.max(...need.slice(Math.max(0, i - 2), i + 3)))
  soft(wide.map((v) => [v]), 1.3).forEach(([v], i) => (frames[i].pelvis.y += v))
}
function soft(list, sigma) {
  const reach = Math.ceil(sigma * 3)
  return list.map((_, i) => {
    const out = list[0].map(() => 0)
    let sum = 0
    for (let j = -reach; j <= reach; j++) {
      const w = Math.exp(-(j * j) / (2 * sigma * sigma))
      list[Math.max(0, Math.min(list.length - 1, i + j))].forEach((v, k) => (out[k] += v * w))
      sum += w
    }
    return out.map((v) => v / sum)
  })
}

function pack(frames, contact) {
  const origin = frames[contact].pelvis.clone().setY(0)
  for (const f of frames) f.pelvis.sub(origin)
  const path = soft(frames.map((f) => [f.pelvis.x, f.pelvis.z]), 3)
  const zero = path[contact]
  const trail = path.map(([x, z]) => [+(x - zero[0]).toFixed(3), +(z - zero[1]).toFixed(3)])
  const out = new Int16Array(frames.length * width)
  let before
  frames.forEach((f, i) => {
    const row = [f.pelvis.x - trail[i][0], f.pelvis.y, f.pelvis.z - trail[i][1]].map((v) => Math.round(v * 8192))
    f.q.forEach((q, j) => {
      if (before ? q.dot(before.q[j]) < 0 : q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      row.push(...q.toArray().map((v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)))
    })
    if (row.some((v) => !(Math.abs(v) <= 32767))) throw Error('A row does not fit the file')
    out.set(row, i * width)
    before = f
  })
  return { out, trail }
}

export function join(exported, base, { pick = {}, only, skip = [], failed = false } = {}) {
  const from = open(exported)
  const to = open(base)
  if (from.header.kind !== '92nd-minute motion export' || from.header.version !== 1) throw Error('Not an export from the motion notebook')
  if (from.header.joints.length !== core.length) throw Error('The export has a different joint list')
  if (to.header.core.join() !== core.join()) throw Error('The base file has a different joint list')
  const sk = skeleton(to.header.rig)
  const data = rows(from.body)
  const report = []
  const parts = [to.body]
  const clips = [...to.header.clips]
  let at = to.body.length / 2 / width
  if (!Number.isInteger(at)) throw Error('The base file is cut short')
  const names = [...new Set(from.header.clips.map((c) => c.name))]
  for (const name of [...Object.keys(pick), ...(only ?? []), ...skip]) if (!names.includes(name)) throw Error(`The export has no clip called ${name}`)
  for (const name of names) {
    if ((only && !only.includes(name)) || skip.includes(name)) continue
    const takes = from.header.clips.filter((c) => c.name === name)
    if (pick[name] && !takes.some((t) => t.take === pick[name])) throw Error(`${name} has no take ${pick[name]}`)
    const order = pick[name] ? [takes.find((t) => t.take === pick[name]), ...takes.filter((t) => t.take !== pick[name])] : takes
    const good = order.filter((t) => failed || !t.fail || t.take === pick[name]).slice(0, takes[0].keep)
    if (!good.length) report.push(`${name.padEnd(16)} left out: ${takes[0].fail}`)
    good.forEach((take, k) => {
      const title = k ? `${name}_${'abc'[k]}` : name
      if (clips.some((c) => c.name === title)) throw Error(`${title} is already in the base file`)
      const { out, trail } = pack(retarget(sk, from.header, take, data), take.contact)
      const entry = { name: title, fps: take.fps, contact: take.contact, event: take.event, trail, sided: take.sided || undefined, group: take.group, of: k ? name : undefined, source: take.source.split(/[@+]/)[0], at, count: take.count }
      clips.push(JSON.parse(JSON.stringify(entry)))
      parts.push(Buffer.from(out.buffer))
      at += take.count
      report.push(`${title.padEnd(16)} ${String(take.count).padStart(3)} frames  ${take.event} at ${(take.contact / take.fps).toFixed(2)} s  score ${take.score}  ${take.source}`)
    })
  }
  let text = Buffer.from(JSON.stringify({ ...to.header, clips }))
  if (text.length % 2) text = Buffer.concat([text, Buffer.from(' ')])
  const size = Buffer.alloc(4)
  size.writeUInt32LE(text.length)
  return { file: Buffer.concat([size, text, ...parts]), report, added: clips.slice(to.header.clips.length) }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const option = (name) => {
    const i = args.indexOf(`--${name}`)
    return i < 0 ? undefined : args.splice(i, 2)[1]
  }
  const list = (s) => s?.split(',').filter(Boolean)
  const failed = args.includes('--failed') && !!args.splice(args.indexOf('--failed'), 1)
  const base = option('base') ?? live
  const pick = Object.fromEntries((list(option('pick')) ?? []).map((s) => [s.split('=')[0], +s.split('=')[1]]))
  const only = list(option('only'))
  const skip = list(option('skip')) ?? []
  const [from, to] = args
  if (!from || !to) throw Error('Usage: node tools/gpu/motion/import.mjs <football-motion.bin> <new motion.bin> [--base file] [--pick clip=take] [--only a,b] [--skip a,b] [--failed]')
  if ([live, base].some((p) => resolve(p) === resolve(to))) throw Error('Write to a new file, then compare it before replacing the shipped one')
  const { file, report } = join(readFileSync(from), readFileSync(base), { pick, only, skip, failed })
  writeFileSync(to, file)
  console.log(report.join('\n'))
  console.log(`${to}: ${(file.length / 1024).toFixed(0)} kB, was ${(readFileSync(base).length / 1024).toFixed(0)} kB`)
}

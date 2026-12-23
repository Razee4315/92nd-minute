// Put pack two on the game's rig and join it to a motion file, after or without pack one.
//   node tools/gpu/motion2/import.mjs <football-motion-2.bin> <new motion.bin> [options]
//     --base <file>        file to join, public/players/motion.bin by default; never written to
//     --phone              one take of each clip marked for phones
//     --groups shot,after  bring in just these groups
//     --pick a=2,b=3  --only a,b  --skip a,b  --failed      as in tools/gpu/motion/import.mjs
// Loops come in like the strides already shipped: hips on the spot, phase 0 at the left mid-stance,
// `speed`, `stride` and `stance`, plus `toward`, the direction of travel in degrees from the way he
// faces (90 is his left). Chained clips say in `enter` and `leave` which stride they meet, at which
// phase, speed and heading. Everything else is a contact clip, as in pack one.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Vector3 as V } from 'three'
import { core, skeleton } from '../../motion/sources.mjs'
import { open, retarget } from '../motion/import.mjs'

const live = 'public/players/motion.bin'
const width = 3 + core.length * 4
const round = (v, n = 4) => +v.toFixed(n)

/** The game's body against the export's: every distance and speed is multiplied by this. */
export function measure(sk, neutral) {
  const n = neutral.map((p) => new V(...p))
  const legs = (a) => [[14, 15], [15, 16], [18, 19], [19, 20]].reduce((sum, [i, j]) => sum + a[i].distanceTo(a[j]), 0)
  return legs(sk.restPos) / legs(n)
}

function write(frames, place) {
  const out = new Int16Array(frames.length * width)
  let before
  frames.forEach((f, i) => {
    const row = place(f.pelvis, i).map((v) => Math.round(v * 8192))
    f.q.forEach((q, j) => {
      if (before ? q.dot(before.q[j]) < 0 : q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      row.push(...q.toArray().map((v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)))
    })
    if (row.some((v) => !(Math.abs(v) <= 32767))) throw Error('A row does not fit the file')
    out.set(row, i * width)
    before = f
  })
  return out
}

/** One cycle, retargeted as the middle of three so nothing can notice the seam. */
function cycle(sk, source, take, data) {
  const long = new Int16Array(take.count * 3 * 91)
  const one = data.subarray(take.at * 91, (take.at + take.count) * 91)
  for (let k = 0; k < 3; k++) long.set(one, k * one.length)
  // Quaternions may change sign across the seam; that would confuse nothing but is tidied in write().
  const frames = retarget(sk, source, { at: 0, count: take.count * 3 }, long).slice(take.count, take.count * 2)
  return write(frames, (p) => [p.x, p.y, p.z])
}

function smoothPath(points, sigma) {
  const reach = Math.ceil(sigma * 3)
  return points.map((_, i) => {
    let x = 0, z = 0, sum = 0
    for (let j = -reach; j <= reach; j++) {
      // Ahead of the first frame and behind the last he keeps his speed, so the trail begins at full pace.
      const k = i + j, end = points.length - 1
      const a = k < 0 ? [2 * points[0][0] - points[Math.min(end, -k)][0], 2 * points[0][1] - points[Math.min(end, -k)][1]]
        : k > end ? [2 * points[end][0] - points[Math.max(0, 2 * end - k)][0], 2 * points[end][1] - points[Math.max(0, 2 * end - k)][1]] : points[k]
      const w = Math.exp(-(j * j) / (2 * sigma * sigma))
      x += a[0] * w; z += a[1] * w; sum += w
    }
    return [x / sum, z / sum]
  })
}

/** Where the hips of a shipped stride sit beside their own path, `f` frames of the clip into it. */
function beside(stride, end, f, fps) {
  const n = stride.count
  const at = ((((end.phase + (f * end.rate) / fps / (n / stride.fps)) % 1) + 1) % 1) * n
  const i = Math.floor(at) % n, j = (i + 1) % n, u = at - Math.floor(at)
  const [x, z] = [0, 2].map((k) => (stride.row(i)[k] * (1 - u) + stride.row(j)[k] * u) / 8192)
  const a = (end.heading * Math.PI) / 180
  return [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)]
}

function single(sk, source, take, data, strides) {
  const frames = retarget(sk, source, take, data)
  const raw = frames.map((f) => [f.pelvis.x, f.pelvis.z])
  const path = smoothPath(raw, 3)
  // At a chained end the path is the stride's own, so hips and speed carry over without a step.
  const last = take.count - 1, whole = 3, fade = 7
  for (const end of ['enter', 'leave']) {
    const e = take[end], stride = e?.exact && strides(e.gait)
    if (!stride) continue
    let miss
    for (let k = 0; k <= whole + fade; k++) {
      const f = end === 'enter' ? k : last - k
      if (k <= whole) {
        const [x, z] = beside(stride, e, end === 'enter' ? k : -k, take.fps)
        const now = [raw[f][0] - (e.speed ? x : 0), raw[f][1] - (e.speed ? z : 0)]
        miss = [now[0] - path[f][0], now[1] - path[f][1]]
        path[f] = now
      } else {
        const u = 1 - (k - whole) / (fade + 1), w = u * u * (3 - 2 * u)
        path[f] = [path[f][0] + miss[0] * w, path[f][1] + miss[1] * w]
      }
    }
  }
  const zero = path[take.contact]
  const trail = path.map(([x, z]) => [round(x - zero[0]), round(z - zero[1])])
  return { trail, out: write(frames, (p, i) => [p.x - zero[0] - trail[i][0], p.y, p.z - zero[1] - trail[i][1]]) }
}

export function describe(take, scale) {
  const more = { group: take.group, kind: take.kind, tier: take.tier, sided: take.sided || undefined, source: take.source.split(/[@+]/)[0] }
  if (take.loop) {
    more.loop = true
    if (take.speed > 0.05) Object.assign(more, { speed: round(take.speed * scale, 3), stride: round(take.speed * scale * take.seconds, 3), toward: take.toward || undefined })
    more.stance = take.stance
    more.feet = take.feet
    if (take.marks) more.marks = take.marks
  }
  for (const end of ['enter', 'leave']) if (take[end]) more[end] = { ...take[end], speed: round(take[end].speed * scale, 3) }
  return more
}

export function join(exported, base, { pick = {}, only, groups, skip = [], failed = false, phone = false } = {}) {
  const from = open(exported)
  const to = open(base)
  if (from.header.kind !== '92nd-minute motion export' || from.header.version !== 1 || from.header.pack !== 2) throw Error('Not an export of pack two')
  if (from.header.joints.length !== core.length || to.header.core.join() !== core.join()) throw Error('The files have different joint lists')
  const sk = skeleton(to.header.rig)
  const scale = measure(sk, from.header.neutral)
  const data = new Int16Array(from.body.buffer.slice(from.body.byteOffset, from.body.byteOffset + from.body.byteLength))
  const clips = [...to.header.clips], parts = [to.body], report = []
  let at = to.body.length / 2 / width
  if (!Number.isInteger(at)) throw Error('The base file is cut short')
  const packed = new Int16Array(to.body.buffer.slice(to.body.byteOffset, to.body.byteOffset + to.body.byteLength))
  const strides = (name) => {
    const clip = to.header.clips.find((c) => c.name === name)
    if (!clip) throw Error(`The base file has no stride called ${name}`)
    return { ...clip, row: (i) => packed.subarray((clip.at + i) * width, (clip.at + i + 1) * width) }
  }
  const names = [...new Set(from.header.clips.map((c) => c.name))]
  for (const name of [...Object.keys(pick), ...(only ?? []), ...skip]) if (!names.includes(name)) throw Error(`The export has no clip called ${name}`)
  for (const name of names) {
    const takes = from.header.clips.filter((c) => c.name === name)
    if ((only && !only.includes(name)) || skip.includes(name) || (groups && !groups.includes(takes[0].group)) || (phone && !takes[0].phone)) continue
    if (pick[name] && !takes.some((t) => t.take === pick[name])) throw Error(`${name} has no take ${pick[name]}`)
    const order = pick[name] ? [takes.find((t) => t.take === pick[name]), ...takes.filter((t) => t.take !== pick[name])] : takes
    const good = order.filter((t) => failed || !t.fail || t.take === pick[name]).slice(0, phone ? 1 : takes[0].keep)
    if (!good.length) report.push(`${name.padEnd(20)} left out: ${takes[0].fail}`)
    good.forEach((take, k) => {
      const title = k ? `${name}_${'abc'[k]}` : name
      if (clips.some((c) => c.name === title)) throw Error(`${title} is already in the base file`)
      const { out, trail } = take.loop ? { out: cycle(sk, from.header, take, data) } : single(sk, from.header, take, data, strides)
      const entry = { name: title, fps: take.fps, ...(take.loop ? {} : { contact: take.contact, event: take.event, trail }), ...describe(take, scale), of: k ? name : undefined, at, count: take.count }
      clips.push(JSON.parse(JSON.stringify(entry)))
      parts.push(Buffer.from(out.buffer))
      at += take.count
      report.push(`${title.padEnd(20)} ${String(take.count).padStart(3)} frames  ${take.loop ? `loop ${entry.speed ?? 0} m/s` : `${take.event} at ${(take.contact / take.fps).toFixed(2)} s`}  score ${take.score}  ${take.source}`)
    })
  }
  let text = Buffer.from(JSON.stringify({ ...to.header, clips }))
  if (text.length % 2) text = Buffer.concat([text, Buffer.from(' ')])
  const size = Buffer.alloc(4)
  size.writeUInt32LE(text.length)
  return { file: Buffer.concat([size, text, ...parts]), report, added: clips.slice(to.header.clips.length), scale }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const option = (name) => {
    const i = args.indexOf(`--${name}`)
    return i < 0 ? undefined : args.splice(i, 2)[1]
  }
  const flag = (name) => args.includes(`--${name}`) && !!args.splice(args.indexOf(`--${name}`), 1)
  const list = (s) => s?.split(',').filter(Boolean)
  const failed = flag('failed'), phone = flag('phone')
  const base = option('base') ?? live
  const pick = Object.fromEntries((list(option('pick')) ?? []).map((s) => [s.split('=')[0], +s.split('=')[1]]))
  const only = list(option('only')), groups = list(option('groups')), skip = list(option('skip')) ?? []
  const [from, to] = args
  if (!from || !to) throw Error('Usage: node tools/gpu/motion2/import.mjs <football-motion-2.bin> <new motion.bin> [--base file] [--phone] [--groups a,b] [--pick clip=take] [--only a,b] [--skip a,b] [--failed]')
  if ([live, base].some((p) => resolve(p) === resolve(to))) throw Error('Write to a new file, then compare it before replacing the shipped one')
  const { file, report } = join(readFileSync(from), readFileSync(base), { pick, only, groups, skip, failed, phone })
  writeFileSync(to, file)
  console.log(report.join('\n'))
  console.log(`${to}: ${(file.length / 1024).toFixed(0)} kB, was ${(readFileSync(base).length / 1024).toFixed(0)} kB. Both packs together should stay under about 4096 kB for phones.`)
}

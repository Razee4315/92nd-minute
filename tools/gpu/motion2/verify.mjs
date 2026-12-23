// Check pack two after importing: old clips unchanged, seams closed, chained ends on the game's own stride.
//   npx tsx tools/gpu/motion2/verify.mjs <football-motion-2.bin> [base motion.bin]
import { readFileSync } from 'node:fs'
import { Quaternion as Q, Vector3 as V } from 'three'
import { decodeMotion, rowSize, samplePose } from '../../../src/motionLibrary.ts'
import { forward, skeleton } from '../../motion/sources.mjs'
import { lowest, open } from '../motion/import.mjs'
import { join } from './import.mjs'

const exported = readFileSync(process.argv[2])
const base = readFileSync(process.argv[3] ?? 'public/players/motion.bin')
const view = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
const { file, added } = join(exported, base, { failed: true })
const library = decodeMotion(view(file))
let bad = 0
const check = (ok, text) => ok || (bad++, console.log('FAILED', text))
const old = open(base), now = open(file)
check(now.body.subarray(0, old.body.length).equals(old.body), 'packed rows of the base file changed')
check(JSON.stringify(now.header.clips.slice(0, old.header.clips.length)) === JSON.stringify(old.header.clips), 'header entries of the base file changed')

const sk = skeleton(library.rig)
const row = new Float32Array(rowSize)
/** Joint positions of a sampled row, hips over the origin. */
function stand(clip, frame, mirror) {
  samplePose(row, clip, frame, mirror)
  const q = Array.from({ length: 22 }, (_, i) => new Q().fromArray(row, 3 + i * 4).normalize())
  q[0].premultiply(sk.root.clone().invert())
  const f = { pelvis: new V(row[0], row[1], row[2]), q }
  return { pos: forward(sk, f).pos, sink: -lowest(sk, f) }
}
const apart = (a, b) => a.reduce((s, p, i) => s + p.clone().sub(a[0]).distanceTo(b[i].clone().sub(b[0])), 0) / a.length
const worst = { seam: [0, ''], sink: [0, ''], enter: [0, ''], leave: [0, ''] }
const note = (kind, value, name) => value > worst[kind][0] && (worst[kind] = [value, name])
for (const entry of added) {
  const clip = library.live[entry.name]
  check(clip.data.length === clip.count * rowSize && clip.data.every(Number.isFinite), `${entry.name} is incomplete`)
  for (let f = 0; f < clip.count; f++) note('sink', stand(clip, f).sink, `${entry.name} frame ${f}`)
  if (clip.loop) {
    // The step over the seam should look like any other step.
    const steps = Array.from({ length: clip.count }, (_, f) => apart(stand(clip, f).pos, stand(clip, (f + 1) % clip.count).pos))
    const usual = Math.max(...steps.slice(0, -1), 0.004)
    note('seam', steps.at(-1) / usual, entry.name)
    if (clip.speed) check(clip.stride > 0 && clip.stance[0] < clip.stance[1], `${entry.name} has no usable stance`)
    continue
  }
  check(clip.trail.length === clip.count && Math.hypot(...clip.trail[clip.contact]) < 1e-6, `${entry.name} trail is wrong`)
  for (const end of ['enter', 'leave']) {
    const e = clip[end]
    if (!e?.exact || !e.speed) continue
    const g = library.live[e.gait]
    const mine = stand(clip, end === 'enter' ? 0 : clip.count - 1).pos
    const turn = new Q().setFromAxisAngle(new V(0, 1, 0), (e.heading * Math.PI) / 180)
    const his = stand(g, e.phase * g.count).pos.map((p) => p.clone().applyQuaternion(turn))
    note(end, apart(mine, his), entry.name)
    const at = end === 'enter' ? 0 : clip.count - 3
    const [a, b] = [clip.trail[at], clip.trail[at + 2]]
    const speed = (Math.hypot(b[0] - a[0], b[1] - a[1]) * clip.fps) / 2
    check(Math.abs(speed - e.speed) < 0.12 * e.speed + 0.15, `${entry.name} ${end}s at ${speed.toFixed(2)} m/s, not ${e.speed}`)
  }
}
check(worst.seam[0] < 2.5, `the seam of ${worst.seam[1]} jumps`)
check(worst.sink[0] < 0.02, `${worst.sink[1]} sinks ${(worst.sink[0] * 100).toFixed(1)} cm`)
check(worst.enter[0] < 0.03 && worst.leave[0] < 0.03, 'a chained clip misses the stride')
console.log(`${old.header.clips.length} old clips unchanged, ${added.length} added, ${(base.length / 1024).toFixed(0)} -> ${(file.length / 1024).toFixed(0)} kB`)
console.log(`largest seam step ${worst.seam[0].toFixed(2)} times the usual (${worst.seam[1]}); deepest ${(worst.sink[0] * 100).toFixed(1)} cm (${worst.sink[1]})`)
console.log(`ends on the game's stride within ${(worst.enter[0] * 100).toFixed(1)} cm at the start (${worst.enter[1]}) and ${(worst.leave[0] * 100).toFixed(1)} cm at the end (${worst.leave[1]})`)
if (bad) process.exit(1)

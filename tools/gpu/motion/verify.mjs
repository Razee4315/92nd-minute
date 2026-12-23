// Check the importer on an export: old clips unchanged, new ones sane, mirror and sampling work.
//   npx tsx tools/gpu/motion/verify.mjs <football-motion.bin> [new motion.bin to write]
import { readFileSync, writeFileSync } from 'node:fs'
import { Quaternion as Q, Vector3 as V } from 'three'
import { decodeMotion, rowSize, samplePose } from '../../../src/motionLibrary.ts'
import { forward, skeleton } from '../../motion/sources.mjs'
import { join, lowest, open } from './import.mjs'

const exported = readFileSync(process.argv[2])
const base = readFileSync('public/players/motion.bin')
const view = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
const { file, added } = join(exported, base, { failed: true })
const before = decodeMotion(view(base))
const after = decodeMotion(view(file))
let bad = 0
const check = (ok, text) => ok || (bad++, console.log('FAILED', text))
const same = (a, b) => a.byteLength === b.byteLength && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0

for (const [name, clip] of Object.entries(before.live)) {
  const { data, ...meta } = clip
  const { data: next, ...info } = after.live[name]
  check(same(data, next), `${name} rows changed`)
  check(JSON.stringify(meta) === JSON.stringify(info), `${name} header changed`)
}
check(JSON.stringify(before.clips) === JSON.stringify(after.clips), 'film clips changed')
check(JSON.stringify([before.rig, before.hand]) === JSON.stringify([after.rig, after.hand]), 'rig or hands changed')
const old = open(base), now = open(file)
check(now.body.subarray(0, old.body.length).equals(old.body), 'packed rows changed')

const sk = skeleton(after.rig)
const source = open(exported)
const n = source.header.neutral.map((p) => new V(...p))
const packed = new Int16Array(source.body.buffer.slice(source.body.byteOffset, source.body.byteOffset + source.body.length))
const spread = { limb: 0, joint: '', sink: 0, sinkClip: '', step: 0, stepClip: '' }
for (const entry of added) {
  const clip = after.live[entry.name]
  check(clip.data.length === clip.count * rowSize && clip.trail.length === clip.count, `${entry.name} is incomplete`)
  check(clip.contact >= 0 && clip.contact < clip.count, `${entry.name} contact is outside the clip`)
  check(clip.data.every(Number.isFinite), `${entry.name} has a bad number`)
  const at = clip.trail[clip.contact]
  check(Math.hypot(...at) < 1e-6, `${entry.name} trail is not zero at the contact`)
  const take = source.header.clips.find((c) => c.name === (entry.of ?? entry.name) && (entry.of ? c.take === 2 : c.take === 1))
  const row = new Float32Array(rowSize)
  let last
  for (let f = 0; f < clip.count; f++) {
    samplePose(row, clip, f)
    const q = Array.from({ length: 22 }, (_, i) => new Q().fromArray(row, 3 + i * 4).normalize())
    q.forEach((a, i) => {
      check(Math.abs(Math.hypot(...row.subarray(3 + i * 4, 7 + i * 4)) - 1) < 1e-3, `${entry.name} frame ${f} rotation ${i} is not a rotation`)
      if (last && i !== 0) {
        const step = a.angleTo(last[i])
        if (step > spread.step) Object.assign(spread, { step, stepClip: `${entry.name} frame ${f} joint ${i}` })
      }
    })
    last = q.map((a) => a.clone())
    // Live rows hold the hips in the player's own space; undo that to stand the skeleton up.
    q[0].premultiply(sk.root.clone().invert())
    const frame = { pelvis: new V(row[0], row[1], row[2]), q }
    const { pos } = forward(sk, frame)
    const sink = -lowest(sk, frame)
    if (sink > spread.sink) Object.assign(spread, { sink, sinkClip: `${entry.name} frame ${f}` })
    // Every limb must point where the export says it points.
    const o = (take.at + f) * 91
    for (const [a, b] of [[7, 8], [8, 9], [11, 12], [12, 13], [14, 15], [15, 16], [18, 19], [19, 20]]) {
      const want = n[b].clone().sub(n[a]).applyQuaternion(new Q().fromArray(packed, o + 3 + a * 4).normalize()).normalize()
      const angle = pos[b].clone().sub(pos[a]).normalize().angleTo(want)
      if (angle > spread.limb) Object.assign(spread, { limb: angle, joint: `${entry.name} frame ${f} joint ${a}` })
    }
  }
}
const degrees = (a) => ((a * 180) / Math.PI).toFixed(1)
check(spread.limb < 0.35, `a limb points ${degrees(spread.limb)} degrees off: ${spread.joint}`)
check(spread.sink < 0.02, `a body sinks ${(spread.sink * 100).toFixed(1)} cm: ${spread.sinkClip}`)

// Mirroring twice gives the same pose back, so sided clips can serve both sides.
for (const entry of added.filter((c) => c.sided)) {
  const clip = after.live[entry.name]
  const once = new Float32Array(rowSize), twice = new Float32Array(rowSize), plain = new Float32Array(rowSize)
  samplePose(once, clip, clip.contact, true)
  samplePose(twice, { ...clip, count: 1, data: once }, 0, true)
  samplePose(plain, clip, clip.contact)
  check(plain.every((v, i) => Math.abs(v - twice[i]) < 1e-5), `${entry.name} does not mirror cleanly`)
}
if (process.argv[3]) writeFileSync(process.argv[3], file)
console.log(`${Object.keys(before.live).length} live and ${Object.keys(before.clips).length} film clips unchanged, ${added.length} added`)
console.log(`limbs within ${degrees(spread.limb)} degrees (${spread.joint}); deepest ${(spread.sink * 100).toFixed(1)} cm (${spread.sinkClip}); fastest joint ${degrees(spread.step)} degrees a frame (${spread.stepClip})`)
console.log(`${(base.length / 1024).toFixed(0)} kB before, ${(file.length / 1024).toFixed(0)} kB after`)
if (bad) process.exit(1)

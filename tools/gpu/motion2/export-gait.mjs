// Put the game's own strides and standing poses on the SOMA skeleton, for clips that must begin and
// end inside them. Run again only when the strides in public/players/motion.bin change.
//   node tools/gpu/motion2/export-gait.mjs      writes pipeline/gait.json
import { readFileSync, writeFileSync } from 'node:fs'
import { Quaternion as Q, Vector3 as V } from 'three'
import { forward, skeleton } from '../../motion/sources.mjs'
import { open } from '../motion/import.mjs'

const here = new URL('.', import.meta.url)
const neutral = JSON.parse(readFileSync(new URL('../motion/pipeline/neutral.json', here))).positions
const { header, body } = open(readFileSync('public/players/motion.bin'))
const data = new Int16Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength))
const sk = skeleton(header.rig)
const n = neutral.map((p) => new V(...p))

/** Bind turn of each bone against SOMA's, the same one import.mjs uses. */
export function alignment(sk, n) {
  const limb = [7, 8, 11, 12, 14, 15, 18, 19]
  return sk.restWorld.map((rest, i) => {
    const q = rest.clone()
    const hand = i === 9 || i === 13
    if (!limb.includes(i) && !hand) return q
    const own = hand ? new V(1, 0, 0).applyQuaternion(q) : sk.restPos[i + 1].clone().sub(sk.restPos[i]).normalize()
    const aim = (hand ? n[i].clone().sub(n[i - 1]) : n[i + 1].clone().sub(n[i])).normalize()
    return q.premultiply(new Q().setFromUnitVectors(own, aim))
  })
}
const legs = (a) => a[14].distanceTo(a[15]) + a[15].distanceTo(a[16]) + a[18].distanceTo(a[19]) + a[19].distanceTo(a[20])
const scale = legs(sk.restPos) / legs(n)
const align = alignment(sk, n).map((q) => q.invert())
const rise = sk.restPos[16].y - (n[16].y - n[17].y + 0.028) * scale
const middle = n[14].clone().add(n[18]).multiplyScalar(0.5)
const thighs = sk.offset[14].clone().add(sk.offset[18]).multiplyScalar(0.5)
const round = (v) => +v.toFixed(5)

const out = { scale: round(scale), clips: {} }
for (const clip of header.clips) {
  if (!clip.loop && !['idle_a', 'ready'].includes(clip.name)) continue
  if (clip.film) continue
  const root = [], quat = []
  let before
  for (let f = 0; f < clip.count; f++) {
    const o = (clip.at + f) * 91
    const pelvis = new V(data[o], data[o + 1], data[o + 2]).divideScalar(8192)
    const q = Array.from({ length: 22 }, (_, i) => new Q().fromArray(data, o + 3 + i * 4).normalize())
    const { rot } = forward(sk, { pelvis, q })
    const turn = rot.map((r, i) => r.clone().multiply(align[i]).normalize())
    const hips = pelvis.clone().setY(pelvis.y - rise).add(sk.offset[1].clone().applyQuaternion(rot[0]))
      .add(thighs.clone().applyQuaternion(rot[1])).divideScalar(scale).sub(middle.clone().applyQuaternion(turn[0]))
    turn.forEach((t, i) => before && t.dot(before[i]) < 0 && t.set(-t.x, -t.y, -t.z, -t.w))
    before = turn
    root.push(hips.toArray().map(round))
    quat.push(turn.flatMap((t) => t.toArray().map(round)))
  }
  out.clips[clip.name] = { seconds: round(clip.count / clip.fps), speed: round((clip.speed ?? 0) / scale), stance: clip.stance, root, quat }
}
writeFileSync(new URL('pipeline/gait.json', here), JSON.stringify(out) + '\n')
console.log(Object.entries(out.clips).map(([k, c]) => `${k} ${c.root.length} frames, ${c.speed} m/s, hips ${c.root[0][1]}`).join('\n'))

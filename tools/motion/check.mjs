// Compare a converted Rocketbox clip with the same clip already shipped in motion.json.
import { readFileSync } from 'node:fs'
import { skeleton, readRocketbox, core } from './sources.mjs'
import { Quaternion as Q } from 'three'
const [, , old, dir] = process.argv
const { rig, clips } = JSON.parse(readFileSync(old))
const sk = skeleton(rig)
for (const name of ['run_stop', 'walk_to_run', 'run_neutral_01']) {
  const file = `${dir}/m_${name === 'run_neutral_01' ? 'run_neutral' : name}.max.fbx`
  const mine = readRocketbox(file, sk, 30)
  const ref = clips[name]
  let worst = 0, py = 0
  const n = Math.min(ref.frames.length, mine.frames.length)
  for (let f = 0; f < n; f++) {
    py = Math.max(py, Math.abs(ref.frames[f][0] - mine.frames[f].pelvis.y))
    const local = rig.map((r) => new Q(...r.slice(5)).normalize())
    ref.ids.forEach((b, i) => local[b].fromArray(ref.frames[f], 1 + i * 4).normalize())
    core.forEach((_, i) => {
      const b = sk.bones[i]
      const want = i ? local[b] : sk.root.clone().invert().multiply(local[0]).multiply(local[b])
      worst = Math.max(worst, want.angleTo(mine.frames[f].q[i]))
    })
  }
  console.log(name, 'frames', ref.frames.length, mine.frames.length, 'worst angle', worst.toFixed(5), 'height', py.toFixed(5))
}

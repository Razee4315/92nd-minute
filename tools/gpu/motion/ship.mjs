// Join the reviewed takes of both motion packs into the game's own motion file.
//   node tools/gpu/motion/ship.mjs <football-motion.bin> <football-motion-2.bin> <base motion.bin> <new motion.bin>
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from './import.mjs'
import { join as joinSecond } from '../motion2/import.mjs'

const [one, two, base, to] = process.argv.slice(2)
if (!to) throw Error('Usage: node tools/gpu/motion/ship.mjs <pack one> <pack two> <base> <new file>')

/** The second slide tackle bends a knee the wrong way for a frame (verify.mjs), so only the first ships. */
function single(file, name) {
  const size = file.readUInt32LE(0)
  const header = JSON.parse(file.subarray(4, 4 + size).toString())
  for (const clip of header.clips) if (clip.name === name) clip.keep = 1
  let text = Buffer.from(JSON.stringify(header))
  if (text.length % 2) text = Buffer.concat([text, Buffer.from(' ')])
  const length = Buffer.alloc(4)
  length.writeUInt32LE(text.length)
  return Buffer.concat([length, text, file.subarray(4 + size)])
}

const first = join(single(readFileSync(one), 'tackle_slide'), readFileSync(base))
// Reactions and run-ups. The other shots of this pack scored worse than the captured kicks already in the game.
const second = joinSecond(readFileSync(two), first.file, {
  only: ['save_hands_head', 'post_double_over', 'clap_passer', 'miss_turn_away', 'shot_watch', 'rage_swing', 'goal_fist_run', 'goal_wheel_away', 'kick_breath', 'pen_run'],
})
writeFileSync(to, second.file)
console.log([...first.report, ...second.report].join('\n'))
console.log(`${to}: ${Math.round(second.file.length / 1024)} kB, was ${Math.round(readFileSync(base).length / 1024)} kB`)

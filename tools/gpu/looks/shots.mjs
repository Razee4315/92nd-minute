// Photographs the three grounds and the players from fixed cameras, for a before and after.
//   node tools/gpu/looks/shots.mjs <out folder> [phone]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openGame } from './game.mjs'

const out = process.argv[2]
if (!out) throw new Error('Usage: node tools/gpu/looks/shots.mjs <out folder> [phone]')
const phone = process.argv[3] === 'phone'
mkdirSync(out, { recursive: true })

// name: [eye, target, field of view]
const views = {
  skardu: {
    wide: [[52, 24, 56], [52, 0, -8], 40],
    stand: [[40, 3, -20], [58, 6, -48], 45],
    town: [[60, 9, 10], [84, 7, 78], 45],
    wall: [[14, 2.2, 6], [-20, 3, 2], 50],
    soil: [[52, 1.5, 6], [56, 0, 0], 45],
  },
  night: {
    wide: [[52, 24, 56], [52, 0, -8], 40],
    stand: [[40, 3, -20], [58, 6, -48], 45],
    corner: [[90, 4, 10], [118, 8, -20], 55],
    grass: [[52, 1.5, 6], [56, 0, 0], 45],
  },
}
const game = await openGame(phone ? { width: 844, height: 390, phone } : {})
try {
  const { page } = game
  const save = async (name, args) =>
    writeFileSync(join(out, name + '.png'), Buffer.from((await page.evaluate((a) => looks.view(...a), args)).split(',')[1], 'base64'))
  for (const [id, list] of Object.entries(views)) {
    await page.evaluate((g) => looks.ground_(g), id)
    await page.waitForTimeout(1800)
    for (const [name, args] of Object.entries(list)) await save(`${id}-${name}`, args)
    // Players outside the match camera are not posed, so take the one on the ball.
    const at = await page.evaluate(() => {
      const p = [...fixture().players].sort((a, b) => Math.hypot(a.pos.x - 52.5, a.pos.z) - Math.hypot(b.pos.x - 52.5, b.pos.z))[0]
      return [p.pos.x, p.pos.z, p.face.x, p.face.z]
    })
    // Stand in front of the player, a little to one side.
    const [x, z, fx, fz] = at
    const front = (d, side) => [x + fx * d - fz * side, z + fz * d + fx * side]
    const body = front(2.6, 1.3), face = front(0.95, 0.4)
    await save(`${id}-player`, [[body[0], 1.4, body[1]], [x, 0.98, z], 40])
    await save(`${id}-face`, [[face[0], 1.68, face[1]], [x, 1.58, z], 30])
  }
  if (game.errors.length) console.log('Page errors', game.errors)
  console.log('Saved to', out)
} finally {
  await game.close()
}

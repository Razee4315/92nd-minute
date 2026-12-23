// Photographs the real game with trial art, before anything goes into public/looks.
//   node tools/gpu/looks/preview.mjs <art folder> <out folder> [phone|hd] [ground:weather ...] [--views=wide,stand] [--frames=8]
// The art folder holds what convert.py wrote: phone/ and hd/. "none" shows today's look.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openGame } from './game.mjs'

const args = process.argv.slice(2), flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')))
const [files, out, kind = 'hd', ...wanted] = args.filter((a) => !a.startsWith('--'))
if (!out) throw new Error('Usage: node tools/gpu/looks/preview.mjs <art folder|none> <out folder> [phone|hd] [ground:weather ...]')
if (files !== 'none' && !existsSync(join(files, kind))) throw new Error(`No ${kind} folder in ${files}`)
mkdirSync(out, { recursive: true })
const looks = wanted.length ? wanted : ['skardu', 'night'].flatMap((g) => ['sunny', 'rain', 'snow'].map((w) => `${g}:${w}`))
const views = {
  wide: [[52, 24, 56], [52, 0, -8], 40],
  broadcast: [[52, 13, 40], [54, 0.5, 2], 32],
  stand: [[40, 3, -20], [58, 6, -48], 45],
  town: [[60, 9, 10], [84, 7, 78], 45],
  far: [[52, 9, 42], [50, 15, -60], 52],
  house: [[70, 5.5, 52], [84, 6.5, 78], 42],
  street: [[-2, 4.5, 14], [-24, 3.5, 12], 40],
  line: [[30, 2.2, -28], [40, 1.6, -40], 46],
  low: [[52, 1.5, 6], [56, 0.2, 0], 45],
}
// --swap=<folder> replaces public/players files by the ones in the folder.
const swap = flags.swap ? Object.fromEntries(readdirSync(flags.swap).filter((f) => f.endsWith('.webp')).map((f) => ['players/' + f, join(flags.swap, f)])) : {}
const game = await openGame({ swap, port: 4395, art: files === 'none' ? join(out, 'nothing') : files, ...(kind === 'phone' && { width: 844, height: 390, phone: true }) })
try {
  const { page, errors } = game
  const [x, z, fx, fz] = await page.evaluate(() => {
    const p = [...fixture().players].sort((a, b) => Math.hypot(a.pos.x - 52.5, a.pos.z) - Math.hypot(b.pos.x - 52.5, b.pos.z))[0]
    return [p.pos.x, p.pos.z, p.face.x, p.face.z]
  })
  const all = { ...views, player: [[x + fx * 2.6 - fz * 1.3, 1.4, z + fz * 2.6 + fx * 1.3], [x, 0.98, z], 40], shirt: [[x + fx * 1.5 - fz * 0.7, 1.35, z + fz * 1.5 + fx * 0.7], [x, 1.12, z], 34], face: [[x + fx * 0.95 - fz * 0.4, 1.68, z + fz * 0.95 + fx * 0.4], [x, 1.6, z], 30] }
  const chosen = flags.views ? flags.views.split(',') : Object.keys(all)
  // Milliseconds of graphics work per frame from the usual camera, read back so nothing is skipped.
  const cost = () => page.evaluate((hide) => {
    const { stage, lens } = looks, gl = stage.renderer.getContext(), one = new Uint8Array(4)
    looks.view([52, 24, 56], [52, 0, -8], 40)
    const point = stage.camera.position.clone().set(52, 0, 0), still = point.clone().setScalar(0)
    // --hide=Snow leaves one thing out, to see what it costs.
    const hidden = hide ? stage.scene.getObjectByName(hide) : null
    if (hidden) hidden.visible = false
    let best = Infinity
    for (let r = 0; r < 10; r++) {
      const began = performance.now()
      for (let i = 0; i < 12; i++) lens.render(20 + r + i / 60, point, still)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one)
      // The quickest run is the one other programs disturbed least.
      best = Math.min(best, (performance.now() - began) / 12)
    }
    return +best.toFixed(2)
  }, flags.hide)
  // --tier=0, 1 or 2 fixes the graphics level.
  if (flags.tier) await page.evaluate(async (q) => (await import('/src/arena.ts')).graphics(q), +flags.tier)
  for (const look of looks) {
    const [id, weather] = look.split(':')
    await page.evaluate(([id, weather]) => looks.ground_(id, weather), [id, weather])
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1800)
    // --strike=1 stands still at the height of a flash, for pictures of lightning.
    if (flags.strike) await page.evaluate(async (level) => {
      const { poseStrike } = await import('/src/lightning.ts')
      poseStrike(level, { turn: 0.47, far: 0.4, bolt: true, shape: 0.31, fork: 0.7, again: 0 })
    }, +flags.strike)
    for (const name of chosen) for (let f = 0; f < +(flags.frames ?? 1); f++) {
      const data = await page.evaluate((a) => looks.view(...a), [...all[name], 40 + f / 12])
      writeFileSync(join(out, `${id}-${weather}-${name}${flags.frames ? '-' + String(f).padStart(2, '0') : ''}.png`), Buffer.from(data.split(',')[1], 'base64'))
    }
    console.log(look, flags.cost === undefined ? 'done' : (await cost()) + ' ms a frame')
    if (errors.length) throw new Error(look + ': ' + errors.join('\n').slice(0, 3000))
  }
} finally {
  await game.close()
}

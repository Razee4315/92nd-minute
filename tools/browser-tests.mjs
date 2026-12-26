// Launch a loopback-only test fixture. Source changes from a concurrent
// build must not reload the page in the middle of a match.
import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

const suites = {
  menu: 'tools/menu-test.mjs',
  mobile: 'tools/mobile-test.mjs',
  ground: 'tools/ground-test.mjs',
  league: 'tools/league-test.mjs',
  match: 'tools/match-test.mjs',
  review: 'tools/review-test.mjs',
  audio: 'tools/audio-test.mjs',
  broadcast: 'tools/broadcast-test.mjs',
  pose: 'tools/pose-test.mjs',
  attack: 'tools/attack-test.mjs',
  kick: 'tools/play-test.mjs',
}
const selected = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(suites)
suites.frames = 'tools/frame-test.mjs'
suites.startup = 'tools/startup-test.mjs'
suites.live = 'tools/live-audit.mjs'
suites.venue = 'tools/venue-test.mjs'
suites.crowd = 'tools/crowd-test.mjs'
suites.music = 'tools/music-test.mjs'
suites.keeper = 'tools/keeper-touch-test.mjs'
suites.claim = 'tools/claim-test.mjs'
suites.gathers = 'tools/gather-test.mjs'
suites.counter = 'tools/counter-touch-test.mjs'
suites.carry = 'tools/carry-test.mjs'
suites.receiver = 'tools/receiver-test.mjs'
suites.clubs = 'tools/clubs-test.mjs'
suites.movement = 'tools/movement-test.mjs'
suites.footage = 'tools/action-strips.mjs'
suites.covers = 'tools/lookbook.mjs'
suites.contacts = suites.scrimmage = 'tools/lookbook.mjs'
const server = await createServer({
  server: { host: '127.0.0.1', port: 4372, strictPort: false, hmr: false, watch: null },
  logLevel: 'error',
})
const failed = []
try {
  await server.listen()
  const url = server.resolvedUrls.local[0]
  for (const suite of selected) {
    if (!Object.hasOwn(suites, suite)) throw new Error(`Unknown suite ${suite}`)
    console.log('Running', suite)
    const dir = process.env.REVIEW_DIR ?? '.capture/' + suite
    const args = suite === 'footage' ? [dir, process.env.ACTIONS ?? 'pass,shot,chip']
      : suites[suite] === 'tools/lookbook.mjs' ? [dir, suite] : []
    const child = spawn(process.execPath, [suites[suite], ...args], {
      stdio: 'inherit', env: {...process.env, MATCH_URL: url},
    })
    const [status] = await once(child, 'exit')
    // One failure must not hide what the others would have said.
    if (status !== 0) failed.push(suite)
  }
} finally {
  await server.close()
}
if (failed.length) {
  console.error('Failed:', failed.join(', '))
  process.exitCode = 1
}

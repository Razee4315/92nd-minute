// Launch a loopback-only test fixture. Source changes from a concurrent
// build must not reload the page in the middle of a match.
import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

const suites = {
  menu: 'tools/menu-test.mjs',
  ground: 'tools/ground-test.mjs',
  league: 'tools/league-test.mjs',
  match: 'tools/match-test.mjs',
  broadcast: 'tools/broadcast-test.mjs',
  pose: 'tools/pose-test.mjs',
  attack: 'tools/attack-test.mjs',
  kick: 'tools/play-test.mjs',
}
const selected = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(suites)
suites.frames = 'tools/frame-test.mjs'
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
    const child = spawn(process.execPath, [suites[suite]], {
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

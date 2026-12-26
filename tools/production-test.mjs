// Start the built app over loopback and play the opening kick in Chrome.
import { preview } from 'vite'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

assert.ok(existsSync('dist/index.html'), 'Run npm run build first.')
const server = await preview({
  preview: { host: '127.0.0.1', port: 4384, strictPort: false, open: false },
  logLevel: 'error',
})
try {
  process.env.MATCH_URL = server.resolvedUrls.local[0]
  process.env.TIMING_ONLY ??= '1'
  await import('./startup-test.mjs')
} finally {
  await server.close()
}

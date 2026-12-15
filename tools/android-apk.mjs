import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

// Run from the project root. Use the pinned CLI without a shell so Windows
// paths containing spaces remain a single argument.
const cli = 'node_modules/@tauri-apps/cli/tauri.js'
const run = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' })
const universal = process.argv.includes('--universal')
const targets = universal ? ['aarch64','armv7','x86_64'] : ['aarch64']
const output = 'src-tauri/gen/android/app/build/outputs/apk'
const start = Date.now()
execFileSync(process.execPath, [
  cli, 'android', 'build', '--apk', ...targets.flatMap(arch => ['--target',arch]),
], {stdio: 'inherit', env: {...process.env, MINUTE_TEST_APK: '1'}})
const files = readdirSync(output, { recursive: true })
  .filter(file => /[\\/]release[\\/].*\.apk$/i.test(file) && !/unsigned|unaligned/.test(file))
  .map(file => join(output, file))
const fresh = files.filter(file => statSync(file).mtimeMs >= start - 2000)
const candidates = fresh.length ? fresh : files
if (candidates.length !== 1) throw new Error('Expected one signed release APK. Found ' + candidates.join(', '))
run('tools/verify-android.mjs', candidates[0], ...(universal ? ['--universal'] : []))
mkdirSync('artifacts', { recursive: true })
const dest = `artifacts/92nd-Minute-${universal ? 'universal' : 'arm64'}-test.apk`
copyFileSync(candidates[0], dest)
console.log('Verified test-signed APK at ' + dest)

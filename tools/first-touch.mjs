// Only modify the disposable runner checkout. The local source and the
// public app keep their original ID, storage and signing configuration.
import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { packageId, firstTouch } from './android-id.mjs'

assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Run the test Android workflow on GitHub')
assert.ok(['refs/heads/android/first-touch', 'refs/heads/main'].includes(process.env.GITHUB_REF))
assert.equal(process.env.GITHUB_REPOSITORY, 'Razee4315/92nd-minute')
assert.ok(firstTouch, 'Expected the test build flag')
const base = 'app.minute92.game'
const path = 'src-tauri/tauri.conf.json'
const conf = JSON.parse(readFileSync(path, 'utf8'))
assert.equal(conf.identifier, base)
conf.identifier = packageId
conf.productName = '92nd Minute First Touch'
writeFileSync(path, JSON.stringify(conf, null, 2)+'\n')
const android = 'src-tauri/tauri.android.conf.json'
const override = JSON.parse(readFileSync(android, 'utf8'))
const build = Number(process.env.GITHUB_RUN_NUMBER)
assert.ok(Number.isSafeInteger(build) && build > 0)
// Use a monotonic, workflow-scoped build number. Never share versions
// between app IDs. The public app uses Tauri's normal version code.
override.bundle.android.versionCode = 1007000 + build
writeFileSync(android, JSON.stringify(override, null, 2)+'\n')
for (const file of ['src-tauri/android/MainActivity.kt','.cargo/config.toml']) {
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes(base), 'Missing original namespace in '+file)
  writeFileSync(file, text.replaceAll(base, packageId))
}
console.log('Prepared test Android application', packageId)

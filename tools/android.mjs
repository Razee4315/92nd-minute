// Tauri regenerates gen/android. Keep our Android source and project changes
// here so a clean checkout and an existing project get the same app.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packageId } from './android-id.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(file, 'utf8')
const pkg = JSON.parse(read(join(root, 'src-tauri/tauri.conf.json'))).identifier
const native = join(root, 'src-tauri/android/MainActivity.kt')
const icons = join(root, 'src-tauri/gen/launcher/android')
const generated = join(root, 'src-tauri/gen/android/app')

function patchManifest(xml) {
  // Assets are bundled. Only the dev server needs network access.
  xml = xml.replace(/\s*<uses-permission\s+android:name="android.permission.INTERNET"\s*\/>/g, '')
  xml = xml.replace(/\s*<uses-feature\s+android:glEsVersion="[^"]+"[^>]*\/>/g, '')
    .replace(/\s*<application\b/, '\n    <uses-feature android:glEsVersion="0x00030000" android:required="true" />\n\n    <application')
  const attributes = (tag, attrs) => {
    for (const [key, value] of Object.entries(attrs)) {
      tag = tag.replace(new RegExp(`\\s+android:${key}="[^"]*"`, 'g'), '')
      tag = tag.replace(/>$/, `\n            android:${key}="${value}">`)
    }
    return tag
  }
  xml = xml.replace(/<application\b[^>]*>/, tag => attributes(tag, {
    allowBackup: 'false', hardwareAccelerated: 'true', appCategory: 'game',
  }))
  xml = xml.replace(/<activity\b[^>]*android:name="\.MainActivity"[^>]*>/, tag =>
    attributes(tag, {screenOrientation: 'sensorLandscape'}))
  assert.match(xml, /android:screenOrientation="sensorLandscape"/)
  assert.match(xml, /android:hardwareAccelerated="true"/)
  assert.doesNotMatch(xml, /<uses-permission\b/)
  return xml
}

function patchGradle(source) {
  // Sign only an explicitly requested local test build. An ordinary release
  // must never silently use a development key.
  if (source.includes('System.getenv("MINUTE_TEST_APK")')) return source
  const anchor = 'getByName("release") {'
  assert.ok(source.includes(anchor), 'Unexpected Gradle release template')
  return source.replace(anchor, `${anchor}
            if (System.getenv("MINUTE_TEST_APK") == "1") {
                signingConfig = signingConfigs.getByName("debug")
            }`)
}

function checkSources() {
  assert.equal(pkg, packageId)
  assert.equal(JSON.parse(read(join(root, 'src-tauri/tauri.android.conf.json'))).bundle.android.minSdkVersion, 26)
  assert.equal(read(native).match(/^package ([\w.]+)\s*$/m)?.[1], packageId)
  assert.match(read(native), /class MainActivity\s*:\s*TauriActivity\(\)/)
  assert.match(read(native), /minuteBack/)
  assert.match(read(native), /minute-pause/)
  assert.ok(read(join(root, '.cargo/config.toml')).includes(pkg + '.MainActivity'))
  const sample = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application android:allowBackup="true"><activity android:name=".MainActivity" android:exported="true"></activity></application>
</manifest>`
  const patched = patchManifest(sample)
  assert.equal(patchManifest(patched), patched)
  assert.match(patched, /android:allowBackup="false"/)
  assert.match(patched, /android:exported="true"/)
  const gradle = patchGradle('getByName("release") {\n}')
  assert.equal(patchGradle(gradle), gradle)
  console.log('Android sources and manifest patch checked')
}

function prepare(app) {
  const main = join(app, 'src/main')
  const manifest = join(main, 'AndroidManifest.xml')
  const build = read(join(app, 'build.gradle.kts'))
  assert.ok(build.includes(`applicationId = "${pkg}"`), 'Run tauri android init for this app first')
  assert.match(build, /minSdk\s*=\s*26\b/)
  const java = join(main, 'java', ...pkg.split('.'))
  const destination = join(java, 'MainActivity.kt')
  assert.ok(existsSync(destination), 'Tauri activity path changed. Check the generated package name.')
  writeFileSync(join(app, 'build.gradle.kts'), patchGradle(build))
  writeFileSync(manifest, patchManifest(read(manifest)))
  cpSync(native, destination)
  // Keep permission-free APKs even when building an offline debug package.
  // For live reload, use the explicit dev variant of this script.
  const debug = join(app, 'src/debug')
  mkdirSync(debug, {recursive:true})
  const debugFile = join(debug, 'AndroidManifest.xml')
  const marker = '<!-- minute92 dev server -->'
  let debugXml = existsSync(debugFile) ? read(debugFile) :
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n</manifest>\n'
  debugXml = debugXml.replace(/\s*<!-- minute92 dev server -->\s*<uses-permission[^>]+\/>/, '')
  if (process.argv.includes('--dev')) {
    debugXml = debugXml.replace('</manifest>', `  ${marker}\n  <uses-permission android:name="android.permission.INTERNET" />\n</manifest>`)
  }
  writeFileSync(debugFile, debugXml)
  const res = join(main, 'res')
  cpSync(icons, res, {recursive:true, force:true})
  writeFileSync(join(res, 'values/ic_launcher_background.xml'),
    '<resources><color name="ic_launcher_background">#061329</color></resources>\n')
  console.log('Installed native activity, game manifest and launcher icons')
}

checkSources()
if (!process.argv.includes('--check')) prepare(generated)

// Generates the game's art through the Codex image tool, one image per session.
//   node tools/art/generate.mjs <manifest.mjs> [id,id…]
// Raw PNGs and logs go to artifacts/art/ (ignored by git). Existing images are
// skipped, so delete a raw file to regenerate it. CONCURRENCY defaults to 16.
import { spawn } from 'node:child_process'
import { copyFile, mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [manifest, only] = process.argv.slice(2)
if (!manifest) throw new Error('Pass a manifest, for example tools/art/manifest-ui.mjs')
const { images, style = '' } = await import(pathToFileURL(resolve(manifest)))
const out = resolve('artifacts/art')
const store = join(homedir(), '.codex', 'generated_images')
await mkdir(join(out, 'logs'), { recursive: true })

const rules =
  'Do not run any shell commands. Do not read, write or copy files. Only call the built-in image ' +
  'generation tool (image_gen) exactly once, then reply with the saved path.\n\n'
const cutout =
  '\nOutput: a PNG with a genuinely transparent background (real alpha channel), no backdrop, no surface, ' +
  'no cast shadow, no glow, clean crisp edges.'

const exists = (path) => stat(path).then(() => true, () => false)

async function generate({ id, prompt, transparent = false, plain = false, ref }) {
  const target = join(out, id + '.png')
  if (await exists(target)) return console.log(`skip  ${id}`)
  const started = Date.now()
  // Direct .exe/.cmd launch without a shell keeps the reference paths literal.
  const args = ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '-c', 'model_reasoning_effort="low"', '--color', 'never']
  for (const path of [ref].flat().filter(Boolean)) args.push('-i', resolve(path))
  args.push('-')
  const child = spawn('codex', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let log = ''
  child.stdout.on('data', (d) => (log += d))
  child.stderr.on('data', (d) => (log += d))
  child.stdin.end(rules + prompt + (transparent ? cutout : '') + (plain ? '' : '\n\n' + style))
  const timer = setTimeout(() => child.kill(), 300_000)
  const code = await new Promise((done) => {
    child.on('close', done)
    child.on('error', (error) => { log += error; done(-1) })
  })
  clearTimeout(timer)
  await writeFile(join(out, 'logs', id + '.log'), log)
  const session = log.match(/session id: ([0-9a-f-]+)/)?.[1]
  const folder = session && join(store, session)
  const files = folder && (await exists(folder)) ? (await readdir(folder)).filter((f) => f.endsWith('.png')) : []
  const seconds = Math.round((Date.now() - started) / 1000)
  if (!files.length) return console.log(`FAIL  ${id}  exit ${code}  ${seconds}s  (see artifacts/art/logs/${id}.log)`)
  await copyFile(join(folder, files.sort().at(-1)), target)
  console.log(`ok    ${id}  ${seconds}s`)
}

const wanted = only?.split(',')
const queue = images.filter((image) => !wanted || wanted.includes(image.id))
console.log(`${queue.length} images`)
await Promise.all(
  Array.from({ length: Math.min(queue.length, Number(process.env.CONCURRENCY ?? 16)) }, async () => {
    while (queue.length) await generate(queue.shift())
  }),
)
console.log('ART DONE')

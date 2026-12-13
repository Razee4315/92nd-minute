import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { duration, stills } from './src/cut.ts'

const out = resolve(process.argv[2] || '.capture')
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-gpu', '--use-angle=d3d11', '--disable-background-timer-throttling'],
})
const index = await readFile('dist/index.html', 'utf8')
const page = await browser.newPage()
page.on('pageerror', (e) => console.error(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.error(m.text())
})
// Use a fixed production build throughout both exports, without live reload.
await page.route('**/dist/index.html*', (route) =>
  route.fulfill({ body: index, contentType: 'text/html' }),
)
async function render(vertical, broadcast = false) {
  const width = vertical ? 1080 : 1920,
    height = vertical ? 1920 : 1080
  await page.setViewportSize({ width, height })
  await page.goto('http://localhost:4339/dist/index.html?t=0', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => typeof window.film === 'function')
  const size = await page.evaluate(() => {
    const c = document.querySelector('canvas')
    return [c.width, c.height]
  })
  if (size[0] !== width || size[1] !== height) throw Error('Unexpected capture dimensions')
  console.log('Rendering', width, height)
  const frame = async (s, still = false) => {
    const pixels = await page.evaluate(
      ({ s, still, broadcast }) => {
        if (broadcast) window.draw(s, 0)
        else window.film(s)
        const c = document.querySelector('canvas')
        return c.toDataURL(still ? 'image/png' : 'image/jpeg', 0.965).split(',')[1]
      },
      { s, still, broadcast },
    )
    if (!pixels) throw Error('Canvas failed at ' + s)
    return Buffer.from(pixels, 'base64')
  }
  if (!vertical && !broadcast)
    for (const [i, s] of stills.entries())
      await writeFile(join(out, 'shot-' + (i + 1) + '.png'), await frame(s, true))
  if (process.argv.includes('--stills')) return
  const path = join(out, broadcast ? 'goal.mp4' : vertical ? 'cinematic-vertical.mp4' : 'cinematic.mp4')
  const encoder = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      '60',
      '-vcodec',
      'mjpeg',
      '-i',
      'pipe:0',
      ...(broadcast ? ['-an'] : ['-i', 'public/cinematic.m4a', '-c:a', 'copy']),
      '-vf',
      'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '4',
      '-preset',
      'veryfast',
      '-crf',
      '16',
      '-colorspace',
      'bt709',
      '-color_trc',
      'bt709',
      '-color_primaries',
      'bt709',
      '-movflags',
      '+faststart',
      path,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true },
  )
  const exit = once(encoder, 'close'),
    start = Date.now()
  try {
    for (let i = 0; i < (broadcast ? 900 : duration * 60); i++) {
      const data = await frame(broadcast ? (i - 792) / 60 : i / 60)
      if (!encoder.stdin.write(data)) await once(encoder.stdin, 'drain')
      if (i % 120 === 0) console.log(i, Math.round((Date.now() - start) / 1000) + 's')
    }
  } finally {
    encoder.stdin.end()
  }
  if ((await exit)[0] !== 0) throw Error('Encoder failed')
  console.log('Saved', path)
}
try {
  if (process.argv.includes('--all') || process.argv.includes('--broadcast')) await render(false, true)
  if (!process.argv.includes('--broadcast') && !process.argv.includes('--vertical')) await render(false)
  if (
    !process.argv.includes('--broadcast') &&
    !process.argv.includes('--landscape') &&
    !process.argv.includes('--stills')
  )
    await render(true)
} finally {
  await browser.close()
}

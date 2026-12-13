import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
const output = resolve(process.argv[2] || '.capture')
await mkdir(output, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-gpu', '--use-angle=d3d11', '--disable-background-timer-throttling'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (err) => console.error(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text())
  })
  await page.goto('http://localhost:4338/?t=0', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => typeof window.draw === 'function')
  console.log(
    await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      return [
        gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        gl.drawingBufferWidth,
        gl.drawingBufferHeight,
      ]
    }),
  )
  const cameras = ['broadcast', 'behind-goal', 'messi', 'goalkeeper', 'free']
  await page.addStyleTag({ content: '* { transition: none !important }' })
  for (const phone of [true, false]) {
    const format = phone ? 'phone-' : 'desktop-'
    const times = phone ? [0.5, 0.55, -0.14, -0.32, 0.65] : [0, 0.55, -0.135, -0.28, 0.46]
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1920, height: 1080 })
    await page.waitForFunction(() => document.querySelector('canvas').width === innerWidth)
    for (const [i, name] of cameras.entries()) {
      await page.evaluate(([t, i]) => window.draw(t, i), [times[i], i])
      await page.screenshot({ path: join(output, format + name + '.png') })
    }
  }
  const deterministic = await page.evaluate(() => {
    const capture = (t) => {
      window.draw(t, 0)
      return document.querySelector('canvas').toDataURL()
    }
    const original = capture(0.55)
    window.draw(-6, 1)
    return capture(0.55) === original
  })
  if (!deterministic) throw Error('Repeated render differed after seeking')
  console.log('Pixel-identical frame after rewind')
  if (!process.argv.includes('--stills')) {
    const video = spawn(
      'ffmpeg',
      [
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
        '-an',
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
        join(output, 'goal.mp4'),
      ],
      { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true },
    )
    const exit = once(video, 'close')
    const begin = Date.now()
    try {
      for (let i = 0; i < 900; i++) {
        const frame = await page.evaluate((i) => {
          window.draw((i - 792) / 60, 0)
          return document.querySelector('canvas').toDataURL('image/jpeg', 0.97).split(',')[1]
        }, i)
        if (!frame) throw Error('Canvas failed on frame ' + i)
        if (!video.stdin.write(Buffer.from(frame, 'base64'))) await once(video.stdin, 'drain')
        if (i % 30 === 0) console.log(i, Math.round((Date.now() - begin) / 100) / 10 + 's')
      }
    } finally {
      video.stdin.end()
    }
    const [code] = await exit
    if (code !== 0) throw Error('FFmpeg failed with code ' + code)
    console.log('Encoded 900 frames')
  }
} finally {
  await browser.close()
}

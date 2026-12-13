import { chromium } from 'playwright-core'
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const output = process.argv[2] || '.capture'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11'],
})
try {
  const page = await browser.newPage({ viewport: { width: 520, height: 430 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto('http://localhost:4339/realism.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.title === 'Ready')
  const times = {
    strike: [-0.57, -0.45, -0.32, -0.25, -0.12, -0.07, -0.024, 0, 0.035, 0.12, 0.22, 0.35],
    dive: [-0.46, 0, 0.19, 0.26, 0.32, 0.39, 0.47, 0.55, 0.62, 0.68, 0.81, 1.08],
    celebration: [0.58, 0.72, 0.84, 0.97, 1.06, 1.15, 1.24, 1.35, 1.46, 1.57, 1.68, 1.8],
  }
  for (const [action, frames] of Object.entries(times)) {
    if (process.argv[3] && process.argv[3] !== action) continue
    for (const angle of ['side', 'front']) {
      const image = await page.evaluate(
        ({ action, angle, frames }) => {
          const canvas = document.createElement('canvas'),
            ctx = canvas.getContext('2d')
          const frame = document.querySelector('canvas'),
            w = frame.width,
            h = frame.height
          canvas.width = w * 4
          canvas.height = h * 3
          ctx.font = 'bold 17px monospace'
          frames.forEach((t, i) => {
            window.study(t, action, angle === 'front')
            const x = (i % 4) * w,
              y = Math.floor(i / 4) * h
            ctx.drawImage(frame, x, y)
            ctx.fillStyle = '#060b17cc'
            ctx.fillRect(x, y, 96, 30)
            ctx.fillStyle = '#f3f4f5'
            ctx.fillText((t >= 0 ? '+' : '') + t.toFixed(3) + 's', x + 8, y + 21)
          })
          return canvas.toDataURL().split(',')[1]
        },
        { action, angle, frames },
      )
      await writeFile(join(output, action + '-' + angle + '.png'), Buffer.from(image, 'base64'))
      console.log(action, angle)
    }
  }
} finally {
  await browser.close()
}

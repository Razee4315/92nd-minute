// Opens the real game in installed Chrome on a private port, stops its loop and
// hands back a page on which any camera can be rendered. Used by shots.mjs and export.mjs.
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

export const here = fileURLToPath(new URL('.', import.meta.url))
export const root = resolve(here, '../../..')

/** `art` is a folder with phone/ and hd/ inside, tried out instead of public/looks. */
export async function openGame({ width = 1600, height = 900, phone = false, port = 4391, art, swap = {} } = {}) {
  if (art) process.env.LOOKS_ART = resolve(art)
  const server = await createServer({
    root,
    configFile: join(root, 'vite.config.ts'),
    // A private cache, so a dev server somebody else is running is never disturbed.
    cacheDir: join(tmpdir(), '92nd-minute-looks-vite'),
    server: { host: '127.0.0.1', port, strictPort: false, hmr: false, watch: null },
    logLevel: 'error',
  })
  let browser
  const noticed = []
  try {
    await server.listen()
    browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone })
    const page = await context.newPage()
    const errors = noticed
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)) })
    await page.route('**/src/matchGame.ts*', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, body: (await response.text()) + '\nwindow.fixture=()=>m;\n' })
    })
    // ?debug makes three.js report shaders that fail to compile. Without it a mesh just vanishes.
    // `swap` tries out single shipped files: { 'players/fabric.webp': 'C:/new/fabric.webp' }.
    for (const [name, file] of Object.entries(swap)) await page.route('**/' + name + '*', (route) => route.fulfill({ path: file }))
    await page.goto(server.resolvedUrls.local[0] + '?debug')
    await page.click('#playMatch')
    await page.selectOption('#ground', 'skardu')
    await page.click('#next')
    await page.click('#start')
    await page.locator('#skip').waitFor({ timeout: 90000 })
    await page.click('#skip')
    await page.waitForTimeout(1500)
    await page.evaluate(async () => {
      const [stage, lens, ground, three] = await Promise.all([
        import('/src/stage.ts'), import('/src/lens.ts'), import('/src/ground.ts'), import('/node_modules/three/build/three.module.js').catch(() => null),
      ])
      // Freeze the match: every later frame is asked for by hand.
      window.requestAnimationFrame = () => 0
      await new Promise((done) => setTimeout(done, 120))
      const point = stage.camera.position.clone(), still = point.clone().setScalar(0)
      window.looks = {
        stage, lens, ground, three,
        ground_(id, weather = 'sunny') { ground.setGround(id, weather); lens.warm() },
        view(eye, target, fov, time = 10) {
          const { camera, moveLights } = stage
          camera.position.set(...eye)
          camera.fov = fov
          camera.lookAt(...target)
          camera.updateProjectionMatrix()
          camera.updateMatrixWorld()
          moveLights(point.set(target[0], 0, target[2]))
          for (let i = 0; i < 2; i++) lens.render(time, point.set(...target), still)
          return stage.renderer.domElement.toDataURL('image/png')
        },
      }
    })
    const close = async () => { await browser.close(); await server.close() }
    return { page, errors, close }
  } catch (error) {
    if (noticed.length) console.error('The page said:', noticed.join('\n').slice(0, 3000))
    await browser?.close()
    await server.close()
    throw error
  }
}

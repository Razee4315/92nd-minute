// The pictures in the menus, taken from the real game: both grounds in every weather, and the other modes.
//   node tools/menu-art.mjs <folder> [places,kick,break]
// Needs the dev server (MATCH_URL). Everything is drawn at high quality without the match display on top.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const [folder, only = 'places,kick,break'] = process.argv.slice(2)
const wanted = only.split(',')
if (!folder) throw Error('Usage: node tools/menu-art.mjs <folder>')
mkdirSync(folder, { recursive: true })
const base = process.env.MATCH_URL ?? 'http://localhost:4339/'
const browser = await chromium.launch({ channel: 'chrome', args: gpu })
const errors = []
async function open(ground, weather, query = '') {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.setDefaultTimeout(90000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(([ground, weather]) => {
    localStorage.setItem('92.ground', ground)
    localStorage.setItem('92.weather', weather)
    localStorage.setItem('92.quality', '2')
  }, [ground, weather])
  await page.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.getFixture=()=>m;\n' })
  })
  await page.route('**/src/attackGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.breakGame={Attack,capture,draw,start:(a)=>attempt=a};\n' })
  })
  await page.goto(base + query, { waitUntil: 'load' })
  return page
}
try {
  if (wanted.includes('places')) for (const ground of ['skardu', 'night']) for (const weather of ['sunny', 'rain', 'snow']) {
    const page = await open(ground, weather)
    await page.waitForFunction(() => window.getFixture)
    await page.waitForTimeout(400)
    await page.evaluate(() => document.querySelector('#playMatch').click())
    for (let i = 0; i < 5 && !(await page.locator('#start').isVisible()); i++) {
      await page.evaluate(() => document.querySelector('#next')?.click())
      await page.waitForTimeout(400)
    }
    await page.evaluate(() => document.querySelector('#start').click())
    await page.locator('#skip').waitFor()
    await page.evaluate(() => document.querySelector('#skip').click())
    await page.locator('#scorebug').waitFor()
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(3500)
    await page.addStyleTag({ content: 'main,#tips,.coach{visibility:hidden!important}' })
    // From behind a corner of the area, low, with the stand, the sky and a group of players in the frame.
    for (const [name, eye, at, fov] of [
      ['wide', [16, 5.2, 30], [60, 3.4, -16], 40],
      ['low', [40, 1.5, 15], [57, 3.2, -30], 44],
    ]) {
      const image = await page.evaluate(async ([eye, at, fov]) => {
        const find = (file) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(`/src/${file}.ts`)))
        const [{ renderer, camera, scene }, view, { neutral }] = await Promise.all(['stage', 'matchView', 'match'].map(find))
        const m = window.getFixture()
        window.requestAnimationFrame = () => 0
        await new Promise((r) => setTimeout(r, 200))
        const { render } = await find('stage')
        // Let the match run on so that nobody stands in his kick-off place.
        if (m.phase === 'restart') m.press('pass', { ...neutral })
        for (let i = 0; i < 60 * 4; i++) m.tick(1 / 60, neutral)
        for (let i = 0; i < 40; i++) {
          m.tick(1 / 60, neutral)
          view.drawMatch(m, view.capture(m), 'Broadcast', neutral, false)
        }
        scene.traverse((o) => {
          const u = o.material?.uniforms
          if ((u && (u.uStrokeBoost || u.uTrail || u.uHead)) || (o.renderOrder >= 2 && o.material?.transparent && o.material?.depthWrite === false && !o.material?.map)) o.visible = false
        })
        camera.position.set(...eye)
        camera.fov = fov
        camera.near = 0.1
        camera.lookAt(...at)
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
        if (typeof render === 'function') render()
        else renderer.render(scene, camera)
        return renderer.domElement.toDataURL('image/png')
      }, [eye, at, fov])
      const { writeFileSync } = await import('node:fs')
      writeFileSync(`${folder}/${ground}-${weather}-${name}.png`, Buffer.from(image.split(',')[1], 'base64'))
    }
    console.log(ground, weather)
    await page.close()
  }
  if (wanted.includes('kick')) {
    const page = await open('night', 'sunny', '?kick')
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(6000)
    await page.addStyleTag({ content: 'main,header,footer,nav{visibility:hidden!important}' })
    await page.screenshot({ path: `${folder}/kick.png` })
    console.log('kick')
    await page.close()
  }
  // The attack at its best moment: he runs at the last defender with the goal in front of him. The tile
  // on the home page is wide on a computer and nearly square on an upright phone, so all three stand
  // close together in the middle.
  if (wanted.includes('break')) {
    const page = await open('night', 'sunny', '?break')
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(6000)
    const image = await page.evaluate(async () => {
      const find = (file) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(`/src/${file}.ts`)))
      const { renderer, camera, scene } = await find('stage')
      window.requestAnimationFrame = () => 0
      await new Promise((r) => setTimeout(r, 200))
      const { Attack, capture, draw } = window.breakGame
      const attack = window.breakGame.start(new Attack(0))
      const [runner, left, right, one, two] = attack.runners
      const put = (r, x, z, pace) => { r.pos.set(x, 0, z); r.velocity.set(pace, 0, 0) }
      attack.started = true
      // He starts a few strides back, so that the run itself brings everybody to his place.
      put(runner, 84, 2.2, 6)
      put(left, 82, -9, 6)
      put(right, 81, 11, 6)
      put(one, 93.5, -0.6, -1.5)
      put(two, 97, 3.4, -1.5)
      // The game goes on drawing as it always does, seen from low behind his shoulder.
      const place = camera.updateMatrixWorld
      camera.updateMatrixWorld = function (force) {
        this.position.set(78.5, 2.3, 4.4)
        this.up.set(0, 1, 0)
        this.lookAt(95, 0.65, 0.9)
        this.fov = 21
        this.updateProjectionMatrix()
        place.call(this, force)
      }
      for (let i = 0; i < 28; i++) {
        attack.tick(1 / 60, { forward: 1, right: 0, sprint: true })
        draw(capture())
      }
      // The ring at his feet belongs to the game and not to the picture.
      scene.traverse((o) => {
        const u = o.material?.uniforms
        if ((u && (u.uStrokeBoost || u.uTrail || u.uHead)) || (o.renderOrder >= 2 && o.material?.transparent && o.material?.depthWrite === false && !o.material?.map)) o.layers.disableAll()
      })
      // From so near the stands fetch their large pictures. They come while nothing moves.
      draw(capture())
      await new Promise((r) => setTimeout(r, 2500))
      draw(capture())
      return renderer.domElement.toDataURL('image/png')
    })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(`${folder}/break.png`, Buffer.from(image.split(',')[1], 'base64'))
    console.log('break')
    await page.close()
  }
  if (errors.length) console.log('Page errors:', errors.slice(0, 5))
} finally {
  await browser.close()
}

// Look at a motion file in the real match, without replacing the shipped one: real stadium, kits,
// match engine and drawing, with a closer camera. Needs `npx vite --port 4339` running.
//   node tools/gpu/motion/ingame.mjs <motion.bin> <output folder> [scene,scene]
// Scenes: save, tackle, slide, header, catch, fall, throw. Each becomes one strip of frames.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const [file, folder, only] = process.argv.slice(2)
if (!file || !folder) throw Error('Usage: node tools/gpu/motion/ingame.mjs <motion.bin> <output folder> [scene,scene]')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } })
  const errors = []
  const logged = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => e.type() === 'error' && logged.push(e.text().slice(0, 300)))
  page.on('requestfailed', (r) => logged.push(`${r.url()} ${r.failure()?.errorText}`))
  const motion = readFileSync(file)
  await page.route('**/players/motion.bin', (r) => r.fulfill({ body: motion, contentType: 'application/octet-stream' }))
  await page.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.getFixture=()=>m;\n' })
  })
  await page.goto(process.env.MATCH_URL ?? 'http://localhost:4339/', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.getFixture).catch(() => {
    throw Error(`The game did not start: ${[...errors, ...logged].join('; ')}`)
  })
  const click = (id) => page.locator('#' + id).click()
  await click('playMatch')
  for (let i = 0; i < 4 && !(await page.locator('#start').isVisible()); i++) {
    if (await page.locator('#next').isVisible()) await click('next')
    await page.waitForTimeout(500)
  }
  await page.waitForTimeout(400)
  await page.evaluate(() => document.querySelector('#start').click())
  await page.locator('#skip').waitFor({ timeout: 60000 }).catch(() => {})
  if (await page.locator('#loadPitch').isVisible()) throw Error(`The pitch did not load: ${errors.join('; ')} ${logged.slice(-4).join('; ')}`)
  await page.evaluate(() => document.querySelector('#skip').click())
  await page.locator('#scorebug').waitFor()
  const strips = await page.evaluate(async (only) => {
    const view = await import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/matchView.ts')))
    const { renderer, camera, scene } = await import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/stage.ts')))
    const { neutral } = await import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/match.ts')))
    // The page's own loop stops here; from now on only this script moves time.
    window.requestAnimationFrame = () => 0
    await new Promise((r) => setTimeout(r, 200))
    const m = window.getFixture()
    const size = { w: 400, h: 330 }
    const h = 1 / 60
    const strip = (shots) => {
      const c = document.createElement('canvas')
      c.width = size.w * shots.length
      c.height = size.h
      const g = c.getContext('2d')
      shots.forEach(({ image, text }, i) => {
        g.drawImage(image, i * size.w, 0)
        g.fillStyle = '#fff'
        g.font = '15px sans-serif'
        g.fillText(text, i * size.w + 10, 20)
      })
      return c.toDataURL('image/png')
    }
    const draw = () => view.drawMatch(m, view.capture(m), 'Broadcast', neutral, false)
    const photo = (at, from, text) => {
      camera.position.set(at.x + from[0], from[1], at.z + from[2])
      camera.fov = 30
      camera.near = 0.1
      camera.lookAt(at.x, 0.95, at.z)
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
      const source = renderer.domElement
      const image = document.createElement('canvas')
      image.width = size.w
      image.height = size.h
      const tall = source.height, wide = (tall * size.w) / size.h
      image.getContext('2d').drawImage(source, (source.width - wide) / 2, 0, wide, tall, 0, 0, size.w, size.h)
      return { image, text }
    }
    /** Run the match; `clock` gives seconds from the contact once it is known, and shots are taken at `times`. */
    const film = (seconds, who, from, clock, times) => {
      const shots = []
      let next = 0
      for (let i = 0; i < seconds * 60 && next < times.length; i++) {
        m.tick(h, neutral)
        draw()
        const t = clock()
        if (t !== undefined && t >= times[next] - 1e-3) {
          const p = who()
          shots.push(photo(p.pos ?? p, from(p), `${t.toFixed(2)} s`))
          next++
        }
      }
      return shots
    }
    const play = () => {
      m.begin('Kick-off', 0, 52.5, 0)
      m.phase = 'play'
      m.duel = m.pending = m.incident = null
      m.timer = 0
      m.owner = m.target = -1
      m.shot = false
    }
    const clear = (keep) => m.players.forEach((p, i) => {
      if (!keep.includes(p)) p.pos.set(52 + (i % 11) * 2, 0, p.team ? 32 : -32)
      p.vel.set(0, 0, 0)
    })
    const scenes = {
      save() {
        const out = []
        for (const [seed, high] of [[1, false], [4, true]]) {
          m.variation = seed
          m.begin('Penalty', 1, m.dir(0) > 0 ? 11 : 94, 0)
          const duel = m.duel
          const side = duel.kick.z * duel.d > 0 ? 1 : -1
          duel.kick.z = side * duel.d * 2.1
          duel.kick.y = high ? 1.9 : 0.7
          duel.pick(side, high)
          m.timer = duel.wait
          const keeper = m.players[0]
          let hit
          out.push(...film(6, () => keeper, () => [duel.d * 6, 1.6, side * duel.d * 1.5], () => {
            if (hit === undefined && keeper.recovery >= 0) hit = m.time
            return hit === undefined ? (duel.struck ? m.time - (duel.struckAt + 0.42) : undefined) : m.time - hit
          }, high ? [-0.12, 0.02, 0.4] : [-0.22, -0.1, 0.02, 0.2, 0.42, 0.7]))
        }
        return out
      },
      challenge(slide) {
        play()
        const tackler = m.players[14], carrier = m.players[8]
        clear([tackler, carrier])
        carrier.pos.set(50, 0, 4)
        carrier.face.set(1, 0, 0)
        tackler.pos.set(50 + (slide ? 3.4 : 2.1), 0, 4.2)
        tackler.face.set(-1, 0, 0)
        tackler.vel.set(slide ? -6 : -3, 0, 0)
        m.ball.p.set(50.7, 0.11, 4.1)
        m.ball.v.set(0, 0, 0)
        m.owner = carrier.i
        m.possession = 0
        m.held = 1
        m.blockedUntil = 0
        for (let i = 0; i < 3; i++) draw()
        m.challenge(tackler, slide, tackler.face.clone())
        const start = m.time
        return film(1.4, () => tackler, () => [-0.6, 1.5, 6.4], () => slide ? m.time - start - 0.2 : 0.57 - tackler.tackle,
          slide ? [-0.16, -0.06, 0.02, 0.12, 0.26, 0.45] : [-0.18, -0.08, 0, 0.1, 0.25, 0.4])
      },
      tackle() { return scenes.challenge(false) },
      slide() { return scenes.challenge(true) },
      header() {
        play()
        const p = m.players[9]
        clear([p])
        p.pos.set(70, 0, 3)
        p.face.set(1, 0, 0)
        const lead = 0.5
        m.ball.p.set(70.25 + 9 * lead, 2.0 - 3 * lead * 0 + 1.2 * lead, 3)
        m.ball.v.set(-9, (2.02 - m.ball.p.y + 4.905 * lead * lead) / lead, 0)
        m.target = p.i
        m.flight = 1
        m.lastTouch = 5
        return film(1.6, () => p, () => [1.5, 1.6, 6.2], () => p.header > -0.5 ? p.header : undefined, [-0.22, -0.1, 0, 0.1, 0.22, 0.42])
      },
      catch() {
        play()
        const keeper = m.players[0], d = m.dir(0)
        clear([keeper])
        const x = d > 0 ? 3 : 102
        keeper.pos.set(x, 0, 0)
        keeper.face.set(d, 0, 0)
        m.ball.p.set(x + d * 14, 1.1, 0.3)
        m.ball.v.set(-d * 15, 3.4, -0.3)
        m.lastTouch = 20
        m.kickerTeam = 1
        m.shot = true
        m.shotOrigin.copy(m.ball.p)
        let hit
        return film(3, () => keeper, () => [d * 6, 1.5, 3], () => {
          if (hit === undefined && keeper.holding) hit = m.time
          return hit === undefined ? -(m.ball.p.x - x) * d / 15 : m.time - hit
        }, [-0.3, -0.12, 0.01, 0.2, 0.5, 1])
      },
      fall() {
        play()
        const p = m.players[9]
        clear([p])
        p.pos.set(60, 0, 3)
        p.face.set(1, 0, 0)
        const shots = []
        for (let i = 0; i <= 135; i++) {
          m.time += h
          p.fall = i / 135
          draw()
          if ([4, 14, 27, 45, 80, 120].includes(i)) shots.push(photo(p.pos, [1, 1.5, 6.2], `fall ${p.fall.toFixed(2)}`))
        }
        p.fall = 0
        return shots
      },
      throw() {
        play()
        const keeper = m.players[0], d = m.dir(0)
        clear([keeper])
        const x = d > 0 ? 9 : 96
        keeper.pos.set(x, 0, 0)
        keeper.face.set(d, 0, 0)
        m.take(keeper, true)
        for (let i = 0; i < 70; i++) { m.tick(h, neutral); draw() }
        m.press('pass')
        return film(2, () => keeper, () => [d * 1.5, 1.5, 6.2], () => keeper.distribute > 0 ? m.time - keeper.distribute : undefined, [-0.25, -0.12, 0, 0.1, 0.25, 0.45])
      },
    }
    const out = {}
    for (const name of only ?? ['save', 'tackle', 'slide', 'header', 'catch', 'fall', 'throw']) {
      try {
        const shots = scenes[name]()
        out[name] = shots.length ? strip(shots) : 'no frames'
      } catch (e) {
        out[name] = 'failed: ' + e.stack.slice(0, 300)
      }
    }
    return out
  }, only?.split(','))
  for (const [name, data] of Object.entries(strips)) {
    if (!data.startsWith('data:')) console.log(name, data)
    else {
      writeFileSync(`${folder}/${name}.png`, Buffer.from(data.split(',')[1], 'base64'))
      console.log(`${folder}/${name}.png`)
    }
  }
  if (errors.length) console.log('Page errors:', errors)
} finally {
  await browser.close()
}

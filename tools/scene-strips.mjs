// Frames of the staged scenes, from the real game with its own cameras, on one sheet each.
//   node tools/scene-strips.mjs <folder> [plain,yellow,second,red,opening,break,goal,...] [frames a second] [seed]
// out, wide, near, save, offside and keeperhold play the real match from just before that moment, for four seconds.
// SPAN=20-28 keeps to those seconds, WIDE=640 makes larger frames.
// Needs the dev server. MOTION=<file> looks at another motion.bin; SIZE=390x700 at another shape.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const [folder, only, rate = '2', seed = '1'] = process.argv.slice(2)
if (!folder) throw Error('Usage: node tools/scene-strips.mjs <folder> [scenes] [frames a second] [seed]')
mkdirSync(folder, { recursive: true })
const [width, height] = (process.env.SIZE ?? '960x540').split('x').map(Number)
const browser = await chromium.launch({ channel: 'chrome', args: gpu })
try {
  const page = await browser.newPage({ viewport: { width, height } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => e.type() === 'error' && errors.push(e.text().slice(0, 300)))
  if (process.env.MOTION) {
    const body = readFileSync(process.env.MOTION)
    await page.route('**/players/motion.bin', (r) => r.fulfill({ body, contentType: 'application/octet-stream' }))
  }
  await page.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.getFixture=()=>m;\n' })
  })
  await page.goto(process.env.MATCH_URL ?? 'http://localhost:4339/', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.getFixture)
  await page.evaluate(() => document.querySelector('#playMatch').click())
  for (let i = 0; i < 5 && !(await page.locator('#start').isVisible()); i++) {
    await page.evaluate(() => document.querySelector('#next')?.click())
    await page.waitForTimeout(500)
  }
  await page.evaluate(() => document.querySelector('#start').click())
  await page.locator('#skip').waitFor({ timeout: 90000 }).catch(() => {
    throw Error('The match did not start: ' + errors.join('; '))
  })
  await page.evaluate(() => document.querySelector('#skip').click())
  await page.locator('#scorebug').waitFor()
  // The ground, the crowd and the people on it arrive after the first frames. Let them land before the clock stops.
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(2500)
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0
  })
  await page.waitForTimeout(300)
  for (const name of (only ?? 'plain,yellow,red,opening,out,wide,near,save,offside,keeperhold').split(',')) {
    const data = await page.evaluate(async ([name, rate, seed, big, from, to]) => {
      const find = (file) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/' + file)))
      const [pitch, { renderer }, { neutral, }, foul] = await Promise.all([find('pitch.ts'), find('stage.ts'), find('match.ts'), find('foulScene.ts')])
      const m = window.getFixture()
      const source = renderer.domElement
      const w = big, h = Math.round((w * source.height) / source.width), across = big > 420 ? 4 : 6
      const shots = []
      const grab = (text) => {
        const c = document.createElement('canvas')
        c.width = w
        c.height = h
        const g = c.getContext('2d')
        g.drawImage(source, 0, 0, w, h)
        g.fillStyle = '#000a'
        g.fillRect(0, 0, 96, 20)
        g.fillStyle = '#fff'
        g.font = '14px sans-serif'
        g.fillText(text, 6, 15)
        shots.push(c)
      }
      const timed = (length, draw) => {
        const step = 1 / 30
        let next = 0
        for (let t = 0; t < length; t += step) {
          draw(t)
          if (t >= next && t >= from && t < to) {
            grab(t.toFixed(1))
            next = Math.max(next, from) + 1 / rate
          }
        }
      }
      if (name === 'opening') timed(pitch.introLength, (t) => pitch.walkout(m, t))
      else if (name === 'break') {
        timed(pitch.breakLength.off, (t) => pitch.halfTime(m, t, 'off'))
        timed(pitch.breakLength.on, (t) => pitch.halfTime(m, t, 'on'))
      } else if (name === 'end') timed(pitch.finaleLength(false), (t) => pitch.fullTime(m, t, false))
      else {
        const draw = () => pitch.drawMatch(m, pitch.capture(m), 'Broadcast', neutral, false)
        m.begin('Kick-off', 0, 52.5, 0)
        m.phase = 'play'
        m.owner = 9
        for (let i = 0; i < 100; i++) m.tick(1 / 60, neutral)
        const v = m.players[8], o = m.players[17]
        const x = 34 + ((seed * 13) % 38), z = -14 + ((seed * 9) % 28)
        const d = m.dir(0), end = d > 0 ? 105 : 0
        const loose = (at, speed, by) => {
          m.owner = m.target = -1
          m.pending = null
          m.lastTouch = by
          m.ball.p.set(...at)
          m.ball.v.set(...speed)
        }
        // A shot of number nine's that is about to arrive.
        const shot = (from, to, seconds) => {
          m.players[9].pos.set(end - d * 17, 0, from[2])
          m.players[9].face.set(d, 0, 0)
          loose(from, [(to[0] - from[0]) / seconds, (to[1] - from[1]) / seconds + 4.905 * seconds, (to[2] - from[2]) / seconds], 9)
          m.shot = true
          // Just struck, so he cannot collect his own shot at once.
          m.flight = 0
          m.lastShot = { by: 9, at: m.time, end: '', other: -1 }
          m.shotOrigin.copy(m.ball.p)
          ;[[91, -9], [88, 6], [80, 1]].forEach(([a, b], i) => m.players[8 - i].pos.set(d > 0 ? a : 105 - a, 0, b))
          ;[[95, -4], [94, 7], [98, 9], [90, -1]].forEach(([a, b], i) => m.players[12 + i].pos.set(d > 0 ? a : 105 - a, 0, b))
          m.players[11].pos.set(end - d * 1.4, 0, 0)
          m.players[11].face.set(-d, 0, 0)
        }
        const moments = {
          out() {
            m.players[8].pos.set(56, 0, 27)
            m.players[10].pos.set(63, 0, 30)
            m.players[16].pos.set(66, 0, 29)
            loose([60, 0.11, 32.6], [3, 0, 9], 8)
            m.target = 10
          },
          wide: () => shot([end - d * 9, 0.6, 2.5], [end, 1.6, 5.6], 0.38),
          near: () => shot([end - d * 9, 0.6, 1.5], [end, 1.4, 4.2], 0.38),
          save: () => shot([end - d * 17, 0.3, -2 - (seed % 3)], [end, 0.9, 2.7], 0.74),
          offside() {
            m.players.forEach((p) => p.pos.set(end - d * (p.team ? (p.role ? 25 : 1) : 62), 0, (p.role - 5) * 5.2))
            m.owner = m.lastTouch = m.control = 6
            m.possession = 0
            m.players[6].pos.set(end - d * 44, 0, 0)
            m.players[8].pos.set(end - d * (22.4 - (seed % 4) * 0.5), 0, 1.5)
            // The back line holds for a moment, or it would play him onside before the pass is made.
            for (const p of m.players) if (p.team && p.role) p.stun = 0.5
            m.ball.p.set(end - d * 43.5, 0.11, 0)
            m.ball.v.set(0, 0, 0)
          },
          keeperhold() {
            const q = m.players[0], own = 105 - end
            m.players.forEach((p) => {
              if (p.team) p.pos.set(own + d * (9 + p.role), 0, (p.role - 5) * 3)
            })
            q.pos.set(own + d * 5, 0, 0)
            q.face.set(d, 0, 0)
            q.holding = true
            m.owner = m.lastTouch = m.control = m.manualKeeper = 0
            m.pending = null
            m.possession = m.held = 0
            m.ball.p.set(own + d * 5.36, 1.14, 0)
            m.ball.v.set(0, 0, 0)
          },
        }
        if (moments[name]) {
          m.scenes = true
          m.shot = false
          m.offside.clear()
          moments[name]()
          // One quiet picture first, or the camera is still where the last strip left it.
          draw()
          let next = 0
          for (let i = 0; i < 4 * 60; i++) {
            if (name === 'offside' && i === 6) m.press('pass', { ...neutral, x: d })
            // The pass needs no picture: it is with him as soon as it has been played.
            if (name === 'offside' && i === 24) {
              const p = m.players[8].pos
              loose([p.x, 0.11, p.z], [0, 0, 0], 6)
            }
            m.tick(1 / 60, neutral)
            if (i % 2) draw()
            const t = i / 60
            if (i % 2 === 0 || t < next || t < from || t >= to) continue
            grab(`${t.toFixed(1)} ${m.dead?.cause ?? ''}`)
            next = Math.max(next, from) + 1 / rate
          }
        } else if (name === 'waiting') {
          // Players with nothing to do before a corner, from close by.
          const { camera, scene } = await find('stage.ts')
          m.begin('Corner', 0, m.dir(0) > 0 ? 105 : 0, 34)
          const p = m.players[13], q = m.players[14]
          q.pos.copy(p.pos).add({ x: 1.6, y: 0, z: 0.9 })
          for (let i = 0, next = 0; i < 14 * 60; i++) {
            m.time += 1 / 60
            draw()
            if (i / 60 < next) continue
            next += 1 / rate
            camera.position.set(p.pos.x + p.face.x * 5 + 1, 1.6, p.pos.z + p.face.z * 5)
            camera.lookAt(p.pos.x + 0.7, 1.05, p.pos.z + 0.4)
            camera.fov = 32
            camera.updateProjectionMatrix()
            renderer.render(scene, camera)
            grab((i / 60).toFixed(1))
          }
        } else if (name === 'goal') {
          m.owner = 9
          m.pending = null
          m.phase = 'play'
          m.players[9].pos.set(97, 0, 1)
          m.lastTouch = 9
          m.owner = -1
          m.shot = true
          m.players[11].pos.set(103, 0, -3)
          ;[[91, -6], [93, 7], [88, 2], [85, -9]].forEach(([x, z], i) => m.players[5 + i].pos.set(x, 0, z))
          ;[[95, -2], [94, 4], [98, 6], [90, -3]].forEach(([x, z], i) => m.players[13 + i].pos.set(x, 0, z))
          m.ball.p.set(99, 0.4, 1.5)
          m.ball.v.set(22, 1, 1)
          for (let i = 0; i < 400 && (m.phase !== 'goal' || m.timer < 3.9); i++) {
            m.tick(1 / 60, neutral)
            draw()
            if (m.phase === 'goal' && Math.floor(m.timer * rate) > shots.length - 1) grab(m.timer.toFixed(1))
          }
        } else {
          const card = name === 'plain' ? null : name
          v.pos.set(x, 0, z)
          v.vel.set(3, 0, 0)
          o.pos.set(x - 1, 0, z + 0.3)
          o.face.set(1, 0, 0)
          o.slide = 0.35
          o.connected = true
          o.slideSpeed = 1.5
          m.owner = -1
          m.pending = null
          m.restart = 'Free kick'
          m.referee.pos.set(x - 8, 0, z + 6)
          o.sentOff = card === 'red' || card === 'second'
          m.incident = foul.castFoul({ players: m.players, referee: m.referee, offender: 17, victim: 8, card, seed, late: 0.8, margin: 0 })
          let next = 0
          while (m.incident) {
            const { age } = m.incident
            draw()
            if (age >= next && age >= from && age < to) {
              grab(age.toFixed(1))
              next = Math.max(next, from) + 1 / rate
            }
            m.tick(1 / 60, neutral)
            if (m.incident) m.tick(1 / 60, neutral)
          }
          o.sentOff = false
          draw()
          grab('after')
        }
      }
      const sheet = document.createElement('canvas')
      sheet.width = w * across
      sheet.height = h * Math.ceil(shots.length / across)
      const g = sheet.getContext('2d')
      shots.forEach((c, i) => g.drawImage(c, (i % across) * w, Math.floor(i / across) * h))
      return sheet.toDataURL('image/jpeg', 0.86)
    }, [name, Number(rate), Number(seed), Number(process.env.WIDE ?? 420), ...(process.env.SPAN ?? '0-99').split('-').map(Number)])
    writeFileSync(`${folder}/${name}.jpg`, Buffer.from(data.split(',')[1], 'base64'))
    console.log(`${folder}/${name}.jpg`)
  }
  if (errors.length) console.log('Page errors:', errors.slice(0, 5))
} finally {
  await browser.close()
}

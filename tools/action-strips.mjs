// Every football action in the real match, from the side, the front and behind, with the gap between
// the ball and the nearest part of the body measured at every step.
//   node tools/action-strips.mjs <folder> [run,pass,...] [frames for each]
// handsidle, handsrun and handshold are close-ups of the right hand, from outside, in front and behind.
// Needs the dev server (MATCH_URL). MOTION=<file> looks at another motion.bin, VIEWS=side keeps to one view.
// A gap below zero means the ball is inside a leg, a boot, a glove or the head.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const [folder, only, count = '8'] = process.argv.slice(2)
if (!folder) throw Error('Usage: node tools/action-strips.mjs <folder> [actions] [frames]')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: gpu })
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } })
  page.setDefaultTimeout(60000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (process.env.MOTION) {
    const body = readFileSync(process.env.MOTION)
    await page.route('**/players/motion.bin', (r) => r.fulfill({ body, contentType: 'application/octet-stream' }))
  }
  await page.addInitScript(() => {
    localStorage.setItem('92.ground', 'skardu')
    localStorage.setItem('92.weather', 'sunny')
    localStorage.setItem('92.quality', '2')
  })
  await page.route('**/src/matchGame.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.getFixture=()=>m;\n' })
  })
  // The match frames its own camera first and poses a far or hidden player cheaply, or not at all.
  // These pictures are close up, so he gets the full treatment. LIGHT=1 shows the cheap one.
  await page.route('**/src/matchView.ts*', async (route) => {
    const response = await route.fetch()
    let body = await response.text()
    for (const [from, to] of [
      ['frustum.intersectsSphere(boxTest)', '(frustum.intersectsSphere(boxTest) || true)'],
      ['livePose.light = isLight', `livePose.light = ${Boolean(process.env.LIGHT)}`],
    ]) {
      if (!body.includes(from)) throw Error('matchView.ts has changed: ' + from)
      body = body.replaceAll(from, to)
    }
    await route.fulfill({ response, body })
  })
  await page.goto(process.env.MATCH_URL ?? 'http://localhost:4339/', { waitUntil: 'load' })
  await page.waitForFunction(() => window.getFixture)
  await page.waitForTimeout(400)
  await page.evaluate(() => document.querySelector('#playMatch').click())
  for (let i = 0; i < 5 && !(await page.locator('#start').isVisible()); i++) {
    await page.evaluate(() => document.querySelector('#next')?.click())
    await page.waitForTimeout(400)
  }
  await page.evaluate(() => document.querySelector('#start').click())
  await page.locator('#skip').waitFor()
  await page.waitForTimeout(500)
  await page.evaluate(() => document.querySelector('#skip').click())
  await page.locator('#scorebug').waitFor()
  await page.waitForTimeout(400)
  await page.evaluate(() => { window.requestAnimationFrame = () => 0 })
  await page.waitForTimeout(250)
  const all = ['run', 'sprintturn', 'pass', 'through', 'cross', 'shot', 'finesse', 'driven', 'volley', 'tackle', 'slide', 'header', 'headerrun', 'headerlow',
    'receive', 'thigh', 'chest', 'throwin', 'dive', 'divelow', 'divehigh', 'catch', 'punt', 'throw', 'handsidle', 'handsrun', 'handshold']
  for (const name of only ? only.split(',') : all) {
    const out = await page.evaluate(async ([name, count, views]) => {
      const find = (file) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(`/src/${file}.ts`)))
      const [view, { renderer, camera, scene }, { neutral }, { byNumber }, { football }] = await Promise.all(['matchView', 'stage', 'match', 'arena', 'equipment'].map(find))
      const m = window.getFixture(), d = m.dir(0), G = d > 0 ? 105 : 0, h = 1 / 60
      const p0 = m.players[0].pos.clone()
      const V = p0.constructor
      const fresh = new m.constructor(4, 1, '4-3-3', false, false, 1)
      const { surface } = m
      for (const k of Object.keys(fresh)) m[k] = fresh[k]
      m.surface = surface
      m.phase = 'play'
      m.pending = m.incident = m.duel = m.firstTouch = null
      m.charge = -1
      m.shot = false
      m.target = -1
      m.cornerUntil = -1
      m.players.forEach((q, i) => {
        q.pos.set(30 + (i % 11) * 3, 0, q.team ? -26 : 26)
        q.vel.set(0, 0, 0)
        q.stun = q.team ? 9 : 0
        q.slide = q.dive = q.fall = q.tackle = q.trap = 0
        q.height = 1
        q.recovery = -1
        q.holding = false
        q.kick = q.distribute = q.throwing = q.header = -9
      })
      m.ball.v.set(0, 0, 0)
      const own = (i, x, z, vx = 0, vz = 0) => {
        const q = m.players[i]
        q.pos.set(x, 0, z)
        q.vel.set(vx, 0, vz)
        q.stun = 0
        if (Math.hypot(vx, vz) > 0.1) q.face.set(vx, 0, vz).normalize()
        else q.face.set(d, 0, 0)
        m.owner = m.lastTouch = i
        if (!q.team) m.control = i
        m.possession = q.team
        m.held = 1
        m.ball.p.set(x + q.face.x * 0.5 + q.face.z * -0.1, 0.11, z + q.face.z * 0.5 + q.face.x * 0.1)
        m.ball.v.copy(q.vel)
        return q
      }
      const loose = (p, v, to) => {
        m.owner = -1
        m.ball.p.set(...p)
        m.ball.v.set(...v)
        m.flight = 0.4
        m.possession = m.kickerTeam = 0
        m.lastTouch = 5
        if (to !== undefined) m.control = m.target = to
      }
      // Lob from `far` metres to the side that comes down to `high` where he stands.
      const drop = (i, x, z, far, high, seconds, vx = 0) => {
        const q = m.players[i]
        q.pos.set(x, 0, z)
        q.stun = 0
        loose([x + d * 0.3, 0.6, z - far], [0, (high - 0.6) / seconds + 4.905 * seconds, (far - 0.3) / seconds], i)
        q.face.set(vx ? d : d * 0.35, 0, vx ? 0 : -1).normalize()
        if (vx) {
          q.pos.x -= vx * seconds
          q.vel.set(vx, 0, 0)
        }
        return q
      }
      const hold = () => {
        const q = own(0, G - d * 98, 0)
        q.holding = true
        q.height = 1
        m.manualKeeper = 0
        m.keeperAI = false
        m.ball.p.set(q.pos.x + d * 0.36, 1.14, 0)
        return q
      }
      const kick = (style, lob) => [() => {
        const q = own(9, G - d * 22, -7, d * 3.4, 0.6)
        return q
      }, (i) => ({ x: d * (i < 24 ? 0.6 : 0) }), 'kick', (i) => {
        if (i === 6) m.press(lob ? 'lob' : 'shot', { ...neutral, x: d })
        if (i === 6 && m.charge >= 0) m.pendingStyle = style
        if (i === 26 && m.charge >= 0) m.release(style)
      }]
      const save = (z, y) => [() => {
        const q = m.players[11]
        q.stun = 0
        q.pos.set(G - d * 1.2, 0, 0)
        q.face.set(-d, 0, 0)
        const t = 0.72, far = 16
        loose([G - d * (1.4 + far), 0.3, 0], [(d * far) / t, (y - 0.3) / t + 4.905 * t, z / t])
        m.shot = true
        m.lastTouch = 9
        m.shotOrigin.copy(m.ball.p)
        return q
      }, () => ({}), 'ball']
      const acts = {
        run: [() => own(9, 60, 0, d * 5, 0), () => ({ x: d }), 40],
        sprintturn: [() => own(9, 60, 0, d * 7, 0), (i) => (i < 24 ? { x: d, sprint: true } : { z: 1, sprint: true }), 36],
        pass: [() => { const q = own(9, 60, 0, d * 3, 0); m.players[8].pos.set(60 + d * 14, 0, 2); return q }, () => ({ x: d }), 'kick', (i) => i === 10 && m.press('pass', { ...neutral, x: d })],
        through: [() => { const q = own(9, 60, 0, d * 6, 0); m.players[8].pos.set(60 + d * 14, 0, 6); return q }, () => ({ x: d, sprint: true }), 'kick', (i) => i === 10 && m.press('through', { ...neutral, x: d })],
        cross: [() => { const q = own(9, G - d * 12, 24, d * 4, 0); m.players[10].pos.set(G - d * 8, 0, -2); return q }, () => ({ x: d }), 'kick', (i) => i === 10 && m.press('lob', { ...neutral, z: -1 })],
        shot: kick('normal'),
        finesse: kick('finesse'),
        driven: kick('driven'),
        volley: [() => { const q = drop(9, G - d * 12, 0, 12, 0.5, 1); m.firstTouch = null; return q }, () => ({}), 'kick', (i) => { if (i === 20) m.press('shot', { ...neutral, x: d }); if (i === 40 && m.charge >= 0) m.release() }],
        tackle: [() => { own(20, 60, 0); m.players[20].face.set(-d, 0, 0); m.ball.p.set(60 - d * 0.5, 0.11, 0); m.control = 6; const q = m.players[6]; q.pos.set(60 - d * 1.9, 0, 0.1); q.face.set(d, 0, 0); return q }, () => ({ x: d }), 'tackle', (i) => { if (i === 2) { m.control = 6; m.press('shot', { ...neutral, x: d }) } }],
        slide: [() => { own(20, 60, 0, d * 2, 0); const q = m.players[6]; m.control = 6; q.pos.set(60 - d * 3.2, 0, 0.2); q.vel.set(d * 6, 0, 0); q.face.set(d, 0, 0); return q }, () => ({ x: d, sprint: true }), 'slide', (i) => { if (i === 2) { m.control = 6; m.press('lob', { ...neutral, x: d, sprint: true }) } }],
        header: [() => drop(9, G - d * 9, 0, 12, 2.15, 1.2), () => ({}), 'header', (i) => { if (i === 30) m.press('shot', { ...neutral, x: d }); if (i === 44 && m.charge >= 0) m.release() }],
        headerrun: [() => { return drop(9, G - d * 9, 0, 12, 2.15, 1.2, d * 3) }, () => ({ x: d * 0.8 }), 'header', (i) => { if (i === 30) m.press('shot', { ...neutral, x: d }); if (i === 44 && m.charge >= 0) m.release() }],
        headerlow: [() => drop(9, G - d * 9, 0, 12, 1.7, 1.1), () => ({}), 'header', (i) => { if (i === 26) m.press('shot', { ...neutral, x: d }); if (i === 40 && m.charge >= 0) m.release() }],
        receive: [() => { const q = m.players[9]; q.pos.set(60, 0, 0); q.stun = 0; loose([60 - d * 12, 0.11, 0], [d * 14, 0, 0], 9); q.face.set(-d, 0, 0); return q }, () => ({}), 'trap'],
        thigh: [() => { const q = drop(9, 60, 0, 3.4, 0.6, 0.4); m.ball.p.y = 1; m.ball.v.y = 0.5; return q }, () => ({}), 'trap'],
        chest: [() => { const q = drop(9, 60, 0, 3.6, 1.3, 0.4); m.ball.p.y = 1.5; m.ball.v.y = 1.1; return q }, () => ({}), 'trap'],
        throwin: [() => { m.begin('Throw-in', 0, 60, 34); return m.players[m.owner] }, () => ({ z: -1 }), 'throw', (i) => i === 60 && m.press('pass', { ...neutral, z: -1 })],
        dive: save(2.6, 1),
        divelow: save(-2.3, 0.25),
        divehigh: save(2.3, 2),
        catch: save(0.3, 1.3),
        punt: [hold, () => ({}), 'kick', (i) => i === 20 && m.press('lob', { ...neutral, x: d })],
        throw: [hold, () => ({}), 'distribute', (i) => i === 20 && m.press('pass', { ...neutral, x: d })],
        handsidle: [() => own(9, 60, 0), () => ({}), 60],
        handsrun: [() => own(9, 60, 0, d * 5, 0), () => ({ x: d }), 40],
        handshold: [hold, () => ({}), 40],
      }
      const plan = acts[name]
      if (!plan) return { text: `no action called ${name}` }
      const [setup, input, mark, act] = plan
      let q = setup()
      q = m.players[q.i]
      const names = ['Thigh', 'Calf', 'Foot', 'Toe0']
      const at = (group, bone) => {
        const b = group.getObjectByName(bone) ?? group.getObjectByName('_' + bone)
        b.updateWorldMatrix(true, false)
        return new V().setFromMatrixPosition(b.matrixWorld)
      }
      const near = (p, a, b) => {
        const ab = b.clone().sub(a)
        const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq())))
        return p.distanceTo(a.clone().addScaledVector(ab, t))
      }
      const measure = () => {
        const { group } = byNumber.get(q.number)
        const ball = football.position
        const list = []
        for (const s of ['L', 'R']) {
          const [hip, knee, ankle, toe] = names.map((n) => at(group, `${s}_${n}`))
          const tip = toe.clone().addScaledVector(toe.clone().sub(ankle).normalize(), 0.075)
          list.push([s + ' boot', near(ball, ankle.clone().setY(ankle.y - 0.035), tip) - 0.155], [s + ' shin', near(ball, knee, ankle) - 0.165], [s + ' thigh', near(ball, hip, knee) - 0.185])
          list.push([s + ' hand', ball.distanceTo(at(group, `${s}_Hand`)) - 0.19])
          list[list.length - 4].feet = [ankle, toe]
        }
        const head = at(group, 'Head')
        const brow = head.clone().addScaledVector(q.face, 0.09).setY(head.y + 0.1)
        list.push(['forehead', ball.distanceTo(brow) - 0.14])
        list.sort((a, b) => a[1] - b[1])
        return { hips: at(group, 'Pelvis').y, gap: list[0], all: Object.fromEntries(list), ball: ball.clone(), feet: list.filter((l) => l.feet).map((l) => [l[0][0], l.feet[0], l.feet[1]]), head }
      }
      const hide = () => scene.traverse((o) => {
        const u = o.material?.uniforms
        if ((u && (u.uStrokeBoost || u.uTrail || u.uHead)) || (o.renderOrder >= 2 && o.material?.transparent && o.material?.depthWrite === false && !o.material?.map)) o.visible = false
      })
      // First a dry run to learn when the contact is, then the same again with pictures.
      const angles = { side: [0.15, 2.9], front: [2.9, -0.7], back: [-2.8, 0.6] }
      const start = JSON.stringify(null)
      void start
      const frames = []
      const pictures = []
      let contact = typeof mark === 'number' ? mark : -1
      const total = 220
      const wanted = typeof mark === 'number'
        ? Array.from({ length: count }, (_, i) => mark - 14 + i * 4)
        : null
      const recent = []
      const shoot = () => {
        const shots = []
        for (const v of views) {
          const [along, across] = angles[v]
          const fx = q.face.x, fz = q.face.z
          const high = ['header', 'headerrun', 'headerlow', 'throwin', 'chest', 'divehigh'].includes(name)
          camera.fov = high ? 44 : 36
          camera.near = 0.05
          if (name.startsWith('hands')) {
            // Seventy centimetres from the middle of the hand, a little above it.
            const { group } = byNumber.get(q.number)
            const palm = at(group, 'R_Hand').lerp(at(group, 'R_Finger2'), 0.9)
            const [ahead, out] = { side: [0.2, 0.67], front: [0.62, 0.32], back: [-0.62, 0.32] }[v]
            camera.fov = 30
            camera.position.set(palm.x + fx * ahead - fz * out, palm.y + 0.08, palm.z + fz * ahead + fx * out)
            camera.lookAt(palm)
          } else {
            camera.position.set(q.pos.x + fx * along - fz * across, high ? 1.6 : 0.95, q.pos.z + fz * along + fx * across)
            camera.lookAt(q.pos.x + fx * 0.2, high ? 1.38 : 0.86, q.pos.z + fz * 0.2)
          }
          camera.updateProjectionMatrix()
          hide()
          renderer.render(scene, camera)
          const c = document.createElement('canvas')
          c.width = c.height = 300
          c.getContext('2d').drawImage(renderer.domElement, 0, 0, 300, 300)
          shots.push(c)
        }
        return shots
      }
      const clock = () => mark === 'kick' ? m.time - q.kick : mark === 'distribute' ? m.time - q.distribute : mark === 'throw' ? m.time - q.throwing : mark === 'header' ? q.header : NaN
      const before = new V()
      for (let i = 0; i < total; i++) {
        act?.(i)
        const owner = m.owner
        m.tick(h, { ...neutral, ...input(i) })
        camera.position.set(q.pos.x - q.face.z * 2.6, 1, q.pos.z + q.face.x * 2.6)
        camera.lookAt(q.pos.x, 0.9, q.pos.z)
        camera.updateMatrixWorld()
        view.drawMatch(m, view.capture(m), 'Broadcast', neutral, false)
        // From the broadcast camera the ball is drawn a little large. Here it has its true size.
        const large = 1 + (football.position.y - m.ball.p.y) / 0.11
        if (large > 1.005 && !q.holding && mark !== 'throw') football.scale.multiplyScalar(1 / large)
        if (!q.holding && !(clock() < 0 && mark === 'throw')) football.position.copy(m.ball.p)
        const f = measure()
        frames.push(f)
        const c = clock()
        let hit = false
        if (contact < 0) {
          if (mark === 'header') hit = c >= 0 && c < 0.3
          else if (mark === 'tackle') hit = q.tackle > 0 && f.gap[1] < 0.02 && i > 4
          else if (mark === 'slide') hit = q.slide > 0 && i > 5 && before.distanceTo(m.ball.v) > 2
          else if (mark === 'trap') hit = m.owner === q.i && owner !== q.i
          else if (mark === 'ball') hit = (m.owner === q.i && owner !== q.i) || (i > 10 && before.distanceTo(m.ball.v) > 3)
          else if (typeof mark === 'string') hit = c >= 0 && c < 0.2 && i > 12
          if (hit) contact = i
        }
        before.copy(m.ball.v)
        // Every third step is kept, so that the lead-up is there once the contact is known.
        const keep = wanted ? wanted.includes(i) : contact < 0 ? true : i === contact || (i - contact) % 5 === 0
        if (keep) recent.push([i, shoot()])
        if (contact < 0 && recent.length > 22) recent.shift()
        if (contact >= 0 && !wanted && i > contact + 5 * Math.ceil(count / 2)) break
        if (wanted && i > wanted.at(-1)) break
      }
      let chosen = recent
      if (!wanted) {
        if (contact < 0) contact = frames.length - 1
        const lead = [-18, -12, -8, -4, -2, 0].slice(-Math.max(3, Math.floor(count / 2) + 1))
        const list = [...lead, 1, 5, 10, 15, 20, 25].slice(0, count)
        const keepOne = (o) => recent.find((r) => r[0] === contact + o) ?? recent.reduce((a, b) => (Math.abs(b[0] - contact - o) < Math.abs(a[0] - contact - o) ? b : a))
        chosen = [...new Set(list.map(keepOne))]
      }
      const sheet = document.createElement('canvas')
      sheet.width = 300 * chosen.length
      sheet.height = 300 * views.length
      const g = sheet.getContext('2d')
      chosen.forEach(([i, shots], c) => shots.forEach((s, r) => {
        g.drawImage(s, c * 300, r * 300)
        if (r) return
        const f = frames[i]
        g.fillStyle = '#000b'
        g.fillRect(c * 300, 0, 176, 20)
        g.fillStyle = '#fff'
        g.font = '13px sans-serif'
        g.fillText(`${i - contact >= 0 ? '+' : ''}${i - contact}  ${f.gap[0]} ${(f.gap[1] * 100).toFixed(0)} cm`, c * 300 + 5, 14)
      }))
      // Numbers: where ball and body are at the contact, the deepest overlap, and boots that slide while down.
      const lines = []
      const f0 = frames[contact]
      const say = (v) => `${(v * 100).toFixed(0)}`
      if (f0) lines.push(`contact ${contact}: nearest ${f0.gap[0]} ${say(f0.gap[1])} cm; ball height ${f0.ball.y.toFixed(2)}, forehead gap ${say(f0.all.forehead)}, head ${f0.head.y.toFixed(2)}`)
      const worst = frames.map((f, i) => [i - contact, f.gap[0], f.gap[1]]).filter((f) => f[2] < -0.035)
      if (worst.length) lines.push('inside: ' + worst.slice(0, 14).map((w) => `${w[0]} ${w[1]} ${say(w[2])}`).join(', '))
      let slip = 0, slipAt = ''
      for (let i = 1; i < frames.length; i++) for (let k = 0; k < 2; k++) {
        const [side, a, toe] = frames[i].feet[k].length ? frames[i].feet.find((x) => x[0] === 'LR'[k]) : []
        const [, b, toe2] = frames[i - 1].feet.find((x) => x[0] === 'LR'[k])
        if (toe.y < 0.035 && toe2.y < 0.035 && a.y < 0.13) {
          const v = Math.hypot(toe.x - toe2.x, toe.z - toe2.z) * 60
          if (v > slip) [slip, slipAt] = [v, `${side} at ${i - contact}`]
        }
      }
      const part = (f, n) => say(f.all[n]).padStart(4)
      lines.push('frame: left boot, right boot, forehead gaps in cm | head, hips height')
      for (const o of [-8, -6, -4, -3, -2, -1, 0, 1, 2, 4, 8, 14]) {
        const f = frames[contact + o]
        if (f) lines.push(`${String(o).padStart(3)}: ${part(f, 'L boot')} ${part(f, 'R boot')} ${part(f, 'forehead')} | ${f.head.y.toFixed(2)} ${f.hips.toFixed(2)} | lowest boot ${say(Math.min(...f.feet.map((x) => Math.min(x[2].y - 0.015, x[1].y - 0.085))))}`)
      }
      lines.push(`fastest planted boot ${slip.toFixed(1)} m/s (${slipAt})`)
      return { image: sheet.toDataURL('image/jpeg', 0.88), text: lines.join('\n   ') }
    }, [name, Number(count), (process.env.VIEWS ?? 'side,front,back').split(',')])
    if (out.image) writeFileSync(`${folder}/${name}.jpg`, Buffer.from(out.image.split(',')[1], 'base64'))
    console.log(`${name.padEnd(10)} ${out.text}`)
  }
  if (errors.length) console.log('Page errors:', errors.slice(0, 5))
} finally {
  await browser.close()
}

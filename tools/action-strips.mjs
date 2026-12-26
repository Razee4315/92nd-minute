// Every football action in the real match, from the side, the front and behind, with the gap between
// the ball and the nearest part of the body measured at every step.
//   node tools/action-strips.mjs <folder> [run,pass,...] [frames for each]
// handsidle, handsrun and handshold are close-ups of the right hand, from outside, in front and behind.
// Needs the dev server (MATCH_URL). MOTION=<file> looks at another motion.bin, VIEWS=side keeps to one view.
// GROUND and WEATHER play it elsewhere (city, skardu; sunny, rain, snow).
// AT=-8,0,5,8 picks the frames, counted from the contact. CELL=450 makes every picture larger.
// PROBE=1 also writes the animated skin distances, joints and rotations at 60 Hz.
// VIEWS=none skips stills. Use this for quick repeats when checking the numeric trace.
// CLEAN=1 leaves the measurements out of the photographs for the interactive viewer.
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
  page.setDefaultTimeout(120000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (process.env.MOTION) {
    const body = readFileSync(process.env.MOTION)
    await page.route('**/players/motion.bin', (r) => r.fulfill({ body, contentType: 'application/octet-stream' }))
  }
  await page.addInitScript(([ground, weather]) => {
    localStorage.setItem('92.ground', ground)
    localStorage.setItem('92.weather', weather)
    localStorage.setItem('92.quality', '2')
  }, [process.env.GROUND ?? 'skardu', process.env.WEATHER ?? 'sunny'])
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
  // On a busy renderer the entrance may already have ended.
  await page.locator('#skip:visible, #scorebug:visible').first().waitFor()
  if (await page.locator('#skip').isVisible()) await page.evaluate(() => document.querySelector('#skip')?.click())
  await page.locator('#scorebug').waitFor()
  await page.waitForTimeout(400)
  // People, mountains and trees come a little later than the ground.
  await page.evaluate(async () => {
    const file = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/looks.ts'))
    if (file) await (await import(file)).artReady(20000)
  })
  await page.evaluate(() => { window.requestAnimationFrame = () => 0 })
  await page.waitForTimeout(250)
  const all = ['idle', 'walk', 'run', 'sprintturn', 'brake', 'shield', 'jockey', 'fall', 'rise', 'pass', 'through', 'cross', 'shot', 'finesse', 'driven', 'chip', 'volley', 'firsttime', 'tackle', 'slide', 'block', 'intercept', 'header', 'headerrun', 'headerlow', 'headerduel',
    'receive', 'thigh', 'chest', 'throwin', 'dive', 'divelow', 'divehigh', 'catch', 'punt', 'throw', 'roll', 'handsidle', 'handsrun', 'handshold']
  for (const name of only ? only.split(',') : all) {
    const out = await page.evaluate(async ([name, count, views, wish, cell, probe, clean, numeric]) => {
      const find = (file) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(`/src/${file}.ts`)))
      const [view, { renderer, camera, scene }, { neutral }, { byNumber }, { football }] = await Promise.all(['matchView', 'stage', 'match', 'arena', 'equipment'].map(find))
      const m = window.getFixture(), d = m.dir(0), G = d > 0 ? 105 : 0, h = 1 / 60
      const draw = () => view.drawMatch(m, view.capture(m), 'Broadcast', neutral, false)
      const { probeDraw } = numeric && probe && !views.length ? await import('/tools/probe-render.mjs') : {}
      const drawFrame = probeDraw ? () => probeDraw(renderer, draw) : draw
      const {castFoul} = await find('foulScene')
      // Complete all imports before resetting the fixture. A pending
      // browser frame during an import can advance a dropping cross
      // four ticks, changing a queued volley into a header.
      const probeTools = probe && await import('/tools/surface-probe.mjs')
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
        // Keep following the save after the ball runs behind. A bare
        // simulation would teleport the keeper to his restart position.
        m.scenes = true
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
      const fall = (mark) => [() => {
        const q = own(9, 60, 0, d * 4)
        m.scenes = true
        m.players[17].pos.set(60 - d * 1.4, 0, .66)
        return q
      }, (i) => i < 12 ? {x:d*.65} : {}, mark, (i) => {
        if (i === 12) {
          const q = m.players[9]
          q.fall = 0.001
          m.incident = castFoul({ players:m.players, referee:m.referee, offender:17, victim:q.i,
            card:null, seed:13.27, late:.25, margin:1 })
          m.restart = 'Free kick'
          m.owner = -1
          m.ball.v.set(6,0,-3)
        }
      }]
      const acts = {
        idle: [() => own(9, 60, 0), () => ({}), 48],
        walk: [() => own(9, 60, 0, d * 1.3), () => ({ x: d * 0.35 }), 48],
        brake: [() => own(9, 60, 0, d * 6), i => i < 25 ? ({ x:d, sprint:true }) : ({}), 35],
        shield: [() => {
          const q = own(9, 60, 0)
          m.players[14].pos.set(60 - d * 0.73, 0, 0.34)
          return q
        }, i => ({ x:d*0.2, shield:i>=20 && i<47 }), 36],
        jockey: [() => {
          own(20, 60, 0)
          const q = m.players[6]
          m.control = q.i
          q.pos.set(60 - d * 3, 0, 0)
          q.face.set(d,0,0)
          return q
        }, i => ({ z:i<32?0.7:-0.7, press:true }), 35, () => { m.control=6 }],
        fall: fall(38),
        rise: fall(178),
        run: [() => own(9, 60, 0, d * 5, 0), () => ({ x: d }), 40],
        carry: [() => own(9, 38, 0), () => ({ x:d }), 116],
        fullpace: [() => own(9, 38, 0), () => ({ x:d, sprint:true }), 116],
        curve: [() => own(9, 38, 0), i => ({ x: d*Math.cos(i*.017), z: Math.sin(i*.017),sprint:true }), 116],
        sprintturn: [() => own(9, 60, 0, d * 7, 0), (i) => (i < 24 ? { x: d, sprint: true } : { z: 1, sprint: true }), 36],
        pass: [() => { const q = own(9, 60, 0, d * 3, 0); m.players[8].pos.set(60 + d * 14, 0, 2); return q }, () => ({ x: d }), 'kick', (i) => i === 10 && m.press('pass', { ...neutral, x: d })],
        through: [() => { const q = own(9, 60, 0, d * 6, 0); m.players[8].pos.set(60 + d * 14, 0, 6); return q }, () => ({ x: d, sprint: true }), 'kick', (i) => i === 10 && m.press('through', { ...neutral, x: d })],
        cross: [() => { const q = own(9, G - d * 12, 24, d * 4, 0); m.players[10].pos.set(G - d * 8, 0, -2); return q }, () => ({ x: d }), 'kick', (i) => i === 10 && m.press('lob', { ...neutral, z: -1 })],
        shot: kick('normal'),
        finesse: kick('finesse'),
        driven: kick('driven'),
        chip: kick('chip'),
        volley: [() => drop(9, G - d * 12, 0, 12, .65, .86), () => ({}), 'kick', (i) => { if (i === 20) m.press('shot', { ...neutral, x: d }); if (i === 40 && m.charge >= 0) m.release() }],
        firsttime: [() => { const q = m.players[9]; q.pos.set(G - d * 14, 0, 0); q.stun = 0; loose([G - d * 13, 0.11, -13], [0, 0, 13], 9); q.face.set(d * 0.7, 0, -0.7).normalize(); return q }, () => ({}), 'kick', (i) => { if (i === 14) m.press('shot', { ...neutral, x: d }); if (i === 30 && m.charge >= 0) m.release() }],
        block: [() => { own(9, G - d * 20, 0); const q = m.players[14]; q.pos.set(G - d * 16.2, 0, 0.3); q.stun = 0; q.face.set(-d, 0, 0); return q }, () => ({}), 'blocked', (i) => { m.players[14].vel.set(0, 0, 0); if (i === 6) m.press('shot', { ...neutral, x: d }); if (i === 22 && m.charge >= 0) { m.aim = 0; m.release() } }],
        intercept: [() => { own(9, 60, 0); m.players[8].pos.set(60 + d * 16, 0, 0); m.players[8].stun = 0; const q = m.players[14]; q.pos.set(60 + d * 8, 0, 0.25); q.stun = 0; q.face.set(-d, 0, 0); return q }, () => ({}), 'blocked', (i) => { if (i < 80 && m.lastTouch !== 14 && Math.hypot(m.ball.p.x - 60 - d * 8, m.ball.p.z) > 2.4) { m.players[14].pos.set(60 + d * 8, 0, 0.25); m.players[14].vel.set(0, 0, 0); m.players[14].face.set(-d, 0, 0) } if (i === 10) m.press('pass', { ...neutral, x: d }) }],
        headerduel: [() => { const q = drop(9, G - d * 9, 0, 12, 2.1, 1.2); const o = m.players[16]; o.pos.set(G - d * 8.1, 0, 0.3); o.stun = 0; o.face.set(0, 0, -1); const as = (heading) => ({ pace: 1, agility: 1, strength: 1, technique: 1, finishing: 1, heading, engine: 1, flair: 0.5, aggression: 0.5, risk: 0.5, word: '', base: null, traits: { pace: 1, agility: 1, staminaDrain: 1, strength: 1, technique: 1 } }); q.skill = as(5); o.skill = as(0); return q }, () => ({}), 'header', (i) => { if (i === 30) m.press('shot', { ...neutral, x: d }); if (i === 44 && m.charge >= 0) m.release() }],
        tackle: [() => { own(20, 60, 0); m.players[20].face.set(-d, 0, 0); m.ball.p.set(60 - d * 0.5, 0.11, 0); m.control = 6; const q = m.players[6]; q.pos.set(60 - d * 1.9, 0, 0.1); q.face.set(d, 0, 0); return q }, () => ({ x: d }), 'tackle', (i) => { if (i === 2) { m.control = 6; m.press('shot', { ...neutral, x: d }) } }],
        slide: [() => { own(20, 60, 0, d * 2, 0); const q = m.players[6]; m.control = 6; q.pos.set(60 - d * 3.2, 0, 0.2); q.vel.set(d * 6, 0, 0); q.face.set(d, 0, 0); return q }, () => ({ x: d, sprint: true }), 'slide', (i) => { if (i === 2) { m.control = 6; m.press('lob', { ...neutral, x: d, sprint: true }) } }],
        header: [() => drop(9, G - d * 9, 0, 12, 2.15, 1.2), () => ({}), 'header', (i) => { if (i === 30) m.press('shot', { ...neutral, x: d }); if (i === 44 && m.charge >= 0) m.release() }],
        headerrun: [() => { return drop(9, G - d * 9, 0, 12, 2.15, 1.2, d * 3) }, () => ({ x: d * 0.8 }), 'header', (i) => { if (i === 30) m.press('shot', { ...neutral, x: d }); if (i === 44 && m.charge >= 0) m.release() }],
        headerlow: [() => drop(9, G - d * 9, 0, 12, 1.7, 1.1), () => ({}), 'header', (i) => { if (i === 26) m.press('shot', { ...neutral, x: d }); if (i === 40 && m.charge >= 0) m.release() }],
        receive: [() => { const q = m.players[9]; q.pos.set(60, 0, 0); q.stun = 0; loose([60 - d * 12, 0.11, 0], [d * 14, 0, 0], 9); q.face.set(-d, 0, 0); return q }, () => ({}), 'trap'],
        thigh: [() => { const q = drop(9, 60, 0, 4, 0.8, 0.62); m.passSpot = q.pos.clone(); return q }, () => ({}), 'trap'],
        chest: [() => { const q = drop(9, 60, 0, 3.6, 1.3, 0.4); m.ball.p.y = 1.65; m.ball.v.y = 1.1; m.passSpot = q.pos.clone(); return q }, () => ({}), 'trap'],
        throwin: [() => { m.begin('Throw-in', 0, 60, 34); return m.players[m.owner] }, () => ({ z: -1 }), 'throw', (i) => i === 60 && m.press('pass', { ...neutral, z: -1 })],
        dive: save(2.6, 1),
        divelow: save(-2.3, 0.25),
        divehigh: save(2.3, 2),
        catch: save(0.3, 1.3),
        punt: [hold, () => ({}), 'kick', (i) => i === 20 && m.press('lob', { ...neutral, x: d })],
        throw: [hold, () => ({}), 'distribute', (i) => i === 20 && m.press('pass', { ...neutral, x: d })],
        roll: [hold, () => ({}), 'distribute', (i) => i === 20 && m.press('through', { ...neutral, x: d })],
        handsidle: [() => own(9, 60, 0), () => ({}), 60],
        handsrun: [() => own(9, 60, 0, d * 5, 0), () => ({ x: d }), 40],
        handshold: [hold, () => ({}), 40],
      }
      const plan = acts[name]
      if (!plan) return { text: `no action called ${name}` }
      const [setup, input, mark, act] = plan
      // Which way his face points in the head bone's own space, learnt while he stands and looks ahead.
      // The face the match gives him says nothing about where the drawn head has turned to.
      const nose = new V(), brow = new V(), quat = new (m.ball.q.constructor)()
      {
        const s = m.players[9]
        const was = m.players.map((q) => [q.pos.clone(), q.face.clone()])
        s.pos.set(60, 0, 0)
        s.face.set(d, 0, 0)
        s.stun = 9
        loose([60 + d * 9, 0.11, 0], [0, 0, 0])
        for (let i = 0; i < 50; i++) {
          s.stun = 9
          s.pos.set(60, 0, 0)
          s.face.set(d, 0, 0)
          m.tick(h, neutral)
          camera.position.set(60 + d * 3, 1, 0)
          camera.lookAt(60, 1, 0)
          camera.updateMatrixWorld()
          drawFrame()
        }
        const { group } = byNumber.get(s.number)
        const head = group.getObjectByName('Head') ?? group.getObjectByName('_Head')
        head.updateWorldMatrix(true, false)
        head.getWorldQuaternion(quat).invert()
        nose.set(d, 0, 0).applyQuaternion(quat)
        brow.set(d * 0.09, 0.1, 0).applyQuaternion(quat)
        // Back to where they all were, or those who ran after that ball would stand in the next picture.
        m.players.forEach((q, i) => {
          q.pos.copy(was[i][0])
          q.face.copy(was[i][1])
          q.vel.set(0, 0, 0)
          q.header = -9
          q.stun = q.team ? 9 : 0
          q.trap = 0
        })
        m.target = -1
        m.control = 9
      }
      let q = setup()
      q = m.players[q.i]
      const skin = probe && probeTools.surfaceProbe(byNumber.get(q.number), q.number, scene)
      const trace = []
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
        ;(group.getObjectByName('Head') ?? group.getObjectByName('_Head')).getWorldQuaternion(quat)
        const forward = nose.clone().applyQuaternion(quat)
        list.push(['forehead', ball.distanceTo(brow.clone().applyQuaternion(quat).add(head)) - 0.14])
        const to = ball.clone().sub(head)
        // In front of the head joint, to the left of it and above it, as the drawn head looks.
        const seen = [to.dot(forward), to.x * forward.z - to.z * forward.x, to.y]
        list.sort((a, b) => a[1] - b[1])
        return { hips: at(group, 'Pelvis').y, gap: list[0], all: Object.fromEntries(list), ball: ball.clone(), feet: list.filter((l) => l.feet).map((l) => [l[0][0], l.feet[0], l.feet[1]]), head, seen }
      }
      const hide = () => scene.traverse((o) => {
        const u = o.material?.uniforms
        if ((u && (u.uStrokeBoost || u.uTrail || u.uHead)) || (o.renderOrder >= 2 && o.material?.transparent && o.material?.depthWrite === false && !o.material?.map)) o.visible = false
      })
      // Hold on to the approach until the exact instant of contact is known.
      // Look over the ball from farther back. At the nearer position
      // its bottom edge leaves the picture just as a shot is struck.
      const angles = { side: [0.15, 2.9], front: [3.45, -0.82], back: [-2.8, 0.6] }
      const frames = []
      let contact = typeof mark === 'number' ? mark : -1
      let missed = false
      const total = 220
      const wanted = typeof mark === 'number'
        ? (wish ? wish.map(i => mark + i) : Array.from({ length: count }, (_, i) => mark - 14 + i * 4))
        : null
      const recent = []
      const shoot = () => {
        const shots = []
        for (const v of views) {
          const [along, across] = angles[v]
          const fx = q.face.x, fz = q.face.z
          const high = ['header', 'headerrun', 'headerduel', 'throwin', 'throw', 'chest', 'divehigh'].includes(name)
          camera.fov = high ? 50 : name === 'slide' || name === 'roll' ? 45 : 41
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
            // A keeper in full flight is nowhere near his own feet, and longer than he is tall.
            const at2 = name.startsWith('dive') ? at(byNumber.get(q.number).group, 'Spine2') : q.pos
            const far = name.startsWith('dive') ? 1.25 : 1
            const low = name === 'slide' || name === 'divelow' || name === 'roll'
            const aim = low ? 0.47 : 0.2
            camera.position.set(at2.x + (fx * along - fz * across) * far, high ? 1.6 : 0.95, at2.z + (fz * along + fx * across) * far)
            camera.lookAt(at2.x + fx * aim, high ? 1.19 : low ? 0.85 : v === 'front' ? 0.89 : 0.94, at2.z + fz * aim)
          }
          camera.updateProjectionMatrix()
          hide()
          renderer.render(scene, camera)
          const c = document.createElement('canvas')
          c.width = c.height = cell
          c.getContext('2d').drawImage(renderer.domElement, 0, 0, cell, cell)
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
        drawFrame()
        // The broadcast camera inflates all axes together. The instant
        // of a strike compresses one while preserving volume. Recover
        // zoom from the determinant so the contact sheet keeps the dent.
        const scale = football.scale
        const large = Math.cbrt(scale.x * scale.y * scale.z)
        const compression = Math.max(0, 1 - scale.x / large)
        if (skin) trace.push({ ...skin(q.holding ? football.position : m.ball.p, q.face, q.pos, m.ball.v, compression), visual:football.position.toArray(), scale:large, compression,
          phase:m.phase, holding:q.holding, mood:q.mood, dive:q.dive, height:q.height, touched:m.lastTouch, slide:q.slide, claim:q.claim, fall:q.fall,
          cycle:q.cycle, touchAt:m.touchAt,touchFoot:m.touchFoot, touchEnd:m.touchAt+m.touchTime, faceShield:q.shield, jockey:q.jockey,
          recovery:q.recovery, tilt:q.bank, action:m.pending?.action, handover:m.contactTime, gameTime:m.time,
          time:clock(), ball:m.ball.p.toArray(), vel:m.ball.v.toArray(), speed:q.vel.length(),
          style:q.kickStyle, foot:q.kickFoot, plan:q.strikePlan, owner:m.owner })
        if (large > 1.005 && !q.holding && mark !== 'throw') football.scale.multiplyScalar(1 / large)
        if (!q.holding && !(clock() < 0 && mark === 'throw')) football.position.copy(m.ball.p)
        const f = measure()
        frames.push(f)
        const c = clock()
        let hit = false
        if (contact < 0) {
          if (mark === 'header') hit = c >= 0 && c < 0.3
          // The step in which the match decides it, not the one that looks best.
          else if (mark === 'tackle' || mark === 'slide') hit = i > 2 && m.time - m.impactAt < h / 2
          else if (mark === 'blocked') hit = i > 8 && (m.lastTouch === q.i || m.owner === q.i)
          else if (mark === 'trap') hit = m.owner === q.i && owner !== q.i
          else if (mark === 'ball') hit = (m.owner === q.i && owner !== q.i) || (i > 10 && m.lastTouch === q.i && before.distanceTo(m.ball.v) > 3)
          else if (typeof mark === 'string') hit = c >= 0 && c < 0.2 && i > 12
          if (hit) contact = i
        }
        before.copy(m.ball.v)
        // Every third step is kept, so that the lead-up is there once the contact is known.
        const keep = wanted ? wanted.includes(i) : contact < 0 ? true : i === contact || (wish ? wish.includes(i - contact) : (i - contact) % 5 === 0)
        if (keep) recent.push([i, shoot()])
        if (contact < 0 && recent.length > (wish ? Math.max(22, 1-Math.min(...wish)) : 22)) recent.shift()
        if (contact >= 0 && !wanted && i > contact + (wish ? Math.max(...wish) : 5 * Math.ceil(count / 2))) break
        if (wanted && i > wanted.at(-1)) break
      }
      let chosen = recent
      if (!wanted) {
        if (contact < 0) {
          contact = frames.length - 1
          missed = true
        }
        const lead = [-18, -12, -8, -4, -2, 0].slice(-Math.max(3, Math.floor(count / 2) + 1))
        const list = wish ?? [...lead, 1, 5, 10, 15, 20, 25].slice(0, count)
        const keepOne = (o) => recent.find((r) => r[0] === contact + o) ?? recent.reduce((a, b) => (Math.abs(b[0] - contact - o) < Math.abs(a[0] - contact - o) ? b : a))
        chosen = [...new Set(list.map(keepOne))]
      }
      const sheet = document.createElement('canvas')
      sheet.width = cell * chosen.length
      sheet.height = cell * views.length
      const g = sheet.getContext('2d')
      chosen.forEach(([i, shots], c) => shots.forEach((s, r) => {
        g.drawImage(s, c * cell, r * cell)
        if (r || clean) return
        const f = frames[i]
        g.fillStyle = '#000b'
        g.fillRect(c * cell, 0, cell, 20)
        if (i === contact && typeof mark !== 'number') {
          g.fillStyle = '#009675'
          g.fillRect(c * cell, 0, cell, 20)
        }
        g.fillStyle = '#fff'
        g.font = '13px sans-serif'
        const gap = trace[i] && typeof mark !== 'number' ? `${trace[i].nearest} ${Math.round(trace[i].gap * 1000)} mm` : name
        g.fillText(`${i - contact >= 0 ? '+' : ''}${i - contact}  ${gap}`, c * cell + 5, 14)
      }))
      // Numbers: where ball and body are at the contact, the deepest overlap, and boots that slide while down.
      const lines = []
      const f0 = frames[contact]
      // A thigh that is not where the ball comes is no thigh control, whatever the match calls it.
      if (f0 && name === 'thigh' && !f0.gap[0].endsWith('thigh')) missed = true
      if (q.headLost) lines.push('the other man won it')
      const say = (v) => `${(v * 100).toFixed(0)}`
      if (f0) lines.push(`contact ${contact}: nearest ${f0.gap[0]} ${say(f0.gap[1])} cm; ball height ${f0.ball.y.toFixed(2)}, forehead gap ${say(f0.all.forehead)}, head ${f0.head.y.toFixed(2)}`)
      if (f0 && name.startsWith('header')) lines.push(`ball from the head joint, as the drawn face looks: ${say(f0.seen[0])} cm in front, ${say(f0.seen[1])} to his left, ${say(f0.seen[2])} above`)
      const nearest = frames.slice(0, contact + 1).reduce((a, f, i) => (f.gap[1] < a[1] ? [i, f.gap[1], f.gap[0]] : a), [0, 9, ''])
      if (contact - nearest[0] > 3 && typeof mark === 'string') lines.push(`it was nearest long before, at ${nearest[0] - contact}: ${nearest[2]} ${say(nearest[1])} cm`)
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
      const sheetFrames = chosen.map(([i]) => i)
      return { trace:probe?{name,contact,trace,sheetFrames,views,cell,h}:null, image: views.length ? sheet.toDataURL('image/jpeg', 0.93) : null, text: (missed ? 'FAILED: it never happened. ' : '') + lines.join('\n   '), missed }
    }, [name, Number(count), process.env.VIEWS==='none'?[]:(process.env.VIEWS ?? 'side,front,back').split(','), process.env.AT?.split(',').map(Number) ?? null, Number(process.env.CELL ?? 300), process.env.PROBE === '1', process.env.CLEAN === '1', process.env.NUMERIC_FRAMES === '1'])
    if (out.trace) writeFileSync(`${folder}/${name}.json`, JSON.stringify(out.trace))
    if (out.image) writeFileSync(`${folder}/${name}.jpg`, Buffer.from(out.image.split(',')[1], 'base64'))
    console.log(`${name.padEnd(10)} ${out.text}`)
    // A strip of something that did not happen looks fine from afar, so it says so.
    if (out.missed) process.exitCode = 1
  }
  if (errors.length) {
    console.log('Page errors:', errors.slice(0, 5))
    process.exitCode = 1
  }
} finally {
  await browser.close()
}

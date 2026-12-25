// Real match stepping, capture, player spacing, pose and skinned surfaces.
// The test controls the initial breakaway only. No changes to the ball,
// runner or keeper are applied once the play has started.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const dir = process.env.REVIEW_DIR
if (dir) mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: [...gpu, '--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 420 } })
  page.setDefaultTimeout(120000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/src/matchView.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) +
      '\nwindow.packPlay=(s,on)=>{keepApart(s,on);return {drawAt,rivals}};\n' })
  })
  await page.route('**/src/matchGame.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) +
      '\nwindow.stopGame=()=>{cancelAnimationFrame(rafId);rafId=0}\n' })
  })
  await page.addInitScript(() => localStorage.setItem('92.quality', '0'))
  await page.goto(process.env.MATCH_URL ?? 'http://127.0.0.1:4339/', { waitUntil: 'domcontentloaded' })
  for (const id of ['playMatch', 'next', 'start']) await page.locator('#' + id).click()
  await page.locator('#skip:visible, #scorebug:visible').first().waitFor()
  if (await page.locator('#skip').isVisible()) await page.locator('#skip').click()
  await page.locator('#scorebug').waitFor()
  const cases = await page.evaluate(async () => {
    stopGame()
    const paths = performance.getEntriesByType('resource').map(x => x.name)
    const load = name => import(paths.find(x => x.includes('/src/' + name + '.ts')) ?? '/src/' + name + '.ts')
    const [{ byNumber }, { scene }, { Match, neutral }, view, { smooth }, { stepPicture }, { surfaceProbe }] =
      await Promise.all([...['arena','stage','match','matchView','play','matchStep'].map(load), import('/tools/surface-probe.mjs')])
    const probes = new Map(), rows = []
    const round = n => Math.round(n * 1000) / 1000
    for (const hz of [30,60,120]) for (const away of [false,true]) for (const team of [0,1]) for (const sprint of [false,true]) {
      const m = new Match(2, 1, '4-3-3', false, away, 149)
      m.phase = 'play'
      m.time = 4
      m.held = 1
      m.scenes = true
      const d = m.dir(team), goal = d > 0 ? 105 : 0, z = sprint ? 0 : 1.9
      const p = m.players[team * 11 + 9], gk = m.players[(1 - team) * 11]
      for (const q of m.players) {
        q.pos.set(50 + q.i % 7, 0, 28 - q.i % 5)
        if (q !== gk && q !== p) q.stun = 6
      }
      p.pos.set(goal - d * 19, 0, z)
      p.face.set(d,0,0)
      gk.pos.set(goal - d * 2.35,0,0)
      gk.face.set(-d,0,0)
      m.owner = m.lastTouch = p.i
      m.control = team ? 6 : p.i
      m.possession = team
      m.target = -1
      m.nextAI = 12
      m.ball.p.set(p.pos.x + d * .59,.11,z)
      const input = team ? { ...neutral, rush: sprint } : { ...neutral, x: d, sprint }
      const row = { hz, away, team, sprint, rush: Boolean(input.rush), n: gk.number, samples: [], tape: [] }
      let frame, owed = 0
      const actor = byNumber.get(gk.number)
      actor.group.visible = true
      if (!probes.has(gk.number)) probes.set(gk.number, surfaceProbe(actor, gk.number, scene, { gloves: true }))
      for (let i = 0; i < 4.4 * hz; i++) {
        m.tickSounds.length = 0
        owed = stepPicture(m, owed, 1 / hz, gk.holding ? neutral : input, () => {})
        frame = view.capture(m, frame)
        const { drawAt, rivals } = packPlay(frame, 1)
        const r = frame.runners[gk.i], ball = frame.ball
        if (!row.tape.length && ball.distanceToSquared(r.at) > 64) continue
        const pose = { ...r, at:drawAt[gk.i], watch:ball, clock:m.time, idle:1-smooth(r.pace/2.9),
          lead:m.owner===gk.i, seed:frame.seed, load:r.tackle, approach:0, shotLoad:0,
          ballTarget:r.holding?ball:undefined, rival:rivals[gk.i]<0?undefined:drawAt[rivals[gk.i]],
          goalkeeping:{dive:r.dive,height:r.height,recovery:r.recovery,due:r.diveDue,full:r.diveFull} }
        if (!row.tape.length) actor(-1.3, { ...pose, clock:m.time-1 })
        actor(-1.3,pose)
        if (!row.contact) {
          row.tape.push(JSON.parse(JSON.stringify({...pose, velocity:frame.velocity, carried:true, face:gk.face})))
          if (row.tape.length > hz) row.tape.shift()
        }
        if (ball.distanceToSquared(r.at) < 1.55**2 || r.holding) {
          const hit = probes.get(gk.number)(ball,gk.face,r.at,frame.velocity,0)
          const sample = { t:round(m.time), mm:round(1000*hit.gap), part:hit.nearest,
            depth:round(ball.clone().sub(r.at).dot(gk.face)), gloves:hit.gloves.map(g=>round(1000*g)),
            y:round(ball.y), hold:r.holding, dive:r.dive, due:r.diveDue, floor:round(Math.min(...hit.low)*1000),
            chest:hit.spine[2].map(round),ball:ball.toArray().map(round),wrists:[hit.L.hand.map(round),hit.R.hand.map(round)],
            angle:round(Math.max(0,...Object.values(hit.step))*hz/60) }
          row.samples.push(sample)
          if (r.saveContact) row.contact=sample
          if (r.holding && m.held >= .65) break
        }
      }
      rows.push(row)
    }
    return rows
  })
  const fixtures=cases.filter(c=>c.contact).map((c,i)=>({seed:149,at:c.contact.t,name:'Gather',mm:c.contact.mm,n:c.n,tape:c.tape}))
  for(const c of cases) delete c.tape
  if (dir) {
    writeFileSync(dir+'/gathers.json', JSON.stringify(cases))
    writeFileSync(dir+'/cases-gathers.json', JSON.stringify(fixtures))
  }
  for (const c of cases) console.log(c.hz,+c.away,c.team,+c.sprint,c.contact?.part,c.contact?.mm,c.contact?.gloves)
  assert.deepEqual(errors, [])
  assert.equal(cases.length, 24)
  assert.equal(fixtures.length, 24, 'Every approach required a recorded keeper contact')
  assert.ok(cases.every(c => c.contact.hold && c.contact.gloves.every(Number.isFinite)))
  for (const c of cases) {
    assert.ok(c.contact.gloves.every(g => Math.abs(g) <= 3), 'Missed a glove at pickup '+JSON.stringify(c.contact))
    assert.ok(Math.abs(c.contact.mm) <= 3, 'Clipping into the keeper '+JSON.stringify(c.contact))
    const rise = c.samples.filter(s => s.hold)
    assert.ok(rise.at(-1).t - c.contact.t >= .64, 'Incomplete recovery')
    for (const frame of rise) {
      assert.ok(frame.gloves.every(g => Math.abs(g) < 15) && Math.abs(frame.mm) < 15,
        'Ball left his hands during the rise '+JSON.stringify(frame))
      assert.ok(frame.angle < 45 && frame.floor > -2, 'Unstable low collection '+JSON.stringify(frame))
    }
  }
} finally { await browser.close() }

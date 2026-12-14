import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto((process.env.MATCH_URL ?? 'http://localhost:4339/') + '?film', { waitUntil: 'networkidle' })
  await p.waitForFunction(() => Number(document.querySelector('#seek').value) > 0.1)
  await p.keyboard.press('Space')
  await p.waitForSelector('[aria-label="Play"]')
  const seek = p.locator('#seek')
  const before = +(await seek.inputValue())
  await p.keyboard.press('ArrowRight')
  await p.waitForFunction(
    (t) => Math.abs(+document.querySelector('#seek').value - t) < 0.003,
    before + 0.25,
  )
  assert.equal(await p.getAttribute('#cinema', 'aria-pressed'), 'true')
  assert.equal(await seek.getAttribute('max'), '26.25')
  await p.click('#kick')
  await p.waitForFunction(() => document.querySelector('#seek').value === '18.8')
  assert.ok(await p.isVisible('#hint'))
  if (process.env.REVIEW) await p.screenshot({ path: '.capture/desktop-mode.png' })
  const pixels = () =>
    p.evaluate(() => document.querySelector('canvas').toDataURL('image/jpeg', 0.5).slice(24000, 30000))
  const fixed = await pixels()
  await p.mouse.move(570, 310)
  await p.mouse.down()
  await p.mouse.move(690, 380, { steps: 5 })
  await p.mouse.up()
  await p.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
  assert.notEqual(await pixels(), fixed, 'Orbit moved the camera')
  await p.click('#toggle')
  await p.waitForFunction(() => Number(document.querySelector('#seek').value) < 18.8)
  await p.click('#audio')
  await p.waitForFunction(() =>
    performance.getEntriesByType('resource').some((e) => e.name.endsWith('cinematic.m4a')),
  )
  await p.click('#audio')
  await p.click('#real')
  assert.equal(await seek.getAttribute('max'), '15')
  await p.click('#toggle')
  for (let i = 1; i <= 5; i++) {
    await p.keyboard.press(String(i))
    assert.equal(await p.getAttribute('#v' + (i - 1), 'aria-pressed'), 'true')
  }
  await p.keyboard.press('1')
  for (const label of ['0.5×', '0.25×', '1×']) {
    await p.click('#speed')
    await p.waitForFunction((l) => document.querySelector('#speed').textContent === l, label)
  }
  await p.click('#audio')
  assert.equal(await p.getAttribute('#audio', 'aria-label'), 'Mute stadium sound')
  await p.click('#audio')
  await p.evaluate(() => {
    let s = document.querySelector('#seek')
    s.value = 14.96
    s.dispatchEvent(new Event('input'))
  })
  await p.click('#toggle')
  await p.waitForSelector('#replay:visible')
  assert.equal(await p.innerText('#speed'), '0.5×')
  await p.click('#toggle')
  await p.click('#info')
  assert.ok((await p.innerText('#facts')).includes('80.9'))
  await p.click('#close')
  await p.setViewportSize({ width: 390, height: 844 })
  await p.selectOption('#mobile', '4')
  assert.equal(await p.getAttribute('#v4', 'aria-pressed'), 'true')
  await p.click('#cinema')
  await p.click('#kick')
  await p.waitForSelector('#hint')
  if (process.env.REVIEW) await p.screenshot({ path: '.capture/phone-mode.png' })
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.reload({ waitUntil: 'networkidle' })
  assert.equal(await p.getAttribute('#real', 'aria-pressed'), 'true')
  // Inspect the skinned left foot, including its final IK transform, in
  // world coordinates on either side of the impact.
  await p.goto((process.env.MATCH_URL ?? 'http://localhost:4339/') + '?t=0', { waitUntil: 'networkidle' })
  await p.waitForFunction(() => typeof window.film === 'function')
  const clearances = await p.evaluate(async () => {
    const url = performance
      .getEntriesByType('resource')
      .find((e) => e.name.includes('/src/equipment.ts')).name
    const { football } = await import(url)
    const shoe = football.parent.getObjectByName('kit-10')
    const xyz = shoe.geometry.getAttribute('position')
    const v = football.position.clone()
    const gaps = []
    for (let i = -8; i <= 8; i++) {
      window.film(18.8 + i / 60)
      let clearance = Infinity
      for (let k = 0; k < xyz.count; k++) {
        if (xyz.getX(k) <= 0 || xyz.getY(k) > 0.157) continue
        shoe.getVertexPosition(k, v).applyMatrix4(shoe.matrixWorld)
        // A turned instep touches off-axis. Measure against the ellipsoid,
        // including lateral expansion, rather than the boot's X bounds.
        v.sub(football.position).divide(football.scale)
        clearance = Math.min(clearance, v.length() - 0.11)
      }
      gaps.push(clearance)
    }
    return gaps
  })
  console.log(clearances)
  assert.ok(Math.abs(clearances[8]) < 0.00001)
  assert.ok(clearances.every((gap, i) => i === 8 || gap > 0))
  console.log('Skin and ball clearance at impact in mm', 1000 * clearances[8])
  const { touches, miss, repeatable } = await p.evaluate(async () => {
    const moduleUrl = (name) =>
      performance.getEntriesByType('resource').find((e) => e.name.includes('/src/' + name + '.ts')).name
    const { football } = await import(moduleUrl('equipment'))
    const { hits } = await import(moduleUrl('play'))
    const point = football.position.clone()
    function gap(id, t, foot) {
      window.draw(t, 0)
      const mesh = football.parent.getObjectByName('kit-' + id)
      const xyz = mesh.geometry.getAttribute('position')
      let nearest = Infinity
      for (let j = 0; j < xyz.count; j++) {
        if (foot && (xyz.getY(j) > 0.157 || Math.sign(xyz.getX(j)) !== foot)) continue
        mesh.getVertexPosition(j, point).applyMatrix4(mesh.matrixWorld)
        point.sub(football.position).divide(football.scale)
        nearest = Math.min(nearest, point.length() - 0.11)
      }
      return nearest
    }
    const touches = hits.filter((h) => h.id).map((h) => gap(h.id, h.t, -h.side))
    const miss = Math.min(...Array.from({ length: 41 }, (_, i) => gap(-1, 0.615 + i / 1000)))
    const frame = () => {
      window.film(18.8)
      return document.querySelector('canvas').toDataURL()
    }
    const first = frame()
    window.draw(1.47, 1)
    window.film(2.6)
    return { touches, miss, repeatable: first === frame() }
  })
  assert.ok(
    touches.every((x) => Math.abs(x) < 0.00001),
    JSON.stringify(touches),
  )
  assert.ok(miss > 0.01 && miss < 0.1, 'Keeper clearance ' + miss)
  assert.ok(repeatable, 'Frame differs after rewind')
  console.log(
    touches.length,
    'boot contacts verified. Closest glove clearance',
    miss,
    'm. Repeatable strike frame.',
  )
  assert.deepEqual(errors, [])
  console.log(
    'Film, orbit, reduced motion, autoplay, pause, arrows, camera keys, speeds, mute, scrub, replay, data panel and mobile selector passed',
  )
} finally {
  await b.close()
}

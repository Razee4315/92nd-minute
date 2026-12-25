// Exercise the production bundle under the app origin and CSP. Asset responses
// come from dist, so a missing file or any external request fails this test.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

const origin = 'http://tauri.localhost'
const { app } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.txt': 'text/plain',
}
const files = new Set(readdirSync('dist', { recursive: true }).map(f => f.replaceAll('\\','/')))
const browser = await chromium.launch({
  channel: 'chrome',
  args: gpu,
})
try {
  const p = await browser.newPage({
    hasTouch: true, viewport: {width: 844, height: 390}, reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(process.env.CI ? 90000 : 20000)
  const errors = []
  p.on('pageerror', e => errors.push(e.stack || e.message))
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
  await p.route('**/*', async route => {
    const url = new URL(route.request().url())
    const file = decodeURIComponent(url.pathname.slice(1)) || 'index.html'
    if (url.origin !== origin || !files.has(file)) {
      errors.push('Missing local asset ' + url.href)
      return route.abort()
    }
    return route.fulfill({
      path: join('dist',file),
      headers: {'Content-Security-Policy': app.security.csp},
      contentType: types[extname(file)] ?? 'application/octet-stream',
    })
  })
  await p.addInitScript(() => {
    // Android can deliver the current temperature before the module loads.
    if (location.search === '?break') window.__minuteThermal = { status: 3, level: 'severe' }
    // Android's embedded WebView can have storage denied or unavailable.
    if (location.search) Object.defineProperty(window,'localStorage',{
      get() { throw new DOMException('Disabled', 'SecurityError') },
    })
    window.pad = {
      connected: false, mapping: 'standard', axes: [0,0],
      buttons: Array.from({length:17}, () => ({pressed: false})),
    }
    Object.defineProperty(navigator,'getGamepads',{value: () => [window.pad]})
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--safe-left','38px')
      document.documentElement.style.setProperty('--safe-bottom','12px')
    })
  })
  const el = id => p.locator('#'+id)
  const visit = async (search = '') => {
    await p.goto(origin + '/' + search)
    await p.waitForFunction(() => !document.getElementById('boot') || document.querySelector('#boot button'))
    assert.deepEqual(errors, [])
    assert.equal(await el('boot').count(), 0, 'The game showed its loading error')
    await p.waitForFunction(() => typeof window.minuteBack === 'function')
  }
  const snapshot = async name => {
    if (process.env.REVIEW) await p.screenshot({path: '.capture/offline-'+name+'.png'})
  }
  const press = button => p.evaluate(async button => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    window.pad.connected = true
    window.pad.buttons[button].pressed = true
    await frame()
    await frame()
    window.pad.buttons[button].pressed = false
    await frame()
    await frame()
  }, button)
  const pause = async () => {
    await p.evaluate(() => window.dispatchEvent(new Event('minute-pause')))
    await el('resume').waitFor()
  }
  const back = () => p.evaluate(() => window.minuteBack())
  const checkTaps = async ids => {
    const covered = await p.evaluate(ids => ids.filter(id => {
      const node = document.getElementById(id)
      const r = node.getBoundingClientRect()
      return r.x < 37 || r.right > innerWidth + 1 || r.bottom > innerHeight - 11 ||
        !node.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2))
    }), ids)
    assert.deepEqual(covered, [], 'Touch targets must be reachable outside the cutout and gesture bar')
  }
  await visit()
  assert.equal(await back(), false)
  await press(0)
  await el('next').waitFor()
  await press(1)
  await el('playMatch').waitFor()
  await press(13)
  assert.ok(await p.evaluate(() => document.activeElement.matches('button,a')))
  await el('playMatch').tap()
  await el('next').tap()
  await el('start').tap()
  await el('pause').waitFor()
  await p.evaluate(() => window.pad.connected = false)
  await snapshot('match')
  assert.equal(await el('dash').count(), 0)
  await checkTaps(['stick','lob','pass','shoot','through','pause'])
  await pause()
  await el('toSettings').tap()
  await p.locator('#options a[href*="music"]').tap()
  const musicCredits = readFileSync('dist/music/CREDITS.txt', 'utf8')
  assert.match(musicCredits, /Balti/)
  await p.waitForFunction(expected => document.querySelector('#offlineCredits pre').textContent === expected, musicCredits)
  assert.equal(await back(), true)
  await el('offlineCredits').waitFor({state:'hidden'})
  assert.equal(await el('menu').isVisible(), true)
  for (const [id, name] of [['stickSide', 'Right thumb'], ['angle', 'Wide'], ['quality', 'Fast']])
    await p.locator(`#${id} + .segments`).getByText(name, { exact: true }).tap()
  // Back goes up one screen, then into the game.
  assert.equal(await back(), true)
  assert.equal(await el('pauseList').isVisible(), true)
  assert.equal(await back(), true)
  await el('menu').waitFor({state:'hidden'})
  await snapshot('right')
  await checkTaps(['stick','lob','pass','shoot','through','pause'])
  assert.ok((await el('stick').boundingBox()).x > (await el('pass').boundingBox()).x)
  await press(9)
  await el('resume').waitFor()
  await press(1)
  await el('menu').waitFor({state:'hidden'})
  await p.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    window.gpu = gl.getExtension('WEBGL_lose_context')
    window.gpu.loseContext()
  })
  await el('graphicsRecovery').waitFor()
  await p.evaluate(() => window.gpu.restoreContext())
  await el('graphicsRecovery').waitFor({state:'detached'})
  await el('resume').tap()
  await el('pass').tap()
  await p.waitForFunction(() => document.querySelector('#clock').textContent !== '00:00')
  await snapshot('restored')
  await visit()
  assert.equal(await el('angle').inputValue(), 'Wide')
  assert.equal(await el('stickSide').inputValue(), 'right')
  assert.equal(await el('quality').inputValue(), '0')
  await p.setViewportSize({width:568,height:320})
  for (const mode of ['kick','break']) {
    await visit('?'+mode)
    await snapshot(mode)
    if (mode === 'break') await el('start').tap()
    await checkTaps(mode === 'kick' ? ['shoot','pause'] : ['stick','pass','shoot','pause'])
    await pause()
    await snapshot(mode+'-paused')
    assert.equal(await back(), true)
    await el('menu').waitFor({state:'hidden'})
    assert.deepEqual(errors, [])
  }
  console.log('Offline production assets, CSP, cutouts, touch layout, gamepad, Back and suspend passed.')
} finally {
  await browser.close()
}

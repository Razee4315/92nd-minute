import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import './game.css'
import './match.css'
import { Vector3 as V } from 'three'
import { Match, neutral, formations, type Shape } from './match'
import { capture, cover, drawMatch, interpolate, type Frame, type Angle } from './matchView'
import { graphics, resize, screen } from './arena'
import { quality } from './lens'
import { controller } from './pad'
import * as audio from './gameAudio'

const main = document.createElement('main')
main.className = 'match'
document.body.append(main)
const $ = (id: string) => document.getElementById(id)!
const select = (id: string) => $(id) as HTMLSelectElement
const logo = '<div class="logo"><i></i><b>92<sup>ND</sup></b> MINUTE</div>'
const crest = (home: boolean) =>
  home
    ? '<svg class="badge" viewBox="0 0 46 54"><path fill="#142e7e" stroke="#fad44b" d="M3 4L23 1 43 4V28Q42 43 23 52Q4 43 3 28Z"/><path stroke="#e92951" stroke-width="7" d="M12 8V36M23 6V45M34 8V36"/><path fill="#ffd859" stroke="none" d="M6 14H40V27H6Z"/><path stroke="#11235e" stroke-width="3" d="M14 24V17L19 22 23 17V24 M28 17V24H34"/></svg>'
    : '<svg class="badge" viewBox="0 0 46 54"><path fill="white" stroke="#8bc4ff" d="M3 6L23 1 43 6V28Q42 44 23 52Q4 44 3 28Z"/><path fill="#223663" stroke="none" d="M6 28L38 8 41 18 10 39Z"/><path stroke="#d4a75a" stroke-width="3" d="M5 27L38 6 M10 41L42 20"/><path stroke="#193968" stroke-width="3" d="M11 20V10L20 15V8"/></svg>'
const clubs = ['Marina FC', 'Norte CF']
const icon = (d: string) => '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>'
const pair =
  crest(true) + '<strong>Marina FC</strong><em>VS</em>' + crest(false) + '<strong>Norte CF</strong>'
main.innerHTML = `
<header><div id="identity">${logo}</div>
 <div id="scorebug" hidden><b id="period">1H</b><time id="clock">00:00</time><span>MAR</span><strong id="scoreline">0 – 0</strong><span>NOR</span></div>
 <nav><div id="other"><a href="?kick">Free kicks</a><a href="?break">Counterattack</a><a href="?film">Film</a></div>
 <button id="view" aria-label="Change camera" hidden>${icon('M3 6h12v12H3zM15 10l6-3v10l-6-3Z')}</button>
 <button id="audio" aria-label="Toggle sound"></button>
 <button id="pause" aria-label="Pause match" hidden>${icon('M8 6v12m8-12v12')}</button></nav>
</header>
<section id="welcome">
 <div class="eyebrow"><i></i> Exhibition <b>11 v 11</b></div>
 <h1>Match <span>night</span></h1>
 <div class="fixture">${pair}</div>
 <div id="config">
  <label>Match length<select id="duration"><option value="2">2 minutes</option><option selected value="4">4 minutes</option><option value="6">6 minutes</option><option value="10">10 minutes</option><option value="90">90 minutes</option></select></label>
  <label>Difficulty<select id="difficulty"><option value="0">Rookie</option><option selected value="1">Regular</option><option value="2">Pro</option></select></label>
  <label>Formation<select id="formation"><option>4-3-3</option><option>4-4-2</option><option>3-5-2</option></select></label>
 </div>
 <div class="matchActions"><button class="gold" id="start">Kick off ${icon('M4 12H20 M13 5l7 7-7 7')}</button><button id="help">Controls</button></div>
 <p id="tag">You play as Marina FC <span>•</span> Single player</p>
</section>
<div id="onPitch" hidden>
 <section id="notice" hidden></section>
 <div id="marker"><b></b></div><div id="bull" hidden>⊕</div>
 <div id="strength" hidden><small></small><div class="meter"><i id="power"></i><em></em><b id="needle"></b></div></div>
 <div id="hud">
  <div id="who"><b></b><span></span><i></i></div>
  <div id="pitchMap"><svg viewBox="0 0 210 136"><path d="M1 1h208v134H1z M105 1v134M1 28h32v80H1 M209 28h-32v80h32 M1 50h11v36H1 M209 50h-11v36h11"/><circle cx="105" cy="68" r="18"/></svg>${'<i></i>'.repeat(23)}</div>
  <div id="shortcuts"></div>
 </div>
 <div id="stick"><i></i></div>
 <div id="touch"><button id="lob">Lob</button><button id="dash">Sprint</button><button id="pass">Pass</button><button class="gold" id="shoot">Shoot</button></div>
</div>
<div id="highlight" hidden><div><small></small><b></b></div><button id="skip">Skip ›</button></div>
<section id="summary" hidden>
 <h2></h2><div class="fixture">${crest(true)} Marina FC <strong id="finalScore"></strong> Norte CF ${crest(false)}</div>
 <p id="scorers"></p><div id="report"></div>
 <button id="halfTeam">Manage team</button>
 <div class="matchActions"><button class="gold" id="continue"></button><button id="again">Last goal</button><button id="exit">Menu</button></div>
</section>
<dialog id="menu"><div class="menuHead">${logo}<button id="close" aria-label="Close">×</button></div><h2 id="menuTitle">Controls</h2>
<div id="pauseStats"></div>
<button id="manage">Manage team</button>
<section id="teamSheet" hidden>
 <label>Formation<select id="shape"><option>4-3-3</option><option>4-4-2</option><option>3-5-2</option></select></label>
 <div id="lineup"></div>
 <label>Coming on<select id="reserve"></select></label>
 <button id="replace" class="gold"></button>
 <p id="changes" aria-live="polite"></p>
</section>
<dl><dt>Move</dt><dd>Arrow keys or left stick. Hold W or right trigger to sprint.</dd>
<dt>Pass</dt><dd>S passes to the white ring. A lobs and E plays into space. Aim with the arrows.</dd>
<dt>Shoot</dt><dd>Hold D or Space and aim up or down. Release in green. Tap Z or C to add curl.</dd>
<dt>Defend</dt><dd>S or Q switches players. Hold E to press. D tackles. A slides and can give away a foul.</dd>
<dt>Gamepad</dt><dd>Bottom button shoots, left passes, top lobs, right plays through. Bumpers curl.</dd>
<dt>View</dt><dd>V changes camera. R replays the last goal. Esc pauses.</dd></dl>
<div id="options"><label>Graphics<select id="quality"><option value="-1">Auto</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Performance</option></select></label>
<label>Camera<select id="angle"><option>Broadcast</option><option>Close</option><option>Wide</option></select></label>
<label>Stadium volume<input id="mix" type="range" min="0" max="100" value="80"></label>
<a href="https://github.com/hudl/open-data" target="_blank" rel="noopener">Film data <img src="./statsbomb.png" alt="StatsBomb" style="width:132px;background:white;padding:6px;border-radius:4px"></a>
<button id="quit">End match and return to menu</button></div>
<button class="gold" id="resume">Resume</button></dialog>`

const menu = $('menu') as HTMLDialogElement
const map = Array.from(document.querySelectorAll<HTMLElement>('#pitchMap i'))
const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)')
const held = new Set<string>()
let m = new Match(),
  home = true,
  summary = false,
  sprint = false,
  stickId = -1,
  sx = 0,
  sz = 0,
  axisX = 0,
  axisY = 0,
  padRun = false
let prev = performance.now(),
  clock = 0,
  slow = 0,
  lastPaint = 0,
  mode = -1,
  angle: Angle = 'Broadcast'
let frames: Frame[] = [],
  lastGoal: Frame[] = [],
  review = -1,
  reviewIndex = 0,
  reviewFromGoal = false
let toast = '',
  until = 0,
  previousTip = ''
const live = () => !home && !summary && !menu.open && review < 0 && m.live
const status = (text: string) => {
  toast = text
  until = clock + 1.35
}
function graphicsSetting() {
  mode = +select('quality').value
  graphics(mode < 0 ? 2 : mode)
  slow = 0
  localStorage.setItem('92.quality', String(mode))
}
select('quality').value = localStorage.getItem('92.quality') ?? '-1'
select('quality').onchange = graphicsSetting
graphicsSetting()
select('angle').onchange = () => {
  angle = select('angle').value as Angle
  status(angle + ' camera')
}
function changeCamera() {
  const el = select('angle')
  el.selectedIndex = (el.selectedIndex + 1) % 3
  angle = el.value as Angle
  status(angle + ' camera')
}
$('view').onclick = changeCamera
function sound() {
  $('audio').innerHTML = icon(
    'M3 9v6h4l5 4V5L7 9H3z ' + (audio.sound ? 'M16 8q4 4 0 8 M19 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6'),
  )
  $('audio').setAttribute('aria-pressed', String(audio.sound))
}
sound()
$('audio').onclick = () => {
  audio.toggle()
  sound()
}
const mix = $('mix') as HTMLInputElement
mix.value = String(audio.volume * 100)
mix.oninput = () => audio.setVolume(mix.valueAsNumber / 100)
function clear() {
  held.clear()
  sprint = padRun = false
  sx = sz = axisX = axisY = 0
  stickId = -1
  m.cancelInput()
  $('stick').firstElementChild!.removeAttribute('style')
}
function layout() {
  const watching = review >= 0 || m.phase === 'goal'
  $('welcome').hidden = $('identity').hidden = $('other').hidden = !home
  $('scorebug').hidden = home || summary
  $('view').hidden = home || summary || watching
  $('pause').hidden = home || summary
  $('onPitch').hidden = home || summary || watching
  $('highlight').hidden = home || summary || !watching
  $('summary').hidden = !summary
  main.dataset.scene = home ? 'menu' : summary ? 'summary' : watching ? 'goal' : 'play'
}
function toMenu() {
  clear()
  home = true
  summary = false
  review = -1
  lastGoal = []
  frames = []
  if (menu.open) menu.close()
  audio.intensity(0)
  layout()
}
function start() {
  clear()
  m = new Match(
    +select('duration').value,
    +select('difficulty').value,
    select('formation').value as Shape,
  )
  home = summary = false
  review = -1
  lastGoal = []
  frames = []
  previousTip = ''
  until = 0
  audio.enable()
  layout()
}
$('start').onclick = start
$('exit').onclick = $('quit').onclick = toMenu
function pause() {
  if (menu.open) return
  clear()
  $('pauseStats').textContent = home
    ? ''
    : clubs[0] + '   ' + m.stats[0].goals + '  –  ' + m.stats[1].goals + '   ' + clubs[1]
  $('quit').hidden = home
  $('resume').textContent = home ? 'Got it' : 'Resume'
  $('manage').hidden = home || !m.live || review >= 0
  teamScreen(false)
  menu.scrollTop = 0
  menu.showModal()
  audio.quiet(true)
}
let selected = 9
function teamScreen(show: boolean) {
  $('teamSheet').hidden = !show
  menu.querySelector('dl')!.hidden = $('options').hidden = show
  $('manage').textContent = show ? 'Controls and settings' : 'Manage team'
  $('menuTitle').textContent = show
    ? 'Marina FC'
    : home
      ? 'Controls'
      : summary
        ? 'Half time'
        : 'Paused'
  if (!show) return
  select('shape').value = m.shape
  selected = m.players.slice(1, 11).reduce((a, b) => (a.energy < b.energy ? a : b)).i
  teamSheet()
}
function teamSheet() {
  const team = m.players.slice(1, 11)
  const shape = formations[m.shape]
  const available = m.bench.filter((r) => ![...m.changes.values()].includes(r.number))
  $('lineup').replaceChildren(
    ...team.map((p) => {
      const [x] = shape[p.role]
      const band = (depth: number) => (depth < 26 ? 0 : depth < 40 ? 1 : 2)
      const row = team.filter((q) => band(shape[q.role][0]) === band(x))
      const el = document.createElement('button')
      el.style.left = ((row.indexOf(p) + 0.5) * 100) / row.length + '%'
      el.style.top = 85 - (x - 18) * 2.3 + '%'
      el.setAttribute('aria-pressed', String(p.i === selected))
      el.innerHTML =
        '<b>' + p.number + '</b>' + p.name + '<i style="width:' + 100 * p.energy + '%"></i>'
      el.setAttribute('aria-label', p.name + ', ' + Math.round(p.energy * 100) + '% stamina')
      el.onclick = () => {
        selected = p.i
        teamSheet()
        $('lineup')
          .querySelector<HTMLButtonElement>('[aria-pressed=true]')!
          .focus({ preventScroll: true })
      }
      return el
    }),
  )
  const choice = select('reserve').value
  select('reserve').replaceChildren(
    ...available.map((r) => new Option(r.number + '  ' + r.name, String(r.number))),
  )
  if (available.some((r) => String(r.number) === choice)) select('reserve').value = choice
  const queued = m.changes.has(selected)
  $('reserve').parentElement!.hidden = !available.length || queued
  $('replace').hidden = !available.length && !queued
  $('replace').textContent = queued
    ? 'Cancel change for ' + m.players[selected].name
    : 'Replace ' + m.players[selected].name
  const pending = [...m.changes].map(
    ([i, n]) => m.players[i].name + ' → ' + m.bench.find((r) => r.number === n)!.name,
  )
  $('changes').textContent = pending.length
    ? 'Next stoppage · ' + pending.join(' · ')
    : !available.length
      ? 'All five substitutes used'
      : m.phase === 'play'
        ? 'Select a player. Changes take effect at the next stoppage.'
        : 'Select a player. Substitutions take effect immediately.'
}
$('replace').onclick = () => {
  if (!m.changes.delete(selected)) m.substitute(selected, +select('reserve').value)
  teamSheet()
}
select('shape').onchange = () => {
  m.shape = select('shape').value as Shape
  teamSheet()
}
$('manage').onclick = () => teamScreen(!!$('teamSheet').hidden)
$('halfTeam').onclick = () => {
  pause()
  $('manage').hidden = false
  $('resume').textContent = 'Back to half time'
  teamScreen(true)
}
$('pause').onclick = $('help').onclick = pause
$('resume').onclick = $('close').onclick = () => menu.close()
menu.onclose = () => {
  prev = performance.now()
  audio.quiet(document.hidden)
}
function report() {
  summary = true
  clear()
  layout()
  audio.intensity(0.08)
  const [a, b] = m.stats
  $('summary').querySelector('h2')!.textContent =
    m.half === 1
      ? 'Half time'
      : a.goals > b.goals
        ? 'Victory'
        : a.goals === b.goals
          ? 'Draw'
          : 'Defeat'
  $('finalScore').textContent = a.goals + ' – ' + b.goals
  $('scorers').textContent = m.scoreLog.map((g) => g.name + ' ' + g.minute + '′').join('   ·   ')
  const share = Math.round((a.seconds / Math.max(1, a.seconds + b.seconds)) * 100)
  $('report').innerHTML = [
    [share + '%', 'Possession', 100 - share + '%'],
    [a.shots, 'Shots', b.shots],
    [a.target, 'On target', b.target],
    [a.completed + ' / ' + a.passes, 'Passes', b.completed + ' / ' + b.passes],
    [a.saves, 'Saves', b.saves],
    [a.corners, 'Corners', b.corners],
    [a.fouls, 'Fouls', b.fouls],
    [a.offsides, 'Offsides', b.offsides],
  ]
    .map(([x, s, y]) => '<div><b>' + x + '</b>' + s + '<b>' + y + '</b></div>')
    .join('')
  $('continue').textContent = m.half === 1 ? 'Second half' : 'Rematch'
  $('halfTeam').hidden = m.half !== 1
  $('again').hidden = lastGoal.length < 2
}
function proceed() {
  if (m.phase === 'interval') {
    m.secondHalf()
    frames = []
    summary = false
    layout()
  } else start()
}
$('continue').onclick = proceed
function replay(fromGoal = false) {
  if (lastGoal.length < 2 || review >= 0 || home || menu.open) return
  clear()
  reviewIndex = 0
  review = lastGoal[0].time
  reviewFromGoal = fromGoal
  audio.intensity(0.18)
  summary = false
  layout()
  $('highlight').querySelector('small')!.textContent = 'Instant replay'
  $('highlight').querySelector('b')!.textContent = '0.55×'
}
function skip() {
  const advance = review < 0 || reviewFromGoal
  review = -1
  reviewFromGoal = false
  if (advance && m.phase === 'goal') {
    m.resumeGoal()
    frames = []
  }
  if (m.phase === 'full' || m.phase === 'interval') report()
  else layout()
}
$('skip').onclick = skip
$('again').onclick = () => replay()
function input() {
  return {
    x: Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft')) + sx + axisX,
    z: Number(held.has('ArrowDown')) - Number(held.has('ArrowUp')) + sz + axisY,
    sprint: sprint || padRun || held.has('KeyW') || held.has('ShiftLeft'),
    press: held.has('KeyE') || sprint,
  }
}
function action(k: string) {
  if (menu.open) return
  if (k === 'Escape' || k === 'KeyP') {
    if (!summary) pause()
    return
  }
  if (k === 'KeyR' && !home) {
    replay(m.phase === 'goal')
    return
  }
  if (k === 'Enter' || k === 'Space') {
    if (home) {
      start()
      return
    }
    if (summary) {
      proceed()
      return
    }
    if (review >= 0 || m.phase === 'goal') {
      skip()
      return
    }
  }
  if (!live()) return
  if (k === 'KeyV') changeCamera()
  if (k === 'KeyQ') m.switchPlayer()
  if (k === 'KeyZ' || k === 'KeyC') {
    const sign = k === 'KeyZ' ? -1 : 1
    m.spin = m.spin === sign ? 0 : sign
    status(m.spin === 0 ? 'Straight' : m.spin === -1 ? 'Curl up' : 'Curl down')
  }
  if (k === 'KeyS' || k === 'Enter') m.press('pass', input())
  if (k === 'KeyA') m.press('lob', input())
  if (k === 'KeyE' && (m.holder?.team === 0 || m.receiving)) m.press('through', input())
  if (k === 'KeyD' || k === 'Space') m.press('shot', input())
}
window.onkeydown = (e) => {
  if (menu.open || e.ctrlKey || e.metaKey || e.altKey) return
  if ((home || summary) && e.target instanceof HTMLSelectElement) return
  if (
    (home || summary) &&
    e.target instanceof HTMLButtonElement &&
    ['Space', 'Enter'].includes(e.code)
  )
    return
  if (e.code === 'Escape' || e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Enter')
    e.preventDefault()
  if (e.repeat) return
  held.add(e.code)
  action(e.code)
}
window.onkeyup = (e) => {
  held.delete(e.code)
  if (live() && (e.code === 'KeyD' || e.code === 'Space')) m.release()
}
window.onblur = clear
document.onvisibilitychange = () => {
  if (document.hidden && !home && !summary) pause()
  audio.quiet(document.hidden || menu.open)
}
document.oncontextmenu = (e) => e.preventDefault()
window.onresize = resize
const stick = $('stick')
function steer(e: PointerEvent) {
  if (e.pointerId !== stickId) return
  const rect = stick.getBoundingClientRect(),
    x = e.clientX - rect.left - rect.width / 2,
    y = e.clientY - rect.top - rect.height / 2,
    r = rect.width * 0.35
  const scale = Math.max(r, Math.hypot(x, y))
  sx = x / scale
  sz = y / scale
  ;(stick.firstElementChild as HTMLElement).style.transform =
    'translate(' + sx * r + 'px,' + sz * r + 'px)'
}
stick.onpointerdown = (e) => {
  stickId = e.pointerId
  stick.setPointerCapture(e.pointerId)
  steer(e)
}
stick.onpointermove = steer
stick.onlostpointercapture = () => {
  sx = sz = 0
  stickId = -1
  stick.firstElementChild!.removeAttribute('style')
}
for (const [id, key] of [
  ['shoot', 'KeyD'],
  ['pass', 'KeyS'],
  ['lob', 'KeyA'],
  ['dash', 'KeyW'],
]) {
  const el = $(id)
  el.onpointerdown = (e) => {
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    if (id === 'dash') sprint = true
    else action(key)
  }
  el.onpointerup = () => {
    if (id === 'shoot') m.release()
  }
  el.onlostpointercapture = () => {
    if (id === 'dash') sprint = false
    if (id === 'shoot') m.charge = -1
  }
}

function hud(point: { x: number; y: number }) {
  $('period').textContent = m.half + 'H'
  const mm = Math.floor(m.clock / 60),
    ss = Math.floor(m.clock % 60)
  $('clock').textContent = String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0')
  $('scoreline').textContent = m.stats[0].goals + ' – ' + m.stats[1].goals
  if (!m.live) return
  const p = m.active
  $('marker').style.transform =
    'translate(' + point.x + 'px,' + point.y + 'px) translate(-50%,-100%)'
  $('marker').hidden = point.x < 0 || point.x > innerWidth
  $('who').querySelector('b')!.textContent = String(p.number)
  $('who').querySelector('span')!.textContent = p.name
  $('who').querySelector('i')!.style.width = p.energy * 100 + '%'
  const offence = m.possession === 0
  const tip = offence
    ? 'W Sprint|S Pass|A Lob|E Through|D Shoot'
    : 'Q Switch|E Press|D Tackle|A Slide'
  if (tip !== previousTip) {
    previousTip = tip
    $('shortcuts').innerHTML = tip
      .split('|')
      .map((t) => '<span><kbd>' + t[0] + '</kbd>' + t.slice(1) + '</span>')
      .join('')
    $('pass').textContent = offence ? 'Pass' : 'Switch'
    $('shoot').textContent = offence ? 'Shoot' : 'Tackle'
    $('dash').textContent = offence ? 'Sprint' : 'Press'
    $('lob').textContent = offence ? 'Lob' : 'Slide'
  }
  for (const [i, dot] of map.entries()) {
    const pos = i === 22 ? m.ball.p : m.players[i].pos
    dot.style.left = pos.x / 1.05 + '%'
    dot.style.top = 50 + pos.z / 0.68 + '%'
    dot.classList.toggle('selected', i === m.control)
  }
  const restart = m.phase === 'restart'
  const note = restart
    ? (m.reason ? m.reason + '  ·  ' : '') +
      m.restart +
      '  ·  ' +
      clubs[m.possession] +
      (offence ? (m.restart === 'Penalty' ? '   /   Hold shoot' : '   /   Pass to play') : '')
    : clock < until
      ? toast
      : ''
  $('notice').hidden = !note
  $('notice').textContent = note
  const aiming = m.charge >= 0
  $('strength').hidden = $('bull').hidden = !aiming
  if (aiming) {
    const to = screen(new V(m.dir(0) === 1 ? 105 : 0, 0.26 + m.power * 1.47, m.aim))
    const x = Math.min(innerWidth - 25, Math.max(25, to.x)),
      y = Math.max(85, Math.min(innerHeight - 95, to.y))
    $('bull').style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)'
    $('strength').querySelector('small')!.textContent =
      (m.aim < -0.65 ? 'Far side' : m.aim > 0.65 ? 'Near side' : 'Centre') +
      '   ' +
      Math.round(100 * m.power) +
      '%'
    $('power').style.width = $('needle').style.left = 100 * m.power + '%'
  }
}
function sounds() {
  const d = Math.min(m.ball.p.x, 105 - m.ball.p.x)
  audio.intensity(m.phase === 'goal' ? 1 : Math.max(0.02, 0.75 - d / 34), m.ball.p.x / 73 - 0.72)
  for (const k of m.tickSounds) {
    if (k === 'post' || k === 'goal') audio.outcome(k === 'goal', k === 'post')
    else if (k === 'half' || k === 'end' || k === 'whistle')
      audio.whistle(k === 'end' ? 3 : k === 'half' ? 2 : 1)
    else audio[k]()
  }
  m.tickSounds.length = 0
}
function play(dt: number) {
  const before = m.phase,
    keys = input()
  for (let left = dt; left > 0; left -= 1 / 90) m.tick(Math.min(1 / 90, left), keys)
  sounds()
  if (before !== m.phase) {
    if (m.phase === 'interval' || m.phase === 'full') {
      report()
      return
    }
    if (m.phase === 'goal') {
      clear()
      layout()
      const row = m.scoreLog.at(-1)!
      $('highlight').querySelector('small')!.textContent = clubs[row.team] + '   /   Goal!'
      $('highlight').querySelector('b')!.textContent = row.name + '   ' + row.minute + '′'
    }
  }
  if (m.phase === 'restart') frames = []
  const s = capture(m)
  if (m.phase === 'play' || (m.phase === 'goal' && m.timer < 0.52)) {
    if (!frames.length || s.time - frames.at(-1)!.time > 1 / 50) frames.push(s)
    while (frames.length && frames[0].time < s.time - 5) frames.shift()
    if (m.phase === 'goal') lastGoal = frames.slice()
  }
  hud(drawMatch(m, s, angle, keys))
  if (m.phase === 'goal' && m.timer > 3.12) {
    if (prefersReduced.matches || lastGoal.length < 2) skip()
    else replay(true)
  }
}
function tick(now: number) {
  const dt = Math.min(0.095, Math.max(0, (now - prev) / 1000))
  prev = now
  const pad = controller()
  if (pad.press(9)) menu.open ? menu.close() : !summary && pause()
  if (!menu.open && !document.hidden) {
    clock += dt
    axisX = pad.right
    axisY = -pad.forward
    padRun = pad.sprint
    if (pad.press(0))
      action(home || summary || m.phase === 'goal' || review >= 0 ? 'Enter' : 'KeyD')
    if (pad.release(0) && live()) m.release()
    if (pad.press(2)) action('KeyS')
    if (pad.press(3)) action('KeyA')
    if (pad.press(1)) {
      held.add('KeyE')
      action('KeyE')
    }
    if (pad.release(1)) held.delete('KeyE')
    if (pad.press(4)) action('KeyZ')
    if (pad.press(5)) action('KeyC')
    if (home) {
      if (now - lastPaint > 55) {
        cover(clock)
        lastPaint = now
      }
    } else if (review >= 0) {
      review += dt * 0.55
      while (reviewIndex < lastGoal.length - 2 && lastGoal[reviewIndex + 1].time < review) {
        const a = lastGoal[reviewIndex++],
          b = lastGoal[reviewIndex]
        if (a.owner >= 0 && b.owner < 0) {
          if (b.shot) audio.kick()
          else audio.pass()
        }
        if (a.goal < 0 && b.goal >= 0) audio.intensity(0.85)
      }
      if (review >= lastGoal.at(-1)!.time) skip()
      else
        drawMatch(
          m,
          interpolate(lastGoal[reviewIndex], lastGoal[reviewIndex + 1], review),
          angle,
          neutral,
          true,
        )
    } else if (!summary) {
      if (mode < 0 && quality > 0) {
        slow = Math.max(0, slow + (dt > 0.033 ? 1 : -0.45))
        if (slow > 19) {
          graphics(quality - 1)
          slow = 0
        }
      }
      play(dt)
    }
  }
  requestAnimationFrame(tick)
}
layout()
await document.fonts.ready
cover(0)
requestAnimationFrame(tick)

import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import './game.css'
import './match.css'
import './broadcast.css'
import { sweet } from './freekick'
import { fixture } from './fixture'
import { lobby, backButton, menuTools, lobbyControls } from './lobby'
import './lobby.css'
import { Vector3 as V } from 'three'
import { Match, neutral, booking, formations, type Shape } from './match'
import type { Frame, Angle } from './matchView'
import { controller } from './pad'
import * as audio from './gameAudio'

const main = document.createElement('main')
main.className = 'match'
document.body.append(main)
const $ = (id: string) => document.getElementById(id)!
const select = (id: string) => $(id) as HTMLSelectElement
const logo = '<div class="logo"><i></i><b>92<sup>ND</sup></b> MINUTE</div>'
const icon = (d: string) => '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>'
main.innerHTML = `
<header>${backButton}<div id="identity">${logo}</div>
 <div id="scorebug" hidden><b id="period">1H</b><time id="clock">00:00</time><span>MAR</span><strong id="scoreline">0 – 0</strong><span>NOR</span></div>
 <nav>${menuTools}
 <button id="view" aria-label="Change camera" hidden>${icon('M3 6h12v12H3zM15 10l6-3v10l-6-3Z')}</button>
 <button id="audio" aria-label="Toggle sound"></button>
 <button id="pause" aria-label="Pause match" hidden>${icon('M8 6v12m8-12v12')}</button></nav>
</header>
${lobby}
<div id="onPitch" hidden>
 <section id="notice" hidden></section>
 <div id="marker"><svg viewBox="-2 -2 28 28"><path d="M12 1l3.3 7.1L23 9l-5.7 5.4 1.5 7.6L12 18.2 5.2 22l1.5-7.6L1 9l7.7-.9Z"/></svg></div><div id="bull" hidden>⊕</div>
 <div id="strength" hidden><small></small><div class="meter"><i id="power"></i><em></em><b id="needle"></b></div></div>
 <div id="hud">
  <div id="who"><b></b><span></span><i></i></div>
  <div id="pitchMap"><svg viewBox="0 0 210 136"><path d="M1 1h208v134H1z M105 1v134M1 28h32v80H1 M209 28h-32v80h32 M1 50h11v36H1 M209 50h-11v36h11"/><circle cx="105" cy="68" r="18"/></svg>${'<i></i>'.repeat(23)}</div>
  <div id="shortcuts"></div>
 </div>
 <div id="stick"><i></i></div>
 <div id="touch"><button id="through">Through</button><button id="lob">Lob</button><button id="dash">Sprint</button><button id="pass">Pass</button><button class="gold" id="shoot">Shoot</button></div>
</div>
<div id="formationBoard" hidden></div>
<div id="highlight" hidden><div><small></small><b></b></div><button id="skip">Skip ›</button></div>
<section id="summary" hidden>
 <h2></h2><div class="fixture"></div>
 <p id="scorers"></p><div id="report"></div>
 <button id="halfTeam">Manage team</button>
 <div class="matchActions"><button class="gold" id="continue"></button><button id="again">Last goal</button><button id="exit">Menu</button></div>
</section>
<dialog id="menu"><div class="menuHead">${logo}<button id="close" aria-label="Close">×</button></div>
<div class="menuBody"><h2 id="menuTitle">Controls</h2>
<div id="pauseStats"></div>
<button id="manage">Manage team</button>
<section id="teamSheet" hidden>
 <label>Formation<select id="shape"><option>4-3-3</option><option>4-4-2</option><option>3-5-2</option></select></label>
 <div id="lineup"></div>
 <label>Coming on<select id="reserve"></select></label>
 <button id="replace" class="gold"></button>
 <p id="changes" aria-live="polite"></p>
</section>
<dl><dt>Touch</dt><dd>Drag the stick to move or aim. Hold Sprint while running. Hold Shoot and release in green for a Star Strike. Slide your shooting thumb up or down to add curl.</dd>
<dt>Restarts</dt><dd>Pass for a short throw or corner. Lob for a long throw or cross. Aim and hold Shoot for penalties and direct free kicks.</dd>
<dt>Keeper</dt><dd>Keepers save and distribute automatically. Pass back to take control at their feet.</dd>
<dt>Move</dt><dd>Arrow keys or left stick. Hold W or right trigger to sprint.</dd>
<dt>Pass</dt><dd>S passes to the white ring. A lobs and E plays into space. Aim with the arrows.</dd>
<dt>Shoot</dt><dd>Hold D or Space and aim up or down. Release in green. Tap Z or C to add curl.</dd>
<dt>Defend</dt><dd>S or Q switches players. Hold E to press. D tackles. A slides and can give away a foul.</dd>
<dt>Gamepad</dt><dd>Bottom button shoots, left passes, top lobs, right plays through. Bumpers curl.</dd>
<dt>View</dt><dd>V changes camera. R replays the last goal. Esc pauses.</dd></dl>
<div id="options"><label>Graphics<select id="quality"><option value="-1">Auto</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Performance</option></select></label>
<label>Camera<select id="angle"><option>Broadcast</option><option>Close</option><option>Wide</option></select></label>
<label>Stadium volume<input id="mix" type="range" min="0" max="100" value="80"></label>
<a href="https://github.com/hudl/open-data" target="_blank" rel="noopener">Film data <img src="./statsbomb.png" alt="StatsBomb" style="width:132px;background:white;padding:6px;border-radius:4px"></a>
<a href="./music/CREDITS.txt" target="_blank" rel="noopener">Music by Scott Buckley · CC BY 4.0</a><a href="./audio/CREDITS.txt" target="_blank" rel="noopener">Match sound credits</a><button id="quit">End match and return to menu</button></div></div>
<div class="menuFoot"><button class="gold" id="resume">Resume</button></div></dialog>`

const setup = fixture(main)
let pitch: typeof import('./pitch')
let loading: Promise<void> | undefined
let starting = false
function prepare() {
  if (!loading)
    loading = import('./pitch')
      .then((module) => {
        pitch = module
        graphicsSetting()
        window.onresize = pitch.resize
        audio.prepareMatch(!prefersReduced.matches)
      })
      .catch((error) => {
        console.error(error)
        $('loadPitch').hidden = false
        $('loadPitch').innerHTML =
          'Unable to load 3D. Check WebGL and your connection. <button>Reload</button>'
        $('loadPitch').querySelector('button')!.onclick = () => location.reload()
      })
  return loading
}
const flow = lobbyControls(main, setup, prepare)
let clubs = setup.clubs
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
  mode = -1,
  angle: Angle = 'Broadcast'
let frames: Frame[] = [],
  lastGoal: Frame[] = [],
  review = -1,
  reviewIndex = 0,
  reviewFromGoal = false,
  clip: Frame[] = [],
  intro = -1
let toast = '',
  until = 0,
  previousTip = ''
const live = () => intro < 0 && !home && !summary && !menu.open && review < 0 && m.live
const status = (text: string) => {
  toast = text
  until = clock + 1.35
}
function graphicsSetting() {
  mode = +select('quality').value
  const phone = matchMedia('(any-pointer: coarse)').matches || innerWidth < 760
  const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const limited = navigator.hardwareConcurrency <= 4 || (ram !== undefined && ram <= 4)
  pitch?.graphics(mode < 0 ? (limited ? 0 : phone ? 1 : 2) : mode)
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
  const watching = intro >= 0 || review >= 0 || m.phase === 'goal' || !!m.incident
  $('formationBoard').hidden = intro < 0 || intro < pitch.lineupTime
  $('skip').hidden = !!m.incident && review < 0
  $('highlight').removeAttribute('data-card')
  $('lobby').hidden = $('expand').hidden = $('help').hidden = !home
  $('expand').hidden ||= !document.fullscreenEnabled
  $('identity').hidden = !home || flow.page !== 0
  $('back').hidden = !home || flow.page === 0
  $('scorebug').hidden = home || summary || intro >= 0
  $('view').hidden = home || summary || watching
  $('pause').hidden = home || summary
  $('onPitch').hidden = home || summary || watching
  $('highlight').hidden = home || summary || !watching
  $('summary').hidden = !summary
  audio.scene(
    home
      ? 'menu'
      : summary
        ? 'summary'
        : intro >= 0
          ? intro >= pitch.lineupTime
            ? 'lineup'
            : 'walkout'
          : review >= 0
            ? 'replay'
            : m.incident
              ? 'foul'
              : m.phase === 'goal'
                ? 'goal'
                : 'match',
  )
  main.dataset.scene = home ? 'menu' : summary ? 'summary' : watching ? 'goal' : 'play'
}
function toMenu() {
  clear()
  home = true
  intro = -1
  clip = []
  summary = false
  review = -1
  lastGoal = []
  frames = []
  if (menu.open) closeMenu()
  audio.intensity(0)
  flow.open(0)
  layout()
}
async function start() {
  if (starting) return
  starting = true
  audio.enable()
  if (!pitch) {
    $('loadPitch').hidden = false
    await prepare()
    if (!pitch) return
    $('loadPitch').hidden = true
  }
  starting = false
  pitch.setKits(...setup.kits)
  clear()
  clubs = setup.clubs
  m = new Match(
    +select('duration').value,
    +select('difficulty').value,
    flow.shape,
    false,
    setup.away,
    Math.random() * Math.PI * 2,
  )
  setup.setRoster(m, flow.order)
  home = summary = false
  review = -1
  lastGoal = []
  frames = []
  previousTip = ''
  until = 0
  intro = prefersReduced.matches ? -1 : 0
  clip = []
  $('formationBoard').innerHTML = setup.lineup(m)
  caption('Match night', setup.title)
  prev = performance.now()
  layout()
}
$('start').onclick = start
main.addEventListener(
  'click',
  (e) => {
    if (!home || menu.open || !(e.target instanceof Element)) return
    const control = e.target.closest('button,a')
    if (!control || control.id === 'audio') return
    audio.enable()
    audio.select(control.classList.contains('primary'))
  },
  true,
)
$('exit').onclick = $('quit').onclick = toMenu
function pause() {
  if (menu.open) return
  clear()
  $('pauseStats').textContent = home
    ? ''
    : clubs[0] + '   ' + m.stats[0].goals + '  –  ' + m.stats[1].goals + '   ' + clubs[1]
  $('quit').hidden = home
  $('resume').textContent = home ? 'Got it' : 'Resume'
  $('manage').hidden = intro >= 0 || home || !m.live || review >= 0
  teamScreen(false)
  menu.querySelector('.menuBody')!.scrollTop = 0
  menu.showModal()
  audio.quiet(true)
}
let selected = 9
function teamScreen(show: boolean) {
  $('teamSheet').hidden = !show
  menu.querySelector('dl')!.hidden = $('options').hidden = show
  $('manage').textContent = show ? 'Controls and settings' : 'Manage team'
  $('menuTitle').textContent = show
    ? clubs[0]
    : home
      ? 'Controls'
      : summary
        ? 'Half time'
        : 'Paused'
  if (!show) return
  select('shape').value = m.shape
  selected = m.players
    .slice(1, 11)
    .filter((p) => !p.sentOff)
    .reduce((a, b) => (a.energy < b.energy ? a : b)).i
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
      el.disabled = p.sentOff
      if (p.sentOff || p.yellows) el.dataset.booked = p.sentOff ? 'red' : 'yellow'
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
function closeMenu() {
  audio.quiet(document.hidden)
  menu.close()
}
$('resume').onclick = $('close').onclick = closeMenu
menu.oncancel = () => audio.quiet(document.hidden)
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
  $('finalScore').textContent = score()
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
    [a.yellows + ' / ' + a.reds, 'Yellow / red', b.yellows + ' / ' + b.reds],
    [a.offsides, 'Offsides', b.offsides],
  ]
    .map(
      ([x, s, y]) =>
        '<div><b>' + (m.away ? y : x) + '</b>' + s + '<b>' + (m.away ? x : y) + '</b></div>',
    )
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
function caption(label: string, text: string) {
  setText($('highlight').querySelector('small')!, label)
  setText($('highlight').querySelector('b')!, text)
}
function replay(fromGoal = false, corner?: Frame[]) {
  if (review >= 0 || home || menu.open || intro >= 0 || m.incident) return
  clip = corner ?? lastGoal
  if (clip.length < 2) return
  clear()
  reviewIndex = 0
  review = clip[0].time
  reviewFromGoal = fromGoal
  audio.intensity(0.18)
  summary = false
  layout()
  caption(corner ? 'Corner replay' : 'Instant replay', corner ? clubs[m.possession] : '0.55×')
}
function skip() {
  if (intro >= 0) {
    intro = -1
    clear()
    layout()
    return
  }
  clip = []
  const advance = review < 0 || reviewFromGoal
  review = -1
  reviewFromGoal = false
  if (advance && m.phase === 'goal') {
    m.resumeGoal()
    sounds()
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
  if (menu.open || starting) return
  if (home && k === 'Escape' && flow.page) {
    flow.open(flow.page - 1)
    return
  }
  if (home && k.startsWith('Arrow')) {
    flow.navigate(k === 'ArrowUp' || k === 'ArrowLeft' ? -1 : 1)
    return
  }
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
      flow.advance()
      return
    }
    if (summary) {
      proceed()
      return
    }
    if (intro >= 0 || review >= 0 || m.phase === 'goal') {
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
    (e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) &&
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
  ['through', 'KeyE'],
  ['dash', 'KeyW'],
]) {
  const el = $(id)
  let pressY = 0
  el.onpointerdown = (e) => {
    e.preventDefault()
    if (!live()) return
    el.setPointerCapture(e.pointerId)
    pressY = e.clientY
    if (id === 'dash') sprint = true
    else action(key)
  }
  if (id === 'shoot') {
    el.onpointermove = (e) => {
      if (m.charge < 0 || !el.hasPointerCapture(e.pointerId)) return
      const dy = e.clientY - pressY
      m.spin = Math.abs(dy) > 25 ? Math.sign(dy) : 0
    }
  }
  el.onpointerup = () => {
    if (id === 'shoot') m.release()
  }
  el.onlostpointercapture = () => {
    if (id === 'dash') sprint = false
    if (id === 'shoot') m.charge = -1
  }
}

function score() {
  const first = Number(m.away)
  return m.stats[first].goals + ' – ' + m.stats[1 - first].goals
}
let nextMap = 0
function setText(node: Element, value: string) {
  if (node.textContent !== value) node.textContent = value
}
function hud(point: { x: number; y: number }) {
  setText($('period'), m.half + 'H')
  const mm = Math.floor(m.clock / 60),
    ss = Math.floor(m.clock % 60)
  setText($('clock'), String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0'))
  setText($('scoreline'), score())
  if (!m.live) return
  const p = m.active
  $('marker').style.transform =
    'translate(' + point.x + 'px,' + point.y + 'px) translate(-50%,-100%)'
  $('marker').hidden = point.x < 0 || point.x > innerWidth
  setText($('who').querySelector('b')!, String(p.number))
  setText($('who').querySelector('span')!, p.name)
  $('who').querySelector('i')!.style.width = p.energy * 100 + '%'
  const offence = m.possession === 0
  const throwing = m.phase === 'restart' && m.restart === 'Throw-in' && offence
  const tip = throwing
    ? 'S Throw|A Long throw'
    : offence
      ? 'W Sprint|S Pass|A Lob|E Through|D Shoot'
      : 'Q Switch|E Press|D Tackle|A Slide'
  if (tip !== previousTip) {
    previousTip = tip
    $('shortcuts').innerHTML = tip
      .split('|')
      .map((t) => '<span><kbd>' + t[0] + '</kbd>' + t.slice(1) + '</span>')
      .join('')
    $('through').hidden = !offence || throwing
    $('lob').hidden = $('dash').hidden = throwing
    $('pass').textContent = throwing ? 'Throw' : offence ? 'Pass' : 'Switch'
    $('shoot').textContent = throwing ? 'Long' : offence ? 'Shoot' : 'Tackle'
    $('dash').textContent = offence ? 'Sprint' : 'Press'
    $('lob').textContent = offence ? 'Lob' : 'Slide'
  }
  if (clock >= nextMap) {
    nextMap = clock + 1 / 20
    for (const [i, dot] of map.entries()) {
      dot.hidden = i !== 22 && m.players[i].sentOff
      const pos = i === 22 ? m.ball.p : m.players[i].pos
      dot.style.left = pos.x / 1.05 + '%'
      dot.style.top = 50 + pos.z / 0.68 + '%'
      dot.classList.toggle('selected', i === m.control)
    }
  }
  const restart = m.phase === 'restart'
  const instruction = throwing
    ? 'Aim and throw'
    : m.restart === 'Penalty'
      ? 'Hold shoot'
      : m.restart === 'Corner'
        ? 'Pass or lob'
        : m.restart === 'Free kick'
          ? 'Pass or shoot'
          : 'Pass to play'
  const note = m.keeperAI
    ? clubs[m.possession] + '  ·  Keeper distributing'
    : restart
      ? (m.reason ? m.reason + '  ·  ' : '') +
        m.restart +
        '  ·  ' +
        clubs[m.possession] +
        (offence ? '   /   ' + instruction : '')
      : clock < until
        ? toast
        : ''
  $('notice').classList.toggle('keeper',m.keeperAI)
  $('notice').hidden = !note
  setText($('notice'), note)
  const aiming = m.charge >= 0
  $('marker').classList.toggle('hot', aiming && sweet(m.power))
  $('strength').hidden = $('bull').hidden = !aiming
  if (aiming) {
    const to = pitch.screen(new V(m.dir(0) === 1 ? 105 : 0, 0.26 + m.power * 1.47, m.aim))
    const x = Math.min(innerWidth - 25, Math.max(25, to.x)),
      y = Math.max(85, Math.min(innerHeight - 95, to.y))
    $('bull').style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)'
    $('strength').querySelector('small')!.textContent =
      (m.aim < -0.65 ? 'Far side' : m.aim > 0.65 ? 'Near side' : 'Centre') +
      '   ' +
      Math.round(100 * m.power) +
      '%' +
      (m.spin ? (m.spin < 0 ? '  ↶' : '  ↷') : '')
    $('power').style.width = $('needle').style.left = 100 * m.power + '%'
  }
}
function sounds() {
  const d = Math.min(m.ball.p.x, 105 - m.ball.p.x)
  const calm = m.holder?.role === 0 || (m.phase === 'restart' && m.restart === 'Goal kick')
  audio.intensity(
    m.phase === 'goal' ? 1 : calm ? 0.06 : Math.max(0.02, 0.75 - d / 34),
    m.ball.p.x / 73 - 0.72,
  )
  for (const k of m.tickSounds) {
    if (k === 'post' || k === 'goal') audio.outcome(k === 'goal', k === 'post')
    else if (k === 'half' || k === 'end' || k === 'whistle')
      audio.whistle(k === 'end' ? 3 : k === 'half' ? 2 : 1)
    else if (k === 'kick' || k === 'pass') audio[k](m.ball.v.length())
    else audio[k]()
  }
  m.tickSounds.length = 0
}
let spareFrame: Frame | undefined
function play(dt: number) {
  const before = m.phase,
    incident = m.incident,
    keys = input()
  for (let left = dt; left > 0; left -= 1 / 90) m.tick(Math.min(1 / 90, left), keys)
  if (m.incident !== incident) {
    clear()
    layout()
  }
  if (m.incident) {
    const { offender, card, age } = m.incident
    const booked = m.players[offender]
    const shown = age >= booking.first && card
    const red = card === 'red' || (card === 'second' && age >= booking.red)
    if (shown) $('highlight').dataset.card = red ? 'red' : 'yellow'
    caption(
      shown
        ? (red ? 'Sent off' : card === 'second' ? 'Second yellow' : 'Yellow card') +
            '  /  ' +
            m.restart
        : m.reason,
      clubs[booked.team] + '  ·  ' + booked.name,
    )
  }
  sounds()
  if (before !== m.phase) {
    if (m.phase === 'interval' || m.phase === 'full') {
      report()
      return
    }
    if (
      m.phase === 'restart' &&
      m.restart === 'Corner' &&
      !prefersReduced.matches &&
      frames.length > 1
    ) {
      const corner = frames.filter((f) => f.time > m.time - 2.6)
      if (corner.length > 1) {
        for (const frame of corner) frame.side = m.dir(m.possession)
        replay(false, corner)
        frames = []
        return
      }
    }
    if (m.phase === 'goal') {
      clear()
      layout()
      const row = m.scoreLog.at(-1)!
      $('highlight').querySelector('small')!.textContent = clubs[row.team] + '   /   Goal!'
      $('highlight').querySelector('b')!.textContent = row.name + '   ' + row.minute + '′'
    }
  }
  if (m.phase === 'restart' && frames.length) frames = []
  const s = pitch.capture(m, spareFrame)
  spareFrame = s
  if ((m.phase === 'play' && !m.incident) || (m.phase === 'goal' && m.timer < 0.52)) {
    if (!frames.length || s.time - frames.at(-1)!.time > 1 / 32) {
      frames.push(s)
      spareFrame = undefined
      while (frames.length && frames[0].time < s.time - 5) spareFrame = frames.shift()
    }
    if (m.phase === 'goal') lastGoal = frames
  }
  hud(pitch.drawMatch(m, s, angle, keys))
  if (m.phase === 'goal' && m.timer > 3.12) {
    if (prefersReduced.matches || lastGoal.length < 2) skip()
    else replay(true)
  }
}
function tick(now: number) {
  const elapsed = Math.max(0, (now - prev) / 1000)
  const dt = Math.min(0.095, elapsed)
  prev = now
  const pad = controller()
  if (pad.press(9)) menu.open ? closeMenu() : !summary && pause()
  if (!menu.open && !document.hidden) {
    clock += dt
    axisX = pad.right
    axisY = -pad.forward
    padRun = pad.sprint
    if (pad.press(0))
      action(home || intro >= 0 || summary || m.phase === 'goal' || review >= 0 ? 'Enter' : 'KeyD')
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
      if (pad.press(1) && flow.page) flow.open(flow.page - 1)
    } else if (intro >= 0) {
      intro += elapsed
      audio.syncEntrance(intro)
      if (intro >= pitch.introLength) skip()
      else {
        if (intro >= pitch.lineupTime && $('formationBoard').hidden) {
          $('formationBoard').hidden = false
          caption('Starting XI', clubs[0])
          audio.scene('lineup')
        } else if (intro >= pitch.anthemTime && intro < pitch.lineupTime)
          caption('Club anthem', setup.title)
        pitch.walkout(m, intro)
      }
    } else if (review >= 0) {
      review += dt * (clip === lastGoal ? 0.55 : 0.76)
      while (reviewIndex < clip.length - 2 && clip[reviewIndex + 1].time < review) {
        const a = clip[reviewIndex++],
          b = clip[reviewIndex]
        if (a.owner >= 0 && b.owner < 0) {
          if (b.shot) audio.kick()
          else audio.pass()
        }
        if (a.goal < 0 && b.goal >= 0) audio.intensity(0.85)
      }
      if (review >= clip.at(-1)!.time) skip()
      else
        pitch.drawMatch(
          m,
          pitch.interpolate(clip[reviewIndex], clip[reviewIndex + 1], review),
          angle,
          neutral,
          true,
        )
    } else if (!summary) {
      if (mode < 0 && pitch.quality > 0) {
        slow = Math.max(0, slow + (dt > 0.033 ? 1 : -0.45))
        if (slow > 19) {
          pitch.graphics(pitch.quality - 1)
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
requestAnimationFrame(tick)

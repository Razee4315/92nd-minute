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
import './league.css'
import { Vector3 as V } from 'three'
import { Match, neutral, booking, formations, type Shape } from './match'
import type { Frame, Angle } from './matchView'
import { controller } from './pad'
import { FrameBudget } from './frameBudget'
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
<div id="highlight" hidden><div><small></small><b></b></div>
  <section id="transport" aria-label="Replay controls" hidden>
    <button id="freeze" aria-label="Pause replay"></button>
    <input id="scrub" aria-label="Replay position" type="range" min="0" max="1000" value="0">
    <button id="reviewRate" aria-label="Change replay speed"></button>
  </section>
  <button id="skip">Skip ›</button>
</div>
<section id="summary" hidden>
 <div id="resultCard"><h2></h2><div class="fixture"></div>
 <p id="leagueResult" hidden></p><p id="scorers"></p></div>
 <div id="report"></div>
 <div id="resultActions">
 <button id="halfTeam">Manage team</button>
 <div class="matchActions"><button class="gold" id="continue"></button><button id="again">Last goal</button><button id="exit">Menu</button></div>
 </div>
</section>
<dialog id="menu"><div class="menuHead">${logo}<button id="close" aria-label="Close">×</button></div>
<div class="menuBody"><h2 id="menuTitle">Controls</h2>
<div id="pauseStats"></div>
<button id="manage">Manage team</button>
<button id="recent" hidden>Replay last play</button>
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
<dt>Gamepad</dt><dd>Use the D-pad to move through menus. Left and right change settings. Bottom selects or shoots, left passes, top lobs, right goes back or plays through. Bumpers curl.</dd>
<dt>View</dt><dd>V changes camera. R replays the last goal. Esc pauses.</dd></dl>
<div id="options"><label>Graphics<select id="quality"><option value="-1">Auto</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Performance</option></select></label>
<label>Camera<select id="angle"><option>Broadcast</option><option>Close</option><option>Wide</option></select></label>
<label>Movement stick<select id="stickSide"><option value="left">Left thumb</option><option value="right">Right thumb</option></select></label>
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
        window.onresize = () => {
          pitch.resize()
          reviewDirty = true
        }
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
  conserve = false,
  mode = -1,
  angle: Angle = 'Broadcast'
let frames: Frame[] = [],
  lastGoal: Frame[] = [],
  review = -1,
  reviewIndex = 0,
  reviewFromGoal = false,
  reviewPaused = false,
  reviewRate = 0.55,
  reviewDirty = false,
  reviewSide = 1,
  returnToPause = false,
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
const budget = new FrameBudget()
function graphicsSetting() {
  mode = +select('quality').value
  const phone = matchMedia('(any-pointer: coarse)').matches || innerWidth < 760
  const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const limited = navigator.hardwareConcurrency <= 4 || (ram !== undefined && ram <= 4)
  pitch?.graphics(mode < 0 ? (limited ? 0 : phone ? 1 : 2) : mode)
  reviewDirty = true
  budget.reset()
  conserve = false
  try { localStorage.setItem('92.quality', String(mode)) } catch { /* Session setting only. */ }
}
try {
  const setting = localStorage.getItem('92.quality')
  if (setting && ['-1','0','1','2'].includes(setting)) select('quality').value = setting
} catch { /* Keep automatic quality if device storage is unavailable. */ }
select('quality').onchange = graphicsSetting
graphicsSetting()
const controlSide = select('stickSide')
try {
  if (localStorage.getItem('92.stick') === 'right') controlSide.value = 'right'
  const savedCamera = localStorage.getItem('92.camera')
  if (savedCamera === 'Broadcast' || savedCamera === 'Wide' || savedCamera === 'Close') {
    select('angle').value = angle = savedCamera
  }
} catch { /* Use defaults when storage is disabled. */ }
main.dataset.stick = controlSide.value
controlSide.onchange = () => {
  clear()
  main.dataset.stick = controlSide.value
  try { localStorage.setItem('92.stick', controlSide.value) } catch { /* Session only. */ }
}
select('angle').onchange = () => {
  angle = select('angle').value as Angle
  try { localStorage.setItem('92.camera', angle) } catch { /* Session only. */ }
  status(angle + ' camera')
}
function changeCamera() {
  const el = select('angle')
  el.selectedIndex = (el.selectedIndex + 1) % 3
  el.dispatchEvent(new Event('change'))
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
  contacts.clear()
  if (m.charge >= 0) m.spin = 0
  m.cancelInput()
  $('stick').firstElementChild!.removeAttribute('style')
  $('stick').classList.remove('steering')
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
  $('transport').hidden = review < 0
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
function toMenu(page = 0) {
  clear()
  returnToPause = false
  home = true
  intro = -1
  clip = []
  summary = false
  review = -1
  lastGoal = []
  frames = []
  if (menu.open) closeMenu()
  audio.intensity(0)
  flow.open(page)
  layout()
}
async function start() {
  if (starting) return
  starting = true
  audio.enable()
  if (!pitch) {
    $('loadPitch').hidden = false
    await prepare()
    if (!pitch) {
      starting = false
      return
    }
    $('loadPitch').hidden = true
  }
  starting = false
  pitch.setKits(...setup.kits)
  clear()
  clubs = setup.clubs
  m = new Match(
    flow.league.current?.minutes ?? +select('duration').value,
    flow.league.current?.difficulty ?? +select('difficulty').value,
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
$('exit').onclick = $('quit').onclick = () => toMenu()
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
  $('recent').hidden = show || home || summary || !m.live || review >= 0 || frames.length < 3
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
  reviewDirty = true
  audio.quiet(document.hidden)
}
function report() {
  summary = true
  clear()
  layout()
  main.scrollTop = 0
  audio.intensity(0.08)
  const [a, b] = m.stats
  $('summary').querySelector('h2')!.textContent =
    m.phase === 'interval'
      ? 'Half time'
      : a.goals > b.goals
        ? 'Victory'
        : a.goals === b.goals
          ? 'Draw'
          : 'Defeat'
  $('finalScore').textContent = score()
  $('scorers').textContent = m.scoreLog.map((g) => g.name + ' ' + g.minute + '′').join('   ·   ')
  const seconds = a.seconds + b.seconds
  const share = seconds ? Math.round((a.seconds / seconds) * 100) : 50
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
    .map(([x, s, y]) => {
      const [homeValue, awayValue] = m.away ? [y, x] : [x, y]
      // Compare successful passes and total cards, keeping both counts visible.
      const amount = (value: string | number) => s === 'Yellow / red'
        ? String(value).split(' / ').reduce((sum, n) => sum + Number(n), 0)
        : parseFloat(String(value))
      const left = amount(homeValue)
      const right = amount(awayValue)
      const total = Math.max(1, left + right)
      return `<div style="--home:${left / total};--away:${right / total}"><b>${homeValue}</b>${s}<b>${awayValue}</b></div>`
    })
    .join('')
  const abandoned = m.forfeitedBy
  const leagueResult = m.phase === 'full' && (abandoned === null
    ? flow.league.finish(a.goals, b.goals)
    : flow.league.finish(abandoned === 0 ? 0 : 3, abandoned === 0 ? 3 : 0))
  if (abandoned !== null) {
    $('summary').querySelector('h2')!.textContent = 'Match abandoned'
    $('scorers').textContent = clubs[abandoned] + ' have fewer than seven players.' +
      (leagueResult ? ' League win awarded to ' + clubs[1 - abandoned] + ' (3–0).' : '')
  }
  $('leagueResult').hidden = !leagueResult
  $('leagueResult').textContent = leagueResult || ''
  $('continue').textContent = m.phase === 'interval' ? 'Second half' : leagueResult ? 'League table' : 'Rematch'
  $('halfTeam').hidden = m.phase !== 'interval'
  $('again').hidden = lastGoal.length < 2
}
function proceed() {
  if (m.phase === 'interval') {
    m.secondHalf()
    frames = []
    summary = false
    layout()
  } else if (flow.league.current) toMenu(3)
  else start()
}
$('continue').onclick = proceed
function caption(label: string, text: string) {
  setText($('highlight').querySelector('small')!, label)
  setText($('highlight').querySelector('b')!, text)
}
const scrub = $('scrub') as HTMLInputElement
const iconPause = icon('M8 6v12m8-12v12')
const iconPlay = icon('M7 4l12 8-12 8Z')
function freeze(value: boolean) {
  if (!value && reviewPaused && review >= 0 && review >= clip.at(-1)!.time - 0.001) {
    review = clip[0].time
    reviewIndex = 0
    scrub.value = '0'
    reviewDirty = true
  }
  reviewPaused = value
  $('freeze').innerHTML = value ? iconPlay : iconPause
  $('freeze').setAttribute('aria-label', value ? 'Play replay' : 'Pause replay')
}
$('freeze').onclick = () => freeze(!reviewPaused)
$('reviewRate').onclick = () => {
  reviewRate = reviewRate === 1 ? 0.25 : reviewRate === 0.25 ? 0.55 : 1
  $('reviewRate').textContent = reviewRate + '×'
}
function seekReplay(value: number) {
  if (review < 0) return
  scrub.valueAsNumber = Math.min(1000, Math.max(0, value))
  freeze(true)
  review = clip[0].time + (clip.at(-1)!.time - clip[0].time) * scrub.valueAsNumber / 1000
  reviewIndex = 0
  while (reviewIndex < clip.length - 2 && clip[reviewIndex + 1].time < review) reviewIndex++
  reviewDirty = true
}
scrub.oninput = () => seekReplay(scrub.valueAsNumber)
$('recent').onclick = () => {
  closeMenu()
  replay(false, undefined, true)
}
function replay(fromGoal = false, corner?: Frame[], recent = false) {
  if (review >= 0 || home || menu.open || intro >= 0 || m.incident) return
  clip = recent ? frames : corner ?? lastGoal
  if (clip.length < 2) return
  clear()
  reviewSide = recent || corner ? m.dir(m.possession) : clip.at(-1)!.side
  returnToPause = recent
  reviewRate = corner ? 0.76 : 0.55
  freeze(false)
  scrub.value = '0'
  $('reviewRate').textContent = reviewRate + '×'
  reviewIndex = 0
  review = clip[0].time
  reviewFromGoal = fromGoal
  audio.intensity(0.18)
  summary = false
  layout()
  caption(corner ? 'Corner replay' : 'Instant replay', corner ? clubs[m.possession] : recent ? 'Last play' : 'Goal')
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
  if (returnToPause) {
    returnToPause = false
    pause()
  }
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
    flow.back()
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
  if (review >= 0) {
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (!e.repeat) freeze(!reviewPaused)
      return
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault()
      seekReplay(scrub.valueAsNumber + (e.code === 'ArrowLeft' ? -25 : 25))
      return
    }
    if (e.target instanceof HTMLButtonElement && ['Enter', 'Space'].includes(e.code)) return
    if (e.target === scrub && ['Home', 'End'].includes(e.code)) return
  }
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
function minuteBack() {
  if (starting || document.getElementById('graphicsRecovery')) return true
  if (menu.open) {
    if (!$('teamSheet').hidden && !summary) teamScreen(false)
    else closeMenu()
  } else if (home) {
    if (!flow.page) return false
    flow.back()
  } else if (summary) {
    if (m.phase === 'full') toMenu(flow.league.current ? 3 : 0)
    else pause()
  } else if (intro >= 0 || review >= 0) skip()
  else pause()
  return true
}
Object.assign(window, { minuteBack })
window.addEventListener('minute-pause', () => {
  clear()
  if (!home && !summary) pause()
})
window.addEventListener('focus', () => audio.quiet(document.hidden || menu.open))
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
  const distance = Math.hypot(x, y)
  // Remap the travel outside a small dead zone to the full speed range.
  const strength = Math.min(1, Math.max(0, (distance / r - 0.09) / 0.91))
  sx = distance ? (x / distance) * strength : 0
  sz = distance ? (y / distance) * strength : 0
  ;(stick.firstElementChild as HTMLElement).style.transform =
    'translate(' + sx * r + 'px,' + sz * r + 'px)'
}
stick.onpointerdown = (e) => {
  if (stickId !== -1 || !live()) return
  stickId = e.pointerId
  stick.classList.add('steering')
  stick.setPointerCapture(e.pointerId)
  steer(e)
}
stick.onpointermove = steer
stick.onlostpointercapture = (e) => {
  if (e.pointerId !== stickId) return
  sx = sz = 0
  stickId = -1
  stick.classList.remove('steering')
  stick.firstElementChild!.removeAttribute('style')
}
const contacts = new Map<string, number>()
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
    if (!live() || contacts.has(id)) return
    contacts.set(id, e.pointerId)
    el.setPointerCapture(e.pointerId)
    pressY = e.clientY
    if (id === 'dash') sprint = true
    else {
      if (id === 'shoot') m.spin = 0
      action(key)
    }
  }
  if (id === 'shoot') {
    el.onpointermove = (e) => {
      if (m.charge < 0 || contacts.get(id) !== e.pointerId) return
      const dy = e.clientY - pressY
      m.spin = Math.abs(dy) > 25 ? Math.sign(dy) : 0
    }
  }
  el.onpointerup = (e) => {
    if (contacts.get(id) !== e.pointerId) return
    contacts.delete(id)
    if (id === 'dash') sprint = false
    if (id === 'shoot' && live()) m.release()
  }
  el.onpointercancel = el.onlostpointercapture = (e) => {
    if (contacts.get(id) !== e.pointerId) return
    contacts.delete(id)
    if (id === 'dash') sprint = false
    if (id === 'shoot') {
      m.cancelInput()
      m.spin = 0
    }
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
  const penalty = m.phase === 'restart' && m.restart === 'Penalty' && offence
  const tip = penalty ? 'D Hold to shoot' : throwing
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
    $('through').hidden = !offence || throwing || penalty
    $('lob').hidden = $('dash').hidden = throwing || penalty
    $('pass').hidden = penalty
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
let replayFrame: Frame | undefined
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
// Keep native focus visible so keyboard, controller and touch agree on the
// selected item, including after opening a dialog or changing orientation.
function menuPad(pad: ReturnType<typeof controller>) {
  const panel = menu.open ? menu : summary ? $('summary') : $('lobby')
  if (pad.press(1)) {
    minuteBack()
    return
  }
  const focused = document.activeElement
  const current = focused instanceof HTMLElement && panel.contains(focused) ? focused : null
  const across = Number(pad.press(15)) - Number(pad.press(14))
  const down = Number(pad.press(13)) - Number(pad.press(12))
  const confirm = pad.press(0)
  if (!across && !down && !confirm) return
  if (current instanceof HTMLSelectElement && (across || confirm)) {
    const n = current.options.length
    current.selectedIndex = (current.selectedIndex + (across || 1) + n) % n
    current.dispatchEvent(new Event('change', { bubbles: true }))
  } else if (current instanceof HTMLInputElement && across) {
    if (across > 0) current.stepUp(5)
    else current.stepDown(5)
    current.dispatchEvent(new Event('input'))
  } else if (confirm) {
    if (current) current.click()
    else if (menu.open) closeMenu()
    else action('Enter')
  } else {
    const items = Array.from(panel.querySelectorAll<HTMLElement>('button:enabled, a, select, input'))
      .filter(el => el.getClientRects().length)
    const index = current ? items.indexOf(current) : -1
    const next = items[index < 0 ? 0 : (index + (down || across) + items.length) % items.length]
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
  }
}
function tick(now: number) {
  const elapsed = Math.max(0, (now - prev) / 1000)
  const dt = Math.min(0.095, elapsed)
  prev = now
  const pad = controller()
  if (document.getElementById('graphicsRecovery')) {
    requestAnimationFrame(tick)
    return
  }
  const usingMenu = home || menu.open || summary
  if (pad.connected && usingMenu && !document.hidden && !starting) menuPad(pad)
  if (pad.press(9)) menu.open ? closeMenu() : !summary && pause()
  if (!home && !menu.open && !document.hidden) {
    clock += dt
    axisX = pad.right
    axisY = -pad.forward
    padRun = pad.sprint
    if (!usingMenu && review >= 0) {
      if (pad.press(0) || pad.press(1)) skip()
      else if (pad.press(2)) freeze(!reviewPaused)
      else if (pad.press(3)) $('reviewRate').click()
      else if (pad.press(14) || pad.press(15))
        seekReplay(scrub.valueAsNumber + (pad.press(14) ? -50 : 50))
    } else if (!usingMenu) {
      if (pad.press(0)) action(intro >= 0 || m.phase === 'goal' ? 'Enter' : 'KeyD')
      if (pad.release(0) && live()) m.release()
      if (pad.press(2)) action('KeyS')
      if (pad.press(3)) action('KeyA')
      if (pad.press(1) && live()) {
        held.add('KeyE')
        action('KeyE')
      }
      if (pad.release(1)) held.delete('KeyE')
      if (pad.press(4)) action('KeyZ')
      if (pad.press(5)) action('KeyC')
    }
    if (menu.open) {
      requestAnimationFrame(tick)
      return
    }
    if (intro >= 0) {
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
      if (!reviewPaused) review += dt * reviewRate
      while (reviewIndex < clip.length - 2 && clip[reviewIndex + 1].time < review) {
        const a = clip[reviewIndex++],
          b = clip[reviewIndex]
        if (a.owner >= 0 && b.owner < 0) {
          if (b.shot) audio.kick()
          else audio.pass()
        }
        if (a.goal < 0 && b.goal >= 0) audio.intensity(0.85)
      }
      const end = clip.at(-1)!.time
      if (!reviewPaused && review >= end) skip()
      else if (!reviewPaused || reviewDirty) {
        reviewDirty = false
        if (!reviewPaused) scrub.valueAsNumber = Math.round(1000 * (review - clip[0].time) / (end - clip[0].time))
        replayFrame = pitch.interpolate(clip[reviewIndex], clip[reviewIndex + 1], review, replayFrame)
        replayFrame.side = reviewSide
        pitch.drawMatch(m, replayFrame, angle, neutral, true)
      }
    } else if (!summary) {
      if (mode < 0 && !conserve && budget.step(elapsed)) {
        conserve = pitch.quality === 0
        pitch.graphics(Math.max(0, pitch.quality - 1), conserve)
      }
      play(dt)
    }
  }
  requestAnimationFrame(tick)
}
layout()
await document.fonts.ready
requestAnimationFrame(tick)

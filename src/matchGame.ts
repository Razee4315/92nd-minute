import './theme.css'
import './match.css'
import './broadcast.css'
import { wordmark } from './brand'
import { terraceColumns } from './terrace'
import { sweet } from './freekick'
import { teams } from './clubs'
import { clubReserves, identityForRosterSlot } from './rosterIdentities'
import { crest } from './crests'
import { fixture } from './fixture'
import { lobby, backButton, grounds, leagueGround, menuTools, lobbyControls } from './lobby'
import './lobby.css'
import './menu.css'
import './league.css'
import './touchControls.css'
import './aimControls.css'
import { aimControls } from './aimControls'
import { diveName, penaltyOverlay } from './penaltyOverlay'
import { Vector3 as V } from 'three'
import {
  Match,
  neutral,
  formations,
  type Shape,
  type Input,
  type TacticalMentality,
  type ShotStyle,
  type GoalMeta,
} from './match'
import { cardUp } from './foulScene'
import { recordPicture, stepPicture } from './matchStep'
import {
  adjacentPicture, contactView, firstLook, nearestMark, pictureIndex, reviewCue, reviewMarks,
  type Mark, type ReviewView,
} from './review'
import type { Frame, Angle } from './matchView'
import type { DeadBall } from './deadBall'
import type { ReplayAngle } from './cameraRig'
import type { ClipAnalysis } from './replayMotion'
import { controller, hasGamepad, onGamepadConnect, rumble } from './pad'
import { FrameBudget, FramePacer } from './frameBudget'
import * as audio from './gameAudio'
import * as commentary from './commentary'
import { surfaceOf, type Weather } from './weather'
import { choose, closeChoice } from './choice'
import { deviceUsed, onDevice, useDevice } from './device'
import { choices, moveFocus } from './focus'
import { aimKeys, dressed, howToTake, keyBar, say, setPiece, toDive, toStart, type Moment } from './hints'
import { segments } from './segments'
import { guide, guideHtml } from './guide'
import { Coach } from './coach'
import { icon, touchKey } from './touchKeys'
import { configureTouch, movementStick, touchOptions } from './touchStick'

const main = document.createElement('main')
main.className = 'match'
document.body.append(main)
const $ = (id: string) => document.getElementById(id)!
const select = (id: string) => $(id) as HTMLSelectElement
const logo = '<div class="logo">' + wordmark + '</div>'
main.innerHTML = `
<header>${backButton}
 <div id="scorebug" hidden><b id="period">1H</b><time id="clock">00:00</time><em id="added" hidden></em><span>MAR</span><strong id="scoreline">0 – 0</strong><span>NOR</span></div>
 <section id="coach" hidden role="status"><span></span><button id="coachOff" aria-label="Hide tips">${icon('M6 6l12 12M6 18L18 6')}</button></section>
 <nav>${menuTools}
 <button id="view" aria-label="Change camera" hidden>${icon('M3 6h12v12H3zM15 10l6-3v10l-6-3Z')}</button>
 <button id="audio" aria-label="Toggle sound"></button>
 <button id="pause" aria-label="Pause match" hidden>${icon('M8 6v12m8-12v12')}<span>Pause</span></button></nav>
</header>
${lobby}
<div id="onPitch" hidden>
 <span id="carrierName"></span>
 <section id="notice" hidden><i id="keeperClock" hidden></i><b></b><span></span></section>
 <div id="subToast" hidden role="status" aria-live="polite"></div>
 <div id="marker"><svg viewBox="-2 -2 28 28"><path d="M12 1l3.3 7.1L23 9l-5.7 5.4 1.5 7.6L12 18.2 5.2 22l1.5-7.6L1 9l7.7-.9Z"/></svg></div><div id="bull" hidden>${icon('M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 2v6M12 16v6M2 12h6M16 12h6')}</div>
 <div id="strength" hidden><small></small><div class="meter"><i id="power"></i><em></em><b id="needle"></b></div></div>
 <section id="flightControls" hidden aria-label="Set piece">
  <label><span>Height</span><input type="range" id="lift" min="0" max="60" step="0.1" aria-label="Launch angle in degrees"><output id="degrees" for="lift"></output></label>
  <label><span>Speed</span><input type="range" id="pace" min="8" max="125" step="1" aria-label="Speed in kilometres per hour"><output id="kmh" for="pace"></output></label>
  <small></small>
 </section>
 <div id="hud">
  <div id="whoWrap"><div id="tacticBadge" hidden></div><div id="who"><b></b><span></span><i></i></div></div>
  <div id="pitchMap"><svg viewBox="0 0 210 136"><path d="M1 1h208v134H1z M105 1v134M1 28h32v80H1 M209 28h-32v80h32 M1 50h11v36H1 M209 50h-11v36h11"/><circle cx="105" cy="68" r="18"/></svg>${'<i class="t0"></i>'.repeat(11)}${'<i class="t1"></i>'.repeat(11)}<i></i></div>
  <div id="shortcuts"></div>
 </div>
 <div id="stick"><i></i></div>
 <div id="touch"><button id="through"></button><button id="lob"></button><button id="pass"></button><button id="shoot"></button></div>
</div>
<div id="goalBurst" hidden aria-hidden="true"><strong>Goal</strong><div class="risers">${terraceColumns(20, 2.5)}</div></div>
<div id="formationBoard" hidden></div>
<div id="highlight" hidden>
  <div class="hlCard">
    <span id="hlCrest" hidden aria-hidden="true"></span>
    <span class="hlCopy"><small></small><b></b><div id="hlMeta" hidden></div></span>
  </div>
  <section id="transport" aria-label="Replay controls" hidden>
    <button id="stepBack" title="Previous frame (,)" aria-label="Previous frame">${icon('M6 5v14M18 5l-9 7 9 7Z')}</button>
    <button id="freeze" aria-label="Pause replay"></button>
    <button id="stepNext" title="Next frame (.)" aria-label="Next frame">${icon('M18 5v14M6 5l9 7-9 7Z')}</button>
    <span class="scrubWrap">
      <input id="scrub" aria-label="Replay position" type="range" min="0" max="1000" value="0">
      <span id="replayMarks" aria-hidden="true"></span>
    </span>
    <button id="reviewMoment" title="Inspect key moments (K)" aria-label="Inspect key moments">${icon('M9 4H4v5m11-5h5v5m0 6v5h-5M9 20H4v-5m12-3a4 4 0 1 1-8 0 4 4 0 1 1 8 0')}<span>Inspect</span></button>
    <button id="reviewAngle" title="Change camera (V)" aria-label="Change replay angle">Main</button>
    <button id="reviewRate" title="Playback speed" aria-label="Change replay speed"></button>
  </section>
  <button id="skip">Skip</button>
</div>
<section id="summary" hidden>
 <div id="resultCard"><h2></h2><div class="fixture"></div>
 <p id="leagueResult" hidden></p><div id="scorers"></div><div id="motm" hidden></div></div>
 <div id="report"></div>
 <div id="resultActions">
 <button class="gold" id="continue"></button>
 <div class="matchActions"><button id="halfTeam">Team</button><button id="halfSettings">Settings</button><button id="again">Watch last goal</button><button id="exit"></button></div>
 <p class="steerHint" aria-hidden="true"></p>
 </div>
</section>
<p id="caption" hidden></p>
<div id="replayBug" hidden aria-hidden="true"><b>Replay</b><em id="replayCamTag"></em><span id="replayTime"></span></div>
<section id="replayDetail" hidden aria-label="Play under review">
  <strong id="reviewPlay"></strong><span id="reviewReadout"></span><small id="reviewHint"></small>
</section>
<div id="replayWipe" hidden aria-hidden="true"><i></i><i></i><i></i><i></i></div>
<dialog id="menu" aria-labelledby="menuTitle"><div class="menuHead"><button id="menuBack" hidden>${icon('M15 5l-7 7 7 7')}Back</button><h2 id="menuTitle">Paused</h2><button id="close" aria-label="Close">${icon('M6 6l12 12M6 18L18 6')}</button></div>
<div class="menuBody">
<section id="pauseList" hidden>
 <div id="pauseStats"></div>
 <button id="manage">${icon('M8 4l4 2 4-2 5 4-3 4-2-1v9H8v-9l-2 1-3-4z')}<span><b>Team</b><small></small></span></button>
 <button id="recent">${icon('M4 12a8 8 0 1 0 3-6.2M4 4v5h5M11 9l4 3-4 3z')}<span><b>Replay last play</b><small></small></span></button>
 <button id="toGuide">${icon('M9.5 9a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.1 1-1.1 2M12 17h.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0')}<span><b>How to play</b><small>Every button, explained</small></span></button>
 <button id="toSettings">${icon('M4 7h9m5 0h2M4 17h2m5 0h9M13 4v6M9 14v6')}<span><b>Settings</b><small>Sound, controls and picture</small></span></button>
</section>
<section id="leave" hidden><p id="leaveNote"></p></section>
<section id="teamSheet" hidden>
 <div class="row">Formation<select id="shape"><option>4-3-3</option><option>4-4-2</option><option>3-5-2</option></select></div>
 <div class="row">Tactics<select id="mentality"><option value="counter">Counter</option><option value="balanced" selected>Balanced</option><option value="press">High press</option></select></div>
 <div id="lineup"></div>
 <div id="substitute">
  <div id="playerDetails" aria-live="polite"></div>
  <div class="row">Coming on<select id="reserve" hidden></select><button id="reserveName"><span></span>${icon('M6 9l6 6 6-6')}</button></div>
  <button id="replace"></button>
  <p id="changes" aria-live="polite"></p>
 </div>
</section>
${guideHtml}
<div id="options" hidden>
<section><h3>Sound</h3>
<label class="volumeControl">Master volume<span aria-hidden="true"></span><input id="mix" type="range" min="0" max="100" value="80"></label>
<label class="volumeControl">Music volume<span aria-hidden="true"></span><input id="musicMix" type="range" min="0" max="100" step="5"></label>
<label>Music during play<input id="musicInPlay" type="checkbox"></label>
<label>Commentary<input id="commentary" type="checkbox"></label>
<label class="volumeControl">Commentary volume<span aria-hidden="true"></span><input id="commentaryMix" type="range" min="0" max="100" step="5"></label>
<label>Commentary in words<input id="captions" type="checkbox"></label></section>
<section><h3>Controls</h3>
<div class="row" id="stickRow">Movement stick<select id="stickSide"><option value="left">Left thumb</option><option value="right">Right thumb</option></select></div>
${touchOptions}
<label>Tips while playing<input id="tips" type="checkbox"></label></section>
<section><h3>Picture</h3>
<div class="row">Camera<select id="angle"><option>Close</option><option selected>Broadcast</option><option>Wide</option></select></div>
<div class="row">Graphics<select id="quality"><option value="-1">Auto</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Fast</option></select></div>
<label>Lightning flashes<input id="lightning" type="checkbox"></label></section>
<section><h3>Credits</h3>
<a href="https://github.com/hudl/open-data" target="_blank" rel="noopener">Match data <img src="./statsbomb.png" alt="StatsBomb" width="132" height="28"></a>
<a href="./music/CREDITS.txt" target="_blank" rel="noopener">Music${icon('M8 16L16 8M9 8h7v7')}</a><a href="./audio/CREDITS.txt" target="_blank" rel="noopener">Match sound${icon('M8 16L16 8M9 8h7v7')}</a></section></div></div>
<div class="menuFoot"><button id="quit" hidden>${icon('M14 4H5v16h9M10 12h11m-4-4 4 4-4 4')}Leave</button><button class="gold" id="resume">Resume</button></div>
<p class="steerHint" aria-hidden="true"></p></dialog>`

const setup = fixture(main)
const flight = aimControls(main)
const diveZones = penaltyOverlay($('onPitch'), () => haptic(8))
let pitch: typeof import('./pitch')
let sight: typeof import('./matchView')
let loading: Promise<void> | undefined
let starting = false
let recovering = false
// Reloading a league while the next ground is preloading cancels any
// remaining fetches. There is no error dialog to show on a page that
// has already been discarded. Keep errors on a live page visible.
let discarded = false
window.addEventListener('pagehide', event => { discarded = !event.persisted })
window.addEventListener('pageshow', () => { discarded = false })
function prepare() {
  if (!loading)
    loading = Promise.all([import('./pitch'), import('./matchView')])
      .then(([module, view]) => {
        pitch = module
        sight = view
        // The player's choice counts even when it could not be stored, or was made while this loaded.
        pitch.setFlashes(lightning.checked)
        graphicsSetting()
        const canvas = document.querySelector('canvas')
        canvas?.addEventListener('webglcontextlost', () => {
          recovering = true
          suspendIfIdle()
        })
        canvas?.addEventListener('webglcontextrestored', () => {
          recovering = false
          reviewDirty = true
          wake()
        })
        window.onresize = () => {
          pitch.resize()
          movement.clear()
          mapW = mapH = meterW = 0
          reviewDirty = true
          wake()
        }
        audio.ground(flow.league.current ? leagueGround(setup.pair[0]) as audio.Ground : select('ground').value as audio.Ground)
        audio.prepareMatch(!prefersReduced.matches)
      })
      .catch((error) => {
        if (discarded) return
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
const scorebugEl = $('scorebug')
const pitchMapEl = $('pitchMap')
const map = Array.from(pitchMapEl.querySelectorAll<HTMLElement>('i'))
const periodEl = $('period')
const clockEl = $('clock')
const addedEl = $('added')
const scorelineEl = $('scoreline')
const markerEl = $('marker')
const carrierName = $('carrierName')
const bullEl = $('bull')
const whoEl = $('who')
const whoNumEl = whoEl.querySelector('b')!
const whoNameEl = whoEl.querySelector('span')!
const whoBarEl = whoEl.querySelector('i')!
const tacticBadgeEl = $('tacticBadge')
const shortcutsEl = $('shortcuts')
const noticeEl = $('notice')
const noticeLeadEl = noticeEl.querySelector('b')!
const noticeMoreEl = noticeEl.querySelector('span')!
const keeperClockEl = $('keeperClock')
const subToastEl = $('subToast')
const strengthEl = $('strength')
const strengthLabelEl = strengthEl.querySelector('small')!
const meterEl = strengthEl.querySelector<HTMLElement>('.meter')!
const powerEl = $('power')
const needleEl = $('needle')
const highlightEl = $('highlight')
const highlightSmallEl = highlightEl.querySelector('small')!
const highlightBoldEl = highlightEl.querySelector('b')!
const hlCrestEl = $('hlCrest')
const hlMetaEl = $('hlMeta')
const replayBugEl = $('replayBug')
const replayCamTagEl = $('replayCamTag')
const replayWipeEl = $('replayWipe')
const reviewAngleBtn = $('reviewAngle')
const rateBtn = $('reviewRate')
const momentBtn = $('reviewMoment')
const detailEl = $('replayDetail')
const timecode = $('replayTime')
/** Is there a screen to put a thumb on at all? What is in use now is deviceUsed(). */
const touching = matchMedia('(any-pointer: coarse)')
const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)')
const isMobile =
  matchMedia('(any-pointer: coarse)').matches ||
  /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
const defaultTargetFps = isMobile ? 60 : 0
let targetFps = defaultTargetFps
const pacer = new FramePacer()
let thermalLevel = 'nominal'
// Time not yet played. Only a screen faster than 200 Hz ever leaves any.
let owed = 0
let rafId = 0
// Reading innerWidth after a style change forces a layout, so the HUD keeps its own copy.
let viewW = innerWidth,
  viewH = innerHeight
window.addEventListener('resize', () => {
  viewW = innerWidth
  viewH = innerHeight
})
let lastNameSpot = ''
// Where each minimap dot last stood, as one number.
const mapSpots = new Int32Array(23).fill(-1)
let mapPicked = -1
let mapW = 0,
  mapH = 0,
  meterW = 0,
  lastMarkerX = NaN,
  lastMarkerY = NaN,
  lastBullX = NaN,
  lastOpen = NaN,
  lastBullY = NaN,
  lastEnergyPct = -1,
  lastEnergyTone = -1,
  lastPowerKey = -1,
  wasSweet = false
let matchKits: [number, number] = [0, 1]
let clubCodes: [string, string] = [teams[0].code, teams[1].code]
const FALLBACK_REPLAY_ANGLES: readonly ReplayAngle[] = [
  'Director',
  'Contact',
  'BehindGoal',
  'GoalNet',
  'StrikerLow',
  'TacticalHigh',
]
const REPLAY_ANGLE_LABELS: Record<ReplayAngle, string> = {
  Director: 'Main',
  Contact: 'Close',
  BehindGoal: 'Behind',
  GoalNet: 'Net',
  StrikerLow: 'Low',
  TacticalHigh: 'Above',
}
const REPLAY_BUG_LABELS: Record<ReplayAngle, string> = {
  Director: 'Main camera',
  Contact: 'Contact',
  BehindGoal: 'Behind the goal',
  GoalNet: 'In the net',
  StrikerLow: 'Pitch level',
  TacticalHigh: 'From above',
}
const MENTALITY_ORDER: readonly TacticalMentality[] = ['balanced', 'press', 'counter']
const MENTALITY_LABELS: Record<TacticalMentality, string> = {
  counter: 'Counter',
  balanced: 'Balanced',
  press: 'High press',
}
function haptic(pattern: number | number[]) {
  if (prefersReduced.matches) return
  try {
    navigator.vibrate?.(pattern)
  } catch {
    /* Ignore unsupported or blocked haptics. */
  }
}
/** The same moment in the hands: the phone buzzes, the controller shakes. */
function thud(pattern: number | number[], strong: number, weak: number, ms: number) {
  if (prefersReduced.matches) return
  haptic(pattern)
  if (deviceUsed() === 'pad') rumble(strong, weak, ms)
}
const aimPoint = new V()
const spreadPoint = new V()
const held = new Set<string>()
let m = new Match(),
  home = true,
  summary = false,
  rimRun = false,
  sx = 0,
  sz = 0,
  axisX = 0,
  axisY = 0,
  padRun = false,
  padFinesse = false,
  padDriven = false,
  padShield = false,
  padStrike = false
m.scenes = true
let prev = performance.now(),
  clock = 0,
  conserve = false,
  mode = -1,
  angle: Angle = 'Broadcast'
let frames: Frame[] = [],
  lastGoal: Frame[] = [],
  // The play before the last restart, kept so that it can still be looked at again.
  lastPlay: Frame[] = [],
  review = -1,
  reviewIndex = 0,
  reviewFromGoal = false,
  reviewPaused = false,
  reviewRate = 0.55,
  reviewDirty = false,
  marks: Mark[] = [],
  reviewView: ReviewView | undefined,
  selectedMark: Mark | undefined,
  reviewSide = 1,
  reviewAngle: ReplayAngle = 'Director',
  pendingReplayAngle: ReplayAngle | null = null,
  reviewAuto = false,
  reviewPass = 1,
  // The angles this clip is shown from, one after the other, and the second it is all about.
  reviewPlan: ReplayAngle[] = [],
  reviewPeak = -1,
  reviewShooter = -1,
  reviewGoal = false,
  reviewFrom = 0,
  lastSecondAngle: ReplayAngle | '' = '',
  reviewClipInfo: ClipAnalysis | null = null,
  reviewGoalSounded = false,
  wipeTimer = 0,
  wipeSwapTimer = 0,
  wipePending = false,
  // The boards are crossing on the way into a replay or out of it. Nothing else may start meanwhile.
  wiping = false,
  scorePulseTimer = 0,
  lastScoreKey = -1,
  wasAddedVisible = false,
  subToastTimer = 0,
  returnToPause = false,
  clip: Frame[] = [],
  intro = -1,
  // Seconds into the scene after the final whistle.
  finale = -1,
  /** What `finale` is counting: the closing scene, or one side of the break. */
  scenic: 'end' | 'off' | 'on' = 'end',
  leagueResult: string | false | undefined
const pendingSubLog = new Map<number, { outName: string; inName: string; inNumber: number }>()
let toast = '',
  until = 0
/** The match itself is on screen. */
const onPitch = () => intro < 0 && finale < 0 && !home && !summary && !menu.open && review < 0 && !wiping
const live = () => onPitch() && m.live
const status = (text: string, seconds = 1.35) => {
  toast = text
  until = clock + seconds
}
/** The last chance that came to nothing, for a replay when the ball goes dead. */
type Chance = { kind: 'miss' | 'post' | 'save'; score: number; by: number; keeper: number; from: number; at: number; x: number }
let chance: Chance | null = null
// One chance in two at most is shown again, however good they are.
let shownLast = false
let lastAdded = 0
let lastSecond = 0
const budget = new FrameBudget()
function autoQuality() {
  const phone = matchMedia('(any-pointer: coarse)').matches || innerWidth < 760
  const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const limited = navigator.hardwareConcurrency <= 4 || (ram !== undefined && ram <= 4)
  // Before the pitch has loaded nobody knows the graphics chip yet.
  return pitch ? pitch.autoQuality() : limited ? 0 : phone ? 1 : 2
}
function applyThermal(level: string) {
  thermalLevel = level
  let changed = false
  if (level === 'light') {
    targetFps = defaultTargetFps > 0 ? Math.min(defaultTargetFps, 60) : 60
    if (mode < 0 && pitch && pitch.quality > 1) {
      pitch.graphics(1, conserve)
      changed = true
    }
  } else if (level === 'moderate') {
    targetFps = 45
    const modQ = Math.max(0, autoQuality() - 1)
    if (mode < 0 && pitch && pitch.quality > modQ) {
      pitch.graphics(modQ, conserve)
      changed = true
    }
  } else if (level === 'severe' || level === 'critical') {
    targetFps = 30
    if (mode < 0) {
      if (!conserve || (pitch && pitch.quality > 0)) changed = true
      conserve = true
      pitch?.graphics(0, true)
    }
  } else if (level === 'nominal') {
    targetFps = defaultTargetFps
    if (mode < 0) {
      const defQ = autoQuality()
      if (conserve || (pitch && pitch.quality !== defQ)) changed = true
      conserve = false
      budget.reset()
      pitch?.graphics(defQ, false)
    }
  }
  if (changed) {
    if (review >= 0) reviewDirty = true
    wake()
  }
}
window.addEventListener('minute-thermal', (e: Event) => {
  const detail = (e as CustomEvent)?.detail
  const level =
    typeof detail === 'string'
      ? detail
      : detail?.level ?? (e as Event & { level?: string }).level
  if (typeof level === 'string') applyThermal(level)
})
{
  const initialThermal = (window as Window & { __minuteThermal?: { level?: string } })
    .__minuteThermal?.level
  if (typeof initialThermal === 'string') applyThermal(initialThermal)
}
function graphicsSetting() {
  mode = +select('quality').value
  pitch?.graphics(mode < 0 ? autoQuality() : mode)
  reviewDirty = true
  budget.reset()
  conserve = false
  if (mode < 0 && thermalLevel !== 'nominal') applyThermal(thermalLevel)
  try { localStorage.setItem('92.quality', String(mode)) } catch { /* Session setting only. */ }
  wake()
}
try {
  const setting = localStorage.getItem('92.quality')
  if (setting && ['-1','0','1','2'].includes(setting)) select('quality').value = setting
} catch { /* Keep automatic quality if device storage is unavailable. */ }
select('quality').onchange = graphicsSetting
graphicsSetting()
configureTouch(main)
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
const musicMix = $('musicMix') as HTMLInputElement
const musicInPlay = $('musicInPlay') as HTMLInputElement
musicMix.value = String(Math.round(audio.musicVolume * 100))
musicMix.oninput = () => audio.setMusicVolume(musicMix.valueAsNumber / 100)
musicInPlay.checked = audio.musicInPlay
musicInPlay.onchange = () => audio.setMusicInPlay(musicInPlay.checked)
commentary.bindControls(main)
// Labels stay stable for screen readers. The readouts show the saved
// values immediately, including when commentary is temporarily off.
for (const input of main.querySelectorAll<HTMLInputElement>('.volumeControl input')) {
  const readout = input.previousElementSibling!
  const indicate = () => {
    const percent = input.value + '%'
    readout.textContent = percent
    input.setAttribute('aria-valuetext', percent)
  }
  input.addEventListener('input', indicate)
  indicate()
}
const captionEl = $('caption')
const captionsOn = $('captions') as HTMLInputElement
let captionTimer = 0
function hideCaption() {
  clearTimeout(captionTimer)
  captionEl.hidden = true
}
try {
  captionsOn.checked = localStorage.getItem('92.captions') === 'on'
} catch { /* Captions stay off when storage is disabled. */ }
captionsOn.onchange = () => {
  if (!captionsOn.checked) hideCaption()
  try {
    localStorage.setItem('92.captions', captionsOn.checked ? 'on' : 'off')
  } catch { /* Session only. */ }
}
const lightning = $('lightning') as HTMLInputElement
try { lightning.checked = localStorage.getItem('92.lightning') !== 'off' } catch { lightning.checked = true }
lightning.onchange = () => {
  if (pitch) pitch.setFlashes(lightning.checked)
  else try { localStorage.setItem('92.lightning', lightning.checked ? 'on' : 'off') } catch { /* Session only. */ }
}
const tips = $('tips') as HTMLInputElement
const coachEl = $('coach')
const coachText = coachEl.querySelector('span')!
/** Somebody who has already played a match does not need telling. */
const newPlayer = () => {
  try {
    const saved = localStorage.getItem('92.tips')
    return saved ? saved === 'on' : !localStorage.getItem('92.club')
  } catch {
    return true
  }
}
function saveTips(on: boolean) {
  tips.checked = coach.on = on
  try { localStorage.setItem('92.tips', on ? 'on' : 'off') } catch { /* Session only. */ }
}
const coach = new Coach(newPlayer(), () => saveTips(false))
if (coach.on) saveTips(true)
tips.onchange = () => {
  coach.begin()
  saveTips(tips.checked)
}
$('coachOff').onclick = () => {
  coach.stop()
  coachEl.hidden = true
}
for (const id of ['stickSide', 'angle', 'quality', 'shape', 'mentality']) segments(select(id))
commentary.onWords((_who, words, seconds) => {
  if (!captionsOn.checked) return
  hideCaption()
  captionEl.textContent = words
  captionEl.hidden = false
  captionTimer = window.setTimeout(hideCaption, seconds * 1000 + 350)
})
function syncMentalityUI(val: TacticalMentality) {
  select('mentality').value = val
  select('mentality').dispatchEvent(new Event('sync'))
  tacticBadgeEl.dataset.mentality = val
  tacticBadgeEl.hidden = val === 'balanced'
  if (val !== 'balanced') setText(tacticBadgeEl, MENTALITY_LABELS[val])
}
function applyMentality(next: TacticalMentality, announce = true) {
  m.setMentality(0, next)
  syncMentalityUI(next)
  if (announce) status('Tactics: ' + MENTALITY_LABELS[next].toLowerCase())
}
select('mentality').onchange = () =>
  applyMentality(select('mentality').value as TacticalMentality, !menu.open)
function clearReplayWipe() {
  if (wipeTimer) {
    clearTimeout(wipeTimer)
    wipeTimer = 0
  }
  if (wipeSwapTimer) {
    clearTimeout(wipeSwapTimer)
    wipeSwapTimer = 0
  }
  wipePending = wiping = false
  pendingReplayAngle = null
  replayWipeEl.classList.remove('active')
  replayWipeEl.hidden = true
}
function triggerReplayWipe(onMidpoint?: () => void) {
  if (prefersReduced.matches) {
    onMidpoint?.()
    return
  }
  const keepPendingAngle = pendingReplayAngle
  clearReplayWipe()
  pendingReplayAngle = keepPendingAngle
  replayWipeEl.hidden = false
  void replayWipeEl.offsetWidth
  replayWipeEl.classList.add('active')
  if (onMidpoint) {
    wipePending = true
    wipeSwapTimer = setTimeout(() => {
      wipeSwapTimer = 0
      wipePending = false
      if (review >= 0 || wiping) onMidpoint()
    }, 115) as unknown as number
  }
  wipeTimer = setTimeout(() => {
    wipeTimer = 0
    replayWipeEl.classList.remove('active')
    replayWipeEl.hidden = true
  }, 360) as unknown as number
}
/** Goes into a replay, or back to the match, behind the painted boards. */
function wipeTo(change: () => void) {
  if (prefersReduced.matches) {
    change()
    return
  }
  triggerReplayWipe(() => {
    wiping = false
    change()
  })
  wiping = true
}
function clearScorePulse() {
  if (scorePulseTimer) {
    clearTimeout(scorePulseTimer)
    scorePulseTimer = 0
  }
  scorebugEl.classList.remove('goalPulse')
}
function triggerScorePulse() {
  if (prefersReduced.matches) return
  clearScorePulse()
  void scorebugEl.offsetWidth
  scorebugEl.classList.add('goalPulse')
  scorePulseTimer = setTimeout(() => {
    scorePulseTimer = 0
    scorebugEl.classList.remove('goalPulse')
  }, 1100) as unknown as number
}
function clearSubToast() {
  if (subToastTimer) {
    clearTimeout(subToastTimer)
    subToastTimer = 0
  }
  subToastEl.classList.remove('active')
  subToastEl.hidden = true
  subToastEl.textContent = ''
}
function showSubToast(entries: { inName: string; outName: string }[]) {
  if (!entries.length) return
  clearSubToast()
  subToastEl.innerHTML = entries
    .map(
      ({ inName, outName }) =>
        `<span class="subRow"><b class="subIn">${inName}</b><span class="subOut">for ${outName}</span></span>`,
    )
    .join('')
  subToastEl.hidden = false
  if (!prefersReduced.matches) {
    void subToastEl.offsetWidth
    subToastEl.classList.add('active')
  }
  subToastTimer = setTimeout(() => {
    subToastTimer = 0
    subToastEl.classList.remove('active')
    subToastEl.hidden = true
  }, 3400) as unknown as number
}
function syncPendingSubs() {
  for (const [slot, resNum] of m.changes) {
    if (!pendingSubLog.has(slot)) {
      const sub = m.bench.find((r) => r.number === resNum)
      if (sub && m.players[slot]) {
        pendingSubLog.set(slot, { outName: m.players[slot].name, inName: sub.name, inNumber: resNum })
      }
    }
  }
}
function checkExecutedSubs() {
  syncPendingSubs()
  if (!pendingSubLog.size) return
  const executed: { inName: string; outName: string }[] = []
  for (const [slot, info] of pendingSubLog) {
    if (!m.changes.has(slot)) {
      pendingSubLog.delete(slot)
      if (m.players[slot]?.number === info.inNumber) {
        executed.push({ inName: info.inName, outName: info.outName })
      }
    }
  }
  if (executed.length) showSubToast(executed)
}
function formatGoalMeta(meta: GoalMeta | null | undefined): string {
  if (!meta) return ''
  const parts: string[] = []
  if (meta.badge) parts.push(meta.badge[0].toUpperCase() + meta.badge.slice(1).toLowerCase())
  if (meta.distanceM > 0) parts.push('from ' + Math.round(meta.distanceM) + ' m')
  if (meta.speedKmh > 0) parts.push('at ' + Math.round(meta.speedKmh) + ' km/h')
  const text = parts.join(' ')
  const line = text ? text[0].toUpperCase() + text.slice(1) + '. ' : ''
  return (line + (meta.assist ? 'Assist: ' + meta.assist : '')).trim()
}
function setGoalBanner(teamIndex: number | null, meta?: GoalMeta | null) {
  if (teamIndex !== null) {
    const kitId = matchKits[teamIndex]
    hlCrestEl.innerHTML = crest(kitId)
    hlCrestEl.hidden = false
    highlightEl.style.setProperty('--hl-accent', teams[kitId].primary)
  } else {
    hlCrestEl.hidden = true
    highlightEl.style.removeProperty('--hl-accent')
  }
  const metaText = formatGoalMeta(meta)
  hlMetaEl.hidden = !metaText
  if (metaText) setText(hlMetaEl, metaText)
}
function clear() {
  flight.clear()
  cancelPass()
  keeperCall = -1
  held.clear()
  padRun = padFinesse = padDriven = padShield = false
  axisX = axisY = 0
  for (const id of contacts.keys()) $(id).classList.remove('held')
  contacts.clear()
  if (m.charge >= 0) m.spin = 0
  m.cancelInput()
  movement.clear()
}
function layout() {
  // A dead ball is not a scene to watch: the notice, the map and the buttons all stay.
  const watching = intro >= 0 || finale >= 0 || review >= 0 || m.phase === 'goal' || !!m.incident
  $('formationBoard').hidden = intro < 0 || intro < pitch.lineupTime
  $('highlight').removeAttribute('data-card')
  $('lobby').hidden = $('expand').hidden = $('settings').hidden = !home
  $('expand').hidden ||= !document.fullscreenEnabled
  $('back').hidden = !home || flow.page === 0
  $('scorebug').hidden = home || summary || intro >= 0 || (finale >= 0 && scenic === 'on')
  $('view').hidden = home || summary || watching
  $('pause').hidden = home || summary
  $('onPitch').hidden = home || summary || watching
  if (home || summary || watching) coachEl.hidden = true
  $('highlight').hidden = home || summary || !watching
  $('transport').hidden = review < 0
  replayBugEl.hidden = home || summary || review < 0
  detailEl.hidden = replayBugEl.hidden || !reviewPaused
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
          : finale >= 0
            ? 'summary'
          : review >= 0
            ? 'replay'
            : m.incident
              ? 'foul'
              : m.phase === 'goal'
                ? 'goal'
                : 'match',
  )
  main.dataset.scene = home ? 'menu' : summary ? 'summary' : watching ? 'goal' : 'play'
  main.dataset.moment = intro >= 0 ? 'entrance' : finale >= 0 ? 'finale' : review >= 0 ? 'replay' : m.incident ? 'foul' : ''
  $('goalBurst').hidden =
    home || summary || intro >= 0 || review >= 0 || m.phase !== 'goal' || m.scoreLog.at(-1)?.team !== 0
}
function toMenu(page = 0) {
  clear()
  clearReplayWipe()
  clearScorePulse()
  clearSubToast()
  pendingSubLog.clear()
  lastScoreKey = -1
  wasAddedVisible = false
  setGoalBanner(null, null)
  forget()
  returnToPause = false
  home = true
  intro = finale = -1
  if (review >= 0) pitch?.endReview()
  clip = []
  summary = false
  review = -1
  reviewAuto = false
  reviewClipInfo = null
  if (menu.open) closeMenu()
  audio.intensity(0)
  pitch?.setScoringClub?.(null)
  pitch?.setLateDrama?.(0)
  // A hidden button cannot take the focus.
  $('lobby').hidden = false
  flow.open(page)
  layout()
  suspendIfIdle()
}
/** Nothing from the match before is shown or said again. */
function forget() {
  owed = 0
  lastGoal = []
  lastPlay = []
  frames = []
  chance = null
  shownLast = false
  lastAdded = 0
  audio.goalSide(true)
}
async function start() {
  if (starting) return
  starting = true
  closeChoice()
  audio.enable()
  if (!pitch) {
    $('loadPitch').hidden = false
    await prepare()
    if (!pitch) {
      starting = false
      return
    }
  }
  const ground = flow.league.current ? leagueGround(setup.pair[0]) : select('ground').value
  const sky = flow.league.current ? flow.league.weather : (select('weather').value as Weather)
  main.dataset.weather = sky
  pitch.setGround(ground, sky)
  const [ours, theirs] = setup.kits
  pitch.setKits(ours, theirs, setup.away)
  // The crowd, the mountains and the earth are pictures of their own. The first look at a ground is not a bare one,
  // and a picture that never comes keeps nobody waiting for long.
  const art = pitch.artReady(4000)
  if (art) {
    $('loadPitch').hidden = false
  }
  await Promise.all([art, Promise.race([pitch.featuredReady(), new Promise(resolve => setTimeout(resolve, 4000))])])
  $('loadPitch').hidden = true
  starting = false
  matchKits = [ours, theirs]
  try {
    localStorage.setItem(
      '92.club',
      JSON.stringify({ club: ours, rival: theirs, updatedAt: Date.now() }),
    )
  } catch {
    /* Session only. */
  }
  pitchMapEl.style.setProperty('--team0', teams[ours].primary)
  pitchMapEl.style.setProperty('--rim0', teams[ours].secondary)
  pitchMapEl.style.setProperty('--team1', teams[theirs].primary)
  pitchMapEl.style.setProperty('--rim1', teams[theirs].secondary)
  mapW = mapH = meterW = 0
  lastMarkerX = lastMarkerY = lastBullX = lastBullY = NaN
  lastEnergyPct = lastEnergyTone = lastPowerKey = -1
  wasSweet = false
  meterEl.classList.remove('sweet')
  clear()
  clearReplayWipe()
  clearScorePulse()
  clearSubToast()
  pendingSubLog.clear()
  lastScoreKey = 0
  wasAddedVisible = false
  setGoalBanner(null, null)
  forget()
  clubs = setup.clubs
  m = new Match(
    flow.league.current?.minutes ?? +select('duration').value,
    flow.league.current?.difficulty ?? +select('difficulty').value,
    flow.shape,
    false,
    setup.away,
    Math.random() * Math.PI * 2,
  )
  m.scenes = true
  m.surface = surfaceOf(ground === 'skardu', sky)
  audio.ground(ground as audio.Ground)
  audio.setWeather(sky)
  pitch.warm()
  pitch.resetPitchEffects()
  pitch.cleanKits()
  pitch.setScoringClub?.(null)
  pitch.setLateDrama?.(0)
  const homeCodeKit = m.away ? theirs : ours
  const awayCodeKit = m.away ? ours : theirs
  clubCodes = [teams[homeCodeKit].code, teams[awayCodeKit].code]
  setup.setRoster(m, flow.order)
  const chosenMentality = select('mentality').value as TacticalMentality
  applyMentality(
    MENTALITY_ORDER.includes(chosenMentality) ? chosenMentality : 'balanced',
    false,
  )
  addedEl.classList.remove('reveal')
  addedEl.hidden = true
  home = summary = false
  review = -1
  reviewAuto = false
  reviewClipInfo = null
  shownMoment = ''
  asked = false
  pointAt('')
  until = 0
  intro = prefersReduced.matches ? -1 : 0
  finale = -1
  leagueResult = undefined
  clip = []
  $('formationBoard').innerHTML = setup.lineup(m)
  coach.begin()
  coachEl.hidden = true
  caption(ground === 'skardu' ? 'Shaheen Ground, Skardu' : grounds.find(g => g.id === ground)!.name, setup.title)
  prev = performance.now()
  layout()
  wake()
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
// At half time there is a match to lose, so leaving asks first, as it does during play.
$('exit').onclick = () => (m.phase === 'interval' ? openMenu('leave') : toMenu())
// One dialog, one thing at a time. Every screen below the first has Back, and the first says how to leave.
type View = 'pause' | 'guide' | 'settings' | 'team' | 'leave'
const views: Record<View, [part: string, title: string]> = {
  pause: ['pauseList', 'Paused'],
  guide: ['guide', 'How to play'],
  settings: ['options', 'Settings'],
  team: ['teamSheet', 'Team'],
  leave: ['leave', 'Leave this match?'],
}
let view: View = 'pause'
/** The screen the dialog opened on. Back returns here, and from here it closes. */
let firstView: View = 'pause'
const howTo = guide(menu)
function show(next: View) {
  const last = view
  view = next
  for (const [name, [part]] of Object.entries(views)) $(part).hidden = name !== next
  menu.dataset.view = next
  $('menuTitle').textContent = next === 'team' ? clubs[0] : next === 'pause' && summary ? 'Half time' : views[next][1]
  $('menuBack').hidden = next === firstView || next === 'leave'
  $('quit').hidden = home || (next !== 'pause' && next !== 'leave')
  $('quit').classList.toggle('danger', next === 'leave')
  $('resume').textContent = next === 'leave' ? 'Keep playing' : home ? 'Done' : summary ? 'Back to half time' : 'Resume'
  if (next === 'pause') pauseRows()
  if (next === 'guide') howTo.open()
  if (next === 'settings') {
    $('stickRow').hidden = !touching.matches
    for (const id of ['stickSide', 'angle', 'quality']) $(id).dispatchEvent(new Event('sync'))
  }
  if (next === 'team') openTeam()
  if (next === 'leave')
    $('leaveNote').textContent = flow.league.current
      ? 'This match will not count. You can play it again from the league table.'
      : 'The score is ' + clubs[0] + ' ' + m.stats[0].goals + ' – ' + m.stats[1].goals + ' ' + clubs[1] + '. It will not be kept.'
  const body = menu.querySelector('.menuBody')!
  body.scrollTop = 0
  // The row that was pressed has gone. Whoever steers goes on from the top of the new page, or from
  // the row he came from. The way back to the game is the safe place on the first and the last page.
  if (menu.open && deviceUsed() !== 'touch') {
    const from = next === 'pause' ? { guide: 'toGuide', settings: 'toSettings', team: 'manage', pause: '', leave: '' }[last] : ''
    const to = from ? $(from) : next === 'pause' || next === 'leave' ? $('resume') : choices(body)[0]
    to?.focus({ preventScroll: true })
  }
}
/** The same four rows whenever the match is paused. One that is no use just now says why. */
function pauseRows() {
  $('pauseStats').textContent = home
    ? ''
    : clubs[0] + ' ' + m.stats[0].goals + ' – ' + m.stats[1].goals + ' ' + clubs[1]
  const row = (id: string, on: boolean, words: string) => {
    const b = $(id) as HTMLButtonElement
    b.disabled = !on
    setText(b.querySelector('small')!, words)
  }
  const started = intro < 0 && (finale < 0 || m.phase === 'interval')
  const team = started && review < 0 && (m.live || !!m.dead || !!m.incident || m.phase === 'interval')
  row('manage', team, team ? 'Substitutes and formation' : started ? 'When play goes on' : 'Once the match has started')
  // At half time the last goal has its own button on the sheet.
  $('recent').hidden = summary
  const seen = team && justNow().length > 2
  row('recent', seen, seen ? 'Slow it down and look again' : review >= 0 ? 'You are watching it' : 'Nothing to replay yet')
}
function openMenu(first: View) {
  if (menu.open) return
  clear()
  owed = 0
  firstView = first
  view = first
  show(first)
  menu.showModal()
  // A closed dialog cannot be scrolled, so a long page is put back to its top here.
  menu.querySelector('.menuBody')!.scrollTop = 0
  // Start on the way back to the game, never on the way out of it.
  $('resume').focus({ preventScroll: true })
  audio.quiet(true)
  suspendIfIdle()
}
/** One step back: to the first screen of the dialog, or out of it. */
function menuBack() {
  if (view === firstView) closeMenu()
  else show(firstView)
}
const pause = () => openMenu('pause')
let selected = 9
/** Has he chosen a man or a substitute himself? Until then the page only suggests who is tired. */
let picked = false
function openTeam() {
  select('shape').value = m.shape
  $('shape').dispatchEvent(new Event('sync'))
  picked = false
  selected = m.players
    .slice(1, 11)
    .filter((p) => !p.sentOff)
    .reduce((a, b) => (a.energy < b.energy ? a : b)).i
  teamSheet()
}
function teamSheet() {
  const team = m.players.slice(1, 11)
  const rosterName = (number: number) => identityForRosterSlot(matchKits[0], number).fullName
  const player = m.players[selected]
  setText($('playerDetails'), rosterName(player.number) + ' · ' + Math.round(100 * player.energy) + '% stamina')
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
      el.setAttribute('aria-label', rosterName(p.number) + ', ' + Math.round(p.energy * 100) + '% stamina')
      el.disabled = p.sentOff
      if (p.sentOff || p.yellows) el.dataset.booked = p.sentOff ? 'red' : 'yellow'
      el.onclick = () => {
        selected = p.i
        picked = true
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
    ...available.map((r) => new Option(r.number + '  ' + rosterName(r.number), String(r.number))),
  )
  if (available.some((r) => String(r.number) === choice)) select('reserve').value = choice
  const queued = m.changes.has(selected)
  $('reserve').parentElement!.hidden = !available.length || queued
  $('reserveName').firstElementChild!.textContent = select('reserve').selectedOptions[0]?.text ?? ''
  $('replace').hidden = !available.length && !queued
  // Blue means go on, so it stays with Resume until he is making a change on purpose.
  $('replace').classList.toggle('gold', picked && !queued)
  $('replace').textContent = queued
    ? 'Cancel change for ' + m.players[selected].name
    : 'Replace ' + m.players[selected].name
  const pending = [...m.changes].map(
    ([i, n]) => m.bench.find((r) => r.number === n)!.name + ' for ' + m.players[i].name,
  )
  $('changes').textContent = pending.length
    ? 'At the next stoppage: ' + pending.join(', ')
    : !available.length
      ? 'All five substitutes used'
      : m.phase === 'play' || m.incident
        ? 'Changes are made when play next stops.'
        : 'Changes are made at once.'
}
const lineOf = (position = '') =>
  /B$|^DF/.test(position) ? 'Defender' : /M$|^MF/.test(position) ? 'Midfielder' : position === 'GK' ? 'Goalkeeper' : position ? 'Forward' : ''
$('reserveName').onclick = () => {
  const bench = clubReserves(matchKits[0])
  choose({
    title: 'Coming on',
    value: select('reserve').value,
    options: Array.from(select('reserve').options, (o) => ({
      value: o.value,
      name: o.text,
      note: lineOf(bench.find((r) => String(r.number) === o.value)?.position),
    })),
  }, (value) => {
    select('reserve').value = value
    picked = true
    teamSheet()
  })
}
$('replace').onclick = () => {
  if (m.changes.delete(selected)) {
    pendingSubLog.delete(selected)
  } else {
    const outName = m.players[selected]?.name ?? ''
    const resNum = +select('reserve').value
    const inName = m.bench.find((r) => r.number === resNum)?.name ?? ''
    m.substitute(selected, resNum)
    if (m.changes.has(selected) && inName) {
      pendingSubLog.set(selected, { outName, inName, inNumber: resNum })
    } else if (!summary && m.phase !== 'interval' && m.players[selected]?.number === resNum && inName) {
      showSubToast([{ inName, outName }])
    }
  }
  picked = false
  teamSheet()
}
select('shape').onchange = () => {
  m.shape = select('shape').value as Shape
  teamSheet()
}
$('manage').onclick = () => show('team')
$('toGuide').onclick = () => show('guide')
$('toSettings').onclick = () => show('settings')
$('menuBack').onclick = menuBack
$('quit').onclick = () => (view === 'leave' ? toMenu() : show('leave'))
$('halfTeam').onclick = () => openMenu('team')
$('halfSettings').onclick = () => openMenu('settings')
$('pause').onclick = pause
$('help').onclick = () => openMenu('guide')
$('settings').onclick = () => openMenu('settings')
function closeMenu() {
  // A list left open inside a closed page would go on blocking everything around it.
  closeChoice()
  audio.quiet(document.hidden)
  menu.close()
}
$('resume').onclick = $('close').onclick = closeMenu
const arrows: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}
/** Says what chooses and what goes back, from the first time somebody steers a menu without a pointer. */
function steering(by: 'keys' | 'pad' | '') {
  const root = document.documentElement
  if ((root.dataset.steer ?? '') === by) return
  if (!by) delete root.dataset.steer
  else {
    root.dataset.steer = by
    const words = by === 'pad' ? dressed('[down] Choose  [right] Back') : dressed('[Enter] Choose  [Esc] Back')
    for (const hint of main.querySelectorAll('.steerHint')) hint.innerHTML = words
  }
}
window.addEventListener('pointerdown', () => steering(''), true)
/** The menu knows best what lies which way on its own pages. */
const steerHome: (dx: number, dy: number) => void = (dx, dy) => (flow.navigate as (dx: number, dy?: number) => void)(dx, dy)
menu.onkeydown = (e) => {
  const step = arrows[e.key]
  if (step) {
    steering('keys')
    // A slider keeps left and right for itself.
    if (step[0] && e.target instanceof HTMLInputElement && e.target.type === 'range') return
    e.preventDefault()
    moveFocus(menu, ...step, $('resume'))
    return
  }
  // P pauses, so P also plays on.
  if (e.code !== 'KeyP' || home || e.repeat || e.target instanceof HTMLSelectElement) return
  e.preventDefault()
  e.stopPropagation()
  closeMenu()
}
menu.oncancel = (e) => {
  // Escape goes back one screen, as Back does everywhere else.
  e.preventDefault()
  menuBack()
}
menu.onclose = () => {
  prev = performance.now()
  owed = 0
  reviewDirty = true
  audio.quiet(document.hidden)
  wake()
}
// The final whistle. The result is saved before anything is shown, so leaving during
// the celebrations never costs a league match.
function finish() {
  const [a, b] = m.stats
  const abandoned = m.forfeitedBy
  // One whole match is enough of the tips, whatever was left to say.
  coach.stop()
  leagueResult =
    abandoned === null
      ? flow.league.finish(a.goals, b.goals)
      : flow.league.finish(abandoned === 0 ? 0 : 3, abandoned === 0 ? 3 : 0)
  const champions = leagueResult === 'League champions'
  const won = abandoned === null ? a.goals - b.goals : abandoned === 0 ? -1 : 1
  commentary.finished(m, champions)
  if (won || champions) audio.cue(champions ? 'trophy' : won > 0 ? 'victory' : 'defeat', 1.3)
  if (prefersReduced.matches || abandoned !== null) {
    report()
    return
  }
  owed = 0
  clear()
  clearReplayWipe()
  setGoalBanner(null, null)
  finale = 0
  scenic = 'end'
  layout()
  audio.intensity(won > 0 || champions ? 0.7 : 0.2)
  caption(champions ? 'League champions' : 'Full time', champions || won > 0 ? clubs[0] : won < 0 ? clubs[1] : score())
  wake()
}
/** Walks the players off at the break, or back out for the second half. */
function breakScene(kind: 'off' | 'on') {
  if (prefersReduced.matches) {
    if (kind === 'off') report()
    return
  }
  owed = 0
  clear()
  clearReplayWipe()
  setGoalBanner(null, null)
  finale = 0
  scenic = kind
  layout()
  audio.intensity(kind === 'on' ? 0.45 : 0.25)
  caption(kind === 'on' ? 'Second half' : 'Half time', score())
  wake()
}
/** Where the picture of the match goes. Made when it is first needed: until the pitch is up there is no canvas on the page. */
let photo: HTMLCanvasElement | undefined
/** One frame of how it ended, kept as a flat picture behind the numbers, so the 3D view can rest. */
function photograph(champions: boolean) {
  if (!photo) {
    photo = document.createElement('canvas')
    photo.id = 'resultPhoto'
    photo.setAttribute('aria-hidden', 'true')
    main.append(photo)
  }
  const { clientWidth: w, clientHeight: h } = photo
  const source = document.querySelector<HTMLCanvasElement>('body > canvas')!
  const g = photo.getContext('2d')
  // Without a frame the painted ground from the menu stands in for it.
  photo.classList.add('empty')
  if (!w || !h || !g || recovering) return
  // The scenes frame themselves for the shape they are given, so they are given the shape of the
  // space beside the sheet, and the picture is stretched back to it. Their film bars stay outside.
  const bar = 0.045
  const { camera } = pitch
  const wide = camera.aspect
  camera.aspect = (w / h) * (1 - 2 * bar)
  try {
    const half = m.phase === 'interval'
    const at = half ? 5.8 : pitch.bestMoment(m, champions)
    // A group is further from the camera than two men, and a still has no time to come closer.
    if (!half && w > h * 0.7) camera.zoom = m.stats[0].goals > m.stats[1].goals ? 1.3 : 1.1
    // The bodies are drawn in batches that need a frame or two to settle after a jump in time.
    for (let k = 2; k >= 0; k--)
      if (half) pitch.halfTime(m, at - k / 30, 'off')
      else pitch.fullTime(m, at - k / 30, champions)
    const scale = Math.min(devicePixelRatio, 1.5)
    photo.width = Math.round(w * scale)
    photo.height = Math.round(h * scale)
    g.imageSmoothingQuality = 'high'
    g.drawImage(source, 0, source.height * bar, source.width, source.height * (1 - 2 * bar), 0, 0, photo.width, photo.height)
    photo.classList.remove('empty')
  } catch (error) {
    console.error(error)
  } finally {
    camera.aspect = wide
    camera.zoom = 1
    camera.updateProjectionMatrix()
  }
}
function report() {
  summary = true
  owed = 0
  clear()
  clearReplayWipe()
  layout()
  suspendIfIdle()
  main.scrollTop = 0
  audio.intensity(0.08)
  photograph(leagueResult === 'League champions')
  const [a, b] = m.stats
  const summaryEl = $('summary')
  const homeTeam = Number(m.away)
  const homeKitIdx = matchKits[homeTeam]
  const awayKitIdx = matchKits[1 - homeTeam]
  summaryEl.style.setProperty('--home-color', teams[homeKitIdx].primary)
  summaryEl.style.setProperty('--away-color', teams[awayKitIdx].primary)
  main.dataset.result =
    m.phase === 'interval' ? 'half' : a.goals > b.goals ? 'win' : a.goals === b.goals ? 'draw' : 'loss'
  summaryEl.querySelector('h2')!.textContent =
    m.phase === 'interval'
      ? 'Half time'
      : a.goals > b.goals
        ? 'Victory'
        : a.goals === b.goals
          ? 'Draw'
          : 'Defeat'
  $('finalScore').textContent = score()
  const scorersEl = $('scorers')
  if (m.scoreLog.length) {
    const formatGoalRow = (g: (typeof m.scoreLog)[number]) => {
      const ast = g.assist ? ` <span class="gAst">from ${g.assist}</span>` : ''
      const bdg = g.badge ? ` <em class="gTag">${g.badge}</em>` : ''
      return `<span><b>${g.name}</b> ${minuteOf(g)}${ast}${bdg}</span>`
    }
    const homeGoals = m.scoreLog
      .filter((g) => g.team === homeTeam)
      .map(formatGoalRow)
      .join('')
    const awayGoals = m.scoreLog
      .filter((g) => g.team !== homeTeam)
      .map(formatGoalRow)
      .join('')
    scorersEl.innerHTML = `<div class="scorerCol home">${homeGoals}</div><div class="scorerCol away">${awayGoals}</div>`
  } else {
    scorersEl.textContent = ''
  }
  const possA = a.possessionTime || a.seconds
  const possB = b.possessionTime || b.seconds
  const possTotal = possA + possB
  const share = possTotal ? Math.round((possA / possTotal) * 100) : 50
  const passPctA = a.passes ? Math.round((a.completed / a.passes) * 100) : 0
  const passPctB = b.passes ? Math.round((b.completed / b.passes) * 100) : 0
  const rows: [string | number, string, string | number, number, number][] = [
    [share + '%', 'Possession', 100 - share + '%', share, 100 - share],
    [`${a.shots} (${a.target})`, 'Shots (on target)', `${b.shots} (${b.target})`, a.shots, b.shots],
    [a.xg.toFixed(2), 'Expected goals', b.xg.toFixed(2), a.xg, b.xg],
    [passPctA + '%', 'Pass accuracy', passPctB + '%', passPctA, passPctB],
    [a.saves, 'Saves', b.saves, a.saves, b.saves],
    [a.fouls, 'Fouls', b.fouls, a.fouls, b.fouls],
  ]
  $('report').innerHTML = rows
    .map(([x, label, y, numA, numB]) => {
      const [homeValue, awayValue] = m.away ? [y, x] : [x, y]
      const [left, right] = m.away ? [numB, numA] : [numA, numB]
      const total = Math.max(0.01, left + right)
      const hRatio = left + right > 0 ? left / total : 0
      const aRatio = left + right > 0 ? right / total : 0
      return `<div style="--home:${hRatio};--away:${aRatio}"><b>${homeValue}</b><span>${label}</span><b>${awayValue}</b></div>`
    })
    .join('')
  const abandoned = m.forfeitedBy
  if (m.phase !== 'full') leagueResult = undefined
  const motmEl = $('motm')
  if (abandoned !== null) {
    summaryEl.querySelector('h2')!.textContent = 'Match abandoned'
    scorersEl.textContent =
      clubs[abandoned] +
      ' have fewer than seven players.' +
      (leagueResult ? ' League win awarded to ' + clubs[1 - abandoned] + ' (3–0).' : '')
    motmEl.hidden = true
  } else if (m.phase === 'full') {
    const ratings = m.playerRatings()
    const star = ratings.find((r) => r.motm) ?? ratings[0]
    if (star) {
      const starKit = matchKits[star.team]
      const starCode = teams[starKit].code
      const bits: string[] = []
      const count = (n: number, word: string) => n && bits.push(n + ' ' + word + (n > 1 ? 's' : ''))
      count(star.goals, 'goal')
      count(star.assists, 'assist')
      count(star.saves, 'save')
      motmEl.innerHTML =
        `<span class="motmLabel">Player of the match</span>` +
        `<strong class="motmName">${star.name}</strong>` +
        `<span class="motmClub">${starCode}</span>` +
        (bits.length ? `<span class="motmStat">${bits.join(', ')}</span>` : '') +
        `<b class="motmScore">${star.rating.toFixed(1)}</b>`
      motmEl.hidden = false
    } else {
      motmEl.hidden = true
    }
  } else {
    motmEl.hidden = true
  }
  $('leagueResult').hidden = !leagueResult
  $('leagueResult').textContent = leagueResult || ''
  const champions = leagueResult === 'League champions'
  if (champions) {
    main.dataset.result = 'title'
    summaryEl.querySelector('h2')!.textContent = 'Champions'
  }
  const half = m.phase === 'interval'
  $('continue').textContent = half ? 'Start second half' : leagueResult ? 'League table' : 'Rematch'
  $('halfTeam').hidden = $('halfSettings').hidden = !half
  $('again').hidden = lastGoal.length < 2
  $('exit').textContent = half ? 'Leave' : 'Main menu'
  if (deviceUsed() !== 'touch') $('continue').focus({ preventScroll: true })
}
function proceed() {
  if (m.phase === 'interval') {
    m.secondHalf()
    wasAddedVisible = false
    addedEl.classList.remove('reveal')
    frames = []
    lastPlay = []
    chance = null
    lastAdded = owed = 0
    summary = false
    layout()
    wake()
    breakScene('on')
  } else if (flow.league.current) toMenu(3)
  else start()
}
$('continue').onclick = proceed
function caption(label: string, text: string) {
  setText(highlightSmallEl, label)
  setText(highlightBoldEl, text)
}
const scrub = $('scrub') as HTMLInputElement
const iconPause = icon('M8 6v12m8-12v12')
const iconPlay = icon('M7 4l12 8-12 8Z')
function freeze(value: boolean) {
  if (!value && reviewPaused && review >= 0 && review >= clip.at(-1)!.time - 0.001) {
    review = clip[0].time
    reviewIndex = 0
    reviewGoalSounded = clip[0].goal >= 0
    audio.intensity(0.18)
    scrub.value = '0'
    reviewDirty = true
  }
  reviewPaused = value
  if (!value) scrub.removeAttribute('aria-valuetext')
  detailEl.hidden = !value || review < 0
  if (value) { reviewDirty = true; wake() }
  $('freeze').innerHTML = value ? iconPlay : iconPause
  $('freeze').setAttribute('aria-label', value ? 'Play replay' : 'Pause replay')
  if (!value) wake()
}
$('freeze').onclick = () => freeze(!reviewPaused)
function updateReplayBug(liveSpeed?: number) {
  // The director ramps speed around impact. A fixed multiplier in the
  // controls would contradict the live number in the corner.
  const label = reviewAuto ? 'Auto' : reviewRate === 0.125 ? '⅛×' : reviewRate + '×'
  if (rateBtn.textContent !== label) {
    setText(rateBtn, label)
    rateBtn.setAttribute('aria-label', 'Change replay speed, currently ' + (reviewAuto ? 'automatic' : label))
  }
  if (reviewAuto) {
    const speedText = (liveSpeed ?? reviewRate).toFixed(2) + '×'
    setText(replayCamTagEl, `${REPLAY_BUG_LABELS[reviewAngle]}, ${speedText}`)
  } else {
    setText(replayCamTagEl, REPLAY_BUG_LABELS[reviewAngle])
  }
}
function setReplayAngle(next: ReplayAngle, manual = true) {
  reviewAngle = next
  pendingReplayAngle = null
  if (manual) reviewAuto = false
  setText(reviewAngleBtn, REPLAY_ANGLE_LABELS[next])
  updateReplayBug()
  reviewDirty = true
  wake()
}
function cycleReplayAngle(dir = 1) {
  if (wiping) return
  const angles = pitch?.REPLAY_ANGLES ?? FALLBACK_REPLAY_ANGLES
  const baseAngle = pendingReplayAngle ?? reviewAngle
  const idx = angles.indexOf(baseAngle)
  const next = angles[(idx + dir + angles.length) % angles.length]
  reviewAuto = false
  if (reviewPaused) {
    if (wipePending) clearReplayWipe()
    if (next === 'Contact') frameContact()
    setReplayAngle(next)
    return
  }
  pendingReplayAngle = next
  triggerReplayWipe(() => {
    pendingReplayAngle = null
    setReplayAngle(next, true)
  })
}
reviewAngleBtn.onclick = () => cycleReplayAngle(1)
rateBtn.onclick = () => {
  reviewAuto = false
  reviewRate = reviewRate === 1 ? 0.125 : reviewRate === 0.125 ? 0.25 : reviewRate === 0.25 ? 0.55 : 1
  updateReplayBug()
}
function seekTime(time: number) {
  if (review < 0 || wiping || !clip.length) return
  if (wipePending) clearReplayWipe()
  reviewAuto = false
  const start = clip[0].time, end = clip.at(-1)!.time
  review = Math.max(start, Math.min(end, time))
  scrub.valueAsNumber = Math.round(1000 * (review - start) / (end - start))
  reviewIndex = Math.min(clip.length - 2, pictureIndex(clip, review))
  reviewGoalSounded = clip[pictureIndex(clip, review)].goal >= 0
  freeze(true)
  updateReplayBug()
}
function seekReplay(value: number) {
  if (review < 0 || !clip.length) return
  seekTime(clip[0].time + (clip.at(-1)!.time - clip[0].time) * value / 1000)
}
function stepReview(dir: number) {
  if (review < 0 || !clip.length) return
  seekTime(clip[adjacentPicture(clip, review, dir)].time)
}
function frameContact(mark = nearestMark(marks, review)) {
  const f = clip[pictureIndex(clip, review)]
  const close = mark && Math.abs(mark.at - review) < .55
  const actor = close ? mark.by : f.owner
  reviewView = contactView(close ? clip[mark.index] : f, actor)
}
function inspectMoment(dir = 0) {
  if (review < 0 || wiping) return
  let mark: Mark | undefined
  if (dir < 0) {
    for (const cue of marks) if (cue.at < review - 1e-5) mark = cue
    mark ??= marks.at(-1)
  } else if (dir > 0) {
    mark = marks.find(cue => cue.at > review + 1e-5) ?? marks[0]
  } else {
    mark = selectedMark ? marks[(marks.indexOf(selectedMark) + 1) % marks.length] : firstLook(marks)
  }
  selectedMark = mark
  seekTime(mark?.at ?? review)
  frameContact(mark)
  setReplayAngle(mark?.flag ? 'TacticalHigh' : mark?.kind === 'goal' ? 'GoalNet' : 'Contact')
}
function syncReview(frame: Frame) {
  const mark = nearestMark(marks, review)
  const offset = mark ? Math.round(1000 * (review - mark.at)) : 0
  const near = mark && Math.abs(offset) <= 550
  if (reviewView) {
    reviewView.still = reviewPaused
    reviewView.flag = near && mark.flag && Math.abs(offset) <= 300 ? mark.flag : undefined
  }
  const seconds = (review - clip[0].time).toFixed(reviewPaused ? 3 : 1)
  setText(timecode, seconds + ' s')
  if (!reviewPaused) return
  const who = near && mark.player
  const name = near ? mark.name + (who ? ' · ' + who : '') : 'Open play'
  const instant = !near ? '' : offset === 0 ? 'Contact' : (offset > 0 ? '+' : '−') + Math.abs(offset) + ' ms'
  const position = 'Frame ' + (pictureIndex(clip, review) + 1) + ' / ' + clip.length
  const speed = Math.round(frame.velocity.length() * 3.6) + ' km/h'
  const value = near && mark.flag ? mark.flag.margin.toFixed(2) + ' m beyond' :
    near && !offset && !['play','shot','touch'].includes(mark.kind) ? '' : instant
  const caption = [position, value, speed].filter(Boolean).join('  ·  ')
  scrub.setAttribute('aria-valuetext', name + ', ' + caption)
  setText($('reviewPlay'), name)
  setText($('reviewReadout'), caption)
  setText($('reviewHint'), touching.matches ? 'Drag to orbit · Pinch to zoom' : 'Drag to orbit · Scroll to zoom')
}
$('stepBack').onclick = () => stepReview(-1)
$('stepNext').onclick = () => stepReview(1)
momentBtn.onclick = () => inspectMoment()
scrub.oninput = () => seekReplay(scrub.valueAsNumber)
scrub.onpointerup = () => {
  const mark = nearestMark(marks, review)
  if (mark && Math.abs(mark.at - review) < .055) seekTime(mark.at)
}

// Only a replay consumes these gestures. The live stick and set-piece
// controls keep their existing dead zones and never see review drags.
const fingers = new Map<number, [number, number]>()
function orbit(yaw: number, up: number, scale = 1) {
  if (review < 0 || !reviewView || wiping || menu.open) return
  if (wipePending) clearReplayWipe()
  if (reviewAngle !== 'Contact') frameContact()
  if (!reviewPaused) freeze(true)
  reviewView.yaw += yaw
  reviewView.height = Math.max(-.08, Math.min(1.34, reviewView.height + up))
  reviewView.zoom = Math.min(2.8, Math.max(.31, reviewView.zoom * scale))
  setReplayAngle('Contact')
}
window.addEventListener('pointerdown', (e) => {
  if (review < 0 || menu.open || !(e.target instanceof HTMLCanvasElement) || e.button !== 0) return
  e.target.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, [e.clientX, e.clientY])
})
window.addEventListener('pointermove', (e) => {
  const point = fingers.get(e.pointerId)
  if (!point || review < 0) return
  const dx = e.clientX - point[0], dy = e.clientY - point[1]
  if (!dx && !dy) return
  if (fingers.size === 1) orbit(-dx * .009, dy * .005)
  else for (const other of fingers.values()) if (other !== point) {
    const distance = Math.hypot(e.clientX - other[0], e.clientY - other[1])
    if (distance > 10) orbit(0, 0, Math.max(10, Math.hypot(point[0] - other[0], point[1] - other[1])) / distance)
    break
  }
  point[0] = e.clientX
  point[1] = e.clientY
})
window.addEventListener('lostpointercapture', (e) => fingers.delete(e.pointerId))
window.addEventListener('wheel', (e) => {
  if (review < 0 || e.ctrlKey || menu.open || !(e.target instanceof HTMLCanvasElement)) return
  e.preventDefault()
  orbit(0, 0, Math.exp(Math.min(.25, Math.max(-.25, e.deltaY * .0016))))
}, { passive: false })
$('recent').onclick = () => {
  closeMenu()
  replay('paused')
}
/** The play going on now once there is enough of it to watch, or the one before the ball went dead. */
const justNow = () =>
  frames.length > 2 && (frames.at(-1)!.time - frames[0].time > 1.5 || lastPlay.length < 3 ||
    frames.some(f => f.cue?.kind === 'call' || f.cue?.kind === 'shot' || f.cue?.kind === 'touch')) ? frames : lastPlay
/** 67′, or 90+2′ in added time. */
const minuteOf = (goal: { minute: number; extra?: number }) => goal.minute + (goal.extra ? '+' + goal.extra : '') + '′'
/** The angles of a goal, first to last. The second is never the one the goal before it had. */
function goalAngles(): ReplayAngle[] {
  const meta = m.lastGoalMeta
  const far = meta?.distanceM ?? 18
  const fits: ReplayAngle[] =
    meta?.shotType === 'header' ? ['StrikerLow', 'GoalNet'] : far >= 23 ? ['BehindGoal', 'StrikerLow'] : far <= 13 ? ['GoalNet', 'BehindGoal'] : ['BehindGoal', 'GoalNet', 'StrikerLow']
  const fresh = fits.filter((a) => a !== lastSecondAngle)
  const second = fresh[Math.floor(Math.random() * fresh.length)]
  lastSecondAngle = second
  // The very best are worth a third look.
  if (meta && ['STAR STRIKE', 'TOP BINS', 'SCREAMER'].includes(meta.badge))
    return second === 'GoalNet' ? ['Director', 'GoalNet', 'BehindGoal'] : ['Director', second, 'GoalNet']
  return Math.random() < 0.3 && second !== 'StrikerLow' ? ['StrikerLow', second] : ['Director', second]
}
/** 'goal' goes on to the kick-off, 'again' looks at that goal once more, 'paused' ends back in the menu. */
type ReplayKind = 'goal' | 'again' | 'chance' | 'last' | 'paused'
function replay(kind: ReplayKind) {
  if (!onPitch() && !summary) return
  if (review >= 0 || wiping || menu.open || home) return
  const seen = kind === 'chance' ? chance : null
  const next = kind === 'last' || kind === 'paused' ? justNow()
    // The chance belongs to the play that has just ended, however short that was.
    : seen ? (frames.length > 2 ? frames : lastPlay).filter((f) => f.time > seen.from - 1.3 && f.time < seen.at + 0.5) : lastGoal
  if (next.length < 3) return
  clear()
  if (kind === 'goal' || kind === 'chance') wipeTo(() => showClip(kind, next, seen))
  else {
    clearReplayWipe()
    showClip(kind, next, seen)
  }
}
function showClip(kind: ReplayKind, next: Frame[], seen: Chance | null) {
  clip = next
  owed = 0
  reviewGoal = kind === 'goal' || kind === 'again'
  // Possession has often changed hands since, so the end where it happened decides.
  const end = clip.at(-1)!.ball.x - 52.5
  reviewSide = reviewGoal ? clip.at(-1)!.side : seen ? (seen.x > 52.5 ? 1 : -1) : Math.abs(end) > 15 ? Math.sign(end) : m.dir(m.possession)
  returnToPause = kind === 'paused'
  reviewRate = seen ? 0.8 : 0.55
  reviewFrom = clock
  freeze(false)
  scrub.value = '0'
  reviewIndex = 0
  review = clip[0].time
  reviewFromGoal = kind === 'goal'
  reviewPass = 1
  reviewGoalSounded = false
  reviewClipInfo = pitch?.analyzeClip ? pitch.analyzeClip(clip) : null
  marks = reviewMarks(clip)
  const key = firstLook(marks)
  selectedMark = undefined
  const startFrame = key ? clip[key.index] : clip[0]
  reviewView = contactView(startFrame, key?.by ?? startFrame.owner)
  if (reviewClipInfo && key?.kind === 'shot') reviewClipInfo.tStrike = key.at
  reviewPeak = seen ? seen.at : reviewClipInfo?.tGoal ?? -1
  reviewShooter = seen ? seen.by : reviewClipInfo?.scorer ?? -1
  reviewAuto = (reviewGoal || !!seen) && !prefersReduced.matches && reviewClipInfo !== null && reviewPeak >= 0
  const either = (a: ReplayAngle, b: ReplayAngle) => (Math.random() < 0.5 ? a : b)
  reviewPlan = !reviewAuto ? ['Director']
    : !seen ? goalAngles()
    : [seen.kind === 'post' ? 'GoalNet' : seen.kind === 'save' ? either('BehindGoal', 'StrikerLow') : either('BehindGoal', 'Director')]
  setReplayAngle(reviewPlan[0], false)
  if (reviewAuto) updateReplayBug(replayPace())
  const t0 = clip[0].time
  const span = Math.max(0.001, clip.at(-1)!.time - t0)
  $('replayMarks').replaceChildren(...marks.map((mark) => {
    const tick = document.createElement('i')
    tick.className = 'scrubMark ' + mark.kind
    tick.style.left = (100 * (mark.at - t0) / span).toFixed(3) + '%'
    return tick
  }))
  momentBtn.title = key ? 'Inspect ' + key.name.toLowerCase() + ' (K) · Press again for the next event' : 'Inspect play (K)'
  audio.intensity(0.18)
  summary = false
  layout()
  commentary.review(marks, clip)
  if (seen) {
    const about = m.players[seen.kind === 'save' ? seen.keeper : seen.by]
    caption(seen.kind === 'post' ? 'Off the post' : seen.kind === 'save' ? 'Great save' : 'So close', about.name)
    const club = document.createElement('span')
    club.className = 'hlClub'
    club.textContent = ', ' + clubs[about.team]
    highlightBoldEl.append(club)
    setGoalBanner(null, null)
  } else if (!reviewGoal) {
    caption('Instant replay', 'Last play')
    setGoalBanner(null, null)
  } else {
    const lastRow = m.scoreLog.at(-1)
    caption('Instant replay', lastRow ? lastRow.name + ' ' + minuteOf(lastRow) : 'Goal')
    setGoalBanner(lastRow ? lastRow.team : null, m.lastGoalMeta)
  }
  wake()
}
/** How fast the clip runs just now: slow through the strike and what came of it. */
function replayPace() {
  return reviewAuto && reviewClipInfo && pitch.replaySpeedAt
    ? pitch.replaySpeedAt(review, reviewClipInfo.tStrike, reviewPeak, reviewRate)
    : reviewRate
}
/** Any button moves a dead ball along, once there has been time to see why. That press does nothing else. */
function hurry() {
  for (const k of hurryKeys) held.delete(k)
  padStrike = false
  if (!m.dead || m.dead.age <= 0.6) return
  chance = null
  const before = m.phase
  m.skipDead()
  if (m.phase === before) return
  sounds()
  if (m.phase === 'full') finish()
  else if (m.phase === 'interval') breakScene('off')
}
/** `tap` is a key or a controller button, which may have been meant for the play just gone. The Skip button never is. */
function skip(tap = false) {
  if (wiping) return
  if (tap && review >= 0 && clock - reviewFrom < 0.5) return
  if (tap && review < 0 && m.phase === 'goal') {
    if (m.timer < 1.1) return
    if (!prefersReduced.matches && lastGoal.length > 2) {
      replay('goal')
      return
    }
  }
  // Back to the match behind the boards, as it came. The menu and the results open at once.
  if (review >= 0 && !returnToPause && m.phase !== 'full' && m.phase !== 'interval') {
    wipeTo(leaveScene)
    return
  }
  clearReplayWipe()
  leaveScene()
}
function leaveScene() {
  owed = 0
  setGoalBanner(null, null)
  if (intro >= 0) {
    intro = -1
    clear()
    layout()
    wake()
    return
  }
  if (finale >= 0) {
    finale = -1
    if (scenic === 'on') {
      clear()
      layout()
      wake()
    } else report()
    return
  }
  if (m.incident && review < 0) {
    // A tap meant for the tackle must not throw the whole scene away.
    if (m.incident.age < 0.9) return
    m.skipIncident()
    sounds()
    // The whistle may have gone while the scene ran.
    if (m.phase === 'full') finish()
    else if (m.phase === 'interval') breakScene('off')
    else {
      clear()
      layout()
      wake()
    }
    return
  }
  clip = []
  const advance = review < 0 || reviewFromGoal
  if (review >= 0) pitch.endReview()
  fingers.clear()
  marks = []
  selectedMark = reviewView = undefined
  review = -1
  reviewFromGoal = false
  reviewAuto = false
  reviewClipInfo = null
  if (advance && m.phase === 'goal') {
    m.resumeGoal()
    sounds()
    frames = []
    lastPlay = lastGoal
  }
  // Watching a goal again from the results must not celebrate the win twice.
  if (m.phase === 'full') {
    if (advance) finish()
    else report()
  } else if (m.phase === 'interval') report()
  else {
    layout()
    wake()
  }
  if (returnToPause) {
    returnToPause = false
    pause()
  }
}
$('skip').onclick = () => skip()
$('again').onclick = () => replay('again')
function currentShotStyle(): ShotStyle {
  if (held.has('KeyQ') || padFinesse) return 'finesse'
  if (held.has('KeyC') || padDriven) return 'driven'
  if (held.has('KeyZ')) return 'chip'
  return 'normal'
}
// Arrow keys only know eight headings. Swing between neighbours over a few frames so a run bends
// instead of clicking round; a fresh start or a real cut still answers at once.
let keyX = 0, keyZ = 0, keyAt = 0
function steerKeys(now: number) {
  const x = Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft'))
  const z = Number(held.has('ArrowDown')) - Number(held.has('ArrowUp'))
  const size = Math.hypot(x, z)
  const ease = 1 - Math.exp(-Math.min(100, now - keyAt) / 48)
  keyAt = now
  if (!size) keyX = keyZ = 0
  else {
    const tx = x / size, tz = z / size
    if (keyX * tx + keyZ * tz < 0.4) {
      keyX = tx
      keyZ = tz
    } else {
      keyX += (tx - keyX) * ease
      keyZ += (tz - keyZ) * ease
      const length = Math.hypot(keyX, keyZ)
      keyX /= length
      keyZ /= length
    }
  }
}
// A press and release can both arrive between two rendered frames. Keep a
// short command in simulation time. Only a hold that began in defence may
// extend it, so losing the ball with Through held never sends the keeper out.
let keeperCall = -1
function keeperCommand() {
  if (keeperCall < 0) return false
  if (m.phase !== 'play' || !live() || m.possession === 0 || m.auto || m.shot ||
      (m.time >= keeperCall && !held.has('KeyE') && !contacts.has('through'))) {
    keeperCall = -1
    return false
  }
  return m.distance(1, m.ball.p.x) < 42
}
function input(): Input {
  steerKeys(performance.now())
  const x = keyX + sx + axisX
  const z = keyZ + sz + axisY
  // Rotate the same stick vector for movement, receiver selection and the arrow,
  // including the pan back to broadcast coverage after a dead ball.
  const yaw = pitch?.cameraInputYaw() ?? 0
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  // The same keys mean something else without the ball: Shoot chases, Through calls the keeper out.
  const defending = m.holder?.team !== 0 && !m.receiving
  return {
    x: x * cos - z * sin,
    z: x * sin + z * cos,
    analog: sx !== 0 || sz !== 0 || axisX !== 0 || axisY !== 0,
    sprint: rimRun || padRun || held.has('KeyW') || held.has('ShiftLeft') || held.has('ShiftRight'),
    press: defending && (held.has('KeyC') || padShield),
    chase: defending && (held.has('KeyD') || held.has('Space') || contacts.has('shoot') || padStrike),
    rush: keeperCommand() && defending,
    giveAndGo: held.has('KeyQ') || padFinesse,
    shield: held.has('KeyC') || padShield,
  }
}
type Delivery = 'pass' | 'lob'
let delivery: {
  source: string
  action: Delivery
  start: number
  owner: number
  phase: string
  wall: boolean
  heading?: number
} | undefined

// Separate a deliberately aimed pass from the runner's movement. The same
// heading drives the preview and the kick, even after releasing the stick.
function passDirection(keys: Input): Input {
  const angle = delivery?.heading
  return angle === undefined ? keys : { ...keys, x: Math.cos(angle), z: Math.sin(angle), freePass: true }
}

function turnPass(radians: number) {
  if (!delivery || m.phase !== 'play' || !radians) return
  if (delivery.heading === undefined) {
    const dir = m.aimDirection(input())
    delivery.heading = Math.atan2(dir.z, dir.x)
  }
  delivery.heading += radians
}

function cancelPass() {
  if (!delivery) return
  delivery = undefined
  strengthEl.hidden = true
  strengthEl.classList.remove('passing')
  meterEl.removeAttribute('role')
  meterEl.removeAttribute('aria-label')
  meterEl.removeAttribute('aria-valuenow')
  lastPowerKey = -1
}

function validatePass() {
  if (delivery && (!live() || m.owner !== delivery.owner || m.phase !== delivery.phase ||
      m.pending || m.keeperAI || m.charge >= 0)) cancelPass()
}

function passPower() {
  if (!delivery) return 0.65
  // Allow a short grace period so tap weight is consistent across devices.
  return 0.35 + 0.65 * Math.min(1, Math.max(0, (performance.now() - delivery.start - 80) / 780))
}

function steerFlight(dt: number) {
  const key = (name: string) => Number(held.has(name))
  const speed = key('Equal') + key('NumpadAdd') - key('Minus') - key('NumpadSubtract')
  const curl = key('KeyL') - key('KeyJ') + Number(padDriven) - Number(padFinesse)
  flight.sync(m, dt, key('ArrowRight') - key('ArrowLeft') + sx + axisX,
    key('ArrowUp') - key('ArrowDown') - sz - axisY, Math.sign(speed),
    delivery?.action === 'pass', delivery ? (performance.now() - delivery.start) / 1000 :
      m.charge >= 0 ? m.time - m.charge : 0, curl)
  feel()
}

// Short pulses for the moments a player would feel: a strike of his own and any heavy contact.
let feltStrike = -9, feltImpact = -9
function feel() {
  if (m.strikeAt !== feltStrike) {
    feltStrike = m.strikeAt
    if (m.time - feltStrike < 0.2 && m.players[m.lastTouch]?.team === 0 && !m.auto) {
      const hard = m.lastStrikePower > 0.6
      thud(hard ? 20 : 9, hard ? 0.25 : 0, hard ? 0.55 : 0.2, hard ? 90 : 45)
    }
  }
  if (m.impactAt !== feltImpact) {
    feltImpact = m.impactAt
    if (m.time - feltImpact < 0.2 && !m.auto) thud(Math.round(10 + 22 * m.impactPower), 0.3 + 0.4 * m.impactPower, 0.3, 120)
  }
}

function releasePass(source: string) {
  validatePass()
  if (delivery?.source !== source) return
  steerFlight(0)
  const keys = passDirection(input())
  if (delivery.wall) keys.giveAndGo = true
  m.press(delivery.action, keys, 'normal', passPower())
  cancelPass()
}

const hurryKeys = new Set(['Enter', 'Space', 'KeyD', 'KeyS', 'KeyA', 'KeyE', 'KeyQ'])
function action(k: string, source = k) {
  if (menu.open || starting) return
  if (home && k === 'Escape' && flow.page) {
    flow.back()
    return
  }
  if (home && k.startsWith('Arrow')) {
    steering('keys')
    steerHome(...arrows[k])
    return
  }
  if (summary && arrows[k]) {
    steering('keys')
    moveFocus($('summary'), ...arrows[k], $('continue'))
    return
  }
  if (k === 'Escape' || k === 'KeyP') {
    if (!summary || m.phase === 'interval') pause()
    // The match is over and saved. Escape goes home, as Back does on a phone.
    else if (k === 'Escape') minuteBack()
    return
  }
  if (k === 'KeyR' && !home && finale < 0) {
    replay(m.phase === 'goal' ? 'goal' : summary ? 'again' : 'last')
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
    if (intro >= 0 || finale >= 0 || review >= 0 || m.phase === 'goal' || m.incident) {
      skip(true)
      return
    }
  }
  if (m.dead && onPitch()) {
    if (k === 'KeyV') changeCamera()
    else if (hurryKeys.has(k)) hurry()
    return
  }
  if (!live()) return
  if (m.duel?.nudge(k)) return
  // The first pass of all is the kick-off. Whichever button he found, he has passed the ball.
  if (m.phase === 'restart' && m.restart === 'Kick-off' && m.holder?.team === 0 && ['KeyS', 'Enter', 'KeyD', 'Space'].includes(k)) coach.did('pass')
  if (m.phase === 'play' && coach.on) {
    if (m.holder?.team === 0 || m.receiving) {
      if (k === 'KeyS' || k === 'Enter') coach.did('pass')
    } else if (k === 'KeyD' || k === 'Space') coach.did('tackle')
    else if (k === 'KeyS' || k === 'KeyQ') coach.did('switch')
  }
  if (k === 'KeyJ' || k === 'KeyL') turnPass(k === 'KeyJ' ? -0.015 : 0.015)
  if (k === 'KeyV') changeCamera()
  if (k === 'KeyT') {
    const cur = m.mentality[0]
    const next = MENTALITY_ORDER[(MENTALITY_ORDER.indexOf(cur) + 1) % MENTALITY_ORDER.length]
    applyMentality(next, true)
  }
  if (k === 'KeyQ') m.switchPlayer()
  const restart = m.phase === 'restart' ? m.restart : ''
  if (restart) {
    steerFlight(0)
    flight.nudge(k)
    if (m.manualAim && k === 'KeyE') return
  }
  const shoot = k === 'KeyD' || k === 'Space'
  const kind = k === 'KeyS' || k === 'Enter' ? 'pass' :
    k === 'KeyA' || (shoot && (restart === 'Throw-in' || restart === 'Corner' || restart === 'Goal kick')) ? 'lob' : null
  if (kind) {
    cancelPass()
    if (m.holder?.team !== 0 || m.pending || m.keeperAI || m.charge >= 0 ||
        restart === 'Kick-off' || restart === 'Penalty') {
      m.press(kind, input())
      return
    }
    delivery = { source, action: kind, start: performance.now(), owner: m.owner,
      phase: m.phase, wall: Boolean(input().giveAndGo) }
    strengthEl.classList.add('passing')
    meterEl.setAttribute('role', 'meter')
    meterEl.setAttribute('aria-label', kind === 'lob' ? 'Lob power' : 'Pass power')
    return
  }
  if (shoot || k === 'KeyE') cancelPass()
  if (k === 'KeyE') {
    if (m.holder?.team === 0 || m.receiving) m.press('through', input())
    else if (m.possession === 1 && m.phase === 'play' && !m.auto) {
      if (m.shot) status('Keeper is saving', .85)
      else {
        keeperCall = m.time + .82
        if (keeperCommand()) haptic(9)
        else status('Ball too far for keeper', 1.15)
      }
    }
  }
  if (k === 'KeyD' || k === 'Space') m.press('shot', input(), currentShotStyle())
}
window.onkeydown = (e) => {
  if (menu.open || e.ctrlKey || e.metaKey || e.altKey) return
  // An open list answers for itself, wherever the focus is. Back and the arrows find their way to it from here.
  if (document.querySelector('dialog.choice[open]') && e.code !== 'Escape' && !e.code.startsWith('Arrow')) return
  if (review >= 0) {
    if (e.code === 'Comma' || e.code === 'Period') {
      e.preventDefault()
      stepReview(e.code === 'Comma' ? -1 : 1)
      return
    }
    if (e.code === 'KeyK' || e.code === 'BracketLeft' || e.code === 'BracketRight') {
      e.preventDefault()
      if (!e.repeat) inspectMoment(e.code === 'KeyK' ? 0 : e.code === 'BracketLeft' ? -1 : 1)
      return
    }
    if (e.shiftKey && e.code.startsWith('Arrow')) {
      e.preventDefault()
      orbit(e.code === 'ArrowLeft' ? -.12 : e.code === 'ArrowRight' ? .12 : 0,
        e.code === 'ArrowUp' ? .07 : e.code === 'ArrowDown' ? -.07 : 0)
      return
    }
    if (e.code === 'Equal' || e.code === 'Minus') {
      e.preventDefault()
      orbit(0, 0, e.code === 'Equal' ? .89 : 1/.89)
      return
    }
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (!e.repeat) freeze(!reviewPaused)
      return
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault()
      // A key still held from the run before the replay must not scrub it.
      if (!e.repeat) held.add(e.code)
      else if (!held.has(e.code)) return
      seekReplay(scrub.valueAsNumber + (e.code === 'ArrowLeft' ? -25 : 25))
      return
    }
    if (e.code === 'KeyV') {
      e.preventDefault()
      if (!e.repeat) cycleReplayAngle(1)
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
  releasePass(e.code)
  if (live() && (e.code === 'KeyD' || e.code === 'Space')) {
    const style = currentShotStyle()
    m.release(style === 'normal' ? undefined : style)
  }
}
window.onblur = clear
function minuteBack() {
  if (starting || recovering || document.getElementById('graphicsRecovery')) return true
  if (menu.open) menuBack()
  else if (home) {
    if (!flow.page) return false
    flow.back()
  } else if (summary) {
    if (m.phase === 'full') toMenu(flow.league.current ? 3 : 0)
    else pause()
  } else if (intro >= 0 || finale >= 0 || review >= 0) skip()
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
  if (document.hidden) {
    if (!home && !summary) pause()
    suspendIfIdle()
  } else {
    wake()
  }
  audio.quiet(document.hidden || menu.open)
}
document.oncontextmenu = (e) => e.preventDefault()
const stick = $('stick')
const movement = movementStick(stick,
  () => live() || Boolean(m.dead && onPitch()),
  (x, z, run) => { sx = x; sz = z; rimRun = run },
  () => haptic(8),
)
// Anywhere low on the stick's side of the pitch will do. A dead ball keeps the pitch for aiming.
window.addEventListener('pointerdown', (e) => {
  if (review >= 0 || m.manualAim || !(e.target instanceof HTMLCanvasElement)) return
  const across = main.dataset.stick === 'right' ? innerWidth - e.clientX : e.clientX
  if (e.pointerType !== 'mouse' && across < innerWidth * 0.46 && e.clientY > innerHeight * 0.3) movement.take(e)
  // A tap anywhere else gets on with it.
  else if (m.dead && onPitch()) hurry()
})
const contacts = new Map<string, number>()
for (const [id, key] of [
  ['shoot', 'KeyD'],
  ['pass', 'KeyS'],
  ['lob', 'KeyA'],
  ['through', 'KeyE'],
]) {
  const el = $(id)
  let pressY = 0, pressX = 0, size = 64
  el.onpointerdown = (e) => {
    e.preventDefault()
    const waiting = m.dead && onPitch()
    if (waiting) {
      hurry()
      return
    }
    if (!live() || contacts.has(id)) return
    contacts.set(id, e.pointerId)
    el.classList.add('held')
    el.setPointerCapture(e.pointerId)
    pressY = e.clientY
    pressX = e.clientX
    size = el.clientWidth || 64
    if (id === 'shoot') m.spin = 0
    action(key, id)
  }
  if (id === 'pass' || id === 'lob') {
    el.onpointermove = (e) => {
      if (contacts.get(id) !== e.pointerId || delivery?.source !== id || m.phase !== 'play') return
      const dx = e.clientX - pressX, dy = e.clientY - pressY
      if (Math.hypot(dx, dy) < 15) return
      delivery.heading = Math.atan2(dy, dx) + (pitch?.cameraInputYaw() ?? 0)
    }
  } else if (id === 'shoot') {
    el.onpointermove = (e) => {
      if (contacts.get(id) !== e.pointerId) return
      const dx = e.clientX - pressX, dy = e.clientY - pressY
      // One key width of travel covers the goal from the middle to a post.
      if (m.manualAim) {
        if (Math.abs(dx) > size * 0.16) flight.bend((dx - Math.sign(dx) * size * 0.16) / size)
        return
      }
      if (m.charge < 0 || Math.hypot(dx, dy) < size * 0.16) return
      // Across the goal places it left or right as seen on screen; toward the goal lifts it.
      const yaw = pitch?.cameraInputYaw() ?? 0
      const wide = (dx * Math.sin(yaw) + dy * Math.cos(yaw)) / (size * 0.9)
      const deep = ((dx * Math.cos(yaw) - dy * Math.sin(yaw)) * m.dir(0)) / (size * 0.9)
      m.placeShot(wide * 3.3, deep > 0.3 ? 0.9 + (deep - 0.3) * 1.9 : deep < -0.3 ? 0.25 : -1)
    }
  }
  el.onpointerup = (e) => {
    if (contacts.get(id) !== e.pointerId) return
    contacts.delete(id)
    el.classList.remove('held')
    releasePass(id)
    if (id === 'shoot' && live()) m.release()
  }
  el.onpointercancel = el.onlostpointercapture = (e) => {
    if (contacts.get(id) !== e.pointerId) return
    contacts.delete(id)
    el.classList.remove('held')
    if (delivery?.source === id) cancelPass()
    if (id === 'through') keeperCall = -1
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
let shownMoment: Moment | '' = ''
let shownFirst = false
let asked = false
let explain = false
/** Is this one of the first three of its kind he has taken? Counted between visits. */
function firstTimes(kind: string) {
  let taken: Record<string, number> = {}
  try { taken = JSON.parse(localStorage.getItem('92.taken') ?? '{}') ?? {} } catch { /* Count from now. */ }
  const n = (Number(taken[kind]) || 0) + 1
  if (n > 3) return false
  taken[kind] = n
  try { localStorage.setItem('92.taken', JSON.stringify(taken)) } catch { /* Told again next time. */ }
  return true
}
/** The tip names a button, and that button shows itself. */
let pointed = ''
const lessonKeys: Record<string, string> = { move: 'stick', pass: 'pass', switch: 'pass', shoot: 'shoot', tackle: 'shoot' }
function pointAt(lesson: string) {
  if (lesson === pointed) return
  pointed = lesson
  main.dataset.lesson = lesson
  for (const id of ['stick', 'pass', 'shoot']) $(id).classList.toggle('taught', lessonKeys[lesson] === id)
}
/** Words, pictures of buttons and the buttons themselves follow what is in his hands. */
function inHand() {
  document.documentElement.dataset.hands = deviceUsed()
  $('flightControls').querySelector('small')!.innerHTML = aimKeys[deviceUsed()]
  if (!coachEl.hidden && pointed && coach.lesson) say(coachText, coach.line(deviceUsed()))
  shownMoment = ''
  if (deviceUsed() !== 'touch') movement.clear()
  mapW = mapH = meterW = 0
}
onDevice(inHand)
inHand()
let nextMap = 0
// Time since the tips were last looked at.
let coachDt = 0
function setText(node: Element, value: string) {
  if (node.textContent !== value) node.textContent = value
}
function ballPan(ballX: number): number {
  const focusX = pitch?.cameraFocusX ? pitch.cameraFocusX() : 52.5
  return Math.max(-0.7, Math.min(0.7, (ballX - focusX) / 28))
}
/** The kinds of shot by the names the guide gives them. */
const shotWords: Record<ShotStyle, string> = { normal: '', finesse: 'Curl, ', driven: 'Low and hard, ', chip: 'Chip, ' }
function hud(point: { x: number; y: number }) {
  setText(periodEl, m.half + 'H')
  // The clock runs on past the ninety, with what was added beside it.
  const shown = m.clock + m.stoppageSeconds
  const mm = Math.floor(shown / 60),
    ss = Math.floor(shown % 60)
  const clockText = String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0')
  setText(clockEl, clockText)
  if (m.addedMinutes !== lastAdded) {
    lastAdded = m.addedMinutes
    if (lastAdded) status(lastAdded + (lastAdded > 1 ? ' minutes' : ' minute') + ' added', 3.5)
  }
  const addedMins = m.addedMinutes || (m.stoppageSeconds >= 10 ? Math.max(1, Math.ceil(m.stoppageSeconds / 60)) : 0)
  const showAdded = addedMins > 0
  addedEl.hidden = !showAdded
  if (showAdded) {
    setText(addedEl, '+' + addedMins + '′')
    if (!wasAddedVisible && !prefersReduced.matches) {
      addedEl.classList.remove('reveal')
      void addedEl.offsetWidth
      addedEl.classList.add('reveal')
    }
  } else if (wasAddedVisible) {
    addedEl.classList.remove('reveal')
  }
  wasAddedVisible = showAdded
  const scoreKey = m.stats[0].goals * 100 + m.stats[1].goals
  if (scoreKey !== lastScoreKey) {
    if (lastScoreKey >= 0 && scoreKey > lastScoreKey) triggerScorePulse()
    lastScoreKey = scoreKey
  }
  setText(scorelineEl, score())
  const { dead } = m
  if (!m.live && !dead) return
  const p = m.active
  const mx = Math.round(point.x * 2) * 0.5
  const my = Math.round(point.y * 2) * 0.5
  if (mx !== lastMarkerX || my !== lastMarkerY) {
    lastMarkerX = mx
    lastMarkerY = my
    markerEl.style.transform = 'translate3d(' + mx + 'px,' + my + 'px,0) translate(-50%,-100%)'
  }
  markerEl.hidden = !!dead || point.x < 0 || point.x > viewW
  markerEl.classList.toggle('checking', m.checkingToBall)
  setText(carrierName, p.name)
  carrierName.hidden = markerEl.hidden || my < 92 || mx < 40 || mx > viewW - 40
  const nameSpot = 'translate3d(' + mx + 'px,' + (my - 20) + 'px,0) translate(-50%,-100%)'
  if (!carrierName.hidden && nameSpot !== lastNameSpot) carrierName.style.transform = lastNameSpot = nameSpot
  setText(whoNumEl, String(p.number))
  setText(whoNameEl, p.name)
  const energyPct = Math.round(p.energy * 100)
  if (energyPct !== lastEnergyPct) {
    lastEnergyPct = energyPct
    whoBarEl.style.transform = 'scaleX(' + energyPct / 100 + ')'
  }
  const energyTone = p.energy < 0.25 ? 2 : p.energy < 0.45 ? 1 : 0
  if (energyTone !== lastEnergyTone) {
    lastEnergyTone = energyTone
    whoBarEl.style.background = energyTone === 2 ? 'var(--heart)' : energyTone === 1 ? 'var(--saffron)' : ''
  }
  const offence = m.possession === 0
  const throwing = m.phase === 'restart' && m.restart === 'Throw-in' && offence
  const penalty = m.phase === 'restart' && m.restart === 'Penalty' && offence
  const goalKick = m.phase === 'restart' && m.restart === 'Goal kick' && offence
  const corner = m.phase === 'restart' && m.restart === 'Corner' && offence
  const free = m.phase === 'restart' && m.restart === 'Free kick' && offence
  const hands = m.phase === 'play' && offence && Boolean(m.holder?.holding) && !m.keeperAI
  const facing = m.duel && !m.duel.struck ? m.duel : null
  const head = m.phase === 'play' && !hands && m.headIn >= 0
  const kickOff = m.phase === 'restart' && m.restart === 'Kick-off' && offence
  const device = deviceUsed()
  const moment: Moment = m.duel ? 'dive' : penalty ? 'Penalty' : free ? 'Free kick' : throwing ? 'Throw-in' : corner ? 'Corner'
    : goalKick ? 'Goal kick' : kickOff ? 'start' : hands ? 'hands' : head ? 'head' : offence ? 'attack' : 'defend'
  // A first match begins with three keys, and the rest follow once those have been used for a while.
  const first = coach.on && m.time < 75
  shortcutsEl.classList.toggle('quiet', m.time > 75 && (moment === 'attack' || moment === 'defend'))
  // The buttons wait for the restart itself before they change their names.
  if ((moment !== shownMoment || first !== shownFirst || !shownMoment) && !dead) {
    shownMoment = moment
    shownFirst = first
    shortcutsEl.innerHTML = keyBar(device, moment, first)
    shortcutsEl.classList.toggle('first', first)
    $('lob').hidden = throwing || penalty || corner || goalKick || free
    $('pass').hidden = penalty
    if (throwing || hands) touchKey('pass', 'Throw', 'pass')
    else if (head) touchKey('pass', 'Head pass', 'pass')
    else if (offence) touchKey('pass', 'Pass', 'pass')
    else touchKey('pass', 'Switch', 'swap')
    if (corner) touchKey('shoot', 'Cross', 'lob')
    else if (throwing || goalKick || hands) touchKey('shoot', 'Long', 'lob')
    else if (head) touchKey('shoot', 'Header', 'shoot')
    else if (offence) touchKey('shoot', 'Shoot', 'shoot')
    else touchKey('shoot', 'Tackle', 'tackle')
    touchKey('lob', hands ? 'Kick' : head ? 'Clear' : offence ? 'Lob' : 'Slide', offence ? 'lob' : 'slide')
  }
  // Give a tap visible feedback even when the keeper is outside the camera.
  if (!dead) {
    const button = $('through')
    const hide = throwing || penalty || corner || goalKick || free || (!offence && m.phase !== 'play')
    if (button.hidden !== hide) button.hidden = hide
    const called = keeperCommand()
    button.classList.toggle('rushing', called)
    touchKey('through', hands ? 'Roll' : offence ? 'Through' : called ? 'Rushing' : 'Keeper', offence ? 'through' : 'keeper')
  }
  if (clock >= nextMap) {
    nextMap = clock + 1 / 20
    if (mapW === 0 || mapH === 0) {
      const r = pitchMapEl.getBoundingClientRect()
      mapW = r.width
      mapH = r.height
    }
    if (mapW > 0 && mapH > 0) {
      for (const [i, dot] of map.entries()) {
        dot.hidden = i !== 22 && m.players[i].sentOff
        const pos = i === 22 ? m.ball.p : m.players[i].pos
        const dx = Math.round((pos.x / 105) * mapW * 2) * 0.5
        const dy = Math.round((0.5 + pos.z / 68) * mapH * 2) * 0.5
        const spot = dx * 2 * 4096 + dy * 2
        if (spot === mapSpots[i]) continue
        mapSpots[i] = spot
        dot.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0) translate(-50%,-50%)'
      }
      if (mapPicked !== m.control) {
        map[mapPicked]?.classList.remove('selected')
        map[(mapPicked = m.control)]?.classList.add('selected')
      }
    }
  }
  const restart = m.phase === 'restart'
  main.classList.toggle('setPiece', (restart || Boolean(m.pending?.fromSet) || !!m.duel) &&
    m.restart !== 'Kick-off' && m.restart !== 'Offside')
  main.classList.toggle('penaltyDuel', !!m.duel)
  main.classList.toggle('penaltyKick', penalty)
  diveZones.sync(m, live(), pitch.screen)
  // How to take it is said the first few times. After that the buttons are enough.
  if (!restart) asked = false
  else if (!asked && offence && !dead) {
    asked = true
    explain = setPiece(m.restart) && firstTimes(m.restart)
  }
  main.classList.toggle('explain', restart && offence && explain)
  const instruction = setPiece(m.restart) ? (explain ? howToTake(device, m.restart) : '') : toStart[device]
  // Offside is about the man who strayed, so his club leads. Every other restart is about who takes it.
  const strayed = m.restart === 'Offside' && (dead || restart) ? m.offsideCall : null
  const lead = m.keeperAI || hands
    ? clubs[m.possession]
    : strayed
      ? 'Offside, ' + clubs[m.players[strayed.i].team]
      : dead
        ? dead.kind + ', ' + clubs[dead.team]
        : restart || facing
          ? m.restart + ', ' + clubs[m.possession]
          : clock < until
            ? toast
            : ''
  const more = hands ? 'Move, then throw, roll or kick' : m.keeperAI ? (m.holder?.holding && !offence ? 'Their keeper has the ball. Move back and stay near a man.' : 'Keeper has the ball') : facing ? (facing.choice
    ? 'Diving ' + diveName(facing.choice).toLowerCase()
    : toDive[device])
    : strayed && (dead || !offence) ? strayed.name + (strayed.by < 0.3 ? ', by a boot' : ', ahead by ' + strayed.by.toFixed(1) + ' m')
      : dead ? dead.reason : restart ? (offence ? instruction : m.reason) : ''
  // Eight seconds in his hands is all he gets. The last five are counted.
  const second = hands && m.handsFor > 3 ? Math.max(1, Math.ceil(8 - m.handsFor)) : 0
  if (second !== lastSecond) {
    lastSecond = second
    keeperClockEl.hidden = !second
    if (second) setText(keeperClockEl, String(second))
    keeperClockEl.classList.toggle('last', second < 4)
    if (second && second < 4) {
      haptic(8)
      audio.countDown()
    }
  }
  if (second) keeperClockEl.style.setProperty('--left', ((8 - m.handsFor) / 5).toFixed(2))
  noticeEl.classList.toggle('keeper', m.keeperAI || hands)
  // Camera and tactic messages must not sit under a live power meter.
  // Preserve restart, possession countdown and refereeing information.
  noticeEl.hidden = !lead || (!!delivery || m.charge >= 0) && m.phase === 'play' &&
    !hands && !m.keeperAI && !dead && !strayed && !facing
  setText(noticeLeadEl, lead)
  say(noticeMoreEl, more)
  const aiming = m.charge >= 0
  const attacking = m.holder ? m.holder.team === 0 : m.possession === 0
  if (coach.on && m.stats[0].shots > 0) coach.did('shoot')
  const checking = coach.on && m.checkingToBall && m.stats[0].passes <= 4 && !aiming && !dead
  const advice = checking ? 'Blue star. Steer the first touch.' :
    m.phase === 'play' && !dead && !hands && !aiming && !delivery && !m.keeperAI && !m.receiving
    ? coach.step(coachDt, device, attacking, m.dir(0) > 0 ? 105 - m.ball.p.x : m.ball.p.x, m.active.vel.lengthSq() > 4 && (sx !== 0 || sz !== 0 || axisX !== 0 || axisY !== 0 || keyX !== 0 || keyZ !== 0))
    : ''
  coachDt = 0
  coachEl.hidden = !advice
  if (advice) say(coachText, advice)
  pointAt(advice && !checking ? coach.lesson ?? '' : '')
  const inSweet = aiming && !m.manualAim && sweet(m.power)
  markerEl.classList.toggle('hot', inSweet)
  meterEl.classList.toggle('sweet', inSweet)
  if (inSweet && !wasSweet) haptic(14)
  wasSweet = inSweet
  bullEl.hidden = !aiming || !!m.manualAim
  strengthEl.hidden = !aiming && !delivery
  if (m.manualAim) {
    if (delivery || aiming) {
      const ratio = m.manualAim.speed / (throwing ? 58 : 125)
      meterEl.setAttribute('aria-valuenow', String(Math.round(ratio * 100)))
      powerEl.style.transform = 'scaleX(' + ratio + ')'
    }
    return
  }
  if (delivery) {
    const power = passPower()
    const percent = Math.round(power * 100)
    const label = throwing ? (delivery.action === 'lob' ? 'LONG THROW' : 'THROW') :
      delivery.action === 'lob' ? (corner ? 'CROSS' : goalKick ? 'LONG KICK' : 'LOB') : 'PASS'
    setText(strengthLabelEl, (delivery.heading === undefined ? label : 'MANUAL ' + label) + ' ' + percent + '%')
    meterEl.setAttribute('aria-valuenow', String(percent))
    powerEl.style.transform = 'scaleX(' + power + ')'
  }
  if (aiming) {
    const { style, y, z, spread, tap, power } = m.shotGuide(currentShotStyle())
    aimPoint.set(m.dir(0) === 1 ? 105 : 0, y, z)
    const rising = y > 2.44 - 0.11
    bullEl.classList.toggle('high', rising)
    bullEl.classList.toggle('precise', inSweet && !rising)
    const above = pitch.screen(spreadPoint.copy(aimPoint).setY(aimPoint.y + 1)).y
    const to = pitch.screen(aimPoint)
    const open = Math.round(Math.min(2.2, Math.max(0.8, 0.62 + (spread * Math.abs(to.y - above)) / 26)) * 20) / 20
    if (open !== lastOpen) bullEl.style.setProperty('--open', String((lastOpen = open)))
    const bx = Math.round(Math.min(viewW - 25, Math.max(25, to.x)))
    const by = Math.round(Math.max(85, Math.min(viewH - 95, to.y)))
    if (bx !== lastBullX || by !== lastBullY) {
      lastBullX = bx
      lastBullY = by
      bullEl.style.transform = 'translate3d(' + bx + 'px,' + by + 'px,0) translate(-50%,-50%)'
    }
    const side = Math.abs(z) <= 0.65 ? 'Centre' : z * m.dir(0) < 0 ? 'Left' : 'Right'
    setText(
      strengthLabelEl,
      shotWords[style] +
        (style === 'normal' ? side : side.toLowerCase()) +
        ' ' +
        Math.round(100 * power) +
        '%' +
        (rising ? ' · High' : tap ? ' · Tap' : m.spin && style !== 'finesse' ? ' · Curl' : ''),
    )
    if (meterW === 0) meterW = meterEl.clientWidth
    const powerKey = Math.round(m.power * 200)
    if (powerKey !== lastPowerKey) {
      lastPowerKey = powerKey
      const pVal = powerKey / 200
      powerEl.style.transform = 'scaleX(' + pVal + ')'
      needleEl.style.transform = 'translate3d(' + Math.round(pVal * meterW * 2) * 0.5 + 'px,0,0)'
    }
  } else if (lastPowerKey !== -1) {
    lastPowerKey = -1
  }
}
/** Only invite a call from a teammate who could see the same opportunity. */
let lastCallCheck = -1
function voices(holder: Match['holder'] | undefined, chaser: Match['holder'] | undefined) {
  const b = m.ball.p
  const from = (p: Match['holder'], kind: audio.Call) => audio.call(kind, ballPan(p.pos.x), Math.hypot(p.pos.x - b.x, p.pos.z - b.z))
  const header = m.tickSounds.includes('header')
  if (header || m.tickSounds.includes('impact')) {
    const p = m.players[m.lastTouch]
    if (p && m.players.some((q) => !q.sentOff && q.team !== p.team && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < 1)) from(p, 'effort')
    else if (p && header && m.distance(p.team, b.x) > 75) from(p, 'away')
  }
  if (b.y > 1.9 && !m.shot) {
    const keeper = m.players[(m.dir(0) > 0) === (b.x < 52.5) ? 0 : 11]
    if (keeper.vel.lengthSq() > 9 && Math.hypot(keeper.pos.x - b.x, keeper.pos.z - b.z) < 7) from(keeper, 'keeper')
  }
  if (holder?.team !== 0 || m.pending || (m.time >= lastCallCheck && m.time-lastCallCheck < .19)) return
  lastCallCheck = m.time
  if (holder.holding) {
    if (m.held > 1.1) from(holder, 'push')
    return
  }
  const behind = chaser && (chaser.pos.x - holder.pos.x) * holder.face.x + (chaser.pos.z - holder.pos.z) * holder.face.z < -0.4
  if (!behind && Math.random() > .045) return
  const free = m.players.find((q) => !q.team && !q.sentOff && q.role && !q.fall && !q.slide && q !== holder &&
    Math.hypot(q.pos.x - b.x, q.pos.z - b.z) < 24 && (behind ||
      m.players.every((o) => !o.team || o.sentOff || Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z) > 5)))
  if (free) from(free, behind ? 'behind' : chaser ? 'ball' : Math.random() < 0.5 ? 'time' : 'ball')
}
let stride = 0
let chase = 0
function sounds() {
  const d = Math.min(m.ball.p.x, 105 - m.ball.p.x)
  const calm = m.holder?.role === 0 || (m.phase === 'restart' && m.restart === 'Goal kick')
  const pan = ballPan(m.ball.p.x)
  const lateDrama =
    m.phase === 'play' &&
    m.clock >= 5100 &&
    Math.abs(m.stats[0].goals - m.stats[1].goals) <= 1
      ? Math.min(1, Math.max(0.25, (m.clock - 5100) / 300))
      : 0
  const approach = (m.ball.p.x > 52.5 ? m.ball.v.x : -m.ball.v.x)
  const threat = Math.hypot(d, Math.max(0, Math.abs(m.ball.p.z) - 5) * .78)
  const chanceEnergy = Math.max(.03, .94 - threat / 34) + (d < 33 ? Math.min(.18, Math.max(0, approach)*.014) : 0)
  const energy = m.phase === 'goal' ? 1 : m.dead ? 0.22 : calm ? 0.06 : m.shot ? Math.max(.77, chanceEnergy) : chanceEnergy
  // Whose chance it was decides whether the ground groans or breathes out.
  const homeTeam = Number(m.away)
  const ours = m.lastShot.by >= 0 && m.time - m.lastShot.at < 4
    ? m.players[m.lastShot.by].team === homeTeam
    : (m.ball.p.x > 52.5) === (m.dir(homeTeam) > 0)
  audio.intensity(energy, pan, lateDrama)
  pitch?.setLateDrama?.(lateDrama)
  // Half a gait cycle is one footfall of whoever has the ball, or of the player being steered. The man
  // on his heels is heard too, a little softer and on his own beat, so a chase sounds like two.
  const runner = m.holder ?? m.players[m.control]
  const moving = m.phase === 'play' && !m.incident && !m.dead
  let chaser: typeof runner | undefined
  if (runner && moving) {
    let nearest = 9
    for (const q of m.players) {
      if (q.team === runner.team || q.sentOff || q.slide) continue
      const dx = q.pos.x - runner.pos.x, dz = q.pos.z - runner.pos.z
      const far = dx * dx + dz * dz
      if (far < nearest) {
        nearest = far
        chaser = q
      }
    }
  }
  const beat = runner ? runner.i * 2 + Math.floor(runner.cycle * 2) : 0
  if (runner && beat !== stride) {
    stride = beat
    if (moving && !runner.slide) audio.step(Math.hypot(runner.vel.x, runner.vel.z), pan)
  }
  const second = chaser ? chaser.i * 2 + Math.floor(chaser.cycle * 2) : -1
  if (chaser && second !== chase) {
    chase = second
    audio.step(Math.hypot(chaser.vel.x, chaser.vel.z), ballPan(chaser.pos.x), 1)
  }
  if (audio.canCall && moving) voices(m.holder, chaser)
  if (m.clock > 4500) audio.prepareCues(!!flow.league.current)
  for (const k of m.tickSounds) {
    switch (k) {
      case 'kick': {
        const spd = m.lastKickSpeed || m.ball.v.length()
        audio.kick(spd, pan, m.lastDelivery)
        break
      }
      case 'pass':
        audio.pass(m.lastKickSpeed || m.ball.v.length(), pan)
        break
      case 'header':
        audio.header(m.lastKickSpeed || m.ball.v.length(), pan)
        break
      case 'net':
        audio.net(m.lastNetSpeed || m.lastImpactSpeed || m.ball.v.length(), pan)
        break
      case 'bounce':
        audio.bounce(m.lastBounceSpeed || m.lastImpactSpeed || Math.abs(m.ball.v.y), pan)
        break
      case 'nearmiss': {
        const close = m.lastNearMissCloseness > 0 ? m.lastNearMissCloseness : 0.75
        audio.nearMiss(close, pan, ours)
        rise(close)
        note('miss', close)
        break
      }
      case 'scuff':
        audio.scuff(pan)
        break
      case 'save':
        note('save', saved(pan, !ours))
        break
      case 'claim':
        audio.glove(false, pan)
        break
      case 'post':
        audio.post(pan, false, ours)
        thud([24, 30, 18], 0.8, 0.6, 160)
        sight.jolt(0.85)
        rise(1)
        note('post', 1)
        break
      case 'goal':
        audio.goalSide(m.scoreLog.at(-1)?.team === homeTeam)
        audio.outcome(true, false, pan)
        if (m.scoreLog.at(-1)?.team === 0) audio.cue('sting', 0.4)
        thud([35, 40, 55], 1, 1, 350)
        sight.jolt(1)
        chance = null
        break
      case 'half':
        audio.whistle(2)
        break
      case 'end':
        audio.whistle(3)
        break
      case 'whistle':
        audio.whistle(1, !!m.incident)
        break
      case 'touch':
        audio.touch(pan)
        break
      case 'control':
        audio.touch(pan, true)
        break
      case 'slide':
        audio.slide(pan)
        break
      case 'impact':
        audio.impact(pan)
        break
      case 'card':
        audio.card()
        break
    }
  }
  commentary.follow(m, matchKits)
  m.tickSounds.length = 0
}
/** The stand behind that goal is on its feet. In the town ground all who rise are cheering, so a little less there. */
function rise(strength: number) {
  sight.gasp(Math.min(strength, audio.currentGround() === 'night' ? 0.8 : 1), m.ball.p.x)
}
/** Sound and stands for a save, and how good it was. */
function saved(pan: number, home: boolean) {
  const big = (m.lastSaveSpeed || m.lastImpactSpeed) > 18
  audio.save(big, pan, home)
  rise(big ? 0.8 : 0.4)
  const keeper = m.players[m.lastShot.other]
  const stretched = keeper && Math.max(Math.abs(keeper.dive), Math.abs(keeper.saveReach)) > 0.42
  return Math.min(1, Math.max(0, (m.lastSaveSpeed - 13) / 12) + (stretched ? 0.35 : 0) + (m.saveKind === 'tip' ? 0.4 : 0))
}
/** Remember the best thing about this attack, in case it ends there. */
function note(kind: Chance['kind'], score: number) {
  const { by, at, other } = m.lastShot
  if (by < 0 || m.time - at > 3.5 || (chance && m.time - chance.at < 3 && chance.score > score)) return
  chance = { kind, score, by, keeper: other >= 0 ? other : (1 - m.players[by].team) * 11, from: at, at: m.time, x: m.ball.p.x }
}
/** The ball has gone dead. What was being aimed is gone with it, and the ground has its say. */
function stopped({ cause, kind, team, by }: DeadBall) {
  cancelPass()
  m.spin = 0
  const homeTeam = Number(m.away)
  const his = m.players[by]?.team === homeTeam
  if (cause === 'wide') {
    audio.crowd('wide', his)
    rise(0.35)
  } else if (cause === 'offside') audio.crowd('offside', his)
  else if (cause === 'block') audio.crowd('block', !his)
  else if (cause === 'line' && kind === 'Corner') audio.crowd('corner', team === homeTeam)
  else if (cause === 'side') audio.crowd('throw', team === homeTeam)
}
/** Is the chance that has just gone worth another look? Only good ones, and never two running. */
function worthAnother({ from }: DeadBall) {
  if (!chance || prefersReduced.matches || from - chance.at > 3 || chance.score < 0.6) return false
  shownLast = !shownLast
  return shownLast
}
let spareFrame: Frame | undefined
let replayFrame: Frame | undefined
function play(dt: number) {
  coachDt += dt
  steerFlight(dt)
  m.duel?.steer(sx + axisX, -sz - axisY)
  turnPass((Number(held.has('KeyL')) - Number(held.has('KeyJ'))) * 2.65 * dt)
  const before = m.phase,
    { incident, dead } = m,
    keys = input()
  if (delivery?.action === 'pass' && delivery.heading === undefined && m.phase === 'play' &&
      m.owner === m.control && m.holder && !m.holder.holding && !m.pending && !m.auto) {
    keys.offer = m.receiver(m.active, m.aimDirection(keys), 'pass', false, passPower())
  }
  owed = stepPicture(m, owed, dt, keys, validatePass)
  if (before !== m.phase) steerFlight(0)
  checkExecutedSubs()
  if (m.incident !== incident) {
    clear()
    setGoalBanner(null, null)
    layout()
    if (m.incident && m.restart === 'Penalty') rise(0.9)
  }
  if (m.incident) {
    const { offender, card, age } = m.incident
    const booked = m.players[offender]
    const shown = cardUp(card, age)
    const red = shown === 'red'
    if (shown) $('highlight').dataset.card = red ? 'red' : 'yellow'
    caption(
      shown
        ? (red ? 'Sent off' : card === 'second' ? 'Second yellow' : 'Yellow card') +
            ', ' +
            m.restart.toLowerCase()
        : m.reason,
      booked.name + ', ' + clubs[booked.team],
    )
  }
  const cue = reviewCue(m, frames.at(-1))
  if (cue) cue.player = m.players[cue.by]?.name
  sounds()
  if (m.dead && m.dead !== dead) stopped(m.dead)
  if (before !== m.phase) {
    if (m.phase === 'interval' || m.phase === 'full') {
      if (m.phase === 'full') finish()
      else breakScene('off')
      return
    }
    if (m.phase === 'restart' && dead && worthAnother(dead)) {
      replay('chance')
      // The boards cross the last picture of the play, not the first one of the restart.
      if (wiping) {
        lastPlay = frames
        frames = []
        return
      }
    }
    if (m.phase === 'goal') {
      clear()
      layout()
      const row = m.scoreLog.at(-1)!
      caption('Goal for ' + clubs[row.team], row.name + ' ' + minuteOf(row))
      setGoalBanner(row.team, m.lastGoalMeta)
      pitch.setScoringClub(row.team === Number(m.away) ? 0 : 1)
    }
  }
  if (m.phase === 'restart' && frames.length) {
    if (frames.length > 2) lastPlay = frames
    frames = []
  }
  const s = pitch.capture(m, spareFrame)
  spareFrame = s
  if ((m.phase === 'play' && (!m.incident || m.incident.age < .65) && (!m.dead || m.dead.age < 0.5)) || (m.phase === 'goal' && m.timer < 1.15)) {
    const last = frames.at(-1)
    if (!last || (cue && s.time > last.time + 1e-5) || recordPicture(m, last.time)) {
      s.cue = cue
      frames.push(s)
      spareFrame = undefined
      while (frames.length && frames[0].time < s.time - 5.6) spareFrame = frames.shift()
    }
    if (m.phase === 'goal') lastGoal = frames
  }
  const lastGoalRow = m.phase === 'goal' ? m.scoreLog.at(-1) : undefined
  const goalBanner =
    m.phase === 'goal' && lastGoalRow ? 'Goal, ' + lastGoalRow.name : undefined
  const preview = delivery && { action: delivery.action, power: passPower() }
  hud(
    pitch.drawMatch(m, s, angle, passDirection(keys), false, 'Director', clubCodes, goalBanner, -1, undefined, preview),
  )
  if (frames.at(-1) === s) pitch.recordPoses(s)
  if (m.phase === 'goal' && m.timer > sight.goalSceneLength(sight.goalVersion(m))) {
    if (prefersReduced.matches || lastGoal.length < 3) skip()
    else replay('goal')
  }
}
// Keep native focus visible so keyboard, controller and touch agree on the
// selected item, including after opening a dialog or changing orientation.
function menuPad(pad: ReturnType<typeof controller>) {
  // Whatever lies on top answers first, so Back is asked for by the name the whole page uses.
  if (pad.press(1)) {
    steering('pad')
    ;(window as typeof window & { minuteBack(): boolean }).minuteBack()
    return
  }
  const across = Number(pad.press(15)) - Number(pad.press(14))
  const down = Number(pad.press(13)) - Number(pad.press(12))
  const confirm = pad.press(0)
  if (!across && !down && !confirm) return
  steering('pad')
  const panel = menu.open ? menu : summary ? $('summary') : $('lobby')
  const focused = document.activeElement
  const current = focused instanceof HTMLElement && panel.contains(focused) ? focused : null
  if (across && current instanceof HTMLInputElement && current.type === 'range') {
    const steps = 5 / (Number(current.step) || 1)
    if (across > 0) current.stepUp(steps)
    else current.stepDown(steps)
    current.dispatchEvent(new Event('input'))
  } else if (current instanceof HTMLSelectElement && (across || confirm)) {
    const n = current.options.length
    current.selectedIndex = (current.selectedIndex + (across || 1) + n) % n
    current.dispatchEvent(new Event('change', { bubbles: true }))
  } else if (confirm) {
    if (current) current.click()
    else if (menu.open) closeMenu()
    else action('Enter')
  } else if (home && !menu.open) steerHome(across, across ? 0 : down)
  else moveFocus(panel, across, across ? 0 : down, menu.open ? $('resume') : $('continue'))
}
function shouldRun() {
  if (document.hidden || recovering) return false
  if (hasGamepad()) return true
  if (home || menu.open || summary) return false
  if (review >= 0 && reviewPaused && !reviewDirty) return false
  return true
}
function suspendIfIdle() {
  if (rafId && !shouldRun()) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}
function wake() {
  if (!rafId && shouldRun()) {
    prev = performance.now()
    pacer.reset()
    rafId = requestAnimationFrame(tick)
  }
}
onGamepadConnect(wake)
/** Lightning belongs to live play. It waits while somebody aims or picks a dive. */
function storm(dt: number) {
  const playing = live()
  const aiming = Boolean(m.duel) || (m.phase === 'restart' && (m.restart === 'Penalty' || m.restart === 'Free kick'))
  const strike = pitch.stepStorm(playing ? dt : 0, aiming)
  if (strike) audio.thunder(pitch.thunderDelay(strike), strike.far, Math.sin((strike.turn - 0.5) * 6.283))
}
function tick(now: number) {
  rafId = 0
  if (!shouldRun()) return
  if (!pacer.due(now, targetFps)) {
    rafId = requestAnimationFrame(tick)
    return
  }
  const elapsed = Math.max(0, (now - prev) / 1000)
  const dt = Math.min(0.095, elapsed)
  prev = now
  const pad = controller()
  if (!pad.connected && delivery?.source.startsWith('pad')) cancelPass()
  if (pad.connected && (pad.any || Math.abs(pad.forward) + Math.abs(pad.right) > 0.4)) useDevice('pad')
  const usingMenu = home || menu.open || summary
  if (pad.connected && usingMenu && !document.hidden && !starting) menuPad(pad)
  if (pad.press(9)) menu.open ? closeMenu() : (!summary || m.phase === 'interval') && !home && pause()
  if (!home && !menu.open && !document.hidden) {
    clock += dt
    storm(dt)
    axisX = pad.right
    axisY = -pad.forward
    padRun = pad.sprint
    if (!pad.connected || usingMenu || review >= 0) {
      padFinesse = padDriven = padShield = padStrike = false
    }
    if (!usingMenu && review >= 0) {
      if (pad.press(0) || pad.press(1)) skip(true)
      else if (pad.press(2)) freeze(!reviewPaused)
      else if (pad.press(3)) $('reviewRate').click()
      else if (pad.press(4)) cycleReplayAngle(-1)
      else if (pad.press(5)) cycleReplayAngle(1)
      else if (pad.press(12) || pad.press(13)) inspectMoment(pad.press(12) ? -1 : 1)
      else if (pad.press(14) || pad.press(15)) {
        const dir = pad.press(14) ? -1 : 1
        if (reviewPaused) stepReview(dir)
        else seekReplay(scrub.valueAsNumber + dir * 50)
      }
    } else if (!usingMenu) {
      if (pad.press(4)) {
        padFinesse = true
        if (live() && !m.manualAim) m.switchPlayer()
      }
      if (pad.release(4)) padFinesse = false
      if (pad.press(5)) padDriven = true
      if (pad.release(5)) padDriven = false
      if (pad.press(6)) padShield = true
      if (pad.release(6)) padShield = false
      padStrike = pad.connected && (pad.press(0) || (padStrike && !pad.release(0)))
      if (pad.press(0)) action(intro >= 0 || finale >= 0 || m.phase === 'goal' || m.incident ? 'Enter' : 'KeyD', 'pad0')
      if (pad.release(0) && live()) {
        releasePass('pad0')
        const style = currentShotStyle()
        m.release(style === 'normal' ? undefined : style)
      }
      if (pad.press(2)) action('KeyS', 'pad2')
      if (pad.release(2)) releasePass('pad2')
      if (pad.press(3)) action('KeyA', 'pad3')
      if (pad.release(3)) releasePass('pad3')
      if (pad.press(1)) {
        if (live()) held.add('KeyE')
        if (live() || m.dead) action('KeyE')
      }
      if (pad.release(1)) held.delete('KeyE')
    }
    if (menu.open) {
      // A scene that ends by itself may have asked for the next frame already.
      if (!rafId && shouldRun()) rafId = requestAnimationFrame(tick)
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
    } else if (finale >= 0) {
      const champions = leagueResult === 'League champions'
      finale += dt
      if (scenic !== 'end') {
        if (finale >= pitch.breakLength[scenic]) skip()
        else pitch.halfTime(m, finale, scenic)
      } else if (finale >= pitch.finaleLength(champions)) skip()
      else pitch.fullTime(m, finale, champions)
    } else if (review >= 0) {
      const stepRate = replayPace()
      if (reviewAuto && !wipePending) updateReplayBug(stepRate)
      if (!reviewPaused && !wipePending) review += dt * stepRate
      while (!reviewPaused && reviewIndex < clip.length - 1 && clip[reviewIndex + 1].time <= review) {
        const a = clip[reviewIndex++],
          b = clip[reviewIndex]
        const rPan = ballPan(b.ball.x)
        if (b.cue?.kind === 'save') audio.glove(true, rPan)
        else if (b.cue?.glove) audio.glove(false, rPan)
        else if (b.cue?.kind === 'post') audio.post(rPan)
        else if (b.cue?.name === 'Header') audio.header(b.velocity.length(), rPan)
        else if (b.cue?.kind === 'touch') audio.touch(rPan, true)
        else if (b.cue?.kind === 'play' || b.cue?.kind === 'shot' || (!b.cue && a.owner >= 0 && b.owner < 0)) {
          const spd = b.velocity.length()
          if (b.shot) audio.kick(spd, rPan, b.cue?.technique)
          else audio.pass(spd, rPan)
        }
        if (a.goal < 0 && b.goal >= 0 && !reviewGoalSounded) {
          reviewGoalSounded = true
          audio.net(b.velocity.length(), rPan)
          audio.intensity(0.85, rPan)
        }
      }
      const end = clip.at(-1)!.time
      if (!reviewPaused && !wipePending && review >= end) {
        if (reviewAuto && reviewPass < reviewPlan.length && reviewClipInfo) {
          const nextAngle = reviewPlan[reviewPass++]
          review = end
          const strikeBase =
            reviewClipInfo.tStrike >= 0 ? reviewClipInfo.tStrike : reviewClipInfo.tGoal - 0.8
          const targetTime = Math.max(clip[0].time, Math.min(end - 0.4, strikeBase - 0.65))
          triggerReplayWipe(() => {
            if (review < 0 || !clip.length) return
            // A third look is a slower one.
            if (reviewPass > 2) {
              reviewRate = 0.42
            }
            setReplayAngle(nextAngle, false)
            review = targetTime
            reviewIndex = 0
            while (reviewIndex < clip.length - 2 && clip[reviewIndex + 1].time < review) reviewIndex++
            reviewGoalSounded = clip[reviewIndex].goal >= 0
            audio.intensity(0.18)
            updateReplayBug(replayPace())
            reviewDirty = true
            wake()
          })
        } else {
          skip()
        }
      }
      if (review >= 0 && (!reviewPaused || reviewDirty)) {
        reviewDirty = false
        if (!reviewPaused)
          scrub.valueAsNumber = Math.round((1000 * (review - clip[0].time)) / (end - clip[0].time))
        const pair = Math.min(reviewIndex, clip.length - 2)
        replayFrame = pitch.interpolate(clip[pair], clip[pair + 1], Math.min(end, review), replayFrame)
        replayFrame.side = reviewSide
        syncReview(replayFrame)
        const replayLastRow =
          !returnToPause && reviewClipInfo && reviewClipInfo.tGoal >= 0 ? m.scoreLog.at(-1) : undefined
        const replayBanner = replayLastRow ? 'Goal, ' + replayLastRow.name : undefined
        pitch.drawMatch(
          m,
          replayFrame,
          angle,
          neutral,
          true,
          reviewAngle,
          clubCodes,
          replayBanner,
          reviewShooter,
          reviewClipInfo?.goalZ,
          undefined,
          reviewView,
        )
      }
    } else if (!summary && !wiping) {
      if (mode < 0 && !conserve && (targetFps === 0 || targetFps >= 55) && budget.step(elapsed)) {
        if (!pitch.easeResolution()) {
          conserve = pitch.quality === 0
          pitch.graphics(Math.max(0, pitch.quality - 1), conserve)
        }
      }
      play(dt)
    }
  }
  if (!rafId && shouldRun()) rafId = requestAnimationFrame(tick)
}
layout()
await document.fonts.ready
wake()

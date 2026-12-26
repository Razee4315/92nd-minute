import { FramePacer } from './frameBudget'
import './game.css'
import './challenge.css'
import './touchControls.css'
import { configureTouch, touchOptions } from './touchStick'
import { wordmark } from './brand'
import { deviceUsed, onDevice } from './device'
import type { Device } from './guide'
import { art, feelPad, graphicsRow, pauseControls, pauseSheet } from './pauseSheet'
import { paintTerrace } from './terrace'
import { Vector3 as V, MathUtils } from 'three'
import { controller, hasGamepad, onGamepadConnect } from './pad'
import { Contest, modes, type Mode } from './contest'
import { simulate, chargeAt, sweet, sampleShot, type Aim, type Shot } from './freekick'
import { drawGame, resize, graphics, pitchPoint, screen, applySavedKits } from './arena'
import { setGround } from './ground'
import { autoQuality, mobileGpu } from './stage'
import { quality } from './lens'
import * as audio from './gameAudio'
import {
  KICK_BONUS_POINTS,
  createChallengeBackHandler,
  evaluateKick,
  kickObjectiveFor,
  kickTier,
  loadKickProgress,
  recordKickRun,
  safeGet,
  safeSet,
  saveKickProgress,
  type KickEvaluation,
  type KickObjective,
  type SkillBadge,
  type TierInfo,
} from './challenge'

const paths = {
  sound: 'M3 9v6h4l5 4V5L7 9H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  mute: 'M3 9v6h4l5 4V5L7 9H3z M16 9l6 6m0-6-6 6',
  pause: 'M8 5v14m8-14v14',
  help: 'M9 9a3.1 3.1 0 1 1 4.4 2.8c-1.2.6-1.4 1.1-1.4 2.2m0 3v.15M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  target: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  trophy: 'M6 3h12v6c0 9-12 9-12 0zM6 5H2c0 4 1 6 5 6m11-6h4q0 6-5 6m-5 5v5m-4 0h8',
  distance: 'M2 18h20M4 14V5h16v9M1 18l3-3M1 18l3 3m19-3-3-3m3 3-3 3',
  replay: 'M4 5v6h6M4 10a8.5 8.5 0 1 1 1 7',
  left: 'M18 21Q19 8 5 6m4-4L4 6l3 6',
  right: 'M6 21Q5 8 19 6m-4-4 5 4-3 6',
  straight: 'M12 21V3M6 9l6-6 6 6',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  close: 'M5 5l14 14M5 19 19 5',
  drag: 'M8 12H2m0 0 3-3m-3 3 3 3M16 12h6m0 0-3-3m3 3-3 3M14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
}
const icon = (key: keyof typeof paths) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[key] + '"/></svg>'
const root = document.createElement('main')
root.className = 'kick'
document.body.append(root)
const $ = (id: string) => document.getElementById(id)!
const brand = '<div class="logo">' + wordmark + '</div>'
paintTerrace(document.documentElement)
const modeNotes = [
  'Five kicks to beat your best score.',
  'Keep scoring from new positions. One miss ends the run.',
  'Two players on one device. Take turns from the same five spots.',
]
root.innerHTML = `
<header>${brand}
<div class="tracker"><span id="count"></span><div id="attempts"></div></div>
<nav><button id="audio" aria-label="Toggle sound"></button><button id="help" aria-label="How to play">${icon('help')}</button><button id="pause" aria-label="Pause game">${icon('pause')}</button></nav></header>
<div id="scores"><span id="scoreLabel">Score</span><b id="score"></b><div>${icon('trophy')} <span id="bestLabel">Best</span> <strong id="best"></strong></div></div>
<div id="aiming">
 <div id="kickBrief" class="challenge-brief" aria-live="polite">
  <div id="kickObjective" class="challenge-pill"></div>
  <div id="kickStreak" class="challenge-pill challenge-streak" hidden></div>
 </div>
 <div id="bonus"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="30"/><circle cx="32" cy="32" r="23"/><path d="M32 16l4.5 10 11 1-8 7.5 2.3 11L32 40l-9.8 5.5 2.3-11-8-7.5 11-1z"/></svg></div>
 <div id="target">${icon('target')}</div>
 <footer>
  <div class="distance"><button id="modes" aria-haspopup="dialog"><span><small>Change game</small><b id="mode">Free kick</b></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><span>${icon('distance')}<b id="distance"></b> to goal</span></div>
  <div class="shootbox">
   <p id="hint" role="status">${icon('drag')}<span></span></p>
   <div class="meter" id="kickMeter"><i id="power"></i><em></em><b id="needle"></b></div>
   <button id="shoot"><kbd id="shootkey">D / Space</kbd><span>Hold to shoot</span><strong id="percent"></strong></button>
  </div>
  <div class="bend"><div><kbd>Z</kbd> Bend <kbd>C</kbd></div><div id="choices" role="group" aria-label="Shot curve">
    <button aria-label="Bend left">${icon('left')}</button><button aria-label="Straight">${icon('straight')}</button><button aria-label="Bend right">${icon('right')}</button>
  </div></div>
 </footer>
</div>
<div id="flying" hidden><div id="kickCallout" hidden></div><span id="speed"></span><button id="skip">Skip</button></div>
<section id="result" hidden aria-live="polite"><div id="outcome"></div><h1 id="title"></h1><div id="tags" class="challenge-tags" hidden></div><div id="summaryCard" class="challenge-summary" hidden></div><p id="detail"></p>
 <div class="actions"><button id="replay">${icon('replay')} Replay</button><button id="next" class="gold"></button></div>
</section>
${pauseSheet([
  { id: 'controls', art: art.help, name: 'How to play', note: 'Aim, shoot and bend' },
  { id: 'change', art: art.target, name: 'Change game', note: 'Five kicks, sudden death or a duel' },
  { id: 'restart', art: art.again, name: 'Restart', note: 'Back to the first kick' },
  { id: 'toOptions', art: art.settings, name: 'Settings', note: 'Graphics' },
  { id: 'records', art: art.best, name: 'Your best scores', note: 'Points, streaks and the fastest goal' },
], `
 <div id="formats" data-view="formats" hidden>${modes.map((name, i) => '<button><b>' + name + '</b><span>' + modeNotes[i] + '</span></button>').join('')}</div>
 <div id="recordsPanel" data-view="records" hidden></div>
 <div id="instructions" data-view="instructions" hidden></div>
 <div id="options" data-view="options" hidden>${graphicsRow}${touchOptions}</div>`)}`
configureTouch(root)

/** The same three steps in the words for his hands. */
const steps: Record<Device, [aim: string, shoot: string, bend: string]> = {
  touch: ['Drag on the pitch to aim. The crosshair shows where the ball goes.', 'Hold Shoot and let go in the green.', 'The three arrows curl the ball around the wall.'],
  keys: ['Drag with the mouse, or use the arrow keys.', 'Hold D or Space and let go in the green.', 'Z and C curl the ball around the wall.'],
  pad: ['Move the left stick. The crosshair shows where the ball goes.', 'Hold A and let go in the green.', 'LB and RB curl the ball around the wall.'],
}
const hints: Record<Device, [aim: string, shoot: string]> = {
  touch: ['Drag anywhere to aim', 'Now hold Shoot, and let go in the green'],
  keys: ['Drag or use the arrow keys to aim', 'Now hold D, and let go in the green'],
  pad: ['Aim with the left stick', 'Now hold A, and let go in the green'],
}
function explain() {
  const [aimWords, shootWords, bendWords] = steps[deviceUsed()]
  $('instructions').innerHTML = `<ul class="steps"><li>${icon('target')}<b>Aim</b><span>${aimWords}</span></li>
<li>${icon('distance')}<b>Shoot</b><span>${shootWords} Too little dips, too much flies over.</span></li>
<li>${icon('left')}<b>Bend</b><span>${bendWords}</span></li></ul>
<p class="scoring">A goal is 100 points, a top corner 150 and the star 250. Every kick also has a small bonus of ${KICK_BONUS_POINTS} to go for.</p>`
}

const dialog = $('menu') as HTMLDialogElement
const canvas = document.querySelector('canvas')!
const choices = Array.from($('choices').querySelectorAll('button'))
const formatButtons = Array.from($('formats').querySelectorAll('button'))
const keys = new Set<string>()
const aim: Aim = { z: -1.26, y: 1.51, curl: 0 }
let shotAim: Aim = { ...aim }
let contest = new Contest()
let progress = loadKickProgress()
let previousBest = 0
let runIndex = 0
let bonusPoints: [number, number] = [0, 0]
let runStreaks: [number, number] = [0, 0]
let bestRunStreak: [number, number] = [0, 0]
let runObjectivesHit: [number, number] = [0, 0]
let runBullseyes: [number, number] = [0, 0]
let runFastest = 0
let currentObjective: KickObjective = kickObjectiveFor(contest.mode, 0, contest.setup, 0)
let recordedShot: Shot | null = null
let lastEval: KickEvaluation | null = null
let runFinalized = false
let runOutcome: { isNewBest: boolean; prevBest: number; delta: number; tier: TierInfo } | null = null
let phase: 'aim' | 'play' | 'replay' | 'result' = 'aim'
let shot: Shot | null = null
let clock = 0,
  t = -0.87,
  prev = 0,
  start: number | null = null,
  drag: number | null = null,
  held: number | null = null
let dirty = true,
  slow = 0,
  lastDraw = 0,
  wasSweet = false
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const defaultTargetFps = mobileGpu ? 60 : 0
let targetFps = defaultTargetFps
const pacer = new FramePacer()
let thermalLevel = 'nominal'
let thermalDowngraded = false
let rafId = 0
const powerEl = $('power')
const needleEl = $('needle')
const percentEl = $('percent')
const kickMeterEl = $('kickMeter')
const targetEl = $('target')
const bonusEl = $('bonus')
const speedEl = $('speed')
const shootSpanEl = $('shoot').querySelector('span')!
let kickMeterW = 0,
  lastPowerPct = '',
  lastBonusSize = -1
const lastPlace = { target: '', bonus: '' }
const placeTmp = new V()
const scaleTopTmp = new V(105, 1.91, 0)
const scaleBotTmp = new V(105, 1, 0)
function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value
}
const settings = $('graphics') as HTMLSelectElement
settings.value = safeGet('92.quality') ?? '-1'

function applyThermal(level: string) {
  thermalLevel = level
  let changed = false
  if (level === 'light') {
    targetFps = defaultTargetFps > 0 ? Math.min(defaultTargetFps, 60) : 60
    if (+settings.value === -1 && quality > 1) {
      graphics(1)
      thermalDowngraded = true
      changed = true
    }
  } else if (level === 'moderate') {
    targetFps = 45
    const modQ = Math.max(0, autoQuality() - 1)
    if (+settings.value === -1 && quality > modQ) {
      graphics(modQ)
      thermalDowngraded = true
      changed = true
    }
  } else if (level === 'severe' || level === 'critical') {
    targetFps = 30
    if (+settings.value === -1 && quality > 0) {
      graphics(0)
      thermalDowngraded = true
      changed = true
    }
  } else if (level === 'nominal') {
    targetFps = defaultTargetFps
    if (+settings.value === -1 && thermalDowngraded) {
      thermalDowngraded = false
      const targetQ = autoQuality()
      if (quality !== targetQ) {
        graphics(targetQ)
        slow = 0
        changed = true
      }
    }
  }
  if (changed) {
    dirty = true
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

function haptic(ms: number) {
  if (reduced.matches) return
  try {
    navigator.vibrate?.(ms)
  } catch {
    // Ignore unsupported vibration.
  }
}

function totalScore(player = contest.player) {
  return contest.points[player] + bonusPoints[player]
}

function duelWinnerText() {
  const [a, b] = [totalScore(0), totalScore(1)]
  return a === b ? 'Draw' : 'Player ' + (a > b ? 1 : 2) + ' wins'
}

function applyQuality() {
  thermalDowngraded = false
  graphics(+settings.value === -1 ? autoQuality() : +settings.value)
  if (+settings.value === -1 && thermalLevel !== 'nominal') applyThermal(thermalLevel)
  slow = 0
  dirty = true
  safeSet('92.quality', settings.value)
  wake()
}
settings.onchange = applyQuality
// The same floodlit ground as a full match, with its crowd, its light and its grass.
setGround('night')
applyQuality()
// The pictures of the crowd arrive one after another. A scene that waits for the player would
// otherwise keep showing the empty seats it started with.
for (const wait of [1500, 4000, 9000]) setTimeout(() => {
  dirty = true
  wake()
}, wait)
{
  const initialThermal = (window as Window & { __minuteThermal?: { level?: string } })
    .__minuteThermal?.level
  if (typeof initialThermal === 'string') applyThermal(initialThermal)
}

function renderBadges(badges: SkillBadge[]) {
  const el = $('tags')
  el.hidden = badges.length === 0
  el.innerHTML = badges
    .map((b) => '<span class="challenge-tag ' + b.tone + '">' + b.text + '</span>')
    .join('')
}

function renderSummaryCard() {
  const el = $('summaryCard')
  if (!contest.over || contest.duo || !runOutcome) {
    el.hidden = true
    return
  }
  const { isNewBest, prevBest, delta, tier } = runOutcome
  const scored = contest.attempts.filter(Boolean).length
  const totalLabel = contest.endless ? String(scored) : scored + '/5'
  const objTotal = contest.endless ? String(runObjectivesHit[0]) : runObjectivesHit[0] + '/5'
  const deltaText = isNewBest
    ? prevBest > 0
      ? 'New best +' + delta
      : 'New best'
    : prevBest > 0
      ? Math.max(0, prevBest - totalScore(0)) + ' to best'
      : 'First run'
  const pct = Math.round(tier.progress * 100)
  const unit = contest.endless ? ' streak' : ' pts'
  el.hidden = false
  el.innerHTML = `
   <div class="challenge-summary-head">
    <div class="challenge-tier" data-medal="${tier.medal}"><i></i><span>${tier.name}</span></div>
    <span class="challenge-delta${isNewBest ? ' new' : ''}">${deltaText}</span>
   </div>
   <div class="challenge-grid">
    <div class="challenge-stat"><span>Goals</span><b>${totalLabel}</b></div>
    <div class="challenge-stat"><span>Bonus</span><b>${objTotal}</b></div>
    <div class="challenge-stat"><span>Bullseyes</span><b>${runBullseyes[0]}</b></div>
    <div class="challenge-stat"><span>Fastest</span><b>${runFastest ? Math.round(runFastest) + ' km/h' : '—'}</b></div>
   </div>
   ${
     tier.nextName && tier.nextTarget !== null
       ? `<div class="challenge-progress"><div class="challenge-progress-meta"><span>Next: ${tier.nextName}</span><span>${tier.nextTarget}${unit}</span></div><div class="challenge-bar"><i style="width:${pct}%"></i></div></div>`
       : `<div class="challenge-progress"><div class="challenge-progress-meta"><span>Top tier achieved</span><span>${tier.name}</span></div><div class="challenge-bar"><i style="width:100%"></i></div></div>`
   }`
}

function updateObjectiveHud(pulse = false) {
  const pill = $('kickObjective')
  pill.classList.remove('done', 'pulse')
  pill.innerHTML =
    '<b>Bonus</b><span>' +
    currentObjective.shortLabel +
    '</span><em>+' +
    KICK_BONUS_POINTS +
    '</em>'
  if (pulse && !reduced.matches) {
    void pill.offsetWidth
    pill.classList.add('pulse')
  }
  const streak = runStreaks[contest.player]
  const streakEl = $('kickStreak')
  streakEl.hidden = streak < 2
  if (streak >= 2) {
    streakEl.innerHTML = '<b>Streak</b><span>' + streak + ' in a row</span>'
  }
}

function updateFormatDescriptions() {
  const classicTier = kickTier('Free kick', progress.bestClassic, 0)
  const endlessTier = kickTier('Sudden death', progress.bestEndless, progress.bestStreak)
  const extras = [
    progress.bestClassic > 0
      ? ' Best: ' + progress.bestClassic + ' pts (' + classicTier.name + ').'
      : '',
    progress.bestEndless > 0
      ? ' Best: ' + progress.bestEndless + ' pts, ' + progress.bestStreak + ' in a row (' + endlessTier.name + ').'
      : '',
    progress.duelWins[0] + progress.duelWins[1] > 0
      ? ' Series: P1 ' + progress.duelWins[0] + ' – ' + progress.duelWins[1] + ' P2.'
      : '',
  ]
  formatButtons.forEach((btn, i) => {
    const span = btn.querySelector('span')
    if (span) span.textContent = modeNotes[i] + extras[i]
  })
}

function renderRecordsPanel() {
  const classicTier = kickTier('Free kick', progress.bestClassic, 0)
  const endlessTier = kickTier('Sudden death', progress.bestEndless, progress.bestStreak)
  $('recordsPanel').innerHTML = `
   <div class="challenge-records">
    <div class="challenge-record-card"><span>Free kick best</span><strong>${progress.bestClassic}</strong><small>${progress.bestClassic > 0 ? classicTier.name + ' tier' : 'No score yet'}</small></div>
    <div class="challenge-record-card"><span>Sudden death best</span><strong>${progress.bestEndless}</strong><small>${progress.bestStreak > 0 ? progress.bestStreak + ' in a row, ' + endlessTier.name : 'No streak yet'}</small></div>
    <div class="challenge-record-card"><span>Fastest goal</span><strong>${progress.fastestGoal ? Math.round(progress.fastestGoal) + ' km/h' : '—'}</strong><small>${progress.bestKick ? 'Best kick: ' + progress.bestKick + ' pts' : 'Take a kick'}</small></div>
    <div class="challenge-record-card"><span>Bonus targets hit</span><strong>${progress.objectives}</strong><small>${progress.bullseyes} bullseyes, ${progress.goals} goals</small></div>
   </div>
   ${
     progress.duelWins[0] + progress.duelWins[1] > 0
       ? '<p class="challenge-records-title">Local Duel: Player 1 &nbsp;' +
         progress.duelWins[0] +
         ' – ' +
         progress.duelWins[1] +
         '&nbsp; Player 2</p>'
       : ''
   }`
}

function scoreboard() {
  const { round, player, attempts, duo, endless } = contest
  const score = totalScore(player)
  $('count').textContent = endless ? 'Kick ' + (round + 1) : 'Kick ' + (round + 1) + ' / 5'
  $('attempts').innerHTML = Array.from({ length: 5 }, (_, i) => {
    const n = i + (endless ? Math.max(0, round - 4) : 0)
    return (
      '<i class="' +
      (n < attempts.length ? (attempts[n] ? 'goal' : 'miss') : n === round ? 'active' : '') +
      '"></i>'
    )
  }).join('')
  $('scoreLabel').textContent = duo ? 'Player ' + (player + 1) : 'Score'
  $('bestLabel').textContent = duo ? 'Player ' + (2 - player) : 'Best'
  $('score').textContent = String(score)
  $('best').textContent = String(duo ? totalScore(1 - player) : Math.max(score, previousBest))
  // There is no best to beat on the first visit.
  $('best').parentElement!.hidden = !duo && !previousBest
  $('mode').textContent = contest.mode
}

function curve(n: number, audible = false) {
  const next = MathUtils.clamp(n, -1, 1)
  if (audible && next !== aim.curl) audio.select()
  aim.curl = next
  choices.forEach((b, i) => b.setAttribute('aria-pressed', String(i === aim.curl + 1)))
  dirty = true
  wake()
}
choices.forEach((b, i) => (b.onclick = () => curve(i - 1, true)))

function show(next: typeof phase) {
  phase = next
  $('aiming').hidden = next !== 'aim'
  $('result').hidden = next !== 'result'
  $('flying').hidden = next !== 'play' && next !== 'replay'
  $('skip').hidden = next !== 'replay'
  root.dataset.phase = next
  root.dataset.final = String(next === 'result' && contest.over)
  dirty = true
  wake()
}

function resetCharge() {
  held = null
  start = null
  wasSweet = false
  lastPowerPct = ''
  $('aiming').classList.remove('is-charging')
  kickMeterEl.classList.remove('sweet')
  $('shoot').classList.remove('charging', 'sweet')
  setText(shootSpanEl, 'Hold to shoot')
  setText(percentEl, '')
  powerEl.style.transform = 'scaleX(0)'
  needleEl.style.transform = 'translate3d(0,0,0)'
}

function clearDrag() {
  drag = null
  $('target').classList.remove('dragging')
}

function kickDrama() {
  if (!contest.endless) return contest.round >= 4 ? 0.65 : 0
  return contest.round >= 4 ? 0.55 : 0
}

function setup(mode?: Mode) {
  audio.scene('match')
  if (mode) {
    contest = new Contest(mode)
    progress = loadKickProgress()
    previousBest = contest.endless ? progress.bestEndless : progress.bestClassic
    bonusPoints = [0, 0]
    runStreaks = [0, 0]
    bestRunStreak = [0, 0]
    runObjectivesHit = [0, 0]
    runBullseyes = [0, 0]
    runFastest = 0
    runFinalized = false
    runOutcome = null
  } else {
    contest.next()
  }
  const s = contest.setup
  shot = null
  recordedShot = null
  lastEval = null
  t = -0.87
  aim.z = -Math.sign(s.wall) * 1.26
  aim.y = 1.51
  curve(0)
  currentObjective = kickObjectiveFor(contest.mode, contest.round, s, runIndex)
  resetCharge()
  clearDrag()
  $('kickCallout').hidden = true
  show('aim')
  scoreboard()
  updateObjectiveHud(contest.turn > 0)
  $('distance').textContent = Math.round(Math.hypot(s.distance, s.offset)) + ' m'
  aimed = false
  teach()
  audio.intensity(0.24 + Math.min(0.2, contest.round * 0.04), aim.z / 10, kickDrama())
}

/** One thing at a time, on the first kick only: first how to aim, then how to shoot. */
let aimed = false
function teach() {
  const hint = $('hint')
  hint.hidden = contest.turn > 0 || start !== null || phase !== 'aim'
  hint.dataset.step = aimed ? 'shoot' : 'aim'
  setText(hint.querySelector('span')!, hints[deviceUsed()][aimed ? 1 : 0])
  // Bending and bonuses wait until he has seen a ball fly.
  root.dataset.fresh = String(progress.runs === 0 && contest.turn === 0)
  root.dataset.learning = String(progress.runs === 0)
  root.dataset.hands = deviceUsed()
}
onDevice(teach)
function charge(pointer = -1) {
  if (start !== null || phase !== 'aim' || dialog.open) return
  audio.enable()
  held = pointer
  start = performance.now()
  wasSweet = false
  teach()
  $('aiming').classList.add('is-charging')
  $('shoot').classList.add('charging')
  setText(shootSpanEl, deviceUsed() === 'touch' ? 'Release' : 'Release to shoot')
  wake()
}

function release(pointer = -1) {
  if (held !== pointer || start === null || phase !== 'aim') return
  const power = chargeAt((performance.now() - start) / 1000)
  shotAim = { ...aim }
  shot = simulate(contest.setup, shotAim, power)
  t = -0.87
  resetCharge()
  clearDrag()
  keys.clear()
  $('kickCallout').hidden = true
  show('play')
  $('speed').textContent = sweet(power) ? '★ Star strike' : ''
  haptic(sweet(power) ? 20 : 10)
}

function finish() {
  if (!shot) return
  audio.scene('match')
  audio.intensity(0.14, 0, 0)
  const p = contest.player
  if (shot !== recordedShot) {
    recordedShot = shot
    contest.record(shot)
    const ev = evaluateKick({
      shot,
      aim: shotAim,
      setup: contest.setup,
      objective: currentObjective,
      streakBefore: runStreaks[p],
    })
    lastEval = ev
    bonusPoints[p] += ev.bonusPoints
    runStreaks[p] = ev.streakAfter
    if (ev.streakAfter > bestRunStreak[p]) bestRunStreak[p] = ev.streakAfter
    if (ev.objectiveHit) runObjectivesHit[p] += 1
    if (shot.result === 'Bullseye') runBullseyes[p] += 1
    if (shot.scored) {
      if (shot.speed > runFastest) runFastest = shot.speed
      if (!contest.duo) {
        progress.goals += 1
        if (shot.result === 'Bullseye') progress.bullseyes += 1
        if (ev.objectiveHit) progress.objectives += 1
        if (ev.totalKickPoints > progress.bestKick) progress.bestKick = ev.totalKickPoints
        if (shot.speed > progress.fastestGoal) progress.fastestGoal = Math.round(shot.speed)
        if (ev.streakAfter > progress.bestStreak) progress.bestStreak = ev.streakAfter
        const liveScore = totalScore(0)
        if (contest.endless && liveScore > progress.bestEndless) progress.bestEndless = liveScore
        if (!contest.endless && liveScore > progress.bestClassic) progress.bestClassic = liveScore
        saveKickProgress(progress)
      }
    }
    if (contest.over && !runFinalized) {
      runFinalized = true
      const [a, b] = [totalScore(0), totalScore(1)]
      const winner = a === b ? null : a > b ? 0 : 1
      runOutcome = recordKickRun(progress, {
        mode: contest.mode,
        score: totalScore(0),
        streak: bestRunStreak[0],
        winner,
        baselineBest: previousBest,
      })
      runIndex += 1
    }
  }
  const { over: final, duo, endless, attempts, player } = contest
  const score = totalScore(player)
  const ev = lastEval!
  const isNewBest = !duo && score > previousBest
  $('outcome').textContent = final
    ? duo
      ? 'Full time'
      : isNewBest
        ? 'New personal best'
        : endless
          ? 'Streak ended'
          : 'Challenge complete'
    : shot.scored
      ? (ev.objectiveHit ? 'Bonus complete, ' : '') + '+' + ev.totalKickPoints + ' points'
      : 'No points'
  $('title').textContent = final ? (duo ? duelWinnerText() : score + ' points') : shot.result
  const stats = attempts.filter(Boolean).length + (endless ? ' in a row' : ' of 5 scored')
  $('detail').textContent = final
    ? duo
      ? 'Player 1   ' + totalScore(0) + '   –   ' + totalScore(1) + '   Player 2'
      : stats + '. Last kick: ' + shot.result.toLowerCase()
    : ev.tip
  renderBadges(final && !duo ? [] : ev.badges)
  renderSummaryCard()
  $('next').innerHTML =
    (final ? 'Play again' : duo ? 'Player ' + (2 - player) : 'Next kick') + icon('arrow')
  show('result')
  scoreboard()
}

function replay() {
  if (phase !== 'result') return
  $('skip').innerHTML = 'Skip'
  $('kickCallout').hidden = true
  t = -0.72
  audio.scene('replay')
  show('replay')
  $('speed').textContent = 'Replay, 0.4×'
}

function advance() {
  if (phase === 'result') setup(contest.over ? contest.mode : undefined)
}
$('next').onclick = () => {
  audio.select(true)
  advance()
}
$('skip').onclick = () => {
  audio.select()
  finish()
}
$('replay').onclick = () => {
  audio.select()
  replay()
}

const sheet = pauseControls({
  pause: {
    title: 'Paused',
    opened() {
      $('pauseLine').textContent = contest.mode + (contest.endless
        ? ', kick ' + (contest.round + 1) : ', kick ' + (contest.round + 1) + ' of 5') + ', score ' + totalScore()
      $('records').hidden = progress.runs === 0
    },
  },
  instructions: { title: 'How to play', opened: explain },
  formats: { title: 'Change game', opened: updateFormatDescriptions },
  records: { title: 'Your best scores', opened: renderRecordsPanel },
  options: { title: 'Settings' },
}, {
  opened() {
    resetCharge()
    clearDrag()
    keys.clear()
    audio.quiet(true)
    suspendIfIdle()
  },
  closed() {
    prev = performance.now()
    audio.quiet(document.hidden)
    dirty = true
    teach()
    wake()
  },
})
const pause = () => sheet.open()
const closeDialog = sheet.close
dialog.addEventListener('click', (e) => {
  if (e.target instanceof Element && e.target.closest('button')) audio.select()
})
$('restart').onclick = () => {
  closeDialog()
  setup(contest.mode)
}
$('change').onclick = $('modes').onclick = () => sheet.open('formats')
$('records').onclick = () => sheet.show('records')
$('toOptions').onclick = () => sheet.show('options')
formatButtons.forEach((button, i) => {
  button.onclick = () => {
    closeDialog()
    setup(modes[i])
  }
})
$('pause').onclick = () => {
  audio.select()
  pause()
}
$('controls').onclick = () => sheet.show('instructions')
$('help').onclick = () => {
  audio.select()
  sheet.open('instructions')
}

const minuteBack = createChallengeBackHandler({
  isDialogOpen: () => dialog.open,
  closeDialog: sheet.back,
  isActiveGame: () =>
    phase === 'play' ||
    phase === 'replay' ||
    start !== null ||
    (phase === 'aim' && contest.turn > 0) ||
    (phase === 'result' && !contest.over),
  pauseGame: () => pause(),
  toMainMenu: () => {
    location.href = './'
  },
})
Object.assign(window, { minuteBack })
window.addEventListener('minute-pause', () => {
  if (!dialog.open && phase !== 'result') pause()
  else {
    resetCharge()
    clearDrag()
    keys.clear()
  }
})

function soundIcon() {
  $('audio').innerHTML = icon(audio.sound ? 'sound' : 'mute')
  $('audio').setAttribute('aria-pressed', String(audio.sound))
}
soundIcon()
$('audio').onclick = () => {
  audio.toggle()
  soundIcon()
}

function aimAt(y: number, z: number) {
  aim.y = MathUtils.clamp(y, 0.14, 3.2)
  aim.z = MathUtils.clamp(z, -4.55, 4.55)
  if (!aimed && start === null) {
    aimed = true
    teach()
  }
  dirty = true
  wake()
}
function point(e: PointerEvent) {
  const p = pitchPoint(e.clientX, e.clientY)
  if (p) aimAt(p.y, p.z)
}
let ox = 0,
  oy = 0,
  baseY = 0,
  baseZ = 0,
  relative = false
canvas.onpointerdown = (e) => {
  if (e.button !== 0 || phase !== 'aim' || drag !== null) return
  drag = e.pointerId
  canvas.setPointerCapture(drag)
  $('target').classList.toggle('dragging', e.pointerType === 'touch')
  const p = pitchPoint(e.clientX, e.clientY)
  relative = !p || p.y < -0.42 || p.y > 3.45 || Math.abs(p.z) > 4.8
  ox = e.clientX
  oy = e.clientY
  baseY = aim.y
  baseZ = aim.z
  if (!relative) point(e)
}
canvas.onpointermove = (e) => {
  if (e.pointerId !== drag || phase !== 'aim') return
  if (relative) {
    const scale = 6.8 / Math.max(220, Math.min(innerWidth * 0.78, innerHeight * 0.65))
    aimAt(baseY + (oy - e.clientY) * scale, baseZ + (e.clientX - ox) * scale)
  } else point(e)
}
canvas.onpointerup = (e) => {
  if (e.pointerId === drag) clearDrag()
}
canvas.onlostpointercapture = clearDrag

const shoot = $('shoot')
shoot.onpointerdown = (e) => {
  if (e.button !== 0) return
  e.preventDefault()
  shoot.setPointerCapture(e.pointerId)
  charge(e.pointerId)
}
shoot.onpointerup = (e) => release(e.pointerId)
shoot.onlostpointercapture = (e) => {
  if (held === e.pointerId) resetCharge()
}
root.addEventListener('pointerdown', (e) => {
  if (!dialog.open && e.target instanceof Element && e.target.closest('button')) e.preventDefault()
})
document.oncontextmenu = (e) => e.preventDefault()
window.onkeydown = (e) => {
  if (dialog.open || e.metaKey || e.ctrlKey || e.altKey) return
  const k = e.code
  if (k === 'Escape' || k === 'KeyP') {
    pause()
    e.preventDefault()
    return
  }
  if (
    e.target instanceof HTMLButtonElement &&
    e.target !== shoot &&
    e.target.matches(':focus-visible') &&
    (k === 'Enter' || k === 'Space')
  )
    return
  if (['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k))
    e.preventDefault()
  if (e.repeat) return
  if (k === 'KeyR') replay()
  if (k === 'Enter' || k === 'Space') {
    if (phase === 'result') advance()
    else if (phase === 'replay' || (phase === 'play' && shot && t > shot.event + 0.43)) finish()
    else charge(k === 'Space' ? -1 : -2)
  }
  if (phase !== 'aim') return
  if (k === 'KeyD' || k === 'KeyS') charge(k === 'KeyD' ? -3 : -4)
  if (k === 'KeyQ' || k === 'KeyZ') curve(aim.curl - 1, true)
  if (k === 'KeyE' || k === 'KeyC') curve(aim.curl + 1, true)
  keys.add(k)
}
window.onkeyup = (e) => {
  keys.delete(e.code)
  if (e.code === 'KeyD' || e.code === 'KeyS') release(e.code === 'KeyD' ? -3 : -4)
  if (e.code === 'Space' || e.code === 'Enter') release(e.code === 'Space' ? -1 : -2)
}
window.onblur = () => {
  keys.clear()
  resetCharge()
  clearDrag()
}
document.onvisibilitychange = () => {
  if (document.hidden) {
    if (phase !== 'result') pause()
    suspendIfIdle()
  } else {
    wake()
  }
  audio.quiet(document.hidden || dialog.open)
}
window.onresize = () => {
  resize()
  kickMeterW = 0
  lastBonusSize = -1
  dirty = true
  wake()
}
function place(id: 'target' | 'bonus', z: number, y: number) {
  const p = screen(placeTmp.set(105, y, z))
  const px = Math.round(p.x * 2) * 0.5
  const py = Math.round(p.y * 2) * 0.5
  const tf = 'translate3d(' + px + 'px,' + py + 'px,0) translate(-50%,-50%)'
  if (lastPlace[id] !== tf) {
    lastPlace[id] = tf
    ;(id === 'target' ? targetEl : bonusEl).style.transform = tf
  }
}
function paint() {
  const s = contest.setup
  drawGame(s, aim, 0.72, clock, t, shot, phase === 'replay')
  if (phase === 'aim') {
    place('target', aim.z, aim.y)
    place('bonus', s.bonus, s.high)
    const size = Math.round(Math.abs(screen(scaleBotTmp).y - screen(scaleTopTmp).y))
    if (size !== lastBonusSize) {
      lastBonusSize = size
      bonusEl.style.width = size + 'px'
    }
    const locked = Math.hypot(aim.y - s.high, aim.z - s.bonus) < 0.44
    targetEl.classList.toggle('locked', locked)
    bonusEl.classList.toggle('locked', locked)
  }
  dirty = false
}
function shouldRun() {
  if (document.hidden) return false
  if (hasGamepad()) return true
  if (dialog.open) return false
  if (phase === 'result' && !dirty) return false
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
canvas.addEventListener('webglcontextrestored', () => {
  dirty = true
  wake()
})
function tick(now: number) {
  rafId = 0
  if (!shouldRun()) return
  if (!pacer.due(now, targetFps)) {
    rafId = requestAnimationFrame(tick)
    return
  }
  const elapsed = prev ? Math.max(0, (now - prev) / 1000) : 0
  prev = now
  const dt = Math.min(0.09, elapsed)
  const pad = controller()
  feelPad(pad)
  // The press that closes the sheet belongs to the sheet. It must not take a kick as well.
  const inSheet = dialog.open
  if (inSheet) sheet.pad(pad)
  if (pad.press(9)) {
    if (dialog.open) closeDialog()
    else pause()
  }
  if (!dialog.open && !document.hidden) {
    if (!inSheet) {
      if (pad.press(2)) replay()
      if (pad.press(0)) {
        if (phase === 'result') advance()
        else if (phase === 'replay' || (phase === 'play' && shot && t > shot.event + 0.43)) finish()
        else charge(-5)
      }
      if (pad.release(0)) release(-5)
      if (phase === 'aim') {
        if (pad.press(4)) curve(aim.curl - 1, true)
        if (pad.press(5)) curve(aim.curl + 1, true)
      }
    }
    clock += dt
    if (phase === 'aim') {
      const key = (a: string) => Number(keys.has(a))
      const x = key('ArrowRight') - key('ArrowLeft') + pad.right,
        y = key('ArrowUp') - key('ArrowDown') + pad.forward
      if (x || y) aimAt(aim.y + y * dt * 1.95, aim.z + x * dt * 3.1)
      if (start !== null) {
        const power = chargeAt(Math.max(0, performance.now() - start) / 1000)
        const pct = Math.round(power * 100) + '%'
        const inSweet = sweet(power)
        if (kickMeterW === 0) kickMeterW = kickMeterEl.clientWidth
        if (pct !== lastPowerPct) {
          lastPowerPct = pct
          powerEl.style.transform = 'scaleX(' + power + ')'
          needleEl.style.transform =
            'translate3d(' + Math.round(power * kickMeterW * 2) * 0.5 + 'px,0,0)'
          setText(percentEl, pct)
        }
        shoot.classList.toggle('sweet', inSweet)
        kickMeterEl.classList.toggle('sweet', inSweet)
        if (inSweet && !wasSweet) haptic(8)
        wasSweet = inSweet
        audio.intensity(0.38 + power * 0.42, aim.z / 8, kickDrama())
      } else {
        audio.intensity(0.24 + Math.min(0.2, contest.round * 0.04), aim.z / 10, kickDrama())
      }
    } else if (shot && phase !== 'result') {
      const before = t
      t += dt * (phase === 'replay' ? 0.4 : 1)
      audio.intensity(
        phase === 'replay'
          ? 0.24
          : shot.scored && t >= shot.event
            ? 1
            : 0.62 + 0.3 * MathUtils.clamp(t / Math.max(0.2, shot.event), 0, 1),
        shotAim.z / 8,
        phase === 'replay' ? 0 : kickDrama(),
      )
      if (before < 0 && t >= 0) {
        audio.kick(shot.speed / 3.6, MathUtils.clamp(contest.setup.offset / 16, -0.7, 0.7))
        if (phase === 'play') setText(speedEl, Math.round(shot.speed) + ' km/h')
      }
      if (before < shot.event && t >= shot.event) {
        const evPos = sampleShot(shot, shot.event).p
        const evPan = MathUtils.clamp(evPos.z / 8, -0.7, 0.7)
        const post = ['Off the post', 'Crossbar'].includes(shot.result)
        if (shot.result === 'Saved') {
          const bigSave = Math.abs(shot.reach) > 1.35 || shot.height > 1.75 || shot.speed > 92
          audio.save(bigSave, evPan)
        } else if (shot.result === 'Blocked') {
          audio.impact(evPan)
        } else if (post) {
          audio.post(evPan, false)
        } else if (shot.scored) {
          if (phase === 'play') audio.scene('goal')
        } else if (phase === 'play') {
          const missDist = Math.hypot(
            Math.max(0, Math.abs(evPos.z) - 3.66),
            Math.max(0, evPos.y - 2.44),
          )
          if (missDist < 1.15) {
            audio.nearMiss(MathUtils.clamp(1 - missDist / 1.15, 0.25, 1), evPan)
          } else {
            audio.outcome(false, false, evPan)
          }
        }
        if (phase === 'play') {
          const preview = evaluateKick({
            shot,
            aim: shotAim,
            setup: contest.setup,
            objective: currentObjective,
            streakBefore: runStreaks[contest.player],
          })
          const badge = $('kickCallout')
          badge.hidden = !preview.callout
          if (preview.callout) {
            badge.textContent = preview.callout
            badge.classList.toggle('mint', preview.objectiveHit || preview.streakAfter >= 3)
          }
          if (shot.scored) haptic(28)
        }
      }
      if (shot.scored && shot.netTime > 0 && before < shot.netTime && t >= shot.netTime) {
        const netFrame = sampleShot(shot, shot.netTime)
        audio.net(netFrame.v.length(), MathUtils.clamp(netFrame.p.z / 7, -0.7, 0.7))
      }
      const celebrating = shot.scored && phase === 'play' && !reduced.matches
      if (celebrating && t > shot.event + 0.43) {
        setText(speedEl, 'GOAL!')
        $('skip').hidden = false
        setText($('skip'), 'Continue')
      }
      if (t >= shot.event + (celebrating ? 2.35 : 0.84)) finish()
      dirty = true
    }
    if ((phase !== 'result' && now - lastDraw > 200) || dirty) {
      if (
        +settings.value === -1 &&
        quality > 0 &&
        elapsed < 0.4 &&
        phase !== 'aim' &&
        (targetFps === 0 || targetFps >= 55)
      ) {
        slow = Math.max(0, slow + (elapsed > 0.032 ? 1 : -0.4))
        if (slow > 24) {
          graphics(quality - 1)
          slow = 0
        }
      }
      paint()
      lastDraw = now
    }
  }
  if (shouldRun()) rafId = requestAnimationFrame(tick)
}
applySavedKits()
setup('Free kick')
await document.fonts.ready
paint()
wake()

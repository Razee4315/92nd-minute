import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import './game.css'
import './challenge.css'
import { Vector3 as V, MathUtils } from 'three'
import { controller } from './pad'
import { Contest, modes, type Mode } from './contest'
import { simulate, chargeAt, sweet, type Aim, type Shot } from './freekick'
import { drawGame, resize, graphics, pitchPoint, screen } from './arena'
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
  film: 'M3 5h18v14H3zM3 9h18M7 5l3 4m4-4 3 4',
  mouse: 'M5 10a7 7 0 0 1 14 0v5a7 7 0 0 1-14 0zM12 6v4',
}
const icon = (key: keyof typeof paths) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[key] + '"/></svg>'
const root = document.createElement('main')
root.className = 'kick'
document.body.append(root)
const $ = (id: string) => document.getElementById(id)!
const brand = '<div class="logo"><i></i><b>92<sup>ND</sup></b> MINUTE</div>'
const modeNotes = [
  'Five kicks to beat your best score.',
  'Keep scoring from new positions. One miss ends the run.',
  'Two players on one device. Take turns from the same five spots.',
]
root.innerHTML = `
<header>${brand}
<div class="tracker"><span id="count"></span><div id="attempts"></div></div>
<nav><a class="break" href="./">11 v 11 ${icon('arrow')}</a><button id="audio" aria-label="Toggle sound"></button><button id="help" aria-label="How to play">${icon('help')}</button><button id="pause" aria-label="Pause game">${icon('pause')}</button></nav></header>
<div id="scores"><span id="scoreLabel">Score</span><b id="score"></b><div>${icon('trophy')} <span id="bestLabel">Best</span> <strong id="best"></strong></div></div>
<div id="aiming">
 <div id="kickBrief" class="challenge-brief" aria-live="polite">
  <div id="kickObjective" class="challenge-pill"></div>
  <div id="kickStreak" class="challenge-pill challenge-streak" hidden></div>
 </div>
 <div id="bonus"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="30"/><circle cx="32" cy="32" r="23"/><path d="M32 16l4.5 10 11 1-8 7.5 2.3 11L32 40l-9.8 5.5 2.3-11-8-7.5 11-1z"/></svg></div>
 <div id="target">${icon('target')}</div>
 <div id="hint">${icon('mouse')} <span>Drag to aim</span></div>
 <footer>
  <div class="distance"><button id="modes" aria-label="Change game mode"><span id="mode">Free kick</span><svg viewBox="0 0 24 24"><path d="M5 9l7 7 7-7"/></svg></button><span>${icon('distance')}<b id="distance"></b> to goal</span></div>
  <div class="shootbox">
   <div class="meter" id="kickMeter"><i id="power"></i><em></em><b id="needle"></b></div>
   <button id="shoot"><kbd id="shootkey">D / Space</kbd><span>Hold to shoot</span><strong id="percent"></strong></button>
  </div>
  <div class="bend"><div><kbd>Z</kbd> Spin <kbd>C</kbd></div><div id="choices" role="group" aria-label="Shot curve">
    <button aria-label="Bend left">${icon('left')}</button><button aria-label="Straight">${icon('straight')}</button><button aria-label="Bend right">${icon('right')}</button>
  </div></div>
 </footer>
</div>
<div id="flying" hidden><div id="kickCallout" hidden></div><span id="speed"></span><button id="skip">Skip replay ${icon('arrow')}</button></div>
<section id="result" hidden aria-live="polite"><div id="outcome"></div><h1 id="title"></h1><div id="tags" class="challenge-tags" hidden></div><div id="summaryCard" class="challenge-summary" hidden></div><p id="detail"></p>
 <div class="actions"><button id="replay">${icon('replay')} Replay</button><button id="next" class="gold"></button></div>
</section>
<dialog id="menu"><div class="menuHead">${brand}<button id="close" aria-label="Close">${icon('close')}</button></div>
 <div class="menuBody"><h2 id="menuTitle"></h2>
 <div id="formats" hidden>${modes.map((name, i) => '<button><b>' + name + '</b><span>' + modeNotes[i] + '</span></button>').join('')}</div>
 <div id="recordsPanel" hidden></div>
 <div id="instructions">
 <p>Score 100 per goal, plus 150 for the star or 50 for a top corner. Perfect power adds 25, and each kick's optional bonus target adds ${KICK_BONUS_POINTS}.</p>
 <dl><dt>Aim</dt><dd>Drag on the pitch, use the arrows or move the left stick.</dd>
 <dt>Curve</dt><dd>Z / C or the shoulder buttons change spin. The gold arrow shows launch direction. Dots predict ideal flight.</dd>
 <dt>Shoot</dt><dd>Hold D, S, Space or the bottom face button. Release in green for a blazing shot. Too little dips, too much flies high.</dd>
 <dt>Replay</dt><dd>Press R after a shot. Enter continues.</dd></dl></div>
 <div id="options"><label>Graphics<select id="graphics"><option value="-1">Auto</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Performance</option></select></label>
 <button id="change">${icon('target')} Change game mode</button>
 <button id="records">${icon('trophy')} Personal bests</button>
 <button id="restart">${icon('replay')} Restart game</button><a href="?film">${icon('film')} Watch original film</a>
 <a href="?break">Counterattack</a><a href="./">${icon('arrow')} Main menu</a><button id="controls">${icon('help')} How to play</button></div></div>
 <div class="menuFoot"><button class="gold" id="resume">Resume</button></div></dialog>`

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
const settings = $('graphics') as HTMLSelectElement
settings.value = safeGet('92.quality') ?? '-1'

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
  graphics(+settings.value === -1 ? 2 : +settings.value)
  slow = 0
  dirty = true
  safeSet('92.quality', settings.value)
}
settings.onchange = applyQuality
applyQuality()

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
      ? 'NEW BEST +' + delta
      : 'NEW BEST'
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
      ? ' Best: ' + progress.bestEndless + ' pts · ' + progress.bestStreak + ' streak (' + endlessTier.name + ').'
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
    <div class="challenge-record-card"><span>Sudden death best</span><strong>${progress.bestEndless}</strong><small>${progress.bestStreak > 0 ? progress.bestStreak + ' max streak · ' + endlessTier.name : 'No streak yet'}</small></div>
    <div class="challenge-record-card"><span>Fastest goal</span><strong>${progress.fastestGoal ? Math.round(progress.fastestGoal) + ' km/h' : '—'}</strong><small>${progress.bestKick ? 'Best kick: ' + progress.bestKick + ' pts' : 'Take a kick'}</small></div>
    <div class="challenge-record-card"><span>Bonus targets hit</span><strong>${progress.objectives}</strong><small>${progress.bullseyes} bullseyes · ${progress.goals} goals</small></div>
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
  $('mode').textContent = contest.mode
}

function curve(n: number) {
  aim.curl = MathUtils.clamp(n, -1, 1)
  choices.forEach((b, i) => b.setAttribute('aria-pressed', String(i === aim.curl + 1)))
  dirty = true
}
choices.forEach((b, i) => (b.onclick = () => curve(i - 1)))

function show(next: typeof phase) {
  phase = next
  $('aiming').hidden = next !== 'aim'
  $('result').hidden = next !== 'result'
  $('flying').hidden = next !== 'play' && next !== 'replay'
  $('skip').hidden = next !== 'replay'
  root.dataset.phase = next
  root.dataset.final = String(next === 'result' && contest.over)
  dirty = true
}

function resetCharge() {
  held = null
  start = null
  wasSweet = false
  $('aiming').classList.remove('is-charging')
  $('kickMeter').classList.remove('sweet')
  $('shoot').classList.remove('charging', 'sweet')
  $('shoot').querySelector('span')!.textContent = 'Hold to shoot'
  $('percent').textContent = ''
  $('power').style.width = '0%'
  $('needle').style.left = '0%'
}

function clearDrag() {
  drag = null
  $('target').classList.remove('dragging')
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
  $('hint').hidden = contest.turn > 0
}

function charge(pointer = -1) {
  if (start !== null || phase !== 'aim' || dialog.open) return
  audio.enable()
  held = pointer
  start = performance.now()
  wasSweet = false
  $('hint').hidden = true
  $('aiming').classList.add('is-charging')
  $('shoot').classList.add('charging')
  $('shoot').querySelector('span')!.textContent = 'Release to shoot'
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
      ? (ev.objectiveHit ? '★ Bonus complete · ' : '') + '+' + ev.totalKickPoints + ' points'
      : 'No points'
  $('title').textContent = final ? (duo ? duelWinnerText() : score + ' points') : shot.result
  const stats = attempts.filter(Boolean).length + (endless ? ' in a row' : ' of 5 scored')
  $('detail').textContent = final
    ? duo
      ? 'Player 1   ' + totalScore(0) + '   –   ' + totalScore(1) + '   Player 2'
      : stats + '  ·  Last kick: ' + shot.result
    : Math.round(shot.speed) + ' km/h   ·   ' + ev.tip
  renderBadges(final && !duo ? [] : ev.badges)
  renderSummaryCard()
  $('next').innerHTML =
    (final ? 'Play again' : duo ? 'Player ' + (2 - player) : 'Next kick') + icon('arrow')
  show('result')
  scoreboard()
}

function replay() {
  if (phase !== 'result') return
  $('skip').innerHTML = 'Skip replay ' + icon('arrow')
  $('kickCallout').hidden = true
  t = -0.72
  audio.scene('replay')
  show('replay')
  $('speed').textContent = 'Replay   /   0.4×'
}

function advance() {
  if (phase === 'result') setup(contest.over ? contest.mode : undefined)
}
$('next').onclick = advance
$('skip').onclick = finish
$('replay').onclick = replay

function openDialogView(view: 'options' | 'instructions' | 'formats' | 'records') {
  resetCharge()
  clearDrag()
  keys.clear()
  $('formats').hidden = view !== 'formats'
  $('instructions').hidden = view !== 'instructions'
  $('options').hidden = view !== 'options'
  $('recordsPanel').hidden = view !== 'records'
  if (view === 'formats') updateFormatDescriptions()
  if (view === 'records') renderRecordsPanel()
  $('menuTitle').textContent =
    view === 'instructions'
      ? 'How to play'
      : view === 'formats'
        ? 'Game mode'
        : view === 'records'
          ? 'Personal bests'
          : 'Paused'
  $('resume').textContent =
    view === 'instructions' || view === 'records'
      ? 'Got it'
      : view === 'formats'
        ? 'Cancel'
        : 'Resume'
  dialog.querySelector('.menuBody')!.scrollTop = 0
  if (!dialog.open) dialog.showModal()
  audio.quiet(true)
}

function pause(help: boolean) {
  openDialogView(help ? 'instructions' : 'options')
}

function closeDialog() {
  audio.quiet(false)
  if (dialog.open) dialog.close()
}

dialog.oncancel = () => audio.quiet(false)
dialog.onclose = () => {
  prev = performance.now()
  audio.quiet(document.hidden)
  dirty = true
}
$('resume').onclick = $('close').onclick = closeDialog
$('restart').onclick = () => {
  closeDialog()
  setup(contest.mode)
}
$('change').onclick = $('modes').onclick = () => openDialogView('formats')
$('records').onclick = () => openDialogView('records')
formatButtons.forEach((button, i) => {
  button.onclick = () => {
    closeDialog()
    setup(modes[i])
  }
})
$('pause').onclick = () => pause(false)
$('controls').onclick = $('help').onclick = () => pause(true)

const minuteBack = createChallengeBackHandler({
  isDialogOpen: () => dialog.open,
  closeDialog,
  isActiveGame: () =>
    phase === 'play' ||
    phase === 'replay' ||
    start !== null ||
    (phase === 'aim' && contest.turn > 0) ||
    (phase === 'result' && !contest.over),
  pauseGame: () => pause(false),
  toMainMenu: () => {
    location.href = './'
  },
})
Object.assign(window, { minuteBack })
window.addEventListener('minute-pause', () => {
  if (!dialog.open && phase !== 'result') pause(false)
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
  $('hint').hidden = true
  dirty = true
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
    pause(false)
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
  if (k === 'KeyQ' || k === 'KeyZ') curve(aim.curl - 1)
  if (k === 'KeyE' || k === 'KeyC') curve(aim.curl + 1)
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
  if (document.hidden && phase !== 'result') pause(false)
  audio.quiet(document.hidden || dialog.open)
}
window.onresize = () => {
  resize()
  dirty = true
}
function place(id: string, z: number, y: number) {
  const p = screen(new V(105, y, z))
  $(id).style.transform = 'translate(' + p.x + 'px,' + p.y + 'px) translate(-50%,-50%)'
}
function paint() {
  const s = contest.setup
  drawGame(s, aim, 0.72, clock, t, shot, phase === 'replay')
  if (phase === 'aim') {
    place('target', aim.z, aim.y)
    place('bonus', s.bonus, s.high)
    const size = Math.abs(screen(new V(105, 1, 0)).y - screen(new V(105, 1.91, 0)).y)
    $('bonus').style.width = size + 'px'
    const locked = Math.hypot(aim.y - s.high, aim.z - s.bonus) < 0.44
    $('target').classList.toggle('locked', locked)
    $('bonus').classList.toggle('locked', locked)
  }
  dirty = false
}
function tick(now: number) {
  const elapsed = prev ? (now - prev) / 1000 : 0
  prev = now
  const dt = Math.min(0.09, elapsed)
  const pad = controller()
  if (pad.press(9)) {
    if (dialog.open) closeDialog()
    else pause(false)
  }
  if (!dialog.open && !document.hidden) {
    if (pad.press(2)) replay()
    if (pad.press(0)) {
      if (phase === 'result') advance()
      else if (phase === 'replay' || (phase === 'play' && shot && t > shot.event + 0.43)) finish()
      else charge(-5)
    }
    if (pad.release(0)) release(-5)
    if (phase === 'aim') {
      if (pad.press(4)) curve(aim.curl - 1)
      if (pad.press(5)) curve(aim.curl + 1)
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
        $('power').style.width = pct
        $('needle').style.left = pct
        $('percent').textContent = pct
        shoot.classList.toggle('sweet', inSweet)
        $('kickMeter').classList.toggle('sweet', inSweet)
        if (inSweet && !wasSweet) haptic(8)
        wasSweet = inSweet
      }
    } else if (shot && phase !== 'result') {
      const before = t
      t += dt * (phase === 'replay' ? 0.4 : 1)
      if (before < 0 && t >= 0) {
        audio.kick()
        if (phase === 'play') $('speed').textContent = Math.round(shot.speed) + ' km/h'
      }
      if (before < shot.event && t >= shot.event) {
        const post = ['Off the post', 'Crossbar'].includes(shot.result)
        if (shot.result === 'Saved') audio.save()
        else if (shot.result === 'Blocked') audio.impact()
        else if (phase === 'play' || post) audio.outcome(shot.scored, post)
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
      const celebrating = shot.scored && phase === 'play' && !reduced.matches
      if (celebrating && t > shot.event + 0.43) {
        $('speed').textContent = 'GOAL!'
        $('skip').hidden = false
        $('skip').textContent = 'Continue ›'
      }
      if (t >= shot.event + (celebrating ? 2.35 : 0.84)) finish()
      dirty = true
    }
    if ((phase !== 'result' && now - lastDraw > 45) || dirty) {
      if (+settings.value === -1 && quality > 0 && elapsed < 0.4) {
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
  requestAnimationFrame(tick)
}
setup('Free kick')
await document.fonts.ready
paint()
requestAnimationFrame(tick)

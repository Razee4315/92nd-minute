import { FramePacer } from './frameBudget'
import './game.css'
import './attack.css'
import './touchControls.css'
import './challenge.css'
import { wordmark } from './brand'
import { deviceUsed, onDevice } from './device'
import { guide, guideSection } from './guide'
import { art, feelPad, graphicsRow, pauseControls, pauseSheet } from './pauseSheet'
import { icon, keyArt, touchKey } from './touchKeys'
import { configureTouch, movementStick, touchOptions } from './touchStick'
import { paintTerrace } from './terrace'
import { Vector3 as V, MathUtils } from 'three'
import { clamp, smooth } from './play'
import { setGround } from './ground'
import { autoQuality, camera, mobileGpu, moveLights } from './stage'
import { render, quality } from './lens'
import { Attack } from './attack'
import {
  striker,
  line,
  gameBall,
  animateKeeper,
  screen,
  graphics,
  resize,
  applySavedKits,
} from './arena'
import { controller, hasGamepad, onGamepadConnect } from './pad'
import { indicators } from './indicators'
import { sampleShot, sweet } from './freekick'
import * as audio from './gameAudio'
import {
  BREAK_BONUS_POINTS,
  breakObjectiveFor,
  breakTier,
  createChallengeBackHandler,
  evaluateBreakAttempt,
  loadBreakProgress,
  recordBreakRun,
  safeGet,
  safeSet,
  saveBreakProgress,
  type BadgeTone,
  type BreakEvaluation,
  type BreakObjective,
  type SkillBadge,
  type TierInfo,
} from './challenge'

document.title = 'Counterattack - 92nd Minute'
const actors = [striker, line[2], line[3], line[0], line[1]]
const main = document.createElement('main')
// The same stick and buttons as in a match, from the same stylesheet.
main.className = 'attack match'
document.body.append(main)
const $ = (id: string) => document.getElementById(id)!
const logo = '<div class="logo">' + wordmark + '</div>'
paintTerrace(document.documentElement)
main.innerHTML = `
<header>${logo}
 <div id="match"><b id="remaining">14.0</b><div><strong id="level"></strong><div id="attempts"></div></div></div>
 <nav><button id="audio" aria-label="Toggle sound"></button><button id="pause" aria-label="Pause and controls"><svg viewBox="0 0 24 24"><path stroke-width="4" d="M8 6v12m8-12v12"/></svg></button></nav>
</header>
<div id="activeMark"><svg viewBox="-2 -2 28 28"><path d="M12 1l3.3 7.1L23 9l-5.7 5.4 1.5 7.6L12 18.2 5.2 22l1.5-7.6L1 9l7.7-.9Z"/></svg><span id="number" class="sr"></span></div>
<div id="recipient"></div>
<div id="radar" hidden aria-hidden="true">
 <svg viewBox="0 0 114 112"><path d="M1 1h112v110H1z M10 1v42h94V1M34 1v15h46V1M40 43q17 20 34 0"/><circle cx="57" cy="28" r="1"/></svg>
 <i></i><i></i><i></i><i></i><i></i><i></i>
</div>
<div id="target" hidden><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M2 12h6m8 0h6M12 2v6m0 8v6"/></svg></div>
<div id="call" hidden></div>
<div id="cue" hidden aria-live="polite"></div>
<div id="playHud">
 <div id="breakBrief" class="challenge-brief" aria-live="polite">
  <div id="breakScore" class="challenge-pill challenge-pb"></div>
  <div id="breakObjective" class="challenge-pill"></div>
  <div id="breakStreak" class="challenge-pill challenge-streak" hidden></div>
 </div>
 <div id="intro"><div><h1>Counterattack</h1><p><span>Beat two defenders.</span> <span>Score in 14 seconds.</span></p><small id="introBest" hidden></small></div><button id="start" class="gold">Start</button></div>
 <div class="moveKeys"><span><kbd>↑↓←→</kbd> Move</span><span><kbd>W</kbd> Sprint</span><span><kbd>S</kbd> Pass</span><span><kbd>A</kbd> Lob</span><span><kbd>D</kbd> Hold to shoot</span><span><kbd>Z / C</kbd> Bend</span></div>
 <div id="onPitch">
  <div id="stick"><i></i></div>
  <div id="touch"><button id="spin" aria-pressed="false" data-curl="0">${icon(keyArt.bend)}<span>Bend</span></button><button id="lob"></button><button id="pass"></button><button id="shoot"></button></div>
 </div>
 <div id="force" hidden><div class="forceHead"><b id="aimLabel"></b><span id="forcePct"></span></div><div class="meter" id="breakMeter"><i id="power"></i><em></em><b id="needle"></b></div></div>
</div>
<div id="review" hidden><span>Replay, 0.55×</span><button id="skip">Skip</button></div>
<section id="result" hidden aria-live="polite"><div id="outcome"></div><h1 id="title"></h1><div id="tags" class="challenge-tags" hidden></div><div id="summaryCard" class="challenge-summary" hidden></div><p id="detail"></p><div class="actions"><button id="replay">Replay</button><button class="gold" id="next"></button></div></section>
${pauseSheet([
  { id: 'controls', art: art.help, name: 'How to play', note: 'Every button, explained' },
  { id: 'restart', art: art.again, name: 'Restart', note: 'Back to the first attack' },
  { id: 'toOptions', art: art.settings, name: 'Settings', note: 'Graphics and controls' },
  { id: 'records', art: art.best, name: 'Your best scores', note: 'Goals, streaks and the fastest finish' },
], `
 <div data-view="guide" hidden><p class="scoring">Five attacks, 14 seconds each. The star is you. The ring is who gets your pass.</p>${guideSection('break')}</div>
 <div id="breakRecords" class="challenge-records" data-view="records" hidden></div>
 <div id="options" data-view="options" hidden>${graphicsRow}<div class="row forTouch">Movement stick<select id="stickSide"><option value="left">Left thumb</option><option value="right">Right thumb</option></select></div>${touchOptions}</div>`)}`
configureTouch(main)
touchKey('lob', 'Lob', 'lob')
touchKey('pass', 'Pass', 'pass')
touchKey('shoot', 'Shoot', 'shoot')

const dots = Array.from(document.querySelectorAll<HTMLElement>('#radar i'))
const menu = $('menu') as HTMLDialogElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const defaultTargetFps = mobileGpu ? 60 : 0
let targetFps = defaultTargetFps
const pacer = new FramePacer()
let thermalLevel = 'nominal'
let thermalDowngraded = false
const FIXED_DT = 1 / 60
let accumulator = 0
let rafId = 0
const radarEl = $('radar')
const remainingEl = $('remaining')
const numberEl = $('number')
const targetEl = $('target')
const activeMarkEl = $('activeMark')
const recipientEl = $('recipient')
const forceEl = $('force')
const aimLabelEl = $('aimLabel')
const forcePctEl = $('forcePct')
const breakMeterEl = $('breakMeter')
const powerEl = $('power')
const needleEl = $('needle')
const callEl = $('call')
const cueEl = $('cue')
const playHudEl = $('playHud')
const spinEl = $('spin')
const strikeEl = $('shoot')
const pinnedEl = { activeMark: activeMarkEl, recipient: recipientEl, target: targetEl }
const lastPin = { activeMark: '', recipient: '', target: '' }
let radarW = 0,
  radarH = 0,
  nextRadar = 0,
  breakMeterW = 0,
  lastPowerPct = ''
const pinTmp = new V()
const focusTmp = new V()
const ballGroundTmp = new V()
const lookTmp = new V()
const replayEyeTmp = new V()
const celebOffsetTmp = new V()
const focusRenderTmp = new V()
const zeroVel = new V()
const breakHit = { age: -1, y: 0, z: 0, depth: 0 }
const breakFilm = { bars: 0, fade: 1, aperture: 1.3, hit: breakHit }
function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value
}
let attempt = new Attack(),
  goals: boolean[] = [],
  clock = 0,
  last = 0,
  slow = 0,
  dirty = true,
  review = -1
let progress = loadBreakProgress()
let previousBest = progress.bestScore
let runIndex = 0
let runScore = 0
let runStreak = 0
let bestRunStreak = 0
let runObjectivesHit = 0
let runFastestGoal = 0
let usedLob = false
let shotCurl = 0
let currentObjective: BreakObjective = breakObjectiveFor(0, 0)
let recordedAttempt: Attack | null = null
let lastEval: BreakEvaluation | null = null
let runFinalized = false
let runOutcome: { isNewBest: boolean; prevBest: number; delta: number; tier: TierInfo } | null = null
let cueUntil = 0
let wasSweet = false

const keys = new Set<string>()
let stickX = 0,
  stickY = 0,
  sprint = false
const setting = $('graphics') as HTMLSelectElement
let qualitySetting = Number(safeGet('92.quality') ?? -1)
setting.value = String(qualitySetting)
const controlSide = $('stickSide') as HTMLSelectElement
if (safeGet('92.stick') === 'right') controlSide.value = 'right'
main.dataset.stick = controlSide.value
controlSide.onchange = () => {
  audio.select()
  cancel()
  main.dataset.stick = controlSide.value
  safeSet('92.stick', controlSide.value)
}
function applyThermal(level: string) {
  thermalLevel = level
  let changed = false
  if (level === 'light') {
    targetFps = defaultTargetFps > 0 ? Math.min(defaultTargetFps, 60) : 60
    if (qualitySetting < 0 && quality > 1) {
      graphics(1)
      thermalDowngraded = true
      changed = true
    }
  } else if (level === 'moderate') {
    targetFps = 45
    const modQ = Math.max(0, autoQuality() - 1)
    if (qualitySetting < 0 && quality > modQ) {
      graphics(modQ)
      thermalDowngraded = true
      changed = true
    }
  } else if (level === 'severe' || level === 'critical') {
    targetFps = 30
    if (qualitySetting < 0 && quality > 0) {
      graphics(0)
      thermalDowngraded = true
      changed = true
    }
  } else if (level === 'nominal') {
    targetFps = defaultTargetFps
    if (qualitySetting < 0 && thermalDowngraded) {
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
// The same floodlit ground as a full match, with its crowd, its light and its grass.
setGround('night')
graphics(qualitySetting < 0 ? autoQuality() : qualitySetting)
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
setting.onchange = () => {
  qualitySetting = Number(setting.value)
  safeSet('92.quality', setting.value)
  thermalDowngraded = false
  graphics(qualitySetting < 0 ? autoQuality() : qualitySetting)
  if (qualitySetting < 0 && thermalLevel !== 'nominal') applyThermal(thermalLevel)
  dirty = true
  slow = 0
  wake()
}

function haptic(ms: number) {
  if (reduced.matches) return
  try {
    navigator.vibrate?.(ms)
  } catch {
    // Ignore unsupported vibration.
  }
}

function showCue(text: string, tone: BadgeTone = 'gold', duration = 1.35) {
  const el = $('cue')
  el.textContent = text
  el.dataset.tone = tone
  cueUntil = clock + duration
}

function isObjectiveArmed() {
  if (currentObjective.id === 'team-move') return attempt.passes >= 1
  if (currentObjective.id === 'lob-assist') return usedLob && attempt.passes >= 1
  if (currentObjective.id === 'tiki-taka') return attempt.passes >= 2
  if (currentObjective.id === 'curled-finish') return attempt.aim.curl !== 0
  return false
}

function updateBreakBrief(pulse = false) {
  const bestDisplay = Math.max(runScore, previousBest)
  $('breakScore').innerHTML =
    '<span>Score</span><strong>' +
    runScore +
    '</strong>' +
    (previousBest ? '<small>Best ' + bestDisplay + '</small>' : '')
  const armed = isObjectiveArmed()
  const objEl = $('breakObjective')
  objEl.classList.toggle('done', armed)
  objEl.classList.remove('pulse')
  objEl.innerHTML = armed
    ? '<b>Ready</b><span>Finish to claim</span><em>+' + BREAK_BONUS_POINTS + '</em>'
    : '<b>Bonus</b><span>' + currentObjective.shortLabel + '</span><em>+' + BREAK_BONUS_POINTS + '</em>'
  if (pulse && !reduced.matches) {
    void objEl.offsetWidth
    objEl.classList.add('pulse')
  }
  const streakEl = $('breakStreak')
  streakEl.hidden = runStreak < 2
  if (runStreak >= 2) {
    streakEl.innerHTML = '<b>Streak</b><span>' + runStreak + ' in a row</span>'
  }
}

function updateIntroBest() {
  const el = $('introBest')
  if (progress.bestScore > 0) {
    const tier = breakTier(progress.bestScore)
    el.hidden = false
    el.textContent =
      'Best: ' +
      progress.bestScore +
      ' pts, ' +
      progress.bestGoals +
      ' of 5 scored, ' +
      tier.name
  } else {
    el.hidden = true
  }
}

function renderBreakRecords() {
  const tier = breakTier(progress.bestScore)
  $('breakRecords').innerHTML = `
   <div class="challenge-record-card"><span>Best score</span><strong>${progress.bestScore}</strong><small>${progress.bestScore > 0 ? tier.name + ' tier' : 'No score yet'}</small></div>
   <div class="challenge-record-card"><span>Best goals</span><strong>${progress.bestGoals} / 5</strong><small>${progress.sweeps > 0 ? progress.sweeps + ' clean ' + (progress.sweeps === 1 ? 'sweep' : 'sweeps') : progress.goals + ' career goals'}</small></div>
   <div class="challenge-record-card"><span>Fastest goal</span><strong>${progress.fastestGoal ? progress.fastestGoal.toFixed(1) + 's' : '—'}</strong><small>${progress.bestStreak > 1 ? 'Best streak: ' + progress.bestStreak : 'Beat the 14s clock'}</small></div>
   <div class="challenge-record-card"><span>Bonus targets</span><strong>${progress.objectives}</strong><small>${progress.runs} ${progress.runs === 1 ? 'run' : 'runs'} played</small></div>`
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
  if (goals.length !== 5 || !runOutcome) {
    el.hidden = true
    return
  }
  const { isNewBest, prevBest, delta, tier } = runOutcome
  const deltaText = isNewBest
    ? prevBest > 0
      ? 'New best +' + delta
      : 'New best'
    : prevBest > 0
      ? Math.max(0, prevBest - runScore) + ' to best'
      : 'First run'
  const pct = Math.round(tier.progress * 100)
  el.hidden = false
  el.innerHTML = `
   <div class="challenge-summary-head">
    <div class="challenge-tier" data-medal="${tier.medal}"><i></i><span>${tier.name}</span></div>
    <span class="challenge-delta${isNewBest ? ' new' : ''}">${deltaText}</span>
   </div>
   <div class="challenge-grid">
    <div class="challenge-stat"><span>Score</span><b>${runScore}</b></div>
    <div class="challenge-stat"><span>Best</span><b>${Math.max(runScore, prevBest)}</b></div>
    <div class="challenge-stat"><span>Bonus</span><b>${runObjectivesHit}/5</b></div>
    <div class="challenge-stat"><span>Fastest</span><b>${runFastestGoal ? runFastestGoal.toFixed(1) + 's' : '—'}</b></div>
   </div>
   ${
     tier.nextName && tier.nextTarget !== null
       ? `<div class="challenge-progress"><div class="challenge-progress-meta"><span>Next: ${tier.nextName}</span><span>${tier.nextTarget} pts</span></div><div class="challenge-bar"><i style="width:${pct}%"></i></div></div>`
       : `<div class="challenge-progress"><div class="challenge-progress-meta"><span>Top tier achieved</span><span>${tier.name}</span></div><div class="challenge-bar"><i style="width:100%"></i></div></div>`
   }`
}

function sound() {
  $('audio').setAttribute('aria-pressed', String(audio.sound))
  $('audio').innerHTML =
    '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9H3z ' +
    (audio.sound ? 'M16 8q4 4 0 8 M19 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6') +
    '"/></svg>'
}
sound()
$('audio').onclick = () => {
  audio.toggle()
  sound()
}

function score() {
  $('level').textContent = 'Attack ' + (attempt.level + 1) + ' / 5'
  $('attempts').innerHTML = Array.from(
    { length: 5 },
    (_, i) =>
      '<i class="' +
      (i < goals.length ? (goals[i] ? 'goal' : 'miss') : i === attempt.level ? 'active' : '') +
      '"></i>',
  ).join('')
}

function capture() {
  const a = attempt
  return {
    left: a.left,
    time: a.time,
    active: a.active,
    passer: a.transfer?.passer ?? a.active,
    travel: a.transfer ? clamp((a.time - a.transfer.start) / a.transfer.duration) : 0,
    ball: a.ball.clone(),
    spin: a.spin.clone(),
    elapsed: a.elapsed,
    keeper: a.keeper,
    keeperX: a.keeperX,
    gatherAge: a.gatherAge,
    shot: a.flight,
    celebration: a.celebration,
    runners: a.runners.map((r, i) => ({
      at: r.pos.clone(),
      bank: r.bank,
      heading: Math.atan2(r.face.x, r.face.z),
      pace: r.velocity.length(),
      cycle: r.cycle,
      tap: i === a.active ? a.tap : undefined,
      kicking: a.time - r.kick,
      shotLoad: a.active === i && a.charging !== null ? a.power : 0,
      kickStyle: r.kickStyle,
      claim: r.claim,
      claiming: a.time - r.claimAt,
    })),
  }
}
type Snapshot = ReturnType<typeof capture>
const TAPE_CAP = 360
const tapeBuf: (Snapshot | undefined)[] = new Array(TAPE_CAP)
let tapeHead = 0
let tapeCount = 0
let reviewIndex = 0
function tapeReset() {
  tapeHead = 0
  tapeCount = 0
  reviewIndex = 0
}
function tapeAt(index: number): Snapshot {
  return tapeBuf[(tapeHead + index) % TAPE_CAP]!
}
function tapePush(s: Snapshot) {
  if (tapeCount === TAPE_CAP) {
    tapeBuf[tapeHead] = s
    tapeHead = (tapeHead + 1) % TAPE_CAP
  } else {
    tapeBuf[(tapeHead + tapeCount) % TAPE_CAP] = s
    tapeCount++
  }
  while (tapeCount > 1 && tapeAt(0).time < s.time - 5) {
    tapeHead = (tapeHead + 1) % TAPE_CAP
    tapeCount--
  }
}
let lastReplay: Snapshot | null = null
// Keep the final approach, strike and save. Re-sample the poses at replay speed.
function playback(now: number) {
  while (reviewIndex < tapeCount - 2 && tapeAt(reviewIndex + 1).time < now) reviewIndex++
  const a = tapeAt(reviewIndex),
    b = reviewIndex + 1 < tapeCount ? tapeAt(reviewIndex + 1) : a
  const u = clamp((now - a.time) / Math.max(0.00001, b.time - a.time))
  const lerp = (x: number, y: number) => MathUtils.lerp(x, y, u)
  return {
    ...a,
    time: now,
    elapsed: lerp(a.elapsed, b.elapsed),
    travel: b.travel >= a.travel ? lerp(a.travel, b.travel) : lerp(a.travel, 1),
    keeper: lerp(a.keeper, b.keeper),
    keeperX: lerp(a.keeperX, b.keeperX),
    gatherAge: a.gatherAge < 0 ? a.gatherAge : lerp(a.gatherAge, b.gatherAge),
    ball: a.ball.clone().lerp(b.ball, u),
    spin: a.spin.clone().slerp(b.spin, u),
    runners: a.runners.map((r, j) => {
      const next = b.runners[j]
      return {
        ...r,
        at: r.at.clone().lerp(next.at, u),
        cycle: lerp(r.cycle, next.cycle),
        tap: r.tap !== undefined && next.tap !== undefined && next.tap >= r.tap
          ? lerp(r.tap, next.tap) : r.tap,
        pace: lerp(r.pace, next.pace),
        bank: lerp(r.bank, next.bank),
        shotLoad: lerp(r.shotLoad, next.shotLoad),
        claiming: r.claim === next.claim ? lerp(r.claiming, next.claiming) : r.claiming,
        kicking:
          Math.abs(r.kicking - next.kicking) < 0.1 ? lerp(r.kicking, next.kicking) : r.kicking,
        heading:
          r.heading +
          Math.atan2(Math.sin(next.heading - r.heading), Math.cos(next.heading - r.heading)) * u,
      }
    }),
  }
}
function kickOff() {
  if (attempt.result || menu.open) return
  if (!attempt.started) {
    audio.scene('match')
    audio.enable()
    attempt.started = true
    $('intro').hidden = true
    radarW = radarH = 0
    nextRadar = 0
    dirty = true
    wake()
  }
}
function pass(lob: boolean) {
  if (!attempt.canAct || attempt.charging !== null) return
  kickOff()
  attempt.pass(lob)
  haptic(10)
}
function charge() {
  if (attempt.canAct) {
    kickOff()
    wasSweet = false
    attempt.startCharge()
  }
}
function release() {
  if (!menu.open) {
    const hadCharge = attempt.charging !== null && attempt.canAct
    if (hadCharge) shotCurl = attempt.aim.curl
    attempt.shoot()
    if (hadCharge && attempt.flight) {
      cueUntil = 0
      haptic(sweet(attempt.flight.power) ? 20 : 12)
    }
  }
}
function syncSpinUi() {
  const spinEl = $('spin')
  const curl = attempt.aim.curl
  const label = curl === 0 ? 'Straight' : curl > 0 ? 'Bend right' : 'Bend left'
  if (spinEl.dataset.label === label) return
  spinEl.dataset.label = label
  spinEl.innerHTML = icon(curl ? keyArt.bend : 'M12 21V3M6 9l6-6 6 6') + '<span>Bend</span>'
  spinEl.dataset.curl = String(curl)
  spinEl.setAttribute('aria-pressed', String(curl !== 0))
  spinEl.setAttribute('aria-label', 'Shot spin: ' + label + '. Press to change')
}
function bend(n: number) {
  audio.select()
  attempt.aim.curl = attempt.aim.curl === n ? 0 : n
  syncSpinUi()
  updateBreakBrief()
  if (attempt.started && !attempt.result && !attempt.flight) {
    showCue($('spin').dataset.label!, attempt.aim.curl === 0 ? 'ice' : 'gold', 0.95)
  }
}
$('spin').onclick = () => bend(attempt.aim.curl === 0 ? -1 : attempt.aim.curl < 0 ? 1 : 0)

function onPassComplete(lobbed: boolean) {
  if (lobbed) usedLob = true
  const armed = isObjectiveArmed()
  updateBreakBrief(armed)
  if (lobbed) showCue('Lofted switch!', 'mint')
  else if (attempt.passes >= 3) showCue('Tiki-taka!', 'mint')
  else if (attempt.passes === 2) showCue('One-two!', 'mint')
  else showCue('Clean link-up', 'gold', 1.1)
}

function end() {
  if (review < 0) {
    if (attempt !== recordedAttempt) {
      recordedAttempt = attempt
      const scored = !!attempt.flight?.scored
      goals.push(scored)
      const goalTime = scored ? Math.max(0.1, Number((14 - attempt.left).toFixed(1))) : 0
      const ev = evaluateBreakAttempt({
        scored,
        result: attempt.result,
        passes: attempt.passes,
        usedLob,
        curl: shotCurl,
        left: attempt.left,
        elapsedToGoal: goalTime,
        power: attempt.flight?.power ?? 0,
        speed: attempt.flight?.speed ?? 0,
        hasFlight: !!attempt.flight,
        objective: currentObjective,
        streakBefore: runStreak,
      })
      lastEval = ev
      runScore += ev.points
      runStreak = ev.streakAfter
      if (ev.streakAfter > bestRunStreak) bestRunStreak = ev.streakAfter
      if (ev.objectiveHit) runObjectivesHit += 1
      if (scored) {
        progress.goals += 1
        if (ev.objectiveHit) progress.objectives += 1
        if (goalTime > 0 && (runFastestGoal === 0 || goalTime < runFastestGoal)) {
          runFastestGoal = goalTime
        }
        if (goalTime > 0 && (progress.fastestGoal === 0 || goalTime < progress.fastestGoal)) {
          progress.fastestGoal = goalTime
        }
        if (ev.streakAfter > progress.bestStreak) progress.bestStreak = ev.streakAfter
        if (runScore > progress.bestScore) progress.bestScore = runScore
        const currentGoals = goals.filter(Boolean).length
        if (currentGoals > progress.bestGoals) progress.bestGoals = currentGoals
        saveBreakProgress(progress)
      }
      if (goals.length === 5 && !runFinalized) {
        runFinalized = true
        runOutcome = recordBreakRun(progress, {
          score: runScore,
          goals: goals.filter(Boolean).length,
          bestRunStreak,
          fastestGoal: runFastestGoal,
          baselineBest: previousBest,
        })
        runIndex += 1
      }
      score()
    }
  } else {
    review = -1
    lastReplay = null
  }
  audio.scene('match')
  audio.intensity(0.12, 0, 0)
  const lastAttack = goals.length === 5
  const ev = lastEval!
  const isNewBest = lastAttack && !!runOutcome?.isNewBest
  $('outcome').textContent = lastAttack
    ? isNewBest
      ? 'New personal best'
      : 'Full time'
    : ev.headline
  $('title').textContent = lastAttack ? goals.filter(Boolean).length + ' of 5 scored' : attempt.result
  $('detail').textContent = lastAttack
    ? runScore +
      ' pts, ' +
      (runOutcome?.tier.name ?? breakTier(runScore).name) +
      (runFastestGoal ? '. Fastest goal ' + runFastestGoal.toFixed(1) + ' s' : '')
    : ev.tip
  renderBadges(lastAttack ? [] : ev.badges)
  renderSummaryCard()
  $('next').textContent = lastAttack ? 'Play again' : 'Next attack'
  main.dataset.phase = 'result'
  main.dataset.final = String(lastAttack)
  $('cue').hidden = true
  $('review').hidden = true
  $('result').hidden = false
  resultAt = performance.now()
  $('playHud').hidden = true
  accumulator = 0
  dirty = true
  wake()
}

function reset(all = false) {
  audio.scene('match')
  if (all || goals.length === 5) {
    goals = []
    progress = loadBreakProgress()
    previousBest = progress.bestScore
    runScore = 0
    runStreak = 0
    bestRunStreak = 0
    runObjectivesHit = 0
    runFastestGoal = 0
    runFinalized = false
    runOutcome = null
  }
  cancel()
  accumulator = 0
  attempt = new Attack(goals.length)
  usedLob = false
  shotCurl = 0
  recordedAttempt = null
  lastEval = null
  wasSweet = false
  cueUntil = 0
  currentObjective = breakObjectiveFor(goals.length, runIndex)
  tapeReset()
  review = -1
  lastReplay = null
  radarW = radarH = breakMeterW = 0
  nextRadar = 0
  lastPowerPct = ''
  score()
  syncSpinUi()
  updateBreakBrief(goals.length > 0)
  updateIntroBest()
  // Bonuses wait until he has finished one run.
  main.dataset.learning = String(progress.runs === 0)
  dirty = true
  $('cue').hidden = true
  $('result').hidden = $('review').hidden = true
  $('playHud').hidden = false
  $('intro').hidden = goals.length > 0
  main.dataset.phase = 'aim'
  main.dataset.final = 'false'
  wake()
}

function replay() {
  if (!attempt.result || review >= 0 || tapeCount < 2) return
  accumulator = 0
  reviewIndex = 0
  review = tapeAt(0).time
  lastReplay = playback(review)
  audio.scene('replay')
  main.dataset.phase = 'replay'
  $('cue').hidden = true
  $('result').hidden = true
  $('review').hidden = false
  wake()
}
$('start').onclick = () => {
  audio.select(true)
  kickOff()
  keys.add('ArrowUp')
  setTimeout(() => keys.delete('ArrowUp'), 280)
}
// The result lies where Pass and Shoot were. A thumb that was still busy with those chooses nothing here.
let resultAt = 0
let touchedAt = 0
addEventListener('pointerdown', () => { touchedAt = performance.now() }, true)
$('result').addEventListener('click', (e) => {
  if (deviceUsed() === 'touch' && touchedAt < resultAt + 350) e.stopPropagation()
}, true)
$('next').onclick = () => {
  audio.select(true)
  reset()
}
$('replay').onclick = () => {
  audio.select()
  replay()
}
$('skip').onclick = () => {
  audio.select()
  end()
}

function cancel() {
  keys.clear()
  movement.clear()
  wasSweet = false
  attempt.cancelInput()
  $('stick').classList.remove('aimHint')
  $('shoot').classList.remove('charging', 'sweet')
  for (const id of ['lob', 'pass', 'shoot']) $(id).classList.remove('held')
}

// On the root, where the shared touch controls look for it.
const hands = () => {
  document.documentElement.dataset.hands = deviceUsed()
  if (deviceUsed() !== 'touch' && stickX * stickX + stickY * stickY > 0) movement.clear()
}
onDevice(hands)
hands()
const howTo = guide(menu)
const sheet = pauseControls({
  pause: {
    title: 'Paused',
    opened() {
      $('pauseLine').textContent = 'Attack ' + (attempt.level + 1) + ' of 5, score ' + runScore
      $('records').hidden = progress.runs === 0
    },
  },
  guide: {
    title: 'How to play',
    opened() {
      $('guide').hidden = false
      howTo.open()
    },
  },
  records: { title: 'Your best scores', opened: renderBreakRecords },
  options: { title: 'Settings' },
}, {
  opened() {
    cancel()
    accumulator = 0
    audio.quiet(true)
    suspendIfIdle()
  },
  closed() {
    last = performance.now()
    accumulator = 0
    dirty = true
    audio.quiet(document.hidden)
    wake()
  },
})
const pause = () => sheet.open()
const closeMenu = sheet.close
menu.addEventListener('click', (e) => {
  if (e.target instanceof Element && e.target.closest('button')) audio.select()
})
$('pause').onclick = () => {
  audio.select()
  pause()
}
$('controls').onclick = () => sheet.show('guide')
$('toOptions').onclick = () => sheet.show('options')
$('records').onclick = () => sheet.show('records')
$('restart').onclick = () => {
  closeMenu()
  reset(true)
}

const minuteBack = createChallengeBackHandler({
  isDialogOpen: () => menu.open,
  closeDialog: sheet.back,
  isActiveGame: () =>
    review >= 0 ||
    (attempt.started && !attempt.result) ||
    (goals.length > 0 && goals.length < 5),
  pauseGame: pause,
  toMainMenu: () => {
    location.href = './'
  },
})
Object.assign(window, { minuteBack })
window.addEventListener('minute-pause', () => {
  if (!menu.open && (!attempt.result || review >= 0)) pause()
  else cancel()
})

window.onresize = () => {
  resize()
  movement.clear()
  radarW = radarH = breakMeterW = 0
  dirty = true
  wake()
}
window.onblur = cancel
document.onvisibilitychange = () => {
  if (document.hidden) {
    if ((!attempt.result || review >= 0) && !menu.open) pause()
    suspendIfIdle()
  } else {
    wake()
  }
  audio.quiet(document.hidden || menu.open)
}
window.onkeydown = (e) => {
  if (menu.open || e.metaKey || e.altKey || e.ctrlKey) return
  const k = e.code
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'].includes(k)) e.preventDefault()
  if (e.repeat) return
  if (k === 'Escape' || k === 'KeyP') {
    e.preventDefault()
    pause()
    return
  }
  if (attempt.result) {
    if (k === 'KeyR') replay()
    if (k === 'Enter' || k === 'Space') review >= 0 ? end() : reset()
    return
  }
  if (k.startsWith('Arrow') || k === 'Enter') kickOff()
  keys.add(k)
  if (k === 'KeyS' || k === 'KeyA') pass(k === 'KeyA')
  if (k === 'KeyD' || k === 'Space') charge()
  if (k === 'KeyZ' || k === 'KeyC') bend(k === 'KeyZ' ? -1 : 1)
}
window.onkeyup = (e) => {
  keys.delete(e.code)
  if (e.code === 'KeyD' || e.code === 'Space') release()
}
const stick = $('stick')
const movement = movementStick(stick,
  () => {
    if (attempt.result || menu.open || review >= 0) return false
    kickOff()
    return true
  },
  (x, y, run) => { stickX = x; stickY = -y; sprint = run },
  () => haptic(8),
)
window.addEventListener('pointerdown', e => {
  if (!(e.target instanceof HTMLCanvasElement) || e.pointerType === 'mouse' || !attempt.started) return
  const across = main.dataset.stick === 'right' ? innerWidth - e.clientX : e.clientX
  if (across < innerWidth * .46 && e.clientY > innerHeight * .3) movement.take(e)
})
for (const id of ['shoot', 'lob', 'pass']) {
  const button = $(id)
  let pressX = 0
  let slideApplied = false
  button.onpointerdown = (e) => {
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    button.classList.add('held')
    pressX = e.clientX
    slideApplied = false
    if (id === 'shoot') charge()
    else pass(id === 'lob')
  }
  if (id === 'shoot') {
    button.onpointermove = (e) => {
      if (e.pointerType !== 'touch' || attempt.charging === null) return
      const dx = e.clientX - pressX
      const desired = Math.abs(dx) > 28 ? (dx < 0 ? -1 : 1) : slideApplied ? 0 : attempt.aim.curl
      if (desired !== attempt.aim.curl) {
        slideApplied = true
        attempt.aim.curl = desired
        syncSpinUi()
        updateBreakBrief()
      }
    }
  }
  button.onpointerup = () => {
    button.classList.remove('held')
    if (id === 'shoot') release()
  }
  button.onlostpointercapture = () => {
    button.classList.remove('held')
    if (id === 'shoot') {
      attempt.charging = null
      button.classList.remove('charging', 'sweet')
    }
  }
}
document.oncontextmenu = (e) => e.preventDefault()

function pin(id: keyof typeof pinnedEl, pos: V, visible: boolean) {
  const el = pinnedEl[id]
  el.hidden = !visible
  if (visible) {
    const p = screen(pos)
    if (id === 'recipient') {
      el.classList.toggle('edge', p.x < 14 || p.x > innerWidth - 14 || p.y > innerHeight * 0.82)
      p.x = MathUtils.clamp(p.x, 14, innerWidth - 14)
      p.y = MathUtils.clamp(p.y, 84, innerHeight * 0.82)
    }
    const px = Math.round(p.x * 2) * 0.5
    const py = Math.round(p.y * 2) * 0.5
    const tf = 'translate3d(' + px + 'px,' + py + 'px,0) translate(-50%,-50%)'
    if (lastPin[id] !== tf) {
      lastPin[id] = tf
      el.style.transform = tf
    }
  }
}

function draw(s: Snapshot) {
  const { ball, shot, elapsed, celebration, active, runners, time } = s
  const hero = runners[active]
  const portrait = clamp((1.31 - camera.aspect) / 0.76)
  const eye = camera.position,
    focus = focusTmp.copy(hero.at),
    look = lookTmp.set(0, 0, 0)
  const follow = shot ? smooth((elapsed + 0.09) / (shot.event + 0.16)) : 0
  ballGroundTmp.copy(ball).setY(0)
  focus.lerp(ballGroundTmp, follow * 0.92)
  if (s.travel) {
    // The control marker changes immediately. Let the camera travel with
    // the ball instead of cutting to the new player's position.
    focus.copy(runners[s.passer].at).lerp(ballGroundTmp, smooth(s.travel * 4.5))
    focus.lerp(hero.at, smooth((s.travel - 0.63) / 0.37))
  }
  const center = focus.z * (0.65 + portrait * 0.19)
  const diagonal = Math.atan2(center, Math.max(14, 105 - focus.x)) * (0.36 + portrait * 0.6)
  const track = 13.8 + portrait * 7
  eye.set(
    focus.x - track * Math.cos(diagonal),
    8.75 + portrait * 2.73,
    center + track * Math.sin(diagonal),
  )
  look.set(Math.min(105, focus.x + 5.82), 0.34, center - 5.82 * Math.sin(diagonal))
  camera.fov = 41 + portrait * 14 + portrait * Math.abs(center) * 0.48
  if (review >= 0) {
    const f = shot ? smooth((elapsed + 0.08) / 0.36) : 0
    const side = attempt.keeper > 0 ? -1 : 1
    eye.set(focus.x - 2.5, 2.64, focus.z + side * (7.5 + portrait * 4))
    // Keep the keeper and posts in frame as the ball enters the box.
    if (shot && elapsed > shot.event * 0.56) {
      const tight = smooth((elapsed / shot.event - 0.56) / 0.41)
      eye.lerp(replayEyeTmp.set(96, 2.13, side * (8 + portrait * 6)), tight)
    }
    look.copy(focus).setY(0.82).lerp(ball, f)
    if (shot) {
      eye.x += f * 1.9
      look.lerp(ball, 0.65)
    }
    camera.fov = 31 + portrait * 19
  } else if (celebration > 0 && !reduced.matches) {
    const side = attempt.setup!.offset > 3 ? -1 : 1
    eye.copy(hero.at).add(celebOffsetTmp.set(-3.26, 1.19, side * 4.86))
    look.copy(hero.at).setY(1)
    camera.fov = 25 + portrait * 17
  }
  camera.lookAt(look)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  runners.forEach((r, i) => {
    const act = actors[i]
    act(-1.3, {
      ...r,
      clock: time || clock,
      watch: ball,
      idle: 1 - smooth(r.pace / 2.6),
      lead: i === active && s.gatherAge < 0,
      defeat: i >= 3 && shot?.scored ? smooth((elapsed - shot.event - 0.15 * (i - 3)) / 0.71) : 0,
      celebrate: i < 3 && celebration > 0 ? celebration : undefined,
    })
  })
  animateKeeper(s.keeper, time, elapsed, shot, { ball, keeperX: s.keeperX, gatherAge: s.gatherAge })
  gameBall(ball, shot ? sampleShot(shot, elapsed).q : s.spin, shot ? elapsed : -1)
  const live = !attempt.result && !shot && s.gatherAge < 0 && review < 0
  const showRadar = live && attempt.started
  const wasRadarHidden = radarEl.hidden
  radarEl.hidden = !showRadar
  if (showRadar && (wasRadarHidden || clock >= nextRadar)) {
    nextRadar = clock + 1 / 20
    if (wasRadarHidden || radarW === 0 || radarH === 0) {
      const rect = radarEl.getBoundingClientRect()
      radarW = rect.width
      radarH = rect.height
    }
    if (radarW > 0 && radarH > 0) {
      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i]
        const px = i === 5 ? s.keeperX : runners[i].at.x
        const pz = i === 5 ? s.keeper : runners[i].at.z
        const dx = Math.round((0.5 + pz * 0.0225) * radarW * 2) * 0.5
        const dy = Math.round(((105 - px) * 0.0226 + 0.03) * radarH * 2) * 0.5
        dot.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0) translate(-50%,-50%)'
        const cls = i === active ? 'selected' : i === attempt.passTarget ? 'open' : ''
        if (dot.className !== cls) dot.className = cls
      }
    }
  }
  playHudEl.hidden = !live
  spinEl.hidden = !attempt.started
  indicators(ball, attempt.direction, elapsed, shot, clock, hero.at, !live || !!attempt.transfer)
  const age = shot?.netTime ? elapsed - shot.netTime : -1
  const hit = shot?.netTime ? sampleShot(shot, shot.netTime).p : ball
  moveLights(focus)
  breakHit.age = age
  breakHit.y = hit.y
  breakHit.z = hit.z
  breakHit.depth = Math.max(0, ball.x - 106.68)
  breakFilm.aperture = celebration ? 8 : 1.3
  render(clock, focusRenderTmp.copy(hero.at).setY(1), zeroVel, breakFilm)
  setText(numberEl, ['10', '20', '21'][active])
  pin('activeMark', pinTmp.copy(hero.at).setY(2.37), live)
  pin('recipient', pinTmp.copy(runners[attempt.passTarget].at).setY(2.29), live && !attempt.transfer)
  const aiming = live && attempt.charging !== null
  const inSweet = aiming && sweet(attempt.power)
  pin('target', pinTmp.set(105, attempt.aim.y, attempt.aim.z), aiming)
  targetEl.classList.toggle('sweet', inSweet)
  syncSpinUi()
  forceEl.hidden = !aiming
  forceEl.classList.toggle('sweet', inSweet)
  breakMeterEl.classList.toggle('sweet', inSweet)
  strikeEl.classList.toggle('charging', aiming)
  strikeEl.classList.toggle('sweet', inSweet)
  stick.classList.toggle('aimHint', aiming)
  if (aiming) {
    const pct = Math.round(attempt.power * 100) + '%'
    setText(aimLabelEl, spinEl.dataset.label ?? '')
    setText(forcePctEl, pct)
    if (breakMeterW === 0) breakMeterW = breakMeterEl.clientWidth
    if (pct !== lastPowerPct) {
      lastPowerPct = pct
      powerEl.style.width = pct
      needleEl.style.transform =
        'translate3d(' + Math.round(attempt.power * breakMeterW * 2) * 0.5 + 'px,0,0)'
    }
    if (inSweet && !wasSweet) haptic(8)
    wasSweet = inSweet
  } else {
    wasSweet = false
    lastPowerPct = ''
  }
  const showCall = !!(shot && elapsed > 0 && elapsed < shot.event + 0.3 && review < 0)
  callEl.hidden = !showCall
  setText(
    callEl,
    shot && sweet(shot.power) ? '★ Star strike' : shot ? Math.round(shot.speed) + ' km/h' : '',
  )
  cueEl.hidden = !!attempt.result || review >= 0 || clock >= cueUntil
  setText(remainingEl, s.left.toFixed(1))
  remainingEl.classList.toggle('late', s.left < 4)
}

function shouldRun() {
  if (document.hidden) return false
  if (hasGamepad()) return true
  if (menu.open) return false
  if (attempt.result && review < 0 && !dirty) return false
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
    last = performance.now()
    pacer.reset()
    rafId = requestAnimationFrame(tick)
  }
}
onGamepadConnect(wake)
document.querySelector('canvas')?.addEventListener('webglcontextrestored', () => {
  dirty = true
  wake()
})

let lastPaint = 0
function tick(now: number) {
  rafId = 0
  if (!shouldRun()) return
  if (!pacer.due(now, targetFps)) {
    rafId = requestAnimationFrame(tick)
    return
  }
  const dt = last ? Math.min(0.09, Math.max(0, (now - last) / 1000)) : 0
  last = now
  const pad = controller()
  feelPad(pad)
  // The press that closes the sheet belongs to the sheet. It must not take a shot as well.
  const inSheet = menu.open
  if (inSheet) sheet.pad(pad)
  if (pad.press(9)) menu.open ? closeMenu() : pause()
  if (!menu.open && !document.hidden) {
    clock += dt
    if (!inSheet) {
      if (pad.press(0)) {
        if (attempt.result) review >= 0 ? end() : reset()
        else charge()
      }
      if (pad.release(0)) release()
      if (pad.press(2)) attempt.result ? replay() : pass(false)
      if (pad.press(3)) pass(true)
      if (pad.press(4)) bend(-1)
      if (pad.press(5)) bend(1)
    }
    if (review >= 0) {
      review += dt * 0.55
      if (review >= tapeAt(tapeCount - 1).time) end()
      else {
        const frame = playback(review)
        const before = lastReplay
        lastReplay = frame
        audio.intensity(0.18, frame.ball.z / 22)
        if (before) {
          if (before.travel === 0 && frame.travel > 0) {
            audio.pass(16, MathUtils.clamp(frame.ball.z / 18, -0.7, 0.7))
          }
          if (before.gatherAge < 0 && frame.gatherAge >= 0)
            audio.save(false, MathUtils.clamp(frame.keeper / 7, -0.7, 0.7))
          if (frame.shot && before.elapsed < 0 && frame.elapsed >= 0) {
            audio.kick(frame.shot.speed / 3.6, MathUtils.clamp(frame.ball.z / 16, -0.7, 0.7))
          }
          if (
            frame.shot &&
            before.elapsed < frame.shot.event &&
            frame.elapsed >= frame.shot.event
          ) {
            const evPos = sampleShot(frame.shot, frame.shot.event).p
            const evPan = MathUtils.clamp(evPos.z / 8, -0.7, 0.7)
            const post = ['Off the post', 'Crossbar'].includes(frame.shot.result)
            if (frame.shot.result === 'Saved') {
              const bigSave =
                Math.abs(frame.shot.reach) > 1.35 ||
                frame.shot.height > 1.75 ||
                frame.shot.speed > 92
              audio.save(bigSave, evPan)
            } else if (frame.shot.result === 'Blocked') {
              audio.impact(evPan)
            } else if (post) {
              audio.post(evPan, false)
            }
          }
          if (
            frame.shot &&
            frame.shot.scored &&
            frame.shot.netTime > 0 &&
            before.elapsed < frame.shot.netTime &&
            frame.elapsed >= frame.shot.netTime
          ) {
            const netFrame = sampleShot(frame.shot, frame.shot.netTime)
            audio.net(netFrame.v.length(), MathUtils.clamp(netFrame.p.z / 7, -0.7, 0.7))
          }
        }
        draw(frame)
        dirty = false
      }
    } else if (!attempt.result) {
      const key = (k: string) => Number(keys.has(k))
      const input = {
        right: key('ArrowRight') - key('ArrowLeft') + stickX + pad.right,
        forward: key('ArrowUp') - key('ArrowDown') + stickY + pad.forward,
        sprint: keys.has('KeyW') || keys.has('ShiftLeft') || keys.has('ShiftRight') || sprint || pad.sprint,
      }
      if (!attempt.started && Math.abs(input.right) + Math.abs(input.forward) > 0.08) kickOff()
      const foot = Math.floor(attempt.touchStep),
        owner = attempt.active
      const before = attempt.elapsed,
        passTime = attempt.transfer?.start,
        prior = attempt.time,
        hadTransfer = attempt.transfer,
        wasLoose = attempt.gatherAge < 0,
        passesBefore = attempt.passes
      let steps = 0
      if (attempt.started) {
        accumulator += dt
        if (accumulator >= FIXED_DT - 0.001 && accumulator < FIXED_DT) accumulator = FIXED_DT
        while (accumulator >= FIXED_DT && steps < 3) {
          attempt.tick(FIXED_DT, input)
          accumulator -= FIXED_DT
          steps++
        }
        if (accumulator > FIXED_DT * 2) accumulator = 0
      }
      if (wasLoose && attempt.gatherAge >= 0) audio.save(false, MathUtils.clamp(attempt.keeper / 7, -0.7, 0.7))
      if (attempt.passes > passesBefore) {
        onPassComplete(!!hadTransfer?.loft)
        audio.touch(MathUtils.clamp(attempt.ball.z / 18, -0.7, 0.7), true)
      }
      if (
        attempt.ready &&
        owner === attempt.active &&
        Math.floor(attempt.touchStep) > foot &&
        attempt.runner.velocity.length() > 2
      ) {
        audio.touch(MathUtils.clamp(attempt.runner.pos.z / 18, -0.7, 0.7))
      }
      if (
        attempt.ready &&
        input.sprint &&
        Math.abs(attempt.runner.bank) > 0.24 &&
        attempt.runner.velocity.length() > 6.5
      ) {
        audio.scuff(MathUtils.clamp(attempt.runner.pos.z / 18, -0.7, 0.7))
      }
      const lateDrama = attempt.left < 4.5 ? MathUtils.clamp((4.5 - attempt.left) / 3.5, 0, 1) : 0
      audio.intensity(
        attempt.celebration ? 1 : Math.max(0.05, (attempt.ball.x - 70) / 49),
        attempt.ball.z / 22,
        lateDrama,
      )
      if (passTime && prior < passTime && attempt.time >= passTime) {
        const tfr = attempt.transfer ?? hadTransfer
        const passSpeed = tfr ? tfr.from.distanceTo(tfr.to) / Math.max(0.2, tfr.duration) : 16
        audio.pass(passSpeed, MathUtils.clamp(attempt.ball.z / 18, -0.7, 0.7))
      }
      if (attempt.flight && before < 0 && attempt.elapsed >= 0) {
        audio.kick(attempt.flight.speed / 3.6, MathUtils.clamp(attempt.ball.z / 16, -0.7, 0.7))
      }
      if (
        attempt.flight &&
        before < attempt.flight.event &&
        attempt.elapsed >= attempt.flight.event
      ) {
        const fl = attempt.flight
        const evPos = sampleShot(fl, fl.event).p
        const evPan = MathUtils.clamp(evPos.z / 8, -0.7, 0.7)
        const post = ['Off the post', 'Crossbar'].includes(fl.result)
        const bigSave = Math.abs(fl.reach) > 1.35 || fl.height > 1.75 || fl.speed > 92
        if (fl.result === 'Saved') {
          audio.save(bigSave, evPan)
          showCue(bigSave ? 'GREAT SAVE' : 'SAVED', 'ice', 1.2)
        } else if (fl.result === 'Blocked') {
          audio.impact(evPan)
          showCue('BLOCKED', 'ice', 1.1)
        } else if (post) {
          audio.post(evPan, false)
          showCue(fl.result === 'Crossbar' ? 'OFF THE BAR' : 'OFF THE POST', 'gold', 1.25)
        } else if (fl.scored) {
          audio.scene('goal')
          haptic(28)
          const goalTime = Math.max(0.1, Number((14 - attempt.left).toFixed(1)))
          const preview = evaluateBreakAttempt({
            scored: true,
            result: fl.result,
            passes: attempt.passes,
            usedLob,
            curl: shotCurl,
            left: attempt.left,
            elapsedToGoal: goalTime,
            power: fl.power,
            speed: fl.speed,
            hasFlight: true,
            objective: currentObjective,
            streakBefore: runStreak,
          })
          if (fl.result === 'Top bins') showCue('TOP BINS', 'gold', 1.9)
          else if (shotCurl !== 0 && fl.speed >= 92) showCue('CURLED SCREAMER', 'gold', 1.9)
          else if (preview.objectiveHit) {
            showCue('BONUS COMPLETE +' + BREAK_BONUS_POINTS, 'mint', 1.9)
          } else if (preview.streakAfter >= 3) {
            showCue(preview.streakAfter + ' IN A ROW', 'mint', 1.9)
          } else if (sweet(fl.power)) showCue('STAR STRIKE', 'mint', 1.8)
          else if (fl.speed >= 96) showCue('THUNDERBOLT', 'gold', 1.8)
        } else {
          const missDist = Math.hypot(
            Math.max(0, Math.abs(evPos.z) - 3.66),
            Math.max(0, evPos.y - 2.44),
          )
          if (missDist < 1.15) {
            audio.nearMiss(MathUtils.clamp(1 - missDist / 1.15, 0.25, 1), evPan)
            showCue('SO CLOSE', 'gold', 1.15)
          } else {
            audio.outcome(false, false, evPan)
          }
        }
      }
      if (
        attempt.flight &&
        attempt.flight.scored &&
        attempt.flight.netTime > 0 &&
        before < attempt.flight.netTime &&
        attempt.elapsed >= attempt.flight.netTime
      ) {
        const netFrame = sampleShot(attempt.flight, attempt.flight.netTime)
        audio.net(netFrame.v.length(), MathUtils.clamp(netFrame.p.z / 7, -0.7, 0.7))
      }
      if (
        qualitySetting < 0 &&
        quality > 0 &&
        attempt.started &&
        (targetFps === 0 || targetFps >= 55)
      ) {
        slow = Math.max(0, slow + (dt > 0.032 ? 1 : -0.45))
        if (slow > 25) {
          graphics(quality - 1)
          slow = 0
        }
      }
      if (attempt.started || dirty || now - lastPaint > 200) {
        const s = capture()
        if (attempt.started && steps > 0 && s.celebration < 0.05) tapePush(s)
        draw(s)
        dirty = false
        lastPaint = now
      }
      if (attempt.result) {
        if (attempt.result === 'Time up') audio.whistle(goals.length === 4 ? 3 : 2)
        else if (attempt.result === 'Tackled' || attempt.result === 'Intercepted') audio.impact()
        end()
      }
    }
    if (dirty) {
      draw(capture())
      dirty = false
    }
  }
  if (shouldRun()) rafId = requestAnimationFrame(tick)
}
applySavedKits()
reset(true)
await document.fonts.ready
draw(capture())
wake()

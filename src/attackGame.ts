import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import './game.css'
import './attack.css'
import './challenge.css'
import { Vector3 as V, MathUtils } from 'three'
import { clamp, smooth } from './play'
import { camera, moveLights } from './stage'
import { render, quality } from './lens'
import { Attack } from './attack'
import { striker, line, gameBall, animateKeeper, screen, graphics, resize } from './arena'
import { controller } from './pad'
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

document.title = '92nd Minute · Counterattack'
const actors = [striker, line[2], line[3], line[0], line[1]]
const main = document.createElement('main')
main.className = 'attack'
document.body.append(main)
const $ = (id: string) => document.getElementById(id)!
const logo = '<div class="logo"><i></i><b>92<sup>ND</sup></b> MINUTE</div>'
main.innerHTML = `
<header>${logo}
 <div id="match"><b id="remaining">14.0</b><div><strong id="level"></strong><div id="attempts"></div></div><b id="goals">0</b></div>
 <nav><a class="break" href="./">11 v 11 ↗</a><button id="audio" aria-label="Toggle sound"></button><button id="pause" aria-label="Pause and controls"><svg viewBox="0 0 24 24"><path stroke-width="4" d="M8 6v12m8-12v12"/></svg></button></nav>
</header>
<div id="activeMark"><span id="number"></span><i></i></div>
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
 <div id="intro"><div><h1>Counterattack</h1><p>Beat two defenders. Score in 14 seconds.</p><small id="introBest" hidden></small></div><button id="start" class="gold">Kick off <kbd>↑</kbd></button></div>
 <div class="moveKeys"><span><kbd>↑↓←→</kbd> Move</span><span><kbd>W</kbd> Sprint</span><span><kbd>S</kbd> Pass</span><span><kbd>A</kbd> Lob</span><span><kbd>D</kbd> Hold to shoot</span><span><kbd>Z / C</kbd> Spin</span></div>
 <div id="stick"><div></div></div>
 <div id="pads"><button id="lob">Lob</button><button id="pass">Pass</button><button id="run" aria-pressed="false">Sprint</button><button id="strike">Shoot</button></div>
 <button id="spin" aria-label="Change shot spin" aria-pressed="false" data-curl="0">Straight</button>
 <div id="force" hidden><div class="forceHead"><b id="aimLabel"></b><span id="forcePct"></span></div><div class="meter" id="breakMeter"><i id="power"></i><em></em><b id="needle"></b></div></div>
</div>
<div id="review" hidden><span>Replay &nbsp; 0.55×</span><button id="skip">Skip ›</button></div>
<section id="result" hidden aria-live="polite"><div id="outcome"></div><h1 id="title"></h1><div id="tags" class="challenge-tags" hidden></div><div id="summaryCard" class="challenge-summary" hidden></div><p id="detail"></p><div class="actions"><button id="replay">↻ Replay</button><button class="gold" id="next"></button></div></section>
<dialog id="menu"><div class="menuHead">${logo}<button id="close" aria-label="Close">×</button></div>
 <div class="menuBody"><h2>Counterattack</h2>
 <div id="breakRecords" class="challenge-records"></div>
 <div id="instructions"><p>Take five attacks. Each lasts 14 seconds. Hit optional bonus targets for +${BREAK_BONUS_POINTS} pts. The triangle marks your player and the ring marks your pass target.</p>
 <dl><dt>Move</dt><dd>Arrows, left stick or touch pad. Sprint with W, right trigger or the Sprint button.</dd>
 <dt>Pass</dt><dd>Face a teammate. S passes along the ground, A lobs. On a pad use the left or top face button.</dd>
 <dt>Shoot</dt><dd>Hold D, Space or the bottom face button. Steer the crosshair while charging. Release in green for a star strike.</dd>
 <dt>Spin</dt><dd>Z / C, shoulder buttons, or sliding your thumb on Shoot bends left or right.</dd></dl></div>
 <div id="options"><label>Graphics<select id="graphics"><option value="-1">Auto</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Performance</option></select></label><button id="restart">Restart match</button><a href="?kick">Free kick modes ↗</a><a href="./">Main menu ↗</a></div></div>
 <div class="menuFoot"><button id="resume" class="gold">Resume</button></div></dialog>`

const dots = Array.from(document.querySelectorAll<HTMLElement>('#radar i'))
const menu = $('menu') as HTMLDialogElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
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
  stickId = -1,
  sprint = false
const setting = $('graphics') as HTMLSelectElement
let qualitySetting = Number(safeGet('92.quality') ?? -1)
setting.value = String(qualitySetting)
graphics(qualitySetting < 0 ? 2 : qualitySetting)
setting.onchange = () => {
  qualitySetting = Number(setting.value)
  safeSet('92.quality', setting.value)
  graphics(qualitySetting < 0 ? 2 : qualitySetting)
  dirty = true
  slow = 0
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
    '</strong><small>· Best ' +
    bestDisplay +
    '</small>'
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
      ' pts · ' +
      progress.bestGoals +
      '/5 goals · ' +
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
      ? 'NEW BEST +' + delta
      : 'NEW BEST'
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
  $('goals').textContent = String(goals.filter(Boolean).length)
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
    travel: a.transfer ? clamp((a.time - a.transfer.start) / a.transfer.duration) : 0,
    ball: a.ball.clone(),
    spin: a.spin.clone(),
    elapsed: a.elapsed,
    keeper: a.keeper,
    shot: a.flight,
    celebration: a.celebration,
    runners: a.runners.map((r) => ({
      at: r.pos.clone(),
      bank: r.bank,
      heading: Math.atan2(r.face.x, r.face.z),
      pace: r.velocity.length(),
      cycle: r.cycle,
      kicking: a.time - r.kick,
    })),
  }
}
type Snapshot = ReturnType<typeof capture>
let tape: Snapshot[] = []
let lastReplay: Snapshot | null = null
// Keep the final approach, strike and save. Re-sample the poses at replay speed.
function playback(now: number) {
  let i = 0
  while (i < tape.length - 2 && tape[i + 1].time < now) i++
  const a = tape[i],
    b = tape[i + 1] ?? a
  const u = clamp((now - a.time) / Math.max(0.00001, b.time - a.time))
  const lerp = (x: number, y: number) => MathUtils.lerp(x, y, u)
  return {
    ...a,
    time: now,
    elapsed: lerp(a.elapsed, b.elapsed),
    ball: a.ball.clone().lerp(b.ball, u),
    spin: a.spin.clone().slerp(b.spin, u),
    runners: a.runners.map((r, j) => {
      const next = b.runners[j]
      return {
        ...r,
        at: r.at.clone().lerp(next.at, u),
        cycle: lerp(r.cycle, next.cycle),
        pace: lerp(r.pace, next.pace),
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
  }
}
function pass(lob: boolean) {
  if (!attempt.ready || attempt.charging !== null) return
  kickOff()
  attempt.pass(lob)
  haptic(10)
}
function charge() {
  if (attempt.ready) {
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
    if (hadCharge && attempt.flight) haptic(sweet(attempt.flight.power) ? 20 : 12)
  }
}
function syncSpinUi() {
  const spinEl = $('spin')
  const curl = attempt.aim.curl
  const label = curl === 0 ? 'Straight' : curl > 0 ? 'Bend right' : 'Bend left'
  if (spinEl.textContent === label && spinEl.dataset.curl === String(curl)) return
  spinEl.textContent = label
  spinEl.dataset.curl = String(curl)
  spinEl.setAttribute('aria-pressed', String(curl !== 0))
  spinEl.setAttribute('aria-label', 'Shot spin: ' + label + '. Press to change')
}
function bend(n: number) {
  attempt.aim.curl = attempt.aim.curl === n ? 0 : n
  syncSpinUi()
  updateBreakBrief()
  if (attempt.started && !attempt.result && !attempt.flight) {
    showCue($('spin').textContent!, attempt.aim.curl === 0 ? 'ice' : 'gold', 0.95)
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
    audio.scene('match')
  }
  audio.intensity(0.12)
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
      ' pts  ·  ' +
      (runOutcome?.tier.name ?? breakTier(runScore).name) +
      (runFastestGoal ? '  ·  Fastest ' + runFastestGoal.toFixed(1) + 's' : '')
    : ev.tip
  renderBadges(lastAttack ? [] : ev.badges)
  renderSummaryCard()
  $('next').textContent = lastAttack ? 'Play again' : 'Next attack'
  main.dataset.phase = 'result'
  main.dataset.final = String(lastAttack)
  $('cue').hidden = true
  $('review').hidden = true
  $('result').hidden = false
  $('playHud').hidden = true
  dirty = true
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
  attempt = new Attack(goals.length)
  usedLob = false
  shotCurl = 0
  recordedAttempt = null
  lastEval = null
  wasSweet = false
  cueUntil = 0
  currentObjective = breakObjectiveFor(goals.length, runIndex)
  tape = []
  review = -1
  lastReplay = null
  score()
  syncSpinUi()
  updateBreakBrief(goals.length > 0)
  updateIntroBest()
  dirty = true
  $('cue').hidden = true
  $('result').hidden = $('review').hidden = true
  $('playHud').hidden = false
  $('intro').hidden = goals.length > 0
  main.dataset.phase = 'aim'
  main.dataset.final = 'false'
}

function replay() {
  if (!attempt.result || review >= 0 || tape.length < 2) return
  review = tape[0].time
  lastReplay = playback(review)
  audio.scene('replay')
  main.dataset.phase = 'replay'
  $('cue').hidden = true
  $('result').hidden = true
  $('review').hidden = false
}
$('start').onclick = () => {
  kickOff()
  keys.add('ArrowUp')
  setTimeout(() => keys.delete('ArrowUp'), 280)
}
$('next').onclick = () => reset()
$('replay').onclick = replay
$('skip').onclick = end

function cancel() {
  keys.clear()
  stickX = stickY = 0
  stickId = -1
  sprint = false
  wasSweet = false
  attempt.charging = null
  $('stick').classList.remove('active', 'aimHint')
  $('stick').firstElementChild!.removeAttribute('style')
  $('run').classList.remove('active')
  $('run').setAttribute('aria-pressed', 'false')
  $('strike').classList.remove('charging', 'sweet')
  for (const id of ['lob', 'pass', 'run', 'strike']) $(id).classList.remove('pressed')
}

function pause() {
  cancel()
  renderBreakRecords()
  menu.querySelector('.menuBody')!.scrollTop = 0
  if (!menu.open) menu.showModal()
  audio.quiet(true)
}
function closeMenu() {
  audio.quiet(false)
  if (menu.open) menu.close()
}
$('pause').onclick = pause
$('close').onclick = $('resume').onclick = closeMenu
$('restart').onclick = () => {
  closeMenu()
  reset(true)
}
menu.oncancel = () => audio.quiet(false)
menu.onclose = () => {
  last = performance.now()
  dirty = true
  audio.quiet(document.hidden)
}

const minuteBack = createChallengeBackHandler({
  isDialogOpen: () => menu.open,
  closeDialog: closeMenu,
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
  dirty = true
}
window.onblur = cancel
document.onvisibilitychange = () => {
  if (document.hidden && (!attempt.result || review >= 0) && !menu.open) pause()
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
function steer(e: PointerEvent) {
  if (e.pointerId !== stickId) return
  const rect = stick.getBoundingClientRect()
  const x = e.clientX - rect.left - rect.width / 2,
    y = e.clientY - rect.top - rect.height / 2
  const r = rect.width * 0.33,
    scale = Math.max(r, Math.hypot(x, y))
  stickX = x / scale
  stickY = -y / scale
  ;(stick.firstElementChild as HTMLElement).style.transform =
    'translate(' + stickX * r + 'px,' + -stickY * r + 'px)'
}
stick.onpointerdown = (e) => {
  stickId = e.pointerId
  stick.setPointerCapture(stickId)
  stick.classList.add('active')
  kickOff()
  steer(e)
}
stick.onpointermove = steer
stick.onlostpointercapture = () => {
  stickX = stickY = 0
  stickId = -1
  stick.classList.remove('active')
  stick.firstElementChild!.removeAttribute('style')
}
for (const id of ['strike', 'lob', 'pass', 'run']) {
  const button = $(id)
  let pressX = 0
  let slideApplied = false
  button.onpointerdown = (e) => {
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    button.classList.add('pressed')
    pressX = e.clientX
    slideApplied = false
    if (id === 'strike') charge()
    else if (id === 'run') {
      sprint = true
      button.classList.add('active')
      button.setAttribute('aria-pressed', 'true')
    } else pass(id === 'lob')
  }
  if (id === 'strike') {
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
    button.classList.remove('pressed')
    if (id === 'strike') release()
  }
  button.onlostpointercapture = () => {
    button.classList.remove('pressed')
    if (id === 'run') {
      sprint = false
      button.classList.remove('active')
      button.setAttribute('aria-pressed', 'false')
    }
    if (id === 'strike') {
      attempt.charging = null
      button.classList.remove('charging', 'sweet')
    }
  }
}
document.oncontextmenu = (e) => e.preventDefault()

function pin(id: string, pos: V, visible: boolean) {
  const el = $(id)
  el.hidden = !visible
  if (visible) {
    const p = screen(pos)
    if (id === 'recipient') {
      el.classList.toggle('edge', p.x < 14 || p.x > innerWidth - 14 || p.y > innerHeight * 0.82)
      p.x = MathUtils.clamp(p.x, 14, innerWidth - 14)
      p.y = MathUtils.clamp(p.y, 84, innerHeight * 0.82)
    }
    el.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px) translate(-50%,-50%)'
  }
}

function draw(s: Snapshot) {
  const { ball, shot, elapsed, celebration, active, runners, time } = s
  const hero = runners[active]
  const portrait = clamp((1.31 - camera.aspect) / 0.76)
  const eye = camera.position,
    focus = hero.at.clone(),
    look = new V()
  const follow = shot ? smooth((elapsed + 0.09) / (shot.event + 0.16)) : 0
  focus.lerp(ball.clone().setY(0), follow * 0.92)
  if (s.travel) focus.lerp(ball.clone().setY(0), smooth(s.travel * 4))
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
      eye.lerp(new V(96, 2.13, side * (8 + portrait * 6)), tight)
    }
    look.copy(focus).setY(0.82).lerp(ball, f)
    if (shot) {
      eye.x += f * 1.9
      look.lerp(ball, 0.65)
    }
    camera.fov = 31 + portrait * 19
  } else if (celebration > 0 && !reduced.matches) {
    const side = attempt.setup!.offset > 3 ? -1 : 1
    eye.copy(hero.at).add(new V(-3.26, 1.19, side * 4.86))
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
      lead: i === active,
      defeat: i >= 3 && shot?.scored ? smooth((elapsed - shot.event - 0.15 * (i - 3)) / 0.71) : 0,
      celebrate: i < 3 && celebration > 0 ? celebration : undefined,
    })
  })
  animateKeeper(s.keeper, time, elapsed, shot)
  gameBall(ball, shot ? sampleShot(shot, elapsed).q : s.spin, shot ? elapsed : -1)
  const live = !attempt.result && !shot && review < 0
  $('radar').hidden = !live || !attempt.started
  if (!$('radar').hidden) {
    dots.forEach((dot, i) => {
      const p = i === 5 ? new V(104, 0, s.keeper) : runners[i].at
      dot.style.left = 50 + p.z * 2.25 + '%'
      dot.style.top = (105 - p.x) * 2.26 + 3 + '%'
      dot.className = i === active ? 'selected' : i === attempt.passTarget ? 'open' : ''
    })
  }
  $('playHud').hidden = !live
  $('spin').hidden = !attempt.started
  indicators(ball, attempt.direction, elapsed, shot, clock, hero.at, !live || !!attempt.transfer)
  const age = shot?.netTime ? elapsed - shot.netTime : -1
  const hit = shot?.netTime ? sampleShot(shot, shot.netTime).p : ball
  moveLights(focus)
  render(clock, hero.at.clone().setY(1), new V(), {
    bars: 0,
    fade: 1,
    aperture: celebration ? 8 : 1.3,
    hit: { age, y: hit.y, z: hit.z, depth: Math.max(0, ball.x - 106.68) },
  })
  $('number').textContent = ['10', '20', '21'][active]
  pin('activeMark', hero.at.clone().setY(2.37), live)
  pin('recipient', runners[attempt.passTarget].at.clone().setY(2.29), live && !attempt.transfer)
  const aiming = live && attempt.charging !== null
  const inSweet = aiming && sweet(attempt.power)
  pin('target', new V(105, attempt.aim.y, attempt.aim.z), aiming)
  $('target').classList.toggle('sweet', inSweet)
  syncSpinUi()
  $('force').hidden = !aiming
  $('force').classList.toggle('sweet', inSweet)
  $('breakMeter').classList.toggle('sweet', inSweet)
  $('strike').classList.toggle('charging', aiming)
  $('strike').classList.toggle('sweet', inSweet)
  stick.classList.toggle('aimHint', aiming)
  if (aiming) {
    const pct = Math.round(attempt.power * 100) + '%'
    $('aimLabel').textContent = $('spin').textContent
    $('forcePct').textContent = pct
    $('power').style.width = $('needle').style.left = pct
    if (inSweet && !wasSweet) haptic(8)
    wasSweet = inSweet
  } else {
    wasSweet = false
  }
  const showCall = !!(shot && elapsed > 0 && elapsed < shot.event + 0.3 && review < 0)
  $('call').hidden = !showCall
  $('call').textContent =
    shot && sweet(shot.power) ? '★ Star strike' : shot ? Math.round(shot.speed) + ' km/h' : ''
  $('cue').hidden = !live || showCall || clock >= cueUntil
  $('remaining').textContent = s.left.toFixed(1)
  $('remaining').classList.toggle('late', s.left < 4)
}

let lastPaint = 0
function tick(now: number) {
  const dt = Math.min(0.09, (now - last) / 1000)
  last = now
  const pad = controller()
  if (pad.press(9)) menu.open ? closeMenu() : pause()
  if (!menu.open && !document.hidden) {
    clock += dt
    if (pad.press(0)) {
      if (attempt.result) review >= 0 ? end() : reset()
      else charge()
    }
    if (pad.release(0)) release()
    if (pad.press(2)) attempt.result ? replay() : pass(false)
    if (pad.press(3)) pass(true)
    if (pad.press(4)) bend(-1)
    if (pad.press(5)) bend(1)
    if (review >= 0) {
      review += dt * 0.55
      if (review >= tape.at(-1)!.time) end()
      else {
        const frame = playback(review)
        const before = lastReplay
        lastReplay = frame
        audio.intensity(0.18, frame.ball.z / 22)
        if (before) {
          if (before.travel === 0 && frame.travel > 0) audio.pass()
          if (frame.shot && before.elapsed < 0 && frame.elapsed >= 0) audio.kick()
          if (
            frame.shot &&
            before.elapsed < frame.shot.event &&
            frame.elapsed >= frame.shot.event
          ) {
            const post = ['Off the post', 'Crossbar'].includes(frame.shot.result)
            if (frame.shot.result === 'Saved') audio.save()
            else if (frame.shot.result === 'Blocked') audio.impact()
            else if (post) audio.outcome(false, true)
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
        sprint: keys.has('KeyW') || keys.has('ShiftLeft') || sprint || pad.sprint,
      }
      if (!attempt.started && Math.abs(input.right) + Math.abs(input.forward) > 0.08) kickOff()
      const foot = Math.floor(attempt.runner.cycle * 2),
        owner = attempt.active
      const before = attempt.elapsed,
        passTime = attempt.transfer?.start,
        prior = attempt.time,
        hadTransfer = attempt.transfer,
        passesBefore = attempt.passes
      for (let h = dt; h > 0; h -= 1 / 120) attempt.tick(Math.min(h, 1 / 120), input)
      if (attempt.passes > passesBefore) onPassComplete(!!hadTransfer?.loft)
      if (
        attempt.ready &&
        owner === attempt.active &&
        Math.floor(attempt.runner.cycle * 2) !== foot &&
        attempt.runner.velocity.length() > 2
      )
        audio.touch()
      audio.intensity(
        attempt.celebration ? 1 : Math.max(0.05, (attempt.ball.x - 70) / 49),
        attempt.ball.z / 22,
      )
      if (passTime && prior < passTime && attempt.time >= passTime) audio.pass()
      if (attempt.flight && before < 0 && attempt.elapsed >= 0) audio.kick()
      if (
        attempt.flight &&
        before < attempt.flight.event &&
        attempt.elapsed >= attempt.flight.event
      ) {
        if (attempt.flight.result === 'Saved') audio.save()
        else if (attempt.flight.result === 'Blocked') audio.impact()
        else {
          audio.outcome(
            attempt.flight.scored,
            ['Off the post', 'Crossbar'].includes(attempt.flight.result),
          )
          if (attempt.flight.scored) haptic(28)
        }
      }
      if (qualitySetting < 0 && quality > 0) {
        slow = Math.max(0, slow + (dt > 0.032 ? 1 : -0.45))
        if (slow > 25) {
          graphics(quality - 1)
          slow = 0
        }
      }
      if (attempt.started || dirty || now - lastPaint > 52) {
        const s = capture()
        if (attempt.started && s.celebration < 0.05) {
          tape.push(s)
          while (tape[0].time < s.time - 5) tape.shift()
        }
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
  requestAnimationFrame(tick)
}
reset(true)
await document.fonts.ready
draw(capture())
requestAnimationFrame(tick)

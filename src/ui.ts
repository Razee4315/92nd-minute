import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import './ui.css'
import { cuts, duration, impact, sample, screenFor } from './cut'
import { orbit } from './film'
import { start, ball, flights, shot } from './play'

const paths = {
  play: 'M6 4L19 12 6 20Z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  restart: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  sound: 'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14',
  mute: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  full: 'M3 9V4h6M15 4h6v5M21 15v5h-6M9 20H3v-5',
  data: 'M4 19v-5M10 19V5m6 14V9m5 10V3',
  close: 'M5 5l14 14M5 19 19 5',
  camera: 'M3 6h12v12H3zM15 10l6-4v12l-6-4z',
  down: 'M6 9l6 6 6-6',
}
function icon(id: keyof typeof paths) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    paths[id] +
    '" fill="' +
    (id === 'play' || id === 'pause' ? 'currentColor' : 'none') +
    '"/></svg>'
  )
}
const views = ['Broadcast', 'Behind the goal', 'Messi', 'Goalkeeper', 'Free']
const params = new URLSearchParams(location.search)
const initialFilm =
  !params.has('t') && !params.has('real') && !matchMedia('(prefers-reduced-motion: reduce)').matches
export const state = {
  cinema: initialFilm,
  screen: 0,
  frozen: false,
  t: start,
  playing: true,
  view: 0,
  speed: 1,
  replay: false,
  mute: true,
}
const $ = (id: string) => document.getElementById(id)!
const hud = document.createElement('main')
document.body.append(hud)
hud.innerHTML = `
<header>
 <div class="identity"><a href="./" style="text-decoration:none;color:inherit;display:block" title="Main menu"><h1>92<sup>ND</sup> MINUTE</h1><div class="meta">‹ &nbsp; Main menu</div></a></div>
 <div class="editions" aria-label="Playback mode" role="group"><button id="cinema">Cinematic</button><button id="real">Real time</button></div>
 <div class="score"><span id="clock"></span><b>RMA</b><strong id="result"></strong><b>BAR</b></div>
 <div class="tools"><button id="audio" aria-label="Enable stadium sound">${icon('mute')}</button><button id="info" aria-label="What is real?" aria-expanded="false" aria-controls="facts">${icon('data')}<span>What is real?</span></button></div>
</header>
<aside id="facts" hidden>
 <button id="close" aria-label="Close details">${icon('close')}</button>
 <h2>What is real?</h2>
 <p>StatsBomb recorded the carries, passes, left-foot shot and 12 other player positions at the strike.</p>
 <div class="metrics"><div><strong>${(flights.at(-1)!.initial.length() * 3.6).toFixed(1)} <small>km/h</small></strong>Launch estimate</div><div><strong>0.667 <small>s</small></strong>Time to goal</div><div><strong>0.91 <small>m</small></strong>Line height</div></div>
 <p>The simulation estimates movement between events, extra touches and ball speed. It smooths one impossible carry and pairs first-time touches within 0.5 m and 0.05 s of the event tags.</p>
 <p>All faces are generic. The stadium and the keeper’s dive are interpretations.</p>
 <div class="live">Ball speed estimate <strong id="velocity"></strong></div>
 <a href="https://github.com/hudl/open-data" target="_blank" rel="noopener"><img class="data-logo" src="./statsbomb.png" alt="Match data provided by StatsBomb"></a>
</aside>
<footer>
 <div class="status"><span id="ramp"></span><span id="replay" hidden>Slow-motion replay</span><span id="hint" hidden>Drag to orbit · Scroll or pinch to zoom</span></div>
 <div class="track"><div id="bar"></div>${[-6.623, -2.727, -1.498, 0].map((t) => '<i style="left:' + (t - start) / 0.15 + '%"></i>').join('')}<input type="range" min="0" max="15" step=".001" aria-label="Timeline" id="seek"></div>
 <div class="controls">
 <div class="transport"><button id="toggle" aria-label="Pause"></button><button id="restart" aria-label="Restart">${icon('restart')}</button><time id="time"></time><time class="total">/ &nbsp;0:15</time></div>
 <button id="kick"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 8-8 M4 8l1-1M8 5l1-.5 M10 9l5 3-5 3z"/></svg>Slow motion kick</button>
 <nav aria-label="Camera">${views.map((s, i) => '<button id="v' + i + '" title="' + s + ' (' + (i + 1) + ')">' + s + '</button>').join('')}</nav>
 <div class="choose">${icon('camera')}<select id="mobile" aria-label="Camera">${views.map((s, i) => '<option value="' + i + '">' + s + '</option>').join('')}</select>${icon('down')}</div>
 <div class="formats"><button id="speed" aria-label="Playback speed"></button><button id="full" aria-label="Fullscreen">${icon('full')}</button></div>
 </div>
 <div class="credit">Unofficial recreation &nbsp; · &nbsp; <a href="https://github.com/statsbomb/open-data" target="_blank" rel="noopener">Data: StatsBomb</a></div>
</footer>`
const seek = $('seek') as HTMLInputElement
const mobile = $('mobile') as HTMLSelectElement
let sound: AudioContext | undefined, volume: GainNode
let lastGain = 0
let suspendTimer = 0
let resumeInFlight = false
let resumeBlocked = false
const needAmbience = () => !state.mute && state.playing && !state.cinema && !document.hidden
function ambience() {
  try {
    sound = new AudioContext({ latencyHint: 'playback' })
  } catch {
    sound = new AudioContext()
  }
  const a = sound,
    buf = a.createBuffer(1, a.sampleRate * 5, a.sampleRate)
  const samples = buf.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  volume = a.createGain()
  volume.gain.value = 0
  lastGain = 0
  volume.connect(a.destination)
  for (const f of [225, 440, 718, 1580]) {
    const src = a.createBufferSource(),
      filter = a.createBiquadFilter()
    src.buffer = buf
    src.loop = true
    src.playbackRate.value = 0.8 + f * 0.00025
    filter.type = 'bandpass'
    filter.frequency.value = f
    filter.Q.value = 2.8
    src.connect(filter).connect(volume)
    src.start()
  }
}
function syncAmbience(fromGesture = false) {
  if (needAmbience()) {
    if (suspendTimer) {
      clearTimeout(suspendTimer)
      suspendTimer = 0
    }
    if (fromGesture) resumeBlocked = false
    if (!sound) {
      if (!fromGesture && resumeBlocked) return
      ambience()
    }
    if (sound && sound.state === 'suspended' && !resumeInFlight && (fromGesture || !resumeBlocked)) {
      const ctx = sound
      resumeInFlight = true
      void ctx
        .resume()
        .then(() => {
          if (sound !== ctx) return
          if (ctx.state !== 'running') {
            resumeBlocked = true
          } else {
            resumeBlocked = false
            if (!needAmbience()) void ctx.suspend().catch(() => {})
          }
        })
        .catch(() => {
          if (sound === ctx) resumeBlocked = true
        })
        .finally(() => {
          if (sound === ctx) resumeInFlight = false
        })
    }
    return
  }
  if (!sound) return
  if (lastGain !== 0) {
    lastGain = 0
    volume.gain.setTargetAtTime(0, sound.currentTime, document.hidden ? 0.01 : 0.03)
  }
  if (document.hidden) {
    if (suspendTimer) {
      clearTimeout(suspendTimer)
      suspendTimer = 0
    }
    if (sound.state === 'running') {
      const ctx = sound
      void ctx
        .suspend()
        .then(() => {
          if (sound === ctx && needAmbience() && ctx.state === 'suspended') {
            syncAmbience(false)
          }
        })
        .catch(() => {})
    }
  } else if (sound.state === 'running' && !suspendTimer) {
    suspendTimer = window.setTimeout(() => {
      suspendTimer = 0
      if (sound && !needAmbience() && sound.state === 'running') {
        const ctx = sound
        void ctx
          .suspend()
          .then(() => {
            if (sound === ctx && needAmbience() && ctx.state === 'suspended') {
              syncAmbience(false)
            }
          })
          .catch(() => {})
      }
    }, 120)
  }
}
$('audio').onclick = () => {
  state.mute = !state.mute
  syncAudio(true, true)
  $('audio').innerHTML = icon(state.mute ? 'mute' : 'sound')
  $('audio').setAttribute('aria-label', state.mute ? 'Enable stadium sound' : 'Mute stadium sound')
}
function details() {
  $('facts').hidden = !$('facts').hidden
  $('info').setAttribute('aria-expanded', String(!$('facts').hidden))
}
$('info').onclick = $('close').onclick = details
function view(i: number) {
  state.view = i
  mobile.value = String(i)
  views.forEach((_, j) => $('v' + j).setAttribute('aria-pressed', String(i === j)))
  $('hint').hidden = i !== 4
}

const soundtrack = new Audio('./cinematic.m4a')
soundtrack.preload = 'none'
function syncAudio(force = false, fromGesture = false) {
  syncAmbience(fromGesture)
  const enabled = !state.mute && state.cinema && state.playing && !document.hidden
  if (!enabled) {
    if (!soundtrack.paused) soundtrack.pause()
    return
  }
  if (force || Math.abs(soundtrack.currentTime - state.screen) > 0.15)
    soundtrack.currentTime = state.screen
  soundtrack.playbackRate = state.speed
  if (soundtrack.paused && !soundtrack.ended) void soundtrack.play().catch(() => {})
}
function unlockAmbienceOnGesture() {
  if (needAmbience() && (!sound || sound.state === 'suspended')) {
    syncAmbience(true)
  }
}
for (const ev of ['pointerdown', 'touchstart', 'click', 'keydown']) {
  window.addEventListener(ev, unlockAmbienceOnGesture, { capture: true, passive: true })
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resumeBlocked = false
  syncAudio(true)
})
window.addEventListener('minute-pause', () => {
  state.playing = false
  syncAudio(true)
})
Object.assign(window, {
  minuteBack() {
    if (!$('facts').hidden) details()
    else location.href = './'
    return true
  },
})
const runningTime = () => (state.cinema ? duration : 15)
const elapsed = () => (state.cinema ? state.screen : state.t - start)
const markers = Array.from(hud.querySelectorAll<HTMLElement>('.track i'))
function mode(cinema: boolean, fromGesture = false) {
  if (cinema !== state.cinema) {
    if (state.t >= 1.8) state.t = start
    state.cinema = cinema
    state.screen = screenFor(state.t)
    state.frozen = false
    state.replay = false
    state.speed = 1
  }
  view(0)
  hud.classList.toggle('cinema', cinema)
  $('real').setAttribute('aria-pressed', String(!cinema))
  $('cinema').setAttribute('aria-pressed', String(cinema))
  seek.max = String(runningTime())
  hud.querySelector('.total')!.textContent = cinema ? '/  0:26' : '/  0:15'
  const points = cinema
    ? [cuts[2], impact, cuts[5], cuts[6]]
    : [-6.623, -2.727, -1.498, 0].map((t) => t - start)
  markers.forEach((el, i) => {
    el.style.left = (points[i] / runningTime()) * 100 + '%'
  })
  syncAudio(true, fromGesture)
}
function choose(i: number) {
  if (state.cinema) mode(false, true)
  view(i)
}
function scrub(s: number) {
  state.frozen = false
  state.playing = false
  $('hint').hidden = state.cinema || state.view !== 4
  const seconds = Math.min(runningTime(), Math.max(0, s))
  if (state.cinema) {
    state.screen = seconds
    state.t = sample(seconds).t
  } else state.t = Math.min(1.8, start + seconds)
  syncAudio()
}
views.forEach((_, i) => ($('v' + i).onclick = () => choose(i)))
mobile.onchange = () => choose(+mobile.value)
$('cinema').onclick = () => mode(true, true)
$('real').onclick = () => mode(false, true)
$('kick').onclick = () => {
  mode(true, true)
  scrub(impact)
  Object.assign(orbit, { yaw: 0.235, pitch: 0.205, radius: 0.87 })
  state.frozen = true
  state.speed = 1
  $('hint').hidden = false
  $('hint').textContent = 'Drag to orbit · Play to replay the kick'
}
export function toggle() {
  if (elapsed() >= runningTime() - 0.00001) restart()
  else {
    if (state.frozen) scrub(cuts[3])
    state.playing = !state.playing
  }
  syncAudio(true, true)
}
function restart() {
  scrub(0)
  state.replay = false
  state.speed = 1
  state.playing = true
  syncAudio(true, true)
}
$('toggle').onclick = toggle
$('restart').onclick = restart
$('speed').onclick = () => {
  state.speed = state.speed === 1 ? 0.5 : state.speed === 0.5 ? 0.25 : 1
  state.replay = false
  syncAudio(false, true)
}
$('full').onclick = () => {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen?.()
}
seek.oninput = () => scrub(Number(seek.value))
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('facts').hidden) details()
  if (e.target === mobile && e.key.startsWith('Arrow')) return
  if (e.code === 'Space') {
    e.preventDefault()
    toggle()
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault()
    scrub(elapsed() + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 / 60 : 0.25))
  }
  if (/^[1-5]$/.test(e.key)) choose(Number(e.key) - 1)
})
export function update(dt: number) {
  if (state.playing) {
    if (state.cinema) {
      state.screen = Math.min(duration, state.screen + dt * state.speed)
      state.t = sample(state.screen).t
      if (state.screen >= duration) state.playing = false
    } else {
      state.t += dt * state.speed
      if (state.t >= 1.8) {
        if (!state.replay) {
          state.t = -3.25
          state.speed = 0.5
          state.replay = true
        } else {
          state.playing = false
          state.t = 1.8
        }
      }
    }
  }
  syncAudio()
  const t = state.t
  if (sound && needAmbience() && sound.state === 'running') {
    const target = 0.23 + 0.06 * Math.sin(3 * t) + (t > 0.62 ? 0.4 : 0.02)
    if (Math.abs(target - lastGain) > 0.002) {
      lastGain = target
      volume.gain.setTargetAtTime(target, sound.currentTime, 0.12)
    }
  }
  if (
    !state.playing &&
    t === previous.t &&
    state.speed === previous.speed &&
    state.frozen === previous.frozen &&
    state.cinema === previous.cinema &&
    !previous.playing &&
    $('facts').hidden
  )
    return
  if (previous.playing !== state.playing) {
    $('toggle').innerHTML = icon(state.playing ? 'pause' : 'play')
    $('toggle').setAttribute('aria-label', state.playing ? 'Pause' : 'Play')
  }
  previous = { ...state }
  $('replay').hidden = !state.replay
  $('speed').textContent = state.speed + '×'
  if (!state.frozen) $('hint').textContent = 'Drag to orbit · Scroll or pinch to zoom'
  const rate = sample(state.screen).rate
  $('ramp').hidden = !state.cinema || rate > 0.995 || state.frozen
  $('ramp').textContent = rate.toFixed(2) + '×  slow motion'
  const seconds = (n: number) => String(Math.floor(n)).padStart(2, '0')
  $('clock').textContent = '91:' + seconds(47 + t)
  $('result').textContent = t >= shot.duration ? '2 – 3' : '2 – 2'
  $('time').textContent = '0:' + seconds(elapsed() + 0.0001)
  seek.value = String(elapsed())
  $('bar').style.width = (elapsed() / runningTime()) * 100 + '%'
  if (!$('facts').hidden) $('velocity').textContent = (ball(t).v.length() * 3.6).toFixed(1) + ' km/h'
}
let previous: Partial<typeof state> = {}
export function select(i: number) {
  choose(i)
}
mode(initialFilm)

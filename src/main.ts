import { FramePacer } from './frameBudget'
import { effects } from './effects'
import { sample, type Cut } from './cut'
import { shoot } from './film'
import { matchBall } from './equipment'
import { ball, position, players } from './play'
import { renderer, camera, shadow, moveLights } from './stage'
import { render, quality, level } from './lens'
import { team } from './team'
import { direct } from './cameras'
import { state, select, update } from './ui'
const shade = shadow(0.5)
const query = new URLSearchParams(location.search)
const fixed = query.has('t')
function resize() {
  const ratio = fixed
    ? 1
    : Math.min(
        [0.74, 1, 1.5][quality],
        devicePixelRatio,
        Math.sqrt([750000, 1320000, 2200000][quality] / (innerWidth * innerHeight)),
      )
  renderer.setPixelRatio(ratio)
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
}
resize()
const isMobile =
  matchMedia('(any-pointer: coarse)').matches ||
  /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
const defaultTargetFps = isMobile ? 60 : 0
let targetFps = defaultTargetFps
const pacer = new FramePacer()
let last = 0
let rafId = 0
let dirty = false
window.onresize = () => {
  resize()
  dirty = true
  wake()
}
function applyThermal(thermal: string) {
  let changed = false
  if (thermal === 'light') {
    targetFps = defaultTargetFps > 0 ? Math.min(defaultTargetFps, 60) : 60
    if (!fixed && quality > 1) {
      level(1)
      resize()
      changed = true
    }
  } else if (thermal === 'moderate') {
    targetFps = 45
    const modQ = isMobile ? 0 : 1
    if (!fixed && quality > modQ) {
      level(modQ)
      resize()
      changed = true
    }
  } else if (thermal === 'severe' || thermal === 'critical') {
    targetFps = 30
    if (!fixed && quality > 0) {
      level(0)
      resize()
      changed = true
    }
  } else if (thermal === 'nominal') {
    targetFps = defaultTargetFps
  }
  if (changed) {
    dirty = true
    wake()
  }
}
window.addEventListener('minute-thermal', (e: Event) => {
  const detail = (e as CustomEvent)?.detail
  const thermal =
    typeof detail === 'string'
      ? detail
      : detail?.level ?? (e as Event & { level?: string }).level
  if (typeof thermal === 'string') applyThermal(thermal)
})
{
  const initialThermal = (window as Window & { __minuteThermal?: { level?: string } })
    .__minuteThermal?.level
  if (typeof initialThermal === 'string') applyThermal(initialThermal)
}
function draw(t: number, view = state.view, cut?: Cut, orbit = false) {
  const { p, q, v } = ball(t)
  shade.position.copy(p).y = 0.011
  effects(cut?.shot || 0, t)
  matchBall(p, q, t)
  team.forEach((fn) => fn(t))
  if (cut) {
    const setup = shoot(cut, p, orbit)
    moveLights(p)
    render(t, setup.focus, v.multiplyScalar(cut.rate), setup)
    return
  }
  direct(t, p, view)
  moveLights(p)
  render(t, (view === 0 && t > 1.09) || view === 2 ? position(players[3], t).setY(1) : p, v)
}
function seek(t: number, view = 0) {
  state.playing = false
  state.t = t
  select(view)
  update(0)
  draw(t, view)
  previous = frameKey()
}
const frameKey = () =>
  [
    state.cinema,
    state.screen,
    state.frozen,
    state.view,
    state.t,
    innerWidth,
    innerHeight,
    quality,
  ].join()
if (fixed) {
  Object.assign(window, {
    draw: seek,
    film: (s: number) => {
      const c = sample(s)
      draw(c.t, 0, c)
    },
  })
  state.playing = false
  state.t = Math.max(-13.2, Math.min(1.8, Number(query.get('t')) || 0))
  select(Math.trunc(Math.max(0, Math.min(4, Number(query.get('view')) || 0))))
}
let slow = 0,
  previous = ''
const pointers = new Set<number>()
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (state.frozen || state.view === 4) {
    pointers.add(e.pointerId)
    dirty = true
    wake()
  }
})
renderer.domElement.addEventListener('pointermove', (e) => {
  if ((state.frozen || state.view === 4) && (pointers.has(e.pointerId) || e.buttons)) {
    dirty = true
    wake()
  }
})
const endPointer = (e: PointerEvent) => {
  pointers.delete(e.pointerId)
}
renderer.domElement.addEventListener('pointerup', endPointer)
renderer.domElement.addEventListener('pointercancel', endPointer)
renderer.domElement.addEventListener('lostpointercapture', endPointer)
renderer.domElement.addEventListener(
  'wheel',
  () => {
    if (state.frozen || state.view === 4) {
      dirty = true
      wake()
    }
  },
  { passive: true },
)
renderer.domElement.addEventListener('webglcontextrestored', () => {
  previous = ''
  dirty = true
  wake()
})
function wake() {
  if (document.hidden && !fixed) return
  if (!rafId) {
    last = performance.now()
    pacer.reset()
    rafId = requestAnimationFrame(frame)
  }
}
const scheduleWake = () => {
  if (state.frozen || state.view === 4) dirty = true
  queueMicrotask(wake)
}
window.addEventListener('click', scheduleWake, true)
window.addEventListener('keydown', scheduleWake, true)
window.addEventListener('input', scheduleWake, true)
window.addEventListener('change', scheduleWake, true)
window.addEventListener('minute-pause', scheduleWake)
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !fixed) {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  } else {
    wake()
  }
})
async function startMatch() {
  await Promise.all(
    ['./crowd.webp', './grass.webp'].map((url) => {
      const image = new Image()
      image.src = url
      return image.decode()
    }),
  )
  await document.fonts.ready
  update(0)
  draw(state.t, state.view, state.cinema ? sample(state.screen) : undefined, state.frozen)
  previous = frameKey()
  if (state.playing) wake()
}
function frame(now: number) {
  rafId = 0
  if (document.hidden && !fixed) return
  if (!fixed && !pacer.due(now, targetFps)) {
    rafId = requestAnimationFrame(frame)
    return
  }
  const dt = last ? Math.max(0, (now - last) * 0.001) : 0
  last = now
  if (!fixed && quality > 0 && state.playing && dt < 0.4 && (targetFps === 0 || targetFps >= 55)) {
    slow = Math.max(0, slow + (dt > 0.023 ? 1 : -0.6))
    if (slow > 28) {
      level(quality - 1)
      resize()
      slow = 0
    }
  }
  update(document.hidden && !fixed ? 0 : Math.min(dt, 0.25))
  const key = frameKey()
  if (key !== previous || dirty) {
    draw(state.t, state.view, state.cinema ? sample(state.screen) : undefined, state.frozen)
    previous = key
    dirty = false
  }
  if (state.playing || dirty) rafId = requestAnimationFrame(frame)
}
void startMatch()

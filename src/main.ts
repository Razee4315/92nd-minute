import { effects } from './effects'
import { sample, type Cut } from './cut'
import { shoot } from './film'
import { matchBall } from './equipment'
import { ball, position, players } from './play'
import { renderer, camera, football, shadow, moveLights } from './stage'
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
window.onresize = resize
function draw(t: number, view = state.view, cut?: Cut, orbit = false) {
  const { p, q, v } = ball(t)
  football.position.copy(p)
  football.quaternion.copy(q)
  shade.position.copy(p).y = 0.011
  const close = !!cut && cut.shot >= 4 && cut.shot <= 7
  effects(cut?.shot || 0, t)
  football.visible = !close
  matchBall(close, p, q, t)
  team.forEach((fn) => fn(t, close))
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
}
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
let last = 0,
  slow = 0,
  previous = ''
async function startMatch() {
  await Promise.all(
    ['/crowd.webp', '/grass.webp'].map((url) => {
      const image = new Image()
      image.src = url
      return image.decode()
    }),
  )
  await document.fonts.ready
  update(0)
  draw(state.t, state.view, state.cinema ? sample(state.screen) : undefined, state.frozen)
  requestAnimationFrame(frame)
}
function frame(now: number) {
  const dt = last ? (now - last) * 0.001 : 0
  last = now
  if (!fixed && quality > 0 && state.playing && dt < 0.4) {
    slow = Math.max(0, slow + (dt > 0.023 ? 1 : -0.6))
    if (slow > 28) {
      level(quality - 1)
      resize()
      slow = 0
    }
  }
  update(document.hidden && !fixed ? 0 : Math.min(dt, 0.25))
  const key = [state.cinema, state.frozen, state.view, state.t, innerWidth, innerHeight, quality].join()
  if (key !== previous || state.frozen || (state.view === 4 && !fixed)) {
    draw(state.t, state.view, state.cinema ? sample(state.screen) : undefined, state.frozen)
    previous = key
  }
  requestAnimationFrame(frame)
}
void startMatch()

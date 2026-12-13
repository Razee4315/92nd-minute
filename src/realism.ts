import { Vector3 as V } from 'three'
import { players, position, ball } from './play'
import { team } from './team'
import { camera, renderer, moveLights, shadow, scene } from './stage'
import { render } from './lens'
import { matchBall } from './equipment'
import { effects } from './effects'
const shade = shadow(0.5)
renderer.setSize(innerWidth, innerHeight)
camera.aspect = innerWidth / innerHeight
await Promise.all(
  ['./grass.webp', './crowd.webp'].map((src) => {
    let i = new Image()
    i.src = src
    return i.decode()
  }),
)
function study(t: number, action = 'strike', front = false) {
  const { p, q } = ball(t)
  const dive = action === 'dive',
    run = action === 'celebration',
    id = dive ? -1 : 10
  team.forEach((fn, i) => {
    const player = players[i]
    const root = scene.getObjectByName('player-' + player.id)!
    root.visible = run || player.id === id
    fn(t)
  })
  const center = position(
    players.find((p) => p.id === id)!,
    t,
  ).setY(0.87)
  if (dive) center.set(104.32, 1, -1.92)
  const eye = dive
    ? front
      ? new V(-5, 0.23, 0.06)
      : new V(-3.6, 0.81, -3.9)
    : run
      ? front
        ? new V(0.85, 0.19, 4.6)
        : new V(-3.9, 0.15, 3.6)
      : front
        ? new V(3.8, 0.03, -0.46)
        : new V(0.31, -0.18, -3.85)
  camera.position.copy(center).add(eye)
  camera.fov = dive ? 31 : run ? 28 : 30
  camera.lookAt(center)
  camera.updateProjectionMatrix()
  matchBall(p, q, t)
  effects(dive ? 6 : 4, t)
  shade.position.copy(p).y = 0.004
  moveLights(center)
  render(t, center, new V(), { fade: 1, bars: 0, aperture: 10 })
}
Object.assign(window, { study })
const params = new URLSearchParams(location.search)
study(Number(params.get('time') || 0), params.get('action') || 'strike', params.has('front'))
document.title = 'Ready'

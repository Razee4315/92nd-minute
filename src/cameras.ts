import * as T from 'three'
import { camera, renderer } from './stage'
import { players, ball, position, clamp, smooth, start } from './play'
import { orbit } from './film'
import { state } from './ui'
const canvas = renderer.domElement
const touches = new Map<number, T.Vector2>()
let yaw = -1.02,
  pitch = 0.23,
  radius = 13
const pinch = () => {
  const [a, b] = [...touches.values()]
  return a.distanceTo(b)
}
function zoom(factor: number) {
  if (state.frozen) orbit.radius = T.MathUtils.clamp(orbit.radius * factor, 0.53, 2.8)
  else radius = T.MathUtils.clamp(radius * factor, 3, 35)
}
canvas.onpointerdown = (e) => {
  if (state.view !== 4 && !state.frozen) return
  canvas.setPointerCapture(e.pointerId)
  touches.set(e.pointerId, new T.Vector2(e.clientX, e.clientY))
}
canvas.onpointermove = (e) => {
  const last = touches.get(e.pointerId)
  if (!last) return
  if (touches.size === 2) {
    const before = pinch()
    last.set(e.clientX, e.clientY)
    zoom(before / Math.max(1, pinch()))
  } else {
    if (state.frozen) {
      orbit.yaw -= (e.clientX - last.x) * 0.009
      orbit.pitch = T.MathUtils.clamp(orbit.pitch + (e.clientY - last.y) * 0.006, 0.02, 1.51)
    } else {
      yaw -= (e.clientX - last.x) * 0.008
      pitch = T.MathUtils.clamp(pitch + (e.clientY - last.y) * 0.007, 0.025, 1.51)
    }
    last.set(e.clientX, e.clientY)
  }
}
canvas.onlostpointercapture = (e) => {
  touches.delete(e.pointerId)
}
canvas.onwheel = (e) => {
  if (state.view === 4 || state.frozen) zoom(Math.exp(e.deltaY * 0.001))
}
export function direct(t: number, p: T.Vector3, view: number) {
  const focus = ball(Math.min(1.8, t + 0.22)).p.lerp(ball(Math.max(start, t - 0.22)).p, 0.5)
  const phone = clamp((1.35 - camera.aspect) / 0.88)
  const look = new T.Vector3()
  if (view === 1) {
    camera.position.set(110.4, 1.73, 1.55)
    look.copy(focus).lerp(new T.Vector3(100, 1, 0), 0.25)
    look.y = 0.97
    camera.fov = 33 + smooth((t + 1.6) / 2.6) * 20
  } else if (view === 2) {
    const runner = position(players[3], t)
    camera.position.copy(runner).add(new T.Vector3(-5.1, 1.45, 2.8))
    look.copy(runner).add(new T.Vector3(0.7, 0.92, 0))
    look.lerp(focus, Math.min(0.69, 2.4 / Math.max(1, focus.distanceTo(runner))))
    look.y = 0.95
    camera.fov = 33 + phone * 11
  } else if (view === 3) {
    const keeper = position(players[11], t)
    camera.position.copy(keeper).add(new T.Vector3(1.85, 1.89, 1.28))
    look.copy(focus)
    look.x = Math.min(105.5, look.x)
    look.y = 0.87
    camera.fov = 43 + 24 * smooth(t + 0.2)
  } else if (view === 4) {
    look.copy(focus)
    look.y = 0.91
    camera.position.setFromSphericalCoords(radius, Math.PI / 2 - pitch, yaw).add(look)
    camera.fov = 41
  } else if (t < -5.1) {
    camera.position.set(focus.x * 0.74 + 9, 12.4, focus.z * 0.58 + 27)
    look.set(focus.x + 2, 0, focus.z - 1)
    camera.fov = 33
  } else if (t < -1.43) {
    camera.position.set(focus.x - 6, 1.6, focus.z + 9)
    look.set(focus.x + 1.7, 0.9, focus.z)
    camera.fov = 29
  } else if (t > 1.09) {
    const runner = position(players[3], t)
    camera.position.copy(runner).add(new T.Vector3(2.7, 1.32, 5.5))
    look.copy(runner).add(new T.Vector3(0.24, 1.03, 0))
    camera.fov = 24 + phone * 23
  } else {
    const u = smooth((t + 1.45) / 1.5),
      s = smooth((t + 0.1) / 1.05)
    camera.position.set(82 + u + s * 5, 5.2, 9.5 - s * 4)
    look.set(94 + u * 2 + s * 8, 1.05, -9 + u * 6.6)
    camera.fov = 39 - u * 5 - s * 15
  }
  if (view !== 2 && view !== 4 && !(view === 0 && t > 1.09)) {
    const follow = p.clone()
    follow.y = 0.88
    if (view === 3) follow.x = Math.min(105.5, p.x)
    look.lerp(follow, phone * 0.9)
    camera.fov += phone * (view === 0 ? 17 : 22)
  }
  camera.lookAt(look)
  camera.updateProjectionMatrix()
}

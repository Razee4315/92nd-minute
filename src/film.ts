import { Vector3 as V } from 'three'
import { camera } from './stage'
import { players, position, ball, clamp, smooth } from './play'
import { type Cut } from './cut'

export const orbit = { yaw: 0.235, pitch: 0.205, radius: 0.87 }
export function shoot(c: Cut, p: V, frozen = false) {
  const { s, t, shot } = c,
    phone = clamp((1.29 - camera.aspect) / 0.7)
  const look = p.clone(),
    eye = camera.position
  let fov = 37,
    focus = p.clone(),
    aperture = 7
  if (shot === 1) {
    const runner = position(players[0], t)
    const rise = smooth(s / 4.3)
    eye.copy(runner).add(new V(2.22 - 3.6 * rise, 0.24 + 0.65 * rise, 4.9 + 1.35 * rise))
    look
      .copy(runner)
      .lerp(p, 0.49)
      .add(new V(0.4, 0.82, 0))
    focus.copy(look)
    fov = 36 + phone * 15
  } else if (shot === 2 && s < 7.3) {
    const u = smooth((s - 4.3) / 6.2)
    const center = ball(t - 0.35).p.lerp(ball(t + 0.35).p, 0.5)
    eye.set(28 + u * 39, 3.4 + u * 15, 14.3 + u * 2)
    look.copy(center).add(new V(2.6, 1.3, 0))
    look.lerp(p, phone * 0.65)
    fov = 37 + phone * 9
    aperture = 2.8
  } else if (shot === 2) {
    const u = smooth((s - 7.3) / 4.15)
    const gomes = position(players[1], t),
      alba = position(players[2], t)
    const track = gomes.lerp(alba, smooth((s - 10.32) / 1.24))
    const incoming = 1 - smooth((s - 7.3) / 1.07)
    eye
      .copy(track)
      .add(
        new V(
          -3.25 + 0.85 * u - 6.1 * incoming,
          1.46 - 0.81 * u + 0.84 * incoming,
          5.7 + 1.7 * u + 7.1 * incoming,
        ),
      )
    look
      .copy(track)
      .lerp(p, 0.33 + phone * 0.24 + incoming * 0.32)
      .add(new V(0.34, 0.81, 0))
    focus.copy(look)
    fov = 36 + phone * 18 + incoming * 14
    aperture = 9
  } else if (shot === 3) {
    const u = smooth((s - 11.45) / 5.6)
    const offset = 1.32 + 6.2 * (1 - u)
    eye.copy(p).add(new V(0.88 - 4.35 * (1 - u), 0.13 + 0.12 * (1 - u), offset))
    look.y = 0.22 + 0.41 * (1 - u)
    fov = 29 + phone * 11
    aperture = 12
  } else if (shot === 4) {
    const distance = clamp(Math.abs(t) / 0.078)
    const close = 1 - smooth(distance)
    const a = frozen ? orbit.yaw : 0.235 - (s - 18.8) * 0.2
    const h = frozen ? orbit.pitch : 0.205 - 0.047 * (s - 18.8)
    const d = (frozen ? orbit.radius * (1 + phone * 0.14) : 0.97 + distance * 0.78) * (1 + phone * 0.11)
    look.x -= 0.113 + 0.16 * distance
    look.y += 0.011
    eye.setFromSphericalCoords(d, Math.PI / 2 - h, a).add(look)
    focus.copy(p).add(new V(-0.105, 0.002, 0.017))
    fov = 27 + phone * 22 + distance * 12
    aperture = 18 + close * 5
  } else if (shot === 5) {
    const u = smooth((s - 19.5) / 2.31)
    eye
      .copy(p)
      .add(
        new V(
          -0.58 - 0.99 * smooth((s - 19.93) / 0.93),
          0.12 + u * 0.23,
          0.055 + (0.13 - 0.17 * phone) * u,
        ),
      )
    look.y += 0.003 + 0.05 * u
    fov = 34 + 7 * (1 - smooth((s - 19.93) / 0.93)) + phone * 14
    aperture = 10 - 4 * u
  } else if (shot === 6) {
    const u = smooth((s - 21.81) / 1.11)
    eye.set(103.1 + u * 1.7, 1.71 - 0.39 * u, -0.45)
    look.copy(p).lerp(new V(104.4, 1, -2.45), 0.19 * (1 - phone))
    fov = 35 + phone * 22
    aperture = 8
  } else if (shot === 7) {
    const u = smooth((s - 22.92) / 2.25)
    eye.set(106.25 - u * 0.4, 0.51 + u * 0.03, -1.7)
    look.copy(p).lerp(new V(106.95, 0.65, -3.1), 0.15 * (1 - phone))
    fov = 38 + phone * 13
    aperture = 10
  } else {
    const u = smooth((s - 25.17) / 1.08)
    const hero = position(players[3], t)
    look.copy(hero).add(new V(0.04, 1.03, 0))
    focus.copy(look)
    eye.copy(hero).add(new V(1.24 - u * 1.13, 1.08 + u * 0.19, 5.09 - u * 1.27))
    fov = 33 + phone * 20
    aperture = 4
  }
  const sway =
    frozen || matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : Math.min(1, eye.distanceTo(look) / 5)
  eye.y += sway * (0.015 * Math.sin(6.5 * s) + 0.006 * Math.cos(17 * s))
  eye.x += sway * 0.02 * Math.sin(s * 5)
  camera.fov = fov * (1 + 0.0035 * Math.sin(s * 2.24) * sway)
  camera.lookAt(look)
  camera.rotateZ(0.002 * sway * Math.sin(s * 5))
  camera.updateProjectionMatrix()
  return {
    focus,
    aperture,
    fade: 1 - smooth((s - 25.86) / 0.39),
    bars: camera.aspect > 1.2 ? Math.max(0, 0.5 - camera.aspect / 4.78) : 0.026,
  }
}

import * as T from 'three'
import { Vector3 as V } from 'three'
import { scene, mesh, canvas } from './stage'
import { sampleShot, sweet, type Shot } from './freekick'
import { turfSpray } from './grass'
import { clamp } from './play'

// A pitched arrow follows the initial velocity, even when a bent shot
// starts away from its destination. The outline stays visible on white lines.
const tex = canvas(256, 512)
const pen = tex.ctx
const fill = pen.createLinearGradient(0, 40, 0, 504)
fill.addColorStop(0, '#fff694')
fill.addColorStop(0.4, '#ffcd20')
fill.addColorStop(1, '#ffaa0020')
pen.beginPath()
pen.moveTo(128, 4)
pen.lineTo(251, 190)
pen.lineTo(167, 159)
pen.lineTo(151, 497)
pen.lineTo(105, 497)
pen.lineTo(89, 159)
pen.lineTo(5, 190)
pen.closePath()
pen.lineJoin = 'round'
pen.lineWidth = 8
pen.strokeStyle = '#2d1709aa'
pen.stroke()
pen.fillStyle = fill
pen.fill()
pen.lineWidth = 3
pen.strokeStyle = '#fff7c5'
pen.stroke()
const pointer = mesh(
  new T.PlaneGeometry(1, 1),
  new T.MeshBasicMaterial({
    map: tex.tex,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  }),
)
const circle = mesh(
  new T.RingGeometry(0.66, 0.72, 64),
  new T.MeshBasicMaterial({
    color: 0xffd63d,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: T.DoubleSide,
  }),
)
circle.rotation.x = -Math.PI / 2
const flash = canvas(128, 128),
  c = flash.ctx
const glow = c.createRadialGradient(64, 64, 0, 64, 64, 62)
glow.addColorStop(0, 'white')
glow.addColorStop(0.19, '#ffffffd4')
glow.addColorStop(0.44, '#ffffff4f')
glow.addColorStop(1, '#ffffff00')
c.fillStyle = glow
c.fillRect(0, 0, 128, 128)
const fire = Array.from({ length: 30 }, (_, i) => {
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: flash.tex,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      color: new T.Color(0xffed8c).lerp(new T.Color(0xff3412), Math.min(1, i / 14)),
    }),
  )
  scene.add(sprite)
  return sprite
})
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
// Short wake behind a well-timed live strike, including the alternate replay angle.
export function liveTrail(ball: V, velocity: V, age: number) {
  if (reduce.matches || age <= 0) return
  for (let i = 0; i < 21; i++) {
    const dt = (i + 1) * 0.005
    if (dt > age) break
    const sprite = fire[i],
      heat = 1 - i / 21
    sprite.visible = true
    sprite.position.copy(ball).addScaledVector(velocity, -dt)
    sprite.position.y = Math.max(0.11, sprite.position.y - 4.905 * dt * dt)
    sprite.scale.setScalar(0.16 + 0.29 * heat)
    sprite.material.opacity = 0.6 * heat
  }
}
export function indicators(
  origin: V,
  velocity: V,
  time: number,
  shot: Shot | null,
  clock: number,
  runner?: V,
  hide = false,
) {
  turfSpray(reduce.matches ? -1 : time, shot)
  pointer.visible = !shot && !hide
  circle.visible = !shot && !!runner && !hide
  if (!shot) {
    const normal = velocity.clone().normalize()
    const size = runner ? 1.65 : 1
    const pitch = runner ? 0.035 : Math.atan2(velocity.y, Math.hypot(velocity.x, velocity.z))
    const yaw = Math.atan2(velocity.x, velocity.z)
    pointer.rotation.set(Math.PI / 2 - pitch, yaw, 0, 'YXZ')
    if (runner) normal.setY(0).normalize()
    pointer.scale.set(0.47 * size, 1.67 * size, 1)
    pointer.position
      .copy(origin)
      .addScaledVector(
        normal,
        size * ((runner ? 1.72 : 1.16) + (reduce.matches ? 0 : 0.052 * Math.sin(clock * 5))),
      )
    if (runner) {
      pointer.position.y = 0.084
      circle.position.copy(runner).y = 0.031
    }
  }
  const bright = shot && sweet(shot.power)
  const show = shot && time > 0 && time < shot.event + 0.2 && !reduce.matches
  fire.forEach((sprite, i) => {
    const age = i * 0.0057
    sprite.visible = !!show && time > age && time - age < shot!.event && !!(bright || i < 10)
    if (!sprite.visible) return
    sprite.position.copy(sampleShot(shot!, time - age).p)
    const heat = clamp(1 - i / (bright ? 30 : 10))
    sprite.scale.setScalar((0.14 + 0.34 * heat) * (bright ? 1 : 0.5))
    sprite.material.opacity = heat * (bright ? 0.82 : 0.28)
    if (i > 5) sprite.position.y += 0.038 * Math.sin(i * 0.9 + time * 32)
  })
}

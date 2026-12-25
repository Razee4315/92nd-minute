import { MathUtils } from 'three'
import { R, smooth } from './play'
import type { ShotStyle } from './match'

const { clamp, lerp } = MathUtils

/** Nominal flight before pressure, weak foot, spin drift or a mishit.
 * The on-screen sight and the kick read the same numbers. */
export function shotProfile(style: ShotStyle, power: number, distance: number, keeperDepth: number,
  spin: number, originZ: number, targetZ: number, star: boolean, volley: boolean, placedHeight: number) {
  let speed: number, height: number, curve: number, topSpin: number, knuckle = 0
  if (style === 'finesse') {
    speed = 16.2 + power * 11.8
    height = 0.72 + power * 1.38 + Math.max(0, power - 0.88) * 5.2
    const autoCurl = -Math.sign(originZ || targetZ || 1)
    curve = spin ? spin * 12.2 : autoCurl * 11.2
    topSpin = 1.65 + power * 0.75
  } else if (style === 'driven') {
    speed = 20.5 + power * 13.8
    height = 0.24 + power * 0.42 + Math.max(0, power - 0.92) * 3
    curve = spin * 5.5
    topSpin = 1.9 + power * 1.1
    if (Math.abs(curve) < 0.2) knuckle = clamp((power - 0.72) / 0.28, 0, 1) * 0.38
  } else if (style === 'chip') {
    const range = Math.max(4, distance)
    // The keeper has committed. Use a slower, steeper arc in a one-on-one.
    if (range >= 8 && range <= 16 && keeperDepth > 2.2) {
      speed = clamp(5.4 + range * 0.28 + power * 1.15, 7, 11.2)
      height = 1.96 + power * 0.42 + Math.max(0, power - 0.85) * 3.8
      topSpin = 0.35
    } else {
      speed = clamp(8.2 + power * 4.2 + range * 0.1, 9, 14.5)
      height = 0.72 + power * 1.15 + Math.max(0, power - 0.9) * 3.5
      topSpin = -1.65
    }
    curve = spin * 4
  } else {
    speed = 17 + power * 14
    height = 0.26 + power * 1.47 + Math.max(0, power - 0.83) * 7.5
    curve = spin * 9.5
    topSpin = power > 0.48 ? (star ? 2.25 : 1.35 * smooth((power - 0.48) / 0.35)) : 0
    if (volley) topSpin = Math.max(topSpin, 1.55)
    else if (Math.abs(curve) < 0.2) knuckle = clamp((power - 0.72) / 0.28, 0, 1) * 0.92
  }
  if (placedHeight >= 0) height = placedHeight + Math.max(0, power - 0.86) * 5
  return { speed, height, curve, topSpin, knuckle }
}

export function lineHeight(style: ShotStyle, power: number, distance: number, height: number, placed: boolean, volley: boolean) {
  const skim = !placed && !volley && style === 'normal'
    ? smooth((0.43 - power) / 0.24) * smooth(distance / 12) : 0
  return lerp(height, R, skim)
}

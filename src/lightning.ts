import * as T from 'three'
import { backdrop } from './karakoram'
import { air } from './skarduKit'
import { lights, skylight, weather } from './stage'
import { Storm, thunderDelay, type Strike } from './storm'
import { pitchLight } from './weatherPitch'
import { lightFall } from './weatherView'

// Lightning borrows the lights that are already there for a moment: the sky, the key
// light with its shadow, the unlit scenery and the water on the pitch. Only numbers
// change, so nothing is compiled or allocated while a match is running.

const reduced =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
let storm: Storm | null = null
let shown = 0
let night = false
const base = { sky: new T.Color(), mirror: new T.Color(), fill: 0, key: 0 }

const key = '92.lightning'
export let flashes = (() => {
  try { return localStorage.getItem(key) !== 'off' } catch { return true }
})()
export function setFlashes(on: boolean) {
  flashes = on
  try { localStorage.setItem(key, on ? 'on' : 'off') } catch { /* Session only. */ }
  if (!on) show(0, null)
}

/** The light of the ground without lightning. Call whenever setGround or a new sky changes it. */
export function rememberLight(atNight = night) {
  // Put back first what a flash may have added.
  if (shown > 0) show(0, null)
  night = atNight
  base.sky.copy(air.sky.value)
  base.mirror.copy(pitchLight.mirror.value)
  base.fill = skylight.intensity
  base.key = lights[0].intensity
}

/** A new match starts under a new sky. */
export function brewStorm() {
  show(0, null)
  storm = weather.value === 'rain' ? new Storm((Math.random() * 4294967296) >>> 0) : null
}

const cold = new T.Color(0.72, 0.8, 1)
function show(level: number, strike: Strike | null) {
  if (level === 0 && shown === 0) return
  shown = level
  // Never a white screen: at its height the ground is about twice as bright as the overcast.
  air.sky.value.copy(base.sky)
  air.sky.value.r += cold.r * level * (night ? 0.85 : 0.6)
  air.sky.value.g += cold.g * level * (night ? 0.85 : 0.6)
  air.sky.value.b += cold.b * level * (night ? 0.85 : 0.6)
  pitchLight.mirror.value.copy(base.mirror)
  pitchLight.mirror.value.r += cold.r * level * 0.42
  pitchLight.mirror.value.g += cold.g * level * 0.42
  pitchLight.mirror.value.b += cold.b * level * 0.42
  skylight.intensity = base.fill + level * (night ? 0.55 : 0.6)
  lights[0].intensity = base.key + level * (night ? 1.1 : 1.3)
  backdrop.sheet.value = level * (night ? 1.15 : 0.75)
  const bolt = strike?.bolt && !reduced.matches ? Math.max(0, level * 1.5 - 0.35) : 0
  backdrop.strike.value.set(strike?.turn ?? 0, bolt, strike?.shape ?? 0, strike?.fork ?? 0)
  lightFall(level)
}

/**
 * One drawn frame of a live match; replays, pauses and cutscenes pass 0 seconds and stay
 * dark. Gives the strike whose thunder is still to come, or null.
 */
export function stepStorm(seconds: number, hold: boolean): Strike | null {
  if (!storm || !flashes) return null
  if (seconds <= 0) {
    // A replay must not freeze a flash on the screen.
    if (shown > 0) show(0, null)
    return null
  }
  const struck = storm.step(seconds, hold)
  show(storm.level(reduced.matches), storm.strike)
  return struck ? storm.strike : null
}
export { thunderDelay }
/** For screenshots: one strike at a chosen height. */
export function poseStrike(level: number, strike: Strike) {
  show(level, strike)
}

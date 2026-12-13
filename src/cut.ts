import { start, finish, clamp } from './play'
// Screen seconds and playback derivatives. Integrate the raised cosine,
// so neither the velocity nor its first derivative jumps at a boundary.
export const duration = 26.25,
  impact = 18.8
const keys = [
  [0, 1],
  [11.1, 1],
  [12, 0.3],
  [16.1, 0.3],
  [17.3, 0.05],
  [19.7, 0.05],
  [21.3, 0.36],
  [22.1, 0.15],
  [22.7, 0.15],
  [23.1, 0.1],
  [25.2 - 1 / 300, 0.1],
  [25.6 - 1 / 300, 1],
  [duration, 1],
]
export const cuts = [0, 4.3, 11.45, 17.05, 19.5, 21.81, 22.92, 25.17]
export const stills = [2.68, 6.12, 14.45, impact, 20.69, 22.32, 24.13, 25.76]
export function sample(screen: number) {
  const s = Math.max(0, Math.min(duration, screen))
  let t = start,
    rate = 1
  for (let i = 1; i < keys.length; i++) {
    const [a, v] = keys[i - 1],
      [b, w] = keys[i]
    const u = clamp((s - a) / (b - a))
    t += (b - a) * (((v + w) * u) / 2 + ((v - w) * Math.sin(Math.PI * u)) / (2 * Math.PI))
    rate = v + (w - v) * (0.5 - 0.5 * Math.cos(Math.PI * u))
    if (s <= b) break
  }
  return { s, t: s === impact ? 0 : Math.min(finish, t), rate, shot: cuts.filter((c) => s >= c).length }
}
export type Cut = ReturnType<typeof sample>
export function screenFor(t: number) {
  let a = 0,
    b = duration
  for (let i = 0; i < 44; i++) {
    const c = (a + b) / 2
    if (sample(c).t < t) a = c
    else b = c
  }
  return (a + b) / 2
}

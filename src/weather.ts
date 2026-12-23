// The rules of the weather, free of three.js so the menu, the physics and the
// tests can share them. src/weatherView.ts draws it.

export type Weather = 'sunny' | 'rain' | 'snow'
/** What the ball runs on: the ground together with what has fallen on it. */
export type Surface = 'grass' | 'soil' | 'wet grass' | 'wet soil' | 'snowy grass' | 'snowy soil'

export const weathers: { id: Weather; name: string }[] = [
  { id: 'sunny', name: 'Sunny' },
  { id: 'rain', name: 'Rain' },
  { id: 'snow', name: 'Snow' },
]

type Feel = {
  soil: boolean
  weather: Weather
  /** Rolling resistance, against the dry ground. */
  roll: number
  /** Sliding friction while a struck ball still skids. */
  skid: number
  /** How well the ball bites when it lands. */
  grip: number
  /** Height kept off a bounce. */
  bounce: number
  /** How long a slide tackle carries. */
  slide: number
}
const dry = { weather: 'sunny', roll: 1, skid: 1, grip: 1, bounce: 1, slide: 1 } as const
const wet = { weather: 'rain', roll: 0.8, skid: 0.7, grip: 0.7, bounce: 0.94, slide: 1.2 } as const
const snowy = { weather: 'snow', roll: 1.32, skid: 1.1, grip: 1, bounce: 0.8, slide: 1 } as const
export const feel: Record<Surface, Readonly<Feel>> = {
  grass: { soil: false, ...dry },
  soil: { soil: true, ...dry },
  'wet grass': { soil: false, ...wet },
  'wet soil': { soil: true, ...wet },
  'snowy grass': { soil: false, ...snowy },
  'snowy soil': { soil: true, ...snowy },
}

export function surfaceOf(soil: boolean, weather: Weather = 'sunny'): Surface {
  const ground = soil ? 'soil' : 'grass'
  return weather === 'rain' ? `wet ${ground}` : weather === 'snow' ? `snowy ${ground}` : ground
}

/** A league match always meets the same weather, on a reload or a retry: about two in three are dry. */
export function leagueWeather(seed: number, round: number): Weather {
  let s = (seed ^ Math.imul(round + 1, 0x9e3779b1)) >>> 0
  s = Math.imul(s ^ (s >>> 16), 0x45d9f3b)
  s = Math.imul(s ^ (s >>> 16), 0x45d9f3b)
  const roll = ((s ^ (s >>> 16)) >>> 0) / 4294967296
  return roll < 0.68 ? 'sunny' : roll < 0.86 ? 'rain' : 'snow'
}

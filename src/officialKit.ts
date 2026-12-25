import type { Team } from './clubs'

// What the referee and his assistants wear. On television nobody has to look twice to know who he
// is, so of four kits he takes the one furthest from both teams and both goalkeepers.

export type OfficialKit = { shirt: string; shorts: string; ink: string }
export const officialKits: readonly OfficialKit[] = [
  { shirt: '#d8301f', shorts: '#15171a', ink: '#ffffff' },
  { shirt: '#39b6e8', shorts: '#141929', ink: '#141929' },
  { shirt: '#1d2026', shorts: '#1d2026', ink: '#ffffff' },
  { shirt: '#ddff19', shorts: '#141929', ink: '#141929' },
]
/** Red and blue stand out best from dry earth, yellow hardly at all. */
const liking = [1.2, 1.2, 1, 0.6]

/** A colour as the eye measures it: how light, how red, how yellow. */
function seen(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const [x, y, z] = [
    (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089,
  ].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116))
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
export function unlike(a: string, b: string) {
  const p = seen(a), q = seen(b)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

type Colours = Pick<Team, 'primary' | 'secondary' | 'keeperPrimary'>
export function chooseOfficialKit(home: Colours, away: Colours) {
  let best = officialKits[0], most = -1
  officialKits.forEach((kit, i) => {
    let least = Infinity
    for (const club of [home, away])
      // A keeper is one man and stands far away, and the second colour is only shorts and stripes.
      least = Math.min(least, unlike(kit.shirt, club.primary), 1.25 * unlike(kit.shirt, club.keeperPrimary), 1.6 * unlike(kit.shirt, club.secondary) + 10)
    if (least * liking[i] > most) {
      most = least * liking[i]
      best = kit
    }
  })
  return best
}

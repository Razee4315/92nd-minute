import { hash } from './gait'
import type { Match } from './match'

// The walkout, the break and the full-time scenes are functions of time alone, so that they can be
// skipped or scrubbed. What makes one evening differ from the next comes in here: a number that
// belongs to the match and to the moment in it, and luck drawn from it.

/** The same all through one scene, different for the next match, half or score. */
export const evening = (m: Match, moment = 0) =>
  m['variation'] * 3.17 + moment * 0.61 + m.half * 0.83 + m.stats[0].goals * 0.37 + m.stats[1].goals * 0.53

/** From 0 to 1 for player or question `i`; `salt` keeps two questions about him apart. */
export const luck = (night: number, i: number, salt: number) => hash(i + night * 13.7, salt)

export const pick = <T>(list: readonly T[], night: number, i: number, salt: number) =>
  list[Math.floor(luck(night, i, salt) * list.length) % list.length]

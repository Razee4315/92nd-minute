import type { Input, Match } from './match'

/**
 * Small physics steps, one picture. If a kick, header or challenge would go
 * past between two pictures, show the contact first. Repay any leftover
 * time over the next few pictures so flight does not jump a whole extra
 * frame. No delay at display rates high enough to show every step.
 */
export function stepPicture(m: Match, owed: number, dt: number, keys: Input, after: () => void) {
  const elapsed = owed + Math.min(dt, 1 / 15)
  if (elapsed < 1 / 200) return elapsed
  const span = Math.min(elapsed, Math.max(1 / 120, dt * 1.22))
  const steps = Math.max(1, Math.round(span * 60))
  const h = span / steps
  for (let i = 1; i <= steps; i++) {
    const before = m.tickSounds.length
    const owner = m.owner
    m.tick(h, keys)
    after()
    if (i < steps) {
      if (m.contactTime === m.time || (m.owner >= 0 && owner !== m.owner)) return elapsed - h * i
      // A phone may run two physics ticks per picture. Preserve the
      // user's dribble touch before the new impulse moves the ball on.
      if (!m.auto && m.owner === m.control && m.touchAt === m.time) return elapsed - h * i
      for (let j = before; j < m.tickSounds.length; j++) {
        const sound = m.tickSounds[j]
        if (sound === 'goal' || sound === 'post' || sound === 'save' || sound === 'impact') return elapsed - h * i
      }
    }
  }
  return elapsed - span
}

/** Preserve the exact release in the tape, including on high-refresh
 * monitors where the ordinary buffer records only every few frames. */
export function recordPicture(m: Match, last: number) {
  const gap = m.time - last
  if (gap < 1e-5) return false
  const contact = m.contactTime
  const close = m.time - contact < 0.22 || (m.pending && m.pending.at - m.time < 0.2)
  return contact === m.time || (!m.auto && m.owner === m.control && m.touchAt === m.time) ||
    gap > (close ? 1 / 84 : 1 / 32)
}

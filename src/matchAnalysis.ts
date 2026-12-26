import type { Match } from './match'
import type { Frame } from './replayMotion'
import type { Mark } from './review'

/** Only speak about a play actually visible in this clip. A manual rewind
 * can be many possessions removed from the most recent goal. */
export function replaySubject(marks: readonly Mark[], clip: readonly Frame[]) {
  for (let i = marks.length-1; i >= 0; i--) {
    const mark = marks[i]
    if (mark.flag) return 'study.line'
    if (mark.kind === 'call') {
      if (mark.name === 'Offside') return marks.slice(0, i).some(m => m.flag) ? 'study.line' : ''
      return 'study.foul'
    }
    const frame = clip[mark.index]
    if (mark.kind === 'save' && frame?.ball.y >= .78 && frame.runners[mark.by]?.dive) return 'study.save'
    if (mark.kind !== 'shot') continue
    const tech = mark.technique
    if (tech === 'chip' || tech === 'driven' || tech === 'finesse' || tech === 'volley') return 'study.' + tech
    if (tech === 'header') {
      const clear = frame.runners.every((p,j) => p.sentOff || j === mark.by ||
        Math.hypot(p.at.x - frame.ball.x, p.at.z - frame.ball.z) > 1.4)
      return clear ? 'study.header' : ''
    }
    const range = Math.hypot(frame.velocity.x > 0 ? 105 - frame.ball.x : frame.ball.x, frame.ball.z)
    if (range > 23) return 'study.range'
    const touch = marks[i-1]
    if (touch?.kind === 'touch' && touch.by === mark.by && mark.at - touch.at < 2.2) return 'study.touch'
    return ''
  }
  return ''
}

export function goalSubject(log: Match['scoreLog'], hitPost: boolean) {
  const row = log.at(-1)
  if (!row || row.name.endsWith('(OG)')) return ''
  const count = log.filter(g => g.name === row.name && g.team === row.team).length
  return count === 3 ? 'hat' : count === 2 ? 'brace' : hitPost ? 'postgoal' : ''
}

/** Keep the positions at release. Match.target is reset on the receiving
 * touch and velocity has changed by the time we hear about the pass. */
export class Exchanges {
  private flight?: { by: number; to: number; x: number; z: number; gap: number; straightBack: boolean }
  private pair?: { by: number; to: number; at: number }

  clear() {
    this.flight = this.pair = undefined
  }

  kick(m: Match) {
    const { x, z } = m.ball.p
    const to = m.target
    const end = m.players[to]?.pos
    const pair = this.pair
    this.flight = end ? { by: m.lastTouch, to, x, z, gap: Math.hypot(x-end.x, z-end.z),
      straightBack: !!pair && pair.by === to && pair.to === m.lastTouch && m.time - pair.at < .43 } : undefined
    this.pair = undefined
  }

  control(m: Match) {
    const f = this.flight
    this.flight = undefined
    if (!f || m.owner !== f.to || m.players[f.by]?.team !== m.holder?.team) return
    this.pair = { by: f.by, to: f.to, at: m.time }
    if (f.straightBack) return 'return'
    const p = m.holder!
    const dz = p.pos.z - f.z
    if (Math.abs(dz) > 25 && p.pos.z*f.z < 0) return 'switch'
    const comeShort = f.gap - Math.hypot(p.pos.x-f.x, dz) > .32
    if (comeShort && Math.abs(p.turn) > 1.35) return 'turn'
    if (p.role === 9 && p.claim === 'foot' && (p.name !== 'Saqlain' || comeShort))
      return 'receive.' + p.name.toLowerCase()
  }
}

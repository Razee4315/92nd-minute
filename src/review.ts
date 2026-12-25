import type { Match } from './match'
import type { Frame } from './replayMotion'

export type ReviewFlag = { line: number; runner: number; z: number; margin: number }
export interface Cue {
  name: string
  player?: string
  by: number
  kind: 'play' | 'touch' | 'shot' | 'save' | 'post' | 'goal' | 'call'
  flag?: ReviewFlag
  /** A keeper's touch uses glove audio even if there was no shot to save. */
  glove?: boolean
  technique?: Match['lastDelivery']
}
export type Mark = Cue & { index: number; at: number }
export interface ReviewView {
  still: boolean
  /** World-space bearing and elevation of a user-controlled camera. */
  yaw: number
  height: number
  zoom: number
  actor: number
  flag?: ReviewFlag
}

const labels: Record<Match['lastDelivery'], string> = {
  pass: 'Pass', lob: 'Lofted pass', through: 'Through ball', shot: 'Shot', normal: 'Shot',
  finesse: 'Finesse', driven: 'Driven shot', chip: 'Chip', volley: 'Volley', header: 'Header',
  throw: 'Throw', punt: 'Punt', line: 'Throw-in',
}

/** Read the actual decisions before the game drains this tick's sound queue.
 * An owner change alone could be a foul, a tackle or a keeper gathering it. */
export function reviewCue(m: Match, prev?: Frame): Cue | undefined {
  const events = m.tickSounds, by = m.lastTouch
  if (events.includes('goal')) return { name: 'Goal', kind: 'goal', by: m.scoredBy }
  if (events.includes('post')) return { name: 'Woodwork', kind: 'post', by }
  if (events.includes('save')) return { name: 'Save', kind: 'save', by }
  if (events.includes('claim')) return { name: 'Keeper claim', kind: 'touch', by, glove: true }
  if (events.includes('header')) return { name: 'Header', kind: m.shot ? 'shot' : 'play', by, technique: 'header' }
  if (m.incident && m.incident.age < .06 && m.impactAt === m.time)
    return { name: m.restart === 'Penalty' ? 'Penalty' : 'Foul', kind: 'call', by: m.incident.offender }
  if (m.dead?.kind === 'Offside' && m.offsideCall && m.offsideCall.at > (prev?.time ?? -1)) {
    const { line, by: margin, i } = m.offsideCall
    return { name: 'Offside', kind: 'call', by: i,
      flag: { line, runner: line + m.dir(m.players[i].team) * margin, z: m.offsideCall.z, margin } }
  }
  if (m.strikeAt === m.time)
    return { name: labels[m.lastDelivery], kind: m.shot ? 'shot' : 'play', by, technique: m.lastDelivery }
  if (m.impactAt === m.time || events.includes('impact')) {
    const block = m.lastShot.end === 'block' && m.lastShot.other === by && m.players[by]?.blockAt === m.time
    return { name: m.players[by]?.slide ? 'Slide' : block ? 'Block' : 'Challenge', kind: 'touch', by }
  }
  // The player preparing a first-time strike reserves the incoming
  // flight. Ownership here does not mean he has touched it yet.
  if (prev && m.owner >= 0 && prev.owner !== m.owner && m.phase === 'play' && !m.pending?.free) {
    const p = m.players[m.owner]
    if (p.holding) return { name: 'Catch', kind: 'touch', by: m.owner, glove: true }
    return { name: p.claim === 'chest' ? 'Chest' : p.claim === 'thigh' ? 'Thigh' : 'Control',
      kind: 'touch', by: m.owner }
  }
}

/** The decision belongs to the pass, although the whistle can be seconds later. */
export function reviewMarks(clip: readonly Frame[]) {
  const marks: Mark[] = []
  let play: Mark | undefined
  for (let index = 0; index < clip.length; index++) {
    const { time, cue } = clip[index]
    if (!cue) continue
    const mark: Mark = { ...cue, index, at: time }
    if (cue.kind === 'play' || cue.kind === 'shot') play = mark
    if (cue.flag) {
      if (play) {
        play.flag = { ...cue.flag, z: clip[play.index].runners[cue.by]?.at.z ?? cue.flag.z }
        play.name = 'Offside check'
        play.player = cue.player
      }
      // The whistle is a separate event. Drawing the original lines
      // here would compare a later pose against the wrong instant.
      delete mark.flag
    }
    marks.push(mark)
  }
  return marks
}

export function firstLook(marks: readonly Mark[]) {
  const recent = marks.slice().reverse()
  return recent.find(mark => mark.flag && mark.kind !== 'call') ??
    recent.find(mark => mark.kind === 'shot' || mark.kind === 'call') ??
    recent.find(mark => mark.kind === 'play') ?? recent[0]
}

/** Index at/before a time, independent of the frame rate or slider resolution. */
export function pictureIndex(clip: readonly Frame[], t: number) {
  let lo = 0, hi = clip.length
  while (lo + 1 < hi) {
    const m = (lo + hi) >>> 1
    if (clip[m].time <= t + 1e-7) lo = m
    else hi = m
  }
  return lo
}
export function adjacentPicture(clip: readonly Frame[], t: number, dir: number) {
  const i = pictureIndex(clip, t)
  return dir > 0 ? Math.min(i + 1, clip.length - 1) : Math.max(0, clip[i].time < t - 1e-7 ? i : i - 1)
}
export function nearestMark(marks: readonly Mark[], time: number) {
  let best: Mark | undefined
  for (const m of marks) if (!best || Math.abs(time - m.at) < Math.abs(time - best.at)) best = m
  return best
}

/** Choose a clear view of the outside of the striking boot once, then
 * hold that bearing. A changing player heading must not spin the camera. */
export function contactView(f: Frame, actor: number): ReviewView {
  const player = f.runners[actor]
  const heading = player?.heading ?? Math.atan2(f.velocity.x, f.velocity.z)
  const side = player?.kickFoot === 0 ? 1 : -1
  let yaw = heading + side, best = Infinity
  for (const offset of [1.22, 1.48, .94, 1.8, .61, -.9, -1.32, -.52, 2.15, 0, -1.8]) {
    const angle = heading + side * offset
    const dx = Math.sin(angle), dz = Math.cos(angle)
    const x = f.ball.x + dx * 4.3, z = f.ball.z + dz * 4.3
    const wall = Math.max(0, Math.abs(x - 52.5) - 54, Math.abs(z) - 35)
    const net = Math.abs(x - 52.5) > 52 && Math.abs(z) < 4.1
    let cost = wall * 7 + (net ? 3 : 0) + Math.abs(offset - 1.22) * .3
    const tx = player ? (player.at.x + f.ball.x) * 0.5 : f.ball.x
    const tz = player ? (player.at.z + f.ball.z) * 0.5 : f.ball.z
    for (let i = -1; i < f.runners.length; i++) {
      if (i >= 0 && (actor === i || f.runners[i].sentOff)) continue
      const p = i < 0 ? f.official.at : f.runners[i].at
      const ax = p.x - tx, az = p.z - tz
      const along = ax*dx + az*dz
      if (along < -.1 || along > 5.15) continue
      const across = Math.abs(ax*dz - az*dx)
      const space = along > 2 ? 1.25 : .92
      cost += Math.max(0, space - across) ** 2 * (along > 2 ? 26 : 15)
    }
    if (cost < best) { yaw = angle; best = cost }
  }
  return { yaw, height: .15, zoom: 1, actor, still: true }
}

import { Match } from './src/match'
// How the computer's matches go with everything connected.
for (const scenes of [false, true]) for (const seed of [1.23, 2.9]) {
  const m = new Match(4, 1, '4-3-3', true, false, seed)
  m.scenes = scenes
  const kinds: Record<string, number> = {}
  let last = -1, was = '', offs = 0
  for (let i = 0; i < 9 * 60 * 60 && m.phase !== 'full'; i++) {
    if (m.phase === 'interval') m.secondHalf()
    if (m.phase === 'goal') m.resumeGoal()
    if (m.pending && m.pending.at !== last) { last = m.pending.at; kinds[m.pending.action] = (kinds[m.pending.action] ?? 0) + 1 }
    m.tickSounds.length = 0
    m.tick(1 / 60)
    const now = m.phase === 'restart' ? m.restart : ''
    if (now && now !== was) kinds[now] = (kinds[now] ?? 0) + 1
    was = now
  }
  const s = m.stats
  console.log('MATCH', scenes, seed, m.phase, 'passes', s[0].passes + s[1].passes, 'done', ((s[0].completed + s[1].completed) / (s[0].passes + s[1].passes)).toFixed(3), 'shots', s[0].shots + s[1].shots, 'on', s[0].target + s[1].target, 'goals', s[0].goals + s[1].goals, 'offsides', s[0].offsides + s[1].offsides, 'fouls', s[0].fouls + s[1].fouls, JSON.stringify(kinds))
}

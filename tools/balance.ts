// How goalkeepers do against thousands of shots, and how many goals a match has.
//   npx tsx tools/balance.ts shots|matches [folder with match.ts]
// Point it at another checkout to compare two versions of the game.
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const [what = 'shots', folder = 'src'] = process.argv.slice(2)
const load = (name: string) => import(pathToFileURL(resolve(folder, name)).href)
const { Match, neutral } = await load('match.ts')
const { diveStretch, diveThrown, gloveHeight } = await load('captured.ts')
const h = 1 / 60

if (what === 'shots') {
  const table: Record<string, number>[] = []
  const odd: string[] = []
  for (const level of [0, 1, 2]) for (const speed of [15, 20, 25, 30]) {
    let shots = 0, saved = 0, held = 0, gap = 0, high = 0, wide = 0, flat = 0, dives = 0
    for (const far of [9, 13, 18, 24]) for (const z of [-3.3, -2.6, -1.8, -1, -0.4, 0.4, 1, 1.8, 2.6, 3.3])
      for (const y of [0.2, 0.7, 1.3, 2.1]) for (const stand of [-0.7, 0, 0.7]) {
        const m = new Match(4, level, '4-3-3', false, false, z + y)
        m.phase = 'play'
        m.auto = true
        const d = m.dir(0), goal = d > 0 ? 105 : 0
        m.players.forEach((p: any, i: number) => { p.pos.set(52 + (i % 7), 0, p.team ? -30 : 30); if (p.role) p.stun = 9 })
        const keeper = m.players[11]
        keeper.pos.set(goal - d * 1.2, 0, stand)
        keeper.face.set(-d, 0, 0)
        const t = far / speed
        m.owner = m.target = -1
        m.ball.p.set(goal - d * (1.2 + far), 0.3, 0)
        m.ball.v.set((d * far) / t, (y - 0.3) / t + 4.905 * t, z / t)
        m.shot = true
        m.flight = 0.05
        m.time = 5 + z
        m.lastTouch = 9
        m.kickerTeam = m.possession = 0
        m.shotOrigin.copy(m.ball.p)
        shots++
        let early = 0
        const path: string[] = []
        for (let i = 0; i < 150; i++) {
          const before = m.ball.v.clone(), at = m.ball.p.clone()
          m.tick(h, neutral)
          path.push(`${m.ball.p.x.toFixed(1)},${m.ball.p.y.toFixed(1)},${m.ball.p.z.toFixed(2)} keeper ${keeper.pos.z.toFixed(2)} dive ${keeper.dive.toFixed(2)}`)
          if (Math.abs(keeper.dive) > 0.92 && keeper.recovery < 0) early++
          const touched = keeper.holding || (m.lastTouch === 11 && before.distanceTo(m.ball.v) > 3)
          if (touched) {
            saved++
            if (keeper.holding) held++
            if (Math.abs(keeper.dive) > 0.3) {
              dives++
              const glove = keeper.pos.z + d * Math.sign(keeper.dive) * diveStretch(keeper.height) * diveThrown(keeper.dive)
              const off = Math.abs(glove - at.z)
              gap += off
              wide = Math.max(wide, off)
              if (off > 0.7 && odd.length < 6) odd.push(`level ${level} speed ${speed} far ${far} z ${z} y ${y} stand ${stand}\n  ` + path.slice(-16).join('\n  '))
              high += Math.abs(gloveHeight(keeper.height, keeper.dive) - at.y)
              flat += early
            }
            break
          }
          if (m.phase === 'goal' || Math.abs(m.ball.p.x - goal) < 0.05) break
        }
      }
    table.push({ level, speed, shots, 'saved %': Math.round((100 * saved) / shots), 'held %': Math.round((100 * held) / Math.max(1, saved)),
      dives, 'glove off cm': Math.round((100 * gap) / Math.max(1, dives)), 'worst cm': Math.round(100 * wide),
      'height off cm': Math.round((100 * high) / Math.max(1, dives)), 'flat too early ms': Math.round((1000 * flat * h) / Math.max(1, dives)) })
  }
  console.table(table)
  if (odd.length) console.log('Gloves far from the ball:\n' + odd.join('\n'))
} else {
  const table: Record<string, number>[] = []
  for (const level of [0, 1, 2]) {
    let goals = 0, shots = 0, target = 0, saves = 0, headers = 0, longest = 0
    let passes = 0, completed = 0, offsides = 0, fouls = 0, corners = 0, posts = 0, turnovers = 0
    let throwIns = 0, goalKicks = 0
    const count = 24
    for (let k = 0; k < count; k++) {
      const m = new Match(4, level, '4-3-3', false, false, k * 0.73 + 0.1)
      m.auto = true
      m.scenes = true
      let run = 0, had = -1, was = ''
      for (let i = 0; i < 60 * 700 && m.phase !== 'full'; i++) {
        if (m.phase === 'interval') m.secondHalf()
        // Without this a match would end with its first goal.
        if (m.phase === 'goal' && m.timer > 1) m.resumeGoal()
        m.tick(h, neutral)
        if (m.phase === 'restart' && was !== 'restart') {
          if (m.restart === 'Throw-in') throwIns++
          if (m.restart === 'Goal kick') goalKicks++
        }
        was = m.phase
        if (m.tickSounds.includes('header')) { headers++; longest = Math.max(longest, ++run) }
        if (m.owner >= 0 || m.phase !== 'play' || m.ball.p.y < 0.2) run = 0
        if (m.tickSounds.includes('post')) posts++
        if (m.phase !== 'play') had = -1
        else if (m.owner >= 0) {
          const team = m.players[m.owner].team
          if (had >= 0 && had !== team) turnovers++
          had = team
        }
        m.tickSounds.length = 0
      }
      for (const s of m.stats) { goals += s.goals; shots += s.shots; target += s.target; saves += s.saves
        passes += s.passes; completed += s.completed; offsides += s.offsides; fouls += s.fouls; corners += s.corners }
    }
    table.push({ level, matches: count, 'goals a match': +(goals / count).toFixed(2), 'shots a match': +(shots / count).toFixed(1),
      'on target %': Math.round((100 * target) / shots), 'saves a match': +(saves / count).toFixed(1), headers, 'headers in a row': longest,
      'passes a match': Math.round(passes / count), 'pass %': Math.round((100 * completed) / Math.max(1, passes)), 'lost in play': +(turnovers / count).toFixed(1),
      'offsides': +(offsides / count).toFixed(1), 'fouls': +(fouls / count).toFixed(1), 'corners': +(corners / count).toFixed(1), 'throw-ins': +(throwIns / count).toFixed(1), 'goal kicks': +(goalKicks / count).toFixed(1),
      'off the frame': +(posts / count).toFixed(2) })
  }
  console.table(table)
}

import { teams } from './clubs'

export type Score = [number, number]
export type Season = {
  club: number
  minutes: number
  difficulty: number
  seed: number
  results: Score[][]
}
export const rounds = teams.length - 1
export const lengths = [2, 4, 6, 10, 90]
export const levels = ['Rookie', 'Regular', 'Pro']
export const seasonKey = '92.league.v1'
export const honoursKey = '92.honours.v1'

// Best title per club. Zero is unearned, 1–3 are Rookie through Pro.
export function readHonours(raw: string | null): number[] {
  let saved: unknown
  try { saved = JSON.parse(raw ?? '[]') } catch { saved = [] }
  return teams.map((_, i) => {
    const value = Array.isArray(saved) ? saved[i] : 0
    return Number.isInteger(value) && value > 0 && value <= levels.length ? value : 0
  })
}

export function awardTitle(honours: number[], season: Season) {
  if (season.results.length !== rounds || rank(season) !== 1) return
  honours[season.club] = Math.max(honours[season.club], season.difficulty + 1)
}

// The last club is fixed. The other five rotate around the schedule,
// alternating the home side so every club has two or three home matches.
export function fixtures(season: Season, round: number): [number, number][] {
  const rotating = (offset: number) => (round + offset + rounds + season.seed % rounds) % rounds
  const games: [number, number][] = []
  for (let i = 0; i < teams.length / 2; i++) {
    const a = rotating(i)
    const b = i === 0 ? rounds : rotating(-i)
    games.push((i === 0 ? round : i) % 2 === 0 ? [a, b] : [b, a])
  }
  return games
}

export function userFixture(season: Season, round = season.results.length) {
  if (round >= rounds) return undefined
  return fixtures(season, round).find(pair => pair.includes(season.club))!
}

// Keep the other two fixtures deterministic across reloads and retries.
function otherScore(seed: number): Score {
  let s = seed
  const goals = (home: boolean) => {
    let count = 0
    for (let i = 0; i < 6; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      if (s / 4294967296 < (home ? 0.245 : 0.21)) count++
    }
    return count
  }
  return [goals(true), goals(false)]
}

export function finishRound(season: Season, round: number, goals: Score): Season {
  if (season.results.length !== round || round >= rounds) return season
  const scores = fixtures(season, round).map(([home, away], i): Score => {
    if (home === season.club) return goals
    if (away === season.club) return [goals[1], goals[0]]
    return otherScore(season.seed ^ Math.imul(round * 3 + i + 1, 0x9e3779b1))
  })
  return { ...season, results: [...season.results, scores] }
}

export function standings(season: Season) {
  const rows = teams.map((_, club) => ({
    club, position: 1, wins: 0, draws: 0, losses: 0, goals: 0, difference: 0, points: 0,
  }))
  season.results.forEach((scores, round) => {
    fixtures(season, round).forEach((pair, i) => {
      pair.forEach((club, side) => {
        const row = rows[club]
        const goals = scores[i][side]
        const margin = goals - scores[i][1 - side]
        row.goals += goals
        row.difference += margin
        if (margin > 0) row.wins++
        else if (margin === 0) row.draws++
        else row.losses++
        row.points = 3 * row.wins + row.draws
      })
    })
  })
  const compare = (a: typeof rows[number], b: typeof rows[number]) =>
    b.points - a.points || b.difference - a.difference || b.goals - a.goals
  rows.sort(compare)
  for (let i = 1; i < rows.length; i++)
    rows[i].position = compare(rows[i-1], rows[i]) ? i + 1 : rows[i-1].position
  return rows
}

export function rank(season: Season) {
  return standings(season).find(row => row.club === season.club)!.position
}

export function clubForm(season: Season, club: number): ('W' | 'D' | 'L')[] {
  const form: ('W' | 'D' | 'L')[] = []
  season.results.forEach((scores, round) => {
    const games = fixtures(season, round)
    const idx = games.findIndex((pair) => pair.includes(club))
    if (idx < 0) return
    const side = games[idx][1] === club ? 1 : 0
    const diff = scores[idx][side] - scores[idx][1 - side]
    form.push(diff > 0 ? 'W' : diff < 0 ? 'L' : 'D')
  })
  return form
}

export function titleStake(season: Season): string {
  const week = season.results.length
  if (!week) return 'Everyone plays everyone once'
  const table = standings(season)
  const me = table.find((r) => r.club === season.club)!
  const leader = table[0]
  const runnerUp = table.find((r) => r.club !== me.club)!
  const left = rounds - week
  const ord = (n: number) => n + (['', 'st', 'nd', 'rd'][n] ?? 'th')
  const pt = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`
  const tieReason = leader.difference > me.difference ? 'goal difference' : 'goals scored'
  if (left === 0) {
    if (me.position === 1) {
      return `${pt(me.points)} from ${me.wins} won, ${me.draws} drawn, ${me.losses} lost`
    }
    const gap = leader.points - me.points
    if (gap === 0) {
      return `Level on ${pt(me.points)}, behind on ${tieReason}`
    }
    return `${pt(me.points)}, ${gap} behind ${teams[leader.club].name}`
  }
  const matchWord = left === 1 ? 'match' : 'matches'
  if (me.position === 1) {
    const lead = me.points - runnerUp.points
    if (lead > 0) return `Leading by ${pt(lead)}, ${left} ${matchWord} left`
    if (me.difference > runnerUp.difference || me.goals > runnerUp.goals) {
      return `Top on ${me.difference > runnerUp.difference ? 'goal difference' : 'goals scored'}, ${left} ${matchWord} left`
    }
    return `Joint first, ${left} ${matchWord} left`
  }
  const gap = leader.points - me.points
  if (gap === 0) {
    return `Level with the leaders, behind on ${tieReason}`
  }
  if (gap <= left * 3) {
    return `${pt(gap)} off the top, ${left} ${matchWord} left`
  }
  return `Chasing ${ord(Math.max(2, me.position - 1))} place, ${left} ${matchWord} left`
}

export function readSeason(raw: string | null): Season | undefined {
  if (!raw) return
  try {
    const s = JSON.parse(raw)
    if (!s || !Number.isInteger(s.club) || !teams[s.club] ||
      !lengths.includes(s.minutes) || !Number.isInteger(s.difficulty) || !levels[s.difficulty] ||
      !Number.isSafeInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff ||
      !Array.isArray(s.results) || s.results.length > rounds) return
    for (const round of s.results) {
      if (!Array.isArray(round) || round.length !== teams.length / 2) return
      for (const score of round) {
        if (!Array.isArray(score) || score.length !== 2 ||
          !score.every(x => Number.isSafeInteger(x) && x >= 0 && x <= 9999)) return
      }
    }
    return s
  } catch {
    return
  }
}

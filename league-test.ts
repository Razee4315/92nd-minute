import assert from 'node:assert/strict'
import { teams } from './src/clubs'
import {
  awardTitle, fixtures, finishRound, readHonours, readSeason, rank, rounds, standings, userFixture, type Season,
} from './src/league'

const initial: Season = { club: 0, minutes: 2, difficulty: 1, seed: 0, results: [] }
const honours = readHonours('{"broken":')
assert.deepEqual(readHonours('[4,3,2,1,null,"3"]'), [0,3,2,1,0,0])
assert.ok(standings(initial).every(team => team.position === 1))
awardTitle(honours, initial)
assert.ok(honours.every(n => !n))
for (const seed of [0, 1, 2, 3, 4, 0xffffffff]) {
  for (const club of teams.keys()) {
    let season = { ...initial, seed, club }
    const seen = new Set<string>()
    let homes = 0
    for (let round = 0; round < rounds; round++) {
      const pairs = fixtures(season, round)
      assert.equal(new Set(pairs.flat()).size, teams.length)
      pairs.forEach(pair => seen.add([...pair].sort().join(':')))
      const [home, away] = userFixture(season)!
      assert.ok(home === club || away === club)
      homes += Number(home === club)
      const next = finishRound(season, round, [4, 1])
      assert.deepEqual(next, finishRound(season, round, [4, 1]))
      assert.equal(next, finishRound(next, round, [5, 5]), 'replay should not duplicate results')
      assert.equal(season.results.length, round)
      assert.deepEqual(readSeason(JSON.stringify(next)), next)
      season = next
      const rows = standings(season)
      assert.equal(rows.reduce((sum, r) => sum + r.difference, 0), 0)
      assert.equal(rows.reduce((sum, r) => sum + r.wins - r.losses, 0), 0)
      for (const row of rows) assert.equal(row.wins + row.draws + row.losses, round + 1)
      const me = rows.find(r => r.club === club)!
      assert.equal(me.points, 3 * (round + 1))
      assert.equal(me.difference, 3 * (round + 1))
    }
    assert.equal(seen.size, 15)
    assert.ok(homes === 2 || homes === 3)
    assert.equal(rank(season), 1)
    awardTitle(honours, {...season, difficulty: 2})
    awardTitle(honours, season)
    assert.equal(honours[club], 3)
    assert.equal(userFixture(season), undefined)
    assert.equal(finishRound(season, rounds, [1, 0]), season)
  }
}
for (const raw of [null, '', 'null', '{', '{}', '[1,2]', ...[
  {seed: 2.5}, {club: 6}, {minutes: 5}, {difficulty: 3}, {results: [[]]},
  {results: [[[1,0],[2,1],[-1,1]]]}, {results: [[[1,0],[1,1],['4',2]]]},
].map(bad => JSON.stringify({...initial, ...bad}))]) {
  assert.equal(readSeason(raw), undefined)
}
console.log('League calendar, score orientation, points, replay safety and storage passed')

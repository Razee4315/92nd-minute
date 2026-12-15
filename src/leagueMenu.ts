import { teams } from './clubs'
import { crest } from './crests'
import {
  awardTitle, finishRound, fixtures, honoursKey, lengths, levels, rank, readHonours, readSeason, rounds, seasonKey,
  standings, userFixture, type Season,
} from './league'

export const cup = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v4q0 8-6 8T6 7zM6 5H2q0 6 5 6m11-6h4q0 6-5 6m-5 4v5m-5 1h10"/></svg>'

export const leaguePanel = `<section id="league" aria-labelledby="leagueTitle" hidden>
  <div id="leagueBrief">
    <h1 id="leagueTitle">Night league<span id="leagueCup" aria-hidden="true">${cup}</span></h1>
    <p id="leagueStatus"></p>
    <div id="leagueSetup">
      <div id="leagueClubs" role="group" aria-label="Choose your club">
        ${teams.map((t, i) => `<button data-club="${i}" aria-label="${t.name}">${crest(i)}<span>${t.code}</span></button>`).join('')}
      </div>
      <div id="leagueOptions">
        <label>Match length<select id="leagueLength">${lengths.map(n => `<option value="${n}">${n} minutes</option>`).join('')}</select></label>
        <label>Difficulty<select id="leagueLevel">${levels.map((n,i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      </div>
    </div>
    <div id="rounds" hidden></div>
    <button class="primary" id="leagueAction"></button>
    <div id="leagueFooter"><span id="saveState" role="status"></span><button id="leagueReset">New season</button></div>
  </div>
  <div id="leagueBoard">
    <table><caption>League table<span id="honours" title="Clubs you have led to a league title">${cup}<span></span></span></caption>
      <thead><tr><th scope="col">Club</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead>
      <tbody></tbody>
    </table>
    <p id="otherScores"></p>
  </div>
</section>`

type Fixture = ReturnType<typeof import('./fixture').fixture>
const ordinal = (n: number) => n + (['', 'st', 'nd', 'rd'][n] ?? 'th')

export function leagueMenu(root: HTMLElement, setup: Fixture, open: (page: number) => void) {
  const el = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  const select = (id: string) => el(id) as HTMLSelectElement
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('#leagueClubs button'))
  let season: Season | undefined
  let honours = readHonours(null)
  let saved = true
  try {
    season = readSeason(localStorage.getItem(seasonKey))
    honours = readHonours(localStorage.getItem(honoursKey))
  } catch { saved = false }
  if (season) awardTitle(honours, season)
  let club = season?.club ?? 0
  let choosing = !season
  let activeRound = -1

  function save() {
    try {
      localStorage.setItem(seasonKey, JSON.stringify(season))
      localStorage.setItem(honoursKey, JSON.stringify(honours))
      saved = true
    } catch { saved = false }
    updateLink()
  }

  function updateLink() {
    el('leagueTag').textContent = !season ? '5 matches'
      : season.results.length === rounds ? ordinal(rank(season)) + ' place'
      : `Week ${season.results.length + 1}/${rounds}`
  }

  function render() {
    const draft = choosing || !season
    const s = draft ? { club, results: [], minutes: +select('leagueLength').value,
      difficulty: +select('leagueLevel').value, seed: 0 } : season!
    const week = s.results.length
    const done = week === rounds
    el('leagueSetup').hidden = !draft
    el('rounds').hidden = draft
    el('leagueReset').hidden = !season || (done && !draft)
    el('leagueReset').textContent = draft ? 'Cancel' : 'New season'
    el('saveState').textContent = !saved ? 'Storage unavailable. This session only.'
      : draft && season ? 'Starting replaces your season.' : draft ? 'Results save on this device.' : 'Season saved on this device.'
    const team = teams[s.club]
    const title = honours[s.club]
    const progress = title ? 'Best title · ' + levels[title-1] : 'Play every club once.'
    el('leagueStatus').textContent = draft ? team.name + ' · ' + progress
      : done ? (rank(s) === 1 ? team.name + ' · Champions!' : team.name + ' · ' + ordinal(rank(s)) + ' place')
      : `Week ${week + 1} of ${rounds} · ${s.minutes} min · ${levels[s.difficulty]}`
    el('leagueAction').textContent = draft ? 'Start season' : done ? 'New season' : 'Set formation'
    el('league').classList.toggle('champions', done && rank(s) === 1)
    el('honours').querySelector('span')!.textContent = `${honours.filter(Boolean).length}/${teams.length} clubs`
    buttons.forEach((b,i) => {
      b.setAttribute('aria-pressed', String(i === s.club))
      b.classList.toggle('winner', !!honours[i])
      b.setAttribute('aria-label', teams[i].name + (honours[i] ? ' · ' + levels[honours[i]-1] + ' champions' : ''))
    })
    if (!draft) {
      el('rounds').innerHTML = Array.from({length: rounds}, (_, i) => {
        const pair = userFixture(s, i)!
        const away = +(pair[1] === s.club)
        const opponent = pair[1 - away]
        const score = s.results[i]?.[fixtures(s, i).findIndex(game => game.includes(s.club))]
        const result = score ? score[away] + ' – ' + score[1 - away] : i === week ? 'Next' : ''
        return `<div ${i === week ? 'aria-current="step"' : ''}><small>${away ? 'Away' : 'Home'}</small>${crest(opponent)}${teams[opponent].name}<b>${result}</b></div>`
      }).join('')
    }
    el('leagueBoard').querySelector('tbody')!.innerHTML = standings(s).map(row => `<tr ${row.club === s.club ? 'class="mine"' : ''}>
      <th scope="row"><div><small>${week ? row.position : '–'}</small>${crest(row.club)}${teams[row.club].name}</div></th>
      <td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td><td>${row.difference > 0 ? '+' : ''}${row.difference}</td><td>${row.points}</td></tr>`).join('')
    el('otherScores').textContent = week ? fixtures(s,week-1).map(([a,b],i) => {
      const [x,y] = s.results[week-1][i]
      return `${teams[a].code} ${x}–${y} ${teams[b].code}`
    }).join('   ·   ') : 'Win 3 pts · Draw 1 pt · Ties go to goal difference, then goals scored.'
  }

  buttons.forEach((button, i) => {
    button.onclick = () => {
      club = i
      render()
    }
  })
  el('leagueReset').onclick = () => {
    choosing = !choosing
    render()
  }
  el('leagueAction').onclick = () => {
    if (choosing || !season) {
      season = { club, minutes: +select('leagueLength').value, difficulty: +select('leagueLevel').value,
        seed: crypto.getRandomValues(new Uint32Array(1))[0], results: [] }
      choosing = false
      save()
    }
    const next = userFixture(season)
    if (!next) {
      choosing = true
      render()
      return
    }
    activeRound = season.results.length
    setup.choose(next[0], next[1], next[0] === season.club ? 0 : 1)
    open(2)
  }
  updateLink()
  return {
    enter() {
      activeRound = -1
      choosing = !season
      render()
    },
    leave() { activeRound = -1 },
    get current() { return activeRound >= 0 ? season : undefined },
    finish(forGoals: number, against: number) {
      if (activeRound < 0 || !season) return
      season = finishRound(season, activeRound, [forGoals, against])
      awardTitle(honours, season)
      save()
      return season.results.length === rounds && rank(season) === 1
        ? 'League champions' : ordinal(rank(season)) + ' in the league'
    },
  }
}

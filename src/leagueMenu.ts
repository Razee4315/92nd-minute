import { teams } from './clubs'
import { crest } from './crests'
import {
  awardTitle, clubForm, finishRound, fixtures, honoursKey, lengths, levels, rank, readHonours,
  readSeason, rounds, seasonKey, standings, titleStake, userFixture, type Season,
} from './league'

export const cup = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v4q0 8-6 8T6 7zM6 5H2q0 6 5 6m11-6h4q0 6-5 6m-5 4v5m-5 1h10"/></svg>'
const chevronDown = '<svg class="selectChevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>'

export const leaguePanel = `<section id="league" aria-labelledby="leagueTitle" hidden>
  <div id="leagueBrief">
    <h1 id="leagueTitle">Night league<span id="leagueCup" aria-hidden="true">${cup}</span></h1>
    <div id="leagueHeaderRow">
      <span id="leagueMatchday" hidden></span>
      <p id="leagueStatus"></p>
    </div>
    <p id="leagueStake"></p>
    <div id="leagueSetup">
      <div id="leagueClubs" role="group" aria-label="Choose your club">
        ${teams.map((t, i) => `<button type="button" data-club="${i}" style="--club-primary:${t.primary};--club-secondary:${t.secondary}" aria-label="${t.name}">${crest(i)}<span>${t.code}</span></button>`).join('')}
      </div>
      <div id="leagueOptions">
        <label class="settingCard"><span>Match length</span><select id="leagueLength">${lengths.map(n => `<option value="${n}">${n} minutes</option>`).join('')}</select>${chevronDown}</label>
        <label class="settingCard"><span>Difficulty</span><select id="leagueLevel">${levels.map((n, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${n}</option>`).join('')}</select>${chevronDown}</label>
      </div>
    </div>
    <div id="rounds" hidden></div>
    <button type="button" class="primary" id="leagueAction"></button>
    <div id="leagueFooter"><span id="saveState" role="status"></span><button type="button" id="leagueReset">New season</button></div>
  </div>
  <div id="leagueBoard">
    <table><caption><div class="tableHead"><span class="tableTitle">League table</span><span id="honours" title="Clubs you have led to a league title">${cup}<span></span></span></div></caption>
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

  function updateNightBug() {
    const bug = root.querySelector<HTMLElement>('#nightBug')
    if (!bug) return
    if (season && season.results.length < rounds) {
      const next = userFixture(season)!
      const home = teams[next[0]]
      const away = teams[next[1]]
      bug.innerHTML =
        `<div class="bugKicker"><i></i>Night League · Week ${season.results.length + 1}/${rounds}</div>` +
        `<div class="bugMatch">${crest(next[0])}<b>${home.code}</b><em>v</em><b>${away.code}</b>${crest(next[1])}</div>` +
        `<div class="bugVenue">${home.ground} · ${levels[season.difficulty]}</div>`
    } else if (season && season.results.length === rounds) {
      const pos = rank(season)
      const t = teams[season.club]
      const won = honours.filter(Boolean).length
      bug.innerHTML =
        `<div class="bugKicker"><i></i>Night League · ${pos === 1 ? 'Champions' : ordinal(pos) + ' place'}</div>` +
        `<div class="bugMatch">${crest(season.club)}<b>${t.name}</b></div>` +
        `<div class="bugVenue">Honours · ${won}/${teams.length} clubs</div>`
    } else {
      const [homeId, awayId] = setup.pair
      const home = teams[homeId]
      const away = teams[awayId]
      bug.innerHTML =
        `<div class="bugKicker"><i></i>Featured Fixture</div>` +
        `<div class="bugMatch">${crest(homeId)}<b>${home.code}</b><em>v</em><b>${away.code}</b>${crest(awayId)}</div>` +
        `<div class="bugVenue">${home.ground} · Floodlit 11v11</div>`
    }
  }

  function updateLink() {
    el('leagueTag').textContent = !season ? '5 matches'
      : season.results.length === rounds ? ordinal(rank(season)) + ' place'
      : `Week ${season.results.length + 1}/${rounds}`
    updateNightBug()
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
    const progress = title ? 'Best title · ' + levels[title - 1] : 'Play every club once.'
    const matchday = el('leagueMatchday')
    matchday.hidden = draft
    matchday.textContent = done ? 'Final' : `MD ${week + 1}/${rounds}`
    el('leagueStatus').textContent = draft ? team.name + ' · ' + progress
      : done ? (rank(s) === 1 ? team.name + ' · Champions!' : team.name + ' · ' + ordinal(rank(s)) + ' place')
      : `Week ${week + 1} of ${rounds} · ${s.minutes} min · ${levels[s.difficulty]}`
    el('leagueStake').textContent = draft ? `${team.ground} · ${team.tagline}` : titleStake(s)
    el('leagueAction').textContent = draft ? 'Start season' : done ? 'New season' : 'Set formation'
    el('league').classList.toggle('champions', done && rank(s) === 1)
    el('honours').querySelector('span')!.textContent = `${honours.filter(Boolean).length}/${teams.length} clubs`
    buttons.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === s.club))
      b.classList.toggle('winner', !!honours[i])
      b.setAttribute('aria-label', teams[i].name + (honours[i] ? ' · ' + levels[honours[i] - 1] + ' champions' : ''))
    })
    if (!draft) {
      el('rounds').innerHTML = Array.from({ length: rounds }, (_, i) => {
        const pair = userFixture(s, i)!
        const away = +(pair[1] === s.club)
        const opponent = pair[1 - away]
        const score = s.results[i]?.[fixtures(s, i).findIndex(game => game.includes(s.club))]
        let badge: string
        if (score) {
          const mine = score[away]
          const theirs = score[1 - away]
          const cls = mine > theirs ? 'res-w' : mine < theirs ? 'res-l' : 'res-d'
          const code = mine > theirs ? 'W' : mine < theirs ? 'L' : 'D'
          badge = `<b class="resBadge ${cls}"><i>${code}</i>${mine} – ${theirs}</b>`
        } else if (i === week) {
          badge = '<b class="resBadge res-next">Next</b>'
        } else {
          badge = `<b class="resBadge res-tbd">MD${i + 1}</b>`
        }
        return `<div ${i === week ? 'aria-current="step"' : ''}><small>${away ? 'Away' : 'Home'}</small>${crest(opponent)}<span class="oppName">${teams[opponent].name}</span>${badge}</div>`
      }).join('')
    }
    el('leagueBoard').querySelector('tbody')!.innerHTML = standings(s).map((row, idx) => {
      const form = week
        ? `<span class="formGuide" aria-hidden="true">${clubForm(s, row.club).map(r => `<i class="f-${r.toLowerCase()}">${r}</i>`).join('')}</span>`
        : ''
      const rowClasses = [row.club === s.club ? 'mine' : '', week && idx === 0 ? 'leader' : '']
        .filter(Boolean)
        .join(' ')
      return `<tr${rowClasses ? ` class="${rowClasses}"` : ''}>
      <th scope="row"><div><small class="pos${week && row.position === 1 ? ' pos1' : ''}">${week ? row.position : '–'}</small>${crest(row.club)}<span class="clubLabel">${teams[row.club].name}</span>${form}</div></th>
      <td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td><td>${row.difference > 0 ? '+' : ''}${row.difference}</td><td>${row.points}</td></tr>`
    }).join('')
    el('otherScores').textContent = week ? fixtures(s, week - 1).map(([a, b], i) => {
      const [x, y] = s.results[week - 1][i]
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
  setup.onChange(updateNightBug)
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

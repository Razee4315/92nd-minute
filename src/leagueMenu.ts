import { teams } from './clubs'
import { crest } from './crests'
import {
  awardTitle, clubForm, finishRound, fixtures, honoursKey, lengths, levels, rank, readHonours,
  readSeason, rounds, seasonKey, standings, titleStake, userFixture, type Season,
} from './league'
import { leagueWeather, type Weather } from './weather'

const arrow = (d: string) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`
const stepper = (label: string, id: string, options: string) =>
  `<label class="stepper"><span>${label}</span><i data-step="-1" aria-hidden="true">${arrow('M15 5l-7 7 7 7')}</i><select id="${id}">${options}</select><i data-step="1" aria-hidden="true">${arrow('M9 5l7 7-7 7')}</i></label>`

export const leaguePanel = `<section id="league" aria-labelledby="leagueTitle" hidden>
  <div id="leagueBrief">
    <img id="leagueCup" src="./ui/trophy.webp" alt="" width="500" height="620" decoding="async">
    <h1 id="leagueTitle">Valley league</h1>
    <p id="leagueStatus"></p>
    <p id="leagueStake"></p>
    <div id="leagueSetup">
      <div id="leagueClubs" role="group" aria-label="Choose your club">
        ${teams.map((t, i) => `<button type="button" data-club="${i}" style="--club-primary:${t.primary};--club-secondary:${t.secondary};--club-ink:${t.ink}" aria-label="${t.name}">${crest(i)}<span>${t.name}</span></button>`).join('')}
      </div>
      <div id="leagueOptions">
        ${stepper('Length', 'leagueLength', lengths.map(n => `<option value="${n}">${n} minutes</option>`).join(''))}
        ${stepper('Difficulty', 'leagueLevel', levels.map((n, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${n}</option>`).join(''))}
      </div>
    </div>
    <div id="rounds" hidden></div>
    <button type="button" class="primary" id="leagueAction"></button>
    <div id="leagueFooter"><span id="saveState" role="status"></span><button type="button" id="leagueReset">New season</button></div>
  </div>
  <div id="leagueBoard">
    <table><caption><div class="tableHead"><span>Table</span><span id="honours"><b></b> won</span></div></caption>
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
    el('leagueTag').textContent = !season ? 'Five matches, one cup'
      : season.results.length < rounds ? `Match ${season.results.length + 1} of ${rounds}`
      : rank(season) === 1 ? 'Champions' : 'Finished ' + ordinal(rank(season))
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
    el('saveState').textContent = !saved ? 'This browser blocks saving. Results last until you close it.'
      : draft && season ? 'Starting again replaces this season.' : 'Saved on this device.'
    const team = teams[s.club]
    const title = honours[s.club]
    el('leagueStatus').textContent = draft ? 'Play the other five clubs once each. Most points wins the cup.'
      : done ? (rank(s) === 1 ? team.name + ' are champions' : team.name + ' finished ' + ordinal(rank(s)))
      : `Match ${week + 1} of ${rounds}, ${s.minutes} minutes, ${levels[s.difficulty]}` +
        { sunny: '', rain: ', rain', snow: ', snow' }[leagueWeather(s.seed, week)]
    el('leagueStake').textContent = draft
      ? team.name + (title ? '. Best title: ' + levels[title - 1] : ', ' + team.tagline.replace(/^The/, 'the')) : titleStake(s)
    el('leagueAction').textContent = draft ? 'Start season' : done ? 'New season' : 'Set formation'
    el('league').classList.toggle('champions', done && rank(s) === 1)
    el('honours').querySelector('b')!.textContent = `${honours.filter(Boolean).length} of ${teams.length} titles`
    buttons.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === s.club))
      b.classList.toggle('winner', !!honours[i])
      b.setAttribute('aria-label', teams[i].name + (honours[i] ? ', ' + levels[honours[i] - 1] + ' champions' : ''))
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
          badge = '<b class="resBadge res-tbd"></b>'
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
    }).join(',  ') : 'Three points for a win, one for a draw. Goal difference splits ties.'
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
    get weather(): Weather { return season && activeRound >= 0 ? leagueWeather(season.seed, activeRound) : 'sunny' },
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

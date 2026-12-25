import { teams } from './clubs'
import { crest } from './crests'
import {
  awardTitle, clubForm, finishRound, fixtures, honoursKey, levels, rank, readHonours,
  readSeason, rounds, seasonKey, standings, titleStake, userFixture, type Season,
} from './league'
import { chip, lengthSetting, levelSetting, setting } from './setting'
import { leagueWeather, type Weather } from './weather'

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
        ${chip('Length', 'leagueLength', '4')}
        ${chip('Difficulty', 'leagueLevel', '1')}
      </div>
    </div>
    <div id="rounds" hidden></div>
    <div id="leagueGo"><button type="button" class="primary" id="leagueAction"></button><button type="button" id="leagueShape">Formation</button></div>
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

export function leagueMenu(root: HTMLElement, setup: Fixture, open: (page: number) => void,
  match: Record<'duration' | 'difficulty', { value: string }>) {
  const el = (id: string) => root.querySelector<HTMLElement>('#' + id)!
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
  const length = setting(root, 'leagueLength', { ...lengthSetting, title: 'How long is each match?' })
  const level = setting(root, 'leagueLevel', levelSetting)

  function save() {
    try {
      localStorage.setItem(seasonKey, JSON.stringify(season))
      localStorage.setItem(honoursKey, JSON.stringify(honours))
      saved = true
    } catch { saved = false }
    updateLink()
  }

  function updateLink() {
    el('leagueTag').textContent = !season ? 'Win the cup'
      : season.results.length < rounds ? `Match ${season.results.length + 1} of ${rounds}`
      : rank(season) === 1 ? 'Champions' : 'Finished ' + ordinal(rank(season))
  }

  /** Who is next, where, and in what weather. */
  function nextMatch(s: Season) {
    const pair = userFixture(s)!
    const away = pair[1] === s.club
    return `Match ${s.results.length + 1} of ${rounds}, ` +
      (away ? 'away at ' : 'at home to ') + teams[pair[away ? 0 : 1]].name +
      { sunny: '', rain: ' in the rain', snow: ' in the snow' }[leagueWeather(s.seed, s.results.length)]
  }

  function render() {
    const draft = choosing || !season
    const s = draft ? { club, results: [], minutes: +length.value,
      difficulty: +level.value, seed: 0 } : season!
    const week = s.results.length
    const done = week === rounds
    // Nothing has been played yet, so there is no table to read: one question, and the cup in full view.
    el('league').classList.toggle('draft', draft)
    el('leagueBoard').hidden = draft
    el('leagueSetup').hidden = !draft
    el('rounds').hidden = draft
    el('leagueReset').hidden = !season || (done && !draft)
    el('leagueReset').textContent = draft ? 'Cancel' : 'New season'
    el('saveState').textContent = !saved ? 'This browser blocks saving. Results last until you close it.'
      : draft ? (season ? 'Starting again replaces this season.' : '') : `${s.minutes} minutes, ${levels[s.difficulty]}`
    const team = teams[s.club]
    const title = honours[s.club]
    el('leagueStatus').textContent = draft ? 'Choose your club and take on the other five. Most points wins the cup.'
      : done ? (rank(s) === 1 ? team.name + ' are champions' : team.name + ' finished ' + ordinal(rank(s)))
      : nextMatch(s)
    el('leagueStake').textContent = draft
      ? title ? team.name + '. Best title: ' + levels[title - 1] : '' : titleStake(s)
    el('leagueAction').textContent = draft ? 'Start season' : done ? 'New season' : 'Play match'
    el('leagueShape').hidden = draft || done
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
  /** A new season starts from the length and difficulty he played last. */
  function freshDraft() {
    length.set(String(season?.minutes ?? match.duration.value))
    level.set(String(season?.difficulty ?? match.difficulty.value))
  }
  el('leagueReset').onclick = () => {
    choosing = !choosing
    if (choosing) freshDraft()
    render()
  }
  /** The two clubs and their ground take their places for the next match. */
  function takeRound() {
    const next = userFixture(season!)!
    activeRound = season!.results.length
    setup.choose(next[0], next[1], next[0] === season!.club ? 0 : 1)
  }
  el('leagueAction').onclick = () => {
    if (choosing || !season) {
      season = { club, minutes: +length.value, difficulty: +level.value,
        seed: crypto.getRandomValues(new Uint32Array(1))[0], results: [] }
      choosing = false
      save()
      // The five matches first: he sees whom he plays before anything starts.
      render()
      el('leagueAction').focus({ preventScroll: true })
      return
    }
    if (!userFixture(season)) {
      choosing = true
      freshDraft()
      render()
      return
    }
    takeRound()
    el('start').click()
  }
  el('leagueShape').onclick = () => {
    takeRound()
    open(2)
  }
  updateLink()
  return {
    enter() {
      activeRound = -1
      choosing = !season
      if (!season) freshDraft()
      render()
    },
    leave() { activeRound = -1 },
    get current() { return activeRound >= 0 ? season : undefined },
    /** The match about to be played, in a few words. */
    get next() { return season && activeRound >= 0 ? nextMatch(season) : '' },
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

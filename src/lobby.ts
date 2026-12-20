import { teams } from './clubs'
import { shirtSvg } from './crests'
import { cup, leagueMenu, leaguePanel } from './leagueMenu'
import { formations, numbers, type Shape } from './match'

const path = (d: string) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'
const next = path('M8 4l8 8-8 8')
const prev = path('M16 4l-8 8 8 8')
const chevronDown =
  '<svg class="selectChevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>'
const match = path('M2 5h20v14H2z M12 5v14M2 9h3v6H2m20 0h-3V9h3M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0')
const pad = path(
  'M7 5h10q3 0 4 6l1 6q-1 5-6-1H8q-5 6-6 1l1-6q1-6 4-6z M6 11h4m-2-2v4m7-1h.1m2.8-2h.1',
)
const arrow = path('M3 12h17M13 5l7 7-7 7')
const shot = path('M9 15a6 6 0 1 1 12 0 6 6 0 1 1-12 0M15 12l3 2-1 3h-4l-1-3zM2 6h10M4 10h3M2 14h3')
const steps = path('M3 7l5 5-5 5M10 7l5 5-5 5M17 7l5 5-5 5')
const film = path('M3 4h18v16H3zM10 9l5 3-5 3zM6 4v16m12-16v16M3 9h3m12 0h3M3 15h3m12 0h3')
const full = path('M4 9V4h5M15 4h5v5m0 6v5h-5m-6 0H4v-5')
const shapes = Object.keys(formations) as Shape[]
const styles = ['Wide attack', 'Two strikers', 'Midfield control']
const roleLabels: Record<Shape, string[]> = {
  '4-3-3': ['GK', 'LB', 'CB', 'CB', 'RB', 'CM', 'DM', 'CM', 'LW', 'ST', 'RW'],
  '4-4-2': ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST'],
  '3-5-2': ['GK', 'CB', 'CB', 'CB', 'LWB', 'CM', 'DM', 'CM', 'RWB', 'ST', 'ST'],
}
function diagram(shape: Shape) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 60 44">' +
    formations[shape]
      .map(([x, z]) => `<circle cx="${4 + x}" cy="${22 + 0.69 * z}" r="2.3"/>`)
      .join('') +
    '</svg>'
  )
}
export const menuTools = `<button id="help" aria-label="Controls and settings">${pad}<span>Controls</span></button>
<button id="expand" aria-label="Full screen">${full}</button>`
export const lobby = `
<section id="lobby">
  <section id="landing" aria-labelledby="matchTitle">
    <div class="lobbyEyebrow" aria-hidden="true"><i class="triad"></i><span>Floodlit Edition</span><b>Season 92</b></div>
    <h1 id="matchTitle">Match Night</h1>
    <div id="matchModes">
      <button id="playMatch" class="primary">${match}<span class="modeCopy"><b>Play match</b><small class="modeSub">11v11 Exhibition · Custom Clubs &amp; Tactics</small></span>${arrow}</button>
      <button id="playLeague"><span class="cupWell" aria-hidden="true">${cup}</span><span class="modeCopy"><b>Night league</b><small class="modeSub">5-round floodlit championship</small></span><small id="leagueTag"></small>${next}</button>
      <a href="?kick">${shot}<span class="modeCopy"><b>Free kicks</b><small class="modeSub">Set-piece precision</small></span>${next}</a>
      <a href="?break">${steps}<span class="modeCopy"><b>Counterattack</b><small class="modeSub">3v2 fast break</small></span>${next}</a>
      <a href="?film">${film}<span class="modeCopy"><b>Match film</b><small class="modeSub">Madrid 2017 · 3D replay</small></span>${next}</a>
    </div>
    <aside id="nightBug" aria-hidden="true"></aside>
  </section>
  ${leaguePanel}
  <section id="teams" hidden aria-labelledby="teamsTitle">
    <h1 id="teamsTitle">Choose teams</h1>
    <div id="choicesMatch">${['Home', 'Away']
      .map(
        (name, i) => `<div class="club">
      <div class="clubHead"><span class="clubBadgeGroup"><span class="clubRole">${name}</span><span class="clubStar" hidden aria-hidden="true">★</span></span><span class="clubKit" aria-hidden="true"></span></div>
      <div class="emblem"><button type="button" aria-label="Previous ${name.toLowerCase()} club">${prev}</button><span class="crest"></span><button type="button" aria-label="Next ${name.toLowerCase()} club">${next}</button></div>
      <label class="clubPicker"><strong></strong>${chevronDown}<select aria-label="${name} team" id="club${i}">${teams.map((t, j) => `<option value="${j}" ${i === j ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
      <p class="clubMeta"></p>
      <button type="button" id="side${i}" aria-label="Play as ${name}">${pad}<span>${name}</span></button>
    </div>`,
      )
      .join('<em class="vsBadge" aria-hidden="true">vs</em>')}</div>
    <div id="matchSettings">
      <label class="settingCard"><span>Match length</span><select id="duration">${[2, 4, 6, 10, 90].map((n) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} minutes</option>`).join('')}</select>${chevronDown}</label>
      <label class="settingCard"><span>Difficulty</span><select id="difficulty"><option value="0">Rookie</option><option selected value="1">Regular</option><option value="2">Pro</option></select>${chevronDown}</label>
      <label class="settingCard"><span>Ground</span><select id="ground"><option value="night">Match Night</option><option value="skardu">Skardu · Soil</option><option value="valley">Valley Park</option></select>${chevronDown}</label>
      <button type="button" id="next" class="primary">Formation ${arrow}</button>
    </div>
  </section>
  <section id="tactics" hidden aria-labelledby="shapeTitle">
    <div id="tacticalMenu">
      <h1 id="shapeTitle">Formation</h1>
      <div id="yourClub"></div>
      <div id="formations" role="group" aria-label="Formation">${shapes.map((shape, i) => `<button type="button" data-shape="${shape}">${diagram(shape)}<span>${shape}<small>${styles[i]}</small></span>${next}</button>`).join('')}</div>
      <button type="button" id="start" class="primary">Kick off ${arrow}</button>
    </div>
    <div id="tacticalBoard">
      <div id="plan"><svg viewBox="0 0 360 400" preserveAspectRatio="none" aria-hidden="true">
        <path class="goalNet" d="M150 1h60v6h-60z M150 393h60v6h-60z"/>
        <path d="M1 7h358v386H1z M1 200h358 M74 7v56h212V7 M74 393v-56h212v56 M130 7v22h100V7 M130 393v-22h100v22 M145 63q35 30 70 0 M145 337q35-30 70 0 M1 19a12 12 0 0 0 12-12 M347 7a12 12 0 0 0 12 12 M1 381a12 12 0 0 1 12 12 M347 393a12 12 0 0 1 12-12"/>
        <circle cx="180" cy="200" r="41"/>
        <circle class="spot" cx="180" cy="200" r="2.4"/>
        <circle class="spot" cx="180" cy="45" r="2.1"/>
        <circle class="spot" cx="180" cy="355" r="2.1"/>
      </svg><div class="attackDir" aria-hidden="true">Attacking ↑</div></div>
      <div id="tacticsHint"><span role="status"></span><button type="button" id="resetXI">Reset</button></div>
    </div>
  </section>
  <div id="loadPitch" hidden role="status"><progress max="100"></progress><span>Preparing the pitch</span></div>
</section>`
export const backButton = `<button id="back" hidden>${prev} Back</button>`

export function lobbyControls(
  root: HTMLElement,
  setup: ReturnType<typeof import('./fixture').fixture>,
  prepare: () => void,
) {
  const el = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  const ground = el('ground') as HTMLSelectElement
  try {
    const saved = localStorage.getItem('92.ground')
    if (saved === 'skardu' || saved === 'valley') ground.value = saved
  } catch { /* Use the stadium when storage is unavailable. */ }
  ground.onchange = () => {
    try { localStorage.setItem('92.ground', ground.value) } catch { /* Session only. */ }
  }
  const defaultOrder = () => numbers[0].map((_, i) => i)
  const orders = new Map<number, number[]>()
  const currentOrder = () => {
    const club = setup.kits[0]
    let list = orders.get(club)
    if (!list) {
      list = defaultOrder()
      orders.set(club, list)
    }
    return list
  }
  const plan = el('plan')
  let shape: Shape = '4-3-3',
    pick = -1,
    renderedClub = -1
  let page = 0
  const pages = ['landing', 'teams', 'tactics', 'league']
  const league = leagueMenu(root, setup, open)
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('#formations button'))
  const hint = el('tacticsHint').querySelector('span')!
  const shirts = defaultOrder().map((_, slot) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.disabled = slot === 0
    b.innerHTML =
      '<i class="shirtWrap" aria-hidden="true"></i><b></b><span></span><small class="roleTag" aria-hidden="true"></small>'
    b.onclick = () => {
      const order = currentOrder()
      if (pick === -1) pick = slot
      else {
        ;[order[pick], order[slot]] = [order[slot], order[pick]]
        pick = -1
      }
      update()
    }
    plan.appendChild(b)
    return b
  })
  function update() {
    const clubId = setup.kits[0]
    const team = setup.team
    const order = currentOrder()
    plan.style.setProperty('--club-primary', team.primary)
    plan.style.setProperty('--club-secondary', team.secondary)
    plan.style.setProperty('--number', clubId === 0 ? '#ffdd52' : setup.ink)
    plan.dataset.darkInk = String(clubId === 1 || clubId === 2)
    if (renderedClub !== clubId) {
      renderedClub = clubId
      shirts.forEach((b, slot) => {
        b.querySelector('.shirtWrap')!.innerHTML = shirtSvg(clubId, { gk: slot === 0, bare: true })
      })
    }
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.shape === shape))
    const roles = roleLabels[shape]
    for (let slot = 0; slot < 11; slot++) {
      const b = shirts[slot],
        id = order[slot]
      const [x, z] = formations[shape][slot]
      const role = roles[slot]
      b.style.left = 50 + 1.49 * z + '%'
      b.style.top = 95 - x * 1.74 + '%'
      b.querySelector('span')!.textContent = setup.squad[id]
      b.querySelector('b')!.textContent = String(numbers[0][id])
      b.querySelector('.roleTag')!.textContent = role
      b.setAttribute('aria-pressed', String(pick === slot))
      b.setAttribute(
        'aria-label',
        setup.squad[id] + ', ' + role + ', number ' + numbers[0][id] + (slot ? '' : ' (goalkeeper)'),
      )
    }
    hint.textContent =
      pick < 0
        ? 'Select two outfield players to swap.'
        : 'Swap ' + setup.squad[order[pick]] + ' with…'
  }
  buttons.forEach(
    (b) =>
      (b.onclick = () => {
        shape = b.dataset.shape as Shape
        pick = -1
        update()
      }),
  )
  el('resetXI').onclick = () => {
    const order = currentOrder()
    order.forEach((_, i) => (order[i] = i))
    pick = -1
    update()
  }
  function open(n: number) {
    page = n
    root.dataset.page = pages[page]
    pages.forEach((id, j) => (el(id).hidden = j !== page))
    el('back').hidden = page === 0
    el('identity').hidden = page !== 0
    if (page === 0 || page === 1) league.leave()
    if (page === 1) setup.sync()
    if (page === 3) league.enter()
    if (page === 1 || page === 2) prepare()
    if (page === 2) {
      pick = -1
      el('yourClub').innerHTML =
        setup.badge +
        '<span class="clubName">' +
        setup.team.name +
        '</span><em class="clubSide">' +
        (setup.away ? 'Away' : 'Home') +
        '</em>'
      update()
    }
    root.scrollTop = 0
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  el('playMatch').onclick = () => open(1)
  el('playLeague').onclick = () => open(3)
  const back = () => open(page === 2 ? (league.current ? 3 : 1) : 0)
  el('back').onclick = back
  el('next').onclick = () => open(2)
  const expand = el('expand')
  expand.hidden = !document.fullscreenEnabled
  expand.onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else
      await document.documentElement.requestFullscreen().catch(() => {
        expand.hidden = true
      })
  }
  document.addEventListener('fullscreenchange', () =>
    expand.setAttribute('aria-pressed', String(!!document.fullscreenElement)),
  )
  open(0)
  return {
    open,
    back,
    league,
    get order() {
      return currentOrder()
    },
    get shape() {
      return shape
    },
    get page() {
      return page
    },
    advance() {
      el(['playMatch', 'next', 'start', 'leagueAction'][page]).click()
    },
    navigate(dir: number) {
      const items = Array.from(
        el(pages[page]).querySelectorAll<HTMLElement>('button:not(:disabled),a,select'),
      ).filter(item => item.getClientRects().length)
      const active = items.indexOf(document.activeElement as HTMLElement)
      items[active === -1 ? 0 : (active + dir + items.length) % items.length].focus({
        preventScroll: true,
      })
    },
  }
}

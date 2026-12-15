import { teams } from './clubs'
import { cup, leagueMenu, leaguePanel } from './leagueMenu'
import { formations, numbers, type Shape } from './match'

const path = (d: string) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'
const next = path('M8 4l8 8-8 8')
const prev = path('M16 4l-8 8 8 8')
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
    <h1 id="matchTitle">Match Night</h1>
    <div id="matchModes">
      <button id="playMatch" class="primary">${match}<span>Play match</span>${arrow}</button>
      <button id="playLeague">${cup}<span>Night league</span><small id="leagueTag"></small>${next}</button>
      <a href="?kick">${shot}<span>Free kicks</span>${next}</a>
      <a href="?break">${steps}<span>Counterattack</span>${next}</a>
      <a href="?film">${film}<span>Match film</span>${next}</a>
    </div>
  </section>
  ${leaguePanel}
  <section id="teams" hidden aria-labelledby="teamsTitle">
    <h1 id="teamsTitle">Choose teams</h1>
    <div id="choicesMatch">${['Home', 'Away']
      .map(
        (name, i) => `<div class="club">
      <div class="emblem"><button aria-label="Previous ${name.toLowerCase()} club">${prev}</button><span></span><button aria-label="Next ${name.toLowerCase()} club">${next}</button></div>
      <label><strong></strong>${path('M5 9l7 7 7-7')}<select aria-label="${name} team" id="club${i}">${teams.map((t, j) => `<option value="${j}" ${i === j ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
      <button id="side${i}" aria-label="Play as ${name}">${pad}<span>${name}</span></button>
    </div>`,
      )
      .join('<em>vs</em>')}</div>
    <div id="matchSettings">
      <label>Match length<select id="duration">${[2, 4, 6, 10, 90].map((n) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} minutes</option>`).join('')}</select></label>
      <label>Difficulty<select id="difficulty"><option value="0">Rookie</option><option selected value="1">Regular</option><option value="2">Pro</option></select></label>
      <button id="next" class="primary">Formation ${arrow}</button>
    </div>
  </section>
  <section id="tactics" hidden aria-labelledby="shapeTitle">
    <div id="tacticalMenu">
      <h1 id="shapeTitle">Formation</h1>
      <div id="yourClub"></div>
      <div id="formations" role="group" aria-label="Formation">${shapes.map((shape, i) => `<button data-shape="${shape}">${diagram(shape)}<span>${shape}<small>${styles[i]}</small></span>${next}</button>`).join('')}</div>
      <button id="start" class="primary">Kick off ${arrow}</button>
    </div>
    <div id="tacticalBoard">
      <div id="plan"><svg viewBox="0 0 360 400" preserveAspectRatio="none" aria-hidden="true">
        <path d="M1 1h358v398H1zM1 200h358M74 1v58h212V1M74 399v-58h212v58M130 1v24h100V1M130 399v-24h100v24M145 59q35 33 70 0M145 341q35-33 70 0"/>
        <circle cx="180" cy="200" r="41"/><circle cx="180" cy="200" r="2"/>
      </svg></div>
      <div id="tacticsHint"><span role="status"></span><button id="resetXI">Reset</button></div>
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
    pick = -1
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
      '<svg viewBox="0 0 56 50" aria-hidden="true"><path d="M19 2Q28 12 37 2L46 5 55 17 45 24 42 20v28H14V20l-3 4L1 17 10 5Z"/><path d="M19 2q9 13 18 0M3 18l9-6m41 6-9-6"/></svg><b></b><span></span>'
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
    const team = setup.team
    const order = currentOrder()
    plan.style.setProperty('--kit', team.primary)
    plan.style.setProperty('--stripe', team.secondary)
    plan.style.setProperty('--number', setup.ink)
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.shape === shape))
    for (let slot = 0; slot < 11; slot++) {
      const b = shirts[slot],
        id = order[slot]
      const [x, z] = formations[shape][slot]
      b.style.left = 50 + 1.49 * z + '%'
      b.style.top = 97 - x * 1.8 + '%'
      b.querySelector('span')!.textContent = setup.squad[id]
      b.querySelector('b')!.textContent = String(numbers[0][id])
      b.setAttribute('aria-pressed', String(pick === slot))
      b.setAttribute(
        'aria-label',
        setup.squad[id] + ', number ' + numbers[0][id] + (slot ? '' : ' (goalkeeper)'),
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
    if (page === 3) league.enter()
    if (page === 1 || page === 2) prepare()
    if (page === 2) {
      pick = -1
      el('yourClub').innerHTML =
        setup.badge + '<span>' + setup.team.name + '</span>' + (setup.away ? 'Away' : 'Home')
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

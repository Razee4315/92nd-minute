import { wordmarkStack } from './brand'
import { teams } from './clubs'
import { shirtSvg } from './crests'
import { leagueMenu, leaguePanel } from './leagueMenu'
import { formations, numbers, type Shape } from './match'
import { loadingWall, paintTerrace } from './terrace'
import { weathers } from './weather'

const path = (d: string) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'
const next = path('M9 5l7 7-7 7')
const prev = path('M15 5l-7 7 7 7')
const arrow = path('M4 12h15M13 6l6 6-6 6')
const sliders = path('M4 7h9m5 0h2M4 17h2m5 0h9M13 4v6M9 14v6')
const full = path('M4 9V4h5M15 4h5v5m0 6v5h-5m-6 0H4v-5')
const star = path('M12 3l2.7 5.8 6.3.8-4.7 4.3 1.3 6.3L12 17l-5.6 3.2 1.3-6.3L3 9.6l6.3-.8z')
const shapes = Object.keys(formations) as Shape[]
const roleLabels: Record<Shape, string[]> = {
  '4-3-3': ['GK', 'LB', 'CB', 'CB', 'RB', 'CM', 'DM', 'CM', 'LW', 'ST', 'RW'],
  '4-4-2': ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST'],
  '3-5-2': ['GK', 'CB', 'CB', 'CB', 'LWB', 'CM', 'DM', 'CM', 'RWB', 'ST', 'ST'],
}
// Skardu is the home ground, so it comes first and is the default.
export const grounds = [
  { id: 'skardu', name: 'Skardu', note: 'Dirt pitch, stone terraces' },
  { id: 'night', name: 'City stadium', note: 'Grass under floodlights' },
]
/** The western clubs share Skardu's dirt. The rest play at the City stadium. */
export const leagueGround = (homeClub: number) => (homeClub < 3 ? 'skardu' : 'night')
/** A setting that steps left and right, like a console menu. The select keeps
    keyboard, controller and screen reader support. */
export const stepper = (label: string, id: string, options: string) =>
  `<label class="stepper"><span>${label}</span><i data-step="-1" aria-hidden="true">${prev}</i><select id="${id}">${options}</select><i data-step="1" aria-hidden="true">${next}</i></label>`

const chip = (label: string, id: string, options: string) =>
  `<label class="chip"><span>${label}</span><select id="${id}">${options}</select></label>`
/** Match length and difficulty are kept between visits, as the ground and the weather are. */
const remembered = ['duration', 'difficulty']

export const menuTools = `<button id="settings" aria-label="Settings">${sliders}<span>Settings</span></button>
<button id="expand" aria-label="Full screen">${full}</button>`
export const lobby = `
<section id="lobby">
  <section id="landing" aria-labelledby="matchTitle">
    <h1 id="matchTitle">${wordmarkStack}</h1>
    <div id="menuList">
      <button id="playMatch"><b>Play match</b><small id="nextFixture"></small></button>
      <button id="playLeague"><b>League</b><small id="leagueTag"></small></button>
      <a href="?kick"><b>Free kicks</b><small>Beat the wall and the keeper</small></a>
      <a href="?break"><b>Counterattack</b><small>Score within 14 seconds</small></a>
      <button id="help"><b>How to play</b><small>The buttons in one minute</small></button>
    </div>
  </section>
  ${leaguePanel}
  <section id="teams" hidden aria-label="Choose teams">
    <div id="choicesMatch">${['Your team', 'Opponent']
      .map(
        (name, i) => `<div class="club">
      <span class="clubRole">${name}</span>
      <div class="emblem"><button type="button" aria-label="Previous team">${prev}</button><span class="crest"></span><button type="button" aria-label="Next team">${next}</button></div>
      <label class="clubPicker"><strong></strong><span class="clubStar" hidden>${star}</span><select aria-label="${name}" id="club${i}">${teams.map((t, j) => `<option value="${j}" ${i === j ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
    </div>`,
      )
      .join('<span id="versus" aria-hidden="true">v</span>')}</div>
    <div id="matchSettings">
      ${chip('Ground', 'ground', grounds.map((g) => `<option value="${g.id}">${g.name}</option>`).join(''))}
      ${chip('Weather', 'weather', weathers.map((w) => `<option value="${w.id}">${w.name}</option>`).join(''))}
      ${chip('Length', 'duration', [2, 4, 6, 10, 90].map((n) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} minutes</option>`).join(''))}
      ${chip('Difficulty', 'difficulty', '<option value="0">Rookie</option><option selected value="1">Regular</option><option value="2">Pro</option>')}
    </div>
    <div class="go"><button type="button" id="kickNow" class="primary">Kick off ${arrow}</button><button type="button" id="next">Formation</button></div>
  </section>
  <section id="tactics" hidden aria-labelledby="shapeTitle">
    <div id="tacticalMenu">
      <h1 id="shapeTitle">Formation</h1>
      <div id="formations" role="group" aria-label="Formation">${shapes.map((shape) => `<button type="button" data-shape="${shape}">${shape}</button>`).join('')}</div>
      <p id="tacticsHint" role="status"></p>
      <button type="button" id="start" class="primary">Kick off ${arrow}</button>
      <button type="button" id="resetXI">Reset players</button>
    </div>
    <div id="tacticalBoard">
      <div id="plan"><svg viewBox="0 0 360 400" preserveAspectRatio="none" aria-hidden="true">
        <path d="M1 7h358v386H1z M1 200h358 M74 7v56h212V7 M74 393v-56h212v56 M130 7v22h100V7 M130 393v-22h100v22 M145 63q35 30 70 0 M145 337q35-30 70 0"/>
        <circle cx="180" cy="200" r="41"/>
        <circle class="spot" cx="180" cy="200" r="2.4"/>
      </svg></div>
    </div>
  </section>
  <div id="loadPitch" hidden role="status">${loadingWall()}<span>Getting the ground ready</span></div>
</section>`
export const backButton = `<button id="back" hidden>${prev} Back</button>`

export function lobbyControls(
  root: HTMLElement,
  setup: ReturnType<typeof import('./fixture').fixture>,
  prepare: () => void,
) {
  paintTerrace(document.documentElement)
  const el = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  const ground = el('ground') as HTMLSelectElement
  function showGround() {
    root.dataset.ground = ground.value
    el('nextFixture').textContent =
      setup.title + (ground.value === 'skardu' ? ' in ' : ' at ') + grounds[ground.selectedIndex].name
  }
  try {
    const saved = localStorage.getItem('92.ground')
    if (grounds.some((g) => g.id === saved)) ground.value = saved!
  } catch { /* Start in Skardu when storage is unavailable. */ }
  ground.onchange = () => {
    showGround()
    try { localStorage.setItem('92.ground', ground.value) } catch { /* Session only. */ }
  }
  const weather = el('weather') as HTMLSelectElement
  try {
    const saved = localStorage.getItem('92.weather')
    if (weathers.some((w) => w.id === saved)) weather.value = saved!
  } catch { /* Dry when storage is unavailable. */ }
  weather.onchange = () => {
    try { localStorage.setItem('92.weather', weather.value) } catch { /* Session only. */ }
  }
  for (const id of remembered) {
    const choice = el(id) as HTMLSelectElement
    try {
      const saved = localStorage.getItem('92.' + id)
      if ([...choice.options].some((o) => o.value === saved)) choice.value = saved!
    } catch { /* The usual match when storage is unavailable. */ }
    choice.onchange = () => {
      try { localStorage.setItem('92.' + id, choice.value) } catch { /* Session only. */ }
    }
  }
  setup.onChange(showGround)
  showGround()
  for (const step of root.querySelectorAll<HTMLElement>('.stepper i'))
    step.onclick = (e) => {
      e.preventDefault()
      const select = step.parentElement!.querySelector('select')!
      const n = select.options.length
      select.selectedIndex = (select.selectedIndex + Number(step.dataset.step) + n) % n
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }

  // The players and their kit arrive while the teams are being chosen.
  // Report what is left if the match starts first.
  const files = new Set<string>()
  if (typeof PerformanceObserver !== 'undefined')
    new PerformanceObserver((list) => {
      for (const item of list.getEntries()) if (item.name.includes('/players/')) files.add(item.name)
      el('loadPitch').style.setProperty('--loaded', Math.min(96, 8 + files.size * 4) + '%')
    }).observe({ type: 'resource', buffered: true })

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
  const hint = el('tacticsHint')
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
    if (renderedClub !== clubId) {
      renderedClub = clubId
      shirts.forEach((b, slot) => {
        b.style.setProperty('--number', slot ? team.ink : team.keeperSecondary)
        b.style.setProperty('--patch', slot ? team.primary : team.keeperPrimary)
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
      b.style.top = 94 - x * 1.72 + '%'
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
        ? 'Tap two players to swap them.'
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
    if (page === 0 || page === 1) league.leave()
    if (page === 1) setup.sync()
    if (page === 3) league.enter()
    if (page === 1 || page === 2) prepare()
    if (page === 2) {
      pick = -1
      update()
    }
    root.dataset.ground = league.current ? leagueGround(setup.pair[0]) : ground.value
    root.scrollTop = 0
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  el('playMatch').onclick = () => open(1)
  el('playLeague').onclick = () => open(3)
  const back = () => open(page === 2 ? (league.current ? 3 : 1) : 0)
  el('back').onclick = back
  el('next').onclick = () => open(2)
  el('kickNow').onclick = () => el('start').click()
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
      el(['playMatch', 'kickNow', 'start', 'leagueAction'][page]).click()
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

import { wordmarkStack } from './brand'
import { teams } from './clubs'
import { crest, shirtSvg } from './crests'
import { choose, closeChoice } from './choice'
import { deviceUsed, onDevice } from './device'
import { moveFocus } from './focus'
import { leagueMenu, leaguePanel } from './leagueMenu'
import { formations, numbers, type Shape } from './match'
import { featuredPlayers } from './rosterIdentities'
import { chip, lengthSetting, levelSetting, setting, signs } from './setting'
import { loadingWall, paintTerrace } from './terrace'
import { weathers, type Weather } from './weather'

const path = (d: string) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'
const next = path('M9 5l7 7-7 7')
const prev = path('M15 5l-7 7 7 7')
const arrow = path('M4 12h15M13 6l6 6-6 6')
const sliders = path('M4 7h9m5 0h2M4 17h2m5 0h9M13 4v6M9 14v6')
const full = path('M4 9V4h5M15 4h5v5m0 6v5h-5m-6 0H4v-5')
const down = path('M6 9l6 6 6-6')
const question = path('M9.2 9a2.9 2.9 0 1 1 4 2.7c-.9.4-1.2 1-1.2 2.1M12 17.2h.1M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0')
const star = path('M12 3l2.7 5.8 6.3.8-4.7 4.3 1.3 6.3L12 17l-5.6 3.2 1.3-6.3L3 9.6l6.3-.8z')
const shapes = Object.keys(formations) as Shape[]
const roleLabels: Record<Shape, string[]> = {
  '4-3-3': ['GK', 'LB', 'CB', 'CB', 'RB', 'CM', 'DM', 'CM', 'LW', 'ST', 'RW'],
  '4-4-2': ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST'],
  '3-5-2': ['GK', 'CB', 'CB', 'CB', 'LWB', 'CM', 'DM', 'CM', 'RWB', 'ST', 'ST'],
}
// Skardu is the home ground, so it comes first and is the default.
export const grounds = [
  { id: 'skardu', name: 'Skardu', note: 'A dirt pitch under the mountains' },
  { id: 'night', name: 'City stadium', note: 'Smooth grass under floodlights' },
]
/** The western clubs share Skardu's dirt. The rest play at the City stadium. */
export const leagueGround = (homeClub: number) => (homeClub < 3 ? 'skardu' : 'night')
const skies: Record<Weather, string> = {
  sunny: 'A dry pitch. The ball runs true.',
  rain: 'The ball skids, and slides carry further.',
  snow: 'The ball slows down and stops short.',
}
/** The same corner of the ground, photographed in the game in each weather. The small one is for tiles. */
const placePicture = (ground: string, weather: string, small = false) =>
  `./ui/places/${ground}-${weather}${small ? '-s' : ''}.webp`
const crestPicture = (club: number) => 'data:image/svg+xml,' + encodeURIComponent(crest(club))

export const menuTools = `<button id="settings" aria-label="Settings">${sliders}<span>Settings</span></button>
<button id="expand" aria-label="Full screen">${full}</button>`
export const lobby = `
<section id="lobby">
  <div id="place" aria-hidden="true"><img alt=""><img alt=""></div>
  <section id="landing" aria-labelledby="matchTitle">
    <h1 id="matchTitle">${wordmarkStack}</h1>
    <div id="coverPlayer"><span>10</span><div><b></b><small></small></div></div>
    <button id="playMatch"><span id="homeBadges" aria-hidden="true"></span><span><b>Play match</b><small id="nextFixture"></small></span>${arrow}</button>
    <button id="help">${question}<b>How to play</b></button>
    <div id="modes">
      <button id="playLeague"><i></i><b>League</b><small id="leagueTag"></small></button>
      <a id="playKicks" href="?kick"><i></i><b>Free kicks</b><small>Beat the wall</small></a>
      <a id="playBreak" href="?break"><i></i><b>Counterattack</b><small>Beat the clock</small></a>
    </div>
  </section>
  ${leaguePanel}
  <section id="teams" hidden aria-label="Choose teams">
    <div id="choicesMatch">${['Your team', 'Opponent']
      .map(
        (name, i) => `<div class="club">
      <span class="clubRole">${name}</span>
      <div class="emblem"><button type="button" aria-label="Previous team">${prev}</button>
        <span class="crest">
          <span class="headliner" aria-hidden="true"></span>
          <span class="crestArt"></span>
          <span class="scorer"><i>CF</i><b></b></span>
        </span>
        <button type="button" aria-label="Next team">${next}</button></div>
      <button type="button" class="clubPicker" id="club${i}Name" aria-haspopup="dialog"><strong></strong><span class="clubStar" hidden>${star}</span>${down}</button>
      <select hidden id="club${i}">${teams.map((t, j) => `<option value="${j}" ${i === j ? 'selected' : ''}>${t.name}</option>`).join('')}</select>
    </div>`,
      )
      .join('<span id="versus" aria-hidden="true">v</span>')}</div>
    <div id="matchSettings">
      ${chip('Ground', 'ground', 'skardu')}
      ${chip('Weather', 'weather', 'sunny')}
      ${chip('Length', 'duration', '4')}
      ${chip('Difficulty', 'difficulty', '1')}
    </div>
    <div class="go"><button type="button" id="kickNow" class="primary">Kick off ${arrow}</button><button type="button" id="next">Formation</button></div>
  </section>
  <section id="tactics" hidden aria-labelledby="shapeTitle">
    <div id="tacticalMenu">
      <h1 id="shapeTitle">Formation</h1>
      <p id="tacticsMatch"></p>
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
  <p id="menuHint" aria-hidden="true"></p>
</section>`
export const backButton = `<button id="back" hidden>${prev} Back</button>`

export function lobbyControls(
  root: HTMLElement,
  setup: ReturnType<typeof import('./fixture').fixture>,
  prepare: () => void,
) {
  paintTerrace(document.documentElement)
  const el = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  const stored = (key: string) => {
    try { return localStorage.getItem('92.' + key) } catch { return null }
  }
  const store = (key: string, value: string) => {
    try { localStorage.setItem('92.' + key, value) } catch { /* Session only. */ }
  }
  // Somebody who has never played meets the gentle side first. He sees it on the plate and can change it.
  const fresh = stored('difficulty') === null && stored('club') === null

  const sky = () => (el('weather') as HTMLInputElement).value
  const ground = setting(root, 'ground', {
    title: 'Where do you play?',
    options: () => grounds.map((g) => ({ value: g.id, name: g.name, note: g.note, image: placePicture(g.id, sky(), true) })),
    opened: () => fetchPictures(grounds.map((g) => placePicture(g.id, sky()))),
    changed() {
      store('ground', ground.value)
      weather.show()
      showGround()
    },
  })
  const weather = setting(root, 'weather', {
    title: 'What is the weather?',
    options: () => weathers.map((w) => ({
      value: w.id,
      // There is no sun at the City stadium: they play there at night.
      name: w.id === 'sunny' && ground.value === 'night' ? 'Clear' : w.name,
      note: skies[w.id],
      image: placePicture(ground.value, w.id, true),
    })),
    sign: (value) => signs[value === 'sunny' && ground.value === 'night' ? 'clear' : value as Weather],
    opened: () => fetchPictures(weathers.map((w) => placePicture(ground.value, w.id))),
    changed() {
      store('weather', weather.value)
      ground.show()
      showGround()
    },
  })
  const duration = setting(root, 'duration', {
    ...lengthSetting, title: 'How long?',
    changed: () => store('duration', duration.value),
  })
  const difficulty = setting(root, 'difficulty', {
    ...levelSetting,
    changed: () => store('difficulty', difficulty.value),
  })
  // Your club and theirs: the arrows step through the six, the crest and the name open all of them.
  root.querySelectorAll<HTMLElement>('.club').forEach((box, i) => {
    const select = box.querySelector('select')!
    const pickClub = () => choose({
      title: i ? 'Who do you play against?' : 'Who do you play for?',
      value: select.value,
      options: teams.map((t, j) => ({ value: String(j), name: t.name, note: featuredPlayers[j].name + ' · CF', image: crestPicture(j) })),
    }, (value) => {
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    box.querySelector<HTMLElement>('.clubPicker')!.onclick = box.querySelector<HTMLElement>('.crest')!.onclick = pickClub
  })

  // The picture behind the menus is the ground that is chosen, in the weather that is chosen.
  const place = el('place')
  let placeShown = ''
  async function showPlace(where: string, sky: string) {
    const url = placePicture(where, sky)
    root.dataset.ground = where
    root.dataset.weather = sky
    el('loadPitch').style.backgroundImage = `url("${url}")`
    if (url === placeShown) return
    placeShown = url
    const next = place.firstElementChild as HTMLImageElement
    next.classList.remove('on')
    next.src = url
    // Decoded first, so that the fade never starts on half a picture.
    await next.decode().catch(() => {})
    if (placeShown !== url) return
    place.append(next)
    void next.offsetWidth
    next.classList.add('on')
  }
  const fetched = new Set<string>()
  /** Pictures that will probably be wanted next, fetched while nothing else is going on. */
  function fetchPictures(urls: string[]) {
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
    for (const url of urls) {
      if (fetched.has(url)) continue
      fetched.add(url)
      new Image().src = url
    }
  }
  const whenIdle = (work: () => void) =>
    typeof requestIdleCallback === 'function' ? requestIdleCallback(work, { timeout: 2500 }) : setTimeout(work, 600)
  function showGround() {
    const at = grounds.find((g) => g.id === ground.value)!
    const [club, rival] = setup.kits
    if (page === 0) {
      // Custom properties containing url() resolve against the consuming
      // stylesheet. In a bundle that is assets/*.css, one directory below
      // the app. Resolve against the page first, including on subpaths.
      const hero = new URL('./ui/hero' + (club ? '-' + club : ''), document.baseURI).href
      root.style.setProperty('--striker', 'url("' + hero + '.webp")')
      root.style.setProperty('--striker-tall', 'url("' + hero + '-p.webp")')
      el('homeBadges').innerHTML = crest(club) + crest(rival)
      el('coverPlayer').querySelector('b')!.textContent = featuredPlayers[club].name
      el('coverPlayer').querySelector('small')!.textContent = teams[club].name
    }
    el('nextFixture').textContent = setup.title
    el('nextFixture').dataset.where = at.id === 'skardu' ? 'Shaheen Ground' : at.name
    if (league.current) void showPlace(leagueGround(setup.pair[0]), league.weather)
    else if (page > 0) void showPlace(ground.value, weather.value)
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
  const league = leagueMenu(root, setup, open, { duration, difficulty })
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
  /** The one thing to do on each screen. Keys and a controller start on it. */
  const main = ['playMatch', 'kickNow', 'start', 'leagueAction']
  /** Where he was on each screen, so that Back puts him there again. */
  const last: (HTMLElement | null)[] = []
  function open(n: number, returning = false) {
    closeChoice()
    const focused = document.activeElement
    last[page] = focused instanceof HTMLElement && el(pages[page]).contains(focused) ? focused : null
    page = n
    root.dataset.page = pages[page]
    pages.forEach((id, j) => (el(id).hidden = j !== page))
    el('back').hidden = page === 0
    if (page === 0 || page === 1) league.leave()
    if (page === 1) setup.sync()
    if (page === 3) league.enter()
    // The pitch loads while he is choosing.
    // Browsing the table and honours doesn't require the pitch or motion bank.
    if (page === 1 || page === 2) prepare()
    if (page === 2) {
      pick = -1
      update()
    }
    showGround()
    el('tacticsMatch').textContent = league.next || setup.title
    el('tacticsMatch').dataset.where = league.next ? '' : el('nextFixture').dataset.where
    // The next screen's pictures come while this one is being read.
    if (page === 0) whenIdle(() => fetchPictures([placePicture(ground.value, weather.value)]))
    if (page === 1) whenIdle(() => fetchPictures([
      ...grounds.map((g) => placePicture(g.id, weather.value, true)),
      ...weathers.map((w) => placePicture(ground.value, w.id, true)),
    ]))
    keyHint()
    root.scrollTop = 0
    if (focused instanceof HTMLElement) focused.blur()
    // A thumb needs no focus, and nothing should be lit when the game opens.
    if (ready && deviceUsed() !== 'touch') {
      const was = returning ? last[page] : null
      ;(was?.getClientRects().length ? was : el(main[page])).focus({ preventScroll: true })
    }
  }
  /** Which keys choose and go back. Only for somebody who is using keys or a controller. */
  function keyHint() {
    const by = root.dataset.by
    const key = (name: string, what: string) => `<span><kbd>${name}</kbd> ${what}</span>`
    el('menuHint').innerHTML = !by ? '' : by === 'pad'
      ? key('A', 'Choose') + (page ? key('B', 'Back') : '')
      : key('Enter', 'Choose') + (page ? key('Esc', 'Back') : '')
  }
  function using(by?: string) {
    if (root.dataset.by === by) return
    if (by) root.dataset.by = by
    else delete root.dataset.by
    keyHint()
  }
  onDevice((device) => device !== 'keys' && using(device === 'pad' ? 'pad' : undefined))
  root.addEventListener('pointerdown', () => using())
  // Arrow keys go to whatever lies that way on the screen. The game hears them only outside the menus.
  document.addEventListener('keydown', (e) => {
    if (root.dataset.scene !== 'menu' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
    using('keys')
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
    if (!dx && !dy) return
    e.preventDefault()
    e.stopPropagation()
    navigate(dx, dy)
  })
  const navigate = (dx: number, dy = 0) => moveFocus(root, dx, dy, el(main[page]))
  el('playMatch').onclick = () => open(1)
  el('playLeague').onclick = () => open(3)
  const back = () => open(page === 2 ? (league.current ? 3 : 1) : 0, true)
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
  // What was chosen last time is still chosen.
  for (const [id, plate] of Object.entries({ ground, weather, duration, difficulty })) {
    const value = stored(id)
    if (value !== null) plate.set(value)
  }
  if (fresh) difficulty.set('0')
  setup.onChange(showGround)
  showGround()
  let ready = false
  open(0)
  ready = true
  return {
    open: (n: number) => open(n),
    /** One screen back, or out of an open sheet. */
    back() {
      if (!closeChoice()) back()
    },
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
      el(main[page]).click()
    },
    navigate,
  }
}

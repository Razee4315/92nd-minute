import { teams } from './clubs'
import { crest, shirtSvg } from './crests'
import { honoursKey, levels, readHonours } from './league'
import { formations, names, numbers, type Match } from './match'

const clubKey = '92.club'

const validClub = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < teams.length

const rivalFor = (ours: number, candidate: unknown) =>
  validClub(candidate) && candidate !== ours ? candidate : (ours + 1) % teams.length

function readSavedClub(): [number, number] {
  try {
    const raw = localStorage.getItem(clubKey)
    if (!raw || !raw.trim()) return [0, 1]
    const trimmed = raw.trim()
    const direct = Number(trimmed)
    if (validClub(direct)) return [direct, rivalFor(direct, undefined)]
    const parsed = JSON.parse(trimmed) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>
      if (validClub(obj.club)) return [obj.club, rivalFor(obj.club, obj.rival)]
    }
  } catch {
    /* Storage blocked or malformed. */
  }
  return [0, 1]
}

function readClubHonours(): number[] {
  try {
    return readHonours(localStorage.getItem(honoursKey))
  } catch {
    return readHonours(null)
  }
}

const squads = [
  ...names,
  ['Reyes', 'Toro', 'Félix', 'Díaz', 'Correa', 'Dante', 'Ramiro', 'Lino', 'Mesa', 'Bravo', 'Peña'],
  ['Neto', 'Carlo', 'Serra', 'Rocha', 'Tavares', 'Sousa', 'Luz', 'Vitor', 'Jota', 'Davi', 'Lima'],
  ['Morel', 'Lux', 'Faure', 'Gallo', 'Bassi', 'Lupo', 'Elio', 'Leone', 'Faro', 'Flori', 'Enzo'],
  ['Reed', 'West', 'Khan', 'Park', 'Finch', 'Dale', 'Cole', 'Ellis', 'Shaw', 'Gray', 'Hayes'],
]

export function fixture(root: HTMLElement) {
  const selects = Array.from(root.querySelectorAll<HTMLSelectElement>('.club select'))
  const sides = Array.from(root.querySelectorAll<HTMLButtonElement>('.club > button'))
  const codes = root.querySelectorAll<HTMLElement>('#scorebug span')
  const picked: [number, number] = readSavedClub()
  let side = 0
  const listeners = new Set<() => void>()
  selects.forEach((select, i) => (select.value = String(picked[i])))
  function saveClub() {
    try {
      localStorage.setItem(
        clubKey,
        JSON.stringify({ club: picked[side], rival: picked[1 - side], updatedAt: Date.now() }),
      )
    } catch {
      /* Session only. */
    }
  }
  function triggerCycle(box: HTMLElement) {
    box.dataset.cycle = box.dataset.cycle === 'a' ? 'b' : 'a'
  }
  function refresh() {
    const honours = readClubHonours()
    for (const [i, id] of picked.entries()) {
      const team = teams[id]
      const box = selects[i].closest<HTMLElement>('.club')!
      box.style.setProperty('--club-primary', team.primary)
      box.style.setProperty('--club-secondary', team.secondary)
      box.querySelector('strong')!.textContent = team.name
      const star = box.querySelector<HTMLElement>('.clubStar')
      if (star) {
        const title = honours[id]
        star.hidden = !title
        if (title) {
          const label = `Night League · ${levels[title - 1]} champions`
          star.title = label
          star.setAttribute('aria-label', label)
        }
      }
      const badgeHost = box.querySelector('.emblem .crest') ?? box.querySelector('.emblem span')!
      badgeHost.innerHTML = crest(id)
      const kitHost = box.querySelector('.clubKit')
      if (kitHost) kitHost.innerHTML = shirtSvg(id)
      const metaHost = box.querySelector('.clubMeta')
      if (metaHost) metaHost.textContent = `${team.ground} · ${team.tagline}`
      sides[i].querySelector('span')!.textContent =
        (side === i ? 'YOU · ' : 'CPU · ') + (i ? 'AWAY' : 'HOME')
      sides[i].setAttribute('aria-pressed', String(side === i))
      codes[i].textContent = team.code
      codes[i].style.background = team.primary
      codes[i].style.borderColor = team.secondary
      codes[i].style.color = id === 1 || id === 2 ? '#061329' : '#fff'
    }
    root.querySelector('#summary .fixture')!.innerHTML =
      crest(picked[0]) +
      teams[picked[0]].name +
      '<strong id="finalScore"></strong>' +
      teams[picked[1]].name +
      crest(picked[1])
    listeners.forEach((fn) => fn())
  }
  selects.forEach((el, i) => {
    const arrows = el.closest('.club')!.querySelectorAll<HTMLButtonElement>('.emblem button')
    arrows.forEach(
      (b, j) =>
        (b.onclick = () => {
          el.selectedIndex = (picked[i] + (j ? 1 : -1) + teams.length) % teams.length
          el.dispatchEvent(new Event('change', { bubbles: true }))
        }),
    )
    el.onchange = () => {
      if (+el.value === picked[1 - i]) {
        picked[1 - i] = picked[i]
        selects[1 - i].value = String(picked[i])
        triggerCycle(selects[1 - i].closest<HTMLElement>('.club')!)
      }
      picked[i] = +el.value
      triggerCycle(el.closest<HTMLElement>('.club')!)
      saveClub()
      refresh()
    }
    sides[i].onclick = () => {
      side = i
      saveClub()
      refresh()
    }
  })
  refresh()
  return {
    choose(home: number, away: number, playing: number) {
      picked[0] = home
      picked[1] = away
      side = playing
      selects.forEach((select, i) => (select.value = String(picked[i])))
      refresh()
    },
    sync() {
      refresh()
    },
    onChange(fn: () => void) {
      listeners.add(fn)
    },
    get pair(): [number, number] {
      return [picked[0], picked[1]]
    },
    get kits(): [number, number] {
      return [picked[side], picked[1 - side]]
    },
    get team() {
      return teams[picked[side]]
    },
    get badge() {
      return crest(picked[side])
    },
    get squad() {
      return squads[picked[side]]
    },
    get ink() {
      return codes[side].style.color
    },
    get away() {
      return side === 1
    },
    get clubs() {
      return [teams[picked[side]].name, teams[picked[1 - side]].name]
    },
    get title() {
      return teams[picked[0]].name + ' v ' + teams[picked[1]].name
    },
    setRoster(m: Match, order: number[]) {
      for (const p of m.players) {
        const role = p.team ? p.role : order[p.role]
        p.number = numbers[p.team][role]
        p.name = squads[picked[p.team === 0 ? side : 1 - side]][role]
      }
    },
    lineup(m: Match) {
      const team = teams[picked[side]]
      return (
        `<h2>${crest(picked[side])}${team.name} <b>${m.shape}</b></h2><div>` +
        formations[m.shape]
          .map(([x, z], i) => {
            const p = m.players[i]
            return `<span style="left:${50 + 1.44 * z}%;bottom:${6 + 1.75 * x}%;animation-delay:${i * 68}ms">
            <b style="background:${team.primary};color:${codes[side].style.color}">${p.number}</b>${p.name}</span>`
          })
          .join('') +
        '</div>'
      )
    },
  }
}

import { dominantFoot } from './motionHelpers'
import { squadCharacters, type Character, type Line } from './character'
import { teams, type ClubStyle } from './clubs'
import { crest, shirtSvg } from './crests'
import { honoursKey, levels, readHonours } from './league'
import { formations, numbers, type Match } from './match'
import { clubReserves, clubStarterNames, featuredPlayers } from './rosterIdentities'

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

const squads = teams.map((_, i) => clubStarterNames(i))
const lineOf = (role: number): Line => (role === 0 ? 'G' : role < 5 ? 'D' : role < 8 ? 'M' : 'F')
/** Every player's character, the eleven first and then the bench. A man keeps his wherever he is played. */
const characters = teams.map((team, i) =>
  squadCharacters(
    team.name,
    squads[i].map((name, role) => ({ name, number: numbers[0][role], line: lineOf(role) })),
    clubReserves(i).map((r) => ({ name: r.name, number: r.number, line: r.position.startsWith('F') ? 'F' : r.position.startsWith('M') ? 'M' : 'D' })),
  ),
)
/** His own copy for this match, with the form he is in today. */
function today(c: Character): Character {
  const form = () => 1 + 0.024 * (Math.random() + Math.random() + Math.random() - 1.5)
  return { ...c, technique: c.technique * form(), finishing: c.finishing * form(), base: null, traits: { ...c.traits } }
}

export function fixture(root: HTMLElement) {
  const selects = Array.from(root.querySelectorAll<HTMLSelectElement>('.club select'))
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
      box.style.setProperty('--club-ink', team.ink)
      box.querySelector('strong')!.textContent = team.name
      const star = box.querySelector<HTMLElement>('.clubStar')
      if (star) {
        const title = honours[id]
        star.hidden = !title
        if (title) {
          const label = `League champions, ${levels[title - 1]}`
          star.title = label
          star.setAttribute('aria-label', label)
        }
      }
      const badgeHost = box.querySelector('.crestArt') ?? box.querySelector('.emblem .crest') ?? box.querySelector('.emblem span')!
      badgeHost.innerHTML = crest(id)
      const feature = featuredPlayers[id]
      const portrait = box.querySelector<HTMLElement>('.headliner')
      const player = box.querySelector<HTMLElement>('.scorer b')
      if (portrait && player) {
        portrait.style.backgroundImage = 'url("./players/' + feature.mesh + '_press.webp")'
        player.textContent = feature.name
        box.querySelector('.clubPicker')?.setAttribute('aria-label', team.name + ', centre forward ' + feature.name + '. Change team')
      }
      box.querySelector('.clubRole')!.textContent = side === i ? 'Your team' : 'Opponent'
      codes[i].textContent = team.code
      codes[i].style.setProperty('--club-primary', team.primary)
      codes[i].style.setProperty('--club-secondary', team.secondary)
    }
    const row = (id: number) => `<span class="side">${crest(id)}<b>${teams[id].name}</b></span>`
    root.querySelector('#summary .fixture')!.innerHTML =
      row(picked[0]) + '<strong id="finalScore"></strong>' + row(picked[1])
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
      // A league game may have left you away from home. Here your team is always on the left.
      if (side) {
        picked.reverse()
        side = 0
        selects.forEach((select, i) => (select.value = String(picked[i])))
      }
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
      return teams[picked[side]].ink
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
      const userClub = picked[side]
      const rivalClub = picked[1 - side]
      for (const p of m.players) {
        const role = p.team ? p.role : order[p.role]
        p.number = numbers[p.team][role]
        p.kickFoot = dominantFoot(p.number)
        const club = p.team === 0 ? userClub : rivalClub
        p.name = squads[club][role]
        Object.assign(p, { skill: today(characters[club][role]) })
      }
      m.bench = clubReserves(userClub).map((r, k) => ({ number: r.number, name: r.name, skill: today(characters[userClub][11 + k]) }))
      // The other side plays the way its club is known for.
      const styled = m as Match & { dress?: (team: number, style: ClubStyle) => void }
      styled.dress?.(1, teams[rivalClub].style)
    },
    lineup(m: Match) {
      const team = teams[picked[side]]
      return (
        `<h2>${crest(picked[side])}${team.name} <b>${m.shape}</b></h2><div class="boardPitch" style="--club-primary:${team.primary};--club-secondary:${team.secondary};--club-ink:${team.ink}">` +
        formations[m.shape]
          .map(([x, z], i) => {
            const p = m.players[i]
            return `<span style="left:${50 + 1.44 * z}%;bottom:${7 + 1.72 * x}%;--i:${i}"><b>${p.number}</b><em>${p.name}</em></span>`
          })
          .join('') +
        '</div>'
      )
    },
  }
}

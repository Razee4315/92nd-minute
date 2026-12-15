import { teams } from './clubs'
import { crest } from './crests'
import { formations, names, numbers, type Match } from './match'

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
  const picked = [0, 1]
  let side = 0
  function refresh() {
    for (const [i, id] of picked.entries()) {
      const team = teams[id]
      const box = selects[i].closest('.club')!
      box.querySelector('strong')!.textContent = team.name
      box.querySelector('span')!.innerHTML = crest(id)
      sides[i].querySelector('span')!.textContent =
        (i ? 'Away' : 'Home') + (side === i ? '  •  You' : '')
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
      }
      picked[i] = +el.value
      refresh()
    }
    sides[i].onclick = () => {
      side = i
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

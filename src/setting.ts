// One setting of a match: a plate that says what is chosen, and opens the sheet to change it.
// The value lives in a hidden field with the setting's own id, where the rest of the game reads it.
import { choose, type Option } from './choice'

const down = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'
export const chip = (label: string, id: string, value: string) =>
  `<button type="button" class="chip" id="${id}Chip" aria-haspopup="dialog"><i aria-hidden="true"></i><span>${label}</span><b></b>${down}</button><input type="hidden" id="${id}" value="${value}">`

const drawn = (tone: string, d: string) => `<svg class="${tone}" viewBox="0 0 24 24"><path d="${d}"/></svg>`
const cloud = 'M7 14.5a3.8 3.8 0 0 1-.4-7.6A5.2 5.2 0 0 1 16.8 8a3.3 3.3 0 0 1 .4 6.5z'
/** The small painted sign on a plate, so that it can be read without its words. */
export const signs = {
  sunny: drawn('sun', 'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7'),
  clear: drawn('moon', 'M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7'),
  rain: drawn('rain', cloud + 'M8 17.5l-1 3M12.4 17.5l-1 3M16.8 17.5l-1 3'),
  snow: drawn('snow', 'M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8M9.5 4.2L12 6.4l2.5-2.2M9.5 19.8l2.5-2.2 2.5 2.2M3.9 10.6l3.2-1-.7-3.2M20.1 13.4l-3.2 1 .7 3.2M20.1 10.6l-3.2-1 .7-3.2M3.9 13.4l3.2 1-.7 3.2'),
  clock: drawn('plain', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6.8V12l3.6 2.4'),
}
const picture = (url: string) => `<img src="${url}" alt="">`
/** One bar for easy, three for hard. */
const bars = (level: string) =>
  `<svg class="bars ${['easy', 'normal', 'hard'][+level]}" viewBox="0 0 24 24">${[0, 1, 2].map((i) => `<path ${i <= +level ? '' : 'class="off" '}d="M${5 + i * 7} 20V${15 - i * 5}"/>`).join('')}</svg>`

type Setting = {
  title: string
  note?: string
  /** Asked again every time, because one choice can change the pictures of another. */
  options: () => readonly Option[]
  /** The sign for a value. Without one the plate shows the option's own picture. */
  sign?: (value: string) => string
  changed?: () => void
  opened?: () => void
}
export function setting(root: ParentNode, id: string, { title, note, options, sign, changed, opened }: Setting) {
  const field = root.querySelector<HTMLInputElement>('#' + id)!
  const plate = root.querySelector<HTMLButtonElement>('#' + id + 'Chip')!
  let painted = ''
  /** Writes what is chosen on the plate. */
  function show() {
    const option = options().find((o) => o.value === field.value)
    plate.querySelector('b')!.textContent = option?.name ?? ''
    const art = sign ? sign(field.value) : option?.image ? picture(option.image) : ''
    const spot = plate.querySelector('i')!
    if (painted !== art) spot.innerHTML = painted = art
  }
  function set(value: string) {
    if (!options().some((o) => o.value === value)) return
    field.value = value
    show()
    changed?.()
  }
  plate.onclick = () => {
    opened?.()
    choose({ title, note, options: options(), value: field.value }, set)
  }
  show()
  return { set, show, get value() { return field.value } }
}

/** How long and how hard. A match and a league season ask the same two questions in the same words. */
export const lengthSetting = { options: () => lengthOptions, sign: () => signs.clock, note: 'How long you play, both halves together.' }
export const levelSetting = { options: () => levelOptions, sign: bars, title: 'How hard?' }
const lengthOptions: readonly Option[] = [
  { value: '2', name: '2 minutes', note: 'A quick one' },
  { value: '4', name: '4 minutes', note: 'Just right for a first match' },
  { value: '6', name: '6 minutes', note: 'Time to build your attacks' },
  { value: '10', name: '10 minutes', note: 'A proper contest' },
  { value: '90', name: '90 minutes', note: 'The real thing, in full' },
]
const levelOptions: readonly Option[] = [
  { value: '0', name: 'Easy', note: 'They give you time on the ball.' },
  { value: '1', name: 'Normal', note: 'A fair match for both sides.' },
  { value: '2', name: 'Hard', note: 'They press and shoot like a top side.' },
]

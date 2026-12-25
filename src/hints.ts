// Every word that names a button: the bar along the bottom, the first-match tips and what to do at a
// dead ball. [S] in a sentence is drawn as that key, [shoot] as the round button on the glass and
// [down] as that button of a controller, so nobody has to translate a name into a place.
import type { Device } from './guide'
import { icon, keyArt } from './touchKeys'

/** Where the four buttons of any controller sit, whatever is printed on them. */
const faces: Record<string, [x: number, y: number, name: string]> = {
  up: [12, 5, 'top button'],
  right: [19, 12, 'right button'],
  down: [12, 19, 'bottom button'],
  left: [5, 12, 'left button'],
}
const face = (lit: string) =>
  `<i class="face"><svg viewBox="0 0 24 24" aria-hidden="true">${Object.entries(faces)
    .map(([at, [x, y]]) => `<circle cx="${x}" cy="${y}" r="${at === lit ? 4.6 : 3.1}"${at === lit ? ' class="lit"' : ''}/>`)
    .join('')}</svg><span class="sr">${faces[lit][2]}</span></i>`
const disc = (art: keyof typeof keyArt) => `<i class="disc ${art}" aria-hidden="true">${icon(keyArt[art])}</i>`

/** One key, touch button or controller button. */
export const drawn = (key: string) =>
  key in faces ? face(key) : key in keyArt ? disc(key as keyof typeof keyArt) : `<kbd>${key}</kbd>`
/** A sentence with its buttons drawn in. */
export const dressed = (words: string) => words.replace(/\[([^\]]+)\]/g, (_, key: string) => drawn(key))
/** Changes the words only when they are new, because this is asked in every frame. */
export function say(el: HTMLElement, words: string) {
  if (el.dataset.said === words) return
  el.dataset.said = words
  el.innerHTML = dressed(words)
}

/** What is going on, as far as the buttons are concerned. */
export type Moment =
  | 'start' | 'attack' | 'defend' | 'head' | 'hands' | 'dive'
  | 'Throw-in' | 'Corner' | 'Free kick' | 'Goal kick' | 'Penalty'
/** `lesson` is the first-match tip that is about this key. */
type Chip = readonly [key: string, word: string, lesson?: string]

const bars: Record<Exclude<Device, 'touch'>, Record<Moment | 'first' | 'firstDefend', readonly Chip[]>> = {
  keys: {
    start: [['S', 'Kick off', 'pass']],
    first: [['← ↑ ↓ →', 'Run', 'move'], ['S', 'Pass', 'pass'], ['D', 'Shoot', 'shoot']],
    firstDefend: [['← ↑ ↓ →', 'Run', 'move'], ['D', 'Tackle', 'tackle'], ['Q', 'Switch', 'switch']],
    attack: [['← ↑ ↓ →', 'Run', 'move'], ['W', 'Sprint'], ['S', 'Pass', 'pass'], ['D', 'Shoot', 'shoot'], ['A', 'Lob'], ['E', 'Through']],
    defend: [['D', 'Tackle, hold to chase', 'tackle'], ['A', 'Slide'], ['Q', 'Switch', 'switch'], ['E', 'Keeper out']],
    head: [['D', 'Header'], ['S', 'Head pass'], ['A', 'Head clear']],
    hands: [['S', 'Throw'], ['E', 'Roll'], ['A', 'Kick'], ['D', 'Long kick']],
    dive: [['←', 'Left'], ['→', 'Right'], ['↑', 'High'], ['↓', 'Low']],
    'Throw-in': [['S', 'Throw'], ['A', 'Long throw']],
    Corner: [['A', 'Cross'], ['S', 'Short']],
    'Free kick': [['D', 'Shoot'], ['S', 'Pass']],
    'Goal kick': [['S', 'Short'], ['A', 'Long']],
    Penalty: [['D', 'Shoot']],
  },
  pad: {
    start: [['left', 'Kick off', 'pass']],
    first: [['Stick', 'Run', 'move'], ['left', 'Pass', 'pass'], ['down', 'Shoot', 'shoot']],
    firstDefend: [['Stick', 'Run', 'move'], ['down', 'Tackle', 'tackle'], ['left', 'Switch', 'switch']],
    attack: [['Stick', 'Run', 'move'], ['RT', 'Sprint'], ['left', 'Pass', 'pass'], ['down', 'Shoot', 'shoot'], ['up', 'Lob'], ['right', 'Through']],
    defend: [['down', 'Tackle, hold to chase', 'tackle'], ['up', 'Slide'], ['left', 'Switch', 'switch'], ['right', 'Keeper out']],
    head: [['down', 'Header'], ['left', 'Head pass'], ['up', 'Head clear']],
    hands: [['left', 'Throw'], ['right', 'Roll'], ['up', 'Kick'], ['down', 'Long kick']],
    dive: [['Stick', 'Pick your dive']],
    'Throw-in': [['left', 'Throw'], ['up', 'Long throw']],
    Corner: [['down', 'Cross'], ['left', 'Short']],
    'Free kick': [['down', 'Shoot'], ['left', 'Pass']],
    'Goal kick': [['left', 'Short'], ['down', 'Long']],
    Penalty: [['down', 'Shoot']],
  },
}
/** The bar of keys. A first-timer sees three of them, large. Thumbs have their buttons already. */
export function keyBar(device: Device, moment: Moment, first: boolean) {
  if (device === 'touch') return ''
  const list = bars[device][first && moment === 'attack' ? 'first' : first && moment === 'defend' ? 'firstDefend' : moment]
  return list.map(([key, word, lesson]) => `<span${lesson ? ` data-lesson="${lesson}"` : ''}>${drawn(key)}${word}</span>`).join('')
}

/** The fine keys under the two sliders at a dead ball. */
export const aimKeys: Record<Device, string> = {
  keys: '<span><kbd>←↑↓→</kbd> Target</span><span><kbd>J</kbd><kbd>L</kbd> Bend</span><span><kbd>−</kbd><kbd>+</kbd> Speed</span>',
  pad: '<span><kbd>Stick</kbd> Target</span><span><kbd>LB</kbd><kbd>RB</kbd> Bend</span>',
  touch: '',
}
type SetPiece = 'Throw-in' | 'Corner' | 'Free kick' | 'Goal kick' | 'Penalty'
/** How to take each kind of dead ball. Said the first few times, then the buttons speak for themselves. */
const taking: Record<Device, Record<SetPiece, string>> = {
  keys: {
    Corner: 'Aim with the arrow keys. [A] crosses, [S] plays it short.',
    'Throw-in': 'Aim with the arrow keys. [S] throws, [A] throws long.',
    'Free kick': 'Aim with the arrow keys. [D] shoots, [S] passes.',
    'Goal kick': 'Aim with the arrow keys. [S] plays it short, [A] kicks long.',
    Penalty: 'Aim with the arrow keys. Hold [D], let go to shoot.',
  },
  pad: {
    Corner: 'Aim with the stick. [down] crosses, [left] plays it short.',
    'Throw-in': 'Aim with the stick. [left] throws, [up] throws long.',
    'Free kick': 'Aim with the stick. [down] shoots, [left] passes.',
    'Goal kick': 'Aim with the stick. [left] plays it short, [down] kicks long.',
    Penalty: 'Aim with the stick. Hold [down], let go to shoot.',
  },
  touch: {
    Corner: 'Tap where it should go, then Cross or Pass.',
    'Throw-in': 'Tap a teammate, then Throw or Long.',
    'Free kick': 'Tap the goal or a teammate, then Shoot or Pass.',
    'Goal kick': 'Tap where it should go, then Pass or Long.',
    Penalty: 'Tap a corner of the goal, then hold Shoot.',
  },
}
export const setPiece = (kind: string): kind is SetPiece => kind in taking.keys
export const howToTake = (device: Device, kind: SetPiece) => taking[device][kind]
export const toStart: Record<Device, string> = {
  keys: 'Press [S] to start',
  pad: 'Press [left] to start',
  touch: 'Tap Pass to start',
}
export const toDive: Record<Device, string> = {
  keys: 'Pick your dive with the arrow keys',
  pad: 'Pick your dive with the stick',
  touch: 'Tap where to dive',
}

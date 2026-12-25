// How to play, as one picture: the real buttons in their real places, each with its name on it.
// Press one, on the screen or in your hand, and the line underneath says what it does.
import './guide.css'
import { deviceUsed, onDevice } from './device'
import { icon, keyArt } from './touchKeys'

export type Device = 'touch' | 'keys' | 'pad'
export type Mode = 'match' | 'break'

type Side = 'attack' | 'defend'
type Says = [name: string, what: string]
type Key = {
  id: string
  /** The words with the ball, and without it. */
  attack: Says
  defend?: Says
  art?: keyof typeof keyArt
  artDefend?: keyof typeof keyArt
  /** What is printed on the key, and the key codes that press it. */
  caps?: string
  codes?: string[]
}

const pass: Says = ['Pass', 'Tap for a short pass or hold for distance. Your teammate comes to meet it.']
const shoot: Says = ['Shoot', 'Near the goal, hold it, then let go in the green.']
const lob: Says = ['Lob', 'High over a defender, or into the box.']
const through: Says = ['Through', 'Rolls the ball into the space ahead of a runner.']
const tackle: Says = ['Tackle', 'Hold it to chase the ball. Tap when you are close.']
const swap: Says = ['Switch', 'Take over the player nearest the ball.']
const slide: Says = ['Slide', 'Reaches further, but a late one is a foul.']
const keeper: Says = ['Keeper', 'Tap to bring your keeper forward. Hold to keep him coming. He stays back when the ball is far away.']

const boards: Record<Device, Key[]> = {
  touch: [
    { id: 'run', attack: ['Move', 'Push gently to walk. Push to the rim to sprint. The ring turns gold at full speed.'] },
    { id: 'lob', attack: lob, defend: slide, art: 'lob', artDefend: 'slide' },
    { id: 'through', attack: through, defend: keeper, art: 'through', artDefend: 'keeper' },
    { id: 'pass', attack: pass, defend: swap, art: 'pass', artDefend: 'swap' },
    { id: 'shoot', attack: shoot, defend: tackle, art: 'shoot', artDefend: 'tackle' },
  ],
  keys: [
    { id: 'finesse', caps: 'Q', codes: ['KeyQ'], attack: ['Curl', 'Hold it while you shoot to curl the ball around the keeper.'], defend: swap },
    { id: 'dash', caps: 'W', codes: ['KeyW', 'ShiftLeft'], attack: ['Sprint', 'Hold it to run flat out. He gets tired, so let him breathe.'] },
    { id: 'through', caps: 'E', codes: ['KeyE'], attack: through, defend: keeper },
    { id: 'lob', caps: 'A', codes: ['KeyA'], attack: lob, defend: slide },
    { id: 'pass', caps: 'S', codes: ['KeyS'], attack: pass, defend: swap },
    { id: 'shoot', caps: 'D', codes: ['KeyD'], attack: [shoot[0], shoot[1] + ' Space works too.'], defend: tackle },
    { id: 'run', caps: '↑←↓→', codes: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], attack: ['Run', 'The arrow keys move your player, the one with the star.'] },
  ],
  pad: [
    { id: 'hold', caps: 'LT', attack: ['Shield', 'Hold it to keep your body between him and the ball.'], defend: ['Contain', 'Hold it to stay in front of the man with the ball.'] },
    { id: 'dash', caps: 'RT', attack: ['Sprint', 'Hold it to run flat out. He gets tired, so let him breathe.'] },
    { id: 'run', attack: ['Run', 'The left stick moves your player, the one with the star.'] },
    { id: 'lob', caps: 'Y', attack: lob, defend: slide },
    { id: 'pass', caps: 'X', attack: pass, defend: swap },
    { id: 'through', caps: 'B', attack: through, defend: keeper },
    { id: 'shoot', caps: 'A', attack: shoot, defend: tackle },
  ],
}
// Counterattack is always with the ball, and has no through ball. In its place you choose the curl.
const breakSays: Record<string, Says> = {
  pass: ['Pass', 'Face a teammate and tap. The ring shows who gets it.'],
  shoot: ['Shoot', 'Hold it, steer the crosshair, and let go in the green.'],
}
const bend: Record<Device, Partial<Key>> = {
  touch: { attack: ['Bend', 'Tap it to choose which way your shot curls. Or slide your thumb while you hold Shoot.'], art: 'bend' },
  keys: { caps: 'Z C', codes: ['KeyZ', 'KeyC'], attack: ['Bend', 'Z curls your shot to the left, C to the right.'] },
  pad: { caps: 'LB RB', attack: ['Bend', 'The shoulder buttons choose which way your shot curls.'] },
}
const breakBoard = (device: Device): Key[] => boards[device]
  .filter(({ id }) => !['finesse', 'hold', 'through'].includes(id))
  .map(({ defend, artDefend, ...key }) => ({ ...key, attack: breakSays[key.id] ?? key.attack }))
  .concat({ id: 'bend', ...bend[device] } as Key)

const receive: [string, string] = [
  'Receiving a pass',
  'The star turns blue as your teammate comes short. The white arrow at his feet points to the ball. Keep holding your direction to guide his first touch. Change direction early to take over his run. Use Through to lead a runner into space.',
]
const more: Record<Device, [string, string][]> = {
  touch: [
    ['Placing a shot', 'Slide your thumb off Shoot while you hold it. The crosshair shows where the ball is going, and opens when a shot is likely to miss.'],
    ['Aiming a pass', 'Hold Pass or Lob and slide your thumb the way you want the ball to go. The white ring shows who it is for. Amber means offside.'],
    receive,
    ['Corners, free kicks and throw-ins', 'Tap the spot you want, or drag the pitch. Pass plays it short, and the big button crosses, clears or shoots. Slide sideways off the button to bend it. The sliders set the exact height and speed.'],
    ['Saving a penalty', 'Tap one of the six zones in your goal. You can change your mind until the kick. The kicker usually runs towards the side he is aiming for.'],
    ['Your goalkeeper', 'Saves are automatic. With the ball in his hands you can walk him around, then throw, roll or kick it. Let it go within eight seconds, or the other side gets a corner. On Easy he clears it himself.'],
  ],
  keys: [
    ['Other shots', 'Hold Q for a curled shot, C for a low hard one or Z for a chip while you shoot. Aim with up and down.'],
    ['Aiming a pass', 'Hold S or A and turn the arrow with J or L. The white ring shows who it is for. Amber means offside. Hold Q with S for a one-two.'],
    receive,
    ['Shielding and containing', 'Hold C with the ball to shield it. Hold C without it to stay in front of the attacker.'],
    ['Corners, free kicks and throw-ins', 'The arrow keys move the target. S plays it short, A lobs it and D goes long or shoots. J and L bend it, and + and − change the speed.'],
    ['Saving a penalty', 'Choose one of six zones with the arrow keys. You can change your mind until the kick. The kicker usually runs towards the side he is aiming for.'],
    ['Your goalkeeper', 'Saves are automatic. With the ball in his hands, move him with the arrows, then S throws, E rolls, A kicks and D kicks long. Let it go within eight seconds, or the other side gets a corner. On Easy he clears it himself.'],
    ['Pause, camera, tactics and replays', 'Esc pauses. V changes the camera, T the tactics, and R replays the last play.'],
    ['Inspect a replay', 'K finds the action. Use [ and ] for events, comma and period for frames. V changes angles. Drag to orbit and scroll to zoom.'],
  ],
  pad: [
    ['Other shots', 'Hold LB for a curled shot or RB for a low hard one while you shoot. LB with a pass plays a one-two.'],
    receive,
    ['Corners, free kicks and throw-ins', 'The left stick moves the target. LB and RB bend the ball, and holding the button hits it harder.'],
    ['Saving a penalty', 'Choose one of six zones with the left stick. The kicker usually runs towards the side he is aiming for.'],
    ['Your goalkeeper', 'Saves are automatic. With the ball in his hands, move him with the stick, then X throws, B rolls, Y kicks and A kicks long. Let it go within eight seconds, or the other side gets a corner. On Easy he clears it himself.'],
    ['Pause, menus and replays', 'Start pauses. The D-pad moves through menus. In a replay the bumpers change the camera.'],
  ],
}
const names: Record<Device, string> = { touch: 'Touch', keys: 'Keyboard', pad: 'Controller' }
const order: Device[] = ['touch', 'keys', 'pad']
const board = (mode: Mode, device: Device) => mode === 'break' ? breakBoard(device) : boards[device]
const caps = (key: Key) =>
  key.id === 'run' && key.caps ? [...key.caps].map((c) => `<kbd>${c}</kbd>`).join('') : `<kbd>${key.caps}</kbd>`

export const guideSection = (mode: Mode) => `<section id="guide" class="guide" data-mode="${mode}" hidden>
  ${mode === 'match' ? '<div class="guideTurn" role="group" aria-label="Show the buttons"><button type="button" data-side="attack">With the ball</button><button type="button" data-side="defend">Without it</button></div>' : ''}
  ${order.map((device) => `<div class="guideBoard" id="page-${device}" data-device="${device}" hidden>${board(mode, device)
    .map((key) => `<button type="button" class="guideKey" data-key="${key.id}">${device === 'touch' ? key.id === 'run' ? '<i></i>' : '<em></em>' : key.caps ? caps(key) : '<i></i>'}<span></span></button>`)
    .join('')}<small>${device === 'touch' ? 'Tap a button' : device === 'keys' ? 'Press a key' : 'Choose a button'}</small></div>`).join('')}
  <p class="guideSays" role="status"><b></b><span></span></p>
  ${mode === 'match' ? order.map((device) => `<details class="guideMore" data-device="${device}" hidden><summary>More moves</summary>${more[device].map(([name, text]) => `<h4>${name}</h4><p>${text}</p>`).join('')}</details>`).join('') : ''}
  <p class="guideOther"><span>Show instead</span>${order.map((d) => `<button type="button" data-show="${d}">${names[d]}</button>`).join('')}</p>
</section>`
export const guideHtml = guideSection('match')

/** Wires the picture. The board for whatever is in the player's hands opens first. */
export function guide(root: HTMLElement) {
  const section = root.querySelector<HTMLElement>('#guide')!
  const mode = section.dataset.mode as Mode
  const all = <T extends HTMLElement>(s: string) => Array.from(section.querySelectorAll<T>(s))
  let device: Device = 'touch'
  let side: Side = 'attack'
  let lit = 'run'
  const says = (key: Key) => (side === 'defend' && key.defend) || key.attack
  function draw() {
    for (const el of all('.guideBoard,.guideMore')) el.hidden = el.dataset.device !== device
    for (const b of all('.guideTurn button')) b.setAttribute('aria-pressed', String(b.dataset.side === side))
    for (const b of all('.guideOther button')) b.hidden = b.dataset.show === device
    for (const key of board(mode, device)) {
      const b = section.querySelector<HTMLElement>(`#page-${device} [data-key="${key.id}"]`)!
      const [name] = says(key)
      b.querySelector('span')!.textContent = name
      b.setAttribute('aria-pressed', String(key.id === lit))
      const art = (side === 'defend' && key.artDefend) || key.art
      if (art) b.querySelector('em')!.innerHTML = icon(keyArt[art])
    }
    const now = board(mode, device).find((k) => k.id === lit)!
    const [name, what] = says(now)
    section.querySelector('.guideSays b')!.textContent = name
    section.querySelector('.guideSays span')!.textContent = what
  }
  function light(id: string) {
    lit = id
    draw()
  }
  function show(next: Device) {
    device = next
    lit = 'run'
    draw()
  }
  for (const b of all('.guideKey')) b.onclick = () => light(b.dataset.key!)
  for (const b of all('.guideTurn button')) b.onclick = () => {
    side = b.dataset.side as Side
    draw()
  }
  for (const b of all('.guideOther button')) b.onclick = () => {
    show(b.dataset.show as Device)
    root.querySelector('.menuBody')?.scrollTo({ top: 0 })
  }
  // The real keys light their picture, so he can try them before anybody is watching.
  addEventListener('keydown', (e) => {
    if (section.hidden || !root.hasAttribute('open') || device !== 'keys') return
    const key = board(mode, 'keys').find((k) => k.codes?.includes(e.code))
    if (key) light(key.id)
  })
  onDevice((next) => {
    // Somebody picks up a controller while he is reading.
    if (next === 'pad' && !section.hidden) show('pad')
  })
  return {
    show,
    open() {
      side = 'attack'
      show(deviceUsed())
    },
  }
}

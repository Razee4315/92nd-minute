// How to play, one page for each way of playing. The basics are a short list with a picture of the
// key or button. Everything else waits below, folded away until somebody wants it.
import { hasGamepad } from './pad'

export type Device = 'touch' | 'keys' | 'pad'
export const deviceNow = (): Device =>
  hasGamepad() ? 'pad' : matchMedia('(any-pointer: coarse)').matches ? 'touch' : 'keys'

const keys = (list: string) => list.split(' ').map((k) => `<kbd>${k}</kbd>`).join('')
const dot = (label: string, tone = '') => `<i class="dot ${tone}">${label}</i>`

type Row = [picture: string, name: string, what: string]
const basics: Record<Device, { attack: Row[]; defend: Row[] }> = {
  touch: {
    attack: [
      [dot('Stick', 'stick'), 'Run', 'Put your thumb low on the stick’s side and push. Push further to sprint.'],
      [dot('Pass', 'go'), 'Pass', 'Tap for a short pass. Hold for a longer one.'],
      [dot('Shoot', 'hot'), 'Shoot', 'Near the goal, hold, then let go in the green.'],
      [dot('Lob'), 'Lob', 'Over a defender, or into the box.'],
      [dot('Through'), 'Through ball', 'Into the space ahead of a runner.'],
    ],
    defend: [
      [dot('Tackle', 'hot'), 'Tackle', 'Hold to chase the ball. Tap when you are close.'],
      [dot('Switch', 'go'), 'Switch', 'Take the player nearest the ball.'],
      [dot('Slide'), 'Slide', 'Reaches further, but a late one is a foul.'],
      [dot('Keeper'), 'Keeper out', 'Hold to bring your goalkeeper off the line.'],
    ],
  },
  keys: {
    attack: [
      [keys('← ↑ ↓ →'), 'Run', 'Add W to sprint.'],
      [keys('S'), 'Pass', 'Tap for a short pass. Hold for a longer one.'],
      [keys('D'), 'Shoot', 'Near the goal, hold, then let go in the green. Space works too.'],
      [keys('A'), 'Lob', 'Over a defender, or into the box.'],
      [keys('E'), 'Through ball', 'Into the space ahead of a runner.'],
    ],
    defend: [
      [keys('D'), 'Tackle', 'Hold to chase the ball. Tap when you are close.'],
      [keys('Q'), 'Switch', 'Take the player nearest the ball.'],
      [keys('A'), 'Slide', 'Reaches further, but a late one is a foul.'],
      [keys('E'), 'Keeper out', 'Hold to bring your goalkeeper off the line.'],
      [keys('Esc'), 'Pause', 'Settings, substitutes and leaving the match.'],
    ],
  },
  pad: {
    attack: [
      [dot('L', 'stick'), 'Run', 'Left stick or D-pad. Right trigger sprints.'],
      [dot('Left', 'go'), 'Pass', 'Tap for a short pass. Hold for a longer one.'],
      [dot('Down', 'hot'), 'Shoot', 'Near the goal, hold, then let go in the green.'],
      [dot('Up'), 'Lob', 'Over a defender, or into the box.'],
      [dot('Right'), 'Through ball', 'Into the space ahead of a runner.'],
    ],
    defend: [
      [dot('Down', 'hot'), 'Tackle', 'Hold to chase the ball. Tap when you are close.'],
      [dot('Left', 'go'), 'Switch', 'Take the player nearest the ball.'],
      [dot('Up'), 'Slide', 'Reaches further, but a late one is a foul.'],
      [dot('Right'), 'Keeper out', 'Hold to bring your goalkeeper off the line.'],
      [dot('Start'), 'Pause', 'Settings, substitutes and leaving the match.'],
    ],
  },
}
const more: Record<Device, [string, string][]> = {
  touch: [
    ['Placing a shot', 'Slide your thumb off Shoot while you hold it. The crosshair shows where the ball is going, and opens when a shot is likely to miss.'],
    ['Aiming a pass', 'Hold Pass or Lob and slide your thumb the way you want the ball to go. The white ring shows who it is for. Amber means offside.'],
    ['Corners, free kicks and throw-ins', 'Tap the spot you want, or drag the pitch. Pass plays it short, and the big button crosses, clears or shoots. Slide sideways off the button to bend it. The sliders set the exact height and speed.'],
    ['Saving a penalty', 'Tap one of the six zones in your goal. You can change your mind until the kick. The kicker usually runs towards the side he is aiming for.'],
    ['Your goalkeeper', 'Saves are automatic. With the ball in his hands you can walk him around, then throw, roll or kick it. Let it go within eight seconds, or the other side gets a corner. On Rookie he clears it himself.'],
  ],
  keys: [
    ['Other shots', 'Hold Q for a finesse shot, C for a low driven one or Z for a chip while you shoot. Aim with up and down.'],
    ['Aiming a pass', 'Hold S or A and turn the arrow with J or L. The white ring shows who it is for. Amber means offside. Hold Q with S for a one-two.'],
    ['Shielding and containing', 'Hold C with the ball to shield it. Hold C without it to stay in front of the attacker.'],
    ['Corners, free kicks and throw-ins', 'The arrow keys move the target. S plays it short, A lobs it and D goes long or shoots. J and L bend it, and + and − change the speed.'],
    ['Saving a penalty', 'Choose one of six zones with the arrow keys. You can change your mind until the kick. The kicker usually runs towards the side he is aiming for.'],
    ['Your goalkeeper', 'Saves are automatic. With the ball in his hands, move him with the arrows, then S throws, E rolls, A kicks and D kicks long. Let it go within eight seconds, or the other side gets a corner. On Rookie he clears it himself.'],
    ['Camera, tactics and replays', 'V changes the camera, T the tactics, and R replays the last play.'],
  ],
  pad: [
    ['Other shots', 'Hold LB for a finesse shot or RB for a low driven one while you shoot. LB with a pass plays a one-two.'],
    ['Shielding and containing', 'Hold the left trigger with the ball to shield it, or without it to stay in front of the attacker.'],
    ['Corners, free kicks and throw-ins', 'The left stick moves the target. LB and RB bend the ball, and holding the button hits it harder.'],
    ['Saving a penalty', 'Choose one of six zones with the left stick. The kicker usually runs towards the side he is aiming for.'],
    ['Your goalkeeper', 'Saves are automatic. With the ball in his hands, move him with the stick, then left throws, right rolls, up kicks and down kicks long.'],
    ['Menus and replays', 'The D-pad moves through menus, and left or right changes a setting. In a replay the bumpers change the camera.'],
  ],
}
const names: Record<Device, string> = { touch: 'Touch', keys: 'Keyboard', pad: 'Controller' }
const order: Device[] = ['touch', 'keys', 'pad']
const rows = (list: Row[]) =>
  list.map(([picture, name, what]) => `<li><span class="key">${picture}</span><b>${name}</b><span>${what}</span></li>`).join('')

export const guideHtml = `<section id="guide" hidden>
  <div id="guideTabs" role="tablist" aria-label="How you play">${order.map((d) => `<button type="button" role="tab" id="tab-${d}" aria-controls="page-${d}" data-device="${d}">${names[d]}</button>`).join('')}</div>
  ${order.map((d) => `<div class="guidePage" role="tabpanel" id="page-${d}" aria-labelledby="tab-${d}" hidden>
    <h3>With the ball</h3><ul>${rows(basics[d].attack)}</ul>
    <h3>Without the ball</h3><ul>${rows(basics[d].defend)}</ul>
    <h3>More</h3>${more[d].map(([name, text]) => `<details><summary>${name}</summary><p>${text}</p></details>`).join('')}
  </div>`).join('')}
</section>`

/** Wires the tabs. The page for whatever is in the player's hands opens first. */
export function guide(root: HTMLElement) {
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('#guideTabs button'))
  function show(device: Device) {
    for (const tab of tabs) {
      const on = tab.dataset.device === device
      tab.setAttribute('aria-selected', String(on))
      tab.tabIndex = on ? 0 : -1
      root.querySelector<HTMLElement>('#page-' + tab.dataset.device)!.hidden = !on
    }
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => show(tab.dataset.device as Device)
    tab.onkeydown = (e) => {
      const step = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
      if (!step) return
      e.preventDefault()
      const next = tabs[(i + step + tabs.length) % tabs.length]
      next.click()
      next.focus()
    }
  })
  return { show, open: () => show(deviceNow()) }
}

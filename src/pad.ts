// Standard browser gamepad mapping. Buttons are edge-triggered so that
// holding shoot through a change of phase never starts another kick.
const BUTTONS = 20
let prev = new Uint8Array(BUTTONS)
let curr = new Uint8Array(BUTTONS)
let connectedCount = 0
const listeners = new Set<() => void>()

if (typeof window !== 'undefined') {
  window.addEventListener('gamepadconnected', (e: Event) => {
    const gp = (e as GamepadEvent).gamepad
    if (gp && gp.mapping !== 'standard') return
    connectedCount++
    for (const fn of listeners) fn()
  })
  window.addEventListener('gamepaddisconnected', (e: Event) => {
    const gp = (e as GamepadEvent).gamepad
    if (gp && gp.mapping !== 'standard') return
    connectedCount = Math.max(0, connectedCount - 1)
    if (connectedCount === 0) {
      prev.fill(0)
      curr.fill(0)
    }
  })
}

export function onGamepadConnect(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function hasGamepad() {
  return (
    connectedCount > 0 ||
    (typeof navigator !== 'undefined' &&
      Object.prototype.hasOwnProperty.call(navigator, 'getGamepads'))
  )
}

let activePad: Gamepad | null = null
/** Shakes the controller in the player's hands. Strengths 0 to 1: the heavy motor, then the light one. */
export function rumble(strong: number, weak: number, ms: number) {
  try {
    const shake = activePad?.vibrationActuator?.playEffect('dual-rumble', {
      duration: ms, strongMagnitude: strong, weakMagnitude: weak,
    })
    // Some controllers say no a moment later. It is only a shake.
    shake?.catch(() => {})
  } catch {
    /* No motors in this one. */
  }
}

export type PadState = {
  readonly connected: boolean
  /** Is any button down? */
  readonly any: boolean
  readonly forward: number
  readonly right: number
  readonly sprint: boolean
  readonly press: (i: number) => boolean
  readonly release: (i: number) => boolean
}

const falseFn = () => false
const NEUTRAL: PadState = Object.freeze({
  connected: false,
  any: false,
  forward: 0,
  right: 0,
  sprint: false,
  press: falseFn,
  release: falseFn,
})

const active = {
  connected: false,
  any: false,
  forward: 0,
  right: 0,
  sprint: false,
  press: (i: number) => i >= 0 && i < BUTTONS && curr[i] !== 0 && prev[i] === 0,
  release: (i: number) => i >= 0 && i < BUTTONS && curr[i] === 0 && prev[i] !== 0,
}

// One round dead zone for the stick, so slow diagonals are not pulled onto the axes.
function stick(pad: Gamepad, n: 0 | 1) {
  const x = pad.axes[0] ?? 0
  const y = pad.axes[1] ?? 0
  const size = Math.hypot(x, y)
  if (size < 0.14) return 0
  return ((n ? y : x) / size) * Math.min(1, (size - 0.14) / 0.8)
}

export function controller(): PadState {
  if (!hasGamepad()) return NEUTRAL
  const pads = navigator.getGamepads?.()
  let pad: Gamepad | null = null
  if (pads) {
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i]
      if (p?.connected && p.mapping === 'standard') {
        pad = p
        break
      }
    }
  }
  activePad = pad
  const tmp = prev
  prev = curr
  curr = tmp
  if (!pad) {
    curr.fill(0)
    active.connected = active.any = false
    active.forward = 0
    active.right = 0
    active.sprint = false
    return active
  }
  const buttons = pad.buttons
  const len = Math.min(BUTTONS, buttons.length)
  for (let i = 0; i < len; i++) curr[i] = buttons[i]?.pressed ? 1 : 0
  for (let i = len; i < BUTTONS; i++) curr[i] = 0
  active.connected = true
  active.any = curr.includes(1)
  active.forward = -stick(pad, 1) + curr[12] - curr[13]
  active.right = stick(pad, 0) + curr[15] - curr[14]
  active.sprint = curr[7] !== 0
  return active
}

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

export type PadState = {
  readonly connected: boolean
  readonly forward: number
  readonly right: number
  readonly sprint: boolean
  readonly press: (i: number) => boolean
  readonly release: (i: number) => boolean
}

const falseFn = () => false
const NEUTRAL: PadState = Object.freeze({
  connected: false,
  forward: 0,
  right: 0,
  sprint: false,
  press: falseFn,
  release: falseFn,
})

const active = {
  connected: false,
  forward: 0,
  right: 0,
  sprint: false,
  press: (i: number) => i >= 0 && i < BUTTONS && curr[i] !== 0 && prev[i] === 0,
  release: (i: number) => i >= 0 && i < BUTTONS && curr[i] === 0 && prev[i] !== 0,
}

function axis(pad: Gamepad, n: number) {
  const value = pad.axes[n] ?? 0
  return (Math.sign(value) * Math.max(0, Math.abs(value) - 0.17)) / 0.83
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
  const tmp = prev
  prev = curr
  curr = tmp
  if (!pad) {
    curr.fill(0)
    active.connected = false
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
  active.forward = -axis(pad, 1) + curr[12] - curr[13]
  active.right = axis(pad, 0) + curr[15] - curr[14]
  active.sprint = curr[7] !== 0
  return active
}

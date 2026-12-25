// What the player is using right now, by the last thing he touched. Words, pictures of buttons and focus follow it.
import type { Device } from './guide'

let used: Device =
  typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches ? 'touch' : 'keys'
const watchers = new Set<(device: Device) => void>()
export const deviceUsed = () => used
export function useDevice(device: Device) {
  if (device === used) return
  used = device
  for (const tell of watchers) tell(device)
}
/** Calls back whenever he changes from one to another. Returns a way to stop. */
export function onDevice(tell: (device: Device) => void) {
  watchers.add(tell)
  return () => watchers.delete(tell)
}
if (typeof addEventListener === 'function') {
  addEventListener('keydown', () => useDevice('keys'), true)
  addEventListener('pointerdown', (e) => useDevice(e.pointerType === 'mouse' ? 'keys' : 'touch'), true)
}

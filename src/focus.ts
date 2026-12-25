// Moving through a menu with arrow keys or a stick: to whatever lies that way on the screen.

const shown = (el: HTMLElement) => el.getClientRects().length > 0
/** Everything in this panel that can be chosen now. */
export const choices = (panel: ParentNode) =>
  [...panel.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],select,input,summary,[tabindex="0"]')].filter(shown)

/** Moves the focus one step. At the edge it stays where it is. */
export function moveFocus(panel: ParentNode, dx: number, dy: number, first?: HTMLElement | null) {
  // An open sheet of choices lies over the screen that asked, and is all there is to move through.
  panel = document.querySelector('dialog.choice[open]') ?? panel
  const list = choices(panel)
  const from = document.activeElement as HTMLElement | null
  if (!from || !list.includes(from)) {
    ;(first && list.includes(first) ? first : list[0])?.focus({ preventScroll: false })
    return
  }
  const a = from.getBoundingClientRect()
  const x = a.left + a.width / 2, y = a.top + a.height / 2
  let best: HTMLElement | undefined
  let least = Infinity
  for (const el of list) {
    if (el === from) continue
    const b = el.getBoundingClientRect()
    const ox = b.left + b.width / 2 - x, oy = b.top + b.height / 2 - y
    const along = ox * dx + oy * dy
    if (along < 4) continue
    // Left from a setting must not end at the button in the far corner. This much to the side is another way.
    const aside = dx ? Math.max(b.top - a.bottom, a.top - b.bottom) : Math.max(b.left - a.right, a.left - b.right)
    if (aside > along * 1.2) continue
    const cost = along + 2.2 * Math.abs(ox * dy) + 2.2 * Math.abs(oy * dx)
    if (cost < least) {
      least = cost
      best = el
    }
  }
  best?.focus({ preventScroll: false })
}

// The pause sheet of Free kicks and Counterattack: a short list first, every page with a way back, as in a match.
import './pauseSheet.css'
import { closeChoice } from './choice'
import { useDevice } from './device'
import { moveFocus } from './focus'
import type { PadState } from './pad'
import { segments } from './segments'
import { icon } from './touchKeys'

export type Row = { id: string; art: string; name: string; note: string }
export const art = {
  help: 'M9.5 9a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.1 1-1.1 2M12 17h.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  again: 'M4 12a8 8 0 1 0 3-6.2M4 4v5h5',
  settings: 'M4 7h9m5 0h2M4 17h2m5 0h9M13 4v6M9 14v6',
  best: 'M6 3h12v6c0 9-12 9-12 0zM6 5H2c0 4 1 6 5 6m11-6h4q0 6-5 6m-5 5v5m-4 0h8',
  leave: 'M14 4H5v16h9M10 12h11m-4-4 4 4-4 4',
  target: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
}
export const graphicsRow =
  '<div class="row">Graphics<select id="graphics"><option value="-1">Auto</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Fast</option></select></div>'
/** `pages` is the rest of the sheet. Each page is an element with its name in data-view, hidden at first. */
export const pauseSheet = (rows: Row[], pages: string) => `<dialog id="menu" aria-labelledby="menuTitle">
 <div class="menuHead"><button id="menuBack" hidden>${icon('M15 5l-7 7 7 7')}Back</button><h2 id="menuTitle"></h2><button id="close" aria-label="Close">${icon('M6 6l12 12M6 18L18 6')}</button></div>
 <div class="menuBody"><section class="pauseRows" data-view="pause" hidden><p id="pauseLine"></p>${rows
   .map((r) => `<button id="${r.id}">${icon(r.art)}<span><b>${r.name}</b><small>${r.note}</small></span></button>`)
   .join('')}</section>${pages}</div>
 <div class="menuFoot"><a class="leave" href="./">${icon(art.leave)}Leave</a><button class="gold" id="resume">Resume</button></div></dialog>`

type Page = { title: string; opened?: () => void }
export function pauseControls(pages: Record<string, Page>, hooks: { opened: () => void; closed: () => void }) {
  const dialog = document.getElementById('menu') as HTMLDialogElement
  const $ = (id: string) => dialog.querySelector<HTMLElement>('#' + id)!
  // The same buttons side by side as in the settings of a match.
  const lists = dialog.querySelectorAll<HTMLSelectElement>('#options select')
  lists.forEach(segments)
  let first = 'pause'
  let view = first
  function show(next: string) {
    view = next
    dialog.dataset.view = next
    for (const el of dialog.querySelectorAll<HTMLElement>('[data-view]')) el.hidden = el.dataset.view !== next
    $('menuTitle').textContent = pages[next].title
    $('menuBack').hidden = next === first
    dialog.querySelector<HTMLElement>('.leave')!.hidden = next !== 'pause'
    $('resume').textContent = first === 'pause' ? 'Resume' : 'Done'
    if (next === 'options') for (const list of lists) list.dispatchEvent(new Event('sync'))
    pages[next].opened?.()
    dialog.querySelector('.menuBody')!.scrollTop = 0
  }
  function open(at = 'pause') {
    if (dialog.open) return show(at)
    first = at
    show(at)
    dialog.showModal()
    dialog.querySelector('.menuBody')!.scrollTop = 0
    $('resume').focus({ preventScroll: true })
    hooks.opened()
  }
  function close() {
    if (dialog.open) dialog.close()
  }
  /** One step back: to the list, or into the game. */
  function back() {
    if (closeChoice()) return
    if (view === first) close()
    else show(first)
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    back()
  }
  dialog.onclose = hooks.closed
  $('menuBack').onclick = back
  $('close').onclick = $('resume').onclick = close
  dialog.addEventListener('keydown', (e) => {
    // A list or a slider keeps its own arrow keys.
    if (!e.key.startsWith('Arrow') || e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      moveFocus(dialog, Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
        Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'), $('resume'))
    }
  })
  return {
    show, open, close, back,
    get isOpen() { return dialog.open },
    /** The controller inside the sheet. */
    pad(pad: PadState) {
      if (pad.press(1)) return back()
      const dx = Number(pad.press(15)) - Number(pad.press(14))
      const dy = Number(pad.press(13)) - Number(pad.press(12))
      const on = document.activeElement
      if (on instanceof HTMLSelectElement && (dx || pad.press(0))) {
        on.selectedIndex = (on.selectedIndex + (dx || 1) + on.options.length) % on.options.length
        on.dispatchEvent(new Event('change', { bubbles: true }))
      } else if (dx || dy) moveFocus(dialog, dx, dy, $('resume'))
      else if (pad.press(0) && on instanceof HTMLElement && dialog.contains(on)) on.click()
    },
  }
}

/** Words follow the controller as soon as it is touched. */
export function feelPad(pad: PadState) {
  if (!pad.connected) return
  let touched = Math.abs(pad.forward) + Math.abs(pad.right) > 0.4
  for (let i = 0; i < 16 && !touched; i++) touched = pad.press(i)
  if (touched) useDevice('pad')
}

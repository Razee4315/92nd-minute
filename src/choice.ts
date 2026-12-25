// One sheet for every "pick one of these": pictures or plain rows, the chosen one marked, gone after the pick.
import './choice.css'
import { moveFocus } from './focus'

export type Option = {
  value: string
  name: string
  /** One short sentence on what it changes. */
  note?: string
  /** A picture from the game. Without pictures the options are rows. */
  image?: string
}
export type Question = { title: string; options: readonly Option[]; value: string; note?: string }

const cross = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18L18 6"/></svg>'
const tick = '<i class="choiceTick" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 13l5 5L19 7"/></svg></i>'
const steps: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}
type Host = Window & { minuteBack?: () => boolean }
let open: (() => void) | undefined

/** Closes the sheet without choosing. False when there is none, so Back can go on to its usual work. */
export function closeChoice() {
  if (!open) return false
  open()
  return true
}

/** Opens the sheet. `pick` is called with the new value, never when it is closed without choosing. */
export function choose(question: Question, pick: (value: string) => void): void {
  closeChoice()
  const { title, options, note } = question
  const sheet = document.createElement('dialog')
  sheet.className = 'choice'
  // Crests are drawings on a clear ground. Pictures of a place fill their tile.
  sheet.dataset.kind = !options[0]?.image ? 'rows' : options[0].image.startsWith('data:') ? 'crests' : 'pictures'
  sheet.style.setProperty('--n', String(options.length))
  sheet.setAttribute('aria-labelledby', 'choiceTitle')
  sheet.innerHTML = `<div class="choiceHead"><h2 id="choiceTitle"></h2><button type="button" class="choiceClose" aria-label="Close">${cross}</button></div>
<p class="choiceNote"></p><div class="choiceList" role="radiogroup" aria-labelledby="choiceTitle"></div>`
  const say = (el: Element, text = '') => {
    el.textContent = text
    ;(el as HTMLElement).hidden = !text
  }
  say(sheet.querySelector('h2')!, title)
  say(sheet.querySelector('.choiceNote')!, note)
  const list = sheet.querySelector('.choiceList')!
  let done = false
  const buttons = options.map((option) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.value = option.value
    b.setAttribute('role', 'radio')
    b.innerHTML = '<b></b><small></small>' + tick
    say(b.querySelector('b')!, option.name)
    say(b.querySelector('small')!, option.note)
    if (option.image) {
      const image = new Image()
      image.alt = ''
      image.decoding = 'async'
      image.draggable = false
      image.src = option.image
      b.prepend(image)
    }
    b.onclick = () => {
      if (done) return
      done = true
      mark(option.value)
      if (option.value !== question.value) pick(option.value)
      // Long enough to see the tick land, short enough never to wait for it.
      setTimeout(close, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 170)
    }
    list.append(b)
    return b
  })
  const mark = (value: string) => {
    for (const b of buttons) b.setAttribute('aria-checked', String(b.dataset.value === value))
  }
  mark(question.value)

  // It stays inside the screen that asked, so that a controller moving through that screen finds it.
  const asked = document.activeElement
  const host = asked?.closest('dialog[open],#lobby,#summary') ?? document.querySelector('main') ?? document.body
  host.append(sheet)
  const win = window as Host
  const usualBack = win.minuteBack
  function close() {
    if (open !== close) return
    open = undefined
    // Android's Back closes the sheet first, and then does what it did before.
    win.minuteBack = usualBack
    sheet.close()
    sheet.remove()
  }
  open = close
  win.minuteBack = () => {
    close()
    return true
  }
  sheet.onclose = close
  sheet.onclick = (e) => {
    if (e.target === sheet) {
      const r = sheet.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
    }
  }
  sheet.querySelector<HTMLButtonElement>('.choiceClose')!.onclick = close
  sheet.onkeydown = (e) => {
    // The screen underneath must not hear these keys.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
    const step = steps[e.key]
    if (!step) return
    e.preventDefault()
    moveFocus(sheet, ...step, first)
  }
  const first = buttons.find((b) => b.dataset.value === question.value) ?? buttons[0]
  sheet.showModal()
  first?.focus({ preventScroll: true })
  first?.scrollIntoView({ block: 'nearest' })
}

import { icon, keyArt } from './touchKeys'

export const touchOptions = `
  <label class="touchPref">Button size<output for="touchSize"></output><input id="touchSize" type="range" min="85" max="120" step="5" value="100"></label>
  <label class="touchPref">Transparency<output for="touchFade"></output><input id="touchFade" type="range" min="10" max="80" step="5" value="65"></label>
  <div class="touchSample" aria-hidden="true">
    <small>Preview</small>
    <span>${icon(keyArt.pass)}Pass</span><span>${icon(keyArt.shoot)}Shoot</span>
    <b>Hold to shoot</b>
  </div>`

/** Keep labels and rims readable even when the fill is nearly clear. */
export function configureTouch(parent: HTMLElement) {
  for (const id of ['touchSize', 'touchFade']) {
    const control = document.getElementById(id) as HTMLInputElement
    const output = control.previousElementSibling as HTMLOutputElement
    const key = '92.' + id
    try {
      const saved = localStorage.getItem(key)
      if (saved && Number(saved) >= +control.min && Number(saved) <= +control.max) control.value = saved
    } catch { /* Private mode still uses the current values. */ }
    const apply = () => {
      const n = control.valueAsNumber
      output.textContent = n + '%'
      control.setAttribute('aria-valuetext', output.textContent)
      if (id === 'touchSize') parent.style.setProperty('--pad-scale', String(n / 100))
      else parent.style.setProperty('--pad-alpha', String((100 - n) / 100))
    }
    control.oninput = apply
    control.onchange = () => {
      apply()
      try { localStorage.setItem(key, control.value) } catch { /* Session only. */ }
    }
    apply()
  }
}

/** A floating stick shared by full matches and Counterattack. Screen space
 * points down. Each mode converts that direction into its own camera axes.
 * Measure once per press so changing sides or rotating never leaves a stale
 * hit area. A second thumb on an action doesn't steal the first one. */
export function movementStick(
  root: HTMLElement,
  start: () => boolean,
  change: (x: number, y: number, running: boolean) => void,
  pulse: () => void,
) {
  const knob = root.firstElementChild as HTMLElement
  const chevrons = document.createElement('span')
  chevrons.className = 'paceRing'
  chevrons.setAttribute('aria-hidden', 'true')
  chevrons.innerHTML = '<svg viewBox="0 0 24 14"><path d="m4 11 8-5 8 5M6 6l6-4 6 4"/></svg>'
  root.append(chevrons)
  let pointer = -1, running = false
  let width = 0, homeX = 0, homeY = 0, ox = 0, oy = 0
  const shift = (x: number, y: number) => 'translate3d(' + x + 'px,' + y + 'px,0)'
  function float(x: number, y: number) {
    ox = x
    oy = y
    root.style.transform = shift(x - homeX, y - homeY)
  }
  function clear() {
    const id = pointer
    pointer = -1
    running = false
    if (id >= 0 && root.hasPointerCapture(id)) root.releasePointerCapture(id)
    change(0, 0, false)
    root.classList.remove('steering', 'sprinting')
    root.style.removeProperty('transform')
    knob.style.removeProperty('transform')
    chevrons.style.removeProperty('transform')
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return
    const dx = e.clientX - ox, dy = e.clientY - oy
    const distance = Math.hypot(dx, dy)
    const x = distance ? dx / distance : 0, y = distance ? dy / distance : 0
    const travel = distance / width
    // Trail an overextended thumb so it can reverse direction immediately.
    if (travel > .60) float(e.clientX - x * width * .60, e.clientY - y * width * .60)
    const tilt = Math.min(1, Math.max(0, (travel - .032) / .318))
    // Separate thresholds prevent speed chatter near the sprint ring.
    const out = travel >= (running ? .385 : .455)
    if (out !== running) {
      running = out
      root.classList.toggle('sprinting', out)
      if (out) pulse()
    }
    change(x * tilt, y * tilt, running)
    const radius = Math.min(distance, width * .426)
    knob.style.transform = shift(x * radius, y * radius)
    if (travel > .032) chevrons.style.transform = 'rotate(' + Math.atan2(x, -y) + 'rad)'
  }
  function take(e: PointerEvent) {
    if (pointer >= 0 || !start()) return
    const rect = root.getBoundingClientRect()
    if (!rect.width) return
    pointer = e.pointerId
    width = rect.width
    homeX = rect.left + width * .5
    homeY = rect.top + width * .5
    root.classList.add('steering')
    root.setPointerCapture(pointer)
    float(e.clientX, e.clientY)
    move(e)
  }
  root.onpointerdown = take
  root.onpointermove = move
  root.onpointerup = root.onpointercancel = root.onlostpointercapture = e => {
    if (e.pointerId === pointer) clear()
  }
  // The screen can rotate while a finger is still down. Discard the
  // old centre before it can become a run in the wrong direction.
  addEventListener('resize', () => { if (pointer >= 0) clear() })
  return { take, clear }
}

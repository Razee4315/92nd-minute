// A short list shown as buttons side by side, so that every choice is seen and takes one press.
// The select underneath stays as the thing that holds the value, and everything else talks to that.
export function segments(list: HTMLSelectElement) {
  const row = document.createElement('span')
  row.className = 'segments'
  row.setAttribute('role', 'radiogroup')
  row.setAttribute('aria-label', list.parentElement!.firstChild!.textContent!.trim())
  const buttons = Array.from(list.options, (option) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.textContent = option.text
    b.onclick = () => {
      if (list.value === option.value) return
      list.value = option.value
      list.dispatchEvent(new Event('change', { bubbles: true }))
    }
    row.append(b)
    return b
  })
  const sync = () => buttons.forEach((b, i) => b.setAttribute('aria-checked', String(i === list.selectedIndex)))
  list.addEventListener('change', sync)
  // For a value that was set from elsewhere, without the player choosing it here.
  list.addEventListener('sync', sync)
  list.hidden = true
  list.after(row)
  sync()
}

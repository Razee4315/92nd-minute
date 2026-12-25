// The buttons a thumb presses, drawn once and shared by every mode.
export const icon = (d: string) => '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>'
// Touch buttons carry a picture and a word. The word alone is the text content.
export const keyArt = {
  shoot: 'M20 9a5 5 0 1 1-10 0 5 5 0 0 1 10 0M3 21l6-6M3 14l4-3M10 21l3-4',
  pass: 'M3 12h13M11 7l5 5-5 5M20.5 12h.1',
  lob: 'M3 19Q8 1 19 14M19.5 7v7.5H12',
  keeper: 'M4 20V6h16v14M12 9v8m-3-3 3 3 3-3',
  through: 'M12 3v5m0 8v5M3 12h17M15 7l5 5-5 5',
  sprint: 'M5 5l7 7-7 7M12 5l7 7-7 7',
  tackle: 'M2.5 12h7M6 8l4 4-4 4M21.5 12h-7M18 8l-4 4 4 4',
  slide: 'M7.5 6.5h.1M8 11l5 4h8M3 20h18M9 15l4 0',
  bend: 'M6 21Q5 8 19 6m-4-4 5 4-3 6',
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
}
/** Dresses a button as one of the round keys. The match, Counterattack and the guide all use these. */
export function touchKey(id: string, label: string, art: keyof typeof keyArt) {
  const el = document.getElementById(id)!
  if (el.textContent !== label || el.dataset.art !== art) {
    el.dataset.art = art
    el.innerHTML = icon(keyArt[art]) + '<span>' + label + '</span>'
  }
}

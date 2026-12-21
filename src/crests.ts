import { teams } from './clubs'
import { fort, horse, markhor, polo } from './crestArt'

const [skd, shg, kpl, hnz, olg, sds] = teams

// Place an emblem from crestArt with its centre at x, y.
const emblem = (d: string, x: number, y: number, size: number, fill: string) =>
  `<path fill="${fill}" fill-rule="evenodd" transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 100})" d="${d}"/>`

// Two or three flat colours each and one big shape, so every club still reads
// in the scorebug and on a phone.
const badges = [
  // Skardu, the white horse above the painted terrace
  `<path fill="${skd.primary}" d="M4 4H96V64Q96 88 50 108Q4 88 4 64Z"/>
   <path fill="${skd.secondary}" d="M11 11H89V74H11Z"/>
   <path fill="${skd.secondary}" d="M11 74H89Q80 88 50 100.4Q20 88 11 74Z"/>
   <path fill="${skd.primary}" d="M11 74H89L83 82H17Z"/>
   <path fill="${skd.secondary}" d="M20 82L26 75 32 82ZM36 82L42 75 48 82ZM52 82L58 75 64 82ZM68 82L74 75 80 82Z"/>
   ${emblem(horse, 50, 43, 71, '#ffffff')}`,

  // Shigar, the fort tower
  `<path fill="${shg.secondary}" d="M50 2L95 24V104H5V24Z"/>
   <path fill="${shg.primary}" d="M50 9.5L88.5 28V97.5H11.5V28Z"/>
   ${emblem(fort, 50, 63, 65, shg.secondary)}`,

  // Khaplu, the bridge over the Shyok
  `<circle cx="50" cy="55" r="49" fill="${kpl.ink}"/>
   <circle cx="50" cy="55" r="43.5" fill="${kpl.primary}"/>
   <path fill="${kpl.secondary}" d="M27 25H34V67H27ZM66 25H73V67H66ZM7 58H93V65H7Z"/>
   <path fill="none" stroke="${kpl.secondary}" stroke-width="4.5" d="M8 52Q24 46 30.5 28Q50 66 69.5 28Q76 46 92 52"/>
   <path fill="none" stroke="${kpl.secondary}" stroke-width="3" d="M42 47V60M50 50V60M58 47V60"/>
   <path fill="none" stroke="${kpl.secondary}" stroke-width="5" d="M14 77Q23 70 32 77T50 77T68 77T86 77M26 89Q34 82 42 89T58 89T74 89"/>`,

  // Hunza, Lady Finger beside Ultar
  `<path fill="${hnz.secondary}" d="M50 1L97 22 90 74 50 109 10 74 3 22Z"/>
   <path fill="${hnz.primary}" d="M50 8L90 26 84 71 50 101 16 71 10 26Z"/>
   <path fill="${hnz.ink}" d="M14 66L34 44 43 54 54 19 65 50 72 42 86 62 84 71 50 101 16 71Z"/>
   <path fill="${hnz.secondary}" d="M54 19L65 50 60 60 56 50 50 66 45 78 43 54Z"/>
   <path fill="${hnz.primary}" d="M34 44L43 54 40 63 35 56 28 62ZM72 42L79 52 74 58 69 53 65 50Z"/>`,

  // Olding, free-style polo
  `<path fill="${olg.secondary}" d="M5 5H95V55Q95 106 50 106Q5 106 5 55Z"/>
   <path fill="${olg.primary}" d="M11 11H89V55Q89 100 50 100Q11 100 11 55Z"/>
   ${emblem(polo, 49, 51, 70, olg.secondary)}
   <circle cx="66" cy="87" r="4.6" fill="${olg.secondary}"/>`,

  // Sundus, the markhor
  `<path fill="${sds.secondary}" d="M50 1L97 28V82L50 109 3 82V28Z"/>
   <path fill="${sds.primary}" d="M50 8L91 31.5V78.5L50 102 9 78.5V31.5Z"/>
   ${emblem(markhor, 50, 54, 78, sds.secondary)}`,
]

// No fragments or external resources, so the same club can appear several times on a page.
export function crest(index: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="badge" viewBox="0 0 100 110" aria-hidden="true"><g stroke="none" stroke-linejoin="round">${badges[index]}</g></svg>`
}

const jerseyOutline = 'M19 3Q28 11 37 3L45 6 54 17 45 24 42 20V48H14V20L11 24 2 17 11 6Z'
const leftCuff = 'M3.4 15.3L12.1 22.1 10.6 23.9 2.1 17Z'
const rightCuff = 'M52.6 15.3L43.9 22.1 45.4 23.9 53.9 17Z'

export function shirtSvg(
  clubIndex: number,
  opts?: { gk?: boolean; number?: number; bare?: boolean },
): string {
  const club = teams[clubIndex] ?? teams[0]
  const gk = !!opts?.gk
  const base = gk ? club.keeperPrimary : club.primary
  const trim = gk ? club.keeperSecondary : club.secondary
  const ink = gk ? club.keeperSecondary : club.ink
  const collarColor = !gk && club.kitStyle === 'yoke' ? club.primary : trim

  let motif = ''
  if (gk) {
    motif =
      `<path fill="${trim}" d="M11 6L16.5 9.5 14 20 11 24 2 17ZM45 6L39.5 9.5 42 20 45 24 54 17Z"/>` +
      `<path fill="${trim}" fill-opacity="0.26" d="M14 21L42 14.5V19.5L14 26Z"/>` +
      `<path fill="${base}" d="${leftCuff}${rightCuff}"/>`
  } else {
    switch (club.kitStyle) {
      case 'stripes':
        motif =
          `<path fill="${trim}" d="M16.5 6.8L21.3 5V47.6H16.5ZM25.6 9.8Q28 10.8 30.4 9.8V47.6H25.6ZM34.7 5L39.5 6.8V47.6H34.7Z"/>` +
          `<path fill="${trim}" d="${leftCuff}${rightCuff}"/>`
        break
      case 'piping':
        motif =
          `<path fill="${trim}" d="M19.4 4.1L10.8 8.2 3.8 16.4 5.5 17.9 12 10.3 20.6 6.2ZM36.6 4.1L45.2 8.2 52.2 16.4 50.5 17.9 44 10.3 35.4 6.2Z"/>` +
          `<path fill="${trim}" d="M14 20.5H16V47.6H14ZM40 20.5H42V47.6H40Z"/>` +
          `<path fill="${trim}" d="${leftCuff}${rightCuff}"/>`
        break
      case 'sash':
        motif =
          `<path fill="${trim}" d="M15.8 7.5L22.6 6.2 42 35V46.5L35.4 47.6 14 15.8Z"/>` +
          `<path fill="${trim}" d="${leftCuff}${rightCuff}"/>`
        break
      case 'hoops':
        motif =
          `<path fill="${trim}" d="M14 15H42V19.1H14ZM14 23.4H42V27.5H14ZM14 31.8H42V35.9H14ZM14 40.2H42V44.3H14Z"/>` +
          `<path fill="${trim}" d="${leftCuff}${rightCuff}"/>`
        break
      case 'yoke':
        motif =
          `<path fill="${trim}" d="M19 3Q28 11 37 3L45 6 54 17 45 24 42 20V16.8Q28 20.8 14 16.8V20L11 24 2 17 11 6Z"/>` +
          `<path fill="${base}" d="${leftCuff}${rightCuff}"/>`
        break
      case 'chevron':
        motif =
          `<path fill="${trim}" d="M14 15.4L28 24.4 42 15.4V19.6L28 28.6 14 19.6ZM14 22.8L28 31.8 42 22.8V26.1L28 35.1 14 26.1Z"/>` +
          `<path fill="${trim}" d="${leftCuff}${rightCuff}"/>`
        break
    }
  }

  const numMarkup =
    opts?.number !== undefined
      ? `<text x="28" y="34.5" text-anchor="middle" font-family="Archivo,sans-serif" font-weight="800" font-size="15" fill="${ink}">${opts.number}</text>`
      : opts?.bare
        ? ''
        : `<circle cx="34.8" cy="14.2" r="1.8" fill="${ink}" fill-opacity="0.85"/>`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="shirt-svg" viewBox="0 0 56 50" aria-hidden="true">` +
    `<g stroke="none" stroke-linejoin="round">` +
    `<path fill="${base}" d="${jerseyOutline}"/>` +
    motif +
    `<path fill="#ffffff" fill-opacity="0.08" d="M19 3Q28 11 37 3L45 6 54 17 45 24 42 20V25Q28 22 14 25V20L11 24 2 17 11 6Z"/>` +
    `<path fill="none" stroke="${collarColor}" stroke-width="2.4" stroke-linecap="round" d="M18.8 3.2Q28 12.2 37.2 3.2"/>` +
    `<path fill="none" stroke="#14201c" stroke-opacity="0.35" stroke-width="1" stroke-linejoin="round" d="${jerseyOutline}"/>` +
    numMarkup +
    `</g></svg>`
  )
}

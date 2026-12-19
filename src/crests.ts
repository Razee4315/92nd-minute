import { teams } from './clubs'

// Compact cut letters keep the embroidery independent of installed fonts.
const letters: Record<string, string> = {
  A: 'M0 9V2L2 0H5L7 2V9H5V6H2V9ZM2 4H5V2H2Z',
  B: 'M0 0H5.5L7 1.5V3.5L6 4.5L7 5.5V7.5L5.5 9H0ZM2 1.8V3.6H5V1.8ZM2 5.4V7.2H5V5.4Z',
  C: 'M7 3H5V2H2V7H5V6H7V7.5L5.5 9H1.5L0 7.5V1.5L1.5 0H5.5L7 1.5Z',
  E: 'M0 0H7V2H2V3.6H6V5.4H2V7H7V9H0Z',
  F: 'M0 0H7V2H2V3.8H6V5.7H2V9H0Z',
  I: 'M0 0H2.3V9H0Z',
  L: 'M0 0H2V7H7V9H0Z',
  M: 'M0 9V0H2L3.5 3.5L5 0H7V9H5V4L3.5 7L2 4V9Z',
  N: 'M0 9V0H2L5 5V0H7V9H5L2 4V9Z',
  O: 'M0 1.5L1.5 0H5.5L7 1.5V7.5L5.5 9H1.5L0 7.5ZM2 2H5V7H2Z',
  Q: 'M0 1.5L1.5 0H5.5L7 1.5V7L6.3 7.7L7.5 9H5L4.6 8.5H1.5L0 7ZM2 2V6.5H3.4L2.8 5.6H4.6L5 6V2Z',
  R: 'M0 9V0H5.5L7 1.5V4.5L5.5 6L7.5 9H5L3.3 6H2V9ZM2 2H5V4H2Z',
  S: 'M7 2H2V3.5H5.5L7 5V7.5L5.5 9H0V7H5V5.5H1.5L0 4V1.5L1.5 0H7Z',
  T: 'M0 0H7V2H4.5V9H2.5V2H0Z',
  U: 'M0 0H2V7H5V0H7V7.5L5.5 9H1.5L0 7.5Z',
  Y: 'M0 0H2.3L3.5 3.5L4.7 0H7L4.5 6V9H2.5V6Z',
}

// Optional sweep is in degrees around the centre of the roundel.
function nameplate(word: string, y: number, width: number, height: number, ink: string, arc = 0) {
  const step = (letter: string) => (letter === 'I' ? 5 : 10)
  const total = [...word].reduce((n, c) => n + step(c), -3)
  let x = -total / 2
  const paths = [...word].map((c) => {
    const r = (step(c) - 3) / 2
    const a = (arc * (x + r)) / total
    const transform = arc ? `rotate(${a} 0 ${((55 - y) * 9) / height}) translate(${-r} 0)` : `translate(${x} 0)`
    x += step(c)
    return `<path transform="${transform}" d="${letters[c]}"/>`
  })
  return `<g fill="${ink}" fill-rule="evenodd" transform="translate(50 ${y}) scale(${width / total} ${height / 9})">${paths.join('')}</g>`
}

const [mar, nor, sol, bos, fer, aur] = teams
const gold = '#ffdf94'
const ivory = '#fff9e9'

const badges = [
  // Marina · a lateen sail over a claret and blue hull
  `<path fill="#081c48" stroke="${gold}" stroke-width="2.6" d="M5 12Q50 -5 95 12L91 61Q88 87 50 106Q12 87 9 61Z"/>
   <path fill="${mar.primary}" stroke="#b67e3d" stroke-width="1" d="M8 14Q50 -2 92 14L88 61Q85 85 50 103Q15 85 12 61Z"/>
   <path fill="${mar.secondary}" d="M12 30Q50 21 88 30L85 60Q83 74 71 83L50 85 29 83Q17 74 15 60Z"/>
   <path fill="${mar.primary}" d="M26 26H42V86H26ZM58 26H74V86H58Z"/>
   <path fill="#081c48" d="M11 28Q50 18 89 28L90 15Q50 0 10 15Z"/>
   <path fill="none" stroke="${gold}" stroke-width="1.5" d="M12 29Q50 19 88 29"/>
   ${nameplate('MARINA', 11.8, 52, 8, ivory)}
   <path fill="${gold}" d="M49 66V29H52L69 33 52 37V66Z"/>
   <path fill="${ivory}" d="M46 34Q37 49 19 60Q28 57 46 62ZM55 39Q65 53 81 60Q70 57 55 62Z"/>
   <path fill="#a9c6e8" d="M46 34Q45 49 37 57L46 62ZM55 39Q57 53 63 57L55 62Z"/>
   <path fill="#081c48" stroke="${gold}" stroke-width="2" d="M21 63Q50 70 79 63L66 77H34Z"/>
   <path fill="#081c48" d="M19 75Q29 68 42 73T65 73Q74 70 81 75Q74 88 50 101Q26 88 19 75Z"/>
   <path fill="${ivory}" d="M19 75Q28 66 45 73Q57 78 66 73Q75 69 81 75Q74 74 67 78Q54 84 42 78Q30 72 19 75Z"/>
   <path fill="#72bbeb" d="M30 82Q35 79 45 83T70 82Q62 92 46 88Q36 84 30 82Z"/>
   <path fill="${gold}" d="M45 93L50 90 55 93 50 96Z"/>`,

  // Norte · the pole star above a snow-capped pass
  `<circle cx="50" cy="55" r="47.5" fill="${nor.secondary}" stroke="${nor.primary}" stroke-width="2.7"/>
   <circle cx="50" cy="55" r="44" fill="${nor.primary}" stroke="#7d9bc1" stroke-width="1.5"/>
   <circle cx="50" cy="55" r="30.5" fill="${nor.secondary}" stroke="#aec5e5" stroke-width="2.2"/>
   ${nameplate('NORTE', 14, 47, 9.25, nor.secondary, 83)}
   <path fill="${nor.secondary}" d="M13 48L16 55 13 62 10 55ZM87 48L90 55 87 62 84 55Z"/>
   <path fill="#92bee8" d="M20.8 58L28 50 35 57 29 54 22 64ZM79.2 58L72 50 65 57 71 54 78 64Z"/>
   <path fill="#92bee8" d="M35 52L32 63 38 56ZM65 52L68 63 62 56Z"/>
   <path fill="${nor.primary}" d="M21 60L35 46 42 53 38 57 35 53 23 67ZM79 60L65 46 58 53 62 57 65 53 77 67Z"/>
   <path fill="${nor.primary}" d="M28 72L50 51 72 72 50 59Z"/>
   <path fill="#92bee8" d="M50 51L72 72 50 59ZM50 59L45 68 50 66 47 70 64 73H35Z"/>
   <path fill="${nor.primary}" d="M37 76H62L50 80Z"/>
   <path fill="${nor.primary}" stroke="${nor.secondary}" stroke-width="1.1" d="M50 27L53 36 64 39 53 42 50 49 47 42 36 39 47 36Z"/>
   <path fill="#89bde8" d="M50 27L53 36 50 39 64 39 53 42 50 39 50 49 47 42 50 39 36 39 47 36 50 39Z"/>
   <path fill="none" stroke="${nor.secondary}" stroke-width="1.7" d="M18 70Q24 83 36 89M82 70Q76 83 64 89"/>
   ${nameplate('CF', 87.5, 15, 8, nor.secondary)}`,

  // Sol · a peregrine silhouetted against a radiant disc
  `<path fill="${sol.secondary}" stroke="${gold}" stroke-width="2" d="M50 4L96 21 90 71 50 106 10 71 4 21Z"/>
   <path fill="${sol.primary}" d="M50 8L92 24 86 69 50 101 14 69 8 24Z"/>
   <path fill="${sol.secondary}" d="M50 12L88 26 82 68 50 96 18 68 12 26Z"/>
   <g transform="translate(50 49)" fill="${sol.primary}">
     ${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${(i - 5) * 20})" d="M-3 -22L0 -34 3 -22Z"/>`).join('')}
     <circle r="23"/>
   </g>
   <path fill="${sol.secondary}" d="M21 67L34 49 25 51Q35 41 45 40L31 36Q49 31 65 43Q84 46 76 62L70 58 59 60 50 74Z"/>
   <path fill="${ivory}" d="M24 68L43 48 34 50 48 43 40 38Q53 37 63 45L67 47 61 54Q49 55 44 66L43 61 35 68 36 64Z"/>
   <path fill="#fac04b" d="M64 48Q78 48 74 58Q72 54 64 55L59 55Z"/>
   <path fill="${sol.secondary}" d="M46 43L62 47L59 51H54Z"/>
   <circle cx="56" cy="47.3" r="1.6" fill="${sol.primary}"/>
   <path fill="${sol.secondary}" d="M23 71L50 68 77 71 50 95Z"/>
   ${nameplate('SOL', 71, 30, 9, sol.primary)}
   <path fill="${gold}" d="M46 85L50 82 54 85 50 88Z"/>`,

  // Bosque · crowned red deer and a pair of fir branches
  `<path fill="#003b32" stroke="${bos.secondary}" stroke-width="2.6" d="M9 9H91Q88 29 97 37L88 65Q82 92 50 105Q18 92 12 65L3 37Q12 29 9 9Z"/>
   <path fill="${bos.primary}" stroke="#5be3a0" stroke-width="1.2" d="M13 13H87Q84 29 93 38L84 65Q79 89 50 101Q21 89 16 65L7 38Q16 29 13 13Z"/>
   <path fill="#005442" d="M50 14H86Q83 29 92 38L83 65Q78 88 50 100Z"/>
   ${nameplate('BOSQUE', 16, 52, 8, ivory)}
   <path fill="#003a32" d="M14 28H86L63 32H37Z"/>
   ${[1, -1].map((k) => `<g transform="translate(50 0) scale(${k} 1)">
     <path fill="${bos.secondary}" d="M-5 57L-27 46 -32 31 -25 40 -26 31 -20 44 -13 47 -18 40 -18 33 -12 41 -8 34 -9 44 -2 53Z"/>
     <path fill="${ivory}" d="M-4 56L-20 44 -13 47 -18 40 -18 33 -12 41 -8 34 -9 44 -2 53Z"/>
     <path fill="#003a32" d="M0 91L-19 74 -17 64 -26 60 -33 48 -13 52 .2 46V91Z"/>
     <path fill="${bos.secondary}" d="M-12 63L-20 60 -28 52 -15 55ZM-9 83Q-12 75 -22 69L-17 77 -27 72Q-21 80 -9 83ZM-6 89Q-10 83 -21 82Q-16 88 -6 89Z"/>
     <path fill="${ivory}" d="M.5 49L-13 55 -15 66 -9 73 -7 81 .5 89V49Z"/>
     <path fill="${bos.secondary}" d="M.5 49L-13 55 -6 57 .5 71Z"/>
     <path fill="#003a32" d="M-13 61L-5 65 -3 74 -8 68 -11 68Z"/>
     <path fill="#f6cc6b" d="M-11 64L-6 66 -9 67Z"/>
   </g>`).join('')}
   <path fill="#003a32" d="M46 79L50 77 54 79 50 84Z"/>
   <path fill="${bos.secondary}" d="M44 92L50 94 56 92 50 97Z"/>`,

  // Ferro · the works train, flanked by two enamel wings
  `<path fill="#531a20" stroke="${fer.secondary}" stroke-width="2.3" d="M16 34V21L30 7H70L84 21V34H98L90 63 82 69V87L50 104 18 87V69L10 63 2 34Z"/>
   <path fill="${fer.primary}" d="M20 36V23L32 11H68L80 23V36H95L87 62 79 68V85L50 100 21 85V68L13 62 5 36Z"/>
   <path fill="#9e191e" d="M50 12H67L79 24V37H94L86 62 78 68V84L50 99Z"/>
   <path fill="#521821" d="M18 33L50 30 82 33V69L70 77 50 83 30 77 18 69Z"/>
   ${nameplate('FERRO', 18, 45, 9, fer.secondary)}
   <path fill="${fer.secondary}" d="M8 38H23V44H10ZM12 47H23V53H14ZM15 56H23V62H17ZM92 38H77V44H90ZM88 47H77V53H86ZM85 56H77V62H83Z"/>
   <path fill="${fer.secondary}" d="M23 34H77L73 39H71V59H29V39H27Z"/>
   <path fill="#521821" d="M33 39H67V58H33ZM40 33H60L57 45H43Z"/>
   <path fill="${fer.secondary}" d="M43 33H57L55 44H45Z"/>
   <path fill="${fer.secondary}" d="M24 62L25 57H31L32 62ZM68 62L69 57H75L76 62Z"/>
   <circle cx="50" cy="57" r="16" fill="${fer.secondary}" stroke="#521821" stroke-width="3"/>
   <circle cx="50" cy="57" r="12" fill="${fer.primary}"/>
   <path fill="${fer.secondary}" d="M46 48H58L56 52H50L49 54H56L54 58H48L47 61H42Z"/>
   <path fill="#521821" d="M24 63H76V71H24Z"/>
   <path fill="${fer.secondary}" d="M24 65H76V68H24ZM32 71H68L75 82H25Z"/>
   <path fill="#521821" d="M34 74H39L37 79H31ZM43 74H48V79H42ZM52 74H57L58 79H52ZM61 74H66L69 79H63Z"/>
   <path fill="${fer.secondary}" d="M38 86H62L50 93Z"/>`,

  // Aurora · a city skyline framed by the northern lights
  `<path fill="#23154b" stroke="${aur.secondary}" stroke-width="2.2" d="M2 29L50 4 98 29 87 71 50 106 13 71Z"/>
   <path fill="${aur.primary}" d="M6 31L50 8 94 31 83 69 50 101 17 69Z"/>
   <path fill="#4d2099" d="M50 8L94 31 83 69 50 101Z"/>
   <path fill="#23154b" d="M12 34L50 15 88 34 79 65 50 94 21 65Z"/>
   <path fill="#965af5" d="M12 33Q26 34 42 43L39 52Q28 45 15 46ZM53 30Q67 42 88 32L85 45Q71 51 60 47Z"/>
   <path fill="${aur.secondary}" d="M12 33Q26 34 42 43L40 47Q26 41 13 40ZM53 30Q67 42 88 32L87 38Q68 45 56 37Z"/>
   <path fill="#23154b" d="M17 50H22V44H28V55H32V48H38V57H60V53H66V41H72V47H78V43H83L79 65 50 94 21 65Z"/>
   <path fill="#9b5bf2" d="M22 62V47L26 49V60H30V52L34 54V62ZM67 62V47L71 45V58H74V50L78 48V62Z"/>
   <path fill="${ivory}" d="M23 66L50 22 77 66H65L50 40 35 66ZM41 66L50 50 59 66Z"/>
   <path fill="${aur.secondary}" d="M50 22L77 66H65L50 40ZM50 50L59 66H50Z"/>
   ${nameplate('CITY', 70, 29, 7, aur.secondary)}
   <path fill="${aur.secondary}" d="M46 83L50 80 54 83 50 87Z"/>`,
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
  const base = gk ? '#ff834e' : club.primary
  const trim = gk ? '#0d1a30' : club.secondary
  const darkInk = gk || clubIndex === 1 || clubIndex === 2
  const ink = darkInk ? '#061329' : clubIndex === 0 ? '#ffdd52' : '#ffffff'
  const collarColor = gk ? '#0d1a30' : club.kitStyle === 'yoke' ? club.primary : trim

  let motif = ''
  if (gk) {
    motif =
      `<path fill="${trim}" d="M11 6L16.5 9.5 14 20 11 24 2 17ZM45 6L39.5 9.5 42 20 45 24 54 17Z"/>` +
      `<path fill="${trim}" fill-opacity="0.26" d="M14 21L42 14.5V19.5L14 26Z"/>` +
      `<path fill="#ff834e" d="${leftCuff}${rightCuff}"/>`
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
      ? `<text x="28" y="34.5" text-anchor="middle" font-family="Barlow Condensed,Impact,sans-serif" font-style="italic" font-weight="800" font-size="16" fill="${ink}">${opts.number}</text>`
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
    `<path fill="none" stroke="#f6faff" stroke-opacity="0.85" stroke-width="1.5" stroke-linejoin="round" d="${jerseyOutline}"/>` +
    numMarkup +
    `</g></svg>`
  )
}

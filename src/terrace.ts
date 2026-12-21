// The painted terrace at the Shaheen Ground, drawn from data.
// Each course is a row of triangles on turquoise. One bay per tile is built
// from plain blocks whose edges step sideways as the courses go down.
const paint: Record<string, string> = {
  t: '#56c2e0',
  b: '#3f86c4',
  s: '#f2b82e',
  r: '#e23b2e',
  v: '#7a4fa3',
  l: '#3e9c5c',
  g: '#0d3b2a',
  w: '#f4efe4',
}

// Colours of successive triangles, left to right. An even count lets the
// pattern repeat without a seam.
const triangles = [
  'tstrtvtltstbtrtw',
  'btltstwtvtstltrt',
  'tvtsbttrtltwtstb',
  'rtstltbttvtstrlt',
]
// Blocks in the stepped bay: colour, then the units they reach on each course.
const bay: [string, number[]][] = [
  ['v', [3, 3, 3, 3]],
  ['r', [5, 6, 6, 7]],
  ['s', [8, 9, 10, 10]],
  ['g', [9, 10, 11, 12]],
  ['t', [14, 14, 14, 14]],
]
const BAY = 16
export const COURSES = 4
/** Half-triangles across one seamless tile: triangles, then the bay. */
export const UNITS = BAY + 14

export type Cell = { course: number; at: number; fill: string; points: Points }

type Points = [number, number][]
/** Trim a shape to a span so sections finish on a clean edge. */
function clip(points: Points, from: number, to: number) {
  for (const [edge, side] of [[from, 1], [to, -1]]) {
    const kept: Points = []
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length]
      if ((p[0] - edge) * side >= 0) kept.push(p)
      if ((p[0] - edge) * (q[0] - edge) < 0)
        kept.push([edge, p[1] + ((q[1] - p[1]) * (edge - p[0])) / (q[0] - p[0])])
    })
    points = kept
  }
  return points
}

/** Every painted shape between two units. x counts units and y counts courses. */
export function cells(from = 0, to = UNITS, courses = COURSES): Cell[] {
  const out: Cell[] = []
  const add = (course: number, fill: string, points: Points) => {
    points = clip(points, from, to)
    if (points.length > 2)
      out.push({ course, at: Math.min(...points.map((p) => p[0])), fill: paint[fill], points })
  }
  for (let x = Math.floor(from / UNITS) * UNITS; x < to; x += UNITS) {
    for (let y = 0; y < courses; y++) {
      const row = triangles[y % COURSES]
      for (let i = 0; i < BAY; i++) {
        const [flat, tip] = (i + y) % 2 ? [y, y + 1] : [y + 1, y]
        const left = x + i - 0.5
        add(y, row[i], clip([[left, flat], [left + 2, flat], [left + 1, tip]], x, x + BAY))
      }
      let start = x + BAY
      for (const [fill, reach] of bay) {
        const end = x + BAY + reach[y % COURSES]
        add(y, fill, [[start, y], [end, y], [end, y + 1], [start, y + 1]])
        start = end
      }
    }
  }
  return out
}

const RISE = 1.15
const number = (n: number) => String(Math.round(n * 100) / 100)
export const outline = (points: Cell['points'], size = 10) =>
  'M' + points.map(([x, y]) => number(x * size) + ' ' + number(y * size * RISE)).join('L') + 'Z'

/** One seamless tile as an SVG, with one path per colour. */
export function terrace(from = 0, to = UNITS, courses = COURSES) {
  const byColour = new Map<string, string>()
  for (const cell of cells(from, to, courses))
    byColour.set(cell.fill, (byColour.get(cell.fill) ?? '') + outline(cell.points))
  const w = (to - from) * 10,
    h = number(courses * 10 * RISE)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${from * 10} 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">` +
    `<path fill="${paint.t}" d="M${from * 10} 0h${w}v${h}h-${w}z"/>` +
    [...byColour].map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('') +
    '</svg>'
  )
}

/** The wall with every block still to be painted. Each one appears once
    --loaded passes its place, working along the courses from the ground up. */
export function loadingWall(units = UNITS, courses = 3) {
  const blocks = cells(0, units, courses)
    .filter((cell) => cell.points.length)
    .map((cell) => {
      const along = cell.at / units
      const spot = (cell.at * 7 + cell.course * 5) % 9
      const at = Math.max(3, Math.min(97, 88 * ((courses - 1 - cell.course) / courses * 0.45 + along * 0.72) + spot))
      return `<path style="--at:${Math.round(at)}%" fill="${cell.fill}" d="${outline(cell.points)}"/>`
    })
  return (
    `<svg class="wall" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${units * 10} ${number(courses * 10 * RISE)}" aria-hidden="true">` +
    blocks.join('') +
    '</svg>'
  )
}

/** Columns that rise one after another when a goal goes in. */
export function terraceColumns(count: number, width = 5) {
  return Array.from({ length: count }, (_, i) => {
    const from = (i * width) % UNITS
    return `<i style="--i:${i}">${terrace(from, from + width)}</i>`
  }).join('')
}

const encode = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`

/** Make the pattern available to stylesheets as a repeating background. */
export function paintTerrace(root: HTMLElement) {
  const image = (courses: number) =>
    encode(terrace(0, UNITS, courses).replace(/ preserveAspectRatio="none"| aria-hidden="true"/g, ''))
  root.style.setProperty('--terrace', image(COURSES))
  root.style.setProperty('--course', image(1))
  // The same course turned on its end, for upright edges.
  const long = UNITS * 10
  const across = 10 * RISE
  const paths = terrace(0, UNITS, 1).replace(/^<svg[^>]*>|<\/svg>$/g, '')
  root.style.setProperty(
    '--course-up',
    encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${across} ${long}"><g transform="matrix(0 1 1 0 0 0)">${paths}</g></svg>`),
  )
}

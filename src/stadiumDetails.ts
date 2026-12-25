import * as T from 'three'
import { canvas, daylight, matchNight, mobileGpu } from './stage'
import { teams } from './clubs'
import { screens, screenSize } from './nightStadium'
import { stadiumMood, stadiumUniforms } from './stadiumAtmosphere'

// ------------------------------------------------------------- scoreboards

const face = (weight: number, size: number) => `${weight} ${size}px Archivo, 'Segoe UI', sans-serif`
let board: ReturnType<typeof canvas> | null = null

// What the screens show. The canvas is only redrawn when one of these changes.
const shown = {
  live: false,
  home: '',
  away: '',
  homeScore: 0,
  awayScore: 0,
  rawClock: '',
  clock: '',
  banner: '',
  clubs: -1,
  side: 1,
}

function minuteOf(clock: string) {
  const colon = clock.indexOf(':')
  const minutes = colon > 0 ? parseInt(clock.slice(0, colon), 10) : NaN
  return Number.isNaN(minutes) ? clock : `${Math.max(0, minutes)}′`
}

const club = (index: number) => teams[((index % teams.length) + teams.length) % teams.length]

function draw() {
  if (!board) return
  const { ctx: c, tex } = board
  const w = 512, h = 192
  c.fillStyle = '#0f1b17'
  c.fillRect(0, 0, w, h)
  c.textBaseline = 'alphabetic'
  const home = club(stadiumMood.homeClub), away = club(stadiumMood.awayClub)
  if (!shown.live) {
    c.fillStyle = '#f4efe4'
    c.textAlign = 'center'
    c.font = face(850, 60)
    c.fillText('92nd Minute', w / 2, 116)
  } else if (shown.banner) {
    const scoring = shown.side > 0 ? home : away
    const who = shown.banner.trim().replace(/^GOAL[!\s·:,\-]*/i, '').trim()
    c.fillStyle = scoring.primary
    c.fillRect(0, 0, w, 122)
    c.fillStyle = scoring.ink
    c.textAlign = 'center'
    c.font = face(900, who ? 74 : 96)
    c.fillText('GOAL', w / 2, who ? 72 : 96)
    c.font = face(750, 30)
    if (who) c.fillText(who.slice(0, 24), w / 2, 107)
    c.fillStyle = '#f4efe4'
    c.font = face(850, 46)
    c.fillText(`${shown.home}  ${shown.homeScore}–${shown.awayScore}  ${shown.away}`, w / 2, 174)
  } else {
    for (const [team, x] of [[home, 0], [away, w - 26]] as const) {
      c.fillStyle = team.primary
      c.fillRect(x, 0, 26, h)
      c.fillStyle = team.secondary
      c.fillRect(x ? x : 20, 0, 6, h)
    }
    c.fillStyle = '#f4efe4'
    c.font = face(850, 50)
    c.textAlign = 'left'
    c.fillText(shown.home, 40, 102)
    c.textAlign = 'right'
    c.fillText(shown.away, w - 40, 102)
    c.textAlign = 'center'
    c.font = face(900, 66)
    c.fillText(`${shown.homeScore}–${shown.awayScore}`, w / 2, 107)
    c.fillStyle = '#f2b82e'
    c.font = face(750, 36)
    c.fillText(shown.clock, w / 2, 166)
  }
  tex.needsUpdate = true
}

/** Redraws the stadium screens, only when the score, minute, clubs or banner change. */
export function updateJumbotron(
  homeCode: string,
  awayCode: string,
  homeScore: number,
  awayScore: number,
  clockText: string,
  goalBanner?: string,
) {
  const banner = goalBanner ?? ''
  const same =
    shown.live &&
    homeCode === shown.home &&
    awayCode === shown.away &&
    homeScore === shown.homeScore &&
    awayScore === shown.awayScore &&
    banner === shown.banner &&
    stadiumMood.clubVersion === shown.clubs &&
    (!banner || stadiumMood.scoringClubSide === shown.side)
  if (same && clockText === shown.rawClock) return
  const clock = clockText === shown.rawClock ? shown.clock : minuteOf(clockText)
  shown.rawClock = clockText
  if (same && clock === shown.clock) return
  shown.live = true
  shown.home = homeCode
  shown.away = awayCode
  shown.homeScore = homeScore
  shown.awayScore = awayScore
  shown.clock = clock
  shown.banner = banner
  shown.clubs = stadiumMood.clubVersion
  shown.side = stadiumMood.scoringClubSide
  draw()
}

/** One shared score feed. Switching grounds must leave every screen connected. */
export function buildScreens(parent: T.Object3D, freestanding?: { x: number; y: number; z: number; w: number; h: number }) {
  if (!board) {
    board = canvas(512, 192)
    board.tex.anisotropy = mobileGpu ? 2 : 4
    draw()
    document.fonts?.load(face(850, 60)).then(draw)
  }
  const pos: number[] = [], uv: number[] = [], index: number[] = []
  const [w, h] = freestanding ? [freestanding.w, freestanding.h] : screenSize
  for (const { x, y, z } of freestanding ? [freestanding] : screens) {
    const turn = freestanding ? 0 : Math.atan2(52.5 - x, -z)
    const rx = Math.cos(turn), rz = -Math.sin(turn), fx = Math.sin(turn) * 0.02, fz = Math.cos(turn) * 0.02
    const i = pos.length / 3
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      pos.push(x + rx * a * w + fx, y + b * h, z + rz * a * w + fz)
      uv.push(a + 0.5, b + 0.5)
    }
    index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ map: board.tex, fog: false }))
  mesh.name = 'Scoreboards'
  mesh.matrixAutoUpdate = false
  parent.add(mesh)
}

// ------------------------------------------------------------ corner flags

/** Four poles and their cloth in one draw. They stand at every ground. */
export function buildCornerFlags(parent: T.Object3D) {
  const pos: number[] = [], corner: number[] = [], paint: number[] = [], index: number[] = []
  const pale = new T.Color(0xf4efe4), saffron = new T.Color(0xf2b82e), red = new T.Color(0xe23b2e)
  const wide = 0.38, tall = 0.27, steps = 7
  let phase = 0
  for (const x of [0, 105]) for (const z of [-34, 34]) {
    const put = (px: number, py: number, pz: number, along: number, c: T.Color) => {
      pos.push(px, py, pz)
      corner.push(x, z, phase, along)
      paint.push(c.r, c.g, c.b)
      return pos.length / 3 - 1
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, b = ((i + 1) / 6) * Math.PI * 2, r = 0.017
      const s = put(Math.cos(a) * r, 0, Math.sin(a) * r, -1, pale)
      put(Math.cos(b) * r, 0, Math.sin(b) * r, -1, pale)
      put(Math.cos(b) * r, 1.56, Math.sin(b) * r, -1, pale)
      put(Math.cos(a) * r, 1.56, Math.sin(a) * r, -1, pale)
      index.push(s, s + 1, s + 2, s, s + 2, s + 3)
    }
    // Two triangles of cloth, split along the diagonal like the painted steps.
    for (let i = 0; i < steps; i++) {
      const u0 = i / steps, u1 = (i + 1) / steps
      const low = 1.27, mid0 = low + tall * u0, mid1 = low + tall * u1, high = low + tall
      let s = put(u0 * wide, low, 0, u0, saffron)
      put(u1 * wide, low, 0, u1, saffron)
      put(u1 * wide, mid1, 0, u1, saffron)
      put(u0 * wide, mid0, 0, u0, saffron)
      index.push(s, s + 1, s + 2, s, s + 2, s + 3)
      s = put(u0 * wide, mid0, 0, u0, red)
      put(u1 * wide, mid1, 0, u1, red)
      put(u1 * wide, high, 0, u1, red)
      put(u0 * wide, high, 0, u0, red)
      index.push(s, s + 1, s + 2, s, s + 2, s + 3)
    }
    phase++
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('corner', new T.Float32BufferAttribute(corner, 4))
  g.setAttribute('paint', new T.Float32BufferAttribute(paint, 3))
  g.setIndex(index)
  const u = stadiumUniforms
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { time: u.time, motion: u.motion, windDir: u.windDir, windStrength: u.windStrength, matchNight, daylight },
    vertexShader: `
      attribute vec4 corner; attribute vec3 paint;
      uniform float time, motion, windStrength; uniform vec2 windDir; uniform bool matchNight, daylight;
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        float w = max(corner.w, 0.), fold = 0.;
        if (corner.w >= 0.) {
          vec2 dir = matchNight ? normalize(windDir) : vec2(1., 0.);
          float beat = w * 7.2 - time * (7.4 + 3.4 * windStrength) + corner.z * 1.73;
          float wave = matchNight ? sin(beat) * .045 * w * motion : 0.;
          fold = cos(beat) * w;
          p = vec3(dir.x * p.x - dir.y * wave, p.y - .03 * w * w, dir.y * p.x + dir.x * wave);
        }
        p.xz += corner.xy;
        vColor = paint * (1. + .18 * fold) * (daylight ? .95 : .72);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name = 'Corner flags'
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  parent.add(mesh)
}

import { teams } from './clubs'

export type HeadId = 'm301' | 'm001' | 'm007' | 'm010' | 'm019' | 'm021' | 'm026' | 'm300'

export type RGB = readonly [number, number, number]

export type HeadCalibration = {
  /** Clamped sRGB hex passed to athlete(p, head, toneHex) to align fabric.webp skin to the head. */
  toneHex: number
  /** Residual linear RGB multiplier after toneHex for heads lighter/cooler than fabric.webp. */
  bodyResidual: RGB
  /** Base melanin depth (0 = very fair, 1 = deep brown), used to calibrate SSS & cheek warmth. */
  melanin: number
  /** Threshold gating hair-tint mask on the forehead (higher protects receding hairlines like m010). */
  hairGate: number
  /** Calibrated normalScale strength when sharing head_normal.webp across faces. */
  normalScale: number
  /** Whether the head texture already bakes noticeable facial hair (e.g. m021 goatee). */
  bakedBeard: number
}

/**
 * Measured by tools/players/faces.py: linear RGB of each m*_head.webp's cheek and neck skin
 * against fabric.webp forearm/thigh skin so arms and legs match every head with zero seam.
 */
export const HEAD_CALIBRATION: Record<HeadId, HeadCalibration> = {
  m301: {
    toneHex: 0xfff1e9,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.34,
    hairGate: 0.12,
    normalScale: 0.52,
    bakedBeard: 0.62,
  },
  m001: {
    toneHex: 0xfffffd,
    bodyResidual: [1.095, 1.0, 1.0],
    melanin: 0.28,
    hairGate: 0.14,
    normalScale: 0.34,
    bakedBeard: 0.12,
  },
  m007: {
    toneHex: 0xb09c8f,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.70,
    hairGate: 0.07,
    normalScale: 0.34,
    bakedBeard: 0.15,
  },
  m010: {
    toneHex: 0xd8c3ba,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.50,
    hairGate: 0.10,
    normalScale: 0.34,
    bakedBeard: 0.80,
  },
  m019: {
    toneHex: 0xffffff,
    bodyResidual: [1.288, 1.082, 1.082],
    melanin: 0.20,
    hairGate: 0.15,
    normalScale: 0.34,
    bakedBeard: 0.0,
  },
  m021: {
    toneHex: 0xfefaf4,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.32,
    hairGate: 0.12,
    normalScale: 0.34,
    bakedBeard: 0.55,
  },
  m026: {
    toneHex: 0xf9ebe2,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.36,
    hairGate: 0.12,
    normalScale: 0.34,
    bakedBeard: 0.35,
  },
  m300: {
    toneHex: 0xe0d4be,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.48,
    hairGate: 0.10,
    normalScale: 0.26,
    bakedBeard: 0.40,
  },
}

export const ALL_HEADS: readonly HeadId[] = [
  'm301',
  'm001',
  'm007',
  'm010',
  'm019',
  'm021',
  'm026',
  'm300',
]

export function headToneHex(head: HeadId): number {
  return HEAD_CALIBRATION[head].toneHex
}

/**
 * Deterministic head assignment per squad roster slot (match.ts numbers + reserves + referee).
 * Designed so:
 * - Adjacent players in role order 0..10 (walkout anthem line) never repeat a head or skin tier.
 * - Free-kick wall + striker + keeper ([10, -1, -8, -6, -2, -16, -19]) have 7/7 distinct heads.
 * - Counterattack actors ([10, -1, -8, -6, 20, 21]) have 6/6 distinct heads.
 * - Referee (0) is distinct from both keepers (1 and -1) flanking him during the anthem.
 */
const ROSTER_HEADS: Record<number, HeadId> = {
  // Home starters (roles 0..10 -> [1, 20, 3, 4, 18, 8, 5, 21, 23, 10, 9])
  1: 'm019',
  20: 'm007',
  3: 'm021',
  4: 'm010',
  18: 'm300',
  8: 'm001',
  5: 'm007',
  21: 'm026',
  23: 'm019',
  10: 'm301',
  9: 'm300',
  // Away starters (roles 0..10 -> [-1, -2, -12, -16, -19, -8, -6, -7, -10, -20, -21])
  [-1]: 'm021',
  [-2]: 'm300',
  [-12]: 'm001',
  [-16]: 'm007',
  [-19]: 'm026',
  [-8]: 'm019',
  [-6]: 'm010',
  [-7]: 'm301',
  [-10]: 'm007',
  [-20]: 'm026',
  [-21]: 'm001',
  // Reserves ([2, 6, 11, 14, 17])
  2: 'm026',
  6: 'm007',
  11: 'm019',
  14: 'm300',
  17: 'm021',
  // Match officials: the referee, then the assistants on the far and the near line
  0: 'm010',
  100: 'm026',
  102: 'm001',
}

export function rosterHead(rosterId: number): HeadId {
  return ROSTER_HEADS[rosterId] ?? ALL_HEADS[Math.abs(rosterId) % ALL_HEADS.length]
}

export const HOME_NUMBERS = [1, 20, 3, 4, 18, 8, 5, 21, 23, 10, 9] as const
export const AWAY_NUMBERS = [-1, -2, -12, -16, -19, -8, -6, -7, -10, -20, -21] as const
export const RESERVE_NUMBERS = [2, 6, 11, 14, 17] as const

export type PositionCode = 'GK' | 'LB' | 'CB' | 'RB' | 'CM' | 'DM' | 'LW' | 'CF' | 'RW' | 'DF' | 'MF' | 'FW' | 'REF'

export type WristTape = 0 | 1 | 2 | 3

export type PlayerLookProfile = {
  head: HeadId
  /** Per-player linear RGB skin tone/undertone variation applied equally to face & body skin. */
  skinShift: RGB
  /** Total linear RGB multiplier for body skin after toneHex (bodyResidual * skinShift). */
  bodySkinMul: RGB
  /** Warm dermal subsurface scattering tint calibrated to melanin & undertone. */
  sssTint: RGB
  /** Subtle anatomical cheek/nose/ear warmth intensity. */
  flush: number
  /** Athletic skin sheen / sweat responsiveness (reduces T-zone & cheekbone roughness subtly). */
  skinSheen: number
  /** Natural hair albedo shift applied to scalp & opacity hair mesh. */
  hairTint: RGB
  /** Crown hair highlight sheen intensity. */
  hairSheen: number
  /** Facial hair / stubble density (0..0.72). */
  beard: number
  /** Natural iris tint color (hex). */
  irisHex: number
  /** Curated boot primary colorway (hex). */
  bootHex: number
  /** Curated boot heel/sole accent (hex). */
  bootAccentHex: number
  /** 0 = none, 1 = left wrist, 2 = right wrist, 3 = both wrists. */
  wristTape: WristTape
  /** True for the team's on-pitch captain. */
  captain: boolean
  /** Armband base & stripe colors when captain === true. */
  armbandPrimary: number
  armbandAccent: number
}

/** A single draw, persisted across fixtures, saves and both sets of shirt IDs.
 * Body colours are in linear space, measured against fabric.webp.
 */
export const featuredPlayers = [
  { name: 'Saqlain', mesh: 'v0', body: [1.01, .97, .94], build: -.56 },
  { name: 'Saqib', mesh: 'v1', body: [.88, .82, .74], build: -.17 },
  { name: 'Khurram', mesh: 'v2', body: [.91, .86, .83], build: .21 },
  { name: 'Anas', mesh: 'v3', body: [.92, .88, .81], build: .34 },
  { name: 'Sami', mesh: 'v4', body: [.88, .79, .74], build: .26 },
  { name: 'Ali', mesh: 'v5', body: [.84, .79, .75], build: -.09 },
] as const
export type FeaturedPlayer = typeof featuredPlayers[number]

export type PlayerIdentity = {
  club: number
  role: number
  number: number
  firstName: string
  /** Display surname used in HUD, lineup board, ratings, and substitutions. */
  name: string
  fullName: string
  /** Uppercase surname printed on the back of the jersey. */
  kitName: string
  position: PositionCode
  reserve: boolean
  look: PlayerLookProfile
  featured?: FeaturedPlayer
}

type RawMember = readonly [firstName: string, surname: string, position: PositionCode]

type RawClubRoster = {
  starters: readonly RawMember[]
  reserves: readonly RawMember[]
  captainRole: number
}

// 90 fictional squad players and the six featured centre forwards.
const RAW_CLUB_ROSTERS: readonly RawClubRoster[] = [
  // 0: Skardu
  {
    captainRole: 3,
    starters: [
      ['Muhammad', 'Sadiq', 'GK'],
      ['Ghulam', 'Abbas', 'LB'],
      ['Ghulam', 'Hussain', 'CB'],
      ['Muhammad', 'Karim', 'CB'],
      ['Fida', 'Hussaini', 'RB'],
      ['Zakir', 'Haidri', 'CM'],
      ['Muhammad', 'Ibrahim', 'DM'],
      ['Hassan', 'Askari', 'CM'],
      ['Kazim', 'Zaidi', 'LW'],
      ['', featuredPlayers[0].name, 'CF'],
      ['Sajjad', 'Jafri', 'RW'],
    ],
    reserves: [
      ['Baqir', 'Naqvi', 'DF'],
      ['Muhammad', 'Mehdi', 'MF'],
      ['Ghulam', 'Rasool', 'FW'],
      ['Shabbir', 'Ansari', 'MF'],
      ['Ali', 'Turabi', 'FW'],
    ],
  },
  // 1: Shigar
  {
    captainRole: 3,
    starters: [
      ['Akhtar', 'Hassan', 'GK'],
      ['Muhammad', 'Yousuf', 'LB'],
      ['Ghulam', 'Nabi', 'CB'],
      ['Syed', 'Murtaza', 'CB'],
      ['Muhammad', 'Ismail', 'RB'],
      ['Liaqat', 'Malik', 'CM'],
      ['Ghulam', 'Mustafa', 'DM'],
      ['Muhammad', 'Kazim', 'CM'],
      ['Ghulam', 'Haider', 'LW'],
      ['', featuredPlayers[1].name, 'CF'],
      ['Ahmed', 'Mir', 'RW'],
    ],
    reserves: [
      ['Nazir', 'Ahmed', 'DF'],
      ['Muhammad', 'Sharif', 'MF'],
      ['Zahid', 'Bashir', 'FW'],
      ['Ali', 'Akbar', 'MF'],
      ['Ghulam', 'Jafar', 'FW'],
    ],
  },
  // 2: Khaplu
  {
    captainRole: 3,
    starters: [
      ['Muhammad', 'Iqbal', 'GK'],
      ['Ghulam', 'Qadir', 'LB'],
      ['Abdul', 'Rahim', 'CB'],
      ['Muhammad', 'Yaqoob', 'CB'],
      ['Mehboob', 'Saleem', 'RB'],
      ['Abdul', 'Hameed', 'CM'],
      ['Muhammad', 'Ilyas', 'DM'],
      ['Shah', 'Nawaz', 'CM'],
      ['Abdul', 'Wahab', 'LW'],
      ['', featuredPlayers[2].name, 'CF'],
      ['Abdul', 'Khaliq', 'RW'],
    ],
    reserves: [
      ['Muhammad', 'Siddiq', 'DF'],
      ['Abdul', 'Rauf', 'MF'],
      ['Noor', 'Anwar', 'FW'],
      ['Ghulam', 'Rabbani', 'MF'],
      ['Muhammad', 'Younus', 'FW'],
    ],
  },
  // 3: Hunza
  {
    captainRole: 3,
    starters: [
      ['Karim', 'Baig', 'GK'],
      ['Amin', 'Khan', 'LB'],
      ['Sher', 'Aziz', 'CB'],
      ['Muhammad', 'Rafiq', 'CB'],
      ['Didar', 'Shah', 'RB'],
      ['Nasir', 'Hayat', 'CM'],
      ['Ali', 'Madad', 'DM'],
      ['Sultan', 'Mahmood', 'CM'],
      ['Rehmat', 'Nazar', 'LW'],
      ['', featuredPlayers[3].name, 'CF'],
      ['Ghulam', 'Murad', 'RW'],
    ],
    reserves: [
      ['Ali', 'Gohar', 'DF'],
      ['Noor', 'Alam', 'MF'],
      ['Muhammad', 'Amin', 'FW'],
      ['Shah', 'Sohail', 'MF'],
      ['Muhammad', 'Arif', 'FW'],
    ],
  },
  // 4: Olding
  {
    captainRole: 3,
    starters: [
      ['Muhammad', 'Hanif', 'GK'],
      ['Ghulam', 'Sarwar', 'LB'],
      ['Muhammad', 'Taqi', 'CB'],
      ['Syed', 'Baqir', 'CB'],
      ['Ali', 'Naqi', 'RB'],
      ['Mehdi', 'Kazmi', 'CM'],
      ['Muhammad', 'Aslam', 'DM'],
      ['Haji', 'Qasim', 'CM'],
      ['Ali', 'Asghar', 'LW'],
      ['', featuredPlayers[4].name, 'CF'],
      ['Muhammad', 'Shabbir', 'RW'],
    ],
    reserves: [
      ['Nisar', 'Rizvi', 'DF'],
      ['Muhammad', 'Ayub', 'MF'],
      ['Zakir', 'Abidi', 'FW'],
      ['Ghulam', 'Nasir', 'MF'],
      ['Muhammad', 'Zaheer', 'FW'],
    ],
  },
  // 5: Sundus
  {
    captainRole: 3,
    starters: [
      ['Muhammad', 'Dawood', 'GK'],
      ['Ghulam', 'Yaseen', 'LB'],
      ['Muhammad', 'Ashraf', 'CB'],
      ['Muhammad', 'Sulaiman', 'CB'],
      ['Haji', 'Yahya', 'RB'],
      ['Syed', 'Mujtaba', 'CM'],
      ['Muhammad', 'Idrees', 'DM'],
      ['Ali', 'Nazim', 'CM'],
      ['Muhammad', 'Imran', 'LW'],
      ['', featuredPlayers[5].name, 'CF'],
      ['Muhammad', 'Tahir', 'RW'],
    ],
    reserves: [
      ['Sher', 'Akram', 'DF'],
      ['Muhammad', 'Riaz', 'MF'],
      ['Hussain', 'Aqeel', 'FW'],
      ['Syed', 'Musavi', 'MF'],
      ['Muhammad', 'Adil', 'FW'],
    ],
  },
]

function hashString(input: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

function unit(seed: number, salt: number): number {
  let x = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0
  x ^= x >>> 16
  x = Math.imul(x, 0x7feb352d) >>> 0
  x ^= x >>> 15
  x = Math.imul(x, 0x846ca68b) >>> 0
  x ^= x >>> 16
  return (x >>> 0) / 4294967296
}

// Curated modern boot palettes: [upper, heel/sole accent]
const BOOT_PALETTES: readonly (readonly [number, number])[] = [
  [0xe4f14a, 0x18202c], // volt lime / obsidian
  [0xe83b24, 0xf6f3ea], // solar crimson / ivory
  [0x191d28, 0xd8b454], // obsidian / brushed gold
  [0xf6f3e8, 0x1c3d82], // pearl ivory / royal
  [0x24b9e6, 0x121926], // glacier cyan / slate
  [0xf27121, 0x161c28], // ember orange / charcoal
  [0x2b5ce0, 0xf2f6ff], // cobalt / ice white
  [0x12a67a, 0x121924], // emerald / obsidian
  [0xd9266d, 0xf9f4ee], // berry / pearl
  [0xdab549, 0x171b24], // champagne gold / onyx
]

// Natural skin undertone & lightness variations grouped by base melanin tier so
// every player stays lifelike and seamlessly matched between face and body.
const LIGHT_SHIFTS: readonly RGB[] = [
  [1.04, 1.03, 1.02], // bright porcelain
  [1.02, 0.99, 0.97], // rosy fair
  [0.98, 0.95, 0.91], // warm sunlit fair
  [0.94, 0.91, 0.86], // light olive-warm
  [1.00, 0.98, 0.96], // neutral fair
  [0.92, 0.87, 0.82], // light tan
]

const MEDIUM_SHIFTS: readonly RGB[] = [
  [1.04, 1.01, 0.97], // warm peach
  [0.98, 0.96, 0.93], // neutral medium
  [0.93, 0.89, 0.83], // Mediterranean olive
  [0.88, 0.83, 0.77], // golden tan
  [0.96, 0.90, 0.84], // sun-bronzed warm
  [0.84, 0.79, 0.73], // deep olive-bronze
]

const BROWN_SHIFTS: readonly RGB[] = [
  [1.08, 1.04, 0.99], // warm honey-brown
  [1.00, 0.98, 0.96], // natural rich brown
  [0.93, 0.90, 0.87], // deep chestnut
  [1.04, 0.98, 0.92], // golden amber-brown
  [0.88, 0.85, 0.83], // cool espresso-brown
  [0.96, 0.93, 0.90], // warm mahogany
]

const BROWN_HAIR: readonly RGB[] = [
  [0.64, 0.62, 0.61], // jet / near-black
  [0.78, 0.75, 0.73], // deep espresso
  [1.00, 0.97, 0.94], // natural medium brown
  [1.14, 0.96, 0.80], // warm chestnut
  [1.22, 0.90, 0.72], // subtle dark auburn
  [0.90, 0.88, 0.86], // cool ash brown
]

const DARK_HAIR: readonly RGB[] = [
  [0.82, 0.82, 0.84], // deep jet black
  [1.00, 0.98, 0.96], // natural charcoal-black
  [1.16, 1.04, 0.92], // warm dark espresso
  [1.24, 1.06, 0.88], // sun-warmed dark brown
]

const LIGHT_IRISES = [0x9ec8d9, 0x89a896, 0xa8926d, 0x7f93a8, 0x8f7c66] as const
const MEDIUM_IRISES = [0x7e644a, 0x99805b, 0x8a9d82, 0x6f5a46, 0x8fa8b2] as const
const DARK_IRISES = [0x594433, 0x6b513b, 0x4c3a2c, 0x7a5e45] as const

const ARMBAND_STYLES: readonly (readonly [number, number])[] = [
  [0xe23b2e, 0xf4efe4], // Skardu heart red / limewash
  [0xf7f4ea, 0x0f7a4a], // Shigar limewash / green
  [0x0c2f3d, 0xf2b82e], // Khaplu deep river / saffron
  [0x1b1f24, 0xfbfaf5], // Hunza ink / snow
  [0xf6ead0, 0xc8281f], // Olding cream / red
  [0xf2b82e, 0x5a3a8e], // Sundus saffron / violet
]

function buildLook(
  head: HeadId,
  seedKey: string,
  clubIndex: number,
  captain: boolean,
  isKeeper: boolean,
  isOfficial: boolean,
): PlayerLookProfile {
  const h = hashString(seedKey)
  const cal = HEAD_CALIBRATION[head]

  const shiftPool =
    cal.melanin < 0.22 ? LIGHT_SHIFTS : cal.melanin < 0.55 ? MEDIUM_SHIFTS : BROWN_SHIFTS
  const skinShift: RGB = isOfficial
    ? [0.98, 0.96, 0.94]
    : shiftPool[Math.floor(unit(h, 1) * shiftPool.length)]

  const bodySkinMul: RGB = [
    +(cal.bodyResidual[0] * skinShift[0]).toFixed(4),
    +(cal.bodyResidual[1] * skinShift[1]).toFixed(4),
    +(cal.bodyResidual[2] * skinShift[2]).toFixed(4),
  ]

  // Calibrated dermal SSS color: rosy-peach for fair, golden-terracotta for medium,
  // amber-mahogany for deep brown skin.
  const shiftLuma = 0.3 * skinShift[0] + 0.59 * skinShift[1] + 0.11 * skinShift[2]
  const effMelanin = Math.max(0.05, Math.min(0.95, cal.melanin + (1 - shiftLuma) * 0.45))
  const sssTint: RGB = [
    +(0.24 - 0.065 * effMelanin).toFixed(4),
    +(0.088 - 0.022 * effMelanin).toFixed(4),
    +(0.056 - 0.025 * effMelanin).toFixed(4),
  ]

  // Natural cheek/nose vascular flush softens as melanin rises.
  const flush = +((0.048 - 0.026 * effMelanin) * (0.8 + 0.4 * unit(h, 2))).toFixed(4)
  const skinSheen = +(0.52 + 0.36 * unit(h, 3)).toFixed(3)

  const hairPool =
    cal.melanin > 0.45 ? DARK_HAIR : BROWN_HAIR
  const hairTint: RGB = isOfficial
    ? [0.86, 0.84, 0.82]
    : hairPool[Math.floor(unit(h, 4) * hairPool.length)]
  const hairSheen = +(cal.melanin > 0.55 ? 0.18 + 0.12 * unit(h, 5) : 0.22 + 0.16 * unit(h, 5)).toFixed(3)

  // Stubble/beard: respect baked facial hair on m021 and keep official clean-shaven.
  const rawBeard = unit(h, 6)
  const beard = isOfficial
    ? 0.08
    : +(
        cal.bakedBeard > 0.3
          ? 0.02 + 0.14 * rawBeard
          : rawBeard > 0.42
            ? ((rawBeard - 0.42) / 0.58) * 0.5
            : 0
      ).toFixed(3)

  const irisPool =
    cal.melanin < 0.22 ? LIGHT_IRISES : cal.melanin < 0.55 ? MEDIUM_IRISES : DARK_IRISES
  const irisHex = irisPool[Math.floor(unit(h, 7) * irisPool.length)]

  const [bootHex, bootAccentHex] = isOfficial
    ? [0x171a22, 0x353c4d]
    : BOOT_PALETTES[Math.floor(unit(h, 8) * BOOT_PALETTES.length)]

  // ~32% of outfield players wear crisp athletic wrist tape on left, right, or both wrists.
  let wristTape: WristTape = 0
  if (!isKeeper && !isOfficial) {
    const tapeRoll = unit(h, 9)
    if (tapeRoll > 0.88) wristTape = 3
    else if (tapeRoll > 0.77) wristTape = 2
    else if (tapeRoll > 0.66) wristTape = 1
  }

  const [armbandPrimary, armbandAccent] =
    ARMBAND_STYLES[((clubIndex % ARMBAND_STYLES.length) + ARMBAND_STYLES.length) % ARMBAND_STYLES.length]

  return {
    head,
    skinShift,
    bodySkinMul,
    sssTint,
    flush,
    skinSheen,
    hairTint,
    hairSheen,
    beard,
    irisHex,
    bootHex,
    bootAccentHex,
    wristTape,
    captain,
    armbandPrimary,
    armbandAccent,
  }
}

function clampClub(clubIndex: number): number {
  const n = teams.length
  return ((Math.trunc(clubIndex) % n) + n) % n
}

export type ClubRoster = {
  club: number
  starters: readonly PlayerIdentity[]
  reserves: readonly PlayerIdentity[]
}

/** Precomputed rosters for all six clubs. */
export const clubRosters: readonly ClubRoster[] = RAW_CLUB_ROSTERS.map((raw, club) => {
  const starters: PlayerIdentity[] = raw.starters.map(([firstName, name, position], role) => {
    const number = HOME_NUMBERS[role]
    const head = rosterHead(number)
    return {
      club,
      role,
      number,
      firstName,
      name,
      fullName: firstName ? `${firstName} ${name}` : name,
      featured: position === 'CF' ? featuredPlayers[club] : undefined,
      kitName: name.toUpperCase(),
      position,
      reserve: false,
      look: buildLook(head, `${club}:S:${role}:${name}`, club, role === raw.captainRole, role === 0, false),
    }
  })
  const reserves: PlayerIdentity[] = raw.reserves.map(([firstName, name, position], idx) => {
    const number = RESERVE_NUMBERS[idx]
    const head = rosterHead(number)
    return {
      club,
      role: 11 + idx,
      number,
      firstName,
      name,
      fullName: `${firstName} ${name}`,
      kitName: name.toUpperCase(),
      position,
      reserve: true,
      look: buildLook(head, `${club}:R:${idx}:${name}`, club, false, false, false),
    }
  })
  return { club, starters, reserves }
})

export const officialIdentity: PlayerIdentity = {
  club: -1,
  role: -1,
  number: 0,
  firstName: 'Ahmed',
  name: 'Nadeem',
  fullName: 'Ahmed Nadeem',
  kitName: '',
  position: 'REF',
  reserve: false,
  look: buildLook(rosterHead(0), 'REF:0:AhmedNadeem', 0, false, false, true),
}

// Two more invented people. Their numbers are never printed; they pick a head and a set of habits.
export const assistantIdentities: readonly PlayerIdentity[] = ([
  [100, 'Muhammad', 'Bilal'],
  [102, 'Ghulam', 'Qurban'],
] as const).map(([number, firstName, name]) => ({
  ...officialIdentity,
  number,
  firstName,
  name,
  fullName: `${firstName} ${name}`,
  look: buildLook(rosterHead(number), `REF:${number}:${firstName}${name}`, 0, false, false, true),
}))

export function clubStarterNames(clubIndex: number): string[] {
  return clubRosters[clampClub(clubIndex)].starters.map((p) => p.name)
}

export function clubReserves(clubIndex: number): readonly PlayerIdentity[] {
  return clubRosters[clampClub(clubIndex)].reserves
}

/**
 * Resolve the unique identity and calibrated fallback look for an arena roster slot.
 * Works identically for positive home IDs (1..23 + reserves 2,6,11,14,17), negative away IDs (-1..-21),
 * and the match official (0).
 */
export function identityForRosterSlot(clubIndex: number, rosterId: number): PlayerIdentity {
  if (rosterId === 0) return officialIdentity
  const club = clampClub(clubIndex)
  const raw = RAW_CLUB_ROSTERS[club]
  const head = rosterHead(rosterId)

  if (rosterId > 0) {
    const starterRole = (HOME_NUMBERS as readonly number[]).indexOf(rosterId)
    if (starterRole >= 0) {
      return clubRosters[club].starters[starterRole]
    }
    const reserveIdx = (RESERVE_NUMBERS as readonly number[]).indexOf(rosterId)
    if (reserveIdx >= 0) {
      return clubRosters[club].reserves[reserveIdx]
    }
  } else {
    const awayRole = (AWAY_NUMBERS as readonly number[]).indexOf(rosterId)
    if (awayRole >= 0) {
      const base = clubRosters[club].starters[awayRole]
      // Recalibrate look to the actual away-slot head mesh so face & body skin always match seamlessly.
      return {
        ...base,
        number: rosterId,
        look: buildLook(
          head,
          `${club}:S:${awayRole}:${base.name}`,
          club,
          awayRole === raw.captainRole,
          awayRole === 0,
          false,
        ),
      }
    }
  }

  // Fallback for any custom roster ID
  const fallback = clubRosters[club].starters[Math.abs(rosterId) % 11]
  return {
    ...fallback,
    number: rosterId,
    look: buildLook(head, `${club}:X:${rosterId}:${fallback.name}`, club, false, Math.abs(rosterId) === 1, false),
  }
}

export function kitNameForRosterSlot(clubIndex: number, rosterId: number): string {
  return identityForRosterSlot(clubIndex, rosterId).kitName
}

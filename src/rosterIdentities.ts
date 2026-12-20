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
 * Empirically measured linear RGB calibration from each m*_head.webp neck/cheek skin
 * against fabric.webp forearm/thigh skin so arms and legs match every head with zero seam.
 */
export const HEAD_CALIBRATION: Record<HeadId, HeadCalibration> = {
  m301: {
    toneHex: 0xfffefc,
    bodyResidual: [1.006, 0.992, 0.976],
    melanin: 0.30,
    hairGate: 0.24,
    normalScale: 0.52,
    bakedBeard: 0.08,
  },
  m001: {
    toneHex: 0xffffff,
    bodyResidual: [1.22, 1.25, 1.24],
    melanin: 0.16,
    hairGate: 0.34,
    normalScale: 0.34,
    bakedBeard: 0.0,
  },
  m007: {
    toneHex: 0x726a64,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.88,
    hairGate: 0.06,
    normalScale: 0.34,
    bakedBeard: 0.05,
  },
  m010: {
    toneHex: 0xecdbd2,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.44,
    hairGate: 0.20,
    normalScale: 0.34,
    bakedBeard: 0.12,
  },
  m019: {
    toneHex: 0xffffff,
    bodyResidual: [1.10, 1.23, 1.27],
    melanin: 0.10,
    hairGate: 0.52,
    normalScale: 0.34,
    bakedBeard: 0.0,
  },
  m021: {
    toneHex: 0xffffff,
    bodyResidual: [1.04, 1.07, 1.04],
    melanin: 0.28,
    hairGate: 0.26,
    normalScale: 0.34,
    bakedBeard: 0.42,
  },
  m026: {
    toneHex: 0xf8f6f4,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.34,
    hairGate: 0.22,
    normalScale: 0.34,
    bakedBeard: 0.10,
  },
  m300: {
    toneHex: 0xc9bba0,
    bodyResidual: [1.0, 1.0, 1.0],
    melanin: 0.68,
    hairGate: 0.12,
    normalScale: 0.26,
    bakedBeard: 0.15,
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
  // Match official
  0: 'm010',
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
}

type RawMember = readonly [firstName: string, surname: string, position: PositionCode]

type RawClubRoster = {
  starters: readonly RawMember[]
  reserves: readonly RawMember[]
  captainRole: number
}

// 96 completely unique fictional players across 6 clubs (11 starters + 5 reserves per club).
// Starter surnames preserve established fixture/league names (including Bosque GK 'Neto').
// Club 0 reserves preserve match.ts default bench names ('Cruz', 'Paz', 'Lozano', 'Mendes', 'Santos').
const RAW_CLUB_ROSTERS: readonly RawClubRoster[] = [
  // 0: Marina FC — Harbour Stripes
  {
    captainRole: 3,
    starters: [
      ['Héctor', 'Bruno', 'GK'],
      ['Adrián', 'Vega', 'LB'],
      ['Esteban', 'Marín', 'CB'],
      ['Damián', 'Sol', 'CB'],
      ['Rúben', 'Alves', 'RB'],
      ['Saúl', 'Nico', 'CM'],
      ['Gael', 'Ibarra', 'DM'],
      ['Iván', 'Milan', 'CM'],
      ['Aarón', 'Costa', 'LW'],
      ['Tomás', 'Silva', 'CF'],
      ['Martín', 'Ríos', 'RW'],
    ],
    reserves: [
      ['Brais', 'Cruz', 'DF'],
      ['Óscar', 'Paz', 'MF'],
      ['Darío', 'Lozano', 'FW'],
      ['Vasco', 'Mendes', 'MF'],
      ['Simão', 'Santos', 'FW'],
    ],
  },
  // 1: Norte CF — Summit White
  {
    captainRole: 3,
    starters: [
      ['Jordi', 'Ferrer', 'GK'],
      ['César', 'Valle', 'LB'],
      ['Lukas', 'Kova', 'CB'],
      ['Florian', 'Roman', 'CB'],
      ['Néstor', 'Ramoso', 'RB'],
      ['Kasper', 'Theo', 'CM'],
      ['Mads', 'Anders', 'DM'],
      ['Matteo', 'Neri', 'CM'],
      ['Sandro', 'Luca', 'LW'],
      ['Álvaro', 'Vidal', 'CF'],
      ['Duarte', 'Lopes', 'RW'],
    ],
    reserves: [
      ['Timo', 'Bauer', 'DF'],
      ['Jonas', 'Keller', 'MF'],
      ['Filip', 'Novak', 'FW'],
      ['Emil', 'Lind', 'MF'],
      ['Henrik', 'Voss', 'FW'],
    ],
  },
  // 2: Sol Atlético — Solar Sash
  {
    captainRole: 3,
    starters: [
      ['Camilo', 'Reyes', 'GK'],
      ['Ignacio', 'Toro', 'LB'],
      ['Mauro', 'Félix', 'CB'],
      ['Sebastián', 'Díaz', 'CB'],
      ['Ezequiel', 'Correa', 'RB'],
      ['Facundo', 'Dante', 'CM'],
      ['Elías', 'Ramiro', 'DM'],
      ['Agustín', 'Lino', 'CM'],
      ['Bautista', 'Mesa', 'LW'],
      ['Joaquín', 'Bravo', 'CF'],
      ['Santino', 'Peña', 'RW'],
    ],
    reserves: [
      ['Leonel', 'Roldán', 'DF'],
      ['Nicanor', 'Bustos', 'MF'],
      ['Mateo', 'Quiroga', 'FW'],
      ['Franco', 'Cisneros', 'MF'],
      ['Luciano', 'Salgado', 'FW'],
    ],
  },
  // 3: Bosque SC — Timber Hoops
  {
    captainRole: 3,
    starters: [
      ['Rafael', 'Neto', 'GK'],
      ['Henrique', 'Carlo', 'LB'],
      ['Guilherme', 'Serra', 'CB'],
      ['Afonso', 'Rocha', 'CB'],
      ['Bernardo', 'Tavares', 'RB'],
      ['Filipe', 'Sousa', 'CM'],
      ['Cauã', 'Luz', 'DM'],
      ['Heitor', 'Vitor', 'CM'],
      ['Caio', 'Jota', 'LW'],
      ['Luan', 'Davi', 'CF'],
      ['Murilo', 'Lima', 'RW'],
    ],
    reserves: [
      ['Renan', 'Bastos', 'DF'],
      ['Otávio', 'Prado', 'MF'],
      ['Breno', 'Lemos', 'FW'],
      ['Ícaro', 'Fonseca', 'MF'],
      ['Yago', 'Farias', 'FW'],
    ],
  },
  // 4: Ferro Unión — Foundry Yoke
  {
    captainRole: 3,
    starters: [
      ['Bastien', 'Morel', 'GK'],
      ['Damien', 'Lux', 'LB'],
      ['Thibault', 'Faure', 'CB'],
      ['Davide', 'Gallo', 'CB'],
      ['Edoardo', 'Bassi', 'RB'],
      ['Giacomo', 'Lupo', 'CM'],
      ['Romain', 'Elio', 'DM'],
      ['Claudio', 'Leone', 'CM'],
      ['Pietro', 'Faro', 'LW'],
      ['Valerio', 'Flori', 'CF'],
      ['Cédric', 'Enzo', 'RW'],
    ],
    reserves: [
      ['Stefano', 'Caruso', 'DF'],
      ['Maxime', 'Roux', 'MF'],
      ['Niccolò', 'Bellini', 'FW'],
      ['Adrien', 'Giraud', 'MF'],
      ['Alessio', 'Sarti', 'FW'],
    ],
  },
  // 5: Aurora City — Borealis Chevron
  {
    captainRole: 3,
    starters: [
      ['Callum', 'Reed', 'GK'],
      ['Owen', 'West', 'LB'],
      ['Zain', 'Khan', 'CB'],
      ['Minho', 'Park', 'CB'],
      ['Toby', 'Finch', 'RB'],
      ['Kieran', 'Dale', 'CM'],
      ['Declan', 'Cole', 'DM'],
      ['Rory', 'Ellis', 'CM'],
      ['Jude', 'Shaw', 'LW'],
      ['Milo', 'Gray', 'CF'],
      ['Samir', 'Hayes', 'RW'],
    ],
    reserves: [
      ['Tunde', 'Okafor', 'DF'],
      ['Kenji', 'Sato', 'MF'],
      ['Liam', 'Mercer', 'FW'],
      ['Cian', 'Byrne', 'MF'],
      ['Noah', 'Vance', 'FW'],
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

const BLONDE_HAIR: readonly RGB[] = [
  [1.06, 1.04, 0.98], // bright Nordic blonde
  [1.02, 0.95, 0.82], // golden blonde
  [0.88, 0.80, 0.68], // dirty / sandy blonde
  [0.74, 0.64, 0.54], // light ash brown
  [0.96, 0.82, 0.66], // strawberry-gold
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
  [0xffdd4a, 0x102e71], // Marina gold/navy
  [0x24386c, 0xf8faff], // Norte navy/white
  [0x251939, 0xffbc16], // Sol plum/gold
  [0xbaf4cd, 0x00523c], // Bosque mint/emerald
  [0xfff3db, 0xc21e1a], // Ferro cream/red
  [0x5be6f4, 0x2c145e], // Aurora cyan/violet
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
    head === 'm019' ? BLONDE_HAIR : cal.melanin > 0.55 ? DARK_HAIR : BROWN_HAIR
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
          ? 0.18 + 0.28 * rawBeard
          : rawBeard > 0.42
            ? ((rawBeard - 0.42) / 0.58) * 0.64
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

/** Precomputed fictional rosters for all 6 clubs (home-slot reference looks). */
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
      fullName: `${firstName} ${name}`,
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
  firstName: 'Martin',
  name: 'Alver',
  fullName: 'Martin Alver',
  kitName: '',
  position: 'REF',
  reserve: false,
  look: buildLook(rosterHead(0), 'REF:0:MartinAlver', 0, false, false, true),
}

export function clubStarterNames(clubIndex: number): string[] {
  return clubRosters[clampClub(clubIndex)].starters.map((p) => p.name)
}

export function clubReserves(clubIndex: number): readonly PlayerIdentity[] {
  return clubRosters[clampClub(clubIndex)].reserves
}

/**
 * Resolve the unique fictional player identity & head-calibrated look for an arena roster slot.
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

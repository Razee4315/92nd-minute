export type KitStyle = 'stripes' | 'piping' | 'sash' | 'hoops' | 'yoke' | 'chevron'

/** How a club likes to play. Everything but the shape runs from 0 to 1, and 0.5 is ordinary. */
export type ClubStyle = {
  shape: '4-3-3' | '4-4-2' | '3-5-2'
  /** How high they defend and how hard they go after the ball. */
  press: number
  /** Forward early, or through midfield. */
  direct: number
  width: number
  patience: number
}

export type Team = {
  name: string
  code: string
  primary: string
  secondary: string
  /** Shirt name and number print. */
  ink: string
  ground: string
  kitStyle: KitStyle
  kitName: string
  tagline: string
  keeperPrimary: string
  keeperSecondary: string
  style: ClubStyle
}

// The order also selects the shirt pattern in the athlete material.
export const teams: Team[] = [
  {
    name: 'Skardu',
    code: 'SKD',
    primary: '#f4b81f',
    secondary: '#15171a',
    ink: '#15171a',
    ground: 'Shaheen Ground',
    kitStyle: 'stripes',
    kitName: 'Shaheen Stripes',
    tagline: 'The White Horses',
    keeperPrimary: '#3f86c4',
    keeperSecondary: '#14201c',
    style: { shape: '4-3-3', press: 0.55, direct: 0.8, width: 0.8, patience: 0.35 },
  },
  {
    name: 'Shigar',
    code: 'SHG',
    primary: '#0f7a4a',
    secondary: '#f7f4ea',
    ink: '#f7f4ea',
    ground: 'Fort Meadow',
    kitStyle: 'piping',
    kitName: 'Fort Green',
    tagline: 'The Fort Men',
    keeperPrimary: '#f2792b',
    keeperSecondary: '#14201c',
    style: { shape: '4-4-2', press: 0.2, direct: 0.4, width: 0.45, patience: 0.85 },
  },
  {
    name: 'Khaplu',
    code: 'KPL',
    primary: '#2aa9c9',
    secondary: '#fbfdfb',
    ink: '#0c2f3d',
    ground: 'Shyok Bank',
    kitStyle: 'sash',
    kitName: 'River Sash',
    tagline: 'The River Men',
    keeperPrimary: '#e0467c',
    keeperSecondary: '#14201c',
    style: { shape: '4-3-3', press: 0.5, direct: 0.2, width: 0.25, patience: 0.75 },
  },
  {
    name: 'Hunza',
    code: 'HNZ',
    primary: '#fbfaf5',
    secondary: '#d3322a',
    ink: '#1b1f24',
    ground: 'Ultar View',
    kitStyle: 'hoops',
    kitName: 'Summit Hoops',
    tagline: 'The Peaks',
    keeperPrimary: '#7a4fa3',
    keeperSecondary: '#14201c',
    style: { shape: '4-3-3', press: 0.95, direct: 0.55, width: 0.55, patience: 0.4 },
  },
  {
    name: 'Olding',
    code: 'OLG',
    primary: '#c8281f',
    secondary: '#f6ead0',
    ink: '#f6ead0',
    ground: 'Olding Polo Ground',
    kitStyle: 'yoke',
    kitName: 'Polo Yoke',
    tagline: 'The Riders',
    keeperPrimary: '#3e9c5c',
    keeperSecondary: '#14201c',
    style: { shape: '3-5-2', press: 0.25, direct: 0.95, width: 0.5, patience: 0.2 },
  },
  {
    name: 'Sundus',
    code: 'SDS',
    primary: '#5a3a8e',
    secondary: '#f2b82e',
    ink: '#fff6dc',
    ground: 'Sundus Meadow',
    kitStyle: 'chevron',
    kitName: 'Meadow Chevron',
    tagline: 'The Markhors',
    keeperPrimary: '#2ec4b0',
    keeperSecondary: '#14201c',
    style: { shape: '4-4-2', press: 0.45, direct: 0.5, width: 0.95, patience: 0.5 },
  },
]

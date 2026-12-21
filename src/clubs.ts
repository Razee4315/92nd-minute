export type KitStyle = 'stripes' | 'piping' | 'sash' | 'hoops' | 'yoke' | 'chevron'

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
  },
]

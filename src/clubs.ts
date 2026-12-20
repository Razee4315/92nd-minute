export type KitStyle = 'stripes' | 'piping' | 'sash' | 'hoops' | 'yoke' | 'chevron'

export type Team = {
  name: string
  code: string
  primary: string
  secondary: string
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
    name: 'Marina FC',
    code: 'MAR',
    primary: '#102e71',
    secondary: '#aa1033',
    ground: 'Estadio del Puerto',
    kitStyle: 'stripes',
    kitName: 'Harbour Stripes',
    tagline: 'Harbour Claret & Blue',
    keeperPrimary: '#24cbb6',
    keeperSecondary: '#141929',
  },
  {
    name: 'Norte CF',
    code: 'NOR',
    primary: '#f8faff',
    secondary: '#283764',
    ground: 'Estadio Cumbre',
    kitStyle: 'piping',
    kitName: 'Summit White',
    tagline: 'Alpine Royals',
    keeperPrimary: '#ff8127',
    keeperSecondary: '#141929',
  },
  {
    name: 'Sol Atlético',
    code: 'SOL',
    primary: '#ffbc16',
    secondary: '#251939',
    ground: 'Arena del Sol',
    kitStyle: 'sash',
    kitName: 'Solar Sash',
    tagline: 'Golden Peregrines',
    keeperPrimary: '#2a7df2',
    keeperSecondary: '#141929',
  },
  {
    name: 'Bosque SC',
    code: 'BOS',
    primary: '#007554',
    secondary: '#baf4cd',
    ground: 'Parque Verde',
    kitStyle: 'hoops',
    kitName: 'Timber Hoops',
    tagline: 'Forest Stags',
    keeperPrimary: '#ff6e3a',
    keeperSecondary: '#141929',
  },
  {
    name: 'Ferro Unión',
    code: 'FER',
    primary: '#d52a23',
    secondary: '#fff3db',
    ground: 'Estadio Fundición',
    kitStyle: 'yoke',
    kitName: 'Foundry Yoke',
    tagline: 'Ironworks Express',
    keeperPrimary: '#21c79a',
    keeperSecondary: '#141929',
  },
  {
    name: 'Aurora City',
    code: 'AUR',
    primary: '#7435c2',
    secondary: '#5be6f4',
    ground: 'Northern Bowl',
    kitStyle: 'chevron',
    kitName: 'Borealis Chevron',
    tagline: 'Skyline Lights',
    keeperPrimary: '#f2a829',
    keeperSecondary: '#141929',
  },
]

export type KitStyle = 'stripes' | 'piping' | 'sash' | 'hoops' | 'yoke' | 'chevron'

export type Team = {
  name: string
  code: string
  primary: string
  secondary: string
  ground: string
  kitStyle: KitStyle
  tagline: string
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
    tagline: 'Harbour Claret & Blue',
  },
  {
    name: 'Norte CF',
    code: 'NOR',
    primary: '#f8faff',
    secondary: '#283764',
    ground: 'Estadio Cumbre',
    kitStyle: 'piping',
    tagline: 'Alpine Royals',
  },
  {
    name: 'Sol Atlético',
    code: 'SOL',
    primary: '#ffbc16',
    secondary: '#251939',
    ground: 'Arena del Sol',
    kitStyle: 'sash',
    tagline: 'Golden Peregrines',
  },
  {
    name: 'Bosque SC',
    code: 'BOS',
    primary: '#007554',
    secondary: '#baf4cd',
    ground: 'Parque Verde',
    kitStyle: 'hoops',
    tagline: 'Forest Stags',
  },
  {
    name: 'Ferro Unión',
    code: 'FER',
    primary: '#d52a23',
    secondary: '#fff3db',
    ground: 'Estadio Fundición',
    kitStyle: 'yoke',
    tagline: 'Ironworks Express',
  },
  {
    name: 'Aurora City',
    code: 'AUR',
    primary: '#7435c2',
    secondary: '#5be6f4',
    ground: 'Northern Bowl',
    kitStyle: 'chevron',
    tagline: 'Skyline Lights',
  },
]

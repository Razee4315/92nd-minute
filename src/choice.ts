// One sheet for every "pick one of these": pictures or plain rows, the chosen one marked, gone after the pick.

export type Option = {
  value: string
  name: string
  /** One short sentence on what it changes. */
  note?: string
  /** A picture from the game. Without pictures the options are rows. */
  image?: string
}
export type Question = { title: string; options: readonly Option[]; value: string; note?: string }

/** Opens the sheet. `pick` is called with the new value, never when it is closed without choosing. */
export function choose(_question: Question, _pick: (value: string) => void): void {}

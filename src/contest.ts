import { stages, type Shot, type Setup } from './freekick'
export const modes = ['Free kick', 'Sudden death', 'Duel'] as const
export type Mode = (typeof modes)[number]

export class Contest {
  turn = 0
  points = [0, 0]
  goals: boolean[][] = [[], []]
  setup: Setup
  constructor(
    readonly mode: Mode = 'Free kick',
    private random = Math.random,
  ) {
    this.setup = this.nextSpot()
  }
  get duo() {
    return this.mode === 'Duel'
  }
  get endless() {
    return this.mode === 'Sudden death'
  }
  get player() {
    return this.duo ? this.turn % 2 : 0
  }
  get round() {
    return this.duo ? Math.floor(this.turn / 2) : this.turn
  }
  get score() {
    return this.points[this.player]
  }
  get attempts() {
    return this.goals[this.player]
  }
  get taken() {
    return this.attempts.length > this.round
  }
  get over() {
    if (!this.taken) return false
    if (this.endless) return !this.attempts.at(-1)
    return this.round === stages.length - 1 && (!this.duo || this.player === 1)
  }
  get winner() {
    const [a, b] = this.points
    return a === b ? 'Draw' : 'Player ' + (a > b ? 1 : 2) + ' wins'
  }
  private nextSpot() {
    if (!this.endless) return stages[this.round]
    const pick = () => (this.random() < 0.5 ? -1 : 1)
    const side = pick()
    return {
      distance: 18 + Math.floor(this.random() * Math.min(11, 5 + this.turn)),
      offset: Math.round(this.random() * 14) - 7,
      wall: side * (0.55 + 1.53 * this.random()),
      count: Math.min(5, 2 + Math.floor(this.turn / 2)),
      keeper: -side * 0.47,
      bonus: pick() * 2.94,
      high: this.random() < 0.7 ? 1.9 : 0.58,
    }
  }
  record(shot: Pick<Shot, 'points' | 'scored'>) {
    if (this.taken) return
    this.points[this.player] += shot.points
    this.attempts.push(shot.scored)
  }
  next() {
    if (this.over || !this.taken) return
    this.turn++
    this.setup = this.nextSpot()
  }
}

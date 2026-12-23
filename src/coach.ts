// A few words during the first match, one at a time, each gone as soon as the player has done it.
import type { Device } from './guide'

export const lessons = ['move', 'pass', 'shoot', 'tackle', 'switch'] as const
export type Lesson = (typeof lessons)[number]

const words: Record<Device, Record<Lesson, string>> = {
  touch: {
    move: 'Push the stick to run. Push it further to sprint.',
    pass: 'Tap Pass to find a teammate. Hold it to pass further.',
    shoot: 'Near the goal, hold Shoot and let go in the green.',
    tackle: 'They have the ball. Hold Tackle to chase it, tap to win it.',
    switch: 'Tap Switch to take the player nearest the ball.',
  },
  keys: {
    move: 'Run with the arrow keys. Hold W to sprint.',
    pass: 'Tap S to pass to a teammate. Hold it to pass further.',
    shoot: 'Near the goal, hold D and let go in the green.',
    tackle: 'They have the ball. Hold D to chase it, tap D to win it.',
    switch: 'Press Q to take the player nearest the ball.',
  },
  pad: {
    move: 'Run with the left stick. Hold the right trigger to sprint.',
    pass: 'Tap the left button to pass. Hold it to pass further.',
    shoot: 'Near the goal, hold the bottom button and let go in the green.',
    tackle: 'They have the ball. Hold the bottom button to chase it, tap to win it.',
    switch: 'Press the left button to take the player nearest the ball.',
  },
}
export const ready = 'That is all you need. Pause at any time for the full guide.'

/** Which lesson fits the moment. Nothing is said about shooting from the wrong half. */
export function nextLesson(done: ReadonlySet<Lesson>, attacking: boolean, toGoal: number): Lesson | null {
  const fits: Lesson[] = attacking ? ['move', 'pass', ...(toGoal < 34 ? (['shoot'] as const) : [])] : ['tackle', 'switch']
  return fits.find((l) => !done.has(l)) ?? null
}

export class Coach {
  readonly done = new Set<Lesson>()
  private ran = 0
  private farewell = 0
  private shown: Lesson | null = null
  private since = 0
  constructor(public on: boolean, private readonly finished: () => void) {}

  begin() {
    this.done.clear()
    this.ran = this.farewell = this.since = 0
    this.shown = null
  }
  did(lesson: Lesson) {
    if (!this.on || this.done.has(lesson)) return
    this.done.add(lesson)
    if (this.done.size === lessons.length) this.farewell = 5
  }
  stop() {
    if (!this.on) return
    this.on = false
    this.finished()
  }
  /** What to say now, or an empty string. */
  step(dt: number, device: Device, attacking: boolean, toGoal: number, moving: boolean): string {
    if (!this.on) return ''
    if (this.farewell > 0) {
      this.farewell -= dt
      if (this.farewell <= 0) this.stop()
      return this.on ? ready : ''
    }
    if (moving && attacking && (this.ran += dt) > 1.2) this.did('move')
    const next = nextLesson(this.done, attacking, toGoal)
    // Possession can change hands every second. Leave a line up long enough to be read.
    this.since += dt
    if (next !== this.shown && (this.since > 1.6 || !this.shown || this.done.has(this.shown))) {
      this.shown = next
      this.since = 0
    }
    return this.shown ? words[device][this.shown] : ''
  }
}

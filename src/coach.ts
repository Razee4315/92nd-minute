// A few words during the first match, one at a time, each gone as soon as the player has done it.
import type { Device } from './guide'

export const lessons = ['move', 'pass', 'shoot', 'tackle', 'switch'] as const
export type Lesson = (typeof lessons)[number]

// A name in square brackets is drawn as that button. See hints.ts.
const words: Record<Device, Record<Lesson, string>> = {
  touch: {
    move: 'Push the stick to run. Push it further to sprint.',
    pass: 'Tap [pass] Pass to find a teammate. Hold it to pass further.',
    shoot: 'Shoot! Hold [shoot] and let go in the green.',
    tackle: 'Hold [tackle] Tackle to chase the ball. Tap it when you are close.',
    switch: 'Tap [swap] Switch to take the player nearest the ball.',
  },
  keys: {
    move: 'Run with the arrow keys. Hold [W] to sprint.',
    pass: 'Tap [S] to pass to a teammate. Hold it to pass further.',
    shoot: 'Shoot! Hold [D] and let go in the green.',
    tackle: 'Hold [D] to chase the ball. Tap it when you are close.',
    switch: 'Press [Q] to take the player nearest the ball.',
  },
  pad: {
    move: 'Run with the left stick. Hold [RT] to sprint.',
    pass: 'Tap [left] to pass to a teammate. Hold it to pass further.',
    shoot: 'Shoot! Hold [down] and let go in the green.',
    tackle: 'Hold [down] to chase the ball. Tap it when you are close.',
    switch: 'Press [left] to take the player nearest the ball.',
  },
}
export const ready = 'That is all you need. Pause at any time for the full guide.'

/** So near the goal nothing else is worth saying. Once it has been said it stands a little further out. */
const near = 26
const still = 30

/** Which lesson fits the moment. In front of goal that is shooting, whatever has been learned so far. */
export function nextLesson(done: ReadonlySet<Lesson>, attacking: boolean, toGoal: number, shown: Lesson | null = null): Lesson | null {
  if (attacking && !done.has('shoot') && toGoal < (shown === 'shoot' ? still : near)) return 'shoot'
  const fits: Lesson[] = attacking ? ['move', 'pass'] : ['tackle', 'switch']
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
  /** What the line on the screen is about, so that the button can be pointed at. */
  get lesson() {
    return this.on && !this.farewell ? this.shown : null
  }
  /** The line on the screen again, for somebody who has just picked up something else. */
  line(device: Device) {
    return this.lesson ? words[device][this.lesson] : ''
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
    const next = nextLesson(this.done, attacking, toGoal, this.shown)
    // Possession can change hands every second. Leave a line up long enough to be read, unless there
    // is a goal to be scored this moment or that chance has gone.
    this.since += dt
    if (next !== this.shown && (this.since > 1.6 || !this.shown || this.done.has(this.shown) || next === 'shoot' || this.shown === 'shoot')) {
      this.shown = next
      this.since = 0
    }
    return this.shown ? words[device][this.shown] : ''
  }
}

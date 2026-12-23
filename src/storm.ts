// When lightning strikes and how bright it is, free of three.js and the match, so the
// limits can be tested. It only ever changes light and sound.

export type Strike = {
  /** Where on the horizon, as a part of one turn. 0.5 is behind the far stand. */
  turn: number
  /** Kilometres away. Thunder needs three seconds for each. */
  far: number
  /** A forked bolt, or only light inside the clouds. */
  bolt: boolean
  /** Two numbers from 0 to 1 that shape the bolt. */
  shape: number
  fork: number
  /** Seconds to a weaker second pulse, or 0. */
  again: number
}

export const calm = { shortest: 15, longest: 40 } as const
/** Two pulses this far apart stay well under three flashes in any second. */
export const pulseGap = { least: 0.42, most: 0.62 } as const
const speedOfSound = 0.343

const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }

/** Brightness of one strike, 0 to 1, this many seconds after it began. */
export function brightness(strike: Strike, age: number, gentle: boolean) {
  if (age < 0) return 0
  if (gentle) return 0.4 * ease(age / 1.1) * (1 - ease((age - 1.3) / 2.6))
  const peak = 1 - 0.4 * Math.min(1, strike.far / 1.7)
  const pulse = (t: number) => (t < 0 ? 0 : t < 0.07 ? ease(t / 0.07) : Math.exp(-(t - 0.07) / 0.26) * (1 - ease((t - 1.1) / 0.5)))
  return peak * Math.max(pulse(age), strike.again ? 0.55 * pulse(age - strike.again) : 0)
}
export const strikeLasts = (gentle: boolean) => (gentle ? 4 : 2.4)
export const thunderDelay = (strike: Strike) => strike.far / speedOfSound

export class Storm {
  strike: Strike | null = null
  age = 0
  private wait: number
  private quiet = 0
  private seed: number
  /** Fades a flash out when the player starts to aim. */
  private let = 1

  constructor(seed: number) {
    this.seed = seed >>> 0
    this.wait = 6 + this.random() * 12
  }

  private random() {
    return (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) / 4294967296
  }

  /** Live seconds only: no time passes in a replay or on pause. True when a new strike begins. */
  step(dt: number, hold: boolean) {
    if (this.strike) {
      this.age += dt
      if (this.age > 4) this.strike = null
    }
    this.let = hold ? Math.max(0, this.let - dt * 5) : this.strike ? this.let : 1
    this.wait -= dt
    // After aiming, leave the kick itself alone as well.
    this.quiet = hold ? 1.5 : Math.max(0, this.quiet - dt)
    if (this.wait > 0 || this.quiet > 0 || hold) return false
    this.wait = calm.shortest + this.random() * (calm.longest - calm.shortest)
    const far = 0.35 + 1.35 * this.random() ** 0.8
    this.strike = {
      // Mostly where the match cameras look.
      turn: this.random() < 0.75 ? 0.5 + (this.random() - 0.5) * 0.3 : this.random(),
      far,
      bolt: this.random() < 0.55,
      shape: this.random(),
      fork: this.random(),
      again: this.random() < 0.6 ? pulseGap.least + this.random() * (pulseGap.most - pulseGap.least) : 0,
    }
    this.age = 0
    return true
  }

  level(gentle: boolean) {
    return this.strike ? this.let * brightness(this.strike, this.age, gentle) : 0
  }
}

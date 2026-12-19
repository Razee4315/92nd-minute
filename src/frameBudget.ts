// Keep fractional display intervals across callbacks. Resetting the deadline
// to "now" every frame would turn a 45 fps cap on a 60 Hz screen into 30 fps.
export class FramePacer {
  private next = 0
  private rate = 0

  reset() {
    this.next = 0
  }

  due(now: number, fps: number) {
    if (fps !== this.rate) {
      this.rate = fps
      this.reset()
    }
    if (fps <= 0) return true
    if (now + 0.5 < this.next) return false
    const interval = 1000 / fps
    // Drop missed frames after stalls instead of rendering a burst to catch up.
    this.next = (this.next && now - this.next < interval ? this.next : now) + interval
    return true
  }
}

// Measure live play only. Two consecutive slow windows keep one shader
// compilation, a replay transition or a brief GC pause from lowering detail.
export class FrameBudget {
  private warmup = 1.5
  private seconds = 0
  private frames = 0
  private slowWindows = 0
  private shortest = Infinity
  private longest = 0

  reset() {
    this.warmup = 1.5
    this.slowWindows = 0
    this.clearSample()
  }

  private clearSample() {
    this.seconds = this.frames = this.longest = 0
    this.shortest = Infinity
  }

  step(elapsed: number) {
    if (elapsed <= 0 || elapsed > 0.2) return false
    if (this.warmup > 0) {
      this.warmup -= elapsed
      return false
    }
    this.seconds += elapsed
    this.frames++
    this.shortest = Math.min(this.shortest, elapsed)
    this.longest = Math.max(this.longest, elapsed)
    if (this.seconds < 2) return false
    // A steadily paced 30 Hz display gains nothing from fewer pixels.
    const paced = this.longest - this.shortest < 0.003 && this.longest < 0.036
    const slow = !paced && this.seconds / this.frames > 0.024
    this.clearSample()
    this.slowWindows = slow ? this.slowWindows + 1 : 0
    if (this.slowWindows < 2) return false
    this.reset()
    return true
  }
}

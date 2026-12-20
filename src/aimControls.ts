import type { Match } from './match'
import type { RestartAim } from './restartStrike'

const rad = Math.PI / 180
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

// Angles increase clockwise on the pitch. Keep them unwrapped around the
// touchline, so crossing ±180 degrees never reverses the controls.
export class RestartDial {
  readonly aim: RestartAim
  readonly maxSpeed: number
  readonly minAngle: number
  private bearing: number
  private low = -Infinity
  private high = Infinity
  private turnTime = 0
  private lastTurn = 0
  private tunedSpeed = false
  private tunedHeight = false
  private steered = false
  private baseSpeed: number
  private short = false
  private readonly initial: number
  private readonly initialHeight: number

  constructor(private m: Match) {
    const d = m.dir(0)
    const { x, z } = m.ball.p
    const side = Math.sign(z) || 1
    const forward = d === 1 ? 0 : Math.PI
    let bearing = forward
    let height = 27, speed = 94
    const kind = m.restart
    this.maxSpeed = kind === 'Throw-in' ? 58 : 125
    this.minAngle = kind === 'Throw-in' ? 3 : 0
    if (kind === 'Corner') {
      const middle = Math.atan2(-side, -d)
      this.low = middle - 44.8 * rad
      this.high = middle + 44.8 * rad
      bearing = Math.atan2(-side, -d * 0.3)
      height = 31
      speed = 83
    } else if (kind === 'Throw-in') {
      bearing = -side * Math.PI / 2
      this.low = bearing - 89 * rad
      this.high = bearing + 89 * rad
      height = 29
      speed = 46
    } else if (kind === 'Penalty') {
      this.low = forward - 45 * rad
      this.high = forward + 45 * rad
      height = 9
      speed = 92
    } else if (kind === 'Free kick') {
      const distance = Math.hypot(d > 0 ? 105 - x : x, z)
      bearing = Math.atan2(-z, d > 0 ? 105 - x : -x)
      if (distance < 38) {
        height = clamp(6 + distance * 0.29, 9, 17)
        speed = 96
      }
    } else if (kind === 'Goal kick') {
      bearing = Math.atan2(-z, d * 49)
    }
    this.bearing = this.initial = bearing
    this.initialHeight = height
    this.baseSpeed = speed
    this.aim = { x: Math.cos(bearing), z: Math.sin(bearing), speed, elevation: height }
  }

  adjust(turnDegrees: number, lift: number, speed: number) {
    if (turnDegrees) {
      this.steered = true
      this.bearing = clamp(this.bearing + turnDegrees * rad, this.low, this.high)
      this.aim.x = Math.cos(this.bearing)
      this.aim.z = Math.sin(this.bearing)
    }
    if (lift) {
      this.tunedHeight = true
      this.aim.elevation = clamp(this.aim.elevation + lift, this.minAngle, 60)
    }
    if (speed) {
      this.tunedSpeed = true
      this.baseSpeed = this.aim.speed = clamp(this.aim.speed + speed, 8, this.maxSpeed)
    }
  }

  step(dt: number, turn: number, lift: number, speed: number) {
    // Start slowly enough to pick a post with a brief press. Analog deflection
    // further scales the rate, without coasting past the chosen heading.
    turn = clamp(turn, -1, 1)
    if (this.lastTurn * turn <= 0) this.turnTime = 0
    this.lastTurn = turn
    const ramp = Math.min(1, (this.turnTime + dt / 2) / 0.48)
    const rate = (10 + 75 * ramp * ramp) * (this.m.restart === 'Penalty' ? 0.55 : 1)
    this.turnTime += dt
    this.adjust(turn * rate * dt, clamp(lift, -1, 1) * 24 * dt, speed * 43 * dt)
  }

  weight(short: boolean, heldSeconds: number) {
    const throwing = this.m.restart === 'Throw-in'
    if (short !== this.short) {
      this.short = short
      if (!this.tunedHeight) this.aim.elevation = short ? (throwing ? 18 : 0) : this.initialHeight
      // Offer the near runner on an untouched short corner. Once the player
      // steers, switching delivery never overrides their chosen direction.
      if (!this.steered) {
        this.bearing = short && this.m.restart === 'Corner'
          ? Math.atan2(-Math.sign(this.m.ball.p.z), -0.67 * this.m.dir(0))
          : this.initial
        this.aim.x = Math.cos(this.bearing)
        this.aim.z = Math.sin(this.bearing)
      }
    }
    if (this.tunedSpeed) return
    const base = short ? (throwing ? 28 : 32) : this.baseSpeed
    const top = short ? (throwing ? 49 : 85) : this.maxSpeed
    this.aim.speed = base + (top - base) * clamp((heldSeconds - 0.18) / 1.05, 0, 1)
  }
}

export function aimControls(root: HTMLElement) {
  const panel = root.querySelector<HTMLElement>('#flightControls')!
  const lift = panel.querySelector<HTMLInputElement>('#lift')!
  const pace = panel.querySelector<HTMLInputElement>('#pace')!
  const degrees = panel.querySelector<HTMLElement>('#degrees')!
  const kmh = panel.querySelector<HTMLElement>('#kmh')!
  let dial: RestartDial | undefined
  let drag: { id: number; x: number; y: number } | undefined

  function display() {
    if (!dial) return
    const { elevation, speed } = dial.aim
    const angle = Math.round(elevation * 10) / 10
    const velocity = Math.round(speed)
    const a = angle + '°', v = velocity + ' km/h'
    if (degrees.textContent !== a) {
      lift.value = String(angle)
      degrees.textContent = a
    }
    if (kmh.textContent !== v) {
      pace.value = String(velocity)
      kmh.textContent = v
    }
  }

  lift.oninput = () => {
    if (dial) dial.adjust(0, lift.valueAsNumber - dial.aim.elevation, 0)
    display()
  }
  pace.oninput = () => {
    if (dial) dial.adjust(0, 0, pace.valueAsNumber - dial.aim.speed)
    display()
  }
  window.addEventListener('pointerdown', e => {
    if (!dial || drag || e.button || !(e.target instanceof HTMLCanvasElement)) return
    e.target.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  })
  window.addEventListener('pointermove', e => {
    if (!dial || !drag || e.pointerId !== drag.id) return
    const scale = clamp(130 / innerWidth, 0.095, 0.26)
    dial.adjust((e.clientX - drag.x) * scale, (drag.y - e.clientY) * 0.13, 0)
    drag.x = e.clientX
    drag.y = e.clientY
    display()
  })
  const end = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = undefined }
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  window.addEventListener('lostpointercapture', end)
  return {
    clear() { drag = undefined },
    nudge(key: string) {
      if (!dial) return
      if (key === 'ArrowLeft' || key === 'ArrowRight') dial.adjust(key === 'ArrowLeft' ? -0.3 : 0.3, 0, 0)
      if (key === 'ArrowUp' || key === 'ArrowDown') dial.adjust(0, key === 'ArrowUp' ? 0.4 : -0.4, 0)
      if (key === 'Equal' || key === 'NumpadAdd') dial.adjust(0, 0, 1)
      if (key === 'Minus' || key === 'NumpadSubtract') dial.adjust(0, 0, -1)
      display()
    },
    sync(m: Match, dt: number, turn: number, height: number, speed: number, short: boolean, seconds: number) {
      const active = m.phase === 'restart' && m.restart !== 'Kick-off' && m.restart !== 'Offside' &&
        !m.auto && m.holder?.team === 0 && !m.incident && !m.pending && !m.keeperAI
      if (!active) {
        if (dial) {
          drag = dial = undefined
          panel.hidden = true
          m.manualAim = null
        }
        return
      }
      if (!dial || dial.aim !== m.manualAim) {
        dial = new RestartDial(m)
        m.manualAim = dial.aim
        drag = undefined
        lift.min = String(dial.minAngle)
        pace.max = String(dial.maxSpeed)
        panel.hidden = false
      }
      dial.step(dt, turn, height, speed)
      dial.weight(short, seconds)
      display()
    },
  }
}

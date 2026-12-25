import { Vector3 } from 'three'
import type { Match } from './match'
import { playerHeight, throwCenter } from './play'
import { aimAt, passing, type RestartAim } from './restartStrike'

const rad = Math.PI / 180
const maxCurl = 8.5
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const origin = new Vector3()
const facing = new Vector3()
const spot = new Vector3()

/**
 * One scheme for every dead ball: choose a place, then press a button. The dial keeps that place
 * on the pitch or the goal mouth and works out the kick that gets there. Holding the button hits
 * it harder and flatter, curl bends the line, and neither moves the target. The two sliders are
 * for fine tuning and hand the kick over as set.
 */
export class RestartDial {
  readonly aim: RestartAim
  readonly target = new Vector3()
  readonly maxSpeed: number
  readonly minAngle: number
  readonly goalX: number
  /** The target sits on the goal mouth rather than on the pitch. */
  onGoal = false
  /** Signed bend, -1 to 1, positive toward +Z on screen. */
  curl = 0
  private readonly direct: boolean
  private readonly d: number
  private readonly throwing: boolean
  private baseSpeed = 90
  private baseHeight = 27
  private steered = false
  private raw = false
  private short = false
  private drive = 0
  private mate = -1
  private hold = 0
  private lastPush = 0
  private stale = true

  constructor(private m: Match) {
    const d = (this.d = m.dir(0))
    const { x, z } = m.ball.p
    const kind = m.restart
    const side = Math.sign(z) || 1
    this.goalX = d > 0 ? 105 : 0
    this.throwing = kind === 'Throw-in'
    this.maxSpeed = this.throwing ? 58 : 125
    this.minAngle = this.throwing ? 3 : 0
    this.aim = { x: d, z: 0, speed: 60, elevation: 20, curve: 0 }
    const distance = Math.hypot(this.goalX - x, z)
    const wide = Math.abs(this.goalX - x) < Math.abs(z) * 0.9
    this.direct = kind === 'Penalty' || (kind === 'Free kick' && distance < 36 && !wide)
    const keeper = m.players[11].pos.z
    if (kind === 'Penalty') {
      this.onGoal = true
      this.target.set(this.goalX, 1, 0)
      this.baseSpeed = 92
    } else if (this.direct) {
      // Over the wall and into the corner the keeper is not covering, bending in at the post.
      const corner = Math.abs(keeper) > 0.3 ? -Math.sign(keeper) : side
      this.onGoal = true
      this.target.set(this.goalX, 1.6, corner * 2.35)
      this.curl = -corner * 0.6
      // As hard as it can be struck and still dip in after clearing a jumping wall.
      for (this.baseSpeed = 108; this.baseSpeed > 66; this.baseSpeed -= 3) {
        this.stale = true
        this.resolve()
        if (distance < 11 || passing(this.aim, m.ball.p, 9.4, m.surface, spot).y > 2.66) break
      }
      this.stale = true
    } else if (kind === 'Corner') {
      this.target.set(this.goalX - d * 7.6, 0, -side * 4.6)
      this.baseHeight = 30
      // Bending in toward the goal line.
      this.curl = -side * 0.55
    } else if (kind === 'Free kick' && wide && distance < 45) {
      this.target.set(this.goalX - d * 8, 0, -side * 3)
    } else {
      this.baseHeight = this.throwing ? 24 : 30
      this.pickMate(this.throwing ? 'pass' : 'lob')
    }
    this.resolve()
  }

  /** Starts on a team-mate worth finding, and follows his run until the player steers. */
  private pickMate(action: 'pass' | 'lob') {
    const { m, d } = this
    const taker = m.holder
    const inward = m.restart === 'Throw-in' ? -Math.sign(m.ball.p.z) : -m.ball.p.z / 40
    facing.set(d * (this.throwing ? 0.5 : 1), 0, inward).normalize()
    this.mate = taker ? m.receiver(taker, facing, action) : -1
    if (this.mate < 0)
      this.target.set(m.ball.p.x + facing.x * 20, 0, m.ball.p.z + facing.z * 20)
    this.follow()
  }

  private follow() {
    if (this.steered) return
    // Two men come to show for a throw. One of them is worth finding, not somebody twenty metres off.
    if (this.throwing && this.m.showing >= 0) this.mate = this.m.showing
    if (this.mate < 0) return
    const mate = this.m.players[this.mate]
    const x = mate.pos.x + mate.vel.x * 0.7
    const z = mate.pos.z + mate.vel.z * 0.7
    if (!this.stale && Math.hypot(x - this.target.x, z - this.target.z) < 0.2) return
    this.target.set(x, 0, z)
    this.keepIn()
  }

  private keepIn() {
    const { target } = this
    this.stale = true
    if (this.onGoal) {
      target.x = this.goalX
      target.y = clamp(target.y, 0.2, 3)
      target.z = clamp(target.z, -4.6, 4.6)
      return
    }
    target.y = 0
    target.x = clamp(target.x, 0.6, 104.4)
    target.z = clamp(target.z, -33.4, 33.4)
    const { p } = this.m.ball
    const dx = target.x - p.x, dz = target.z - p.z
    const reach = Math.hypot(dx, dz)
    if (reach < 3) {
      const inward = reach > 0.01 ? 3 / reach : 0
      target.x = p.x + (inward ? dx * inward : this.d * 3)
      target.z = p.z + dz * inward
    }
  }

  /** Puts the target under a finger or the pointer. */
  place(point: Vector3, onGoal: boolean) {
    this.steered = true
    this.raw = false
    this.onGoal = onGoal && this.direct
    if (this.m.restart === 'Penalty' && !onGoal) return
    this.target.copy(point)
    this.keepIn()
  }

  bend(curl: number) {
    curl = clamp(curl, -1, 1)
    if (curl === this.curl) return
    this.curl = curl
    this.aim.curve = curl * maxCurl
    this.stale = true
  }

  /** Slider values are used exactly as set. */
  tune(elevation: number, speed: number) {
    this.raw = this.steered = true
    this.aim.reach = undefined
    this.aim.spread = this.aim.dip = 0
    this.aim.elevation = clamp(elevation, this.minAngle, 60)
    this.aim.speed = clamp(speed, 8, this.maxSpeed)
    this.baseHeight = Math.max(8, this.aim.elevation)
    this.baseSpeed = Math.max(40, this.aim.speed)
  }

  /** Swing by an angle, and push the target away (positive) or nearer in metres. */
  steer(turn: number, push: number) {
    if (!turn && !push) return
    this.steered = true
    const { target, aim, d } = this
    if (this.raw && !push) {
      const bearing = Math.atan2(aim.z, aim.x) + turn
      aim.x = Math.cos(bearing)
      aim.z = Math.sin(bearing)
      return
    }
    this.raw = false
    const { p } = this.m.ball
    if (this.onGoal) {
      const range = Math.abs(this.goalX - p.x)
      target.z += d * turn * range
      target.y += push * 0.2
      if (this.m.restart === 'Free kick' && (Math.abs(target.z) > 4.6 || target.y < 0)) {
        this.onGoal = false
        target.x = this.goalX - d * 5
      }
    } else {
      const dx = target.x - p.x, dz = target.z - p.z
      const reach = Math.hypot(dx, dz) + push
      const bearing = Math.atan2(dz, dx) + turn
      target.x = p.x + Math.cos(bearing) * reach
      target.z = p.z + Math.sin(bearing) * reach
      if (this.direct && push > 0 && (target.x - this.goalX) * d > -1 && Math.abs(target.z) < 4.2) {
        this.onGoal = true
        target.y = 0.4
      }
    }
    this.keepIn()
  }

  step(dt: number, turn: number, push: number, pace: number, curl = 0) {
    turn = clamp(turn, -1, 1)
    push = clamp(push, -1, 1)
    // Start slowly enough to pick a post with a brief press, then gather speed.
    if (this.lastPush * (turn || push) <= 0) this.hold = 0
    this.lastPush = turn || push
    const ramp = Math.min(1, (this.hold + dt / 2) / 0.5)
    this.hold += dt
    if (Math.abs(turn) < 0.12) turn = 0
    if (Math.abs(push) < 0.12) push = 0
    const rate = (10 + 75 * ramp * ramp) * (this.onGoal || this.raw ? 0.5 : 1)
    this.steer(turn * rate * rad * dt, push * (3 + 17 * ramp * ramp) * dt)
    if (curl) this.bend(this.curl + curl * (this.aim.x < 0 ? -1 : 1) * dt * 1.7)
    if (pace) {
      if (this.raw) this.tune(this.aim.elevation, this.aim.speed + pace * 43 * dt)
      else {
        if (this.onGoal) this.baseSpeed = clamp(this.baseSpeed + pace * 43 * dt, 40, this.maxSpeed)
        else this.baseHeight = clamp(this.baseHeight - pace * 18 * dt, 8, 55)
        this.stale = true
      }
    }
    this.follow()
  }

  /** Pass keeps it low to the same place. Holding any button drives it harder. */
  weight(short: boolean, heldSeconds: number) {
    const drive = clamp((heldSeconds - 0.18) / 0.9, 0, 1)
    if (short !== this.short) {
      this.short = short
      this.stale = true
      // An untouched short corner or quick throw goes to the nearest runner.
      if (!this.steered && this.m.restart !== 'Penalty') {
        if (short && this.m.restart === 'Corner') {
          const from = this.m.ball.p
          let best = 30
          for (const p of this.m.players) {
            const away = Math.hypot(p.pos.x - from.x, p.pos.z - from.z)
            if (!p.team && !p.sentOff && p !== this.m.holder && away < best) {
              best = away
              this.mate = p.i
            }
          }
          this.follow()
        } else if (short && this.direct) {
          this.onGoal = false
          this.pickMate('pass')
        }
      }
    }
    if (drive !== this.drive) {
      this.drive = drive
      this.stale = true
    }
    this.resolve()
  }

  /** Works the kick out again if the target, bend or weight has changed. */
  resolve() {
    if (!this.stale || this.raw) return
    this.stale = false
    const { m, aim, target, drive } = this
    aim.curve = this.short ? 0 : this.curl * maxCurl
    const goal = this.onGoal && !this.short
    aim.dip = goal && m.restart === 'Free kick' ? 2.6 : 0
    aim.spread = goal ? 0.005 + 0.034 * drive * drive : 0
    if (goal) aim.speed = this.baseSpeed + (this.maxSpeed - this.baseSpeed) * drive * 0.62
    else aim.elevation = this.short ? (this.throwing ? 10 : 0) : this.baseHeight * (1 - 0.5 * drive)
    // The hands release a throw in front of the body, so the start depends on the heading.
    for (let i = this.throwing ? 2 : 1; i--;) {
      const taker = m.holder
      if (this.throwing && taker)
        throwCenter(origin, taker.pos, facing.set(aim.x, 0, aim.z), playerHeight(taker.number) / 1.821, 0)
      else origin.copy(m.ball.p)
      const reached = aimAt(aim, origin, target, goal, m.surface, this.maxSpeed, 6.5 + 5 * drive)
      // Beyond the kicker's range the target waits at the furthest point he can reach.
      if (!goal && !i && aim.speed >= this.maxSpeed - 0.01 && drive === 0) target.set(reached.x, 0, reached.z)
    }
  }
}

export function aimControls(root: HTMLElement) {
  const panel = root.querySelector<HTMLElement>('#flightControls')!
  const lift = panel.querySelector<HTMLInputElement>('#lift')!
  const pace = panel.querySelector<HTMLInputElement>('#pace')!
  const degrees = panel.querySelector<HTMLElement>('#degrees')!
  const kmh = panel.querySelector<HTMLElement>('#kmh')!
  const point = new Vector3()
  let guide: typeof import('./flightGuide') | undefined
  let dial: RestartDial | undefined
  let drag: { id: number; x: number; y: number; dx: number; dy: number; at: number; moved: boolean } | undefined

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
  function put(x: number, y: number) {
    if (!dial || !guide) return
    const place = guide.pickTarget(x, y, dial.goalX, point)
    if (place) dial.place(point, place === 'goal')
  }

  lift.oninput = () => {
    if (dial) dial.tune(lift.valueAsNumber, dial.aim.speed)
    display()
  }
  pace.oninput = () => {
    if (dial) dial.tune(dial.aim.elevation, pace.valueAsNumber)
    display()
  }
  window.addEventListener('pointerdown', e => {
    if (!dial || !guide || drag || e.button || !(e.target instanceof HTMLCanvasElement)) return
    e.target.setPointerCapture(e.pointerId)
    // Dragging anywhere carries the target along one to one, so a thumb never covers it.
    const at = guide.targetScreen(dial.target)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: at.x - e.clientX, dy: at.y - e.clientY,
      at: e.timeStamp, moved: false }
  })
  window.addEventListener('pointermove', e => {
    if (!dial || !drag || e.pointerId !== drag.id) return
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return
    drag.moved = true
    put(e.clientX + drag.dx, e.clientY + drag.dy)
  })
  const end = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return
    // A tap sends the target straight there.
    if (e.type === 'pointerup' && !drag.moved && e.timeStamp - drag.at < 350) put(e.clientX, e.clientY)
    drag = undefined
  }
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  window.addEventListener('lostpointercapture', end)
  return {
    clear() { drag = undefined },
    /** Bend for the current dead ball, -1 to 1 with positive to the right of the kick. */
    bend(right: number) {
      dial?.bend(right * (dial.aim.x < 0 ? -1 : 1))
    },
    nudge(key: string) {
      if (!dial) return
      if (key === 'ArrowLeft' || key === 'ArrowRight') dial.steer((key === 'ArrowLeft' ? -0.3 : 0.3) * rad, 0)
      if (key === 'ArrowUp' || key === 'ArrowDown') dial.steer(0, key === 'ArrowUp' ? 0.3 : -0.3)
      if (key === 'Equal' || key === 'NumpadAdd') dial.tune(dial.aim.elevation, dial.aim.speed + 1)
      if (key === 'Minus' || key === 'NumpadSubtract') dial.tune(dial.aim.elevation, dial.aim.speed - 1)
      // A tap and a kick can land in the same frame.
      dial.resolve()
      display()
    },
    sync(m: Match, dt: number, turn: number, push: number, speed: number, short: boolean, seconds: number, curl = 0) {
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
      // The guide lives with the 3D view, which is not part of the first download.
      if (!guide) void import('./flightGuide').then(module => (guide = module))
      if (!dial || dial.aim !== m.manualAim) {
        dial = new RestartDial(m)
        m.manualAim = dial.aim
        drag = undefined
        lift.min = String(dial.minAngle)
        pace.max = String(dial.maxSpeed)
        panel.hidden = false
      }
      dial.step(dt, turn, push, speed, curl)
      dial.weight(short, seconds)
      display()
    },
  }
}

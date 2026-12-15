import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { advance, R, smooth, slideDuration, playerHeight, throwCenter } from './play'
import { jump, sweet } from './freekick'
import {
  clearSpin,
  dragFlightTime,
  lateralPerp,
  launchHorizontalSpeed,
  resolveWoodworkCollision,
  roleTraits,
  stepBallPhysics,
  stepPlayerKinematics,
  type SpinState,
} from './matchPhysics'
import {
  buildTacticalContext,
  chooseAIDecision,
  chooseSwitchTarget,
  classifyLoft,
  computeAIDribbleWish,
  computeOffBallTarget,
  difficultyProfile,
  planThroughBall,
  selectReceiver,
  type ContextHelpers,
} from './matchAI'
import {
  fullLengthHeaderAim,
  fullLengthHoldDelay,
  fullLengthPassScatter,
  fullLengthTackleCheck,
  fullLengthThinkDelay,
} from './fullLength'

export const formations = {
  '4-3-3': [
    [3, 0],
    [22, -24],
    [20, -8],
    [20, 8],
    [22, 24],
    [36, -14],
    [32, 0],
    [36, 14],
    [46, -22],
    [48, 0],
    [46, 22],
  ],
  '4-4-2': [
    [3, 0],
    [21, -24],
    [19, -8],
    [19, 8],
    [21, 24],
    [36, -23],
    [33, -7],
    [33, 7],
    [36, 23],
    [48, -7],
    [48, 7],
  ],
  '3-5-2': [
    [3, 0],
    [20, -15],
    [18, 0],
    [20, 15],
    [34, -26],
    [33, -12],
    [30, 0],
    [33, 12],
    [34, 26],
    [48, -7],
    [48, 7],
  ],
}
export type Shape = keyof typeof formations
export const numbers = [
  [1, 20, 3, 4, 18, 8, 5, 21, 23, 10, 9],
  [-1, -2, -12, -16, -19, -8, -6, -7, -10, -20, -21],
]
export const reserves = [
  { number: 2, name: 'Cruz' },
  { number: 6, name: 'Paz' },
  { number: 11, name: 'Lozano' },
  { number: 14, name: 'Mendes' },
  { number: 17, name: 'Santos' },
]
export const names = [
  ['Bruno', 'Vega', 'Marín', 'Sol', 'Alves', 'Nico', 'Ibarra', 'Milan', 'Costa', 'Silva', 'Ríos'],
  [
    'Ferrer',
    'Valle',
    'Kova',
    'Roman',
    'Ramoso',
    'Theo',
    'Anders',
    'Neri',
    'Luca',
    'Vidal',
    'Lopes',
  ],
]
export type Phase = 'restart' | 'play' | 'goal' | 'interval' | 'full'
type Restart =
  'Kick-off' | 'Throw-in' | 'Corner' | 'Goal kick' | 'Offside' | 'Free kick' | 'Penalty'
type Action = 'pass' | 'lob' | 'through' | 'shot'
type Sound =
  | 'pass'
  | 'touch'
  | 'kick'
  | 'post'
  | 'save'
  | 'goal'
  | 'whistle'
  | 'half'
  | 'end'
  | 'slide'
  | 'impact'
  | 'card'
export type Input = { x: number; z: number; sprint: boolean; press: boolean }
export const neutral: Input = { x: 0, z: 0, sprint: false, press: false }
const cap = MathUtils.clamp,
  up = new V(0, 1, 0)
const v = (x: number, z: number) => new V(x, 0, z)
const unit = (x: number, z: number) => v(x, z).normalize()
const gap = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)
const stats = () => ({
  goals: 0,
  shots: 0,
  target: 0,
  passes: 0,
  completed: 0,
  seconds: 0,
  saves: 0,
  corners: 0,
  offsides: 0,
  fouls: 0,
  yellows: 0,
  reds: 0,
})
function runner(i: number) {
  const team = +(i >= 11),
    role = i % 11
  return {
    i,
    team,
    role,
    number: numbers[team][role],
    name: names[team][role],
    pos: new V(),
    vel: new V(),
    face: v(team ? -1 : 1, 0),
    cycle: (i * 0.382) % 1,
    bank: 0,
    energy: 1,
    kick: -5,
    stun: 0,
    tackle: 0,
    slide: 0,
    slideSpeed: 0,
    connected: false,
    fall: 0,
    sentOff: false,
    yellows: 0,
    holding: false,
    wall: false,
    dive: 0,
    height: 1,
    throwing: -5,
    distribute: -5,
    recovery: -1,
    saveReach: 0,
    saveHeight: 1,
  }
}
export type Footballer = ReturnType<typeof runner>
export const booking = { approach: 0.92, first: 1.53, red: 2.42, end: 3.35 } as const

export class Match {
  forfeitedBy: 0 | 1 | null = null
  players = Array.from({ length: 22 }, (_, i) => runner(i))
  stats = [stats(), stats()]
  incident: {
    offender: number
    victim: number
    card: 'yellow' | 'second' | 'red' | null
    at: V
    age: number
    arrivals: Map<number, { slot: V; previous: V }>
  } | null = null
  referee = { pos: v(45, 8), face: v(1, 0), vel: new V(), cycle: 0 }
  private backpass = -1
  wallJump = -5
  private manualKeeper = -1
  scoreLog: { team: number; name: string; minute: number }[] = []
  ball = { p: new V(), v: new V(), q: new Quaternion() }
  phase: Phase = 'restart'
  restart: Restart = 'Kick-off'
  reason = ''
  timer = 0
  half = 1
  elapsed = 0
  time = 0
  control = 9
  owner = 9
  lastTouch = 9
  target = -1
  offside = new Set<number>()
  possession = 0
  held = 0
  switchTime = 0
  aim = 0
  spin = 0
  charge = -1
  shot = false
  star = false
  get trailAge() {
    return this.star && this.shot && !this.holder && this.phase === 'play' ? this.flight : 0
  }
  bend = 0
  scoredBy = -1
  celebrationStyle = 0
  goalSide = 1
  celebrationRun = new V()
  bench = [...reserves]
  changes = new Map<number, number>()
  hit = new V()
  tickSounds: Sound[] = []
  pending: {
    action: Action
    at: number
    velocity: V
    spot: V
    from: V
    curve: number
    throwIn: boolean
    punt: boolean
    exempt: boolean
  } | null = null
  private flight = 0
  private passSpot: V | null = null
  private postGrace = 0
  private nextAI = 0
  private blockedUntil = 0
  private turn = 0
  private intendedPass = false
  private firstTouch: { action: Action; dir: V; power: number; until: number } | null = null
  private lastInput = neutral
  private nextStep = 0
  private kickerTeam = 0
  private ballSpin: SpinState = { side: 0, top: 0, rate: 0 }
  private pendingTopSpin = 0
  private touchSettle = 0
  private touchKick = new V()
  private prevPasser = -1
  private lastPassTime = -99
  constructor(
    public minutes = 4,
    public difficulty = 1,
    public shape: Shape = '4-3-3',
    public auto = false,
    public away = false,
    private variation = 0,
  ) {
    this.resetKick(Number(away))
  }
  get active() {
    return this.players[this.control]
  }
  private get fullLength() {
    return this.minutes === 90
  }
  get receiving() {
    return (
      !this.holder && this.intendedPass && this.target === this.control && this.possession === 0
    )
  }
  cancelInput() {
    this.charge = -1
    this.firstTouch = null
  }
  get holder() {
    return this.players[this.owner]
  }
  get keeperAI() {
    return this.holder?.role === 0 && this.manualKeeper !== this.owner
  }
  get power() {
    return this.charge < 0 ? 0 : cap((this.time - this.charge) / 0.92, 0, 1)
  }
  get clock() {
    return Math.min(this.half * 2700, 2700 * (this.half - 1) + (this.elapsed * 90) / this.minutes)
  }
  get live() {
    return !this.incident && (this.phase === 'play' || this.phase === 'restart')
  }
  dir(team: number) {
    return (team === Number(this.away) ? 1 : -1) * (this.half === 1 ? 1 : -1)
  }
  distance(team: number, x: number) {
    return this.dir(team) > 0 ? 105 - x : x
  }
  private place(p: Footballer, x: number, z: number) {
    p.pos.set(x, 0, z)
    p.vel.setScalar(0)
    p.face.set(this.dir(p.team), 0, 0)
    p.stun = p.tackle = p.slide = p.dive = p.bank = 0
    p.fall = 0
    p.holding = false
    p.height = 1
    p.recovery = -1
    p.kick = p.throwing = p.distribute = -5
  }
  private shapeOf(team: number): Shape {
    return team ? '4-3-3' : this.shape
  }
  private base(p: Footballer) {
    return formations[this.shapeOf(p.team)][p.role]
  }
  private traits(p: Footballer) {
    return roleTraits(p.role, this.shapeOf(p.team))
  }
  private contextHelpers(): ContextHelpers {
    return {
      dir: (team) => this.dir(team),
      distance: (team, x) => this.distance(team, x),
      base: (p) => this.base(p as Footballer),
      shapeOf: (team) => this.shapeOf(team),
      isOffside: (p, origin) => this.isOffside(p as Footballer, origin),
      exempt: this.exempt,
    }
  }
  substitute(slot: number, number: number) {
    if (!this.live && this.phase !== 'interval') return
    if (this.players[slot]?.sentOff || !this.players[slot]?.role || this.players[slot].team !== 0)
      return
    if (!this.bench.some((r) => r.number === number) || [...this.changes.values()].includes(number))
      return
    this.changes.set(slot, number)
    if (this.phase !== 'play') this.applyChanges()
  }
  private applyChanges() {
    for (const [slot, number] of this.changes) {
      if (this.players[slot].sentOff) continue
      const index = this.bench.findIndex((r) => r.number === number)
      const sub = this.bench.splice(index, 1)[0]
      Object.assign(this.players[slot], sub, { energy: 1, yellows: 0 })
      if (
        this.phase === 'restart' &&
        this.restart === 'Throw-in' &&
        slot === this.owner &&
        !this.pending
      )
        throwCenter(
          this.ball.p,
          this.holder.pos,
          this.holder.face,
          playerHeight(this.holder.number) / 1.821,
          -0.3,
        )
    }
    this.changes.clear()
  }
  resetKick(team: number) {
    for (const p of this.players) {
      if (p.sentOff) continue
      let [x, z] = this.base(p)
      if (p.team === team && p.role === 9) {
        x = 51.96
        z = 0
      } else if (p.team === team && p.role === 6) {
        x = 48
        z = 3.2
      } else if (p.role === 8 || p.role === 10) {
        x = Math.min(x, 45)
        z *= 0.79
      } else if (Math.hypot(52.5 - x, z) < 10) x = 42
      this.place(p, this.dir(p.team) > 0 ? x : 105 - x, z * this.dir(p.team))
    }
    this.begin('Kick-off', team, 52.5, 0)
  }
  secondHalf() {
    if (this.phase !== 'interval') return
    this.half = 2
    this.elapsed = 0
    for (const p of this.players) p.energy = Math.min(1, p.energy + 0.18)
    this.resetKick(Number(!this.away))
  }
  private nearest(team: number, spot: V, except = -1) {
    let result = -1,
      best = Infinity
    for (const p of this.players) {
      if (p.sentOff) continue
      if (p.team !== team || p.i === except || !p.role) continue
      const d = gap(p.pos, spot) + p.stun * 8
      if (d < best) {
        best = d
        result = p.i
      }
    }
    return result
  }
  private begin(kind: Restart, team: number, x: number, z: number, reason = '') {
    if (this.elapsed >= this.minutes * 30 && this.checkTime()) return
    this.applyChanges()
    this.incident = null
    this.manualKeeper = this.backpass = -1
    if (kind === 'Offside' || kind === 'Free kick') {
      x = cap(x, 1, 104)
      z = cap(z, -33.5, 33.5)
    }
    for (const p of this.players) {
      if (p.sentOff) continue
      p.vel.setScalar(0)
      p.bank = p.stun = p.slide = p.dive = p.tackle = 0
      p.fall = 0
      p.holding = false
      p.wall = false
      p.pos.y = 0
      p.height = 1
      p.recovery = -1
      p.kick = p.throwing = p.distribute = -5
    }
    this.passSpot = null
    this.postGrace = 0
    this.cancelInput()
    this.phase = 'restart'
    this.restart = kind
    this.reason = reason
    this.timer = 0
    this.charge = -1
    this.pending = null
    this.shot = false
    this.bend = this.spin = 0
    clearSpin(this.ballSpin)
    this.pendingTopSpin = 0
    this.touchSettle = 0
    this.touchKick.setScalar(0)
    this.prevPasser = -1
    this.target = -1
    this.offside.clear()
    this.intendedPass = false
    const d = this.dir(team)
    const spot = this.ball.p.set(x, R, z)
    this.ball.v.setScalar(0)
    const taker =
      kind === 'Goal kick'
        ? team * 11
        : (kind === 'Kick-off' || kind === 'Penalty') && !this.players[team * 11 + 9].sentOff
          ? team * 11 + 9
          : this.nearest(team, spot)
    this.possession = team
    this.owner = this.lastTouch = taker
    this.held = 0
    const facing =
      kind === 'Throw-in'
        ? v(0, -Math.sign(z))
        : kind === 'Corner'
          ? unit(-d * 0.38, -Math.sign(z))
          : v(d, 0)
    this.place(this.holder, x - 0.54 * facing.x, z - 0.54 * facing.z)
    this.holder.face.copy(facing)
    if (kind === 'Throw-in') {
      this.holder.pos.z = Math.sign(z) * 34.02
      throwCenter(spot, this.holder.pos, facing, playerHeight(this.holder.number) / 1.821, -0.3)
      const outlet = this.players[this.nearest(team, spot, taker)]
      if (gap(outlet.pos, spot) > 11)
        this.place(outlet, cap(x + 6 * d, 3, 102), z - Math.sign(z) * 6)
    }
    if (kind === 'Corner') {
      this.stats[team].corners++
      for (const p of this.players) {
        if (p.sentOff) continue
        if (p.i === taker || !p.role) continue
        if (p.team === team ? p.role >= 6 : p.role <= 5) {
          const k = p.team === team ? p.role - 6 : p.role - 1
          this.place(
            p,
            x - d * (p.team === team ? 10 + (k % 2) * 4 : 7 + (k % 2) * 3),
            -9 + k * 4.5,
          )
        }
      }
    }
    if (kind === 'Free kick') {
      const goal = v(d > 0 ? 105 : 0, 0)
      const distance = gap(goal, spot)
      if (distance > 10 && distance < 32) {
        const axis = goal.clone().sub(spot).setY(0).normalize()
        const across = v(-axis.z, axis.x)
        const center = spot.clone().setY(0).addScaledVector(axis, 9.2)
        const wall = this.players
          .filter((p) => p.team !== team && p.role && !p.sentOff)
          .sort((a, b) => gap(a.pos, center) - gap(b.pos, center))
          .slice(0, distance < 25 ? 4 : 3)
        wall.forEach((p, i) => {
          const at = center.clone().addScaledVector(across, (i - (wall.length - 1) / 2) * 0.59)
          this.place(p, at.x, at.z)
          p.face.copy(axis).negate()
          p.wall = true
        })
        this.place(this.players[11 * (1 - team)], goal.x - d * 1.1, cap(z * 0.08, -1.4, 1.4))
        this.holder.face.copy(axis)
      }
    }
    if (kind === 'Goal kick' || kind === 'Penalty') {
      for (const p of this.players) {
        if (p.sentOff) continue
        if (p.i === taker || p.role === 0) continue
        if (kind === 'Penalty' && this.distance(team, p.pos.x) < 21)
          p.pos.x = x - 11 * d - (p.role % 4) * d
        if (kind === 'Goal kick' && this.distance(team, p.pos.x) > 84)
          p.pos.x = x + d * (17 + (p.role % 4) * 3)
      }
      if (kind === 'Penalty') this.place(this.players[(1 - team) * 11], d === 1 ? 104.75 : 0.25, 0)
    }
    for (const p of this.players) {
      if (p.sentOff) continue
      if (p.i === taker || !p.role) continue
      const clearance = p.team === team ? 2 : kind === 'Throw-in' ? 2.3 : 9.16
      if (gap(p.pos, spot) < clearance) {
        const out = p.pos.clone().sub(spot).setY(0)
        if (out.lengthSq() < 0.001) out.x = d
        p.pos.copy(spot).setY(0).add(out.setLength(clearance))
        p.pos.x = cap(p.pos.x, 1, 104)
        p.pos.z = cap(p.pos.z, -33, 33)
      }
    }
    this.control = team === 0 && this.holder.role ? taker : this.nearest(0, spot)
    this.switchTime = 0
    this.referee.pos.set(cap(x - d * 9, 5, 100), 0, z > 0 ? z - 7 : z + 7)
    this.referee.vel.setScalar(0)
    this.referee.face.copy(spot).sub(this.referee.pos).setY(0).normalize()
    if (
      kind === 'Kick-off' ||
      kind === 'Offside' ||
      kind === 'Penalty' ||
      (kind === 'Free kick' && !reason)
    )
      this.tickSounds.push('whistle')
  }
  switchPlayer() {
    if (!this.live || this.holder?.team === 0 || (this.pending && this.possession === 0)) return
    this.cancelInput()
    const lead = this.ball.p.clone().addScaledVector(this.ball.v, 0.28)
    this.control = chooseSwitchTarget(this.players, lead, this.control, this.dir(0), this.lastInput)
    this.switchTime = 1.65
  }
  aimDirection(input = this.lastInput) {
    const { x, z } = input
    return Math.hypot(x, z) > 0.15 ? unit(x, z) : this.active.face.clone()
  }
  kickoffTarget(p: Footballer) {
    const partner = 11 * p.team + 6
    if (p.i !== partner && !this.players[partner].sentOff) return partner
    return this.nearest(p.team, p.pos, p.i)
  }
  receiver(p: Footballer, dir: V, action: Action = 'pass', cpu = false) {
    return selectReceiver(
      p,
      dir,
      action,
      cpu,
      this.players,
      this.contextHelpers(),
      this.prevPasser,
      this.time - this.lastPassTime,
    )
  }
  private get exempt() {
    return this.phase === 'restart' && ['Throw-in', 'Corner', 'Goal kick'].includes(this.restart)
  }
  private isOffside(p: Footballer, origin: V) {
    const d = this.dir(p.team)
    if ((p.pos.x - 52.5) * d <= 0 || (p.pos.x - origin.x) * d <= 0.04) return false
    let ahead = 0
    for (const q of this.players)
      if (!q.sentOff && q.team !== p.team && (q.pos.x - p.pos.x) * d >= -0.04) ahead++
    return ahead < 2
  }
  press(action: Action, input = this.lastInput) {
    if (!this.live || this.pending || this.keeperAI) return
    // All other players start behind the spot. A targeted pass would
    // send the penalty backwards, so only offer a strike here.
    if (this.phase === 'restart' && this.restart === 'Penalty' && action !== 'shot') return
    if (this.receiving && action !== 'shot') {
      this.charge = -1
      this.firstTouch = {
        action,
        dir: this.aimDirection(input),
        power: 0.65,
        until: this.time + 0.45,
      }
      return
    }
    if (!this.receiving && this.holder?.team !== 0) {
      if (action === 'pass' || action === 'through') this.switchPlayer()
      else if (this.phase === 'play')
        this.challenge(this.active, action === 'lob', this.aimDirection(input))
      return
    }
    if (action === 'shot' && this.phase === 'restart' && this.restart === 'Kick-off')
      action = 'pass'
    if (action === 'shot' && !this.exempt) {
      if (this.charge < 0) {
        this.firstTouch = null
        this.charge = this.time
        this.aim = cap(input.z * 2.2, -2.2, 2.2)
      }
    } else this.kick(action === 'shot' ? 'lob' : action, this.aimDirection(input), 0.65)
  }
  release() {
    if (this.charge < 0) return
    if (this.receiving)
      this.firstTouch = {
        action: 'shot',
        dir: this.active.face.clone(),
        power: this.power,
        until: this.time + 0.45,
      }
    if (this.holder?.team === 0 && !this.holder.holding && !this.pending && this.live)
      this.kick('shot', this.active.face, this.power)
    this.charge = -1
  }
  private kick(action: Action, dir: V, power: number, cpu = false, forcedTarget = -1) {
    const p = this.holder
    if (!p || this.pending) return
    const d = this.dir(p.team),
      spot = this.ball.p.clone()
    const set = this.phase === 'restart' ? this.restart : null
    const throwIn = set === 'Throw-in'
    const distribute = p.holding && action === 'pass'
    const punt = p.holding && action === 'lob'
    if (set === 'Kick-off' && action === 'shot') action = 'pass'
    let velocity: V,
      curve = 0,
      topSpin = 0
    this.shot = action === 'shot'
    this.star = this.shot && !cpu && sweet(power)
    this.target = -1
    this.offside.clear()
    this.passSpot = null
    // Aim from the boot at impact, independent of the previous dribble direction.
    const alignBoot = (destination: V) => {
      if (!set) {
        const forward = destination.clone().sub(p.pos).setY(0).normalize()
        spot.copy(p.pos).addScaledVector(forward, 0.56).setY(R)
      }
    }
    if (this.shot) {
      const aim = v(d > 0 ? 105 : 0, this.aim)
      alignBoot(aim)
      const speed = 17 + power * 14
      const height = 0.26 + power * 1.47 + Math.max(0, power - 0.83) * 7.5
      curve = this.spin * 9.5
      // Natural topspin dip on firm and Star Strike drives; keep low finishes crisp and flat.
      topSpin = power > 0.48 ? (this.star ? 2.25 : 1.35 * smooth((power - 0.48) / 0.35)) : 0
      const speedScale = cap(speed / 23.2, 0.38, 1.2)
      const travelTime = () => dragFlightTime(Math.max(2.2, gap(aim, spot)), speed)
      if (curve && !set) {
        const initDir = aim.clone().sub(p.pos).setY(0)
        const perp = lateralPerp(initDir.x, initDir.z)
        const offset = (curve * speedScale * travelTime() * 0.44 * gap(aim, p.pos)) / speed
        alignBoot(aim.clone().addScaledVector(perp, -offset))
      }
      const duration = travelTime()
      const line = aim.clone().sub(spot).setY(0)
      const shotDist = Math.max(2.2, line.length())
      const perp = lateralPerp(line.x, line.z)
      velocity = line.normalize().multiplyScalar(speed)
      if (curve) velocity.addScaledVector(perp, -curve * speedScale * duration * 0.485)
      const effTop = topSpin * speedScale
      const dipComp = topSpin > 0 ? 0.56 * effTop : 0
      const dragVyComp = topSpin > 0 ? 1 + 0.006 * Math.max(0, shotDist - 12) : 1
      velocity.y =
        ((height - R) / duration + Math.min(11.2, (4.75 + dipComp) * duration)) * dragVyComp
      this.stats[p.team].shots++
    } else {
      if (set === 'Corner' && action === 'lob') dir = unit(-d * 0.36, -Math.sign(spot.z))
      const kickoff = set === 'Kick-off' && action === 'pass' ? this.kickoffTarget(p) : -1
      this.target =
        kickoff >= 0
          ? kickoff
          : forcedTarget >= 0
            ? forcedTarget
            : this.receiver(p, dir, action, cpu)
      const r = this.players[this.target]
      if (!r) return
      const dist = gap(spot, r.pos)
      let to: V
      if (action === 'through') {
        const planned = planThroughBall(
          p,
          r,
          dir,
          d,
          this.players,
          this.players[(1 - p.team) * 11],
        )
        to = planned.targetSpot
        curve = planned.curve
        topSpin = -0.32
      } else {
        to = r.pos.clone().addScaledVector(r.vel, Math.min(0.76, dist / 26))
        to.z = cap(to.z, -32, 32)
        to.x = cap(to.x, 2, 103)
      }
      if (this.fullLength && cpu && !set && !p.holding) {
        fullLengthPassScatter(p, r, to, action, this.players, this.time, this.variation)
      }
      if (gap(spot, to) < 0.1) to.copy(r.pos)
      if (distribute) {
        const forward = to.clone().sub(p.pos).setY(0).normalize()
        spot.copy(p.pos).addScaledVector(forward, 0.48).setY(1.25)
      } else if (throwIn) {
        const forward = to.clone().sub(p.pos).setY(0).normalize()
        throwCenter(spot, p.pos, forward, playerHeight(p.number) / 1.821, 0)
      } else alignBoot(to)
      this.passSpot = to.clone()
      const length = Math.max(1, gap(spot, to))
      const loft = action === 'lob' || throwIn || distribute || length > 30
      const loftInfo = loft
        ? classifyLoft(spot, to, d, set, action)
        : { whippedCross: false, curve: 0, backspin: 0 }
      if (loft) {
        if (loftInfo.curve) curve = loftInfo.curve
        topSpin = punt ? -0.55 : throwIn || distribute ? -0.25 : loftInfo.backspin
      }
      const duration = loft
        ? loftInfo.whippedCross && !set
          ? cap(length / 19.2, 0.86, 1.92)
          : cap(length / 17.2, 0.84, 2.45)
        : cap(length / (action === 'through' ? 17.2 : 18.2), 0.31, 1.72)
      const hSpeed = launchHorizontalSpeed(length, duration, !loft)
      const line = to.clone().sub(spot).setY(0)
      const perp = lateralPerp(line.x, line.z)
      velocity = line.normalize().multiplyScalar(hSpeed)
      const speedScale = cap(hSpeed / 23.2, 0.3, 1.15)
      if (curve) {
        // Only apply air curve to lofted passes/crosses, or light curl to driven through balls.
        const curveFactor = loft ? 0.43 : 0.24
        velocity.addScaledVector(perp, -curve * speedScale * duration * curveFactor)
      }
      const effGrav = 4.91 + 0.44 * topSpin * speedScale
      velocity.y = loft
        ? (effGrav + (loftInfo.whippedCross && !set ? 0.004 : 0.011) * length) * duration +
          (R - spot.y) / duration
        : 0
      this.stats[p.team].passes++
    }
    const facing = velocity.clone().setY(0).normalize()
    if (set && !throwIn) p.pos.copy(spot).setY(0).addScaledVector(facing, -0.56)
    if (set && throwIn) p.face.copy(facing)
    else {
      // Smoothly initiate turning toward the kick direction without a single-frame yaw snap.
      const curYaw = Math.atan2(p.face.x, p.face.z)
      const targetYaw = Math.atan2(facing.x, facing.z)
      const diff = Math.atan2(Math.sin(targetYaw - curYaw), Math.cos(targetYaw - curYaw))
      const yaw = curYaw + cap(diff, -0.32, 0.32)
      p.face.set(Math.sin(yaw), 0, Math.cos(yaw))
    }
    const at = this.time + (punt ? 0.54 : throwIn || distribute ? 0.28 : this.shot ? 0.145 : 0.112)
    if (set === 'Free kick') this.wallJump = this.shot ? at : -1
    if (throwIn) p.throwing = at
    else if (distribute) {
      p.distribute = at
      p.kick = -5
    } else p.kick = at
    this.pendingTopSpin = topSpin
    this.pending = {
      action,
      at,
      velocity,
      spot,
      from: this.ball.p.clone(),
      curve,
      throwIn,
      punt,
      exempt: this.exempt,
    }
    this.charge = -1
    this.phase = 'play'
    this.timer = 0
    this.reason = ''
  }
  private launch() {
    const k = this.pending!
    if (!k.exempt) {
      for (const r of this.players)
        if (
          !r.sentOff &&
          r.team === this.holder.team &&
          r !== this.holder &&
          this.isOffside(r, k.spot)
        )
          this.offside.add(r.i)
    }
    this.ball.p.copy(k.spot)
    this.ball.v.copy(k.velocity)
    this.bend = k.curve
    this.ballSpin.side = k.curve
    this.ballSpin.top = this.pendingTopSpin
    this.ballSpin.rate = 1
    this.pendingTopSpin = 0
    this.tickSounds.push(k.throwIn || this.holder.holding ? 'touch' : this.shot ? 'kick' : 'pass')
    this.intendedPass = !this.shot
    this.flight = 0
    this.lastTouch = this.owner
    this.prevPasser = this.owner
    this.lastPassTime = this.time
    this.kickerTeam = this.holder.team
    this.holder.holding = false
    this.manualKeeper = -1
    this.backpass = this.target === this.kickerTeam * 11 ? this.target : -1
    this.owner = -1
    this.pending = null
    this.spin = 0
    if (this.kickerTeam === 0 && this.target >= 0) {
      this.control = this.target
      this.switchTime = 0.85
    }
  }
  private take(p: Footballer, hands = false) {
    const ready = this.receiving && p.i === this.control
    const action = ready ? this.firstTouch : null
    this.firstTouch = null
    if (this.offside.has(p.i)) {
      this.stats[p.team].offsides++
      this.begin('Offside', 1 - p.team, p.pos.x, p.pos.z)
      return
    }
    if (this.intendedPass && this.kickerTeam === p.team && p.i !== this.lastTouch)
      this.stats[p.team].completed++
    const incomingVel = this.ball.v.clone()
    const incomingSpeed = incomingVel.length()
    const incomingHeight = this.ball.p.y
    this.offside.clear()
    this.passSpot = null
    if (!p.role) {
      p.face.set(this.dir(p.team), 0, 0)
      this.ball.p.x = cap(this.ball.p.x, 0.45, 104.55)
    }
    p.holding = hands
    this.manualKeeper = p.i === this.backpass ? p.i : -1
    this.backpass = -1
    this.owner = this.lastTouch = p.i
    this.possession = p.team
    this.held = 0
    if (!ready) {
      this.charge = -1
      this.spin = 0
    }
    this.nextAI = 0
    this.intendedPass = false
    this.shot = false
    this.bend = 0
    clearSpin(this.ballSpin)
    this.target = -1
    this.blockedUntil = this.time + 0.39
    this.control =
      p.team === 0 && (p.role || p.i === this.manualKeeper) ? p.i : this.nearest(0, p.pos)
    this.switchTime = 0.7

    const immediateKick = !hands && action && this.time <= action.until
    if (hands || immediateKick) {
      this.ball.v.setScalar(0)
      this.touchSettle = 0
      this.touchKick.setScalar(0)
      if (immediateKick) this.kick(action.action, action.dir, action.power)
      return
    }

    // Directional first touch & ball cushioning: keep ground touches crisp and responsive,
    // while giving incoming passes and aerial drops a genuine cushioned trap into stride.
    const traits = this.traits(p)
    const manualControl = p.team === 0 && !this.auto && p.i === this.control
    const stickMag = manualControl ? Math.hypot(this.lastInput.x, this.lastInput.z) : 0
    if (manualControl && stickMag > 0.22) {
      const stickDir = unit(this.lastInput.x, this.lastInput.z)
      p.face.lerp(stickDir, 0.58).normalize()
      const knock = this.lastInput.sprint ? 0.34 : 0.1
      this.touchKick.copy(stickDir).multiplyScalar(knock)
      this.touchSettle = cap(0.08 + incomingSpeed * 0.007 + Math.max(0, incomingHeight - 0.5) * 0.06, 0.07, 0.21) / traits.technique
      p.vel.lerp(stickDir.clone().multiplyScalar(this.lastInput.sprint ? 5.2 : 3.2), 0.28)
    } else if (incomingSpeed > 1.8) {
      const cushionDir = incomingVel.setY(0).normalize()
      const heavy = cap((incomingSpeed - 3) / 18, 0, 1) * (1.06 - 0.12 * traits.technique)
      this.touchKick.copy(cushionDir).multiplyScalar(0.08 + 0.18 * heavy)
      this.touchSettle = cap(0.07 + heavy * 0.14 + Math.max(0, incomingHeight - 0.55) * 0.07, 0.06, 0.22)
    } else {
      this.touchSettle = 0
      this.touchKick.setScalar(0)
    }
    this.ball.v.multiplyScalar(0.24)
    if (!p.role) this.ball.p.y = Math.min(this.ball.p.y, 0.26)
  }
  private challenge(p: Footballer, slide = false, dir = p.face) {
    if (p.sentOff || !p.role || p.stun || p.tackle || this.holder?.holding) return
    const other = this.holder
    if (slide) {
      p.tackle = 1.04
      p.slide = slideDuration
      p.connected = false
      p.slideSpeed = 6.6 + Math.max(0, p.vel.dot(dir)) * 0.54
      p.face.copy(dir).normalize()
      p.vel.copy(p.face).multiplyScalar(p.slideSpeed)
      this.tickSounds.push('slide')
      return
    }
    p.tackle = 0.57
    if (!other || other.team === p.team || this.time < this.blockedUntil || this.pending) {
      // Short commitment lunge on a mistimed standing tackle so skill turns can beat a lunge.
      p.vel.addScaledVector(dir.clone().setY(0).normalize(), 1.45)
      return
    }
    const ball = this.ball.p.clone().sub(p.pos).setY(0)
    const dist = ball.length()
    const toward = ball.normalize()
    const body = other.pos.clone().sub(p.pos)
    // A standing reach cannot go through the ball carrier's hips.
    const along = body.dot(toward)
    const carrierStrength = this.traits(other).strength
    if (
      along > 0 &&
      along < dist - 0.08 &&
      body.addScaledVector(toward, -along).length() < 0.39 * (0.96 + 0.06 * carrierStrength)
    ) {
      p.vel.addScaledVector(dir.clone().setY(0).normalize(), 1.15)
      return
    }
    if (dist > 1.24 || dir.dot(toward) < 0.28 || this.ball.p.y > 0.62) {
      p.vel.addScaledVector(dir.clone().setY(0).normalize(), 1.35)
      return
    }
    other.stun = 0.18
    this.take(p)
    this.tickSounds.push('touch')
  }

  private slideStep(p: Footballer, h: number) {
    const age = slideDuration - p.slide
    const leg = (t: number) => 0.12 + 0.88 * smooth(t / 0.2)
    const start = p.pos.clone().addScaledVector(p.face, leg(age))
    p.slide = Math.max(0, p.slide - h)
    const speed = p.slideSpeed * cap(1 - (age + h / 2) / 0.54, 0, 1)
    p.vel.copy(p.face).multiplyScalar(speed)
    p.pos.addScaledVector(p.vel, h)
    p.pos.x = cap(p.pos.x, 0, 105)
    p.pos.z = cap(p.pos.z, -34, 34)
    if (p.connected || age > 0.47 || this.holder?.holding) return
    // Sweep the extended boot. Compare entry distances so a single step can
    // cross both the ball and the carrier without changing the decision.
    const travel = p.pos
      .clone()
      .addScaledVector(p.face, leg(age + h))
      .sub(start)
      .dot(p.face)
    const contact = (at: V, radius: number) => {
      const delta = at.clone().sub(start).setY(0)
      const along = delta.dot(p.face)
      const square = radius * radius - delta.addScaledVector(p.face, -along).lengthSq()
      if (square < 0) return Infinity
      const offset = Math.sqrt(square)
      return along + offset >= 0 && along - offset <= travel
        ? Math.max(0, along - offset)
        : Infinity
    }
    const b = this.ball
    let first = b.p.y < 0.52 && this.holder?.team !== p.team ? contact(b.p, 0.34) : Infinity
    let victim: Footballer | undefined
    for (const q of this.players) {
      if (q.sentOff || q.team === p.team || q.fall || q.slide) continue
      const hit = contact(q.pos, 0.38)
      if (hit < first) {
        first = hit
        victim = q
      }
    }
    if (!Number.isFinite(first)) return
    p.connected = true
    if (victim) {
      p.slideSpeed *= 0.22
      const rear = victim.face.dot(p.face) > 0.53
      const force = speed + Math.max(0, -victim.vel.dot(p.face)) * 0.34
      const red = (rear && speed > 8.3) || force > 12
      const caution = rear || force > 7.6 || gap(victim.pos, b.p) > 2.8
      const card = red ? 'red' : caution ? (++p.yellows === 2 ? 'second' : 'yellow') : null
      if (card === 'yellow' || card === 'second') this.stats[p.team].yellows++
      p.sentOff = card === 'red' || card === 'second'
      if (p.sentOff) {
        this.stats[p.team].reds++
        this.changes.delete(p.i)
        if (this.control === p.i) this.control = this.nearest(0, b.p)
      }
      victim.fall = 0.001
      victim.vel.multiplyScalar(0.46).addScaledVector(p.face, speed * 0.26)
      this.stats[p.team].fouls++
      this.incident = {
        offender: p.i,
        victim: victim.i,
        at: victim.pos.clone(),
        card,
        age: 0,
        arrivals: new Map(),
      }
      this.restart =
        this.distance(victim.team, victim.pos.x) <= 16.5 && Math.abs(victim.pos.z) <= 20.16
          ? 'Penalty'
          : 'Free kick'
      this.reason = rear ? 'Challenge from behind' : 'Late challenge'
      this.cancelInput()
      this.pending = null
      this.shot = false
      // Momentum continues after the whistle. Keep the restart at the contact
      // point even while the ball rolls clear and both players recover.
      this.ball.v
        .multiplyScalar(0.58)
        .addScaledVector(p.face, speed * 0.48)
        .addScaledVector(victim.face, 1.2)
        .clampLength(0, 7)
      this.tickSounds.push('impact', 'whistle')
      return
    }
    const carrier = this.holder
    if (carrier && gap(carrier.pos, p.pos) < 1.65) {
      carrier.stun = 0.47
      carrier.vel.multiplyScalar(0.6)
    }
    this.cancelInput()
    this.pending = null
    this.target = this.owner = this.backpass = -1
    this.lastTouch = p.i
    this.possession = p.team
    this.passSpot = null
    this.shot = this.intendedPass = false
    this.flight = this.bend = 0
    clearSpin(this.ballSpin)
    this.offside.clear()
    b.v
      .copy(p.face)
      .multiplyScalar(3 + speed * 0.58)
      .setY(0.85)
    this.tickSounds.push('touch')
  }

  private officiate(h: number) {
    const r = this.referee
    const scene = this.incident
    const spot = scene ? this.players[scene.offender].pos : this.ball.p
    const target = spot.clone().setY(0)
    if (scene) {
      // Compress distant runs at the cut, leaving the final strides in shot.
      const lane = r.pos.clone().sub(target)
      if (scene.card && scene.age >= booking.approach && scene.age - h < booking.approach) {
        const victim = this.players[scene.victim].pos
        const side = unit(victim.z - spot.z, spot.x - victim.x)
        if (!side.lengthSq()) side.set(0, 0, 1)
        if (side.dot(lane) < 0) side.negate()
        const distance = cap(lane.length(), 3.2, 4.6)
        r.pos.copy(target).addScaledVector(side, distance)
        r.vel.copy(side).multiplyScalar(-Math.min(7, (distance - 1.85) * 4))
        lane.copy(side)
      }
      target.addScaledVector(lane.normalize(), 1.85)
    } else {
      target.x = cap(target.x - this.dir(this.possession) * 8, 7, 98)
      target.z = target.z * 0.55 + 6 * Math.cos(target.x / 26)
    }
    const wish = target
      .sub(r.pos)
      .multiplyScalar(scene ? 5 : 2.7)
      .clampLength(0, this.incident ? 8 : 6.9)
    r.vel.add(wish.sub(r.vel).clampLength(0, 21 * h))
    r.pos.addScaledVector(r.vel, h)
    r.face.copy(spot).sub(r.pos).setY(0).normalize()
    r.cycle += h * Math.min(0.62 + 0.536 * Math.sqrt(r.vel.length()), r.vel.length() * 0.6)
  }

  // The booking cuts forward to the referee's arrival. Give the closest
  // teammates their last few strides too, leaving space for the injured player.
  private gather(scene: NonNullable<Match['incident']>, victim: Footballer, offender: Footballer) {
    const towardRef = this.referee.pos.clone().sub(offender.pos).normalize()
    const behind = victim.pos.clone().sub(offender.pos).setY(0).normalize()
    for (const team of [victim.team, offender.team]) {
      const nearby = this.players
        .filter(
          (p) =>
            p.team === team &&
            p.role &&
            !p.sentOff &&
            p !== victim &&
            p !== offender &&
            gap(p.pos, scene.at) < 24,
        )
        .sort((a, b) => gap(a.pos, scene.at) - gap(b.pos, scene.at))
        .slice(0, 2)
      for (const [rank, p] of nearby.entries()) {
        const friend = team === victim.team
        const slot = offender.pos
          .clone()
          .addScaledVector(behind, friend ? 2.65 + rank * 1.3 : 1.2 + rank * 2.5)
          .addScaledVector(towardRef, friend ? (rank ? 1.8 : -0.92) : rank ? 3.95 : 3.2)
        const stride = p.pos
          .clone()
          .sub(slot)
          .setY(0)
          .clampLength(0, 2.8 + rank * 2)
        // Approach from the perimeter, without crossing the official.
        if (stride.dot(behind) < 0) stride.addScaledVector(behind, -1.6 * stride.dot(behind))
        if (stride.dot(towardRef) * (friend ? -1 : 1) < 0)
          stride.addScaledVector(towardRef, -1.6 * stride.dot(towardRef))
        scene.arrivals.set(p.i, { slot, previous: p.pos.clone() })
        p.pos.copy(slot).add(stride)
        p.face.copy(stride).negate().normalize()
        p.vel.copy(p.face).multiplyScalar(Math.min(stride.length() * 2, 4.2))
      }
    }
  }

  private stoppage(h: number) {
    const scene = this.incident!
    const victim = this.players[scene.victim]
    const offender = this.players[scene.offender]
    scene.age += h
    this.officiate(h)
    const crossed = (at: number) => scene.age >= at && scene.age - h < at
    if (scene.card && crossed(booking.approach) && !this.auto) this.gather(scene, victim, offender)
    if (scene.card && (crossed(booking.first) || (scene.card === 'second' && crossed(booking.red))))
      this.tickSounds.push('card')
    if (offender.slide) this.slideStep(offender, h)
    else {
      const look = this.referee.pos.clone().sub(offender.pos).normalize()
      offender.face.lerp(look, 1 - Math.exp(-h * 5)).normalize()
    }
    offender.tackle = Math.max(0, offender.tackle - h)
    advance(this.ball, h, 0.23)
    this.ball.v.multiplyScalar(Math.exp(-h * 1.25))
    victim.fall = Math.min(1, scene.age / 2.25)
    victim.pos.addScaledVector(victim.vel, h)
    victim.vel.multiplyScalar(Math.exp(-h * 6))
    for (const q of this.players) {
      if (q === victim || q === offender || q.sentOff) continue
      const slot = scene.arrivals.get(q.i)?.slot
      const toward = (slot ?? scene.at).clone().sub(q.pos)
      const distance = toward.length()
      const react = scene.age - 0.12 - (q.i % 5) * 0.06
      const speed = slot
        ? Math.min(4.6, distance * 2.8)
        : react < 0
          ? 0
          : !q.role
            ? react < 1.45 && distance > 7
              ? 1.14
              : 0
            : distance < 14
              ? cap((distance - 3.8 - (q.i % 3) * 0.5) * 2, -1.4, 3.8)
              : react < 1.1
                ? 0.65
                : 0
      q.vel.lerp(toward.normalize().multiplyScalar(speed), 1 - Math.exp(-h * 7))
      q.pos.addScaledVector(q.vel, h)
      q.cycle += h * Math.min(q.vel.length() * 0.59, 0.62 + 0.536 * Math.sqrt(q.vel.length()))
      const watch = scene.card && scene.age > booking.approach ? this.referee.pos : scene.at
      if (!slot || speed < 2) toward.copy(watch).sub(q.pos)
      q.face.lerp(toward.normalize(), 1 - Math.exp(-h * 5)).normalize()
    }
    if (scene.age < (scene.card ? booking.end : 2.32)) return
    for (const [i, { previous }] of scene.arrivals) this.players[i].pos.copy(previous)
    this.incident = null
    // Show the dismissal before ending the match. Never try to reposition
    // or select a restart taker for a side with fewer than seven players.
    if (offender.sentOff && this.stats[offender.team].reds >= 5) {
      this.forfeitedBy = offender.team === 0 ? 0 : 1
      this.phase = 'full'
      this.cancelInput()
      this.pending = null
      this.tickSounds.push('end')
      return
    }
    const pen = this.restart === 'Penalty'
    this.begin(
      this.restart,
      victim.team,
      pen ? (this.dir(victim.team) > 0 ? 94 : 11) : scene.at.x,
      pen ? 0 : scene.at.z,
      this.reason,
    )
  }

  private think(p: Footballer) {
    const set = this.phase === 'restart' ? this.restart : null
    const chance = Math.sin(++this.turn * 71.52 + this.time * 7.7 + this.variation)
    const profile = difficultyProfile(this.difficulty, p.team, this.auto)
    const decision = chooseAIDecision(
      p,
      set,
      this.held,
      this.fullLength,
      chance,
      this.players,
      profile,
      this.contextHelpers(),
      this.prevPasser,
      this.time - this.lastPassTime,
      this.time,
      this.clock,
      this.variation,
    )
    if (decision.type === 'kick') {
      if (decision.aim !== undefined) this.aim = decision.aim
      if (decision.spin !== undefined) this.spin = decision.spin
      this.kick(decision.action, decision.dir, decision.power, true, decision.targetId ?? -1)
    }
    this.nextAI =
      this.time +
      (this.fullLength
        ? fullLengthThinkDelay(
            p,
            this.players,
            this.distance(p.team, p.pos.x),
            profile,
            this.time,
            this.clock,
            this.variation,
          )
        : profile.thinkInterval)
  }
  private run(p: Footballer, wish: V, h: number, closeControl = false, carrying = false) {
    stepPlayerKinematics(p, wish, h, {
      closeControl,
      carrying,
      traits: this.traits(p),
    })
  }
  private updatePlayers(h: number, input: Input) {
    const b = this.ball.p
    const loose = !this.holder && !this.shot && this.target < 0
    const chase = loose ? b.clone().addScaledVector(this.ball.v, 0.36).setY(0) : b
    const helpers = this.contextHelpers()
    const ctx = buildTacticalContext(
      this.players,
      b,
      this.ball.v,
      this.possession,
      this.owner,
      this.target,
      loose,
      helpers,
    )
    const pressers = ctx.pressers
    if (
      !this.auto &&
      (this.possession === 1 || loose) &&
      this.switchTime <= 0 &&
      pressers[0] >= 0 &&
      gap(this.players[pressers[0]].pos, chase) + (loose ? 1 : 3) < gap(this.active.pos, chase)
    ) {
      this.control = pressers[0]
      this.switchTime = 0.68
    }
    const chosen = this.active
    const profiles = [
      difficultyProfile(this.difficulty, 0, this.auto),
      difficultyProfile(this.difficulty, 1, this.auto),
    ]
    for (const p of this.players) {
      if (p.sentOff) continue
      const manual =
        p.team === 0 && !this.auto && p === chosen && (!!p.role || this.manualKeeper === p.i)
      const cpu = p.team === 1 || this.auto
      const d = this.dir(p.team),
        own = p === this.holder
      const goalDist = this.distance(p.team, p.pos.x)
      const profile = profiles[p.team]
      const traits = this.traits(p)
      const energyPace = 0.9 + 0.1 * smooth(p.energy / 0.45)
      const pace = 6.24 * profile.paceScale * traits.pace * energyPace
      let wish = new V()
      let closeControl = false
      p.stun = Math.max(0, p.stun - h)
      p.tackle = Math.max(0, p.tackle - h)
      if (p.wall) {
        const t = this.time - this.wallJump
        p.pos.y = jump(t, p.i)
        if (t < 0.66) continue
        p.wall = false
      }
      if (p.slide) {
        this.slideStep(p, h)
        if (this.incident) return
        continue
      }
      if (!p.role && (!this.shot || own)) {
        if (p.dive && p.recovery < 0) {
          p.saveReach = p.dive
          p.saveHeight = p.height
          p.recovery = 0
        }
        if (p.recovery >= 0) {
          // Let the save land before the keeper folds the trailing knee under
          // the hips. Small blocks recover faster than a fully extended dive.
          const duration = 0.39 + 0.51 * Math.abs(p.saveReach)
          p.recovery = Math.min(1, p.recovery + h / duration)
          const rise = smooth((p.recovery - 0.23) / 0.77)
          const land = smooth(p.recovery / 0.42) * smooth(Math.abs(p.saveReach))
          p.height = MathUtils.lerp(MathUtils.lerp(p.saveHeight, 0.29, land), 1, rise)
          p.dive = p.saveReach * (1 - rise)
          if (p.recovery >= 1) p.recovery = -1
        } else if (!p.holding) p.height += (1 - p.height) * (1 - Math.exp(-h * 6))
      }
      if (p.stun > 0) {
        p.vel.multiplyScalar(Math.exp(-h * 15))
        continue
      }
      if (this.pending && own) {
        // Plant smoothly into the kick and finish rotating hips smoothly toward the strike.
        const k = this.pending
        if (!k.throwIn) {
          const targetYaw = Math.atan2(k.velocity.x, k.velocity.z)
          const curYaw = Math.atan2(p.face.x, p.face.z)
          const diff = Math.atan2(Math.sin(targetYaw - curYaw), Math.cos(targetYaw - curYaw))
          const yaw = curYaw + cap(diff, -20 * h, 20 * h)
          p.face.set(Math.sin(yaw), 0, Math.cos(yaw))
        }
        if (!k.throwIn && !k.punt && !p.holding && p.vel.lengthSq() > 0.04) {
          const carryStep = p.vel.clone().multiplyScalar(h * 0.28)
          p.pos.add(carryStep)
          p.pos.x = cap(p.pos.x, 0, 105)
          p.pos.z = cap(p.pos.z, -34, 34)
          k.spot.add(carryStep)
          k.from.add(carryStep)
        }
        p.vel.multiplyScalar(Math.exp(-h * 16))
        continue
      }
      if (this.time - p.kick < 0.08) {
        // Brief natural follow-through deceleration after impact.
        p.vel.multiplyScalar(Math.exp(-h * 11))
        p.pos.addScaledVector(p.vel, h * 0.45)
        p.pos.x = cap(p.pos.x, -0.75, 105.75)
        p.pos.z = cap(p.pos.z, -34.65, 34.65)
        continue
      }
      const claim =
        loose &&
        !p.role &&
        this.distance(1 - p.team, b.x) < 12.5 &&
        Math.abs(b.z) < 12.5 &&
        this.ball.v.length() < 8.5 &&
        gap(p.pos, b) < gap(this.players[pressers[p.team]].pos, b) + 0.6
      if (own && p.holding) {
        const step = cap(9 - this.distance(1 - p.team, p.pos.x), 0, 3.4)
        wish.set(d * step, 0, -0.32 * p.pos.z).clampLength(0, 3.7)
        if (this.held < 0.38 || p.recovery >= 0) wish.setScalar(0)
      } else if (claim) {
        wish.copy(chase).sub(p.pos).multiplyScalar(5).clampLength(0, 5.9)
      } else if (
        loose &&
        p.i === pressers[p.team] &&
        (!manual || Math.hypot(input.x, input.z) <= 0.16)
      ) {
        wish.copy(chase).sub(p.pos).multiplyScalar(5).clampLength(0, 8.35 * traits.pace)
      } else if (!this.holder && p.i === this.target) {
        const intercept = b
          .clone()
          .addScaledVector(this.ball.v, Math.min(0.18, gap(b, p.pos) / 19))
          .setY(0)
        const dest = this.passSpot && gap(b, this.passSpot) > 1.3 ? this.passSpot : intercept
        wish.copy(dest).sub(p.pos).multiplyScalar(5).clampLength(0, 8.35 * traits.pace)
        // Keep the receiving run assisted while letting the stick bias the first touch.
        if (manual) wish.addScaledVector(v(input.x, input.z), 1.85).clampLength(0, 8.65 * traits.pace)
      } else if (manual && Math.hypot(input.x, input.z) > 0.16) {
        closeControl = !input.sprint
        const baseMove = own ? 6.18 : 6.45
        const sprintMove = own ? 6.55 + 2.38 * p.energy : 6.82 + 2.46 * p.energy
        wish
          .set(input.x, 0, input.z)
          .clampLength(0, 1)
          .multiplyScalar((input.sprint ? sprintMove : baseMove) * traits.pace)
        if (this.charge >= 0) wish.multiplyScalar(0.36)
      } else if (own && cpu && p.role) {
        wish = computeAIDribbleWish(
          p,
          pace,
          d,
          goalDist,
          this.players,
          this.fullLength,
          profile,
          this.time,
          this.clock,
          this.variation,
        )
        closeControl = wish.length() < 5.8
      } else if (!own && (!manual || input.press || !p.role)) {
        const offBall =
          manual && input.press
            ? { dest: b.clone().setY(0), urgency: 1.15 }
            : computeOffBallTarget(
                p,
                b,
                this.ball.v,
                this.possession,
                this.owner,
                this.target,
                !!this.pending,
                this.time,
                ctx,
                this.players,
                profile,
                helpers,
                this.fullLength,
                this.clock,
                this.variation,
              )
        const target = offBall.dest
        if (!p.role && !this.holder && d * this.ball.v.x < -5) {
          const linear = (p.pos.x - b.x) / this.ball.v.x
          // Allow for drag while reading the trajectory towards the keeper's plane.
          const dt = linear * (1 + 0.0065 * this.ball.v.length() * Math.max(0, linear))
          // Slower shots give time to set and move across the line before diving.
          const speed = Math.hypot(this.ball.v.x, this.ball.v.z)
          const diveWindow = cap(
            0.305 + profile.keeperWindowDelta + (23 - speed) * 0.031,
            0.2,
            0.53,
          )
          const perp = lateralPerp(this.ball.v.x, this.ball.v.z)
          const speedScale = cap(speed / 22, 0.25, 1.32)
          const effCurveZ = this.bend * speedScale * perp.z
          const effTop = this.ballSpin.top * speedScale
          if (dt >= diveWindow && dt < 0.8) {
            const predicted = b.z + dt * this.ball.v.z + 0.5 * effCurveZ * dt * dt
            target.z += (cap(predicted, -3.35, 3.35) - target.z) * 0.13
          }
          if (dt < diveWindow && dt > -0.08) {
            p.recovery = -1
            const end = b.z + dt * this.ball.v.z + 0.5 * effCurveZ * dt * dt
            const side = (end - p.pos.z) * -d
            if (
              Math.abs(side) > 0.47 &&
              Math.abs(end) < 4.45 &&
              (Math.abs(p.dive) < 0.01 || side * p.dive < 0)
            )
              p.dive = Math.sign(side) * 0.09
            p.dive = cap(p.dive * (1 + h * 10), -1, 1)
            p.height = cap(
              b.y + dt * this.ball.v.y - (4.9 + 0.5 * effTop) * dt * dt,
              0.2,
              2.3,
            )
            target.z = cap(end, -3.35, 3.35)
          }
        }
        const maxSpeed = p.role
          ? pace * offBall.urgency + (input.press && manual ? 1.55 : 0)
          : 4.75
        wish = target
          .sub(p.pos)
          .multiplyScalar(p.role ? 2.55 : 3.9)
          .clampLength(0, maxSpeed)
        closeControl = !p.role || offBall.urgency < 1.02
      }
      if (!own) {
        for (const q of this.players) {
          if (q.sentOff || p === q || q === this.holder) continue
          const space = gap(q.pos, p.pos)
          if (space < 1.7) wish.addScaledVector(p.pos.clone().sub(q.pos), 3.7 * (1.7 - space))
        }
      }
      if (!own && this.holder && this.holder.team !== p.team) {
        const away = p.pos.clone().sub(this.holder.pos)
        const separation = away.length()
        if (separation < 0.82 && separation > 0) {
          away.normalize()
          const closing = wish.dot(away)
          if (closing < 0) wish.addScaledVector(away, -closing)
          wish.addScaledVector(away, (0.82 - separation) * 9)
        }
      }
      if (!p.role && p.recovery >= 0) wish.multiplyScalar(smooth((p.recovery - 0.48) / 0.52))
      this.run(p, wish, h, closeControl, own)
      if (!own && !p.role) {
        // Shuffle square to the shot. Limit the turn so a rebound past the
        // shoulder cannot flip the entire keeper in a single frame.
        const facing = Math.atan2(p.face.x, p.face.z)
        const target = p.dive ? (d * Math.PI) / 2 : Math.atan2(b.x - p.pos.x, b.z - p.pos.z)
        const diff = target - facing
        const yaw = facing + cap(Math.atan2(Math.sin(diff), Math.cos(diff)), -h * 9, h * 9)
        p.face.set(Math.sin(yaw), 0, Math.cos(yaw))
      } else if (!own && p.vel.length() < 0.5) p.face.copy(unit(b.x - p.pos.x, b.z - p.pos.z))
      if (
        !own &&
        this.holder &&
        p.team !== this.possession &&
        !this.pending &&
        p.tackle === 0 &&
        this.time >= this.blockedUntil
      ) {
        if (this.holder.holding || this.held < 0.4 || (manual && !input.press)) continue
        if (!p.role) {
          const exposed = gap(this.holder.pos, p.pos) > gap(b, p.pos) + 0.24
          if (
            exposed &&
            gap(b, p.pos) < 0.76 &&
            b.y < 0.65 &&
            this.distance(1 - p.team, b.x) <= 16.5 &&
            Math.abs(b.z) <= 20.16
          ) {
            p.height = 0.24
            p.dive = (Math.sign((b.z - p.pos.z) * -d) || 1) * 0.41
            this.tickSounds.push('save')
            this.take(p, true)
            return
          }
          continue
        }
        if (this.fullLength && cpu) {
          const check = fullLengthTackleCheck(
            p,
            this.holder,
            b,
            p.i === pressers[p.team],
            this.held,
            this.distance(1 - p.team, b.x),
            profile,
            this.time,
            this.clock,
            this.variation,
          )
          if (check.challenge) this.challenge(p, check.slide, check.dir)
          continue
        }
        const range = gap(b, p.pos)
        const aggressiveness = Math.sin(p.i * 3 + this.time * 2.3 + this.variation)
        const ballExposed = range < gap(this.holder.pos, p.pos) - 0.05
        const headOn = p.face.dot(this.holder.face) < -0.2
        const slideThreshold = p.yellows
          ? 0.995
          : this.fullLength
            ? ballExposed && headOn && range < 2.35
              ? 0.994
              : 1.1
            : this.difficulty === 0
              ? ballExposed && headOn && range < 2.35
                ? 0.995
                : 1.1
              : this.difficulty >= 2 && !ballExposed
                ? 0.995
                : profile.slideGate
        const slide =
          cpu &&
          p.i === pressers[p.team] &&
          this.held > 0.42 &&
          range > 1.48 &&
          range < 3.65 &&
          p.vel.length() > 4.2 &&
          p.face.dot(unit(b.x - p.pos.x, b.z - p.pos.z)) > 0.85 &&
          aggressiveness > slideThreshold
        const reach = manual ? 1.22 : profile.tackleReach
        if (slide || (range < reach && (manual || aggressiveness > profile.tackleGate)))
          this.challenge(p, slide)
      }
    }
  }
  private carry(h: number) {
    const p = this.holder,
      b = this.ball
    if (p.holding) {
      const rise = smooth(this.held / 0.35)
      const reach = Math.abs(p.dive)
      const hands = p.pos.clone().addScaledVector(p.face, 0.36)
      hands.x += p.face.z * p.dive * 0.53
      hands.z -= p.face.x * p.dive * 0.53
      hands.y = MathUtils.lerp(p.height, 1.14, rise * (1 - reach))
      b.p.lerp(hands, 1 - Math.exp(-h * 26))
      b.v.copy(p.vel)
      return
    }
    const speed = p.vel.length()
    const pace = cap(speed / 8, 0, 1)
    const manualClose = p.team === 0 && !this.auto && p.i === this.control && !this.lastInput.sprint
    const closeControl = manualClose || speed < 5.3
    const stride = Math.PI * 2 * p.cycle

    // Close control glues the ball tighter to the boots; sprint dribbling pushes rhythmic knock-on touches.
    const push = closeControl
      ? 0.43 + pace * (0.24 - 0.09 * Math.cos(2 * stride + 2.14))
      : 0.48 + pace * (0.42 - 0.18 * Math.cos(2 * stride + 2.14))

    // Organic body-shielding: tuck the ball subtly onto the far foot away from a close challenger.
    let shieldOffset = 0
    let nearestOpp = 2.2
    for (const opp of this.players) {
      if (opp.sentOff || opp.team === p.team || !opp.role) continue
      const dOpp = gap(opp.pos, p.pos)
      if (dOpp < nearestOpp) {
        nearestOpp = dOpp
        const rx = opp.pos.x - p.pos.x
        const rz = opp.pos.z - p.pos.z
        // Local right vector is (-face.z, face.x) -> Wait: side offset below adds (+face.z, -face.x).
        const sideDot = rx * p.face.z - rz * p.face.x
        shieldOffset = -Math.sign(sideDot || 1) * cap((2.2 - dOpp) / 1.4, 0, 1) * 0.13
      }
    }

    const side = 0.095 * Math.cos(stride + 1.07) * pace + 0.09 * (1 - pace) + shieldOffset
    const to = p.pos.clone().addScaledVector(p.face, push)
    to.x += p.face.z * side
    to.z -= p.face.x * side

    // Blend directional first-touch cushioning smoothly into normal dribble stride.
    if (this.touchSettle > 0) {
      this.touchSettle = Math.max(0, this.touchSettle - h)
      const u = cap(this.touchSettle / 0.2, 0, 1)
      to.addScaledVector(this.touchKick, u)
    }

    to.y = R + (closeControl ? 0.016 : 0.028) * pace * Math.abs(Math.sin(stride * 2))
    const old = b.p.clone()
    const tetherRate = this.touchSettle > 0 ? 18 : closeControl ? 30 : 23
    b.p.lerp(to, 1 - Math.exp(-h * tetherRate))
    if (this.time < this.blockedUntil - 0.2) b.p.y = Math.max(R, b.p.y)
    if (!p.role) {
      b.p.x = cap(b.p.x, 0.12, 104.88)
      b.p.y = Math.min(b.p.y, 0.28)
    }
    b.v
      .copy(b.p)
      .sub(old)
      .multiplyScalar(1 / h)
    const axis = up.clone().cross(b.v)
    const axisLen = axis.length()
    if (axisLen > 1e-4) {
      b.q.premultiply(
        new Quaternion().setFromAxisAngle(axis.divideScalar(axisLen), (axisLen * h) / R),
      )
    }
    if (pace > 0.42 && this.time > this.nextStep) {
      this.nextStep = this.time + 0.55 - 0.24 * pace
      this.tickSounds.push('touch')
    }
  }
  private fly(h: number) {
    const b = this.ball
    this.flight += h
    stepBallPhysics(b, this.ballSpin, h, false)
    this.bend = this.ballSpin.side
    const { p, v: vel } = b
    if (resolveWoodworkCollision(b)) {
      this.tickSounds.push('post')
      clearSpin(this.ballSpin)
      this.bend = 0
      this.shot = false
      this.postGrace = this.time + 0.55
    }
    if (this.boundary()) return
    // A missed pass becomes loose as it passes its intended landing point.
    if (this.passSpot && this.passSpot.clone().sub(p).setY(0).dot(vel) < -1) {
      this.cancelInput()
      this.passSpot = null
      this.target = -1
    }
    // Resolve contested balls by proximity, independent of roster order.
    const nearby = this.players.filter(
      (a) =>
        !a.sentOff && !a.slide && Math.abs(a.pos.x - p.x) < 1.65 && Math.abs(a.pos.z - p.z) < 1.65,
    )
    nearby.sort((a, b) => gap(a.pos, p) - gap(b.pos, p))
    for (const actor of nearby) {
      if (
        actor.stun > 0.01 ||
        this.time - actor.kick < 0.2 ||
        (actor.i === this.lastTouch && this.flight < 0.26)
      )
        continue
      const dist = gap(actor.pos, p),
        gk =
          !actor.role &&
          actor.i !== this.backpass &&
          this.distance(actor.team, p.x) > 88.5 &&
          Math.abs(p.z) < 20.16
      const d = this.dir(actor.team)
      const reaching = (p.z - actor.pos.z) * -d * actor.dive > 0 ? Math.abs(actor.dive) : 0
      const overhead = cap((actor.height - 1.65) / 0.5, 0, 1)
      if (gk && dist < 0.66 + reaching * 0.47 && p.y < 1.96 + 0.35 * Math.max(reaching, overhead)) {
        actor.height = cap(p.y, 0.2, 2.3)
        if (actor.height < 0.52 && !actor.dive)
          actor.dive = (Math.sign((p.z - actor.pos.z) * -d) || 1) * 0.22
        const speed = vel.length()
        const dt = this.distance(1 - actor.team, p.x) / Math.max(1, -vel.x * d)
        const perp = lateralPerp(vel.x, vel.z)
        const speedScale = cap(Math.hypot(vel.x, vel.z) / 22, 0.25, 1.32)
        const effCurveZ = this.bend * speedScale * perp.z
        const effTop = this.ballSpin.top * speedScale
        const onTarget =
          -d * vel.x > 0 &&
          Math.abs(p.z + dt * vel.z + 0.5 * effCurveZ * dt * dt) < 3.55 &&
          p.y + vel.y * dt - (4.9 + 0.5 * effTop) * dt * dt < 2.34
        if (this.shot && actor.team !== this.kickerTeam && onTarget) {
          this.stats[actor.team].saves++
          this.stats[this.kickerTeam].target++
        }
        if (speed > 9) this.tickSounds.push('save')
        if (speed > 16 && (dist > 0.73 || speed > 23 || reaching > 0.44)) {
          const side = Math.sign(p.z) || Math.sign(p.z - actor.pos.z) || 1
          const lateral = 6.8 + speed * 0.12
          // Tip around the post only when the rebound clears the frame. Otherwise
          // push forward and wide, including dives back across the goalmouth.
          const lineGap = this.distance(1 - actor.team, p.x)
          const wide = reaching > 0.45 && Math.abs(p.z) + (lateral * lineGap) / 3.7 > 4.25
          vel.set(d * (wide ? -3.7 : 6.1), 2.5, side * lateral)
          this.shot = false
          this.bend = 0
          clearSpin(this.ballSpin)
          this.lastTouch = actor.i
          this.flight = 0
          this.postGrace = this.time + 0.55
          this.cancelInput()
          this.intendedPass = false
          this.target = -1
          this.passSpot = null
          return
        }
        this.take(actor, true)
        return
      }
      if (
        !gk &&
        dist < (this.shot ? 0.43 : actor.i === this.target ? 1.4 : 0.87) &&
        p.y < (this.shot ? 1.75 + actor.pos.y : 2.12) &&
        (!actor.wall || p.y + R > actor.pos.y)
      ) {
        const speed = vel.length()
        if (this.shot && speed > 13 && !this.offside.has(actor.i)) {
          // A glancing block carries sideways. Give the kicker time to finish
          // the follow-through before they can collect the rebound.
          const across = (p.z - actor.pos.z) * vel.x - (p.x - actor.pos.x) * vel.z
          const deflection = cap(across / (speed * 0.43), -1, 1)
          const vx = vel.x,
            vz = vel.z
          vel.set(
            -0.31 * vx - 0.46 * deflection * vz,
            1.8 + 1.3 * Math.abs(deflection),
            -0.31 * vz + 0.46 * deflection * vx,
          )
          this.shot = false
          this.lastTouch = actor.i
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.tickSounds.push('impact')
        } else if (
          !this.shot &&
          p.y > 1.4 &&
          !this.offside.has(actor.i) &&
          this.distance(actor.team, p.x) < 14.5 &&
          Math.abs(p.z) < 11.5 &&
          ((this.receiving &&
            actor.i === this.control &&
            (this.firstTouch?.action === 'shot' || this.charge >= 0)) ||
            ((actor.team === 1 || this.auto) &&
              actor.team === this.kickerTeam &&
              this.flight > 0.42))
        ) {
          // Directed aerial header on goal from a cross or corner!
          const oppGK = this.players[(1 - actor.team) * 11]
          const goalX = d > 0 ? 105 : 0
          const humanHeader = this.receiving && actor.i === this.control
          const hdrProfile = difficultyProfile(this.difficulty, actor.team, this.auto)
          const cornerSide = humanHeader
            ? Math.sign(this.aim || this.lastInput.z || -oppGK.pos.z || 1)
            : oppGK && Math.abs(oppGK.pos.z) > 0.35
              ? -Math.sign(oppGK.pos.z)
              : -Math.sign(p.z || 1)
          const hdrScatter = humanHeader ? 0.45 : hdrProfile.shotScatter * 1.15
          const flHeader =
            this.fullLength && !humanHeader
              ? fullLengthHeaderAim(
                  actor,
                  oppGK,
                  p,
                  this.players,
                  hdrProfile,
                  this.time,
                  this.variation,
                )
              : null
          const aimZ = flHeader
            ? flHeader.aimZ
            : cap(
                cornerSide * (humanHeader ? 2.4 : 1.95) +
                  Math.sin(this.time * 17.3 + actor.i * 2.7 + this.variation) * hdrScatter,
                -4.2,
                4.2,
              )
          const aimPt = v(goalX, aimZ)
          const headerSpeed = 11.4 + 2.6 * this.traits(actor).strength
          const duration = dragFlightTime(Math.max(2, gap(aimPt, p)), headerSpeed)
          const targetH = flHeader
            ? flHeader.targetH
            : cap(0.42 + Math.abs(Math.sin(actor.i * 2.1 + this.time)) * 1.35, 0.35, 2.2)
          const dirToGoal = aimPt.sub(p).setY(0).normalize()
          vel.copy(dirToGoal).multiplyScalar(headerSpeed)
          vel.y = (targetH - p.y) / duration + 4.75 * duration
          actor.face.copy(dirToGoal)
          this.shot = true
          this.star = false
          this.intendedPass = false
          this.lastTouch = actor.i
          this.kickerTeam = actor.team
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.ballSpin.top = 0.9
          this.target = -1
          this.passSpot = null
          this.firstTouch = null
          this.charge = -1
          this.stats[actor.team].shots++
          this.tickSounds.push('kick')
        } else if (
          !this.shot &&
          actor.team !== this.kickerTeam &&
          actor.i !== this.target &&
          speed > 14.2 &&
          dist > 0.64 &&
          p.y < 1.35 &&
          !this.offside.has(actor.i)
        ) {
          // Stretched edge-of-reach deflection on a fierce pass creates natural loose second balls.
          const away = p.clone().sub(actor.pos).setY(0)
          if (away.lengthSq() < 1e-4) away.set(-vel.x, 0, -vel.z)
          away.normalize()
          vel.multiplyScalar(0.32).addScaledVector(away, 3.4).setY(1.25)
          this.lastTouch = actor.i
          this.intendedPass = false
          this.flight = 0
          this.bend = 0
          clearSpin(this.ballSpin)
          this.cancelInput()
          this.target = -1
          this.passSpot = null
          this.tickSounds.push('touch')
        } else {
          this.take(actor)
        }
        return
      }
    }
    if (this.flight > 1.75 && vel.length() < 8) {
      this.cancelInput()
      this.target = -1
      this.passSpot = null
      this.shot = false
    }
  }
  private boundary() {
    const b = this.ball.p,
      team = this.players[this.lastTouch].team
    if (Math.abs(b.z) > 34 + R) {
      this.begin('Throw-in', 1 - team, cap(b.x, 1, 104), Math.sign(b.z) * 34)
      return true
    }
    if (b.x >= -R && b.x <= 105 + R) return false
    const right = b.x > 52.5,
      attack = this.dir(0) === (right ? 1 : -1) ? 0 : 1
    if (Math.abs(b.z) < 3.66 - R && b.y <= 2.44 - R) {
      this.phase = 'goal'
      this.timer = 0
      this.pending = null
      this.charge = -1
      this.scoredBy = attack === team ? this.lastTouch : this.nearest(attack, b)
      this.celebrationStyle =
        (Math.floor(this.variation * 4) + this.scoreLog.length + this.scoredBy) % 3
      this.goalSide = right ? 1 : -1
      this.hit.copy(b)
      this.stats[attack].goals++
      this.chooseCelebrationRun()
      if (this.shot) this.stats[attack].target++
      this.scoreLog.push({
        team: attack,
        name: this.players[this.lastTouch].name + (team === attack ? '' : ' (OG)'),
        minute: Math.ceil(this.clock / 60),
      })
      this.tickSounds.push('goal')
    } else if (team === attack)
      this.begin('Goal kick', 1 - attack, right ? 99.5 : 5.5, Math.sign(b.z) * 6)
    else this.begin('Corner', attack, right ? 104.7 : 0.3, Math.sign(b.z || 1) * 33.67)
    return true
  }
  private chooseCelebrationRun() {
    const lead = this.players[this.scoredBy]
    let best = -Infinity
    // Choose one clear lane for the run and the camera tracking ahead of it.
    for (const side of [this.hit.z < 0 ? -1 : 1, this.hit.z < 0 ? 1 : -1]) {
      for (const inward of [0.7, 0.32, 1.18, 0.06, 1.9]) {
        const path = unit(-this.goalSide * inward, side)
        const end = lead.pos.clone().addScaledVector(path, 23)
        let score = -Math.abs(inward - 0.7) * 0.35
        if (Math.abs(end.z) > 32 || end.x < 2 || end.x > 103) score -= 100
        for (const p of this.players) {
          if (p.sentOff || p === lead) continue
          const delta = p.pos.clone().sub(lead.pos).addScaledVector(p.vel, 0.1)
          const along = delta.dot(path)
          if (along < 0.3 || along > 23) continue
          const clearance = delta.addScaledVector(path, -along).length()
          score -= Math.max(0, 2.3 - clearance) ** 2
        }
        if (score > best) {
          best = score
          this.celebrationRun.copy(path)
        }
      }
    }
  }
  private celebrate(h: number) {
    const lead = this.players[this.scoredBy]
    const path = this.celebrationRun
    const across = v(path.z, -path.x)
    const b = this.ball
    b.p.x += b.v.x * h
    b.p.z = cap(b.p.z + h * b.v.z, -3.46, 3.46)
    if ((b.p.x - 52.5) * this.goalSide > 54.35) {
      b.v.x *= -0.14
      b.p.x = 52.5 + 54.35 * this.goalSide
    }
    b.v.x *= Math.exp(-h * 2)
    b.v.z *= Math.exp(-h * 3)
    b.v.y -= 9.81 * h
    b.p.y = cap(b.p.y + b.v.y * h, R, 2.3)
    if (b.p.y === R) b.v.y = Math.abs(b.v.y) * 0.31
    for (const p of this.players) {
      if (p.sentOff) continue
      const wish = new V()
      p.slide = Math.max(0, p.slide - h)
      p.tackle = Math.max(0, p.tackle - h)
      if (!p.role) {
        p.height = Math.max(0.18, p.height - 4.7 * h)
        if (this.timer > 0.64) p.dive *= Math.exp(-h * 4)
      }
      if (p === lead) wish.copy(path).multiplyScalar(6.5 * (1 - smooth((this.timer - 2.32) / 0.7)))
      else if (p.team === lead.team && p.role) {
        const goal = lead.pos
          .clone()
          .addScaledVector(path, -1.6 - Math.floor((p.role - 1) / 4) * 1.55)
          .addScaledVector(across, (((p.role - 1) % 4) - 1.5) * 1.68)
        wish
          .copy(goal)
          .sub(p.pos)
          .multiplyScalar(2)
          .clampLength(0, 7 * smooth((this.timer - 0.14 - (p.role % 3) * 0.12) / 0.45))
      }
      this.run(p, wish, h)
    }
  }
  resumeGoal() {
    if (this.phase !== 'goal') return
    if (!this.checkTime()) this.resetKick(1 - this.players[this.scoredBy].team)
  }
  private checkTime() {
    if (this.elapsed < this.minutes * 30) return false
    this.phase = this.half === 1 ? 'interval' : 'full'
    this.charge = -1
    this.pending = null
    if (this.phase === 'interval') this.applyChanges()
    this.tickSounds.push(this.half === 1 ? 'half' : 'end')
    return true
  }
  tick(h: number, input: Input = neutral) {
    if (this.phase === 'interval' || this.phase === 'full') return
    this.time += h
    this.timer += h
    this.switchTime -= h
    this.lastInput = input
    if (this.phase === 'goal') {
      this.celebrate(h)
      return
    }
    if (this.incident) {
      this.stoppage(h)
      return
    }
    const cpu = this.holder && (this.holder.team === 1 || this.auto || this.keeperAI)
    if (this.charge >= 0) this.aim = cap(this.aim + input.z * h * 5.6, -3.24, 3.24)
    if (this.phase === 'restart') {
      if (cpu && this.timer > 1.14) this.think(this.holder)
      else if (!cpu && this.timer > 9 && !this.pending) {
        if (this.charge >= 0) {
          if (this.power >= 1) this.release()
        } else if (this.restart === 'Penalty') {
          this.aim = 0
          this.kick('shot', this.holder.face, 0.65)
        } else this.kick('pass', this.holder.face, 0.65)
      }
      return
    }
    this.elapsed += h
    if (
      this.elapsed >= this.minutes * 30 &&
      ((!this.shot && this.time >= this.postGrace) || this.elapsed > this.minutes * 30 + 3) &&
      this.checkTime()
    )
      return
    this.stats[this.possession].seconds += h
    if (this.pending) {
      const k = this.pending
      this.ball.p.lerpVectors(k.from, k.spot, smooth(1 - (k.at - this.time) / 0.12))
      if (k.throwIn) {
        throwCenter(
          this.ball.p,
          this.holder.pos,
          this.holder.face,
          playerHeight(this.holder.number) / 1.821,
          this.time - k.at,
        )
      } else if (this.holder.holding && !k.punt) {
        const u = cap(1 + (this.time - k.at) / 0.28, 0, 1)
        this.ball.p.lerpVectors(k.from, k.spot, smooth(u))
        this.ball.p.y -= 0.12 * Math.sin(Math.PI * u)
      } else if (k.punt) {
        // Release before the backswing. A chest-high ball needs about
        // 460 ms to fall to the instep, independent of the kick animation.
        const drop = Math.sqrt((2 * Math.max(0.1, k.from.y - R)) / 9.81)
        const t = cap(drop + this.time - k.at, 0, drop)
        if (t > 0) this.holder.holding = false
        this.ball.p.lerpVectors(k.from, k.spot, t / drop).setY(k.from.y - 4.905 * t * t)
      }
      if (this.time >= k.at) this.launch()
    }
    if (this.holder && !this.pending) {
      this.held += h
      const minHold = this.holder.holding
        ? this.fullLength
          ? 1.85
          : 1.65
        : this.fullLength
          ? fullLengthHoldDelay(
              this.holder,
              this.players,
              this.distance(this.holder.team, this.holder.pos.x),
              this.time,
              this.clock,
              this.variation,
              difficultyProfile(this.difficulty, this.holder.team, this.auto).thinkInterval,
            )
          : this.difficulty === 0 && (this.holder.team === 1 || this.auto)
            ? 0.62
            : 0.39
      if (cpu && !this.holder.stun && this.held > minHold && this.time >= this.nextAI)
        this.think(this.holder)
    }
    this.officiate(h)
    this.updatePlayers(h, input)
    if (this.phase !== 'play' || this.incident) return
    if (!this.holder) this.fly(h)
    else if (!this.pending) {
      this.carry(h)
      this.boundary()
    }
  }
}

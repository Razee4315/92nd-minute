import { MathUtils, Quaternion, Vector3 as V } from 'three'
import { advance, R, smooth } from './play'
import { sweet } from './freekick'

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
type Sound = 'pass' | 'touch' | 'kick' | 'post' | 'save' | 'goal' | 'whistle' | 'half' | 'end'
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
    dive: 0,
    height: 1,
    throwing: -5,
  }
}
export type Footballer = ReturnType<typeof runner>
export class Match {
  players = Array.from({ length: 22 }, (_, i) => runner(i))
  stats = [stats(), stats()]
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
  constructor(
    public minutes = 4,
    public difficulty = 1,
    public shape: Shape = '4-3-3',
    public auto = false,
  ) {
    this.resetKick(0)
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
  get power() {
    return this.charge < 0 ? 0 : cap((this.time - this.charge) / 0.92, 0, 1)
  }
  get clock() {
    return Math.min(this.half * 2700, 2700 * (this.half - 1) + (this.elapsed * 90) / this.minutes)
  }
  get live() {
    return this.phase === 'play' || this.phase === 'restart'
  }
  dir(team: number) {
    return (team === 0 ? 1 : -1) * (this.half === 1 ? 1 : -1)
  }
  distance(team: number, x: number) {
    return this.dir(team) > 0 ? 105 - x : x
  }
  private place(p: Footballer, x: number, z: number) {
    p.pos.set(x, 0, z)
    p.vel.setScalar(0)
    p.face.set(this.dir(p.team), 0, 0)
    p.stun = p.tackle = p.slide = p.dive = p.bank = 0
    p.kick = p.throwing = -5
  }
  private base(p: Footballer) {
    return formations[p.team ? '4-3-3' : this.shape][p.role]
  }
  substitute(slot: number, number: number) {
    if (!this.live && this.phase !== 'interval') return
    if (!this.players[slot]?.role || this.players[slot].team !== 0) return
    if (!this.bench.some((r) => r.number === number) || [...this.changes.values()].includes(number))
      return
    this.changes.set(slot, number)
    if (this.phase !== 'play') this.applyChanges()
  }
  private applyChanges() {
    for (const [slot, number] of this.changes) {
      const index = this.bench.findIndex((r) => r.number === number)
      const sub = this.bench.splice(index, 1)[0]
      Object.assign(this.players[slot], sub, { energy: 1 })
    }
    this.changes.clear()
  }
  resetKick(team: number) {
    for (const p of this.players) {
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
    this.resetKick(1)
  }
  private nearest(team: number, spot: V, except = -1) {
    let result = -1,
      best = Infinity
    for (const p of this.players) {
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
    if (kind === 'Offside' || kind === 'Free kick') {
      x = cap(x, 1, 104)
      z = cap(z, -33.5, 33.5)
    }
    for (const p of this.players) {
      p.vel.setScalar(0)
      p.bank = p.stun = p.slide = p.dive = p.tackle = 0
      p.kick = p.throwing = -5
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
    this.target = -1
    this.offside.clear()
    this.intendedPass = false
    const d = this.dir(team)
    const spot = this.ball.p.set(x, R, z)
    this.ball.v.setScalar(0)
    const taker =
      kind === 'Goal kick'
        ? team * 11
        : kind === 'Kick-off' || kind === 'Penalty'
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
      spot.y = 2.03
      spot.z -= 0.52 * facing.z
      const outlet = this.players[this.nearest(team, spot, taker)]
      if (gap(outlet.pos, spot) > 11)
        this.place(outlet, cap(x + 6 * d, 3, 102), z - Math.sign(z) * 6)
    }
    if (kind === 'Corner') {
      this.stats[team].corners++
      for (const p of this.players) {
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
    if (kind === 'Goal kick' || kind === 'Penalty') {
      for (const p of this.players) {
        if (p.i === taker || p.role === 0) continue
        if (kind === 'Penalty' && this.distance(team, p.pos.x) < 21)
          p.pos.x = x - 11 * d - (p.role % 4) * d
        if (kind === 'Goal kick' && this.distance(team, p.pos.x) > 84)
          p.pos.x = x + d * (17 + (p.role % 4) * 3)
      }
      if (kind === 'Penalty') this.place(this.players[(1 - team) * 11], d === 1 ? 104.75 : 0.25, 0)
    }
    for (const p of this.players) {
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
    this.control = team === 0 ? taker : this.nearest(0, spot)
    this.switchTime = 0
    this.tickSounds.push('whistle')
  }
  switchPlayer() {
    if (!this.live || this.holder?.team === 0 || (this.pending && this.possession === 0)) return
    this.cancelInput()
    const lead = this.ball.p.clone().addScaledVector(this.ball.v, 0.28)
    this.control = this.nearest(0, lead, this.control)
    this.switchTime = 1.65
  }
  aimDirection(input = this.lastInput) {
    const { x, z } = input
    return Math.hypot(x, z) > 0.15 ? unit(x, z) : this.active.face.clone()
  }
  receiver(p: Footballer, dir: V, action: Action = 'pass', cpu = false) {
    let best = -Infinity,
      id = -1
    for (const r of this.players) {
      if (r.team !== p.team || r === p || r.stun > 0) continue
      const delta = r.pos.clone().sub(p.pos),
        dist = delta.length()
      if (dist < 1.4) continue
      const forward = this.dir(p.team) * delta.x
      let score =
        delta.normalize().dot(dir) * 16 -
        Math.abs(dist - (action === 'pass' ? 12 : 26)) * 0.33 -
        (r.role ? 0 : 4)
      if (cpu) {
        let blocked = 0
        for (const opp of this.players) {
          if (opp.team === p.team) continue
          const along = opp.pos.clone().sub(p.pos).dot(delta)
          if (
            along > 0 &&
            along < dist &&
            gap(opp.pos, p.pos.clone().addScaledVector(delta, along)) < 1.6
          )
            blocked += 8
          if (gap(opp.pos, r.pos) < 3) blocked += 5
        }
        score +=
          cap(forward, -12, 20) * 0.19 -
          blocked -
          (!this.exempt && this.isOffside(r, p.pos) ? 60 : 0)
      }
      if (score > best) {
        best = score
        id = r.i
      }
    }
    return id
  }
  private get exempt() {
    return this.phase === 'restart' && ['Throw-in', 'Corner', 'Goal kick'].includes(this.restart)
  }
  private isOffside(p: Footballer, origin: V) {
    const d = this.dir(p.team)
    if ((p.pos.x - 52.5) * d <= 0 || (p.pos.x - origin.x) * d <= 0.04) return false
    let ahead = 0
    for (const q of this.players) if (q.team !== p.team && (q.pos.x - p.pos.x) * d >= -0.04) ahead++
    return ahead < 2
  }
  press(action: Action, input = this.lastInput) {
    if (!this.live || this.pending) return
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
      else if (this.phase === 'play') this.challenge(this.active, action === 'lob')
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
    if (this.holder?.team === 0 && !this.pending && this.live)
      this.kick('shot', this.active.face, this.power)
    this.charge = -1
  }
  private kick(action: Action, dir: V, power: number, cpu = false) {
    const p = this.holder
    if (!p || this.pending) return
    const d = this.dir(p.team),
      spot = this.ball.p.clone()
    const set = this.phase === 'restart' ? this.restart : null
    const throwIn = set === 'Throw-in'
    if (set === 'Kick-off' && action === 'shot') action = 'pass'
    let velocity: V,
      curve = 0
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
      // For curl, the boot faces the initial tangent of the shot.
      const travelTime = () => Math.expm1(0.013 * Math.max(2.2, gap(aim, spot))) / (0.013 * speed)
      if (curve && !set) {
        const offset = (curve * travelTime() * 0.46 * gap(aim, p.pos)) / speed
        alignBoot(v(aim.x, aim.z - offset))
      }
      const duration = travelTime()
      velocity = aim.sub(spot).setY(0).normalize().multiplyScalar(speed)
      velocity.z -= curve * duration * 0.46
      velocity.y = (height - R) / duration + Math.min(10, 4.75 * duration)
      this.stats[p.team].shots++
    } else {
      if (set === 'Corner' && action === 'lob') dir = unit(-d * 0.36, -Math.sign(spot.z))
      this.target =
        set === 'Kick-off' && action === 'pass'
          ? 11 * p.team + 6
          : this.receiver(p, dir, action, cpu)
      const r = this.players[this.target]
      if (!r) return
      const dist = gap(spot, r.pos)
      const to = r.pos.clone().addScaledVector(r.vel, Math.min(0.82, dist / 26))
      if (action === 'through') to.x += d * 7.5
      to.z = cap(to.z, -32, 32)
      to.x = cap(to.x, 2, 103)
      if (gap(spot, to) < 0.1) to.copy(r.pos)
      alignBoot(to)
      this.passSpot = to.clone()
      const length = Math.max(1, gap(spot, to))
      const loft = action === 'lob' || throwIn || length > 30
      const duration = loft ? cap(length / 17, 0.84, 2.5) : cap(length / 18, 0.31, 1.72)
      velocity = to
        .sub(spot)
        .setY(0)
        .normalize()
        .multiplyScalar(Math.min(31, Math.expm1(0.013 * length) / (0.013 * duration) + 0.4))
      velocity.y = loft ? (4.91 + 0.011 * length) * duration + (R - spot.y) / duration : 0
      this.stats[p.team].passes++
    }
    const facing = velocity.clone().setY(0).normalize()
    if (throwIn)
      spot
        .copy(p.pos)
        .addScaledVector(facing, 0.24)
        .setY(1.98)
        .setZ(Math.sign(p.pos.z) * 33.98)
    else if (set) p.pos.copy(spot).setY(0).addScaledVector(facing, -0.56)
    p.face.copy(facing)
    const at = this.time + (throwIn ? 0.28 : this.shot ? 0.145 : 0.112)
    if (throwIn) p.throwing = at
    else p.kick = at
    this.pending = {
      action,
      at,
      velocity,
      spot,
      from: this.ball.p.clone(),
      curve,
      throwIn,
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
        if (r.team === this.holder.team && r !== this.holder && this.isOffside(r, k.spot))
          this.offside.add(r.i)
    }
    this.ball.p.copy(k.spot)
    this.ball.v.copy(k.velocity)
    this.bend = k.curve
    this.tickSounds.push(this.shot ? 'kick' : 'pass')
    this.intendedPass = !this.shot
    this.flight = 0
    this.lastTouch = this.owner
    this.kickerTeam = this.holder.team
    this.owner = -1
    this.pending = null
    this.spin = 0
    if (this.kickerTeam === 0 && this.target >= 0) {
      this.control = this.target
      this.switchTime = 0.85
    }
  }
  private take(p: Footballer) {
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
    this.offside.clear()
    this.passSpot = null
    if (!p.role) {
      p.face.set(this.dir(p.team), 0, 0)
      this.ball.p.x = cap(this.ball.p.x, 0.45, 104.55)
    }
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
    this.target = -1
    this.blockedUntil = this.time + 0.39
    this.ball.v.setScalar(0)
    this.control = p.team === 0 ? p.i : this.nearest(0, p.pos)
    this.switchTime = 0.7
    if (action && this.time <= action.until) this.kick(action.action, action.dir, action.power)
  }
  private challenge(p: Footballer, slide = false) {
    if (p.stun > 0 || p.tackle > 0 || p.slide > 0) return
    const other = this.holder
    const close = gap(p.pos, this.ball.p)
    p.tackle = slide ? 0.75 : 0.48
    p.slide = slide ? 0.58 : 0
    if (slide) p.vel.copy(p.face).multiplyScalar(8.8)
    if (!other || other.team === p.team || this.time < this.blockedUntil) return
    if (slide && gap(p.pos, other.pos) < 2.35 && close > 1.42) {
      const pen = this.distance(other.team, other.pos.x) < 16.5 && Math.abs(other.pos.z) < 20.16
      this.stats[p.team].fouls++
      this.begin(
        pen ? 'Penalty' : 'Free kick',
        other.team,
        pen ? (this.dir(other.team) > 0 ? 94 : 11) : other.pos.x,
        pen ? 0 : other.pos.z,
        'Late challenge',
      )
      return
    }
    if (close < (slide ? 2.28 : 1.64)) {
      other.stun = 0.39
      this.take(p)
      p.slide = 0
      this.tickSounds.push('touch')
    }
  }

  private think(p: Footballer) {
    const d = this.dir(p.team),
      distance = this.distance(p.team, p.pos.x)
    const goal = unit(d * distance, -p.pos.z)
    const set = this.phase === 'restart' ? this.restart : null
    const defender = this.players[this.nearest(1 - p.team, p.pos)]
    const pressure = gap(defender.pos, p.pos)
    const brain = this.difficulty
    const chance = Math.sin(++this.turn * 71.52 + this.time * 7.7)
    // In a full-length fixture, circulate the ball until a shooting lane opens.
    const open =
      !this.fullLength ||
      (distance < 17 &&
        Math.abs(p.pos.z) < 11 &&
        pressure > 1.7 &&
        !this.players.some((q) => {
          if (q.team === p.team || !q.role) return false
          const offset = q.pos.clone().sub(p.pos)
          const depth = offset.dot(goal)
          return depth > 0 && depth < distance && offset.addScaledVector(goal, -depth).length() < 1.2
        }))
    if (
      set === 'Penalty' ||
      (((!set && open) || set === 'Free kick') &&
        distance < 19 + brain * 2 &&
        Math.abs(p.pos.z) < 15 &&
        p.role !== 0)
    ) {
      this.aim = Math.sign(chance) * (1.65 + Math.abs(chance) * (2.62 - brain * 0.32))
      this.kick('shot', goal, 0.57 + 0.24 * Math.abs(chance), true)
    } else if (set || !p.role || pressure < 3 + brain * 0.36 || this.held > (this.fullLength ? 4.6 : 2.35)) {
      const recycle =
        this.fullLength && !set && p.role && distance < 75 &&
        (distance < 18 || pressure < 2.35 || Math.abs(chance) < 0.85)
      const outlet = recycle
        ? unit(-d * 0.54, Math.abs(p.pos.z) > 16 ? -Math.sign(p.pos.z) : Math.sign(chance))
        : goal
      this.kick(
        set === 'Corner' || set === 'Goal kick' ? 'lob' : 'pass',
        set === 'Throw-in' ? unit(d, -Math.sign(p.pos.z)) : outlet,
        0.6,
        true,
      )
    }
    this.nextAI = this.time + 0.21
  }
  private run(p: Footballer, wish: V, h: number) {
    const speed = p.vel.length()
    const turn = p.face.x * wish.z - p.face.z * wish.x
    p.bank += Math.min(1, h * 8) * (cap(turn * 0.054, -0.29, 0.29) - p.bank)
    const accel = wish.dot(p.vel) < 0 ? 34 : 24
    p.vel.add(wish.sub(p.vel).clampLength(0, h * accel))
    p.pos.addScaledVector(p.vel, h)
    p.pos.x = cap(p.pos.x, -0.75, 105.75)
    p.pos.z = cap(p.pos.z, -34.65, 34.65)
    if (speed > 0.22 && p.dive === 0) {
      const angle = Math.atan2(p.face.x, p.face.z),
        delta = Math.atan2(p.vel.x, p.vel.z) - angle
      const yaw = angle + cap(Math.atan2(Math.sin(delta), Math.cos(delta)), -11 * h, 11 * h)
      p.face.set(Math.sin(yaw), 0, Math.cos(yaw))
    }
    if (speed > 0.12) p.cycle += h * (0.62 + 0.536 * Math.sqrt(speed))
    p.energy = cap(p.energy + h * (speed > 6.9 ? -0.047 : speed < 4 ? 0.016 : 0.002), 0.05, 1)
  }
  private formation(p: Footballer, pressers: number[]) {
    const b = this.ball.p,
      d = this.dir(p.team),
      own = this.possession === p.team
    const fromGoal = this.distance(1 - p.team, b.x)
    if (!p.role) {
      const step = cap(fromGoal * 0.126, 1.05, 6.6)
      const lateral = cap(b.z * 0.21, -2.47, 2.47)
      return v(d > 0 ? step : 105 - step, lateral)
    }
    if (
      p.i === this.target ||
      (p.i === pressers[p.team] && (!own || (!this.holder && this.target < 0)))
    ) {
      return b.clone().setY(0).addScaledVector(this.ball.v, 0.15).setY(0)
    }
    let [x, z] = this.base(p)
    const depth = own
      ? cap(17 + (fromGoal - 52) * 0.72, -10, 46)
      : cap(1 + (fromGoal - 52) * 0.65, -22, 29)
    x = cap(x + depth, 5, 98)
    if (own && p.role >= 8) x = Math.min(99, x + 4 + 2 * Math.sin(0.85 * this.time + p.i))
    if (!own && p.role < 5) x = Math.min(x, Math.max(6, fromGoal - 5))
    z = cap(
      z * d * (own ? 1 : 0.8) + b.z * 0.32 + Math.sin(this.time * 0.92 + p.i * 2) * 1.9,
      -30,
      30,
    )
    if (!own && p.role > 4 && gap(p.pos, b) < 11) {
      x = 0.69 * x + 0.31 * (fromGoal - 4)
      z = z * 0.65 + 0.35 * b.z
    }
    return v(d > 0 ? x : 105 - x, z)
  }
  private updatePlayers(h: number, input: Input) {
    const b = this.ball.p
    const loose = !this.holder && !this.shot && this.target < 0
    const chase = loose ? b.clone().addScaledVector(this.ball.v, 0.36).setY(0) : b
    const pressers = [this.nearest(0, chase), this.nearest(1, chase)]
    if (
      !this.auto &&
      (this.possession === 1 || loose) &&
      this.switchTime <= 0 &&
      gap(this.players[pressers[0]].pos, chase) + (loose ? 1 : 3) < gap(this.active.pos, chase)
    ) {
      this.control = pressers[0]
      this.switchTime = 0.68
    }
    const chosen = this.active
    for (const p of this.players) {
      const manual = p.team === 0 && !this.auto && p === chosen
      const cpu = p.team === 1 || this.auto
      const d = this.dir(p.team),
        own = p === this.holder
      const goalDist = this.distance(p.team, p.pos.x)
      const pace = p.team === 1 ? 5.9 + this.difficulty * 0.41 : 6.25
      let wish = new V()
      p.stun = Math.max(0, p.stun - h)
      p.tackle = Math.max(0, p.tackle - h)
      p.slide = Math.max(0, p.slide - h)
      if (p.role === 0 && (!this.shot || own)) {
        p.dive *= Math.exp(-h * 5)
        if (Math.abs(p.dive) < 0.01) p.dive = 0
      }
      if (p.stun > 0 || (this.pending && own) || this.time - p.kick < 0.08) {
        p.vel.setScalar(0)
        continue
      }
      const claim =
        loose &&
        !p.role &&
        this.distance(1 - p.team, b.x) < 12 &&
        Math.abs(b.z) < 12 &&
        this.ball.v.length() < 8 &&
        gap(p.pos, b) < gap(this.players[pressers[p.team]].pos, b)
      if (claim) {
        wish.copy(chase).sub(p.pos).multiplyScalar(5).clampLength(0, 5.8)
      } else if (
        loose &&
        p.i === pressers[p.team] &&
        (!manual || Math.hypot(input.x, input.z) <= 0.16)
      ) {
        wish.copy(chase).sub(p.pos).multiplyScalar(5).clampLength(0, 8.3)
      } else if (!this.holder && p.i === this.target) {
        const intercept = b
          .clone()
          .addScaledVector(this.ball.v, Math.min(0.16, gap(b, p.pos) / 20))
          .setY(0)
        const dest = this.passSpot && gap(b, this.passSpot) > 1.3 ? this.passSpot : intercept
        wish.copy(dest).sub(p.pos).multiplyScalar(5).clampLength(0, 8.3)
        // Keep the receiving run assisted while letting the stick bias the first touch.
        if (manual) wish.addScaledVector(v(input.x, input.z), 1.7).clampLength(0, 8.6)
      } else if (manual && Math.hypot(input.x, input.z) > 0.16) {
        wish
          .set(input.x, 0, input.z)
          .clampLength(0, 1)
          .multiplyScalar(input.sprint ? 6.55 + 2.49 * p.energy : 6.12)
        if (this.charge >= 0) wish.multiplyScalar(0.36)
      } else if (own && cpu && p.role) {
        wish = unit(d * goalDist, -p.pos.z * 0.92)
        const blocker = this.players[pressers[1 - p.team]]
        const space = gap(blocker.pos, p.pos)
        if (space < 6) wish.z += (blocker.pos.z > p.pos.z ? -1 : 1) * (1 - space / 6) * 1.5
        const buildUp = this.fullLength && goalDist > 18 && space > 3.5
        wish.normalize().multiplyScalar(buildUp ? pace * 0.42 : pace)
      } else if (!own && (!manual || input.press || !p.role)) {
        const target = manual && input.press ? b.clone().setY(0) : this.formation(p, pressers)
        if (!p.role && !this.holder && d * this.ball.v.x < -5) {
          const dt = (p.pos.x - b.x) / this.ball.v.x
          // Slower shots give time to set and move across the line before diving.
          const speed = Math.hypot(this.ball.v.x, this.ball.v.z)
          const diveWindow = cap(
            0.305 + 0.028 * (this.difficulty - 1) + (23 - speed) * 0.031,
            0.2,
            0.53,
          )
          if (dt < diveWindow && dt > -0.08) {
            const end = b.z + dt * this.ball.v.z + 0.5 * this.bend * dt * dt
            const side = (end - p.pos.z) * -d
            if (
              Math.abs(side) > 0.47 &&
              Math.abs(end) < 4.45 &&
              (Math.abs(p.dive) < 0.01 || side * p.dive < 0)
            )
              p.dive = Math.sign(side) * 0.09
            p.dive = cap(p.dive * (1 + h * 10), -1, 1)
            p.height = cap(b.y + dt * this.ball.v.y - 4.9 * dt * dt, 0.2, 2.3)
            target.z = cap(end, -3.35, 3.35)
          }
        }
        wish = target
          .sub(p.pos)
          .multiplyScalar(p.role ? 2.45 : 3.9)
          .clampLength(0, p.role ? pace + (input.press && manual ? 1.72 : 0) : 4.75)
      }
      if (!own) {
        for (const q of this.players) {
          if (p === q || q === this.holder) continue
          const space = gap(q.pos, p.pos)
          if (space < 1.7) wish.addScaledVector(p.pos.clone().sub(q.pos), 3.7 * (1.7 - space))
        }
      }
      if (p.slide > 0.27) wish.copy(p.face).multiplyScalar(7.7)
      this.run(p, wish, h)
      if (!own && (p.vel.length() < 0.5 || !p.role))
        p.face.copy(p.dive ? unit(d, 0) : unit(b.x - p.pos.x, b.z - p.pos.z))
      if (
        !own &&
        this.holder &&
        p.team !== this.possession &&
        !this.pending &&
        p.tackle === 0 &&
        this.time >= this.blockedUntil
      ) {
        const reach = manual
          ? input.press
            ? 1.35
            : 0.62
          : cpu
            ? 0.85 + this.difficulty * 0.21
            : 0.92
        const slide =
          cpu &&
          p.role > 0 &&
          p.i === pressers[p.team] &&
          this.held > 0.75 &&
          gap(b, p.pos) < 2.12 &&
          p.vel.length() > 4.5 &&
          Math.sin(p.i * 3 + this.time * 2.3) > 0.96
        if ((gap(b, p.pos) < reach || slide) && this.held > 0.34) this.challenge(p, slide)
        if (this.phase !== 'play') return
      }
    }
  }
  private carry(h: number) {
    const p = this.holder,
      b = this.ball
    const pace = cap(p.vel.length() / 8, 0, 1)
    const stride = Math.PI * 2 * p.cycle
    const push = 0.44 + pace * (0.28 - 0.19 * Math.cos(2 * stride - 0.5))
    const side = 0.19 * Math.cos(stride) * pace + 0.11 * (1 - pace)
    const to = p.pos.clone().addScaledVector(p.face, push)
    to.x += p.face.z * side
    to.z -= p.face.x * side
    to.y = R + 0.026 * pace * Math.abs(Math.sin(stride * 2))
    const old = b.p.clone()
    b.p.lerp(to, Math.min(1, h * 22))
    if (this.time < this.blockedUntil - 0.2) b.p.y = Math.max(R, b.p.y)
    if (!p.role) b.p.x = cap(b.p.x, 0.12, 104.88)
    b.v
      .copy(b.p)
      .sub(old)
      .multiplyScalar(1 / h)
    const axis = up.clone().cross(b.v)
    b.q.premultiply(
      new Quaternion().setFromAxisAngle(axis.clone().normalize(), (axis.length() * h) / R),
    )
    if (pace > 0.42 && this.time > this.nextStep) {
      this.nextStep = this.time + 0.37
      this.tickSounds.push('touch')
    }
  }
  private fly(h: number) {
    const b = this.ball
    this.flight += h
    advance(b, h, 0.23, false, this.bend)
    const { p, v: vel } = b
    if (
      Math.min(Math.abs(p.x), Math.abs(p.x - 105)) < 0.17 &&
      ((Math.abs(Math.abs(p.z) - 3.66) < 0.163 && p.y <= 2.55) ||
        (Math.abs(p.z) < 3.71 && Math.abs(p.y - 2.5) < 0.16))
    ) {
      vel.x *= -0.54
      vel.y *= 0.67
      p.x = p.x < 50 ? 0.19 : 104.81
      this.tickSounds.push('post')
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
      (a) => Math.abs(a.pos.x - p.x) < 1.65 && Math.abs(a.pos.z - p.z) < 1.65,
    )
    nearby.sort((a, b) => gap(a.pos, p) - gap(b.pos, p))
    for (const actor of nearby) {
      if (actor.stun > 0.01 || (actor.i === this.lastTouch && this.flight < 0.26)) continue
      const dist = gap(actor.pos, p),
        gk = !actor.role && this.distance(actor.team, p.x) > 88.5 && Math.abs(p.z) < 20.16
      const d = this.dir(actor.team)
      const reaching = (p.z - actor.pos.z) * -d * actor.dive > 0 ? Math.abs(actor.dive) : 0
      if (gk && dist < 0.66 + reaching * 0.47 && p.y < 1.96 + 0.35 * reaching) {
        const speed = vel.length()
        const dt = this.distance(1 - actor.team, p.x) / Math.max(1, -vel.x * d)
        const onTarget =
          -d * vel.x > 0 &&
          Math.abs(p.z + dt * vel.z + 0.5 * this.bend * dt * dt) < 3.55 &&
          p.y + vel.y * dt - 4.9 * dt * dt < 2.34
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
          const wide = reaching > 0.45 && Math.abs(p.z) + lateral * lineGap / 3.7 > 4.25
          vel.set(d * (wide ? -3.7 : 6.1), 2.5, side * lateral)
          this.shot = false
          this.bend = 0
          this.lastTouch = actor.i
          this.flight = 0
          this.postGrace = this.time + 0.55
          this.cancelInput()
          this.intendedPass = false
          this.target = -1
          this.passSpot = null
          return
        }
        this.take(actor)
        return
      }
      if (
        !gk &&
        dist < (this.shot ? 0.43 : actor.i === this.target ? 1.4 : 0.87) &&
        p.y < (this.shot ? 1.75 : 1.52)
      ) {
        if (this.shot && vel.length() > 13 && !this.offside.has(actor.i)) {
          vel.multiplyScalar(-0.33)
          vel.y = 2.3
          vel.z += Math.sin(actor.i + this.time) * 4
          this.shot = false
          this.lastTouch = actor.i
          this.flight = 0
          this.bend = 0
          this.tickSounds.push('touch')
        } else this.take(actor)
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
          if (p === lead) continue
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
    const cpu = this.holder && (this.holder.team === 1 || this.auto)
    if (this.charge >= 0) this.aim = cap(this.aim + input.z * h * 5.6, -3.24, 3.24)
    if (this.phase === 'restart') {
      if (cpu && this.timer > 1.14) this.think(this.holder)
      else if (!cpu && this.timer > 9) this.kick('pass', this.holder.face, 0.65)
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
        const u = smooth((this.time - k.at + 0.16) / 0.31)
        this.ball.p
          .copy(this.holder.pos)
          .addScaledVector(this.holder.face, -0.2 + u * 0.83)
          .setY(2.03 + 0.09 * Math.sin(Math.PI * u) - 0.27 * u)
      }
      if (this.time >= k.at) this.launch()
    }
    if (this.holder && !this.pending) {
      this.held += h
      if (cpu && this.held > (this.fullLength ? 0.74 : 0.39) && this.time >= this.nextAI)
        this.think(this.holder)
    }
    this.updatePlayers(h, input)
    if (this.phase !== 'play') return
    if (!this.holder) this.fly(h)
    else if (!this.pending) {
      this.carry(h)
      this.boundary()
    }
  }
}

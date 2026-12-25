import { Vector3 as V, MathUtils, Quaternion } from 'three'
import { R, clamp, smooth } from './play'
import { chargeAt, simulate, type Shot, type Aim, type Setup, sampleShot } from './freekick'
import { flightLaunch } from './flight'
import { carryLead, tapPhase } from './dribble'
import { DRAG_K, groundLaunchSpeed, groundPassTime, PASS_ROLL, stepBallPhysics, type SpinState } from './matchPhysics'

const unit = (x: number, z: number) => new V(x, 0, z).normalize()
const player = (x: number, z: number, i: number) => ({
  pos: new V(x, 0, z),
  velocity: new V(),
  face: unit(i < 3 ? 1 : -1, 0),
  cycle: i * 0.241,
  kick: -10,
  kickStyle: 0,
  claim: '' as '' | 'foot' | 'thigh' | 'chest',
  claimAt: -10,
  bank: 0,
})
export type Runner = ReturnType<typeof player>
export type Controls = { forward: number; right: number; sprint: boolean }
const limit = MathUtils.clamp
const strideRate = (speed: number) => 0.62 + 0.536 * Math.sqrt(speed)
const brakingSpeed = (space: number) => Math.sqrt(30 * Math.max(0, space))
function faceToward(r: Runner, look: V, h: number, pace: number, rate = 10) {
  const angle = Math.atan2(r.face.x, r.face.z)
  const diff = Math.atan2(look.x, look.z) - angle
  const next = angle + limit(Math.atan2(Math.sin(diff), Math.cos(diff)), -rate * h, rate * h)
  r.bank += Math.min(1, 9 * h) * (limit(Math.sin(diff) * pace * 0.13, -0.31, 0.31) - r.bank)
  r.face.set(Math.sin(next), 0, Math.cos(next))
}
function move(r: Runner, wish: V, h: number, celebrating = false, look?: V) {
  const delta = wish
    .clone()
    .sub(r.velocity)
    .clampLength(0, h * 22.5)
  r.velocity.add(delta)
  r.pos.addScaledVector(r.velocity, h)
  r.pos.x = limit(r.pos.x, celebrating ? 40 : 63, 101)
  r.pos.z = limit(r.pos.z, celebrating ? -31 : -17, celebrating ? 31 : 17)
  if (!celebrating && (r.pos.x === 63 || r.pos.x === 101)) r.velocity.x = 0
  if (!celebrating && Math.abs(r.pos.z) === 17) r.velocity.z = 0
  const pace = r.velocity.length()
  if (look || pace > 0.2) faceToward(r, look ?? r.velocity, h, pace, look ? 12.5 : 10)
  else r.bank *= Math.exp(-10 * h)
  r.cycle += h * strideRate(pace)
}
export class Attack {
  runners: Runner[]
  active = 0
  started = false
  time = 0
  left = 14
  private receipt: V | null = null
  private receivedAt = -1
  private settleUntil = -1
  // The shirt changes as the ball leaves the passer. The next command
  // belongs to that shirt, even if the button comes up before possession.
  private next: { shot: true; power: number; aim: Aim } | { shot: false; loft: boolean } | null = null
  passes = 0
  aim: Aim = { z: -1.72, y: 1.36, curl: 0 }
  ball = new V()
  spin = new Quaternion()
  // The keeper's position belongs to the fixed-step simulation. The radar,
  // replay, shot solver and collision checks all use the same coordinates.
  keeperX = 104.52
  private keeperZ = 0
  gatherAge = -1
  private gathered: V | null = null
  private beforeStrike = new V()
  private releaseFacing = unit(1, 0)
  private wind = 0.145
  flight: Shot | null = null
  setup: Setup | null = null
  elapsed = -0.145
  result = ''
  charging: number | null = null
  transfer: {
    from: V
    to: V
    pre: V
    station: V
    facing: V
    velocity: V
    rotation: SpinState
    passer: number
    wind: number
    target: number
    start: number
    duration: number
    loft: boolean
  } | null = null
  constructor(readonly level = 0) {
    const offset = [0, 3, -4, 2, -1][level]
    this.runners = [
      player(75, offset, 0),
      player(78, -8, 1),
      player(79, 8, 2),
      player(85, -2.6, 3),
      player(89, 3, 4),
    ]
    this.dribble()
    this.keeperZ = limit(this.ball.z * 0.16, -1.16, 1.16)
  }
  get celebration() {
    return this.flight?.scored ? Math.max(0, this.elapsed - this.flight.event - 0.39) : 0
  }
  get runner() {
    return this.runners[this.active]
  }
  get keeper() {
    return this.keeperZ
  }
  get touchStep() {
    return (this.runner.cycle - tapPhase(this.runner.velocity.length())) * 2
  }
  get tap() {
    if (!this.ready || this.receipt || this.runner.velocity.lengthSq() < 0.36) return undefined
    const step = this.touchStep
    return (step - Math.round(step)) / (2 * strideRate(this.runner.velocity.length()))
  }
  get power() {
    return this.charging === null ? 0 : chargeAt(this.time - this.charging)
  }
  get ready() {
    return !this.flight && !this.result && !this.transfer && !this.gathered
  }
  get canAct() {
    return !this.flight && !this.result && !this.gathered && !this.next &&
      (!this.transfer || this.active === this.transfer.target)
  }
  cancelInput() {
    this.charging = null
    this.next = null
  }
  get direction() {
    return this.charging === null
      ? this.runner.face
      : unit(105 - this.ball.x, this.aim.z - this.ball.z)
  }
  get passTarget() {
    let best = -Infinity,
      target = 0
    this.runners.slice(0, 3).forEach((r, i) => {
      if (i === this.active) return
      const diff = r.pos.clone().sub(this.runner.pos)
      const score =
        diff.clone().normalize().dot(this.runner.face) * 6 + diff.x * 0.32 - 0.075 * diff.length()
      if (score > best) {
        best = score
        target = i
      }
    })
    return target
  }
  startCharge() {
    if (!this.canAct || this.charging !== null) return
    this.started = true
    this.charging = this.time
    this.aim.z = this.runner.pos.z < -0.15 ? 1.68 : -1.68
    this.aim.y = 1.34
  }
  shoot() {
    if (this.charging === null || !this.canAct) return
    const power = this.power
    this.charging = null
    if (this.transfer || this.time < this.settleUntil) {
      this.next = { shot: true, power, aim: { ...this.aim } }
      return
    }
    this.strike(power)
  }
  private strike(power: number) {
    const r = this.runner
    const face = unit(105 - r.pos.x, this.aim.z - r.pos.z)
    r.kickStyle = Math.abs(this.aim.curl) > 0.3 ? 3 : 1
    this.beforeStrike.copy(this.ball)
    const spot = r.pos.clone().addScaledVector(face, 0.56).setY(R)
    this.setup = {
      distance: 105 - spot.x,
      offset: spot.z,
      wall: 0,
      keeper: this.keeper,
      keeperX: this.keeperX,
      bonus: 50,
      high: 1,
      count: 0,
    }
    this.flight = simulate(
      this.setup,
      this.aim,
      power,
      this.runners.slice(3).map((r) => r.pos),
      this.spin,
    )
    this.releaseFacing.copy(this.flight.frames[0].v).setY(0).normalize()
    this.wind = Math.max(0.145, Math.acos(limit(r.face.dot(this.releaseFacing), -1, 1)) / 14)
    this.elapsed = -this.wind
    r.kick = this.time + this.wind
  }
  pass(loft = false) {
    if (!this.canAct || this.charging !== null) return
    if (this.transfer || this.time < this.settleUntil) {
      this.next = { shot: false, loft }
      return
    }
    this.started = true
    const target = this.passTarget,
      receiver = this.runners[target]
    const passer = this.runner
    const distance = receiver.pos.distanceTo(passer.pos)
    const line = receiver.pos.clone().sub(passer.pos).normalize()
    const sideways = receiver.velocity.clone().addScaledVector(line, -receiver.velocity.dot(line))
    // Put the player just behind contact so he can take one step to meet it.
    const check = Math.min(loft ? 1.1 : 2.1, Math.max(0, distance - 3.2) * 0.16)
    const station = receiver.pos.clone().addScaledVector(sideways, Math.min(0.23, distance / 38))
      .addScaledVector(line, -check + Math.min(0.9, Math.max(0, receiver.velocity.dot(line)) * 0.11))
    station.x = limit(station.x, 63, 101)
    station.z = limit(station.z, -17, 17)
    const facing = station.clone().sub(passer.pos).setY(0).normalize()
    const angle = Math.acos(limit(passer.face.dot(facing), -1, 1))
    const wind = Math.max(0.128, angle / 15.8)
    const from = passer.pos.clone().addScaledVector(facing, 0.56).setY(R)
    const length = Math.max(0.45, station.distanceTo(passer.pos) - 0.56 - (loft ? 0.27 : 0.43))
    const durationLoft = limit(length / 14.5, 0.715, 1.78)
    const floated = smooth((durationLoft - 0.72) / 0.54)
    const height = loft ? MathUtils.lerp(1.1, 0.34, floated) : R
    const to = from.clone().addScaledVector(facing, length).setY(height)
    const speed = loft ? Math.expm1(DRAG_K * length) / (DRAG_K * durationLoft)
      : groundLaunchSpeed(length, 10.8, 'grass')
    const duration = loft ? durationLoft : groundPassTime(length, speed, 'grass')
    const velocity = facing.clone().multiplyScalar(speed)
    // A short dink dips onto the thigh. A longer ball carries with backspin.
    const top = loft ? MathUtils.lerp(1.1, -0.72, floated) : 0
    const rotation = { side: 0, top, rate: 1, roll: loft ? 3 * top : speed * PASS_ROLL }
    if (loft) {
      velocity.y = (4.94 + 0.35 * top) * duration + (height - R) / duration
      flightLaunch(velocity, to.x - from.x, height - R, to.z - from.z, speed, 0, rotation.top)
    }
    passer.kick = this.time + wind
    passer.kickStyle = loft ? 2 : 0
    receiver.claim = height > 1.15 ? 'chest' : height > 0.55 ? 'thigh' : 'foot'
    receiver.claimAt = passer.kick + duration
    this.transfer = {
      pre: this.ball.clone(),
      from, to, station, facing, velocity, rotation, wind,
      passer: this.active,
      start: passer.kick,
      duration,
      target,
      loft,
    }
  }
  private dribble() {
    const r = this.runner
    const speed = r.velocity.length()
    const step = this.touchStep
    const moving = smooth(speed / 5.5)
    // The ball is closest when the swinging boot arrives. Roll towards the
    // next boot between touches, shortening that roll while changing direction.
    const arc = Math.sin(Math.PI * (step - Math.floor(step)))
    const travel = carryLead(speed, 0.5, false) * arc * (0.45 + 0.55 * arc)
    const cut = smooth(Math.abs(r.bank) / 0.18)
    const lead = 0.45 + moving * (0.11 + travel - cut * 0.08)
    const side = MathUtils.lerp(0.308, 0.12 * Math.cos(Math.PI * step), moving)
    this.ball.copy(r.pos).addScaledVector(r.face, lead)
    this.ball.x += r.face.z * side
    this.ball.z -= r.face.x * side
    this.ball.y = R + 0.012 * moving * arc
  }
  private trackKeeper(h: number) {
    const ball = this.ball
    // Close the angle inside the box. Stay nearer the post on a wide break,
    // and allow the attacker to round a committed keeper or loft a pass.
    const central = 1 - smooth((Math.abs(ball.z) - 2.5) / 7)
    const close = smooth((ball.x - 87) / 13) * central
    const dx = 104.52 - 4.2 * close - this.keeperX
    const width = 1.16 + 1.88 * smooth((ball.x - 88) / 11)
    const dz = limit(ball.z * (0.16 + 0.76 * close), -width, width) - this.keeperZ
    const step = Math.min(1 - Math.exp(-7.5 * h), 5.1 * h / Math.max(0.001, Math.hypot(dx, dz)))
    this.keeperX += dx * step
    this.keeperZ += dz * step
    const ahead = this.keeperX - ball.x
    if (ball.y > 0.68 || ahead < -0.12 || Math.hypot(ahead, this.keeperZ - ball.z) > 0.63) return
    this.gathered = ball.clone()
    this.gatherAge = 0
    this.transfer = null
    this.cancelInput()
  }
  tick(h: number, input: Controls) {
    if (this.result || !this.started) return
    this.time += h
    if (this.gathered) {
      // Preserve the exact contact before bringing the ball into the chest.
      // Brake the runners during the scoop, without accepting a queued shot.
      this.gatherAge += h
      this.ball.set(this.keeperX - 0.34, 0.99, this.keeperZ)
        .lerp(this.gathered, 1 - smooth(this.gatherAge / 0.31))
      for (const r of this.runners) move(r, r.velocity.multiplyScalar(Math.exp(-14 * h)), h)
      if (this.gatherAge >= 0.34) this.result = 'Saved'
      return
    }
    if (this.flight) {
      this.elapsed += h
      this.ball.copy(sampleShot(this.flight, this.elapsed).p)
      if (this.elapsed < 0) this.ball.lerp(this.beforeStrike, smooth(-this.elapsed / this.wind))
      this.runners.forEach((r, i) => {
        if (this.celebration && i < 3) {
          const path =
            i === this.active
              ? unit(-0.63, this.setup!.offset > 3 ? -1 : 1)
              : this.runner.pos
                  .clone()
                  .add(new V(1.35, 0, (i - this.active) * 1.44))
                  .sub(r.pos)
                  .normalize()
          move(
            r,
            path.multiplyScalar(
              i === this.active ? 6.4 : 5.35 * smooth((this.celebration - 0.12 * i) / 0.28),
            ),
            h,
            true,
          )
        } else if (i === this.active) {
          if (this.elapsed < 0.048) {
            r.velocity.setScalar(0)
            faceToward(r, this.releaseFacing, h, 0, 14)
          }
          else
            move(
              r,
              r.face.clone().multiplyScalar(3.55 * (1 - smooth((this.elapsed - 0.19) / 0.38))),
              h,
            )
        } else if (i < 3) move(r, r.velocity.clone().multiplyScalar(Math.exp(-h * 4.8)), h)
        else r.velocity.setScalar(0)
      })
      if (this.elapsed > this.flight.event + (this.flight.scored ? 2.65 : 0.82))
        this.result = this.flight.result
      return
    }
    this.left = Math.max(0, this.left - h)
    if (!this.left) {
      this.result = 'Time up'
      this.cancelInput()
      return
    }
    const old = this.ball.clone()
    const pass = this.transfer
    if (pass && this.time >= pass.start) this.active = pass.target
    const own = this.runner
    const defenders = this.runners.slice(3)
    const close =
      defenders[0].pos.distanceTo(own.pos) < defenders[1].pos.distanceTo(own.pos) ? 0 : 1
    if (this.charging !== null) {
      this.aim.z = limit(this.aim.z + input.right * h * 4.34, -4.26, 4.26)
      this.aim.y = limit(this.aim.y + input.forward * h * 1.26, 0.19, 2.74)
    }
    this.runners.forEach((r, i) => {
      let wish = new V()
      let look: V | undefined
      if (pass && i === pass.target) {
        const left = pass.duration + pass.start - this.time
        const station = left >= -0.01 ? pass.station : this.ball
        wish.copy(station).setY(0).sub(r.pos)
          .multiplyScalar(1 / Math.max(0.065, left - 0.085)).clampLength(0, 8.3)
        look = pass.facing.clone().negate()
      } else if (pass && i === pass.passer && this.time < pass.start + 0.09) {
        r.velocity.setScalar(0)
        look = pass.facing
      } else if (i === this.active) {
        if (!pass && this.charging === null) {
          wish
            .set(input.forward, 0, input.right)
            .clampLength(0, 1)
            .multiplyScalar(input.sprint ? 8.7 : 6.28)
          // Leave braking room at the drill boundary. Hitting the hard clamp
          // at sprint speed used to snap the ball back to its standing pose.
          const { x, z } = r.pos
          wish.x = limit(wish.x, -brakingSpeed(x - 63), brakingSpeed(101 - x))
          wish.z = limit(wish.z, -brakingSpeed(17 + z), brakingSpeed(17 - z))
        }
      } else if (i < 3) {
        const lane = [0, -7.1, 7.1][i]
        wish
          .set(Math.min(99, own.pos.x + 6.5), 0, lane + 1.3 * Math.sin(this.time + i))
          .sub(r.pos)
          .clampLength(0, 6.88)
      } else {
        const pressure = i - 3 === close
        const mark = pressure
          ? own.pos.clone().addScaledVector(own.velocity, 0.22)
          : new V(Math.min(100, own.pos.x + 6), 0, own.pos.z * 0.42 + (i === 3 ? -2.3 : 2.3))
        wish
          .copy(mark)
          .sub(r.pos)
          .multiplyScalar(2.5)
          .clampLength(0, (pressure ? 4.55 : 4.05) + this.level * 0.36)
      }
      // Let the chest or foot meet the pass before opening up to shoot.
      if (!pass && i === this.active && this.charging !== null) look = this.direction
      else if (!pass && i === this.active && !wish.lengthSq() && this.time - this.receivedAt < 0.45)
        look = unit(1, -r.pos.z / 25)
      move(r, wish, h, false, look)
      if (pass && i === pass.passer && this.time < pass.start) faceToward(r, pass.facing, h, 0, 4)
    })
    if (pass) {
      const t = this.time - pass.start
      if (t < h) this.ball.copy(pass.from).lerp(pass.pre, smooth(-t / pass.wind))
      if (t > 0) {
        const body = { p: this.ball, v: pass.velocity, q: this.spin }
        stepBallPhysics(body, pass.rotation, Math.min(h, t))
      }
      const dx = this.ball.x - own.pos.x, dz = this.ball.z - own.pos.z
      // Test the ball against the defender before crediting a completed
      // pass. A sphere centred on his studs missed lobs through his chest.
      const reach = 0.67 - 0.32 * smooth((this.ball.y - 0.2) / 0.68)
      if (this.ball.y < 1.67 && defenders.some(r => Math.hypot(r.pos.x - this.ball.x, r.pos.z - this.ball.z) < reach)) {
        this.result = 'Intercepted'
        this.cancelInput()
        return
      }
      // The player can actually miss a ball, and a defender can step in.
      if (t >= pass.duration - 0.014 && Math.hypot(dx,dz) < 0.88 && this.ball.y < 1.51) {
        this.transfer = null
        this.passes++
        this.receivedAt = this.time
        this.receipt = this.ball.clone()
        this.settleUntil = this.time + (this.ball.y > 0.47 ? 0.158 : 0.042)
        own.claimAt = this.time
      } else if (t > pass.duration + 0.34) this.result = 'Intercepted'
    } else {
      this.dribble()
      if (this.receipt) {
        const weight = smooth((this.time - this.receivedAt) / (0.145 + 0.09 * this.receipt.y))
        this.ball.lerp(this.receipt, 1 - weight)
        if (weight === 1) this.receipt = null
      }
    }
    if (!pass || this.time <= pass.start) {
      const axis = new V(this.ball.z - old.z, 0, old.x - this.ball.x)
      const angle = (axis.length() / R) * (this.ball.y > R + 0.14 ? 0.22 : 1)
      this.spin.premultiply(new Quaternion().setFromAxisAngle(axis.normalize(), angle))
    }
    if (!pass && defenders.some((r) => r.pos.distanceTo(this.ball) < 0.68)) {
      this.result = 'Tackled'
    }
    if (!this.result) this.trackKeeper(h)
    if (this.result) this.cancelInput()
    else if (this.next && !this.transfer && this.time >= this.settleUntil) {
      const action = this.next
      this.next = null
      if (action.shot) {
        this.aim = action.aim
        this.strike(action.power)
      } else this.pass(action.loft)
    }
  }
}

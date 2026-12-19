import { Vector3 as V, MathUtils, Quaternion } from 'three'
import { R, clamp, smooth } from './play'
import { chargeAt, simulate, type Shot, type Aim, type Setup, sampleShot } from './freekick'

const unit = (x: number, z: number) => new V(x, 0, z).normalize()
const player = (x: number, z: number, i: number) => ({
  pos: new V(x, 0, z),
  velocity: new V(),
  face: unit(i < 3 ? 1 : -1, 0),
  cycle: i * 0.241,
  kick: -10,
  bank: 0,
})
export type Runner = ReturnType<typeof player>
export type Controls = { forward: number; right: number; sprint: boolean }
const limit = MathUtils.clamp
function move(r: Runner, wish: V, h: number, celebrating = false) {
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
  if (pace > 0.2) {
    const angle = Math.atan2(r.face.x, r.face.z),
      diff = Math.atan2(r.velocity.x, r.velocity.z) - angle
    const next = angle + limit(Math.atan2(Math.sin(diff), Math.cos(diff)), -10 * h, 10 * h)
    r.bank += Math.min(1, 9 * h) * (limit(Math.sin(diff) * pace * 0.13, -0.31, 0.31) - r.bank)
    r.face.set(Math.sin(next), 0, Math.cos(next))
  }
  r.cycle += h * (0.62 + 0.536 * Math.sqrt(pace))
}
export class Attack {
  runners: Runner[]
  active = 0
  started = false
  time = 0
  left = 14
  private receipt: V | null = null
  private receivedAt = -1
  passes = 0
  aim: Aim = { z: -1.72, y: 1.36, curl: 0 }
  ball = new V()
  spin = new Quaternion()
  private beforeStrike = new V()
  flight: Shot | null = null
  setup: Setup | null = null
  elapsed = -0.145
  result = ''
  charging: number | null = null
  transfer: {
    from: V
    to: V
    pre: V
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
  }
  get celebration() {
    return this.flight?.scored ? Math.max(0, this.elapsed - this.flight.event - 0.39) : 0
  }
  get runner() {
    return this.runners[this.active]
  }
  get keeper() {
    return this.setup?.keeper ?? limit(this.ball.z * 0.16, -1.16, 1.16)
  }
  get power() {
    return this.charging === null ? 0 : chargeAt(this.time - this.charging)
  }
  get ready() {
    return !this.flight && !this.result && !this.transfer
  }
  get canAct() {
    return this.ready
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
    const r = this.runner
    const face = unit(105 - r.pos.x, this.aim.z - r.pos.z)
    r.face.copy(face)
    r.kick = this.time + 0.145
    this.beforeStrike.copy(this.ball)
    const spot = r.pos.clone().addScaledVector(face, 0.56).setY(R)
    this.setup = {
      distance: 105 - spot.x,
      offset: spot.z,
      wall: 0,
      keeper: this.keeper,
      bonus: 50,
      high: 1,
      count: 0,
    }
    this.flight = simulate(
      this.setup,
      this.aim,
      this.power,
      this.runners.slice(3).map((r) => r.pos),
      this.spin,
    )
    this.charging = null
  }
  pass(loft = false) {
    if (!this.canAct || this.charging !== null) return
    this.started = true
    const target = this.passTarget,
      receiver = this.runners[target]
    const duration = limit(receiver.pos.distanceTo(this.runner.pos) / (loft ? 15 : 18), 0.32, 1.34)
    const to = receiver.pos.clone()
    to.x = Math.min(99.4, to.x + duration * 4.25)
    to.y = R
    this.runner.kick = this.time + 0.128
    this.runner.face.copy(to).sub(this.runner.pos).setY(0).normalize()
    this.transfer = {
      pre: this.ball.clone(),
      from: this.runner.pos.clone().addScaledVector(this.runner.face, 0.56).setY(R),
      to,
      start: this.time + 0.128,
      duration,
      target,
      loft,
    }
  }
  private dribble() {
    const r = this.runner
    const pace = clamp(r.velocity.length() / 7)
    const step = 2 * Math.PI * r.cycle
    const touches = 0.29 - 0.19 * Math.cos(step * 2 - 0.55)
    const side = 0.308 * (1 - pace) + pace * (0.21 + 0.13 * Math.cos(step))
    this.ball.copy(r.pos).addScaledVector(r.face, 0.45 + pace * touches)
    this.ball.x += r.face.z * side
    this.ball.z -= r.face.x * side
    this.ball.y = R + 0.032 * pace * Math.abs(Math.sin(12.566 * r.cycle))
  }
  tick(h: number, input: Controls) {
    if (this.result || !this.started) return
    this.time += h
    if (this.flight) {
      this.elapsed += h
      this.ball.copy(sampleShot(this.flight, this.elapsed).p)
      if (this.elapsed < 0) this.ball.lerp(this.beforeStrike, smooth(-this.elapsed / 0.145))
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
          if (this.elapsed < 0.048) r.velocity.setScalar(0)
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
      return
    }
    const old = this.ball.clone()
    const own = this.runner
    const pass = this.transfer
    const defenders = this.runners.slice(3)
    const close =
      defenders[0].pos.distanceTo(own.pos) < defenders[1].pos.distanceTo(own.pos) ? 0 : 1
    if (this.charging !== null) {
      this.aim.z = limit(this.aim.z + input.right * h * 4.34, -4.26, 4.26)
      this.aim.y = limit(this.aim.y + input.forward * h * 1.26, 0.19, 2.74)
    }
    this.runners.forEach((r, i) => {
      let wish = new V()
      if (i === this.active) {
        if (!pass && this.charging === null)
          wish
            .set(input.forward, 0, input.right)
            .clampLength(0, 1)
            .multiplyScalar(input.sprint ? 8.7 : 6.28)
      } else if (i < 3) {
        if (pass && pass.target === i)
          wish
            .copy(pass.to)
            .setY(0)
            .sub(r.pos)
            .multiplyScalar(1 / Math.max(0.05, pass.duration + pass.start - this.time))
            .clampLength(0, 8.3)
        else {
          const lane = [0, -7.1, 7.1][i]
          wish
            .set(Math.min(99, own.pos.x + 6.5), 0, lane + 1.3 * Math.sin(this.time + i))
            .sub(r.pos)
            .clampLength(0, 6.88)
        }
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
      if (pass && i === this.active && this.time < pass.start + 0.09) r.velocity.setScalar(0)
      move(r, wish, h)
      if (i === this.active && this.charging !== null) r.face.copy(this.direction)
    })
    if (pass) {
      const u = clamp((this.time - pass.start) / pass.duration)
      this.ball.lerpVectors(pass.from, pass.to, u)
      if (this.time < pass.start) this.ball.lerp(pass.pre, smooth((pass.start - this.time) / 0.128))
      this.ball.y += 4 * u * (1 - u) * (pass.loft ? 2.46 : 0.085)
      if (u >= 1) {
        this.active = pass.target
        this.transfer = null
        this.passes++
        this.receivedAt = this.time
        this.receipt = this.ball.clone()
        this.runner.face.set(1, 0, 0)
      }
    } else {
      this.dribble()
      if (this.receipt) {
        const weight = smooth((this.time - this.receivedAt) / 0.132)
        this.ball.lerp(this.receipt, 1 - weight)
        if (weight === 1) this.receipt = null
      }
    }
    const axis = new V(this.ball.z - old.z, 0, old.x - this.ball.x)
    const angle = (axis.length() / R) * (pass ? 0.24 : 1)
    this.spin.premultiply(new Quaternion().setFromAxisAngle(axis.normalize(), angle))
    if (this.ball.y < 1.63 && defenders.some((r) => r.pos.distanceTo(this.ball) < 0.68)) {
      this.result = pass ? 'Intercepted' : 'Tackled'
      this.charging = null
    }
  }
}

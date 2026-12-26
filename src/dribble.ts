import { MathUtils, Quaternion, Vector3 } from 'three'
import { R, smooth } from './play'

const cap = MathUtils.clamp

/** Between push-off and plant. The displayed gait can be half a cycle
 * out of phase with the match (either leg may have led the last cut). */
export function tapPhase(pace: number) {
  return 0.285 + 0.055 * smooth((pace - 1) / 4.6)
}

export function tapTime(cycle: number, pace: number, rate: number, strides: number) {
  const phase = tapPhase(pace)
  const miss = Math.round(2 * (cycle - phase)) * 0.5 + phase - cycle
  return cap((strides + miss) / rate, 0.20, 1.04)
}

/** The stride gets shorter before the turn. Using just the dot product
 * of movement and aim misses a sustained curve at speed. */
export function turning(speed: number, yawRate: number, alignment: number) {
  return smooth((speed - 1.3) / 2.6) * Math.max(
    smooth((Math.abs(yawRate) - 0.18) / 0.68),
    smooth((0.999 - alignment) / 0.086),
  )
}

/** A cycle contains two footfalls. Use the next available foot to
 * accelerate, brake or turn. At pace the same foot can take the next
 * touch after one full stride, with room to roll between the two. */
export function carryStride(speed: number, want: number, turn: number, cutting: boolean, underPressure: boolean) {
  // A jog already keeps the ball close. Reserve the extra footfall
  // for changes of sprint pace, so weighing a pass keeps its rhythm.
  const changingPace = Math.max(speed, want) > 5.7 && Math.abs(want - speed) > 1.15
  return cutting || turn > .35 || changingPace || (underPressure && speed > 5.7) ? .5 : 1
}

/** Extra lead halfway through a controlled roll, in metres. Shortening
 * the interval without reducing this lead would require an abrupt
 * increase in both the initial impulse and the subsequent deceleration. */
export function carryLead(speed: number, stride: number, sprint: boolean) {
  const jog = .04 + .023 * speed
  if (stride < 1) return Math.min(jog, .052 + .003 * speed)
  return sprint ? jog + .17 * smooth((speed - 4.6) / 2.8) : jog
}

/** A roll already slowing into the next touch needs one last nudge
 * before a running strike. Otherwise the chase foot has to stop on
 * some phases of the gait. Only a ball in front and within a step can
 * be nudged. Neither a turn nor a loose ball gets pulled into a shot. */
export function prepareRunUp(at: Vector3, velocity: Vector3, ball: Vector3, direction: Vector3,
  roll: Vector3, drag: number, seconds: number) {
  const speed = velocity.length()
  if (speed < 2.5 || drag <= 0) return
  const dx = ball.x - at.x, dz = ball.z - at.z
  const gap = dx * direction.x + dz * direction.z
  const approach = velocity.dot(direction)
  if (gap < .25 || Math.hypot(dx, dz) > .86 || approach < .74 * speed) return
  const run = smooth((speed - 2.5) / 1.8) * smooth((approach / speed - .74) / .22)
  const needed = .92 * approach + (.56 - gap) / seconds + .5 * drag * seconds
  roll.addScaledVector(direction, run * cap(needed - roll.dot(direction), 0, 3.2))
}

const q = new Quaternion(), center = new Vector3(), axis = new Vector3(), v = new Vector3()

/** Distance the boot must move along a horizontal normal to meet the
 * ball. Express the sphere in bind space once for all the boot vertices.
 * This also works while braking, when the planted heel is nearest. */
export function bootSeparation(points: Vector3[], rest: Quaternion, turn: Quaternion, scale: number,
  ball: Vector3, ankle: Vector3, normal: Vector3) {
  const radius = (R + 0.001) / scale
  q.copy(turn).conjugate().premultiply(rest)
  center.subVectors(ball, ankle).applyQuaternion(q).divideScalar(scale)
  axis.copy(normal).applyQuaternion(q)
  let depth = -1
  for (const point of points) {
    v.subVectors(point, center)
    const projected = v.dot(axis)
    const d = radius * radius - v.lengthSq() + projected * projected
    if (d > 0) depth = Math.max(depth, Math.sqrt(d) - projected)
  }
  return depth * scale
}

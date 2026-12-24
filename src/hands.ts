import { Quaternion as Q, Euler, type Bone } from 'three'
import { put } from './skeleton'

export type Fingers = { bones: Bone[]; loose: Q[]; rest: Q[]; joint: number[]; thumb: boolean[] }[]
/** What the hands are asked for this frame, 0 to 1 for each side (0 left, 1 right). */
export type HandShape = {
  fist: number[]
  spread: number[]
  /** Wrapped round a ball. */
  grip: number[]
  /** One finger out, the rest closed. */
  point: number[]
  /** Flat on the turf. Wins over everything. */
  flat: number[]
  /** Fully open gloves in a dive. */
  dive: number
  speed: number
  clock: number
  id: number
  dt: number
  keeper: boolean
}

const qFinger = new Q()
const qCurl = new Q()
const euler = new Euler(0, 0, 0, 'YXZ')
/** Loose fingers that open wide for balance, close into a fist, or lie flat on the turf. */
export function shapeHands(fingers: Fingers, shape: HandShape) {
  const { fist, spread, flat, dive, point } = shape
  for (let j = 0; j < 2; j++) {
    const f = fingers[j]
    const side = j ? -1 : 1
    const open = Math.max(spread[j] * 0.75, shape.grip[j], dive, flat[j])
    for (let i = 0; i < f.bones.length; i++) {
      qFinger.copy(f.loose[i])
      if (open > 0.01) qFinger.slerp(f.rest[i], open)
      if (fist[j] > 0.01 && !(point[j] > 0.5 && !f.thumb[i] && i < 6)) {
        const bend = (f.thumb[i] ? 0.4 : [0.76, 0.95, 0.6][f.joint[i]]) * fist[j]
        qFinger.multiply(qCurl.set(0, 0, Math.sin(bend / 2), Math.cos(bend / 2)))
      }
      if (flat[j] > 0.001 && i === 2) qFinger.multiply(qCurl.set(0, 0, 0.42 * flat[j], 1).normalize())
      if (flat[j] > 0.001 && !f.thumb[i]) {
        if (f.joint[i]) qCurl.set(0, 0, 0, 1)
        else qCurl.setFromEuler(euler.set(0, -side * (Math.floor(i / 3) - 2) * 0.055, 0.095, 'YXZ'))
        qFinger.slerp(qCurl, flat[j])
      }
      put(f.bones[i], qFinger)
    }
  }
}

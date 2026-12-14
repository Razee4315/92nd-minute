import * as T from 'three'
import { slideDuration } from './play'
import type { LivePose } from './liveMotion'

const smooth = T.MathUtils.smoothstep
const bell = (x: number) => Math.exp(-x * x)

// Relative offsets in bind space, before skinning. All heads share the face atlas,
// including two almost coincident borders where the lips meet the mouth lining.
export function sculpt(geo: T.BufferGeometry, upperLip: number) {
  const pos = geo.getAttribute('position'),
    uv = geo.getAttribute('uv')
  const shapes = Array.from(
    { length: 4 },
    () => new T.BufferAttribute(new Float32Array(pos.count * 3), 3),
  )
  const [open, smile, brow, blink] = shapes
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      a = Math.abs(x),
      y = pos.getY(i),
      z = pos.getZ(i)
    const v = uv.getY(i)
    const front = smooth(z, 0.045, 0.104)
    if (y > 1.65 && y < 1.746 && z > 0.07) {
      if (v < 0.16) {
        blink.setZ(i, -0.0015)
        continue
      }
      const socket = bell((a - 0.033) / 0.018)
      const lid = socket * bell((y - 1.685) / 0.012)
      blink.setXYZ(i, 0, (1.683 - y) * lid * 1.35, 0.0025 * lid)
      const arch = front * bell((y - 1.705) / 0.014) * bell((a - 0.024) / 0.029)
      brow.setXYZ(i, -Math.sign(x) * 0.002 * arch, -0.007 * arch, 0.001 * arch)
    }
    if (y < 1.52 || y > 1.685 || z < 0.04) continue
    const corner = smooth(a, 0.008, 0.029)
    const mouth = front * bell((y - 1.611) / 0.023) * bell(a / 0.036)
    const cheek = front * bell((a - 0.042) / 0.023) * bell((y - 1.651) / 0.03)
    smile.setXYZ(
      i,
      Math.sign(x) * 0.009 * mouth * smooth(a, 0, 0.021),
      0.01 * corner * mouth + 0.004 * cheek,
      0.002 * cheek - 0.005 * corner * mouth,
    )
    // Lift the upper lip independently from the jaw's weighted arc.
    const indices = geo.getAttribute('skinIndex'),
      weights = geo.getAttribute('skinWeight')
    for (let j = 0; j < 4; j++) {
      if (indices.getComponent(i, j) === upperLip) open.setY(i, 0.006 * weights.getComponent(i, j))
    }
  }
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = shapes
  return geo
}

export function expression(
  weights: number[],
  id: number,
  t: number,
  live?: LivePose,
  filmCheer = 0,
) {
  const time = live?.clock ?? t
  const phase = time + id * 4.391
  const r = live?.reaction
  const age = live?.reactionTime ?? Math.max(0, time)
  const onset = smooth(age, 0, 0.16)
  const cheer = filmCheer || smooth(live?.celebrate ?? 0, 0, 0.28)
  const fall = live?.fall ?? 0
  const pain = Math.max(
    r === 'hurt' ? onset : 0,
    smooth(fall, 0, 0.15) * (1 - smooth(fall, 0.48, 0.86)),
  )
  const flinch = bell((fall - 0.235) / 0.068)
  const running = smooth(live?.pace ?? 0, 2.6, 7.4)
  const breath = 0.5 + 0.5 * Math.sin(phase * 4.6)
  const slide = live?.slide ?? 0
  const kick = live?.kicking ?? 1
  const effort = Math.max(
    pain,
    0.48 * running,
    smooth(slide, 0, 0.2) * smooth(slideDuration - slide, 0, 0.18),
    bell(kick / 0.15),
  )
  const singing = live?.anthem ?? 0
  const voice = (live?.reactionTime ?? time) + id * 1.73
  const speech = 0.52 + 0.29 * Math.sin(voice * 12) + 0.18 * Math.sin(voice * 21.3)
  const protest = r === 'protest' || r === 'warn' || r === 'dismiss'
  const surprise = r === 'appeal' || r === 'disbelief'
  const talk = protest || surprise || r === 'calm'
  // Separate the first objection from a quieter reply, with a breath between.
  const first = 1 - smooth(age, 0.68, 1.05)
  const reply = smooth(age, 1.12, 1.44) * (1 - smooth(age, 2.1, 2.65))
  const phrase = first + 0.76 * reply
  const volume =
    r === 'calm'
      ? 0.24
      : r === 'disbelief'
        ? 0.33
        : r === 'warn'
          ? 0.52
          : r === 'dismiss'
            ? 0.42
            : 0.73
  const period = 3.8 + 0.83 * Math.sin(id * 9)
  const blink = bell(((((phase % period) + period) % period) - 0.25) / 0.065)
  weights[0] = Math.max(
    0.035 + 0.03 * Math.sin(phase * 3),
    singing * speech * 0.56,
    running * (0.17 + 0.14 * breath),
    effort * 0.39 + pain * (0.21 * flinch + 0.13 * breath),
    cheer * (0.68 + 0.24 * Math.sin(phase * 6)),
    talk ? onset * (0.05 + phrase * (0.1 + speech * volume)) : 0,
  )
  weights[1] = cheer - 0.44 * pain - 0.28 * (live?.defeat ?? 0) - (protest ? 0.21 * onset : 0)
  weights[2] =
    0.14 +
    0.56 * effort +
    0.22 * cheer +
    (protest ? 0.51 + 0.25 * phrase : surprise ? -0.49 - 0.49 * first : 0) * onset -
    0.24 * singing
  weights[3] = Math.max(
    blink,
    flinch,
    0.055 + 0.15 * cheer + (0.36 + 0.24 * breath) * pain + (protest ? 0.22 * onset : 0),
  )
}

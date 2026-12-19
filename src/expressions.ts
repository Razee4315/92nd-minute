import * as T from 'three'
import { slideDuration } from './play'
import type { LivePose } from './liveMotion'

const smooth = T.MathUtils.smoothstep
const cap = T.MathUtils.clamp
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
  exertion = 0,
) {
  if (live?.light && !live.reaction && !live.anthem && live.celebrate === undefined && !filmCheer) {
    weights[0] = 0
    weights[1] = 0
    weights[2] = 0
    weights[3] = 0
    return
  }
  const time = live?.clock ?? t
  const phase = time + id * 4.391
  const r = live?.reaction
  const age = live?.reactionTime ?? Math.max(0, time)
  const onset = smooth(age, 0, 0.16)
  const cheer = filmCheer || smooth(live?.celebrate ?? 0, 0, 0.28)
  const heroCheer = live?.lead ? cheer : 0
  const fall = live?.fall ?? 0
  const pain = Math.max(
    r === 'hurt' ? onset : 0,
    smooth(fall, 0, 0.15) * (1 - smooth(fall, 0.48, 0.86)),
  )
  const flinch = bell((fall - 0.235) / 0.068)
  const running = smooth(live?.pace ?? 0, 2.4, 7.2)
  const tired = cap(exertion, 0, 1)
  const breath = 0.5 + 0.5 * Math.sin(phase * (4.4 + 1.2 * tired))
  const slide = live?.slide ?? 0
  const kick = live?.kicking ?? 1
  const kickStrike = bell((kick + 0.015) / 0.14)
  const headerT = live?.header
  const headerHit =
    headerT !== undefined && headerT > -0.24 && headerT < 0.36
      ? bell(headerT / 0.14) * smooth(headerT, -0.24, -0.14) * (1 - smooth(headerT, 0.22, 0.36))
      : 0
  const gkDive = Math.abs(live?.goalkeeping?.dive ?? 0)
  const gkFocus = live?.goalkeeping ? smooth(gkDive, 0.05, 0.52) : 0
  const gkHold = live?.holding ? 1 : 0
  const wallBrace = live?.wall ? 0.34 + 0.52 * cap(live.load ?? 0, 0, 1) : 0
  const wallSquint = live?.wall ? smooth(live.load ?? 0, 0.18, 0.85) : 0
  const tackleGrit =
    !live?.wall && !live?.goalkeeping && slide <= 0 ? smooth(live?.load ?? 0, 0.06, 0.36) : 0
  const throwGrit = live?.throwing !== undefined ? bell((live.throwing + 0.03) / 0.2) : 0
  const distGrit = live?.distribute !== undefined ? bell((live.distribute + 0.03) / 0.2) : 0
  const cutGrit = smooth(Math.abs(live?.bank ?? 0), 0.12, 0.3) * running * 0.65
  const jockeyGrit = cap(live?.jockey ?? 0, 0, 1) * 0.42
  const shieldGrit = cap(live?.shield ?? 0, 0, 1) * 0.54
  const frust = cap(live?.frustrated ?? 0, 0, 1)
  const relief = cap(live?.relief ?? 0, 0, 1)
  const defeat = cap(live?.defeat ?? 0, 0, 1)

  const effort = Math.max(
    pain,
    0.48 * running,
    0.34 * tired,
    smooth(slide, 0, 0.2) * smooth(slideDuration - slide, 0, 0.18),
    kickStrike,
    headerHit * 0.92,
    0.82 * gkFocus,
    0.58 * tackleGrit,
    0.46 * throwGrit,
    0.42 * distGrit,
    0.82 * wallBrace,
    cutGrit,
    jockeyGrit,
    shieldGrit,
  )
  const singing = live?.anthem ?? 0
  const voice = (live?.reactionTime ?? time) + id * 1.73
  const speech = 0.52 + 0.29 * Math.sin(voice * 12) + 0.18 * Math.sin(voice * 21.3)
  const protest = r === 'protest' || r === 'warn' || r === 'dismiss'
  const surprise = r === 'appeal' || r === 'disbelief'
  const shock = r === 'disbelief' ? onset : 0
  const talk = protest || surprise || r === 'calm'
  // Separate the first objection from a quieter reply, with a breath between.
  const first = 1 - smooth(age, 0.68, 1.05)
  const reply = smooth(age, 1.12, 1.44) * (1 - smooth(age, 2.1, 2.65))
  const phrase = first + 0.76 * reply
  const volume =
    r === 'calm'
      ? 0.24
      : r === 'disbelief'
        ? 0.48
        : r === 'warn'
          ? 0.52
          : r === 'dismiss'
            ? 0.42
            : 0.73
  const period = 3.8 + 0.83 * Math.sin(id * 9)
  const rawBlink = bell(((((phase % period) + period) % period) - 0.25) / 0.065)
  // Suppress involuntary idle blinks at peak kick/header contact, mid-dive, or red-card shock.
  const focusLock = Math.max(
    gkFocus * 0.9,
    kickStrike * 0.85,
    headerHit * 0.85,
    shock * 0.85,
    protest ? 0.6 * onset : 0,
  )
  const blink = rawBlink * (1 - focusLock)

  const openW = Math.max(
    0.035 + 0.03 * Math.sin(phase * 3),
    singing * speech * 0.56,
    running * (0.17 + 0.14 * breath),
    tired * (0.12 + 0.16 * breath),
    effort * 0.39 + pain * (0.21 * flinch + 0.13 * breath),
    gkFocus * 0.34,
    cheer * (0.68 + 0.28 * Math.sin(phase * 6) + 0.18 * heroCheer),
    frust * (0.34 + 0.18 * breath),
    relief * (0.26 + 0.14 * breath),
    defeat * (0.14 + 0.12 * breath),
    shock * (0.42 * first + 0.18),
    talk ? onset * (0.05 + phrase * (0.1 + speech * volume)) : 0,
  )
  const smileW =
    cheer * (1.02 + 0.13 * heroCheer) +
    0.24 * relief -
    0.44 * pain -
    0.46 * defeat -
    0.42 * frust -
    0.16 * gkFocus -
    0.14 * wallBrace -
    0.18 * shock -
    (protest ? 0.21 * onset : 0)
  const browW =
    0.14 +
    0.56 * effort +
    0.18 * gkHold +
    0.52 * frust +
    0.24 * defeat -
    0.18 * relief +
    0.22 * cheer -
    0.12 * heroCheer +
    (protest ? 0.51 + 0.25 * phrase : surprise ? -0.54 - 0.44 * first : 0) * onset -
    0.24 * singing
  const blinkW = Math.max(
    blink,
    flinch,
    0.28 * wallSquint,
    0.22 * headerHit,
    0.055 +
      0.16 * cheer +
      0.1 * heroCheer +
      0.12 * gkFocus +
      0.18 * frust +
      0.2 * defeat +
      0.34 * relief * (0.5 + 0.5 * Math.sin(phase * 2.2)) +
      (0.36 + 0.24 * breath) * pain +
      (protest ? 0.22 * onset : 0) -
      0.045 * shock,
  )

  weights[0] = cap(openW, 0, 1.05)
  weights[1] = cap(smileW, -0.75, 1.15)
  weights[2] = cap(browW, -0.95, 1.15)
  weights[3] = cap(blinkW, 0, 1.05)
}

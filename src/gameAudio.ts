type Scene = 'menu' | 'walkout' | 'lineup' | 'match' | 'goal' | 'replay' | 'foul' | 'summary'
type Bed = 'menu' | 'entrance' | 'stands' | 'pressure'
const effects = [
  'kick',
  'pass',
  'touch',
  'impact',
  'slide',
  'post',
  'whistle',
  'goal',
  'groan',
  'surge',
] as const
type Effect = (typeof effects)[number]
type Clip = Bed | Effect
type BusKind = 'music' | 'bed' | 'reaction' | 'field' | 'turf' | 'whistle' | 'ui'
type Voice = {
  source: AudioBufferSourceNode
  gain: GainNode
  pan: StereoPannerNode | undefined
  bus: BusKind
  priority: number
  started: number
  stopping: boolean
  bed: Bed | undefined
}

const MAX_HITS = 20
const RETRY_COOLDOWN_MS = 2500
const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0)
const clampPan = (n: number) => (Number.isFinite(n) ? Math.max(-0.72, Math.min(0.72, n)) : 0)

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  } catch {
    // Storage can be blocked in restricted or private WebViews.
  }
}

const storedVolume = readStorage('92.volume')
const parsedVolume =
  storedVolume === null || storedVolume.trim() === '' ? NaN : Number(storedVolume)

export let sound = readStorage('92.sound') !== 'off'
export let volume = Number.isFinite(parsedVolume) ? clamp(parsedVolume) : 0.8

let ac: AudioContext | undefined
let master: GainNode
let mixBus: GainNode
let musicBus: GainNode
let bedBus: GainNode
let reactionBus: GainNode
let crowdTone: BiquadFilterNode | undefined
let fieldBus: GainNode
let turfBus: GainNode
let pitchTone: BiquadFilterNode | undefined
let fieldSend: GainNode | undefined
let turfSend: GainNode | undefined
let whistleBus: GainNode
let whistleTone: BiquadFilterNode | undefined
let whistleSend: GainNode | undefined
let uiBus: GainNode

let mode: Scene = 'menu'
let paused = false
let bgPaused = false
let pressure = 0
let momentum = 0
let momentumAt = 0
let pan = 0
let entranceStart = 0
let entranceTime = 0
let pauseTimer = 0
let retryTimer = 0
let watchdogTimer = 0
let stalledRetried = false
let unlocked = false
let wantMatch = false
let wantCeremony = false
let lastPassAt = -Infinity
let passChain = 0
let strideSide = 1
let lastCrowdCutoff = -1
let lastPitchCutoff = -1
let lastFieldSend = -1
let lastTurfSend = -1
let lastEnergy = -1

const samples = new Map<Clip, AudioBuffer>()
const loading = new Set<Clip>()
const failedAt = new Map<Clip, number>()
const beds = new Map<Bed, Voice>()
const bedTargets = new Map<Bed, number>()
const hits = new Set<Voice>()
const lastPlay = new Map<Effect, number>()
const lastJitter = new Map<Effect, number>()
const tracks: readonly Bed[] = ['menu', 'entrance', 'stands', 'pressure']

const isHidden = () => typeof document !== 'undefined' && !!document.hidden
const shouldRun = () => sound && !paused && !bgPaused && !isHidden()
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function clearTimers() {
  if (pauseTimer) {
    clearTimeout(pauseTimer)
    pauseTimer = 0
  }
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = 0
  }
  if (watchdogTimer) {
    clearTimeout(watchdogTimer)
    watchdogTimer = 0
  }
}

function getAudioContextCtor(): (new (options?: AudioContextOptions) => AudioContext) | undefined {
  if (typeof globalThis === 'undefined') return undefined
  const g = globalThis as typeof globalThis & {
    webkitAudioContext?: new (options?: AudioContextOptions) => AudioContext
  }
  return g.AudioContext ?? g.webkitAudioContext
}

function createAudioContext(): AudioContext | undefined {
  const Ctor = getAudioContextCtor()
  if (!Ctor) return undefined
  try {
    return new Ctor({ latencyHint: 'interactive' })
  } catch {
    try {
      return new Ctor()
    } catch {
      return undefined
    }
  }
}

// Transparent linear pass-through below 0.85 with smooth soft ceiling into [-0.98, 0.98].
function createSoftCeilingCurve(): Float32Array<ArrayBuffer> {
  const size = 2049
  const mid = (size - 1) >> 1
  const curve = new Float32Array(new ArrayBuffer(size * 4))
  const knee = 0.85
  const headroom = 0.13
  for (let i = 0; i < size; i++) {
    const x = (i - mid) / mid
    const a = Math.abs(x)
    if (a <= knee) curve[i] = x
    else {
      const over = (a - knee) / headroom
      curve[i] = Math.sign(x) * (knee + headroom * Math.tanh(over))
    }
  }
  curve[mid] = 0
  return curve
}

// Deterministic open-air stadium impulse response: clear pre-delay for punch,
// decorrelated stand early reflections, and air-damped high-passed diffuse tail.
function createStadiumIR(context: AudioContext): AudioBuffer {
  const sr = context.sampleRate
  const duration = 1.05
  const length = Math.max(1, Math.floor(sr * duration))
  const ir = context.createBuffer(2, length, sr)
  const taps: readonly (readonly [number, number])[][] = [
    [
      [0.028, 0.42],
      [0.047, 0.29],
      [0.071, 0.21],
      [0.104, 0.14],
      [0.143, 0.085],
    ],
    [
      [0.033, 0.4],
      [0.054, 0.28],
      [0.079, 0.2],
      [0.115, 0.13],
      [0.156, 0.08],
    ],
  ]
  const hpAlpha = 1 - Math.exp((-2 * Math.PI * 180) / sr)
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch)
    let seed = ch === 0 ? 0x243f6a88 : 0x85a308d3
    const nextNoise = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      return seed / 2147483648 - 1
    }
    for (const [delay, amp] of taps[ch]) {
      const center = Math.floor(delay * sr)
      for (let k = -2; k <= 2; k++) {
        const idx = center + k
        if (idx >= 0 && idx < length) {
          const weight = (3 - Math.abs(k)) / 9
          data[idx] += amp * weight * (k === 0 ? 1 : 0.85)
        }
      }
    }
    let lp = 0
    let hp = 0
    const fadeTailStart = duration - 0.12
    for (let i = 0; i < length; i++) {
      const t = i / sr
      let raw = data[i]
      if (t >= 0.04) {
        const attack = Math.min(1, (t - 0.04) / 0.05)
        const env = attack * Math.exp(-(t - 0.04) * 4.35)
        raw += nextNoise() * env * 0.24
      }
      // High frequencies decay faster in open air than low-mid stadium reflections.
      const cutoff = 2100 - 1300 * Math.min(1, t / duration)
      const lpAlpha = 1 - Math.exp((-2 * Math.PI * cutoff) / sr)
      lp += lpAlpha * (raw - lp)
      hp += hpAlpha * (lp - hp)
      const fadeOut = t > fadeTailStart ? Math.max(0, (duration - t) / 0.12) : 1
      data[i] = (lp - hp) * fadeOut
    }
  }
  return ir
}

function buildGraph(context: AudioContext) {
  master = context.createGain()
  master.gain.value = 0
  mixBus = context.createGain()
  musicBus = context.createGain()
  bedBus = context.createGain()
  reactionBus = context.createGain()
  fieldBus = context.createGain()
  turfBus = context.createGain()
  whistleBus = context.createGain()
  uiBus = context.createGain()

  musicBus.connect(mixBus)
  uiBus.connect(mixBus)

  if (typeof context.createBiquadFilter === 'function') {
    crowdTone = context.createBiquadFilter()
    crowdTone.type = 'lowpass'
    crowdTone.frequency.value = 14000
    crowdTone.Q.value = 0.55
    bedBus.connect(crowdTone)
    reactionBus.connect(crowdTone)
    crowdTone.connect(mixBus)

    pitchTone = context.createBiquadFilter()
    pitchTone.type = 'lowpass'
    pitchTone.frequency.value = 14500
    pitchTone.Q.value = 0.55
    fieldBus.connect(pitchTone)
    turfBus.connect(pitchTone)
    pitchTone.connect(mixBus)

    // Smooth upper-mid edge so the close-mic referee whistle sits naturally on phone speakers.
    whistleTone = context.createBiquadFilter()
    whistleTone.type = 'highshelf'
    whistleTone.frequency.value = 3600
    whistleTone.gain.value = -2.6
    whistleBus.connect(whistleTone)
    whistleTone.connect(mixBus)
  } else {
    crowdTone = pitchTone = whistleTone = undefined
    bedBus.connect(mixBus)
    reactionBus.connect(mixBus)
    fieldBus.connect(mixBus)
    turfBus.connect(mixBus)
    whistleBus.connect(mixBus)
  }

  fieldSend = turfSend = whistleSend = undefined
  if (typeof context.createConvolver === 'function') {
    try {
      const room = context.createConvolver()
      room.normalize = true
      room.buffer = createStadiumIR(context)
      fieldSend = context.createGain()
      turfSend = context.createGain()
      whistleSend = context.createGain()
      fieldSend.gain.value = 0.18
      turfSend.gain.value = 0.06
      whistleSend.gain.value = 0.34
      fieldBus.connect(fieldSend).connect(room)
      turfBus.connect(turfSend).connect(room)
      ;(whistleTone ?? whistleBus).connect(whistleSend).connect(room)
      if (typeof context.createBiquadFilter === 'function') {
        const roomTone = context.createBiquadFilter()
        roomTone.type = 'lowpass'
        roomTone.frequency.value = 3000
        roomTone.Q.value = 0.55
        room.connect(roomTone).connect(mixBus)
      } else {
        room.connect(mixBus)
      }
    } catch {
      fieldSend = turfSend = whistleSend = undefined
    }
  }

  let output: AudioNode = mixBus
  if (typeof context.createDynamicsCompressor === 'function') {
    const comp = context.createDynamicsCompressor()
    comp.threshold.value = -6
    comp.knee.value = 6
    comp.ratio.value = 6
    comp.attack.value = 0.0015
    comp.release.value = 0.15
    output.connect(comp)
    output = comp
  }
  if (typeof context.createWaveShaper === 'function') {
    try {
      const ceiling = context.createWaveShaper()
      ceiling.curve = createSoftCeilingCurve()
      ceiling.oversample = 'none'
      output.connect(ceiling)
      output = ceiling
    } catch {
      // Proceed directly through the compressor if WaveShaper fails.
    }
  }
  output.connect(master).connect(context.destination)

  lastCrowdCutoff = -1
  lastPitchCutoff = -1
  lastFieldSend = -1
  lastTurfSend = -1
  lastEnergy = -1
}

function busNode(kind: BusKind): AudioNode {
  switch (kind) {
    case 'music':
      return musicBus
    case 'bed':
      return bedBus
    case 'reaction':
      return reactionBus
    case 'field':
      return fieldBus
    case 'turf':
      return turfBus
    case 'whistle':
      return whistleBus
    case 'ui':
      return uiBus
  }
}

function cleanupVoice(v: Voice) {
  hits.delete(v)
  if (v.bed && beds.get(v.bed) === v) {
    beds.delete(v.bed)
    bedTargets.delete(v.bed)
  }
  if (reaction === v) {
    reaction = undefined
    reactionKind = undefined
  }
  v.source.onended = null
  try {
    v.source.disconnect()
  } catch {}
  try {
    v.gain.disconnect()
  } catch {}
  if (v.pan) {
    try {
      v.pan.disconnect()
    } catch {}
  }
}

function resetContext() {
  clearTimers()
  const all = [...beds.values(), ...hits]
  for (const v of all) {
    v.stopping = true
    try {
      v.source.stop()
    } catch {}
    cleanupVoice(v)
  }
  beds.clear()
  bedTargets.clear()
  hits.clear()
  samples.clear()
  loading.clear()
  failedAt.clear()
  lastPlay.clear()
  reaction = undefined
  reactionKind = undefined
  reactionAt = -Infinity
  lastGoal = -Infinity
  lastPassAt = -Infinity
  passChain = 0
  momentum = 0
  momentumAt = 0
  unlocked = false
  stalledRetried = false
  if (ac) {
    ac.onstatechange = null
    ac = undefined
  }
}

function decode(context: AudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const p = context.decodeAudioData(bytes, resolve, reject)
      if (p && typeof p.then === 'function') p.then(resolve, reject)
    } catch (err) {
      reject(err)
    }
  })
}

function load(name: Clip) {
  if (!ac || ac.state === 'closed' || samples.has(name) || loading.has(name)) return
  const failed = failedAt.get(name)
  if (failed !== undefined && nowMs() - failed < RETRY_COOLDOWN_MS) return
  loading.add(name)
  const context = ac
  const folder = name === 'menu' || name === 'entrance' ? 'music' : 'audio'
  const base =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : '/'
  fetch(base + folder + '/' + name + '.mp3')
    .then((response) => {
      if (!response.ok) throw Error(response.statusText)
      return response.arrayBuffer()
    })
    .then((bytes) => decode(context, bytes))
    .then((buffer) => {
      if (ac !== context) return
      failedAt.delete(name)
      samples.set(name, buffer)
      if (tracks.includes(name as Bed)) mix()
    })
    // Missing or interrupted clips are isolated and retried after cooldown on later gestures.
    .catch(() => {
      if (ac === context) failedAt.set(name, nowMs())
    })
    .finally(() => {
      if (ac === context) loading.delete(name)
    })
}

function ensureSceneAssets() {
  if (!sound || !ac || ac.state === 'closed') return
  if (mode === 'menu' || mode === 'summary') {
    load('menu')
    load('touch')
    load('impact')
    if (wantMatch) prepareMatch(wantCeremony)
  } else {
    prepareMatch(wantCeremony || mode === 'walkout' || mode === 'lineup')
  }
}

function fade(param: AudioParam, value: number, time: number) {
  if (!ac) return
  const now = ac.currentTime
  if (typeof param.cancelAndHoldAtTime === 'function') {
    try {
      param.cancelAndHoldAtTime(now)
    } catch {
      param.cancelScheduledValues(now)
      param.setValueAtTime(param.value, now)
    }
  } else {
    param.cancelScheduledValues(now)
    param.setValueAtTime(param.value, now)
  }
  param.setTargetAtTime(value, now, Math.max(0.003, time))
}

function stop(v: Voice, seconds: number) {
  if (v.stopping) return
  v.stopping = true
  if (!ac || ac.state !== 'running' || v.started > ac.currentTime) {
    try {
      v.gain.gain.value = 0
      v.source.stop()
    } catch {}
    cleanupVoice(v)
    return
  }
  const dur = Math.max(0.015, seconds)
  const stopAt = ac.currentTime + dur
  fade(v.gain.gain, 0, dur / 5)
  try {
    v.gain.gain.setValueAtTime(0, stopAt)
    v.source.stop(stopAt + 0.008)
  } catch {
    cleanupVoice(v)
  }
}

function evictVoice(incomingPriority: number): boolean {
  let victim: Voice | undefined
  for (const v of hits) {
    if (v.stopping) {
      victim = v
      break
    }
    if (v.priority > incomingPriority) continue
    if (
      !victim ||
      v.priority < victim.priority ||
      (v.priority === victim.priority && v.started < victim.started)
    ) {
      victim = v
    }
  }
  if (!victim) return false
  stop(victim, 0.025)
  hits.delete(victim)
  return true
}

function voice(
  buffer: AudioBuffer,
  level: number,
  rate: number,
  side: number,
  busKind: BusKind,
  priority: number,
  started: number,
  bed?: Bed,
): Voice {
  const a = ac!
  const source = a.createBufferSource()
  const gain = a.createGain()
  source.buffer = buffer
  source.playbackRate.value = rate
  gain.gain.value = level
  source.connect(gain)
  const target = busNode(busKind)
  const stereo =
    Math.abs(side) > 0.03 && typeof a.createStereoPanner === 'function'
      ? a.createStereoPanner()
      : undefined
  if (stereo) {
    stereo.pan.value = side
    gain.connect(stereo).connect(target)
  } else {
    gain.connect(target)
  }
  const v: Voice = {
    source,
    gain,
    pan: stereo,
    bus: busKind,
    priority,
    started,
    stopping: false,
    bed,
  }
  source.onended = () => cleanupVoice(v)
  return v
}

function currentMomentum(now: number): number {
  if (momentum <= 0.001) return 0
  const dt = Math.max(0, now - momentumAt)
  const decayed = momentum * Math.exp(-dt * 0.22)
  return decayed < 0.005 ? 0 : decayed
}

function boostMomentum(delta: number, cap = 1) {
  if (!ac || mode === 'menu' || mode === 'summary') return
  const now = ac.currentTime
  momentum = Math.min(cap, Math.max(0, currentMomentum(now) + delta))
  momentumAt = now
  if (mode === 'match' || mode === 'replay') mix()
}

function decayMomentum(factor: number) {
  if (!ac) return
  const now = ac.currentTime
  momentum = currentMomentum(now) * factor
  momentumAt = now
  if (mode === 'match' || mode === 'replay') mix()
}

function matchEnergy(): number {
  const m = ac ? currentMomentum(ac.currentTime) : 0
  return clamp(Math.max(pressure, pressure * 0.76 + m * 0.38))
}

function duckBeds(target: number, hold: number, release: number) {
  if (!ac || ac.state !== 'running') return
  const now = ac.currentTime
  fade(bedBus.gain, target, 0.055)
  bedBus.gain.setTargetAtTime(1, now + hold, release)
}

function bedLevel(sceneMode: Scene, name: Bed, energy: number): number | undefined {
  switch (sceneMode) {
    case 'menu':
      if (name === 'menu') return 0.62
      if (name === 'stands') return samples.has('menu') ? undefined : 0.16
      return undefined
    case 'summary':
      if (name === 'menu') return 0.48
      if (name === 'stands') return 0.13
      return undefined
    case 'walkout':
      if (name === 'entrance') return 0.8
      if (name === 'stands') return 0.24
      if (name === 'pressure') return 0.18
      return undefined
    case 'lineup':
      if (name === 'entrance') return 0.8
      if (name === 'stands') return 0.24
      return undefined
    case 'match':
      if (name === 'stands') return 0.35 + energy * 0.17
      if (name === 'pressure') return Math.pow(energy, 1.12) * 0.44
      return undefined
    case 'foul':
      if (name === 'stands') return 0.42
      if (name === 'pressure') return 0.3
      return undefined
    case 'goal':
      if (name === 'stands') return 0.48
      if (name === 'pressure') return 0.4
      return undefined
    case 'replay':
      if (name === 'stands') return 0.22 + energy * 0.05
      if (name === 'pressure') return energy * 0.18
      return undefined
  }
}

function updateAcoustics(energy: number) {
  if (!ac) return
  const crowdCutoff =
    mode === 'replay'
      ? 4400
      : mode === 'summary'
        ? 6800
        : mode === 'menu'
          ? 8500
          : mode === 'walkout' || mode === 'lineup'
            ? 9800
            : mode === 'goal'
              ? 17000
              : mode === 'foul'
                ? 12500
                : 10500 + energy * 6000
  if (crowdTone && Math.abs(crowdCutoff - lastCrowdCutoff) >= 120) {
    lastCrowdCutoff = crowdCutoff
    fade(crowdTone.frequency, crowdCutoff, mode === 'replay' ? 0.18 : 0.26)
  }

  const pitchCutoff = mode === 'replay' ? 6200 : 14500
  if (pitchTone && Math.abs(pitchCutoff - lastPitchCutoff) >= 120) {
    lastPitchCutoff = pitchCutoff
    fade(pitchTone.frequency, pitchCutoff, 0.16)
  }

  const targetFieldSend = mode === 'replay' ? 0.32 : 0.18
  if (fieldSend && Math.abs(targetFieldSend - lastFieldSend) >= 0.01) {
    lastFieldSend = targetFieldSend
    fade(fieldSend.gain, targetFieldSend, 0.18)
  }

  const targetTurfSend = mode === 'replay' ? 0.1 : 0.06
  if (turfSend && Math.abs(targetTurfSend - lastTurfSend) >= 0.005) {
    lastTurfSend = targetTurfSend
    fade(turfSend.gain, targetTurfSend, 0.18)
  }
}

function mix() {
  if (!ac || ac.state === 'closed') return
  const energy = matchEnergy()
  lastEnergy = energy
  updateAcoustics(energy)
  const running = ac.state === 'running'

  for (let i = 0; i < tracks.length; i++) {
    const name = tracks[i]
    const level = bedLevel(mode, name, energy)
    let v = beds.get(name)
    if (level === undefined) {
      if (v) {
        stop(v, name === 'entrance' ? 0.45 : name === 'menu' ? 0.28 : 0.85)
        beds.delete(name)
        bedTargets.delete(name)
      }
      continue
    }
    if (!v) {
      // Wait until the context is actually running so beds never stack while suspended.
      if (!running) continue
      const buffer = samples.get(name)
      if (!buffer) continue
      // A slow mobile download joins the entrance cinematic at its current frame;
      // stadium ambience loops enter at a fresh offset each match.
      const offset =
        name === 'entrance'
          ? entranceTime
          : name === 'stands' || name === 'pressure'
            ? Math.random() * Math.max(0, buffer.duration - 0.5)
            : 0
      if (offset >= buffer.duration) continue
      if (name === 'entrance') entranceStart = ac.currentTime - offset
      const busKind: BusKind = name === 'menu' || name === 'entrance' ? 'music' : 'bed'
      const rate = name === 'pressure' ? 0.985 + energy * 0.035 : 1
      v = voice(buffer, 0, rate, 0, busKind, 4, ac.currentTime, name)
      v.source.loop = name !== 'entrance'
      v.source.start(0, offset)
      beds.set(name, v)
      bedTargets.set(name, -1)
    }
    const prevTarget = bedTargets.get(name) ?? -1
    if (Math.abs(level - prevTarget) >= 0.004 || (level === 0 && prevTarget !== 0)) {
      bedTargets.set(name, level)
      fade(v.gain.gain, level, name === 'pressure' ? 0.36 : name === 'entrance' ? 0.025 : 0.22)
    }
    if (name === 'pressure' && running) {
      const targetRate = 0.985 + energy * 0.035
      if (Math.abs(v.source.playbackRate.value - targetRate) >= 0.003) {
        fade(v.source.playbackRate, targetRate, 0.45)
      }
    }
  }
}

// The cutscene clock pauses with the game and can advance through missed
// frames. Correct the audio only after a suspension or a large clock jump.
export function syncEntrance(time: number) {
  if (!Number.isFinite(time) || time < 0) return
  entranceTime = time
  if (!ac || !shouldRun() || ac.state !== 'running') return
  const v = beds.get('entrance')
  if (!v) {
    if (mode === 'walkout' || mode === 'lineup') mix()
    return
  }
  if (Math.abs(ac.currentTime - entranceStart - time) < 0.14) return
  stop(v, 0.05)
  beds.delete('entrance')
  bedTargets.delete('entrance')
  mix()
}

function nudgeHardwareUnlock(context: AudioContext) {
  if (unlocked) return
  unlocked = true
  try {
    const silent = context.createBuffer(1, 1, context.sampleRate)
    const src = context.createBufferSource()
    src.buffer = silent
    src.connect(master)
    src.onended = () => {
      src.onended = null
      try {
        src.disconnect()
      } catch {}
    }
    src.start(0)
  } catch {
    unlocked = false
  }
}

function syncMaster(immediate = false) {
  if (!ac || ac.state === 'closed') return
  const audible = shouldRun()
  const target = audible ? volume : 0
  fade(master.gain, target, audible ? 0.02 : immediate ? 0.004 : 0.006)
  // Drain the output buffer at true silence before freezing the context.
  if (!audible) {
    try {
      master.gain.setValueAtTime(0, ac.currentTime + (immediate ? 0.03 : 0.055))
    } catch {}
  }
}

function onContextRunning(context: AudioContext) {
  if (ac !== context) return
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = 0
  }
  if (!shouldRun()) {
    syncMaster(true)
    suspendContext()
    return
  }
  syncMaster(false)
  ensureSceneAssets()
  mix()
}

function suspendContext() {
  const ctx = ac
  if (!ctx || ctx.state === 'suspended' || ctx.state === 'closed') return
  unlocked = false
  void ctx
    .suspend()
    .then(() => {
      if (ac === ctx && shouldRun()) resumeContext(false)
    })
    .catch(() => {})
}

function resumeContext(fromGesture: boolean) {
  const ctx = ac
  if (!ctx || !shouldRun()) return
  if (ctx.state === 'closed') {
    resetContext()
    enable()
    return
  }
  if (fromGesture) nudgeHardwareUnlock(ctx)
  if (ctx.state === 'running') {
    onContextRunning(ctx)
    return
  }
  void ctx
    .resume()
    .then(() => {
      if (ac !== ctx) return
      if (!shouldRun()) {
        syncMaster(true)
        suspendContext()
        return
      }
      onContextRunning(ctx)
    })
    .catch(() => {})
}

function scheduleForegroundRecovery() {
  if (!ac || !shouldRun()) return
  const ctx = ac
  if (ctx.state !== 'running') {
    if (retryTimer) clearTimeout(retryTimer)
    // Android WebView can regain audio focus slightly after visibilitychange.
    retryTimer = setTimeout(() => {
      retryTimer = 0
      if (ac === ctx && shouldRun() && ctx.state !== 'running') resumeContext(false)
    }, 260) as unknown as number
    return
  }
  if (stalledRetried || watchdogTimer) return
  const t0 = ctx.currentTime
  watchdogTimer = setTimeout(() => {
    watchdogTimer = 0
    if (ac !== ctx || !shouldRun() || ctx.state !== 'running') return
    if (ctx.currentTime === t0) {
      stalledRetried = true
      void ctx
        .suspend()
        .then(() => {
          if (ac === ctx && shouldRun()) resumeContext(false)
        })
        .catch(() => {})
    } else {
      stalledRetried = false
    }
  }, 400) as unknown as number
}

function unlock() {
  if (bgPaused && !isHidden()) bgPaused = false
  if (!shouldRun()) return
  if (!ac || ac.state === 'closed') {
    if (ac?.state === 'closed') resetContext()
    enable()
    return
  }
  if (ac.state !== 'running') {
    resumeContext(true)
  } else {
    nudgeHardwareUnlock(ac)
    ensureSceneAssets()
  }
}

function onBackground(fromPauseEvent: boolean) {
  if (fromPauseEvent) bgPaused = true
  stalledRetried = false
  clearTimers()
  if (!ac || ac.state === 'closed') return
  syncMaster(true)
  suspendContext()
}

function onForeground() {
  if (isHidden()) return
  bgPaused = false
  if (!shouldRun() || !ac) return
  if (ac.state === 'closed') {
    resetContext()
    enable()
    return
  }
  syncMaster(false)
  if (ac.state !== 'running') resumeContext(false)
  else onContextRunning(ac)
  scheduleForegroundRecovery()
}

if (typeof window !== 'undefined') {
  // Capture phase covers iOS/Android controls that stop propagation or capture pointers.
  for (const event of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown']) {
    window.addEventListener(event, unlock, { capture: true, passive: true })
  }
  window.addEventListener('minute-pause', () => onBackground(true))
  window.addEventListener('pagehide', () => onBackground(false))
  window.addEventListener('pageshow', onForeground)
  window.addEventListener('focus', onForeground)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) onBackground(false)
    else onForeground()
  })
}

export function enable() {
  if (ac?.state === 'closed') resetContext()
  if (!sound && !ac) return
  if (!ac) {
    const created = createAudioContext()
    if (!created) return
    ac = created
    buildGraph(ac)
    const ctx = ac
    ctx.onstatechange = () => {
      if (ac !== ctx) return
      if (ctx.state === 'closed') {
        resetContext()
      } else if (ctx.state === 'running') {
        onContextRunning(ctx)
      } else {
        unlocked = false
      }
    }
  }
  quiet(paused)
  if (!sound) return
  ensureSceneAssets()
  mix()
}

export function prepareMatch(ceremony: boolean) {
  wantMatch = true
  if (ceremony) wantCeremony = true
  if (!sound || !ac || ac.state === 'closed') return
  if (ceremony) load('entrance')
  load('stands')
  load('whistle')
  load('pressure')
  for (const name of effects) load(name)
}

export function quiet(mute: boolean) {
  const wasAudible = shouldRun()
  paused = mute
  if (!mute && !isHidden()) bgPaused = false
  if (ac?.state === 'closed') {
    resetContext()
    if (shouldRun()) enable()
    return
  }
  if (!ac) return
  if (pauseTimer) {
    clearTimeout(pauseTimer)
    pauseTimer = 0
  }
  syncMaster(isHidden())
  if (shouldRun()) {
    if (ac.state !== 'running') {
      resumeContext(true)
      if (!wasAudible) scheduleForegroundRecovery()
    } else if (!wasAudible) {
      scheduleForegroundRecovery()
    }
  } else if (isHidden() || bgPaused) {
    suspendContext()
  } else {
    pauseTimer = setTimeout(() => {
      pauseTimer = 0
      if (shouldRun() || !ac) return
      suspendContext()
    }, 175) as unknown as number
  }
}

export function setVolume(value: number) {
  volume = clamp(value)
  writeStorage('92.volume', String(volume))
  quiet(paused)
}

export function toggle() {
  sound = !sound
  writeStorage('92.sound', sound ? 'on' : 'off')
  enable()
}

export function scene(next: Scene) {
  if (next === mode) return
  if (next === 'walkout' || (next === 'lineup' && mode !== 'walkout')) {
    entranceTime = 0
  }
  if (next === 'menu' || next === 'walkout' || next === 'summary') {
    // Half-time and full-time whistles include delayed blasts.
    if (next !== 'summary') {
      for (const v of hits) stop(v, 0.36)
      reaction = undefined
      reactionKind = undefined
      reactionAt = -Infinity
      lastPlay.clear()
    }
    lastGoal = -Infinity
    lastPassAt = -Infinity
    passChain = 0
    pressure = pan = momentum = 0
    if (ac && ac.state === 'running') fade(bedBus.gain, 1, 0.2)
  }
  if (next === 'goal' && ac) {
    momentum = 1
    momentumAt = ac.currentTime
  }
  mode = next
  if (sound && (next === 'menu' || next === 'summary')) load('menu')
  if (next === 'walkout' || next === 'match') prepareMatch(next === 'walkout')
  mix()
  if (next === 'goal') cheer('goal', 0.86)
  if (next === 'foul') cheer('groan', 0.62)
}

export function intensity(amount: number, x = 0) {
  pan = clampPan(x)
  const next = clamp(amount)
  const changed = Math.abs(next - pressure) >= 0.015 || (next !== pressure && (next === 0 || next === 1))
  if (changed) pressure = next
  if (mode !== 'match' && mode !== 'replay') return
  const energy = matchEnergy()
  if (!changed && Math.abs(energy - lastEnergy) < 0.018 && !(energy === 0 && lastEnergy !== 0)) {
    return
  }
  mix()
}

function minRetriggerGap(name: Effect): number {
  switch (name) {
    case 'touch':
      return 0.045
    case 'pass':
      return 0.04
    case 'kick':
      return 0.045
    case 'impact':
      return 0.045
    case 'slide':
      return 0.08
    case 'post':
      return 0.06
    case 'whistle':
      return 0.08
    default:
      return 0.06
  }
}

function variedRate(name: Effect, center = 1, spread = 0.09): number {
  const prev = lastJitter.get(name) ?? 0
  let offset = (Math.random() - 0.5) * spread
  // Avoid repeating nearly identical pitch on consecutive dribble/pass triggers.
  if (Math.abs(offset - prev) < spread * 0.26) {
    offset = prev > 0 ? -Math.abs(offset) - spread * 0.18 : Math.abs(offset) + spread * 0.18
  }
  offset = Math.max(-spread * 0.6, Math.min(spread * 0.6, offset))
  lastJitter.set(name, offset)
  return Math.max(0.5, center + offset)
}

function play(
  name: Effect,
  level: number,
  rate = 1,
  side = pan,
  delay = 0,
  duration?: number,
  busKind: BusKind = 'field',
  priority = 2,
  bypassCooldown = false,
): Voice | undefined {
  if (!ac || ac.state !== 'running' || !shouldRun()) return
  const start = ac.currentTime + Math.max(0, delay)
  if (!bypassCooldown) {
    const prev = lastPlay.get(name)
    if (prev !== undefined && start - prev < minRetriggerGap(name)) return
  }
  if (hits.size >= MAX_HITS && !evictVoice(priority)) return
  const buffer =
    samples.get(name) ??
    (name === 'goal' || name === 'groan'
      ? samples.get('surge')
      : name === 'pass' || name === 'touch'
        ? samples.get('kick')
        : undefined)
  if (!buffer) return
  if (!bypassCooldown) lastPlay.set(name, start)

  const inReplay = mode === 'replay'
  const slowPitch = inReplay && (busKind === 'field' || busKind === 'turf')
  const gainScale =
    inReplay && busKind === 'reaction'
      ? 0.56
      : slowPitch
        ? 0.78
        : 1
  const finalRate = slowPitch ? rate * 0.86 : rate
  const finalLevel = Math.min(1, Math.max(0, level * gainScale))
  if (finalLevel <= 0.001) return

  const v = voice(buffer, finalLevel, finalRate, side, busKind, priority, start)
  hits.add(v)
  v.source.start(start)
  if (duration && duration > 0.02) {
    const fadeTail = Math.min(0.04, duration * 0.35)
    v.gain.gain.setTargetAtTime(0, start + duration - fadeTail, fadeTail / 5)
    v.gain.gain.setValueAtTime(0, start + duration)
    v.source.stop(start + duration + 0.008)
  }
  return v
}

let reaction: Voice | undefined
let reactionKind: 'goal' | 'groan' | 'surge' | undefined
let reactionAt = -Infinity
let lastGoal = -Infinity

function cheer(name: 'goal' | 'groan' | 'surge', level: number) {
  if (!ac || ac.state !== 'running' || !shouldRun()) return
  const now = ac.currentTime
  if (now - lastGoal < 1.5) return
  // Keep minor surges from cutting off a fresh goal eruption.
  if (name === 'surge' && reactionKind === 'goal' && reaction && hits.has(reaction) && now - reactionAt < 3.8) {
    return
  }
  const priority = name === 'goal' ? 4 : name === 'groan' ? 3 : 2
  const v = play(name, level, variedRate(name, 1, 0.06), 0, 0, undefined, 'reaction', priority, true)
  if (!v) return
  if (name === 'goal') lastGoal = now
  if (reaction && hits.has(reaction)) stop(reaction, 0.52)
  reaction = v
  reactionKind = name
  reactionAt = now
  // Gently dip looping crowd beds so the stadium reaction stays clear and un-compressed.
  if (name === 'goal') duckBeds(0.7, 2.2, 1.35)
  else if (name === 'groan') duckBeds(0.78, 1.15, 0.9)
  else duckBeds(0.85, 0.75, 0.75)
}

export function kick(speed = 27) {
  const power = clamp((speed - 8) / 26)
  const rate = variedRate('kick', 1.07 - power * 0.13, 0.09)
  const played = play('kick', 0.56 + power * 0.32, rate, pan, 0, undefined, 'field', 3)
  if (!played) return
  if (power > 0.58) {
    // Low-end pitch-mic thump underneath cleanly struck power shots.
    play(
      'impact',
      0.16 + (power - 0.58) * 0.28,
      variedRate('impact', 0.72, 0.06),
      pan,
      0.004,
      undefined,
      'field',
      2,
      true,
    )
  }
  if (mode === 'match') boostMomentum(0.08 + power * 0.16, 0.92)
}

export function pass(speed = 16) {
  const effort = clamp((speed - 4) / 20)
  const rate = variedRate('pass', 1.06 - effort * 0.13, 0.09)
  const played = play('pass', 0.34 + effort * 0.38, rate, pan, 0, undefined, 'field', 2)
  if (!played) return
  if (ac && mode === 'match') {
    const now = ac.currentTime
    passChain = now - lastPassAt < 1.65 ? Math.min(5, passChain + 1) : 1
    lastPassAt = now
    boostMomentum(0.035 + effort * 0.035 + passChain * 0.012, 0.52)
  }
}

export function touch() {
  strideSide = -strideSide
  const crowdQuiet = mode === 'goal' ? 0.72 : 1
  const level = (strideSide > 0 ? 0.29 : 0.24) * crowdQuiet
  const side = clampPan(pan + strideSide * 0.035)
  play('touch', level, variedRate('touch', strideSide > 0 ? 1.02 : 0.96, 0.12), side, 0, undefined, 'turf', 1)
}

export function slide() {
  const played = play('slide', 0.52, variedRate('slide', 0.85, 0.1), pan, 0, undefined, 'turf', 2)
  if (!played) return
  play('touch', 0.16, variedRate('touch', 0.82, 0.08), pan, 0, undefined, 'turf', 1, true)
  if (mode === 'match') boostMomentum(0.09, 0.75)
}

export function impact() {
  const played = play('impact', 0.84, variedRate('impact', 0.85, 0.1), pan, 0, undefined, 'field', 2)
  if (played) {
    play('touch', 0.22, variedRate('touch', 0.8, 0.08), pan, 0.008, undefined, 'turf', 1, true)
  }
  if (mode !== 'foul' && mode !== 'replay') cheer('surge', 0.31)
}

export function save() {
  play('impact', 0.78, variedRate('impact', 1.15, 0.07), pan, 0, undefined, 'field', 3)
  play('touch', 0.2, variedRate('touch', 1.28, 0.08), pan, 0.006, undefined, 'turf', 1, true)
  play('pass', 0.42, variedRate('pass', 0.87, 0.07), clampPan(pan * 0.92), 0.028, undefined, 'field', 2, true)
  if (mode === 'match') boostMomentum(0.26, 0.96)
  cheer('surge', 0.55 + pressure * 0.14)
}

export function outcome(goal: boolean, post: boolean) {
  if (post) {
    play('pass', 0.48, variedRate('pass', 0.93, 0.06), pan, 0, undefined, 'field', 3, true)
    play('post', 0.68, variedRate('post', 0.82, 0.05), pan, 0.004, undefined, 'field', 3)
    // Subtle secondary harmonic bloom for hollow aluminum frame resonance.
    play(
      'post',
      0.18,
      variedRate('post', 1.21, 0.04),
      clampPan(-pan * 0.25),
      0.018,
      undefined,
      'field',
      2,
      true,
    )
    if (!goal && mode === 'match') boostMomentum(0.22, 0.92)
  }
  if (goal) {
    if (ac) {
      momentum = 1
      momentumAt = ac.currentTime
      if (mode === 'match') mix()
    }
    cheer('goal', 0.86)
  } else {
    cheer('groan', post ? 0.68 : 0.43 + pressure * 0.16)
    if (!post) decayMomentum(0.38)
  }
}

export function card() {
  if (mode === 'foul' || mode === 'match') boostMomentum(0.28, 0.9)
  cheer('surge', 0.74)
}

export function whistle(count = 1) {
  const blasts = Math.max(0, Math.min(4, Math.floor(count)))
  if (!blasts) return
  if (blasts > 1) duckBeds(0.84, 0.55, 0.45)
  for (let i = 0; i < blasts; i++) {
    const last = i === blasts - 1
    const delay = blasts === 3 && last ? 0.62 : i * (blasts === 3 ? 0.28 : 0.31)
    const level = last ? (blasts > 1 ? 0.23 : 0.21) : 0.19
    const rate = last ? (blasts === 3 ? 0.91 : blasts === 2 ? 0.94 : 0.98) : 1.05
    const duration = last ? undefined : blasts === 3 ? 0.19 : 0.21
    play('whistle', level, variedRate('whistle', rate, 0.025), 0, delay, duration, 'whistle', 4)
  }
}

export function select(confirm = false) {
  if (!sound) return
  if (!ac || ac.state === 'closed') enable()
  else if (shouldRun() && ac.state !== 'running') resumeContext(true)
  play(
    'touch',
    confirm ? 0.28 : 0.17,
    variedRate('touch', confirm ? 1.2 : 1.66, 0.04),
    0,
    0,
    undefined,
    'ui',
    2,
    true,
  )
  if (confirm) {
    play('impact', 0.22, variedRate('impact', 1.34, 0.04), 0, 0.055, undefined, 'ui', 2, true)
  }
}

export type Scene = 'menu' | 'walkout' | 'lineup' | 'match' | 'goal' | 'replay' | 'foul' | 'summary'
import type { Weather } from './weather'

type Bed = 'menu' | 'entrance' | 'halftime' | 'stands' | 'pressure' | 'rain' | 'wind'
/** Where the match is played: a dirt pitch under open sky or the enclosed night stadium. */
export type Ground = 'skardu' | 'night'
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
  'volley',
  'mesh',
  'clash',
  'applause',
  'turf1',
  'turf2',
  'turf3',
  'instep', 'sidefoot', 'laces', 'palm', 'trap', 'stud',
  'end-roar', 'end-gasp', 'end-clap', 'end-sigh', 'end-lift',
] as const
// Only fetched when the ground is dirt.
const soilEffects = ['dirtslide', 'dirtbounce', 'soil1', 'soil2', 'soil3'] as const
// Short calls on the pitch, separate from broadcast commentary.
const calls = {
  ball: ['call-ball-1', 'call-ball-2', 'call-feet'],
  behind: ['call-behind', 'call-back'],
  time: ['call-time'],
  keeper: ['call-keeper', 'call-mine'],
  away: ['call-away'],
  push: ['call-push'],
  effort: ['call-grunt', 'call-breath'],
} as const
export type Call = keyof typeof calls
type CallClip = (typeof calls)[Call][number]
const recorded = Object.values(calls).flat()
const cues = ['sting', 'victory', 'defeat', 'trophy'] as const
export type Cue = (typeof cues)[number]
type SynthEffect = 'net' | 'crunch1' | 'crunch2' | 'crunch3' | 'thunderNear' | 'thunderFar'
type Effect = (typeof effects)[number] | (typeof soilEffects)[number] | Cue | SynthEffect | CallClip
type CooldownKey = Effect | 'header' | 'save'
type Clip = Bed | Effect
type BusKind = 'music' | 'bed' | 'reaction' | 'field' | 'turf' | 'whistle' | 'ui' | 'speech'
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
// Our own loops carry this much of their other end on each side, so the loop
// points sit clear of the silence an MP3 encoder adds. See tools/audio/valley.py.
const LOOP_PAD = 0.25
// Skardu has its own crowd: open air, whistles and claps, with drums on the terrace.
let place: Ground = 'night'
let raining = false
let sky: Weather = 'sunny'
const openAir: Partial<Record<Ground, Partial<Record<Clip, string>>>> = {
  skardu: { stands: 'terrace', pressure: 'dhol', goal: 'terrace-goal', groan: 'terrace-ooh', surge: 'terrace-rise' },
}
const padded = new Set(['menu', 'halftime', 'terrace', 'dhol'])
const musicFiles = new Set<string>(['menu', 'entrance', 'halftime', ...cues])
const fileOf = (name: Clip) => openAir[place]?.[name] ?? name
const mobileAudio =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(any-pointer: coarse)').matches ||
    (typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)))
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
const savedMusic = readStorage('92.musicVolume')
export let musicVolume = savedMusic?.trim() && Number.isFinite(+savedMusic) ? clamp(+savedMusic) : .55
export let musicInPlay = readStorage('92.musicInPlay') !== 'off'

const storedSpeech = Number(readStorage('92.commentaryVolume') ?? NaN)
export let commentary = readStorage('92.commentary') !== 'off'
export let commentaryVolume = Number.isFinite(storedSpeech) ? clamp(storedSpeech) : 0.85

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
let reverbOut: AudioNode | undefined
let reverbConnected = false
let uiBus: GainNode
let speechBus: GainNode
// Everything the commentators talk over passes through one of these.
let crowdDuck: GainNode
let musicDuck: GainNode
let echoSend: GainNode | undefined

let mode: Scene = 'menu'
let paused = false
let bgPaused = false
let pressure = 0
let lateDrama = 0
let momentum = 0
let momentumAt = 0
let pan = 0
let entranceStart = 0
let entranceTime = 0
let pauseTimer = 0
let retryTimer = 0
let watchdogTimer = 0
let postGroanTimer = 0
let stalledRetried = false
let unlocked = false
let wantMatch = false
let wantCeremony = false
let lastPassAt = -Infinity
let passChain = 0
let lastBounce = -Infinity
let lastScuff = -Infinity
let lastNearMiss = -Infinity
let strideSide = 1
let lastCrowdCutoff = -1
let lastPitchCutoff = -1
let lastFieldSend = -1
let lastTurfSend = -1
let lastWhistleSend = -1
let lastEnergy = -1
let lastDrama = -1

const samples = new Map<Clip, AudioBuffer>()
const loading = new Set<Clip>()
const failedAt = new Map<Clip, number>()
const beds = new Map<Bed, Voice>()
const bedTargets = new Map<Bed, number>()
const bedRates = new Map<Bed, number>()
const hits = new Set<Voice>()
const lastPlay = new Map<CooldownKey, number>()
const lastJitter = new Map<Effect, number>()
const onsets = new WeakMap<AudioBuffer, number>()
const sceneListeners = new Set<(next: Scene) => void>()
let cueVoice: Voice | undefined
let cueUntil = 0
let cueTimer = 0
let wantCue: Cue | undefined
let riseArmed = true
let riseAt = -Infinity
// When each of the two men who can be heard running last put a foot down.
const lastSteps = [-Infinity, -Infinity]
let stepTurn = 0
const tracks: readonly Bed[] = ['menu', 'entrance', 'halftime', 'stands', 'pressure', 'rain', 'wind']

const isHidden = () => typeof document !== 'undefined' && !!document.hidden
const shouldRun = () => sound && volume > 0.001 && !paused && !bgPaused && !isHidden()
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function cancelPostGroan() {
  if (postGroanTimer) {
    clearTimeout(postGroanTimer)
    postGroanTimer = 0
  }
}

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
  cancelPostGroan()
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
  // A kick has to be heard when it is seen. Only the slowest phones keep a longer buffer against crackle.
  const slow = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 8) <= 4
  try {
    return new Ctor({ latencyHint: mobileAudio && !slow ? 'interactive' : 'balanced' })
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

// Pre-baked 0.24s stereo nylon-mesh net thwack/ripple buffer (zero runtime DSP cost).
// Combines a tight cord-impact thump with a bandpass-filtered billowing mesh swish.
function createNetBuffer(context: AudioContext): AudioBuffer {
  const sr = context.sampleRate
  const duration = 0.24
  const length = Math.max(1, Math.floor(sr * duration))
  const buf = context.createBuffer(2, length, sr)
  const fadeTailStart = duration - 0.028
  let peak = 0
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch)
    let seed = ch === 0 ? 0x517cc1b7 : 0x9e3779b9
    const nextNoise = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      return seed / 2147483648 - 1
    }
    let lp1 = 0
    let lp2 = 0
    let hp1 = 0
    let hp2 = 0
    let phase = ch * 0.18
    for (let i = 0; i < length; i++) {
      const t = i / sr
      const n = nextNoise()
      // Crisp cord thwack on impact (0..45 ms) + taut nylon snap.
      const freq = 152 - 52 * Math.min(1, t / 0.04)
      phase += (2 * Math.PI * freq) / sr
      const thumpEnv = Math.exp(-t * 78)
      const thump = Math.sin(phase) * thumpEnv * 0.42
      const snap = n * Math.exp(-t * 165) * 0.55

      // Bandpass-filtered mesh swish sweeping from bright taut snap to softer billow.
      const meshAttack = Math.min(1, t / 0.011)
      const flutter = 0.84 + 0.16 * Math.sin(2 * Math.PI * (27 + ch * 3.5) * t + ch * 1.1)
      const meshEnv = meshAttack * Math.exp(-t * 13.5) * flutter
      const hiCut = 2650 - 1450 * Math.min(1, t / duration)
      const loCut = 620 + 260 * Math.min(1, t / duration)
      const lpA = 1 - Math.exp((-2 * Math.PI * hiCut) / sr)
      const hpA = 1 - Math.exp((-2 * Math.PI * loCut) / sr)
      lp1 += lpA * (n - lp1)
      lp2 += lpA * (lp1 - lp2)
      hp1 += hpA * (lp2 - hp1)
      hp2 += hpA * (hp1 - hp2)
      const band = lp2 - hp2

      const fadeOut = t > fadeTailStart ? Math.max(0, (duration - t) / 0.028) : 1
      const sample = (thump + snap * 0.45 + band * meshEnv * 2.15) * fadeOut
      data[i] = sample
      const abs = Math.abs(sample)
      if (abs > peak) peak = abs
    }
  }
  if (peak > 0.0001) {
    const scale = 0.88 / peak
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch)
      for (let i = 0; i < length; i++) data[i] *= scale
    }
  }
  return buf
}

// Three seconds of steady rain, made here so it costs no download: a soft wash of
// noise with single drops tapping over it. The last stretch fades into the first, so it loops cleanly.
function createRainBuffer(context: AudioContext): AudioBuffer {
  const sr = context.sampleRate
  const length = Math.floor(sr * 3)
  const seam = Math.floor(sr * 0.25)
  const buf = context.createBuffer(2, length, sr)
  const hiCut = 1 - Math.exp((-2 * Math.PI * 5200) / sr)
  const loCut = 1 - Math.exp((-2 * Math.PI * 420) / sr)
  const swell = (2 * Math.PI) / length
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch)
    let seed = ch === 0 ? 0x2545f491 : 0x6c078965
    const nextNoise = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      return seed / 2147483648 - 1
    }
    let lp = 0
    let hp = 0
    let drop = 0
    let tone = 0
    let phase = 0
    for (let i = 0; i < length + seam; i++) {
      const n = nextNoise()
      lp += hiCut * (n - lp)
      hp += loCut * (lp - hp)
      // About ninety drops a second land close enough to hear by themselves.
      if (nextNoise() > 1 - 180 / sr) {
        drop = 0.12 + 0.3 * Math.abs(nextNoise())
        tone = (2 * Math.PI * (1500 + 1700 * Math.abs(nextNoise()))) / sr
        phase = 0
      }
      phase += tone
      drop *= 0.9955
      const wash = (lp - hp) * (0.62 + 0.07 * Math.sin(i * swell * 2 + ch * 1.3))
      const sample = wash + drop * (0.6 * Math.sin(phase) + 0.4 * n) * 0.42
      if (i < length) data[i] = sample
      else {
        const k = (i - length) / seam
        data[i - length] = data[i - length] * Math.sqrt(k) + sample * Math.sqrt(1 - k)
      }
    }
  }
  return buf
}

const roll = (seed: number) => () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2147483648 - 1

// Six seconds of light wind: low noise whose tone rises and falls, looped like the rain.
function createWindBuffer(context: AudioContext): AudioBuffer {
  const sr = 22050, length = sr * 6, seam = sr
  const buf = context.createBuffer(2, length, sr)
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch), next = roll(ch ? 0x51ed270b : 0x1f123bb5)
    let a = 0, b = 0, low = 0
    for (let i = 0; i < length + seam; i++) {
      const turn = (2 * Math.PI * i) / length
      const gust = 0.5 + 0.3 * Math.sin(turn + ch * 0.6) + 0.2 * Math.sin(turn * 3 + 1.3 + ch)
      const cut = 0.018 + 0.055 * gust
      a += cut * (next() - a)
      b += cut * (a - b)
      low += 0.004 * (b - low)
      const sample = (b - low) * (2.2 + 3.4 * gust)
      if (i < length) data[i] = sample
      else {
        const k = (i - length) / seam
        data[i - length] = data[i - length] * Math.sqrt(k) + sample * Math.sqrt(1 - k)
      }
    }
  }
  return buf
}

// A boot in fresh snow: many tiny grains giving way, squeezed into a tenth of a second.
function createCrunchBuffer(context: AudioContext, seed: number): AudioBuffer {
  const sr = context.sampleRate, length = Math.floor(sr * 0.19)
  const buf = context.createBuffer(1, length, sr), data = buf.getChannelData(0), next = roll(seed)
  let low = 0, high = 0, grain = 0
  for (let i = 0; i < length; i++) {
    const t = i / sr
    if (next() > 1 - 1500 / sr) grain = 0.35 + 0.65 * Math.abs(next())
    grain *= 0.993
    const n = next()
    low += 0.34 * (n * grain - low)
    high += 0.06 * (low - high)
    data[i] = (low - high) * 1.5 * Math.min(1, t / 0.012) * Math.exp(-t / 0.055)
  }
  return buf
}

// Thunder. A near strike cracks, tears and then rolls; a far one is only the roll,
// arriving in slow waves with the top worn off by the distance.
function createThunderBuffer(context: AudioContext, near: boolean): AudioBuffer {
  const sr = 22050, length = Math.floor(sr * (near ? 5 : 7.5))
  const buf = context.createBuffer(1, length, sr), data = buf.getChannelData(0), next = roll(near ? 0x3c6ef372 : 0x7f4a7c15)
  let a = 0, b = 0, c = 0, top = 0
  for (let i = 0; i < length; i++) {
    const t = i / sr, n = next()
    // The roll gets duller as its echoes come from further away.
    const cut = (near ? 0.055 : 0.026) * Math.exp(-t * 0.28) + 0.010
    a += cut * (n - a)
    b += cut * (a - b)
    c += 0.0022 * (b - c)
    const waves = 0.55 + 0.3 * Math.sin(t * 3.1 + 0.6) * Math.sin(t * 1.27) + 0.25 * Math.sin(t * 7.3) * Math.exp(-t * 0.5)
    const body = Math.min(1, t / (near ? 0.05 : 0.9)) * Math.exp(-t / (near ? 1.35 : 2.3))
    let sample = (b - c) * (near ? 9 : 15) * waves * body
    if (near) {
      top += 0.5 * (n - top)
      const tear = Math.exp(-t / 0.05) + 0.5 * Math.exp(-Math.abs(t - 0.13) / 0.03) + 0.35 * Math.exp(-Math.abs(t - 0.27) / 0.05)
      sample += top * tear * 0.55
    }
    data[i] = Math.tanh(sample * 1.2) * Math.min(1, (length - i) / (sr * 0.4))
  }
  return buf
}

function buildGraph(context: AudioContext) {
  master = context.createGain()
  master.gain.value = 0
  mixBus = context.createGain()
  musicBus = context.createGain()
  musicBus.gain.value = musicVolume
  bedBus = context.createGain()
  reactionBus = context.createGain()
  fieldBus = context.createGain()
  turfBus = context.createGain()
  whistleBus = context.createGain()
  uiBus = context.createGain()
  speechBus = context.createGain()
  speechBus.gain.value = commentary ? commentaryVolume : 0
  crowdDuck = context.createGain()
  musicDuck = context.createGain()

  musicBus.connect(musicDuck).connect(mixBus)
  uiBus.connect(mixBus)
  speechBus.connect(mixBus)
  crowdDuck.connect(mixBus)

  if (typeof context.createBiquadFilter === 'function') {
    crowdTone = context.createBiquadFilter()
    crowdTone.type = 'lowpass'
    crowdTone.frequency.value = 14000
    crowdTone.Q.value = 0.55
    bedBus.connect(crowdTone)
    reactionBus.connect(crowdTone)
    crowdTone.connect(crowdDuck)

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
    bedBus.connect(crowdDuck)
    reactionBus.connect(crowdDuck)
    fieldBus.connect(mixBus)
    turfBus.connect(mixBus)
    whistleBus.connect(mixBus)
  }

  // The whistle and the roar come back off the mountains a moment later.
  echoSend = undefined
  if (typeof context.createDelay === 'function' && typeof context.createBiquadFilter === 'function') {
    echoSend = context.createGain()
    echoSend.gain.value = place === 'skardu' ? 0.15 : 0
    const far = context.createDelay(1)
    far.delayTime.value = 0.71
    const air = context.createBiquadFilter()
    air.type = 'lowpass'
    air.frequency.value = 1500
    whistleBus.connect(echoSend)
    reactionBus.connect(echoSend)
    echoSend.connect(far).connect(air).connect(crowdDuck)
  }

  fieldSend = turfSend = whistleSend = undefined
  reverbOut = undefined
  reverbConnected = false
  // Skip stereo FFT ConvolverNode on mobile to avoid continuous audio-thread CPU load;
  // dry pitch/whistle paths already run through pitchTone/whistleTone into mixBus.
  if (!mobileAudio && typeof context.createConvolver === 'function') {
    try {
      const room = context.createConvolver()
      room.normalize = true
      room.buffer = createStadiumIR(context)
      fieldSend = context.createGain()
      turfSend = context.createGain()
      whistleSend = context.createGain()
      const active = mode !== 'menu'
      fieldSend.gain.value = active ? (mode === 'replay' ? 0.32 : 0.18) : 0
      turfSend.gain.value = active ? (mode === 'replay' ? 0.1 : 0.06) : 0
      whistleSend.gain.value = active ? 0.34 : 0
      fieldBus.connect(fieldSend).connect(room)
      turfBus.connect(turfSend).connect(room)
      ;(whistleTone ?? whistleBus).connect(whistleSend).connect(room)
      if (typeof context.createBiquadFilter === 'function') {
        const roomTone = context.createBiquadFilter()
        roomTone.type = 'lowpass'
        roomTone.frequency.value = 3000
        roomTone.Q.value = 0.55
        room.connect(roomTone)
        reverbOut = roomTone
      } else {
        reverbOut = room
      }
      if (active) {
        reverbOut.connect(mixBus)
        reverbConnected = true
      }
    } catch {
      fieldSend = turfSend = whistleSend = undefined
      reverbOut = undefined
      reverbConnected = false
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
  lastWhistleSend = -1
  lastEnergy = -1
  lastDrama = -1
  if (typeof context.createBuffer === 'function') {
    try {
      samples.set('net', createNetBuffer(context))
    } catch {
      // Ignore synthetic net buffer failure on restricted contexts.
    }
  }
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
    case 'speech':
      return speechBus
  }
}

function cleanupVoice(v: Voice) {
  hits.delete(v)
  if (cueVoice === v) cueVoice = undefined
  if (v.bed && beds.get(v.bed) === v) {
    beds.delete(v.bed)
    bedTargets.delete(v.bed)
    bedRates.delete(v.bed)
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
  bedRates.clear()
  hits.clear()
  samples.clear()
  loading.clear()
  failedAt.clear()
  lastPlay.clear()
  reverbOut = undefined
  reverbConnected = false
  fieldSend = turfSend = whistleSend = undefined
  crowdTone = pitchTone = whistleTone = undefined
  lastCrowdCutoff = -1
  lastPitchCutoff = -1
  lastFieldSend = -1
  lastTurfSend = -1
  lastWhistleSend = -1
  lastEnergy = -1
  lastDrama = -1
  lateDrama = 0
  echoSend = undefined
  cueVoice = undefined
  cueUntil = 0
  talking = undefined
  reaction = undefined
  reactionKind = undefined
  reactionAt = -Infinity
  lastGoal = -Infinity
  lastPassAt = -Infinity
  passChain = 0
  lastBounce = -Infinity
  lastScuff = -Infinity
  lastNearMiss = -Infinity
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

const assetBase =
  typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/'

// A boot has to be heard the moment it meets the ball, so skip any encoder silence.
function findOnset(buffer: AudioBuffer): number {
  const data = buffer.getChannelData(0)
  const end = Math.min(data.length, Math.floor(buffer.sampleRate * 0.12))
  for (let i = 0; i < end; i++)
    if (data[i] > 0.02 || data[i] < -0.02) return Math.max(0, i / buffer.sampleRate - 0.001)
  return 0
}

function load(name: Clip) {
  if (name === 'net' || name === 'rain') return
  if (!musicVolume && musicFiles.has(name)) return
  if (!ac || ac.state === 'closed' || samples.has(name) || loading.has(name)) return
  const failed = failedAt.get(name)
  if (failed !== undefined && nowMs() - failed < RETRY_COOLDOWN_MS) return
  loading.add(name)
  const context = ac
  const file = fileOf(name)
  fetch(assetBase + (musicFiles.has(file) ? 'music/' : 'audio/') + file + '.mp3')
    .then((response) => {
      if (!response.ok) throw Error(response.statusText)
      return response.arrayBuffer()
    })
    .then((bytes) => decode(context, bytes))
    .then((buffer) => {
      // The ground can change while its crowd is still on the way.
      if (ac !== context || fileOf(name) !== file) return
      failedAt.delete(name)
      samples.set(name, buffer)
      if (tracks.includes(name as Bed)) mix()
      else {
        onsets.set(buffer, findOnset(buffer))
        if (name === wantCue) cue(name)
      }
    })
    // Missing or interrupted clips are isolated and retried after cooldown on later gestures.
    .catch(() => {
      if (ac === context && fileOf(name) === file) failedAt.set(name, nowMs())
    })
    .finally(() => {
      if (ac === context && fileOf(name) === file) loading.delete(name)
    })
}

function ensureSceneAssets() {
  if (!sound || volume <= 0.001 || !ac || ac.state === 'closed') return
  if (mode === 'menu' || mode === 'summary') {
    load(mode === 'menu' ? 'menu' : 'halftime')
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
  if (!musicVolume && musicFiles.has(name)) return undefined
  // Keep a single source running through stoppages. The music can recede
  // without starting from bar one after every replay or decision.
  if (name === 'menu' && musicInPlay) {
    if (sceneMode === 'match') return .27 - .14 * energy
    if (sceneMode === 'goal' || sceneMode === 'foul' || sceneMode === 'replay') return .045
  }
  if (name === 'rain') {
    if (!raining || sceneMode === 'menu' || sceneMode === 'summary') return undefined
    // It drums on the stadium roofs and falls softer on open ground.
    return (place === 'night' ? 0.34 : 0.28) * (sceneMode === 'goal' || sceneMode === 'replay' ? 0.7 : 1)
  }
  if (name === 'wind') {
    if (sky !== 'snow' || sceneMode === 'menu' || sceneMode === 'summary') return undefined
    return (place === 'night' ? 0.2 : 0.3) * (sceneMode === 'goal' ? 0.5 : 1)
  }
  if (name === 'pressure' && place === 'skardu') {
    // The drummers rest in midfield, join in as the attack builds and let go after a goal.
    if (sceneMode === 'goal') return homeGoal ? 0.46 : 0.06
    if (sceneMode === 'match') return clamp((energy - 0.14) / 0.6) * 0.43 + lateDrama * 0.12
    if (sceneMode === 'replay') return 0.12
    return sceneMode === 'foul' ? 0 : undefined
  }
  switch (sceneMode) {
    case 'menu':
      if (name === 'menu') return 0.56
      if (name === 'stands') return samples.has('menu') ? undefined : 0.16
      return undefined
    case 'summary':
      if (name === 'halftime') return ac && ac.currentTime < cueUntil ? 0 : 0.5
      if (name === 'stands') return 0.13
      return undefined
    case 'walkout':
      if (name === 'entrance') return 0.55
      if (name === 'stands') return 0.24
      if (name === 'pressure') return 0.18
      return undefined
    case 'lineup':
      if (name === 'entrance') return 0.52
      if (name === 'stands') return 0.24
      return undefined
    case 'match':
      if (name === 'stands') return 0.35 + energy * 0.17 + lateDrama * 0.07
      if (name === 'pressure')
        return Math.pow(energy, 1.12) * 0.44 + lateDrama * (0.08 + energy * 0.06)
      return undefined
    case 'foul':
      if (name === 'stands') return 0.42
      if (name === 'pressure') return 0.3
      return undefined
    case 'goal':
      if (name === 'stands') return homeGoal ? 0.48 : 0.3
      if (name === 'pressure') return homeGoal ? 0.4 : 0.12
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
                : Math.min(18000, 10500 + energy * 6000 + lateDrama * 1500)
  // Fresh snow swallows the top of every sound.
  const heard = sky === 'snow' && mode !== 'menu' ? crowdCutoff * 0.42 : crowdCutoff
  if (crowdTone && Math.abs(heard - lastCrowdCutoff) >= 120) {
    lastCrowdCutoff = heard
    fade(crowdTone.frequency, heard, mode === 'replay' ? 0.18 : 0.26)
  }

  const pitchCutoff = mode === 'replay' ? 6200 : 14500
  if (pitchTone && Math.abs(pitchCutoff - lastPitchCutoff) >= 120) {
    lastPitchCutoff = pitchCutoff
    fade(pitchTone.frequency, pitchCutoff, 0.16)
  }

  const wantReverb = mode !== 'menu'
  if (reverbOut) {
    if (wantReverb && !reverbConnected) {
      try {
        reverbOut.connect(mixBus)
        reverbConnected = true
      } catch {}
    } else if (!wantReverb && reverbConnected) {
      try {
        reverbOut.disconnect(mixBus)
      } catch {}
      reverbConnected = false
    }
  }

  // Under open sky there are no stands to answer the ball.
  const walls = place === 'night' ? 1 : 0.25
  const targetFieldSend = !wantReverb ? 0 : walls * (mode === 'replay' ? 0.32 : 0.18)
  if (fieldSend && Math.abs(targetFieldSend - lastFieldSend) >= 0.01) {
    lastFieldSend = targetFieldSend
    fade(fieldSend.gain, targetFieldSend, 0.18)
  }

  const targetTurfSend = !wantReverb ? 0 : walls * (mode === 'replay' ? 0.1 : 0.06)
  if (turfSend && Math.abs(targetTurfSend - lastTurfSend) >= 0.005) {
    lastTurfSend = targetTurfSend
    fade(turfSend.gain, targetTurfSend, 0.18)
  }

  const targetWhistleSend = !wantReverb ? 0 : 0.34 * walls
  if (whistleSend && Math.abs(targetWhistleSend - lastWhistleSend) >= 0.01) {
    lastWhistleSend = targetWhistleSend
    fade(whistleSend.gain, targetWhistleSend, 0.18)
  }
}

function mix() {
  if (!ac || ac.state === 'closed') return
  const energy = matchEnergy()
  lastEnergy = energy
  lastDrama = lateDrama
  updateAcoustics(energy)
  const running = ac.state === 'running'

  for (let i = 0; i < tracks.length; i++) {
    const name = tracks[i]
    const level = bedLevel(mode, name, energy)
    let v = beds.get(name)
    if (level === undefined) {
      if (v) {
        stop(v, name === 'entrance' ? 0.6 : name === 'menu' || name === 'halftime' ? 0.5 : 0.85)
        beds.delete(name)
        bedTargets.delete(name)
        bedRates.delete(name)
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
            : name === 'halftime' || name === 'menu'
              ? LOOP_PAD
              : 0
      if (offset >= buffer.duration) continue
      if (name === 'entrance') entranceStart = ac.currentTime - offset
      const busKind: BusKind = name === 'menu' || name === 'entrance' || name === 'halftime' ? 'music' : 'bed'
      const rate =
        name === 'pressure' && !mobileAudio ? 0.985 + energy * 0.035 + lateDrama * 0.012 : 1
      v = voice(buffer, 0, rate, 0, busKind, 4, ac.currentTime, name)
      v.source.loop = name !== 'entrance'
      if (padded.has(fileOf(name))) {
        v.source.loopStart = LOOP_PAD
        v.source.loopEnd = buffer.duration - LOOP_PAD
      }
      v.source.start(0, offset)
      beds.set(name, v)
      bedTargets.set(name, -1)
      bedRates.set(name, rate)
    }
    const prevTarget = bedTargets.get(name) ?? -1
    if (Math.abs(level - prevTarget) >= 0.004 || (level === 0 && prevTarget !== 0)) {
      bedTargets.set(name, level)
      fade(v.gain.gain, level, name === 'pressure' ? 0.36 : name === 'entrance' ? 0.025 : 0.22)
    }
    if (name === 'pressure' && running && !mobileAudio) {
      const targetRate = 0.985 + energy * 0.035 + lateDrama * 0.012
      const prevRate = bedRates.get(name) ?? 1
      if (Math.abs(targetRate - prevRate) > 0.004) {
        bedRates.set(name, targetRate)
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
  bedRates.delete('entrance')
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
  if ((!sound || volume <= 0.001) && !ac) return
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
  if (!sound || volume <= 0.001) return
  ensureSceneAssets()
  mix()
}

export function prepareMatch(ceremony: boolean) {
  wantMatch = true
  if (ceremony) wantCeremony = true
  if (!sound || volume <= 0.001 || !ac || ac.state === 'closed') return
  if (ceremony) load('entrance')
  if (musicInPlay) load('menu')
  load('stands')
  load('whistle')
  load('pressure')
  if (raining && !samples.has('rain')) {
    samples.set('rain', createRainBuffer(ac))
    samples.set('thunderNear', createThunderBuffer(ac, true))
    samples.set('thunderFar', createThunderBuffer(ac, false))
  }
  if (sky === 'snow' && !samples.has('wind')) {
    samples.set('wind', createWindBuffer(ac))
    ;[1, 2, 3].forEach((n) => samples.set(`crunch${n}` as Effect, createCrunchBuffer(ac!, 0x9e3779b1 * n)))
  }
  for (const name of effects) load(name)
  for (const name of recorded) load(name)
  if (place === 'skardu') for (const name of soilEffects) load(name)
  load('sting')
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

/** Choose the crowd, surfaces and air of the ground. Call before the match is prepared. */
export function ground(next: Ground) {
  if (next === place) return
  const names: Clip[] = ['stands', 'pressure', 'goal', 'groan', 'surge']
  const before = names.map(fileOf)
  place = next
  names.forEach((name, i) => {
    if (fileOf(name) === before[i]) return
    samples.delete(name)
    loading.delete(name)
    failedAt.delete(name)
    const bed = beds.get(name as Bed)
    if (bed) {
      stop(bed, 0.4)
      beds.delete(name as Bed)
      bedTargets.delete(name as Bed)
      bedRates.delete(name as Bed)
    }
  })
  if (echoSend) fade(echoSend.gain, next === 'skardu' ? 0.15 : 0, 0.1)
  if (wantMatch) prepareMatch(wantCeremony)
}
export const currentGround = () => place

/** The weather over the whole match. Call after ground(). */
export function setWeather(next: Weather) {
  sky = next
  raining = next === 'rain'
  if (wantMatch) prepareMatch(wantCeremony)
  if (ac) mix()
}

/** Thunder after a flash: `delay` seconds later, from `far` kilometres away. */
export function thunder(delay: number, far: number, side = 0) {
  const near = clamp(1 - (far - 0.35) / 1.1)
  // It goes through the crowd's channel, so commentary is heard over it.
  if (near > 0.45) play('thunderNear', 0.42 + 0.4 * near, variedRate('impact', 1, 0.08), clampPan(side * 0.5), delay, undefined, 'reaction', 4, true)
  play('thunderFar', 0.36 + 0.24 * near, variedRate('impact', 0.94, 0.1), clampPan(side * 0.7), delay + (near > 0.45 ? 0.5 : 0), undefined, 'reaction', 4, true)
}

/** One running stride of the player on the ball, or of the man chasing him: `who` is 1, and he is softer. */
export function step(speed: number, side = pan, who: 0 | 1 = 0) {
  if (!ac || ac.state !== 'running' || mode !== 'match') return
  const now = ac.currentTime
  if (speed < 2.2 || now - lastSteps[who] < 0.13) return
  lastSteps[who] = now
  const level = who ? 0.55 : 1
  stepTurn = (stepTurn + 1 + Number(Math.random() < 0.4)) % 3
  if (sky === 'snow' && samples.has('crunch1')) {
    const crunch = `crunch${stepTurn + 1}` as Effect
    play(crunch, level * (0.15 + clamp((speed - 2) / 7) * 0.16), variedRate(crunch, 0.96, 0.14), clampPan(side), 0, undefined, 'turf', 0, true)
    return
  }
  const soil = place === 'skardu'
  const name = ((soil ? 'soil' : 'turf') + (stepTurn + 1)) as Effect
  const effort = clamp((speed - 2) / 7)
  play(name, level * ((soil ? 0.1 : 0.08) + effort * 0.13), variedRate(name, 0.94 + effort * 0.12, 0.1), clampPan(side), 0, undefined, 'turf', 0, true)
  if (effort > .55 && !who && stepTurn !== 1)
    play('stud', .13 * effort, variedRate('stud',soil ? 1.03 : .84,.16), side, .005, undefined, 'turf', 0)
}

/** Is there a voice for this? Nobody needs to look for a reason to shout otherwise. */
export const canCall = recorded.length > 0
const calledAt = new Map<Call, number>()
let nextShout = 0
const callGap: Record<Call, number> = { ball: 9, behind: 9, time: 14, keeper: 6, away: 6, effort: 1.3, push: 18 }
/** A player calls out, `far` metres from where the camera is looking. */
export function call(kind: Call, side = pan, far = 0) {
  if (!canCall || !ac || ac.state !== 'running' || mode !== 'match') return
  const now = ac.currentTime
  if (now < nextShout || now - (calledAt.get(kind) ?? -Infinity) < callGap[kind]) return
  const clips = calls[kind].filter((name) => samples.has(name))
  if (!clips.length) return
  calledAt.set(kind, now)
  nextShout = now + (kind === 'effort' ? .63 : 1.45)
  const name = clips[Math.floor(Math.random() * clips.length)]
  const level = (kind === 'effort' ? .19 : kind === 'keeper' ? .44 : .36) * (talking ? .6 : 1)
  play(name, level / (1 + far / 28), variedRate(name, 1, 0.11), clampPan(side), 0, undefined, 'field', 1, true)
}

/** Clapping that sits on top of the murmur, for a save, a clean tackle or a player leaving the pitch. */
export function applause(level = 0.5, delay = 0) {
  const which = samples.has('end-clap') && Math.random() < .5 ? 'end-clap' : 'applause'
  play(which, clamp(level) * 0.58, variedRate(which, 1, 0.08), -pan*.39, delay, undefined, 'reaction', 1, false, 'applause')
}

function stopCue(seconds: number) {
  wantCue = undefined
  if (cueTimer) clearTimeout(cueTimer)
  cueTimer = 0
  cueUntil = 0
  if (cueVoice) stop(cueVoice, seconds)
  cueVoice = undefined
}

/** Load the closing music while there is still time on the clock. */
export function prepareCues(title = false) {
  if (!sound || !ac) return
  load('victory')
  load('defeat')
  load('halftime')
  if (title) load('trophy')
}

/** A short piece of music over the scene. If it is still loading it plays as soon as it arrives. */
export function cue(name: Cue, delay = 0) {
  stopCue(0.3)
  if (!ac || !shouldRun() || !musicVolume) return
  const buffer = samples.get(name)
  if (!buffer) {
    wantCue = name
    load(name)
    return
  }
  cueVoice = play(name, name === 'sting' ? 0.4 : 0.6, 1, 0, delay, undefined, 'music', 5, true)
  if (!cueVoice || name === 'sting') return
  // The quiet loop waits its turn, then slips in under the last chord.
  const length = delay + buffer.duration - 1.2
  cueUntil = ac.currentTime + length
  cueTimer = setTimeout(() => {
    cueTimer = 0
    cueUntil = 0
    mix()
  }, length * 1000) as unknown as number
  mix()
}

// ---- Commentary voice. src/commentary.ts decides what to say; this is the microphone.

let talking: Voice | undefined

export function setCommentary(on: boolean) {
  commentary = on
  writeStorage('92.commentary', on ? 'on' : 'off')
  if (ac) fade(speechBus.gain, on ? commentaryVolume : 0, 0.04)
  if (!on) hush(0.1)
}
export function setCommentaryVolume(value: number) {
  commentaryVolume = clamp(value)
  writeStorage('92.commentaryVolume', String(commentaryVolume))
  if (ac && commentary) fade(speechBus.gain, commentaryVolume, 0.04)
}
/** True while speech could actually be heard. */
export const canSpeak = () =>
  commentary && commentaryVolume > 0.01 && !!ac && ac.state === 'running' && shouldRun()
/** Seconds on the audio clock, which stands still while the game is paused. */
export const audioTime = () => ac?.currentTime ?? 0

export function loadSpeech(path: string): Promise<AudioBuffer | undefined> {
  const context = ac
  if (!context) return Promise.resolve(undefined)
  return fetch(assetBase + 'voice/' + path + '.mp3')
    .then((response) => {
      if (!response.ok) throw Error(response.statusText)
      return response.arrayBuffer()
    })
    .then((bytes) => decode(context, bytes))
    .then((buffer) => (ac === context ? buffer : undefined))
    .catch(() => undefined)
}

export function speak(buffer: AudioBuffer, level: number, ended: () => void): boolean {
  if (!canSpeak()) return false
  hush(0.06)
  const now = ac!.currentTime
  const v = voice(buffer, level, 1, 0, 'speech', 9, now)
  v.source.onended = () => {
    const mine = talking === v
    cleanupVoice(v)
    if (!mine) return
    talking = undefined
    ended()
  }
  talking = v
  v.source.start(now)
  // The crowd leans back while the booth talks, and further back from a quiet voice.
  const loud = mode === 'goal' ? 0.62 : 0.56
  fade(crowdDuck.gain, loud, 0.07)
  fade(musicDuck.gain, 0.42, 0.09)
  const end = now + buffer.duration + 0.2
  crowdDuck.gain.setTargetAtTime(1, end, 0.4)
  musicDuck.gain.setTargetAtTime(1, end, 0.5)
  return true
}

export function hush(seconds = 0.12) {
  const v = talking
  if (!v || !ac) return
  talking = undefined
  stop(v, seconds)
  fade(crowdDuck.gain, 1, 0.3)
  fade(musicDuck.gain, 1, 0.3)
}

export function onScene(listen: (next: Scene) => void) {
  sceneListeners.add(listen)
}

export function setMusicVolume(value: number) {
  if (!Number.isFinite(value)) return
  const wasOff = !musicVolume
  musicVolume = clamp(value)
  writeStorage('92.musicVolume', String(musicVolume))
  if (!ac) return
  // The commentary side-chain has its own gain. Its release must never
  // restore music that the listener turned down.
  fade(musicBus.gain, musicVolume, .045)
  if (!musicVolume) stopCue(.1)
  if (wasOff && musicVolume) ensureSceneAssets()
  if (wasOff || !musicVolume) mix()
}

export function setMusicInPlay(on: boolean) {
  musicInPlay = on
  writeStorage('92.musicInPlay', on ? 'on' : 'off')
  if (on && sound && ac && mode !== 'summary') load('menu')
  mix()
}

export function setVolume(value: number) {
  const wasAudible = shouldRun()
  volume = clamp(value)
  writeStorage('92.volume', String(volume))
  if (volume > 0.001 && sound && (!ac || ac.state === 'closed')) {
    enable()
    return
  }
  quiet(paused)
  if (!wasAudible && shouldRun() && ac?.state === 'running') {
    ensureSceneAssets()
    mix()
  }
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
      secondary = undefined
      riseArmed = true
      riseAt = -Infinity
      nextShout = 0
      calledAt.clear()
      lastPlay.clear()
    }
    lastGoal = -Infinity
    lastPassAt = -Infinity
    passChain = 0
    lastBounce = -Infinity
    lastScuff = -Infinity
    lastNearMiss = -Infinity
    pressure = lateDrama = pan = momentum = 0
    if (ac && ac.state === 'running') fade(bedBus.gain, 1, 0.2)
  }
  if (next === 'goal' || next === 'menu' || next === 'walkout' || next === 'summary' || next === 'foul') {
    cancelPostGroan()
  }
  if (next === 'goal' && ac) {
    momentum = homeGoal ? 1 : 0.3
    momentumAt = ac.currentTime
  }
  mode = next
  if (sound && next === 'menu') load('menu')
  if (sound && next === 'summary') load('halftime')
  if (next !== 'summary' && next !== 'goal') stopCue(0.5)
  if (next === 'walkout' || next === 'match') prepareMatch(next === 'walkout')
  mix()
  if (next === 'goal') erupt()
  if (next === 'foul') cheer('groan', 0.62)
  for (const listen of sceneListeners) listen(next)
}

export function intensity(amount: number, x = 0, drama = 0) {
  pan = clampPan(x)
  const next = clamp(amount)
  const nextDrama = clamp(drama)
  const changed = Math.abs(next - pressure) >= 0.015 || (next !== pressure && (next === 0 || next === 1))
  const dramaChanged =
    Math.abs(nextDrama - lateDrama) >= 0.015 ||
    (nextDrama !== lateDrama && (nextDrama === 0 || nextDrama === 1))
  if (changed) pressure = next
  // The crowd draws breath once as an attack reaches the box, then has to settle before it can again.
  if (next < 0.29) riseArmed = true
  else if (mode === 'match' && next > 0.53 && riseArmed && ac && ac.currentTime - riseAt > 8) {
    riseArmed = false
    riseAt = ac.currentTime
    cheer('surge', 0.32 + nextDrama * 0.17)
  }
  if (dramaChanged) lateDrama = nextDrama
  if (mode !== 'match' && mode !== 'replay') return
  const energy = matchEnergy()
  if (
    !changed &&
    !dramaChanged &&
    Math.abs(energy - lastEnergy) < 0.018 &&
    !(energy === 0 && lastEnergy !== 0) &&
    Math.abs(lateDrama - lastDrama) < 0.015
  ) {
    return
  }
  mix()
}

function minRetriggerGap(name: CooldownKey): number {
  switch (name) {
    case 'touch':
      return 0.045
    case 'pass':
      return 0.04
    case 'kick':
      return 0.045
    case 'impact':
    case 'save':
      return 0.045
    case 'header':
      // Two players under one ball can both report the contact, frame after frame.
      return 0.28
    case 'slide':
      return 0.08
    case 'post':
      return 0.06
    case 'net':
    case 'mesh':
      return 0.14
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
  cooldownKey: CooldownKey = name,
): Voice | undefined {
  if (!ac || ac.state !== 'running' || !shouldRun()) return
  const start = ac.currentTime + Math.max(0, delay)
  if (!bypassCooldown) {
    const prev = lastPlay.get(cooldownKey)
    if (prev !== undefined && start - prev < minRetriggerGap(cooldownKey)) return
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
  if (!bypassCooldown) lastPlay.set(cooldownKey, start)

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
  v.source.start(start, onsets.get(buffer) ?? 0)
  if (duration && duration > 0.02) {
    const fadeTail = Math.min(0.04, duration * 0.35)
    v.gain.gain.setTargetAtTime(0, start + duration - fadeTail, fadeTail / 5)
    v.gain.gain.setValueAtTime(0, start + duration)
    v.source.stop(start + duration + 0.008)
  }
  return v
}

let reaction: Voice | undefined
let secondary: Voice | undefined
let reactionKind: 'goal' | 'groan' | 'surge' | undefined
let reactionAt = -Infinity
let lastGoal = -Infinity

function cheer(name: 'goal' | 'groan' | 'surge', level: number, delay = 0) {
  if (name === 'goal') cancelPostGroan()
  if (!ac || ac.state !== 'running' || !shouldRun()) return
  const now = ac.currentTime
  if (now - lastGoal < 1.5) return
  // Keep minor surges from cutting off a fresh goal eruption.
  if (name === 'surge' && reactionKind === 'goal' && reaction && hits.has(reaction) && now - reactionAt < 3.8) {
    return
  }
  const wait = Math.max(0, delay)
  const priority = name === 'goal' ? 4 : name === 'groan' ? 3 : 2
  // A defending end responds before the far side joins in. Keep any new
  // outcome in charge of both layers, including a shot in off the woodwork.
  if (name === 'surge' && reaction && now - reactionAt < .65) return
  const end = pan < 0 ? -.55 : .55
  const v = play(name, level * (name === 'goal' ? .84 : .94), variedRate(name, 1, 0.06), end*.22, wait, undefined, 'reaction', priority, true)
  if (!v) return
  if (secondary && hits.has(secondary)) stop(secondary, .16)
  secondary = undefined
  if (name === 'goal') {
    secondary = play('end-roar', .64 + lateDrama * .16, variedRate('end-roar', 1, .06), -end, wait+.105, undefined, 'reaction', 4, true)
    // A few rows of applause last beyond the initial crest.
    play('end-lift', .3, variedRate('end-lift', .98, .07), end, wait+.98, undefined, 'reaction', 2, true)
  } else if (name === 'groan' || level > .48) {
    const layer = name === 'groan' ? 'end-sigh' : 'end-lift'
    secondary = play(layer, level*.65, variedRate(layer, 1, .08), -end, wait+.096, undefined, 'reaction', 2, true)
  }
  if (name === 'goal') lastGoal = now
  if (reaction && hits.has(reaction)) {
    stop(reaction, name === 'goal' && reactionKind === 'groan' ? 0.12 : 0.52)
  }
  reaction = v
  reactionKind = name
  reactionAt = now + wait
  // Gently dip looping crowd beds so the stadium reaction stays clear and un-compressed.
  if (name === 'goal') duckBeds(0.7, 2.2 + wait, 1.35)
  else if (name === 'groan') duckBeds(0.78, 1.15 + wait, 0.9)
  else duckBeds(0.85, 0.75 + wait, 0.75)
}

// Whether the last goal pleased the people of this ground. The small modes never say, so for them it always does.
let homeGoal = true
export function goalSide(home: boolean) {
  homeGoal = home
}
/** A goal. For the visitors it is one groan all round, and a corner of the ground jumping. */
function erupt() {
  if (homeGoal) {
    cheer('goal', 0.86)
    return
  }
  cancelPostGroan()
  if (!ac || ac.currentTime - lastGoal < 1.5) return
  cheer('groan', 0.62)
  play('end-roar', 0.37, variedRate('end-roar', 1.05, 0.05), 0.58, 0.19, undefined, 'reaction', 3, true)
  lastGoal = ac.currentTime
}

export type CrowdMoment = 'wide' | 'corner' | 'offside' | 'block' | 'throw'
/** What the ground makes of a ball gone dead. `ours` is whether the home side did it, or won it. One answer for each. */
export function crowd(moment: CrowdMoment, ours: boolean) {
  const loud = (level: number) => level * (0.88 + 0.24 * Math.random())
  if (moment === 'wide') {
    // Close enough to have been gasped at already.
    if (ac && ac.currentTime - lastNearMiss < 0.5) return
    // Our man has missed, or theirs has, and they let him hear it.
    if (ours) cheer('groan', loud(0.36 + pressure * 0.14))
    else {
      cheer('surge', loud(0.2))
      applause(loud(0.28), 0.35)
    }
    decayMomentum(0.38)
  } else if (moment === 'corner') {
    if (!ours) return
    cheer('surge', loud(0.4))
    applause(loud(0.36), 0.5)
  } else if (moment === 'offside') {
    if (ours) cheer('groan', loud(0.4), 0.45)
    else applause(loud(0.34), 0.5)
  } else if (moment === 'block') {
    if (ours) applause(loud(0.34), 0.25)
  } else if (ours && Math.random() < 0.18) applause(loud(0.2), 0.3)
}
/** The last seconds a keeper may hold the ball, one by one. */
export function countDown() {
  play('touch', 0.16, variedRate('touch', 1.5, 0.03), 0, 0, undefined, 'ui', 2, true)
}

export function kick(speed = 27, side = pan, style = 'normal') {
  const power = clamp((speed - 8) / 26)
  const p = clampPan(side)
  const rate = variedRate('kick', 1.07 - power * 0.13, 0.09)
  const played = play('kick', 0.44 + power * 0.26, rate, p, 0, undefined, 'field', 3)
  if (!played) return
  const hit = style === 'chip' ? 'sidefoot' : style === 'driven' || style === 'volley' ? 'laces' : 'instep'
  play(hit, .25 + power*.32, variedRate(hit, style === 'chip' ? 1.19 : 1.03, .095), p, .002, undefined, 'field', 3, true)
  if (power > 0.58) {
    // Low-end pitch-mic thump underneath cleanly struck power shots.
    play(
      'impact',
      0.16 + (power - 0.58) * 0.28,
      variedRate('impact', 0.72, 0.06),
      p,
      0.004,
      undefined,
      'field',
      2,
      true,
    )
    // A hard strike adds the leather slap that a pass never has.
    play('volley', 0.12 + (power - 0.58) * .67, variedRate('volley', 1.04, 0.06), p, 0, undefined, 'field', 3, true)
  }
  if (mode === 'match') boostMomentum(0.08 + power * 0.16, 0.92)
}

export function pass(speed = 16, side = pan) {
  const effort = clamp((speed - 4) / 20)
  const p = clampPan(side)
  const rate = variedRate('pass', 1.06 - effort * 0.13, 0.09)
  const played = play('pass', 0.29 + effort * 0.3, rate, p, 0, undefined, 'field', 2)
  if (!played) return
  play('sidefoot', .16 + effort*.24, variedRate('sidefoot', 1.08 - effort*.12, .14), p, .002, undefined, 'field', 2, true)
  if (ac && mode === 'match') {
    const now = ac.currentTime
    passChain = now - lastPassAt < 1.65 ? Math.min(5, passChain + 1) : 1
    lastPassAt = now
    boostMomentum(0.035 + effort * 0.035 + passChain * 0.012, 0.52)
  }
}

export function header(speed = 13, side = pan) {
  const effort = clamp((speed - 4) / 18)
  const p = clampPan(side)
  const played = play(
    'impact',
    0.38 + effort * 0.16,
    variedRate('impact', 0.92, 0.06),
    p,
    0,
    undefined,
    'field',
    2,
    false,
    'header',
  )
  if (!played) return
  play('touch', 0.16 + effort * 0.08, variedRate('touch', 0.84, 0.07), p, 0.004, undefined, 'turf', 1, true)
  if (mode === 'match') boostMomentum(0.06 + effort * 0.08, 0.84)
}

export function net(speed = 20, side = pan) {
  const power = clamp((speed - 6) / 24)
  const p = clampPan(side)
  const rate = variedRate('net', 0.92 + power * 0.2, 0.08)
  play('net', 0.36 + power * 0.34, rate, p, 0, undefined, 'field', 3)
  play('mesh', 0.4 + power * 0.4, variedRate('mesh', 0.96 + power * 0.1, 0.06), p, 0.004, undefined, 'field', 3)
}

export function bounce(impactSpeed = 5, side = pan) {
  if (!ac || ac.state !== 'running' || !shouldRun()) return
  if (!Number.isFinite(impactSpeed) || impactSpeed <= 0.6) return
  const now = ac.currentTime
  if (now - lastBounce < 0.09) return
  lastBounce = now
  const energy = clamp((impactSpeed - 0.6) / 13.4)
  const rate = Math.max(0.72, Math.min(0.94, 0.72 + energy * 0.18 + Math.random() * 0.04))
  if (place === 'skardu' && samples.has('dirtbounce'))
    // Baked earth gives a hard, hollow knock; grass swallows most of it.
    play('dirtbounce', 0.14 + energy * 0.42, variedRate('dirtbounce', 0.92 + energy * 0.14, 0.08), clampPan(side), 0, undefined, 'turf', 1, true)
  else play('touch', 0.12 + energy * 0.26, rate, clampPan(side), 0, undefined, 'turf', 1, true)
}

export function scuff(side = pan) {
  if (!ac || ac.state !== 'running' || !shouldRun()) return
  const now = ac.currentTime
  if (now - lastScuff < 0.6) return
  lastScuff = now
  // A sharp turn is one firmer footstep, never a skid.
  const step = place === 'skardu' ? 'soil2' : 'turf2'
  play(step, 0.17, variedRate(step, 0.86, 0.08), clampPan(side), 0, undefined, 'turf', 1, true)
}

/** A chance goes just wide. With `home` false it was theirs, and the ground breathes out. */
export function nearMiss(closeness = 0.7, side = pan, home = true) {
  if (!ac || ac.state !== 'running' || !shouldRun()) return
  const now = ac.currentTime
  if (now - lastGoal < 1.5 || now - lastNearMiss < 0.9) return
  lastNearMiss = now
  const c = clamp(closeness)
  const p = clampPan(side)
  if (!home) {
    cheer('surge', 0.24 + c * 0.2)
    applause(0.2 + c * 0.22, 0.6)
    return
  }
  const groanRate = 1.08 + c * 0.04 + Math.random() * 0.02
  const v = play(
    'groan',
    0.36 + c * 0.24,
    groanRate,
    clampPan(p * 0.35),
    0,
    undefined,
    'reaction',
    3,
    true,
  )
  if (v) {
    if (reaction && hits.has(reaction)) stop(reaction, 0.42)
    if (secondary && hits.has(secondary)) stop(secondary, .18)
    secondary = play('end-gasp', .34 + c * .28, variedRate('end-gasp', 1.01, .09), -p*.72, .052, undefined, 'reaction', 3, true)
    reaction = v
    reactionKind = 'groan'
    reactionAt = now
  }
  play(
    'surge',
    0.26 + c * 0.18,
    variedRate('surge', 1.06, 0.04),
    clampPan(p * 0.25),
    0,
    0.25,
    'reaction',
    2,
    true,
  )
  duckBeds(0.84, 0.7, 0.65)
  if (mode === 'match') boostMomentum(0.12 + c * 0.1, 0.88)
}

export function touch(side = pan, control = false) {
  strideSide = -strideSide
  const crowdQuiet = mode === 'goal' ? 0.72 : 1
  const level = (strideSide > 0 ? 0.29 : 0.24) * crowdQuiet
  const p = clampPan(side + strideSide * 0.035)
  play('touch', level, variedRate('touch', strideSide > 0 ? 1.02 : 0.96, 0.12), p, 0, undefined, 'turf', 1)
  if (control) play('trap', .25, variedRate('trap', .95,.13), p, .002, undefined, 'field', 2)
}

export function slide(side = pan) {
  const p = clampPan(side)
  const soil = place === 'skardu' && samples.has('dirtslide')
  const played = play(soil ? 'dirtslide' : 'slide', soil ? 0.4 : 0.36, variedRate('slide', 0.98, 0.14), p, 0, undefined, 'turf', 2)
  if (!played) return
  play('touch', 0.16, variedRate('touch', 0.82, 0.08), p, 0, undefined, 'turf', 1, true)
  if (mode === 'match') boostMomentum(0.09, 0.75)
}

export function impact(side = pan) {
  const p = clampPan(side)
  const played = play(
    'impact',
    0.84,
    variedRate('impact', 0.85, 0.1),
    p,
    0,
    undefined,
    'field',
    2,
    false,
    'impact',
  )
  if (played) {
    play('touch', 0.22, variedRate('touch', 0.8, 0.08), p, 0.008, undefined, 'turf', 1, true)
    play('clash', 0.5, variedRate('clash', 1, 0.1), p, 0.003, undefined, 'field', 2, true)
  }
  if (mode !== 'foul' && mode !== 'replay') cheer('surge', 0.31)
}

export function glove(big: boolean, side: number) {
  play('palm', big ? .56 : .33, variedRate('palm', big ? 1.06 : .94,.086), clampPan(side), 0, undefined, 'field', 3)
}

/** `home`: the home keeper made it. Left out, the crowd simply rises for a save. */
export function save(big = false, side = pan, home?: boolean) {
  const p = clampPan(side)
  glove(big, p)
  if (big) {
    play('impact', 0.88, variedRate('impact', 1.22, 0.06), p, 0, undefined, 'field', 3, false, 'save')
    play('touch', 0.28, variedRate('touch', 1.38, 0.07), p, 0.004, undefined, 'turf', 2, true)
    play('pass', 0.48, variedRate('pass', 0.92, 0.06), clampPan(p * 0.92), 0.022, undefined, 'field', 2, true)
    if (mode === 'match') boostMomentum(0.32, 0.98)
    if (home === false) cheer('groan', 0.48, 0.09)
    else cheer('surge', Math.min(0.86, 0.68 + pressure * 0.16), 0.09)
    if (home) applause(0.8, 0.45)
  } else {
    play('impact', 0.68, variedRate('impact', 1.12, 0.07), p, 0, undefined, 'field', 3, false, 'save')
    play('touch', 0.18, variedRate('touch', 1.24, 0.08), p, 0.006, undefined, 'turf', 1, true)
    play('pass', 0.36, variedRate('pass', 0.86, 0.07), clampPan(p * 0.92), 0.028, undefined, 'field', 2, true)
    if (mode === 'match') boostMomentum(0.22, 0.92)
    if (home === false) cheer('groan', 0.3 + pressure * 0.08, 0.06)
    else cheer('surge', 0.48 + pressure * 0.14)
    if (home) applause(0.4, 0.5)
  }
}

export function post(side = pan, scored = false, home = true) {
  const p = clampPan(side)
  cancelPostGroan()
  play('pass', 0.48, variedRate('pass', 0.93, 0.06), p, 0, undefined, 'field', 3, true)
  play('post', 0.68, variedRate('post', 0.82, 0.05), p, 0.004, undefined, 'field', 3)
  // Subtle secondary harmonic bloom for hollow aluminum frame resonance.
  play(
    'post',
    0.18,
    variedRate('post', 1.21, 0.04),
    clampPan(-p * 0.25),
    0.018,
    undefined,
    'field',
    2,
    true,
  )
  duckBeds(0.76, 1.15, 0.9)
  if (!scored && mode !== 'replay') {
    if (mode === 'match') boostMomentum(0.22, 0.92)
    const ctx = ac
    // Hold woodwork groan for 200ms so in-off-the-post goals cancel it cleanly before eruption.
    postGroanTimer = setTimeout(() => {
      postGroanTimer = 0
      if (!ctx || ac !== ctx || mode === 'goal' || mode === 'menu' || mode === 'summary') return
      if (ctx.currentTime - lastGoal < 1.5) return
      if (home) cheer('groan', 0.68)
      else {
        cheer('surge', 0.5)
        applause(0.4, 0.7)
      }
    }, 200) as unknown as number
  }
}

export function outcome(goal: boolean, woodwork: boolean, side = pan) {
  if (goal) cancelPostGroan()
  if (woodwork) {
    post(side, goal)
  }
  if (goal) {
    if (ac) {
      momentum = homeGoal ? 1 : 0.3
      momentumAt = ac.currentTime
      if (mode === 'match') mix()
    }
    erupt()
  } else if (!woodwork) {
    cheer('groan', 0.43 + pressure * 0.16)
    decayMomentum(0.38)
  }
}

export function card() {
  if (mode === 'foul' || mode === 'match') boostMomentum(0.28, 0.9)
  cheer('surge', 0.74)
}

/** One blast for a restart, a sharp double-tongued one for a foul, two at half time, three at the end. */
export function whistle(count = 1, sharp = false) {
  const blasts = Math.max(0, Math.min(4, Math.floor(count)))
  if (!blasts) return
  if (sharp) {
    play('whistle', 0.15, variedRate('whistle', 1.09, 0.03), 0, 0, 0.09, 'whistle', 4)
    play('whistle', 0.24, variedRate('whistle', 1.03, 0.03), 0, 0.12, undefined, 'whistle', 4)
    return
  }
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
  if (!sound || volume <= 0.001) return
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

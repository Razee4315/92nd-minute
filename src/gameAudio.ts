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
type Voice = { source: AudioBufferSourceNode; gain: GainNode }

const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0)
export let sound = localStorage.getItem('92.sound') !== 'off'
export let volume = clamp(Number(localStorage.getItem('92.volume') ?? 0.8))
let ac: AudioContext | undefined
let master: GainNode
let bus: GainNode
let mode: Scene = 'menu'
let paused = false
let pressure = 0
let pan = 0
let entranceStart = 0
let entranceTime = 0
let pauseTimer = 0
const samples = new Map<Clip, AudioBuffer>()
const loading = new Set<Clip>()
const beds = new Map<Bed, Voice>()
const hits = new Set<Voice>()
const tracks: Bed[] = ['menu', 'entrance', 'stands', 'pressure']

function load(name: Clip) {
  if (!ac || samples.has(name) || loading.has(name)) return
  loading.add(name)
  const context = ac
  const folder = name === 'menu' || name === 'entrance' ? 'music' : 'audio'
  fetch(import.meta.env.BASE_URL + folder + '/' + name + '.mp3')
    .then((response) => {
      if (!response.ok) throw Error(response.statusText)
      return response.arrayBuffer()
    })
    .then((bytes) => context.decodeAudioData(bytes))
    .then((buffer) => {
      samples.set(name, buffer)
      if (tracks.includes(name as Bed)) mix()
    })
    // Missing clips are isolated and can be retried on a later gesture.
    .catch(() => {})
    .finally(() => loading.delete(name))
}

function fade(param: AudioParam, value: number, time: number) {
  const now = ac!.currentTime
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now)
  else param.cancelScheduledValues(now)
  param.setTargetAtTime(value, now, time)
}

function stop(voice: Voice, seconds: number) {
  fade(voice.gain.gain, 0, seconds / 5)
  voice.source.stop(ac!.currentTime + seconds)
}

function voice(buffer: AudioBuffer, level: number, rate = 1, side = 0) {
  const a = ac!
  const source = a.createBufferSource()
  const gain = a.createGain()
  source.buffer = buffer
  source.playbackRate.value = rate
  gain.gain.value = level
  source.connect(gain)
  const stereo = side && a.createStereoPanner ? a.createStereoPanner() : undefined
  if (stereo) {
    stereo.pan.value = side
    gain.connect(stereo).connect(bus)
  } else gain.connect(bus)
  const v = { source, gain }
  source.onended = () => {
    hits.delete(v)
    if (beds.get('entrance') === v) beds.delete('entrance')
    source.disconnect()
    gain.disconnect()
    stereo?.disconnect()
  }
  return v
}

function mix() {
  if (!ac) return
  const sceneLevels: Record<Scene, Partial<Record<Bed, number>>> = {
    menu: { menu: 0.63, stands: samples.has('menu') ? undefined : 0.17 },
    summary: { menu: 0.48, stands: 0.12 },
    walkout: { entrance: 0.81, stands: 0.24, pressure: 0.18 },
    lineup: { entrance: 0.81, stands: 0.24 },
    match: { stands: 0.39 + pressure * 0.16, pressure: pressure * 0.46 },
    foul: { stands: 0.44, pressure: 0.34 },
    goal: { stands: 0.5, pressure: 0.43 },
    replay: { stands: 0.26, pressure: pressure * 0.25 },
  }
  for (const name of tracks) {
    const level = sceneLevels[mode][name]
    let v = beds.get(name)
    if (level === undefined) {
      if (v) stop(v, name === 'entrance' ? 0.45 : name === 'menu' ? 0.28 : 0.85)
      beds.delete(name)
      continue
    }
    if (!v) {
      const buffer = samples.get(name)
      if (!buffer) continue
      // A slow mobile download should join the cinematic at its current frame.
      const offset = name === 'entrance' ? entranceTime : 0
      if (offset >= buffer.duration) continue
      if (name === 'entrance') entranceStart = ac.currentTime - offset
      v = voice(buffer, 0)
      v.source.loop = name !== 'entrance'
      v.source.start(0, offset)
      beds.set(name, v)
    }
    fade(v.gain.gain, level, name === 'pressure' ? 0.38 : name === 'entrance' ? 0.02 : 0.22)
  }
}

// The cutscene clock pauses with the game and can advance through missed
// frames. Correct the audio only after a suspension or a large clock jump.
export function syncEntrance(time: number) {
  entranceTime = time
  if (!ac || !sound || paused || ac.state !== 'running') return
  const v = beds.get('entrance')
  if (!v || Math.abs(ac.currentTime - entranceStart - time) < 0.14) return
  stop(v, 0.05)
  beds.delete('entrance')
  mix()
}

function unlock() {
  if (!sound || paused || document.hidden) return
  if (!ac) return enable()
  if (ac.state !== 'running') void ac.resume().catch(() => {})
}

// Touchend covers iOS, including a first tap on a non-interactive menu area.
for (const event of ['pointerdown', 'touchend', 'keydown']) {
  window.addEventListener(event, unlock, { passive: true })
}

export function enable() {
  if (!sound && !ac) return
  if (!ac) {
    try {
      ac = new AudioContext({ latencyHint: 'interactive' })
    } catch {
      return
    }
    master = ac.createGain()
    master.gain.value = 0
    const limiter = ac.createDynamicsCompressor()
    bus = ac.createGain()
    limiter.threshold.value = -3
    limiter.knee.value = 5
    limiter.ratio.value = 6
    limiter.attack.value = 0.002
    limiter.release.value = 0.18
    bus.connect(limiter).connect(master).connect(ac.destination)
  }
  quiet(paused)
  if (!sound) return
  if (mode === 'menu' || mode === 'summary') {
    load('menu')
    load('touch')
    load('impact')
  } else prepareMatch(mode === 'walkout' || mode === 'lineup')
  mix()
}

export function prepareMatch(ceremony: boolean) {
  if (!sound) return
  if (ceremony) load('entrance')
  load('stands')
  load('whistle')
  load('pressure')
  for (const name of effects) load(name)
}

export function quiet(mute: boolean) {
  paused = mute
  if (!ac) return
  clearTimeout(pauseTimer)
  const audible = sound && !paused
  fade(master.gain, audible ? volume : 0, audible ? 0.018 : 0.006)
  // Drain the output buffer at true silence before freezing the context.
  if (!audible) master.gain.setValueAtTime(0, ac.currentTime + 0.055)
  if (!paused && sound) unlock()
  else if (document.hidden) void ac.suspend().catch(() => {})
  else
    pauseTimer = window.setTimeout(() => {
      if ((!paused && sound) || !ac) return
      // Resume if the dialog closed while the device was still suspending.
      void ac
        .suspend()
        .then(unlock)
        .catch(() => {})
    }, 175)
}

export function setVolume(value: number) {
  volume = clamp(value)
  localStorage.setItem('92.volume', String(volume))
  quiet(paused)
}

export function toggle() {
  sound = !sound
  localStorage.setItem('92.sound', sound ? 'on' : 'off')
  enable()
}

export function scene(next: Scene) {
  if (next === mode) return
  if (next === 'walkout' || (next === 'lineup' && mode !== 'walkout')) {
    entranceTime = 0
  }
  if (next === 'menu' || next === 'walkout' || next === 'summary') {
    // Half-time and full-time whistles include delayed blasts.
    if (next !== 'summary') for (const v of hits) stop(v, 0.36)
    lastGoal = -Infinity
    pressure = pan = 0
  }
  mode = next
  if (sound && (next === 'menu' || next === 'summary')) load('menu')
  if (next === 'walkout' || next === 'match') prepareMatch(next === 'walkout')
  mix()
  if (next === 'goal') cheer('goal', 0.93)
  if (next === 'foul') cheer('groan', 0.68)
}

export function intensity(amount: number, x = 0) {
  pan = Math.max(-0.82, Math.min(0.82, x))
  if (Math.abs(amount - pressure) < 0.02 && amount !== 0) return
  if (pressure === amount) return
  pressure = clamp(amount)
  if (mode === 'match' || mode === 'replay') mix()
}

function play(name: Effect, level: number, rate = 1, side = pan, delay = 0, duration?: number) {
  if (!ac || ac.state !== 'running' || !sound || paused || hits.size >= 20) return
  const buffer =
    samples.get(name) ??
    (name === 'goal' || name === 'groan'
      ? samples.get('surge')
      : name === 'pass' || name === 'touch'
        ? samples.get('kick')
        : undefined)
  if (!buffer) return
  const replay = mode === 'replay' && name !== 'whistle'
  const v = voice(buffer, replay ? level * 0.72 : level, replay ? rate * 0.85 : rate, side)
  hits.add(v)
  const start = ac.currentTime + delay
  v.source.start(start)
  if (duration) {
    v.gain.gain.setTargetAtTime(0, start + duration - 0.04, 0.008)
    v.source.stop(start + duration)
  }
  return v
}

let reaction: Voice | undefined
let lastGoal = -Infinity
function cheer(name: 'goal' | 'groan' | 'surge', level: number) {
  if (!ac || ac.currentTime - lastGoal < 1.5) return
  const v = play(name, level, 0.97 + Math.random() * 0.06, 0)
  if (!v) return
  if (name === 'goal') lastGoal = ac.currentTime
  if (reaction && hits.has(reaction)) stop(reaction, 0.48)
  reaction = v
}

const variation = () => 0.94 + Math.random() * 0.12
export function kick(speed = 27) {
  play('kick', 0.65 + clamp(speed / 32) * 0.38, variation())
}
export function pass(speed = 16) {
  play('pass', 0.4 + clamp(speed / 21) * 0.42, variation())
}
export function touch() {
  play('touch', 0.32, variation())
}
export function slide() {
  play('slide', 0.56, variation() * 0.84)
}
export function impact() {
  play('impact', 1.14, variation() * 0.84)
  if (mode !== 'foul') cheer('surge', 0.32)
}
export function save() {
  play('impact', 0.95, 1.16)
  play('pass', 0.48, 0.87, pan, 0.034)
  cheer('surge', 0.63)
}
export function outcome(goal: boolean, post: boolean) {
  if (post) {
    play('post', 0.72, 0.81)
    play('pass', 0.6, 0.94)
  }
  if (goal) cheer('goal', 0.93)
  else cheer('groan', post ? 0.74 : 0.48)
}
export function card() {
  cheer('surge', 0.84)
}
export function whistle(count = 1) {
  for (let i = 0; i < count; i++) {
    const last = i === count - 1
    play('whistle', 0.22, last ? 0.94 : 1.04, 0, i * 0.33, last ? undefined : 0.23)
  }
}
export function select(confirm = false) {
  if (!ac) enable()
  play('touch', confirm ? 0.29 : 0.17, confirm ? 1.2 : 1.68, 0)
  if (confirm) play('impact', 0.24, 1.35, 0, 0.057)
}

// The stadium and all contact sounds are synthesized locally. Separate stereo
// crowd channels keep the ambience diffuse while the pitch sounds track play.
let ac: AudioContext | undefined,
  master: GainNode,
  stands: GainNode,
  noise: AudioBuffer,
  room: ConvolverNode
export let sound = localStorage.getItem('92.sound') !== 'off'
export let volume = Math.min(1, Math.max(0, Number(localStorage.getItem('92.volume') ?? 0.8)))
export function setVolume(value: number) {
  volume = value
  localStorage.setItem('92.volume', String(value))
  quiet(muted)
}
let pan = 0,
  muted = false,
  pressure = 0
function buffer(seconds: number, channels = 1) {
  return ac!.createBuffer(channels, Math.ceil(seconds * ac!.sampleRate), ac!.sampleRate)
}
function source(buf: AudioBuffer, dest: AudioNode, loop = false, delay = 0, rate = 1) {
  const s = ac!.createBufferSource()
  s.buffer = buf
  s.loop = loop
  s.playbackRate.value = rate
  s.connect(dest)
  s.start(ac!.currentTime + delay)
  return s
}
function venue() {
  const a = ac!
  master = a.createGain()
  master.gain.value = 0
  const compressor = a.createDynamicsCompressor()
  compressor.threshold.value = -15
  compressor.knee.value = 11
  compressor.ratio.value = 5
  master.connect(compressor).connect(a.destination)
  noise = buffer(5)
  const n = noise.getChannelData(0)
  for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1
  room = a.createConvolver()
  const ir = buffer(1.56, 2)
  for (let c = 0; c < 2; c++) {
    const data = ir.getChannelData(c)
    for (let i = 0; i < data.length; i++) {
      const t = i / a.sampleRate
      data[i] = t < 0.049 ? 0 : (Math.random() * 2 - 1) * Math.exp(-t * 4.1)
    }
  }
  room.buffer = ir
  const reflections = a.createGain()
  reflections.gain.value = 0.27
  room.connect(reflections).connect(master)
  stands = a.createGain()
  stands.gain.value = 0.26
  stands.connect(master)
  // Different loop periods, formant bands and slow changes in the level of each stand.
  for (const side of [-1, 1]) {
    const stereo = a.createStereoPanner()
    stereo.pan.value = side * 0.73
    stereo.connect(stands)
    for (const [f, q, level] of [
      [290, 1.4, 0.57],
      [560, 2.6, 0.49],
      [890, 3.2, 0.31],
      [1470, 5, 0.21],
      [3200, 1.8, 0.07],
    ]) {
      const bp = a.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = f * (1 + 0.07 * side)
      bp.Q.value = q
      const volume = a.createGain()
      volume.gain.value = level
      const pulse = a.createOscillator(),
        amount = a.createGain()
      pulse.frequency.value = 0.08 + Math.random() * 0.29
      amount.gain.value = level * 0.32
      pulse.connect(amount).connect(volume.gain)
      pulse.start()
      bp.connect(volume).connect(stereo)
      source(noise, bp, true, 0, 0.78 + Math.random() * 0.52)
    }
  }
}
export function enable() {
  if (!ac) {
    ac = new AudioContext()
    venue()
  }
  if (ac.state === 'suspended') void ac.resume()
  quiet(muted)
}
export function quiet(mute: boolean) {
  muted = mute
  if (ac) master.gain.setTargetAtTime(sound && !mute ? volume : 0, ac.currentTime, 0.025)
}
export function toggle() {
  sound = !sound
  localStorage.setItem('92.sound', sound ? 'on' : 'off')
  enable()
}
export function intensity(amount: number, x = 0) {
  pan = Math.max(-0.82, Math.min(0.82, x))
  if (!ac || Math.abs(amount - pressure) < 0.02) return
  pressure = amount
  stands.gain.setTargetAtTime(0.26 + 0.54 * Math.min(1, amount), ac.currentTime, 0.37)
}
function event(
  freq: number,
  end: number,
  seconds: number,
  gain: number,
  delay = 0,
  q = 0,
  side = pan,
  attack = 0.004,
) {
  if (!ac || !sound || muted) return
  const a = ac,
    time = a.currentTime + delay
  const env = a.createGain(),
    stereo = a.createStereoPanner()
  stereo.pan.value = side
  env.gain.setValueAtTime(0.00001, time)
  env.gain.linearRampToValueAtTime(gain, time + attack)
  env.gain.exponentialRampToValueAtTime(0.00001, time + seconds)
  env.connect(stereo)
  stereo.connect(master)
  stereo.connect(room)
  if (q) {
    const bp = a.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(freq, time)
    bp.frequency.exponentialRampToValueAtTime(end, time + seconds)
    bp.Q.value = q
    bp.connect(env)
    source(noise, bp, false, delay, 0.84 + Math.random() * 0.32).stop(time + seconds)
  } else {
    const osc = a.createOscillator()
    osc.frequency.setValueAtTime(freq, time)
    osc.frequency.exponentialRampToValueAtTime(end, time + seconds)
    osc.connect(env)
    osc.start(time)
    osc.stop(time + seconds)
  }
}
function strike(strength: number) {
  const pitch = 0.91 + Math.random() * 0.18
  event(148 * pitch, 48, 0.224, 0.54 * strength)
  event(365 * pitch, 145, 0.093, 0.238 * strength)
  event(2100, 530, 0.14, 0.88 * strength, 0.004, 1.18)
  event(410, 124, 0.27, 0.57 * strength, 0.012, 0.8)
  event(4750, 1120, 0.087, 0.21 * strength, 0, 1.3)
}
export function kick() {
  strike(1)
}
export function pass() {
  strike(0.62)
}
export function touch() {
  strike(0.22)
  event(1380, 320, 0.158, 0.074, 0.042, 0.73)
}
export function save() {
  event(920, 122, 0.21, 0.93, 0, 0.91)
  event(330, 160, 0.34, 0.63, 0.087, 0.61)
  swell(0.54)
}
export function whistle(count = 1) {
  for (let i = 0; i < count; i++) {
    const delay = i * 0.24,
      dur = i === count - 1 ? 0.57 : 0.24
    event(2980, 3230, dur, 0.093, delay, 0, 0, 0.047)
    event(3024, 3258, dur, 0.062, delay, 0, 0, 0.05)
    event(2980, 3090, dur, 0.12, delay, 5, 0, 0.055)
  }
}
function swell(size: number) {
  if (!ac || !sound || muted) return
  for (const side of [-0.85, 0.85]) {
    for (const [f, q, level] of [
      [395, 1.2, 0.96],
      [765, 2.4, 0.83],
      [1420, 3.2, 0.63],
      [2950, 1.9, 0.29],
    ]) {
      event(
        f,
        f * 1.14,
        1.8 + 3 * size,
        level * size,
        0.04 + Math.random() * 0.13,
        q,
        side,
        0.18 + Math.random() * 0.24,
      )
    }
    // Scatter claps and distant whistles through the roar.
    if (size > 0.7) {
      // Layer groups of voices rising at slightly different speeds over the stands.
      for (let i = 0; i < 8; i++) {
        const pitch = 132 + Math.random() * 106
        const delay = 0.07 + Math.random() * 0.31
        const end = pitch * (1.2 + Math.random() * 0.34)
        for (const harmonic of [1, 2, 3, 4]) {
          event(
            pitch * harmonic,
            end * harmonic,
            2.1 + Math.random(),
            0.009 / Math.sqrt(harmonic),
            delay,
            0,
            side,
            0.25,
          )
        }
      }
      for (let i = 0; i < 38; i++)
        event(2200, 730, 0.118, 0.095, 0.22 + Math.random() * 2.8, 1.8, side)
      event(1740, 2280, 0.89, 0.024, 0.59 + Math.random(), 0, side, 0.24)
    }
  }
}
export function outcome(goal: boolean, post: boolean) {
  if (post) {
    event(696, 674, 0.82, 0.21)
    event(1212, 1190, 0.58, 0.11)
    event(2400, 870, 0.185, 0.57, 0, 1.4)
  }
  swell(goal ? 1 : post ? 0.56 : 0.32)
}

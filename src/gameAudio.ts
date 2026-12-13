let ac: AudioContext | undefined
let noise: AudioBuffer, master: GainNode
export let sound = localStorage.getItem('92.sound') !== 'off'
function hiss(freq: number, gain: number, duration = 0) {
  if (!ac) return
  const source = ac.createBufferSource(),
    filter = ac.createBiquadFilter(),
    volume = ac.createGain()
  source.buffer = noise
  source.loop = true
  filter.type = 'bandpass'
  filter.frequency.value = freq
  filter.Q.value = 0.72
  source.connect(filter).connect(volume).connect(master)
  volume.gain.value = gain
  source.start()
  if (duration) {
    volume.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration)
    source.stop(ac.currentTime + duration)
  }
}
export function enable() {
  if (!ac) {
    ac = new AudioContext()
    master = ac.createGain()
    master.connect(ac.destination)
    noise = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate)
    const a = noise.getChannelData(0)
    for (let i = 0; i < a.length; i++)
      a[i] = (Math.random() * 2 - 1) * (0.76 + 0.22 * Math.sin((4 * Math.PI * i) / a.length))
    hiss(580, 0.084)
    hiss(1750, 0.024)
  }
  if (ac.state === 'suspended') void ac.resume()
  master.gain.setTargetAtTime(sound ? 0.75 : 0, ac.currentTime, 0.018)
}
export function quiet(mute: boolean) {
  if (ac) master.gain.setTargetAtTime(mute || !sound ? 0 : 0.75, ac.currentTime, 0.03)
}
export function toggle() {
  sound = !sound
  localStorage.setItem('92.sound', sound ? 'on' : 'off')
  enable()
}
function tone(freq: number, end: number, duration: number, gain: number, delay = 0) {
  if (!ac) return
  const time = ac.currentTime + delay,
    osc = ac.createOscillator(),
    env = ac.createGain()
  osc.frequency.setValueAtTime(freq, time)
  osc.frequency.exponentialRampToValueAtTime(end, time + duration)
  env.gain.setValueAtTime(0.0001, time)
  env.gain.exponentialRampToValueAtTime(gain, time + 0.012)
  env.gain.exponentialRampToValueAtTime(0.0001, time + duration)
  osc.connect(env).connect(master)
  osc.start(time)
  osc.stop(time + duration)
}
export function touch() {
  tone(109, 44, 0.078, 0.115)
  hiss(1160, 0.095, 0.063)
}
export function kick() {
  tone(169, 37, 0.31, 0.68)
  hiss(1120, 0.74, 0.157)
}
export function outcome(goal: boolean, post: boolean) {
  if (goal) {
    hiss(770, 0.75, 3.5)
    hiss(1840, 0.53, 2.36)
    ;[392, 494, 587, 784].forEach((f, i) => tone(f, f, 0.56, 0.12, 0.09 * i))
  } else if (post) {
    tone(553, 529, 0.76, 0.4)
    hiss(2470, 0.51, 0.125)
  } else {
    tone(167, 86, 0.4, 0.25)
    hiss(280, 0.31, 0.51)
  }
}

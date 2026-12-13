// Deterministic stereo Foley, stadium bed, heartbeat and sub-bass accents.
import { spawnSync } from 'node:child_process'
const sr = 48000,
  seconds = 26.25,
  n = sr * seconds,
  tau = Math.PI * 2
const samples = new Float32Array(n * 2)
let seed = 347
const noise = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2147483648 - 1
function ease(t) {
  const f = Math.min(1, Math.max(0, t))
  return f * f * (3 - 2 * f)
}
function tone(f, t) {
  return Math.sin(tau * f * t)
}
function filter(f, bandwidth) {
  let a = 0,
    b = 0
  const r = Math.exp((-Math.PI * bandwidth) / sr),
    k = 2 * r * Math.cos((tau * f) / sr)
  return (x) => {
    let v = (1 - r) * x + k * a - r * r * b,
      out = v - b
    b = a
    a = v
    return out
  }
}
for (let ch = 0; ch < 2; ch++) {
  const crowd = [
    filter(280, 140),
    filter(450, 230),
    filter(890, 260),
    filter(1570, 320),
    filter(3650, 1100),
  ]
  const rush = filter(350, 470),
    claps = filter(4200, 2550)
  for (let i = 0; i < n; i++) {
    const t = i / sr,
      mute = 1 - 0.962 * ease((t - 14.65) / 2.1) + 0.33 * ease((t - 18.8) / 1.4)
    const roar = ease((t - 22.7) / 1.3) + 0.76 * ease((t - 25) / 0.52)
    const x = noise()
    let bed = 0
    for (let j = 0; j < crowd.length; j++)
      bed += crowd[j](x) * (j > 2 ? 0.34 : 1) * (0.93 + 0.12 * tone(0.67 + j * 0.16, t + ch))
    let v = bed * ((0.19 + 0.08 * ease(t / 10)) * mute + 0.33 * roar)
    v += rush(x) * (0.1 + 0.08 * tone(0.7, t)) * mute
    v += claps(noise()) * roar * 0.061
    // Whistles above the swell, modulated and panned into the stands.
    for (const at of [2.7, 8.3, 13.3, 23.7, 24.6, 25.5]) {
      const d = t - at - 0.012 * ch
      if (d > 0 && d < 0.53)
        v += 0.009 * tone(2020 + 12 * at, d + 0.0004 * tone(5, d)) * Math.sin(d * 5.92) ** 2
    }
    const rumble = ease((t - 14.5) / 2) * (1 - ease((t - 19.2) / 1.65))
    v += rumble * (0.065 * tone(31, t) + 0.03 * tone(62, t) + 0.034 * tone(43.5, t))
    samples[i * 2 + ch] = v
  }
}
function hit(at, amp, f, duration, crack) {
  const first = Math.round(at * sr)
  for (let i = 0; i < duration * sr * 4 && i + first < n; i++) {
    const t = i / sr
    const sub = amp * Math.exp((-t * 4) / duration) * tone(f, t + 0.027 * (1 - Math.exp(-t * 65)))
    const attack = amp * crack * noise() * Math.exp((-t * 28) / duration)
    for (let ch = 0; ch < 2; ch++) {
      samples[2 * (first + i) + ch] += sub + attack + 0.08 * amp * noise() * Math.exp((-t * 9) / duration)
    }
  }
}
for (let i = 0; i < 18; i++) hit(0.054 + i * 0.238, 0.11, 79, 0.136, 0.85)
for (const t of [6.577, 8.103, 10.473, 12.057]) hit(t, 0.29, 84, 0.225, 0.72)
for (const t of [15.55, 16.39, 17.23, 18.07]) {
  hit(t, 0.33, 52, 0.37, 0.055)
  hit(t + 0.174, 0.2, 45, 0.28, 0.03)
}
hit(18.8, 0.91, 47, 0.94, 0.79)
hit(18.825, 0.37, 106, 0.23, 0.41)
hit(18.98, 0.17, 52, 0.87, 0.35)
hit(19.24, 0.098, 57, 0.67, 0.35)
hit(23.51, 0.46, 73, 0.54, 1.13)
for (let i = 0; i < 48; i++) hit(23.51 + Math.abs(noise()) * 0.45, 0.04, 120 + noise() * 51, 0.102, 1.6)
for (let i = 0; i < n; i++)
  for (let c = 0; c < 2; c++) {
    const k = 2 * i + c
    samples[k] =
      0.72 * Math.tanh(1.4 * samples[k]) * ease(i / sr / 0.16) * ease((seconds - i / sr) / 0.38)
  }
const proc = spawnSync(
  'ffmpeg',
  [
    '-v',
    'error',
    '-y',
    '-f',
    'f32le',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-i',
    'pipe:0',
    '-c:a',
    'aac',
    '-b:a',
    '224k',
    process.argv[2] || 'public/cinematic.m4a',
  ],
  { input: Buffer.from(samples.buffer), windowsHide: true },
)
if (proc.status !== 0) throw Error(String(proc.stderr))

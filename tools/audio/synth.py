"""Instruments and mixing for the 92nd Minute score. Everything is computed; no samples or recordings are used.

Tracks are rendered into circular buffers: a note that rings past the end wraps to the start, and the
effects run circularly too, so a loop has no seam to hide.
"""
import math
import numpy as np
from numba import njit

SR = 44100
rng = np.random.default_rng(92)


def hz(note):
    names = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
    if isinstance(note, (int, float)):
        return 440 * 2 ** ((note - 69) / 12)
    n = names[note[0]]
    rest = note[1:]
    if rest[0] in '#b':
        n += 1 if rest[0] == '#' else -1
        rest = rest[1:]
    return 440 * 2 ** ((n + 12 * (int(rest) + 1) - 69) / 12)


# ---------------------------------------------------------------- voices

@njit(cache=True)
def _string(freq, noise, damp, sustain, out):
    """Karplus-Strong with a moving fractional delay, so slides and vibrato stay in tune."""
    size = 4096
    line = np.zeros(size)
    low = 0.0
    w = 0
    dc = 0.0
    for i in range(len(out)):
        period = SR / freq[i] - damp / (1 - damp)  # the loop filter adds this much delay itself
        r = w - period
        while r < 0:
            r += size
        k = int(r)
        f = r - k
        s = line[k % size] * (1 - f) + line[(k + 1) % size] * f
        low = low * damp + s * (1 - damp)
        x = low * sustain + (noise[i] if i < len(noise) else 0.0)
        dc = dc * 0.9995 + x * 0.0005
        line[w] = x - dc
        out[i] = x
        w = (w + 1) % size
    return out


def pluck(note, dur, vel=0.8, bright=0.5, slide=0, ring=1.0, vibrato=0.0, double=True):
    """A skin-topped lute in the family of the rubab and damnyen: hard plectrum, quick bloom, paired strings."""
    f = hz(note)
    n = int(SR * min(5, dur + 0.9 * ring))
    t = np.arange(n) / SR
    out = np.zeros(n)
    for course, detune in enumerate((0.0, 2.6) if double else (0.0,)):
        freq = np.full(n, f * 2 ** (detune / 1200))
        if slide:
            freq *= 2 ** (-slide / 12 * np.exp(-t / 0.028))
        if vibrato:
            freq *= 2 ** (vibrato / 1200 * np.sin(2 * np.pi * 5.6 * t) * np.clip((t - 0.16) / 0.25, 0, 1))
        period = int(SR / f)
        burst = rng.uniform(-1, 1, period)
        # Softer strokes excite fewer partials; the comb is where the plectrum meets the string.
        smooth = 1 + int((1 - vel) * 5 + (1 - bright) * 5)
        burst = np.convolve(burst, np.ones(smooth) / smooth, 'same')
        burst -= np.roll(burst, int(period * 0.17)) * 0.75
        lossy = 0.36 - 0.2 * bright
        gain = 10 ** (-3 / (f * (1.1 + 1.3 * ring) * (220 / f) ** 0.35))
        s = _string(freq, burst, lossy, min(0.9995, gain), np.zeros(n))
        at = course * int(SR * (0.004 + 0.004 * rng.random()))
        out[at:] += s[: n - at] * (0.72 if course else 1)
    click = rng.normal(0, 1, 260) * np.exp(-np.arange(260) / 45)
    out[:260] += click * 0.12 * vel * bright
    stop = int(SR * dur)
    if stop < n:
        out[stop:] *= np.exp(-np.arange(n - stop) / (SR * 0.11 * ring))
    out = eq(out, [(230, 1.1, 4.5), (520, 1.4, 3), (1500, 0.9, 2.5), (2900, 1.2, 2.5)], low=95)
    return out / (np.abs(out).max() + 1e-9) * vel


@njit(cache=True)
def _partials(freq, amps, phases, env, bright, sr, out):
    """Additive voice: partial k follows env and dies earlier when bright falls."""
    count = len(amps)
    ph = phases.copy()
    for i in range(len(out)):
        f = freq[i]
        e = env[i]
        if e <= 1e-5:
            for k in range(count):
                ph[k] += f * (k + 1) / sr
            continue
        s = 0.0
        b = bright[i]
        roll = 1.0
        for k in range(count):
            fk = f * (k + 1)
            ph[k] += fk / sr
            if fk < 15000:
                s += amps[k] * roll * math.sin(6.283185307 * ph[k])
            roll *= b
        out[i] += s * e
    return out


def drift(n, depth, rate=3.0):
    """Slow random pitch wander in cents."""
    pts = max(4, int(n / SR * rate) + 4)
    return np.interp(np.linspace(0, pts - 1, n), np.arange(pts), rng.normal(0, depth, pts))


def contour(n, attack, release, dur, shape=1.0):
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1) ** shape
    return a * np.where(t > dur, np.exp(-(t - dur) / max(release, 1e-3)), 1)


def surna(note, dur, vel=0.8, grace=None, wide=28):
    """Double-reed shawm: nasal formants, a hard tongue, vibrato that opens with the note."""
    n = int(SR * (dur + 0.18))
    t = np.arange(n) / SR
    f = hz(note) * 2 ** (drift(n, 5, 6) / 1200)
    if grace is not None:
        g = hz(grace) / hz(note)
        f *= np.where(t < 0.055, g, 1 + (g - 1) * np.exp(-(t - 0.055) / 0.012))
    f *= 2 ** (wide / 1200 * np.sin(2 * np.pi * (5.3 * t + 0.25 * np.sin(2 * t))) * np.clip((t - 0.18) / 0.35, 0, 1))
    k = np.arange(1, 25)
    fk = k * hz(note)
    amps = (0.25 + 1.5 * np.exp(-((fk - 1150) / 430) ** 2) + 1.0 * np.exp(-((fk - 2700) / 700) ** 2)
            + 0.45 * np.exp(-((fk - 4300) / 1100) ** 2)) / k ** 0.35
    env = contour(n, 0.022, 0.035, dur) * (0.86 + 0.14 * np.exp(-t / 0.07))
    out = _partials(f, amps, rng.random(24), env, np.full(n, 0.985), SR, np.zeros(n))
    breath = band(rng.normal(0, 1, n), 1500, 6000) * env * 0.05
    out = out / (np.abs(out).max() + 1e-9) + breath
    return out * vel


def ensemble(note, dur, vel=0.7, kind='strings', attack=0.25, release=0.45, players=5):
    """Strings, horns, choir or a soft pad: several slightly disagreeing players. Returns stereo."""
    n = int(SR * (dur + release * 3.5))
    f0 = hz(note)
    count = min(30, max(5, int(9000 / f0)))
    k = np.arange(1, count + 1)
    fk = k * f0
    t = np.arange(n) / SR
    if kind == 'strings':
        amps, top = 1 / k ** 1.12, 0.94
    elif kind == 'horns':
        amps, top = np.exp(-((fk - 520) / 900) ** 2) + 0.55 / k, 0.9
    elif kind == 'choir':
        amps = (np.exp(-((fk - 640) / 170) ** 2) + 0.65 * np.exp(-((fk - 1090) / 190) ** 2)
                + 0.24 * np.exp(-((fk - 2700) / 420) ** 2) + 0.035) / k ** 0.25
        top = 0.985
    else:
        amps, top = 1 / k ** 1.9, 0.86
    out = np.zeros((2, n))
    for j in range(players):
        late = rng.uniform(0, 0.03)
        env = contour(n, attack * rng.uniform(0.85, 1.2), release, dur, 1.4)
        env = np.roll(env, int(late * SR))
        vib = {'strings': 9, 'choir': 17, 'horns': 5}.get(kind, 3)
        f = f0 * 2 ** ((drift(n, 5) + rng.uniform(-8, 8) + vib * np.sin(2 * np.pi * rng.uniform(4.7, 5.9) * t + rng.uniform(0, 6)) * np.clip(t - 0.25, 0, 1)) / 1200)
        bright = top * (0.82 + 0.18 * np.clip(t / (attack * 1.3 + 0.02), 0, 1)) if kind == 'horns' else np.full(n, top)
        s = _partials(f, amps, rng.random(count), env, bright, SR, np.zeros(n))
        p = (j + 0.5) / players
        out[0] += s * math.cos(p * math.pi / 2)
        out[1] += s * math.sin(p * math.pi / 2)
    if kind in ('strings', 'choir'):
        air = band(rng.normal(0, 1, n), 2500, 8000) * contour(n, attack, release, dur) * 0.05
        out += air
    return out / (np.abs(out).max() + 1e-9) * vel


def bass(note, dur, vel=0.8, slide=0):
    """Fingered electric bass: a dark string over a steady sine foundation."""
    f = hz(note)
    n = int(SR * (dur + 0.09))
    t = np.arange(n) / SR
    s = pluck(note, dur, 1, 0.12, slide, 1.5, double=False)[:n]
    s = np.pad(s, (0, max(0, n - len(s))))
    s = band(s, 40, 1500)
    s /= np.abs(s).max() + 1e-9
    env = contour(n, 0.006, 0.03, dur) * np.exp(-t * 0.9)
    sub = np.sin(2 * np.pi * f * t) + 0.32 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
    return np.tanh((0.62 * sub * env + 0.75 * s * contour(n, 0.001, 0.03, dur)) * 1.3) * vel


# ---------------------------------------------------------------- drums

def membrane(f, vel=0.8, decay=0.3, drop=0.25, stick=0.4, tone=0.5, length=None):
    """A struck skin: inharmonic modes, tension that relaxes after the hit, and the stick itself."""
    n = int(SR * (length or decay * 4.5))
    t = np.arange(n) / SR
    bend = 1 + drop * vel * np.exp(-t / 0.028)
    phase = 2 * np.pi * np.cumsum(f * bend) / SR
    out = np.zeros(n)
    for ratio, level, fast in ((1, 1, 1), (1.593, 0.55, 1.7), (2.136, 0.42, 2.2), (2.296, 0.22, 2.5),
                               (2.653, 0.2, 3), (3.156, 0.14, 3.8), (3.6, 0.1, 4.6)):
        out += np.sin(phase * ratio + rng.uniform(0, 1)) * level * (tone if ratio > 1 else 1) * np.exp(-t / decay * fast)
    crack = band(rng.normal(0, 1, n), 900, 6500) * np.exp(-t / 0.011) * stick * 1.6
    slap = band(rng.normal(0, 1, n), 250, 1800) * np.exp(-t / 0.035) * stick * 0.7
    out = (out + crack + slap) * np.clip(t / 0.0008, 0, 1)
    return out / (np.abs(out).max() + 1e-9) * vel


def dhol(stroke, vel=0.8):
    j = rng.uniform(0.985, 1.015)
    if stroke == 'G':  # both heads
        a, b = dhol('D', vel), dhol('T', vel * 0.75)
        a[: len(b)] += b[: len(a)]
        return a
    if stroke == 'D':  # bass head, curved stick
        return membrane(74 * j, vel, 0.24, 0.55, 0.22, 0.5)
    if stroke == 'T':  # treble head, thin cane
        return membrane(318 * j, vel, 0.055, 0.12, 1.0, 0.95, 0.3)
    return membrane(300 * j, vel * 0.55, 0.035, 0.08, 1.2, 0.8, 0.2)  # 'k' ghost


def daman(high, vel=0.8):
    """The pair of small kettledrums that play for polo in Baltistan."""
    return membrane((232 if high else 128) * rng.uniform(0.99, 1.01), vel, 0.1 if high else 0.17, 0.18, 0.75, 0.75)


def frame(stroke, vel=0.8):
    """Frame drum with small jingles."""
    n = int(SR * 0.5)
    t = np.arange(n) / SR
    skin = membrane(96 if stroke == 'D' else 240, 1, 0.2 if stroke == 'D' else 0.05, 0.2, 0.25 if stroke == 'D' else 0.9, 0.6, 0.5)
    ring = np.zeros(n)
    for f in (5230, 6110, 7420, 8800, 9900):
        ring += np.sin(2 * np.pi * f * rng.uniform(0.99, 1.01) * t + rng.uniform(0, 6)) * np.exp(-t / 0.05)
    out = skin + (ring * 0.05 + band(rng.normal(0, 1, n), 5000, 12000) * np.exp(-t / 0.04) * 0.2) * (0.6 if stroke == 'D' else 1)
    return out / np.abs(out).max() * vel


def kick(vel=0.9, f=52):
    n = int(SR * 0.42)
    t = np.arange(n) / SR
    out = np.sin(2 * np.pi * np.cumsum(f * (1 + 3.4 * np.exp(-t / 0.018) + 0.5 * np.exp(-t / 0.07))) / SR) * np.exp(-t / 0.13)
    out += band(rng.normal(0, 1, n), 1800, 7000) * np.exp(-t / 0.004) * 0.35
    return np.tanh(out * 1.6) * vel


def snare(vel=0.8, wide=1.0):
    n = int(SR * 0.4)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * np.cumsum(186 * (1 + 0.35 * np.exp(-t / 0.012))) / SR) * np.exp(-t / 0.06)
    body += 0.5 * np.sin(2 * np.pi * 331 * t) * np.exp(-t / 0.04)
    wires = band(rng.normal(0, 1, n), 1300, 9500) * np.exp(-t / (0.075 * wide))
    out = body * 0.8 + wires * 1.15
    return out / np.abs(out).max() * vel


def clap(vel=0.7, people=7, spread=0.012):
    n = int(SR * 0.3)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for _ in range(people):
        at = int(abs(rng.normal(0, spread)) * SR)
        c = rng.uniform(1000, 1900)
        s = band(rng.normal(0, 1, n), c * 0.7, c * 2.2) * np.exp(-t / rng.uniform(0.012, 0.03))
        out[at:] += s[: n - at]
    return out / np.abs(out).max() * vel


def hat(vel=0.5, open_=False):
    n = int(SR * (0.42 if open_ else 0.09))
    t = np.arange(n) / SR
    metal = sum(np.sign(np.sin(2 * np.pi * f * t + rng.uniform(0, 6))) for f in (3170, 4210, 5410, 6130, 7990, 9210))
    out = band(metal * 0.2 + rng.normal(0, 1, n), 7000, 15000) * np.exp(-t / (0.12 if open_ else 0.02))
    return out / np.abs(out).max() * vel


def shaker(vel=0.4):
    n = int(SR * 0.12)
    t = np.arange(n) / SR
    return band(rng.normal(0, 1, n), 4500, 12000) * np.clip(t / 0.018, 0, 1) * np.exp(-np.clip(t - 0.018, 0, 1) / 0.02) * vel * 0.8


def boom(vel=0.9, length=3.0):
    """Low cinematic hit built from a slack skin."""
    n = int(SR * length)
    t = np.arange(n) / SR
    s = membrane(36.7, 1, 0.8, 0.9, 0.25, 0.4, length) + 0.6 * membrane(73.4, 1, 0.45, 0.6, 0.3, 0.5, length)
    s += band(rng.normal(0, 1, n), 60, 500) * np.exp(-t / 0.16) * 0.6
    return np.tanh(s * 1.2) * vel


def shimmer(length, vel=0.4, rise=True):
    """Cymbal swell or crash made of dense high noise bands."""
    n = int(SR * length)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    for c in range(2):
        for lo, hi, d in ((2600, 5200, 0.5), (5200, 9500, 0.42), (9500, 15000, 0.3)):
            env = (t / length) ** 3.2 if rise else np.exp(-t / (length * d * 0.7))
            out[c] += band(rng.normal(0, 1, n), lo, hi) * env
    if rise:
        out[:, -300:] *= np.linspace(1, 0, 300)
    return out / np.abs(out).max() * vel


# ---------------------------------------------------------------- processing (all circular)

def band(x, lo, hi):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(x.shape[-1], 1 / SR)
    X *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1)) ** 4) / np.sqrt(1 + (f / hi) ** 4)
    return np.fft.irfft(X, x.shape[-1])


def eq(x, bells=(), low=0, high=0, shelf=None):
    """Zero-phase bells (freq, octaves, dB), high/low cut and one high shelf (freq, dB)."""
    X = np.fft.rfft(x)
    f = np.maximum(np.fft.rfftfreq(x.shape[-1], 1 / SR), 1)
    g = np.zeros(len(f))
    for c, width, db in bells:
        g += db * np.exp(-((np.log2(f / c) / (width / 1.665)) ** 2))
    if shelf:
        g += shelf[1] / (1 + (shelf[0] / f) ** 2)
    g = 10 ** (g / 20)
    if low:
        g /= np.sqrt(1 + (low / f) ** 6)
    if high:
        g /= np.sqrt(1 + (f / high) ** 6)
    return np.fft.irfft(X * g, x.shape[-1])


def room(seconds=1.6, pre=0.018, dark=4200, seed=7):
    r = np.random.default_rng(seed)
    n = int(SR * seconds * 1.25)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    for c in range(2):
        for lo, hi, k in ((120, 600, 1.0), (600, 2200, 0.9), (2200, dark * 1.6, 0.55)):
            out[c] += band(r.normal(0, 1, n), lo, hi) * np.exp(-t * 6.9 / (seconds * k))
        for j in range(7):
            at = int(SR * (0.007 + 0.011 * j + r.uniform(0, 0.006)))
            out[c, at] += (9 - j) * 0.35 * r.choice([-1, 1])
    out = np.pad(out, ((0, 0), (int(pre * SR), 0)))
    return out / np.sqrt((out ** 2).sum(1, keepdims=True))


def wrap_convolve(x, ir):
    n = x.shape[-1]
    if ir.shape[-1] > n:
        m = -(-ir.shape[-1] // n) * n
        ir = np.pad(ir, ((0, 0), (0, m - ir.shape[-1]))).reshape(2, -1, n).sum(1)
    return np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(ir, n), n)


@njit(cache=True)
def _gain(level, threshold, ratio, attack, release):
    out = np.empty(len(level))
    g = 0.0
    # Two passes settle the envelope, so the end of a loop meets its beginning.
    for _ in range(2):
        for i in range(len(level)):
            over = level[i] - threshold
            want = over * (1 - 1 / ratio) if over > 0 else 0.0
            c = attack if want > g else release
            g += (want - g) * c
            out[i] = g
    return out


def compress(x, threshold=-18, ratio=2.5, attack=0.012, release=0.16, key=None):
    k = x if key is None else key
    level = np.sqrt(np.mean(np.atleast_2d(k) ** 2, axis=0) + 1e-10)
    g = _gain(20 * np.log10(level), threshold, ratio, 1 - math.exp(-1 / (SR * attack)), 1 - math.exp(-1 / (SR * release)))
    return x * 10 ** (-g / 20)


def limit(x, ceiling=0.84):
    """Look-ahead peak limiter."""
    n = x.shape[-1]
    need = np.minimum(1, ceiling / (np.abs(x).max(0) + 1e-9))
    w = int(SR * 0.004)
    held = need.copy()
    for s in range(1, w + 1, 8):
        held = np.minimum(held, np.minimum(np.roll(need, s), np.roll(need, -s)))
    pad = np.concatenate([held[-w:], held, held[:w]])
    soft = np.convolve(pad, np.hanning(2 * w + 1) / np.hanning(2 * w + 1).sum(), 'valid')
    return np.clip(x * soft[:n], -ceiling, ceiling)


class Mix:
    """Stereo stems on one circular (or open-ended) timeline."""

    def __init__(self, seconds, bpm, loop=True):
        self.n = int(round(seconds * SR))
        self.loop = loop
        self.beat = 60 / bpm
        self.stems = {}

    def add(self, stem, at, sound, gain=1.0, pan=0.0, human=0.005):
        """Place a sound at a time in beats, a few milliseconds early or late like a player would."""
        buf = self.stems.setdefault(stem, np.zeros((2, self.n)))
        i = int((at * self.beat + float(np.clip(rng.normal(0, human), -0.014, 0.014) if human else 0)) * SR)
        if sound.ndim == 1:
            a = (pan + 1) * math.pi / 4
            sound = np.stack([sound * math.cos(a), sound * math.sin(a)]) * 1.2
        elif pan:
            sound = sound * np.array([[min(1, 1 - pan)], [min(1, 1 + pan)]])
        if not self.loop:
            i = max(0, i)
        left = sound.shape[1]
        s = 0
        while left > 0:
            j = (i + s) % self.n if self.loop else i + s
            if j >= self.n:
                break
            m = min(left, self.n - j)
            buf[:, j : j + m] += sound[:, s : s + m] * gain
            s += m
            left -= m


def master(x, lufs, loop, peak=0.84):
    x = eq(x, [(320, 1.3, -1.2), (3000, 1.6, 0.6)], low=34, shelf=(9000, 1.0))
    x = compress(x, -17, 1.8, 0.025, 0.22)
    for _ in range(4):
        x = limit(x * 10 ** ((lufs - loudness(x)) / 20), peak)
    return x


def loudness(x):
    """Integrated loudness, ITU-R BS.1770 with both gates."""
    from scipy.signal import lfilter
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x)
    y = lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], y)
    size, hop = int(0.4 * SR), int(0.1 * SR)
    p = np.array([np.mean(y[:, i : i + size] ** 2, axis=1).sum() for i in range(0, max(1, y.shape[1] - size), hop)]) + 1e-12
    l = -0.691 + 10 * np.log10(p)
    p, l = p[l > -70], l[l > -70]
    if not len(p):
        return -70
    keep = l > -0.691 + 10 * np.log10(p.mean()) - 10
    return -0.691 + 10 * np.log10(p[keep].mean())

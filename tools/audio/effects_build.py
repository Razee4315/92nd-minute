"""Turns the raw sound takes into game assets: longer terrace textures, single footsteps, trimmed strikes."""
import os
import subprocess
import numpy as np
from effects import RAW
from synth import SR, band, compress, eq, limit, loudness, membrane
from voice import ROOT

OUT = os.path.join(ROOT, 'public', 'audio')
PAD = 0.25
rng = np.random.default_rng(16)


def raw(name):
    data = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(RAW, name + '.mp3'), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                          capture_output=True, check=True).stdout
    return np.frombuffer(data, np.float32).reshape(-1, 2).T.copy()


def speed(x, rate):
    n = int(x.shape[1] / rate)
    at = np.arange(n) * rate
    return np.stack([np.interp(at, np.arange(x.shape[1]), c) for c in x])


def write(name, x, rate=32000, kbps=96, mono=True):
    if mono:
        x = x.mean(0, keepdims=True)
    path = os.path.join(OUT, name + '.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', str(x.shape[0]), '-ar', str(SR), '-i', '-', '-ar', str(rate),
                    '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', path], input=x.T.astype(np.float32).tobytes(), check=True)
    print(f'{name}: {x.shape[1] / SR:.2f} s, {os.path.getsize(path) // 1024} KB, peak {np.abs(x).max():.2f}')


def shot(x, start=0.0, length=None, fade=0.03, peak=0.8, attack=0.0008):
    """One hit: cut, short fades, fixed peak."""
    x = x[:, int(start * SR):][:, : int(length * SR) if length else None].copy()
    a, f = max(1, int(attack * SR)), int(fade * SR)
    x[:, :a] *= np.linspace(0, 1, a)
    x[:, -f:] *= np.linspace(1, 0, f)
    return x / np.abs(x).max() * peak


def onset(x, level=0.12):
    m = np.abs(x).max(0)
    return max(0, np.argmax(m > m.max() * level) / SR - 0.002)


def texture(source, seconds, layers=3):
    """A longer, evenly restless crowd out of a short one: overlapping pieces from random places, wrapped into a loop."""
    n = int(seconds * SR)
    out = np.zeros((2, n))
    for k in range(layers):
        x = speed(source, (1.0, 0.93, 1.07)[k % 3])
        count = round(seconds / 2.8)
        step = n / count
        size = int(step * 2)
        shape = np.sin(np.linspace(0, np.pi, size)) ** 1.0
        for i in range(count):
            at = int(rng.integers(0, x.shape[1] - size))
            piece = x[:, at : at + size] * shape * rng.uniform(0.8, 1.15)
            if rng.random() < 0.5:
                piece = piece[::-1]
            where = (int(i * step + k * step / layers) + np.arange(size)) % n
            out[:, where] += piece
    return out


def level(x, lufs, peak=0.84):
    for _ in range(4):
        x = limit(x * 10 ** ((lufs - loudness(x)) / 20), peak)
    return x


def build():
    # Claps stand far above the voices in the raw take; press them back into the crowd first.
    crowd = compress(raw('terrace'), -34, 4, 0.0008, 0.09)
    bed = compress(texture(crowd, 24), -24, 2.5, 0.002, 0.12)
    bed = level(eq(bed, [(1100, 2, 1.5)], low=130, high=11000), -18)
    p = int(PAD * SR)
    write('terrace', np.concatenate([bed[:, -p:], bed, bed[:, :p]], axis=1), kbps=80, mono=False)

    first, rise, claps, ooh = raw('terrace_goal'), raw('terrace_rise'), raw('applause'), raw('terrace_ooh')
    n = int(8.2 * SR)
    goal = np.zeros((2, n))
    for x, at, gain in ((first, 0, 1), (speed(first, 0.92)[::-1], 0.45, 0.75), (speed(first, 1.06), 1.7, 0.6),
                        (speed(first, 0.96)[::-1], 2.9, 0.42), (rise, 0.9, 0.4), (rise[::-1], 3.2, 0.3), (claps, 2.2, 1.0), (claps[::-1], 4.6, 0.8)):
        i = int(at * SR)
        m = min(x.shape[1], n - i)
        y = x[:, :m].copy()
        f = min(m, int(0.25 * SR)) if at else 1
        y[:, :f] *= np.linspace(0, 1, f)
        goal[:, i : i + m] += y * gain
    goal[:, -int(2.2 * SR):] *= np.linspace(1, 0, int(2.2 * SR)) ** 1.4
    write('terrace-goal', level(eq(compress(goal, -20, 2, 0.01, 0.2), low=110), -11.5), kbps=96, mono=False)

    two = np.zeros((2, int(2.9 * SR)))
    for x, at, gain in ((ooh, 0, 1), (speed(ooh, 0.94)[::-1], 0.07, 0.8), (speed(ooh, 1.08), 0.03, 0.5)):
        i = int(at * SR)
        m = min(x.shape[1], two.shape[1] - i)
        two[:, i : i + m] += x[:, :m] * gain
    write('terrace-ooh', level(shot(two, 0, fade=0.5), -13.5), kbps=80, mono=False)
    write('terrace-rise', level(shot(rise, 0, fade=0.5, attack=0.15), -13), kbps=80, mono=False)
    write('applause', level(shot(compress(claps, -26, 2.5, 0.001, 0.08), 0, fade=0.8, attack=0.2), -16), kbps=80, mono=False)

    volley = raw('volley')
    write('volley', shot(eq(volley, [(95, 1, 2), (2600, 1.3, 3)], low=45), onset(volley), 0.26))
    bounce = raw('bounce_dirt')
    write('dirtbounce', shot(eq(bounce, [(1800, 1.5, 4)], low=70), onset(bounce), 0.2))
    clash = raw('clash')
    write('clash', shot(clash, onset(clash), 0.32, 0.08))
    slide = raw('slide_dirt')
    write('dirtslide', shot(eq(slide, low=140, shelf=(8000, -2)), 0.36, 0.78, 0.22, 0.8, 0.02))
    mesh = eq(raw('net'), low=320, shelf=(4000, 3))
    write('mesh', shot(mesh, 0, 0.75, 0.3))

    steps = eq(raw('steps_dirt'), low=90)
    env = np.abs(steps).max(0)
    for i, at in enumerate((0.74, 1.02, 1.31)):
        a = int((at - 0.05) * SR)
        peak = a + int(np.argmax(env[a : a + int(0.1 * SR)]))
        write(f'soil{i + 1}', shot(steps, peak / SR - 0.012, 0.15, 0.05, 0.7, 0.003), kbps=64)
        # Grass: the same weight on a softer heel, then blades brushing past the boot.
        n = int(0.17 * SR)
        t = np.arange(n) / SR
        heel = membrane(88 + 7 * i, 1, 0.022, 0.2, 0.1, 0.3, 0.17)
        blades = band(rng.normal(0, 1, n), 1500 + 200 * i, 6500) * np.exp(-((t - 0.035 - 0.004 * i) / 0.028) ** 2)
        blades *= 0.6 + 0.4 * np.convolve(np.abs(rng.normal(0, 1, n)), np.ones(90) / 90, 'same')
        turf = np.stack([heel * 0.8 + blades * 0.35] * 2)
        write(f'turf{i + 1}', shot(turf, 0, 0.16, 0.05, 0.7, 0.002), kbps=64)


if __name__ == '__main__':
    build()

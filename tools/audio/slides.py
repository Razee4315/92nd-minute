"""The two slide tackles, made from filtered noise: a soft body thud, then a short muffled swish.

    python tools/audio/slides.py
Writes public/audio/slide.mp3 (grass) and dirtslide.mp3 (soil). Needs numpy and ffmpeg.
"""
import subprocess
import numpy as np

RATE = 32000


def band(noise, low, high, soft=0.35):
    """Noise between two frequencies with gentle shoulders, so nothing hisses or whistles."""
    f = np.fft.rfftfreq(len(noise), 1 / RATE)
    x = np.log2(np.maximum(f, 1))
    gain = 1 / (1 + np.exp(-(x - np.log2(low)) / soft)) / (1 + np.exp((x - np.log2(high)) / soft))
    return np.fft.irfft(np.fft.rfft(noise) * gain, len(noise))


def swell(t, attack, decay):
    return np.clip(t / attack, 0, 1) ** 1.5 * np.exp(-np.maximum(t - attack, 0) / decay)


def make(name, seconds, low, high, seed, grit):
    rng = np.random.default_rng(seed)
    t = np.arange(int(RATE * seconds)) / RATE
    thud = np.sin(2 * np.pi * (62 * t + 9 * (1 - np.exp(-t * 26)))) * swell(t, 0.012, 0.055)
    # The pitch of the rub falls as the player slows down.
    early, late = band(rng.standard_normal(len(t)), low, high), band(rng.standard_normal(len(t)), low * 0.7, high * 0.6)
    early, late = early / early.std(), late / late.std()
    turn = np.clip(t / seconds, 0, 1)
    rub = (early * (1 - turn) + late * turn) * swell(t, 0.07, seconds * 0.24)
    # Slow unevenness, like cloth and turf catching and letting go.
    uneven = band(rng.standard_normal(len(t)), 5, 17)
    rub *= 1 + 0.28 * uneven / uneven.std()
    out = 0.55 * thud + 0.16 * rub
    for at in rng.uniform(0.05, seconds * 0.55, grit):
        # A few small stones, dull and quiet.
        i = int(at * RATE)
        n = min(len(t) - i, 420)
        click = band(rng.standard_normal(420), 500, 1500)[:n]
        out[i:i + n] += 0.045 * click / click.std() * np.exp(-np.arange(n) / 90)
    out *= np.clip((seconds - t) / 0.06, 0, 1)
    out *= 0.5 / np.abs(out).max()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
                    '-b:a', '64k', f'public/audio/{name}.mp3'], input=out.astype(np.float32).tobytes(), check=True)


make('slide', 0.55, 170, 850, 7, 0)
make('dirtslide', 0.6, 230, 1150, 11, 6)

"""Prepare the CC0 soundtrack from archived public-domain source files.

Run python tools/music-master.py /path/to/masters /path/to/music.
Use the filenames and checksums below. Requires NumPy and FFmpeg with libmp3lame.
See public/music/CREDITS.txt. No network requests are made.
"""
from pathlib import Path
from hashlib import sha256
import subprocess
import sys
import numpy as np

RATE = 48000
SOURCES = {
    'good': '1278ca58edeb7003150629baf593461314b41d41fe987ac3e133eea4ac316303',
    'onfoot': '49be91c8ab2eb0733d0d93eb668ad77a038ac6a76590d2c2fb4c0c07b4e3cd0d',
    'never': '7cd6f694bb7004674e8c80dde447a9c04487991a2b1f2c5f9f8b473fe124c4c9',
}

def run(*args, data=None):
    return subprocess.run(['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error',
                           '-threads', '1', '-filter_threads', '1', *map(str, args)],
                          input=data, check=True, stdout=subprocess.PIPE).stdout

def read(path, offset, duration):
    pcm = run('-ss', f'{offset:.9f}', '-i', path, '-t', f'{duration:.9f}', '-ac', 2,
              '-ar', RATE, '-f', 'f32le', 'pipe:1')
    return np.frombuffer(pcm, dtype='<f4').reshape(-1, 2)

def master(track, name, start, seconds, db, cross=0., fade=.7):
    source = src / (track+'-cc0.mp3')
    samples = round(RATE * seconds)
    pad = round(RATE * cross)
    y = read(source, start - cross, seconds + cross + .03)
    if len(y) < samples + pad:
        raise RuntimeError('Source too short for ' + name)
    body = y[pad:pad+samples].copy()
    if pad:
        # Blend into the bar before the in-point. Equal-gain windows avoid
        # doubling coherent bass. Put the decoder margins outside the loop.
        u = np.sin(np.linspace(0, np.pi / 2, pad, dtype=np.float32))[:, None]**2
        body[-pad:] += (y[:pad] - body[-pad:]) * u
        body = np.pad(body, ((RATE//4, RATE//4), (0, 0)), mode='wrap')
    else:
        body[:960] *= np.linspace(0, 1, 960, dtype=np.float32)[:, None]
        tail = round(RATE*fade)
        body[-tail:] *= np.cos(np.linspace(0, np.pi / 2, tail, dtype=np.float32))[:, None]**2
    body -= body.mean(axis=0, dtype=np.float64)
    rms = float(np.sqrt(np.mean(body*body)))
    body *= min(10**(db/20)/rms, .78/float(np.abs(body).max()))
    target = output / (name+'.mp3')
    run('-y', '-f', 'f32le', '-ar', RATE, '-ac', 2, '-i', 'pipe:0', '-map_metadata', -1,
        '-c:a', 'libmp3lame', '-threads', 1, '-b:a', '128k', '-write_xing', 1, target,
        data=body.tobytes())
    played = read(target, 0, len(body)/RATE + .1)
    if len(played) != len(body) or np.max(np.abs(played)) > .94:
        raise RuntimeError('Bad MP3 delay, padding or peak for ' + name)
    if pad:
        # Both sides of the wrap must reproduce the same decoded audio.
        quarter = RATE // 4
        rms_error = np.mean((played[1800:quarter*2-1800] -
                             played[-quarter*2+1800:-1800])**2)**.5
        if rms_error > .018:
            raise RuntimeError('Loop overlap error for ' + name)
        print(name, 'decoded wrap RMS error', round(float(rms_error), 6))
    print(name, len(played), 'frames, dB RMS', round(float(10*np.log10(np.mean(played**2))), 2),
          'peak', round(float(np.max(abs(played))), 4))

if __name__ == '__main__':
    src, output = map(Path, sys.argv[1:3])
    for key, digest in SOURCES.items():
        if sha256((src/(key+'-cc0.mp3')).read_bytes()).hexdigest() != digest:
            raise ValueError('Unexpected source for ' + key)
    output.mkdir(parents=True, exist_ok=True)
    master('good', 'menu', 10.58, 80*60/90, -18.7, cross=.165)
    master('onfoot', 'halftime', 11.48, 48*60/83, -19.7, cross=.23)
    master('never', 'entrance', 32.97, 42.75, -19.6, fade=1.6)
    master('never', 'sting', 32.98, 3.44, -20.8, fade=.45)
    master('onfoot', 'victory', 34.64, 12.5, -19.3, fade=1.1)
    master('onfoot', 'defeat', .05, 11.52, -21, fade=1.35)
    master('never', 'trophy', 86.98, 16, -19, fade=1.15)

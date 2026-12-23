"""Composes and renders the game's music.  python tools/audio/score.py [cue ...] [--wav] [--encode]

Masters go to artifacts/audio/music, MP3s to public. --wav stops at the masters; --encode only re-encodes them.

One tune runs through everything: an eight-bar melody in D minor pentatonic, phrased 3+3+2 like the hand
drums that play for polo in Baltistan. The menu plays it as a groove, the walkout as an anthem, half-time
on a quiet lute, and the short cues quote its opening. Loops are padded with their own wrap-around at both
ends so gameAudio.ts can set loop points inside the decoded buffer and never meet encoder padding.
"""
import os
import subprocess
import sys
import numpy as np
from synth import *

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PAD = 0.25  # seconds of wrap-around on each side of a loop; matches LOOP_PAD in gameAudio.ts

# (bar, eighth, length in eighths, note)
THEME = [
    (0, 0, 3, 'D5'), (0, 3, 3, 'C5'), (0, 6, 2, 'A4'),
    (1, 0, 2, 'G4'), (1, 2, 1, 'A4'), (1, 3, 3, 'C5'), (1, 6, 2, 'A4'),
    (2, 0, 3, 'D5'), (2, 3, 3, 'F5'), (2, 6, 1, 'E5'), (2, 7, 1, 'D5'),
    (3, 0, 2, 'C5'), (3, 2, 5, 'A4'),
    (4, 0, 3, 'D5'), (4, 3, 3, 'C5'), (4, 6, 2, 'A4'),
    (5, 0, 2, 'G4'), (5, 2, 1, 'F4'), (5, 3, 3, 'G4'), (5, 6, 2, 'A4'),
    (6, 0, 3, 'F4'), (6, 3, 1, 'G4'), (6, 4, 2, 'A4'), (6, 6, 2, 'C5'),
    (7, 0, 1, 'A4'), (7, 1, 1, 'G4'), (7, 2, 1, 'F4'), (7, 3, 4, 'D4'),
]
CALL = [
    (0, 0, 4, 'F5'), (0, 4, 4, 'A5'), (1, 0, 5, 'G5'), (1, 5, 1, 'F5'), (1, 6, 2, 'E5'),
    (2, 0, 4, 'F5'), (2, 4, 2, 'E5'), (2, 6, 2, 'D5'), (3, 0, 7, 'C5'),
    (4, 0, 4, 'F5'), (4, 4, 4, 'A5'), (5, 0, 4, 'G5'), (5, 4, 4, 'C6'),
    (6, 0, 2, 'Bb5'), (6, 2, 2, 'A5'), (6, 4, 2, 'G5'), (6, 6, 2, 'E5'), (7, 0, 7, 'D5'),
]
CHORDS = [  # bass, inner voices
    ('D2', ('D3', 'A3', 'F4')), ('C2', ('C3', 'G3', 'E4')), ('Bb1', ('Bb2', 'F3', 'D4')), ('F2', ('F3', 'C4', 'A4')),
    ('D2', ('D3', 'A3', 'F4')), ('C2', ('C3', 'G3', 'E4')), ('Bb1', ('Bb2', 'F3', 'D4')), ('D2', ('D3', 'A3', 'F4')),
]
ORDER = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def shift(note, semis):
    base = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}[note[0]] + (note.count('#') - note[1:].count('b'))
    m = base + 12 * int(note[-1]) + semis
    return ORDER[m % 12] + str(m // 12)


def lute_melody(m, bars, at, gain=0.6, octave=0, pan=-0.12, stem='lead'):
    prev = None
    for bar, e, length, note in bars:
        n = shift(note, octave)
        when = at + bar * 4 + e / 2
        slide = 2 if length >= 3 and rng.random() < 0.5 else 0
        vel = 0.78 + 0.14 * (e in (0, 3, 6)) + rng.normal(0, 0.03)
        m.add(stem, when, pluck(n, length / 2 * m.beat * 1.02, vel, 0.62, slide, 1.05, 14 if length > 3 else 5), gain, pan)
        if length >= 3 and rng.random() < 0.55:  # tremolo pick or a flick from the note above
            if rng.random() < 0.5:
                for k in range(1, 4):
                    m.add(stem, when + length / 2 - 1 + k * 0.25, pluck(n, 0.2 * m.beat, 0.42 + 0.05 * k, 0.55, 0, 0.6), gain * 0.7, pan)
            else:
                m.add(stem, when - 0.09, pluck(shift(n, 2 if n[0] != 'A' else 3), 0.06, 0.4, 0.6, 0, 0.3), gain * 0.6, pan)
        prev = n


def lute_riff(m, at, bars, gain=0.34, pan=0.34, busy=1.0):
    """Drone and chord tones in sixteenths, accented 3+3+2."""
    for b in range(bars):
        root, tones = CHORDS[b % 8]
        pool = [shift(root, 12), tones[1], shift(tones[0], 12), tones[2]]
        pattern = [0, None, 1, 2, None, 3, 0, None, 2, 1, None, 3, 0, 2, 1, None]
        for s, p in enumerate(pattern):
            if p is None or (busy < 1 and s not in (0, 3, 6, 8, 11, 14)):
                continue
            accent = s in (0, 6, 12)
            swing = 0.018 if s % 2 else 0
            m.add('riff', at + b * 4 + s / 4 + swing, pluck(pool[p], 0.3 * m.beat, 0.85 if accent else 0.52, 0.45, 0, 0.6), gain, pan)


def hand_drums(m, at, bars, gain=0.6, fill=True, light=False):
    """Dhol with a pair of kettledrums answering, two-bar phrases."""
    one = 'D.kTk.D.T.D.T.kk'
    two = 'D.kTk.D.TkDkT.TT'
    for b in range(bars):
        line = two if b % 2 else one
        if fill and b % 8 == 7:
            line = 'D.kTk.DkGkTkGTGG'
        for s, c in enumerate(line):
            if c == '.':
                continue
            strong = s in (0, 6, 12)
            v = (0.92 if strong else 0.66) * (0.6 if light else 1) + rng.normal(0, 0.035)
            m.add('dhol', at + b * 4 + s / 4 + (0.02 if s % 2 else 0), dhol(c, max(0.2, v)), gain, -0.08 if c in 'DG' else 0.14, 0.004)
        for s, hi in ((3, 1), (6, 0), (11, 1), (14, 1), (15, 0)):
            if not light or s in (6, 14):
                m.add('daman', at + b * 4 + s / 4, daman(hi, 0.55 + 0.1 * (s == 6) + rng.normal(0, 0.03)), gain * 0.55, 0.42)


def kit(m, at, bars, gain=0.8, full=True):
    for b in range(bars):
        for s in (0, 6, 10) if b % 2 == 0 else (0, 6, 8, 11):
            m.add('kick', at + b * 4 + s / 4, kick(0.95 if s in (0, 8, 10) else 0.8), gain, 0, 0.002)
        for s in (4, 12):
            m.add('snare', at + b * 4 + s / 4, snare(0.8), gain * 0.62, 0.03, 0.003)
            m.add('snare', at + b * 4 + s / 4 + 0.012, clap(0.7), gain * 0.34, -0.1, 0.004)
        if full:
            for s in range(16):
                v = (0.5 if s % 4 == 2 else 0.24 + 0.1 * (s % 2 == 0)) + rng.normal(0, 0.03)
                if s == 14 and b % 4 == 3:
                    m.add('hat', at + b * 4 + s / 4, hat(0.42, True), gain * 0.3, 0.28)
                else:
                    m.add('hat', at + b * 4 + s / 4 + (0.02 if s % 2 else 0), hat(max(0.08, v)), gain * 0.32, 0.24, 0.003)
        for s in range(0, 16, 2):
            m.add('hat', at + b * 4 + s / 4 + 0.01, shaker(0.5 if s % 4 else 0.32), gain * 0.3, -0.35, 0.006)


def bass_line(m, at, bars, gain=0.62, sparse=False):
    for b in range(bars):
        root = CHORDS[b % 8][0]
        up = CHORDS[(b + 1) % 8][0]
        if sparse:
            m.add('bass', at + b * 4, bass(root, 2.6 * m.beat, 0.8), gain, 0, 0.004)
            m.add('bass', at + b * 4 + 3, bass(root, 0.8 * m.beat, 0.6), gain, 0, 0.004)
            continue
        for s, l, semis, v in ((0, 5, 0, 0.95), (6, 3, 0, 0.82), (10, 1.6, 12, 0.62), (12, 1.8, 0, 0.8), (14, 1.7, 7, 0.7)):
            n = shift(root, semis)
            if s == 14 and b % 4 == 3:
                n = shift(up, -2)
            m.add('bass', at + b * 4 + s / 4, bass(n, l / 4 * m.beat * 0.93, v + rng.normal(0, 0.02), 1 if s == 10 else 0), gain, 0, 0.003)


def pads(m, at, bars, gain=0.22, kind='strings', octave=0, attack=0.5):
    for b in range(bars):
        for j, n in enumerate(CHORDS[b % 8][1]):
            m.add('pad', at + b * 4, ensemble(shift(n, octave), 4 * m.beat * 0.98, 0.7, kind, attack, 0.5), gain, (j - 1) * 0.3, 0.01)


def reed(m, bars, at, gain=0.3, pan=0.2, octave=0):
    last = None
    for bar, e, length, note in bars:
        n = shift(note, octave)
        grace = shift(n, 2 if n[0] in 'DGC' else 3 if n[0] in 'AE' else 2) if length >= 3 else last
        m.add('reed', at + bar * 4 + e / 2, surna(n, length / 2 * m.beat * 0.96, 0.8 + rng.normal(0, 0.03), grace), gain, pan, 0.007)
        last = n


# Balance shared by every cue: the tune sits on top, the low end stays under it on a phone speaker.
LEVEL = {'bass': 0.52, 'kick': 0.72, 'boom': 0.6, 'dhol': 0.85, 'lead': 1.35, 'riff': 1.25, 'reed': 1.25, 'hat': 1.3, 'snare': 1.05, 'cym': 1.1}


def finish(m, lufs, wet=None, space=1.7, glue=None, levels=None):
    """Tone each stem, send to one shared room, then master."""
    wet = {'lead': 0.2, 'riff': 0.16, 'reed': 0.34, 'pad': 0.3, 'choir': 0.4, 'horns': 0.32, 'dhol': 0.13, 'daman': 0.2,
           'snare': 0.12, 'boom': 0.25, 'claps': 0.25, 'cym': 0.2, 'kick': 0.02, 'bass': 0.0, 'hat': 0.06, **(wet or {})}
    tone = {
        'lead': dict(low=140, bells=[(2600, 1.2, 1.5)]), 'riff': dict(low=170, bells=[(700, 1.5, -2)], shelf=(6000, 1.5)),
        'reed': dict(low=350, bells=[(3000, 1.0, -2.5)], high=9000), 'pad': dict(low=190, bells=[(1200, 2, -2)], high=8000),
        'dhol': dict(low=48, bells=[(85, 1, 2), (420, 1.2, -3), (2800, 1.2, 2)]), 'daman': dict(low=95),
        'bass': dict(low=36, bells=[(700, 1.4, 2)], high=3500), 'kick': dict(low=32, bells=[(58, 0.8, 1.5), (330, 1, -3)]),
        'snare': dict(low=130), 'hat': dict(low=3500), 'horns': dict(low=90, high=7500), 'choir': dict(low=170, high=9000),
    }
    dry = np.zeros((2, m.n))
    send = np.zeros((2, m.n))
    duck = m.stems.get('kick')
    for name, x in m.stems.items():
        x = eq(x, **tone.get(name, {}))
        if name in ('dhol', 'snare', 'lead', 'riff'):
            x = compress(x, -20, 3, 0.012, 0.12)
        if duck is not None and name in ('bass', 'pad'):
            x = compress(x, -20, 2.2, 0.004, 0.11, key=duck)
        x = x * LEVEL.get(name, 1) * (levels or {}).get(name, 1)
        if '--stems' in sys.argv:
            print(f'    {name}: {loudness(x):.1f}')
        dry += x
        send += x * wet.get(name, 0.15)
    if not m.loop:
        send = np.pad(send, ((0, 0), (0, SR * 3)))
        dry = np.pad(dry, ((0, 0), (0, SR * 3)))
    out = dry + wrap_convolve(send, room(space)) * 1.6
    if not m.loop:
        out = out[:, : m.n]
        tail = int(SR * 0.6)
        out[:, -tail:] *= np.cos(np.linspace(0, np.pi / 2, tail)) ** 2
    return master(out, lufs, m.loop)


# ---------------------------------------------------------------- the cues

def menu():
    bpm = 104
    m = Mix(24 * 4 * 60 / bpm, bpm)
    # A: the tune on the lute over hand drums, the band slipping in underneath.
    lute_melody(m, THEME, 0, 0.62)
    hand_drums(m, 0, 8, 0.5, light=False)
    bass_line(m, 0, 4, 0.5, sparse=True)
    bass_line(m, 16, 4, 0.58)
    pads(m, 0, 8, 0.13, 'soft', 0, 0.7)
    for b in range(4, 8):
        for q in range(4):
            m.add('kick', b * 4 + q, kick(0.8), 0.62, 0, 0.002)
    m.add('cym', 28, shimmer(4 * m.beat, 0.5), 0.3, 0, 0)
    # B: full groove, the reed sings the answer, the lute drives.
    m.add('cym', 32, shimmer(2.6, 0.5, False), 0.32, 0, 0)
    reed(m, CALL, 32, 0.24)
    lute_riff(m, 32, 8, 0.36, -0.36)
    hand_drums(m, 32, 8, 0.46)
    kit(m, 32, 8, 0.72)
    bass_line(m, 32, 8, 0.62)
    pads(m, 32, 8, 0.2, 'strings', 0, 0.3)
    # C: air. Lute alone with claps, then everyone climbs back to the top.
    lute_riff(m, 64, 4, 0.3, 0.3, 0.5)
    lute_melody(m, [(b, e, l, n) for b, e, l, n in THEME if b < 4], 64, 0.5, -12, 0.0)
    pads(m, 64, 4, 0.2, 'choir', 0, 0.9)
    bass_line(m, 64, 4, 0.46, sparse=True)
    for b in range(4):
        for s in (0, 3, 6, 10, 12) if b % 2 else (0, 3, 6, 12):
            m.add('claps', 64 + b * 4 + s / 4, clap(0.7, 11, 0.016), 0.34, 0.1 * (-1) ** s, 0.006)
        m.add('daman', 64 + b * 4 + 3.5, daman(1, 0.6), 0.34, 0.4)
    lute_melody(m, [(b - 4, e, l, n) for b, e, l, n in THEME if b >= 4], 80, 0.58)
    lute_melody(m, [(b - 4, e, l, n) for b, e, l, n in THEME if b >= 4], 80, 0.3, 12, 0.3, 'riff')
    hand_drums(m, 80, 4, 0.52, fill=False)
    kit(m, 80, 3, 0.66, full=False)
    bass_line(m, 80, 4, 0.6)
    pads(m, 80, 4, 0.18, 'strings', 0, 0.3)
    for s in range(16):  # roll home
        m.add('dhol', 92 + s / 4, dhol('G' if s % 4 == 0 else 'T', 0.45 + 0.035 * s), 0.5, 0.1 * (-1) ** s, 0.004)
    m.add('cym', 88, shimmer(8 * m.beat, 0.5), 0.34, 0, 0)
    return finish(m, -16, space=1.5), True


def walkout():
    """Thirty-two seconds, cut to walkout.ts: out of the gate at 2 s, anthem at 14 s, handshakes and the coin
    from 24 s over drums alone, team board at 27 s."""
    m = Mix(34, 120, loop=False)
    at = lambda s: s / m.beat
    for n in ('D2', 'A2', 'D3'):
        m.add('pad', 0, ensemble(n, 13.6, 0.7, 'strings', 1.2, 0.5), 0.2, 0, 0)
    for e, l, n in ((0, 3, 'A4'), (3, 1, 'C5'), (4, 3, 'D5')):  # a reed calls across the valley
        m.add('reed', 0.5 + e / 2, surna(n, l / 2 * m.beat, 0.8, shift(n, 3 if n[0] == 'A' else 2)), 0.32, 0.25, 0)
    m.add('boom', 0, boom(0.8), 0.6, 0, 0)
    m.add('boom', at(2), boom(1), 0.85, 0, 0)
    m.add('cym', at(2), shimmer(2.4, 0.4, False), 0.3, 0, 0)
    for b in range(6):  # the march builds bar by bar
        line = ['D.......D.....T.', 'D...D...D..kD.TT', 'D...D..kD..kD.TT', 'D.kTD.kTD.kTD.TT', 'DkkTD.kTDkkTD.TT', 'DkkTDkkTDkTkGTGT'][b]
        for s, c in enumerate(line):
            if c != '.':
                m.add('dhol', 4 + b * 4 + s / 4, dhol(c, 0.56 + 0.06 * b + 0.12 * (s % 4 == 0)), 0.62, 0.12 if c != 'D' else -0.1, 0.004)
        for q in range(4):
            m.add('claps', 4 + b * 4 + q, clap(0.5 + 0.06 * b, 9, 0.012), 0.1 + 0.04 * b, 0.2 * (-1) ** q)
    for i, n in enumerate(('D3', 'D3', 'C3', 'D3', 'F3', 'D3', 'C3', 'D3', 'F3', 'G3')):
        m.add('horns', 8 + i * 2, ensemble(n, 1.7 * m.beat, 0.8, 'horns', 0.07, 0.16, 4), 0.15 + 0.025 * i, -0.2, 0.004)
    lute_riff(m, 12, 4, 0.34, 0.34)
    m.add('cym', at(14) - 5, shimmer(5 * m.beat, 0.6), 0.45, 0, 0)

    def anthem(start, notes, chords, big):
        m.add('boom', start, boom(1), 0.9, 0, 0)
        m.add('cym', start, shimmer(3.2, 0.5, False), 0.42, 0, 0)
        for e, l, n in notes:
            d = l / 2 * m.beat * 0.97
            m.add('horns', start + e / 2, ensemble(shift(n, -12), d, 0.85, 'horns', 0.05, 0.2, 5), 0.44, -0.16, 0.005)
            m.add('horns', start + e / 2, ensemble(n, d, 0.8, 'horns', 0.05, 0.2, 4), 0.26, 0.2, 0.005)
            m.add('choir', start + e / 2, ensemble(n, d, 0.8, 'choir', 0.09, 0.28, 7), 0.34 if big else 0.26, 0, 0.008)
            m.add('reed', start + e / 2, surna(n, d, 0.7, shift(n, 2) if l > 2 else None), 0.1, 0.3)
        for e, l, (root, tones) in chords:
            for j, n in enumerate(tones):
                m.add('pad', start + e / 2, ensemble(n, l / 2 * m.beat, 0.75, 'strings', 0.1, 0.35), 0.3, (j - 1) * 0.4, 0.006)
            m.add('bass', start + e / 2, bass(root, l / 2 * m.beat, 0.9), 0.62, 0, 0)
        for q in range(10):
            v = 0.95 if q % 4 == 0 else 0.78
            m.add('kick', start + q, kick(v), 0.6, 0, 0.002)
            if q % 2:
                m.add('snare', start + q, snare(0.8, 1.6), 0.42, 0, 0.003)
                m.add('claps', start + q, clap(0.8, 14, 0.018), 0.36, 0, 0.004)
            for s, c in enumerate('DkTk' if q % 2 == 0 else 'TkTT'):
                m.add('dhol', start + q + s / 4, dhol(c, 0.8 if s == 0 else 0.5), 0.46, 0.1 if c != 'D' else -0.1, 0.004)

    c = {k: CHORDS[i] for i, k in enumerate(('Dm', 'C', 'Bb', 'F'))}
    anthem(at(14), [(0, 3, 'D5'), (3, 3, 'C5'), (6, 2, 'A4'), (8, 2, 'G4'), (10, 1, 'A4'), (11, 3, 'C5'), (14, 5, 'A4')],
           [(0, 8, c['Dm']), (8, 6, c['C']), (14, 6, c['F'])], False)
    anthem(at(19), [(0, 3, 'D5'), (3, 3, 'F5'), (6, 2, 'E5'), (8, 2, 'D5'), (10, 1, 'C5'), (11, 3, 'A4'), (14, 5, 'D5')],
           [(0, 8, c['Bb']), (8, 6, c['F']), (14, 6, c['Dm'])], False)
    for q in range(6):  # captains and coin: the drums walk on alone
        for s, d in enumerate('D.kT' if q % 2 == 0 else 'D.TT'):
            if d != '.':
                m.add('dhol', at(24) + q + s / 4, dhol(d, 0.5 + 0.05 * q), 0.42, 0.1 if d != 'D' else -0.1, 0.004)
    for n in ('D3', 'A3', 'E4'):
        m.add('pad', at(24), ensemble(n, 3, 0.6, 'strings', 0.4, 0.4), 0.2, 0, 0)
    m.add('cym', at(27) - 4, shimmer(4 * m.beat, 0.6), 0.4, 0, 0)
    anthem(at(27), [(0, 3, 'D5'), (3, 3, 'F5'), (6, 1, 'E5'), (7, 1, 'D5'), (8, 2, 'C5'), (10, 1, 'D5'), (11, 3, 'E5')],
           [(0, 6, c['Bb']), (6, 2, c['F']), (8, 6, c['C'])], True)
    end = at(27) + 7
    for n in ('D3', 'A3', 'D4', 'F#4', 'A4', 'D5'):  # the last chord opens to major
        kind = 'horns' if n in ('D3', 'A3', 'D4') else 'choir'
        m.add(kind, end, ensemble(n, 1.75, 0.8, kind, 0.05, 0.4, 6), 0.32, 0, 0)
        m.add('pad', end, ensemble(n, 1.75, 0.8, 'strings', 0.05, 0.4), 0.24, 0, 0)
    m.add('boom', end, boom(1), 0.95, 0, 0)
    m.add('bass', end, bass('D2', 1.8, 0.9), 0.6, 0, 0)
    m.add('cym', end, shimmer(3, 0.5, False), 0.42, 0, 0)
    return finish(m, -15, space=2.3, levels={'kick': 0.9}), False


def goal():
    """Short sting under the crowd: a dhol flam, brass on the tune's first three notes, a reed flourish."""
    m = Mix(5.2, 120, loop=False)
    m.add('boom', 0, boom(1, 2), 0.7, 0, 0)
    m.add('cym', 0, shimmer(2.6, 0.5, False), 0.35, 0, 0)
    for e, l, n in ((0, 1.5, 'D5'), (1.5, 1.5, 'F5'), (3, 5, 'A5')):
        d = l / 2 * m.beat
        for o, g in ((-12, 0.45), (0, 0.3)):
            m.add('horns', e / 2, ensemble(shift(n, o), d, 0.9, 'horns', 0.025, 0.25, 5), g, 0.15 * (1 if o else -1), 0)
    for n in ('D3', 'A3', 'D4', 'F#4'):
        m.add('pad', 1.5, ensemble(n, 1.4, 0.8, 'strings', 0.04, 0.5), 0.24, 0, 0)
    for s, c in enumerate('G.TG.TGkTkGkTkGkTkTTG'):
        if c != '.':
            m.add('dhol', s / 4, dhol(c, 0.9 if c == 'G' else 0.62), 0.62, 0.1, 0.004)
    for i, n in enumerate(('A5', 'C6', 'D6', 'C6', 'A5', 'G5', 'A5')):
        m.add('reed', 3 + i / 4, surna(n, (0.23 if i < 6 else 1.5) * m.beat, 0.8), 0.2, 0.25, 0.003)
    m.add('bass', 0, bass('D2', 0.7, 0.9), 0.5, 0, 0)
    m.add('bass', 1.5, bass('D2', 1.6, 0.9), 0.6, 0, 0)
    return finish(m, -15, space=2.0), False


def halftime():
    bpm = 84
    m = Mix(8 * 4 * 60 / bpm, bpm)
    soft = [(b, e, l, n) for b, e, l, n in THEME]
    lute_melody(m, soft, 0, 0.52, -12, -0.1)
    lute_riff(m, 0, 8, 0.24, 0.36, 0.5)
    pads(m, 0, 8, 0.2, 'soft', 0, 0.8)
    bass_line(m, 0, 8, 0.5, sparse=True)
    for b in range(8):
        for s, c in ((0, 'D'), (3, 'T'), (6, 'D'), (10, 'T'), (12, 'T')):
            m.add('daman', b * 4 + s / 4, frame(c, 0.75 if s in (0, 6) else 0.45), 0.36, -0.2, 0.007)
        for s in range(0, 16, 2):
            m.add('hat', b * 4 + s / 4, shaker(0.42 if s % 4 else 0.25), 0.26, 0.3, 0.008)
    return finish(m, -18, space=1.4), True


def victory():
    m = Mix(12.2, 112, loop=False)
    tune = [(0, 0, 3, 'D5'), (0, 3, 3, 'C5'), (0, 6, 2, 'A4'), (1, 0, 3, 'D5'), (1, 3, 3, 'F5'), (1, 6, 2, 'G5'),
            (2, 0, 3, 'A5'), (2, 3, 3, 'G5'), (2, 6, 1, 'F5'), (2, 7, 1, 'E5')]
    reed(m, tune, 0, 0.26)
    lute_melody(m, tune, 0, 0.5)
    for bar, e, l, n in tune:
        m.add('horns', bar * 4 + e / 2, ensemble(shift(n, -12), l / 2 * m.beat, 0.8, 'horns', 0.05, 0.2, 4), 0.34, -0.2)
    for b, (root, tones) in enumerate((CHORDS[0], CHORDS[2], CHORDS[3])):
        for j, n in enumerate(tones):
            m.add('pad', b * 4, ensemble(n, 4 * m.beat, 0.75, 'strings', 0.12, 0.3), 0.24, (j - 1) * 0.4)
    bass_line(m, 0, 3, 0.55)
    hand_drums(m, 0, 3, 0.55, fill=False)
    kit(m, 0, 3, 0.62)
    m.add('cym', 8, shimmer(4 * m.beat, 0.5), 0.35, 0, 0)
    for n in ('D3', 'A3', 'D4', 'F#4', 'A4', 'D5'):
        m.add('choir' if n[-1] != '3' else 'horns', 12, ensemble(n, 3.0, 0.8, 'choir' if n[-1] != '3' else 'horns', 0.05, 0.6, 6), 0.3, 0, 0)
        m.add('pad', 12, ensemble(n, 3.0, 0.8, 'strings', 0.05, 0.6), 0.22, 0, 0)
    m.add('reed', 12, surna('D6', 2.4, 0.8, 'E6'), 0.2, 0.2, 0)
    m.add('boom', 12, boom(1), 0.8, 0, 0)
    m.add('bass', 12, bass('D2', 2.6, 0.9), 0.55, 0, 0)
    m.add('cym', 12, shimmer(3.4, 0.5, False), 0.36, 0, 0)
    for s in range(20):
        m.add('dhol', 12 + s / 4, dhol('G' if s % 4 == 0 else 'T', 0.85 - s * 0.03), 0.46, 0.1 * (-1) ** s, 0.005)
    return finish(m, -15.5, space=2.1), False


def defeat():
    m = Mix(12.5, 76, loop=False)
    for bar, e, l, n in ((0, 0, 3, 'D5'), (0, 3, 3, 'C5'), (0, 6, 2, 'A4'), (1, 0, 3, 'G4'), (1, 3, 1, 'F4'), (1, 4, 4, 'E4'),
                         (2, 0, 1, 'G4'), (2, 1, 1, 'F4'), (2, 2, 1, 'E4'), (2, 3, 6, 'D4')):
        m.add('lead', bar * 4 + e / 2, pluck(n, l / 2 * m.beat, 0.68, 0.4, 2 if l > 2 else 0, 1.5, 16), 0.6, -0.08, 0.012)
    for b, i, l in ((0, 0, 4), (4, 1, 4), (8, 2, 2), (10, 0, 4)):
        for j, n in enumerate(CHORDS[i][1]):
            m.add('pad', b, ensemble(n, l * m.beat, 0.7, 'strings', 0.7, 0.8), 0.24, (j - 1) * 0.35, 0)
        m.add('bass', b, bass(CHORDS[i][0], l * m.beat * 0.9, 0.65), 0.42, 0, 0)
    for b in (0, 4, 8):
        m.add('dhol', b, dhol('D', 0.5), 0.5, 0, 0.004)
        m.add('dhol', b + 3, dhol('D', 0.35), 0.4, 0, 0.004)
    return finish(m, -18, space=2.6), False


def trophy():
    """League title: the whole tune's second half, then one long major chord with the drums let loose."""
    m = Mix(21, 108, loop=False)
    m.add('cym', 0, shimmer(4 * m.beat, 0.6), 0.45, 0, 0)
    for s in range(16):
        m.add('dhol', s / 4, dhol('G' if s % 4 == 0 else 'T', 0.4 + 0.035 * s), 0.6, 0.12 * (-1) ** s, 0.004)
    a = 4
    tune = [(0, 0, 3, 'D5'), (0, 3, 3, 'C5'), (0, 6, 2, 'A4'), (1, 0, 2, 'G4'), (1, 2, 1, 'A4'), (1, 3, 3, 'C5'), (1, 6, 2, 'A4'),
            (2, 0, 3, 'D5'), (2, 3, 3, 'F5'), (2, 6, 2, 'G5'), (3, 0, 3, 'A5'), (3, 3, 3, 'G5'), (3, 6, 1, 'F5'), (3, 7, 1, 'E5')]
    for bar, e, l, n in tune:
        d = l / 2 * m.beat * 0.98
        when = a + bar * 4 + e / 2
        m.add('horns', when, ensemble(shift(n, -12), d, 0.85, 'horns', 0.05, 0.2, 5), 0.42, -0.18)
        m.add('horns', when, ensemble(n, d, 0.8, 'horns', 0.05, 0.2, 4), 0.24, 0.2)
        m.add('choir', when, ensemble(n, d, 0.8, 'choir', 0.08, 0.3, 7), 0.32, 0)
    reed(m, tune, a, 0.13, 0.3)
    for b, i in enumerate((0, 1, 2, 3)):
        for j, n in enumerate(CHORDS[i][1]):
            m.add('pad', a + b * 4, ensemble(n, 4 * m.beat, 0.75, 'strings', 0.1, 0.3), 0.28, (j - 1) * 0.4)
        m.add('cym', a + b * 4, shimmer(2.2, 0.4, False), 0.26, 0, 0)
    bass_line(m, a, 4, 0.6)
    kit(m, a, 4, 0.7)
    hand_drums(m, a, 4, 0.55, fill=False)
    lute_riff(m, a, 4, 0.3, 0.36)
    end = a + 16
    for n in ('D3', 'A3', 'D4', 'F#4', 'A4', 'D5', 'F#5'):
        low = n[-1] == '3'
        m.add('horns' if low else 'choir', end, ensemble(n, 5.2, 0.8, 'horns' if low else 'choir', 0.06, 0.9, 7), 0.32, 0, 0)
        m.add('pad', end, ensemble(n, 5.2, 0.8, 'strings', 0.06, 0.9), 0.24, 0, 0)
    for i, n in enumerate(('A5', 'C6', 'D6', 'C6', 'A5', 'G5', 'F5', 'G5', 'A5', 'C6', 'D6')):
        m.add('reed', end + 2 + i / 4, surna(n, (0.24 if i < 10 else 3) * m.beat, 0.8), 0.2, 0.2, 0.004)
    m.add('boom', end, boom(1, 4), 0.9, 0, 0)
    m.add('bass', end, bass('D2', 4.5, 0.9), 0.55, 0, 0)
    for b in range(2):
        hand_drums(m, end + b * 4, 1, 0.5 - 0.12 * b, fill=False)
    m.add('cym', end, shimmer(5, 0.6, False), 0.42, 0, 0)
    return finish(m, -15, space=2.4), False


def dholbeat():
    """Drummers on the terrace: recorded from across the pitch, no polish. gameAudio.ts raises it with the attack."""
    bpm = 116
    m = Mix(8 * 4 * 60 / bpm, bpm)
    hand_drums(m, 0, 8, 0.7)
    for b in range(8):
        for s in (0, 6, 12):
            m.add('claps', b * 4 + s / 4, clap(0.7, 16, 0.022), 0.3, -0.2, 0.008)
    reed(m, [(b, e, l, n) for b, e, l, n in THEME if b < 4], 16, 0.17, 0.3, 0)
    x = finish(m, -19, space=0.9, wet={'dhol': 0.42, 'reed': 0.6, 'claps': 0.5, 'daman': 0.4})
    x = eq(x, low=90, high=6500)
    return x, True


# file, folder, kbps
CUES = {
    'menu': (menu, 'music', 96), 'entrance': (walkout, 'music', 112), 'goal-sting': (goal, 'music', 96),
    'halftime': (halftime, 'music', 80), 'victory': (victory, 'music', 96), 'defeat': (defeat, 'music', 80),
    'trophy': (trophy, 'music', 96), 'dhol': (dholbeat, 'audio', 80),
}
LOOPS = ('menu', 'halftime', 'dhol')

if __name__ == '__main__':
    want = [a for a in sys.argv[1:] if a[0] != '-'] or list(CUES)
    work = os.path.join(ROOT, 'artifacts', 'audio', 'music')
    os.makedirs(work, exist_ok=True)
    if len(want) > 1:  # each cue is independent, so give each its own process
        jobs = [subprocess.Popen([sys.executable, __file__, name, *[a for a in sys.argv[1:] if a[0] == '-']]) for name in want]
        sys.exit(max(j.wait() for j in jobs))
    for name in want:
        make, folder, rate = CUES[name]
        wav = os.path.join(work, name + '.wav')
        if '--encode' not in sys.argv:
            x, loop = make()
            print(f'{name}: {x.shape[1] / SR:.4f} s, {loudness(x):.1f} LUFS, loop {loop}')
            if loop:
                p = int(PAD * SR)
                x = np.concatenate([x[:, -p:], x, x[:, :p]], axis=1)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', wav],
                           input=x.T.astype(np.float32).tobytes(), check=True)
        if '--wav' not in sys.argv:
            out = os.path.join(ROOT, 'public', folder, {'goal-sting': 'sting'}.get(name, name) + '.mp3')
            # The mastering filters wrap around too; close an open-ended cue cleanly.
            seconds = os.path.getsize(wav) / (SR * 4)
            close = [] if name in LOOPS else ['-af', f'afade=t=out:st={seconds - 0.4:.3f}:d=0.38']
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, *close, '-c:a', 'libmp3lame', '-b:a', f'{rate}k',
                            '-joint_stereo', '1', out], check=True)
            print(f'{name}: {os.path.getsize(out) // 1024} KB')

"""Lays the painted people out as the pages the game reads.

world/people-local and world/people-club: 24 people across, seven states down
(seated, cheering, standing, clapping, waving, from behind, touchline staff).
A state that could not be painted is filled with the nearest one, so no cell is empty.
"""
import json
import time

from common import *
from paint import bleed

ROWS = ('sit', 'cheer', 'stand', 'clap', 'wave', 'back')
NEAR = {'cheer': ('wave', 'clap', 'stand', 'sit'), 'stand': ('clap', 'wave', 'cheer', 'sit'), 'clap': ('stand', 'wave', 'cheer', 'sit'), 'wave': ('cheer', 'clap', 'stand', 'sit'), 'back': (), 'sit': ()}
CELL = (96, 192) if SMOKE else (192, 384)


def person(name, state, i):
    file = path('raw', 'people', f'{name}-{state}-{i}.png')
    if not os.path.exists(file):
        return None
    return cv2.imread(file, cv2.IMREAD_UNCHANGED).astype(np.float32)[..., [2, 1, 0, 3]] / 255


def shipped(which, state, column):
    """People the game has today, for a line-up that failed."""
    if which == 'club':
        page, row, col = game('world/fans.webp'), 0 if state == 'sit' else 1, column % 16
        if state == 'back':
            page, row, col = game('world/crowd.webp'), 3, 6 + column % 6
    else:
        first, many = {'sit': (0, 18), 'cheer': (18, 18), 'wave': (18, 18), 'stand': (36, 12), 'clap': (36, 12), 'back': (54, 6)}[state]
        page, cell = game('world/crowd.webp'), first + column % many
        row, col = divmod(cell, 16)
    return page[row * 256:(row + 1) * 256, col * 128:(col + 1) * 128]


def fit(p, scale):
    small = cv2.resize(bleed(p[..., :3], p[..., 3]).astype(np.float32), (max(1, round(p.shape[1] * scale)), max(1, round(p.shape[0] * scale))), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    return np.clip(small, 0, 1)


def page(which):
    w, h = CELL
    out = np.zeros((h * 7, w * 24, 4), np.float32)
    stood_in = 0

    def put(row, column, small):
        y, x = (row + 1) * h - 3 - small.shape[0], column * w + (w - small.shape[1]) // 2
        out[y:y + small.shape[0], x:x + small.shape[1]] = small
    for g in range(4):
        for r, state in enumerate(ROWS):
            for used in (state, *NEAR[state]):
                line = [person(f'{which}{g}', used, i) for i in range(6)]
                if all(p is not None for p in line):
                    break
            else:
                for i in range(6):
                    put_whole = cv2.resize(shipped(which, state, g * 6 + i), (w, h), interpolation=cv2.INTER_CUBIC)
                    out[r * h:(r + 1) * h, (g * 6 + i) * w:(g * 6 + i + 1) * w] = np.clip(put_whole, 0, 1)
                stood_in += 6
                continue
            stood_in += 6 * (used != state)
            # One scale for the whole line keeps children small and grandfathers tall.
            scale = min((h - 8) / max(p.shape[0] for p in line), (w - 4) / max(p.shape[1] for p in line) * 1.12)
            for i, p in enumerate(line):
                own = min(scale, (h - 8) / p.shape[0], (w - 4) / p.shape[1])
                put(r, g * 6 + i, fit(p, own))
    staff = [person(n, 'sit', i) for n in ('crew', 'ball') for i in range(6)]
    staff = [p for p in staff if p is not None]
    for c in range(24):
        if not staff:
            break
        p = staff[c % len(staff)]
        small = fit(p, min((h - 8) / p.shape[0], (w - 4) / p.shape[1]))
        put(6, c, small[:, ::-1] if c >= len(staff) else small)
    # Colour under the empty parts, cell by cell to stay light on memory.
    for r in range(7):
        for c in range(24):
            cell = out[r * h:(r + 1) * h, c * w:(c + 1) * w]
            if (cell[..., 3] > 0.6).any():
                out[r * h:(r + 1) * h, c * w:(c + 1) * w] = bleed(cell[..., :3], cell[..., 3])
    save(f'world/people-{which}', out)
    note(f'world/people-{which}-cells', {'new': 144 - stood_in, 'stand_ins': stood_in, 'staff': len(staff), 'problems': ['more than a third are stand-ins'] if stood_in > 48 else []})


if __name__ == '__main__':
    began = time.time()
    page('local')
    page('club')
    log(f'atlas finished in {time.time() - began:.0f} s')

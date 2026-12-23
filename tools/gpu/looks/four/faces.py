"""Sharper skin, brows and hair for the eight invented faces, and crisper stone walls.

The model repaints a crop, and only its fine grain is taken: colours, shapes and the
layout of the texture stay exactly as they are, so faces cannot turn into other faces.
"""
import time

from common import *
from brush import brush

HEADS = ('m001', 'm007', 'm010', 'm019', 'm021', 'm026', 'm300', 'm301')
SKIN = ('The same photograph of human skin and hair, flat face texture, in much higher resolution: natural pores, fine wrinkles, single eyebrow and beard hairs, single strands of hair. '
        'Keep every shape, colour, shadow and position exactly the same. No make-up, no new features.')
STONE = 'The same flat photograph of a wall surface in much higher resolution, crisp grain and tiny chips. Keep every stone, joint, colour and position exactly the same. Even light.'


def grain(picture, prompt, seed, scale=2, crop=512, overlap=64):
    """Returns the picture at `scale` times the size with painted grain, and how far it was trusted."""
    h, w = picture.shape[:2]
    big = cv2.resize(picture, (w * scale, h * scale), interpolation=cv2.INTER_CUBIC)
    extra, weight = np.zeros((h * scale, w * scale), np.float32), np.full((h * scale, w * scale), 1e-4, np.float32)
    side = crop * scale
    hann = np.maximum(np.hanning(side)[:, None] * np.hanning(side)[None], 0.02).astype(np.float32)
    trust = []
    steps = lambda n: sorted({min(i, n - crop) for i in range(0, n, crop - overlap)}) if n > crop else [0]
    for y in steps(h):
        for x in steps(w):
            piece = picture[y:y + crop, x:x + crop]
            if piece.shape[0] < crop or piece.shape[1] < crop:
                piece = cv2.copyMakeBorder(piece, 0, crop - piece.shape[0], 0, crop - piece.shape[1], cv2.BORDER_REFLECT)
            soft = big[y * scale:y * scale + side, x * scale:x * scale + side]
            new = brush(prompt, piece, (1024, 1024), seed=seed)
            new = cv2.resize(new, (side, side), interpolation=cv2.INTER_AREA if side < 1024 else cv2.INTER_CUBIC)[:soft.shape[0], :soft.shape[1]]
            a, b = (cv2.cvtColor(np.clip(i, 0, 1).astype(np.float32), cv2.COLOR_RGB2GRAY) for i in (soft, new))
            # Middle-sized shapes must sit where they were. Trust falls off wherever they do not.
            mid = lambda g: cv2.GaussianBlur(g, (0, 0), 3) - cv2.GaussianBlur(g, (0, 0), 14)
            ma, mb = mid(a), mid(b)
            box = lambda g: cv2.GaussianBlur(g, (0, 0), 18)
            same = box(ma * mb) / np.sqrt(np.maximum(box(ma * ma) * box(mb * mb), 1e-10))
            ok = smooth(same, 0.25, 0.7).astype(np.float32)
            trust.append(float(ok.mean()))
            fine = (b - cv2.GaussianBlur(b, (0, 0), 2.6)) * ok
            fine = np.clip(fine, -0.09, 0.09)
            win = hann[:fine.shape[0], :fine.shape[1]]
            extra[y * scale:y * scale + fine.shape[0], x * scale:x * scale + fine.shape[1]] += fine * win
            weight[y * scale:y * scale + fine.shape[0], x * scale:x * scale + fine.shape[1]] += win
    return np.clip(big + 0.85 * (extra / weight)[..., None], 0, 1), float(np.mean(trust))


if __name__ == '__main__':
    for k, name in enumerate(HEADS[:1] if SMOKE else HEADS):
        if finished('face-' + name):
            continue
        began = time.time()
        picture = game(f'players/{name}_head.webp')[..., :3].astype(np.float32)
        out, trust = grain(picture, SKIN, 40 + k)
        save(f'players/{name}_head', out)
        shift = float(np.abs(cv2.resize(out, picture.shape[1::-1], interpolation=cv2.INTER_AREA).mean((0, 1)) - picture.mean((0, 1))).max())
        note(f'players/{name}', {'trusted': round(trust, 3), 'colour_shift': round(shift, 4), 'problems': [p for p, bad in (('grain mostly rejected', trust < 0.3), ('colour moved', shift > 0.01)) if bad]})
        finish('face-' + name, began)
    if not finished('stone'):
        began = time.time()
        page = game('world/surfaces.webp')[..., :3].astype(np.float32)
        step = page.shape[1]
        for i, name in ((1, 'limewash'), (2, 'cutstone'), (3, 'drystone')):
            if SMOKE and i != 3:
                continue
            tile = page[i * step:(i + 1) * step]
            # A border from the other side keeps the tile seamless.
            m = step // 4
            wide = np.pad(tile, ((m, m), (m, m), (0, 0)), mode='wrap')
            out, trust = grain(wide, STONE, 70 + i)
            save(f'raw/stone-{name}', out[2 * m:-2 * m, 2 * m:-2 * m], tiles=True)
            log(name, 'trusted', round(trust, 3))
        finish('stone', began)

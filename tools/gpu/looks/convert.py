"""Turns the masters from Colab into the files the game loads, once for phones and once for HD.

    python tools/gpu/looks/convert.py <results folder> <out folder>

Writes <out>/phone, <out>/hd and <out>/sizes.json with exact bytes and graphics memory.
Each picture gets the highest WebP quality that fits its byte budget. Nothing goes to public/.
"""
import io
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
# name: (phone width, phone KB, HD width, HD KB). No phone size means computers only.
PICTURES = {
    'pitch/grass': (1024, 420, 2048, 2200),
    'pitch/earth': (1024, 300, 2048, 1700),
    'pitch/drygrass': (768, 260, 2048, 1900),
    'pitch/worn': (768, 70, 2048, 450),
    'pitch/weather': (512, 30, 2048, 260),
    'pitch/snow': (512, 60, 2048, 900),
    'pitch/snow-trodden': (512, 110, 2048, 1300),
    'pitch/grass-detail': (None, 0, 2048, 2600),
    'pitch/earth-detail': (None, 0, 2048, 2200),
    'pitch/snow-detail': (None, 0, 1024, 600),
    **{f'sky/{w}': (2048, 80, 4096, 500) for w in ('sunny', 'rain', 'snow')},
    **{f'env/{w}': (256, 14, 256, 14) for w in ('sunny', 'rain', 'snow', 'night')},
    'world/range-snow': (1024, 210, 2048, 750),
    'world/cutouts-snow': (1024, 330, 2048, 1100),
    'world/fans-more': (1024, 230, 2048, 700),
    'detail/fabric': (None, 0, 512, 160),
    'detail/skin': (None, 0, 512, 160),
}
LIGHTS = {'phone': (1024, 420), 'hd': (4096, 3200)}


def read(file):
    image = cv2.imread(file, cv2.IMREAD_UNCHANGED)
    if image is None:
        raise RuntimeError('Cannot read ' + file)
    image = image.astype(np.float32) / (65535 if image.dtype == np.uint16 else 255)
    return image[..., [2, 1, 0, 3][:image.shape[2]]] if image.ndim == 3 else image


def shrink(image, width, colour):
    if image.shape[1] <= width:
        return image
    height = round(image.shape[0] * width / image.shape[1])
    # Average light, not gamma values, or fine grit gets darker as it shrinks.
    bent = image ** 2.2 if colour else image
    small = cv2.resize(bent, (width, height), interpolation=cv2.INTER_AREA)
    return small ** (1 / 2.2) if colour else small


def stacked(image):
    """Red, green and blue as three grey pictures, one under the other."""
    return np.concatenate([image[..., k] for k in range(3)])


def fit(image, kilobytes):
    """The best quality that fits, and how far it is from the original in decibels."""
    picture = Image.fromarray(np.round(np.clip(image, 0, 1) * 255).astype(np.uint8))
    low, high, best = 20, 96, None
    while low <= high:
        q = (low + high) // 2
        buffer = io.BytesIO()
        picture.save(buffer, 'WEBP', quality=q, method=4, exact=True, alpha_quality=88)
        if buffer.tell() <= kilobytes * 1024:
            best, low = (q, buffer.getvalue()), q + 1
        else:
            high = q - 1
    if best is None:
        raise RuntimeError(f'Nothing fits in {kilobytes} KB')
    back = np.asarray(Image.open(io.BytesIO(best[1])).convert(picture.mode), np.float32)
    error = np.mean((back - np.asarray(picture, np.float32)) ** 2)
    return best[1], best[0], round(float(10 * np.log10(255 ** 2 / max(error, 1e-6))), 1)


def main(results, out):
    table = []

    def write(kind, name, image, kilobytes, texture):
        data, quality, db = fit(image, kilobytes)
        file = os.path.join(out, kind, name + '.webp')
        os.makedirs(os.path.dirname(file), exist_ok=True)
        with open(file, 'wb') as f:
            f.write(data)
        w, h, mips = texture
        table.append(dict(set=kind, file=name + '.webp', pixels=f'{image.shape[1]}x{image.shape[0]}', bytes=len(data), quality=quality,
                          psnr=db, memory=round(w * h * 4 * (4 / 3 if mips else 1) / 2 ** 20, 1)))

    for name, (phone, small, hd, large) in PICTURES.items():
        file = os.path.join(results, name + '.png')
        if not os.path.exists(file):
            print('missing', name)
            continue
        master = read(file)
        colour = not name.startswith(('sky', 'env')) and not name.startswith('detail/') and not name.endswith(('-detail', 'body_normal', 'worn', 'weather'))
        # WebP halves the resolution of colour, which ruins a normal map, so its planes are stacked.
        planes = name.startswith('detail/') or name.endswith('-detail')
        for kind, width, budget in (('phone', phone, small), ('hd', hd, large)):
            if width:
                image = shrink(master, width, colour)
                size = (image.shape[1], image.shape[0], True)
                write(kind, name, stacked(image) if planes else image, budget, size)
    skies = os.path.join(results, 'sky', 'sky.json')
    for kind in ('phone', 'hd'):
        if os.path.exists(skies):
            with open(os.path.join(out, kind, 'sky', 'sky.json'), 'w') as f:
                f.write(open(skies).read())
    ranges = os.path.join(results, 'light', 'light.json')
    if os.path.exists(ranges):
        for ground in json.load(open(ranges)):
            planes = read(os.path.join(results, 'light', f'light-{ground}.png'))
            for kind, (width, budget) in LIGHTS.items():
                small = planes if planes.shape[1] <= width else np.sqrt(cv2.resize(planes ** 2, (width, width), interpolation=cv2.INTER_AREA))
                write(kind, f'light/{ground}', stacked(small), budget, (small.shape[1], small.shape[0], False))
        for kind in LIGHTS:
            with open(os.path.join(out, kind, 'light', 'light.json'), 'w') as f:
                f.write(open(ranges).read())
    for kind in ('phone', 'hd'):
        rows = [r for r in table if r['set'] == kind]
        for r in rows:
            print(f"{kind:5s} {r['file']:28s} {r['pixels']:>11s} {r['bytes'] / 1024:7.0f} KB  q{r['quality']:<3d} {r['psnr']:5.1f} dB {r['memory']:6.1f} MB graphics memory")
        print(f"{kind:5s} total {sum(r['bytes'] for r in rows) / 2 ** 20:.2f} MB, {sum(r['memory'] for r in rows):.0f} MB if everything is loaded at once\n")
    with open(os.path.join(out, 'sizes.json'), 'w') as f:
        json.dump(table, f, indent=1)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    if os.path.normpath(sys.argv[2]).replace('\\', '/').rstrip('/').endswith('public'):
        sys.exit('Choose a folder outside public/')
    main(sys.argv[1], sys.argv[2])

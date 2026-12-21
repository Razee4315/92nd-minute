"""Packs the raw art in artifacts/art into the shipped textures in public/world.

    python tools/art/build-world.py [range crowd cutouts surfaces clouds soil]

Every file is written twice: full size, and half size ("-m") for phones.
"""
import os
import sys
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import gaussian_filter

RAW, OUT = 'artifacts/art/', 'public/world/'
os.makedirs(OUT, exist_ok=True)
only = sys.argv[1:]
rng = np.random.default_rng(92)


def load(name, mode='RGBA'):
    return Image.open(RAW + name + '.png').convert(mode)


def save(name, image, quality=82, small_quality=80, half=None):
    options = dict(method=6, exact=True, alpha_quality=88)
    image.save(OUT + name + '.webp', quality=quality, **options)
    small = half or image.resize((image.width // 2, image.height // 2), Image.LANCZOS)
    small.save(OUT + name + '-m.webp', quality=small_quality, **options)
    for n in (name, name + '-m'):
        print(f'{n:12s} {os.path.getsize(OUT + n + ".webp") / 1024:7.0f} KB')


def bleed(image):
    """Spreads edge colours into the transparent area so mipmaps never go dark."""
    a = np.asarray(image).astype(np.float32)
    rgb, alpha = a[..., :3], a[..., 3:] / 255
    solid = alpha > 0.5
    out = np.where(solid, rgb, 0)
    known = solid.astype(np.float32)
    acc, weight = rgb * known, known.copy()
    for size in (2, 4, 8, 16, 32):
        blur = lambda x: gaussian_filter(x, size)
        c = np.stack([blur((acc[..., i]).astype(np.float32)) for i in range(3)], -1)
        w = blur(weight[..., 0].astype(np.float32))[..., None]
        fill = (known < 0.5) & (w > 0.004)
        out = np.where(fill, c / np.maximum(w, 1e-4), out)
        known = np.where(fill, 1, known)
    out = np.where(known > 0.5, out, rgb[solid[..., 0]].mean(0) if solid.any() else 128)
    return Image.fromarray(np.concatenate([out, alpha * 255], -1).clip(0, 255).astype(np.uint8), 'RGBA')


def clean(image, low=0.45, high=0.9):
    """Removes the faint veil some cut-outs keep behind the subject."""
    a = np.asarray(image).astype(np.float32)
    veil = np.quantile(np.concatenate([a[:12, :, 3].ravel(), a[:, :6, 3].ravel()]), 0.98) / 255
    if veil > low - 0.1:
        low, high = veil + 0.05, 0.98
    a[..., 3] = ((a[..., 3] / 255 - low) / (high - low)).clip(0, 1) * 255
    return Image.fromarray(a.astype(np.uint8), 'RGBA')


def trim(image):
    return image.crop(Image.fromarray((np.asarray(image)[..., 3] > 90).astype(np.uint8) * 255).getbbox())


def noise(width, height, cells, octaves=4, periodic=False):
    total, scale, out = 0, 1.0, np.zeros((height, width), np.float32)
    for o in range(octaves):
        nx, ny = max(2, int(cells * 2 ** o)), max(2, int(cells * 2 ** o * height / width))
        grid = rng.random((ny, nx)).astype(np.float32)
        if periodic:
            grid = np.pad(grid, 3, mode='wrap')
            im = Image.fromarray(grid).resize((int(width * (nx + 6) / nx), int(height * (ny + 6) / ny)), Image.BICUBIC)
            x, y = int(width * 3 / nx), int(height * 3 / ny)
            im = im.crop((x, y, x + width, y + height))
        else:
            im = Image.fromarray(grid).resize((width, height), Image.BICUBIC)
        out += np.asarray(im) * scale
        total += scale
        scale *= 0.5
    return out / total


def smooth(x, a, b):
    t = ((x - a) / (b - a)).clip(0, 1)
    return t * t * (3 - 2 * t)


# --------------------------------------------------------------- mountains
def cut_sky(name):
    """Finds the skyline column by column and returns RGBA with the sky removed."""
    image = np.asarray(load(name, 'RGB')).astype(np.float32)
    h, w, _ = image.shape
    soft = np.asarray(Image.fromarray(image.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))).astype(np.float32)
    line = np.zeros(w)
    for x in range(w):
        run = soft[4:14, x].mean(0)
        hits = 0
        for y in range(14, h):
            if np.abs(soft[y, x] - run).max() > 10:
                hits += 1
                if hits == 2:
                    line[x] = y - 2
                    break
            else:
                hits = 0
                run = run * 0.8 + soft[y, x] * 0.2
        else:
            line[x] = h - 1
    med = np.array([np.median(line[max(0, x - 2):x + 3]) for x in range(w)])
    yy = np.arange(h)[:, None]
    alpha = ((yy - med[None]) / 1.6).clip(0, 1)
    # Colours just under the skyline still carry sky blue. Pull them from below.
    out = image.copy()
    for x in range(w):
        y = int(med[x])
        src = image[min(h - 1, y + 4), x]
        out[max(0, y - 6):y + 4, x] = src
    return np.dstack([out, alpha * 255])


def make_range():
    # The strip covers 360 degrees at 2048 px per quarter turn. Zero degrees is
    # straight behind the main stand and angles grow towards the right.
    W, H = 8192, 512
    per = W / 360
    strip = np.zeros((H, W, 4), np.float32)
    pad = 10

    def put(rgba, left, right, up, sink=0, fade_left=0, fade_right=0, gain=(1, 1, 1), base_cut=0):
        width = int((right - left) * per)
        im = Image.fromarray(rgba.clip(0, 255).astype(np.uint8), 'RGBA').resize((width, int(up * per)), Image.LANCZOS)
        a = np.asarray(im).astype(np.float32)
        h = a.shape[0]
        if sink:
            a = a[:h - int(sink * per)]
            h = a.shape[0]
        # Trailing ends run down like the shoulder of a ridge, over the range behind.
        rough = (noise(width, 1, 70, 5)[0] - 0.5) * 70
        yy = (h - np.arange(h))[:, None]
        x = np.arange(width)[None]
        limit = np.full(width, 1e4)
        if fade_left:
            limit = np.minimum(limit, x[0] / (fade_left * per) * h * 0.62 + rough)
        if fade_right:
            limit = np.minimum(limit, (width - x[0]) / (fade_right * per) * h * 0.62 + rough)
        a[..., 3] *= ((limit[None] - yy) / 3 + 0.5).clip(0, 1)
        a[..., :3] *= np.array(gain)
        if h > H - pad:
            # Drop empty sky first. A peak that still does not fit is lowered, never cut flat.
            top = int(np.argmax((a[..., 3] > 8).any(1)))
            a = a[min(top, h - (H - pad)):]
            if a.shape[0] > H - pad:
                a = np.asarray(Image.fromarray(a.clip(0, 255).astype(np.uint8), 'RGBA').resize((width, H - pad), Image.LANCZOS)).astype(np.float32)
            h = a.shape[0]
        cols = (np.arange(width) + int((left + 180) * per)) % W
        rows = slice(H - h, H)
        under = strip[rows][:, cols]
        k = a[..., 3:] / 255
        rgb = under[..., :3] * (1 - k) + a[..., :3] * k
        alpha = under[..., 3:] + (255 - under[..., 3:]) * k
        block = strip[rows]
        block[:, cols] = np.concatenate([rgb, alpha], -1)
        strip[rows] = block

    a, b, c, g = (cut_sky(n) for n in ('range-a', 'range-b', 'range-c', 'range-gorge'))
    put(c, 138, 252, 27, sink=1.2)
    put(b, -128, -28, 25, sink=1.2, fade_left=16)
    put(g, -58, 62, 27.5, sink=1.0, fade_left=10, fade_right=26)
    put(a, 46, 156, 28, sink=1.2, fade_left=20, fade_right=18)
    rock = np.asarray(bleed(clean(load('kharpocho')))).astype(np.float32)
    put(rock, -74, -23, 19.5, sink=0.6, fade_right=9, gain=(0.98, 0.96, 0.98))
    im = Image.fromarray(strip.clip(0, 255).astype(np.uint8), 'RGBA')
    q = W // 4
    page = Image.new('RGBA', (q, H * 4))
    for i in range(4):
        page.paste(im.crop((i * q, 0, (i + 1) * q, H)), (0, i * H))
    # Fill the clear sky area with rock colour so filtering stays clean.
    page = bleed(page)
    save('range', page, 80, 82)
    im.resize((4096, 256)).save(RAW + '_strip.png')


def make_clouds():
    im = np.asarray(load('clouds', 'RGB').resize((2048, 683), Image.LANCZOS)).astype(np.float32) / 255
    # The key colour is a pure blue, so red carries the cloud.
    sky = np.array([0.0, 0.33, 0.76])
    a = smooth(im[..., 0], 0.10, 0.52)
    k = np.maximum(a, 0.02)[..., None]
    rgb = ((im - sky * (1 - k)) / k).clip(0, 1)
    page = Image.fromarray((np.dstack([rgb, a]) * 255).astype(np.uint8), 'RGBA').crop((0, 230, 2048, 683 - 11))
    page = page.resize((1024, 221), Image.LANCZOS)
    out = Image.new('RGBA', (1024, 256))
    out.paste(page, (0, 20))
    save('clouds', bleed(out), 82, 82)


# ------------------------------------------------------------------ people
def figures(name):
    im = clean(load(name))
    a = np.asarray(im)[..., 3] > 60
    cols = a.sum(0) > 3
    runs, start = [], None
    for x, on in enumerate(np.append(cols, False)):
        if on and start is None:
            start = x
        if not on and start is not None:
            if x - start > 60:
                runs.append((start, x))
            start = None
    assert len(runs) == 6, (name, runs)
    foot = max(np.nonzero(a.any(1))[0]) + 1
    return [im.crop((l, 0, r, foot)) for l, r in runs]


def make_crowd():
    # 16 x 4 cells. Order is mirrored by the pose table in skarduCrowd.ts.
    w, h = 128, 256
    page = Image.new('RGBA', (w * 16, h * 4))
    rows = ['crowd-dark-sit', 'crowd-plain-sit', 'crowd-sit',
            'crowd-dark-cheer', 'crowd-plain-cheer', 'crowd-cheer',
            'crowd-dark-stand', 'crowd-stand', 'crowd-women', 'crowd-back']
    cell = 0
    for name in rows:
        people = figures(name)
        tall = max(p.height for p in people)
        wide = max(p.width for p in people)
        scale = min((h - 8) / tall, (w - 4) / wide) if 'sit' not in name else (h - 8) / tall
        for p in people:
            q = p.resize((min(w - 4, round(p.width * scale)), round(p.height * scale)), Image.LANCZOS)
            x, y = cell % 16 * w, cell // 16 * h
            page.paste(q, (x + (w - q.width) // 2, y + h - 3 - q.height))
            cell += 1
        print(name, 'cell height covers', round(h / scale), 'source px')
    save('crowd', bleed(page), 84, 84)


def make_fans():
    # 16 x 2 cells for the night stadium: seated on top, the same seat cheering below.
    w, h = 128, 256
    page = Image.new('RGBA', (w * 16, h * 2))
    rows = [['fans-sit', 'crowd-dark-sit', 'crowd-plain-sit'], ['fans-cheer', 'crowd-dark-cheer', 'crowd-plain-cheer']]
    for line, names in enumerate(rows):
        people = [(p, max(q.height for q in f), max(q.width for q in f)) for f in map(figures, names) for p in f][:16]
        for cell, (p, tall, wide) in enumerate(people):
            scale = (h - 8) / tall if line == 0 else min((h - 8) / tall, (w - 4) / wide)
            q = p.resize((min(w - 4, round(p.width * scale)), round(p.height * scale)), Image.LANCZOS)
            page.paste(q, (cell * w + (w - q.width) // 2, line * h + h - 3 - q.height))
    save('fans', bleed(page), 82, 82)


def make_cutouts():
    page = Image.new('RGBA', (2048, 1728))
    slots = {'poplar-a': (4, 4, 292, 1020), 'poplar-gold': (304, 4, 252, 1020), 'poplar-b': (564, 4, 392, 1020),
             'broadleaf': (964, 4, 536, 536), 'apricot': (1508, 4, 536, 536), 'horse': (964, 552, 536, 360),
             'town': (0, 1036, 2048, 688)}
    for name, (x, y, w, h) in slots.items():
        im = trim(clean(load(name), 0.3, 0.8))
        k = min(w / im.width, h / im.height)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        px, py = x + (w - im.width) // 2, y + h - im.height
        page.paste(im, (px, py))
        print(f"  {name}: [{px}, {py}, {im.width}, {im.height}]")
    save('cutouts', bleed(page), 82, 82)


# ---------------------------------------------------------------- surfaces
def tileable(a, edge=0.12):
    """Cross-fades the borders into the opposite side."""
    h, w = a.shape[:2]
    for axis, n in ((0, h), (1, w)):
        m = int(n * edge)
        a = np.moveaxis(a, axis, 0)
        body, tail = a[:n - m].copy(), a[n - m:]
        k = smooth(np.arange(m) / m, 0, 1).reshape((-1,) + (1,) * (a.ndim - 1))
        body[:m] = tail * (1 - k) + body[:m] * k
        a = np.moveaxis(body, 0, axis)
    return a


def even(a, size=0.25):
    """Flattens large light and dark areas that would show as a repeat."""
    n = int(a.shape[0] * size)
    big = np.pad(a, ((n, n), (n, n), (0, 0)), mode='wrap')
    im = Image.fromarray((big * 255).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(n / 2))
    low = np.asarray(im).astype(np.float32)[n:-n, n:-n] / 255
    return a * (low.mean((0, 1)) / np.maximum(low, 0.05))


def linear(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def srgb(a):
    a = a.clip(0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def make_surfaces():
    S = 512
    names = ['limewash', 'cutstone', 'drystone', 'terrace', 'plaster', 'corrugated', 'earth', 'turf']
    page = np.full((S * (len(names) + 1), S, 3), srgb(np.array(0.5)), np.float32)
    for i, name in enumerate(names):
        im = np.asarray(load(name, 'RGB')).astype(np.float32) / 255
        # Coursed walls already wrap. A cross-fade would double their joints.
        if name not in ('limewash', 'cutstone'):
            im = tileable(im)
        if name != 'corrugated':
            im = even(im)
        im = np.asarray(Image.fromarray((im * 255).clip(0, 255).astype(np.uint8)).resize((S, S), Image.LANCZOS)).astype(np.float32) / 255
        lin = linear(im)
        # Vertex colour carries the hue. The slice only holds detail around 0.5.
        keep = {'drystone': 1.0, 'turf': 0.5}.get(name, 0.45)
        grey = lin.mean(-1, keepdims=True)
        lin = lin / lin.mean((0, 1)) * keep + grey / grey.mean() * (1 - keep)
        page[S * (i + 1):S * (i + 2)] = srgb(lin * 0.5)
    im = Image.fromarray((page * 255).clip(0, 255).astype(np.uint8))
    half = Image.new('RGB', (S // 2, im.height // 2))
    for i in range(len(names) + 1):
        half.paste(im.crop((0, i * S, S, (i + 1) * S)).resize((S // 2, S // 2), Image.LANCZOS), (0, i * S // 2))
    save('surfaces', im, 78, 80, half)


def make_soil():
    S = 1024
    for name, out in (('earth', 'earth'), ('drygrass', 'drygrass')):
        im = even(tileable(np.asarray(load(name, 'RGB')).astype(np.float32) / 255))
        save(out, Image.fromarray((im * 255).clip(0, 255).astype(np.uint8)).resize((S, S), Image.LANCZOS), 80, 82)
    # Where things happened on this pitch. Red: grass, green: trodden dust, blue: chalk left.
    W, H = 1024, 640
    y, x = np.mgrid[0:H, 0:W]
    mx, mz = x / W * 120 - 60, y / H * 75 - 37.5
    warp = lambda a, k: np.asarray(Image.fromarray(a))[(y + k * (noise(W, H, 9, 3) - 0.5)).clip(0, H - 1).astype(int), (x + k * (noise(W, H, 9, 3) - 0.5)).clip(0, W - 1).astype(int)]
    patches = warp(noise(W, H, 22, 6), 70)
    streaks = warp(noise(W, H, 84, 4), 30)
    region = noise(W, H, 3, 2)
    gx = np.abs(mx)
    bare = np.exp(-(((gx - 50) / 6.5) ** 2 + (mz / 8) ** 2)) + 0.8 * np.exp(-((mx / 9) ** 2 + (mz / 8) ** 2)) \
        + 0.5 * np.exp(-(((np.abs(mz) - 35.5) / 2.2) ** 2)) + 0.45 * np.exp(-(((gx - 41.5) / 3) ** 2 + (mz / 5) ** 2))
    value = patches * 0.56 + streaks * 0.44 + (region - 0.5) * 0.2 - bare * 0.32
    cut = np.quantile(value, 0.74)
    grass = smooth(value, cut - 0.07, cut + 0.10)
    dust = (0.5 + 0.62 * bare + 0.9 * (noise(W, H, 6, 5) - 0.5) + 0.35 * (streaks - 0.5)).clip(0, 1)
    chalk = (0.62 + 1.5 * (noise(W, H, 60, 3) - 0.5) - 0.4 * bare).clip(0.12, 1)
    page = Image.fromarray((np.dstack([grass, dust, chalk]) * 255).astype(np.uint8))
    save('worn', page, 86, 86, page.resize((768, 480), Image.LANCZOS))


jobs = dict(range=make_range, clouds=make_clouds, crowd=make_crowd, fans=make_fans, cutouts=make_cutouts, surfaces=make_surfaces, soil=make_soil)
for key, job in jobs.items():
    if not only or key in only:
        job()

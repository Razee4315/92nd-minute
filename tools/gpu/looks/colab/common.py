"""Settings, downloads and checks shared by every stage. No game code and no Blender here."""
import hashlib, json, os, sys, time, urllib.request
import cv2
import numpy as np
from scipy import ndimage

ROOT = os.environ.get('LOOKS_ROOT', '/content/looks')            # scripts, inputs, downloads
OUT = os.environ.get('LOOKS_OUT', ROOT + '/out')                 # results, on Drive in the notebook
SMOKE = os.environ.get('LOOKS_SMOKE', '1') == '1'
SIZE = 1024 if SMOKE else 2048                                   # pixels of a tiling surface
TILE = 2.0                                                       # metres one tile covers
SUN = np.array([-49.0, 54.0, 38.0]) / np.linalg.norm([-49.0, 54.0, 38.0])
ASSETS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets.json')))['files']
# The art that is already in the public repository, at the commit the notebook was written for.
REPO = 'https://raw.githubusercontent.com/Razee4315/92nd-minute/bdd4207/public/'


def log(*words):
    print(time.strftime('%H:%M:%S'), *words, flush=True)


def path(*parts):
    p = os.path.join(OUT, *parts)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    return p


def download(url, file, md5=None):
    if os.path.exists(file):
        return file
    os.makedirs(os.path.dirname(file), exist_ok=True)
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'looks-asset-builder/1.0'})
            data = urllib.request.urlopen(request, timeout=120).read()
            break
        except Exception as error:
            if attempt == 3:
                raise
            log('Retrying', url, error)
            time.sleep(4 * 2 ** attempt)
    if md5 and hashlib.md5(data).hexdigest() != md5:
        raise RuntimeError(f'{url} is not the file this pipeline was checked with')
    with open(file + '.part', 'wb') as f:
        f.write(data)
    os.replace(file + '.part', file)
    return file


def asset(name):
    """A pinned CC0 scan, small in a smoke test."""
    big = '8k' if '_sky' in name else '2k'
    name += '_1k' if SMOKE else '_' + big
    entry = ASSETS[name]
    return download(entry['url'], f'{ROOT}/cache/{name}{os.path.splitext(entry["url"])[1]}', entry['md5'])


def game(name):
    """A texture the game already ships, as float RGB(A) in 0..1, still gamma encoded."""
    local = os.environ.get('LOOKS_GAME')
    file = os.path.join(local, name) if local else download(REPO + name, f'{ROOT}/cache/game/{name}')
    image = cv2.imread(file, cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
    return image[..., [2, 1, 0, 3]] if image.shape[2] == 4 else image[..., ::-1].copy()


def linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((np.maximum(x, 0) + 0.055) / 1.055) ** 2.4)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def scan(kind, channel, size=None):
    """One map of a scan as float, colour in linear light. Row 0 is the top of the image."""
    image = cv2.imread(asset(f'{kind}_{channel}'), cv2.IMREAD_COLOR)[..., ::-1].astype(np.float32) / 255
    size = size or SIZE
    if image.shape[0] != size:
        image = resize(image, size, size)
    return linear(image).astype(np.float32) if channel == 'diff' else image if channel == 'nor' else image[..., 1]


def resize(image, width, height):
    """Resizes a tiling image without breaking the tile."""
    h, w = image.shape[:2]
    if (w, h) == (width, height):
        return image
    m = 16
    wrapped = np.pad(image, ((m, m), (m, m)) + ((0, 0),) * (image.ndim - 2), mode='wrap')
    sx, sy = width / w, height / h
    if width < w:
        wrapped = ndimage.gaussian_filter(wrapped, (0.45 / sy, 0.45 / sx) + (0,) * (image.ndim - 2), mode='wrap')
    y, x = np.meshgrid((np.arange(height) + 0.5) / sy - 0.5 + m, (np.arange(width) + 0.5) / sx - 0.5 + m, indexing='ij')
    return cv2.remap(wrapped.astype(np.float32), x.astype(np.float32), y.astype(np.float32), cv2.INTER_CUBIC)


def blur(image, sigma):
    if sigma > 8:
        # A wide blur that wraps round is far quicker as a multiplication of frequencies.
        h, w = image.shape[:2]
        f2 = np.fft.fftfreq(h)[:, None] ** 2 + np.fft.rfftfreq(w)[None] ** 2
        gain = np.exp(-2 * (np.pi * sigma) ** 2 * f2)
        if image.ndim == 3:
            gain = gain[..., None]
        return np.fft.irfft2(np.fft.rfft2(image, axes=(0, 1)) * gain, s=(h, w), axes=(0, 1)).astype(np.float32)
    return ndimage.gaussian_filter(image, (sigma, sigma) + (0,) * (image.ndim - 2), mode='wrap')


def noise(shape, scale, seed, power=1.6):
    """Tiling cloud noise, zero mean and unit spread. `scale` is the largest blob in pixels."""
    h, w = shape
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None]
    f = np.hypot(fx, fy)
    gain = np.where(f > 0, np.maximum(f, 1 / scale) ** -power, 0)
    spectrum = np.fft.rfft2(np.random.default_rng(seed).standard_normal((h, w))) * gain
    out = np.fft.irfft2(spectrum, s=(h, w))
    return ((out - out.mean()) / out.std()).astype(np.float32)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def match(image, target_mean, spread=None):
    """Moves a linear image to a mean colour, keeping its own contrast unless `spread` is given."""
    ratio = image / np.maximum(image.mean((0, 1), keepdims=True), 1e-5)
    if spread is not None:
        ratio = 1 + (ratio - 1) * spread / max(float(ratio.mean(2).std()), 1e-4)
    out = np.clip(ratio, 0.02, None) * np.asarray(target_mean, np.float32)
    # Clipping shifts the mean a little; put it back.
    return out * (np.asarray(target_mean) / np.maximum(out.mean((0, 1)), 1e-5))


def normal_from_height(height, metres):
    """Tangent normal of a tiling height map in metres, y pointing up the image."""
    px = metres / height.shape[1]
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * px)
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * px)
    n = np.dstack([-dx, dy, np.ones_like(height)])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


def save(name, image, bits=8, tiles=False):
    """Writes a PNG (RGB or RGBA, 0..1), and runs the automatic checks on it."""
    image = np.clip(np.nan_to_num(image), 0, 1)
    top = 255 if bits == 8 else 65535
    data = np.round(image * top).astype(np.uint8 if bits == 8 else np.uint16)
    if data.ndim == 3:
        data = data[..., [2, 1, 0] + ([3] if data.shape[2] == 4 else [])]
    file = path(name + '.png')
    if not cv2.imwrite(file, data):
        raise RuntimeError('Could not write ' + file)
    report(name, image, tiles)


def seam(image):
    """Jump across the tile edge compared with ordinary neighbours. About 1 is perfect."""
    g = image if image.ndim == 2 else image[..., :3].mean(2)
    across = np.abs(g[:, 0] - g[:, -1]).mean() / max(np.abs(np.diff(g, axis=1)).mean(), 1e-5)
    down = np.abs(g[0] - g[-1]).mean() / max(np.abs(np.diff(g, axis=0)).mean(), 1e-5)
    return float(max(across, down))


def report(name, image, tiles):
    body = image[..., :3] if image.ndim == 3 else image
    if image.ndim == 3 and image.shape[2] == 4:
        body = body[image[..., 3] > 0.5]
    checks = {'size': list(image.shape), 'mean': round(float(body.mean()), 4), 'spread': round(float(body.std()), 4),
              'blown': round(float((body > 0.985).mean()), 5), 'crushed': round(float((body < 0.004).mean()), 5)}
    problems = []
    if not tiles or tiles == 'data':
        pass
    elif checks['blown'] > 0.02:
        problems.append('blown highlights')
    if tiles:
        checks['seam'] = round(seam(image), 3)
        if checks['seam'] > 1.6:
            problems.append('visible seam')
    if checks['spread'] < 0.002:
        problems.append('flat image')
    checks['problems'] = problems
    note(name, checks)
    log(('CHECK ' if problems else 'ok    ') + name, json.dumps(checks))


def note(name, checks):
    file = path('checks.json')
    everything = json.load(open(file)) if os.path.exists(file) else {}
    everything[name] = checks
    with open(file, 'w') as f:
        json.dump(everything, f, indent=1)


def finished(stage):
    """True when this stage already ran to the end, so a reconnect skips it."""
    if os.path.exists(path('done', stage)) and os.environ.get('LOOKS_REDO') != stage:
        log(stage, 'is already done; delete', path('done', stage), 'to run it again')
        return True
    return False


def finish(stage, started):
    with open(path('done', stage), 'w') as f:
        f.write(f'{time.time() - started:.0f} s\n')
    log(stage, f'finished in {time.time() - started:.0f} s')

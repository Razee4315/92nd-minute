"""Folds, hems and stitched seams for shirt, shorts and socks, laid out on the real body.

Every pixel of the kit texture is traced back to its place on the body. The folds are a
function of that place, so they run on across the seams of the texture: fans from the
armpits and the crotch, drape over the waist, creases inside the elbow. The result goes
into the normal map and, as soft shade, into the cloth picture.
"""
import time

from common import *

SIZE = 1024 if SMOKE else 2048


def body():
    local = os.environ.get('LOOKS_GAME')
    file = os.path.join(local, 'players/m301_body.bin') if local else download(REPO + 'players/m301_body.bin', f'{ROOT}/cache/game/players/m301_body.bin')
    data = open(file, 'rb').read()
    n, k = map(int, np.frombuffer(data[:8], '<u4'))
    at, parts = 8, []
    for wide in (3, 3, 2):
        parts.append(np.frombuffer(data, '<f4', n * wide, at).reshape(-1, wide))
        at += n * wide * 4
    return parts[0], parts[2], np.frombuffer(data[len(data) - k * 2:], '<u2').reshape(-1, 3)


def trace():
    """For each pixel its place on the body and how the body moves along u and down the image."""
    p, uv, faces = body()
    place = np.zeros((SIZE, SIZE, 3), np.float32)
    along, down = np.zeros_like(place), np.zeros_like(place)
    mask = np.zeros((SIZE, SIZE), bool)
    # Pictures are loaded upside up: v grows towards the top row.
    xy = np.stack([uv[:, 0] * SIZE - 0.5, (1 - uv[:, 1]) * SIZE - 0.5], 1)
    for f in faces:
        a, b, c = xy[f]
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-6:
            continue
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c) - 1).astype(int)
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c) + 1).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, SIZE - 1), min(y1, SIZE - 1)
        if x1 <= x0 or y1 <= y0:
            continue
        y, x = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        s = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / det
        t = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det
        inside = (s >= -0.02) & (t >= -0.02) & (s + t <= 1.02)
        if not inside.any():
            continue
        e1, e2 = p[f[1]] - p[f[0]], p[f[2]] - p[f[0]]
        yy, xx = y[inside], x[inside]
        place[yy, xx] = p[f[0]] + s[inside][:, None] * e1 + t[inside][:, None] * e2
        along[yy, xx] = (e1 * (c[1] - a[1]) - e2 * (b[1] - a[1])) / det
        down[yy, xx] = (e2 * (b[0] - a[0]) - e1 * (c[0] - a[0])) / det
        mask[yy, xx] = True
    return place, along, down, mask


def waves(p, scale, seed):
    """Smooth noise in space, zero mean, about -1 to 1."""
    rng = np.random.default_rng(seed)
    out = np.zeros(p.shape[:-1], np.float32)
    for _ in range(9):
        k = rng.normal(0, 1, 3)
        k *= rng.uniform(0.6, 1.5) / np.linalg.norm(k) / scale
        out += np.sin(p @ k.astype(np.float32) * 2 * np.pi + rng.uniform(0, 6.28))
    return out / 3


def ridge(v):
    """A fold is round on top and narrow in the valley."""
    return np.abs(np.sin(0.5 * v)) ** 0.8


def folds(p):
    """Height of the cloth in metres."""
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    ax = np.abs(x)
    bend = 0.75 * waves(p, 0.26, 1) + 0.10 * waves(p, 0.08, 2)
    h = np.zeros_like(x)
    shirt = smooth(y, 0.955, 0.985) * (1 - smooth(y, 1.44, 1.50))
    torso = shirt * (1 - smooth(ax, 0.20, 0.23))
    sleeve = smooth(y, 1.08, 1.12) * smooth(ax, 0.185, 0.215) * (1 - smooth(ax, 0.275, 0.29))
    shorts = (1 - smooth(y, 0.945, 0.965)) * smooth(y, 0.555, 0.575)
    sock = (1 - smooth(y, 0.36, 0.385)) * smooth(y, 0.10, 0.14)
    front = np.sign(z - 0.01)
    # Fans from each armpit across the chest and back.
    for side in (-1, 1):
        dx, dy = x - side * 0.175, y - 1.285
        r, a = np.hypot(dx, dy), np.arctan2(dy, -side * dx)
        h += 0.0042 * torso * ridge(a * 9 + bend * 1.6 + front) * np.exp(-r / 0.12) * smooth(r, 0.015, 0.06)
        dx, dy = x - side * 0.03, y - 0.80
        r, a = np.hypot(dx, dy), np.arctan2(dy, side * dx)
        h += 0.0050 * shorts * ridge(a * 7.5 + bend * 1.5 + 0.7 * front) * np.exp(-r / 0.11) * smooth(r, 0.01, 0.05)
    # Loose cloth hangs in soft verticals towards the hem and gathers sideways at the waist.
    hang = smooth(1.26 - y, 0.0, 0.24)
    h += 0.0040 * torso * hang * ridge(x * 62 + z * 38 + bend * 2.6)
    h += 0.0026 * torso * np.exp(-((y - 1.06) / 0.045) ** 2) * ridge(y * 150 + bend * 3.0 + x * 9)
    h += 0.0034 * shorts * smooth(0.80 - y, 0.0, 0.18) * ridge(ax * 72 + z * 48 + bend * 2.4)
    h += 0.0032 * sleeve * ridge(ax * 105 + y * 26 + bend * 2.0) * (0.4 + 0.6 * smooth(1.42 - y, 0, 0.1))
    # Socks ruck up above the boot and below the knee.
    h += 0.0016 * sock * (np.exp(-((y - 0.17) / 0.035) ** 2) + 0.5 * np.exp(-((y - 0.33) / 0.03) ** 2)) * ridge(y * 330 + bend * 2.0)
    h += 0.0007 * (torso + shorts + sleeve) * waves(p, 0.09, 3)
    # Hems and seams: a raised double edge with stitches beside it.
    def seam(d, on, depth=0.0011):
        stitch = 0.5 + 0.5 * np.sign(np.sin((x + y + z) * 2 * np.pi / 0.0045))
        return on * (depth * np.exp(-(d / 0.0032) ** 2) - 0.8 * depth * np.exp(-((np.abs(d) - 0.0052) / 0.0011) ** 2) * stitch)
    h += seam(y - 0.985, torso) + seam(ax - 0.272, sleeve) + seam(y - 0.580, shorts) + seam(y - 0.945, shorts * (ax < 0.2))
    h += seam(ax - 0.205 + (y - 1.3) * 0.12, shirt * (y > 1.16))
    side_seam = np.abs(z - 0.005)
    h += seam(side_seam, (torso + shorts) * (ax > 0.13), 0.0008)
    return h.astype(np.float32)


def main():
    place, along, down, mask = trace()
    # Real cloth folds are shallow, but under match light they have to be read from three metres.
    h = np.where(mask, folds(place) * 1.9, 0)
    # Empty pixels copy the nearest cloth, so no edge of the layout shows.
    _, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    h = h[iy, ix]
    along, down = along[iy, ix], down[iy, ix]
    px = np.maximum(np.linalg.norm(along, axis=2), 1e-5), np.maximum(np.linalg.norm(down, axis=2), 1e-5)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 / px[0]
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 / px[1]
    # Differences across two separate pieces mean nothing.
    jump = np.linalg.norm(place - np.roll(place, 1, 1), axis=2) + np.linalg.norm(place - np.roll(place, 1, 0), axis=2) > 0.03
    calm = cv2.erode((mask & ~jump).astype(np.uint8), np.ones((3, 3))) > 0
    gx, gy = np.where(calm, gx, 0), np.where(calm, gy, 0)
    # The map in the game keeps green pointing down the picture.
    old = game('players/body_normal.webp')[..., :3].astype(np.float32)
    old = cv2.resize(old, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    n = old * 2 - 1
    # The scanned creases stay as a base; ours carry the larger movement.
    slope = np.dstack([n[..., 0] / np.maximum(n[..., 2], 0.2) - np.clip(gx, -1.1, 1.1), n[..., 1] / np.maximum(n[..., 2], 0.2) - np.clip(gy, -1.1, 1.1)])
    out = np.dstack([slope, np.ones((SIZE, SIZE), np.float32)])
    out /= np.linalg.norm(out, axis=2, keepdims=True)
    save('players/body_normal', out * 0.5 + 0.5)
    cloth = cv2.resize(game('players/fabric.webp')[..., :3].astype(np.float32), (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    # Valleys are darker and ridges lighter. The size follows the body, not the picture.
    scale = float(np.median(px[0][mask]))
    around = cv2.GaussianBlur(h, (0, 0), 0.012 / scale)
    shade = np.clip(1 + (h - around) * 42, 0.72, 1.10)
    skin = (np.abs(place[..., 0]) > 0.29) & (place[..., 1] > 1.0)
    shade = np.where(mask & ~skin[iy, ix], shade, 1)
    save('players/fabric', np.clip(cloth * shade[..., None], 0, 1))
    note('players/folds', {'covered': round(float(mask.mean()), 3), 'steepest': round(float(np.percentile(np.hypot(gx, gy)[mask], 99)), 3), 'problems': [] if mask.mean() > 0.3 else ['the body did not cover its texture']})


if __name__ == '__main__':
    began = time.time()
    if not finished('folds'):
        main()
        finish('folds', began)

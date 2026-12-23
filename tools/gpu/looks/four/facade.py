"""Windows, doors, shutters, seats, stains and the wall layers they belong to.

Everything here is a relief that is modelled as heights and then lit: sky from the whole
upper half, sun from above on the left, and real shadows across the depth of a window
frame. No model weights, no photographs except the CC0 scans for grain.
"""
import time

from common import *

N = 256 if SMOKE else 1024          # one cell
UNIT = 1.5                          # metres across a window cell


class Relief:
    """A front view built from boxes. Heights in metres towards the viewer."""

    def __init__(self, wide, tall, seed):
        self.w, self.h = wide, tall
        self.y, self.x = np.mgrid[0:N, 0:N].astype(np.float32)
        self.x, self.y = (self.x + 0.5) / N * wide, (N - self.y - 0.5) / N * tall
        self.depth = np.zeros((N, N), np.float32)
        self.color = np.ones((N, N, 3), np.float32) * 0.5
        self.gloss = np.zeros((N, N), np.float32)
        self.seed = seed

    def box(self, x0, x1, y0, y1, depth, color, gloss=0.0, grain=0.0, along='x'):
        m = (self.x >= x0) & (self.x < x1) & (self.y >= y0) & (self.y < y1)
        self.depth[m] = depth
        c = np.broadcast_to(np.array(color, np.float32), (N, N, 3)).copy()
        if grain:
            self.seed += 1
            n = noise((N, N), N / 3, self.seed, 1.3)
            # Wood and brushed metal run one way.
            n = cv2.GaussianBlur(n, (0, 0), sigmaX=N / 24 if along == 'x' else 0.6, sigmaY=0.6 if along == 'x' else N / 24)
            c *= np.clip(1 + grain * n / max(n.std(), 1e-5), 0.4, 1.7)[..., None]
        self.color[m] = c[m]
        self.gloss[m] = gloss
        return m

    def light(self):
        px = N / self.w
        d = self.depth
        gy, gx = np.gradient(d, self.h / N, self.w / N)
        normal = np.dstack([-gx, gy, np.ones_like(d)])
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        sun = np.array([-0.42, 0.62, 0.66]) / np.linalg.norm([-0.42, 0.62, 0.66])
        lit = np.clip(normal @ sun, 0, None)
        # March towards the sun across the relief.
        shade = np.ones_like(d)
        for k in range(1, 40):
            run = k * 0.006
            sx, sy = sun[0] / sun[2] * run * px, -sun[1] / sun[2] * run * N / self.h
            moved = cv2.warpAffine(d, np.float32([[1, 0, -sx], [0, 1, -sy]]), (N, N), borderMode=cv2.BORDER_REPLICATE)
            shade = np.minimum(shade, 1 - np.clip((moved - d - run) / 0.012, 0, 1))
        ao = np.ones_like(d)
        for reach in (0.012, 0.03, 0.08):
            around = cv2.GaussianBlur(d, (0, 0), max(0.7, reach * px))
            ao *= 1 - np.clip((around - d) / (reach * 1.6), 0, 0.62)
        level = 0.55 * ao + 0.62 * lit * shade
        out = self.color * level[..., None]
        # Glass shows a pale sky above and the street below.
        sky = np.clip(0.10 + 0.34 * (self.y / self.h) ** 2, 0, 1)
        out += (self.gloss * sky * (0.55 + 0.45 * shade))[..., None] * np.array([0.80, 0.92, 1.0])
        return np.clip(out, 0, 1)

    def wear(self, amount, seed):
        """Rain streaks and dust that gathers low down."""
        n = noise((N, N), N / 5, seed, 1.5)
        run = cv2.GaussianBlur(noise((N, N), N / 40, seed + 1, 0.7), (0, 0), sigmaX=0.8, sigmaY=N / 12)
        dirt = np.clip(0.5 + 0.22 * n + 0.9 * run / max(run.std(), 1e-5) * 0.18, 0, 1) * amount
        dirt = np.clip(dirt + amount * 0.8 * np.exp(-self.y / (0.10 * self.h)), 0, 0.8)
        self.color = self.color * (1 - dirt[..., None]) + np.array([0.20, 0.165, 0.125], np.float32) * dirt[..., None]


def window(kind):
    r = Relief(UNIT, 1.4, 100 + kind * 7)
    wood = [(0.20, 0.105, 0.055), (0.62, 0.60, 0.54), (0.10, 0.22, 0.27), (0.33, 0.19, 0.10)][kind]
    r.box(0, UNIT, 0, 1.4, 0.0, (0.55, 0.52, 0.47), grain=0.05)            # plaster reveal
    r.box(0.07, UNIT - 0.07, 0.08, 1.34, -0.14, (0.022, 0.024, 0.028))     # dark room
    rng = np.random.default_rng(kind)
    # Curtains inside, drawn differently in every house.
    cloth = [(0.42, 0.10, 0.09), (0.50, 0.46, 0.38), (0.12, 0.22, 0.38), (0.55, 0.40, 0.14)][kind]
    for side in (0, 1):
        reach = 0.16 + 0.26 * rng.random()
        a, b = (0.09, 0.09 + reach) if side == 0 else (UNIT - 0.09 - reach, UNIT - 0.09)
        m = r.box(a, b, 0.10, 1.32, -0.12, np.array(cloth) * 0.55)
        folds = 0.5 + 0.5 * np.sin(r.x * 62 + 2 * np.sin(r.y * 3))
        r.color[m] *= (0.55 + 0.6 * folds[..., None])[m]
    r.gloss[(r.depth < -0.1)] = 0.34
    t = 0.055
    for x0, x1, y0, y1 in ((0.05, UNIT - 0.05, 0.06, 0.06 + t), (0.05, UNIT - 0.05, 1.36 - t, 1.36), (0.05, 0.05 + t, 0.06, 1.36), (UNIT - 0.05 - t, UNIT - 0.05, 0.06, 1.36)):
        r.box(x0, x1, y0, y1, -0.045, wood, grain=0.14, along='x' if x1 - x0 > y1 - y0 else 'y')
    bars = [(0.5,), (0.333, 0.667), (0.5,), (0.333, 0.667)][kind]
    for f in bars:
        r.box(UNIT * f - 0.022, UNIT * f + 0.022, 0.08, 1.34, -0.055, wood, grain=0.14, along='y')
    r.box(0.07, UNIT - 0.07, 0.93, 0.965, -0.06, wood, grain=0.14)
    if kind in (1, 3):
        for i in range(1, 12):                                             # iron grille
            x = i * UNIT / 12
            r.box(x - 0.007, x + 0.007, 0.08, 1.34, -0.012, (0.055, 0.052, 0.05))
        for y in (0.42, 0.80, 1.15):
            r.box(0.06, UNIT - 0.06, y - 0.008, y + 0.008, -0.008, (0.055, 0.052, 0.05))
    if kind == 2:                                                          # one shutter open
        r.box(0.05, 0.30, 0.06, 1.36, 0.02, np.array(wood) * 1.25, grain=0.16, along='y')
        for i in range(16):
            r.box(0.075, 0.275, 0.12 + i * 0.075, 0.155 + i * 0.075, 0.032, np.array(wood) * 1.35, grain=0.10)
    r.box(0.0, UNIT, 0.0, 0.055, 0.06, (0.60, 0.57, 0.52), grain=0.07)     # sill
    r.wear(0.16, 300 + kind)
    return r.light()


def door(kind):
    """0 plank door, 1 panelled door, 2 and 3 rolling shutters of shops."""
    wide, tall = (1.1, 2.37) if kind < 2 else (2.6, 2.37)
    r = Relief(wide, tall, 200 + kind * 9)
    r.box(0, wide, 0, tall, 0.0, (0.50, 0.47, 0.42), grain=0.05)
    if kind < 2:
        wood = [(0.16, 0.085, 0.045), (0.055, 0.20, 0.17)][kind]
        r.box(0.06, wide - 0.06, 0, tall - 0.06, -0.08, wood, grain=0.18, along='y')
        if kind == 0:
            for i in range(1, 6):
                x = 0.06 + i * (wide - 0.12) / 6
                r.box(x - 0.005, x + 0.005, 0, tall - 0.06, -0.10, np.array(wood) * 0.35)
            for y in (0.35, 1.15, 1.95):
                r.box(0.09, wide - 0.09, y - 0.055, y + 0.055, -0.045, np.array(wood) * 1.15, grain=0.16)
        else:
            for y0, y1 in ((0.18, 0.95), (1.12, 2.12)):
                for x0, x1 in ((0.15, 0.51), (0.59, 0.95)):
                    r.box(x0, x1, y0, y1, -0.105, np.array(wood) * 0.8, grain=0.14, along='y')
                    r.box(x0 + 0.05, x1 - 0.05, y0 + 0.05, y1 - 0.05, -0.085, wood, grain=0.14, along='y')
        r.box(wide - 0.22, wide - 0.16, 1.0, 1.16, -0.03, (0.32, 0.27, 0.16))
    else:
        paint_of = [(0.27, 0.36, 0.40), (0.33, 0.24, 0.12)][kind - 2]
        m = r.box(0.07, wide - 0.07, 0, tall - 0.24, -0.06, paint_of, gloss=0.10, grain=0.06)
        r.depth[m] += (0.014 * np.abs(np.sin(r.y * np.pi / 0.085)))[m]     # slats
        r.box(0.0, wide, tall - 0.24, tall, 0.05, np.array(paint_of) * 0.8, grain=0.08)
        r.box(0.07, wide - 0.07, 0.0, 0.07, -0.03, np.array(paint_of) * 0.6)
        r.box(wide / 2 - 0.07, wide / 2 + 0.07, 0.10, 0.15, 0.0, (0.12, 0.12, 0.12))
    r.wear(0.24, 400 + kind)
    return r.light()


def seats():
    """Four plastic seats seen from the pitch, neutral so the club colour of the game tints them."""
    r = Relief(2.08, 0.5, 500)
    r.box(0, 2.08, 0, 0.5, -0.30, (0.23, 0.23, 0.225), grain=0.06)
    for i in range(4):
        c = 0.26 + i * 0.52
        x, y = (r.x - c) / 0.225, (r.y - 0.30) / 0.20
        back = np.maximum(np.abs(x) ** 3.2 + np.abs(y) ** 4, 0) < 1
        r.depth[back] = (-0.12 - 0.045 * (1 - x ** 2) + 0.03 * y)[back]
        r.color[back], r.gloss[back] = 0.62, 0.10
        slot = back & (np.abs(y - 0.45) < 0.10) & (np.abs(x) < 0.42)
        r.depth[slot], r.color[slot] = -0.22, 0.10
        pan = (np.abs(r.x - c) < 0.215) & (np.abs(r.y - 0.085) < 0.045)
        r.depth[pan] = (0.0 - 0.8 * (r.y - 0.085) ** 2 * 10)[pan]
        r.color[pan], r.gloss[pan] = 0.66, 0.16
        r.box(c - 0.02, c + 0.02, 0, 0.05, -0.10, (0.16, 0.16, 0.16))
    r.wear(0.05, 510)
    out = r.light()
    return out / out.mean() * 0.42


def stains(size):
    """Grime for whole walls: mean one half, streaks from above, damp along the ground."""
    n = noise((size, size), size / 3, 600, 1.7)
    run = cv2.GaussianBlur(np.tile(noise((size, size), size / 30, 601, 0.7), (3, 1)), (0, 0), sigmaX=1.2, sigmaY=size / 9)[size:2 * size]
    cracks = np.exp(-(np.abs(noise((size, size), size / 4, 602, 1.35)) / 0.018) ** 2) * (noise((size, size), size / 3, 603, 2) > 0.5)
    flakes = smooth(noise((size, size), size / 6, 604, 1.25), 1.35, 1.6)
    v = 0.5 + 0.040 * n + 0.030 * run / max(run.std(), 1e-5) - 0.14 * cv2.GaussianBlur(cracks.astype(np.float32), (0, 0), 0.8) + 0.08 * flakes
    warm = 0.5 + 0.02 * noise((size, size), size / 4, 605, 1.8)
    v = v - v.mean() + 0.5
    return np.dstack([v * (0.96 + 0.08 * warm), v, v * (1.04 - 0.08 * warm)])


def quarter(make):
    """Four variants in one layer: 0 top left, 1 top right, 2 bottom left, 3 bottom right."""
    a, b, c, d = (make(k) for k in range(4))
    return np.vstack([np.hstack([a, b]), np.hstack([c, d])])


def main():
    size = 384 if SMOKE else 768
    page = game('world/surfaces.webp')[..., :3].astype(np.float32)
    step = page.shape[1]
    old = [linear(page[i * step:(i + 1) * step]).astype(np.float32) for i in range(9)]
    layers = [np.ones((size, size, 3), np.float32) * old[0].mean((0, 1))]
    for i, name in ((1, 'limewash'), (2, 'cutstone'), (3, 'drystone')):
        file = path('raw', f'stone-{name}.png')
        better = linear(cv2.imread(file)[..., ::-1].astype(np.float32) / 255).astype(np.float32) if os.path.exists(file) else old[i]
        layers.append(match(resize(better, size, size), old[i].mean((0, 1))))
    # Concrete, plaster and tin were nearly blank; these bring joints, trowel marks and rust.
    for i, name, colour in ((4, 'concrete', 0.10), (5, 'plaster', 0.12), (6, 'tin', 0.55)):
        diff, ao, n = scan(name, 'diff', size), scan(name, 'ao', size), scan(name, 'nor', size) * 2 - 1
        c = diff * (ao ** 1.3 * np.clip(1 + 0.6 * (n[..., 1] * 0.7 + n[..., 2] - 1), 0.5, 1.5))[..., None]
        c = c / blur(c, size / 4) * c.mean((0, 1))
        grey = c.mean(2, keepdims=True) * np.ones(3)
        c = (1 - colour) * grey + colour * c / c.mean((0, 1)) * c.mean()
        layers.append(match(c.astype(np.float32), old[i].mean((0, 1)), {4: 0.17, 5: 0.12, 6: 0.26}[i]))
    ground = scan('soil', 'diff', size) * (0.5 + 0.5 * scan('soil', 'ao', size))[..., None]
    layers.append(match(ground / blur(ground, size / 6) * ground.mean((0, 1)), old[7].mean((0, 1)), 0.2))
    layers.append(resize(old[8], size, size))
    small = lambda x: np.clip(linear(srgb(cv2.resize(x.astype(np.float32), (size, size), interpolation=cv2.INTER_AREA))), 0, 1)
    windows, doors = quarter(window), quarter(door)
    layers += [small(windows), small(doors), linear(np.clip(stains(size), 0, 1)).astype(np.float32), small(seats())]
    save('raw/windows', srgb(windows))
    save('raw/doors', srgb(doors))
    save('world/surfaces4', srgb(np.concatenate(layers)))
    note('world/surfaces4-order', {'layers': ['plain', 'limewash', 'cutstone', 'drystone', 'concrete', 'plaster', 'tin', 'earth', 'grass', 'windows 2x2', 'doors 2x2', 'stains', 'seats'], 'problems': []})


if __name__ == '__main__':
    began = time.time()
    if not finished('facade'):
        main()
        finish('facade', began)

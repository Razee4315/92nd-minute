"""Turns the people pages of a looks-4 run into the ones the game ships.

    python tools/gpu/looks/people4.py tools/gpu/looks/result4/game [public/looks]

Takes off every stripe, badge and maker's mark, gives the repeated people other clothes, and
drops the two rows that came back as copies. Rows: sit, cheer, stand, back, staff.
The last six backs of the local page are the women and girls of today's crowd, from the front.
"""
import os, sys
import cv2
import numpy as np
from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, '../../art'))
RAW = os.path.join(here, '../../../artifacts/art')
W, H, ACROSS = 192, 384, 24
game, out = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, '../../../public/looks')

# Marks on the staff: person, then middle and half size of a box, in pixels of one cell.
MARKS = [(0, 65, 295, 14, 14), (1, 105, 104, 6, 7), (1, 137, 100, 8, 13), (1, 70, 92, 9, 9), (2, 113, 88, 9, 8), (2, 146, 175, 6, 6),
         (4, 115, 82, 10, 8), (5, 134, 207, 8, 7), (5, 111, 90, 5, 5), (6, 135, 250, 8, 7), (7, 132, 246, 8, 7), (7, 119, 93, 5, 6),
         (8, 123, 96, 10, 7), (8, 153, 101, 6, 8), (9, 147, 159, 6, 6), (10, 148, 104, 7, 7), (11, 169, 107, 6, 9)]


def figures(name):
    from importlib.util import module_from_spec, spec_from_file_location
    global build
    if 'build' not in globals():
        spec = spec_from_file_location('build_world', os.path.join(here, '../../art/build-world.py'))
        build = module_from_spec(spec)
        argv, sys.argv = sys.argv, ['build-world.py', 'nothing']
        try:
            spec.loader.exec_module(build)
        except (SystemExit, KeyError):
            pass
        sys.argv = argv
    return build.figures(name)


def plain_shoes(cell, top):
    """Thin light or dark marks on a shoe disappear; its shape and colour stay."""
    part = cell[top:, :, :3]
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
    solid = cell[top:, :, 3:] > 128
    filled = np.where(solid, part, np.median(part[solid[..., 0]], 0) if solid.any() else 0).astype(np.uint8)
    flat = cv2.morphologyEx(cv2.morphologyEx(filled, cv2.MORPH_OPEN, k), cv2.MORPH_CLOSE, k)
    cell[top:, :, :3] = np.where(solid, cv2.GaussianBlur(flat, (0, 0), 1.6), part)


def patch(cell, x, y, w, h):
    mask = np.zeros((H, W), np.uint8)
    cv2.ellipse(mask, (x, y), (w, h), 0, 0, 360, 255, -1)
    solid = cell[..., 3] > 128
    rgb = cell[..., :3].copy()
    ring = (cv2.dilate(mask, np.ones((9, 9))) > 0) & (mask == 0) & solid
    rgb[~solid] = np.median(rgb[ring], 0)
    cell[..., :3] = np.where((mask > 0)[..., None] & solid[..., None], cv2.inpaint(rgb, mask, 5, cv2.INPAINT_TELEA), cell[..., :3])


def put(cell, figure):
    """Puts a cleaned cut-out exactly where the striped one stood."""
    ys, xs = np.nonzero(cell[..., 3] > 60)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    cell[:] = 0
    cell[y0:y1, x0:x1] = np.asarray(figure.resize((x1 - x0, y1 - y0), Image.LANCZOS))


def other_clothes(cell, pose, lab_shift):
    """Dyes the upper garment. Skin, hair and trousers of another colour are left alone."""
    lab = cv2.cvtColor(cell[..., :3], cv2.COLOR_RGB2LAB).astype(np.float32)
    ys, xs = np.nonzero(cell[..., 3] > 128)
    top, tall, middle = ys.min(), ys.max() - ys.min(), int(np.median(xs))
    chest = {'sit': 0.36, 'cheer': 0.42, 'stand': 0.27, 'back': 0.30}[pose]
    neck = {'sit': 0.27, 'cheer': 0.31, 'stand': 0.165, 'back': 0.165}[pose]
    y = int(top + chest * tall)
    # Beside the zip, where an open jacket hangs, not the shirt under it.
    a, b = {'sit': (34, 50), 'cheer': (15, 25), 'stand': (19, 29), 'back': (0, 25)}[pose]
    side = np.concatenate([lab[y - 9:y + 9, middle + a:middle + b], lab[y - 9:y + 9, middle - b:middle - a]]).reshape(-1, 3)
    garment = np.median(side, 0)
    near = np.exp(-(((lab[..., 1:] - garment[1:]) ** 2).sum(-1) / 90) - ((lab[..., 0] - garment[0]) / 55) ** 2)
    rows, cols = np.mgrid[:H, :W]
    wide = {'sit': 31, 'cheer': 19, 'stand': 21, 'back': 21}[pose]
    head = ((cols - middle) / wide) ** 2 + (np.maximum(rows - top - neck * tall * 0.72, 0) / (neck * tall * 0.30)) ** 2 < 1
    shoes = rows > top + 0.925 * tall
    hand = (rows < top + 0.13 * tall) & (pose == 'cheer')
    near[head | hand | shoes] = 0
    near = cv2.GaussianBlur(near.astype(np.float32), (0, 0), 1.6)[..., None]
    dyed = lab.copy()
    dyed[..., 0] = garment[0] + lab_shift[0] + (lab[..., 0] - garment[0]) * (1.15 if lab_shift[0] > 0 else 0.9)
    dyed[..., 1:] = np.array([128, 128]) + np.array(lab_shift[1:]) + (lab[..., 1:] - garment[1:]) * 0.5
    mixed = (lab * (1 - near) + dyed * near).clip(0, 255).astype(np.uint8)
    cell[..., :3] = cv2.cvtColor(mixed, cv2.COLOR_LAB2RGB)


# How much lighter, and which colour (green-red, blue-yellow), a copy's coat becomes.
DYES = [(22, -9, -4), (14, -12, 8), (18, 22, 6), (6, 1, -16), (34, 8, 24), (10, -2, -9),
        (26, 2, -20), (4, -10, 10), (10, 16, 4), (20, 12, 18), (16, -8, -10), (12, 14, -6)]


def bleed(page):
    a = page.astype(np.float32)
    weight = a[..., 3:] / 255
    total, mass = a[..., :3] * weight, weight.copy()
    for s in (2, 6, 18):
        b, m = cv2.GaussianBlur(a[..., :3] * weight, (0, 0), s), cv2.GaussianBlur(weight, (0, 0), s)[..., None]
        total, mass = total + b * 0.01, mass + m * 0.01
    page[..., :3] = np.where(a[..., 3:] > 250, a[..., :3], total / np.maximum(mass, 1e-5)).clip(0, 255)
    return page


def staff(source):
    cells = [source[6 * H:, i * W:(i + 1) * W].copy() for i in range(12)]
    for who, x, y, w, h in MARKS:
        patch(cells[who], x, y, w, h)
    cells[4][240:, 128:, 3] = 0  # a loose thread
    for cell in cells:
        plain_shoes(cell, 336)
    return cells + [c[:, ::-1].copy() for c in cells]


def build_page(name):
    source = np.array(Image.open(f'{game}/hd/world/people-{name}.webp').convert('RGBA'))
    get = lambda row, column: source[row * H:(row + 1) * H, column * W:(column + 1) * W].copy()
    rows = [[get(r, c) for c in range(ACROSS)] for r in (0, 1, 2, 5)]
    sit, cheer, stand, back = rows
    striped = figures('crowd-back')[5]
    for c in (5, 11, 17, 23):
        put(back[c], striped)
    if name == 'local':
        # The same people sat and cheered in a different order.
        cheer[12:18] = [cheer[c] for c in (12, 15, 16, 14, 13, 17)]
        # Whoever stands up stays the same person, or at least the same age and kind.
        stand[:] = [stand[c].copy() for c in (0, 1, 2, 3, 4, 5, 6, 11, 9, 8, 10, 7, 6, 9, 11, 8, 7, 10, 0, 1, 2, 3, 4, 5)]
        put(sit[11], figures('crowd-plain-sit')[5]); put(cheer[11], figures('crowd-plain-cheer')[5])
        put(sit[13], figures('crowd-sit')[1]); put(cheer[13], figures('crowd-cheer')[3])
        for k, c in enumerate(range(18, 24)):
            other_clothes(sit[c], 'sit', DYES[k]); other_clothes(cheer[c], 'cheer', DYES[k])
            other_clothes(stand[c], 'stand', DYES[k])
        for k, c in enumerate(range(12, 18)):
            other_clothes(stand[c], 'stand', DYES[6 + k])
    for c in range(6, 24):
        if c % 6 == 5:
            continue  # the plain blue tracksuit stays blue
        other_clothes(back[c], 'back', DYES[(c * 5) % 12])
    for cell in back:
        plain_shoes(cell, 346)
    if name == 'local':
        women = figures('crowd-women')
        scale = min((H - 8) / max(w.height for w in women), (W - 4) / max(w.width for w in women))
        for c, w in zip(range(18, 24), women):
            w = w.resize((min(W - 4, round(w.width * scale)), round(w.height * scale)), Image.LANCZOS)
            back[c][:] = 0
            x = (W - w.width) // 2
            back[c][H - 4 - w.height:H - 4, x:x + w.width] = np.asarray(w)
    page = np.vstack([np.hstack(r) for r in (*rows, staff(source))])
    return bleed(page)


for name in ('local', 'club'):
    page = Image.fromarray(build_page(name), 'RGBA')
    for kind, quality in (('hd', 88), ('phone', 84)):
        file = os.path.join(out, kind, 'world', f'people-{name}.webp')
        os.makedirs(os.path.dirname(file), exist_ok=True)
        (page if kind == 'hd' else page.resize((page.width // 2, page.height // 2), Image.LANCZOS)).save(file, quality=quality, method=4)
        print(file, os.path.getsize(file) // 1000, 'KB')

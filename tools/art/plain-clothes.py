"""Takes stripes and marks off the sportswear in the crowd artwork, so nobody wears a brand.

    python tools/art/plain-clothes.py            then: python tools/art/build-world.py crowd fans

Works on artifacts/art in place. A light mark inside coloured cloth is filled from the
cloth around it, and the folds that ran through it are kept.
"""
import cv2
import numpy as np

RAW = 'artifacts/art/'
# picture, person from the left, and per garment: rows from head to foot, how light a mark is
JOBS = [
    ('crowd-plain-sit', 5, [(0.17, 0.60, 'jacket')]),
    ('crowd-sit', 1, [(0.17, 0.60, 'jacket')]),
    ('crowd-plain-cheer', 5, [(0.02, 0.56, 'jacket')]),
    ('crowd-cheer', 3, [(0.095, 0.56, 'jacket'), (0.50, 0.955, 'trousers')]),
    ('crowd-back', 5, [(0.10, 0.56, 'jacket'), (0.48, 0.945, 'trousers')]),
]


def floor_of(alpha):
    """Some cut-outs keep a veil behind the people. The same rule as clean() in build-world.py."""
    veil = np.quantile(np.concatenate([alpha[:12].ravel(), alpha[:, :6].ravel()]), 0.98) / 255
    low, high = (veil + 0.05, 0.98) if veil > 0.35 else (0.45, 0.9)
    return (low + 60 / 255 * (high - low)) * 255


def people(alpha, least):
    solid = np.concatenate([[False], (alpha > least).sum(0) > 3, [False]])
    spans = np.flatnonzero(np.diff(solid.astype(int))).reshape(-1, 2)
    found = [s for s in spans if s[1] - s[0] > 60]
    assert len(found) == 6, found
    return found


for name, who, garments in JOBS:
    file = RAW + name + '.png'
    image = cv2.imread(file, cv2.IMREAD_UNCHANGED)
    least = floor_of(image[..., 3])
    x0, x1 = people(image[..., 3], least)[who]
    rows = np.flatnonzero((image[:, x0:x1, 3] > least).any(1))
    top, tall = rows[0], rows[-1] - rows[0]
    changed = 0
    for a, b, kind in garments:
        y0, y1 = int(top + a * tall), int(top + b * tall)
        part = image[y0:y1, x0:x1]
        bgr, solid = part[..., :3].copy(), part[..., 3] > least
        hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV).astype(np.float32)
        hue, sat, val = hsv[..., 0], hsv[..., 1] / 255, hsv[..., 2] / 255
        if kind == 'jacket':
            red = ((hue < 8) | (hue > 171)) & (sat > 0.62) & (val > 0.22)
            blue = (hue > 100) & (hue < 128) & (sat > 0.55) & (val > 0.15)
            cloth = solid & (red if red.sum() > blue.sum() else blue)
            light = solid & ~cloth & (sat < 0.62) & (val > 0.40)
        else:
            cloth = solid & (val < 0.30) & (sat < 0.75)
            light = solid & (val > 0.27) & (sat < 0.55)
        # A mark is thin and has cloth on both sides. Faces, hands and shoes are neither.
        near = cv2.morphologyEx(cloth.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (27, 27) if kind == 'jacket' else (17, 17)))
        edge = cv2.dilate(cloth.astype(np.uint8), np.ones((5, 5))) & ~cv2.erode(solid.astype(np.uint8), np.ones((13, 13)))
        # Stripes also run along the very outline of a sleeve or a leg.
        hem = solid & (cv2.dilate(cloth.astype(np.uint8), np.ones((15, 15))) > 0) & (cv2.erode(solid.astype(np.uint8), np.ones((9, 9))) == 0)
        skin = solid & ((hue > 3) | (sat < 0.6)) & (hue < 22) & (sat > 0.22) & (sat < 0.72) & (val > 0.35)
        skin = cv2.morphologyEx(skin.astype(np.uint8), cv2.MORPH_OPEN, np.ones((9, 9)))
        mark = (light & ((near > 0) | (edge > 0) | hem) & (cv2.dilate(skin, np.ones((5, 5))) == 0)).astype(np.uint8)
        mark = cv2.dilate(mark, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))) & solid.astype(np.uint8)
        filled = bgr.copy()
        # The backdrop must not run into the sleeve: give it the colour of the nearest cloth first.
        filled[~solid] = np.median(bgr[cloth], 0)
        filled = cv2.inpaint(filled, mark, 7, cv2.INPAINT_TELEA)
        grain = np.random.default_rng(4).normal(0, 2.2, mark.shape)[..., None]
        m = cv2.GaussianBlur(mark.astype(np.float32), (0, 0), 1.0)[..., None]
        part[..., :3] = np.where(solid[..., None], np.clip(bgr * (1 - m) + (filled + grain) * m, 0, 255), bgr).astype(np.uint8)
        changed += int(mark.sum())
    if name == 'crowd-back':
        # His shoes carry a curved mark; soft plain shoes do not.
        y = int(top + 0.93 * tall)
        shoes = image[y:, x0:x1]
        blurred = cv2.GaussianBlur(shoes[..., :3], (0, 0), 7)
        solid = cv2.GaussianBlur((shoes[..., 3] > least).astype(np.float32), (0, 0), 2)[..., None]
        shoes[..., :3] = (shoes[..., :3] * (1 - solid) + blurred * solid).astype(np.uint8)
    cv2.imwrite(file, image)
    print(f'{name}: person {who + 1}, {changed} pixels of marks removed')

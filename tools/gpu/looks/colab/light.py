"""Turns the raw bakes into lightmaps: fills the gaps between pieces, scales, checks."""
import json, sys, time
from common import *

GROUNDS = ('skardu', 'night')


def spread_out(planes, mask):
    """Every empty texel copies its nearest lit one, so filtering never pulls in black."""
    _, (y, x) = ndimage.distance_transform_edt(~mask, return_indices=True)
    return planes[y, x]


def run(raw_folder=None):
    ranges = {}
    for ground in GROUNDS:
        file = f'{raw_folder or path("raw")}/light-{ground}.npy'
        if not os.path.exists(file):
            log('No bake for', ground)
            continue
        planes = np.load(file).astype(np.float32)
        mask_file = file.replace('light-', 'mask-')
        mask = np.load(mask_file) if os.path.exists(mask_file) else planes.sum(2) > 0
        if not np.isfinite(planes).all():
            raise RuntimeError(ground + ' has broken pixels')
        lit = planes[mask]
        if ground == 'night':
            # Lamp power is arbitrary: the brightest tenth of what they reach becomes 1.
            scale = 1 / max(np.percentile(lit[lit[:, 0] > 0.01 * lit[:, 0].max(), 0], 90), 1e-6)
            planes[..., [0, 2]] *= scale
            lit = planes[mask]
        elif not 0.55 < np.percentile(lit[:, 0], 99.5) < 1.05:
            raise RuntimeError(f'{ground}: full sun reads {np.percentile(lit[:, 0], 99.5):.2f}, expected up to 1')
        planes = spread_out(planes, mask)
        top = [round(float(max(np.percentile(lit[:, k], 99.9), 0.05)), 4) for k in range(3)]
        ranges[ground] = top
        coded = np.sqrt(np.clip(planes / np.array(top), 0, 1))
        os.makedirs(path('light', ''), exist_ok=True)
        save(f'light/light-{ground}', coded, bits=16)
        note(f'light/light-{ground}', {'covered': round(float(mask.mean()), 3), 'range': top, 'size': list(planes.shape),
             'full_sun': round(float(np.percentile(lit[:, 0], 99.5)), 3), 'open_sky': round(float(np.percentile(lit[:, 1], 95)), 3),
             'dark_corner': round(float(np.percentile(lit[:, 1], 5)), 3), 'problems': [] if np.percentile(lit[:, 1], 5) < 0.6 else ['no contact shade']})
    if not ranges:
        raise RuntimeError('No ground was baked')
    with open(path('light', 'light.json'), 'w') as f:
        json.dump(ranges, f, indent=1)


if __name__ == '__main__':
    began = time.time()
    if not finished('light'):
        run()
        finish('light', began)

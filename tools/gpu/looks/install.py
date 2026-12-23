"""Puts a finished looks-3 run into public/looks, with the repairs its pictures needed.

    python tools/gpu/looks/install.py tools/gpu/looks/result3/game [tools/gpu/looks/bundle/skardu-light.npy]

Left out: the evening sky and Valley Park (gone from the game), and fans-more, whose new rows
turned out to be copies of the old ones. ready/ goes over the top: soil and lightmap layout.
"""
import json, os, shutil, sys
import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

here = os.path.dirname(os.path.abspath(__file__))
game, relit = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
target = os.path.normpath(os.path.join(here, '../../../public/looks'))
LEFT_OUT = ('evening', 'valley', 'fans-more')


def snowy(file):
    """One range came back as bare brown rock. Give it the tones of the other three."""
    art = np.asarray(Image.open(file).convert('RGBA')).astype(np.float32)
    tall = art.shape[0] // 4
    solid = art[..., 3] > 200
    grey = art[..., :3].mean(2)
    bad = slice(3 * tall, 4 * tall)
    warm, there = (art[bad][..., 0] - art[bad][..., 2]) * solid[bad], solid[bad].astype(np.float32)
    wide = art.shape[1] / 2048
    soft = lambda x, s: cv2.GaussianBlur(x, (0, 0), s * wide)
    local = soft(warm, 22) / np.maximum(soft(there, 22), 1e-3)
    brown = soft(np.clip((local + 17) / 4, 0, 1), 26)
    good = np.sort(grey[:3 * tall][solid[:3 * tall]])
    own = grey[bad]
    inside = np.sort(own[solid[bad] & (brown > 0.5)])
    # Same share of rock and snow as the neighbours, and their cool grey.
    even = np.interp(own, inside[::50], good[np.linspace(0, len(good) - 1, len(inside[::50])).astype(int)])
    tint = np.array([np.median((art[:3 * tall][..., k] - grey[:3 * tall])[solid[:3 * tall]]) for k in range(3)])
    fixed = (0.85 * even + 0.15 * own)[..., None] + tint
    art[bad, :, :3] = own[..., None] + tint
    art[bad, :, :3] = art[bad][..., :3] * (1 - brown[..., None]) + fixed * brown[..., None]
    return Image.fromarray(art.clip(0, 255).astype(np.uint8), 'RGBA')


def clean_wall(planes, top, new):
    """People on the long wall were baked as boxes against it. Where the later bake without
    them is brighter on that wall, it replaces the black patches."""
    sys.path.insert(0, here)
    size = planes.shape[1]
    glb = open(os.path.join(here, 'bundle', 'skardu-wall.json'))
    chart = np.zeros((size, size), np.uint8)
    for tri in json.load(glb):
        cv2.fillConvexPoly(chart, np.round(np.array(tri) * size - 0.5).astype(np.int32), 1)
    lit = new.sum(2) > 0
    _, (y, x) = ndimage.distance_transform_edt(~lit, return_indices=True)
    new = cv2.resize(new[y, x], (size, size), interpolation=cv2.INTER_LINEAR)
    old = (planes.astype(np.float32) / 255) ** 2 * np.array(top)[:, None, None]
    for k in range(3):
        code = np.sqrt(np.clip(new[..., k] / top[k], 0, 1)) * 255
        planes[k] = np.where((chart > 0), np.maximum(code, planes[k]), planes[k])
    return planes, int(chart.sum())


shutil.rmtree(target, ignore_errors=True)
for kind in ('phone', 'hd'):
    for folder, _, files in os.walk(os.path.join(game, kind)):
        for name in files:
            if any(word in name for word in LEFT_OUT):
                continue
            file = os.path.join(folder, name)
            out = os.path.join(target, kind, os.path.relpath(file, os.path.join(game, kind)))
            os.makedirs(os.path.dirname(out), exist_ok=True)
            shutil.copy(file, out)
    shutil.copytree(os.path.join(here, 'ready', kind), os.path.join(target, kind), dirs_exist_ok=True)
    file = os.path.join(target, kind, 'world', 'range-snow.webp')
    snowy(file).save(file, quality=88 if kind == 'phone' else 92, method=6)
    if relit:
        file = os.path.join(target, kind, 'light', 'skardu.webp')
        picture = np.array(Image.open(file).convert('L'))
        size = picture.shape[1]
        top = json.load(open(os.path.join(target, kind, 'light', 'light.json')))['skardu']
        planes, touched = clean_wall(picture.reshape(3, size, size), top, np.load(relit).astype(np.float32))
        Image.fromarray(planes.reshape(3 * size, size)).save(file, quality=82 if kind == 'phone' else 90, method=6)
        print(kind, 'wall texels checked:', touched)
    sky = os.path.join(target, kind, 'sky', 'sky.json')
    data = json.load(open(sky))
    if 'evening' in data:
        del data['evening']
        json.dump(data, open(sky, 'w'))
    total = sum(os.path.getsize(os.path.join(f, n)) for f, _, names in os.walk(os.path.join(target, kind)) for n in names)
    print(kind, round(total / 1e6, 2), 'MB')

# The looks-4 run beside it: people without marks, facades, cloth, and the faces that came out better.
four = os.path.normpath(os.path.join(game, '../../result4/game'))
if os.path.isdir(four):
    BETTER = [f'{who}_head' for who in ('m007', 'm010', 'm021', 'm026', 'm300', 'm301')] + ['fabric', 'body_normal']
    for kind in ('phone', 'hd'):
        for file in ['world/surfaces4.webp'] + [f'players/{name}.webp' for name in BETTER]:
            os.makedirs(os.path.dirname(os.path.join(target, kind, file)), exist_ok=True)
            shutil.copy(os.path.join(four, kind, file), os.path.join(target, kind, file))
    import subprocess
    subprocess.run([sys.executable, os.path.join(here, 'people4.py'), four, target], check=True)

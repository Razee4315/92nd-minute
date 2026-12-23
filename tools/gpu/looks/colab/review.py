"""Contact sheets to look at before anything goes into the game."""
import json, time
from common import *


def show(name):
    if not os.path.exists(path(name + '.png')):
        return None
    image = cv2.imread(path(name + '.png'), cv2.IMREAD_UNCHANGED)
    return (image / (65535 if image.dtype == np.uint16 else 255)).astype(np.float32)


def sheet(file, cells, columns, width):
    rows = []
    for i in range(0, len(cells), columns):
        line = []
        for title, image in cells[i:i + columns]:
            h = int(image.shape[0] * width / image.shape[1])
            small = cv2.resize(image, (width, h), interpolation=cv2.INTER_AREA)
            small = np.vstack([np.zeros((22, width, 3), np.uint8), (np.clip(small, 0, 1) * 255).astype(np.uint8)])
            line.append(cv2.putText(small, title, (6, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1, cv2.LINE_AA))
        tall = max(x.shape[0] for x in line)
        line = [np.vstack([x, np.zeros((tall - x.shape[0], width, 3), np.uint8)]) for x in line]
        line += [np.zeros((tall, width, 3), np.uint8)] * (columns - len(line))
        rows.append(np.hstack(line))
    cv2.imwrite(path('review', file + '.jpg'), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 88])
    log('Contact sheet', path('review', file + '.jpg'))


def stretch_of_pitch(tile, metres=TILE, eye=3.0):
    """The tile as a player's camera sees it: repeats across 60 m, where patterns give themselves away."""
    w, h = 960, 420
    x, y = np.meshgrid(np.arange(w), np.arange(h))
    down = (y + 14) / h * 0.62
    far = np.minimum(eye / down, 60)
    across = (x - w / 2) / w * 1.05 * far
    n = tile.shape[0]
    # Pick a coarser picture with distance, as the graphics chip does.
    out, levels = np.zeros((h, w, 3), np.float32), [tile]
    while levels[-1].shape[0] > 4:
        levels.append(cv2.resize(levels[-1], None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
    level = np.clip(np.log2(np.maximum(far * 1.05 / w * n / metres, 1)), 0, len(levels) - 1).round().astype(int)
    for k, picture in enumerate(levels):
        m = picture.shape[0]
        here = level == k
        out[here] = picture[(far / metres * m).astype(int)[here] % m, (across / metres * m).astype(int)[here] % m]
    return out


def main():
    cells = []
    for name in ('earth', 'grass', 'drygrass', 'snow', 'snow-trodden'):
        image = show('pitch/' + name)
        if image is None:
            continue
        half = image.shape[0] // 2
        cells += [(name + ', close', image[:half, :half]), (name + ', edges moved to the middle', np.roll(image, (half, half), (0, 1))), (name + ', across the pitch', stretch_of_pitch(image))]
    if cells:
        sheet('surfaces', cells, 3, 620)
    cells = [(n, show(n)) for n in ('pitch/earth-detail', 'pitch/grass-detail', 'pitch/snow-detail', 'pitch/worn', 'pitch/weather', 'detail/fabric', 'detail/skin')]
    if any(c[1] is not None for c in cells):
        sheet('data-maps', [c for c in cells if c[1] is not None], 4, 460)
    cells = []
    for ground in ('skardu', 'night'):
        coded = show(f'light/light-{ground}')
        if coded is None:
            continue
        top = json.load(open(path('light', 'light.json')))[ground]
        planes = coded[..., ::-1] ** 2 * np.array(top, np.float32)
        cells += [(f'{ground}: {word}', np.repeat(np.sqrt(np.clip(planes[..., k:k + 1] / m, 0, 1)), 3, 2)) for k, (word, m) in enumerate((('direct', 1), ('open sky', 1), ('bounce', 0.4)))]
    if cells:
        sheet('light', cells, 3, 620)
    cells = [(n, show(n)) for n in [f'{k}/{w}' for w in ('sunny', 'rain', 'snow', 'night') for k in ('sky', 'env')]]
    if any(c[1] is not None for c in cells):
        sheet('skies', [c for c in cells if c[1] is not None], 2, 900)
    cells = []
    for n in ('range-snow', 'cutouts-snow', 'fans-more'):
        image = show('world/' + n)
        if image is not None:
            a = image[..., 3:]
            cells.append((n, image[..., :3] * a + np.array([0.75, 0.62, 0.5], np.float32) * (1 - a)))
    if cells:
        sheet('scenery', cells, 2, 1000)
    checks = json.load(open(path('checks.json')))
    bad = {k: v['problems'] for k, v in checks.items() if v['problems']}
    log(len(checks), 'pictures checked;', 'problems: ' + json.dumps(bad) if bad else 'no problems')


if __name__ == '__main__':
    main()

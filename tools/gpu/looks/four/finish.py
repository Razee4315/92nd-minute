"""Phone and HD files in the layout of looks-3, contact sheets, and one zip."""
import json, sys, time, zipfile
from common import *
import convert
from review import sheet, show

convert.PICTURES = {
    'world/people-local': (2304, 720, 4608, 3000),
    'world/people-club': (2304, 720, 4608, 3000),
    'world/surfaces4': (384, 760, 768, 3400),
    **{f'players/{m}_head': (1024, 200, 2048, 900) for m in ('m001', 'm007', 'm010', 'm019', 'm021', 'm026', 'm300', 'm301')},
    'players/fabric': (1024, 230, 2048, 1300),
    'players/body_normal': (1024, 260, 2048, 1700),
}


def sheets():
    dark = np.array([0.16, 0.19, 0.15], np.float32)
    for which in ('local', 'club'):
        page = show(f'world/people-{which}')
        if page is None:
            continue
        a = page[..., 3:]
        flat = page[..., :3] * a + dark * (1 - a)
        h = flat.shape[0] // 7
        w = flat.shape[1] // 2
        sheet(f'people-{which}', [(f'{name}, first half', flat[r * h:(r + 1) * h, :w]) for r, name in enumerate(('seated', 'cheering', 'standing', 'clapping', 'waving', 'from behind', 'staff'))], 1, 1500)
        # Close enough to judge faces and hands.
        sheet(f'people-{which}-close', [(f'person {c}', np.hstack([flat[r * h:(r + 1) * h, c * (w // 12):(c + 1) * (w // 12)] for r in range(6)])) for c in range(0, 12)], 2, 900)
    cells = [(n, show('raw/' + n)) for n in ('windows', 'doors')]
    page = show('world/surfaces4')
    if page is not None:
        s = page.shape[1]
        cells += [(n, page[i * s:(i + 1) * s]) for i, n in ((3, 'drystone'), (4, 'concrete'), (5, 'plaster'), (6, 'tin'), (11, 'stains'), (12, 'seats'))]
    cells = [c for c in cells if c[1] is not None]
    if cells:
        sheet('buildings', cells, 4, 480)
    cells = []
    for m in ('m001', 'm007', 'm010', 'm019', 'm021', 'm026', 'm300', 'm301'):
        new = show(f'players/{m}_head')
        if new is None:
            continue
        old = cv2.resize(game(f'players/{m}_head.webp')[..., 2::-1].astype(np.float32), new.shape[1::-1], interpolation=cv2.INTER_CUBIC)
        q = new.shape[0]
        cut = (slice(int(q * .30), int(q * .62)), slice(int(q * .34), int(q * .66)))
        cells += [(m + ' today', old[cut]), (m + ' new', new[cut])]
    if cells:
        sheet('faces', cells, 4, 520)
    cells = [(n, show('players/' + n)) for n in ('body_normal', 'fabric')]
    if all(c[1] is not None for c in cells):
        sheet('cloth', cells, 2, 900)


if __name__ == '__main__':
    sheets()
    out = path('game', '')
    convert.main(OUT, out)
    checks = json.load(open(path('checks.json')))
    bad = {k: v['problems'] for k, v in checks.items() if v['problems']}
    name = f'{ROOT}/looks4-{os.path.basename(OUT)}.zip'
    with zipfile.ZipFile(name + '.part', 'w', zipfile.ZIP_STORED) as z:
        for folder in ('game', 'review'):
            for base, _, files in os.walk(os.path.join(OUT, folder)):
                for f in files:
                    full = os.path.join(base, f)
                    z.write(full, os.path.relpath(full, OUT))
        z.write(path('checks.json'), 'checks.json')
    os.replace(name + '.part', name)
    log(len(checks), 'checks;', 'look at: ' + json.dumps(bad) if bad else 'no problems')
    log('DOWNLOAD', name, f'{os.path.getsize(name) / 2 ** 20:.1f} MB')

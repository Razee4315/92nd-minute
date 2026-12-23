"""Packs looks-4.zip: python tools/gpu/looks/bundle4.py"""
import os, zipfile
here = os.path.dirname(os.path.abspath(__file__))
files = [('four/start.sh', 'start.sh'), ('convert.py', 'colab/convert.py')]
files += [('colab/' + f, 'colab/' + f) for f in ('common.py', 'paint.py', 'review.py')]
files += [('four/' + f, 'colab/' + f) for f in sorted(os.listdir(os.path.join(here, 'four'))) if f.endswith(('.py', '.json'))]
# The crowd of today without its striped tracksuits, in case a line-up fails.
files += [('../../../public/world/crowd.webp', 'cache/game/world/crowd.webp')]
out = os.path.join(here, 'looks-4.zip')
def text(file):
    data = open(file, 'rb').read()
    return data if file.endswith('.webp') else data.replace(b'\r\n', b'\n')


with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for source, name in files:
        z.writestr(zipfile.ZipInfo('looks4/' + name, (2026, 1, 1, 0, 0, 0)), text(os.path.join(here, source)), zipfile.ZIP_DEFLATED, 9)
print(out, os.path.getsize(out), len(files), 'files')

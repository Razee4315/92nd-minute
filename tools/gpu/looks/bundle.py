"""Packs what Colab needs into parts under 9 MB, each a normal zip that unpacks into looks/.

    python tools/gpu/looks/bundle.py <export folder> <out folder>
"""
import os, sys, zipfile
here, (exported, out) = os.path.dirname(os.path.abspath(__file__)), sys.argv[1:3]
files = [(os.path.join(here, f), f) for f in ('SETUP.sh', 'run.sh', 'convert.py')]
files += [(os.path.join(here, 'colab', f), 'colab/' + f) for f in sorted(os.listdir(os.path.join(here, 'colab'))) if f.endswith(('.py', '.json'))]
files += [(os.path.join(exported, f), 'in/' + f) for f in sorted(os.listdir(exported))]
os.makedirs(out, exist_ok=True)
part, room, z = 0, 0, None
for source, name in files:
    data = open(source, 'rb').read()
    if name.endswith(('.sh', '.py', '.json')) and not name.startswith('in/'):
        data = data.replace(b'\r\n', b'\n')
    packed = len(__import__('zlib').compress(data, 9))
    if z is None or packed > room:
        if z: z.close()
        part += 1
        room = 8_800_000
        z = zipfile.ZipFile(os.path.join(out, f'looks-{part + 2}.zip'), 'w', zipfile.ZIP_DEFLATED, compresslevel=9)
    z.writestr(zipfile.ZipInfo('looks/' + name, (2026, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED, 9)
    room -= packed
z.close()
for f in sorted(os.listdir(out)): print(f, os.path.getsize(os.path.join(out, f)))

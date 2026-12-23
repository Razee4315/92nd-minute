"""Writes looks.ipynb: the bundle and the cells that run it, in one file for Colab.

    python tools/gpu/looks/make-notebook.py <bundle zip>
"""
import base64, hashlib, json, os, sys

here = os.path.dirname(os.path.abspath(__file__))
data = open(sys.argv[1], 'rb').read()
text = base64.b64encode(data).decode()
cells = []


def words(source):
    cells.append(dict(cell_type='markdown', metadata={}, source=source.strip().splitlines(True)))


def code(source, **metadata):
    cells.append(dict(cell_type='code', execution_count=None, metadata=metadata, outputs=[], source=source.strip('\n').splitlines(True)))


words('''# 92nd Minute: light and textures
Choose **Runtime > Change runtime type > A100**, then **Runtime > Run all**. An L4 or T4 also works, more slowly and with a smaller light master.

Set `SMOKE = True` below for a pass over every stage in a few minutes. Times are estimates for an A100.

| Stage | Smoke | Full |
| --- | --- | --- |
| Setup | 3 min | 3 min |
| Light for both grounds | 2 min | 15-30 min |
| Pitch surfaces | 1 min | 10-15 min |
| Skies and reflections | 1 min | 3 min |
| Winter scenery and night crowd (downloads 16 GB) | 4 min | 6 min |
| Review and packing | 1 min | 3 min |

Finished work is copied to **MyDrive/92nd-minute-gpu/looks** if you allow Drive. After a disconnect, Run all again: finished stages are skipped.''')
code('''SMOKE = False      # True: small sizes, every stage, a few minutes
USE_DRIVE = True   # Google asks you to approve this yourself. False keeps results in this session only.''')
code('''import os, subprocess, sys

def sh(command, **env):
    """Runs a command and shows its output as it comes. Stops the notebook if it fails."""
    run = subprocess.Popen(['bash', '-c', command], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env={**os.environ, **env})
    for line in run.stdout:
        print(line, end='', flush=True)
    if run.wait():
        raise RuntimeError(f'Failed ({run.returncode}): {command}')

try:
    gpu = subprocess.run(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], capture_output=True, text=True, check=True).stdout.strip()
except (OSError, subprocess.CalledProcessError):
    raise SystemExit('No GPU. Choose Runtime > Change runtime type > A100, then Run all again.')
name, memory = [x.strip() for x in gpu.splitlines()[0].split(',')]
print(name, memory, 'MB')
SETTINGS = {}
if int(memory) < 30000:
    # An L4 or T4: half the light master and fewer samples, same final sizes.
    SETTINGS = {'LOOKS_BAKE': '4096', 'LOOKS_GRASS': '2048', 'LOOKS_SPP': '512' if int(memory) > 20000 else '256'}
    print('Smaller graphics card, using', SETTINGS)''')
code('''if USE_DRIVE and not SMOKE:
    try:
        from google.colab import drive
        drive.mount('/content/drive')
    except Exception as error:
        print('Going on without Drive. Download the zip at the end. Reason:', error)''')
code(f'''import base64, hashlib, io, zipfile
BUNDLE = """
{chr(10).join(text[i:i + 4000] for i in range(0, len(text), 4000))}
"""
data = base64.b64decode(BUNDLE)
assert hashlib.sha256(data).hexdigest() == '{hashlib.sha256(data).hexdigest()}', 'The bundle in this notebook is damaged'
HOME = '/content' if os.path.isdir('/content') else os.getcwd()
zipfile.ZipFile(io.BytesIO(data)).extractall(HOME)
LOOKS = HOME + '/looks'
print(sorted(os.listdir(LOOKS)))''', cellView='form')
code('''sh(f'bash {LOOKS}/SETUP.sh')''')
code('''if SMOKE:
    sh(f'bash {LOOKS}/run.sh smoke', **SETTINGS)
else:
    sh(f'bash {LOOKS}/run.sh light skardu night', **SETTINGS)''')
for stage in ('surfaces', 'sky', 'paint', 'finish'):
    code(f'''if not SMOKE:
    sh(f'bash {{LOOKS}}/run.sh {stage}', **SETTINGS)''')
words('''## Look before you use anything
Check that surfaces do not repeat visibly, that stands are darker under crowds and roofs, that snow follows the ridges, and that every spectator is whole.''')
code('''import glob
from IPython.display import Image, display
for file in sorted(glob.glob(f"{LOOKS}/{'smoke' if SMOKE else 'out'}/review/*.jpg")):
    print(os.path.basename(file))
    display(Image(file))
import json
checks = json.load(open(f"{LOOKS}/{'smoke' if SMOKE else 'out'}/checks.json"))
print({k: v['problems'] for k, v in checks.items() if v['problems']} or 'All automatic checks passed')''')
code('''# The phone and HD files, contact sheets and checks in one zip.
result = f"{LOOKS}/looks-{'smoke' if SMOKE else 'out'}.zip"
print(result, round(os.path.getsize(result) / 2**20, 1), 'MB')
try:
    from google.colab import files
    files.download(result)
except Exception as error:
    print('Download it from the file list on the left:', error)''')
book = dict(nbformat=4, nbformat_minor=5, metadata=dict(accelerator='GPU', colab=dict(gpuType='A100', machine_shape='hm', provenance=[]), kernelspec=dict(name='python3', display_name='Python 3')),
            cells=[{**c, 'id': f'looks-{i:02d}'} for i, c in enumerate(cells)])
file = os.path.join(here, 'looks.ipynb')
with open(file, 'w', newline='\n') as f:
    json.dump(book, f, indent=1)
print(file, os.path.getsize(file))

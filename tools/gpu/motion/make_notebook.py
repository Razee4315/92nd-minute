"""Write football_motion.ipynb and motion-pipeline.zip from the files in this folder.

    python tools/gpu/motion/make_notebook.py

Edit pipeline/ or SETUP.sh, then run this; do not edit the notebook by hand.
"""
import ast
import json
import os
import zipfile

here = os.path.dirname(os.path.abspath(__file__))
code = [f"pipeline/{n}" for n in ("rig.py", "clips.py", "body.py", "common.py", "score.py", "capture.py", "generate.py", "physics.py", "preview.py",
                                  "stage_capture.py", "stage_generate.py", "stage_text.py", "stage_pick.py", "stage_physics.py", "stage_export.py", "synthetic.py", "run.py")]
plain = ["SETUP.sh", "start.sh", "pipeline/neutral.json"]


def read(name):
    with open(os.path.join(here, name), encoding="utf-8", newline="") as f:
        return f.read().replace("\r\n", "\n")


cells = []


def text(s):
    cells.append(dict(cell_type="markdown", id=f"c{len(cells):02d}", metadata={}, source=s.strip().splitlines(True)))


def run(s, title=None, hide=False):
    s = (f"#@title {title}\n" if title else "") + s.strip() + "\n"
    ast.parse(s)
    cells.append(dict(cell_type="code", id=f"c{len(cells):02d}", metadata={"cellView": "form"} if hide else {}, execution_count=None, outputs=[], source=s.splitlines(True)))


def build():
    text("""
# 92nd Minute: new football motion

Makes keeper, tackling, ball control and reaction clips for the game's skeleton. Choose **Runtime, Change runtime type, A100** (L4 works, T4 is slow), then **Runtime, Run all**.

- Work is saved to `MyDrive/92nd-minute-gpu/motion`. After a disconnect, choose Run all again; finished parts are skipped.
- Everything up to the first results runs **without any token**. Prompts are an optional extra: they need access to Meta's Llama 3 and a secret called `HF_TOKEN`.
- With `SMOKE = True` every stage runs on four clips in a few minutes. Set it to `False` for the real run.
""")
    run("""
SMOKE = True          #@param {type:"boolean"}
MINUTES_FREE = 45     #@param {type:"integer"}
MINUTES_TEXT = 45     #@param {type:"integer"}
""", "Settings")
    run('''
import os, subprocess
gpu = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"], capture_output=True, text=True)
if gpu.returncode:
    raise SystemExit("No GPU here. Choose Runtime, Change runtime type, A100 GPU, then Run all again.")
print(gpu.stdout.strip())
from google.colab import drive
drive.mount("/content/drive")
''', "GPU and Drive")
    text("## The code\nThese cells only write files to the runtime. They are generated from `tools/gpu/motion` in the game's repository.")
    run('''
CODE = "/content/motion-code"
def put(name, content):
    path = os.path.join(CODE, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", newline="\\n") as f:
        f.write(content)
def sh(*command, env=None):
    """Run a command and show its output as it comes."""
    p = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env)
    for line in p.stdout:
        print(line, end="", flush=True)
    if p.wait():
        raise SystemExit(f"Stopped with error {p.returncode}. Fix the cause above, then Run all again; finished work is kept.")
def stage(*names, env=None):
    options = ["--smoke"] if SMOKE else ["--set", f"minutes_free={MINUTES_FREE}", f"minutes_text={MINUTES_TEXT}"]
    sh("/content/motion/env/bin/python", f"{CODE}/pipeline/run.py", *names, *options, env=env)
''', "Helpers")
    for name in plain + code:
        s = read(name)
        if "'''" in s or s.endswith("'") or s.endswith("\\"):
            raise SystemExit(f"{name} cannot be written into a cell as it is")
        run(f"put({name!r}, r'''{s}''')", name, hide=True)
    text("## Set up\nThree to six minutes on a new runtime.")
    run('sh("bash", f"{CODE}/SETUP.sh")', "Install and download")
    text("## First results, no token needed\nReal captures from Carnegie Mellon, Kimodo driven only by key poses, then the physics clean-up.")
    run('stage("capture", "free")', "Captures and pose-driven takes")
    run('stage("shortlist", "physics", "final")', "Pick, simulate, judge")
    run('''
from IPython.display import Image, Video, display
OUT = "/content/drive/MyDrive/92nd-minute-gpu/motion" + ("/smoke" if SMOKE else "")
def show(films=False):
    for name in sorted(os.listdir(f"{OUT}/preview")):
        if name.endswith(".jpg"):
            display(Image(f"{OUT}/preview/{name}", width=1500))
        elif films and name.endswith(".mp4"):
            display(Video(f"{OUT}/preview/{name}", embed=True, width=960))
show()
''', "Look at them")
    text("""
## Optional: takes from written prompts

Kimodo reads prompts through Meta's Llama 3 8B Instruct, which Meta releases person by person. **You must do this yourself:** accept the terms at huggingface.co/meta-llama/Meta-Llama-3-8B-Instruct, wait for the approval, make a read token, and save it in Colab's Secrets panel as `HF_TOKEN` with notebook access on.

The token is used for one download and is never printed or saved. The prompts are encoded once and kept on Drive; after that the token is not needed. Without it, these cells say so and the notebook goes on.
""")
    run('''
import sys
env = dict(os.environ)
try:
    from google.colab import userdata
    env["HF_TOKEN"] = userdata.get("HF_TOKEN")
except Exception as e:
    print("No HF_TOKEN secret for this notebook:", type(e).__name__)
stage("text-encode", env=env)
del env
''', "Encode the prompts once")
    run('stage("text")', "Prompted takes")
    text("## Final choice and export\nPrompted takes now compete with the rest. Clips with nothing new are not simulated again.")
    run('stage("shortlist", "physics", "final", "export")\nshow(films=not SMOKE)', "Pick, simulate, export")
    run('''
from google.colab import files
print("Bring this file back to the game, then run tools/gpu/motion/import.mjs on it:")
print(f"{OUT}/football-motion.bin")
try:
    files.download(f"{OUT}/football-motion.bin")
except Exception as e:
    print("Automatic download did not start; take it from Drive.", type(e).__name__)
''', "Download")
    book = dict(nbformat=4, nbformat_minor=5, cells=cells, metadata=dict(
        accelerator="GPU", colab=dict(name="football_motion.ipynb", provenance=[], gpuType="A100", machine_shape="hm", toc_visible=True),
        kernelspec=dict(name="python3", display_name="Python 3"), language_info=dict(name="python")))
    with open(os.path.join(here, "football_motion.ipynb"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(book, f, indent=1)
        f.write("\n")
    with zipfile.ZipFile(os.path.join(here, "motion-pipeline.zip"), "w", zipfile.ZIP_DEFLATED) as z:
        for name in plain + code:
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.compress_type, info.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
            z.writestr(info, read(name))
    for n in ("football_motion.ipynb", "motion-pipeline.zip"):
        print(n, f"{os.path.getsize(os.path.join(here, n)) / 1024:.0f} kB")


build()

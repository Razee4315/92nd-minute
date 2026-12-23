"""Write motion2-pipeline.zip: this folder's pipeline plus the parts of pack one it uses, unchanged.

    python tools/gpu/motion2/make_bundle.py
"""
import ast
import os
import sys
import zipfile

here = os.path.dirname(os.path.abspath(__file__))
one = os.path.join(here, "..", "motion")
sys.dont_write_bytecode = True
sys.path[:0] = [os.path.join(here, "pipeline"), os.path.join(one, "pipeline")]


def read(path):
    with open(path, encoding="utf-8", newline="") as f:
        text = f.read().replace("\r\n", "\n")
    if path.endswith(".py"):
        ast.parse(text, path)
    return text


from clips import captures  # noqa: E402  the list lives with the clips

files = {"start.sh": read(f"{here}/start.sh"), "captures.txt": " ".join(captures) + "\n", "base/SETUP.sh": read(f"{one}/SETUP.sh")}
for n in ("poses.py", "clips.py", "judge.py", "polish.py", "store.py", "make.py", "stages.py", "run.py", "gait.json"):
    files[f"pipeline/{n}"] = read(f"{here}/pipeline/{n}")
for n in ("rig.py", "body.py", "common.py", "score.py", "capture.py", "generate.py", "physics.py", "preview.py", "stage_export.py", "neutral.json"):
    files[f"base/{n}"] = read(f"{one}/pipeline/{n}")
target = os.path.join(here, "motion2-pipeline.zip")
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for name, text in files.items():
        info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
        info.compress_type, info.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
        z.writestr(info, text)
print(f"{target}: {len(files)} files, {os.path.getsize(target) / 1024:.0f} kB")

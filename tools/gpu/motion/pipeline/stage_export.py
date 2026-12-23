"""Everything chosen, in one small file for tools/gpu/motion/import.mjs.

Layout, little endian: uint32 header length, JSON header padded to 2 bytes, then int16 rows of hips
x, y, z (1/4096 m) and 22 world rotations x, y, z, w (1/32767), 30 rows a second.
"""
import json
import os

import numpy as np

from common import chosen, folder, load, save_json, settings
from rig import continuous, joints, load_neutral, parent

sources = {
    "kimodo": dict(name="NVIDIA Kimodo-SOMA-RP-v1.2", license="NVIDIA Open Model License",
                   url="https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2", revision="0e3c89024d896064b6851201373f7834784a386b"),
    "cmu": dict(name="Carnegie Mellon University Graphics Lab Motion Capture Database", license="Free to use, also in products; the raw data may not be resold",
                url="http://mocap.cs.cmu.edu", revision="una-dinosauria/cmu-mocap 09a07f54f3bbb58797325f009282d0b2048a2871"),
    "keys": dict(name="Hand-made key poses in this repository", license="Project's own", url=""),
}


def write(path, neutral, items, note=""):
    rows, index, at = [], [], 0
    for clip, takes in items:
        for k, t in enumerate(takes):
            root, quat = t["root"], continuous(t["quat"])
            flat = np.concatenate([root * 4096, quat.reshape(len(quat), 88) * 32767], 1).round()
            if np.abs(flat).max() > 32767:
                raise ValueError(f"{clip.name} leaves the range the file can hold")
            index.append(dict(name=clip.name, take=k + 1, group=clip.group, fps=30, at=at, count=len(flat), contact=int(t["contact"]),
                              event=clip.event, start=clip.start, end=clip.end, sided=clip.sided, keep=clip.keep, score=round(float(t["total"]), 3),
                              feet=round(float(t["slide_speed"]), 3), fail=str(t["fail"]), source=str(t["source"]), prompt=str(t["prompt"])))
            rows.append(flat.astype("<i2"))
            at += len(flat)
    used = {i["source"].split(":")[0] for i in index}
    header = dict(version=1, kind="92nd-minute motion export", note=note, joints=joints, parent=parent, neutral=np.asarray(neutral).round(6).tolist(),
                  sources={k: v for k, v in sources.items() if k in used}, clips=index)
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (len(text) % 2)
    body = np.concatenate(rows).tobytes()
    with open(path + ".part", "wb") as f:
        f.write(np.uint32(len(text)).tobytes() + text + body)
    os.replace(path + ".part", path)
    save_json(os.path.splitext(path)[0] + ".json", header)
    print(f"{path}: {len(index)} takes of {len(items)} clips, {(4 + len(text) + len(body)) / 1024:.0f} kB")


def main():
    cfg = settings()
    items = []
    for clip in chosen(cfg):
        path = f"{folder(cfg, 'final')}/{clip.name}.npz"
        if os.path.exists(path):
            z = load(path)
            items.append((clip, [dict(root=z["root"][k, :n].astype(float), quat=z["quat"][k, :n].astype(float),
                                      **{f: z[f][k] for f in ("contact", "total", "slide_speed", "fail", "source", "prompt")}) for k, n in enumerate(z["length"])]))
    if not items:
        return print("Nothing to export yet.")
    write(f"{cfg['out']}/football-motion.bin", load_neutral(), items, "smoke test" if cfg["smoke"] else "")


if __name__ == "__main__":
    main()

"""Stage 1, no token, processor only: search the Carnegie Mellon captures for usable moments."""
import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import capture
from common import chosen, folder, save, settings
from rig import load_neutral


def run(args):
    clip, where = args
    neutral = load_neutral()
    found = []
    for take in clip.captures:
        path = f"{where}/{take}.bvh"
        if not os.path.exists(path):
            continue
        root, quat = capture.retarget(path, neutral)
        for total, at, flip, r, q in capture.search(clip, neutral, root, quat):
            found.append((total, f"cmu:{take}@{at}" + ("m" if flip else ""), r, q))
    return clip.name, sorted(found, key=lambda x: x[0])[:12]


def main():
    cfg = settings()
    out = folder(cfg, "takes")
    todo = [(c, cfg["cmu"]) for c in chosen(cfg) if c.captures and not os.path.exists(f"{out}/{c.name}.cmu.npz")]
    with ProcessPoolExecutor(min(cfg["workers"], max(1, len(todo)))) as pool:
        for name, found in pool.map(run, todo):
            if not found:
                print(name, "no capture found")
                continue
            n = max(len(f[2]) for f in found)
            hold = lambda a: np.concatenate([a, np.repeat(a[-1:], n - len(a), 0)])
            save(f"{out}/{name}.cmu.npz", root=np.stack([hold(f[2]) for f in found]).astype(np.float32),
                 quat=np.stack([hold(f[3]) for f in found]).astype(np.float32),
                 length=np.array([len(f[2]) for f in found]), source=np.array([f[1] for f in found]),
                 prompt=np.array([""] * len(found)))
            print(f"{name}: {len(found)} moments, best {found[0][0]:.2f} from {found[0][1]}", flush=True)


if __name__ == "__main__":
    main()

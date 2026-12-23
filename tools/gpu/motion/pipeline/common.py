"""Settings shared by every stage, and files that survive a disconnect."""
import json
import os
import time

import numpy as np

fps = 30


def settings():
    """Written by the notebook's first cells."""
    with open(os.environ["MOTION_SETTINGS"]) as f:
        return json.load(f)


def chosen(cfg):
    import clips
    names = cfg.get("clips") or (clips.smoke if cfg["smoke"] else [c.name for c in clips.clips])
    return [clips.by_name[n] for n in names]


def folder(cfg, name):
    path = os.path.join(cfg["out"], name)
    os.makedirs(path, exist_ok=True)
    return path


def save(path, **arrays):
    """Write beside the target, then swap it in, so a cut connection never leaves half a file."""
    part = path + ".part"
    with open(part, "wb") as f:
        np.savez_compressed(f, **arrays)
        f.flush()
        os.fsync(f.fileno())
    os.replace(part, path)


def load(path):
    with np.load(path, allow_pickle=False) as z:
        return {k: z[k] for k in z.files}


def fresh(target, *sources):
    """True when target exists and is newer than everything it was made from."""
    return os.path.exists(target) and all(not os.path.exists(s) or os.path.getmtime(s) <= os.path.getmtime(target) for s in sources)


def save_json(path, value):
    part = path + ".part"
    with open(part, "w") as f:
        json.dump(value, f, indent=1)
    os.replace(part, path)


class Clock:
    """Says how long a stage took and how long is left."""

    def __init__(self, total, what):
        self.start, self.total, self.done, self.what = time.time(), total, 0, what

    def tick(self, note=""):
        self.done += 1
        spent = time.time() - self.start
        left = spent / self.done * (self.total - self.done)
        print(f"{self.what} {self.done}/{self.total}  {note}  {spent / 60:.1f} min gone, about {left / 60:.1f} min left", flush=True)

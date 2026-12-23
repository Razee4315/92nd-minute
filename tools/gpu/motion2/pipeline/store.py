"""Takes on disk, and the pool of processor workers that judges them."""
import json
import os

import numpy as np

from clips import by_name, clips, smoke, wave, waves
from common import folder, load, save

numbers = ("total", "contact", "slide_speed", "sink_cm", "aim_error", "seam", "helped")
words = ("source", "fail", "parts")


def chosen(cfg):
    if cfg.get("clips"):
        return [by_name[n] for n in cfg["clips"]]
    if cfg["smoke"]:
        return [by_name[n] for n in smoke]
    w = [n for n, _ in waves].index(cfg["wave"]) if cfg.get("wave") else None
    return [c for c in clips if w is None or wave(c) == w]


def write(path, takes):
    """Nothing usable is also a result: it is saved empty, so a resumed run does not try for ever."""
    if not takes:
        return save(path, length=np.zeros(0, int))
    n = max(len(t["root"]) for t in takes)
    hold = lambda a: np.concatenate([a, np.repeat(a[-1:], n - len(a), 0)])
    out = dict(root=np.stack([hold(t["root"]) for t in takes]).astype(np.float32), quat=np.stack([hold(t["quat"]) for t in takes]).astype(np.float32),
               length=np.array([len(t["root"]) for t in takes]), info=np.stack([t["info"] for t in takes]).astype(np.float32))
    for k in numbers:
        out[k] = np.array([float(t.get(k, 0)) for t in takes])
    parts = [{k[5:]: round(float(v), 2) for k, v in t.items() if k.startswith("part_")} or json.loads(t.get("parts") or "{}") for t in takes]
    out.update(source=np.array([str(t.get("source", "")) for t in takes]), fail=np.array([str(t.get("fail", "")) for t in takes]), parts=np.array([json.dumps(p) for p in parts]))
    save(path, **out)


def read(path):
    if not os.path.exists(path):
        return []
    z = load(path)
    return [dict(root=z["root"][k, :n].astype(float), quat=z["quat"][k, :n].astype(float), info=z["info"][k].astype(float), contact=int(z["contact"][k]),
                 **{f: float(z[f][k]) for f in numbers if f != "contact"}, **{f: str(z[f][k]) for f in words}) for k, n in enumerate(z["length"])]


def path(cfg, stage, clip, kind=None):
    return f"{folder(cfg, stage)}/{clip.name}{'.' + kind if kind else ''}.npz"


def everything(cfg, clip, stage="polished"):
    where = folder(cfg, stage)
    return [t for f in sorted(os.listdir(where)) if f.startswith(clip.name + ".") and f.endswith(".npz") for t in read(f"{where}/{f}")]


def workers(cfg):
    import multiprocessing
    from concurrent.futures import ProcessPoolExecutor
    return ProcessPoolExecutor(cfg["workers"], multiprocessing.get_context("spawn"))


def judged(args):
    """Runs in a worker: tidy and judge one raw take."""
    from judge import finish
    from rig import from_matrix
    name, root, turns, flip, leave, source = args
    if not np.isfinite(turns).all():
        return []
    out = finish(by_name[name], root, from_matrix(turns.astype(float)) if turns.ndim == 4 else turns, flip, leave)
    return [dict(t, source=source) for t in out]


def rejudged(args):
    """Runs in a worker: judge a refined take again. The same rules for both, so the better one wins fairly."""
    from judge import judge
    from poses import neutral
    from score import settle
    name, root, quat, info, seam = args
    clip = by_name[name]
    if clip.kind != "loop" and not (clip.enter or clip.leave):
        root, quat = settle(neutral, root, quat)
    return dict(root=root, quat=quat, info=info, seam=seam, **judge(clip, root, quat, info, seam))

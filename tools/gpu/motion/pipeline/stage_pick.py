"""Choosing: `shortlist` before the simulation, `final` after it, with sheets and films to look at."""
import os
import sys

import numpy as np

from common import chosen, folder, fresh, load, save, save_json, settings
from rig import load_neutral
from score import best, judge

kinds = ("cmu", "free", "text", "keys")


def gather(cfg, clip):
    out = folder(cfg, "takes")
    takes = []
    for kind in kinds:
        path = f"{out}/{clip.name}.{kind}.npz"
        if not os.path.exists(path):
            continue
        z = load(path)
        for k, n in enumerate(z["length"]):
            takes.append(dict(root=z["root"][k, :n].astype(float), quat=z["quat"][k, :n].astype(float),
                              source=str(z["source"][k]), prompt=str(z["prompt"][k])))
    return takes


def pack(takes):
    n = max(len(t["root"]) for t in takes)
    hold = lambda a: np.concatenate([a, np.repeat(a[-1:], n - len(a), 0)])
    out = dict(root=np.stack([hold(t["root"]) for t in takes]).astype(np.float32), quat=np.stack([hold(t["quat"]) for t in takes]).astype(np.float32),
               length=np.array([len(t["root"]) for t in takes]))
    for k in ("source", "prompt", "total", "contact", "slide_speed", "sink_cm", "aim_error", "fail", "helped"):
        out[k] = np.array([t.get(k, 0) for t in takes])
    return out


def shortlist(cfg):
    neutral, short = load_neutral(), folder(cfg, "shortlist")
    for clip in chosen(cfg):
        path = f"{short}/{clip.name}.npz"
        if fresh(path, *[f"{cfg['out']}/takes/{clip.name}.{k}.npz" for k in kinds]):
            continue
        takes = gather(cfg, clip)
        if not takes:
            print(f"{clip.name}: nothing made yet")
            continue
        for t in takes:
            t.update(judge(clip, neutral, t["root"], t["quat"]))
        # Real captures get a place even when a generated take scores higher; people may prefer them.
        real = sorted([t for t in takes if t["source"].startswith("cmu") and not t["fail"]], key=lambda t: t["total"])[:2]
        picked = [t for t in best(neutral, takes, cfg["shortlist"]) if not any(t is r for r in real)][:cfg["shortlist"] - len(real)] + real
        save(path, **pack(picked))
        print(f"{clip.name}: {len(picked)} of {len(takes)}, best {min(t['total'] for t in picked):.2f}, " + ", ".join(sorted({t["source"].split("@")[0] for t in picked})))


def final(cfg):
    from preview import Studio, film, sheet
    neutral, short, sim, done, show = load_neutral(), folder(cfg, "shortlist"), folder(cfg, "simulated"), folder(cfg, "final"), folder(cfg, "preview")
    studio, table = None, []
    for clip in chosen(cfg):
        a, b, path = f"{short}/{clip.name}.npz", f"{sim}/{clip.name}.npz", f"{done}/{clip.name}.npz"
        if not os.path.exists(a):
            continue
        if not fresh(path, a, b) or not os.path.exists(f"{show}/{clip.name}.jpg"):
            z = load(a)
            s = load(b) if fresh(b, a) else None
            takes = []
            for k, n in enumerate(z["length"]):
                base = dict(source=str(z["source"][k]), prompt=str(z["prompt"][k]), helped=0.)
                made = [dict(base, root=z["root"][k, :n].astype(float), quat=z["quat"][k, :n].astype(float))]
                if s is not None and s["ok"][k]:
                    made.append(dict(base, root=s["root"][k, :n].astype(float), quat=s["quat"][k, :n].astype(float),
                                     source=base["source"] + "+physics", helped=float(s["helped"][k])))
                # The original stays unless the simulation really improved it.
                for t in made:
                    t.update(judge(clip, neutral, t["root"], t["quat"]))
                takes.append(min(made, key=lambda t: t["total"]))
            picked = best(neutral, takes, cfg["export_takes"])
            save(path, **pack(picked))
            try:
                studio = studio or Studio(neutral)
                sheet(studio, clip, picked, f"{show}/{clip.name}.jpg")
                film(studio, clip, picked, f"{show}/{clip.name}.mp4")
            except Exception as e:
                print("Preview skipped:", type(e).__name__, e)
        z = load(path)
        for k in range(len(z["length"])):
            table.append(dict(clip=clip.name, take=k + 1, total=round(float(z["total"][k]), 2), feet=round(float(z["slide_speed"][k]), 2),
                              sink_cm=round(float(z["sink_cm"][k]), 1), aim=round(float(z["aim_error"][k]), 2), source=str(z["source"][k]), fail=str(z["fail"][k])))
        first = table[-len(z["length"])]
        print(f"{clip.name:14s} score {first['total']:5.2f}  feet {first['feet']:.2f} m/s  sinks {first['sink_cm']:.1f} cm  aim {first['aim']:.2f}  {first['source']}  {first['fail']}", flush=True)
    save_json(f"{cfg['out']}/scores.json", table)


if __name__ == "__main__":
    dict(shortlist=shortlist, final=final)[sys.argv[1]](settings())

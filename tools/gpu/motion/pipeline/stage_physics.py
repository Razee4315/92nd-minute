"""Stage 4: simulate the shortlist."""
import os
import time

import numpy as np

from clips import by_name
from common import chosen, folder, fresh, load, save, settings
from rig import load_neutral
from score import judge, settle


def main():
    cfg = settings()
    neutral = load_neutral()
    short, done = folder(cfg, "shortlist"), folder(cfg, "simulated")
    todo = [c.name for c in chosen(cfg) if os.path.exists(f"{short}/{c.name}.npz") and not fresh(f"{done}/{c.name}.npz", f"{short}/{c.name}.npz")]
    if not todo:
        return print("Every shortlisted clip is already simulated.")
    from physics import Tracker
    group, samples = cfg["physics_batch"], cfg["physics_samples"]
    takes = []
    for name in todo:
        z = load(f"{short}/{name}.npz")
        takes += [(name, k, z["root"][k, :z["length"][k]].astype(float), z["quat"][k, :z["length"][k]].astype(float)) for k in range(len(z["length"]))]
    # Similar lengths together, so short takes do not wait for long ones.
    takes.sort(key=lambda t: len(t[2]))
    results, tracker, saved = {}, None, set()
    for at in range(0, len(takes), group):
        part = takes[at:at + group]
        filled = part + [part[-1]] * (group - len(part))
        t0 = time.time()
        while True:
            try:
                tracker = tracker or Tracker(neutral, group * samples)
                out = tracker.refine([(t[2], t[3]) for t in filled], samples, rounds=cfg["physics_rounds"], ahead=cfg["physics_ahead"], helping=cfg["physics_help"], seed=at)
                break
            except Exception as e:
                # Something else may be sharing the card. Try again with fewer bodies before giving up.
                if samples <= 48 or not any(w in str(e).lower() for w in ("memory", "alloc")):
                    raise
                samples, tracker = samples // 2, None
                print(f"Not enough GPU memory; {samples} tries per take from here", flush=True)
                import torch
                torch.cuda.empty_cache()
        for t, r in zip(part, out):
            results[t[0], t[1]] = r
        print(f"{min(at + group, len(takes))}/{len(takes)} takes simulated, {time.time() - t0:.0f} s for this batch", flush=True)
        # Save each clip as soon as all of its takes are in.
        for name in todo:
            mine = [t for t in takes if t[0] == name]
            if name in saved or any((name, t[1]) not in results for t in mine):
                continue
            z = load(f"{short}/{name}.npz")
            root, quat, helped, ok = z["root"].copy(), z["quat"].copy(), np.zeros(len(mine)), np.zeros(len(mine), bool)
            for _, k, r0, _ in mine:
                r = results[name, k]
                if r is not None:
                    a, b = settle(neutral, r[0], r[1])
                    root[k, :len(a)], quat[k, :len(b)], helped[k], ok[k] = a, b, r[2], True
                    s = judge(by_name[name], neutral, a, b)
                    print(f"   {name} take {k}: {z['total'][k]:.2f} -> {s['total']:.2f}  feet {s['slide_speed']:.2f} m/s, help {r[2] * 100:.0f}% of body weight {s['fail']}")
            save(f"{done}/{name}.npz", root=root, quat=quat, helped=helped, ok=ok)
            saved.add(name)


if __name__ == "__main__":
    main()

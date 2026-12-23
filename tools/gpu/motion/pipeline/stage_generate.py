"""Stages 2 and 3: make candidates with Kimodo. `free` needs no token; `text` uses saved embeddings.

A short warm-up measures the real speed, then the time budget decides how many takes each clip gets.
"""
import multiprocessing
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from common import Clock, chosen, folder, load, save, settings
from clips import by_name, mirrored_text
from rig import continuous, from_matrix, load_neutral, mirror
from score import judge, place, settle


def finish(args):
    """Runs on the processor: tidy one take and judge it."""
    name, root, matrices, flip = args
    neutral = load_neutral()
    quat = continuous(from_matrix(matrices.astype(float)))
    root = root.astype(float)
    if flip:
        root, quat = mirror(root, quat)
    root, quat = place(by_name[name], root, quat)
    root, quat = settle(neutral, root, quat)
    return judge(by_name[name], neutral, root, quat)["total"], root.astype(np.float32), quat.astype(np.float32)


def main(mode):
    import torch
    import generate
    cfg = settings()
    neutral, out = load_neutral(), folder(cfg, "takes")
    todo = [c for c in chosen(cfg) if not os.path.exists(f"{out}/{c.name}.{mode}.npz")]
    if not todo:
        return print(f"All {mode} takes are already on Drive.")
    table = None
    if mode == "text":
        path = f"{cfg['out']}/embeddings.npz"
        if not os.path.exists(path):
            return print("No saved prompts yet. Run the text-encoder cell first; it is the only one that needs the token.")
        z = load(path)
        table = {str(t): torch.tensor(v)[None] for t, v in zip(z["text"], z["vector"])}
        lost = [p for c in todo for p in prompts(c) if p not in table]
        if lost:
            return print(f"{len(lost)} prompts have no embedding, for example: {lost[0]}. Run the text-encoder cell again.")
    recipes = generate.told if mode == "text" else generate.free
    size, steps = generate.batch_size(cfg), cfg["steps"]
    maker = generate.Generator(cfg["models"], table)
    rng = np.random.default_rng(cfg["seed"] + (mode == "text"))

    def build(clip, count):
        jobs = []
        for r in recipes:
            for i in range(max(1, round(count * r[1]))):
                flip = clip.sided and i % 2 == 1
                p = clip.prompts[i // (2 if clip.sided else 1) % len(clip.prompts)] if mode == "text" else ""
                jobs.append((clip, r, flip, mirrored_text(p) if flip else p))
        return jobs

    probe = [j for j in build(max(todo, key=lambda c: c.seconds), size) if j[1] is recipes[0]]
    probe = (probe * (size // len(probe) + 1))[:size]
    while True:
        try:
            maker.sample(neutral, probe[:size], 2, 0)
            t0 = time.time()
            maker.sample(neutral, probe[:size], 6, 0)
            torch.cuda.synchronize() if torch.cuda.is_available() else None
            break
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            size //= 2
            print("Batch halved to", size)
    each = (time.time() - t0) / 6 * steps / size
    minutes = cfg["minutes_text" if mode == "text" else "minutes_free"]
    count = cfg["takes"] or int(np.clip(minutes * 60 / each / len(todo), 24, 768))
    if torch.cuda.is_available():
        print(f"{torch.cuda.get_device_name(0)}: {size} takes at once, {torch.cuda.max_memory_allocated() / 2 ** 30:.1f} GB used at peak")
    print(f"{each:.2f} s per take, {count} takes for each of {len(todo)} clips, about {each * count * len(todo) / 60:.0f} minutes", flush=True)

    # Clips are finished in groups that fill the batches, and saved group by group.
    todo.sort(key=lambda c: c.seconds)
    group = max(1, int(np.ceil(size * len(recipes) / count)))
    clock = Clock(int(np.ceil(len(todo) / group)), f"{mode} group")
    keep = cfg["kept"]
    with ProcessPoolExecutor(cfg["workers"], multiprocessing.get_context("spawn")) as pool:
        for g in range(0, len(todo), group):
            part = todo[g:g + group]
            jobs = [j for c in part for j in build(c, count)]
            jobs.sort(key=lambda j: [r[0] for r in recipes].index(j[1][0]))
            pile = {c.name: [] for c in part}
            i = 0
            while i < len(jobs):
                batch = [j for j in jobs[i:i + size] if j[1] is jobs[i][1]]
                i += len(batch)
                got, frames, cons = maker.sample(neutral, batch, steps, int(rng.integers(2 ** 31)))
                turns = got["global_rot_mats"][:, :, maker.pick].cpu().numpy()
                roots = got["root_positions"].cpu().numpy()
                judged = pool.map(finish, [(j[0].name, roots[k, :n], turns[k, :n], j[2]) for k, (j, n) in enumerate(zip(batch, frames))], chunksize=8)
                rows = list(judged)
                # Only takes that are already good are worth the foot cleanup, and it must win to be kept.
                order = {c.name: [k for k in np.argsort([r[0] for r in rows]) if batch[k][0] is c][:keep // 2] for c in part}
                again = []
                for ks in order.values():
                    for k in ks:
                        n = frames[k]
                        fixed = maker.clean(got["local_rot_mats"][k, :n], got["root_positions"][k, :n], got["foot_contacts"][k, :n], cons[k])
                        if fixed is None:
                            break
                        again.append((k, (batch[k][0].name, fixed[1].cpu().numpy(), fixed[0][:, maker.pick].cpu().numpy(), batch[k][2])))
                for (k, _), r in zip(again, pool.map(finish, [a for _, a in again], chunksize=2)):
                    if r[0] < rows[k][0]:
                        rows[k] = r
                for j, r in zip(batch, rows):
                    pile[j[0].name].append((*r, f"kimodo:{mode}:{j[1][0]}" + ("m" if j[2] else ""), j[3]))
                for c in part:
                    pile[c.name] = sorted(pile[c.name], key=lambda x: x[0])[:keep]
            for c in part:
                p = pile[c.name]
                save(f"{out}/{c.name}.{mode}.npz", root=np.stack([x[1] for x in p]), quat=np.stack([x[2] for x in p]),
                     length=np.array([len(x[1]) for x in p]), source=np.array([x[3] for x in p]), prompt=np.array([x[4] for x in p]))
                print(f"   {c.name}: best {p[0][0]:.2f} ({p[0][3]}), tenth {p[min(9, len(p) - 1)][0]:.2f}")
            clock.tick()


def prompts(clip):
    out = list(clip.prompts)
    if clip.sided:
        out += [mirrored_text(p) for p in clip.prompts]
    return out


if __name__ == "__main__":
    main(sys.argv[1])

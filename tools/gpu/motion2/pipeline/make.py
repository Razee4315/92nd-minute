"""Kimodo candidates without any text: `free` from the hand-made keys, `evolve` from the best takes so far.

The first round tries many readings of each key pose. Later rounds replace the stiff hand-made keys by
moments of the best refined takes and let the model fill in between again, so good movement breeds
better movement. The card and the processors work at the same time: while one batch is judged the next
one is already being made.
"""
import os
import sys
import time
from collections import defaultdict, deque

import numpy as np
import torch

import generate
from common import Clock, settings
from judge import ends
from poses import neutral
from rig import heading, joints, mirror, nlerp, to_matrix
from score import best
from store import chosen, everything, judged, path, workers, write

# name, share, which keys, guidance
recipes = dict(
    loop=[("all", .35, 2.0), ("half", .25, 2.0), ("cycle", .25, 2.0), ("route", .15, 1.5)],
    chain=[("keys", .35, 2.0), ("firm", .15, 3.0), ("contact", .30, 2.0), ("reach", .20, 2.0)],
    act=[("keys", .40, 2.0), ("firm", .20, 3.0), ("contact", .25, 2.0), ("reach", .15, 2.0)])
tiers = {1: 1.4, 2: 1.0, 3: .7, 4: .5}
bone = {n: i for i, n in enumerate(["Hips", "Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head", "Jaw", "LeftEye", "RightEye", "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
        "LeftHandThumbEnd", "LeftHandMiddleEnd", "RightShoulder", "RightArm", "RightForeArm", "RightHand", "RightHandThumbEnd", "RightHandMiddleEnd", "LeftLeg", "LeftShin", "LeftFoot",
        "LeftToeBase", "RightLeg", "RightShin", "RightFoot", "RightToeBase"])}


def other(name):
    return name.replace("Left", "\0").replace("Right", "Left").replace("\0", "Right")


def group(clip):
    return "loop" if clip.kind == "loop" else "chain" if clip.enter or clip.leave else "act"


def frames(clip):
    return int(round(clip.seconds * 30)) + 1


def job(clip, keys, route, flip, leave, guide, source):
    """keys: (frame, root, quat, flat, joints or None). route: (xz, facing) for every frame, or None."""
    n = frames(clip)
    seen, out = set(), []
    for f, r, q, level, use in keys:
        if 0 <= f < n and f not in seen:
            seen.add(f)
            if flip:
                (r, q), use = mirror(np.asarray(r)[None], np.asarray(q)[None]), use and [other(u) for u in use]
                r, q = r[0], q[0]
            out.append((f, r, q, level, use))
    if route is not None and flip:
        route = route[0] * np.array([-1, 1]), -route[1]
    return dict(clip=clip, n=n, keys=out, route=route, flip=flip, leave=leave, guide=guide, source=source)


def fresh(clip, count):
    """Jobs from the hand-made keys."""
    kind, n, out = group(clip), frames(clip), []
    route = None if clip.route is None else clip.route.at(np.arange(n) / 30)
    mine = [(int(round(k["t"] * 30)), k["root"], k["quat"], k["flat"], None) for k in clip.keys]
    at = min(range(len(mine)), key=lambda i: abs(clip.keys[i]["t"] - clip.contact))
    for name, part, guide in recipes[kind]:
        for i in range(max(1, round(count * part))):
            flip = clip.sided and i % 2 == 1
            turn = i // (2 if clip.sided else 1)
            leave, keys = None, mine
            if kind == "loop":
                keys = mine if name == "all" else mine[turn % 2::2] if name == "half" else mine[turn % 4:turn % 4 + 4] if name == "cycle" else mine[turn % 4:turn % 4 + 1]
            else:
                if name in ("contact", "reach"):
                    keys = [mine[at]] if kind == "chain" or clip.keys[0]["t"] else [mine[0], mine[at]]
                if name == "reach":
                    f, r, q, level, _ = mine[at]
                    ee = list(clip.keys[at]["ee"])
                    use = ["Hips"] + [e for h in ee for e in ([h, h + "MiddleEnd"] if "Hand" in h else [h, h.replace("Foot", "ToeBase")])] if ee else ["Hips", "Head", "Chest"]
                    keys = [k for k in keys if k[0] != f] + [(f, r, q, level, use)]
                if clip.leave:
                    leave = 0. if not clip.leave["speed"] else clip.leave["natural"] if "natural" in clip.leave else (turn % 4) / 4
                keys = [(f, r, q, False, None) for f, r, q in ends(clip, n, leave or 0.) if f in (0, 2, n - 3, n - 1)] + list(keys)
            out.append(job(clip, keys, route, flip, leave, guide, f"kimodo:{name}" + ("m" if flip else "")))
    return out


def bred(clip, parents, count, rng, kind):
    """Jobs from moments of takes that already look right."""
    n, out = frames(clip), []
    route = None if clip.route is None else clip.route.at(np.arange(n) / 30)
    if not parents:
        return fresh(clip, count)
    # Better parents get more children.
    odds = np.array([.82 ** i for i in range(len(parents))])
    for i in range(count):
        k = int(rng.choice(len(parents), p=odds / odds.sum()))
        p, flip = parents[k], bool(clip.sided and i % 2)
        root, quat, leave, path_ = p["root"], p["quat"], None, route
        c = int(p["contact"])
        if clip.kind == "loop":
            L = len(root)
            turns = min(4, n // L)
            some = rng.choice(L, size=min(int(rng.integers(2, 6)), 19 // max(1, turns)), replace=False)
            line = np.sort(np.concatenate([some + L * t for t in range(turns)])).astype(int)
            step = np.array([p["info"][0], 0, p["info"][1]])
            keys = [(int(f), root[f % L] + step * (f / L), quat[f % L], False, None) for f in line]
            if clip.route is not None:
                path_ = (np.arange(n)[:, None] / L) * p["info"][:2], np.full(n, np.radians(clip.steps.yaw))
        else:
            m = len(root)
            keep = set(rng.choice(np.arange(3, m - 3), size=int(rng.integers(1, 5)), replace=False).tolist())
            if rng.random() < .85:
                keep.add(c)
            if clip.enter or clip.leave:
                leave = float(p["info"][3])
                keep |= {0, 2} if clip.enter else set()
                keep |= {m - 3, m - 1} if clip.leave else set()
            else:
                keep |= ({0} if rng.random() < .7 else set()) | ({m - 1} if rng.random() < .4 else set())
            low = root[:, 1] < .55
            keys = [(int(f), root[f], quat[f], bool(low[f]), None) for f in sorted(keep)]
        out.append(job(clip, keys, path_, flip, leave, 2.0 if i % 10 < 7 else 1.5, f"kimodo:{kind}" + ("m" if flip else "")))
    return out


class Maker(generate.Generator):
    def points(self, root, quat):
        """All 30 joints of many poses at once."""
        names = self.skeleton.bone_order_names
        full = np.stack([quat[:, joints.index(n)] if n in joints else nlerp(quat[:, 4], quat[:, 5], .5) if n == "Neck2" else quat[:, joints.index(generate.copied[n])] for n in names], 1)
        g = torch.tensor(to_matrix(full), dtype=torch.float32, device=self.device)
        _, p, _ = self.skeleton.fk(self.skeleton.global_rots_to_local_rots(g), torch.tensor(root, dtype=torch.float32, device=self.device))
        return p

    def given(self, jobs, most):
        """What each take is told, in the model's own features."""
        dev = self.device
        assert [self.skeleton.bone_index[n] for n in bone] == list(bone.values())
        flat = [(k, j) for j in jobs for k in j["keys"]]
        spots = self.points(np.stack([k[1] for k, _ in flat]), np.stack([k[2] for k, _ in flat]))
        face = heading(np.stack([k[2] for k, _ in flat]))
        long = lambda a: torch.tensor(np.asarray(a), dtype=torch.long, device=dev)
        real = lambda a: torch.tensor(np.asarray(a), dtype=torch.float32, device=dev)
        at, seen, mask = 0, [], []
        for j in jobs:
            index, data = defaultdict(list), defaultdict(list)
            mine = range(at, at + len(j["keys"]))
            at += len(j["keys"])
            fs = [k[0] for k in j["keys"]]
            path_ = j["route"]
            if path_ is not None:
                index["smooth_root_2d"].append(torch.arange(j["n"], device=dev))
                data["smooth_root_2d"].append(real(path_[0]))
                gap = 4 if j["clip"].kind == "act" else 0
                free = [f for f in range(j["n"]) if all(abs(f - k) > gap for k in fs)]
                if free:
                    index["global_root_heading"].append(long(free))
                    data["global_root_heading"].append(real(np.stack([np.cos(path_[1][free]), np.sin(path_[1][free])], -1)))
            else:
                index["smooth_root_2d"].append(long(fs))
                data["smooth_root_2d"].append(spots[mine.start:mine.stop, 0][:, [0, 2]])
            index["root_y_pos"].append(long(fs))
            data["root_y_pos"].append(spots[mine.start:mine.stop, 0, 1])
            up = [i for i, k in enumerate(j["keys"]) if not k[3]]
            if up:
                a = face[[mine.start + i for i in up]]
                index["global_root_heading"].append(long([fs[i] for i in up]))
                data["global_root_heading"].append(real(np.stack([np.cos(a), np.sin(a)], -1)))
            pairs, rows = [], []
            for i, (f, _, _, _, use) in enumerate(j["keys"]):
                ids = list(range(30)) if use is None else [bone[u] for u in use]
                pairs += [(f, b) for b in ids]
                rows += [(mine.start + i) * 30 + b for b in ids]
            index["global_joints_positions"].append(long(pairs))
            data["global_joints_positions"].append(spots.reshape(-1, 3)[long(rows)])
            o, m = self.rep.create_conditions(index, data, most, True, dev)
            seen.append(o)
            mask.append(m)
        return torch.stack(seen), torch.stack(mask).float()

    def facing(self, j):
        if j["route"] is not None:
            return float(j["route"][1][0])
        first = [k for k in j["keys"] if k[0] == 0 and not k[3]]
        return float(heading(first[0][2][None])[0]) if first else 0.

    @torch.inference_mode()
    def make(self, jobs, steps, seed):
        most = max(j["n"] for j in jobs)
        seen, mask = self.given(jobs, most)
        n = torch.tensor([j["n"] for j in jobs], device=self.device)
        torch.manual_seed(seed)
        out = self.model._generate([""] * len(jobs), most, num_denoising_steps=steps, pad_mask=torch.arange(most, device=self.device)[None] < n[:, None],
                                   first_heading_angle=torch.tensor([self.facing(j) for j in jobs], dtype=torch.float32, device=self.device),
                                   motion_mask=mask, observed_motion=seen, cfg_weight=jobs[0]["guide"], cfg_type="regular", progress_bar=lambda x: x)
        got = self.rep.inverse(out, is_normalized=True)
        return got["root_positions"].float().cpu().numpy(), got["global_rot_mats"][:, :, self.pick].float().cpu().numpy()


def big(cfg):
    """Takes of 100 frames that fit at once; longer clips get fewer. Pack one measured 11.3 GB for 704."""
    if cfg["batch"]:
        return cfg["batch"]
    gb = torch.cuda.get_device_properties(0).total_memory / 2 ** 30 if torch.cuda.is_available() else 4
    return int(np.clip(gb * 46 // 64 * 64, 64, 3072))


def main(kind):
    cfg = settings()
    todo = [c for c in chosen(cfg) if not os.path.exists(path(cfg, "takes", c, kind))]
    if not todo:
        return print(f"All {kind} takes are already made.")
    torch.set_float32_matmul_precision("high")
    torch.backends.cuda.matmul.allow_tf32 = torch.backends.cudnn.allow_tf32 = True
    rng = np.random.default_rng(cfg["seed"] + sum(map(ord, kind)))
    maker, size, steps = Maker(cfg["models"]), big(cfg), cfg["steps"] if kind == "free" else cfg["steps_evolve"]
    fit = lambda most: max(8, int(size * min(1.25, 100 / most)))
    longest = max(todo, key=frames)
    while True:
        few = fit(frames(longest))
        probe = fresh(longest, few)
        probe = sorted((probe * (few // len(probe) + 1))[:few], key=lambda j: j["guide"])
        try:
            maker.make(probe, 2, 0)
            t0 = time.time()
            maker.make(probe, 8, 0)
            break
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            size //= 2
            print("Batch halved to", size, flush=True)
    # Seconds for each frame of each take, from the longest clip.
    each = (time.time() - t0) / 8 * steps / few / frames(longest)
    share = sum(tiers[c.tier] for c in todo)
    minutes = cfg["minutes_free" if kind == "free" else "minutes_evolve"] * cfg["part"] * len(todo) / max(1, len(chosen(cfg)))
    counts = {c.name: cfg["takes"] or int(np.clip(minutes * 60 / (each * frames(c)) * tiers[c.tier] / share, 32, 1536)) for c in todo}
    total, spent = sum(counts.values()), sum(counts[c.name] * frames(c) for c in todo) * each
    if torch.cuda.is_available():
        print(f"{torch.cuda.get_device_name(0)}: {size} takes of 100 frames at once, {torch.cuda.max_memory_reserved() / 2 ** 30:.1f} GB of the card in use")
    print(f"{spent / total:.3f} s a take, {total} takes for {len(todo)} clips, about {spent / 60:.0f} minutes", flush=True)
    # Similar lengths together; groups big enough to fill the card, small enough to save often.
    todo.sort(key=frames)
    groups, now = [], []
    for c in todo:
        now.append(c)
        if sum(counts[x.name] for x in now) >= size * 2:
            groups.append(now)
            now = []
    if now:
        groups.append(now)
    clock = Clock(len(groups), kind)
    with workers(cfg) as pool:
        waiting = deque()
        piles = {c.name: [] for c in todo}

        def collect(leave_):
            while len(waiting) > leave_:
                item = waiting.popleft()
                if item[0] == "done":
                    for c in item[1]:
                        found = sorted(piles.pop(c.name), key=lambda t: t["total"])[:cfg["kept"]]
                        write(path(cfg, "takes", c, kind), found)
                        print(f"   {c.name}: {len(found)} kept of {counts[c.name]}" + (f", best {found[0]['total']:.2f}, tenth {found[min(9, len(found) - 1)]['total']:.2f}" if found else ""), flush=True)
                    clock.tick()
                    continue
                for names, results in zip(item[1], item[2]):
                    piles[names] += results
                for name in set(item[1]):
                    piles[name] = sorted(piles[name], key=lambda t: t["total"])[:cfg["kept"] * 2]

        for part in groups:
            jobs = []
            for c in part:
                if kind == "free":
                    jobs += fresh(c, counts[c.name])
                else:
                    pool_ = [t for t in everything(cfg, c) if not t["fail"]] or everything(cfg, c)
                    jobs += bred(c, best(neutral, pool_, cfg["parents"], .03) if pool_ else [], counts[c.name], rng, kind)
            jobs.sort(key=lambda j: j["guide"])
            i, room = 0, fit(max(frames(c) for c in part))
            while i < len(jobs):
                batch = [j for j in jobs[i:i + room] if j["guide"] == jobs[i]["guide"]]
                try:
                    roots, turns = maker.make(batch, steps, int(rng.integers(2 ** 31)))
                except torch.cuda.OutOfMemoryError:
                    torch.cuda.empty_cache()
                    room = max(8, room // 2)
                    print("Out of memory; this group goes on with", room, "at once", flush=True)
                    continue
                i += len(batch)
                args = [(j["clip"].name, roots[b, :j["n"]], turns[b, :j["n"]], j["flip"], j["leave"], j["source"]) for b, j in enumerate(batch)]
                waiting.append(("batch", [j["clip"].name for j in batch], pool.map(judged, args, chunksize=12)))
                collect(2)
            waiting.append(("done", part))
        collect(0)


if __name__ == "__main__":
    main(sys.argv[1])

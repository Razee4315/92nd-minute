"""Everything between making candidates and the finished file: captures, polish, physics, choice, export."""
import json
import os
import sys
import time

import numpy as np

from common import Clock, folder, fresh, save_json, settings
from poses import neutral, size
from store import chosen, everything, path, read, rejudged, workers, write


# ------------------------------------------------------------------------------------ captures


def hunt(args):
    """Runs in a worker: slide each clip over one long capture and keep its best few moments."""
    import capture
    from clips import by_name
    from judge import finish
    from rig import heading, mirror, turn
    take, names, where = args
    file = f"{where}/{take}.bvh"
    if not os.path.exists(file):
        return []
    try:
        root0, quat0 = capture.retarget(file, neutral)
    except Exception as e:
        print(f"   capture {take} could not be read: {type(e).__name__} {e}", flush=True)
        return []
    out = []
    for name in names:
        clip, mine = by_name[name], []
        n = int(round(clip.seconds * 30)) + 1
        for flip in (False, True) if clip.sided else (False,):
            root, quat = mirror(root0, quat0) if flip else (root0, quat0)
            for a in range(0, len(root) - n + 1, 8 if clip.kind == "loop" else 3):
                r, q = root[a:a + n], quat[a:a + n]
                h = heading(q[:4])
                off = (clip.enter["heading"] if clip.enter else 0) * np.pi / 180 - float(np.arctan2(np.sin(h).mean(), np.cos(h).mean()))
                r, q = turn(r - r[0] * np.array([1., 0, 1]), q, off)
                if clip.route is not None and clip.kind != "loop":
                    # Not worth judging unless it goes roughly the right way.
                    want = clip.route.at([clip.seconds / 2, clip.seconds])[0]
                    if np.linalg.norm(r[[n // 2, n - 1]][:, [0, 2]] - want, axis=-1).max() > .5 + .25 * np.linalg.norm(want, axis=-1).max():
                        continue
                for t in finish(clip, r, q):
                    mine.append(dict(t, source=f"cmu:{take}@{a}" + ("m" if flip else "")))
        mine.sort(key=lambda t: t["total"])
        out += [(name, t) for t in mine[:6]]
    return out


def captures(cfg):
    from clips import captures as every
    todo = [c for c in chosen(cfg) if not os.path.exists(path(cfg, "takes", c, "cmu"))]
    jobs = [(t, [c.name for c in todo if t in c.captures], cfg["cmu"]) for t in every]
    jobs = [j for j in jobs if j[1]]
    piles = {c.name: [] for c in todo}
    with workers(cfg) as pool:
        for got in pool.map(hunt, jobs):
            for name, t in got:
                piles[name].append(t)
    for c in todo:
        found = sorted(piles[c.name], key=lambda t: t["total"])[:16]
        write(path(cfg, "takes", c, "cmu"), found)
        if found:
            print(f"{c.name}: {len(found)} moments, best {found[0]['total']:.2f} from {found[0]['source']}", flush=True)


# -------------------------------------------------------------------------------------- polish
def improve(cfg, items, iters, pool, label="+polish"):
    """items: [(clip, take)]. Each comes back refined, or as it was when that scores better."""
    import torch
    from polish import refine
    order = sorted(range(len(items)), key=lambda i: len(items[i][1]["root"]))
    done, at, batch = [None] * len(items), 0, cfg["polish_batch"]
    clock = Clock(int(np.ceil(len(items) / batch)), "polish batch")
    while at < len(order):
        ids = order[at:at + batch]
        # Slow and fast lengths mix badly: the padding would cost more than a smaller batch.
        ids = [i for i in ids if len(items[i][1]["root"]) <= max(40, 1.6 * len(items[ids[0]][1]["root"]))]
        clips, takes = [items[i][0] for i in ids], [items[i][1] for i in ids]
        try:
            new = refine(clips, takes, iters)
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            batch = max(16, batch // 2)
            print("Polish batch halved to", batch, flush=True)
            continue
        again = list(pool.map(rejudged, [(c.name, r, q, t["info"], t["seam"]) if np.isfinite(r).all() and np.isfinite(q).all() else (c.name, t["root"], t["quat"], t["info"], t["seam"])
                                         for c, t, (r, q) in zip(clips, takes, new)], chunksize=8))
        for i, t, s in zip(ids, takes, again):
            s["source"] = t["source"].removesuffix(label) + label
            s["helped"] = t.get("helped", 0.)
            done[i] = s if s["total"] < t["total"] else t
        better = sum(done[i]["source"].endswith(label) for i in ids)
        at += len(ids)
        clock.tick(f"{better} of {len(ids)} takes better, median {np.median([t['total'] for t in takes]):.2f} -> {np.median([done[i]['total'] for i in ids]):.2f}")
        clock.total = max(clock.total, clock.done + int(np.ceil((len(order) - at) / batch)))
    return done


def polish(cfg):
    todo = []
    for clip in chosen(cfg):
        where = folder(cfg, "takes")
        for f in sorted(os.listdir(where)):
            if f.startswith(clip.name + ".") and f.endswith(".npz"):
                kind = f[len(clip.name) + 1:-4]
                out = path(cfg, "polished", clip, kind)
                if not fresh(out, f"{where}/{f}"):
                    todo.append((clip, kind, out))
    if not todo:
        return print("Everything made so far is already polished.")
    # Eight clips' worth at a time, so little is lost if the runtime goes away.
    with workers(cfg) as pool:
        for a in range(0, len(todo), 24):
            part = todo[a:a + 24]
            items, owner = [], []
            for k, (clip, kind, _) in enumerate(part):
                takes = read(path(cfg, "takes", clip, kind))
                items += [(clip, t) for t in takes]
                owner += [k] * len(takes)
            done = improve(cfg, items, cfg["polish_steps"], pool) if items else []
            for k, (clip, kind, out) in enumerate(part):
                write(out, sorted([t for t, o in zip(done, owner) if o == k], key=lambda t: t["total"]))


# ------------------------------------------------------------------------------------- physics
def physics(cfg):
    """Only for clips with flight or a fall. The simulated take has to win on the same score."""
    from physics import Tracker
    from score import best, settle
    todo = [c for c in chosen(cfg) if c.sim and not os.path.exists(path(cfg, "polished", c, "sim"))]
    if not todo:
        return print("Nothing left to simulate.")
    P, samples, tracker = cfg["physics_batch"], cfg["physics_samples"], None
    todo.sort(key=lambda c: c.seconds)
    each = cfg["physics_takes"]
    start = time.time()
    with workers(cfg) as pool:
        for a in range(0, len(todo), max(1, P // each)):
            part = todo[a:a + max(1, P // each)]
            if time.time() - start > cfg["minutes_physics"] * cfg["part"] * 60:
                print("Physics has had its time; the rest keep their polished takes.")
                break
            items = [(c, t) for c in part for t in best(neutral, everything(cfg, c), each, .03)]
            if not items:
                continue
            filled = items + [items[-1]] * (P - len(items))
            t0 = time.time()
            while True:
                try:
                    tracker = tracker or Tracker(neutral, P * samples)
                    got = tracker.refine([(t["root"], t["quat"]) for _, t in filled], samples, rounds=cfg["physics_rounds"], ahead=cfg["physics_ahead"], helping=cfg["physics_help"], seed=a)
                    break
                except Exception as e:
                    if samples <= 48 or not any(w in str(e).lower() for w in ("memory", "alloc")):
                        raise
                    samples, tracker = samples // 2, None
                    import torch
                    torch.cuda.empty_cache()
                    print("Not enough GPU memory;", samples, "tries per take from here", flush=True)
            jobs, owner = [], []
            for (c, t), r in zip(items, got):
                if r is not None:
                    root, quat = settle(neutral, r[0], r[1])
                    jobs.append((c.name, root, quat, t["info"], 0.))
                    owner.append((c, t, r[2]))
            made = [dict(s, source=t["source"].split("+")[0] + "+physics", helped=h) for (c, t, h), s in zip(owner, pool.map(rejudged, jobs))]
            made = improve(cfg, [(o[0], s) for o, s in zip(owner, made)], cfg["polish_steps"], pool) if made else []
            for c in part:
                mine = [s for o, s in zip(owner, made) if o[0] is c]
                write(path(cfg, "polished", c, "sim"), mine)
                before = min((t["total"] for x, t in items if x is c), default=99)
                print(f"   {c.name}: {before:.2f} before, {min((s['total'] for s in mine), default=99):.2f} simulated and polished", flush=True)
            print(f"{len(part)} clips simulated in {time.time() - t0:.0f} s", flush=True)


# -------------------------------------------------------------------------------------- choice
def shown(clip, take):
    """Loops are filmed over three cycles, moving over the ground."""
    from judge import travelling, unroll
    if clip.kind != "loop":
        return take
    root, quat = unroll(travelling(take["root"], take["info"]), take["quat"], take["info"][:2], 1 if clip.route is None and len(take["root"]) > 60 else 3)
    return dict(take, root=root, quat=quat)


def ball(clip):
    if not clip.aims or clip.group in ("moment", "referee", "idle", "break", "subs", "after"):
        return None
    name, target, _ = clip.aims[0]
    if name in ("Hips", "Chest") or None in target:
        return None
    x, y, z = target
    return (x, y, z + .10) if name == "hands" else (x, y + .08, z + .22) if name == "Head" else (x, max(.11, y), z + (.22 if "Foot" in name else .08))


def final(cfg):
    from score import best
    clips = [c for c in chosen(cfg) if everything(cfg, c)]
    kinds = lambda c: [f"{folder(cfg, 'polished')}/{f}" for f in os.listdir(folder(cfg, "polished")) if f.startswith(c.name + ".")]
    todo = [c for c in clips if not fresh(path(cfg, "final", c), *kinds(c))]
    if todo:
        items = []
        for c in todo:
            takes = everything(cfg, c)
            good = [t for t in takes if not t["fail"]] or takes
            items += [(c, t) for t in best(neutral, good, cfg["finalists"], .035)]
        print(f"{len(items)} finalists, refined {cfg['polish_final']} steps", flush=True)
        with workers(cfg) as pool:
            done = improve(cfg, items, cfg["polish_final"], pool, "+final")
        for c in todo:
            write(path(cfg, "final", c), best(neutral, [t for (x, _), t in zip(items, done) if x is c], cfg["export_takes"], .04))
    table = []
    for c in clips:
        picked = read(path(cfg, "final", c))
        for k, t in enumerate(picked):
            table.append(dict(clip=c.name, take=k + 1, total=round(t["total"], 2), feet=round(t["slide_speed"], 2), sink_cm=round(t["sink_cm"], 1), aim=round(t["aim_error"], 2),
                              source=t["source"], fail=t["fail"], parts=json.loads(t["parts"])))
        first = table[-len(picked)]
        print(f"{c.name:20s} score {first['total']:5.2f}  feet {first['feet']:.2f} m/s  sinks {first['sink_cm']:.1f} cm  {first['source']}  {first['fail']}", flush=True)
    save_json(f"{cfg['out']}/scores{'-' + cfg['wave'] if cfg.get('wave') else ''}.json", table)


def pictures(cfg):
    """Contact sheets and films. Runs beside the next wave, so the card does not wait for it."""
    import preview
    preview.ball_at = ball
    show, studio = folder(cfg, "preview"), preview.Studio(neutral)
    for c in chosen(cfg):
        done = path(cfg, "final", c)
        if not os.path.exists(done) or fresh(f"{show}/{c.name}.mp4", done):
            continue
        takes = [shown(c, t) for t in read(done)]
        preview.sheet(studio, c, takes, f"{show}/{c.name}.jpg")
        preview.film(studio, c, takes, f"{show}/{c.name}.mp4")


# -------------------------------------------------------------------------------------- export
def full(root, quat, least=24):
    """A short loop gets more frames, along a smooth curve through the ones it has."""
    n = len(root)
    if n >= least:
        return root, quat
    from rig import unit
    x = np.concatenate([root, quat.reshape(n, 88)], 1)
    at = np.arange(least) * n / least
    i = at.astype(int)
    u = (at - i)[:, None]

    def pick(k):
        p = x[(i + k) % n].copy()
        q, q0 = p[:, 3:].reshape(-1, 22, 4), x[i][:, 3:].reshape(-1, 22, 4)
        return np.concatenate([p[:, :3], (q * np.where(np.sum(q * q0, -1, keepdims=True) < 0, -1, 1)).reshape(-1, 88)], 1)
    a, b, c, d = (pick(k) for k in (-1, 0, 1, 2))
    y = b + .5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))
    return y[:, :3], unit(y[:, 3:].reshape(-1, 22, 4))


def entry(clip, take):
    """What the game needs to know beyond the frames. Metres and speeds are for the export's own body."""
    from judge import stances
    r = lambda v: [round(float(x), 4) for x in np.atleast_1d(v)]
    info, out = take["info"], dict(tier=clip.tier, phone=clip.phone, kind=clip.kind)
    if clip.note:
        out["note"] = clip.note
    if clip.marks:
        out["marks"] = clip.marks
    if clip.kind == "loop":
        v = info[:2] / info[2]
        out.update(loop=True, seconds=round(float(info[2]), 4), speed=round(float(np.hypot(*v)), 3), travel=r(info[:2]), toward=round(float(np.degrees(np.arctan2(v[0], v[1]))), 1) if np.hypot(*v) > .05 else 0.)
        two = stances(take["root"], take["quat"], info)
        out["feet"] = [list(s) for s in two]
        # The game reads one window for both feet, around phase 0 on the left and .5 on the right.
        out["stance"] = [round((two[0][1] + two[1][1]) / 2, 3), round((two[0][2] + two[1][2]) / 2, 3)]
    for end, e in (("enter", clip.enter), ("leave", clip.leave)):
        if e:
            phase = e["phase"] if end == "enter" else info[3]
            out[end] = dict(gait=e["gait"], speed=round(e["speed"], 3), heading=e["heading"], phase=round(float(phase) % 1, 3), exact=not e.get("loop", False), rate=e["rate"])
            if "face" in e:
                out[end]["face"] = e["face"]
    return out


def bundle(target, items, note=""):
    from rig import continuous, joints, parent
    from stage_export import sources
    rows, index, at = [], [], 0
    for clip, takes in items:
        for k, t in enumerate(takes):
            root, quat = full(t["root"], t["quat"]) if clip.kind == "loop" else (t["root"], t["quat"])
            # Long run-ups only fit when measured from the contact; the importer does not mind.
            root = root if clip.kind == "loop" else root - root[int(t["contact"])] * np.array([1., 0, 1])
            block = np.concatenate([root * 4096, continuous(quat).reshape(len(quat), 88) * 32767], 1).round()
            if np.abs(block).max() > 32767:
                print(f"{clip.name} take {k + 1} travels further than the file can hold and is left out")
                continue
            loop = clip.kind == "loop"
            index.append(dict(name=clip.name, take=k + 1, group=clip.group, fps=round(len(block) / t["info"][2], 4) if loop else 30, at=at, count=len(block), contact=0 if loop else int(t["contact"]),
                              event=clip.event, start=clip.start, end=clip.end, sided=clip.sided, keep=clip.keep, score=round(t["total"], 3), feet_slide=round(t["slide_speed"], 3),
                              fail=t["fail"], source=t["source"], prompt="", **entry(clip, t)))
            rows.append(block.astype("<i2"))
            at += len(block)
    used = {i["source"].split(":")[0] for i in index}
    own = {**sources, "game": dict(name="Strides already in the game (Microsoft Rocketbox and Carnegie Mellon)", license="MIT; CMU as above", url="")}
    header = dict(version=1, kind="92nd-minute motion export", pack=2, note=note, joints=joints, parent=parent, neutral=neutral.round(6).tolist(), size=size,
                  sources={k: v for k, v in own.items() if k in used | {"game"}}, clips=index)
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (len(text) % 2)
    body = np.concatenate(rows).tobytes()
    with open(target + ".part", "wb") as f:
        f.write(np.uint32(len(text)).tobytes() + text + body)
    os.replace(target + ".part", target)
    save_json(os.path.splitext(target)[0] + ".json", header)
    phone = sum(i["count"] for i in index if i["phone"] and i["take"] == 1) * 182 / 1024
    kept = sum(i["count"] for i in index if i["take"] <= i["keep"]) * 182 / 1024
    print(f"{target}: {len(index)} takes of {len(items)} clips, {(4 + len(text) + len(body)) / 1024:.0f} kB. In the game: about {phone:.0f} kB for the phone set, {kept:.0f} kB for the full set.")


def export(cfg):
    from clips import clips
    items = [(c, read(path(cfg, "final", c))) for c in clips if os.path.exists(path(cfg, "final", c))]
    items = [i for i in items if i[1]]
    if not items:
        return print("Nothing to export yet.")
    bundle(f"{cfg['out']}/football-motion-2.bin", items, "smoke test" if cfg["smoke"] else "")


if __name__ == "__main__":
    dict(capture=captures, polish=polish, physics=physics, final=final, export=export, preview=pictures)[sys.argv[1]](settings())

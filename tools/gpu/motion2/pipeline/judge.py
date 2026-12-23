"""Judging for pack two: pack one's score, plus what loops and chaining moves must also get right.

A take is dict(root, quat, contact, info). For a loop it is exactly one cycle, hips on the spot, with
the distance covered per cycle in info[:2] and the seconds per cycle in info[2]. info[3] is the phase of
the stride a chained clip ends in. Lower totals are better; around 1 is clean.
"""
from types import SimpleNamespace

import numpy as np

import score
from body import mass
from clips import reference
from poses import neutral
from rig import continuous, fk, heading, inv, mirror, mul, rot, turn
from score import _feet, lowest, place, settle, smooth

G = 9.81
share = np.asarray(mass) / sum(mass)
extra = dict(seam=1.2, rhythm=1.0, pace=1.0, ends=1.6, path=1.0, lock=1.2, balance=.7)
flat = np.array([1., 0, 1])


def grounded(pos, rate=30, fast=.8, wrap=None):
    """Which of heel and toe carry weight: (frames, 4) for left heel, left toe, right heel, right toe.
    wrap: metres covered per cycle when the frames are one cycle of a loop."""
    if wrap is not None:
        step = np.array([wrap[0], 0, wrap[1]])
        ahead, behind = np.roll(pos, -1, 0), np.roll(pos, 1, 0)
        ahead[-1] += step
        behind[0] -= step
        vel = (ahead - behind) / 2 * rate
    else:
        vel = np.gradient(pos, axis=0) * rate
    on = np.stack([(pos[:, j, 1] < rest + .035) & (np.linalg.norm(vel[:, j], axis=-1) < fast) for j, rest in _feet], 1)
    # Bridge single missing frames and drop single stray ones.
    for k in range(4):
        for grow in (True, False):
            a = on[:, k]
            l, r = np.roll(a, 1), np.roll(a, -1)
            if wrap is None:
                l[0], r[-1] = a[0], a[-1]
            on[:, k] = a | (l & r) if grow else a & (l | r)
    return on


def unroll(root, quat, step, times):
    n = len(root)
    k = np.repeat(np.arange(times), n)[:, None]
    return np.tile(root, (times, 1)) + k * np.array([step[0], 0, step[1]]), np.tile(quat, (times, 1, 1))


def travelling(root, info):
    """Hips of a loop with its constant travel put back."""
    n = len(root)
    return root + (np.arange(n) / n)[:, None] * np.array([info[0], 0, info[1]])


def close(clip, root, quat, most=2):
    """Cut the best closing cycles out of a longer take and shut the seam."""
    n = len(root)
    pos = fk(neutral, root, quat)
    rel = pos - root[:, None] * flat
    vel = np.gradient(rel, axis=0) * 30
    still = clip.route is None
    want = clip.steps.period * 30
    options = []
    for L in range(max(8, int(np.ceil(want * (.72 if still else .87)))), int(want * 1.13) + 1):
        s = np.arange(3, n - L - 2)
        if not len(s):
            continue
        gap = np.linalg.norm(rel[s] - rel[s + L], axis=-1).mean(1) + .035 * np.linalg.norm(vel[s] - vel[s + L], axis=-1).mean(1)
        gap = gap + .02 * abs(L - want) / want
        options += [(float(gap[k]), int(s[k]), L) for k in np.argsort(gap)[:3]]
    out, used = [], []
    for gap, s, L in sorted(options):
        if any(abs(s - a) < 4 and abs(L - b) < 3 for a, b in used):
            continue
        used.append((s, L))
        got = shut(clip, root[s:s + L + 1], quat[s:s + L + 1], still)
        if got is not None:
            out.append((*got, gap))
        if len(out) == most:
            break
    return out


def shut(clip, root, quat, still):
    L = len(root) - 1
    root, quat = root.copy(), quat.copy()
    u = np.arange(L) / L
    whole = root[L] - root[0]
    step = whole * flat * (0 if still else 1)
    # Whatever fails to close is spread over the cycle, a slow turn of the body included.
    miss = mul(quat[0], inv(quat[L]))
    miss = miss * np.where(miss[..., 3:] < 0, -1, 1)
    half = np.linalg.norm(miss[..., :3], axis=-1, keepdims=True)
    angle, way = np.arctan2(half, miss[..., 3:]), miss[..., :3] / np.maximum(half, 1e-9)
    a = angle[None] * (u - .5)[:, None, None]
    quat = mul(np.concatenate([way[None] * np.sin(a), np.cos(a)], -1), quat[:L])
    root = root[:L] - (u - .5)[:, None] * whole
    # Face and travel the way the clip is written.
    h = heading(quat)
    mean = float(np.arctan2(np.sin(h).mean(), np.cos(h).mean()))
    off = np.radians(clip.steps.yaw) - mean
    if not still and np.hypot(step[0], step[2]) > .05:
        want = np.arctan2(*clip.steps.vel[[0, 2]])
        off = float(want - np.arctan2(step[0], step[2]))
        off = float(np.arctan2(np.sin(off), np.cos(off)))
        if abs(off) > .6:
            return None
    root, quat = turn(root, quat, off)
    step = rot(np.array([0, np.sin(off / 2), 0, np.cos(off / 2)]), step)
    root = root - root.mean(0) * flat
    quat = continuous(quat)
    info = np.array([step[0], step[2], L / 30, 0.])
    # Phase 0 is the middle of the left foot's time on the ground.
    if clip.steps.feet[0][1] < .999:
        pos = fk(neutral, travelling(root, info), quat)
        on = grounded(pos, fast=1.0, wrap=info[:2])[:, 1]
        if not on.any() or on.all():
            on = pos[:, 17, 1] < pos[:, 17, 1].min() + .02
        c = int(round(middle(on) * L)) % L
        root, quat = np.roll(root, -c, 0), continuous(np.roll(quat, -c, 0))
    return root, quat, info


def middle(on):
    """Centre of the true part of a repeating row, 0 to 1."""
    a = 2 * np.pi * np.flatnonzero(on) / len(on)
    return float(np.arctan2(np.sin(a).mean(), np.cos(a).mean()) / (2 * np.pi) % 1)


def stances(root, quat, info):
    """For each foot: the middle of its contact as a phase, and how long before and after that, in
    cycles, the ball of the foot is down. The same measure as `stance` in the game's file."""
    n = len(root)
    on = grounded(fk(neutral, travelling(root, info), quat), fast=1.0, wrap=info[:2])
    out = []
    for toe in (1, 3):
        if not on[:, toe].any() or on[:, toe].all():
            out.append((0. if toe == 1 else .5, -.5, .5))
            continue
        c = middle(on[:, toe])
        age = (np.flatnonzero(on[:, toe]) / n - c + .5) % 1 - .5
        out.append((round(c, 3) % 1, round(float(age.min()) - .5 / n, 3), round(float(age.max()) + .5 / n, 3)))
    return out


def lockdown(pos, on):
    """How far a planted foot drifts from where it was put down, in metres, averaged over contacts."""
    drift = []
    for k, (j, _) in enumerate(_feet):
        f = 0
        while f < len(on):
            g = f
            while g < len(on) and on[g, k]:
                g += 1
            if g - f >= 3:
                p = pos[f:g, j][:, [0, 2]]
                drift.append(np.linalg.norm(p - np.median(p, 0), axis=-1).max())
            f = g + 1
    return float(np.mean(drift)) if drift else 0.


def tipping(pos, on, low):
    """How far the point the ground must push from lies outside the feet, in metres. A body that
    breaks this leans without falling."""
    c = smooth(np.tensordot(pos, share, ([1], [0])), 2.)
    acc = np.gradient(np.gradient(c, axis=0), axis=0) * 900
    zmp = c[:, [0, 2]] - (c[:, 1] / np.maximum(G + acc[:, 1], 2.))[:, None] * acc[:, [0, 2]]
    out = []
    for f in range(2, len(pos) - 2):
        held = [pos[f, j, [0, 2]] for k, (j, _) in enumerate(_feet) if on[f, k]]
        if not held or pos[f, 0, 1] < .5 or low[f] > .05:
            continue
        best = 9.
        for i in range(len(held)):
            for h in held[i:]:
                d = h - held[i]
                t = np.clip((zmp[f] - held[i]) @ d / max(d @ d, 1e-9), 0, 1)
                best = min(best, float(np.linalg.norm(zmp[f] - held[i] - t * d)))
        out.append(max(0., best - .12))
    return float(np.mean(np.minimum(out, .8))) if out else 0.


def ends(clip, n, leave, reach=4):
    """Exact stride poses at the chained ends of a clip: [(frame, root, quat)]."""
    out = []
    seconds = (n - 1) / 30
    if clip.enter and not clip.enter.get("loop"):
        out += reference(clip.enter, seconds, clip.route, range(reach))
    if clip.leave:
        out += reference({**clip.leave, "phase": leave}, seconds, clip.route, range(n - reach, n))
    return out


def judge(clip, root, quat, info=None, seam=0.):
    """Everything about one take. Loops are judged over two cycles, moving over the ground."""
    info = np.zeros(4) if info is None else info
    seen = SimpleNamespace(name=clip.name, contact=clip.contact, window=clip.window, start=clip.start, end=clip.end, low=clip.low, high=clip.high, aims=clip.aims, keys=[])
    count = len(root)
    one = root, quat
    if clip.kind == "loop":
        root, quat = unroll(travelling(root, info), quat, info[:2], 2)
        seen.name, seen.contact, seen.end, seen.start = f"{clip.name}@{count}", 1 / 30, "free", "run"
        if seen.name not in score._keys:
            made = [(p, clip.steps.pose(p)) for p in np.arange(7) / 4]
            score._keys[seen.name] = [(p * count / 30, fk(neutral, np.zeros(3), q), r[1]) for p, (r, q) in made]
    elif seen.name not in score._keys:
        score._keys[seen.name] = [(k["t"], fk(neutral, np.zeros(3), k["quat"]), k["root"][1]) for k in clip.keys]
    s = score.judge(seen, neutral, root, quat)
    pos = fk(neutral, root, quat)
    on = grounded(pos)
    more = dict(lock=lockdown(pos, on) / .035, balance=tipping(pos, on, lowest(neutral, pos, quat)) / .10)
    fails = [s["fail"]] if s["fail"] else []
    if clip.kind == "loop":
        s["contact"] = 0
        more["seam"] = seam / .06
        if clip.route is not None:
            want = clip.steps.vel[[0, 2]]
            more["pace"] = float(np.linalg.norm(info[:2] / info[2] - want) / max(.2 * np.linalg.norm(want), .15))
            if more["pace"] > 3:
                fails.append("wrong speed")
        if clip.steps.feet[0][1] < .999:
            l, r = stances(*one, info)
            gap = (r[0] - l[0] - (clip.steps.feet[1][0] - clip.steps.feet[0][0]) + .5) % 1 - .5
            more["rhythm"] = abs(gap) / .10 + (2. if r[1] <= -.5 or l[1] <= -.5 else 0)
    elif clip.enter or clip.leave:
        far = [np.linalg.norm(pos[f] - fk(neutral, r, q), axis=-1).mean() for f, r, q in ends(clip, count, info[3])]
        more["ends"] = float(np.mean(far) / .07) if far else 0.
        if more["ends"] > 5:
            fails.append("does not meet the stride")
    if clip.kind != "loop" and clip.route is not None:
        xz, _ = clip.route.at(np.arange(count) / 30)
        more["path"] = float(np.linalg.norm(root[:, [0, 2]] - xz, axis=-1).max() / .30)
    more = {k: float(min(v, 6.)) for k, v in more.items()}
    s["total"] += sum(extra[k] * v for k, v in more.items()) / 4 + 10 * (len(fails) - bool(s["fail"]))
    s["fail"] = "; ".join(fails)
    s.update({f"part_{k}": v for k, v in more.items()})
    return s


_exits = {}


def leaving(clip, root, quat):
    """The stride phase that this take happens to end nearest to."""
    n = len(root)
    here = fk(neutral, root, quat)[-3:]
    if clip.name not in _exits:
        _exits[clip.name] = [(p, np.stack([fk(neutral, r, q) for _, r, q in reference({**clip.leave, "phase": p}, (n - 1) / 30, clip.route, range(n - 3, n))])) for p in np.arange(24) / 24]
    off = [np.linalg.norm((want - want[:, :1]) - (here - here[:, :1]), axis=-1).mean() for _, want in _exits[clip.name]]
    return float(_exits[clip.name][int(np.argmin(off))][0])


def finish(clip, root, quat, flip=False, leave=None):
    """Tidy one raw take, cut loops out of it, and judge what comes of it. Returns a list."""
    if not np.isfinite(root).all() or not np.isfinite(quat).all():
        return []
    root, quat = root.astype(float), quat.astype(float)
    if flip:
        root, quat = mirror(root, quat)
    quat = continuous(quat)
    if clip.kind == "loop":
        h = heading(quat)
        root = root - root[0] * flat
        root, quat = turn(root, quat, np.radians(clip.steps.yaw) - float(np.arctan2(np.sin(h).mean(), np.cos(h).mean())))
        root, quat = settle(neutral, root, quat)
        return [dict(root=r, quat=q, info=info, seam=gap, **judge(clip, r, q, info, gap)) for r, q, info, gap in close(clip, root, quat)]
    if not clip.enter:
        root, quat = place(clip, root, quat)
    root, quat = settle(neutral, root, quat)
    info = np.zeros(4)
    if clip.leave and clip.leave["speed"]:
        info[3] = leaving(clip, root, quat) if leave is None else leave
    return [dict(root=root, quat=quat, info=info, seam=0., **judge(clip, root, quat, info))]

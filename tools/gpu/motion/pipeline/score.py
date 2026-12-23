"""Judge a take: does it slide, sink, float, shake or bend the wrong way, and does it do its job?

Lower is better. Around 1 is clean; anything holding a `fail` is kept only when nothing else exists.
"""
import numpy as np

from body import geoms, mass
from rig import J, fk, heading, inv, pose, rot, turn

G = 9.81
weights = dict(slide=1.2, sink=1.5, float=1.3, shake=1.0, joints=1.2, aim=2.0, timing=.4, shape=1.0, keys=1.0)
_feet = [(16, .079), (17, .029), (20, .079), (21, .029)]
_probe = {}
_keys = {}


def smooth(x, sigma):
    """Gaussian along time, axis 0, holding the ends."""
    n = max(1, int(3 * sigma + .5))
    k = np.exp(-.5 * (np.arange(-n, n + 1) / sigma) ** 2)
    k /= k.sum()
    pad = np.concatenate([np.repeat(x[:1], n, 0), x, np.repeat(x[-1:], n, 0)])
    return sum(w * pad[i:i + len(x)] for i, w in enumerate(k))


def lowest(neutral, pos, quat):
    """Height of the lowest point of the capsule body in each frame."""
    key = neutral.tobytes()
    if key not in _probe:
        _probe[key] = [(j, np.asarray(e, float), r) for j in range(22) for a, b, r in geoms(neutral, j) for e in (a, b)]
    return np.min([(pos[:, j] + rot(quat[:, j], e))[:, 1] - r for j, e, r in _probe[key]], 0)


def settle(neutral, root, quat):
    """Rest the take on the ground: undo a constant offset, then lift whatever still sinks."""
    low = lowest(neutral, fk(neutral, root, quat), quat)
    # Boots say where the ground is. A knee or elbow pushed into it later must not lift the whole take.
    up = low[root[:, 1] > .62]
    level = up if len(up) > 4 else low
    offset = np.clip(np.median(level[level < np.percentile(level, 15) + .03]), -.08, .08)
    root = root.copy()
    root[:, 1] -= offset
    low = low - offset
    lift = np.maximum(0, -low)
    n = len(lift)
    wide = np.array([lift[max(0, i - 2):i + 3].max() for i in range(n)])
    root[:, 1] += smooth(wide, 1.3)
    return root, quat


def place(clip, root, quat):
    """Start at the origin. Takes that begin upright start square to +Z."""
    root = root - root[0] * np.array([1., 0, 1])
    if clip.start != "floor":
        h = heading(quat[:max(2, len(quat) // 10)])
        root, quat = turn(root, quat, -float(np.arctan2(np.sin(h).mean(), np.cos(h).mean())))
    return root, quat


def point(name, pos):
    if name == "hands":
        return (pos[:, J["LeftHand"]] + pos[:, J["RightHand"]]) / 2
    return pos[:, J[name]]


def judge(clip, neutral, root, quat, rate=30):
    n = len(root)
    pos = fk(neutral, root, quat)
    low = lowest(neutral, pos, quat)
    out, fail = {}, []

    centre = np.tensordot(pos, np.asarray(mass) / sum(mass), ([1], [0]))
    acc = np.gradient(np.gradient(smooth(centre[:, 1], 1.0))) * rate ** 2

    # Skating: feet that touch the grass should stay where they are, except while the body is down.
    vel = np.gradient(pos, axis=0) * rate
    slides = []
    up = pos[:, 0, 1] > .5
    for j, rest in _feet:
        on = (pos[:, j, 1] < rest + .03) & (np.abs(vel[:, j, 1]) < .4) & up
        slides.append(np.linalg.norm(vel[on][:, j][:, [0, 2]], axis=-1) if on.any() else np.zeros(1))
    slide = float(np.mean(np.concatenate(slides)))
    out["slide"] = slide / .25

    sink = np.maximum(0, -low - .012)
    out["sink"] = float(sink.mean() / .008 + sink.max() / .05)
    # Off the ground without falling like a body in flight.
    hover = (low > .045) & (acc > -.45 * G)
    out["float"] = float(hover.mean() / .10)

    rough = np.linalg.norm(pos - smooth(pos, 1.2), axis=-1)
    out["shake"] = float(np.percentile(rough, 90) / .022)

    bad = []
    for thigh in (14, 18):
        shin = rot(inv(quat[:, thigh]), pos[:, thigh + 2] - pos[:, thigh + 1])
        shin /= np.linalg.norm(shin, axis=-1, keepdims=True)
        bad += [np.maximum(0, shin[:, 2] - .16), np.maximum(0, np.abs(shin[:, 0]) - .34)]
    for a, b, most in ((0, 3, 1.35), (3, 5, 1.25), (15, 16, 1.25), (19, 20, 1.25), (8, 9, 1.35), (12, 13, 1.35)):
        d = np.abs(np.sum(quat[:, a] * quat[:, b], -1)).clip(0, 1)
        bad.append(np.maximum(0, 2 * np.arccos(d) - most))
    for a in (7, 11):
        # A straight elbow is the limit: the forearm may not fold back past the upper arm's line.
        s = 1 if a == 7 else -1
        fore = rot(inv(quat[:, a]), pos[:, a + 2] - pos[:, a + 1])
        fore /= np.linalg.norm(fore, axis=-1, keepdims=True)
        bad.append(.5 * np.maximum(0, -fore[:, 2] - .35) * (s * fore[:, 0] > -.2))
    bad = np.stack(bad)
    out["joints"] = float(bad.mean() * 60 + np.percentile(bad, 99.5) * 1.5)

    # The contact: find when the named joints come closest to where the ball is.
    miss = np.zeros(n)
    for name, target, tol in clip.aims:
        p = point(name, pos)
        axes = [i for i in range(3) if target[i] is not None]
        d = np.linalg.norm(p[:, axes] - np.array([target[i] for i in axes], float), axis=-1)
        miss = np.maximum(miss, d / tol)
    want = clip.contact * rate
    lo, hi = int(max(1, want - clip.window * rate)), int(min(n - 1, want + clip.window * rate + 1))
    lo = min(lo, n - 2)
    cost = miss + .8 * np.abs(np.arange(n) - want) / max(1, clip.window * rate)
    contact = lo + int(np.argmin(cost[lo:max(hi, lo + 1)]))
    out["aim"] = float(max(0, miss[contact] - .35))
    out["timing"] = float(abs(contact - want) / max(1, clip.window * rate))
    if miss[contact] > 2.2:
        fail.append("missed the ball")

    # Does it pass through the poses it was asked for? Shapes only: hips and heading taken out.
    if clip.name not in _keys:
        _keys[clip.name] = [(k["t"], fk(neutral, np.zeros(3), pose(neutral, **k["pose"])[1]), np.asarray(k["pose"]["pelvis"], float)[1]) for k in clip.keys]
    far = []
    face = heading(quat[contact:contact + 1])[0] if clip.start != "floor" else 0.
    for t, shape_, high in _keys[clip.name]:
        f = int(round(np.clip(t * rate + contact - want, 0, n - 1)))
        here = pos[f] - pos[f, :1]
        off = [np.linalg.norm(turn(here, quat[f], -a)[0] - shape_, axis=-1).mean() for a in {0., face}]
        far.append(min(off) + .5 * abs(pos[f, 0, 1] - high))
    out["keys"] = float(np.mean(far) / .22)

    shape = 0.
    hips = pos[:, 0, 1]
    if clip.start == "floor":
        shape += max(0, hips[0] - .32) * 8
    else:
        shape += max(0, .72 - hips[0]) * 6
    tail = hips[-max(3, n // 12):]
    if clip.end == "stand":
        shape += max(0, .80 - tail.min()) * 6
    if clip.end == "floor":
        shape += max(0, tail.max() - .42) * 6
    if clip.low and hips[int(clip.low[0] * rate):].min() > clip.low[1]:
        shape += (hips[int(clip.low[0] * rate):].min() - clip.low[1]) * 8
    if clip.high and hips.max() < clip.high[1]:
        shape += (clip.high[1] - hips.max()) * 14
    if clip.end == "floor":
        # Once he is down his legs come down with him: boots waving in the air look like a doll.
        down = int(min(n - 3, (clip.low[0] if clip.low else clip.contact) * rate + 6))
        kicked = np.maximum(0, pos[down:, [16, 20], 1].max(1) - .42)
        shape += float(np.percentile(kicked, 80)) * 7
    out["shape"] = float(shape)
    if shape > 2.2:
        fail.append("wrong start, height or ending")
    if out["sink"] > 6:
        fail.append("sinks into the ground")
    if np.abs(root[:, [0, 2]]).max() > 7.9 or not np.isfinite(pos).all():
        fail.append("out of range")

    out = {k: min(v, 6.) for k, v in out.items()}
    total = sum(weights[k] * v for k, v in out.items()) / 4 + 10 * len(fail)
    return dict(total=float(total), contact=contact, fail="; ".join(fail), slide_speed=slide,
                sink_cm=float(sink.max() * 100), aim_error=float(miss[contact]), **{f"part_{k}": v for k, v in out.items()})


def distance(neutral, a, b):
    """How different two takes look: mean joint distance in metres, contact-aligned, hips removed."""
    ca, cb = int(a["contact"]), int(b["contact"])
    back = min(ca, cb)
    n = min(len(a["root"]) - ca, len(b["root"]) - cb) + back
    pa = fk(neutral, a["root"], a["quat"])[ca - back:ca - back + n]
    pb = fk(neutral, b["root"], b["quat"])[cb - back:cb - back + n]
    return float(np.linalg.norm((pa - pa[:, :1]) - (pb - pb[:, :1]), axis=-1).mean())


def best(neutral, takes, count, apart=.045):
    """The best few that also differ from one another."""
    order = sorted(takes, key=lambda t: t["total"])
    picked = []
    for t in order:
        if all(distance(neutral, t, p) > apart for p in picked):
            picked.append(t)
        if len(picked) == count:
            return picked
    for t in order:
        if len(picked) == count:
            break
        if not any(t is p for p in picked):
            picked.append(t)
    return picked

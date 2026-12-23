"""Real Carnegie Mellon takes, read from BVH and carried over to the SOMA joints."""
import numpy as np

from clips import clips
from rig import J, axis, between, continuous, inv, joints, mul, parent, rot, two_bone
from score import judge, place, settle

source = dict(
    Hips="Hips", Spine1="LowerBack", Spine2="Spine", Chest="Spine1", Neck1="Neck1", Head="Head",
    LeftShoulder="LeftShoulder", LeftArm="LeftArm", LeftForeArm="LeftForeArm", LeftHand="LeftHand",
    RightShoulder="RightShoulder", RightArm="RightArm", RightForeArm="RightForeArm", RightHand="RightHand",
    LeftLeg="LeftUpLeg", LeftShin="LeftLeg", LeftFoot="LeftFoot", LeftToeBase="LeftToeBase",
    RightLeg="RightUpLeg", RightShin="RightLeg", RightFoot="RightFoot", RightToeBase="RightToeBase")


def read_bvh(path):
    names, up, offset, channels, stack = [], [], [], [], []
    with open(path, encoding="latin1") as f:
        lines = [l.split() for l in f]
    i = 0
    while lines[i][:1] != ["MOTION"]:
        w = lines[i]
        i += 1
        if not w:
            continue
        if w[0] in ("ROOT", "JOINT"):
            names.append(w[1])
            up.append(stack[-1] if stack else -1)
            offset.append(None)
            channels.append([])
            stack.append(len(names) - 1)
        elif w[0] == "End":
            stack.append(None)
        elif w[0] == "}":
            stack.pop()
        elif w[0] == "OFFSET" and stack[-1] is not None:
            offset[stack[-1]] = [float(x) for x in w[1:4]]
        elif w[0] == "CHANNELS":
            channels[stack[-1]] = w[2:]
    count = int(lines[i + 1][1])
    dt = float(lines[i + 2][2])
    rows = np.array([[float(x) for x in l] for l in lines[i + 3:i + 3 + count]])
    n, T = len(names), len(rows)
    pos, q = np.zeros((T, n, 3)), np.zeros((T, n, 4))
    at = 0
    for j in range(n):
        p = np.tile(np.array(offset[j], float), (T, 1))
        r = np.tile([0, 0, 0, 1.], (T, 1))
        for c in channels[j]:
            v = rows[:, at]
            at += 1
            k = "XYZ".index(c[0])
            if c.endswith("position"):
                p[:, k] += v
            else:
                h = np.radians(v) / 2
                e = np.zeros((T, 4))
                e[:, k], e[:, 3] = np.sin(h), np.cos(h)
                r = mul(r, e)
        if up[j] >= 0:
            p = pos[:, up[j]] + rot(q[:, up[j]], p)
            r = mul(q[:, up[j]], r)
        pos[:, j], q[:, j] = p, r
    return dict(zip(names, range(n))), pos, q, round(1 / dt)


def retarget(path, neutral):
    """Same method as the game's own tools: keep each joint's turn since the T-pose, after lining
    the bones up, then bring the ankles to their recorded spots."""
    ids, pos, q, rate = read_bvh(path)
    ref_p, ref_q = pos[0], q[0]
    T = np.arange(1, len(pos), rate / 30).round().astype(int)
    T = T[T < len(pos)]
    out = np.zeros((len(T), 22, 4))
    for j, n in enumerate(joints):
        s = ids[source[n]]
        # Identity is SOMA's T-pose, so the limb directions are all that needs matching.
        line = np.array([0, 0, 0, 1.])
        if j in (7, 8, 11, 12, 14, 15, 18, 19):
            child = ids[source[joints[j + 1]]]
            line = between(neutral[j + 1] - neutral[j], ref_p[child] - ref_p[s])
        out[:, j] = mul(mul(q[T, s], inv(ref_q[s])[None]), np.broadcast_to(line, (len(T), 4)))
    dist = lambda a, b: np.linalg.norm(ref_p[ids[a]] - ref_p[ids[b]])
    scale = 2 * (np.linalg.norm(neutral[15] - neutral[14]) + np.linalg.norm(neutral[16] - neutral[15])) / (
        dist("LeftUpLeg", "LeftLeg") + dist("LeftLeg", "LeftFoot") + dist("RightUpLeg", "RightLeg") + dist("RightLeg", "RightFoot"))
    hip = (pos[T][:, ids["LeftUpLeg"]] + pos[T][:, ids["RightUpLeg"]]) / 2 * scale
    ankle = pos[T][:, [ids["LeftFoot"], ids["RightFoot"]]] * scale
    rise = (neutral[16] - neutral[17])[1] + .028
    ground = np.percentile(ankle[..., 1], 6) - rise
    hip[:, 1] -= ground
    ankle[..., 1] -= ground
    # The capture skeleton hangs its thighs in front of the hips; put the weight back over them.
    lead = .8 * ((ref_p[ids["LeftUpLeg"]] + ref_p[ids["RightUpLeg"]]) / 2 - ref_p[ids["Hips"]])[2] * scale
    back = rot(mul(q[T, ids["Hips"]], inv(ref_q[ids["Hips"]])[None]), np.array([0, 0, 1.]))
    middle = (neutral[14] + neutral[18]) / 2
    root = hip - lead * back - rot(out[:, 0], middle)
    for f in range(len(T)):
        p = np.zeros((22, 3))
        for side, a in enumerate((14, 18)):
            p[a] = root[f] + rot(out[f, 0], neutral[a])
            keep = out[f, a + 2].copy(), out[f, a + 3].copy()
            knee = p[a] + rot(out[f, a], neutral[a + 1] - neutral[a])
            foot = knee + rot(out[f, a + 1], neutral[a + 2] - neutral[a + 1])
            pole = knee - (p[a] + foot) / 2 + .02 * rot(keep[0], np.array([0, 0, 1.]))
            q2 = out[f]
            old = q2[a].copy(), q2[a + 1].copy()
            two_bone(neutral, q2, p, a, ankle[f, side], pole, old[0])
            q2[a + 2], q2[a + 3] = keep
    return root, continuous(out)


def search(clip, neutral, root, quat, most=4):
    """Slide a window of the clip's length over a long capture and keep the best few places."""
    from rig import mirror
    n = int(round(clip.seconds * 30)) + 1
    found = []
    for flip in ((False, True) if clip.sided else (False,)):
        r0, q0 = mirror(root, quat) if flip else (root, quat)
        for a in range(0, max(1, len(r0) - n + 1), 3):
            if len(r0) - a < n * .7:
                break
            r, q = place(clip, r0[a:a + n].copy(), q0[a:a + n].copy())
            r, q = settle(neutral, r, q)
            s = judge(clip, neutral, r, q)
            found.append((s["total"], a, flip, r, q))
    found.sort(key=lambda x: x[0])
    keep = []
    for f in found:
        if all(abs(f[1] - k[1]) > 8 or f[2] != k[2] for k in keep):
            keep.append(f)
        if len(keep) == most:
            break
    return keep


def wanted():
    return sorted({c for clip in clips for c in clip.captures})

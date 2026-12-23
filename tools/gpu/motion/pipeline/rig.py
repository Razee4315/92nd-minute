"""The 22 SOMA joints that match the game's rig one for one, quaternion maths and pose authoring.

Metres, Y up, facing +Z, so the player's left is +X. Quaternions are x, y, z, w in world space and
measured from SOMA's neutral pose: identity everywhere is the neutral pose.
"""
import json
import os

import numpy as np

joints = [
    "Hips", "Spine1", "Spine2", "Chest", "Neck1", "Head",
    "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
    "RightShoulder", "RightArm", "RightForeArm", "RightHand",
    "LeftLeg", "LeftShin", "LeftFoot", "LeftToeBase",
    "RightLeg", "RightShin", "RightFoot", "RightToeBase",
]
parent = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20]
J = {n: i for i, n in enumerate(joints)}
twin = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 6, 7, 8, 9, 18, 19, 20, 21, 14, 15, 16, 17]
# Flesh around each joint, used for ground contact and for the simulated body.
radius = np.array([.11, .11, .11, .12, .06, .10, .06, .055, .045, .035, .06, .055, .045, .035,
                   .08, .06, .045, .028, .08, .06, .045, .028])


def load_neutral(folder=None):
    """Neutral joint positions, saved once from Kimodo's bundled skeleton."""
    path = os.path.join(folder or os.path.dirname(os.path.abspath(__file__)), "neutral.json")
    with open(path) as f:
        p = np.array(json.load(f)["positions"])
    return p


# Quaternions, any leading shape.
def mul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz], -1)


def inv(q):
    return q * np.array([-1, -1, -1, 1.])


def rot(q, v):
    u, w = q[..., :3], q[..., 3:]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def axis(v, degrees):
    a = np.radians(degrees) / 2
    v = unit(np.asarray(v, float))
    return np.concatenate([v * np.sin(a), [np.cos(a)]])


def between(a, b):
    a, b = unit(a), unit(b)
    d = float(a @ b)
    if d < -0.99999:
        side = np.cross(a, [1., 0, 0])
        if np.linalg.norm(side) < 1e-3:
            side = np.cross(a, [0, 0, 1.])
        return np.concatenate([unit(side), [0.]])
    return unit(np.concatenate([np.cross(a, b), [1 + d]]))


def from_matrix(m):
    from scipy.spatial.transform import Rotation
    shape = m.shape[:-2]
    return Rotation.from_matrix(m.reshape(-1, 3, 3)).as_quat().reshape(*shape, 4)


def to_matrix(q):
    from scipy.spatial.transform import Rotation
    shape = q.shape[:-1]
    return Rotation.from_quat(q.reshape(-1, 4)).as_matrix().reshape(*shape, 3, 3)


def nlerp(a, b, u):
    s = np.where(np.sum(a * b, -1, keepdims=True) < 0, -1., 1.)
    return unit(a * (1 - u) + b * s * u)


def continuous(q):
    """Keep neighbouring frames on the same side of the sphere. Time is axis -3."""
    q = np.array(q, float)
    for t in range(1, q.shape[-3]):
        flip = np.sum(q[..., t, :, :] * q[..., t - 1, :, :], -1, keepdims=True) < 0
        q[..., t, :, :] = np.where(flip, -q[..., t, :, :], q[..., t, :, :])
    return q


def fk(neutral, root, quat):
    """World joint positions from hips positions (..., 3) and world rotations (..., 22, 4)."""
    pos = np.zeros(quat.shape[:-1] + (3,))
    pos[..., 0, :] = root
    for j in range(1, 22):
        p = parent[j]
        pos[..., j, :] = pos[..., p, :] + rot(quat[..., p, :], neutral[j] - neutral[p])
    return pos


def tips(neutral, pos, quat):
    """Points beyond the last joints: fingertips, toe tips and the crown."""
    out = []
    for j, off in ((9, None), (13, None), (17, (0, 0, .07)), (21, (0, 0, .07)), (5, (0, .17, .02))):
        if off is None:
            off = unit(neutral[j] - neutral[j - 1]) * .16
        out.append(pos[..., j, :] + rot(quat[..., j, :], np.asarray(off)))
    return np.stack(out, -2)


def mirror(root, quat):
    """Reflect a motion across the body's midline."""
    root = root * np.array([-1., 1, 1])
    quat = quat[..., twin, :] * np.array([1., -1, -1, 1])
    return root, quat


def heading(quat):
    f = rot(quat[..., 0, :], np.array([0., 0, 1]))
    return np.arctan2(f[..., 0], f[..., 2])


def turn(root, quat, angle):
    """Turn the whole performance about the vertical axis through the origin."""
    q = np.array([0, np.sin(angle / 2), 0, np.cos(angle / 2)])
    return rot(q, root), mul(np.broadcast_to(q, quat.shape), quat)


def lean(yaw=0, pitch=0, roll=0):
    """Pitch leans forward, roll leans to the left, yaw turns to the left. Degrees."""
    return mul(mul(axis([0, 1, 0], yaw), axis([0, 0, 1], -roll)), axis([1, 0, 0], pitch))


def two_bone(neutral, quat, pos, a, goal, pole, base):
    """Bring joint a+2 to goal by bending a and a+1. base is the rotation the limb hangs from."""
    upper, lower = neutral[a + 1] - neutral[a], neutral[a + 2] - neutral[a + 1]
    lu, ll = np.linalg.norm(upper), np.linalg.norm(lower)
    line = goal - pos[a]
    length = np.clip(np.linalg.norm(line), abs(lu - ll) + 1e-3, (lu + ll) * .998)
    line = unit(line)
    pole = pole - line * (pole @ line)
    if np.linalg.norm(pole) < 1e-3:
        pole = np.cross(line, [1., 0, 0])
    pole = unit(pole)
    x = (lu * lu + length * length - ll * ll) / (2 * length)
    knee = line * x + pole * np.sqrt(max(0, lu * lu - x * x))
    quat[a] = mul(between(rot(base, upper), knee), base)
    pos[a + 1] = pos[a] + knee
    shin = line * length - knee
    quat[a + 1] = mul(between(rot(quat[a], lower), shin), quat[a])
    pos[a + 2] = pos[a + 1] + shin


def pose(neutral, pelvis, yaw=0, pitch=0, roll=0, spine=(0, 0, 0), head=(0, 0, 0), lh=None, rh=None,
         lf=None, rf=None, le=None, re=None, lk=None, rk=None, lt=None, rt=None):
    """Build one full-body key.

    pelvis: hips position. spine and head: extra yaw, pitch, roll carried by the back and neck.
    lh, rh: wrist goals in the world. lf, rf: ankle goals. le, re, lk, rk: elbow and knee poles.
    lt, rt: foot yaw, pitch, roll; feet stay level with the hips' heading by default.
    """
    q = np.zeros((22, 4))
    pos = np.zeros((22, 3))
    pos[0] = pelvis
    q[0] = lean(yaw, pitch, roll)

    def place(j):
        pos[j] = pos[parent[j]] + rot(q[parent[j]], neutral[j] - neutral[parent[j]])

    s = np.asarray(spine, float)
    for j, u in ((1, .3), (2, .65), (3, 1.)):
        place(j)
        q[j] = mul(q[0], lean(*(s * u)))
    h = np.asarray(head, float)
    place(4)
    q[4] = mul(q[3], lean(*(h * .45)))
    place(5)
    q[5] = mul(q[3], lean(*h))
    for side, (c, goal, pole) in enumerate(((6, lh, le), (10, rh, re))):
        s = 1 if side == 0 else -1
        place(c)
        q[c] = q[3]
        if goal is None:
            goal = pos[c] + rot(q[3], np.array([s * .26, -.50, .10]))
        goal = np.asarray(goal, float)
        # The collar bone gives a little towards a far reach.
        arm = pos[c] + rot(q[c], neutral[c + 1] - neutral[c])
        reach = unit(goal - arm)
        lift = between(rot(q[c], np.array([s, 0., 0])), unit(rot(q[c], np.array([s, 0., 0])) + reach * .35))
        q[c] = mul(lift, q[c])
        place(c + 1)
        pole = rot(q[3], np.array([s * .5, -.6, -.6])) if pole is None else np.asarray(pole, float)
        two_bone(neutral, q, pos, c + 1, goal, pole, q[c])
        q[c + 3] = q[c + 2]
    for a, goal, pole, tilt, s in ((14, lf, lk, lt, 1), (18, rf, rk, rt, -1)):
        place(a)
        if goal is None:
            goal = np.array([pos[a][0] + s * .02, neutral[a + 2][1] - neutral[a + 3][1] + radius[a + 3], pos[a][2]])
        goal = np.asarray(goal, float)
        facing = lean(yaw)
        pole = rot(mul(facing, axis([0, 0, 1], -s * 6)), np.array([s * .12, 0, 1.])) if pole is None else np.asarray(pole, float)
        two_bone(neutral, q, pos, a, goal, pole, q[0])
        q[a + 2] = facing if tilt is None else lean(yaw + tilt[0], tilt[1], tilt[2])
        q[a + 3] = q[a + 2]
        place(a + 3)
    return np.asarray(pelvis, float), q

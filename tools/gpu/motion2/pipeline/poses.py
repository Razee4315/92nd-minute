"""Building blocks for the clip list: the game's own strides, repeating footwork, and paths over the ground.

A key is dict(t, root, quat, ee): a full pose on the SOMA joints at a time in seconds. `ee` names the
hands or feet that matter most. Everything faces +Z at the start and the player's left is +X.
"""
import json
import os

import numpy as np

from rig import continuous, fk, lean, load_neutral, mul, nlerp, pose, rot, turn, two_bone, unit

here = os.path.dirname(os.path.abspath(__file__))
neutral = load_neutral()
with open(os.path.join(here, "gait.json")) as f:
    _raw = json.load(f)
size = _raw["scale"]                     # the game's body against SOMA's
gaits = {k: dict(seconds=c["seconds"], speed=c["speed"], stance=c.get("stance"), root=np.array(c["root"]),
                 quat=continuous(np.array(c["quat"]).reshape(-1, 22, 4))) for k, c in _raw["clips"].items()}
arms, legs = list(range(6, 14)), list(range(14, 22))


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def stride(name, phase):
    """Pose of one of the game's strides. Phase 0 is the middle of the left foot's contact, .5 the right's."""
    g = gaits[name]
    n = len(g["root"])
    f = (phase % 1) * n
    i = int(f) % n
    j, u = (i + 1) % n, f - int(f)
    return g["root"][i] * (1 - u) + g["root"][j] * u, nlerp(g["quat"][i], g["quat"][j], u)


def solve(root, **p):
    return pose(neutral, pelvis=root, **p)


def styled(root, quat, spine=(0, 0, 0), head=(0, 0, 0), drop=0, lh=None, rh=None, le=None, re=None, toe=0):
    """Change the carriage of a pose and leave the feet where they are.

    spine and head are extra yaw, pitch, roll in the body's own frame. lh and rh are wrist goals
    measured from the hips. drop lowers the hips by metres. toe turns the left boot out, in degrees.
    """
    root, quat = np.array(root, float), np.array(quat, float)
    before = fk(neutral, root, quat)
    root[1] -= drop
    face = lean(np.degrees(np.arctan2(*rot(quat[0], np.array([0, 0, 1.]))[[0, 2]])))
    back = np.concatenate([-face[:3], face[3:]])
    own = lambda ypr, u: mul(mul(face, lean(*(np.asarray(ypr, float) * u))), back)
    for j, u in ((1, .3), (2, .65), (3, 1.)):
        quat[j] = mul(own(spine, u), quat[j])
    for j in arms + [4, 5]:
        quat[j] = mul(own(spine, 1), quat[j])
    quat[4], quat[5] = mul(own(head, .45), quat[4]), mul(own(head, 1), quat[5])
    pos = fk(neutral, root, quat)
    for c, goal, pole, s in ((6, lh, le, 1), (10, rh, re, -1)):
        if goal is None:
            continue
        pole = np.array([s * .5, -.6, -.6]) if pole is None else np.asarray(pole, float)
        two_bone(neutral, quat, pos, c + 1, root + rot(face, np.asarray(goal, float)), rot(face, pole), quat[c].copy())
        quat[c + 3] = quat[c + 2]
    if drop:
        for a in (14, 18):
            hold = quat[a + 2].copy(), quat[a + 3].copy()
            knee = before[a + 1] - (before[a] + before[a + 2]) / 2 + .05 * rot(quat[0], np.array([0, 0, 1.]))
            two_bone(neutral, quat, pos, a, before[a + 2], knee, quat[a].copy())
            quat[a + 2], quat[a + 3] = hold
    if toe:
        quat[16:18] = mul(mul(mul(face, lean(toe)), back), quat[16:18])
    return root, quat


class Steps:
    """Footwork that repeats while the body travels at one constant speed.

    left and right: (middle of the contact as a phase, share of the cycle on the ground). at: where
    each foot stands under the hips at that moment. Whatever is planted stays put in the world.
    """

    def __init__(self, period, vel=(0, 0), left=(0, .55), right=(.5, .55), at=((.15, 0), (-.15, 0)), hips=.88, bob=.012, sway=0,
                 lift=.09, lh=(.36, .06, .36), rh=(-.36, .06, .36), yaw=0, gait=None, rate=1, style=None, **body):
        self.period, self.vel, self.feet, self.at = period, np.array([vel[0], 0, vel[1]], float), (left, right), at
        self.hips, self.bob, self.sway, self.lift, self.hands, self.yaw, self.body = hips, bob, sway, lift, (lh, rh), yaw, body
        self.gait, self.style = gait, style or {}
        if gait:
            g = gaits[gait]
            self.period, self.vel = g["seconds"] / rate, np.array([0, 0, g["speed"] * rate])
            self.feet = tuple((c, float(np.clip(g["stance"][1] - g["stance"][0], .18, .62))) for c in (0, .5))

    def foot(self, side, p):
        (c, duty), (x, z) = self.feet[side], self.at[side]
        spot = lambda k: self.vel * self.period * (c + k) + np.array([x, .079, z])
        k = np.round(p - c)
        u = p - c - k
        if duty >= .999 or abs(u) <= duty / 2:
            return spot(k), (0, 0, 0)
        a, w = (k, (u - duty / 2) / (1 - duty)) if u > 0 else (k - 1, (u + 1 - duty / 2) / (1 - duty))
        out = spot(a) * (1 - ease(w)) + spot(a + 1) * ease(w)
        out[1] += self.lift * np.sin(np.pi * w)
        return out, (0, 32 * np.sin(np.pi * min(1, w * 1.4)) * (1 - w), 0)

    def pose(self, p, wave=None):
        """The whole body at phase p, in the world, starting from the origin at phase 0."""
        at = self.vel * self.period * p
        if self.gait:
            root, quat = stride(self.gait, p)
            more = {k: (v(p) if callable(v) else v) for k, v in self.style.items()}
            root, quat = styled(root, quat, **more)
            return root + at, quat
        lf, lt = self.foot(0, p)
        rf, rt = self.foot(1, p)
        tau = 2 * np.pi
        root = at + np.array([self.sway * np.sin(tau * p), self.hips - self.bob * np.cos(2 * tau * p), 0])
        hand = [None if h is None else root + rot(lean(self.yaw), np.asarray(h(p) if callable(h) else h, float)) for h in self.hands]
        body = {k: (v(p) if callable(v) else v) for k, v in self.body.items()}
        return solve(root, yaw=self.yaw, lh=hand[0], rh=hand[1], lf=lf, rf=rf, lt=lt, rt=rt, **body)


class Route:
    """Where the hips should be, and which way they face, at every moment."""

    def __init__(self, seconds, xz, face):
        self.t = np.arange(int(round(seconds * 120)) + 1) / 120
        self.xz, self.face = xz(self.t), face(self.t)

    def at(self, t):
        t = np.atleast_1d(np.asarray(t, float))
        return np.stack([np.interp(t, self.t, self.xz[:, k]) for k in (0, 1)], -1), np.interp(t, self.t, self.face)


def straight(vel, seconds, yaw=0):
    return Route(seconds, lambda t: t[:, None] * np.asarray(vel, float), lambda t: np.full(len(t), np.radians(yaw)))


def swerve(seconds, plant, v0, v1, angle, before, after, first=0., early=0.):
    """Leave one velocity and take up another. angle is the new direction in degrees, first the old one.

    The old velocity fades from `before` seconds ahead of the plant and the new one has fully grown
    `after` seconds behind it. The body turns a little ahead of the feet when `early` is above 0.
    """
    a, b = np.radians(first), np.radians(angle)
    d0, d1 = np.array([np.sin(a), np.cos(a)]), np.array([np.sin(b), np.cos(b)])

    def path(t):
        out = 1 - ease((t - plant + before) / (before + .06))
        grow = ease((t - plant + .06) / (after + .06))
        v = out[:, None] * v0 * d0 + grow[:, None] * v1 * d1
        return np.concatenate([np.zeros((1, 2)), np.cumsum((v[1:] + v[:-1]) / 240, 0)])
    return path, (lambda t, face=0., width=.3: face + (b - face) * ease((t - plant + early + width) / (2 * width)))


def shift(root, quat, x, z, angle):
    """Turn a pose made at the origin by angle (radians) and stand it at x, z."""
    root, quat = turn(np.asarray(root, float), np.asarray(quat, float), angle)
    return root + np.array([x, 0, z]), quat

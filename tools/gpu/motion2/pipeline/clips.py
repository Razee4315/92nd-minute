"""Pack two: what to make, in order of how often a player sees it.

Three kinds of clip:
  loop  one cycle that repeats without a seam while the body travels at one constant velocity
  pass  begins inside one of the game's strides (or its ready stance) and ends inside another
  act   a single action with a contact, as in pack one

Sided clips are written for the player's left (+X) and generated on both sides. Tier 1 is on screen
almost all the time, tier 4 only at special moments. `phone` marks the small set.
"""
from dataclasses import dataclass, field, replace

import numpy as np

from rig import J, fk
from poses import Route, Steps, gaits, neutral, shift, solve, straight, stride, styled, swerve

LH, RH, LF, RF = "LeftHand", "RightHand", "LeftFoot", "RightFoot"
hands, feet = (LH, RH), (LF, RF)
sin, cos, tau = np.sin, np.cos, 2 * np.pi


@dataclass
class Clip:
    name: str
    kind: str
    group: str
    tier: int
    seconds: float
    keys: list
    contact: float = 0.
    aims: list = field(default_factory=list)
    start: str = "stand"            # stand, run, floor
    end: str = "stand"              # stand, floor, free
    sided: bool = False
    keep: int = 2                   # takes in the full set
    phone: bool = True
    window: float = .25
    event: str = "contact"
    low: tuple = None
    high: tuple = None
    captures: list = field(default_factory=list)
    sim: bool = False               # worth a physics pass
    route: Route = None
    steps: Steps = None             # loops
    marks: dict = field(default_factory=dict)   # other moments worth knowing, seconds or phases
    enter: dict = None              # passes: gait, phase, rate, speed
    leave: dict = None              # passes: gait, rate, speed, heading
    note: str = ""
    prompts: tuple = ()


def mirrored_text(s):
    return s


def key(t, base=None, ee=(), **change):
    p = {**(base or {}), **change}
    root = p.pop("pelvis")
    root, quat = solve(root, **p)
    return dict(t=t, root=root, quat=quat, ee=ee, flat=abs(p.get("roll", 0)) > 55 or abs(p.get("pitch", 0)) > 65)


def moved(p, x=0, z=0):
    out = dict(p)
    for k in ("pelvis", "lh", "rh", "lf", "rf"):
        if k in out:
            a = out[k]
            out[k] = (a[0] + x, a[1], a[2] + z)
    return out


ready = dict(pelvis=(0, .86, 0), pitch=22, spine=(0, 8, 0), head=(0, -22, 0), lh=(.36, .92, .42), rh=(-.36, .92, .42),
             lf=(.24, .079, -.02), rf=(-.24, .079, -.02))
stand = dict(pelvis=(0, .99, 0), pitch=2, lf=(.12, .079, 0), rf=(-.12, .079, 0), lh=(.27, .86, .10), rh=(-.27, .86, .10))


def lying(x, z=0):
    return dict(pelvis=(x, .17, z), roll=88, spine=(0, 12, -4), head=(0, -8, -14), lh=(x + .58, .12, z + .34), rh=(x + .52, .33, z + .36),
                lf=(x - .62, .09, z + .20), rf=(x - .72, .27, z - .08), lk=(.2, 0, 1), rk=(.1, .1, 1), lt=(0, 40, 80), rt=(0, 40, 80))


def hug(x, y, z):
    return dict(lh=(x + .10, y, z), rh=(x - .10, y + .05, z), le=(.6, -.8, -.2), re=(-.6, -.8, -.2))


# ---------------------------------------------------------------------------------------- loops
def loop(name, group, tier, steps, still=False, per=4, **more):
    """Keys every quarter cycle over several cycles. The best closing cycle is cut out afterwards."""
    p = steps.period
    n = 1.45 if still else float(np.clip(round(3.3 / p), 2, 4))
    seconds = round(n * p + .25, 3)
    marks = [k / per for k in range(int(n * per) + 1)]
    keys = []
    for f in marks:
        root, quat = steps.pose(f)
        keys.append(dict(t=.1 + f * p, root=root + steps.vel * .1, quat=quat, ee=feet, flat=False))
    vel = steps.vel[[0, 2]]
    route = None if still and not np.any(vel) else straight(vel, seconds + .1, steps.yaw)
    return Clip(name, "loop", group, tier, seconds, keys, steps=steps, route=route, end="free", event="stride", **more)


def swing(side, x=.30, y=.02, z=.10, far=.20, lag=0):
    """A hand that swings against its own leg, measured from the hips."""
    s = 1 if side == "l" else -1
    return lambda p: (s * x, y + .05 * abs(sin(tau * (p + lag))), z - s * far * sin(tau * (p + lag)))


# The boot opens for a touch with the inside and closes for the outside, only while it swings through.
opened = lambda degrees, at: lambda p: degrees * max(0., cos(tau * (p - at))) ** 3
glove = dict(lh=(.38, .06, .38), rh=(-.38, .06, .38))
low = dict(pitch=22, spine=(0, 8, 0), head=(0, -20, 0))
guard = dict(lh=(.44, .02, .22), rh=(-.44, .06, .26))
side = lambda a, b: ((a, 0), (b, 0))
back = lambda y=0: dict(pitch=14, spine=(0, 6, 0), head=(y, -10, 0))
hip_hands = dict(lh=(.20, .05, -.02), rh=(-.20, .05, -.02), le=(.9, 0, -.6), re=(-.9, 0, -.6))

loops = [
    # Keeper footwork: today one standing pose under a sine wave, and forward strides turned sideways.
    loop("gk_set", "keeper", 1, Steps(2.4, left=(0, 1), right=(.5, 1), at=side(.25, -.25), hips=.85, bob=.015, sway=.05, **low, **glove), still=True,
         captures=["77_03", "76_04"]),
    loop("gk_bounce", "keeper", 1, Steps(.60, left=(0, .56), right=(.5, .56), at=side(.24, -.24), hips=.87, bob=.02, lift=.075, **low, **glove)),
    loop("gk_shuffle", "keeper", 1, Steps(.62, (1.55, 0), (0, .60), (.42, .56), side(.27, -.22), hips=.82, lift=.06, **low, **glove), sided=True,
         captures=["78_29", "78_30", "102_27", "102_28", "78_26", "78_27"]),
    loop("gk_shuffle_fast", "keeper", 1, Steps(.50, (2.9, 0), (0, .44), (.38, .42), side(.30, -.20), hips=.82, lift=.07, roll=6, **low, **glove), sided=True,
         captures=["78_29", "78_30", "102_27", "102_28", "78_28", "102_26"]),
    loop("gk_cross", "keeper", 2, Steps(.60, (3.5, 0), (0, .38), (.5, .38), side(.06, .02), hips=.86, lift=.14, yaw=38, pitch=14, spine=(-14, 6, 0), head=(-26, -12, 0),
                                        lh=(.34, .10, .30), rh=(-.34, .10, .30)), sided=True, captures=["78_28", "102_26", "75_05"]),
    loop("gk_back", "keeper", 1, Steps(.66, (0, -1.9), (0, .58), (.5, .58), side(.19, -.19), hips=.86, lift=.07, **low, **glove),
         captures=["78_24", "78_25", "102_22", "102_23", "76_11", "76_09"]),
    loop("gk_advance", "keeper", 1, Steps(.56, (0, 1.7), (0, .58), (.5, .58), side(.21, -.21), hips=.83, lift=.05, **low, **glove)),
    loop("gk_penalty", "keeper", 3, Steps(1.5, left=(0, .62), right=(.5, .62), at=side(.34, -.34), hips=.84, sway=.16, lift=.07, pitch=16, head=(0, -16, 0),
                                          lh=lambda p: (.62, .42 + .16 * sin(tau * p), .24), rh=lambda p: (-.62, .42 - .16 * sin(tau * p), .24))),
    # Defenders and anyone watching the ball while moving another way.
    loop("side_slow", "move", 1, Steps(.78, (1.25, 0), (0, .64), (.44, .62), side(.22, -.18), hips=.87, lift=.05, pitch=14, head=(0, -12, 0), **guard), sided=True,
         captures=["78_29", "78_30", "102_27", "102_28", "111_26", "113_17", "113_18", "41_02", "41_03"]),
    loop("side_fast", "move", 1, Steps(.52, (2.9, 0), (0, .44), (.38, .42), side(.27, -.18), hips=.85, lift=.07, roll=5, pitch=15, head=(0, -14, 0), **guard), sided=True,
         captures=["78_29", "78_30", "102_27", "102_28", "78_28", "102_26"]),
    loop("side_run", "move", 1, Steps(.62, (4.0, 0), (0, .36), (.5, .36), side(.05, .03), hips=.88, lift=.18, yaw=48, pitch=13, spine=(-18, 4, 0), head=(-34, -6, 0),
                                      lh=swing("l", z=.14), rh=swing("r", z=.14)), sided=True, captures=["75_05", "78_28", "102_26", "09_12"]),
    loop("jockey", "move", 1, Steps(.70, (.95, -1.25), (0, .60), (.46, .58), ((.22, .05), (-.18, -.10)), hips=.84, lift=.05, yaw=-16, pitch=17, spine=(8, 6, 0),
                                    head=(10, -14, 0), **guard), sided=True, captures=["78_24", "78_25", "78_28", "102_22", "102_26"]),
    loop("jockey_set", "move", 1, Steps(.62, left=(0, .60), right=(.5, .60), at=((.24, .10), (-.24, -.12)), hips=.83, lift=.065, yaw=-14, pitch=17, head=(12, -14, 0), **guard),
         sided=True, captures=["78_24", "102_22", "77_03"]),
    loop("back_walk", "move", 1, Steps(1.06, (0, -1.1), (0, .62), (.5, .62), side(.11, -.11), hips=.95, lift=.06, pitch=4, head=(0, -4, 0),
                                       lh=swing("l", y=-.10, z=.04, far=.13, lag=.5), rh=swing("r", y=-.10, z=.04, far=.13, lag=.5)),
         captures=["111_01", "113_01", "76_09", "40_02", "41_04"]),
    loop("back_jog", "move", 1, Steps(.62, (0, -2.7), (0, .46), (.5, .46), side(.13, -.13), hips=.89, lift=.12, **back(),
                                      lh=swing("l", y=.12, z=.16, far=.14, lag=.5), rh=swing("r", y=.12, z=.16, far=.14, lag=.5)),
         captures=["78_24", "78_25", "102_22", "102_23", "76_11"]),
    # Running with a job to do. Legs start from the game's own strides.
    loop("walk_scan", "move", 1, Steps(1, gait="walk_a", style=dict(spine=(16, 0, 0), head=(46, 2, 0))), sided=True, keep=1),
    loop("jog_scan", "move", 1, Steps(1, gait="jog_a", style=dict(spine=(18, 0, 0), head=(52, 2, 0))), sided=True, captures=["77_10", "77_11"]),
    loop("run_scan", "move", 1, Steps(1, gait="run_a", rate=1.12, style=dict(spine=(16, 0, 0), head=(48, 0, 0))), sided=True, keep=1),
    loop("jog_tired", "move", 1, Steps(1, gait="jog_a", rate=.90, style=dict(spine=(0, 14, 0), head=(0, 14, 0), drop=.02,
         lh=lambda p: (.29, -.04, .05 - .13 * sin(tau * p)), rh=lambda p: (-.29, -.04, .05 + .13 * sin(tau * p)))), captures=["104_01", "104_04"]),
    loop("walk_tired", "move", 1, Steps(1, gait="walk_b", rate=.92, style=dict(spine=(0, 10, 0), head=(0, 18, 0)))),
    loop("walk_hips", "move", 1, Steps(1, gait="walk_a", style=dict(head=(0, 6, 0), **hip_hands))),
    loop("run_shoulder", "ball", 2, Steps(1, gait="run_a", rate=1.18, style=dict(spine=(0, 8, 13), head=(10, -4, -8), drop=.02, lh=(.40, .06, .02), rh=(-.42, .14, .22))),
         sided=True),
    loop("shield_back", "ball", 2, Steps(.86, (0, -.85), (0, .62), (.5, .62), side(.27, -.27), hips=.79, lift=.05, pitch=22, spine=(0, 6, 0), head=(20, -8, 0),
                                         lh=(.68, .20, -.12), rh=(-.60, .18, .04)), sided=True),
    loop("shield_hold", "ball", 2, Steps(.94, left=(0, .66), right=(.5, .66), at=((.30, .08), (-.30, -.10)), hips=.78, sway=.04, lift=.04, pitch=22, head=(24, -8, 0),
                                         lh=(.68, .20, -.12), rh=(-.60, .18, .04)), sided=True),
    # The ball at his feet: one stride, one touch by the leg on the clip's side.
    loop("drib_walk", "ball", 1, Steps(.94, (0, 1.35), (0, .58), (.5, .58), side(.12, -.12), hips=.91, lift=.08, pitch=12, spine=(0, 6, 0), head=(0, 18, 0),
                                       lh=(.36, .04, .16), rh=(-.36, .04, .16)), sided=True, marks=dict(touch=.72)),
    loop("drib_jog_in", "ball", 1, Steps(1, gait="jog_a", style=dict(spine=(0, 10, 0), head=(0, 16, 0), drop=.03, lh=(.40, .10, .12), rh=(-.38, .10, .20), toe=opened(48, .80))),
         sided=True, marks=dict(touch=.80)),
    loop("drib_jog_out", "ball", 1, Steps(1, gait="jog_b", rate=1.08, style=dict(spine=(-6, 10, 0), head=(4, 16, 0), drop=.03, lh=(.42, .10, .14), rh=(-.38, .10, .18), toe=opened(-30, .78))),
         sided=True, marks=dict(touch=.78)),
    loop("drib_run", "ball", 1, Steps(1, gait="run_a", rate=1.12, style=dict(spine=(0, 9, 0), head=(0, 12, 0), drop=.02, toe=opened(-24, .78))), sided=True, marks=dict(touch=.78)),
    loop("drib_sprint", "ball", 1, Steps(1, gait="sprint_b", rate=1.04, style=dict(spine=(0, 6, 0), head=(0, 10, 0))), sided=True, marks=dict(touch=.78)),
    # Standing about: two loops for twenty-two players now.
    loop("idle_shift", "idle", 1, Steps(4.0, left=(0, 1), right=(.5, 1), at=((.15, .03), (-.15, -.04)), hips=.975, bob=.004, sway=.07, pitch=3, head=lambda p: (22 * sin(tau * p), 0, 0),
                                        lh=(.27, -.13, .06), rh=(-.27, -.13, .06)), still=True, captures=["82_08", "111_28", "113_21", "77_02", "40_10", "40_11"]),
    loop("idle_hips", "idle", 1, Steps(4.2, left=(0, 1), right=(.5, 1), at=((.16, .04), (-.17, -.03)), hips=.97, bob=.004, sway=-.05, pitch=1,
                                       head=lambda p: (-18 * sin(tau * p), 2, 0), **hip_hands), still=True),
    loop("idle_bounce", "idle", 2, Steps(.52, left=(0, .5), right=(.5, .5), at=side(.13, -.13), hips=.955, lift=.07, pitch=5, head=(0, -4, 0), lh=(.30, .06, .16), rh=(-.30, .06, .16)),
         captures=["49_02", "49_03"]),
    loop("warm_knees", "idle", 4, Steps(.68, left=(0, .42), right=(.5, .42), at=side(.11, -.11), hips=.97, lift=.36, pitch=3, lh=swing("l", y=.14, z=.18, far=.16, lag=.25),
                                        rh=swing("r", y=.14, z=.18, far=.16, lag=.25)), keep=1),
    # Moments.
    loop("applaud_walk", "moment", 3, Steps(1, gait="walk_a", style=dict(head=(18, -10, 0), lh=lambda p: (.07 + .10 * (1 + cos(2 * tau * p)) / 2, .74, .28),
         rh=lambda p: (-.07 - .10 * (1 + cos(2 * tau * p)) / 2, .74, .28), le=(1, -.2, .2), re=(-1, -.2, .2))), keep=1),
    loop("walkout", "moment", 4, Steps(1, gait="walk_b", rate=1.12, style=dict(spine=(0, -4, 0), head=(0, -4, 0))), keep=1),
    loop("group_jump", "moment", 3, Steps(.60, left=(0, .48), right=(.04, .48), at=side(.14, -.14), hips=.93, bob=-.07, lift=.16, pitch=8, head=(0, -6, 0),
                                          lh=(.60, .46, .10), rh=(-.60, .46, .10)), keep=1),
    loop("hug_hold", "moment", 3, Steps(1.9, left=(0, 1), right=(.5, 1), at=((.17, .08), (-.17, -.06)), hips=.94, sway=.05, pitch=11, spine=(0, 8, 0), head=(16, 6, 0),
                                        lh=(.16, .48, .40), rh=(-.10, .30, .42), le=(1, 0, 0), re=(-1, 0, 0)), still=True, keep=1),
    loop("limp", "moment", 3, Steps(1.10, (0, .85), (0, .68), (.5, .40), side(.12, -.12), hips=.95, lift=.04, pitch=9, roll=3, head=(0, 12, 0), lh=(.28, -.08, .10), rh=(-.20, -.12, .16)),
         sided=True, keep=1, captures=["77_19", "77_20", "77_22", "77_23", "77_24"]),
]


# --------------------------------------------------------------------------------------- passes
speeds = dict(ready=("ready", 1.), walk=("walk_a", 1.), jog=("jog_a", 1.), run=("run_a", 1.12), sprint=("sprint_b", 1.06))


def reference(end, seconds, route, frames):
    """Exact poses of the stride a pass begins or ends in, at the given frames of the clip."""
    g = gaits[end["gait"]]
    out = []
    for f in frames:
        t = f / 30
        anchor = 0. if end["at"] == 0 else seconds
        p = end["phase"] + (t - anchor) * end["rate"] / g["seconds"]
        if not end["speed"]:
            p = .1 + t * .1
        root, quat = stride(end["gait"], p)
        (xz,), (face,) = route.at(anchor)
        a = np.radians(end["heading"])
        xz = xz + end["speed"] * (t - anchor) * np.array([sin(a), cos(a)])
        if not end["speed"]:
            root = root * np.array([0, 1, 0])
        out.append((f, *shift(root, quat, *xz, a)))
    return out


def planted(route, t, foot, d0, d1, v0, v1, deep, across):
    """Weight on one boot, leaning into the new direction. This is the pose that sells a turn."""
    (xz,), (face,) = route.at(t)
    push = d1 * max(v1, .8) - d0 * v0
    push = push / max(1e-6, np.linalg.norm(push))
    ahead, left = np.array([sin(face), cos(face)]), np.array([cos(face), -sin(face)])
    s = 1 if foot == "l" else -1
    reach = (.20 if across else .30) + .24 * deep
    down = xz - push * reach + left * s * (.02 if across else .08)
    free = xz + push * .10 - left * s * (.02 if across else .10) - d0 * .12
    tilt = 9 + 17 * deep
    hips = .90 - .15 * deep
    a, b = ("lf", "rf") if foot == "l" else ("rf", "lf")
    hand = lambda side_, out, up_, z: tuple(np.array([xz[0], hips + up_, xz[1]]) + np.array([left[0], 0, left[1]]) * side_ * out + np.array([ahead[0], 0, ahead[1]]) * z)
    p = dict(pelvis=(xz[0], hips, xz[1]), yaw=np.degrees(face), pitch=float(tilt * (push @ ahead)) + 9, roll=float(tilt * (push @ left)),
             head=(float(np.degrees(np.arctan2(d1 @ left, max(d1 @ ahead, .05))) * .35), -4, -float(tilt * (push @ left)) * .5),
             lh=hand(1, .42, .14, .16 if s < 0 else -.05), rh=hand(-1, .42, .14, .16 if s > 0 else -.05))
    p[a], p[b] = (down[0], .079, down[1]), (free[0], .22 + .08 * deep, free[1])
    p["rt" if foot == "l" else "lt"] = (0, 30, 0)
    return key(t, ee=(LF if foot == "l" else RF,), **p)


def passing(name, tier, gin, gout, angle, plant, tail, foot, before, after, deep, across=False, first=0., face0=0., early=.05, width=.26, group="move", **more):
    """One change of pace or direction. foot is the boot that takes the weight at `plant` seconds."""
    (a, ra), (b, rb) = speeds[gin], speeds[gout]
    v0, v1 = gaits[a]["speed"] * ra, gaits[b]["speed"] * rb
    seconds = round((plant + tail) * 30) / 30
    path, turned = swerve(seconds, plant, v0, v1, angle, before, after, first, early)
    route = Route(seconds, path, lambda t: turned(t, np.radians(face0), width))
    middle = 0. if foot == "l" else .5
    enter = dict(gait=a, rate=ra, speed=v0, heading=first, at=0, phase=float((middle - plant * ra / gaits[a]["seconds"]) % 1) if v0 else 0.)
    leave = dict(gait=b, rate=rb, speed=v1, heading=angle, at=1, phase=0.)
    r0, r1 = np.radians(first), np.radians(angle)
    mid = planted(route, plant, foot, np.array([sin(r0), cos(r0)]), np.array([sin(r1), cos(r1)]), v0, v1, deep, across)
    return Clip(name, "pass", group, tier, seconds, [mid], contact=plant, start="run" if v0 else "stand", end="free", route=route, enter=enter, leave=leave,
                event="plant", window=.12, **more)


# Turns are written to the left. The outside boot is the right one; `in` turns push off the left, across the body.
jogs, runs = ["16_41", "16_42", "16_43", "16_44"], ["16_51", "16_52", "16_53", "16_54"]
tight = ["78_01", "78_04", "78_05", "78_35", "102_33", "78_09", "78_10", "102_08"]
passes = [
    passing("turn_45_jog", 1, "jog", "jog", 45, .42, .42, "r", .20, .22, .25, sided=True, captures=["16_37", "16_38", "16_39", "16_40"]),
    passing("turn_45_jog_in", 1, "jog", "jog", 45, .42, .42, "l", .20, .22, .20, True, sided=True, keep=1, captures=["16_37", "16_38", "16_39", "16_40"]),
    passing("turn_90_jog", 1, "jog", "jog", 90, .46, .50, "r", .30, .32, .50, sided=True, captures=jogs + tight),
    passing("turn_90_jog_in", 1, "jog", "jog", 90, .46, .50, "l", .30, .32, .40, True, sided=True, captures=jogs + tight),
    passing("turn_135_jog", 1, "jog", "jog", 135, .52, .62, "r", .40, .46, .65, sided=True, captures=tight, width=.30),
    passing("turn_135_jog_in", 1, "jog", "jog", 135, .52, .62, "l", .40, .46, .55, True, sided=True, keep=1, width=.30),
    passing("turn_180_jog", 1, "jog", "jog", 180, .58, .72, "r", .48, .54, .75, sided=True, captures=tight, width=.34),
    passing("turn_180_jog_in", 1, "jog", "jog", 180, .58, .72, "l", .48, .54, .65, True, sided=True, keep=1, width=.34),
    passing("turn_45_sprint", 1, "sprint", "sprint", 45, .42, .42, "r", .22, .26, .45, sided=True, captures=["16_48", "16_49", "16_50", "78_03"]),
    passing("turn_45_sprint_in", 1, "sprint", "sprint", 45, .42, .42, "l", .22, .26, .35, True, sided=True, keep=1, captures=["16_48", "16_49", "16_50"]),
    passing("turn_90_sprint", 1, "sprint", "sprint", 90, .62, .72, "r", .46, .56, .80, sided=True, captures=runs + tight),
    passing("turn_90_sprint_in", 1, "sprint", "sprint", 90, .62, .72, "l", .46, .56, .70, True, sided=True, keep=1, captures=runs + tight),
    passing("turn_135_sprint", 1, "sprint", "sprint", 135, .76, .92, "r", .62, .74, .95, sided=True, captures=tight, width=.32),
    passing("turn_135_sprint_in", 1, "sprint", "sprint", 135, .76, .92, "l", .62, .74, .85, True, sided=True, keep=1, width=.32),
    passing("turn_180_sprint", 1, "sprint", "sprint", 180, .92, 1.05, "r", .78, .86, 1.0, sided=True, captures=tight, width=.36),
    passing("turn_180_sprint_in", 1, "sprint", "sprint", 180, .92, 1.05, "l", .78, .86, .90, True, sided=True, keep=1, width=.36),
    passing("start_jog", 1, "ready", "jog", 0, .24, .62, "r", .10, .44, .30, sided=True, captures=["104_06", "104_08", "127_04"]),
    passing("start_sprint", 1, "ready", "sprint", 0, .22, .95, "r", .10, .74, .75, sided=True, captures=["104_53", "104_54", "104_55", "78_32", "102_30"]),
    passing("start_side", 1, "ready", "sprint", 90, .26, .95, "r", .10, .74, .75, sided=True, captures=["78_33", "78_34", "78_32"]),
    passing("start_back", 1, "ready", "sprint", 180, .34, 1.0, "r", .10, .76, .80, sided=True, width=.32),
    passing("stop_jog", 1, "jog", "ready", 0, .52, .55, "l", .44, .08, .45, sided=True, captures=["104_09", "104_10", "16_33", "16_34"]),
    passing("stop_run", 1, "run", "ready", 0, .66, .62, "l", .58, .10, .75, sided=True, captures=["16_08", "16_57", "104_56", "104_57", "78_25", "102_23"]),
    passing("stop_sprint", 1, "sprint", "ready", 0, .86, .72, "l", .78, .12, 1.0, sided=True, captures=["104_56", "104_57", "16_57"]),
    passing("walk_jog", 2, "walk", "jog", 0, .40, .60, "l", .20, .46, .25, sided=True, keep=1, captures=["127_04", "104_06"]),
    passing("face_90", 2, "ready", "ready", 90, .36, .52, "r", .10, .10, .15, sided=True, captures=["69_16", "69_17", "69_18", "76_10"]),
    passing("face_180", 2, "ready", "ready", 180, .44, .66, "r", .10, .10, .25, sided=True, captures=["69_16", "69_17", "69_18", "76_10"], width=.36),
    # Beaten defender: running back while facing play, then round and after him.
    passing("drop_turn", 1, "jog", "sprint", 0, .50, .92, "r", .24, .62, .55, sided=True, first=0., face0=-150, early=-.02, width=.34),
]
# He faces away from his own travel at first, so the stride there runs backwards: no exact pose to borrow.
passes[-1] = replace(passes[-1], enter={**passes[-1].enter, "gait": "back_jog", "loop": True, "heading": 0., "face": -150.})


# ----------------------------------------------------------------------------------------- acts
def act(name, group, tier, seconds, contact, keys, aims, **more):
    return Clip(name, "act", group, tier, seconds, keys, contact=contact, aims=aims, **more)


def running(gait, phase, rate=1., x=0, z=0, **style):
    root, quat = stride(gait, phase)
    if style:
        root, quat = styled(root, quat, **style)
    return dict(t=0, root=root + np.array([x, 0, z]), quat=quat, ee=(), flat=False)


def along(clip, speed=0):
    """A smooth path through the hips of the keys, going on at `speed` after the last one."""
    from scipy.interpolate import PchipInterpolator
    t, xz = [k["t"] for k in clip.keys], [k["root"][[0, 2]] for k in clip.keys]
    more = clip.seconds + .3
    line = PchipInterpolator(t + [more], xz + [xz[-1] + np.array([0, speed * (more - t[-1])])])
    return replace(clip, route=Route(clip.seconds, line, lambda t: np.zeros(len(t))))


tucked = dict(lk=(.6, .1, 1), rk=(.4, .5, 1), lt=(0, 30, 50), rt=(0, 40, 50))
flying = dict(lk=(.3, .2, 1), rk=(.3, .6, 1), lt=(0, 40, 60), rt=(0, 40, 60))
downed = dict(start="run", end="floor", sim=True)
dive = dict(end="floor", sided=True, sim=True)

keeper = [
    act("gk_split", "keeper", 1, 1.0, .36, [
        key(0, ready, pelvis=(0, .90, 0), pitch=16),
        key(.20, ready, pelvis=(0, .97, .05), pitch=14, lf=(.19, .16, .03), rf=(-.19, .16, .03), lt=(0, 22, 0), rt=(0, 22, 0), lh=(.40, .98, .40), rh=(-.40, .98, .40)),
        key(.36, ready, ee=feet, pelvis=(0, .80, .10), pitch=26, lf=(.31, .079, .08), rf=(-.31, .079, .08), lh=(.40, .88, .52), rh=(-.40, .88, .52)),
        key(.85, moved(ready, 0, .10)),
    ], [("Hips", (None, .80, None), .06)], event="land", end="free", keep=3, note="the small hop as the striker shoots; reacting starts here"),
    act("gk_collapse", "keeper", 1, 1.6, .40, [
        key(0, ready),
        key(.40, ee=hands, pelvis=(.26, .40, .04), roll=60, spine=(0, 10, 8), head=(0, -6, -18), lh=(.84, .14, .36), rh=(.74, .31, .36), lf=(-.18, .10, .22), rf=(-.36, .10, -.12), **tucked),
        key(.85, lying(.46)),
    ], [("hands", (.79, .22, .36), .20), ("Hips", (.26, .40, None), .22)], low=(.55, .32), **dive),
    act("gk_far_low", "keeper", 2, 2.3, .82, [
        key(0, ready),
        key(.34, pelvis=(.44, .78, .06), roll=20, pitch=20, head=(0, -16, -8), lh=(.84, .82, .44), rh=(.24, .86, .46), lf=(.70, .079, .08), rf=(-.12, .13, -.04), rt=(0, 34, 0)),
        key(.82, ee=hands, pelvis=(1.62, .36, .08), roll=80, spine=(0, 4, 6), head=(0, -6, -18), lh=(2.48, .17, .30), rh=(2.40, .34, .30), lf=(.86, .24, .02), rf=(.78, .46, -.08), **flying),
        key(1.30, lying(2.05)),
    ], [("hands", (2.44, .25, .30), .26), ("Hips", (1.62, .36, None), .28)], low=(1.05, .32), captures=["127_23", "127_24", "128_10", "128_11"], **dive),
    act("gk_far_mid", "keeper", 2, 2.4, .84, [
        key(0, ready),
        key(.36, pelvis=(.48, .76, .06), roll=24, pitch=16, head=(0, -14, -10), lh=(.92, 1.0, .44), rh=(.36, .96, .48), lf=(.74, .079, .08), rf=(-.10, .13, -.04), rt=(0, 34, 0)),
        key(.84, ee=hands, pelvis=(1.60, .92, .08), roll=80, spine=(0, 2, 6), head=(0, -6, -18), lh=(2.46, 1.06, .30), rh=(2.40, 1.22, .30), lf=(.84, .66, .02), rf=(.78, .98, -.08), **flying),
        key(1.42, lying(2.30)),
    ], [("hands", (2.43, 1.14, .30), .28), ("Hips", (1.60, .92, None), .28)], low=(1.25, .32), captures=["127_23", "127_24", "128_10", "128_11"], **dive),
    act("gk_tip_post", "keeper", 2, 2.2, .74, [
        key(0, ready),
        key(.32, pelvis=(.36, .74, .05), roll=26, pitch=18, head=(0, -12, -10), lh=(.80, .72, .42), rh=(.18, .92, .46), lf=(.54, .079, .06), rf=(-.20, .11, -.04), rt=(0, 34, 0)),
        key(.74, ee=(LH,), pelvis=(1.34, .44, .02), roll=78, spine=(0, -4, 10), head=(0, -8, -20), lh=(2.24, .30, .16), rh=(1.62, .66, .40), lf=(.58, .30, -.02), rf=(.52, .54, -.10), **flying),
        key(1.24, lying(1.80, -.05)),
    ], [("LeftHand", (2.24, .30, .16), .24), ("Hips", (1.34, .44, None), .26)], event="touch", low=(1.05, .32), **dive),
    act("gk_top_corner", "keeper", 2, 2.6, .82, [
        key(0, ready),
        key(.40, pelvis=(.44, .74, .05), roll=18, pitch=14, head=(0, -26, -6), lh=(.78, 1.0, .42), rh=(.20, 1.04, .44), lf=(.62, .079, .06), rf=(-.16, .11, -.04), rt=(0, 34, 0)),
        key(.82, ee=(RH,), pelvis=(1.20, 1.32, .04), roll=54, spine=(0, -8, 8), head=(0, -18, -8), lh=(1.60, 1.22, .42), rh=(1.96, 2.08, .16), lf=(.70, .60, -.06), rf=(.36, .92, -.14), **flying),
        key(1.52, lying(2.0)),
    ], [("RightHand", (1.96, 2.08, .16), .28), ("Hips", (1.20, 1.32, None), .26)], event="touch", low=(1.35, .32), high=(.5, 1.15), **dive),
    act("gk_tip_over", "keeper", 2, 2.0, .74, [
        key(0, ready),
        key(.38, pelvis=(0, .74, -.06), pitch=20, head=(0, -34, 0), lh=(.40, .82, .20), rh=(-.38, .80, .16), lf=(.18, .079, .10), rf=(-.18, .10, -.26), rt=(0, 34, 0)),
        key(.74, ee=(RH,), pelvis=(0, 1.36, -.22), pitch=-12, spine=(0, -10, -6), head=(0, -30, 0), lh=(.46, 1.70, .06), rh=(-.16, 2.36, -.18), lf=(.12, .56, .02), rf=(-.12, .46, -.36),
            lt=(0, 40, 0), rt=(0, 50, 0)),
        key(1.42, moved(stand, 0, -.55), pelvis=(0, .86, -.52), pitch=14),
    ], [("RightHand", (-.16, 2.36, -.18), .20), ("Hips", (None, 1.36, None), .16)], event="touch", high=(.45, 1.18), end="free", sim=True, captures=["13_10", "14_07"]),
    act("gk_smother", "keeper", 2, 2.0, .86, [
        running("jog_a", .1),
        key(.42, pelvis=(.08, .66, 1.08), pitch=30, roll=8, head=(0, -26, 0), lh=(.62, .56, 1.50), rh=(-.44, .56, 1.48), lf=(.22, .079, 1.28), rf=(-.22, .11, .74), rt=(0, 40, 0)),
        key(.86, ee=hands, pelvis=(.34, .30, 1.82), roll=66, yaw=-8, spine=(0, 14, 6), head=(0, -10, -18), lh=(.94, .13, 2.24), rh=(.82, .32, 2.26), lf=(-.24, .10, 2.06), rf=(-.40, .24, 1.62), **tucked),
        key(1.30, lying(.52, 2.02)),
    ], [("hands", (.88, .22, 2.25), .24), ("Hips", (None, .30, None), .12)], low=(.95, .32), sided=True, **downed),
    act("gk_spread", "keeper", 2, 1.6, .46, [
        key(0, ready, pelvis=(0, .82, 0)),
        key(.46, ee=hands + feet, pelvis=(0, .58, .34), pitch=14, head=(0, -10, 0), lh=(.80, .64, .56), rh=(-.80, .64, .56), lf=(.64, .10, .52), rf=(-.40, .10, .02),
            lk=(.6, .3, 1), rk=(-.4, -.3, 1), lt=(20, -10, 0), rt=(0, 45, 0)),
        key(1.20, moved(ready, .05, .36)),
    ], [("hands", (0, .64, .56), .20), ("Hips", (None, .58, None), .12)], event="block", sided=True, end="free", low=(.3, .70), sim=True),
    act("gk_foot_save", "keeper", 2, 1.3, .32, [
        key(0, ready),
        key(.32, ee=(LF,), pelvis=(.10, .76, .06), roll=-10, pitch=20, head=(0, -4, 6), lh=(.58, .66, .40), rh=(-.42, .96, .30), lf=(.84, .16, .34), rf=(-.18, .079, -.02), lt=(36, -14, 0)),
        key(.95, ready),
    ], [("LeftFoot", (.84, .16, .34), .16)], event="block", sided=True, end="free"),
    act("gk_punch_two", "keeper", 3, 1.8, .68, [
        key(0, ready),
        key(.34, pelvis=(0, .74, .12), pitch=24, head=(0, -38, 0), lh=(.26, 1.10, .46), rh=(-.26, 1.10, .46), lf=(.14, .079, .34), rf=(-.16, .11, -.14), rt=(0, 36, 0)),
        key(.68, ee=hands, pelvis=(0, 1.30, .42), pitch=8, head=(0, -28, 0), lh=(.09, 2.02, .86), rh=(-.09, 2.02, .86), lf=(.12, .50, .46), rf=(-.12, .36, .10), lk=(.1, 0, 1), rt=(0, 45, 0)),
        key(1.34, moved(stand, 0, .78), pelvis=(0, .88, .74), pitch=14),
    ], [("hands", (0, 2.02, .86), .20)], event="punch", high=(.4, 1.12), end="free", sim=True, captures=["13_10", "49_02"]),
    act("gk_punch_one", "keeper", 3, 1.8, .68, [
        key(0, ready),
        key(.34, pelvis=(.12, .74, .08), pitch=20, roll=6, head=(10, -36, 0), lh=(.42, 1.14, .24), rh=(-.30, 1.02, .42), lf=(.30, .079, .24), rf=(-.14, .11, -.14), rt=(0, 36, 0)),
        key(.68, ee=(LH,), pelvis=(.36, 1.32, .26), pitch=4, roll=12, head=(8, -28, -4), lh=(.72, 2.24, .54), rh=(-.02, 1.52, .56), lf=(.40, .50, .20), rf=(.16, .38, -.10), lt=(0, 40, 0), rt=(0, 48, 0)),
        key(1.36, moved(stand, .60, .42), pelvis=(.58, .88, .40), pitch=14),
    ], [("LeftHand", (.72, 2.24, .54), .20)], event="punch", high=(.4, 1.14), end="free", sided=True, sim=True, keep=1),
    act("gk_catch_side", "keeper", 1, 1.7, .56, [
        key(0, ready),
        key(.56, ee=hands, pelvis=(.52, .86, .06), roll=10, pitch=12, head=(8, -4, -6), lh=(.90, 1.20, .48), rh=(.68, 1.22, .52), lf=(.78, .079, .08), rf=(.14, .10, -.02), rt=(0, 26, 0)),
        key(1.15, moved(stand, .62, .04), pelvis=(.60, .93, .06), pitch=8, **hug(.60, 1.24, .32)),
    ], [("hands", (.79, 1.21, .50), .16)], sided=True, end="stand", captures=["143_20", "33_01", "34_01", "33_02", "34_02"]),
    act("gk_drop_catch", "keeper", 1, 1.8, .54, [
        key(0, ready),
        key(.54, ee=hands, pelvis=(0, .55, .14), pitch=44, spine=(0, 22, 0), head=(0, -34, 0), lh=(.12, .30, .60), rh=(-.12, .30, .60), lf=(.20, .165, -.22), rf=(-.22, .079, .24),
            lk=(.2, -.7, .7), rk=(-.3, .1, 1), lt=(0, 62, 0)),
        key(1.05, ee=hands, pelvis=(0, .52, .22), pitch=52, spine=(0, 20, 0), head=(0, -36, 0), lf=(.20, .165, -.16), rf=(-.22, .079, .28), lk=(.2, -.7, .7), lt=(0, 62, 0),
            lh=(.11, .56, .56), rh=(-.11, .60, .56)),
    ], [("hands", (0, .30, .60), .16), ("Hips", (None, .55, None), .10)], end="free", low=(.4, .66), sim=True, note="knee-high shots at the body, taken on one knee"),
    act("gk_dive_moving", "keeper", 2, 2.3, .82, [
        key(0, ready, pelvis=(0, .82, 0), roll=6),
        key(.40, pelvis=(.92, .74, .05), roll=24, pitch=18, head=(0, -12, -10), lh=(1.38, .92, .44), rh=(.80, .94, .46), lf=(1.14, .079, .06), rf=(.44, .12, -.04), rt=(0, 34, 0)),
        key(.82, ee=hands, pelvis=(1.98, .66, .08), roll=78, spine=(0, 4, 8), head=(0, -6, -20), lh=(2.82, .66, .30), rh=(2.74, .83, .30), lf=(1.24, .42, .02), rf=(1.18, .72, -.08), **flying),
        key(1.36, lying(2.52)),
    ], [("hands", (2.78, .74, .30), .28), ("Hips", (1.98, .66, None), .28)], low=(1.15, .32), note="starts already shuffling at about 2.2 m/s", **dive),
    act("gk_second_save", "keeper", 2, 2.2, 1.12, [
        key(0, lying(0)),
        key(.52, pelvis=(-.16, .50, .06), pitch=34, roll=6, head=(0, -30, 0), lh=(.28, .34, .46), rh=(-.52, .50, .44), lf=(.02, .10, -.24), rf=(-.46, .079, .20), lk=(.3, -.6, .8), rk=(-.3, .2, 1), lt=(0, 58, 0)),
        key(1.12, ee=hands, pelvis=(-1.00, .34, .10), roll=-72, spine=(0, 8, -8), head=(0, -6, 20), lh=(-1.66, .33, .36), rh=(-1.76, .15, .36), lf=(-.18, .32, -.05), rf=(-.38, .10, .08),
            lk=(-.4, .5, 1), rk=(-.6, .1, 1), lt=(0, 40, -50), rt=(0, 30, -50)),
    ], [("hands", (-1.71, .24, .36), .28), ("Hips", (None, .34, None), .14)], start="floor", end="floor", sided=True, low=(1.3, .34), sim=True, window=.3,
        note="down on his left, up and across to the right"),
    act("gk_up_quick", "keeper", 1, 1.4, .92, [
        key(0, lying(0)),
        key(.44, pelvis=(-.12, .46, .08), roll=24, pitch=36, head=(0, -32, -6), lh=(.36, .06, .40), rh=(-.16, .56, .50), lf=(-.18, .10, -.10), rf=(-.44, .079, .32), lk=(.4, -.6, .8), rk=(-.3, .3, 1), lt=(0, 55, 0)),
        key(.92, moved(ready, -.14, .20)),
    ], [("Hips", (None, .86, None), .08)], start="floor", end="free", sided=True, event="upright", window=.25, sim=True, captures=["140_03", "140_04", "77_16", "77_17", "111_06"]),
    act("gk_penalty_hop", "keeper", 3, 2.4, 1.10, [
        key(0, stand),
        key(.55, pelvis=(0, .86, 0), pitch=14, head=(0, -14, 0), lh=(.07, 1.20, .42), rh=(-.07, 1.20, .42), lf=(.22, .079, 0), rf=(-.22, .079, 0), ee=hands),
        key(1.10, ee=hands, pelvis=(0, 1.08, 0), pitch=2, head=(0, -10, 0), lh=(.52, 1.96, .12), rh=(-.52, 1.96, .12), lf=(.22, .20, 0), rf=(-.22, .20, 0), lt=(0, 35, 0), rt=(0, 35, 0)),
        key(1.75, ready),
    ], [("hands", (0, 1.96, .12), .20)], event="beat", window=.4, end="free", keep=1, note="claps, then touches up at the bar"),
    act("gk_direct", "keeper", 3, 2.2, .80, [
        key(0, ready, pelvis=(0, .93, 0), pitch=8),
        key(.80, ee=(LH,), pelvis=(.03, .95, .02), pitch=6, yaw=14, head=(26, -4, 0), lh=(.78, 1.46, .34), rh=(-.36, 1.04, .30), lf=(.20, .079, .06), rf=(-.18, .079, -.04)),
        key(1.30, ee=(LH,), pelvis=(.02, .94, .02), pitch=7, yaw=8, head=(16, -4, 0), lh=(.62, 1.24, .44), rh=(-.36, 1.04, .30), lf=(.20, .079, .06), rf=(-.18, .079, -.04)),
    ], [("LeftHand", (.78, 1.46, .34), .20)], sided=True, end="free", event="beat", window=.5, keep=1, captures=["13_27", "13_28", "14_24"]),
    act("gk_beaten", "keeper", 3, 2.6, 1.30, [
        key(0, lying(0)),
        key(1.30, ee=(), pelvis=(-.10, .50, .10), pitch=40, roll=6, spine=(0, 18, 0), head=(0, 24, 0), lh=(.24, .10, .56), rh=(-.38, .10, .54), lf=(.02, .085, -.36), rf=(-.24, .085, -.34),
            lk=(.1, -1, .3), rk=(-.1, -1, .3), lt=(0, 140, 0), rt=(0, 140, 0)),
    ], [("Hips", (None, .50, None), .14)], start="floor", end="free", sided=True, event="beat", window=.6, keep=1, sim=True),
]

plant_l = dict(lf=(.12, .079, .02))
ball = [
    act("pass_first", "ball", 1, 1.1, .36, [
        key(0, ready, pelvis=(0, .93, 0), pitch=10, lh=(.34, 1.0, .18), rh=(-.34, 1.0, .18)),
        key(.18, ee=(RF,), pelvis=(.05, .92, .05), pitch=9, head=(0, 16, 0), lh=(.46, 1.04, .26), rh=(-.46, 1.02, -.02), lf=(.13, .079, .12), rf=(-.18, .22, -.22), rt=(-40, 24, 0)),
        key(.36, ee=(RF,), pelvis=(.05, .92, .13), pitch=6, head=(0, 18, 0), lh=(.48, 1.04, .22), rh=(-.46, 1.04, .10), lf=(.13, .079, .12), rf=(-.10, .15, .46), rt=(-62, -8, 0)),
        key(.80, moved(stand, 0, .22)),
    ], [("RightFoot", (-.10, .15, .46), .12)], event="kick", end="free", keep=3, captures=["10_03", "10_05"], note="right foot, short backswing, no run-up"),
    act("pass_outside", "ball", 2, 1.1, .38, [
        key(0, ready, pelvis=(0, .93, 0), pitch=10, lh=(.34, 1.0, .18), rh=(-.34, 1.0, .18)),
        key(.38, ee=(RF,), pelvis=(.05, .91, .10), pitch=8, yaw=10, head=(0, 16, 0), lh=(.50, 1.10, .10), rh=(-.44, 1.0, .22), lf=(.13, .079, .06), rf=(-.18, .14, .48), rt=(34, 8, 0)),
        key(.82, moved(stand, 0, .20)),
    ], [("RightFoot", (-.18, .14, .48), .13)], event="kick", end="free"),
    act("volley", "ball", 2, 1.5, .56, [
        key(0, ready, pelvis=(0, .92, 0), pitch=8, lh=(.34, 1.0, .20), rh=(-.34, 1.0, .20)),
        key(.34, ee=(RF,), pelvis=(.06, .92, .02), pitch=-4, roll=14, yaw=-18, head=(16, 4, -6), lh=(.62, 1.30, .22), rh=(-.52, 1.22, -.28), lf=(.16, .079, .04), rf=(-.56, .52, -.44), rk=(-1, .3, .3), rt=(-20, 30, 0)),
        key(.56, ee=(RF,), pelvis=(.08, .94, .06), pitch=-10, roll=20, yaw=14, head=(0, 12, -10), lh=(.66, 1.14, -.10), rh=(-.52, 1.34, .02), lf=(.16, .079, .04), rf=(-.38, .62, .68), rk=(-1, .5, .5), rt=(10, 24, 40)),
        key(1.15, moved(stand, .05, .30)),
    ], [("RightFoot", (-.38, .62, .68), .18)], event="kick", end="free", captures=["74_03", "74_04", "74_05", "74_06"]),
    act("half_volley", "ball", 2, 1.4, .52, [
        key(0, ready, pelvis=(0, .92, 0), pitch=10, lh=(.34, 1.0, .20), rh=(-.34, 1.0, .20)),
        key(.32, ee=(RF,), pelvis=(.05, .92, .12), pitch=8, yaw=-14, head=(12, 12, 0), lh=(.58, 1.16, .40), rh=(-.50, 1.04, -.22), lf=(.13, .079, .22), rf=(-.22, .48, -.46), rk=(-.3, -.2, 1), rt=(0, 60, 0)),
        key(.52, ee=(RF,), pelvis=(.05, .93, .22), pitch=16, yaw=8, head=(0, 14, 0), lh=(.58, 1.14, .16), rh=(-.50, 1.10, .24), lf=(.13, .079, .22), rf=(-.12, .26, .66), rt=(0, 34, 0)),
        key(1.05, moved(stand, 0, .55)),
    ], [("RightFoot", (-.12, .26, .66), .16)], event="kick", end="free"),
    act("header_dive", "ball", 3, 2.0, .60, [
        running("run_a", .1),
        key(.32, pelvis=(0, .80, 1.12), pitch=44, head=(0, -34, 0), lh=(.40, .86, 1.24), rh=(-.40, .86, 1.24), lf=(.12, .079, 1.10), rf=(-.12, .30, .46), rt=(0, 60, 0)),
        key(.60, ee=(), pelvis=(0, .76, 2.02), pitch=82, spine=(0, -8, 0), head=(0, -38, 0), lh=(.50, .62, 2.36), rh=(-.50, .62, 2.36), lf=(.12, .66, 1.18), rf=(-.12, .78, 1.20), lk=(0, -1, .2), rk=(0, -1, .2), lt=(0, 75, 0), rt=(0, 75, 0)),
        key(1.10, ee=hands, pelvis=(0, .14, 2.78), pitch=86, head=(0, -26, 0), lh=(.40, .06, 3.22), rh=(-.40, .06, 3.22), lf=(.14, .16, 1.94), rf=(-.14, .12, 1.94), lk=(0, -1, .1), rk=(0, -1, .1), lt=(0, 85, 0), rt=(0, 85, 0)),
    ], [("Head", (0, .86, 2.60), .24)], low=(1.0, .32), **downed),
    act("chip", "ball", 3, 1.3, .48, [
        key(0, ready, pelvis=(0, .93, 0), pitch=12, lh=(.34, 1.0, .20), rh=(-.34, 1.0, .20)),
        key(.28, ee=(RF,), pelvis=(.05, .91, .12), pitch=10, head=(0, 18, 0), lh=(.54, 1.10, .34), rh=(-.50, 1.02, -.12), lf=(.14, .079, .26), rf=(-.18, .34, -.32), rt=(0, 40, 0)),
        key(.48, ee=(RF,), pelvis=(.05, .92, .20), pitch=-2, head=(0, 22, 0), lh=(.56, 1.12, .14), rh=(-.50, 1.10, .20), lf=(.14, .079, .26), rf=(-.10, .12, .64), rt=(0, -22, 0)),
        key(.95, moved(stand, 0, .38)),
    ], [("RightFoot", (-.10, .12, .64), .13)], event="kick", end="free", keep=1),
    act("backheel", "ball", 3, 1.2, .46, [
        key(0, ready, pelvis=(0, .93, 0), pitch=10, lh=(.34, 1.0, .18), rh=(-.34, 1.0, .18)),
        key(.24, ee=(RF,), pelvis=(.05, .92, .06), pitch=8, head=(0, 20, 0), lh=(.50, 1.08, .06), rh=(-.48, 1.06, .22), lf=(.13, .079, .02), rf=(-.10, .22, .52), rt=(0, -10, 0)),
        key(.46, ee=(RF,), pelvis=(.05, .92, .08), pitch=20, head=(-20, 14, 0), lh=(.52, 1.04, .30), rh=(-.46, 1.06, .02), lf=(.13, .079, .02), rf=(-.12, .17, -.36), rt=(0, 10, 0)),
        key(.92, moved(stand, 0, .12)),
    ], [("RightFoot", (-.12, .17, -.36), .13)], event="kick", end="free", keep=1),
    act("stretch_ball", "ball", 2, 1.5, .56, [
        running("run_a", .06),
        key(.56, ee=(RF,), pelvis=(0, .62, 1.86), pitch=6, yaw=6, head=(0, 14, 0), lh=(.62, .92, 2.02), rh=(-.60, .92, 1.62), lf=(.14, .12, 1.18), rf=(-.10, .12, 2.68), lk=(.2, -.7, .8), lt=(0, 55, 0), rt=(0, -16, 0)),
        key(1.20, pelvis=(0, .90, 2.50), pitch=16, lh=(.36, 1.0, 2.66), rh=(-.36, 1.0, 2.60), lf=(.12, .079, 2.62), rf=(-.12, .12, 2.24), rt=(0, 30, 0)),
    ], [("RightFoot", (-.10, .12, 2.68), .20), ("Hips", (None, .62, None), .10)], start="run", end="free", sim=True),
    act("block_shot", "ball", 2, 1.4, .40, [
        key(0, ready, pelvis=(0, .88, 0), pitch=14),
        key(.40, ee=(LF,), pelvis=(.24, .68, .22), roll=-16, pitch=4, yaw=-24, head=(24, 0, 8), lh=(.34, .84, -.08), rh=(-.16, .86, -.06), lf=(1.02, .20, .52), rf=(-.18, .079, .04), lt=(30, -10, 0), le=(.7, -.2, -.8), re=(-.7, -.2, -.8)),
        key(1.0, moved(stand, .30, .25), pelvis=(.30, .90, .25), pitch=12),
    ], [("LeftFoot", (1.02, .20, .52), .18)], sided=True, event="block", end="free", sim=True, note="arms held behind the body"),
    act("trap_thigh", "ball", 2, 1.3, .44, [
        key(0, ready, pelvis=(0, .93, 0), pitch=8, lh=(.34, 1.0, .18), rh=(-.34, 1.0, .18)),
        key(.44, ee=(RF,), pelvis=(.05, .94, .02), pitch=-4, head=(0, 26, 0), lh=(.58, 1.18, .12), rh=(-.58, 1.16, .10), lf=(.13, .079, 0), rf=(-.12, .50, .30), rk=(-.05, .4, 1), rt=(0, 26, 0)),
        key(1.0, moved(stand, 0, .06), head=(0, 16, 0)),
    ], [("RightFoot", (-.12, .50, .30), .14)], end="free"),
    act("touch_away", "ball", 2, 1.3, .42, [
        key(0, ready, pelvis=(0, .92, 0), pitch=12, lh=(.36, 1.0, .20), rh=(-.36, 1.0, .20)),
        key(.42, ee=(RF,), pelvis=(.10, .88, .10), pitch=12, yaw=26, roll=8, head=(0, 18, 0), lh=(.58, 1.04, .10), rh=(-.38, 1.06, .34), lf=(.16, .079, .02), rf=(.06, .13, .44), rt=(-30, -6, 0)),
        key(.90, moved(stand, .62, .42), pelvis=(.62, .90, .42), yaw=50, pitch=12, lf=(.86, .079, .56), rf=(.44, .13, .18), rt=(0, 34, 0)),
    ], [("RightFoot", (.06, .13, .44), .14)], sided=True, end="free", note="first touch that takes the ball away to the left"),
    act("step_over", "ball", 3, 1.4, .50, [
        key(0, ready, pelvis=(0, .90, 0), pitch=14, lh=(.38, 1.0, .20), rh=(-.38, 1.0, .20)),
        key(.30, ee=(RF,), pelvis=(-.02, .86, .22), pitch=14, head=(0, 20, 0), lh=(.52, 1.04, .30), rh=(-.50, 1.02, .30), lf=(.14, .079, .12), rf=(.10, .26, .66), rt=(0, 10, 0)),
        key(.50, ee=(RF,), pelvis=(-.12, .80, .34), pitch=15, roll=-10, head=(10, 16, 0), lh=(.48, 1.0, .56), rh=(-.62, .98, .30), lf=(.14, .079, .12), rf=(-.48, .079, .56)),
        key(.98, moved(ready, .30, .80), pelvis=(.24, .88, .78), roll=8),
    ], [("RightFoot", (-.48, .08, .56), .18)], sided=True, event="plant", end="free"),
    act("shot_feint", "ball", 3, 1.3, .44, [
        key(0, ready, pelvis=(0, .92, 0), pitch=12, lh=(.36, 1.0, .20), rh=(-.36, 1.0, .20)),
        key(.44, ee=(RF,), pelvis=(.05, .87, .14), pitch=16, yaw=-22, head=(18, 14, 0), lh=(.60, 1.16, .46), rh=(-.52, 1.04, -.24), lf=(.14, .079, .26), rf=(-.24, .52, -.44), rk=(-.3, -.3, 1), rt=(0, 66, 0)),
        key(.90, moved(ready, .20, .38), pelvis=(.18, .90, .36), yaw=16),
    ], [("RightFoot", (-.24, .52, -.44), .20)], sided=True, event="beat", end="free", keep=1),
    act("hurdle", "ball", 3, 1.5, .52, [
        running("run_a", .04),
        key(.52, ee=(), pelvis=(0, 1.20, 1.90), pitch=12, head=(0, 4, 0), lh=(.56, 1.48, 2.06), rh=(-.56, 1.40, 1.70), lf=(.12, .52, 1.44), rf=(-.12, .62, 2.32), lt=(0, 55, 0), rt=(0, 0, 0)),
        key(1.02, pelvis=(0, .88, 3.36), pitch=14, lh=(.40, 1.06, 3.44), rh=(-.40, 1.02, 3.60), lf=(.10, .22, 2.98), rf=(-.10, .079, 3.54), lt=(0, 45, 0)),
    ], [("Hips", (None, 1.20, None), .10)], start="run", end="free", high=(.35, 1.10), event="top", sim=True, sided=True, captures=["49_04", "75_01", "75_02"],
        note="over a sliding tackle"),
    act("throw_in_run", "ball", 3, 2.0, 1.16, [
        running("walk_a", 0, lh=(.12, .40, .34), rh=(-.12, .40, .34)),
        key(.86, ee=hands, pelvis=(0, .92, 1.12), pitch=-14, spine=(0, -16, 0), head=(0, 12, 0), lh=(.13, 1.74, .84), rh=(-.13, 1.74, .84), le=(.8, .5, .6), re=(-.8, .5, .6), lf=(.12, .079, 1.44), rf=(-.12, .12, .84), rt=(0, 34, 0)),
        key(1.16, ee=hands, pelvis=(0, .92, 1.44), pitch=20, spine=(0, 16, 0), head=(0, -10, 0), lh=(.14, 1.84, 2.08), rh=(-.14, 1.84, 2.08), lf=(.12, .079, 1.44), rf=(-.12, .13, 1.00), rt=(0, 52, 0)),
        key(1.72, moved(stand, 0, 1.62), rf=(-.12, .079, 1.50)),
    ], [("hands", (0, 1.84, 2.08), .20)], event="release", start="run", end="free", captures=["143_22", "33_01"], note="long throw off two steps, back foot dragging"),
    act("throw_in_quick", "ball", 3, 1.3, .56, [
        key(0, stand, ee=hands, lh=(.12, 1.44, .34), rh=(-.12, 1.44, .34)),
        key(.32, ee=hands, pelvis=(0, .95, .02), pitch=-6, spine=(0, -8, 0), head=(0, 8, 0), lh=(.13, 1.78, -.08), rh=(-.13, 1.78, -.08), le=(.8, .5, .6), re=(-.8, .5, .6), lf=(.14, .079, .08), rf=(-.14, .079, -.06)),
        key(.56, ee=hands, pelvis=(0, .95, .08), pitch=10, spine=(0, 10, 0), head=(0, -6, 0), lh=(.14, 1.78, .62), rh=(-.14, 1.78, .62), lf=(.14, .079, .08), rf=(-.14, .079, -.06)),
        key(1.0, stand),
    ], [("hands", (0, 1.78, .62), .16)], event="release", captures=["143_22"], keep=1),
]

moments = [
    act("knee_slide", "moment", 3, 2.6, 1.05, [
        running("sprint_b", .1),
        key(.62, pelvis=(0, .60, 2.60), pitch=-10, head=(0, -4, 0), lh=(.62, .90, 2.50), rh=(-.62, .90, 2.50), lf=(.18, .12, 2.18), rf=(-.18, .12, 2.18), lk=(.1, -.4, 1), rk=(-.1, -.4, 1), lt=(0, 130, 0), rt=(0, 130, 0)),
        key(1.05, ee=hands, pelvis=(0, .54, 3.70), pitch=-14, spine=(0, -10, 0), head=(0, -8, 0), lh=(.76, 1.12, 3.56), rh=(-.76, 1.12, 3.56), lf=(.20, .085, 3.30), rf=(-.20, .085, 3.30), lk=(.1, -.6, 1), rk=(-.1, -.6, 1), lt=(0, 140, 0), rt=(0, 140, 0)),
        key(2.0, ee=hands, pelvis=(0, .56, 4.55), pitch=-4, head=(0, -14, 0), lh=(.56, 1.56, 4.60), rh=(-.56, 1.56, 4.60), lf=(.20, .085, 4.12), rf=(-.20, .085, 4.12), lk=(.1, -.6, 1), rk=(-.1, -.6, 1), lt=(0, 140, 0), rt=(0, 140, 0)),
    ], [("Hips", (None, .54, None), .12), ("hands", (0, 1.12, None), .24)], start="run", end="free", low=(.8, .68), event="beat", window=.4, sim=True),
    act("point_sky", "moment", 3, 2.4, .85, [
        key(0, stand),
        key(.85, ee=hands, pelvis=(0, .99, .02), pitch=-4, spine=(0, -6, 0), head=(0, -34, 0), lh=(.26, 2.02, .18), rh=(-.26, 2.02, .18)),
        key(1.50, ee=hands, pelvis=(0, .99, .02), pitch=-3, spine=(0, -4, 0), head=(0, -30, 0), lh=(.26, 2.0, .20), rh=(-.26, 2.0, .20)),
    ], [("hands", (0, 2.02, .18), .16)], event="beat", window=.5, end="free", keep=1),
    act("hug_in", "moment", 3, 2.0, 1.0, [
        running("jog_a", .1, spine=(0, 0, 0), lh=(.62, .36, .30), rh=(-.62, .36, .30)),
        key(1.0, ee=hands, pelvis=(0, .94, 1.90), pitch=12, spine=(0, 8, 0), head=(16, 4, 0), lh=(.18, 1.44, 2.34), rh=(-.12, 1.26, 2.36), le=(1, 0, 0), re=(-1, 0, 0), lf=(.16, .079, 2.02), rf=(-.16, .10, 1.70), rt=(0, 30, 0)),
        key(1.7, ee=hands, pelvis=(0, .95, 1.94), pitch=11, spine=(0, 8, 0), head=(16, 6, 0), lh=(.16, 1.42, 2.34), rh=(-.10, 1.24, 2.36), le=(1, 0, 0), re=(-1, 0, 0), lf=(.17, .079, 2.02), rf=(-.17, .079, 1.86)),
    ], [("hands", (.03, 1.35, 2.35), .20)], start="run", end="free", event="beat", window=.3),
    act("high_five", "moment", 3, 1.5, .55, [
        key(0, stand),
        key(.55, ee=(RH,), pelvis=(0, .98, .10), pitch=5, yaw=10, head=(-6, -6, 0), lh=(.30, .92, .12), rh=(-.22, 1.76, .56), lf=(.13, .079, .02), rf=(-.12, .079, .18)),
        key(1.1, moved(stand, 0, .10)),
    ], [("RightHand", (-.22, 1.76, .56), .14)], end="free", keep=1),
    act("handshake", "moment", 4, 1.8, .80, [
        key(0, stand),
        key(.80, ee=(RH,), pelvis=(0, .97, .08), pitch=8, head=(0, 2, 0), lh=(.27, .84, .10), rh=(-.10, 1.12, .60), lf=(.13, .079, 0), rf=(-.12, .079, .16)),
        key(1.45, moved(stand, 0, .06)),
    ], [("RightHand", (-.10, 1.12, .60), .12)], end="free", captures=["18_01", "18_02", "19_01", "19_02", "79_06", "80_01"], keep=1),
    act("plead", "moment", 3, 2.2, .75, [
        key(0, stand),
        key(.75, ee=hands, pelvis=(0, .94, .06), pitch=12, head=(0, -10, 0), lh=(.03, 1.30, .46), rh=(-.03, 1.30, .46), lf=(.14, .079, .14), rf=(-.14, .079, -.08)),
        key(1.45, ee=hands, pelvis=(0, .93, .06), pitch=14, head=(0, -12, 0), lh=(.03, 1.20, .50), rh=(-.03, 1.20, .50), lf=(.14, .079, .14), rf=(-.14, .079, -.08)),
    ], [("hands", (0, 1.30, .46), .14)], end="free", event="beat", window=.5, keep=1),
    act("ref_whistle", "referee", 2, 2.2, .50, [
        key(0, stand),
        key(.50, ee=(RH,), pelvis=(0, .99, .02), pitch=2, head=(0, 0, 0), lh=(.27, .86, .10), rh=(-.03, 1.56, .20), re=(-1, -.3, .1)),
        key(1.20, ee=(LH,), pelvis=(0, .99, .03), pitch=3, yaw=10, head=(6, 0, 0), lh=(.50, 1.38, .62), rh=(-.16, 1.36, .28), lf=(.14, .079, .10), rf=(-.12, .079, -.05)),
    ], [("RightHand", (-.03, 1.56, .20), .10)], end="free", event="whistle", sided=False, keep=1, note="whistle, then points the free kick"),
    act("ref_card", "referee", 3, 2.4, 1.05, [
        key(0, stand),
        key(.50, ee=(RH,), pelvis=(0, .99, .02), pitch=4, head=(0, 12, 0), lh=(.27, .86, .10), rh=(-.10, 1.32, .16), re=(-1, -.4, .1)),
        key(1.05, ee=(RH,), pelvis=(0, 1.0, .03), pitch=0, head=(0, -2, 0), lh=(.27, .86, .10), rh=(-.24, 2.08, .22), lf=(.13, .079, .04), rf=(-.12, .079, -.04)),
        key(1.70, ee=(RH,), pelvis=(0, 1.0, .03), pitch=0, head=(0, -2, 0), lh=(.27, .86, .10), rh=(-.24, 2.06, .22), lf=(.13, .079, .04), rf=(-.12, .079, -.04)),
    ], [("RightHand", (-.24, 2.08, .22), .12)], end="free", event="card", window=.35, keep=1),
    act("ref_play_on", "referee", 3, 1.9, .70, [
        key(0, stand),
        key(.70, ee=hands, pelvis=(0, .96, .10), pitch=8, head=(0, -4, 0), lh=(.40, 1.30, .66), rh=(-.40, 1.30, .66), lf=(.13, .079, .20), rf=(-.13, .10, -.10), rt=(0, 26, 0)),
        key(1.30, moved(stand, 0, .14)),
    ], [("hands", (0, 1.30, .66), .16)], end="free", event="beat", keep=1),
    act("ref_calm", "referee", 3, 2.4, .80, [
        key(0, stand),
        key(.80, ee=hands, pelvis=(0, .97, .04), pitch=6, head=(0, 2, 0), lh=(.34, 1.16, .52), rh=(-.34, 1.16, .52), lf=(.14, .079, .08), rf=(-.13, .079, -.06)),
        key(1.40, ee=hands, pelvis=(0, .97, .04), pitch=7, head=(0, 3, 0), lh=(.34, 1.02, .50), rh=(-.34, 1.02, .50), lf=(.14, .079, .08), rf=(-.13, .079, -.06)),
    ], [("hands", (0, 1.16, .52), .16)], end="free", event="beat", window=.5, keep=1),
    act("warm_quad", "idle", 4, 3.2, 1.30, [
        key(0, stand),
        key(1.30, ee=(LH,), pelvis=(-.08, .98, 0), pitch=4, head=(0, 4, 0), lh=(.17, .74, -.24), rh=(-.52, 1.22, .10), lf=(.13, .66, -.36), rf=(-.10, .079, 0), lk=(.05, -1, .2), lt=(0, 100, 0)),
        key(2.20, ee=(LH,), pelvis=(-.08, .98, 0), pitch=4, head=(0, 2, 0), lh=(.17, .74, -.24), rh=(-.50, 1.18, .12), lf=(.13, .66, -.36), rf=(-.10, .079, 0), lk=(.05, -1, .2), lt=(0, 100, 0)),
    ], [("LeftFoot", (.13, .66, -.36), .16)], sided=True, end="free", event="beat", window=.6, keep=1),
]

# ------------------------------------------------------------------ shots, breaks and substitutions
def paced(seconds, speed, face=((0, 0),), course=None):
    """A path from speeds, facings and directions of travel (degrees), each given at a few moments."""
    def line(points):
        x, y = zip(*points)
        return lambda t: np.interp(t, x, y)
    v, look, way = line(speed), line(face), line(course or face)

    def path(t):
        a, s = np.radians(way(t)), v(t)
        w = np.stack([sin(a) * s, cos(a) * s], -1)
        return np.concatenate([np.zeros((1, 2)), np.cumsum((w[1:] + w[:-1]) / 240, 0)])
    return Route(seconds, path, lambda t: np.radians(look(t)))


def chained(name, group, tier, seconds, contact, gin, gout, keys, aims, speed=None, face=((0, 0),), course=None, plant=None, **more):
    """An action that begins in one of the game's strides and ends in another.

    keys: (seconds, pose) with the pose around the hips' place on the path, or (seconds, dict(style))
    to change the carriage of the stride he is already in. aims: joint and tolerance at the contact.
    """
    seconds = round(seconds * 30) / 30
    enter = leave = None
    if gin:
        (a, ra) = speeds[gin]
        v0, long = gaits[a]["speed"] * ra, gaits[a]["seconds"] / ra
        middle = {None: 0., "l": -contact / long, "r": .5 - contact / long}[plant]
        enter = dict(gait=a, rate=ra, speed=v0, heading=face[0][1], at=0, phase=float(middle % 1) if v0 else 0.)
    if gout:
        (b, rb) = speeds[gout]
        leave = dict(gait=b, rate=rb, speed=gaits[b]["speed"] * rb, heading=face[-1][1], at=1, phase=0.)
        if gin == gout and v0 and speed is None:
            leave["natural"] = float((enter["phase"] + seconds / long) % 1)
    if speed is None:
        v1 = leave["speed"] if leave else 0.
        speed = [(0, v0), (seconds, v1)] if v0 == v1 else [(0, v0), (.2, v0), (contact, (v0 + v1) / 2), (seconds - .2, v1), (seconds, v1)]
    else:
        speed = [(0, enter["speed"] if enter else 0), (.14, enter["speed"] if enter else 0), *speed, (seconds - .14, leave["speed"] if leave else 0), (seconds, leave["speed"] if leave else 0)]
    route = paced(seconds, speed, face, course)
    made = []
    for t, p in keys:
        (xz,), (turned,) = route.at(t)
        if "pelvis" in p:
            k = key(t, p)
        else:
            root, quat = styled(*stride(enter["gait"], enter["phase"] + t / long), **p)
            k = dict(t=t, root=root, quat=quat, flat=False)
        root, quat = shift(k["root"], k["quat"], *xz, turned)
        made.append(dict(k, root=root, quat=quat, ee=tuple(j for j, _ in aims if j not in ("hands", "Head", "Hips", "Chest")) or (hands if any(j == "hands" for j, _ in aims) else ())))
    at = min(made, key=lambda k: abs(k["t"] - contact))
    pos = fk(neutral, at["root"], at["quat"])
    where = lambda j: (pos[J[LH]] + pos[J[RH]]) / 2 if j == "hands" else pos[J[j]]
    return Clip(name, "act", group, tier, seconds, made, contact=contact, aims=[(j, tuple(np.round(where(j), 3).tolist()), tol) for j, tol in aims],
                start="run" if gin and v0 else more.pop("start", "stand"), end=more.pop("end", "free"), route=route, enter=enter, leave=leave, **more)


speeds.update(tired=("walk_b", .92), slow=("jog_a", .90))
# Striking poses for the right foot, around the hips.
glance = lambda up_: dict(head=(0, up_, 0))
back_ = dict(pelvis=(0, .92, 0), pitch=6, yaw=-22, spine=(-10, -4, 0), head=(22, 12, 0), lh=(.62, 1.30, .28), rh=(-.46, 1.02, -.34), lf=(.10, .09, .32), rf=(-.24, .50, -.54), rk=(-.3, -.3, 1), rt=(0, 62, 0))
hit = dict(pelvis=(0, .92, 0), pitch=10, yaw=8, spine=(0, 8, 0), head=(0, 20, 0), lh=(.60, 1.14, .04), rh=(-.52, 1.12, .12), lf=(.13, .079, .02), rf=(-.07, .13, .46), rt=(0, 32, 0))
through = dict(pelvis=(0, .97, 0), pitch=-2, yaw=16, spine=(8, 8, 0), head=(-14, 4, 0), lh=(.46, 1.08, -.22), rh=(-.52, 1.24, .30), lf=(.12, .11, -.10), rf=(0, .80, .72), lt=(0, 34, 0), rt=(0, 24, 0))
onright = dict(pelvis=(0, .88, 0), pitch=16, yaw=10, head=(-8, -10, 0), lh=(.40, 1.10, .34), rh=(-.42, 1.0, -.14), lf=(.12, .34, -.44), rf=(-.02, .079, .16), lt=(0, 58, 0))
onleft = dict(pelvis=(0, 1.03, 0), pitch=4, yaw=12, head=(-10, -6, 0), lh=(.58, 1.26, .10), rh=(-.56, 1.26, .16), lf=(.10, .20, .02), rf=(-.10, .52, .44), lt=(0, 42, 0), rt=(0, 18, 0))
settled = dict(stand, pitch=6, pelvis=(0, .96, 0), head=(0, -6, 0), lh=(.34, .96, .16), rh=(-.34, .96, .16))
foot = [(RF, .15)]
kick = dict(event="kick", keep=2)
beat = dict(event="beat", window=.45, keep=2)
side_foot = {**hit, "rt": (-62, -8, 0), "rf": (-.08, .14, .44), "pitch": 8}
wrap = {**hit, "rt": (-34, 14, 0), "rf": (-.02, .13, .46), "roll": 12, "yaw": -6, "lf": (.24, .079, -.02), "lh": (.66, 1.20, -.02)}
under = {**hit, "rt": (0, -18, 0), "rf": (-.08, .12, .56), "pitch": -4}
shots = [
    chained("shot_placed", "shot", 1, 2.1, .95, "jog", "walk", [(.33, glance(-14)), (.80, back_), (.95, side_foot), (1.14, {**through, "rf": (.02, .56, .66), "rt": (-40, 10, 0)}), (1.42, onright)],
            foot, [(.60, 3.0), (.82, 2.4), (1.05, 1.3), (1.40, 1.2)], plant="l", captures=["10_03", "10_05"], **kick),
    chained("shot_driven", "shot", 1, 2.1, .95, "run", "jog", [(.30, glance(-12)), (.78, back_), (.95, hit), (1.12, through), (1.36, onright)], foot, [(.60, 4.2), (.85, 3.2), (1.05, 2.2), (1.4, 2.6)], plant="l",
            captures=["10_06", "11_01"], note="lands on the kicking foot and runs on", **kick),
    chained("shot_driven_hop", "shot", 1, 2.3, .95, "run", "ready", [(.30, glance(-12)), (.78, back_), (.95, hit), (1.12, through), (1.30, onleft), (1.62, {**settled, "pitch": 14, "pelvis": (0, .88, 0)})], foot,
            [(.60, 4.0), (.85, 2.8), (1.05, 1.5), (1.50, .6), (1.9, 0)], plant="l", captures=["10_06", "11_01", "10_01"], note="stays on the standing foot, hops, then watches", **kick),
    chained("shot_curled", "shot", 1, 2.2, .98, "jog", "walk", [(.33, glance(-14)), (.81, {**back_, "roll": 10, "rf": (-.40, .46, -.46)}), (.98, wrap), (1.17, {**through, "rf": (.26, .66, .60), "roll": 8}), (1.46, {**onright, "rf": (.12, .079, .16), "yaw": 24})],
            foot, [(.60, 3.1), (.85, 2.4), (1.08, 1.3), (1.45, 1.1)], plant="l", captures=["10_02"], **kick),
    chained("shot_chipped", "shot", 1, 2.0, .86, "jog", "ready", [(.30, glance(-16)), (.72, {**back_, "rf": (-.20, .34, -.40)}), (.86, under), (1.03, {**through, "rf": (-.04, .44, .62), "rt": (0, -8, 0), "pitch": -8}), (1.36, settled)],
            foot, [(.55, 2.6), (.78, 1.7), (1.0, .8), (1.40, .2), (1.6, 0)], plant="l", captures=["10_01"], **kick),
    chained("shot_running", "shot", 1, 1.6, .76, "sprint", "run", [(.24, glance(-10)), (.61, {**back_, "pitch": 14}), (.76, {**hit, "pitch": 16}), (.91, {**through, "pitch": 8}), (1.12, {**onright, "pitch": 22})],
            foot, [(.50, 5.5), (.74, 4.6), (1.0, 3.6), (1.3, 4.0)], plant="l", captures=["10_06"], **kick),
    chained("shot_set", "shot", 1, 2.2, 1.02, "ready", "walk", [(.36, {**settled, "pitch": 12, "head": (0, -18, 0), "lf": (.16, .12, .10), "lh": (.46, 1.02, .20), "rh": (-.46, 1.02, .14)}), (.86, back_), (1.02, hit), (1.20, through), (1.48, onright)],
            foot, [(.40, .8), (.80, 2.4), (1.0, 1.8), (1.25, 1.2), (1.6, 1.0)], plant="l", captures=["10_05", "11_01"], note="two short steps to set the feet, then the strike", **kick),
    chained("shot_stretch_fall", "shot", 2, 2.0, .62, "run", None, [(.22, glance(-6)), (.62, {**hit, "pelvis": (0, .74, 0), "pitch": -14, "rf": (-.08, .30, .84), "rt": (0, 6, 0), "lf": (.16, .079, .14)}),
            (.98, dict(pelvis=(0, .30, 0), pitch=-34, head=(0, 30, 0), lh=(.40, .08, -.42), rh=(-.42, .10, -.40), lf=(.18, .079, .48), rf=(-.14, .46, .80), lk=(.2, 1, .4), rk=(-.1, 1, .3), lt=(0, -6, 0), rt=(0, -30, 0))),
            (1.50, dict(pelvis=(0, .14, 0), pitch=-28, head=(0, 28, 0), lh=(.36, .06, -.40), rh=(-.38, .06, -.38), lf=(.18, .079, .52), rf=(-.16, .10, .80), lk=(.2, 1, .4), rk=(-.1, 1, .3), rt=(0, -34, 0)))],
            [(RF, .18), ("Hips", .14)], [(.40, 3.8), (.62, 2.4), (.95, 1.0), (1.3, 0)], plant="l", low=(1.0, .34), end="floor", sim=True, captures=["85_15"], note="late, at full stretch, sits down behind it", **kick),
    # Penalties and free kicks.
    chained("kick_breath", "shot", 1, 2.8, 1.20, "ready", "ready", [(.60, {**stand, "pitch": -4, "spine": (0, -6, 0), "head": (0, -8, 0), "lh": (.32, .90, .06), "rh": (-.32, .90, .06), "le": (1, -.3, -.4), "re": (-1, -.3, -.4)}),
            (1.20, {**stand, "pitch": 6, "spine": (0, 8, 0), "head": (0, 20, 0), "pelvis": (0, .97, 0)}), (1.90, {**stand, "head": (0, -10, 0)})], [("Head", .10)], captures=["82_08"], **{**beat, "keep": 1}),
    chained("kick_step_back", "shot", 1, 3.2, 1.60, "ready", "ready", [(.70, {**stand, "head": (0, 16, 0), "lf": (.11, .16, -.10), "rf": (-.11, .079, .10), "lt": (0, 24, 0)}),
            (1.60, {**stand, "head": (0, 4, 0), "lf": (.11, .079, .16), "rf": (-.11, .14, -.10), "rt": (0, 24, 0)}), (2.30, {**stand, "head": (0, -8, 0), "lf": (.11, .15, -.08), "rf": (-.11, .079, .12), "lt": (0, 24, 0)})],
            [("Head", .14)], [(.5, -1.0), (2.5, -1.0), (2.9, 0)], captures=["111_01", "113_01"], note="walks backwards to his mark, about 2.4 m", **{**beat, "keep": 1}),
    chained("pen_run", "shot", 1, 2.9, 1.80, "ready", "jog", [(1.0, {**settled, "pitch": 12, "lf": (.09, .30, -.40), "lt": (0, 50, 0), "rf": (-.09, .079, .02)}), (1.64, back_), (1.80, side_foot), (1.98, {**through, "rf": (.04, .58, .66), "rt": (-40, 10, 0)}), (2.26, onright)],
            foot, [(.50, 1.0), (1.20, 3.0), (1.62, 3.0), (1.90, 1.8), (2.4, 2.4)], plant="l", captures=["10_03", "10_05"], **kick),
    chained("pen_run_stutter", "shot", 1, 3.5, 2.40, "ready", "jog", [(.95, {**settled, "pitch": 12, "lf": (.09, .28, -.36), "lt": (0, 50, 0)}), (1.62, {**settled, "pelvis": (0, .90, 0), "pitch": 10, "head": (0, -14, 0), "lf": (.14, .079, .12), "rf": (-.14, .18, -.06), "rt": (0, 30, 0), "lh": (.46, 1.06, .20), "rh": (-.46, 1.04, .10)}),
            (2.24, back_), (2.40, side_foot), (2.58, {**through, "rf": (.04, .58, .66)}), (2.86, onright)], foot, [(.45, 1.0), (1.05, 2.8), (1.45, 1.0), (1.75, .7), (2.15, 2.4), (2.45, 1.7), (3.0, 2.4)], plant="l", note="checks his run, looks at the keeper, then strikes", **kick),
    chained("fk_run_curl", "shot", 1, 2.8, 1.60, "ready", "walk", [(.80, {**settled, "pitch": 12, "lf": (.09, .28, -.36), "lt": (0, 50, 0)}), (1.42, {**back_, "roll": 12, "rf": (-.44, .48, -.44)}), (1.60, wrap), (1.79, {**through, "rf": (.28, .70, .58), "roll": 8}), (2.10, {**onright, "rf": (.14, .079, .14), "yaw": 26})],
            foot, [(.40, .8), (1.0, 2.9), (1.42, 2.8), (1.70, 1.5), (2.2, 1.0)], plant="l", captures=["10_02"], **kick),
    chained("fk_run_power", "shot", 1, 3.0, 1.70, "ready", "jog", [(.90, {**settled, "pitch": 14, "lf": (.09, .34, -.44), "lt": (0, 56, 0)}), (1.52, {**back_, "rf": (-.26, .60, -.60)}), (1.70, hit), (1.88, {**through, "rf": (0, .84, .80)}), (2.06, onleft), (2.36, {**settled, "pitch": 16, "pelvis": (0, .87, 0)})],
            foot, [(.45, 1.0), (1.10, 3.7), (1.50, 3.5), (1.80, 2.0), (2.4, 2.2)], plant="l", captures=["10_06", "11_01"], **kick),
    # What he does next, by result.
    chained("shot_watch", "after", 1, 2.2, .90, "ready", "ready", [(.45, {**settled, "pitch": 10, "head": (0, -16, 0), "lh": (.44, 1.0, .24), "rh": (-.44, 1.0, .24)}),
            (.90, {**settled, "pelvis": (0, 1.02, 0), "pitch": -2, "head": (0, -20, 0), "lh": (.46, 1.24, .30), "rh": (-.46, 1.24, .30), "lf": (.13, .12, 0), "rf": (-.13, .12, 0), "lt": (0, 26, 0), "rt": (0, 26, 0)})], [("Head", .10), ("hands", .16)], note="up on his toes to follow it in", **beat),
    chained("goal_fist_run", "after", 1, 2.0, .75, "ready", "run", [(.45, {**settled, "pelvis": (0, .86, 0), "pitch": 18, "head": (0, -20, 0), "rh": (-.36, .98, .36), "lh": (.36, .94, .20)}),
            (.75, {**settled, "pelvis": (0, .96, 0), "pitch": 2, "yaw": 14, "head": (-8, -16, 0), "rh": (-.30, 1.92, .30), "lh": (.40, 1.10, .24), "lf": (.12, .079, .20), "rf": (-.12, .16, -.22), "rt": (0, 40, 0)})], [(RH, .18)], [(.5, .3), (.9, 1.6), (1.5, 4.0)], note="clenched fist, then away", **beat),
    chained("goal_wheel_away", "after", 1, 2.0, .70, "jog", "run", [(.70, {**settled, "pelvis": (0, .90, 0), "pitch": 10, "roll": 12, "head": (10, -12, 0), "lh": (.70, 1.24, -.04), "rh": (-.70, 1.52, .06), "lf": (.14, .079, .06), "rf": (-.14, .24, -.26), "rt": (0, 46, 0)}),
            (1.20, {**settled, "pelvis": (0, .92, 0), "pitch": 9, "lh": (.72, 1.36, 0), "rh": (-.72, 1.40, 0), "lf": (.10, .26, -.34), "rf": (-.10, .079, .10), "lt": (0, 50, 0)})], [("hands", .26)], [(.5, 2.8), (.9, 3.2), (1.5, 4.1)], face=((0, 0), (.4, 0), (1.3, 120), (2.0, 120)), sided=True, **beat),
    chained("miss_turn_away", "after", 1, 2.6, .80, "ready", "walk", [(.40, {**settled, "pitch": 16, "spine": (0, 12, 0), "head": (0, 24, 0)}), (.80, {**settled, "pitch": -4, "head": (0, -30, 0), "lh": (.48, .92, .10), "rh": (-.48, .92, .10)}),
            (1.50, {**settled, "pitch": 6, "head": (0, 20, 0), "lh": (.28, .84, .08), "rh": (-.28, .84, .08), "rf": (-.12, .14, -.16), "rt": (0, 30, 0)})], [("Head", .14)], [(1.0, .1), (1.6, .7), (2.2, 1.06)], face=((0, 0), (1.0, 0), (1.9, 150), (2.6, 150)), sided=True, **beat),
    chained("save_hands_head", "after", 1, 2.8, .70, "ready", "walk", [(.70, {**settled, "pitch": -4, "head": (0, -12, 0), "lh": (.15, 1.70, .05), "rh": (-.15, 1.70, .05), "le": (1, .1, .6), "re": (-1, .1, .6)}),
            (1.50, {**settled, "pitch": 6, "head": (0, 14, 0), "lh": (.15, 1.67, .12), "rh": (-.15, 1.67, .12), "le": (1, .1, .6), "re": (-1, .1, .6), "rf": (-.12, .13, -.14), "rt": (0, 28, 0)})], [("hands", .13)], [(1.0, .1), (1.6, .8), (2.4, 1.06)], face=((0, 0), (1.0, 0), (1.8, 60), (2.8, 60)), sided=True, **beat),
    chained("post_double_over", "after", 1, 2.6, .75, "ready", "walk", [(.75, {**settled, "pelvis": (0, .80, -.06), "pitch": 40, "spine": (0, 18, 0), "head": (0, 22, 0), "lh": (.20, .60, .26), "rh": (-.20, .60, .26), "le": (1, .1, -.4), "re": (-1, .1, -.4), "lf": (.20, .079, .02), "rf": (-.20, .079, -.02)}),
            (1.45, {**settled, "pelvis": (0, .84, -.04), "pitch": 30, "spine": (0, 14, 0), "head": (0, -24, 0), "lh": (.20, .64, .24), "rh": (-.20, .64, .24), "le": (1, .1, -.4), "re": (-1, .1, -.4), "lf": (.20, .079, .02), "rf": (-.20, .079, -.02)})], [("hands", .14)], [(1.6, .1), (2.3, 1.06)], low=(.4, .92), **beat),
    chained("clap_passer", "after", 1, 2.4, .80, "ready", "jog", [(t, {**settled, "yaw": 26, "head": (12, -8, 0), "lh": (w, 1.36, .44), "rh": (-w, 1.36, .44)}) for t, w in ((.55, .16), (.80, .04), (1.05, .16), (1.30, .04))], [("hands", .12)], [(1.3, .4), (2.0, 2.7)], sided=True, **beat),
    chained("rage_swing", "after", 2, 2.4, .72, "ready", "walk", [(.40, {**settled, "pitch": 10, "yaw": -16, "rh": (-.52, 1.22, -.24), "lh": (.40, 1.04, .30)}), (.72, {**settled, "pelvis": (0, .90, 0), "pitch": 26, "yaw": 14, "spine": (0, 12, 0), "head": (0, 14, 0), "rh": (-.10, .74, .46), "lh": (.40, .96, -.10), "lf": (.15, .079, .16), "rf": (-.15, .079, -.10)}),
            (1.30, {**settled, "pitch": 10, "head": (0, 22, 0)})], [(RH, .20)], [(1.4, .2), (2.1, 1.06)], **{**beat, "keep": 1}),
]

at_mouth, bottle = dict(rh=(-.03, .66, .22), re=(-1, .1, .2)), dict(rh=(-.22, .10, .20))
wipe = lambda x: dict(rh=(x, .70, .20), re=(-1, .2, .3), head=(-6, 16, 0), spine=(0, 6, 0))
palms = lambda y, w: dict(lh=(w, y, .36), rh=(-w, y, .36), le=(.9, -.5, 0), re=(-.9, -.5, 0))
stroll = dict(event="beat", window=.5, keep=2)
breaks = [
    loop("walk_talk", "break", 2, Steps(1, gait="walk_b", rate=.96, style=dict(spine=(12, 2, 0), head=(38, 4, 0), lh=lambda p: (.34, .24 + .10 * sin(tau * p), .30 + .05 * cos(tau * p)))), sided=True, note="turned to the man on his left, one hand talking"),
    loop("walk_listen", "break", 2, Steps(1, gait="walk_a", rate=.90, style=dict(spine=(8, 6, 0), head=lambda p: (34, 10 + 6 * sin(tau * p), 0))), sided=True, keep=1),
    loop("run_knees", "break", 2, Steps(.56, (0, 1.7), (0, .40), (.5, .40), side(.11, -.11), hips=.98, lift=.40, pitch=5, head=(0, -4, 0), lh=swing("l", y=.16, z=.18, far=.18, lag=.25), rh=swing("r", y=.16, z=.18, far=.18, lag=.25)), note="high knees on the way back out"),
    loop("jump_spot", "break", 2, Steps(.62, left=(0, .42), right=(.02, .42), at=side(.12, -.12), hips=.94, bob=-.09, lift=.20, pitch=5, lh=(.32, .10, .14), rh=(-.32, .10, .14)), captures=["49_02", "49_03"]),
    loop("huddle", "break", 2, Steps(3.4, left=(0, 1), right=(.5, 1), at=((.20, -.06), (-.20, .06)), hips=.90, bob=.006, sway=.05, pitch=30, spine=(0, 12, 0), head=(0, -12, 0), lh=(.66, .40, .36), rh=(-.66, .40, .36)), still=True, keep=1),
    chained("walk_wipe", "break", 2, 2.8, 1.30, "tired", "tired", [(.95, wipe(-.12)), (1.30, wipe(-.02)), (1.65, wipe(.08))], [(RH, .12)], note="wipes his face on his sleeve", **stroll),
    chained("walk_drink", "break", 2, 3.4, 1.50, "tired", "tired", [(.70, bottle), (1.30, dict(at_mouth, head=(0, -26, 0), spine=(0, -4, 0))), (1.80, dict(at_mouth, head=(0, -30, 0), spine=(0, -5, 0))), (2.40, bottle)], [(RH, .10)], note="bottle in the right hand", **stroll),
    chained("stand_drink", "break", 2, 3.2, 1.35, "ready", "ready", [(.60, {**settled, "rh": (-.22, 1.06, .24)}), (1.15, {**settled, "pitch": -2, "spine": (0, -6, 0), "head": (0, -30, 0), "rh": (-.03, 1.64, .20), "re": (-1, .1, .2)}),
            (1.75, {**settled, "pitch": -3, "spine": (0, -7, 0), "head": (0, -34, 0), "rh": (-.03, 1.66, .19), "re": (-1, .1, .2)}), (2.40, {**settled, "rh": (-.24, 1.0, .22)})], [(RH, .10)], **stroll),
    chained("gk_gloves_off", "break", 2, 3.2, 1.40, "walk", "walk", [(.80, dict(lh=(.10, .22, .34), rh=(-.02, .24, .34), head=(0, 24, 0))), (1.40, dict(lh=(.06, .20, .36), rh=(-.22, .26, .26), head=(0, 24, 0))), (2.10, dict(lh=(-.02, .24, .34), rh=(-.10, .22, .34), head=(0, 22, 0))),
            (2.60, dict(lh=(.22, .26, .26), rh=(-.06, .20, .36), head=(0, 18, 0)))], [("hands", .12)], note="unstraps and pulls one glove, then the other", **stroll),
    chained("clap_fans", "break", 2, 2.6, 1.10, "walk", "walk", [(t, dict(lh=(w, .78, .28), rh=(-w, .78, .28), le=(1, -.2, .2), re=(-1, -.2, .2), spine=(20, -4, 0), head=(26, -12, 0))) for t, w in ((.85, .16), (1.10, .04), (1.35, .16), (1.60, .04), (1.85, .16))], [("hands", .12)], sided=True, **stroll),
    chained("walk_shake", "break", 2, 2.4, 1.10, "walk", "walk", [(.75, dict(rh=(-.20, .16, .34), head=(-20, 4, 0))), (1.10, dict(rh=(-.26, .22, .46), head=(-34, 4, 0), spine=(-8, 4, 0))), (1.45, dict(rh=(-.28, .20, .40), head=(-36, 4, 0), spine=(-10, 2, 0)))], [(RH, .10)], captures=["18_01", "19_01"], note="a handshake in passing, right hand", **stroll),
    chained("shirt_off", "break", 3, 3.0, 1.30, "ready", "ready", [(.55, {**settled, "pitch": 14, "spine": (0, 14, 0), "head": (0, 20, 0), "lh": (-.12, 1.0, .20), "rh": (.12, 1.02, .22)}),
            (1.30, {**settled, "pitch": 10, "spine": (0, 12, 0), "head": (0, 22, 0), "lh": (.16, 1.88, .26), "rh": (-.16, 1.88, .26), "le": (1, .3, .4), "re": (-1, .3, .4)}), (2.0, {**settled, "pitch": 8, "head": (0, 10, 0), "lh": (.20, 1.16, .42), "rh": (-.20, 1.16, .42)})], [("hands", .14)], **{**stroll, "keep": 1}),
    chained("shirt_swap", "break", 3, 2.8, 1.20, "ready", "ready", [(1.20, {**settled, "pitch": 9, "lh": (.14, 1.16, .56), "rh": (-.14, 1.18, .54), "lf": (.13, .079, .14)}), (1.90, {**settled, "pitch": 6, "lh": (.12, 1.20, .34), "rh": (-.12, 1.20, .34), "lf": (.13, .079, .14)})], [("hands", .12)], captures=["18_01", "79_06"], **{**stroll, "keep": 1}),
    chained("clap_start", "break", 2, 2.4, .90, "ready", "ready", [(t, {**settled, "pelvis": (0, .92, 0), "pitch": 12, "head": (0, -18, 0), "lh": (w, 1.24, .44), "rh": (-w, 1.24, .44)}) for t, w in ((.65, .20), (.90, .04), (1.15, .20), (1.40, .04), (1.65, .20))], [("hands", .10)], captures=["13_26"], note="hard claps to start the half", **stroll),
    chained("stretch_side", "break", 3, 3.4, 1.40, "ready", "ready", [(1.40, {**settled, "roll": 4, "spine": (0, 0, 22), "head": (0, 0, 8), "lh": (.36, .74, .06), "rh": (.16, 2.02, .06), "re": (-1, .6, 0), "lf": (.24, .079, 0), "rf": (-.24, .079, 0)}),
            (2.10, {**settled, "roll": 4, "spine": (0, 0, 24), "head": (0, 0, 8), "lh": (.38, .70, .06), "rh": (.20, 2.0, .06), "re": (-1, .6, 0), "lf": (.24, .079, 0), "rf": (-.24, .079, 0)})], [(RH, .16)], sided=True, captures=["42_01", "77_21", "83_22"], **{**stroll, "keep": 1}),
    chained("walk_to_tunnel", "break", 2, 2.4, 1.0, "jog", "tired", [(1.0, {**settled, "pitch": 14, "spine": (0, 10, 0), "head": (0, 10, 0), "lf": (.11, .079, .16), "rf": (-.11, .20, -.24), "rt": (0, 40, 0)})], [("Hips", .14)], [(.5, 2.4), (1.2, 1.4), (1.8, .85)], note="the whistle goes: jog dies into a tired walk", **stroll),
    chained("jog_out", "break", 2, 2.0, .80, "walk", "jog", [(.80, {**settled, "pitch": 12, "head": (0, -6, 0), "lf": (.10, .079, .10), "rf": (-.10, .26, -.30), "rt": (0, 46, 0), "lh": (.32, 1.10, -.08), "rh": (-.32, 1.14, .30)})], [("Hips", .14)], [(.5, 1.4), (1.2, 2.5)], captures=["127_04"], **{**stroll, "keep": 1}),
]

subs = [
    loop("sub_wait", "subs", 2, Steps(3.2, left=(0, .92), right=(.5, .92), at=((.14, .02), (-.14, -.02)), hips=.965, sway=.05, lift=.05, pitch=4, head=lambda p: (20 * sin(tau * p), 2, 0),
                                        lh=lambda p: (.30, -.06 + .05 * sin(2 * tau * p), .10), rh=lambda p: (-.30, -.06 - .05 * sin(2 * tau * p), .10)), captures=["40_10", "40_11", "77_02"], note="shakes his arms loose at the line"),
    chained("sub_five_on", "subs", 2, 2.2, .90, "walk", "jog", [(.55, dict(rh=(-.28, .40, .28), head=(-14, -4, 0))), (.90, {**settled, "pitch": 5, "yaw": -4, "head": (-16, -4, 0), "rh": (-.32, 1.66, .50), "lf": (.11, .079, .12), "rf": (-.11, .14, -.22), "rt": (0, 34, 0)}),
            (1.35, {**settled, "pitch": 12, "lh": (.32, 1.10, .26), "rh": (-.32, 1.06, -.06), "lf": (.10, .24, -.30), "rf": (-.10, .079, .08), "lt": (0, 46, 0)})], [(RH, .12)], [(.9, 1.2), (1.7, 2.7)], note="touches hands with the man coming off and runs on", **stroll),
    chained("sub_five_off", "subs", 2, 2.6, 1.10, "tired", "tired", [(.70, dict(rh=(-.28, .40, .28), head=(-14, 0, 0))), (1.10, dict(rh=(-.32, .68, .48), head=(-18, -4, 0))), (1.45, dict(rh=(-.32, .40, .30), head=(-22, 0, 0)))], [(RH, .12)], **stroll),
    chained("sub_clap_off", "subs", 2, 2.8, 1.20, "slow", "slow", [(t, dict(lh=(w, .74, .30), rh=(-w, .74, .30), le=(1, -.2, .2), re=(-1, -.2, .2), head=(20, -10, 0))) for t, w in ((.95, .16), (1.20, .04), (1.45, .16), (1.70, .04), (1.95, .16))], [("hands", .14)], sided=True, note="jogs off clapping the stand", **stroll),
    chained("sub_wave", "subs", 3, 2.6, 1.10, "walk", "walk", [(.85, dict(rh=(-.34, .96, .10), head=(-24, -12, 0), spine=(-12, -2, 0))), (1.20, dict(rh=(-.22, .98, .12), head=(-26, -12, 0), spine=(-12, -2, 0))), (1.55, dict(rh=(-.38, .94, .10), head=(-24, -12, 0), spine=(-12, -2, 0)))], [(RH, .14)], captures=["111_37", "113_27"], **{**stroll, "keep": 1}),
    chained("sub_on", "subs", 2, 2.2, .70, "ready", "run", [(.45, {**settled, "pelvis": (0, .90, 0), "pitch": 14, "lh": (.18, 1.20, .40), "rh": (-.18, 1.20, .40)}), (.70, {**settled, "pelvis": (0, .91, 0), "pitch": 12, "lh": (.04, 1.24, .42), "rh": (-.04, 1.24, .42), "rf": (-.12, .12, -.16), "rt": (0, 34, 0)})], [("hands", .12)], [(.7, .8), (1.7, 4.0)], note="one clap and away", **stroll),
]

carried = dict(gk_smother=0, stretch_ball=.9, hurdle=3.4, knee_slide=0, hug_in=0)
keeper, ball, moments = ([along(c, carried[c.name]) if c.name in carried else c for c in g] for g in (keeper, ball, moments))

waves = [
    ("shots", lambda c: c.group in ("shot", "after")),
    ("footwork", lambda c: c.tier == 1 and c.kind in ("loop", "pass")),
    ("breaks", lambda c: c.group in ("break", "subs") or c.name in ("walk_tired", "walk_hips", "handshake", "high_five", "hug_hold", "warm_quad", "warm_knees")),
    ("keeper", lambda c: c.group == "keeper"),
    ("rest", lambda c: True),
]


def wave(clip):
    return next(i for i, (_, has) in enumerate(waves) if has(clip))


clips = sorted(shots + breaks + subs + loops + passes + keeper + ball + moments, key=lambda c: (wave(c), c.tier))
by_name = {c.name: c for c in clips}
assert len(by_name) == len(clips)
# One of each kind: a travelling loop, a standing loop, two turns, a start, a dive, a kick and a moment.
smoke = ["shot_driven", "walk_drink", "gk_shuffle", "idle_shift", "turn_90_jog", "turn_180_sprint", "start_sprint", "gk_far_low", "knee_slide"]
captures = sorted({t for c in clips for t in c.captures})

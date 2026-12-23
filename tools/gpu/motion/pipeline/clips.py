"""What to make: prompts, key poses, contact times and the goals each candidate is judged on.

Sided clips are written for the player's left (+X) and generated on both sides; right-hand takes
are mirrored back before judging, so every take competes and the game mirrors the winner at will.
Keys are hand-authored poses. `ee` names the hands or feet that must arrive; `aims` are what the
score measures at the contact: joint, target, tolerance in metres (None leaves an axis free).
"""
from dataclasses import dataclass, field

ready = dict(pelvis=(0, .86, 0), pitch=22, spine=(0, 8, 0), head=(0, -22, 0),
             lh=(.36, .92, .42), rh=(-.36, .92, .42), lf=(.24, .079, -.02), rf=(-.24, .079, -.02))
stand = dict(pelvis=(0, .99, 0), pitch=2, lf=(.12, .079, 0), rf=(-.12, .079, 0),
             lh=(.27, .86, .10), rh=(-.27, .86, .10))


def key(t, base=None, ee=(), **change):
    return dict(t=t, ee=ee, pose={**(base or {}), **change})


@dataclass
class Clip:
    name: str
    group: str
    seconds: float
    contact: float
    prompts: list
    keys: list
    aims: list
    start: str = "stand"          # stand, run, floor
    end: str = "stand"            # stand, floor, free
    sided: bool = False
    keep: int = 1                 # takes exported
    window: float = .25           # seconds the contact may move
    event: str = "contact"
    low: tuple = None             # (from second, hips below) the body must have gone down
    high: tuple = None            # (from second, hips above) the body must have risen
    travel: tuple = None          # hips x, z at the end, for the path constraint
    captures: list = field(default_factory=list)  # CMU takes worth searching
    note: str = ""


def shifted(pose, x=0, z=0):
    out = dict(pose)
    for k in ("pelvis", "lh", "rh", "lf", "rf"):
        if k in out:
            a = out[k]
            out[k] = (a[0] + x, a[1], a[2] + z)
    return out


LH, RH, LF, RF = "LeftHand", "RightHand", "LeftFoot", "RightFoot"
hands = (LH, RH)


def lying(x, z=0):
    """On the left side after a dive, ball gathered in front of the chest."""
    return dict(pelvis=(x, .17, z), roll=88, spine=(0, 12, -4), head=(0, -8, -14),
                lh=(x + .58, .12, z + .34), rh=(x + .52, .33, z + .36),
                lf=(x - .62, .09, z + .20), rf=(x - .72, .27, z - .08),
                lk=(.2, 0, 1), rk=(.1, .1, 1), lt=(0, 40, 80), rt=(0, 40, 80))


def hug(x, y, z):
    return dict(lh=(x + .10, y, z), rh=(x - .10, y + .05, z), le=(.6, -.8, -.2), re=(-.6, -.8, -.2))


keeper = [
    Clip("save_low", "keeper", 2.1, .62, [
        "A person quickly dives sideways to the left low along the ground with both arms stretched out and lands on their left side.",
        "A person collapses to the left onto their side and reaches out low with both hands to stop a rolling ball.",
        "A goalkeeper dives low to the left and blocks a ball on the ground with both hands.",
    ], [
        key(0, ready),
        key(.62, ee=hands, pelvis=(.62, .38, .05), roll=68, spine=(0, 8, 8), head=(0, -6, -20),
            lh=(1.38, .14, .30), rh=(1.30, .32, .30), lf=(.02, .10, .06), rf=(-.22, .30, -.05),
            lk=(.6, .1, 1), rk=(.4, .5, 1), lt=(0, 30, 50), rt=(0, 40, 50)),
        key(1.15, lying(.92)),
    ], [("hands", (1.33, .22, .30), .22), ("Hips", (.65, .38, None), .25)],
        end="floor", sided=True, keep=2, low=(.8, .32)),
    Clip("save_mid", "keeper", 2.3, .70, [
        "A person dives sideways to the left through the air with both arms stretched out and lands on their left side on the ground.",
        "A person leaps to the left, body horizontal in the air, reaching with both hands, then falls onto their side.",
        "A goalkeeper dives to the left to catch a ball at waist height with both hands.",
    ], [
        key(0, ready),
        key(.36, pelvis=(.34, .72, .06), roll=30, pitch=14, head=(0, -10, -12), lh=(.80, .95, .42), rh=(.32, .92, .46),
            lf=(.42, .079, .05), rf=(-.24, .10, -.04), rt=(0, 30, 0)),
        key(.70, ee=hands, pelvis=(1.05, .86, .08), roll=76, spine=(0, 4, 8), head=(0, -6, -20),
            lh=(1.86, .98, .32), rh=(1.80, 1.14, .32), lf=(.36, .42, .02), rf=(.26, .82, -.08),
            lk=(.3, .2, 1), rk=(.3, .6, 1), lt=(0, 40, 60), rt=(0, 40, 60)),
        key(1.20, lying(1.62)),
    ], [("hands", (1.83, 1.06, .32), .25), ("Hips", (1.05, .86, None), .25)],
        end="floor", sided=True, keep=2, low=(1.05, .32), captures=["127_23", "127_24", "128_10", "128_11"]),
    Clip("save_high", "keeper", 2.6, .76, [
        "A person jumps up and to the left, stretching one arm high above their head to reach something, then lands on their side on the ground.",
        "A person dives high to the left with both arms stretched above the head and falls onto their left side.",
        "A goalkeeper leaps high to the left to tip a ball over with a fully stretched body.",
    ], [
        key(0, ready),
        key(.40, pelvis=(.36, .74, .06), roll=18, pitch=16, head=(0, -24, -6), lh=(.72, 1.05, .42), rh=(.18, 1.0, .46),
            lf=(.40, .079, .05), rf=(-.24, .10, -.04), rt=(0, 30, 0)),
        key(.76, ee=hands, pelvis=(.98, 1.34, .08), roll=48, spine=(0, -4, 8), head=(0, -14, -10),
            lh=(1.66, 2.12, .30), rh=(1.50, 2.20, .30), lf=(.52, .56, -.02), rf=(.22, .86, -.10),
            lk=(.3, 0, 1), rk=(.2, .4, 1), lt=(0, 45, 40), rt=(0, 45, 40)),
        key(1.42, lying(1.72)),
    ], [("hands", (1.58, 2.16, .30), .28), ("Hips", (.98, 1.34, None), .25)],
        end="floor", sided=True, keep=2, low=(1.25, .32), high=(.5, 1.15)),
    Clip("catch_chest", "keeper", 1.7, .60, [
        "A person catches a ball at chest height with both hands and hugs it to their chest.",
        "A person standing catches a ball thrown at their chest and holds it.",
    ], [
        key(0, ready),
        key(.60, ee=hands, pelvis=(0, .90, .04), pitch=10, head=(0, 6, 0), lh=(.12, 1.26, .50), rh=(-.12, 1.26, .50),
            lf=(.18, .079, .02), rf=(-.18, .079, .02)),
        key(1.15, stand, ee=hands, pelvis=(0, .94, .05), pitch=8, **hug(0, 1.24, .30)),
    ], [("hands", (0, 1.26, .50), .14)], captures=["143_20", "33_01", "34_01"]),
    Clip("gather_low", "keeper", 2.2, .72, [
        "A person bends down, scoops a ball up from the ground with both hands and holds it against their chest.",
        "A person kneels on one knee to pick up a rolling ball with both hands, then stands up holding it to the chest.",
    ], [
        key(0, ready),
        key(.72, ee=hands, pelvis=(0, .52, -.02), pitch=62, spine=(0, 26, 0), head=(0, -40, 0),
            lh=(.11, .16, .52), rh=(-.11, .16, .52), lf=(.14, .079, .16), rf=(-.16, .10, -.24), rt=(0, 40, 0),
            lk=(.25, 0, 1), rk=(-.35, -.4, 1)),
        key(1.65, stand, ee=hands, pelvis=(0, .94, .05), pitch=8, **hug(0, 1.24, .30)),
    ], [("hands", (0, .16, .52), .16)], low=(.5, .68)),
    Clip("catch_high", "keeper", 1.9, .72, [
        "A person jumps straight up and catches a ball above their head with both hands, then lands on their feet.",
        "A person leaps up with one knee raised, reaches overhead with both arms and lands holding a ball.",
    ], [
        key(0, ready),
        key(.72, ee=hands, pelvis=(0, 1.34, .14), pitch=-2, head=(0, -26, 0), lh=(.12, 2.30, .34), rh=(-.12, 2.30, .34),
            lf=(.12, .62, .34), lk=(.1, 0, 1), rf=(-.12, .42, .02), lt=(0, 20, 0), rt=(0, 45, 0)),
        key(1.40, stand, ee=hands, pelvis=(0, .90, .20), pitch=12, lf=(.18, .079, .20), rf=(-.18, .079, .14), **hug(0, 1.25, .46)),
    ], [("hands", (0, 2.30, .34), .20), ("Hips", (None, 1.34, None), .16)], high=(.4, 1.16),
        captures=["13_10", "13_12", "14_07", "14_08"]),
    Clip("parry", "keeper", 1.5, .50, [
        "A person steps to the left and pushes a ball away hard with both palms at head height.",
        "A person quickly throws both hands up to the left to block a ball and pushes it away.",
    ], [
        key(0, ready),
        key(.50, ee=hands, pelvis=(.26, .92, .05), roll=14, pitch=6, head=(14, -8, -6), lh=(.86, 1.62, .42), rh=(.60, 1.66, .48),
            lf=(.46, .079, .06), rf=(-.24, .11, -.04), rt=(0, 35, 0)),
        key(1.2, shifted(stand, .28)),
    ], [("hands", (.73, 1.64, .45), .2)], sided=True, end="free"),
    Clip("save_rise", "keeper", 2.0, 1.45, [
        "A person lying on their left side on the ground pushes up with their hands and gets back to their feet.",
        "A person gets up quickly from lying on their side to a standing position.",
    ], [
        key(0, lying(0)),
        key(.70, pelvis=(-.10, .42, .10), roll=30, pitch=38, spine=(0, 10, 0), head=(0, -30, -10), lh=(.42, .06, .42), rh=(-.05, .50, .52),
            lf=(-.28, .10, .02), rf=(-.34, .079, .46), lk=(.4, -.6, .8), rk=(-.3, .3, 1), lt=(0, 50, 0)),
        key(1.45, shifted(stand, -.12, .28)),
    ], [("Hips", (None, .95, None), .10)], start="floor", sided=True, event="upright", window=.4,
        captures=["140_03", "140_04", "111_06", "111_07", "111_08", "77_16", "77_17"]),
    Clip("throw_over", "keeper", 1.9, .95, [
        "A person holding a ball steps forward and throws it far overarm with their right hand.",
        "A person throws a ball with a long overarm bowling throw with the right arm.",
    ], [
        key(0, stand, ee=hands, **hug(0, 1.22, .30)),
        key(.62, pelvis=(0, .92, .18), yaw=-38, pitch=-8, roll=-6, head=(34, 0, 0), lh=(.30, 1.52, .72), rh=(-.62, 1.18, -.42),
            lf=(.14, .16, .52), rf=(-.12, .079, -.10), lt=(30, -12, 0)),
        key(.95, ee=(RH,), pelvis=(.02, .94, .52), yaw=6, pitch=14, head=(0, -10, 0), lh=(.36, 1.02, .42), rh=(-.22, 1.92, .78),
            lf=(.12, .079, .74), rf=(-.16, .14, -.06), rt=(0, 45, 0)),
        key(1.55, shifted(stand, 0, .78)),
    ], [("RightHand", (-.22, 1.92, .78), .22)], event="release", end="free", captures=["143_20", "143_22", "33_01", "34_01", "111_33", "113_24"]),
    Clip("throw_under", "keeper", 1.8, .85, [
        "A person bends their knees, steps forward and rolls a ball along the ground underarm with their right hand.",
        "A person bowls a ball underarm along the floor with the right hand.",
    ], [
        key(0, stand, ee=hands, **hug(0, 1.18, .30)),
        key(.50, pelvis=(0, .84, .18), yaw=-20, pitch=18, head=(18, -10, 0), lh=(.34, .92, .48), rh=(-.44, .82, -.42),
            lf=(.12, .12, .56), rf=(-.14, .10, -.12)),
        key(.85, ee=(RH,), pelvis=(0, .62, .48), pitch=46, spine=(0, 14, 0), head=(0, -40, 0), lh=(.36, .72, .60), rh=(-.22, .22, .98),
            lf=(.14, .079, .74), rf=(-.18, .13, -.18), rt=(0, 45, 0), rk=(-.2, -.4, 1)),
        key(1.5, shifted(stand, 0, .66)),
    ], [("RightHand", (-.22, .22, .98), .2)], event="release", end="free"),
    Clip("punt", "keeper", 2.0, .95, [
        "A person holding a ball drops it and kicks it high into the air with their right foot.",
        "A person takes a step, drops a ball from their hands and punts it far with the right leg swinging up.",
    ], [
        key(0, stand, ee=hands, lh=(.12, 1.08, .42), rh=(-.12, 1.08, .42)),
        key(.95, ee=(RF,), pelvis=(0, .97, .62), pitch=-16, yaw=6, head=(0, 22, 0), lh=(.62, 1.22, .72), rh=(-.52, 1.10, .28),
            lf=(.10, .079, .54), rf=(-.10, .62, 1.26), rt=(0, 20, 0)),
        key(1.7, shifted(stand, 0, 1.12)),
    ], [("RightFoot", (-.10, .62, 1.26), .22)], event="kick", end="free"),
]

defending = [
    Clip("tackle_stand", "defending", 1.4, .48, [
        "A person lunges forward low and blocks a ball on the ground with the inside of their right foot.",
        "A person steps in and pokes a ball away with their right foot, knees bent.",
    ], [
        key(0, ready, pelvis=(0, .90, 0)),
        key(.48, ee=(RF,), pelvis=(0, .76, .42), pitch=16, head=(0, 10, 0), lh=(.52, .92, .52), rh=(-.50, .90, .20),
            lf=(.16, .079, .18), rf=(-.08, .10, 1.00), rt=(-50, 0, 0)),
        key(1.1, shifted(stand, 0, .55)),
    ], [("RightFoot", (-.08, .10, 1.00), .16)], end="free"),
    Clip("tackle_slide", "defending", 1.7, .72, [
        "A person running forward drops and slides along the ground on their left side with the right leg stretched out in front.",
        "A person does a slide tackle, sliding on the hip with one leg extended forward.",
        "A running person slides feet first along the floor like a baseball slide.",
    ], [
        key(0, pelvis=(0, .92, 0), pitch=12, lh=(.30, 1.05, .30), rh=(-.34, .92, -.22), lf=(.10, .28, -.52), rf=(-.10, .10, .22), lt=(0, 60, 0)),
        key(.72, ee=(RF,), pelvis=(0, .20, 1.95), pitch=-38, roll=12, head=(0, 34, -6), lh=(.48, .10, 1.42), rh=(-.46, .74, 2.05),
            lf=(.30, .13, 2.20), rf=(-.06, .16, 2.80), lk=(1, .2, .5), rk=(-.2, 1, .2), lt=(60, 40, 60), rt=(0, -50, 0)),
        key(1.35, pelvis=(0, .18, 2.75), pitch=-30, roll=12, head=(0, 28, -6), lh=(.50, .08, 2.25), rh=(-.42, .60, 2.85),
            lf=(.30, .12, 3.0), rf=(-.06, .13, 3.58), lk=(1, .2, .5), rk=(-.2, 1, .2), lt=(60, 40, 60), rt=(0, -50, 0)),
    ], [("RightFoot", (-.06, .16, 2.80), .30), ("Hips", (None, .20, None), .12)],
        start="run", end="floor", keep=2, low=(.6, .34)),
    Clip("tackle_rise", "defending", 1.6, 1.15, [
        "A person sitting on the ground with one leg stretched out gets up quickly to their feet.",
        "A person pushes off the floor from a sitting slide and stands up.",
    ], [
        key(0, pelvis=(0, .18, 0), pitch=-30, roll=12, head=(0, 28, -6), lh=(.50, .08, -.50), rh=(-.42, .60, .10),
            lf=(.30, .12, .25), rf=(-.06, .13, .83), lk=(1, .2, .5), rk=(-.2, 1, .2), lt=(60, 40, 60), rt=(0, -50, 0)),
        key(1.15, shifted(stand, 0, .52)),
    ], [("Hips", (None, .95, None), .10)], start="floor", event="upright", window=.35,
        captures=["111_06", "111_07", "111_08", "140_08", "140_09", "77_18"]),
    Clip("stumble", "defending", 1.8, .35, [
        "A person walking forward trips, stumbles with their arms flailing and regains their balance.",
        "A person jogging is knocked off balance, staggers forward several steps and recovers.",
    ], [
        key(0, pelvis=(0, .94, 0), pitch=10, lh=(.30, 1.0, .26), rh=(-.32, .94, -.12), lf=(.10, .12, -.36), rf=(-.10, .079, .18), lt=(0, 40, 0)),
        key(.35, pelvis=(0, .84, .55), pitch=36, spine=(0, 14, 0), head=(0, -24, 0), lh=(.62, 1.12, .88), rh=(-.60, .98, .72),
            lf=(.12, .14, .40), rf=(-.12, .10, -.08), rt=(0, 45, 0)),
        key(1.55, shifted(stand, 0, 1.75)),
    ], [("Chest", (None, 1.0, None), .16)], start="run", end="free", window=.3, event="hit",
        travel=(0, 1.75), captures=["22_12", "104_13", "91_59", "105_59"]),
    Clip("fall", "defending", 2.0, .80, [
        "A running person is tripped and falls forward onto the ground, landing on their hands and chest.",
        "A person trips over something while jogging and falls down flat on the ground.",
    ], [
        key(0, pelvis=(0, .94, 0), pitch=12, lh=(.30, 1.0, .26), rh=(-.32, .94, -.12), lf=(.10, .12, -.36), rf=(-.10, .079, .18), lt=(0, 40, 0)),
        key(.80, ee=hands, pelvis=(0, .30, 1.35), pitch=78, head=(0, -34, 0), lh=(.34, .06, 1.98), rh=(-.34, .06, 1.98),
            lf=(.12, .18, .55), rf=(-.14, .12, .62), lk=(0, -1, .2), rk=(0, -1, .2), lt=(0, 70, 0), rt=(0, 70, 0)),
        key(1.4, pelvis=(0, .13, 1.62), pitch=88, head=(0, -20, 0), lh=(.42, .05, 2.05), rh=(-.40, .05, 2.10),
            lf=(.16, .10, .78), rf=(-.16, .10, .80), lk=(0, -1, .1), rk=(0, -1, .1), lt=(0, 85, 0), rt=(0, 85, 0)),
    ], [("hands", (0, .06, None), .14)], start="run", end="floor", event="land", low=(1.2, .30),
        captures=["90_16", "90_18", "85_15", "88_04"]),
]

ball = [
    Clip("trap", "ball", 1.3, .45, [
        "A person lifts their right foot and softly stops a rolling ball with it.",
        "A person controls a ball with the inside of the right foot and settles it on the ground.",
    ], [
        key(0, ready, pelvis=(0, .92, 0), pitch=12),
        key(.45, ee=(RF,), pelvis=(.04, .93, .02), pitch=8, head=(0, 16, 0), lh=(.46, .98, .22), rh=(-.46, .98, .12),
            lf=(.12, .079, 0), rf=(-.10, .15, .40), rt=(-55, -8, 0)),
        key(1.0, stand),
    ], [("RightFoot", (-.10, .15, .40), .13)]),
    Clip("chest_control", "ball", 1.4, .45, [
        "A person leans back with arms spread and cushions a ball on their chest, then looks down at it.",
        "A person puffs out the chest and leans backwards with bent knees to receive a ball on the chest.",
    ], [
        key(0, ready, pelvis=(0, .92, 0), pitch=8),
        key(.45, ee=hands, pelvis=(0, .88, .10), pitch=-14, spine=(0, -16, 0), head=(0, 34, 0), lh=(.62, 1.18, -.02), rh=(-.62, 1.18, -.02),
            lf=(.20, .079, .06), rf=(-.20, .10, -.10), rt=(0, 20, 0)),
        key(1.1, stand, head=(0, 24, 0)),
    ], [("Chest", (0, None, .04), .16), ("hands", (0, 1.18, None), .22)]),
    Clip("dribble_touch", "ball", 1.2, .50, [
        "A person jogs forward and taps a ball ahead with the outside of their right foot without stopping.",
        "A person dribbles a ball while jogging, nudging it forward with the right foot.",
    ], [
        key(.50, ee=(RF,), pelvis=(0, .92, 1.30), pitch=12, head=(0, 14, 0), lh=(.34, 1.08, 1.54), rh=(-.36, .92, 1.10),
            lf=(.09, .11, .96), rf=(-.09, .13, 1.78), lt=(0, 35, 0), rt=(12, 12, 0)),
    ], [("RightFoot", (-.09, .13, 1.78), .22)], start="run", end="free", travel=(0, 3.1)),
    Clip("cut", "ball", 1.4, .58, [
        "A running person plants their right foot and cuts sharply to the left, changing direction.",
        "A person jogging forward suddenly pushes off the right foot and turns left at full speed.",
    ], [
        key(.58, ee=(RF,), pelvis=(.02, .80, 1.35), roll=20, pitch=14, yaw=22, head=(20, 0, -8), lh=(.36, 1.05, 1.60), rh=(-.46, .96, 1.20),
            lf=(.16, .22, 1.20), rf=(-.36, .079, 1.55), rt=(10, 0, 0)),
    ], [("RightFoot", (-.36, .08, 1.55), .26)], start="run", end="free", sided=True, travel=(1.5, 1.9)),
    Clip("shield", "ball", 2.0, .60, [
        "A person stands sideways with knees bent and wide feet, arms out, holding off someone pushing from behind.",
        "A person braces low with their arms spread, protecting something in front of them with their body.",
    ], [
        key(0, ready, pelvis=(0, .90, 0), pitch=10),
        key(.60, ee=hands, pelvis=(0, .78, -.02), pitch=20, head=(0, 6, 0), lh=(.66, .98, -.10), rh=(-.66, .98, -.10),
            lf=(.34, .079, .10), rf=(-.34, .079, -.12)),
        key(1.6, pelvis=(.03, .78, -.05), pitch=20, head=(0, 6, 0), lh=(.66, 1.0, -.12), rh=(-.66, .96, -.12),
            lf=(.34, .079, .10), rf=(-.34, .079, -.12)),
    ], [("Hips", (0, .78, None), .12), ("hands", (0, .98, -.10), .24)], end="free", event="brace"),
    Clip("header_stand", "ball", 1.3, .50, [
        "A person leans back and snaps their head forward to head a ball.",
        "A standing person heads a ball forward with their forehead.",
    ], [
        key(0, ready, pelvis=(0, .92, 0), pitch=6),
        key(.30, pelvis=(0, .90, -.02), pitch=-12, spine=(0, -10, 0), head=(0, 6, 0), lh=(.42, 1.12, .34), rh=(-.42, 1.12, .34),
            lf=(.16, .079, .16), rf=(-.16, .11, -.24), rt=(0, 30, 0)),
        key(.50, ee=(), pelvis=(0, .92, .10), pitch=14, spine=(0, 12, 0), head=(0, -8, 0), lh=(.46, .98, -.02), rh=(-.46, .98, -.02),
            lf=(.16, .079, .16), rf=(-.16, .12, -.24), rt=(0, 35, 0)),
        key(1.0, stand, pelvis=(0, .97, .10)),
    ], [("Head", (0, 1.50, .38), .14)]),
    Clip("header_jump", "ball", 1.8, .72, [
        "A person takes a step, jumps up high and heads a ball forward, then lands on their feet.",
        "A person leaps into the air and snaps the head forward to hit a ball with the forehead.",
    ], [
        key(0, ready, pelvis=(0, .90, 0), pitch=10),
        key(.72, ee=(), pelvis=(0, 1.36, .40), pitch=10, spine=(0, 14, 0), head=(0, -6, 0), lh=(.50, 1.48, .36), rh=(-.50, 1.44, .28),
            lf=(.12, .54, .10), rf=(-.12, .48, -.02), lt=(0, 45, 0), rt=(0, 45, 0)),
        key(1.35, shifted(stand, 0, .62), pelvis=(0, .88, .62), pitch=14),
    ], [("Head", (0, 1.98, .66), .20)], high=(.4, 1.18), captures=["13_10", "49_02", "49_03"]),
    Clip("throw_in", "ball", 1.8, .85, [
        "A person holds a ball with both hands behind their head and throws it forward over the head.",
        "A person takes a soccer throw-in with both hands from behind the head.",
    ], [
        key(0, stand, ee=hands, lh=(.12, 1.30, .36), rh=(-.12, 1.30, .36)),
        key(.55, ee=hands, pelvis=(0, .93, .04), pitch=-10, spine=(0, -14, 0), head=(0, 12, 0), lh=(.13, 1.74, -.20), rh=(-.13, 1.74, -.20),
            le=(.8, .5, .6), re=(-.8, .5, .6), lf=(.12, .079, .22), rf=(-.12, .11, -.22), rt=(0, 30, 0)),
        key(.85, ee=hands, pelvis=(0, .93, .20), pitch=16, spine=(0, 14, 0), head=(0, -8, 0), lh=(.14, 1.88, .82), rh=(-.14, 1.88, .82),
            lf=(.12, .079, .22), rf=(-.12, .13, -.18), rt=(0, 45, 0)),
        key(1.45, stand, pelvis=(0, .97, .22), lf=(.12, .079, .24), rf=(-.12, .079, .10)),
    ], [("hands", (0, 1.88, .82), .18)], event="release", captures=["143_22", "33_01"]),
]

reactions = [
    Clip("goal_run", "reaction", 2.4, 1.0, [
        "A happy person runs forward with both arms spread wide like airplane wings, celebrating.",
        "An excited person runs with their arms stretched out to the sides in celebration.",
    ], [
        key(1.0, ee=hands, pelvis=(0, .95, 3.0), pitch=8, lh=(.72, 1.42, 2.96), rh=(-.72, 1.42, 2.96), lf=(.10, .12, 2.62), rf=(-.10, .12, 3.36), lt=(0, 40, 0)),
    ], [("hands", (0, 1.42, None), .22)], start="run", end="free", travel=(0, 7.0), event="beat", window=.5),
    Clip("goal_jump", "reaction", 1.9, .75, [
        "An excited person jumps up and punches the air with their right fist, celebrating a win.",
        "A person leaps and pumps their fist above the head in victory.",
    ], [
        key(.75, ee=(RH,), pelvis=(0, 1.26, .20), pitch=-4, head=(0, -14, 0), lh=(.40, 1.26, .34), rh=(-.24, 2.12, .42),
            lf=(.12, .44, -.16), rf=(-.12, .50, .30), lt=(0, 50, 0), rt=(0, 30, 0)),
    ], [("RightHand", (-.24, 2.12, None), .22)], high=(.4, 1.12), event="beat", window=.4, captures=["49_02"]),
    Clip("goal_fists", "reaction", 2.2, .90, [
        "A person clenches both fists, bends their knees and roars in celebration.",
        "An angry happy person shakes both fists in front of the body, celebrating a victory.",
    ], [
        key(.90, ee=hands, pelvis=(0, .82, 0), pitch=16, head=(0, -22, 0), lh=(.40, 1.08, .38), rh=(-.40, 1.08, .38),
            lf=(.24, .079, .06), rf=(-.24, .079, -.06)),
    ], [("hands", (0, 1.08, .38), .20)], event="beat", window=.5),
    Clip("miss_hands", "reaction", 2.4, .80, [
        "A disappointed person puts both hands on their head in disbelief.",
        "A frustrated person grabs their head with both hands and looks up.",
    ], [
        key(.80, ee=hands, pelvis=(0, .98, 0), pitch=-3, head=(0, -10, 0), lh=(.15, 1.70, .06), rh=(-.15, 1.70, .06), le=(1, .1, .6), re=(-1, .1, .6)),
    ], [("hands", (0, 1.70, .06), .14)], event="beat", window=.5),
    Clip("miss_knees", "reaction", 2.6, 1.10, [
        "A sad person sinks down onto their knees and drops their head in disappointment.",
        "A person falls to their knees in despair.",
    ], [
        key(1.10, ee=(), pelvis=(0, .56, .04), pitch=8, spine=(0, 14, 0), head=(0, 26, 0), lh=(.24, .58, .26), rh=(-.24, .58, .26),
            lf=(.13, .10, -.36), rf=(-.13, .10, -.36), lk=(.05, -1, .5), rk=(-.05, -1, .5), lt=(0, 80, 0), rt=(0, 80, 0)),
    ], [("Hips", (None, .56, None), .14)], end="free", low=(1.0, .72), event="beat", window=.5),
    Clip("card_protest", "reaction", 2.6, .90, [
        "An angry person argues with both arms spread and palms up, complaining about an unfair decision.",
        "A person protests in disbelief, throwing their arms out to the sides and shaking their head.",
    ], [
        key(.90, ee=hands, pelvis=(0, .97, .06), pitch=8, head=(0, -8, 0), lh=(.52, 1.16, .40), rh=(-.52, 1.16, .40), lf=(.14, .079, .16), rf=(-.14, .079, -.10)),
    ], [("hands", (0, 1.16, .40), .20)], end="free", event="beat", window=.5),
    Clip("injury", "reaction", 3.0, 1.40, [
        "An injured person sits on the ground holding their left shin in pain.",
        "A hurt person rolls on the ground clutching their knee with both hands.",
    ], [
        key(1.40, ee=hands, pelvis=(0, .15, 0), pitch=-18, spine=(0, 34, 0), head=(0, 22, 0), lh=(.20, .46, .44), rh=(.02, .44, .46),
            lf=(.14, .16, .60), rf=(-.18, .10, .86), lk=(.1, 1, .2), rk=(-.1, 1, .2), lt=(0, -20, 0), rt=(0, -50, 0)),
    ], [("hands", (.11, .45, .45), .18), ("Hips", (None, .15, None), .10)], start="floor", end="floor", event="beat", window=.8),
]

clips = keeper + defending + ball + reactions
by_name = {c.name: c for c in clips}
# Exercise every stage quickly: a dive, a tackle, a header and a reaction.
smoke = ["save_mid", "tackle_stand", "header_jump", "miss_hands"]


def mirrored_text(s):
    return s.replace("left", "\0").replace("right", "left").replace("\0", "right")

"""A capsule body with the skeleton's exact proportions, for simulation and for previews."""
import numpy as np

from rig import joints, parent, radius, unit

mass = [9.5, 4.5, 5.5, 15.0, 1.2, 4.6, 1.2, 2.1, 1.3, .55, 1.2, 2.1, 1.3, .55,
        8.6, 3.6, .85, .22, 8.6, 3.6, .85, .22]
# Newton metres per radian, damping and the most torque a strong athlete can give each joint.
gains = {"Spine1": (700, 60, 300), "Spine2": (700, 60, 300), "Chest": (700, 60, 300), "Neck1": (120, 9, 60),
         "Head": (90, 6, 40), "Shoulder": (350, 30, 150), "ForeArm": (160, 11, 90), "Arm": (260, 20, 130),
         "Hand": (25, 1.6, 20), "Leg": (650, 50, 300), "Shin": (550, 40, 280), "Foot": (320, 16, 170),
         "ToeBase": (35, 1.6, 40)}


def gain(name):
    for k in ("Shoulder", "ForeArm", "ToeBase", "Shin"):
        if name.endswith(k):
            return gains[k]
    for k in ("Arm", "Hand", "Leg", "Foot"):
        if name.endswith(k):
            return gains[k]
    return gains[name]


def geoms(neutral, j):
    """Capsule ends in the joint's own frame, with a radius. One or two per joint."""
    def to(k):
        return neutral[k] - neutral[j]
    r = radius[j]
    if j == 0:
        return [((-.07, -.03, .0), (.07, -.03, .0), .105)]
    if j == 1:
        return [((-.05, .03, .0), (.05, .03, .0), .10)]
    if j == 2:
        return [((-.06, .03, .0), (.06, .03, .0), .10)]
    if j == 3:
        return [((-.08, .10, .01), (.08, .10, .01), .115), ((-.09, .18, .0), (.09, .18, .0), .085)]
    if j == 4:
        return [((0, .02, .01), to(5) * .8, .05)]
    if j == 5:
        return [((0, .06, .02), (0, .10, .025), .095)]
    if j in (6, 10):
        return [(to(j + 1) * .5, to(j + 1) * .95, .05)]
    if j in (9, 13):
        d = unit(neutral[j] - neutral[j - 1])
        return [(d * .03, d * .13, .032)]
    if j in (16, 20):
        # Heel to the ball of the foot, resting on the ground in the neutral pose.
        sole = to(j + 1)[1] - radius[j + 1]
        return [((0, sole + .03, -.05), (0, sole + .03, to(j + 1)[2]), .03),
                ((.03 if j == 16 else -.03, sole + .025, .02), (.03 if j == 16 else -.03, sole + .025, to(j + 1)[2]), .025)]
    if j in (17, 21):
        return [((-.022, 0, .01), (-.022, 0, .06), .027), ((.022, 0, .01), (.022, 0, .06), .027)]
    return [(np.zeros(3), to(j + 1), r)]


def _v(a):
    return " ".join(f"{x:.5f}" for x in np.asarray(a, float))


def mjcf(neutral, step=1 / 240, people=1, simulate=True, ball=False):
    """MuJoCo model, Y up. With simulate off it only poses bodies for a picture."""
    kids = {j: [k for k in range(22) if parent[k] == j] for j in range(-1, 22)}
    tint = ["0.86 0.30 0.24 1", "0.22 0.46 0.80 1", "0.92 0.72 0.20 1", "0.30 0.66 0.42 1"]

    def body(j, tag, color, pad):
        name = joints[j]
        off = [0, 1, 0] if j == 0 else neutral[j] - neutral[parent[j]]
        kp, kd, _ = (0, 0, 0) if j == 0 else gain(name)
        s = f'{pad}<body name="{name}{tag}" pos="{_v(off)}">\n'
        if j == 0:
            s += f'{pad} <freejoint name="root{tag}"/>\n'
        else:
            s += f'{pad} <joint name="{name}{tag}" type="ball" damping="{kd}" armature="0.02"/>\n'
        parts = geoms(neutral, j)
        for a, b, r in parts:
            s += (f'{pad} <geom type="capsule" fromto="{_v(a)} {_v(b)}" size="{r}" mass="{mass[j] / len(parts):.3f}" '
                  f'rgba="{color if j not in (5, 9, 13) else "0.87 0.68 0.55 1"}"/>\n')
        for k in kids[j]:
            s += body(k, tag, color, pad + " ")
        return s + f"{pad}</body>\n"

    people_xml = "".join(body(0, f"_{i}" if people > 1 else "", tint[i % 4], "  ") for i in range(people))
    marks = "".join(f'  <body name="ball{i}" mocap="true"><geom type="sphere" size=".11" rgba="1 1 1 1" contype="0" conaffinity="0"/></body>\n'
                    for i in range(people)) if ball else ""
    return f"""<mujoco>
 <option timestep="{step:.8f}" gravity="0 -9.81 0" integrator="implicitfast" solver="Newton" iterations="12" ls_iterations="20" cone="pyramidal"/>
 <visual><headlight ambient=".45 .45 .45" diffuse=".55 .55 .55"/><global offwidth="1600" offheight="1200"/><quality shadowsize="2048"/></visual>
 <default><geom contype="0" conaffinity="1" condim="3" friction="1.0 0.02 0.001" solref="0.012 1"/></default>
 <asset><texture type="skybox" builtin="gradient" rgb1=".62 .74 .86" rgb2=".86 .90 .94" width="256" height="256"/>
  <texture name="grass" type="2d" builtin="checker" rgb1=".33 .52 .30" rgb2=".29 .47 .27" width="256" height="256"/>
  <material name="grass" texture="grass" texrepeat="20 20" reflectance="0"/></asset>
 <worldbody>
  <light pos="3 8 4" dir="-.3 -.85 -.4" directional="true" diffuse=".5 .5 .5"/>
  <camera name="view" pos="0 1 5"/>
  <geom name="floor" type="plane" zaxis="0 1 0" size="20 20 .1" material="grass" contype="1" conaffinity="0"/>
{people_xml}{marks} </worldbody>
</mujoco>"""


def to_qpos(root, quat):
    """World rotations (..., 22, 4) x,y,z,w to MuJoCo's root pose plus parent-relative quaternions, w first."""
    from rig import inv, mul
    local = quat.copy()
    for j in range(1, 22):
        local[..., j, :] = mul(inv(quat[..., parent[j], :]), quat[..., j, :])
    local = local[..., [3, 0, 1, 2]]
    return np.concatenate([root, local.reshape(*local.shape[:-2], 88)], -1)


def from_qpos(qpos):
    from rig import mul
    local = qpos[..., 3:91].reshape(*qpos.shape[:-1], 22, 4)[..., [1, 2, 3, 0]]
    quat = local.copy()
    for j in range(1, 22):
        quat[..., j, :] = mul(quat[..., parent[j], :], local[..., j, :])
    return qpos[..., :3].copy(), quat

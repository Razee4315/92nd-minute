"""Contact sheets and short films of the takes, drawn with MuJoCo's own renderer."""
import os

import numpy as np

from body import mjcf, to_qpos
from rig import fk


class Studio:
    def __init__(self, neutral, width=320, height=240):
        import mujoco
        self.mj, self.neutral = mujoco, neutral
        self.model = mujoco.MjModel.from_xml_string(mjcf(neutral, ball=True))
        self.data = mujoco.MjData(self.model)
        self.renderer = mujoco.Renderer(self.model, height, width)

    def shot(self, root, quat, look, distance=3.6, angle=35, rise=14, ball=None):
        d, m = self.data, self.model
        d.qpos[:] = to_qpos(root, quat)
        d.mocap_pos[0] = ball if ball is not None else (0, -5, 0)
        a, e = np.radians(angle), np.radians(rise)
        back = np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)])
        right = np.cross([0, 1, 0], back)
        right /= np.linalg.norm(right)
        up = np.cross(back, right)
        m.cam_pos[0] = np.asarray(look) + back * distance
        frame = np.stack([right, up, back], 1).reshape(-1)
        self.mj.mju_mat2Quat(m.cam_quat[0], frame)
        self.mj.mj_forward(m, d)
        self.renderer.update_scene(d, camera="view")
        return self.renderer.render().copy()


def label(image, lines):
    from PIL import Image, ImageDraw
    im = Image.fromarray(image)
    draw = ImageDraw.Draw(im)
    for i, s in enumerate(lines):
        draw.text((7, 6 + i * 13), s, fill=(0, 0, 0))
        draw.text((6, 5 + i * 13), s, fill=(255, 255, 255))
    return np.asarray(im)


def ball_at(clip):
    """Where the ball is at the contact, for clips that have one."""
    name, target, _ = clip.aims[0]
    if clip.group == "reaction" or name in ("Hips", "Chest") or None in target:
        return None
    x, y, z = target
    if name == "hands":
        return (x, y, z + .10)
    if name == "Head":
        return (x, y + .08, z + .22)
    return (x, max(.11, y), z + (.22 if name == "RightFoot" else .08))


def sheet(studio, clip, takes, path, frames=8):
    """One row per take, evenly spaced frames with the contact always among them."""
    from PIL import Image
    rows = []
    for k, t in enumerate(takes):
        n = len(t["root"])
        c = int(t["contact"])
        picks = sorted(set(np.linspace(0, n - 1, frames - 1).round().astype(int).tolist() + [c]))
        middle = (t["root"].min(0) + t["root"].max(0)) / 2
        look = (middle[0], .95, middle[2])
        far = 3.9 + .9 * np.ptp(t["root"][:, [0, 2]], 0).max()
        row = [label(studio.shot(t["root"][f], t["quat"][f], look, far, ball=ball_at(clip) if f == c else None),
                     [f"{clip.name} #{k + 1}  {f / 30:.2f}s" + ("  " + clip.event.upper() if f == c else "")]
                     + ([f"score {t['total']:.2f}  {t['source']}"] if i == 0 else [])) for i, f in enumerate(picks)]
        row += [np.zeros_like(row[0])] * (frames - len(row))
        rows.append(np.concatenate(row, 1))
    Image.fromarray(np.concatenate(rows, 0)).save(path, quality=86)


def film(studio, clip, takes, path):
    """Takes side by side at normal speed, then once more at half speed."""
    import imageio.v2 as imageio
    n = max(len(t["root"]) for t in takes)
    order = [(f, 1) for f in range(n)] + [(f, 2) for f in range(n)]
    with imageio.get_writer(path, fps=30, quality=7, macro_block_size=8) as out:
        for f, slow in order:
            tiles = []
            for k, t in enumerate(takes):
                g = min(f, len(t["root"]) - 1)
                c = int(t["contact"])
                look = (t["root"][g][0], .95, t["root"][g][2])
                tiles.append(label(studio.shot(t["root"][g], t["quat"][g], look, 4.1, ball=ball_at(clip) if abs(g - c) <= 1 else None),
                                   [f"{clip.name} #{k + 1}  {t['total']:.2f}" + ("  slow" if slow == 2 else "")]))
            image = np.concatenate(tiles, 1)
            for _ in range(slow):
                out.append_data(image)


def keys_sheet(studio, neutral, clips, path, build, columns=6):
    """The hand-made key poses alone, to check them before spending GPU time."""
    from PIL import Image
    tiles = []
    for clip in clips:
        for k in clip.keys:
            root, quat = build(k)
            tiles.append(label(studio.shot(root, quat, (root[0], .95, root[2]), 4.1,
                                           ball=ball_at(clip) if abs(k["t"] - clip.contact) < .01 else None),
                               [f"{clip.name} {k['t']:.2f}s"]))
    while len(tiles) % columns:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.concatenate(tiles[i:i + columns], 1) for i in range(0, len(tiles), columns)]
    Image.fromarray(np.concatenate(rows, 0)).save(path, quality=88)

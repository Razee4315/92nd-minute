"""Kimodo sampling in large batches, with or without prompts."""
import os
import time

import numpy as np
import torch

from clips import mirrored_text
from rig import joints, mirror, nlerp, pose

copied = {"Neck2": None, "Jaw": "Head", "LeftEye": "Head", "RightEye": "Head", "LeftHandThumbEnd": "LeftHand",
          "LeftHandMiddleEnd": "LeftHand", "RightHandThumbEnd": "RightHand", "RightHandMiddleEnd": "RightHand"}
# name, share of the samples, which keys, which parts of them, guidance weights (text, constraint)
free = [("keys", .40, "all", "full", 2.0), ("firm", .20, "all", "full", 3.0), ("contact", .25, "near", "full", 2.0), ("reach", .15, "ends", "reach", 2.0)]
told = [("text", .20, None, None, (2.5, 1.0)), ("reach", .25, "ends", "reach", (2.5, 2.0)), ("contact", .30, "near", "full", (2.0, 2.0)), ("keys", .25, "all", "full", (2.0, 2.0))]


class Embeddings:
    """Stands in for the text encoder: looks prompts up in the file saved by the text stage."""

    def __init__(self, table=None):
        self.table = table or {}

    def __call__(self, texts):
        return torch.stack([self.table[t] if t.strip() else torch.zeros(1, 4096) for t in texts]), [1] * len(texts)


class Points:
    """A key pose, given to the model as joint positions, hips path and heading.

    Rotations are left free: the hand-made keys do not know how a wrist should turn.
    """

    def __init__(self, frames, positions, smooth_xz, heading, use, name="fullbody"):
        self.name, self.frame_indices, self.use = name, frames, use
        self.global_joints_positions, self.smooth_root_2d, self.heading = positions, smooth_xz, heading

    def update_constraints(self, data, index):
        n = len(self.frame_indices)
        pairs = torch.stack([self.frame_indices[:, None].expand(n, len(self.use)), self.use[None].expand(n, len(self.use))], -1).reshape(-1, 2)
        data["global_joints_positions"].append(self.global_joints_positions[:, self.use].reshape(-1, 3))
        index["global_joints_positions"].append(pairs)
        data["smooth_root_2d"].append(self.smooth_root_2d)
        index["smooth_root_2d"].append(self.frame_indices)
        data["root_y_pos"].append(self.global_joints_positions[:, 0, 1])
        index["root_y_pos"].append(self.frame_indices)
        ok = ~torch.isnan(self.heading[:, 0])
        if ok.any():
            data["global_root_heading"].append(self.heading[ok])
            index["global_root_heading"].append(self.frame_indices[ok])


class Path:
    def __init__(self, frames, xz):
        self.name, self.frame_indices, self.smooth_root_2d = "root2d", frames, xz

    def update_constraints(self, data, index):
        data["smooth_root_2d"].append(self.smooth_root_2d)
        index["smooth_root_2d"].append(self.frame_indices)


class Generator:
    def __init__(self, models, table=None, device="cuda"):
        os.environ["CHECKPOINT_DIR"] = models
        from kimodo.model.load_model import load_model
        self.model = load_model("Kimodo-SOMA-RP-v1.2", device=device, text_encoder=Embeddings(table))
        self.skeleton, self.rep, self.device = self.model.skeleton, self.model.motion_rep, device
        self.pick = [self.skeleton.bone_index[n] for n in joints]
        self.cache = {}

    def key_positions(self, neutral, k, flip):
        root, quat = pose(neutral, **k["pose"])
        if flip:
            root, quat = mirror(root, quat)
        full = np.zeros((30, 4))
        for i, n in enumerate(self.skeleton.bone_order_names):
            if n in joints:
                full[i] = quat[joints.index(n)]
            elif n == "Neck2":
                full[i] = nlerp(quat[4], quat[5], .5)
            else:
                full[i] = quat[joints.index(copied[n])]
        from rig import to_matrix
        g = torch.tensor(to_matrix(full), dtype=torch.float32, device=self.device)[None]
        local = self.skeleton.global_rots_to_local_rots(g)
        _, p, _ = self.skeleton.fk(local, torch.tensor(root[None], dtype=torch.float32, device=self.device))
        return p[0]

    def constraints(self, neutral, clip, which, parts, flip, frames):
        """The key poses one recipe hands to the model."""
        out, names = [], self.skeleton.bone_index
        dev = self.device
        keys = [k for k in clip.keys if round(k["t"] * 30) < frames]
        at = min(range(len(keys)), key=lambda i: abs(keys[i]["t"] - clip.contact))
        if which == "near":
            keep = {0, at} if keys[0]["t"] == 0 else {at}
        elif which == "ends":
            keep = {0, at, len(keys) - 1} if keys[0]["t"] == 0 else {at}
        else:
            keep = set(range(len(keys))) if which else set()
        for i in sorted(keep):
            k = keys[i]
            p = self.key_positions(neutral, k, flip)
            roll, pitch, yaw = (abs(k["pose"].get(n, 0)) for n in ("roll", "pitch", "yaw"))
            turn = np.radians(k["pose"].get("yaw", 0)) * (-1 if flip else 1)
            # The model reads heading off the hips, which means nothing once the body lies down.
            h = [np.nan, np.nan] if roll > 55 or pitch > 65 else [np.cos(turn), np.sin(turn)]
            use = list(range(30))
            if parts == "reach" and i == at:
                ee = [n if not flip else mirrored_text(n.replace("Left", "left").replace("Right", "right")).replace("left", "Left").replace("right", "Right") for n in k["ee"]]
                use = [0] + [names[n] for e in ee for n in ([e, e + "MiddleEnd"] if "Hand" in e else [e, e.replace("Foot", "ToeBase")])]
                if not ee:
                    use = [0, names["Head"], names["Chest"]]
            out.append(Points(torch.tensor([round(k["t"] * 30)], device=dev), p[None], p[None, 0, [0, 2]],
                              torch.tensor([h], dtype=torch.float32, device=dev), torch.tensor(use, device=dev)))
        if clip.travel and which:
            x, z = clip.travel
            out.append(Path(torch.tensor([frames - 1], device=dev), torch.tensor([[-x if flip else x, z]], dtype=torch.float32, device=dev)))
        return out

    def condition(self, neutral, clip, recipe, flip, frames, most):
        key = clip.name, recipe[0], flip, frames, most
        if key not in self.cache:
            c = self.constraints(neutral, clip, recipe[2], recipe[3], flip, frames)
            width = self.rep.motion_rep_dim
            self.cache[key] = c, *(self.rep.create_conditions_from_constraints(c, most, True, self.device) if c
                                   else (torch.zeros(most, width, device=self.device), torch.zeros(most, width, device=self.device)))
        return self.cache[key]

    @torch.inference_mode()
    def sample(self, neutral, jobs, steps, seed):
        """jobs: (clip, recipe, flip, prompt). Every job in a batch shares one guidance setting."""
        frames = [int(round(j[0].seconds * 30)) + 1 for j in jobs]
        most = max(frames)
        made = [self.condition(neutral, c, r, flip, n, most) for (c, r, flip, _), n in zip(jobs, frames)]
        pad = torch.arange(most, device=self.device)[None] < torch.tensor(frames, device=self.device)[:, None]
        torch.manual_seed(seed)
        guide = jobs[0][1][4]
        motion = self.model._generate(
            [j[3] for j in jobs], most, num_denoising_steps=steps, pad_mask=pad,
            first_heading_angle=torch.zeros(len(jobs), device=self.device),
            motion_mask=torch.stack([m[2] for m in made]).float(), observed_motion=torch.stack([m[1] for m in made]),
            cfg_weight=guide, cfg_type="separated" if isinstance(guide, tuple) else "regular", progress_bar=lambda x: x)
        out = self.rep.inverse(motion, is_normalized=True)
        return out, frames, [m[0] for m in made]

    def clean(self, local, root, contacts, constraints):
        """Kimodo's own foot-skate cleanup for one take. None when the helper is not installed."""
        try:
            from kimodo.postprocess import post_process_motion
            # Only the feet are asked for; our keys are targets, not poses to copy exactly.
            fixed = post_process_motion(local[None], root[None], contacts[None], self.skeleton, [])
            return fixed["global_rot_mats"][0], fixed["root_positions"][0]
        except Exception as e:
            if not getattr(self, "told", False):
                print("Foot-skate helper skipped:", type(e).__name__, e)
                self.told = True
            return None


def batch_size(cfg):
    """Fill the card that is really there: 40 GB holds about 700 takes at once, 80 GB twice that."""
    if cfg.get("batch"):
        return cfg["batch"]
    gb = torch.cuda.get_device_properties(0).total_memory / 2 ** 30 if torch.cuda.is_available() else 4
    return int(np.clip(gb * 19 // 64 * 64, 64, 1536))

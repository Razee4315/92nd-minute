"""Make a take obey gravity, friction and the ground.

A torque-limited capsule body chases the take in MuJoCo Warp. Every tenth of a second a few hundred
copies of the body try slightly different muscle targets for the next moments; the best is kept.
No policy is trained, so a clip costs seconds, not hours. A helping hand on the hips (half of
body weight at most, setting physics_help) stands in for balance reflexes. The result is judged next to the
original take afterwards, so a bad simulation can only be ignored, never shipped by accident.
"""
import numpy as np

from body import from_qpos, gain, mjcf, to_qpos
from rig import J, continuous, joints, nlerp
from score import smooth


def fine(root, quat, factor):
    """Resample 30 per second to 30 * factor."""
    n = len(root)
    t = np.arange((n - 1) * factor + 1) / factor
    i = np.minimum(t.astype(int), n - 2)
    u = (t - i)[:, None]
    # Rounded corners between frames, so the target has a believable speed.
    r = root[i] * (1 - u) + root[i + 1] * u
    q = nlerp(quat[i], quat[i + 1], u[:, None])
    return smooth(r, factor * .45), continuous(smooth(q, factor * .45) / np.linalg.norm(smooth(q, factor * .45), axis=-1, keepdims=True))


class Tracker:
    def __init__(self, neutral, worlds, device=None):
        import mujoco
        import mujoco_warp as mjw
        import torch
        import warp as wp
        wp.config.log_level = getattr(wp, "LOG_WARNING", 30)
        wp.init()
        self.torch, self.wp, self.mjw = torch, wp, mjw
        self.device = device or ("cuda:0" if torch.cuda.is_available() else "cpu")
        self.neutral, self.worlds = neutral, worlds
        self.mjm = mujoco.MjModel.from_xml_string(mjcf(neutral))
        with wp.ScopedDevice(self.device):
            self.m = mjw.put_model(self.mjm)
            self.d = mjw.make_data(self.mjm, nworld=worlds, nconmax=64, njmax=260)
            # A solver that stops a little early is fine here; it is not worth a printed line per step.
            self.m.opt.warn_overflow = 0
        self.graph = None
        t = lambda a: torch.tensor(np.asarray(a), dtype=torch.float32, device=self.device)
        g = [gain(n) for n in joints[1:]]
        self.kp, self.kd, self.most = (t([x[i] for x in g])[None, :, None] for i in range(3))
        d = self.d
        self.qpos, self.qvel, self.applied = wp.to_torch(d.qpos), wp.to_torch(d.qvel), wp.to_torch(d.qfrc_applied)
        self.warm, self.xpos, self.xquat = wp.to_torch(d.qacc_warmstart), wp.to_torch(d.xpos), wp.to_torch(d.xquat)
        self.total = float(self.mjm.body_mass.sum())
        if self.device.startswith("cuda"):
            self.record()

    def record(self):
        """Record one step as a CUDA graph, which replays faster. Without it the result is the same.

        Warp keeps its own stream here. torch works on CUDA's default stream, which Warp cannot
        record on; Warp's streams wait for the default one and the other way round, so the forces
        are always written before the step reads them. The check below would show it if not.
        """
        try:
            with self.wp.ScopedCapture(device=self.device) as cap:
                self.mjw.step(self.m, self.d)
            graph = cap.graph
            ends = []
            for g in (None, graph):
                self.graph = g
                self.qpos[:] = self.torch.tensor(self.mjm.qpos0, dtype=self.torch.float32, device=self.device)
                self.qvel[:], self.warm[:], self.applied[:] = 0, 0, 0
                for k in range(8):
                    self.applied[:, 6 + 3 * k] = 40. if k % 2 else -40.
                    self.applied[:, 1] = 200. * (k % 3)
                    self.step()
                ends.append(self.qpos.clone())
            gap = float((ends[0] - ends[1]).abs().max())
            moved = float((ends[0] - self.torch.tensor(self.mjm.qpos0, dtype=self.torch.float32, device=self.device)).abs().max())
            if not gap < .02 * max(moved, 1e-3):
                raise RuntimeError(f"recorded and plain steps differ by {gap:.4f}")
            print(f"Physics: {self.worlds} bodies at once, recorded steps match plain ones", flush=True)
        except Exception as e:
            self.graph = None
            print(f"Physics: {self.worlds} bodies at once, slower plain steps ({type(e).__name__}: {str(e)[:160]})", flush=True)

    def step(self):
        if self.graph is not None:
            self.wp.capture_launch(self.graph)
        else:
            with self.wp.ScopedDevice(self.device):
                self.mjw.step(self.m, self.d)

    # Quaternions here are w first, as MuJoCo keeps them.
    def qmul(self, a, b):
        aw, ax, ay, az = a.unbind(-1)
        bw, bx, by, bz = b.unbind(-1)
        return self.torch.stack([aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by,
                                 aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw], -1)

    def conj(self, q):
        return q * q.new_tensor([1, -1, -1, -1])

    def log(self, q):
        q = self.torch.where(q[..., :1] < 0, -q, q)
        v = q[..., 1:]
        s = v.norm(dim=-1, keepdim=True).clamp_min(1e-8)
        return v / s * 2 * self.torch.atan2(s, q[..., :1])

    def exp(self, v):
        a = v.norm(dim=-1, keepdim=True).clamp_min(1e-8)
        return self.torch.cat([self.torch.cos(a / 2), v / a * self.torch.sin(a / 2)], -1)

    def refine(self, takes, samples, rounds=2, spread=.16, ahead=4, helping=1., seed=0, progress=None):
        """takes: list of (root, quat) at 30 per second. Returns the simulated versions and a report."""
        torch = self.torch
        P, S = len(takes), samples
        assert P * S == self.worlds, (P, S, self.worlds)
        gen = torch.Generator(device=self.device).manual_seed(seed)
        factor, skip, block = 8, 4, 24            # 240 steps a second, judged at 60, replanned at 10
        fines = [fine(r, q, factor) for r, q in takes]
        length = [len(r) for r, _ in fines]
        total = int(np.ceil(max(length) / block)) * block
        reach = total + ahead * block + 1

        def hold(a):
            return np.concatenate([a, np.repeat(a[-1:], reach - len(a), 0)])

        ref = np.stack([to_qpos(hold(r), hold(q)) for r, q in fines])
        world = np.stack([hold(q) for _, q in fines])[..., [3, 0, 1, 2]]
        from rig import fk
        spots = np.stack([fk(self.neutral, hold(r), hold(q)) for r, q in fines])
        T = lambda a: torch.tensor(a, dtype=torch.float32, device=self.device)
        ref, world, spots = T(ref), T(world), T(spots)
        rq = ref[..., 3:].reshape(P, reach, 22, 4)
        step = 1 / 240
        spin = self.log(self.qmul(self.conj(rq[:, :-1]), rq[:, 1:])) / step
        spin = torch.cat([spin, spin[:, -1:]], 1)
        go = (ref[:, 1:, :3] - ref[:, :-1, :3]) / step
        go = torch.cat([go, go[:, -1:]], 1)
        # A foot the take meant to plant: near its resting height and hardly moving.
        feet = [J["LeftFoot"], J["LeftToeBase"], J["RightFoot"], J["RightToeBase"]]
        rest = torch.tensor([.079, .029, .079, .029], device=self.device)
        fv = torch.cat([spots[:, 1:, feet] - spots[:, :-1, feet], torch.zeros_like(spots[:, :1, feet])], 1) / step
        planted = ((spots[:, :, feet, 1] < rest + .03) & (fv.norm(dim=-1) < .8)).float()

        w = torch.ones(22, device=self.device)
        for n, x in (("Hips", 3.), ("Head", 2.), ("LeftHand", 2.5), ("RightHand", 2.5), ("LeftFoot", 2.), ("RightFoot", 2.), ("Chest", 2.)):
            w[J[n]] = x
        w = w / w.sum()
        # Backs and hands move less than hips and shoulders when a muscle target shifts.
        ease = torch.ones(21, 1, device=self.device)
        for i, n in enumerate(joints[1:]):
            ease[i] = .5 if n in ("Spine1", "Spine2", "Chest", "Neck1", "Head") or "Shoulder" in n or "Toe" in n else 1.

        state_q = ref[:, 0].clone()
        state_v = torch.zeros(P, 69, device=self.device)
        state_v[:, :3] = go[:, 0]
        state_v[:, 3:] = spin[:, 0].reshape(P, 66)
        state_w = torch.zeros(P, 69, device=self.device)
        plan = torch.zeros(P, ahead + 1, 21, 3, device=self.device)
        weight = self.total * 9.81
        film, helps = [state_q.clone()], []
        many = lambda x: x.repeat_interleave(S, 0)

        for start in range(0, total, block):
            for r in range(rounds):
                noise = torch.randn(P, S, ahead + 1, 21, 3, device=self.device, generator=gen) * spread * ease * (.6 ** r)
                noise[:, 0] = 0
                tries = plan[:, None] + noise
                if S > 1:
                    tries[:, 1] = 0
                tries = tries.reshape(P * S, ahead + 1, 21, 3).clamp(-.9, .9)
                self.qpos[:], self.qvel[:], self.warm[:] = many(state_q), many(state_v), many(state_w)
                cost = torch.zeros(P * S, device=self.device)
                kept, helped, before = [], torch.zeros(P * S, device=self.device), None
                for k in range(ahead * block):
                    i = start + k
                    f = k / block
                    a = int(f)
                    push = tries[:, a] * (1 - (f - a)) + tries[:, a + 1] * (f - a)
                    now = self.qpos[:, 3:].reshape(-1, 22, 4)
                    goal = many(rq[:, i + 1])
                    want = self.qmul(goal[:, 1:], self.exp(push))
                    pull = self.log(self.qmul(self.conj(now[:, 1:]), want))
                    torque = self.kp * pull + self.kd * many(spin[:, i, 1:])
                    self.applied[:, 6:] = torch.maximum(torch.minimum(torque, self.most), -self.most).reshape(-1, 63)
                    force = 79 * (120 * (many(ref[:, i + 1, :3]) - self.qpos[:, :3]) + 18 * (many(go[:, i]) - self.qvel[:, :3]))
                    twist = 700 * self.log(self.qmul(self.conj(now[:, 0]), goal[:, 0])) + 60 * (many(spin[:, i, 0]) - self.qvel[:, 3:6])
                    force = force * (helping * .25 * weight / force.norm(dim=-1, keepdim=True).clamp_min(1e-6)).clamp_max(1)
                    twist = twist * (helping * 110 / twist.norm(dim=-1, keepdim=True).clamp_min(1e-6)).clamp_max(1)
                    self.applied[:, :3], self.applied[:, 3:6] = force, twist
                    self.step()
                    if k % skip == skip - 1:
                        body = self.xpos[:, 1:23]
                        off = (body - many(spots[:, i])).pow(2).sum(-1).clamp_max(1.)
                        turned = 1 - (self.xquat[:, 1:23] * many(world[:, i])).sum(-1).pow(2)
                        now_cost = 40 * (off * w).sum(-1) + 6 * (turned * w).sum(-1) + .15 * force.norm(dim=-1) / weight
                        spot = body[:, feet]
                        if before is not None:
                            skid = (spot - before)[..., [0, 2]].norm(dim=-1) * 60
                            now_cost = now_cost + .8 * (skid * many(planted[:, i])).clamp_max(2).mean(-1)
                        before = spot.clone()
                        cost += torch.nan_to_num(now_cost, nan=1e3, posinf=1e3)
                        if k < block:
                            kept.append(self.qpos.clone())
                            helped += force.norm(dim=-1) / weight / (block // skip)
                    if k == block - 1:
                        after = self.qpos.clone(), self.qvel.clone(), self.warm.clone()
                cost = cost / (ahead * block // skip) + .25 * tries.pow(2).mean((1, 2, 3))
                table = cost.reshape(P, S)
                low = table.min(1, keepdim=True).values
                heat = (table.median(1, keepdim=True).values - low).clamp_min(1e-4) * .35
                share = torch.softmax(-(table - low) / heat, 1)
                plan = (share[..., None, None, None] * tries.reshape(P, S, ahead + 1, 21, 3)).sum(1)
            win = table.argmin(1) + torch.arange(P, device=self.device) * S
            state_q, state_v, state_w = (x[win] for x in after)
            film += [x[win] for x in kept]
            helps.append(helped[win])
            plan = torch.cat([plan[:, 1:], plan[:, -1:]], 1)
            if progress:
                progress(start + block, total)

        out = torch.stack(film, 1).double().cpu().numpy()      # 60 a second
        helps = torch.stack(helps, 1).cpu().numpy()
        results = []
        for p, (root, quat) in enumerate(takes):
            n = len(root)
            q60 = out[p, :(n - 1) * 2 + 1]
            if not np.isfinite(q60).all():
                results.append(None)
                continue
            r, q = from_qpos(q60)
            q = continuous(q)
            q = smooth(q, .8)
            q /= np.linalg.norm(q, axis=-1, keepdims=True)
            results.append((smooth(r, .8)[::2], q[::2], float(helps[p, :max(1, length[p] // block)].mean())))
        return results

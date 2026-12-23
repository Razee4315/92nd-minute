"""Long refinement of good takes, thousands at once on the card.

Gradient descent on small corrections to the hips path and to every joint. It holds planted feet
still, keeps the body out of the ground, lets it fly like a thrown body while nothing touches,
brings the ball hand or foot to the ball, meets the game's strides at both ends, keeps loops closed
(a loop is one cycle and the maths wraps round it) and stays close to the take it began from.
Nothing here is learned, and the result is judged against the take it came from.
"""
import numpy as np
import torch

from body import geoms, mass
from judge import _feet, ends, grounded, travelling
from poses import ease, neutral
from rig import J, continuous, fk, nlerp, parent

probes = [(j, np.asarray(e, float), r) for j in range(22) for a, b, r in geoms(neutral, j) for e in (a, b)]
limits = ((0, 3, 1.35), (3, 5, 1.25), (15, 16, 1.25), (19, 20, 1.25), (8, 9, 1.35), (12, 13, 1.35))


def tmul(a, b):
    ax, ay, az, aw = a.unbind(-1)
    bx, by, bz, bw = b.unbind(-1)
    return torch.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                        aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def trot(q, v):
    u, w = q[..., :3], q[..., 3:]
    t = 2 * torch.cross(u, v.expand(u.shape), dim=-1)
    return v + w * t + torch.cross(u, t, dim=-1)


def texp(v):
    a2 = v.pow(2).sum(-1, keepdim=True)
    a = (a2 + 1e-12).sqrt()
    return torch.cat([v * torch.sin(a / 2) / a, torch.cos(a / 2)], -1)


def tfk(bones, root, quat):
    pos = [root]
    for j in range(1, 22):
        pos.append(pos[parent[j]] + trot(quat[..., parent[j], :], bones[j]))
    return torch.stack(pos, -2)


def plan(clip, take):
    """What this take must respect, worked out once on the processor."""
    root, quat, info = take["root"].astype(float), take["quat"].astype(float), np.asarray(take["info"], float)
    n = len(root)
    looped = clip.kind == "loop"
    pos = fk(neutral, travelling(root, info) if looped else root, quat)
    quick = 1.4 if (clip.enter or clip.leave) else 1.0
    on = grounded(pos, fast=quick, wrap=info[:2] if looped else None)
    # A boot already sliding on purpose, or a body on the floor, is left alone.
    on &= (pos[:, 0, 1] > .5)[:, None]
    low = np.min([pos[:, j, 1] for j in range(22)], 0)
    fly = low > .10
    if looped and clip.steps.feet[0][1] >= .999:
        on[:, :] = True
    pins = np.zeros((n, 22, 3), np.float32), np.zeros(n, np.float32)
    if clip.enter or clip.leave:
        for f, r, q in ends(clip, n, info[3]):
            pins[0][f], pins[1][f] = fk(neutral, r, q), 1.
    path, keen = np.zeros((n, 2), np.float32), 0.
    if not looped and clip.route is not None:
        path, keen = clip.route.at(np.arange(n) / 30)[0].astype(np.float32), 1.
    aim, reach = np.zeros((22, 3), np.float32), np.zeros((22, 3), np.float32)
    for name, target, tol in clip.aims:
        for j in ((J["LeftHand"], J["RightHand"]) if name == "hands" else (J[name],)):
            for k in range(3):
                if target[k] is None:
                    continue
                goal = target[k]
                if name == "hands":
                    # Both hands meet the ball together: move the pair, keep the gap between them.
                    c = int(take["contact"])
                    goal += pos[c, j, k] - (pos[c, J["LeftHand"], k] + pos[c, J["RightHand"], k]) / 2
                aim[j, k], reach[j, k] = goal, 1 / tol
    return dict(root=root, quat=quat, info=info, n=n, loop=looped, on=on, fly=fly, pins=pins, path=path, keen=keen, aim=aim, reach=reach, contact=int(take["contact"]))


def refine(clips, takes, iters=800, rate=.012, device=None, note=None):
    """clips and takes run in step. Returns [(root, quat)] in the same order."""
    device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    plans = [plan(c, t) for c, t in zip(clips, takes)]
    B, F = len(plans), max(p["n"] for p in plans)
    T = lambda a, kind=torch.float32: torch.as_tensor(np.asarray(a), dtype=kind, device=device)

    def pad(a):
        return np.concatenate([a, np.repeat(a[-1:], F - len(a), 0)])
    root0, quat0 = T(np.stack([pad(p["root"]) for p in plans])), T(np.stack([pad(p["quat"]) for p in plans]))
    n = T([p["n"] for p in plans], torch.long)[:, None]
    looped = T([p["loop"] for p in plans], torch.bool)[:, None]
    # Every loop is looked at over one cycle and a bit, so that contacts and speeds cross the seam.
    more = 10 if any(p["loop"] for p in plans) else 0
    line = torch.arange(-3 - more, F + 3 + more, device=device)[None]
    turns = torch.div(line, n, rounding_mode="floor")
    idx = torch.where(looped, line - turns * n, torch.minimum(line.clamp_min(0), n - 1))
    step = T(np.stack([[p["info"][0], 0, p["info"][1]] for p in plans]))[:, None]
    # Metres of constant travel to add at each place on the line; none for anything but loops.
    glide = torch.where(looped, line / n, torch.zeros_like(line / n))[..., None] * step
    alive = torch.where(looped, (line >= -3 - more) & (line < n + 3 + more), (line >= 0) & (line < n)).float()
    row = torch.arange(B, device=device)[:, None]
    on = T(np.stack([pad(p["on"].astype(np.float32)) for p in plans]))[row, idx] * alive[..., None]
    fly = T(np.stack([pad(p["fly"].astype(np.float32)) for p in plans]))[row, idx] * alive
    pins, held = T(np.stack([pad(p["pins"][0]) for p in plans])), T(np.stack([np.concatenate([p["pins"][1], np.zeros(F - p["n"], np.float32)]) for p in plans]))
    path, keen = T(np.stack([pad(p["path"]) for p in plans])), T([p["keen"] for p in plans])
    aim, reach = T(np.stack([p["aim"] for p in plans])), T(np.stack([p["reach"] for p in plans]))
    contact = T([p["contact"] for p in plans], torch.long)
    upright = T(np.stack([pad((p["root"][:, 1] > .5).astype(np.float32)) for p in plans]))[row, idx] * alive
    over = upright[:, 1:-1] * alive[:, 2:] * alive[:, :-2]
    inside = (torch.arange(F, device=device)[None] < n).float()
    # Contacts as numbered groups, so a whole contact can be held to one spot.
    start = (on > 0) & (torch.cat([torch.zeros_like(on[:, :1]), on[:, :-1]], 1) == 0)
    W = on.shape[1]
    group = (start.long().cumsum(1) + torch.arange(4, device=device) * (W + 1) + torch.arange(B, device=device)[:, None, None] * 4 * (W + 1)).reshape(-1)
    total = B * 4 * (W + 1) + W + 2
    weight = on.reshape(-1)
    size = torch.zeros(total, device=device).index_add_(0, group, weight).clamp_min(1)
    toes = [j for j, _ in _feet]
    rest = T([r for _, r in _feet])
    bones = T(np.stack([neutral[j] - neutral[parent[j]] if j else np.zeros(3) for j in range(22)]))
    spot_j, spot_e, spot_r = [p[0] for p in probes], T(np.stack([p[1] for p in probes])), T([p[2] for p in probes])
    part = T(np.asarray(mass) / sum(mass))
    up = [parent[j] for j in range(1, 22)]
    k5 = T([1, 4, 6, 4, 1]) / 16
    near = torch.arange(-2, 3, device=device)
    raw = torch.arange(F, device=device)[None, :, None] + near
    fold = torch.where(looped[..., None], raw % n[..., None], torch.minimum(raw.clamp_min(0), n[..., None] - 1))
    batch = torch.arange(B, device=device)[:, None, None]
    move, bend = torch.zeros(B, F, 3, device=device, requires_grad=True), torch.zeros(B, F, 22, 3, device=device, requires_grad=True)
    opt = torch.optim.Adam([dict(params=[move], lr=rate * .5), dict(params=[bend], lr=rate)])
    plan_lr = torch.optim.lr_scheduler.CosineAnnealingLR(opt, iters, eta_min=rate * .03)
    with torch.no_grad():
        old = tfk(bones, root0, quat0)
        firm = (old[:, 1:, :] - old[:, :-1, :]).norm(dim=-1).amax((1, 2)).clamp_min(.05)
    mean = lambda x, m: (x * m).sum() / m.sum().clamp_min(1)

    def build():
        soft = lambda d: (d[batch, fold] * k5.view(1, 1, 5, *([1] * (d.dim() - 2)))).sum(2)
        dm, db = soft(move), soft(bend)
        return root0 + dm, torch.nn.functional.normalize(tmul(texp(db), quat0), dim=-1), dm, db

    for i in range(iters):
        root, quat, dm, db = build()
        pos = tfk(bones, root, quat)
        wide = pos[row, idx] + glide[:, :, None]
        foot = wide[:, :, toes]
        flatfoot = foot[..., [0, 2]].reshape(-1, 2)
        centre = torch.zeros(total, 2, device=device).index_add_(0, group, flatfoot * weight[:, None]) / size[:, None]
        drift = ((flatfoot - centre[group]).pow(2).sum(-1) * weight).sum() / weight.sum().clamp_min(1)
        stand = mean((foot[..., 1] - rest).pow(2), on)
        # A boot low over the grass either rests or rises; it does not skate past.
        pace = (foot[:, 2:, :, :][..., [0, 2]] - foot[:, :-2, :, :][..., [0, 2]]).norm(dim=-1) * 15
        near_ground = torch.sigmoid((rest + .036 - foot[:, 1:-1, :, 1]) / .008)
        skim = mean((near_ground * pace.clamp_max(3)).sum(-1), over)
        body = pos[:, :, spot_j] + trot(quat[:, :, spot_j], spot_e)
        deep = (spot_r - body[..., 1]).clamp_min(0)
        com = (wide * part[:, None]).sum(2)
        acc = (com[:, 2:] - 2 * com[:, 1:-1] + com[:, :-2]) * 900
        jerk = wide[:, 3:] - 3 * wide[:, 2:-1] + 3 * wide[:, 1:-2] - wide[:, :-3]
        # Nothing hovers: off the ground means falling freely, otherwise something touches.
        lowest = (body[..., 1] - spot_r).amin(-1)[row, idx][:, 1:-1]
        hover = mean((lowest - .03).clamp(0, .4) * torch.sigmoid((acc[..., 1].detach() + 4.4) / .8), alive[:, 1:-1] * alive[:, 2:] * alive[:, :-2])
        # The push from the ground has to pass near a boot that is down, or he would topple.
        push = com[:, 1:-1][..., [0, 2]] - (com[:, 1:-1, 1] / (9.81 + acc[..., 1]).clamp_min(3))[..., None] * acc[..., [0, 2]]
        gap = ((foot[:, 1:-1][..., [0, 2]] - push[:, :, None]).norm(dim=-1) + 9 * (1 - on[:, 1:-1])).amin(-1)
        topple = mean((gap - .16).clamp(0, 1.5), over * (on[:, 1:-1].sum(-1) > 0))
        free = fly[:, 1:-1] * fly[:, 2:] * fly[:, :-2]
        loss = 900 * drift + 500 * stand + .8 * skim + 22 * hover + .8 * topple + 2500 * mean(deep.pow(2).sum(-1), inside)
        loss = loss + .5 * mean(((acc[..., 1] + 9.81) / 9.81).pow(2) + (acc[..., [0, 2]] / 9.81).pow(2).sum(-1), free)
        loss = loss + 60 * mean(jerk.pow(2).sum(-1).mean(-1) / firm[:, None], alive[:, 3:] * alive[:, :-3])
        loss = loss + 900 * (((pos - pins).pow(2).sum(-1).mean(-1)) * held).sum() / held.sum().clamp_min(1)
        off = ((pos[row[:, 0], contact] - aim) * reach).abs() - .25
        loss = loss + 1.2 * off.clamp_min(0).pow(2).sum((1, 2)).mean()
        loss = loss + 6 * mean(((root[..., [0, 2]] - path).norm(dim=-1) - .06).clamp_min(0).pow(2) * keen[:, None], inside)
        shin = trot(quat[:, :, [14, 18]] * quat.new_tensor([-1, -1, -1, 1]), torch.nn.functional.normalize(pos[:, :, [16, 20]] - pos[:, :, [15, 19]], dim=-1))
        wrong = (shin[..., 2] - .12).clamp_min(0).pow(2) + (shin[..., 0].abs() - .30).clamp_min(0).pow(2)
        loss = loss + 60 * mean(wrong.sum(-1), inside)
        for a, b, most in limits:
            d = (quat[:, :, a] * quat[:, :, b]).sum(-1).abs().clamp(max=1 - 1e-6)
            loss = loss + 4 * mean((2 * torch.acos(d) - most).clamp_min(0).pow(2), inside)
        # Stay the same performance: joints keep their angles, the body its place, changes come on slowly.
        loss = loss + 2.2 * mean((db[:, :, 1:] - db[:, :, up]).pow(2).sum((-1, -2)), inside) + .5 * mean(db.pow(2).sum((-1, -2)), inside)
        loss = loss + 3 * mean(dm.pow(2).sum(-1), inside)
        nextm, nextb = dm[batch[:, :, 0], fold[:, :, 3]] - dm, db[batch[:, :, 0], fold[:, :, 3]] - db
        loss = loss + 40 * mean(nextm.pow(2).sum(-1), inside) + 6 * mean(nextb.pow(2).sum((-1, -2)), inside)
        opt.zero_grad(set_to_none=True)
        (loss * B).backward()
        torch.nn.utils.clip_grad_norm_([move, bend], 50. * B)
        opt.step()
        plan_lr.step()
        if note and (i % 200 == 0 or i == iters - 1):
            note(i, {k: float(v.detach()) for k, v in dict(loss=loss, drift_cm=drift.sqrt() * 100, stand_cm=stand.sqrt() * 100, skim=skim, hover_cm=hover * 100, topple_cm=topple * 100, deep_cm=deep.max() * 100).items()})
    with torch.no_grad():
        root, quat, _, _ = build()
    root, quat = root.double().cpu().numpy(), quat.double().cpu().numpy()
    out = []
    for b, (clip, p) in enumerate(zip(clips, plans)):
        r, q = root[b, :p["n"]], continuous(quat[b, :p["n"]])
        out.append(exact(clip, r, q, p["info"][3]))
    return out


def exact(clip, root, quat, leave):
    """The first and last frame of a chained clip are the stride itself; its neighbours lead into it."""
    if clip.kind == "loop" or not (clip.enter or clip.leave):
        return root, quat
    n = len(root)
    for f, r, q in ends(clip, n, leave):
        u = float(ease(1 - min(f, n - 1 - f) / 4))
        root[f], quat[f] = root[f] * (1 - u) + r * u, nlerp(quat[f], q, u)
    return root, continuous(quat)

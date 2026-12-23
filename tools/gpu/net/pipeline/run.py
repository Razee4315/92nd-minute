"""Simulate goal nets, then squeeze them into a few shapes for the game.

  python run.py                  everything
  python run.py --smoke          a few shots, checks and pictures only
  python run.py --reuse          analyse and draw again from the shots already simulated

Writes to /content/net-out (change with --out): net-raw.npz, report.json, preview-*.jpg, and
net-out.zip with all of them.
"""
import argparse
import json
import os
import subprocess
import time
import zipfile
import numpy as np
import torch
import analyse
import preview
import solver
from model import CELLS, CONDITIONS, FULL, HALF, SMOKE, Net, rate, shot, worlds

START = time.time()
def say(*a):
    print(f"[{time.time() - START:6.0f} s]", *a, flush=True)


def free_gb():
    try:
        got = subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, check=True).stdout
        return float(got.split()[0]) / 1024
    except Exception:
        return 0.


FIRST = .15  # seconds from the start of a run to the first touch


def simulate(net, Solver, rest, rows, batch, length):
    """Every shot, lined up on its first touch: movement from the hanging net, and the ball."""
    moved = np.zeros((len(rows), 72, len(net.knots), 3), np.float16)
    balls = np.zeros((len(rows), 72, 3), np.float32)
    touch = np.zeros(len(rows), np.float32)
    began = time.time()
    for at in range(0, len(rows), batch):
        part = rows[at:at + batch]
        w = solver.World(len(part))
        guess = np.full(len(part), FIRST, np.float32)
        for i, r in enumerate(part):
            w.cond[i] = r["cond"]
            if r["frame"] >= 0:
                w.shake_at[i] = FIRST
                w.part[i] = int(r["frame"] == 2)
                w.shake[i] = [(0, .03, 0), (.03, 0, 0), (0, 0, .03)][r["frame"]]
            else:
                w.ball[i], w.speed[i], lead = shot(r["panel"], r["a"], r["b"], r["speed"], r["angle"])
                w.release[i] = max(0, FIRST - lead)
        s = Solver(net, w, rest[w.cond])
        times, seen, ball, chunk = [], [], [], 0
        while s.time < FIRST + length + .05:
            s.run()
            chunk += 1
            if s.time < .7 or (s.time < 1.7 and chunk % 2 == 0) or chunk % 6 == 0:
                x, b = s.look()
                times.append(s.time); seen.append(x.copy()); ball.append(b.copy())
            if chunk == 6 and at == 0:
                pace = (time.time() - began) / s.time
                say(f"shots: {len(rows)} in batches of {batch}; about {pace * (length + .2) * len(rows) / len(part) / 60:.1f} min in all")
        t0 = s.contact()
        t0 = np.where(t0 > 1e8, guess, t0)
        touch[at:at + len(part)] = t0
        base = rest[w.cond][:, net.knots]
        moved[at:at + len(part)] = analyse.align(np.stack(seen), times, t0) - base[:, None]
        balls[at:at + len(part)] = analyse.align(np.stack(ball), times, t0)
        say(f"shots {at + len(part)} of {len(rows)}")
    return moved, balls, touch


def breeze(net, Solver, rest, seconds=solver.WIND_LOOP):
    """A light and a fresh breeze for every condition, as a loop without a seam."""
    w = solver.World(6)
    w.cond[:] = [0, 1, 2, 0, 1, 2]
    w.wind[:] = [2.0] * 3 + [4.5] * 3
    s = Solver(net, w, rest[w.cond], chunk=.05)
    lead, count, extra = (.3 if seconds < 2 else 3.2), 128, 16
    out = []
    while len(out) < count + extra:
        s.run()
        if s.time >= lead + len(out) * seconds / count:
            out.append(s.look()[0] - rest[w.cond][:, net.knots])
            if seconds < 2 and len(out) > 20:
                break
    out = np.stack(out, 1)
    if out.shape[1] > count:
        f = np.linspace(0, 1, extra, dtype=np.float32)[None, :, None, None]
        out[:, :extra] = out[:, count:count + extra] * (1 - f) + out[:, :extra] * f
        out = out[:, :count]
    # Frame 0 sits at this place in the wind's own loop.
    return out.astype(np.float32), lead % solver.WIND_LOOP


def blend(entry, amounts, r):
    """What the game does for a shot between the simulated ones."""
    axes = [np.array(entry[k], float) for k in ("a", "b", "speed", "angle")]
    shape = [len(a) for a in axes]
    corner = [(0, 1.)]
    for axis, key, n in zip(axes, ("a", "b", "speed", "angle"), shape):
        v = float(np.clip(r[key], axis[0], axis[-1]))
        i = int(np.clip(np.searchsorted(axis, v) - 1, 0, max(0, n - 2)))
        f = (v - axis[i]) / (axis[i + 1] - axis[i]) if n > 1 else 0.
        corner = [(q * n + j, s * g) for q, s in corner for j, g in (((i, 1 - f), (i + 1, f)) if n > 1 else ((0, 1.),)) if g > 0]
    return sum(amounts[entry["first"] + q] * s for q, s in corner)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--smoke", action="store_true")
    p.add_argument("--reuse", action="store_true")
    p.add_argument("--out", default="/content/net-out")
    p.add_argument("--sub", type=int, default=2, help="points per 12 cm of cord; 3 is finer and about 3 times slower")
    p.add_argument("--engine", default="auto", choices=["auto", "warp", "numba"])
    p.add_argument("--batch", type=int, default=0)
    p.add_argument("--shapes", type=int, default=40)
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    if a.engine == "numba":
        Solver = solver.NumbaSolver
    else:
        Solver = solver.WarpSolver
    net = Net(a.sub)
    room = free_gb()
    batch = a.batch or (384 if room > 12 else 192 if room > 6 else 96)
    say(f"{net.n} points, {len(net.knots)} knots, {rate(a.sub)} steps a second, {room:.1f} GB of GPU memory free, batches of {batch}")
    report = dict(points=net.n, steps_per_second=rate(a.sub), smoke=a.smoke)
    length = 1.0 if a.smoke else 3.0
    rows, table, frames, held = worlds(SMOKE if a.smoke else FULL, 0 if a.smoke else 96)
    cache = os.path.join(a.out, "shots.npz")

    if a.reuse:
        z = np.load(cache)
        rest, moved, balls, touch, wind, phase = (z[k] for k in ("rest", "moved", "balls", "touch", "wind", "phase"))
        phase = float(phase)
    else:
        rest, left = solver.settle(net, Solver, 2. if a.smoke else 6.)
        say("hanging nets are still to within", [round(float(v), 4) for v in left], "m/s")
        report["still"] = [float(v) for v in left]
        if a.smoke and Solver is solver.WarpSolver:
            ends = []
            for kind in (Solver, solver.NumbaSolver):
                w = solver.World(1)
                w.ball[0], w.speed[0], _ = shot("back", 1.2, 1.2, 25, 10)
                w.release[0], w.wind[0] = 0, 3
                q = kind(net, w, rest[:1])
                while q.time < .12:
                    q.run()
                ends.append(q.look())
            gap = max(float(np.abs(a - b).max()) for a, b in zip(*ends))
            report["warp_against_numba_m"] = gap
            say(f"Warp and numba agree to {gap * 1000:.2f} mm, 0.12 s into a 25 m/s shot")
        wind, phase = breeze(net, Solver, rest, 1. if a.smoke else solver.WIND_LOOP)
        say("breeze: typical movement", np.round(np.sqrt((wind ** 2).sum(-1).mean((1, 2))) * 100, 1), "cm")
        moved, balls, touch = simulate(net, Solver, rest, rows, batch, length)
        np.savez(cache, rest=rest, moved=moved, balls=balls, touch=touch, wind=wind, phase=phase)
    bad = ~np.isfinite(moved).all((1, 2, 3)) | (np.abs(moved).max((1, 2, 3)) > 3)
    # A ball that slipped through would leave a pocket hanging on nothing.
    slipped = (balls[:, -1, 0] > 2.3) | (balls[:, -1, 1] > 2.8) | (np.abs(balls[:, -1, 2]) > 4.2)
    slipped &= np.array([r["frame"] < 0 for r in rows])
    say("runs that blew up:", int(bad.sum()), " balls through the net:", int(slipped.sum()))
    report["blew_up"] = [rows[i] for i in np.flatnonzero(bad)]
    report["ball_through"] = [rows[i] for i in np.flatnonzero(slipped)]
    bad |= slipped
    # Use the nearest good shot into the same panel instead, so the grid has no holes.
    for i in np.flatnonzero(bad[:held]):
        r = rows[i]
        near = [(abs(q["a"] - r["a"]) + abs(q["b"] - r["b"]) + abs(q["speed"] - r["speed"]) / 12 + abs(q["angle"] - r["angle"]) / 40, j)
                for j, q in enumerate(rows[:held]) if not bad[j] and (q["cond"], q["panel"]) == (r["cond"], r["panel"])]
        if near:
            j = min(near)[1]
            moved[i], balls[i] = moved[j], balls[j]

    # ---- shapes
    hang = rest[:, net.knots]
    cond = np.array([r["cond"] for r in rows])
    is_shot = np.array([r["frame"] < 0 for r in rows])
    mask = analyse.pin_mask(net)
    lean = [(i, t) for i in np.flatnonzero(is_shot & ~bad)[::max(1, len(rows) // 160)] for t in (6, 9, 12, 15, 18)]
    I, J = np.array(lean).T
    shape, left = analyse.fit_pocket(net, hang[cond[I]], moved[I, J].astype(np.float32), balls[I, J], mask, device)
    say(f"pocket: width {shape[0]}, roundness {shape[1]}; it explains {100 * (1 - left):.0f} % of the movement by itself")
    report["pocket"] = dict(width=shape[0], roundness=shape[1], explains=1 - left)
    t = lambda x: torch.as_tensor(np.asarray(x, np.float32), device=device)
    H = t(hang)
    M = torch.as_tensor(mask)

    def rest_of(i):
        d = t(moved[i])
        if is_shot[i]:
            d = d - analyse.pocket(net, H[cond[i]].expand_as(d), t(balls[i]), mask, shape)
        return d

    results = {}
    for name in ("with pocket", "plain"):
        s = analyse.Shapes(net, device)
        for i in range(held):
            s.add(rest_of(i) if name == "with pocket" else t(moved[i]), 1. if is_shot[i] else 40.)
        for q in range(6):
            s.add(t(wind[q]), 4.)
        s.solve(a.shapes)
        results[name] = s
        say(name, {k: round(float(s.kept[k - 1]), 3) for k in (8, 12, 16, 24, 32, a.shapes) if k <= a.shapes})
        report[f"kept {name}"] = {int(k): float(s.kept[k - 1]) for k in (8, 12, 16, 24, 32, a.shapes) if k <= a.shapes}
    s = results["with pocket"]
    amounts = torch.stack([s.write(rest_of(i)) for i in range(len(rows))]).cpu().numpy()
    airy = s.write(t(wind)).cpu().numpy()

    # ---- how close the game's blend comes, on shots that were left out
    tests = []
    entry = next(e for e in table if e["panel"] == "back" and e["condition"] == "dry")
    for i in range(held, len(rows)):
        if bad[i]:
            continue
        true = t(moved[i])
        size = float((true ** 2).sum(-1).mean().sqrt())
        base = analyse.pocket(net, H[0].expand_as(true), t(balls[i]), mask, shape)
        mix = t(blend(entry, amounts, rows[i]))
        line = dict(size_cm=size * 100)
        for k in (8, 12, 16, 24, a.shapes):
            line[f"exact_{k}_cm"] = float(((base + s.read(t(amounts[i]), k) - true) ** 2).sum(-1).mean().sqrt()) * 100
            line[f"blend_{k}_cm"] = float(((base + s.read(mix, k) - true) ** 2).sum(-1).mean().sqrt()) * 100
        tests.append(line)
    if tests:
        report["left_out_shots"] = {k: round(float(np.mean([q[k] for q in tests])), 2) for k in tests[0]}
        say("left-out shots, average error in cm:", report["left_out_shots"])

    # ---- files
    half = s.half_shapes()
    step = np.abs(half).max((1, 2)) / 32767
    np.savez_compressed(
        os.path.join(a.out, "net-raw.npz"), cells=net.cells.astype(np.int8), mask=mask.astype(np.float32),
        right=s.h.right.cpu().numpy().astype(np.int16), left=s.h.left.cpu().numpy().astype(np.int16),
        rest=np.round(hang * 1e4).astype(np.int32), parity=s.parity.astype(np.int8), values=s.values,
        shapes=np.round(half / step[:, None, None]).astype(np.int16), shape_step=step,
        amounts=np.round(amounts * 500).clip(-32767, 32767).astype(np.int16), amount_step=1 / 500,
        wind=np.round(airy * 2000).clip(-32767, 32767).astype(np.int16), wind_step=1 / 2000, wind_phase=phase,
        ball=np.round(balls.clip(-30, 30) * 1000).astype(np.int16), times=analyse.TIMES,
        table=json.dumps(table), rows=json.dumps(rows), pocket=np.array(shape), held=held, frames=frames)
    report["ball"] = analyse.ball_law(analyse.TIMES, balls, touch, rows[:held])
    json.dump(report, open(os.path.join(a.out, "report.json"), "w"), indent=1)

    # ---- pictures
    pairs = preview.lines(net)
    T = analyse.TIMES
    names = list(CONDITIONS)
    preview.sheet(os.path.join(a.out, "preview-hanging.jpg"), [
        [preview.draw(net, pairs, hang[c], view=v, text=f"{names[c]}, {v}") for v in preview.VIEWS] for c in range(3)])
    pick = [i for i in np.flatnonzero(is_shot[:held])]
    if len(pick) > 9:
        wants = [("dry", "back", 0, 1.4, 21, 0), ("dry", "back", 2.44, 1.85, 32, 30), ("dry", "back", 3.05, .15, 12, 0), ("dry", "side", .9, .7, 18, 18),
                 ("dry", "roof", 1.1, .9, 18, 18), ("dry", "back", 1.22, .5, 5, 0), ("wet", "back", 0, 1.4, 21, 0), ("snow", "back", 0, 1.4, 21, 0), ("snow", "roof", 1.1, .9, 18, 28)]
        keys = {(names[r["cond"]], r["panel"], r["a"], r["b"], r["speed"], r["angle"]): i for i, r in enumerate(rows[:frames])}
        pick = [keys[w] for w in wants if w in keys]
    moments = [np.argmin(abs(T - q)) for q in ((.02, .05, .1, .18, .3, .5, .8, 1.0) if a.smoke else (.02, .06, .12, .2, .35, .6, 1., 2.8))]
    for view in ("behind", "side"):
        preview.sheet(os.path.join(a.out, f"preview-shots-{view}.jpg"), [
            [preview.draw(net, pairs, hang[cond[i]] + moved[i, m], balls[i, m], view, (300, 190), f"{names[cond[i]]} {rows[i]['panel']} {rows[i]['speed']} m/s  {T[m]:.2f} s") for m in moments] for i in pick])
    # The same shot simulated, then as the game will draw it with 12 and with 24 shapes.
    rowsheet = []
    for i in pick[:4]:
        true = t(moved[i])
        base = analyse.pocket(net, H[cond[i]].expand_as(true), t(balls[i]), mask, shape)
        for label, d in [("simulated", true)] + [(f"{k} shapes", base + s.read(t(amounts[i]), k)) for k in (12, 24) if k <= a.shapes]:
            d = d.cpu().numpy()
            rowsheet.append([preview.draw(net, pairs, hang[cond[i]] + d[m], balls[i, m], "behind", (300, 190), f"{label} {T[m]:.2f} s") for m in moments])
    preview.sheet(os.path.join(a.out, "preview-shapes.jpg"), rowsheet)
    n = wind.shape[1]
    preview.sheet(os.path.join(a.out, "preview-wind.jpg"), [
        [preview.draw(net, pairs, hang[q % 3] + wind[q, j * n // 6], view="side", size=(300, 190), text=f"{names[q % 3]} {'fresh' if q > 2 else 'light'} {j * 12.8 / 6:.1f} s") for j in range(6)] for q in (0, 3, 5)])
    keep = ["net-raw.npz", "report.json"] + sorted(f for f in os.listdir(a.out) if f.startswith("preview-"))
    with zipfile.ZipFile(os.path.join(a.out, "net-out.zip"), "w", zipfile.ZIP_DEFLATED) as z:
        for f in keep:
            z.write(os.path.join(a.out, f), f)
    for f in keep + ["net-out.zip"]:
        say(f"{os.path.getsize(os.path.join(a.out, f)) / 1e6:6.2f} MB  {os.path.join(a.out, f)}")
    say("READY")


if __name__ == "__main__":
    main()

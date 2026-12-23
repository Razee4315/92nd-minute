"""Pack the simulated net for the game.

  python pack.py result/out        writes public/net/net-hd.bin and net-phone.bin

A file is a JSON header and then plain arrays. A hit's movement is a sum of shapes, each growing and
fading as a sum of a few curves, so the file keeps shapes, curves and one small table for every hit.
"""
import json
import os
import struct
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "..", "public", "net")
SIZES = {"hd": (40, 24), "phone": (16, 14)}  # shapes, curves


def load(folder):
    z = np.load(os.path.join(folder, "net-raw.npz"), allow_pickle=False)
    d = {k: z[k] for k in z.files}
    # Tenths of a millimetre in 16 bits wrap round past 3.28 m, which the outer knots reach.
    side = np.sign(d["cells"][:, 2].astype(np.int32) - 30)
    rest = d["rest"].astype(np.int32)
    wrapped = (np.abs(d["cells"][:, 2] - 30) > 15) & (np.sign(rest[..., 2]) != side)
    rest[..., 2] += wrapped * side * 65536
    d["rest"] = rest
    d["table"], d["rows"] = json.loads(str(d["table"])), json.loads(str(d["rows"]))
    return d


def screen(d):
    """Shots whose ball did not stay in the goal. The simulation run replaced the clear cases itself;
    this looks at every moment, so that none that is left can reach the game."""
    n = int(d["frames"])
    ball, rows = d["ball"][:n] / 1000, d["rows"][:n]
    x, y, z = ball[..., 0], ball[..., 1], np.abs(ball[..., 2])
    # A ball may lie in the belly of the net for a while, or roll out past a post at the front. It may
    # not end behind the net, beside it or on top of it.
    late = d["times"] > 1.5
    out = ((x > 1.93) & late).any(1) | ((z > 3.72) & (x > .15) & late).any(1) | ((y > 2.45) & late).any(1)
    out |= (x.max(1) > 2.75) | (z.max(1) > 4.35) | (y.max(1) > 3.0)
    amounts = d["amounts"].astype(np.float32) * float(d["amount_step"])
    for i in np.flatnonzero(out):
        r = rows[i]
        near = min((abs(q["a"] - r["a"]) + abs(q["b"] - r["b"]) + abs(q["speed"] - r["speed"]) / 12 + abs(q["angle"] - r["angle"]) / 40, j)
                   for j, q in enumerate(rows) if not out[j] and (q["cond"], q["panel"]) == (r["cond"], r["panel"]))
        amounts[i], ball[i] = amounts[near[1]], ball[near[1]]
    return amounts[:n], ball, [rows[i] for i in np.flatnonzero(out)]


def pack(d, amounts, shapes, curves):
    n, times = len(amounts), d["times"]
    fade = np.clip((times[-1] - times) / .5, 0, 1)
    A = amounts[:, :, :shapes] * (fade * fade * (3 - 2 * fade))[None, :, None]
    flat = A.transpose(0, 2, 1).reshape(-1, len(times))
    u, s, v = np.linalg.svd(flat.T @ flat)
    curve = u[:, :curves]                                  # times x curves
    C = (flat @ curve).reshape(n, shapes, curves)
    step = np.maximum(np.abs(C).max(0), 1e-6) / 127
    q = np.round(C / step).astype(np.int8)
    back = (q * step) @ curve.T
    error = np.sqrt(((back - A.transpose(0, 2, 1)) ** 2).sum((1, 2)).mean() / (A ** 2).sum((1, 2)).mean())
    half = d["shapes"][:shapes].astype(np.float32) * d["shape_step"][:shapes, None, None]
    top = np.abs(half).max((1, 2))
    # The nets are the same left and right, so the right half says it all.
    right = d["right"]
    rest = np.round(d["rest"][:, right] * .8).astype(np.int16)  # eighths of a millimetre
    both = np.abs(d["rest"][:, right] - d["rest"][:, d["left"]] * [1, 1, -1]).max()
    assert both <= 8, both
    wind = d["wind"][:, ::2, :shapes].astype(np.float32) * float(d["wind_step"])
    windy = np.abs(wind).max((0, 1)) / 127
    blobs = [("shapes", np.round(half / top[:, None, None] * 127).astype(np.int8)), ("parity", d["parity"][:shapes].astype(np.int8)),
             ("hits", q), ("wind", np.round(wind / windy).astype(np.int8)), ("rest", rest),
             ("curves", curve.astype(np.float32)), ("times", times.astype(np.float32)), ("hitStep", step.astype(np.float32)),
             ("shapeTop", top.astype(np.float32)), ("windStep", windy.astype(np.float32))]
    head = dict(version=1, shapes=shapes, curves=curves, half=int(len(right)), hits=n, windFrames=wind.shape[1], windLoop=12.8,
                fall=[float(p) for p in d["pocket"]], sets=d["table"], blobs={})
    body = b""
    for name, a in blobs:
        body += b"\0" * (-len(body) % 4)
        head["blobs"][name] = [len(body), int(a.size)]
        body += a.tobytes()
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-(len(text) + 4) % 4)
    return struct.pack("<I", len(text)) + text + body, error


if __name__ == "__main__":
    d = load(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "result", "out"))
    amounts, ball, swapped = screen(d)
    print(len(swapped), "more shots swapped for a neighbour")
    for r in swapped:
        print("  ", r)
    os.makedirs(OUT, exist_ok=True)
    for name, (shapes, curves) in SIZES.items():
        data, error = pack(d, amounts, shapes, curves)
        path = os.path.normpath(os.path.join(OUT, f"net-{name}.bin"))
        open(path, "wb").write(data)
        print(f"{path}  {len(data) / 1000:.0f} KB, packing error {error * 100:.1f} %")
    # What the game's own ball is matched to: how deep and how fast it comes back.
    for speed in (5, 12, 21, 32):
        q = [i for i, r in enumerate(d["rows"][:len(ball)]) if r["panel"] == "back" and r["cond"] == 0 and r["speed"] == speed and r["angle"] == 0 and .4 < r["b"] < 2 and r["a"] < 3]
        x = ball[q][..., 0]
        k = x.argmax(1)
        at = lambda t: np.array([[np.interp(t, d["times"], b[:, a]) for a in range(3)] for b in ball[q]]).mean(0).round(2)
        print(speed, "m/s: centre reaches", x.max(1).mean().round(2), "after", d["times"][k].mean().round(3), "s; at .1 .2 .4 .8 1.5 2.9 s:", [at(t).tolist() for t in (.1, .2, .4, .8, 1.5, 2.9)])

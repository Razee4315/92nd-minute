"""Turns simulated nets into a few shapes that the game can add together.

The part of the movement that simply follows the ball (the pocket) is taken out first, because the
game knows where its own ball is and can draw that part exactly. What remains - the slack running
outward, the roof and sides being dragged along, the net swinging back - is written as a sum of
shapes, each either the same on the left and right or opposite, so a shot at one side also serves
the other.
"""
import numpy as np
import torch
from model import BALL_R, DEPTH, HALF, HEIGHT

TIMES = 3.0 * (np.arange(72) / 71) ** 1.7   # seconds after the first touch: close together at the start
REACH = BALL_R + .002


def pin_mask(net):
    """0 where the net is tied, rising to 1 about 40 cm away. The game uses the same sum."""
    r = net.flat[net.knots]
    x, y, z = r.T
    front = x
    ground = np.where(net.normal[:, 1] > 0, 9, y)
    corner = np.hypot(DEPTH - x, HEIGHT - y) + (HALF - np.abs(z))
    near = np.minimum(np.minimum(front, ground), corner)
    return 1 - np.exp(-near / .16)


def pocket(net, rest, ball, mask, shape):
    """Movement of every knot that follows from where the ball is. rest (..., K, 3), ball (..., 3)."""
    L, power = shape
    t = lambda a: torch.as_tensor(np.asarray(a, np.float32), device=ball.device)
    n, m = t(net.normal), t(mask)
    out = torch.zeros(ball.shape[:-1] + (len(m), 3), device=ball.device)
    gap = rest - ball[..., None, :]
    for axis in range(3):
        on = n[:, axis] != 0
        # A knot on an edge belongs to two panels, so each takes a share.
        share = n[:, axis].abs() / n.abs().sum(1).clamp(min=1)
        for sign in ((1,) if axis < 2 else (1, -1)):
            face = on & (n[:, axis] == sign)
            others = [a for a in range(3) if a != axis]
            across = gap[..., others].norm(dim=-1)
            away = across + 1e3 * (~face)
            close = torch.softmax(-(away / .06) ** 2, -1)
            surface = (close * rest[..., axis] * sign).sum(-1)
            deep = (ball[..., axis] * sign + REACH - surface).clamp(min=0) * (away.min(-1).values < .2)
            fall = torch.exp(-((across - .10).clamp(min=0) / L) ** power)
            out[..., axis] += sign * share * face * m * fall * deep[..., None]
    return out


class Halves:
    """Splits movement into a part equal on both sides and a part opposite on both sides."""
    def __init__(self, net, device):
        z = net.cells[:, 2]
        mid = z.max() // 2
        self.right = torch.as_tensor(np.flatnonzero(z >= mid), device=device)
        self.left = torch.as_tensor(net.mirror[np.flatnonzero(z >= mid)], device=device)
        self.centre = torch.as_tensor((z[z >= mid] == mid), device=device)
        self.flip = torch.tensor([1., 1, -1], device=device)
        self.count = len(self.right)

    def split(self, d):
        a, b = d[..., self.right, :], d[..., self.left, :] * self.flip
        scale = torch.where(self.centre, .5, 2 ** -.5)[:, None]
        even, odd = (a + b) * scale, (a - b) * scale
        return even.flatten(-2), odd.flatten(-2)

    def join(self, v):
        """A shape as movement of the right half, in metres."""
        return v.reshape(-1, self.count, 3) * torch.where(self.centre, 1., 2 ** -.5)[:, None]


class Shapes:
    def __init__(self, net, device):
        self.h, self.device = Halves(net, device), device
        n = self.h.count * 3
        self.cov = [torch.zeros((n, n), dtype=torch.float32, device=device) for _ in range(2)]
        self.total = 0.

    def add(self, d, weight=1.):
        """d: (rows, knots, 3) in metres."""
        for c, part in zip(self.cov, self.h.split(d)):
            c += weight * part.T @ part
        self.total += weight * float((d ** 2).sum())

    def solve(self, most):
        found = []
        for c, parity in zip(self.cov, (1, -1)):
            values, vectors = torch.linalg.eigh(c.double() if c.shape[0] < 6000 else c)
            for q in range(1, most + 1):
                found.append((float(values[-q]), parity, vectors[:, -q].float()))
        found.sort(key=lambda f: -f[0])
        self.values = np.array([f[0] for f in found[:most]])
        self.parity = np.array([f[1] for f in found[:most]])
        self.vectors = torch.stack([f[2] for f in found[:most]])
        self.even = torch.as_tensor(self.parity > 0, device=self.device)
        self.kept = np.cumsum(self.values) / max(self.total, 1e-12)

    def write(self, d):
        """Amounts of every shape: (..., most)."""
        even, odd = self.h.split(d)
        return torch.where(self.even, even @ self.vectors.T, odd @ self.vectors.T)

    def read(self, amounts, count):
        """Movement of all knots from the first `count` shapes."""
        a, v = amounts[..., :count], self.vectors[:count]
        e = self.even[:count]
        h = self.h
        out = torch.zeros(amounts.shape[:-1] + (len(h.right) * 2 - int(h.centre.sum()), 3), device=self.device)
        for parity, on in ((1, e), (-1, ~e)):
            half = (a[..., on] @ v[on]).reshape(amounts.shape[:-1] + (h.count, 3))
            side = half * torch.where(h.centre, 1., 2 ** -.5)[:, None]
            out[..., h.right, :] += side
            mirrored = side * h.flip * parity
            away = ~h.centre
            out[..., h.left[away], :] += mirrored[..., away, :]
        return out

    def half_shapes(self):
        """(shapes, half the knots, 3), ready to be scaled by the amounts."""
        return self.h.join(self.vectors).cpu().numpy()


def align(frames, times, contact):
    """Resample (time, world, ...) so that every world starts at its first touch."""
    times = np.asarray(times)
    want = contact[:, None] + TIMES[None]
    want = np.minimum(want, times[-1])
    i = np.clip(np.searchsorted(times, want) - 1, 0, len(times) - 2)
    f = ((want - times[i]) / (times[i + 1] - times[i])).clip(0, 1).astype(np.float32)
    w = np.arange(len(contact))[:, None]
    f = f.reshape(f.shape + (1,) * (frames.ndim - 2))
    return frames[i, w] * (1 - f) + frames[i + 1, w] * f


def fit_pocket(net, rest, moved, ball, mask, device):
    """Best width and roundness of the pocket, over moments when the ball leans on the net."""
    best = None
    R = torch.as_tensor(rest, device=device)
    D, B = torch.as_tensor(moved, device=device), torch.as_tensor(ball, device=device)
    plain = float((D ** 2).sum())
    for L in (.2, .3, .4, .55, .75, 1., 1.4):
        for power in (.7, 1., 1.4, 2.):
            left = sum(float(((D[i:i + 64] - pocket(net, R[i:i + 64], B[i:i + 64], mask, (L, power))) ** 2).sum()) for i in range(0, len(D), 64))
            if best is None or left < best[0]:
                best = (left, (L, power))
    return best[1], best[0] / plain


def ball_law(times, ball, contact, rows):
    """Plain numbers about how the net takes the ball, for matching the game's own ball to it."""
    out = []
    for i, r in enumerate(rows):
        if r["panel"] == "none":
            continue
        axis, edge = {"back": (0, DEPTH), "side": (2, HALF), "roof": (1, HEIGHT)}[r["panel"]]
        p = ball[i, :, axis]
        k = int(p[:45].argmax())
        out.append(dict(**{q: (float(v) if q in ("a", "b", "speed", "angle") else v) for q, v in r.items() if q != "frame"},
                        deepest=round(float(p[k] + BALL_R - edge), 3), deepest_at=round(float(TIMES[k]), 3),
                        rebound=round(float(p[k] - p[min(k + 14, 71)]), 3), ends=[round(float(x), 2) for x in ball[i, -1]]))
    return out

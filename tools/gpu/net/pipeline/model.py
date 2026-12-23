"""The goal net as cords and knots.

Goal space, in metres: x runs from the goal line (0) to the back of the net (1.8), y is up,
z runs from post to post (-3.66 to 3.66). It is the same box as in src/stadium.ts, less 105 in x.
"""
import numpy as np

DEPTH, HEIGHT, HALF = 1.8, 2.44, 3.66
CELLS = (15, 20, 60)  # squares of about 12 cm: depth, height, width
BALL_R, BALL_M, CORD_R = .11, .43, .002
FREE, PINNED = 0, 1

CORD_EA, CORD_KG = 2200., .0052       # newtons at 100 % stretch once the knots give; kg per metre
ROPE_EA, ROPE_KG = 4200., .020        # border rope
# How much longer each cord is than the straight line it hangs along.
SLACK = {"back z": 1.002, "back y": 1.018, "side x": 1.005, "side y": 1.018, "roof x": .996, "roof z": .997}
ROPE = {"rear": .950, "corner": 1.004, "eave": .994, "ground": 1.004}
# name: mass of cord, extra kg per metre lying on the roof, air drag, inner damping per second
CONDITIONS = {"dry": (1., 0., 1., .5), "wet": (1.75, 0., 1.1, 1.2), "snow": (1.35, .013, 1.25, 1.5)}


class Net:
    def __init__(self, sub=2):
        self.sub, s = sub, sub
        nx, ny, nz = (c * s for c in CELLS)
        index, grid = {}, []
        lines = []  # (nodes along one cord, slack, rope?)

        def node(i, j, k):
            key = (i, j, k)
            if key not in index:
                index[key] = len(grid)
                grid.append(key)
            return index[key]

        def panel(at, m, n, slack_a, slack_b, border_a, border_b):
            """at(a, b) is a grid place. Border ropes are given for the first and last line, or None."""
            for b in range(0, n + 1, s):
                rope = border_a[0] if b == 0 else border_a[1] if b == n else None
                if rope != "skip":
                    lines.append(([node(*at(a, b)) for a in range(m + 1)], ROPE[rope] if rope else SLACK[slack_a], bool(rope)))
            for a in range(0, m + 1, s):
                rope = border_b[0] if a == 0 else border_b[1] if a == m else None
                if rope != "skip":
                    lines.append(([node(*at(a, b)) for b in range(n + 1)], ROPE[rope] if rope else SLACK[slack_b], bool(rope)))

        # Shared edges are made once: the back owns its four borders, each side its eave and ground.
        panel(lambda a, b: (nx, b, a), nz, ny, "back z", "back y", ("ground", "rear"), ("corner", "corner"))
        for k in (0, nz):
            panel(lambda a, b: (a, b, k), nx, ny, "side x", "side y", ("ground", "eave"), (None, "skip"))
        panel(lambda a, b: (a, ny, b), nx, nz, "roof x", "roof z", ("skip", "skip"), (None, "skip"))

        self.grid = np.array(grid, np.int32)
        self.n = len(grid)
        step = np.array([DEPTH / nx, HEIGHT / ny, 2 * HALF / nz])
        self.flat = self.grid * step - [0, 0, HALF]
        n = self.n
        self.nbr = np.full((n, 4), -1, np.int32)
        self.length = np.ones((n, 4), np.float32)
        self.k = np.zeros((n, 4), np.float32)
        used = np.zeros(n, int)
        cord, rope = np.zeros(n), np.zeros(n)
        for nodes, slack, is_rope in lines:
            for a, b in zip(nodes, nodes[1:]):
                gap = np.linalg.norm(self.flat[a] - self.flat[b])
                rest = gap * slack
                for u, w in ((a, b), (b, a)):
                    self.nbr[u, used[u]] = w
                    self.length[u, used[u]] = rest
                    self.k[u, used[u]] = (ROPE_EA if is_rope else CORD_EA) / rest
                    used[u] += 1
                (rope if is_rope else cord)[[a, b]] += gap / 2
        i, j, k = self.grid.T
        roof = j == ny
        self.mass = np.stack([
            cord * CORD_KG * m + rope * ROPE_KG * (1 + (m - 1) * .5) + (cord + rope) * extra * (roof + .12 * ~roof)
            for m, extra, _, _ in CONDITIONS.values()]).astype(np.float32)
        self.drag = np.array([c[2] for c in CONDITIONS.values()], np.float32)
        self.damp = np.array([c[3] for c in CONDITIONS.values()], np.float32)
        # The net's own width against the air, per node.
        self.width = ((cord * .0035 + rope * .008) * .5 * 1.2 * 1.1).astype(np.float32)
        knot = (i % s == 0) & (j % s == 0) & (k % s == 0)
        pin = knot & (i == 0)                                         # tied to posts and crossbar
        pin |= (j == 0) & knot & ((i == nx) & (k % (3 * s) == 0) | ((k == 0) | (k == nz)) & (i % (3 * s) == 0))  # pegs
        pin |= (i == nx) & (j == ny) & ((k == 0) | (k == nz))        # rear corners held by the stanchions
        self.pin = pin.astype(np.int32)
        # How far each tied knot follows a shaking crossbar (first) or the post at positive z (second).
        z, y = self.flat[:, 2], self.flat[:, 1]
        bar = (i == 0) & (j == ny)
        self.shake = np.stack([np.where(bar, 1 - (z / HALF) ** 2, 0),
                               np.where((i == 0) & (k == nz), (y / HEIGHT) ** 1.5, 0) + np.where(bar, .5 + .5 * z / HALF, 0)], 1).astype(np.float32) * pin[:, None]
        # Knots alone are kept; the game draws the cords between them.
        self.knots = np.flatnonzero(knot)
        cells = self.grid[self.knots] // s
        self.knots = self.knots[np.lexsort((cells[:, 0], cells[:, 1], cells[:, 2]))]
        self.cells = self.grid[self.knots] // s
        find = {tuple(c): q for q, c in enumerate(self.cells)}
        self.mirror = np.array([find[(a, b, CELLS[2] - c)] for a, b, c in self.cells])
        self.normal = np.stack([self.cells[:, 0] == CELLS[0], self.cells[:, 1] == CELLS[1],
                                np.where(self.cells[:, 2] == 0, -1, np.where(self.cells[:, 2] == CELLS[2], 1, 0))], 1).astype(np.float32)

    def start(self):
        """Slack cords need a nudge outward, or they stay balanced on a knife edge."""
        i, j, k = self.grid.T
        nx, ny, nz = (c * self.sub for c in CELLS)
        x = self.flat.copy()
        free = self.pin == 0
        x[:, 0] += .02 * free * (i == nx) * np.sin(np.pi * j / ny)
        x[:, 1] -= .01 * free * (j == ny)
        x[:, 2] += .015 * free * np.sign(k - nz / 2) * ((k == 0) | (k == nz)) * np.sin(np.pi * j / ny)
        return x.astype(np.float32)


def rate(sub):
    """Steps per second at which the stiffest cord stays stable."""
    return 11000 * sub


# ---------------------------------------------------------------- shots into the net
def shot(panel, a, b, speed, angle, z_angle=0.):
    """Where the ball is aimed on the flat panel, and how it gets there.

    back: a = z, b = y, angle = degrees across towards positive z.
    side: a = x, b = y on the side at positive z, angle = degrees off the side net.
    roof: a = z, b = x, angle = degrees upward.
    """
    t = np.radians(angle)
    if panel == "back":
        aim, way, out = (DEPTH, b, a), (np.cos(t), 0, np.sin(t)), (1, 0, 0)
    elif panel == "side":
        aim, way, out = (a, b, HALF), (np.cos(t), 0, np.sin(t)), (0, 0, 1)
    else:
        aim, way, out = (b, HEIGHT, a), (np.cos(t), np.sin(t), 0), (0, 1, 0)
    way, aim = np.array(way), np.array(aim, float)
    run = .36 / max(.2, way @ np.array(out))
    p = aim - way * run
    p[1] = max(p[1], BALL_R)
    p[2] = np.clip(p[2], -HALF + .13, HALF - .13) if panel != "side" else p[2]
    return p, way * speed, run / speed


FULL = [
    ("dry", "back", [0, .61, 1.22, 1.83, 2.44, 3.05, 3.42], [.15, .5, .95, 1.4, 1.85, 2.26], [5, 12, 21, 32], [-30, 0, 30]),
    ("dry", "side", [.35, .9, 1.45], [.15, .7, 1.3, 1.95], [8, 18, 29], [18, 42]),
    ("dry", "roof", [0, 1.1, 2.2, 3.2], [.4, .9, 1.4], [8, 18, 29], [18, 40]),
    ("wet", "back", [0, .61, 1.22, 1.83, 2.44, 3.05, 3.42], [.15, .5, .95, 1.4, 1.85, 2.26], [5, 12, 21, 32], [0]),
    ("wet", "side", [.35, .9, 1.45], [.15, .7, 1.3, 1.95], [8, 18, 29], [28]),
    ("wet", "roof", [0, 1.1, 2.2, 3.2], [.4, .9, 1.4], [8, 18, 29], [28]),
    ("snow", "back", [0, .61, 1.22, 1.83, 2.44, 3.05, 3.42], [.15, .5, .95, 1.4, 1.85, 2.26], [5, 12, 21, 32], [0]),
    ("snow", "side", [.35, .9, 1.45], [.15, .7, 1.3, 1.95], [8, 18, 29], [28]),
    ("snow", "roof", [0, 1.1, 2.2, 3.2], [.4, .9, 1.4], [8, 18, 29], [28]),
]
SMOKE = [
    ("dry", "back", [0, 1.83], [.5, 1.4], [12, 26], [0]),
    ("dry", "side", [.9], [.7], [18], [18, 42]),
    ("dry", "roof", [1.1], [.9], [18], [18, 40]),
    ("wet", "back", [0], [1.4], [21], [0]),
    ("snow", "back", [0], [1.4], [21], [0]),
]


def worlds(sets, checks=0):
    """Every world to run: shots on the grid, frame hits, then random shots kept to test the blend."""
    names = list(CONDITIONS)
    rows, table = [], []
    for cond, panel, A, B, S, G in sets:
        table.append(dict(condition=cond, panel=panel, a=A, b=B, speed=S, angle=G, first=len(rows)))
        for a in A:
            for b in B:
                for speed in S:
                    for angle in G:
                        rows.append(dict(cond=names.index(cond), panel=panel, a=a, b=b, speed=speed, angle=angle, frame=-1))
    frames = len(rows)
    for c in range(len(names)):
        for f in range(3):  # bar up and down, bar back and forth, near post sideways
            rows.append(dict(cond=c, panel="none", a=0, b=0, speed=0, angle=0, frame=f))
    rng = np.random.default_rng(92)
    held = len(rows)
    for _ in range(checks):
        rows.append(dict(cond=0, panel="back", a=rng.uniform(0, 3.3), b=rng.uniform(.2, 2.2), speed=rng.uniform(8, 30), angle=rng.uniform(-28, 28), frame=-1))
    return rows, table, frames, held

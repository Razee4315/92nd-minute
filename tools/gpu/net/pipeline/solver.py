"""Moves many nets at once. NVIDIA Warp on the GPU, or the same sums in numba on a processor.

Cords pull but do not push, knots carry the mass, air drags on the cords, and a ball of 430 g pushes
the cords it touches and is pushed back. Steps are small enough to need no solver at all.
"""
import numpy as np
from model import BALL_M, BALL_R, CORD_R, Net, rate

CORD_DAMP = .16     # share of critical damping along a cord
KNOT_DAMP = .010    # newton seconds per metre between neighbours, whichever way they move
BALL_K, BALL_C, BALL_MU = 9000., 1.5, .45
GROUND_MU = .7
HARD_AT, HARD = .06, 3.  # past 6 % the knots are tight and a cord is three times as stiff
GIVE_BACK = .03     # share of its push the net returns to a ball on the way out: knots slide and keep the rest
WIND_LOOP = 12.8    # seconds after which the breeze repeats
SHAKE_HZ, SHAKE_FADE = 11., 6.5
WIND = [(1, .9, .35, 0.3), (2, -1.4, .8, 1.9), (5, 2.3, -.9, 4.1), (9, -3.1, 1.7, 2.2), (17, 4.2, 2.6, 5.3)]
WIND_SIZE = [.30, .28, .20, .13, .09]


class World:
    """What differs from one net to the next."""
    def __init__(self, count):
        self.n = count
        self.cond = np.zeros(count, np.int32)
        self.ball = np.zeros((count, 3), np.float32) + [0, -50, 0]
        self.speed = np.zeros((count, 3), np.float32)
        self.release = np.full(count, 1e9, np.float32)  # when the ball starts to move
        self.wind = np.zeros(count, np.float32)
        self.shake = np.zeros((count, 3), np.float32)   # how far the frame jumps, in metres
        self.part = np.zeros(count, np.int32)           # 0 crossbar, 1 post
        self.shake_at = np.full(count, 1e9, np.float32)


def damping(net):
    m = net.mass[0]
    pair = np.where(net.nbr >= 0, np.minimum(m[:, None], m[net.nbr]) / 2, 0)
    return (2 * CORD_DAMP * np.sqrt(net.k * pair)).astype(np.float32)


# ---------------------------------------------------------------- Warp
def warp_parts():
    import warp as wp

    @wp.func
    def breeze(p: wp.vec3, t: float, size: float):
        w = 2.0 * 3.14159265 * t / 12.8
        g = 0.30 * wp.sin(1.0 * w - 0.9 * p[2] - 0.35 * p[1] + 0.3)
        g = g + 0.28 * wp.sin(2.0 * w + 1.4 * p[2] - 0.8 * p[1] + 1.9)
        g = g + 0.20 * wp.sin(5.0 * w - 2.3 * p[2] + 0.9 * p[1] + 4.1)
        g = g + 0.13 * wp.sin(9.0 * w + 3.1 * p[2] - 1.7 * p[1] + 2.2)
        g = g + 0.09 * wp.sin(17.0 * w - 4.2 * p[2] - 2.6 * p[1] + 5.3)
        u = size * (0.55 + 0.9 * g)
        return wp.vec3(0.80 * u, 0.10 * size * g, 0.60 * u)

    @wp.kernel
    def advance(
        x0: wp.array2d(dtype=wp.vec3), v0: wp.array2d(dtype=wp.vec3),
        x1: wp.array2d(dtype=wp.vec3), v1: wp.array2d(dtype=wp.vec3),
        flat: wp.array(dtype=wp.vec3), pin: wp.array(dtype=wp.int32), sway: wp.array(dtype=wp.vec2),
        nbr: wp.array2d(dtype=wp.int32), rest: wp.array2d(dtype=wp.float32),
        k: wp.array2d(dtype=wp.float32), c: wp.array2d(dtype=wp.float32),
        mass: wp.array2d(dtype=wp.float32), width: wp.array(dtype=wp.float32),
        drag: wp.array(dtype=wp.float32), damp: wp.array(dtype=wp.float32),
        cond: wp.array(dtype=wp.int32), wind: wp.array(dtype=wp.float32),
        shake: wp.array(dtype=wp.vec3), part: wp.array(dtype=wp.int32), shake_at: wp.array(dtype=wp.float32),
        ball: wp.array(dtype=wp.vec3), speed: wp.array(dtype=wp.vec3), release: wp.array(dtype=wp.float32),
        push: wp.array(dtype=wp.vec3), touched: wp.array(dtype=wp.float32),
        clock: wp.array(dtype=wp.float32), extra: wp.array(dtype=wp.float32), dt: float,
    ):
        w, n = wp.tid()
        t = clock[0]
        if pin[n] == 1:
            s = t - shake_at[w]
            p = flat[n]
            if s > 0.0 and s < 3.0:
                p = p + shake[w] * (sway[n][part[w]] * wp.exp(-6.5 * s) * wp.sin(2.0 * 3.14159265 * 11.0 * s))
            x1[w, n] = p
            v1[w, n] = wp.vec3(0.0, 0.0, 0.0)
            return
        q = cond[w]
        x = x0[w, n]
        v = v0[w, n]
        m = mass[q, n]
        f = wp.vec3(0.0, -9.81 * m, 0.0) - v * (m * (damp[q] + extra[0]))
        for e in range(4):
            o = nbr[n, e]
            if o >= 0:
                d = x0[w, o] - x
                dv = v0[w, o] - v
                far = wp.length(d)
                u = d / wp.max(far, 1.0e-6)
                stretch = far - rest[n, e]
                if stretch > 0.0:
                    pull = wp.dot(dv, u)
                    stretch = stretch + 2.0 * wp.max(0.0, stretch - 0.06 * rest[n, e])
                    f = f + u * wp.max(k[n, e] * stretch + c[n, e] * pull, 0.0)
                elif far < 0.6 * rest[n, e]:
                    f = f + u * (0.02 * k[n, e] * (far - 0.6 * rest[n, e]))
                f = f + dv * 0.010
        air = breeze(x, t, wind[w]) - v
        f = f + air * (width[n] * drag[q] * wp.length(air))
        if t >= release[w]:
            d = x - ball[w]
            far = wp.length(d)
            deep = 0.112 - far
            if deep > 0.0:
                u = d / wp.max(far, 1.0e-6)
                dv = v - speed[w]
                vn = wp.dot(dv, u)
                size = wp.max(9000.0 * deep - 1.5 * vn, 0.0)
                slide = dv - u * vn
                g = u * size - slide * (0.45 * size / (wp.length(slide) + 0.15))
                f = f + g
                wp.atomic_sub(push, w, g)
                wp.atomic_min(touched, w, t)
        v = v + f * (dt / m)
        fast = wp.length(v)
        if fast > 90.0:
            v = v * (90.0 / fast)
        x = x + v * dt
        if x[1] < 0.004:
            grip = wp.max(0.0, 1.0 - 0.7 * 60.0 * dt)
            x = wp.vec3(x[0], 0.004, x[2])
            v = wp.vec3(v[0] * grip, wp.max(v[1], 0.0), v[2] * grip)
        x1[w, n] = x
        v1[w, n] = v

    @wp.kernel
    def roll(
        ball: wp.array(dtype=wp.vec3), speed: wp.array(dtype=wp.vec3), release: wp.array(dtype=wp.float32),
        push: wp.array(dtype=wp.vec3), clock: wp.array(dtype=wp.float32), dt: float,
    ):
        w = wp.tid()
        if clock[0] >= release[w]:
            v = speed[w]
            f = push[w] / 0.43
            into = wp.dot(v, f) / wp.max(wp.length(f), 1.0e-6)
            f = f * wp.clamp(0.515 - 0.485 * into / 0.4, 0.03, 1.0)
            v = v + (f + wp.vec3(0.0, -9.81, 0.0) - v * (0.013 * wp.length(v))) * dt
            p = ball[w] + v * dt
            if p[1] < 0.11:
                keep = 1.0 - 1.2 * dt
                up = 0.0
                if v[1] < -0.35:
                    up = -0.5 * v[1]
                    keep = 0.93
                v = wp.vec3(v[0] * keep, up, v[2] * keep)
                p = wp.vec3(p[0], 0.11, p[2])
            speed[w] = v
            ball[w] = p
        push[w] = wp.vec3(0.0, 0.0, 0.0)

    @wp.kernel
    def tick(clock: wp.array(dtype=wp.float32), dt: float):
        clock[0] = clock[0] + dt

    @wp.kernel
    def gather(x: wp.array2d(dtype=wp.vec3), knots: wp.array(dtype=wp.int32), out: wp.array2d(dtype=wp.vec3)):
        w, n = wp.tid()
        out[w, n] = x[w, knots[n]]

    return wp, advance, roll, tick, gather


class WarpSolver:
    parts = None

    def __init__(self, net, world, x, v=None, chunk=1 / 120, device=None):
        if WarpSolver.parts is None:
            WarpSolver.parts = warp_parts()
        wp, self.advance, self.roll, self.tick, self.gather = WarpSolver.parts
        self.wp, self.net, self.world = wp, net, world
        wp.init()
        self.device = device or ("cuda:0" if wp.get_cuda_device_count() else "cpu")
        self.dt = 1 / rate(net.sub)
        self.steps = max(2, int(round(chunk / self.dt / 2)) * 2)  # even, so the two buffers end where they began
        self.time = 0.
        W, D = world.n, self.device
        put = lambda a, t: wp.array(np.ascontiguousarray(a), dtype=t, device=D)
        x = np.broadcast_to(np.asarray(x, np.float32), (W, net.n, 3))
        v = np.zeros_like(x) if v is None else np.broadcast_to(np.asarray(v, np.float32), x.shape)
        self.x = [put(x, wp.vec3), wp.empty((W, net.n), dtype=wp.vec3, device=D)]
        self.v = [put(v, wp.vec3), wp.empty((W, net.n), dtype=wp.vec3, device=D)]
        self.ball, self.speed, self.release = put(world.ball, wp.vec3), put(world.speed, wp.vec3), put(world.release, wp.float32)
        self.push = wp.zeros(W, dtype=wp.vec3, device=D)
        self.touched = put(np.full(W, 1e9, np.float32), wp.float32)
        self.clock, self.extra = wp.zeros(1, dtype=wp.float32, device=D), wp.zeros(1, dtype=wp.float32, device=D)
        self.fixed = [put(net.flat.astype(np.float32), wp.vec3), put(net.pin, wp.int32), put(net.shake, wp.vec2),
                      put(net.nbr, wp.int32), put(net.length, wp.float32), put(net.k, wp.float32), put(damping(net), wp.float32),
                      put(net.mass, wp.float32), put(net.width, wp.float32), put(net.drag, wp.float32), put(net.damp, wp.float32),
                      put(world.cond, wp.int32), put(world.wind, wp.float32), put(world.shake, wp.vec3), put(world.part, wp.int32),
                      put(world.shake_at, wp.float32)]
        self.knots = put(net.knots.astype(np.int32), wp.int32)
        self.out = wp.empty((W, len(net.knots)), dtype=wp.vec3, device=D)
        self.graph, self.tried = None, not self.device.startswith("cuda")

    def record(self):
        """Record one chunk as a CUDA graph. This is on Warp's own stream; nothing here touches torch's."""
        self.tried = True
        try:
            with self.wp.ScopedCapture(device=self.device) as cap:
                self.plain()
            self.graph = cap.graph
        except Exception as e:
            print(f"Steps could not be recorded, running them one by one ({type(e).__name__}: {str(e)[:160]})", flush=True)

    def plain(self):
        wp, W, N = self.wp, self.world.n, self.net.n
        for s in range(self.steps):
            a, b = s % 2, 1 - s % 2
            wp.launch(self.advance, dim=(W, N), device=self.device, inputs=[
                self.x[a], self.v[a], self.x[b], self.v[b], *self.fixed,
                self.ball, self.speed, self.release, self.push, self.touched, self.clock, self.extra, self.dt])
            wp.launch(self.roll, dim=W, device=self.device, inputs=[self.ball, self.speed, self.release, self.push, self.clock, self.dt])
            wp.launch(self.tick, dim=1, device=self.device, inputs=[self.clock, self.dt])

    def run(self, extra=0.):
        """One chunk of time."""
        self.extra.fill_(extra)
        self.clock.fill_(self.time)  # kept in double here, so a long run does not drift
        if self.graph is not None:
            self.wp.capture_launch(self.graph)
        else:
            self.plain()  # the first chunk also compiles and loads the code, which cannot happen while recording
            if not self.tried:
                self.record()
        self.time += self.steps * self.dt

    def state(self):
        return self.x[0].numpy(), self.v[0].numpy()

    def look(self):
        self.wp.launch(self.gather, dim=(self.world.n, len(self.net.knots)), device=self.device, inputs=[self.x[0], self.knots, self.out])
        return self.out.numpy(), self.ball.numpy()

    def contact(self):
        return self.touched.numpy()


# ---------------------------------------------------------------- numba
def numba_step():
    import numba as nb
    from math import exp, pi, sin, sqrt

    @nb.njit(fastmath=True, cache=True)
    def one(w, x, v, y, u, flat, pin, sway, nbr, rest, k, c, mass, width, drag, damp, cond, wind, shake, part, shake_at,
           ball, speed, release, touched, t, extra, dt, steps):
        N = x.shape[1]
        q = cond[w]
        for _ in range(steps):
            on = t >= release[w]
            hit = False
            fx0 = fy0 = fz0 = 0.
            for n in range(N):
                if pin[n] == 1:
                    s = t - shake_at[w]
                    a = sway[n, part[w]] * exp(-6.5 * s) * sin(2 * pi * 11 * s) if 0 < s < 3 else 0.
                    for d in range(3):
                        y[w, n, d] = flat[n, d] + shake[w, d] * a
                        u[w, n, d] = 0
                    continue
                px, py, pz = x[w, n, 0], x[w, n, 1], x[w, n, 2]
                vx, vy, vz = v[w, n, 0], v[w, n, 1], v[w, n, 2]
                m = mass[q, n]
                z = m * (damp[q] + extra)
                fx, fy, fz = -z * vx, -9.81 * m - z * vy, -z * vz
                for e in range(4):
                    o = nbr[n, e]
                    if o < 0:
                        continue
                    dx, dy, dz = x[w, o, 0] - px, x[w, o, 1] - py, x[w, o, 2] - pz
                    ax, ay, az = v[w, o, 0] - vx, v[w, o, 1] - vy, v[w, o, 2] - vz
                    far = sqrt(dx * dx + dy * dy + dz * dz)
                    g = 1 / max(far, 1e-6)
                    dx, dy, dz = dx * g, dy * g, dz * g
                    L = rest[n, e]
                    F = 0.
                    if far > L:
                        a = ax * dx + ay * dy + az * dz
                        F = max(k[n, e] * (far - L + 2 * max(0., far - 1.06 * L)) + c[n, e] * a, 0.)
                    elif far < .6 * L:
                        F = .02 * k[n, e] * (far - .6 * L)
                    fx += F * dx + ax * .010
                    fy += F * dy + ay * .010
                    fz += F * dz + az * .010
                W0 = wind[w]
                bx = by = bz = 0.
                if W0 > 0:
                    r = 2 * pi * t / 12.8
                    G = (.30 * sin(r - .9 * pz - .35 * py + .3) + .28 * sin(2 * r + 1.4 * pz - .8 * py + 1.9)
                         + .20 * sin(5 * r - 2.3 * pz + .9 * py + 4.1) + .13 * sin(9 * r + 3.1 * pz - 1.7 * py + 2.2)
                         + .09 * sin(17 * r - 4.2 * pz - 2.6 * py + 5.3))
                    U = W0 * (.55 + .9 * G)
                    bx, by, bz = .8 * U, .1 * W0 * G, .6 * U
                bx, by, bz = bx - vx, by - vy, bz - vz
                a = width[n] * drag[q] * sqrt(bx * bx + by * by + bz * bz)
                fx += bx * a
                fy += by * a
                fz += bz * a
                if on:
                    dx, dy, dz = px - ball[w, 0], py - ball[w, 1], pz - ball[w, 2]
                    far = sqrt(dx * dx + dy * dy + dz * dz)
                    if far < .112:
                        g = 1 / max(far, 1e-6)
                        dx, dy, dz = dx * g, dy * g, dz * g
                        ax, ay, az = vx - speed[w, 0], vy - speed[w, 1], vz - speed[w, 2]
                        vn = ax * dx + ay * dy + az * dz
                        F = max(9000. * (.112 - far) - 1.5 * vn, 0.)
                        ax, ay, az = ax - dx * vn, ay - dy * vn, az - dz * vn
                        g = .45 * F / (sqrt(ax * ax + ay * ay + az * az) + .15)
                        gx, gy, gz = dx * F - ax * g, dy * F - ay * g, dz * F - az * g
                        fx, fy, fz = fx + gx, fy + gy, fz + gz
                        fx0, fy0, fz0 = fx0 - gx, fy0 - gy, fz0 - gz
                        hit = True
                g = dt / m
                vx, vy, vz = vx + fx * g, vy + fy * g, vz + fz * g
                far = sqrt(vx * vx + vy * vy + vz * vz)
                if far > 90:
                    vx, vy, vz = vx * 90 / far, vy * 90 / far, vz * 90 / far
                px, py, pz = px + vx * dt, py + vy * dt, pz + vz * dt
                if py < .004:
                    g = max(0., 1 - .7 * 60 * dt)
                    py, vx, vy, vz = .004, vx * g, max(vy, 0.), vz * g
                y[w, n, 0], y[w, n, 1], y[w, n, 2] = px, py, pz
                u[w, n, 0], u[w, n, 1], u[w, n, 2] = vx, vy, vz
            if on:
                if hit and t < touched[w]:
                    touched[w] = t
                a = .013 * sqrt(speed[w, 0] ** 2 + speed[w, 1] ** 2 + speed[w, 2] ** 2)
                gx, gy, gz = fx0, fy0, fz0
                g = (speed[w, 0] * gx + speed[w, 1] * gy + speed[w, 2] * gz) / max(sqrt(gx * gx + gy * gy + gz * gz), 1e-6)
                g = min(1., max(.03, .515 - .485 * g / .4))
                for d in range(3):
                    speed[w, d] += ((gx if d == 0 else gy if d == 1 else gz) * g / .43 - (9.81 if d == 1 else 0.) - a * speed[w, d]) * dt
                    ball[w, d] += speed[w, d] * dt
                if ball[w, 1] < .11:
                    ball[w, 1] = .11
                    g = 1 - 1.2 * dt
                    rise = 0.
                    if speed[w, 1] < -.35:
                        rise, g = -.5 * speed[w, 1], .93
                    speed[w, 0], speed[w, 1], speed[w, 2] = speed[w, 0] * g, rise, speed[w, 2] * g
            x, v, y, u = y, u, x, v
            t += dt

    @nb.njit(parallel=True, fastmath=True, cache=True)
    def go(x, v, y, u, flat, pin, sway, nbr, rest, k, c, mass, width, drag, damp, cond, wind, shake, part, shake_at,
           ball, speed, release, touched, t, extra, dt, steps):
        for w in nb.prange(x.shape[0]):
            one(w, x, v, y, u, flat, pin, sway, nbr, rest, k, c, mass, width, drag, damp, cond, wind, shake, part, shake_at,
                ball, speed, release, touched, t, extra, dt, steps)
        return t + dt * steps
    return go


class NumbaSolver:
    go = None

    def __init__(self, net, world, x, v=None, chunk=1 / 120):
        if NumbaSolver.go is None:
            NumbaSolver.go = numba_step()
        self.net, self.world, self.time = net, world, 0.
        self.dt = 1 / rate(net.sub)
        self.steps = max(2, int(round(chunk / self.dt / 2)) * 2)
        W = world.n
        self.x = np.broadcast_to(np.asarray(x, np.float32), (W, net.n, 3)).copy()
        self.v = np.zeros_like(self.x) if v is None else np.broadcast_to(np.asarray(v, np.float32), self.x.shape).copy()
        self.y, self.u = self.x.copy(), self.v.copy()
        self.ball, self.speed = world.ball.astype(np.float64), world.speed.astype(np.float64)
        self.touched = np.full(W, 1e9)
        self.c = damping(net)

    def run(self, extra=0.):
        n, w = self.net, self.world
        self.time = NumbaSolver.go(self.x, self.v, self.y, self.u, n.flat.astype(np.float32), n.pin, n.shake, n.nbr, n.length, n.k, self.c,
                                   n.mass, n.width, n.drag, n.damp, w.cond, w.wind, w.shake, w.part, w.shake_at,
                                   self.ball, self.speed, w.release, self.touched, self.time, extra, self.dt, self.steps)

    def state(self):
        return self.x.copy(), self.v.copy()

    def look(self):
        return self.x[:, self.net.knots].copy(), self.ball.astype(np.float32)

    def contact(self):
        return self.touched.astype(np.float32)


def settle(net, Solver, seconds=5., conditions=3):
    """Let one net per condition hang until it is still."""
    world = World(conditions)
    world.cond[:] = np.arange(conditions)
    s = Solver(net, world, net.start(), chunk=1 / 60)
    while s.time < seconds:
        s.run(extra=2. if s.time < seconds * .35 else 9. if s.time < seconds * .8 else 25.)
    x, v = s.state()
    left = np.linalg.norm(v, axis=-1).max(-1)
    # Left and right are the same net; average away what is left of the difference.
    key = {tuple(g): i for i, g in enumerate(net.grid)}
    far = net.grid[:, 2].max()
    other = np.array([key[(a, b, far - c)] for a, b, c in net.grid])
    return (x + x[:, other] * [1, 1, -1]).astype(np.float32) / 2, left

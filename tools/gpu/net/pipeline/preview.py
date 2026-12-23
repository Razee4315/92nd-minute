"""Pictures of nets as plain line drawings, laid out on contact sheets."""
import numpy as np
from PIL import Image, ImageDraw


def lines(net):
    find = {tuple(c): i for i, c in enumerate(net.cells)}
    out = []
    for (a, b, c), i in find.items():
        for q in ((a + 1, b, c), (a, b + 1, c), (a, b, c + 1)):
            j = find.get(q)
            if j is not None and (a in (0, 15) or c in (0, 60) or b == 20 or q[0] != a) and same_panel((a, b, c), q):
                out.append((i, j))
    return np.array(out)


def same_panel(p, q):
    return any(p[a] == q[a] == e for a, e in ((0, 15), (1, 20), (2, 0), (2, 60)))


VIEWS = {"front": ((-7.5, 2.1, 3.2), (.9, 1.05, 0)), "side": ((1.4, 1.5, 9.5), (1.1, 1.1, 0)), "behind": ((8., 2.6, 3.), (1.2, 1.1, 0)), "broadcast": ((-9., 7., 14.), (.9, 1., 0))}


def camera(view, size, zoom=1.):
    eye, look = (np.array(v, float) for v in VIEWS[view])
    f = look - eye
    f /= np.linalg.norm(f)
    r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r)
    u = np.cross(r, f)
    w, h = size
    scale = w * 1.05 * zoom * (.75 if view == "side" else 1.)

    def project(p):
        d = p - eye
        z = d @ f
        return np.stack([w / 2 + scale * (d @ r) / z, h / 2 - scale * (d @ u) / z], -1), z
    return project


def draw(net, pairs, x, ball=None, view="front", size=(420, 250), text="", colour=(236, 240, 244)):
    big = (size[0] * 2, size[1] * 2)
    im = Image.new("RGB", big, (38, 66, 44))
    d = ImageDraw.Draw(im)
    project = camera(view, big)
    p, z = project(x)
    far, near = z.max(), z.min()
    for i, j in pairs[np.argsort(-z[pairs].mean(1))]:
        s = .45 + .55 * (far - (z[i] + z[j]) / 2) / (far - near + 1e-6)
        d.line([tuple(p[i]), tuple(p[j])], fill=tuple(int(c * s) for c in colour), width=1)
    frame = np.array([[0, 0, -3.66], [0, 2.5, -3.66], [0, 2.5, 3.66], [0, 0, 3.66]])
    q, _ = project(frame)
    d.line([tuple(a) for a in q], fill=(255, 255, 255), width=6)
    if ball is not None and ball[1] > -5:
        c, zz = project(np.asarray(ball, float)[None])
        r = big[0] * 1.05 * (.75 if view == "side" else 1) * .11 / zz[0]
        d.ellipse([c[0, 0] - r, c[0, 1] - r, c[0, 0] + r, c[0, 1] + r], fill=(255, 196, 60), outline=(60, 40, 0))
    if text:
        d.text((12, 8), text, fill=(255, 255, 255), font_size=24)
    return im.resize(size, Image.LANCZOS)


def sheet(path, rows):
    w = max(sum(i.width for i in r) for r in rows)
    im = Image.new("RGB", (w, sum(r[0].height for r in rows)))
    y = 0
    for r in rows:
        x = 0
        for i in r:
            im.paste(i, (x, y))
            x += i.width
        y += r[0].height
    im.save(path, quality=86)

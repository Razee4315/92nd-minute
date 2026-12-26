"""Seat Rocketbox heads on the m301 shirt. Run from the repo root before lods.mjs.

Only the mesh below the jaw is cut. UV splits at the nape share skinning.
No per-frame welding or extra draw calls. Requires Python 3 and NumPy.
"""
from pathlib import Path
import numpy as np

DIR = Path('public/players')


def read(name):
    data = (DIR / (name + '.bin')).read_bytes()
    n, m = map(int, np.frombuffer(data, '<u4', 2))
    start = 8
    fields = []
    for width, kind in [(3, '<f4'), (3, '<f4'), (2, '<f4'), (4, '<u2'), (4, '<f4')]:
        field = np.frombuffer(data, kind, n * width, start).reshape(-1, width).copy()
        start += field.nbytes
        fields.append(field)
    indices = np.frombuffer(data, '<u2', m, start).reshape(-1, 3)
    return fields, indices


def write(name, fields, faces):
    used, inverse = np.unique(faces, return_inverse=True)
    header = np.asarray([len(used), faces.size], '<u4')
    assert len(used) < 65536
    chunks = [header, *(field[used] for field in fields), inverse.astype('<u2')]
    (DIR / (name + '.bin')).write_bytes(b''.join(x.tobytes() for x in chunks))


def ring(positions, faces):
    # Weld on position for the edge walk only. Original UVs remain split.
    xyz, first, weld = np.unique(positions.round(5), axis=0, return_index=True, return_inverse=True)
    triangles = weld.reshape(-1)[faces]
    edges = np.concatenate([triangles[:, [i, (i+1) % 3]] for i in range(3)])
    keys, count = np.unique(np.sort(edges, axis=1), axis=0, return_counts=True)
    border = keys[count == 1]
    graph = {}
    for u, v in border:
        graph.setdefault(u, []).append(v)
        graph.setdefault(v, []).append(u)
    # Closed loop nearest the back of the shirt. Start at its UV split.
    start = min(graph, key=lambda i: np.linalg.norm(xyz[i] - [0, 1.556, -.062]))
    ids = [start]
    while True:
        i = ids[-1]
        assert len(graph[i]) == 2
        k = next(x for x in graph[i] if x not in ids[-2:])
        if k == start:
            break
        assert k not in ids
        ids.append(k)
    if xyz[ids[1], 0] > 0:
        ids[1:] = reversed(ids[1:])
    return first[ids]


def angles(p):
    a = np.arctan2(p[:, 0], p[:, 2])
    return np.r_[-np.pi, a[1:], np.pi]


def bridge(lo, hi, pos):
    # Find the best non-crossing strip in collar space. Prefer well-shaped
    # triangles. Reject inward faces and triangles crossing the nape.
    cost = np.full((len(lo), len(hi)), np.inf)
    cost[0, 0] = 0
    prev = {}
    for i, a in enumerate(lo):
        for j, b in enumerate(hi):
            if not np.isfinite(cost[i, j]):
                continue
            for left, right in ((i+1, j), (i, j+1)):
                if left == len(lo) or right == len(hi):
                    continue
                tri = [a, lo[left], b] if left > i else [a, hi[right], b]
                u, v, w = pos[tri]
                cross = np.cross(v-u, w-u)
                out = np.dot(cross[[0, 2]], (u+v+w)[[0, 2]])
                if out < 1e-8 or np.linalg.norm(v-w) > .08:
                    continue
                lengths = ((u-v)**2 + (u-w)**2 + (v-w)**2).sum()
                score = cost[i, j] + lengths / np.linalg.norm(cross)
                if score < cost[left, right]:
                    cost[left, right] = score
                    prev[left, right] = (i, j), tri
    faces = []
    at = (len(lo)-1, len(hi)-1)
    while at != (0, 0):
        at, tri = prev[at]
        faces.append(tri)
    return np.asarray(faces)


def fit(name, body, collar):
    fields, faces = read(name)
    pos, normals, uv, joints, weights = fields
    old = ring(pos, faces)
    target = body[0][collar]
    if np.array_equal(pos[old], target) and np.array_equal(weights[old], body[4][collar]):
        return
    angle = np.arctan2(pos[:, 0], pos[:, 2])
    y = np.interp(angle, angles(target), target[np.r_[0:len(target), 0], 1])
    keep = (pos[:, 1] - y > (.008 if name == 'm007_head' else .013))
    cut = faces[keep[faces].all(axis=1)]
    edge = ring(pos, cut)
    assert np.all(np.diff(angles(pos[edge])) > 0)
    # Separate the two sides of the UV seam in the existing texture.
    seam = np.flatnonzero(np.linalg.norm(pos - pos[edge[0]], axis=1) < .00001)
    hi = np.r_[seam[uv[seam, 0].argmin()], edge[1:], seam[uv[seam, 0].argmax()]]
    assert uv[hi[0], 0] < .08 and uv[hi[-1], 0] > .92
    # Sample inside the neck island even when the new collar extends below it.
    a = angles(target)
    st = np.stack([np.interp(a, angles(pos[edge]), uv[hi, k]) for k in (0, 1)], axis=1)
    vmin = np.interp(a, angles(pos[old]), uv[np.r_[old, old[0]], 1])
    st[:, 1] = np.maximum(st[:, 1]-.044, vmin+.016)
    st[:, 0] = np.clip(st[:, 0], .018, .982)
    source = np.r_[collar, collar[0]]
    lo = np.arange(len(pos), len(pos) + len(source))
    strip = np.c_[np.sin(a), np.full(len(a), .28), np.cos(a)]
    strip /= np.linalg.norm(strip, axis=1, keepdims=True)
    attach = [body[0][source], strip, st, body[3][source], body[4][source]]
    expanded = [np.concatenate((base, tail.astype(base.dtype))) for base, tail in zip(fields, attach)]
    new_faces = np.vstack((cut, bridge(lo, hi, expanded[0])))
    assert np.array_equal(expanded[0][ring(expanded[0], new_faces)], target)
    write(name, expanded, new_faces)
    print(name, len(old), '->', len(collar), 'shared vertices,', len(new_faces), 'faces')


if __name__ == '__main__':
    model, triangles = read('m301_body')
    rim = ring(model[0], triangles)
    assert len(rim) == 22
    for path in sorted(DIR.glob('m*_head.bin')):
        fit(path.stem, model, rim)

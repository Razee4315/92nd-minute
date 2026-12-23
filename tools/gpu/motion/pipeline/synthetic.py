"""An export made only from the hand-drawn keys, to test the importer without a GPU.

    python synthetic.py <out.bin>
"""
import sys

import numpy as np

from clips import clips
from rig import continuous, load_neutral, nlerp, pose
from score import judge, settle


def blend(clip, neutral):
    """Ease from key to key. Stiff on purpose; never meant for the game."""
    keys = [(k["t"], *pose(neutral, **k["pose"])) for k in clip.keys]
    n = int(round(clip.seconds * 30)) + 1
    root, quat = np.zeros((n, 3)), np.zeros((n, 22, 4))
    for f in range(n):
        i = max([0] + [a for a, k in enumerate(keys) if k[0] <= f / 30])
        j = min(i + 1, len(keys) - 1)
        u = 0. if i == j else float(np.clip((f / 30 - keys[i][0]) / (keys[j][0] - keys[i][0]), 0, 1))
        u = u * u * (3 - 2 * u)
        root[f], quat[f] = keys[i][1] * (1 - u) + keys[j][1] * u, nlerp(keys[i][2], keys[j][2], u)
    return settle(neutral, root, continuous(quat))


if __name__ == "__main__":
    from stage_export import write
    neutral, items = load_neutral(), []
    for clip in clips:
        root, quat = blend(clip, neutral)
        s = judge(clip, neutral, root, quat)
        items.append((clip, [dict(root=root, quat=quat, source="keys", prompt="", **s)] * 2))
    write(sys.argv[1], neutral, items, "hand-drawn keys only, for testing")

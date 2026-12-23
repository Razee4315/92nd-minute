#!/usr/bin/env bash
# Prepare a Colab GPU runtime for the net simulation. No login, token or Drive. Under a minute; safe to repeat.
# Uses /content/motion/env when it is there, since it already holds Warp. Changes nothing in it.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
nvidia-smi --query-gpu=name,memory.total,memory.free --format=csv,noheader || { echo "No GPU: Runtime > Change runtime type > A100"; exit 1; }
PY=
for try in /content/motion/env/bin/python "$HERE/env/bin/python" "$(command -v python3)"; do
  [ -x "$try" ] && "$try" -c "import warp, torch, numba, PIL, numpy" 2>/dev/null && { PY=$try; break; }
done
if [ -z "$PY" ]; then
  # A small environment of our own that sees Colab's torch, numba, numpy and pillow underneath.
  python3 -m pip install -q uv
  python3 -m uv venv -q --clear --python "$(command -v python3)" "$HERE/env"
  SITE=$("$HERE/env/bin/python" -c "import site; print(site.getsitepackages()[0])")
  python3 - "$SITE" <<'PYTHON'
import importlib.util, os, sys
folders = {os.path.dirname(os.path.dirname(importlib.util.find_spec(m).origin)) for m in ("torch", "numpy", "numba", "PIL")}
open(os.path.join(sys.argv[1], "zz_colab.pth"), "w").write("\n".join(sorted(folders)) + "\n")
PYTHON
  python3 -m uv pip install -q --python "$HERE/env/bin/python" --no-deps warp-lang==1.20.1
  PY=$HERE/env/bin/python
fi
echo "$PY" > "$HERE/.python"
"$PY" -c "import warp as wp, torch; wp.init(); print('Warp', wp.config.version, [d.name for d in wp.get_cuda_devices()], 'torch', torch.__version__)"
echo READY

#!/usr/bin/env bash
# Prepare a fresh Colab GPU runtime for the motion pipeline. No login or token is needed here.
#
# How long: about 3 to 6 minutes on a new runtime (packages 1 to 2, Kimodo and its foot-skate helper
# about 1, model weights and text adapters 1.5 GB about 1, captures under 1). Under 20 seconds when
# run again on the same runtime. Nothing is kept on Drive; a new runtime runs it again.
#
# Colab's own Python, torch and CUDA stay untouched. The few packages that must differ go into
# /content/motion/env, which sees Colab's packages underneath.
set -euo pipefail
ROOT=${MOTION_ROOT:-/content/motion}
ENV=$ROOT/env
KIMODO=e1c219c99b4b94ba48be1fb6a1cbc64ecee4c954
WEIGHTS=0e3c89024d896064b6851201373f7834784a386b
MNTP=31474e395ada192e8ed1586db6be79fb3b70c9c0
SUPERVISED=baa8ebf04a1c2500e61288e7dad65e8ae42601a7
mkdir -p "$ROOT/cmu" "$ROOT/models"
START=$SECONDS
say() { echo "[$((SECONDS - START)) s] $*"; }

if ! nvidia-smi >/dev/null 2>&1; then
  echo "No GPU. In Colab choose Runtime, Change runtime type, A100 GPU (L4 also works), then run this again." >&2
  exit 1
fi
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader

if [ ! -f "$ROOT/.packages" ]; then
  say "Packages"
  python3 -m pip install -q uv
  python3 -m uv venv -q --clear --python "$(command -v python3)" "$ENV"
  SITE=$("$ENV/bin/python" -c "import site; print(site.getsitepackages()[0])")
  # Colab's packages are searched after ours, so our pins win and torch is not downloaded twice.
  python3 - "$SITE" <<'PY'
import os, sys, torch, numpy
folders = {os.path.dirname(os.path.dirname(m.__file__)) for m in (torch, numpy)}
open(os.path.join(sys.argv[1], "zz_colab.pth"), "w").write("\n".join(sorted(folders)) + "\n")
PY
  python3 -m uv pip install -q --python "$ENV/bin/python" --no-deps \
    transformers==5.1.0 tokenizers==0.22.2 huggingface_hub==1.4.1 typer-slim==0.21.1 \
    peft==0.18.1 accelerate==1.12.0 einops==0.8.2 \
    hydra-core==1.3.2 omegaconf==2.3.0 antlr4-python3-runtime==4.9.3 \
    mujoco==4.2.0 mujoco-core==4.2.0 mujoco-studio==4.2.0 mujoco-warp==4.2.0 warp-lang==1.20.1 \
    glfw==2.10.0 PyOpenGL==3.1.10 etils==1.13.0 pybind11==3.0.1 \
    imageio==2.37.2 imageio-ffmpeg==0.6.0
  touch "$ROOT/.packages"
fi

if [ ! -f "$ROOT/.kimodo" ]; then
  say "Kimodo code"
  rm -rf "$ROOT/kimodo"
  git init -q "$ROOT/kimodo"
  git -C "$ROOT/kimodo" fetch -q --depth 1 https://github.com/nv-tlabs/kimodo "$KIMODO"
  git -C "$ROOT/kimodo" checkout -q FETCH_HEAD
  # Colab's torch 2.14 has no torch.jit.script. Kimodo uses it only as a speed-up decorator on two
  # skeleton helpers, and Kimodo, peft and transformers otherwise only ask torch.jit.is_tracing().
  # So stand-ins are put in front of Kimodo's own imports. The other choice, an older torch inside
  # this environment, would cost a 3 GB download on every runtime and a second set of CUDA files.
  python3 - "$ROOT/kimodo/kimodo/__init__.py" <<'PY'
import sys
path = sys.argv[1]
shim = """import torch as _torch

if not hasattr(_torch.jit, "script"):
    _torch.jit.script = lambda f=None, *a, **k: f if f is not None else (lambda g: g)
if not hasattr(_torch.jit, "is_tracing"):
    _torch.jit.is_tracing = lambda: False

"""
text = open(path).read()
if "_torch.jit" not in text:
    open(path, "w").write(shim + text)
PY
  # Its foot-skate cleanup is C++. The pipeline still works without it, so a failed build is not fatal.
  if ! (cd "$ROOT/kimodo/MotionCorrection" &&
      cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DPython3_EXECUTABLE="$ENV/bin/python" \
        -Dpybind11_DIR="$("$ENV/bin/python" -m pybind11 --cmakedir)" \
        -DCMAKE_LIBRARY_OUTPUT_DIRECTORY="$PWD/python/motion_correction" >build.log 2>&1 &&
      cmake --build build -j 8 >>build.log 2>&1); then
    echo "Note: foot-skate helper did not build; see $ROOT/kimodo/MotionCorrection/build.log. Continuing without it."
  fi
  SITE=$("$ENV/bin/python" -c "import site; print(site.getsitepackages()[0])")
  printf '%s\n%s\n' "$ROOT/kimodo" "$ROOT/kimodo/MotionCorrection/python" > "$SITE/kimodo.pth"
  touch "$ROOT/.kimodo"
fi

if [ ! -f "$ROOT/.weights" ]; then
  say "Kimodo weights (1.1 GB) and text adapters (0.35 GB), all public"
  "$ENV/bin/python" - "$ROOT/models" "$WEIGHTS" "$MNTP" "$SUPERVISED" <<'PY'
import sys
from huggingface_hub import snapshot_download
folder, weights, mntp, supervised = sys.argv[1:]
for repo, revision, name in (
    ("nvidia/Kimodo-SOMA-RP-v1.2", weights, "Kimodo-SOMA-RP-v1.2"),
    ("McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp", mntp, "McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp"),
    ("McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp-supervised", supervised, "McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp-supervised"),
):
    snapshot_download(repo, revision=revision, local_dir=f"{folder}/{name}", token=False)
PY
  touch "$ROOT/.weights"
fi

say "Carnegie Mellon captures (about 40 MB)"
CMU="13_10 13_12 14_07 14_08 22_12 33_01 34_01 49_02 49_03 77_16 77_17 77_18 85_15 88_04 90_16 90_18 91_59 104_13 105_59 111_06 111_07 111_08 111_33 113_24 127_23 127_24 128_10 128_11 140_03 140_04 140_08 140_09 143_20 143_22"
fetch() {
  local out="$1/cmu/$2.bvh" s=${2%%_*}
  [ -s "$out" ] || { curl -sf --retry 4 -o "$out.part" "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/09a07f54f3bbb58797325f009282d0b2048a2871/data/$(printf %03d "$((10#$s))")/$2.bvh" && mv "$out.part" "$out"; } || echo "Note: capture $2 did not download"
}
export -f fetch
echo $CMU | tr ' ' '\n' | xargs -P 8 -I{} bash -c 'fetch "$0" {}' "$ROOT"

# MuJoCo draws the previews without a screen through NVIDIA's EGL.
if [ ! -f /usr/share/glvnd/egl_vendor.d/10_nvidia.json ]; then
  mkdir -p /usr/share/glvnd/egl_vendor.d
  echo '{"file_format_version":"1.0.0","ICD":{"library_path":"libEGL_nvidia.so.0"}}' > /usr/share/glvnd/egl_vendor.d/10_nvidia.json
fi

say "Check"
MUJOCO_GL=egl "$ENV/bin/python" - <<'PY'
import torch, transformers, mujoco, warp, mujoco_warp, kimodo
print("torch", torch.__version__, "cuda", torch.cuda.is_available(), "transformers", transformers.__version__, "mujoco", mujoco.__version__)
warp.init()
print("warp GPUs", [d.name for d in warp.get_cuda_devices()])
try:
    from motion_correction import motion_postprocess
    print("foot-skate helper ready")
except Exception as e:
    print("foot-skate helper missing:", type(e).__name__, e)
try:
    m = mujoco.MjModel.from_xml_string("<mujoco><worldbody><geom size='1'/></worldbody></mujoco>")
    r = mujoco.Renderer(m, 64, 64); r.update_scene(mujoco.MjData(m)); r.render(); print("previews ready")
except Exception as e:
    print("preview drawing unavailable:", type(e).__name__, e)
PY
say "Ready"

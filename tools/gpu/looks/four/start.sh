#!/bin/bash
# bash start.sh smoke   every step, small, a few minutes
# bash start.sh         the full pack; run it again to go on after a disconnect
set -euo pipefail
cd "$(dirname "$0")"
export LOOKS_ROOT="$PWD" LOOKS_SMOKE=0 LOOKS_OUT="$PWD/out" OPENCV_IO_MAX_IMAGE_PIXELS=1000000000 HF_HUB_DISABLE_TELEMETRY=1
if [ "${1:-}" = smoke ]; then export LOOKS_SMOKE=1 LOOKS_OUT="$PWD/smoke"; rm -rf "$PWD/smoke"; fi
mkdir -p "$LOOKS_OUT"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader || { echo "No GPU in this runtime"; exit 1; }
KEEP=/content/drive/MyDrive/92nd-minute-gpu/looks4
if [ "$LOOKS_SMOKE" = 0 ] && [ -d "$KEEP" ]; then cp -rn "$KEEP/." "$LOOKS_OUT/" || true; fi
# The versions Colab ships, so normally nothing is installed.
pip install -q numpy==2.4.6 scipy==1.16.3 opencv-python-headless==5.1.0.95 pillow==13.0.0 diffusers==0.43.0 transformers==5.24.1 accelerate==1.16.0 safetensors==0.8.0 huggingface_hub==1.33.0
code=0
python colab/jobs.py || code=$?
if [ "$LOOKS_SMOKE" = 0 ] && [ -d /content/drive/MyDrive ]; then mkdir -p "$KEEP" && cp -ru "$LOOKS_OUT/." "$KEEP/" && echo "Copied to Drive"; fi
exit $code

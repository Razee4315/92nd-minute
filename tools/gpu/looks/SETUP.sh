#!/bin/bash
# One-time preparation of a Colab GPU runtime. About three minutes. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader || { echo "No GPU: Runtime > Change runtime type > A100"; exit 1; }
free -g | awk '/Mem/ {print "Main memory", $2, "GB"}'
df -h /content | awk 'NR==2 {print "Free disk", $4}'

VERSION=4.5.18
SUM=1109ac2261edee8d1074283ddefc6f150a7590e1d6c73ac00144ce64cc81ffad
if [ ! -x blender/blender ]; then
  apt-get -qq update
  apt-get -qq install -y libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libgl1 libegl1 libice6 rsync >/dev/null
  curl -fL --retry 4 -o blender.tar.xz "https://download.blender.org/release/Blender4.5/blender-$VERSION-linux-x64.tar.xz"
  echo "$SUM  blender.tar.xz" | sha256sum -c -
  mkdir -p blender && tar -xJf blender.tar.xz -C blender --strip-components=1 && rm blender.tar.xz
fi
blender/blender -b --version | head -1
# These are the versions Colab ships today, so normally nothing is installed.
pip install -q numpy==2.4.6 scipy==1.16.3 opencv-python-headless==5.1.0.95 pillow==13.0.0 diffusers==0.43.0 transformers==5.24.1 accelerate==1.16.0 safetensors==0.8.0 huggingface_hub==1.33.0
python -c "from diffusers import Flux2KleinPipeline; import torch; print('torch', torch.__version__)"
python -c "import cv2, numpy, scipy, PIL; print('cv2', cv2.__version__, 'numpy', numpy.__version__, 'scipy', scipy.__version__, 'pillow', PIL.__version__)"
echo "READY"

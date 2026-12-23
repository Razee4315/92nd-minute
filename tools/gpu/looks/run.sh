#!/bin/bash
# bash run.sh smoke | light [ground...] | surfaces | sky | paint | finish | all
# AGAIN=1 bash run.sh light skardu   bakes a ground again after its walls changed
# Results are written to out/ as they are made. If Google Drive is mounted they are copied to
# MyDrive/92nd-minute-gpu/looks after every step, and fetched back in a new session.
set -euo pipefail
cd "$(dirname "$0")"
export LOOKS_ROOT="$PWD" LOOKS_SMOKE=0 LOOKS_OUT="$PWD/out" OPENCV_IO_MAX_IMAGE_PIXELS=1000000000
stage="${1:-}"; shift || true
if [ "$stage" = smoke ]; then export LOOKS_SMOKE=1 LOOKS_OUT="$PWD/smoke"; rm -rf "$PWD/smoke"; fi
mkdir -p "$LOOKS_OUT"
DRIVE=/content/drive/MyDrive
keep() { if [ -d "$DRIVE" ] && [ "$LOOKS_SMOKE" = 0 ]; then mkdir -p "$DRIVE/92nd-minute-gpu/looks" && rsync -a --exclude 'raw/grass-*' "$LOOKS_OUT/" "$DRIVE/92nd-minute-gpu/looks/" && echo "Copied to Drive"; fi; }
if [ -d "$DRIVE/92nd-minute-gpu/looks" ] && [ "$LOOKS_SMOKE" = 0 ]; then cp -rn "$DRIVE/92nd-minute-gpu/looks/." "$LOOKS_OUT/" || true; fi
cycles() { blender/blender -b --python-exit-code 1 --python "$@" 2>&1 | grep -v --line-buffered -E '^(Fra:|Saved:|Time:|$)|Sample [0-9]+/'; }

bake() {
  for ground in "$@"; do cycles colab/bake.py -- "$ground"; keep; done
  rm -f "$LOOKS_OUT/done/light"
  python colab/light.py; keep
}
surfaces() { cycles colab/grass.py; keep; python colab/surfaces.py; keep; }
sky() { python colab/sky.py; keep; }
paint() {
  # If the model cannot load or run, the computed winter pictures still get made.
  if ! python colab/paint.py; then echo "WARNING: the image model failed, see above. Using the computed winter pictures, without new spectators"; python colab/paint.py --no-model; fi
  keep
}
finish() {
  python colab/review.py
  python convert.py "$LOOKS_OUT" "$LOOKS_OUT/game"
  cp in/uv-*.bin "$LOOKS_OUT/game/"
  name="looks-$(basename "$LOOKS_OUT").zip"
  rm -f "$name"
  (cd "$LOOKS_OUT" && python - "$LOOKS_ROOT/$name" <<'PY'
import os, sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_STORED) as z:
    for folder in ('game', 'review'):
        for base, _, files in os.walk(folder):
            for f in files: z.write(os.path.join(base, f))
    z.write('checks.json')
PY
  )
  ls -la "$name"; keep
  echo "DOWNLOAD $PWD/$name   LOOK AT $LOOKS_OUT/review/*.jpg"
}
case "$stage" in
  smoke) bake skardu; surfaces; sky; paint; finish ;;
  light) if [ $# -gt 0 ]; then bake "$@"; else bake skardu night; fi ;;
  surfaces) surfaces ;;
  sky) sky ;;
  paint) paint ;;
  finish) finish ;;
  all) bake skardu night; surfaces; sky; paint; finish ;;
  *) echo "bash run.sh smoke | light [ground...] | surfaces | sky | paint | finish | all"; exit 1 ;;
esac
echo "DONE $stage"

#!/usr/bin/env bash
# From an unpacked motion-pipeline.zip: prepare the runtime, try every stage small, then run in full.
#   bash start.sh                 set up, smoke test, full run without any token
#   bash start.sh smoke           set up and smoke test only
#   bash start.sh full [options]  set up and full run; options go to pipeline/run.py
# Without Drive, add --out /content/motion-out to any of these. That folder goes when the runtime does.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
MODE=${1:-all}
[ $# -gt 0 ] && shift
bash "$HERE/SETUP.sh"
PY=${MOTION_ROOT:-/content/motion}/env/bin/python
[ "$MODE" = full ] || "$PY" "$HERE/pipeline/run.py" --smoke "$@"
[ "$MODE" = smoke ] || "$PY" "$HERE/pipeline/run.py" "$@"

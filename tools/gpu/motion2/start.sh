#!/usr/bin/env bash
# Pack two on the runtime that made pack one. No token and no Drive.
#   bash start.sh smoke            every stage on nine clips
#   bash start.sh full             all waves; the same command again carries on where it stopped
#   bash start.sh full --wave shots breaks
# Results: /content/motion2-out/football-motion-2.bin, scores-*.json and preview/. Copy them out;
# they go when the runtime does.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
MODE=${1:-smoke}
[ $# -gt 0 ] && shift
export MOTION_ROOT=${MOTION_ROOT:-/content/motion}
PY=$MOTION_ROOT/env/bin/python
if [ ! -x "$PY" ] || [ ! -f "$MOTION_ROOT/.weights" ] || [ ! -f "$MOTION_ROOT/.kimodo" ]; then
  echo "Pack one's environment is not here; making it."
  bash "$HERE/base/SETUP.sh"
fi
# More Carnegie Mellon captures, from the same place as pack one's.
mkdir -p "$MOTION_ROOT/cmu"
fetch() {
  local out="$1/cmu/$2.bvh" s=${2%%_*}
  [ -s "$out" ] || { curl -sf --retry 4 -o "$out.part" "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/09a07f54f3bbb58797325f009282d0b2048a2871/data/$(printf %03d "$((10#$s))")/$2.bvh" && mv "$out.part" "$out"; } || echo "Note: capture $2 did not download"
}
export -f fetch
tr ' ' '\n' < "$HERE/captures.txt" | grep . | xargs -P 8 -I{} bash -c 'fetch "$0" {}' "$MOTION_ROOT"
if [ "$MODE" = smoke ]; then exec "$PY" "$HERE/pipeline/run.py" --smoke "$@"; fi
[ "$MODE" = full ] || { echo "Say smoke or full" >&2; exit 1; }
exec "$PY" "$HERE/pipeline/run.py" "$@"

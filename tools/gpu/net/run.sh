#!/usr/bin/env bash
# bash run.sh smoke        a few shots and all checks
# bash run.sh              everything
# bash run.sh --reuse      only the analysis and pictures again; other options go to pipeline/run.py
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
[ -f "$HERE/.python" ] || bash "$HERE/SETUP.sh"
if [ "${1:-}" = smoke ]; then shift; set -- --smoke --out /content/net-smoke "$@"; fi
exec "$(cat "$HERE/.python")" -u "$HERE/pipeline/run.py" "$@"

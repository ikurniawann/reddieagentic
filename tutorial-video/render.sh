#!/usr/bin/env bash
# Render video tutorial di REDDIE-SERVER (host produksi bersama): CPU maks 2 core, memori maks 3 GB,
# prioritas rendah. Semua argumen diteruskan ke _tools/render.mjs, mis.:
#   tutorial-video/render.sh --video onboarding
#   tutorial-video/render.sh --video onboarding --contact 25
set -euo pipefail
cd "$(dirname "$0")"
exec systemd-run --user --scope --quiet -p CPUQuota=200% -p MemoryMax=3G nice -n 15 ionice -c3 node _tools/render.mjs "$@"

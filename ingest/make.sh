#!/usr/bin/env bash
# Rebuild the aggregate dataset from the GRID starter repo.
#   ./make.sh [path-to-grid-starter] [event-filter]
set -euo pipefail
DATA="${1:-../../_grid-reference}"
FILTER="${2:-VCT Americas}"
OUT="../data/dataset.json"

echo "== pass 1: stream feeds, collect calibration points"
python3 build_dataset.py --data "$DATA" --event "$FILTER" --out "$OUT"
echo "== calibrate: solve world -> minimap transform"
python3 calibrate.py
echo "== pass 2: rebuild with the calibrated projection"
python3 build_dataset.py --data "$DATA" --event "$FILTER" --out "$OUT"
echo "done: $OUT"

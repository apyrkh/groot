#!/usr/bin/env bash
# S13 cost: map build time of a whole repo, each run a new process (cold: no cache; the OS file
# cache is warm after the first run). Budget 5000. Prints JSON lines: repo, runtime, wall ms, stats.
# Usage: bash spikes/s13/build-time.sh <runs> <repo dir>...   > spikes/results/s13-build-time.jsonl
set -euo pipefail
SPIKES="$(cd "$(dirname "$0")/.." && pwd)"
RUNS="$1"; shift
for dir in "$@"; do
  for rt in bun node; do
    for i in $(seq "$RUNS"); do
      start=$(node -e 'console.log(Date.now())')
      stats=$("$rt" "$SPIKES/s13-code-map.ts" "$dir" "" --budget 5000 --stats 2>&1 >/dev/null | tail -1)
      end=$(node -e 'console.log(Date.now())')
      echo "{\"repo\": \"$(basename "$dir")\", \"runtime\": \"$rt\", \"run\": $i, \"wallMs\": $((end - start)), \"stats\": $stats}"
    done
  done
done

#!/usr/bin/env bash
# fetch.sh NAME URL ... : saves generated images into art-src/, side by side.
set -euo pipefail
cd "$(dirname "$0")/../art-src"
pids=()
while [ $# -gt 1 ]; do curl -sSf --max-time 90 -o "$1.png" "$2" & pids+=($!); shift 2; done
for p in "${pids[@]}"; do wait "$p"; done

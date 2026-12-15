#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -ne 2 ]; then
  echo "Usage: npm run compare:testnet -- BASE.wasm CANDIDATE.wasm" >&2
  exit 2
fi
tsx engine/collect.ts "$1" "$2"
tsx engine/cli.ts compare .local/comparison baseline fifo

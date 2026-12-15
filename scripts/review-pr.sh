#!/usr/bin/env bash
# Invoke in the baseline checkout after npm ci. Build each tree with its own lockfile.
set -euo pipefail
if [[ $# != 1 || ! -f "$1/Cargo.toml" ]]; then
  echo "Usage: bash scripts/review-pr.sh PATH_TO_CANDIDATE" >&2
  exit 2
fi
candidate=$(cd -- "$1" && pwd -P)
mkdir -p .local
dir=$(mktemp -d "$PWD/.local/pr-XXXXXX")
build_queue() {
  (cd -- "$1" && stellar contract build --locked --package review_queue --out-dir "$2")
}
build_queue "$PWD" "$dir/base" || exit 2
build_queue "$candidate" "$dir/head" || exit 2
npm run gate -- "$dir/base/review_queue.wasm" "$dir/head/review_queue.wasm" fixtures/policies.json queue

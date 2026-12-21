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
# A shared Cargo output directory can reuse the other checkout's cdylib.
# Scope both the intermediate files and the final WASM to the source tree.
scope_build() {
  export CARGO_TARGET_DIR="$PWD/target"
  export CARGO_BUILD_BUILD_DIR="$CARGO_TARGET_DIR"
}
build_queue() {
  (
    cd -P -- "$1" || exit 2
    scope_build
    stellar contract build --locked --package review_queue --out-dir "$2"
  )
}
scope_build
build_queue "$PWD" "$dir/base" || exit 2
build_queue "$candidate" "$dir/head" || exit 2
npm run gate -- "$dir/base/review_queue.wasm" "$dir/head/review_queue.wasm" fixtures/policies.json queue

#!/usr/bin/env bash
set -euo pipefail
# Build the pinned third-party package with its own Cargo.lock.
base="$PWD"
(
  cd third_party/stellar
  if command -v sha256sum >/dev/null; then
    sha256sum -c SHA256SUMS
  else
    shasum -a 256 -c SHA256SUMS
  fi
  cd merkle_distribution
  export CARGO_TARGET_DIR="$base/target"
  stellar contract build --locked --out-dir "$base/.local/merkle"
)
tsx engine/run-local.ts merkle "$@"

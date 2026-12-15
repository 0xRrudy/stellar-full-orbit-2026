#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?GitHub runner required}" "${GITHUB_PATH:?GitHub runner required}"
rustup update stable --no-self-update
rustup default stable
rustup target add wasm32v1-none
cd "$RUNNER_TEMP"
archive=stellar-cli-30.0.1-x86_64-unknown-linux-gnu.tar.gz
curl --fail --silent --show-error --location --retry 3 "https://github.com/stellar/stellar-cli/releases/download/v30.0.1/$archive" -o "$archive"
echo "48c70074020e09af0a3ebbd2bf62d53c9aec47935e49a112d3cd90fb4e37658f  $archive" | sha256sum -c -
mkdir payoutdiff-bin
tar -xzf "$archive" -C payoutdiff-bin stellar
echo "$RUNNER_TEMP/payoutdiff-bin" >> "$GITHUB_PATH"

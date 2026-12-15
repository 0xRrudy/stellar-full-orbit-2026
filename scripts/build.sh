#!/usr/bin/env bash
set -euo pipefail
stellar contract build --package review_queue --locked --out-dir .local/skip
stellar contract build --package review_queue --locked --features fifo --out-dir .local/fifo
stellar contract build --package grant_round --locked --out-dir .local/grants

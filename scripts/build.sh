#!/usr/bin/env bash
set -euo pipefail
stellar contract build --locked --out-dir .local/skip
stellar contract build --locked --features fifo --out-dir .local/fifo

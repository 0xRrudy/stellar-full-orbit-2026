#!/usr/bin/env bash
set -euo pipefail
mkdir -p .local
rustc --edition 2021 --target wasm32v1-none --crate-type cdylib -C opt-level=z -C strip=symbols -C panic=abort policy/wasm.rs -o .local/router.wasm
node --input-type=module <<'JS'
import { readFileSync,writeFileSync } from "node:fs"
const bytes=readFileSync(".local/router.wasm");
if (WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length) throw Error("Unexpected imports");
writeFileSync("engine/router.json",JSON.stringify(bytes.toString("base64"))+"\n");
JS

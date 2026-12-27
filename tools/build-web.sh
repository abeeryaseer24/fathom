#!/usr/bin/env bash
# Rust -> WebAssembly, then the page into web/dist.
set -e
cd "$(dirname "$0")/.."
export PATH=/c/Users/user/.cargo/bin:$PATH
RUSTFLAGS="-C target-feature=+bulk-memory,+simd128" cargo build --release -q -p fathom-wasm --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/fathom_wasm.wasm web/public/fathom.wasm
mkdir -p web/public/programs; cp programs/*.sea web/public/programs/
[ "$1" = wasm ] || (cd web && npm run build)

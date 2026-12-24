#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$(dirname "$(rustup which --toolchain "${IKEBANA_RUST:-stable}" rustc)"):$PATH"
export CARGO_TARGET_DIR="../../.build-tools/browser-target"
export CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$(rustc --print sysroot)=/rust --remap-path-prefix=$PWD=/src/browser"
rustup run "${IKEBANA_RUST:-stable}" cargo build --release --locked --target wasm32-unknown-unknown
# Static import keeps the worker usable with connect-src 'none'.
node meter.mjs "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/bonsai_browser.wasm"

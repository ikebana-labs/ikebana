#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export CARGO_NET_OFFLINE=true
rustup run "${IKEBANA_RUST:-stable}" cargo build --locked --release --example demo_devices
rustup run "${IKEBANA_RUST:-stable}" cargo test --manifest-path payment/Cargo.toml --locked --release
# Keep the cdylib symbol table intact for macOS dyld alignment.
rustup run "${IKEBANA_RUST:-stable}" cargo rustc --manifest-path payment/Cargo.toml --locked --release --lib -- -C strip=none
"${PYTHON:-python3}" -I -B payment_demo.py "$@"

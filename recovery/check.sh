#!/bin/sh
# Run with a prepared Python environment and cached Rust dependencies.
set -eu
cd "$(dirname "$0")"
export CARGO_NET_OFFLINE=true
rustup run "${M1_RUST:-stable}" cargo build --locked --release
rustup run "${M1_RUST:-stable}" cargo test --locked --release
"${PYTHON:-python3}" -I -B test_recovery.py
"${PYTHON:-python3}" -I -B check_entry.py

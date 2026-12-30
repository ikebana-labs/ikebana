#!/bin/sh
# Run with a prepared Python environment and cached Rust dependencies.
set -eu
cd "$(dirname "$0")"
export CARGO_NET_OFFLINE=true
rustup run "${IKEBANA_RUST:-stable}" cargo build --locked --release
rustup run "${IKEBANA_RUST:-stable}" cargo test --locked --release
rustup run "${IKEBANA_RUST:-stable}" cargo build --locked --release --example demo_devices
"${PYTHON:-python3}" -I -B test_devices.py
"${PYTHON:-python3}" -I -B test_testnet_wallet.py
"${PYTHON:-python3}" -I -B test_disposable_demo.py
"${PYTHON:-python3}" -I -B test_card_transfer.py
"${PYTHON:-python3}" -I -B replacement_demo.py
"${PYTHON:-python3}" -I -B test_recovery.py
"${PYTHON:-python3}" -I -B check_entry.py

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
cargo build --manifest-path ../Cargo.toml --release --offline --locked
bash build.sh
for case in negative AB BA AC CA BC CB; do
    node probe.mjs "$case"
done

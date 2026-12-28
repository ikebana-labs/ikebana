#!/usr/bin/env bash
# Public fixtures only. No device operations.
set -euo pipefail
cd "$(dirname "$0")"
export PAIR_DRILL=1
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
cargo build --manifest-path ../Cargo.toml --release --offline --locked
if [[ $# -eq 0 ]]; then
    if [[ ${PAIR_REPLAY:-0} == 1 ]]; then
        set -- cancel mismatch AB
    else
        set -- cancel timeout power fault residual bad unlisted duplicate derive-cancel AB BA AC CA BC CB
    fi
fi
for mode in "$@"; do
    node check_pair.mjs "$mode"
done

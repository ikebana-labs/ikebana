#!/usr/bin/env bash
# No hardware, network calls, wallet material or writes to installed packages.
set -euo pipefail
cd "$(dirname "$0")/.."
export CARGO_NET_OFFLINE=true
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
python="${PYTHON:-$PWD/.build-tools/recovery-env/bin/python}"
ref=.build-tools/bonsai-3ce1dfa1cc090d833f27d2688ff4b81e4e7676ec
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
echo "8421fa8a68ae7353267be6f1aae52f17601d63688e294fff8f613d74a0ca62dd  $ref/host/verify.py" | shasum -a 256 -c -
python3 tests/verify_fixture.py tests/host-vector.sig "$ref"
python3 -m unittest discover -s tests -p 'test_*.py'
cc -std=c11 -Wall -Wextra -Werror tests/test_arena.c -o "$work/arena"
"$work/arena"
(
    cd review
    python3 vectors.py | diff -u vectors.txt -
    cargo fmt --check
    cargo test --release --locked
    cargo clippy --locked --all-targets -- -D warnings
    cargo build --release --locked --target thumbv6m-none-eabi
    cd interop
    cargo fmt --check
    cargo run --locked -- --vectors > "$work/interop.txt"
    grep -E '^[0-9a-f]+$' "$work/interop.txt" | diff -u ../pczt-vectors.txt -
    grep -vE '^[0-9a-f]+$' "$work/interop.txt"
    cargo clippy --locked --all-targets -- -D warnings
)
(cd host; cargo test --locked; cargo clippy --locked --all-targets -- -D warnings)
PYTHON="$python" recovery/check.sh
"$python" recovery/drill/test_drill.py
node --test tests/web*.test.mjs
echo "Ikebana local checks passed"

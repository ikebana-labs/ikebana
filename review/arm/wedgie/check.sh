#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
export CARGO_TARGET_DIR="$PWD/target"
dir="$CARGO_TARGET_DIR/thumbv6m-none-eabi/release/examples"
RUSTFLAGS="-C relocation-model=pic" cargo build --example display --release --offline --locked --target thumbv6m-none-eabi
arm-none-eabi-ld -r --gc-sections -u review_display -o "$dir/display.o" "$dir/libdisplay.a"
arm-none-eabi-ar rcs "$dir/trim.a" "$dir/display.o"
rm -f wedgie/review_native.mpy wedgie/build-armv6m/review_native.mpy
uv run --with pyelftools==0.33 --with ar==1.0.1 make -C wedgie MPY_DIR="$PWD/../../.build-tools/micropython-1.29.0" RUSTLIB="$dir/trim.a"
node wedgie/emulate.mjs
python3 wedgie/package.py
node wedgie/drill.mjs

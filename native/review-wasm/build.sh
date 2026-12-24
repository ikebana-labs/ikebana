#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
export RUSTFLAGS="--remap-path-prefix=$HOME=/home --remap-path-prefix=$(cd ../.. && pwd)=/src --remap-path-prefix=$(rustc --print sysroot)=/rust"
rustup run "${IKEBANA_RUST:-stable}" cargo build --release --locked --target wasm32-unknown-unknown
python3 - <<'PY'
import base64,pathlib
p=pathlib.Path('target/wasm32-unknown-unknown/release/ikebana_review.wasm')
pathlib.Path('../../apps/web/review-wasm.mjs').write_text("export default '"+base64.b64encode(p.read_bytes()).decode()+"'\n")
PY

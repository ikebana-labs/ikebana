#!/usr/bin/env bash
# Build in a fresh tree, never in the installed web package.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
[[ ${1:-native} =~ ^[a-zA-Z0-9_-]+$ ]] || exit 1
if [[ -n "${MPY_DIR:-}" ]]; then MPY_DIR="$(cd "$MPY_DIR" && pwd)"; fi
export MPY_DIR="${MPY_DIR:-$PWD/.build-tools/micropython-1.29.0}"
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
[[ $(rustc --version) == "rustc 1.98.1 "* && $(cargo --version) == "cargo 1.98.1 "* ]] || { echo "Require Rust/Cargo 1.98.1" >&2; exit 1; }
[[ $(arm-none-eabi-gcc -dumpfullversion) == 16.2.0 ]] || exit 1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/tests" "$work/native"
cp apps/signer/bonsai*.py apps/signer/wedgie.json "$work/"
cp native/{*.patch,*.c,*.h,Cargo.toml,Cargo.lock,Makefile,build.sh} "$work/native/"
cp -R native/{src,examples,stubs,ui-poll} "$work/native/"
cd "$work"
uv run --with pyelftools==0.33 --with ar==1.0.1 bash native/build.sh
"$MPY_DIR/mpy-cross/build/mpy-cross" --version | grep -F 'v1.29.0'
cmp tests/host-vector.sig "$root/tests/host-vector.sig"
python3 - <<'PY'
from pathlib import Path
for p in Path('.').glob('*.mpy'):
    if any(b in p.read_bytes() for b in (b'/Users/',b'/home/',b'/var/folders/',b'/tmp/')):
        raise SystemExit('host path in '+str(p))
PY
target="$root/dist/${1:-native}"
mkdir -p "$target"
cp bonsai*.mpy bonsai_fixture.py wedgie.json tests/host-vector.sig "$target/"
cd "$target"
shasum -a 256 bonsai*.mpy bonsai_fixture.py wedgie.json host-vector.sig > SHA256SUMS.txt

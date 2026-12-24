#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MPY_DIR:?Set MPY_DIR to a MicroPython v1.29.0 source checkout}"
MPY_DIR="$(cd "$MPY_DIR" && pwd)"
# Cargo hashes out-of-tree path dependencies by absolute path. Keep both
# patched packages at stable workspace-relative names, with exclusive creation.
tmp="$PWD/.build-deps"
mkdir "$tmp"
trap 'rm -rf "$tmp"' EXIT
export CARGO_TARGET_DIR="$tmp/target"
curl -fLsS https://static.crates.io/crates/zpq-blake2-160/zpq-blake2-160-0.4.0.crate -o "$tmp/ref.crate"
python3 - "$tmp/ref.crate" <<'PY'
import hashlib, pathlib, sys
if hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest() != "07ca987b8fa532bd7443a30e8fd5043617cf4ccbb2111ecf0e9137f13d100308":
    raise SystemExit("Bonsai checksum mismatch")
PY
tar -C "$tmp" -xf "$tmp/ref.crate"
pkg="$tmp/zpq-blake2-160-0.4.0"
patch -d "$pkg" -p1 < stack-buffer.patch
patch -d "$pkg" -p1 < ui-progress.patch
# Keep BLAKE2s inlined for chain speed, use size_opt only for BLAKE2b.
curl -fLsS https://static.crates.io/crates/blake2/blake2-0.10.6.crate -o "$tmp/blake2.crate"
python3 - "$tmp/blake2.crate" <<'PYTHON'
import hashlib, pathlib, sys
if hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest() != "46502ad458c9a52b69d4d4d32775c788b7a1b85e8bc9d482d92250fc0e3f8efe":
    raise SystemExit("BLAKE2 checksum mismatch")
PYTHON
tar -C "$tmp" -xf "$tmp/blake2.crate"
patch -d "$tmp/blake2-0.10.6" -p1 < blake2-inlining.patch
bcfg="patch.crates-io.blake2.path=\"$tmp/blake2-0.10.6\""
cfg="patch.crates-io.zpq-blake2-160.path=\"$pkg\""
cargo --config "$bcfg" --config "$cfg" run --locked --release --example host > ../tests/host-vector.sig
# Rust embeds panic locations even in release mode. Remap temporary and user paths.
export CARGO_ENCODED_RUSTFLAGS="$(printf '%s\037' '-C' 'relocation-model=pic' \
  "--remap-path-prefix=$PWD=/src/native" "--remap-path-prefix=$tmp=/deps" \
  "--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo")--remap-path-prefix=$(rustc --print sysroot)=/rust"
  cargo --config "$bcfg" --config "$cfg" build --locked --release --target thumbv6m-none-eabi --no-default-features --features device
arm-none-eabi-ld -r --gc-sections -u bonsai_fixture_sign_timed -u bonsai_demo_sign_timed -o "$tmp/trim.o" \
  "$CARGO_TARGET_DIR/thumbv6m-none-eabi/release/libwedgie_bonsai_native.a"
arm-none-eabi-ar rcs "$tmp/trim.a" "$tmp/trim.o"
make clean MPY_DIR="$MPY_DIR"
make MPY_DIR="$MPY_DIR" RUSTLIB="$tmp/trim.a"
cp bonsai_native.mpy ..
# Precompile the richer view: source parsing peaks above the Pico's free heap
# while the native code and fixed work buffers are resident. Keep .py as source.
make -C "$MPY_DIR/mpy-cross" -j4
cd ..
for name in bonsai_view bonsai_key bonsai_chip bonsai; do
  "$MPY_DIR/mpy-cross/build/mpy-cross" -o "$name.mpy" "$name.py"
done

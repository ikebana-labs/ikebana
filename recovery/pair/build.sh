#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
mp=../target/native-drill/mp
lib=$mp/lib/mbedtls
out=../target/pair
mkdir -p "$out"
test -f "$mp/ports/rp2/dictionary.h" || { echo "Build the isolated native drill first" >&2; exit 1; }
cargo build --release --offline --locked --target thumbv6m-none-eabi
arm-none-eabi-gcc -mcpu=cortex-m0plus -mthumb -Os -ffunction-sections -fdata-sections \
    -I. -DMBEDTLS_CONFIG_FILE='"hash_config.h"' -I"$lib/include" -I"$mp/ports/rp2" -nostartfiles -Wl,--gc-sections,-z,noexecstack -Tprobe.ld \
    recover.c start.S ../isolated/erase.S "$lib/library/sha256.c" "$lib/library/platform_util.c" \
    target/thumbv6m-none-eabi/release/libikebana_pair_probe.a -o "$out/probe.elf"
arm-none-eabi-size "$out/probe.elf"
arm-none-eabi-objcopy -O binary "$out/probe.elf" "$out/probe.bin"

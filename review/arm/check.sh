#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
cargo rustc --release --offline --locked --target thumbv6m-none-eabi -- -C linker=arm-none-eabi-ld -C link-arg=-Tprobe.ld
elf=target/thumbv6m-none-eabi/release/ikebana-review-probe
arm-none-eabi-size "$elf"
arm-none-eabi-objcopy -O binary "$elf" "$elf.bin"
node probe.mjs "$elf.bin" "$(arm-none-eabi-nm "$elf" | awk '$3=="ikebana_review"{print $1}')"

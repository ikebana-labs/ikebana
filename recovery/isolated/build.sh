#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
pair_flags=(--locked)
rust_target=../target/payment-rust
if [[ ${PAYMENT_LABEL:-0} == 1 ]]; then
    [[ ${PAYMENT_DYNAMIC:-0} == 1 && ${PAYMENT_LINK:-0} == 1 && ${PAYMENT_DRILL:-0} == 1 ]] || exit 1
    rust_target=../target/label-tools
    pair_flags+=(--features bonsai-review/dev-label)
fi
if [[ ${PAYMENT_DRILL:-0} == 1 ]]; then
    export PAIR_DRILL=1
    if [[ ${PAYMENT_DYNAMIC:-0} == 1 ]]; then
        pair_flags+=(--features dynamic)
    fi
    mkdir -p ../target
    deps="$PWD/../target/payment-deps"
    mkdir "$deps"
    trap 'rm -rf "$deps"' EXIT
    overrides=$(python3 payment_deps.py "$deps")
    pair_flags+=(--features payment --config "$overrides" --target-dir "$rust_target"
        --config 'profile.release.opt-level=3')
fi
if [[ ${PERSISTENT_TESTNET:-0} == 1 ]]; then
    export DISPOSABLE_TESTNET=1 DISPOSABLE_QR=1
fi
if [[ ${DISPOSABLE_TESTNET:-0} == 1 ]]; then
    export PAIR_DRILL=1
fi
if [[ ${RNG_DRILL:-0} == 1 ]]; then
    target=rng-drill
elif [[ ${PAIR_DRILL:-0} == 1 ]]; then
    export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
    if [[ ${PAYMENT_DRILL:-0} == 1 ]]; then
        cargo rustc --manifest-path ../payment/Cargo.toml --offline --locked --release --example arm_oracle -- -C strip=none
        if [[ ${PAYMENT_LABEL:-0} == 1 ]]; then
            flags=(--offline --locked --features bonsai-review/dev-label --target-dir "$rust_target")
            cargo build "${flags[@]}" --manifest-path ../../host/Cargo.toml
            cargo rustc "${flags[@]}" --manifest-path ../payment/Cargo.toml --release --example arm_oracle -- -C strip=none
        fi
    fi
    cargo build "${pair_flags[@]}" --manifest-path ../pair/Cargo.toml --release --offline --target thumbv6m-none-eabi
    target=pair-drill
    if [[ ${PAYMENT_DRILL:-0} == 1 ]]; then target=payment-drill; fi
    if [[ ${PAYMENT_LINK:-0} == 1 ]]; then target=payment-link; fi
    if [[ ${PAYMENT_DYNAMIC:-0} == 1 ]]; then target=payment-dynamic; fi
    if [[ ${PAYMENT_LABEL:-0} == 1 ]]; then target=payment-label; fi
    if [[ ${DISPOSABLE_TESTNET:-0} == 1 ]]; then target=disposable; fi
    if [[ ${DISPOSABLE_QR:-0} == 1 ]]; then target=disposable-qr; fi
    if [[ ${PERSISTENT_TESTNET:-0} == 1 ]]; then target=persistent-testnet; fi
    if [[ ${PAIR_REPLAY:-0} == 1 ]]; then target=pair-replay; fi
elif [[ ${PAIR_REPLAY:-0} == 1 ]]; then
    echo "PAIR_REPLAY requires PAIR_DRILL=1" >&2
    exit 1
elif [[ ${NATIVE_DRILL:-0} == 1 ]]; then
    target=native-drill
else
    target=isolated
fi
python3 prepare.py
cd "../target/$target"
cmake -G Ninja -S mp/ports/rp2 -B build -DMICROPY_BOARD=RPI_PICO \
    -DPICO_SDK_PATH_OVERRIDE="$PWD/sdk" -DPICO_NO_PICOTOOL=1 \
    -DMICROPY_FROZEN_MANIFEST="$PWD/manifest.py" -DCMAKE_BUILD_TYPE=MinSizeRel
cmake --build build -j4
arm-none-eabi-size build/firmware.elf
arm-none-eabi-objcopy -O binary build/firmware.elf build/isolated.bin

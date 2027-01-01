#!/usr/bin/env bash
# Simulator only. No board discovery, installation or network operation.
set -euo pipefail
cd "$(dirname "$0")"
export CARGO_NET_OFFLINE=true PAYMENT_DRILL=1
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
if [[ ${PAYMENT_LINK:-0} == 1 ]]; then
    node --test payment_link.test.mjs
fi
bash build.sh
if [[ ${PAYMENT_DYNAMIC:-0} == 1 ]]; then
    first=tutest1mfurp8sw0knhf0ahks87nhszfqkrqkfj30g5lp6jz87y3esq7tztvqq7lkttrggexpd7gc4kqmmelegmqqm0kuhm
    second=tutest1y8elsy3qflrpp3c4vtutjj06tvstlfhug82fuwnmy2df7tpd4xyhhmzzxt4mlptfdylt9hd3da9sn8umscafqjsk
    oracle=../payment/target/release/examples/arm_oracle
    for amount in 56 89944 90001; do
        if "$oracle" frame 1 "$first" "$amount" >/dev/null; then
            echo "Accepted invalid amount $amount" >&2
            exit 1
        fi
    done
    if "$oracle" frame 1 "${first%?}q" 12345 >/dev/null; then
        echo "Accepted invalid recipient checksum" >&2
        exit 1
    fi
    for mode in wrongRecipient wrongAmount divertedChange alteredPczt changedIntent \
        wrongLength cancelAddress cancelAmounts swap switchCase; do
        node check_payment.mjs "$mode" "$first" 12345
    done
    cargo test --offline --locked --manifest-path ../../host/Cargo.toml emulator_snapshot_matches_checked_output
    for mode in wrongOwner wrongOutpoint wrongValue wrongTip changedInput changedAnchor; do
        node check_payment.mjs "$mode" "$second" 3000 --replay
    done
    node check_payment.mjs payment "$second" 3000 --replay
    node check_payment.mjs payment "$first" 5500 --replay
    node check_payment.mjs payment "$first" 90000
    cargo build --offline --locked --release --manifest-path ../Cargo.toml --example demo_devices
    "${PYTHON:-python3}" -I -B ../test_testnet_wallet.py TrackedWallet.test_arm_rotation TrackedWallet.test_arm_migration TrackedWallet.test_arm_multi_migration
    "${PYTHON:-python3}" -I -B check_wallet.py --recipient "$second" --amount 12345
    node check_payment.mjs payment "$first" 89943
    node check_payment.mjs payment "$second" 57
    exit 0
fi
if (( $# == 0 )); then
    set -- cancelMenu corrupt truncated oversize cancelAddress cancelAmounts swap resize switchCase \
        timeout cancelKey cancelSign badSignature sweep change
    if [[ ${PAYMENT_LINK:-0} == 1 ]]; then
        set -- "$@" badTag wrongCase badCrc shortRead wrongLength alteredPczt cancelRead queued \
            duringReview disconnect badAck
    fi
fi
for mode in "$@"; do
    node check_payment.mjs "$mode"
done

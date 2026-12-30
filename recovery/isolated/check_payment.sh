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

#!/bin/sh
# Read-only checks using an already published Testnet public key. No wallet secrets.
set -eu
cd "$(dirname "$0")"
bin=target/debug/bonsai-host
pk=$(dd if=../fixtures/nu8-testnet/candidate.bin bs=1 skip=7959 count=40 2>/dev/null | xxd -p -c40)
address=tutest1y8elsy3qflrpp3c4vtutjj06tvstlfhug82fuwnmy2df7tpd4xyhhmzzxt4mlptfdylt9hd3da9sn8umscafqjsk
"$bin" decode "$address"
"$bin" discover "$pk" "$address" 3491664
# This public output can be spent by its owner at any time.
"$bin" verify 5d9f712651a85983081d31f9b6472febe5062a0e09c613b479b38953c534ee65 100 "$pk"
reject() {
  expected=$1
  shift
  if msg=$("$bin" verify "$@" "$pk" 2>&1); then
    echo "Unexpected acceptance: $*" >&2
    exit 1
  fi
  printf 'Rejected %s\n%s\n' "$*" "$msg"
  printf '%s' "$msg" | grep -Fq "$expected"
}
reject 'outpoint absent' 2eb05529db9d84762662c0d8b6473b1b0def9569302e447c689c8768c3b4cb8f 0
reject 'coinbase transaction' 2979862f7c21c3d957d215f0f194f6850929dc960fab052edf373b6b0bf710c7 1

# Bonsai Testnet host

This command-line tool accepts full [ZIP 316](https://zips.z.cash/zip-0316)
Testnet revision 2 Unified Addresses containing a [ZIP 273](https://zips.z.cash/zip-0273)
PQ receiver. It connects the [offline builder](../review/) to read-only Testnet
data. It has no USB, key generation, signature or broadcast operation.

## Build and test

From this directory, use current stable Rust and `protoc` on PATH. The recorded
run used Rust 1.98.1 and protoc 37.0.

```sh
cargo +stable build --locked
cargo +stable test --locked
cargo +stable clippy --locked --all-targets -- -D warnings
target/debug/bonsai-host decode tutest1y8elsy3qflrpp3c4vtutjj06tvstlfhug82fuwnmy2df7tpd4xyhhmzzxt4mlptfdylt9hd3da9sn8umscafqjsk
```

The example is a public third-party address. Never fund it. Run
`sh check-public.sh` for optional live read-only checks. This uses the public
key in the saved mined transaction. Its positive example may become spent.
See the [Testnet check script](check-public.sh).

## Commands

```text
bonsai-host decode ADDRESS
bonsai-host verify TXID INDEX PUBLIC_KEY_HEX
bonsai-host snapshot TXID INDEX PUBLIC_KEY_HEX
bonsai-host prepare TXID INDEX PUBLIC_KEY_HEX ADDRESS AMOUNT_ZAT MAX_FEE_ZAT [--allow-transparent]
```

- Decode runs offline. The official zcash_address 0.15.1 parser checks the
  checksum, encoding, network and receiver structure. Inspection preserves the
  complete address and displays the scheme, commitment and expiry metadata.
  Preparation supports only Bonsai scheme 1. If Orchard is also present,
  explicitly opt into the public receiver. The host checks expiry against
  local time and the builder's normal tip plus 120 expiry height.
- Verify needs an explorer-order TXID, shared transparent output index and
  40-byte public key in hex. Use only public test data. Never pass secret
  material. The host computes the single-key script commitment and a
  metadata-free lookup address. The two remote services learn this address,
  the requested block heights and the client's IP. The recipient stays local.
- Snapshot runs the same checks as verify for the [RP2040 emulator](../recovery/isolated/PAYMENT_LINK.md#checked-testnet-inputs).
  It emits one 144-byte hex record. In order, the fields are wire TXID (32),
  shared output index (4), value (4), tip height (4), owner commitment (32),
  mined height (4), mined hash (32) and tip hash (32). Integers are unsigned
  little-endian. Values above the emulator display limit of 4,294,967,295
  zatoshis are rejected. The output is a host observation, with no standalone
  proof of freshness or consensus.
- Prepare reruns verification. The input amount comes from the agreed
  snapshot. Supply payment and fee cap in integer zatoshis. The builder
  returns the unsigned effecting prefix, with recipient first and optional
  change last. Only the network fee applies. No address, key or amount from
  this tool should substitute for device-side review.

## Trust and failure behavior

The pinned [read-only protocol subset](lookup.proto) follows
[lightwallet-protocol](https://github.com/zcash/lightwallet-protocol/tree/d55cc63862997b30783f5c668c4de3225c0119d9/walletrpc).
The host queries testnet.fastz.cash and testnet.zec.rocks concurrently over TLS.
Each must identify Testnet and NU8, support PQ lookups and compact transactions,
and return the expected [activation block](https://testnet.zecblock.com/block/4726000).
The host rejects tips over one hour old, over five minutes in the future or
more than ten blocks behind the service estimate. These are local freshness
limits for this prototype.

Both UTXO listings must contain the exact outpoint once. The creating block
must contain a matching PQ output with the same value, scheme and commitment.
At least one confirmation is required. All coinbase inputs are excluded from
this transparent-only workflow. A conflicting pending spend, failed RPC,
changed tip or mismatched snapshots stop preparation. Retry with fresh data
after synchronization. Never reuse a stale result as authorization.

Two remote reports can share infrastructure or omit the same transaction.
This check does not validate consensus locally, prove control of a key, or
reserve an output. Recheck before any future signing or submission. The
signer must independently establish account and external index 0 provenance,
validate the transaction and require physical approval.

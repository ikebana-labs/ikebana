# Bonsai Testnet host

This command-line tool accepts full [ZIP 316](https://zips.z.cash/zip-0316)
Testnet revision 2 Unified Addresses containing a [ZIP 273](https://zips.z.cash/zip-0273)
PQ receiver. It connects the [offline builder](../review/) to Testnet data. Only `submit-test` and `submit-sweep` broadcast. The host has no USB, key
generation or signing operation.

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
bonsai-host check-empty PUBLIC_KEY_HEX OWN_ADDRESS
bonsai-host discover PUBLIC_KEY_HEX OWN_ADDRESS AMOUNT_ZAT
bonsai-host verify TXID INDEX PUBLIC_KEY_HEX
bonsai-host snapshot TXID INDEX PUBLIC_KEY_HEX
bonsai-host prepare TXID INDEX PUBLIC_KEY_HEX ADDRESS AMOUNT_ZAT MAX_FEE_ZAT [--allow-transparent]
```

- Check-empty is the read-only gate for [emulator key rotation](../recovery/README.md#bonsai-usage-and-rotation).
  It rejects any listed output or reported incoming PQ payment, even if the
  value is too small to spend. A later payment can still arrive.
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

For a wallet that survives exit, see the [persistent Testnet emulator](../recovery/README.md#persistent-testnet-emulator-macos).

## Testnet submission

Use the [two-wallet workflow](../recovery/README.md#two-wallet-testnet-transfer).
Its internal `submit-test` command accepts the wire-order transaction ID and
signed v7 bytes on stdin after verification by the emulator harness. The
host rechecks the outpoint and reconstructs the effects from the supplied
public key, destination, fixed payment, fee and signed expiry. It checks the
prefix and transaction ID. Signature validation runs in the Rust emulator
verifier before this handoff. The host creates the specified journal file
exclusively and records the explorer-order ID before calling SendTransaction
on testnet.fastz.cash once. The journal records an attempt. Check the mined
outputs even if the service acknowledged submission.

For [funded rotation](../recovery/README.md#funded-rotation-on-testnet),
`sweep-input` takes one required outpoint and returns one 144-byte hex
record per confirmed output at that address, including the required input
first. Both services must agree on all one to five outputs at one tip.
Pending activity blocks signing. `submit-sweep` repeats discovery and
checks the transaction against the entire balance less 10,000 zatoshis
per input. The v7 transaction is 8,000 bytes plus 7,903 per extra input.
One journal covers the whole transaction.
`migration-receipt` verifies output zero at the new key and checks that
the old key has no unspent or pending incoming outputs at the same tip.

## Funding rehearsal

**Do not fund the demo address.** The emulated chip and recovery cards live
only in this process. Exit loses access. Host memory erasure is not guaranteed.
Set up the [recovery Python environment](../recovery/README.md) first. From
the repository root, with networking enabled, run

```sh
rustup run stable cargo build --locked --manifest-path host/Cargo.toml
rustup run stable cargo build --locked --manifest-path recovery/Cargo.toml --release --example demo_devices
recovery/.venv/bin/python -I -B recovery/funding_demo.py --amount 12345
```

A fresh software wallet must pass restart and all three two-card recoveries.
Enter repeats discovery for that same wallet. Type q to discard it. A
noninteractive run checks once. The services see the lookup address and IP.
The seed, cards, public key and planned amount stay local.

Discover checks the address against the public key before connecting. Both
services must agree on the tip, complete returned listings, pending spends
and selected input. It checks the creating block for the smallest suitable
output, skipping coinbase. An empty result covers confirmed outputs only.
A failed check leaves status unknown. Retry before relying on any result.

The example needs one output of 22,345 zatoshis (12,345 payment plus 10,000
network fee). Payment and any nonzero change must each be at least 57.
Inputs above 4,294,967,295 are unsupported. Smaller outputs cannot be combined.

Before a future funded trial, use a separately approved Testnet wallet with
durable backup, verified restart and independent recovery on a second signer.
Obtain funding approval and confirm the sender supports the Testnet R2 Bonsai
receiver. Record the funding TXID and output index, wait for confirmation,
then compare discovery with a fresh `verify` lookup before preparing a spend.
This rehearsal never requests funds, signs or broadcasts.

## Trust and failure behavior

The pinned [protocol subset](lookup.proto) follows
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

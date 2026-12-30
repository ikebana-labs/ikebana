# Offline Testnet payment demo

For the same wallet model signing on an emulated Cortex-M0+, see the
[recoverable wallet rehearsal](../isolated/PAYMENT_LINK.md#recoverable-disposable-wallet).
The [physical benchmark](../isolated/PAYMENT.md) uses public fixtures.

Run from the repository root with stable Rust and the [recovery Python
dependencies](../README.md#reproduce) installed. Fetch the locked dependencies
once before going offline.

```sh
rustup run stable cargo fetch --locked --manifest-path recovery/Cargo.toml
rustup run stable cargo fetch --locked --manifest-path recovery/payment/Cargo.toml
PYTHON=.venv/bin/python sh recovery/payment/check.sh
```

Set PYTHON to the interpreter in your environment. For example, if you
created the virtual environment inside recovery, use
`PYTHON=recovery/.venv/bin/python`. Append `--interactive` to review each
payment and type APPROVE or press Enter to cancel. The default runs scripted
approval and rejection checks. Each run creates new disposable wallets.

| Signing session | Synthetic input | Send | Fee | Change | Wire bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Restarted software signer | 100,000 | 90,000 | 10,000 | 0 | 8,000 |
| Same wallet recovered from cards A and C | 100,000 | 50,000 | 10,000 | 40,000 | 8,042 |

Amounts are zatoshis. Each payment uses a distinct synthetic output of a
fictional transaction. The only fee is the builder's network fee. The
recipient is another fresh wallet. The signer returns change to its own
external index 0. The Testnet tip is fixed at 4,799,900 for this fixture.

The [Python harness](../payment_demo.py) uses the existing software Trust M
and signer model. It compares the full screen text with its independent
recipient address, amounts and expiry. The [Rust library](src/lib.rs)
derives the seed fingerprint and Testnet key, checks the canonical PCZT v3
against the expected payment, computes the digest and waits for approval
before signing in the ZcashT domain. The upstream PCZT signer checks the
digest and signature. After the signed PCZT round trip, IO finalization
rebuilds the empty Sapling binding state required by the extractor.
The host finalizes the spend, extracts the transaction and validates the
serialized v7 bytes at the simulated inclusion height. It checks the
reviewed effects, transaction ID, exact encoding and the actual input script
against the synthetic spent coin.

This is a host process with simulated approval and mocked storage. It uses
the existing sealed-slot software model. It does not run RP2040 firmware
or exercise a physical button, live chain, wallet database or broadcast.
No user keys, transaction files or arbitrary digests are accepted by the
CLI. Only the transaction size returns from the library. No signed payloads
are saved. Python cannot guarantee secret erasure. Never use real secrets
or funds. Signing limits across copies, live input validation, replay
protection and physical approval remain necessary for a real wallet.

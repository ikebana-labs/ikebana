# PCZT v3 compatibility and signer boundary

## Dynamic emulator extension for rotation

The single-input profile below remains the hardware fixture limit. The
dynamic emulator accepts up to five same-key inputs with a single
replacement output. Five inputs yield a 250-byte effecting bundle, the
largest such sweep with a one-byte bundle length. Each session independently
reconstructs the entire canonical request and signs one selected input.
All signatures commit to the same ordered spent outputs and transaction ID.
The host checks each digest with the upstream PCZT signer, assembles all
signatures and verifies each spend again after extraction.

The dynamic build uses a 1,280-byte request buffer and 24 KiB signing stack.
The shared unsigned prefix buffer now reserves 291 bytes. Single-input
prefix lengths and the physical fixture transport remain unchanged.

## Decision

Use a restricted, canonical unsigned PCZT v3 request for M2 prototyping.
The [no_std checker](src/pczt.rs) builds a comparison buffer from independent
facts, then compares every byte. It accepts no alternate encodings. The
[existing review module](src/lib.rs) independently checks the corresponding
v7 effecting prefix and computes the review fields, TXID and variant 0 digest.
No device or web signing endpoint accepts these requests.

The [ZIP 374 draft](https://github.com/zcash/zips/blob/f6b052c5ce755ad1d37e3b192c42c1e302b39a09/zips/zip-0374.md)
is pinned at f6b052c5ce755ad1d37e3b192c42c1e302b39a09. The raw file SHA-256 is
`109f4b538cb390a7ca0eaa934dd8d5221a77527c9d955b8e017f833827155d5b`.
The host oracle is [pczt 0.11.0](https://docs.rs/crate/pczt/0.11.0/source/src/v3.rs)
from a1d00e44c5013032b744e7b73174ce431352472a, locked in [interop](interop/Cargo.lock).
Its [PQ structures](https://docs.rs/crate/pczt/0.11.0/source/src/transparent.rs)
and [signer](https://docs.rs/crate/pczt/0.11.0/source/src/roles/signer/mod.rs)
are host dependencies only. Check both pins again before widening the profile.

## Field matrix

Widths are encoded bytes for the permitted values. Integers above u8 use
minimal unsigned base-128 varints, arrays have fixed width, and option tags,
small counts and empty maps take one byte. Values are zatoshis. All fields
below are supported in the pinned upstream codec. The final column records
what the smaller implementation accepts and any missing device checks.

| ZIP 374 field | Wire size | Upstream location | Local constraint and gap |
|---|---:|---|---|
| Magic, version | 8 | Pczt::parse | ASCII PCZT and little-endian u32 3 only |
| tx_version, version_group_id, consensus_branch_id | 1 + 5 + 5 | v3::Global | 7, 0x8787a320, 0x42e13092. Branch alone cannot identify Testnet |
| fallback_lock_time | 1 | Global | Absent, effective lock time zero |
| expiry_height | 4–5 | Global | Independent Testnet tip at least 4,726,000 plus 120, below 500,000,000. Freshness is a caller obligation |
| fee, zip233_amount | 2 + 1 | Global | 10,000 subject to caller cap, zero ZIP 233. Fee delta reconstructed as negative fee |
| coin_type, tx_modifiable, proprietary | 1 + 1 + 1 | Global | 1, immutable, empty. Regtest shares coin type 1. Require separate chain evidence |
| transparent, inputs, outputs, pq_inputs | 4 | v3::TransparentBundle | Present, no legacy data, exactly one PQ input |
| prevout_txid, prevout_index | 32 + 1–5 | PqInput | Nonzero wire-order ID, combined output index below u32 max. Compare with independently verified UTXO |
| sequence, required_time_lock_time, required_height_lock_time, input_script | 4 | PqInput | All absent, final sequence. Reject finalized or locked input |
| value, format, scheme, commitment | up to 8 + 1 + 1 + 32 | PqInput | Match spent coin, format 0, scheme 1, commitment recomputed from the 40-byte public key |
| body | 44 | PqInput | Present, length 42, bytes 0x28, key, 0xba. Single-key ZIP 273 only |
| partial_signatures | 1 | PqInput | Empty. Upstream supports signatures. No signed PCZT is buffered here |
| key_origins | 1 + 40 + 32 + 2 + 5 + 2 | PqInput, PqKeyOrigin | One matching key, independent seed fingerprint, ZIP 333, path [1,0,0,0], scheme 1, regular mode 0. Enforce coin/path match locally even if upstream parsing succeeds |
| proprietary | 1 | PqInput | Empty |
| pq_outputs | 1 | TransparentBundle | One recipient, optional second output to own input commitment |
| value, format, scheme, commitment | up to 8 + 1 + 1 + 32 each | PqOutput | Format 0, scheme 1. Recipient must differ from input and be nonzero. Each output at least 57. No donated remainder |
| body, key_origins, user_address, proprietary | 4 each | PqOutput | Absent, empty, absent, empty. Reconstruct display from receiver bytes. Never label change from host text |
| sapling, orchard, ironwood | 3 | v3::Pczt | All absent. Reject mixed bundles and trailing bytes |

## Measurements and acceptance

[Host interop](interop/src/main.rs) checks canonical parse and reserialization
and calls Signer::new with NetworkType::Test and pq_sighash(0). It uses
synthetic public fields. No private key, signature or chain access is involved.

| Case | PCZT bytes | Effecting prefix bytes | Expected change |
|---|---:|---:|---:|
| Single recipient | 281 | 131 | 0 |
| Recipient plus change | 322 | 173 | 40,000 |
| Maximum field widths | 342 | 173 | 1,099,999,999,990,000 |

The boundary test increases three value widths from 3 to 8 bytes, outpoint
index from 1 to 5 and expiry from 4 to 5. The [test suite](tests/cases.rs)
checks both ordinary shapes against the pinned ZIP 248 Python oracle and
rejects each bit mutation, all truncations, a trailing byte, a 385-byte
request, wrong fingerprint, wrong network and changed intent. The
maximum-width case is a local size test. Neither the round trip nor the
measurements establish on-chain spendability.

From this directory with Rust 1.98.1 and cached lockfiles run

```sh
cargo test --locked --offline --release
cargo run --locked --offline --manifest-path interop/Cargo.toml
cargo build --locked --offline --release --target thumbv6m-none-eabi
```

## Device plan and unresolved gates

1. Reject a length above 384 before buffering. Receive one immutable frame,
   with a bounded deadline. On truncation, edits or disconnect discard it.
   No transport parser, retransmission protocol or signer session exists yet.
2. Establish the Testnet tip and spent coin independently. The host can query
   two services. Both may rely on the same backend. A compromised computer
   can still fabricate their responses for the device. Treat the address,
   amount and fee limit as proposed intent until reviewed on the device.
   Do not build both arguments to check_request from one untrusted packet.
3. Derive and check the local public key and ZIP 32 fingerprint using a
   separately authorized Testnet key. A matching fingerprint alone proves
   nothing. Apply the pinned ZIP 333 initial restrictions before classifying
   change. A future relaxation needs another profile and tests.
4. Rebuild the unsigned prefix, compare the canonical request and review
   recipient, amount, fee, change, network and expiry from the validated
   data. Retain the exact digest and reviewed values. Every change, rejection,
   timeout, reset or disconnection invalidates approval. Never accept an
   arbitrary host digest. Physical authorization belongs to M2.
5. The host would handle finalization and the 7,812-byte signature separately.
   A full signed PCZT cannot fit the request buffer. No signing, export or
   broadcast is implemented by this module.

Budget 384 bytes for receive, 384 for comparison and 291 for the prefix,
1,059 bytes of payload if all coexist. Lengths, alignment, trusted inputs,
review values, hash state, temporary copies, LCD, USB and call frames add
to this. Measure the linked ARM code with real buffers before M2. Reuse
memory between parsing and signing only after retained review state is
independent of the old buffer. Do not put these buffers on top of deep
signing frames. The fixed-vector benchmark excludes the parser. A successful
ARM library build only establishes compilation.

## ARM resource experiment

Run `review/arm/check.sh` at the project root after installing rp2040js 1.4.0
under .build-tools. The [standalone probe](arm/src/main.rs) links only the
review path and synthetic public facts, optimized for size with Rust 1.98.1
and GNU Arm ld. It has no USB interface, real keys, device firmware or
payment execution. The [runner](arm/probe.mjs) feeds the two requests
checked by the host oracle into simulated SRAM and follows the stack pointer
after each Thumb instruction until return.

The [ARM test image](arm/check.sh) used 21,661 bytes of text
and read-only data and no writable globals. Maximum stack use for both
ordinary requests was 3,492 bytes, excluding external input/output buffers.
Both 32-byte digests matched the independent vectors. Truncated requests,
incorrect magic and a 385-byte input were rejected. No timing inference is
made from these measurements.

This stack use includes the wrapper and local synthetic case. It excludes
interpreter, interrupt and transport overhead. Never nest the review call
inside the signing stack. Return to the outer controller first, retain the
validated review record, then handle physical approval. The integrated
device stack and heap remain M2 verification gates.

## Wedgie display test

Run `bash review/arm/wedgie/check.sh` from the repository root after
[preparing the emulator](../CONTRIBUTING.md#optional-emulator-and-browser-builds).
This builds a separate MicroPython module and a review-only test app. The web installer
and packaged signer do not include it.

The [test driver](arm/wedgie/emulate.mjs) feeds the two public PCZTs into
the same [Rust fixture checker](arm/src/fixture.rs) used by the ARM probe.
The synthetic tip, input and payment intent are fixed independently of the
request. The adapter returns the checked commitment, amounts and v7 expiry.
The display knows only the fixture address for the repeated 0x55 commitment.
Its 32-bit amount fields reject larger values. A general device implementation
will need full-width amounts and local address encoding.

The test compares every LCD row with the expected text, including the full
Testnet address from the browser encoder. It checks held A, cancellation on
each page, display failure, truncation, trailing data, oversized input,
changed bytes, wrong intent and unknown case. Finishing the review grants
no authority. This test uses no USB transport, wallet keys or physical board.

## Physical review drill

The same check script packages `review/arm/target/review-drill` and exercises
those files in the Wedgie emulator. It does not install anything. Only use
an identified, unfunded spare with the normal physical installation prompt.
The drill replaces the active launcher. It has no signing or Trust M commands.
It never accepts a payment from USB.

At startup the drill checks two valid and six invalid inputs. Stop if the
menu does not show **8 checks passed**. Release each button between taps.
Use any face button to return from a result to the menu.

| Action from menu | Expected result |
| --- | --- |
| A, A, A | Full recipient, then 90,000 sent, 10,000 fee, zero change, then completion |
| B, A, A | Same recipient, then 50,000 sent, 10,000 fee, 40,000 change, then completion |
| A, Y | Cancel on the recipient page |
| B, A, Y | Cancel on the amounts page |
| X | Reject an altered request without offering review |

Both examples spend a synthetic 100,000 zatoshis with expiry height
4,800,020. Check the complete address against the [fixture](arm/wedgie/preview.py).
Every result should say “Nothing signed”. Record any clipped or incorrect
rows separately from USB events. The four volatile counters track completed
A and B reviews, cancellations and rejections in that order. USB reports
free heap and stack use in bytes immediately before and after review.
These samples do not measure the native call's peak stack.

# M2.2 · Testnet payment over USB serial

This experiment runs on an emulated RP2040 with a simulated USB CDC host.
Use only the public A and B fixtures from the [offline benchmark](PAYMENT.md).
The separate USB image uses placeholder identifiers and a published seed.
Never fund its addresses or install it on a wallet. It cannot read Trust M,
accept wallet keys, look up chain state or broadcast a transaction.

## Reproduce

Use the [benchmark prerequisites](PAYMENT.md#reproduce) and Node 24.
Run from the repository root. The first command runs the full suite.
The second reruns one case on the built image.

```sh
PAYMENT_LINK=1 bash recovery/isolated/check_payment.sh
PAYMENT_LINK=1 PAYMENT_DRILL=1 node recovery/isolated/check_payment.mjs change
```

Without PAYMENT_LINK, the benchmark keeps USB disabled. The two builds
use separate payment-link and payment-drill output directories. The USB
build enables TinyUSB CDC only after the user selects a fixture. Both
UARTs and I²C controllers stay in reset. The build has no USB storage,
MicroPython console or general command dispatcher.

## One exchange per boot

1. Start with A, then select A for no change or B for change. Only then
   does the simulated device enumerate. The host opens CDC with DTR set.
2. The [host](payment_link.mjs) sends the canonical unsigned PCZT v3 in
   an IKP1 frame. The [firmware](payment_link.h) checks the case, length,
   checksum and every PCZT byte against the selected public fixture.
3. ARM code parses the request. The user reviews the full recipient and
   presses A, reviews the values and expiry, then presses A to sign.
   The firmware checks for queued traffic at approval boundaries. It
   compares snapshots, recomputes the digest, signs and verifies locally.
   Neither a host digest nor a host approval is an accepted command.
4. The device sends one IKS1 frame. The harness obtains its signature
   exclusively from the emulated serial stream. The [Rust verifier](../payment/examples/arm_oracle.rs)
   checks the original payment, verifies the signature and serialized v7
   transaction, and compares the signature to the reference signer.
5. Only after verification does the host return IKA1. The device checks
   the ID before displaying success. A missing or invalid acknowledgment
   cannot retract a signature already delivered. Treat this as uncertain
   delivery and never retry automatically.

## Wire format

CDC is a byte stream. Reads can split any field. Integers are little-endian.
The host generates a fresh random 16-byte ID for every request.

| Offset | Bytes | Request | Response |
| ---: | ---: | --- | --- |
| 0 | 4 | ASCII IKP1 | ASCII IKS1 |
| 4 | 16 | Request ID | Same ID |
| 20 | 1 | 0 for A or 1 for B | Same case |
| 21 | 2 | 281 or 322 | 7812 |
| 23 | Variable | PCZT | Bonsai signature |
| End minus 4 | 4 | CRC-32 over header and payload | Same CRC rule |

CRC-32 uses the zlib convention. The acknowledgment is exactly 20 bytes,
ASCII IKA1 followed by the same ID. A wrong ID, a stale response, bad
checksum, unsupported case or incorrect size fails the exchange. CRC detects
accidental corruption. An ID correlates messages within the host session.
Neither provides authentication or persistent replay protection. The ID
is outside the consensus signing digest.

## Failure behavior and limits

The device allows 30 seconds for CDC connection, 15 seconds to receive
the request, two minutes per review page and 15 seconds to transmit and
receive the acknowledgment. Y aborts. All terminal paths reset the USB
controller, wipe and check the 264 KiB main SRAM and halt. The simulator
also checks flash invariance. This does not establish USB peripheral RAM
erasure or prove physical behavior.

The harness checks LCD pixels, injects malformed input and changes during
review, drops DTR, tests cancellation and verifies that a corrupted local
signature produces no reply. The host tests cover fragmented delivery,
truncation, mismatched sessions and rejection by the verifier.

Before moving beyond these fixtures, review USB behavior on hardware,
including resets, disconnects, retries and residual buffers. A real wallet
also needs independent input and change validation, key isolation and
signing limits across sessions. A valid test response conveys no authority
to fund or broadcast.

## Emulator results

All 26 ARM cases and seven host framing tests passed. Both 7,812-byte
signatures matched the unmodified reference signer byte for byte.
The host finalized and checked 8,000 bytes for A and 8,042 bytes for B.
Peak native stack was 8,136 bytes and peak arena usage was 26,912 bytes.
The 434,340-byte USB image has only been tested in emulation.

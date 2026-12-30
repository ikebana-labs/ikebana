# M2.2 · Testnet payment over USB serial

This experiment uses a simulated RP2040 or a dedicated unfunded lab spare.
On physical hardware use only the public A and B fixtures from the [offline benchmark](PAYMENT.md).
The physical USB image uses TinyUSB CDC example identifiers and a published seed.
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

## Dynamic payments in the emulator

Use the same prerequisites as above, protoc and the [recovery Python
environment](../README.md#reproduce). Set PYTHON to that environment’s
interpreter. Cache the recovery crate dependencies before running offline.
This separate simulator build accepts a
canonical Testnet address with a single Bonsai receiver and an integer amount
in zatoshis. Never install it on a device or fund the public test key.

```sh
rustup run stable cargo fetch --locked --manifest-path recovery/Cargo.toml
PYTHON="${PYTHON:-python3}" PAYMENT_LINK=1 PAYMENT_DYNAMIC=1 bash recovery/isolated/check_payment.sh
```

### Recoverable disposable wallet

After the build, run the [wallet rehearsal](check_wallet.py) directly.
Without arguments it generates a fresh sender and recipient. A second run
can use a different Testnet recipient or amount without rebuilding.

```sh
"${PYTHON:-python3}" -I -B recovery/isolated/check_wallet.py
recipient=tutest1y8elsy3qflrpp3c4vtutjj06tvstlfhug82fuwnmy2df7tpd4xyhhmzzxt4mlptfdylt9hd3da9sn8umscafqjsk
"${PYTHON:-python3}" -I -B recovery/isolated/check_wallet.py --recipient "$recipient" --amount 90000
```

With a fictional 100,000-zatoshi input and a fixed fee of 10,000, the default sends
12,345 and returns 77,655 to the payer. Send 90,000 for no change. Each
nonzero output must be at least 57 zatoshis. Each run starts from the same
synthetic snapshot and signs one alternative transaction.

The software Trust M model generates fresh material and the test creates
three SLIP-0039 cards. After a simulated restart, it checks the enrolled
identity and signs. It then discards the source device, checks all three
card pairs against the original address and public key, and signs the same
request again with A+C. Both signatures must pass upstream verification
and their SHA-256 digests must match. Cancellation, an incorrect input owner
and a damaged seed must release no signature.

Wallet generation and recovery run in host memory. A local test pipe supplies
the public key and ZIP 32 fingerprint, followed by the disposable seed.
The emulator reads the seed into simulated SRAM only after review. ARM code
checks the fingerprint and derived key. The USB protocol and Rust verifier
receive no seed or cards. The emulator checks cleared SRAM and USB memory.
The computer cannot guarantee erasure of all copies. Never use real backups
or fund these addresses.

The harness puts the expected recipient commitment and amount in simulated
RAM before sending the PCZT over emulated USB. The same test process supplies
both, so this does not establish independent proof of a real payment or UTXO.
The ARM code reconstructs the canonical request before and after review. The
harness checks the LCD, simulates button presses and verifies the returned
signature and finalized transaction on the host. Only the simulator target
accepts variable requests. The physical test image still pins A and B.

## Checked Testnet inputs

The low-level fixture runner also supports an offline replay and a separate live lookup.
Both use the public test key. Neither command broadcasts or saves a signed
transaction. Never fund this key. The host tests need protoc on PATH.

For an offline replay after the dynamic build, use the recipient above.

```sh
cargo +stable test --locked --manifest-path host/Cargo.toml
PAYMENT_DRILL=1 PAYMENT_LINK=1 PAYMENT_DYNAMIC=1 node recovery/isolated/check_payment.mjs payment "$recipient" 3000 --replay
```

The [synthetic record](../../host/emulator-input.hex) represents 15,500
zatoshis at output index 100. The host test checks the record against two
simulated reports. Sending 3,000 returns 2,500 change. Sending 5,500 leaves
no change. Both use the 10,000 fee. The replay reads no network data.

To check an existing public test outpoint, supply an explorer-order TXID
and shared transparent output index. This contacts both Testnet services
described in the [host privacy and trust notes](../../host/README.md).
The lookup discloses the public test receiver and client IP.

```sh
cargo +stable build --locked --manifest-path host/Cargo.toml
PAYMENT_DRILL=1 PAYMENT_LINK=1 PAYMENT_DYNAMIC=1 node recovery/isolated/check_payment.mjs verified "$recipient" 3000 "$txid" "$index"
```

The harness derives the lookup key from the public fixture. An unrelated
output fails even when it is unspent. There is no fallback to replay.
The host checks the two services before construction and again immediately
before the simulated approval. A changed record, timeout or disagreement
stops signing. The ARM code checks ownership and reconstructs the PCZT
against the outpoint, value, tip and intended payment before and after review.
The LCD test checks input, fee, send, change and expiry at tip plus 120.

This experiment trusts the local harness to supply the checked facts outside
USB. The device cannot validate the blockchain itself. A spend can race the
last check, and the two services can share a backend.

## Test the Mac client without hardware

After building the USB image, run these from the repository root on macOS
or Linux with the same Arm tools on PATH.

```sh
python3 recovery/isolated/test_public_cdc.py
python3 recovery/isolated/check_public_cdc.py
```

The first command tests malformed replies, short writes, partial delivery,
verification failures and extra bytes queued during verification. The client
never retries a request or acknowledgment automatically.

The second runs the same Python exchange used on the Mac against both
emulated firmware cases. A local socket pair replaces the serial port.
The Python client creates the request, receives fragments of at most 61
bytes and invokes the Rust verifier before sending the acknowledgment.
The emulator checks the review screens, final display, cleared memory
and unchanged flash. This exercises neither physical USB nor port discovery.
No connected board, BOOTSEL or pyserial installation is needed.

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

The device allows 90 seconds for CDC connection, 15 seconds to receive
the request, two minutes per review page and 15 seconds to transmit and
receive the acknowledgment. Y aborts. All terminal paths reset the USB
controller, wipe and check the 264 KiB main SRAM and halt. When USB was
released, shutdown first stops the controller and allows pending transfers
to drain, then wipes and checks 4 KiB of USB DPRAM before resetting USB.
The harness checks both memories and flash invariance. Physical power loss
can prevent this routine running to completion.

The harness checks LCD pixels, injects malformed input and changes during
review, drops DTR, tests cancellation and verifies that a corrupted local
signature produces no reply. The host tests cover fragmented delivery,
truncation, mismatched sessions and rejection by the verifier.

Before moving beyond these fixtures, review USB behavior on hardware,
including resets, disconnects, retries and residual buffers. A real wallet
also needs independent input and change validation, key isolation and
signing limits across sessions. A valid test response conveys no authority
to fund or broadcast.

## Physical lab procedure

Use a dedicated spare with no funds and the exact tested image. Keep
board identity and raw logs private. Never reuse the shorter offline
benchmark restore. The 434,580-byte build requires 107 sectors of 4,096
bytes. Recalculate the range if either image changes. Stop if the entire
padded stock range, including the erased extension, cannot be verified.
Only the firmware region may be changed. Verify the full trial after
loading and again before restoring the entire pinned stock range.
Confirm stock readback, normal boot, locked launcher and app hashes.

The [serial client](public_cdc.py) needs pyserial, the release arm_oracle
from the build and the USB location recorded for the verified spare.
It waits for one matching lab CDC device, checks the product and test
serial and does one exchange. These descriptors do not authenticate
hardware. The example IDs are for local testing only.

```sh
python3 recovery/isolated/test_public_cdc.py
python3 recovery/isolated/public_cdc.py A --location "$VERIFIED_LOCATION"
```

Start the client before selecting the fixture. On USB test press A,
then choose A or B. Check the full recipient, then confirm the amounts.
A sends 90,000 zatoshis without change. B sends 50,000 and returns
40,000. Both have 100,000 input and 10,000 fee. Record the host verifier
result and the device display independently. Reconnect normally and
run the client with B for the second case. If a transfer fails, inspect
the device and host before a new run. No automatic retries.

## Emulator results

All 26 ARM cases and seven host framing tests passed. Both 7,812-byte
signatures matched the unmodified reference signer byte for byte.
The host finalized and checked 8,000 bytes for A and 8,042 bytes for B.
Peak native stack was 8,136 bytes and peak arena usage was 26,912 bytes.
These measurements describe the original 434,340-byte emulator image.

## Physical USB results

On 30 December 2026 the Mac serial client and a physical RP2040 spare
completed one exchange per public fixture. Both signatures matched the
independent reference signer and the host verified both finalized v7
transactions. The revised 434,580-byte build also passed all 26 emulator
cases with USB memory checks, including rejection during review.

| Fixture | PCZT payload | Signature | Verified transaction |
| --- | ---: | ---: | ---: |
| A, no change | 281 bytes | 7,812 bytes | 8,000 bytes |
| B, with change | 322 bytes | 7,812 bytes | 8,042 bytes |

These runs used fixed fictitious outpoints, a public seed and a fixed
Testnet tip. No payment was submitted. The emulator checked memory after
shutdown. The hardware trial did not independently read RAM after shutdown.

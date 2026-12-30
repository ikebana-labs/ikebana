# RP2040 Testnet payment benchmark

For the separate M2.2 USB simulator build see [payment communication](PAYMENT_LINK.md).

The isolated firmware runs review, key setup, signing and verification
on the Cortex-M0+. The test harness boots it on a simulated Pico. Only the public
ZIP 333 fixture seed (bytes 0 through 31) is compiled in. Never fund the
test addresses. There is no USB data interface, Trust M access, host key
input, chain lookup, transaction submission or installation step.

## Reproduce

Use the [isolated build environment](README.md#build-and-test) with the [offline
payment dependencies](../payment/README.md). Install the Rust target and
cache both dependency trees before the offline run. Use Python 3.12+
and the patch utility. Start in the repository
root with the environment variables for the MicroPython and SDK trees set.

```sh
rustup target add --toolchain stable thumbv6m-none-eabi
rustup run stable cargo fetch --locked --manifest-path recovery/pair/Cargo.toml
rustup run stable cargo fetch --locked --manifest-path recovery/payment/Cargo.toml
bash recovery/isolated/check_payment.sh
```

To run only the successful cases, append `sweep change` to the last command.
After building, rerun one case without recompiling with
`PAYMENT_DRILL=1 node recovery/isolated/check_payment.mjs change`.
The prepared environment needs Arm GNU tools on PATH. Full instruction
emulation can take several minutes per case.

## What runs where

1. The [host example](../payment/examples/arm_oracle.rs) constructs a
   canonical PCZT v3 for one of two fictitious outputs. Each input is
   100,000 zatoshis. The build pins both unsigned frames by SHA-256
   and embeds them in flash. The harness drives simulated button pins
   and checks the selected frame in SRAM before any fault injection. The firmware boots without
   data interfaces and never reads a real wallet.
2. The [ARM implementation](../pair/src/payment.rs) compares the frame
   against the fixed Testnet intent, public key, seed fingerprint, network
   and tip. It computes the v7 digest locally and encodes the destination.
   The harness checks all 95 address characters and the payment fields in
   the actual LCD pixel stream. Separate A presses advance and approve.
3. After approval, the firmware rechecks the bytes, length, selected case,
   effects and digest. It derives the regular Testnet key and checks its
   public key, signs in the ZcashT domain and verifies locally. The harness
   copies the signature to the verifier only after the firmware reports success.
4. The [host verifier](../payment/src/lib.rs) independently computes the
   signature digest with upstream PCZT, verifies the signature, finalizes
   and extracts the transaction. It checks the serialized v7 transaction,
   TXID, expected effects, spent coin and actual input script. It also compares
   all 7,812 bytes against the unpatched host signer's deterministic output. A bit flip in
   the signature must fail host verification. The harness never writes a
   signature or raw transaction file.
5. Malformed, truncated and oversized requests, altered bytes, length or
   case during review, timeout, cancellation on either page, cancellation
   at key setup or signing, and a damaged signature before local verification
   must all stop before the successful handoff. The emulator checks all
   264 KiB of SRAM after shutdown, the USB controller and unchanged flash.

## On-device timing

The public benchmark needs no host input. On Payment press A to enter
the menu. Choose A for no change or B for change. Review the complete
recipient, press A to see amounts, then press A again to sign the public
fixture. Y cancels. Input is 100,000 zatoshis and the fee is 10,000.
A sends 90,000. B sends 50,000 and returns 40,000.

The Verified screen shows the case and four microsecond readings from
the RP2040 timer. Total runs from key setup to the end of verification.
It excludes review, button waits, display updates and memory clearing.
The Pico LED lights after the final SRAM check. Each run halts and
requires a cold start for another sample. Record all four values and
the LED state. The device does not export the signature. Only the emulator
can extract it for independent host verification.

## How to read the measurements

The harness timestamps firmware markers using the rp2040js clock at
125 MHz. Review includes painting the first page. Recheck starts after
the signing screen is drawn. Key setup includes ZIP 333 derivation and
public-key comparison. Signing includes dropping the key and, in the baseline only,
copying the signature. Verification ends before the result page and shutdown. The
cryptographic subtotal excludes button waits, review pages, host checks
and startup. The host stopwatch measures simulator runtime from the first
button event through shutdown. Neither clock measures a physical board.

The harness records the lowest native stack pointer after each instruction
during the payment operation. The bounded allocator tracks peak simultaneous
requested bytes, excluding gaps and bookkeeping. The VM allocation table
is sampled when control passes to native code. Stack and arena reservations
already belong to the static memory footprint. Their high-water marks must
not be added to it again. The MicroPython allocation snapshot is not a
whole-boot high-water mark.

The image uses an isolated stack. The stock app uses different build options and buffers. Results from
these two fixtures cannot establish worst-case stack depth, a physical
signing time, live input validity or safe installation on a funded signer.

## Standalone image checks

The 424,264-byte timer build reproduced twice with SHA-256
`ae03799b11f0adb1e79b804e955687c8b177e437a3973c051f592e1fa4acff32`.
All 15 emulator cases passed, including cancellation at the new menu.
The harness compared all four LCD readings with the simulated clock
within 5 microseconds. Simulated totals were 14.864 s for A and 15.504 s
for B. Peak native stack was 8,112 bytes and peak arena was 26,912 bytes.
These figures come from emulation only.

## Optimized run · 28 December 2026

The payment build uses Rust optimization level 3 and the existing device
patches for [direct signature output](../../native/stack-buffer.patch)
and [BLAKE2s inlining](../../native/blake2-inlining.patch). BLAKE2b keeps
its size optimization. Use the build script for the payment feature.
It checks the cached crate hashes and stages patched copies for one Cargo
invocation in a separate target directory. The registry, host verifier
and regular recovery build retain their original dependencies.

Both baseline fixtures were rerun with the toolchain below. Times are
simulated milliseconds. Each row compares the same request across builds.

| Payment | Stage | Baseline | Optimized |
| --- | --- | ---: | ---: |
| No change | Review to first page | 38.000 | 35.555 |
| | Recheck | 5.310 | 2.907 |
| | Key setup | 19,272.091 | 8,140.088 |
| | Sign | 15,550.069 | 6,693.365 |
| | Verify | 64.060 | 30.688 |
| | Key setup through verification | 34,886.220 | 14,864.141 |
| 40,000 change | Review to first page | 38.017 | 35.571 |
| | Recheck | 5.330 | 2.926 |
| | Key setup | 19,272.091 | 8,140.088 |
| | Sign | 16,912.907 | 7,333.248 |
| | Verify | 64.060 | 30.689 |
| | Key setup through verification | 36,249.057 | 15,504.025 |

| Memory in bytes, both payments | Baseline | Optimized |
| --- | ---: | ---: |
| Native stack peak / reserved | 22,440 / 49,152 | 8,104 / 12,288 |
| Native arena peak / reserved | 34,724 / 65,536 | 26,912 / 36,864 |
| Static region | 148,764 | 83,228 |
| MicroPython heap region | 113,380 | 178,916 |
| VM pool free at native entry | 72,128 | 136,192 |
| Raw flash image | 397,448 | 423,320 |

The smaller reservations return 64 KiB to the VM heap region. The VM uses
some of that space for bookkeeping. The dedicated stack has 4,184 bytes
of margin. An 8 KiB stack would leave only 88 bytes. The harness requires
at least 2 KiB of stack margin and 4 KiB of nominal arena margin.

All 14 cases passed. Both signatures matched the unmodified implementation
byte for byte and the verified transactions remained 8,000 and 8,042 bytes.
Two builds produced SHA-256
`3acce993c1e01af7cdd557cb19e87f16b554fdfeb1016ab031fca952450c91c7`.

## Baseline at 45e4586 · 28 December 2026

These measurements use rp2040js 1.4.0, Node 24.12.0, Rust 1.98.1,
Arm GNU 14.3.1 and the isolated MicroPython 1.29.0 build. The raw firmware
is 397,448 bytes. Two local builds produced the same SHA-256 digest
`01ddcf5f250d3bc3dd46ec630bb96d2c2e9d9b6d1292b85df02e56696dc9ac08`.

| SRAM measurement | Bytes | Interpretation |
| --- | ---: | --- |
| Static region up to the GC heap | 148,764 | Includes the dedicated stack, arena, panel and message buffers |
| MicroPython heap region | 113,380 | Includes 2,660 bytes of bookkeeping and alignment |
| VM stack reservation | 8,192 | Startup and interpreter |
| Total SRAM | 270,336 | Sum of the preceding three regions |
| VM pool allocated at native entry | 38,592 | 72,128 bytes free in the VM pool |
| Native stack reservation | 49,152 | Inside the static region |
| Native arena reservation | 65,536 | Inside the static region |
| Signature buffer | 7,812 | Inside the static region |
| PCZT input buffer | 384 | Inside the static region |

| Stage or output | No change | 40,000 zatoshis change |
| --- | ---: | ---: |
| PCZT request | 281 bytes | 322 bytes |
| Review through first page | 38.000 ms | 38.017 ms |
| Recheck after approval | 5.310 ms | 5.330 ms |
| Key setup | 19.272 s | 19.272 s |
| Signing | 15.550 s | 16.913 s |
| Local verification | 0.064 s | 0.064 s |
| Key setup through verification | 34.886 s | 36.249 s |
| Native stack peak | 22,440 bytes | 22,440 bytes |
| Native arena peak | 34,724 bytes | 34,724 bytes |
| Verified v7 transaction | 8,000 bytes | 8,042 bytes |

Each column describes one deterministic fixture. The outpoint, amount,
outputs and digest vary together, so the timing difference cannot be
attributed solely to change. The native call exceeded the startup stack
reservation by 14,248 bytes. Keep the dedicated stack or measure a revised
buffer layout before considering stock app integration. Peak arena usage
left 30,812 bytes of nominal capacity, subject to allocation fragmentation.

All 14 cases passed, including both host verifications, 12 failure paths
and terminal SRAM checks. No physical timing or network acceptance was tested.

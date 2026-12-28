# Disposable Testnet backup

Use only an unfunded spare and never send funds to the displayed address.
This experimental build accepts no external seed or shares. It has no
persistent wallet, signing path, transaction command or slot operation.
Anyone with two cards can reconstruct the disposable seed. The optional
[offline QR demo](../scanner/README.md) deliberately exposes this disposable
wallet to a Mac. Never share codes, words or photos with anyone.

## What the device does

1. A fresh A press allows two 32-byte Trust M GetRandom requests using
   the [isolated diagnostic transport](README.md). The first block is
   the pre-ZIP-333 wallet seed. The second supplies 28 bytes of digest
   randomness and a 15-bit identifier. Constant or repeated blocks fail.
   There is no host entropy, deterministic fallback or data object access.
2. The native code creates one extendable [SLIP-0039](https://github.com/satoshilabs/slips/blob/master/slip-0039.md)
   group with an empty passphrase, exponent 1, and three 33-word cards.
   It derives the original regular Testnet address for account 0, external
   scope 0, index 0. It clears the working buffers before recovery.
3. For A+B, A+C and B+C it decodes the two cards from word indices,
   checks the identifier, header, padding, checksum and reconstruction
   digest, decrypts the seed, derives the address and compares all 95
   characters. Each pair starts with clean working buffers. The same
   firmware implements generation and recovery. This does not check
   handwritten copies or demonstrate a separate physical restore.
4. In the word build, on **3 pairs OK**, press A to view words privately or X to discard
   them unseen. A advances one word and B goes back. After C33, A finishes.
   Y cancels. Two minutes of inactivity at a prompt ends the session.
   Copy to three separate paper cards, away from cameras. A restart creates
   a new set. Never combine cards from different runs.
5. On normal completion the panel is overwritten. The public address and
   LED are revealed only after the terminal 264 KiB SRAM check. A disabled
   USB controller provides no host progress channel. USB power is required.
   Abrupt loss of power can interrupt software cleanup.

The chip and local I²C bus are trusted. Internal checks cannot certify
entropy quality or rule out faults common to both derivations. The existing
interactive public fixture firmware rejects these new cards. This experiment
does not provide a usable persistent wallet.

## Reproduce with public inputs

Use the [isolated build dependencies](README.md) and [pair prerequisites](PAIR.md)
including the pinned Python environment. From the repository root run

```sh
cargo build --manifest-path recovery/Cargo.toml --release --offline --locked
DISPOSABLE_TESTNET=1 bash recovery/isolated/build.sh
for mode in full discard timeout deny repeat cancel power corrupt wrong-address; do
  DISPOSABLE_TESTNET=1 node recovery/isolated/check_disposable.mjs "$mode" || exit 1
done
```

The emulator supplies deterministic public bytes through I²C and checks
all outgoing commands. The Python reference is for simulated data only.
The full test decodes all three combinations with the independent library
and checks the LCD against the expected words and public Testnet address.
It never saves a frame. Build output is in recovery/target/disposable.
No installer is included. Verify the exact firmware and restore boundaries
separately for each authorized trial.

## Optional offline demo comparison

Entering two cards allows the computer to reconstruct the wallet. Use only
fresh disposable cards made for this test. The local demo has no network
or clipboard integration and does not intentionally save inputs. It cannot
protect against host monitoring, OS persistence or copies in interpreter
memory. Close it after the comparison. Never use funded or reused cards.

With Python including Tk, the pinned dependencies and the cached Rust
toolchain, run from the repository root

```sh
cargo build --manifest-path recovery/Cargo.toml --example demo_devices --release --offline --locked
python3 -I -B recovery/test_disposable_demo.py
python3 -I -B recovery/disposable_demo.py
```

Use the keyboard locally. Type the first four letters of each word from
one card and press Return. After 33 valid words enter a different card
from the same set. Compare all four lines of the resulting address with
the final **3 pairs OK** screen. Escape closes the demo. There is no
signing, migration or persistence. The demo uses the independent Python
SLIP-0039 implementation and shares the Testnet derivation code with the
device. The public website only supports simulated practice.

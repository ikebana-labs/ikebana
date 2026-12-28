# Independent two-card recovery on an emulated RP2040

Public fixture only. Never enter private recovery data or send funds to this
address. This is an ARM instruction test with no device installer, USB, radio,
Trust M, signing or broadcast path.

Each invocation creates a fresh simulated chip. The harness supplies two
sets of 33 words as joystick movements, clicks, deletions and confirmations
in SRAM. There is no seed input, original wallet state or third card in
the simulated chip. The harness uses the fixed [public reference](../isolated/check_words.py)
to generate actions. It does not accept custom words or keys.

The ARM code uses the native drill's seven-column keyboard layout, four-letter
prefix lookup, pinned SLIP-0039 dictionary, header, padding, checksum and
digest rules. It accepts two distinct members of the public drill's single
group, reconstructs and decrypts the secret, then uses the existing ZIP 333
regular Testnet account 0, external scope 0, index 0 derivation. The Rust code
computes the Bonsai public key, commitment and Testnet R2 address on ARM.

The harness checks the full address against both a fixed regression value and
the [host verifier](../src/main.rs), which checks the public key and receiver
against the [ZIP 333 vector](https://github.com/zcash/zcash-test-vectors/blob/6a879331667069e13b206aef42d8713fc9011ecf/test-vectors/json/zip_0333.json).
Both builds share the project's derivation code and encoding libraries.
The recovery input is independent. This is not a second address implementation.

Expected public test address

```text
tutest1ux9j4cfx3agm4mttq5hrlphzctgqra5du9r560amh0cn6asxz9rnru9e9q0dzq93pva8x0smerkvq3qx7g7awj36
```

## Run

Prepare the [native drill build](../isolated/README.md) for its dictionary
and Mbed TLS sources. Install the recovery Python dependencies and the
Rust thumbv6m-none-eabi target. The project rp2040js installation and Arm
GNU toolchain must be available. Cache the Rust packages once with
`cargo fetch --locked --manifest-path recovery/pair/Cargo.toml`.

From the repository root, with the Python environment active, run
`bash recovery/pair/check.sh`. Set PYTHON to the environment's interpreter
if needed. The command builds both programs offline and runs six pair orders
plus malformed cases. Reversed orders include correcting an extra letter.
Single cards, duplicates, different backup IDs, checksum failure, altered
payload with recomputed checksum, cancellation, unknown prefixes, truncated
input and extra input must stop before key derivation.

The emulator reads the public result at the return boundary and resumes the
stackless terminal wipe. It checks all 264 KiB of simulated SRAM after each
case. The probe loads code directly at the flash base without a boot vector.
It exercises logical input events, not pin timing, the LCD or the full
MicroPython memory layout. Its stack and heap budget are specific to this
probe. Physical integration and erasure require separate verification.

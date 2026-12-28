# Persistent Testnet trial on a spare

This separate experimental build changes Trust M DATA[8] (F1D8) only after
local approval. Use only on an unfunded RP2040 spare with known slot history.
Never fund the resulting address. Two QR cards give the Mac the entire wallet
seed. The computer cannot guarantee memory erasure. Do not scan existing cards.
There is no signing, broadcast, unlock, reset-wallet or replacement command.

## Before installation

Use the [offline scanner prerequisites](../scanner/README.md). Run the host
suite first. Build separately from the disposable image. From the repository
root with the isolated build dependencies and Python environment ready, run

```sh
PERSISTENT_TESTNET=1 bash recovery/isolated/build.sh
for mode in full restart occupied partial deny repeat short changed unprotected inconsistent discard
do
  PERSISTENT_TESTNET=1 node recovery/isolated/check_disposable.mjs "$mode" || exit 1
done
```

The RP2040 emulator checks fixed command bytes against synthetic responses.
The restart case starts a fresh emulator with a simulated enrolled chip.
Only the physical power cycle can establish actual chip retention. Require
a separate guarded trial, exact board and stock verification, a complete
restore image covering the padded trial region and explicit operator approval.
Restoring the Pico firmware leaves Trust M changes in place.

## Physical sequence

1. Start `python -I -B recovery/scan_demo.py --slot8` offline on the Mac.
   Keep private material away from all cameras. Leave the spare on USB power.
   On **Test slot 8** tap A to allow chip access. Unexpected existing state
   on a first run means stop. Press Y and investigate before continuing.
2. The fresh path requires exact metadata and an internal SHA-256 check of
   the 100 used bytes against 100 zeros. Three distinct 32-byte chip samples
   supply 64 bytes of slot material and independent backup randomness.
   The device previews the wallet with the first TLS 1.2 SHA-256 PRF block
   and the existing Testnet label. It checks all three SLIP-0039 pairs
   against the entire original address before displaying **3 pairs OK**.
3. Start the camera. Tap A to show the first code. Wait for each check mark
   before advancing. B goes back. After all three pairs match on the Mac,
   tap A on card C and compare all four address lines. Y cancels before
   storage. The Mac never controls the physical confirmation.
4. Only on an exact match, hold A alone for three seconds to store. Keep
   power connected. The firmware checks the metadata and zero digest again,
   denies reads, checks that rule, writes the 64 bytes once and sets the
   pre-shared secret type and execution rule. It leaves lifecycle at 01.
   Other privileged code could change this policy. No permanent lock.
   The chip must derive the same seed twice and reproduce the preview address.
5. Require **Slot 8 OK**, four matching lines, RAM clear and the LED.
   Keep the Mac result open. Power-cycle normally. Tap A and then B only
   for the expected existing trial. Compare all four lines again. Close
   the Mac demo. Restore stock firmware and repeat the locked preflight.

A dark screen after confirmation can mean a partial write. Stop and record
only status. Never retry a write or assume that power loss undid it.
The firmware rejects partial metadata. The existing-slot path checks
the metadata shape and permits only a local address check. Metadata alone
cannot establish ownership. Compare against the independent Mac result.
There is no second QR display after a restart and no saved copy of the
cards. This trial does not create a stock signer ownership record. The
stock signer requires a sealed slot and must refuse this test policy.

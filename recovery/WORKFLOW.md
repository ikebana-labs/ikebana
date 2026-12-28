# Ikebana on Wedgie • offline backup and recovery

The [disposable prototype](isolated/DISPOSABLE.md) implements generation and
internal pair checks. Manual transcription verification, independent restoration
of new cards and migration below remain design goals.

## Keep the computer outside the session

Wedgie requires USB power. Use a power-only USB cable and a standalone
power bank for a future hardware trial. VBUS indicates power only.
Start locally with a fresh A press. Require reviewed firmware and an isolated mode that keeps
USB data disabled from boot through shutdown. Refuse entry if unavailable.
The inspected Wedgie 0.3.92 source (firmware/slot.py) blocks shot and press
while locked, but permits them after opening. Disable opening, host input,
screenshots, REPL, drive access, logging, crash dumps and telemetry throughout.
No browser progress events, including per-word timing. Keep cameras away.

Use bounded native buffers. Clear previous pixels on the LCD and in RAM.
On cancel, timeout, fault or attempted host connection, blank the display,
wipe all recovery state and end the session. Clear residual RAM at startup
before enabling any interfaces. Never save partial progress. Power loss
means starting again. Verify boot, shutdown and fault paths on hardware before
using secrets. Physical isolation cannot protect against firmware that saves
words for later extraction.

## Current input choice

Use the [A–Z practice layout](drill/README.md) for backup checks and restores.
Move the stick to a letter and click to enter it. X erases, A confirms a
unique word and Y opens cancellation. Only dummy prompts have been tried.
The operator stopped after 37 words and estimated about five minutes.
Allow roughly 14 minutes for a restore as a planning assumption. A full
66-word completion time has yet to be measured. The new drill records
elapsed time on cancellation. Never enable USB diagnostics in real recovery.

## Earlier grouped layout, retained for comparison

Use the 240 × 240 LCD. Keep groups in fixed positions and dim impossible
choices. Read one physical press per release, reject diagonals and chords.
Disable repeat. Click the stick to undo one input or edit the previous word.
Hold the stick for two seconds to open a separate cancel confirmation.

```text
  Card 2 of 2    08/33
       ↑ ABC       A MNO
  ← JKL     DEF →  B PQRS
       ↓ GHI       X TUV
                   Y WXYZ
  Click stick to undo
```

Press once per letter group, starting with the first letter. When at most
four words remain, replace the keypad with a vertical list in dictionary
order. Wait for release before accepting A, B, X or Y to select a full
word. Even a single result needs A. Never auto-fill checksum words.
Mask the word immediately after selection. An impossible key leaves the
prefix unchanged. If the intended word is missing, undo.

For the public example **acid**, press ↑ ↑ ↓ for A, C, I. The screen
offers A for acid and B for cage. Press A to commit.

The dictionary check covers 1,024 words. 15 need two group presses,
498 need three and 511 need four. Each needs one final pick. That gives
296 actions for 66 words at the dictionary mean, at most 330 excluding
corrections and navigation. This is a count, not a time measurement.

## Create a backup

1. For a new wallet only, use the [offline prototype profile](README.md).
   Split the 32-byte pre-ZIP-333 seed on the device. Use three separate
   blank paper cards with 33 numbered spaces each, arranged as 3 × 11.
2. Display one numbered word at a time. A advances, B goes back. After
   each row hide it and have the user re-enter all 11 words from paper
   using the keypad. Flag a mismatch at its position. Allow redisplay
   only through a deliberate local action. Finish one card before the next.
3. Internally reconstruct from AB, AC and BC in turn and verify the full
   Testnet identity. Clear temporary copies after each check. Record the
   derivation profile and original public address independently. Keep all
   cards separate. Any two suffice with this empty-passphrase profile.
4. Require a successful independent restore drill before relying on backup.

## Move funds to a new wallet

On a replacement Wedgie, generate an independent wallet first. Verify its
backup and receive address before restoring anything. Derive the destination
on the device. Keep its enrolled key intact throughout migration. Recover
the old wallet temporarily using the steps below. Never provision the old
seed into the replacement wallet's Trust M object.

For a future live migration, discover every old address and independently
verify spendable outputs, pending spends and confirmations. Stop on unknown
key usage, insufficient remaining Bonsai signing allowance, conflicting
inputs or unsupported transaction shapes. Account for signatures even if
a transaction never confirms. Never infer remaining allowance from the
confirmed transaction count alone.

The device must bind the full new address, old input, net amount and fee
to the checked transaction and require physical approval. Send all value
less network fees to the new wallet. Do not send change to the old key.
The current offline test covers one synthetic output only. A real sweep
requires separate authorization and handling for multiple inputs, dust,
interrupted transfers and retries. Independently verify the final transaction
and confirmation, then rescan the old wallet before declaring migration
complete. Retain old backup cards until all funds are accounted for.

## Restore on a replacement

1. Select Restore locally. Enter any card, then a different card in either
   order. Show word and row numbers. Offer numbered review and correction
   one word at a time. Check profile and set metadata after four words,
   then validate the full SLIP-0039 checksum on each completed card.
   Reject duplicates and mixed sets. Preserve the first validated card
   in volatile memory while retrying the second. Never guess corrections.
2. Reconstruct locally, derive Testnet account 0, external scope 0, index 0,
   regular mode. Compare the entire address on the device with the original
   independent record. Require physical confirmation. If missing or different,
   abort. A valid checksum alone cannot identify the intended wallet.
3. End the prototype at identity verification and wipe. Persistent recovery
   needs separate design and approval. The current DATA[8] PRF takes a
   64-byte input. Reapplying it to a restored wallet seed changes identity.
   Never overwrite an enrolled slot. Routine signing must not require cards.

## Next usability test

Run a physical dummy-word drill with public prompts only. Measure time,
corrections, accidental joystick clicks and fatigue over two 33-word rounds.
Test cancellation, timeout, power loss and USB isolation with dummy data.
No entry of real shares in a simulator or computer.

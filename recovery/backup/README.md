# Ikebana Backup on Wedgie

**Public drill only. Never fund this identity or enter a real backup.**
The program has no input for a seed, no Trust M driver and no transaction
support. It cannot back up an enrolled key. It leaves the existing wallet
and stored data alone. Installing this standalone app changes the launcher.
Use only a verified spare and the stock physical installation prompt.

## On the device

1. Tap A on **Backup drill**. The device encrypts the fixed public ZIP 333
   example, creates three fresh 33-word cards and checks AB, AC and BC.
2. **3 pairs OK** means all pairs reproduced the pinned encrypted seed
   and that decryption returned the original bytes. This does not verify
   paper copies. Press Y to discard or A to practice writing the cards.
3. Copy each numbered word on paper. A advances and B goes back within
   the current row. After 11 words press A to hide the row.
4. Enter the first four letters of each word from paper, or the whole word
   if shorter. Move the stick and click to enter each letter. Check the
   full word before pressing A. X deletes a letter. B replays the row.
   Repeat for all nine rows. Only **Paper OK** means all 99 entries matched.
5. Y cancels. Two minutes of inactivity at a word or verification prompt
   discards the session. Return home with A. No words are saved.

The matching exercise gives immediate feedback on incorrect letters. It
is a guided test, not a blind independent restore. No photo, computer or
USB transcript of the words is required.

## Scope and verification

The [SLIP-0039](https://github.com/satoshilabs/slips/blob/master/slip-0039.md)
profile is one group, two of three members, extendable, exponent one,
empty passphrase. The 32-byte seed is always the public sequence 0..31.
The device uses os.urandom for a 15-bit identifier and 28 bytes of digest
randomness. Its randomness is not qualified for wallet use. All three pairs
must pass checksums, matching metadata, distinct indices, digest checks
and byte equality to the same known ciphertext. Decryption runs once.
The public dictionary comes from [shamir-mnemonic 0.3.0](../drill/WORDLIST-LICENSE).

The active session polls physical buttons and does not call slot.serve,
log words or write storage. Stock firmware still has USB and MicroPython
can retain immutable objects. Clearing card indices and the LCD is best
effort. Real backup requires the [isolated workflow](../WORKFLOW.md) and
separate implementation and review. Do not adapt this code by swapping
in a wallet seed.

From the root of a prepared checkout run

```sh
python3 recovery/backup/build.py
.build-tools/recovery-env/bin/python -I -B recovery/backup/test_cards.py
.build-tools/recovery-env/bin/python -I -B recovery/backup/test_paper.py
node recovery/backup/emulate.mjs
```

The build writes to recovery/target/backup-drill and never installs anything.
Host tests compare both directions with the independent SLIP-0039 package.
The GPIO smoke test replaces the slow Feistel rounds with known answers
only in the virtual test harness. Pass `--full` to the emulator script to run all rounds. The packaged app always runs the full rounds.

# Offline 2-of-3 recovery experiment

**Public fixtures and disposable simulated Testnet wallets only. Never use real shares, wallet secrets or funds.**
This is a host test of the recovery design. The host test has no hardware access.
The separate [disposable Testnet firmware](isolated/DISPOSABLE.md) uses Trust M
randomness on the spare. It does not enroll the chip or sign transactions.

For the separate [two-card ARM emulator check](pair/), the virtual RP2040
receives only the simulated button presses for two public cards and derives
the full Testnet address itself.

The [integrated two-card recovery test](isolated/PAIR.md) runs the keyboard, derivation
and LCD code together in the RP2040 emulator.

The separate [persistent Testnet trial](isolated/PERSISTENT.md) checks QR recovery before a physical slot write. Use only with a dedicated unfunded spare.

For optional online checks, the [funding rehearsal](../host/README.md#funding-rehearsal)
connects a fresh simulated wallet to read-only Testnet discovery. Never fund it.

## Persistent Testnet emulator (macOS)

Only use valueless Testnet coins with this separate experiment. Build the
[dynamic simulator](isolated/PAYMENT_LINK.md#dynamic-payments-in-the-emulator)
and [host](../host/README.md) first. From the repository root run

```sh
demo() { recovery/.venv/bin/python -I -B recovery/testnet_wallet.py "$@"; }
demo create   # once per Mac login, refuses to overwrite
demo check    # new process, compare restart and AB, AC, BC, print address
demo discover # read-only Testnet lookup
```

Keep `~/Library/Application Support/Ikebana-Testnet/id`. It selects a random
Keychain service containing the software chip state, public address and three
individual SLIP-0039 cards. Losing the Keychain can lose all three backups.
All items share the same Mac and Python runtime. No hardware isolation or
guaranteed host memory erasure. Do not delete the directory to retry a
partial creation. Inspect the Keychain service first.

After a successful check, only the address from **this** command is intended
for optional Testnet funding. The [Testnet faucet](https://zakura.com/bonsai-testnet/#faucet)
and lookup services learn the address and your IP. Request once and compare
the faucet TXID with the confirmed candidate from `demo discover`. Use the
reported output index. A disagreement or changing tip requires a fresh check.

```sh
demo sign-test "$txid" "$index"
demo sign-test "$txid" "$index" --recover AC
```

The second run uses only the selected cards and stored address. AB and BC
also work. Each test generates a new throwaway recipient and simulates LCD
review and approval of 12,345 zatoshis plus a 10,000 fee. The simulator checks
the live input again before approval. The host verifies the signature and v7
transaction and discards them. Only a signature hash is reported. Nothing
is broadcast. The faucet sends the funding transaction. The emulator leaves it unspent.

## Bonsai usage and rotation

Use `demo usage` or `demo --second usage` to inspect reservations by key.
The regular [Bonsai profile](https://bonsai.zakura.com/) has a lifetime
budget of 2,097,152. This emulator uses the smaller 131,072-unit local
share proposed in the [draft wallet rules](https://github.com/valargroup/zips/pull/45).
It does not implement the whole draft.

For each newly enrolled wallet the Mac keeps a Testnet regular-mode ledger
in Keychain, bound to each full 40-byte public key. The CLI locks the local
wallet ID file, commits one reservation and reads it back before entering
the signing session. An unbroadcast signature, cancellation after reservation,
lost reply or failed computation still consumes that unit. A retry recomputes
and consumes another unit. A prepared migration keeps its signed packet. Two-card recovery
on this Mac shares the original count. Usage counts signing attempts, not
mined transactions.

**Older wallets without a ledger are read-only.** Discovery and output
verification remain available. Never initialize a missing counter from
transaction history. Do not clone the wallet, roll back Keychain, use older
signers, or sign from another copy. This local lock and Keychain record
cannot enforce a shared limit across machines or prevent rollback.

Use `demo rotate` only on an empty tracked emulator wallet after stopping
incoming payments. The command asks both Testnet services to check for
unspent and incoming outputs. It creates a fresh simulated chip and three
fresh cards in the same Keychain, checks restart and all pairs, then switches
the active key and keeps the old count and cards. Run `demo check` in a
new process and replace the old receiving address. Retired keys cannot
sign through this CLI. Stop sharing the old address before either type of
rotation. The CLI does not watch retired keys. Late deposits could become
inaccessible. Keep a signing allowance available for migration.

### Funded rotation on Testnet

Rebuild the Testnet host, dynamic emulator and ARM oracle together. Use a
tracked wallet with **one to five confirmed PQ outputs**. Each input costs
10,000 zatoshis and one signature. The combined balance must fit the
32-bit display and leave at least 57 zatoshis after fees. The emulator
rejects extra outputs, coinbase funds, pending spends and incoming payments.
Keep the same wallet selected throughout (use `--second` before each
command for the second wallet).

1. Run `demo prepare-migration "$txid" "$index"` with **any one** of the
   wallet's confirmed outpoints. Both Testnet services must agree on the
   complete set. The specified input comes first. The remaining inputs
   follow in ascending value order, with ties broken by outpoint.
   The wallet checks the fresh chip and all three recovery pairs. It
   reserves the full signature count before starting. Each emulator
   session reviews the same payment and signs one input. Failure consumes
   the reservations and leaves the old wallet active. Check the input
   count, total fee, replacement address, net amount and transaction ID.
   There is one output and no change. Nothing has been sent.
2. **`demo send-migration` broadcasts to public Testnet** and links both
   addresses. There is no physical approval. The host rechecks every
   input and the expiry, then records the transaction ID before sending once.
3. After mining, run `demo finish-migration` and then `demo check`.
   The old key stays active with ordinary signing suspended until both
   sources agree on the exact replacement output and an empty old address
   at the same chain tip. Only then does the new key start at zero uses.

`demo usage` shows the pending ID across restarts. Before submission,
`demo cancel-migration` releases the hold without refunding reservations.
The new cards and signed packet remain in Keychain. Cancellation cannot
revoke a signature. If a submission journal exists, never remove it or
resend. Retry only `finish-migration` to check for confirmation. An expired
or rejected transaction after submission, or a late deposit, requires
manual reconciliation.

After building the dynamic emulator, run the empty and funded rotation tests
from the repository root. They use an in-memory Keychain substitute, simulated
network responses and fictional inputs. They never send a payment.

```sh
PAYMENT_DYNAMIC=1 recovery/.venv/bin/python -I -B recovery/test_testnet_wallet.py
```

### Lost Wedgie recovery on Testnet

Use a separate drill wallet. The two simulated Wedgies have independent
Trust M slots, flash and card sets. They share one Mac, Keychain and usage
ledger. This models loss of the original signer while the host survives.
It cannot recover from a lost or rolled-back ledger. Stop using the old
signer and address before starting. A copy on another host could sign
outside this ledger.

```sh
drill() { recovery/.venv/bin/python -I -B recovery/testnet_wallet.py --loss-drill "$@"; }
drill create
drill check
# Only fund this fresh verified address with disposable Testnet coins.
drill discover
drill prepare-migration "$txid" "$index" --recover AC
```

Use AB, AC or BC. Discovery uses the tracked public identity. Preparation
reads only the selected original cards and checks their address and full
public key. It provisions a new signer and verifies its three backup pairs
before reserving the old key's uses and signing the sweep. The host
reconstructs the old seed temporarily and passes it to the ARM simulator.
The mutable seed buffer is cleared on exit. Python cannot guarantee erasure
of all copies. The recovered seed is never installed in the replacement slot.

Check the destination, amount and fee. Follow the funded rotation steps
above with `drill send-migration` (live broadcast), then `drill finish-migration`
and `drill check`. Submission and confirmation only need the prepared
packet, public records and replacement wallet. The CLI keeps old Keychain
items for the experiment. The offline lost-device test removes the old
chip and third card before signing and both remaining old cards before
submission. Never use production cards or funds.

### Developer-only public label

The optional Testnet emulator build adds one permanent, public message to a
single-input sweep. The screen shows `Ikebana | Wedgie Emulator` before
approval. Anyone can copy the label. It does not prove device provenance.
Never use this build for customers or include it in a release.

With the [dynamic emulator dependencies](isolated/PAYMENT_LINK.md) and
ordinary Testnet host installed, run from the repository root

```sh
PAYMENT_DRILL=1 PAYMENT_LINK=1 PAYMENT_DYNAMIC=1 PAYMENT_LABEL=1 bash recovery/isolated/build.sh
PAYMENT_LABEL=1 recovery/.venv/bin/python -I -B recovery/test_testnet_wallet.py TrackedWallet.test_label_drill
label_demo() { recovery/.venv/bin/python -I -B recovery/testnet_wallet.py --label-drill "$@"; }
```

The test uses fictional inputs and never broadcasts. The label tools and
firmware live separately in `recovery/target/label-tools` and
`recovery/target/payment-label`. Ordinary builds omit the `dev-label`
feature and reject tagged requests. Keep this feature off in release builds.

For a live developer trial, use `label_demo create` once and `label_demo check`
before faucet funding. Alternatively add `--loss-drill` before each command
to select that disposable wallet. Follow the funded rotation procedure with
`label_demo`, keeping the same flags through confirmation. Only
`send-migration` broadcasts. Check the new wallet with `verify-output TXID 1`.

The fixed 25-byte payload uses a minimal push in a zero-value legacy
`OP_RETURN` output. It adds 36 bytes. [ZIP 248](https://zips.z.cash/zip-0248)
numbers this output 0 and the Bonsai payment 1. The PCZT, signature and
transaction ID bind the exact label. Regenerate the independent test vectors
with `python3 review/vectors.py --dev-label`.

[Confirmed example on ZecBlock](https://testnet.zecblock.com/tx/0008b7853e29ecd4409282fcd08fa34c7ddd1cc12b154f42e253a8cca067e19c)
in block 4,811,342. Inputs / Outputs shows “No address” for output 0.
Open Raw → Decoded JSON and find `OP_RETURN`. The following hex bytes
decode to the public label. Output 1 received 0.1248 TAZ.

## Two-wallet Testnet transfer

Use the persistent emulator setup above. Rebuild both the host and the
`arm_oracle` example after changes. The recipient has its own random Keychain
service and an ID in the first wallet's `recipient/` subdirectory. Both
wallets rely on the same Mac. Create the second wallet only once.

```sh
demo --second create
demo --second check
demo check
demo discover
```

**Only run `demo send-to-second "$txid" "$index"` to authorize a real public
Testnet broadcast.** Use the first wallet's confirmed input. Both wallets
must pass recovery checks. The emulator simulates approval, sends 12,345
zatoshis to the second wallet and returns change to the first wallet after
a 10,000-zatoshi fee. At least 57 zatoshis of change are required.
There is no physical prompt. The first and second addresses become publicly
linked. The verifier checks the signature and final transaction before
passing it to the host in memory.

The file `<funding-txid>-<index>.txid` in the first wallet directory records
the outgoing ID before submission. Do not delete it or resend on timeout.
Use that outgoing ID for the following read-only checks after mining.

```sh
demo --second verify-output "$outgoing" 0
demo verify-output "$outgoing" 1
```

Check for the same block hash and height. Each command requires agreement
from both Testnet sources. An absent output can also mean pending or spent.

## Sign a synthetic Testnet payment

The [offline payment demo](payment/README.md) exercises a restarted signer
and a two-card recovery. It signs and independently verifies two fixed v7
payments in memory. The inputs are fictitious and nothing can be submitted.

## Simulate a lost Wedgie

Run the [replacement demo](replacement_demo.py) as part of the offline checks below.
To repeat just this experiment after setup and the first build, run
`.venv/bin/python -I -B replacement_demo.py` from this directory.

The first simulated signer enrolls a disposable wallet, verifies its backup,
restarts and exits. A second process enrolls its own wallet. For each recovery
the test harness supplies two original cards in the demo QR format and the
expected public identity. All three pairs in both orders must reproduce the
full public key and Testnet address. The demo rejects a damaged card, a lone
card, a duplicate, a wrong address and a wrong public key.

After each attempt the replacement app restarts with its simulated Trust M
and flash. Its own wallet, slot contents, policy and saved record must be
unchanged. Only address fingerprints and status are printed. The harness
holds all three disposable cards in memory and Python cannot guarantee erasure.
There is no hardware access, signing or broadcast in this demo.

## What is backed up

The test splits the 32-byte **wallet seed** at the input to ZIP 333.
The current device demo instead stores 64 bytes in Trust M and obtains a
32-byte wallet seed through a labeled PRF. These are different layers.
Writing the restored seed to slot 8 as a new PRF input would change the
wallet. The device provisioning and restore design remains open.

The test uses one required SLIP-0039 group with a member threshold of two
and three members, extendable shares, iteration exponent 1 and an empty
passphrase. Each run creates three fresh 33-word shares in process memory.
The harness accepts no user shares and neither prints nor saves them.
It reconstructs the public fixture in Python memory. Python does not guarantee
secure erasure. Only the published seed is allowed through the fixture test’s local pipe to
the Rust checker. This architecture is unsuitable for real secret handling.

## Reproduce

One-time setup from this directory requires Python 3, stable Rust and access
to the package registries unless dependencies are already cached.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --require-hashes --only-binary=:all: -r requirements.txt
rustup run stable cargo fetch --locked
```

Disconnect networking if desired. Run from this directory with

```sh
PYTHON=.venv/bin/python ./check.sh
```

The test starts a new checker for the original seed and each recovery.
AB, AC and BC must match in both orders. Each run uses the device's
Testnet account 0, external scope 0, index 0, regular mode derivation.
The checker compares the full 40-byte public key and 33-byte receiver
against the [ZIP 333 public vector](https://github.com/zcash/zcash-test-vectors/blob/6a879331667069e13b206aef42d8713fc9011ecf/test-vectors/json/zip_0333.json),
then encodes and decodes the full Testnet address with the existing host codec.
The Python test compares that address against the original wallet's address.

## Two simulated devices

The same check script runs [test_devices.py](test_devices.py) with the
signer's actual slot and key modules. Two independent, memory-only Trust M
models implement the commands for DATA[8]. The random response uses the
host OS. The 32-byte derivation models the first block of
[TLS 1.2 P_SHA256](https://www.rfc-editor.org/rfc/rfc5246#section-5).
The [test library](examples/demo_devices.rs) calls the existing Rust
Testnet derivation, address codec and unsigned request checker in process.
It is separate from the fixture-only CLI and the browser drill.

The harness generates disposable demo wallets and splits each derived
32-byte seed into three 33-word shares. It drops the first device before
creating the replacement. It reconstructs both identities from every
ordered pair, checks the old-to-new unsigned sweep and reboots the
replacement with its own slot intact. Only short public address hashes
are logged. Neither backup words nor seeds are written to disk by the test.

This models the chip command boundary, not physical entropy, chip access
control or secure memory. Test-only code creates the shares in host RAM.
The production signer has no backup export. Never supply real wallet data.

## Unsigned migration rehearsal

The [offline checker](src/migration.rs) derives a separate, deliberately
public destination from a second fixed seed. Each ordered pair of cards must
reproduce the same original address, replacement address and unsigned v7
signing digest as the baseline. One synthetic 100,000-zatoshi input pays
90,000 to the replacement and 10,000 in fees, with zero change. Tests reject
the original destination, a substituted recipient or outpoint, retained
change and insufficient value. Both addresses are public. Never fund them.

This checks one unsigned request only. It uses a synthetic fingerprint,
outpoint and chain tip. It does not discover balances, verify a replacement
backup, track signature use, sign, broadcast or confirm transfers.

## Recovery failures

Single shares, duplicate shares, mixed backup sets, missing words and
checksum errors must fail. A wrong passphrase may reconstruct a different
seed. The identity check must catch this before accepting a restoration.
A future device needs an independently retained public identity and the exact
derivation profile for that comparison. The prototype uses the known fixture.

References include [SLIP-0039](https://github.com/satoshilabs/slips/blob/master/slip-0039.md),
[the Python reference implementation](https://pypi.org/project/shamir-mnemonic/0.3.0/)
and [the test script](check.sh).

See the [proposed on-device workflow](WORKFLOW.md). The check script also tests keypad coverage using the public dictionary.

[Ikebana Drill](drill/README.md) is the separate on-device keyboard exercise with 66 public prompts.

[Ikebana Backup](backup/README.md) generates and checks three fresh cards
on a Wedgie using only the fixed public fixture. It is separate from the
two-device software simulation and never accesses wallet keys.

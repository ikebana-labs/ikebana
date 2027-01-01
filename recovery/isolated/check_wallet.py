"""Offline ARM rehearsal CLI and shared Testnet emulator runner. No production keys."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import sys

from shamir_mnemonic import combine_mnemonics

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from test_devices import Device, key, restore


def require(ok):
    if not ok:
        raise RuntimeError("Disposable wallet rehearsal failed")


def identity_bytes(seed, public):
    # Only this test pipe crosses into the emulator. The USB request stays public.
    fingerprint = hashlib.blake2b(digest_size=32, person=b"Zcash_HD_Seed_FP")
    fingerprint.update(bytes([len(seed)]))
    fingerprint.update(seed)
    return public + fingerprint.digest()


def arm_sweep(seed, public, recipient, amount, mode, outpoint, records):
    count = len(records)
    require(2 <= count <= 5 and mode in ("payment", "verified"))
    identity = identity_bytes(seed, public)
    payload = bytearray(identity + b"".join(records))
    payload.extend(seed)
    signatures = []
    try:
        for i in range(count):
            result = subprocess.run(
                ["node", HERE / "check_payment.mjs", mode, recipient, str(amount),
                 *outpoint, "--batch", str(count), str(i)],
                env=dict(os.environ, PAYMENT_LINK="1", PAYMENT_DRILL="1", PAYMENT_DYNAMIC="1"),
                input=payload, stdout=subprocess.PIPE, check=True, timeout=900)
            require(b"PASS, SRAM cleared, flash unchanged USB CDC" in result.stdout)
            sig, = [line[5:] for line in result.stdout.splitlines() if line.startswith(b"Part ")]
            require(len(sig) == 2 * 7812)
            signatures.append(bytes.fromhex(sig.decode()))
    finally:
        key.wipe(payload)
    return subprocess.run(
        [HERE.parent / "payment/target/release/examples/arm_oracle", "transfer", "0",
         recipient, str(amount), "batch", str(count), "0"],
        input=identity + b"".join(r[:76] for r in records) + b"".join(signatures),
        stdout=subprocess.PIPE, check=True).stdout


DEV_LABEL = b"Ikebana | Wedgie Emulator"
DEV_OUTPUT = bytes(8) + bytes([2 + len(DEV_LABEL), 0x6a, len(DEV_LABEL)]) + DEV_LABEL


def arm(seed, public, recipient, amount, mode, outpoint=(), value=100000, transfer=False, *, label=False):
    require(not label or (transfer and amount + 10000 == value))
    payload = bytearray(identity_bytes(seed, public))
    payload.extend(seed)
    size = 8000 if amount + 10000 == value else 8042
    flag = "--sweep" if size == 8000 else "--transfer"
    if label:
        size += len(DEV_OUTPUT)
    try:
        result = subprocess.run(
            ["node", HERE / "check_payment.mjs", mode, recipient, str(amount), *outpoint,
             flag if transfer else "--disposable"],
            env=dict(os.environ, PAYMENT_LINK="1", PAYMENT_DRILL="1", PAYMENT_DYNAMIC="1",
                     PAYMENT_LABEL="1" if label else "0"),
            input=payload, stdout=subprocess.PIPE, check=True, timeout=900)
    finally:
        key.wipe(payload)
    require(b"PASS, SRAM cleared, flash unchanged USB CDC" in result.stdout)
    hashes = [line.split()[-1] for line in result.stdout.splitlines()
              if line.startswith(b"Signature hash ")]
    if mode not in ("payment", "verified"):
        require(not hashes)
        return
    require(len(hashes) == 1 and len(hashes[0]) == 64)
    require(f"Verified 7812 signature bytes and {size} v7 bytes".encode() in result.stdout)
    if transfer:
        require(mode == "verified" or (mode == "payment" and flag == "--sweep"))
        packet, = [line[9:] for line in result.stdout.splitlines() if line.startswith(b"Transfer ")]
        require(len(packet) == 2 * (32 + size))
        packet = bytes.fromhex(packet.decode())
        if label:
            require(packet[32 + 41:].startswith(b"\x00\x01" + DEV_OUTPUT + b"\x01"))
        return packet
    return hashes[0]


def run(recipient, amount):
    original = Device()
    owner, cards = original.boot(enroll=True)
    if recipient is None:
        recipient = Device().boot(enroll=True)[0][1]
    require(owner[1] != recipient)
    restarted = Device()
    restarted.chip, restarted.flash = original.chip, original.flash
    del original
    require(restarted.boot() == (owner, None))

    def sign(seed, enrolled):
        require(enrolled == owner[0])
        for mode in ("cancelAmounts", "wrongOwner", "wrongSeed"):
            arm(seed, enrolled, recipient, amount, mode)
            print(mode, "rejected", flush=True)
        return arm(seed, enrolled, recipient, amount, "payment")

    first = restarted._session(False, sign)
    require(first and restarted.chip.writes == 1 and restarted.boot() == (owner, None))
    del restarted
    print("Restarted ARM signer verified. Checking all card pairs.", flush=True)
    for i, j in ((0, 1), (0, 2), (1, 2)):
        require(restore(cards, i, j) == owner)
    seed = bytearray(combine_mnemonics([cards[0], cards[2]]))
    del cards
    try:
        require(arm(seed, owner[0], recipient, amount, "payment") == first)
    finally:
        key.wipe(seed)
    print("All pairs matched. A+C reproduced the verified ARM signature. No broadcast.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--recipient", help="Bonsai Testnet address (default: fresh demo wallet)")
    parser.add_argument("--amount", type=int, default=12345, help="zatoshis to send")
    args = parser.parse_args()
    run(args.recipient, args.amount)

"""macOS Testnet emulator only. Only send-to-second and send-migration broadcast. No hardware or key export."""
import argparse
import ctypes as c
from contextlib import ExitStack
import fcntl
import hashlib
import json
import re
from pathlib import Path
import secrets
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from shamir_mnemonic import MnemonicError, combine_mnemonics
from test_devices import Device, key, restore

HOME = Path.home() / "Library/Application Support/Ikebana-Testnet"
# Regular Bonsai, one local signing copy (1/16 of the lifetime budget).
LIMIT = (1 << 21) // 16
LEDGER = "testnet-regular-v1"
HOST = ROOT.parent / "host/target/debug/bonsai-host"
LABEL_HOST = ROOT / "target/label-tools/debug/bonsai-host"


def require(ok):
    if not ok:
        raise RuntimeError("Testnet wallet check failed")


def item(name, data=None, *, update=False):
    # Keys and cards are create-only. Only the signing ledger can change.
    sec = c.CDLL("/System/Library/Frameworks/Security.framework/Security")
    token = (HOME / "id").read_text()
    require(re.fullmatch("[0-9a-f]{32}", token))
    service = ("Ikebana Testnet " + token).encode()
    args = (None, len(service), service, len(name), name.encode())
    if update:
        require(name == LEDGER and data)
        ref = c.c_void_p()
        status = sec.SecKeychainFindGenericPassword(*args, None, None, c.byref(ref))
        if not status:
            try:
                status = sec.SecKeychainItemModifyAttributesAndData(ref, None, len(data), data)
            finally:
                c.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation").CFRelease(ref)
    elif data is not None:
        status = sec.SecKeychainAddGenericPassword(*args, len(data), data, None)
    else:
        size, buf = c.c_uint32(), c.c_void_p()
        status = sec.SecKeychainFindGenericPassword(*args, c.byref(size), c.byref(buf), None)
        if not status:
            try:
                return c.string_at(buf, size.value)
            finally:
                sec.SecKeychainItemFreeContent(None, buf)
    if status == -25300 and name == LEDGER and data is None:
        return None
    if status:
        raise RuntimeError(f"Testnet Keychain operation failed ({status})")


def create():
    HOME.mkdir(mode=0o700, exist_ok=False)
    (HOME / "id").write_text(secrets.token_hex(16))
    with lock():
        enroll([])
    print("Created. Run check in a new process before funding.")


def lock():
    handle = (HOME / "id").open("rb")
    fcntl.flock(handle, fcntl.LOCK_EX)
    return handle


def load():
    raw = item(LEDGER)
    if raw is None:
        return [], None
    rows = json.loads(raw)
    pending = None
    if isinstance(rows, dict):
        pending = rows["migration"]
        rows = rows["rows"]
        count = pending.get("count", 1)
        require(type(count) is int and 1 <= count <= 5)
        require(re.fullmatch("[0-9a-f]{32}/", pending["prefix"])
                and re.fullmatch("[0-9a-f]{80}", pending["public"])
                and re.fullmatch("[0-9a-f]{64}", pending["id"])
                and re.fullmatch("[0-9a-f]{64}", pending["digest"])
                and re.fullmatch("[0-9a-f]{64}", pending["txid"])
                and re.fullmatch("[0-9]{1,10}", pending["index"])
                and int(pending["index"]) <= 0x7fffffff
                and type(pending["value"]) is int and 10000 * count + 57 <= pending["value"] <= 0xffffffff)
    require(isinstance(rows, list) and rows)
    for i, (prefix, public, used) in enumerate(rows):
        require((prefix == "" if i == 0 else re.fullmatch("[0-9a-f]{32}/", prefix))
                and re.fullmatch("[0-9a-f]{80}", public)
                and type(used) is int and 0 <= used <= LIMIT)
    require(len({row[1] for row in rows}) == len(rows))
    if pending:
        require(all(pending["public"] != row[1] and pending["prefix"] != row[0] for row in rows))
    return rows, pending


def ledger():
    return load()[0]


def save(rows, *, update, pending=None):
    data = {"rows": rows, "migration": pending} if pending else rows
    item(LEDGER, json.dumps(data).encode(), update=update)
    require(load() == (rows, pending))


def reserve(public, count=1):
    # Caller holds the wallet lock through signing, including two-card restores.
    rows, pending = load()
    require(not pending)
    if not rows or rows[-1][1] != public.hex():
        raise RuntimeError("Unknown usage or retired key. Signing blocked.")
    require(type(count) is int and 1 <= count <= 5)
    if rows[-1][2] + count > LIMIT:
        raise RuntimeError("Signing allowance exhausted")
    rows[-1][2] += count
    save(rows, update=True)
    return rows


def provision(rows):
    prefix = secrets.token_hex(16) + "/" if rows else ""
    device = Device()
    owner, cards = device.boot(enroll=True)
    require(key.sealed(device.chip.meta) and device.chip.writes == 1)
    for name, card in zip("ABC", cards, strict=True):
        item(prefix + name, card.encode())
    item(prefix + "chip", json.dumps([device.chip.slot.hex(),
         {k: v.hex() for k, v in device.chip.meta.items()}, device.flash]).encode())
    item(prefix + "address", owner[1].encode())
    require(boot(prefix)[1] == recover(prefix) == owner)
    require(all(row[1] != owner[0].hex() for row in rows))
    return prefix, owner


def enroll(rows):
    prefix, owner = provision(rows)
    save(rows + [[prefix, owner[0].hex(), 0]], update=bool(rows))
    return owner


def rotate(wallet):
    rows, pending = load()
    require(not pending)
    require(rows and rows[-1][1] == wallet[0].hex())
    report = subprocess.check_output(
        [HOST, "check-empty", wallet[0].hex(), wallet[1]], text=True)
    if report.splitlines()[-1:] != ["No confirmed or pending outputs reported."]:
        raise RuntimeError("Move all outputs and wait for confirmation before rotation")
    return enroll(rows)


def recover(prefix=""):
    cards = [item(prefix + name).decode() for name in "ABC"]
    owner = restore(cards, 0, 1)
    require(restore(cards, 0, 2) == restore(cards, 1, 2) == owner)
    require(owner[1].encode() == item(prefix + "address"))
    return owner


def boot(prefix=""):
    device = Device()
    slot, meta, device.flash = json.loads(item(prefix + "chip"))
    device.chip.slot = bytes.fromhex(slot)
    device.chip.meta = {int(k): bytes.fromhex(v) for k, v in meta.items()}
    device.chip.writes = 1
    require(len(device.chip.slot) == 64 and key.sealed(device.chip.meta))
    require(device.flash["demo-key"]["state"] == "verified")
    wallet, cards = device.boot()
    require(cards is None and wallet[1].encode() == item(prefix + "address"))
    return device, wallet


def input_records(wallet, txid, index, *, transfer, sweep=False):
    require(re.fullmatch("[0-9a-f]{64}", txid) and re.fullmatch("[0-9]{1,10}", index))
    journal = HOME / f"{txid}-{int(index)}.txid"
    if transfer and journal.exists():
        sys.exit("Submission already recorded. Check " + str(journal))
    report = subprocess.check_output(
        [HOST, "sweep-input" if sweep else "snapshot", txid, index, wallet[0].hex()], text=True)
    records = [bytes.fromhex(line) for line in report.splitlines()]
    require(1 <= len(records) <= (5 if sweep else 1))
    require(len({r[:36] for r in records}) == len(records))
    for r in records:
        require(len(r) == 144 and r[40:76] == records[0][40:76] and r[112:] == records[0][112:])
        if transfer:
            path = HOME / f"{r[:32][::-1].hex()}-{int.from_bytes(r[32:36], 'little')}.txid"
            require(not path.exists())
    require(records[0][:32][::-1].hex() == txid and int.from_bytes(records[0][32:36], "little") == int(index))
    return records, journal


def packet_size(count):
    if HOST == LABEL_HOST:
        from isolated.check_wallet import DEV_OUTPUT
        require(count == 1)
        return 8032 + len(DEV_OUTPUT)
    return 8032 + 7903 * (count - 1)


def prepare_migration(session, wallet, rows, txid, index):
    from isolated.check_wallet import arm, arm_sweep
    require(rows[-1][2] < LIMIT and rows[-1][1] == wallet[0].hex())
    records, _ = input_records(wallet, txid, index, transfer=True, sweep=True)
    count = len(records)
    if HOST == LABEL_HOST:
        require(count == 1)
        from isolated.check_wallet import DEV_LABEL
        print("Public Testnet OP_RETURN:", DEV_LABEL.decode(), flush=True)
    value = sum(int.from_bytes(r[36:40], "little") for r in records)
    fee = 10000 * count
    require(fee + 57 <= value <= 0xffffffff and rows[-1][2] + count <= LIMIT)
    prefix, new = provision(rows)

    def sign(seed, public):
        require(public == wallet[0])
        if count > 1:
            return arm_sweep(seed, public, new[1], value - fee, "verified", (txid, index), records)
        options = {"label": True} if HOST == LABEL_HOST else {}
        return arm(seed, public, new[1], value - fee, "verified", (txid, index), value, transfer=True, **options)

    rows = reserve(wallet[0], count)
    packet = session(sign)
    require(boot(prefix)[1] == new)
    require(len(packet) == packet_size(count) and any(packet[:32]))
    # Store at most one input per Keychain item.
    for i in range(count):
        chunk = packet if count == 1 else packet[i * 8032:(i + 1) * 8032]
        name = prefix + ("sweep" if i == 0 else f"sweep{i}")
        item(name, chunk)
        require(item(name) == chunk)
    pending = dict(count=count, prefix=prefix, public=new[0].hex(), txid=txid, index=index, value=value,
                   id=packet[:32][::-1].hex(), digest=hashlib.sha256(packet).hexdigest())
    if HOST == LABEL_HOST:
        pending["label"] = True
    save(rows, update=True, pending=pending)
    print("Prepared", pending["id"], "Inputs", count, "Send", value - fee, "to", new[1], "Fee", fee, "No broadcast.")


def resume_migration(command, rows, pending):
    require(pending)
    if pending.get("label", False) is not (HOST == LABEL_HOST):
        raise RuntimeError("Use the same developer label setting as preparation")
    txid, index, prefix = pending["txid"], pending["index"], pending["prefix"]
    journal = HOME / f"{txid}-{int(index)}.txid"
    if command != "finish-migration" and journal.exists():
        raise RuntimeError("Submission recorded. Check confirmation with finish-migration.")
    if command == "cancel-migration":
        return save(rows, update=True)
    new = boot(prefix)[1]
    require(new == recover(prefix) and new[0].hex() == pending["public"])
    old = rows[-1][1]
    count = pending.get("count", 1)
    if command == "send-migration":
        packet = item(prefix + "sweep") + b"".join(item(prefix + f"sweep{i}") for i in range(1, count))
        require(len(packet) == packet_size(count) and packet[:32][::-1].hex() == pending["id"]
                and hashlib.sha256(packet).hexdigest() == pending["digest"])
        subprocess.run([HOST, "submit-sweep", txid, index, old, new[1], journal],
                       input=packet, check=True)
    if not journal.is_file() or journal.read_text().strip() != pending["id"]:
        raise RuntimeError("Missing or mismatched migration journal. Activation blocked.")
    if command == "finish-migration":
        report = subprocess.check_output([HOST, "migration-receipt", pending["id"],
                                          pending["public"], old, str(pending["value"] - 10000 * count)], text=True)
        require(re.fullmatch(r"Confirmed [1-9][0-9]* [a-f0-9]{64}\n?", report))
        save(rows + [[prefix, pending["public"], 0]], update=True)
        print("Migration confirmed. New Testnet address", new[1])


def sign_test(wallet, txid, index, session, *, transfer=False):
    from isolated.check_wallet import arm
    records, journal = input_records(wallet, txid, index, transfer=transfer)
    value = int.from_bytes(records[0][36:40], "little")
    if transfer:
        rows = ledger()
        require(rows and recover(rows[-1][0]) == wallet and value >= 22345 + 57)
        recipient = subprocess.check_output(
            [sys.executable, "-I", "-B", __file__, "--second", "check"], text=True
        ).splitlines()[-1]
        require(re.fullmatch("tutest1[a-z0-9]{88}", recipient))
    else:
        recipient = Device().boot(enroll=True)[0][1]
    require(recipient != wallet[1])

    def sign(seed, public):
        require(public == wallet[0])
        return arm(seed, public, recipient, 12345, "verified", (txid, index), value, transfer=transfer)

    reserve(wallet[0])
    result = session(sign)
    require(result)
    if transfer:
        print("Verified Testnet v7. SRAM cleared. Submitting to Testnet.", flush=True)
        subprocess.run([HOST, "submit-test", txid, index, wallet[0].hex(), recipient, journal],
                       input=result, check=True)
        require(journal.read_text().strip() == result[:32][::-1].hex())
        return
    print("Verified Testnet v7 in RP2040 emulator. SRAM cleared. No broadcast.")
    print("Input", value, "Send", 12345, "Fee", 10000, "Change", value - 22345)
    print("Signature SHA-256", result.decode())


RESUME = ("send-migration", "finish-migration", "cancel-migration")


def main():
    global HOME, HOST
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--label-drill", action="store_true",
                        help="developer Testnet wallet only. Publish a permanent emulator label on migration")
    parser.add_argument("--loss-drill", action="store_true", help="separate Testnet wallet for replacement trials")
    parser.add_argument("--second", action="store_true", help="use the recipient wallet")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("create", "check", "discover", "usage", "rotate", *RESUME):
        commands.add_parser(name)
    sign = commands.add_parser("sign-test")
    sign.add_argument("txid")
    sign.add_argument("index")
    sign.add_argument("--recover", choices=["AB", "AC", "BC"])
    verify = commands.add_parser("verify-output")
    verify.add_argument("txid")
    verify.add_argument("index")
    for name in ("send-to-second", "prepare-migration"):
        send = commands.add_parser(name)
        send.add_argument("txid")
        send.add_argument("index")
        if name == "prepare-migration":
            send.add_argument("--recover", choices=["AB", "AC", "BC"],
                              help="recover the lost signer from only these two cards and the local ledger")
    args = parser.parse_args()
    if args.label_drill:
        if args.second or args.command not in (
                "create", "check", "usage", "discover", "prepare-migration", "verify-output", *RESUME):
            parser.error("The developer label requires its own isolated Testnet drill")
        if not args.loss_drill:
            HOME = HOME.with_name("Ikebana-Label-Drill")
        HOST = LABEL_HOST
        require(HOST.is_file())
    if args.loss_drill:
        HOME = HOME.with_name("Ikebana-Loss-Drill")
    if args.second and args.command == "send-to-second":
        parser.error("Only the first wallet can send to the second")
    with ExitStack() as locks:
        if args.second:
            # A local transfer holds the sender lock while checking its recipient.
            if args.command in ("rotate", "prepare-migration", *RESUME):
                locks.enter_context(lock())
            HOME = HOME / "recipient"
        if args.command == "create":
            return create()
        locks.enter_context(lock())
        execute(args)


def execute(args):
    rows, pending = load()
    prefix = rows[-1][0] if rows else ""
    if args.command == "usage":
        if not rows:
            sys.exit("Unknown signing history. Read-only wallet.")
        for i, (_, public, used) in enumerate(rows):
            state = "active" if i == len(rows) - 1 else "retired"
            print(state, public[:16], used, "reserved,", LIMIT - used, "unused")
        if pending:
            print("Pending migration", pending["id"])
        return
    if pending and args.command not in (*RESUME, "discover", "verify-output"):
        sys.exit("Migration pending. Check usage before continuing.")
    if not rows and args.command in ("sign-test", "send-to-second", "rotate", "prepare-migration", *RESUME):
        sys.exit("Unknown signing history. Read-only wallet.")
    # A submitted sweep must remain resumable without the lost chip or its cards.
    if args.command in RESUME:
        return resume_migration(args.command, rows, pending)
    if args.command in ("sign-test", "prepare-migration") and getattr(args, "recover", None):
        require(args.recover in ("AB", "AC", "BC"))
        cards = [item(prefix + name).decode() for name in args.recover]
        try:
            wallet = restore(cards, 0, 1)
        except MnemonicError:
            # The library error may include a share prefix.
            raise RuntimeError("Invalid recovery pair") from None
        require(wallet[1].encode() == item(prefix + "address") and wallet[0].hex() == rows[-1][1])

        def recovered(sign):
            seed = bytearray(combine_mnemonics(cards))
            try:
                return sign(seed, wallet[0])
            finally:
                key.wipe(seed)

        if args.command == "prepare-migration":
            return prepare_migration(recovered, wallet, rows, args.txid, args.index)
        return sign_test(wallet, args.txid, args.index, recovered)
    if rows and args.command == "discover":
        # The host checks the stored address against the ledger's public key.
        return subprocess.run([HOST, "discover", rows[-1][1], item(prefix + "address").decode(),
                               "12345"], check=True)
    device, wallet = boot(prefix)
    require(not rows or rows[-1][1] == wallet[0].hex())
    if args.command == "prepare-migration":
        require(recover(prefix) == wallet)
        return prepare_migration(lambda sign: device._session(False, sign), wallet, rows, args.txid, args.index)
    if args.command == "rotate":
        print("New Testnet address", rotate(wallet)[1])
    elif args.command == "check":
        require(recover(prefix) == wallet)
        if not rows or rows[-1][2] == LIMIT:
            sys.exit("Recovery verified. No known remaining allowance. Do not fund.")
        print("Restart and all three recovery pairs verified.")
        print(wallet[1])
    elif args.command == "verify-output":
        subprocess.run([HOST, "verify", args.txid, args.index, wallet[0].hex()], check=True)
    elif args.command in ("sign-test", "send-to-second"):
        sign_test(wallet, args.txid, args.index, lambda sign: device._session(False, sign),
                  transfer=args.command == "send-to-second")
        require(device.boot() == (wallet, None))
    else:
        subprocess.run([HOST, "discover", wallet[0].hex(), wallet[1], "12345"], check=True)


if __name__ == "__main__":
    try:
        main()
    except FileExistsError:
        sys.exit("Wallet directory already exists. Refusing to overwrite it.")
    except subprocess.CalledProcessError:
        if "send-to-second" in sys.argv or "send-migration" in sys.argv:
            sys.exit("Operation failed. Check for a recorded TXID before retrying.")
        sys.exit("Testnet check failed.")

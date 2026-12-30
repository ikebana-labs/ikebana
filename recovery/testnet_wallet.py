"""macOS Testnet emulator only. Only send-to-second broadcasts. No hardware or key export."""
import argparse
import ctypes as c
import json
import re
from pathlib import Path
import secrets
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from shamir_mnemonic import combine_mnemonics
from test_devices import Device, key, restore

HOME = Path.home() / "Library/Application Support/Ikebana-Testnet"
HOST = ROOT.parent / "host/target/debug/bonsai-host"


def require(ok):
    if not ok:
        raise RuntimeError("Testnet wallet check failed")


def item(name, data=None):
    # Only this emulator's randomly named, create-only Keychain items.
    sec = c.CDLL("/System/Library/Frameworks/Security.framework/Security")
    token = (HOME / "id").read_text()
    require(re.fullmatch("[0-9a-f]{32}", token))
    service = ("Ikebana Testnet " + token).encode()
    args = (None, len(service), service, len(name), name.encode())
    if data is not None:
        status = sec.SecKeychainAddGenericPassword(*args, len(data), data, None)
    else:
        size, buf = c.c_uint32(), c.c_void_p()
        status = sec.SecKeychainFindGenericPassword(*args, c.byref(size), c.byref(buf), None)
        if not status:
            try:
                return c.string_at(buf, size.value)
            finally:
                sec.SecKeychainItemFreeContent(None, buf)
    if status:
        raise RuntimeError(f"Testnet Keychain operation failed ({status})")


def create():
    HOME.mkdir(mode=0o700, exist_ok=False)
    (HOME / "id").write_text(secrets.token_hex(16))
    device = Device()
    owner, cards = device.boot(enroll=True)
    require(key.sealed(device.chip.meta) and device.chip.writes == 1)
    for name, card in zip("ABC", cards, strict=True):
        item(name, card.encode())
    item("chip", json.dumps([device.chip.slot.hex(),
         {k: v.hex() for k, v in device.chip.meta.items()}, device.flash]).encode())
    item("address", owner[1].encode())
    print("Created. Run check in a new process before funding.")


def recover():
    cards = [item(name).decode() for name in "ABC"]
    owner = restore(cards, 0, 1)
    require(restore(cards, 0, 2) == restore(cards, 1, 2) == owner)
    require(owner[1].encode() == item("address"))
    return owner


def boot():
    device = Device()
    slot, meta, device.flash = json.loads(item("chip"))
    device.chip.slot = bytes.fromhex(slot)
    device.chip.meta = {int(k): bytes.fromhex(v) for k, v in meta.items()}
    device.chip.writes = 1
    require(len(device.chip.slot) == 64 and key.sealed(device.chip.meta))
    require(device.flash["demo-key"]["state"] == "verified")
    wallet, cards = device.boot()
    require(cards is None and wallet[1].encode() == item("address"))
    return device, wallet


def sign_test(wallet, txid, index, session, *, transfer=False):
    from isolated.check_wallet import arm
    require(re.fullmatch("[0-9a-f]{64}", txid) and re.fullmatch("[0-9]{1,10}", index))
    if transfer:
        journal = HOME / f"{txid}-{int(index)}.txid"
        if journal.exists():
            sys.exit("Submission already recorded. Check " + str(journal))
    record = bytes.fromhex(subprocess.check_output(
        [HOST, "snapshot", txid, index, wallet[0].hex()], text=True).strip())
    require(len(record) == 144 and record[:32][::-1].hex() == txid)
    require(int.from_bytes(record[32:36], "little") == int(index))
    value = int.from_bytes(record[36:40], "little")
    if transfer:
        require(recover() == wallet and value >= 22345 + 57)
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


def main():
    global HOME
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--second", action="store_true", help="use the recipient wallet")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("create", "check", "discover"):
        commands.add_parser(name)
    sign = commands.add_parser("sign-test")
    sign.add_argument("txid")
    sign.add_argument("index")
    sign.add_argument("--recover", choices=["AB", "AC", "BC"])
    verify = commands.add_parser("verify-output")
    verify.add_argument("txid")
    verify.add_argument("index")
    send = commands.add_parser("send-to-second")
    send.add_argument("txid")
    send.add_argument("index")
    args = parser.parse_args()
    if args.second and args.command == "send-to-second":
        parser.error("Only the first wallet can send to the second")
    if args.second:
        HOME = HOME / "recipient"
    if args.command == "create":
        return create()
    if args.command == "sign-test" and args.recover:
        cards = [item(name).decode() for name in args.recover]
        wallet = restore(cards, 0, 1)
        require(wallet[1].encode() == item("address"))

        def recovered(sign):
            seed = bytearray(combine_mnemonics(cards))
            try:
                return sign(seed, wallet[0])
            finally:
                key.wipe(seed)

        return sign_test(wallet, args.txid, args.index, recovered)
    device, wallet = boot()
    if args.command == "check":
        require(recover() == wallet)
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
        if "send-to-second" in sys.argv:
            sys.exit("Operation failed. Check for a recorded TXID before retrying.")
        sys.exit("Testnet check failed.")

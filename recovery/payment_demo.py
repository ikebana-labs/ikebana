"""Offline synthetic Testnet payments. No real input, secret file, USB or RPC."""
import argparse
import ctypes as c
from copy import deepcopy
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from shamir_mnemonic import combine_mnemonics
from test_devices import Device, Public, Seed, key, libname, restore

Review = c.CFUNCTYPE(c.c_ubyte, c.c_void_p, c.c_size_t)
demo = c.CDLL(str(ROOT / "payment/target/release" /
                  libname.replace("demo_devices", "ikebana_payment_demo")))
demo.demo_payment.argtypes = [Seed, Public, Public, c.c_ubyte, Review]
demo.demo_payment.restype = c.c_size_t


def require(ok):
    if not ok:
        raise RuntimeError("Payment demo check failed")


def payment(seed, owner, destination, case, decision):
    # The simulated screen must match the independently recorded recipient
    # and amounts before even a scripted approval is accepted.
    amount, change = [(90000, 0), (50000, 40000)][case]
    expected = (f"Testnet v7\n{destination[1]}\nInput 100000\nSend {amount}\n"
                f"Fee 10000\nChange {change}\nExpiry 4800020").encode("ascii")
    seen = []
    approved = False

    @Review
    def screen(ptr, length):
        nonlocal approved
        try:
            if seen or length != len(expected) or c.string_at(ptr, length) != expected:
                return 0
            seen.append(True)
            if decision == "interactive":
                print("\nSynthetic payment · zatoshis · never fund")
                print(expected.decode("ascii"))
                if input("Type APPROVE to sign locally, or Enter to cancel > ") == "APPROVE":
                    approved = True
                    return 1
                return 0
            if decision == "display-error":
                raise OSError
            return int(decision == "approve")
        except BaseException:
            return 0

    try:
        size = demo.demo_payment(Seed.from_buffer(seed), Public.from_buffer_copy(owner[0]),
                                 Public.from_buffer_copy(destination[0]), case, screen)
        require(not any(seed))
        require(bool(seen) == (decision != "wrong-owner"))
        require(bool(size) == (approved or decision == "approve"))
        if size:
            require(size == (8000, 8042)[case])
            print(f"Verified v7 · send {amount} · fee 10000 · change {change} · "
                  f"7812 signature bytes · {size} transaction bytes")
        return size
    finally:
        key.wipe(seed)


def run(interactive):
    original, recipient = Device(), Device()
    owner, backup = original.boot(enroll=True)
    target, recipient_cards = recipient.boot(enroll=True)
    del recipient_cards
    require(owner != target)
    # Only the chip and flash survive this simulated application restart.
    restarted = Device()
    restarted.chip, restarted.flash = original.chip, original.flash
    del original
    require(restarted.boot() == (owner, None))
    before = deepcopy((restarted.chip.slot, restarted.chip.meta, restarted.flash))
    for decision in ("cancel", "display-error", "wrong-owner"):
        payer = (bytes(40), owner[1]) if decision == "wrong-owner" else owner
        require(not restarted._session(
            False, lambda seed, _: payment(seed, payer, target, 0, decision)))
    print("Cancel, display failure and wrong owner rejected.")
    decision = "interactive" if interactive else "approve"
    print("Restarted signer · synthetic output 0")

    def spend(seed, enrolled):
        require(enrolled == owner[0])
        return payment(seed, owner, target, 0, decision)

    first = restarted._session(False, spend)
    require(before == (restarted.chip.slot, restarted.chip.meta, restarted.flash))
    require(restarted.chip.writes == 1 and restarted.boot() == (owner, None))
    if not first:
        print("Cancelled. No signature.")
        return
    del restarted
    pair = [backup[0], backup[2]]
    del backup
    require(restore(pair, 0, 1) == owner)
    print("Recovered signer · cards A+C · synthetic output 1")
    seed = bytearray(combine_mnemonics(pair))
    del pair
    if not payment(seed, owner, target, 1, decision):
        print("Second payment cancelled.")
        return
    require(recipient.boot() == (target, None))
    print("Both verified offline. No signed bytes saved or broadcast.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interactive", action="store_true", help="confirm each synthetic payment")
    try:
        run(parser.parse_args().interactive)
    except Exception:
        sys.exit("Payment rehearsal failed. No transaction submitted.")

"""Offline disposable Wedgies. No hardware, saved keys, user shares or transactions."""
import hashlib
import multiprocessing as mp
from copy import deepcopy
from itertools import permutations
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from shamir_mnemonic import MnemonicError
from card_transfer import decode, encode
from disposable_demo import checked_card
from test_devices import Device, key, restore


def require(ok):
    if not ok:
        raise RuntimeError("Demo check failed")


def reboot(device):
    # Only simulated nonvolatile state survives an application restart.
    fresh = Device()
    fresh.chip, fresh.flash = device.chip, device.flash
    wallet, cards = fresh.boot()
    require(cards is None and fresh.chip.writes == 1 and key.sealed(fresh.chip.meta))
    return fresh, wallet


def provision():
    device = Device()
    wallet, cards = device.boot(enroll=True)
    require(len(wallet[0]) == 40 and len(wallet[1]) == 95 and wallet[1].startswith("tutest1"))
    require(len(cards) == 3 and all(len(c.split()) == 33 for c in cards))
    for i, j in permutations(range(3), 2):
        require(restore(cards, i, j) == wallet)
    device, restarted = reboot(device)
    require(restarted == wallet)
    return device, wallet, tuple(map(encode, cards))


def verify_pair(payloads, expected):
    if len(payloads) != 2:
        return False
    try:
        members = [decode(text) for text in payloads]
        if members[0][0] != members[1][0] or members[0][1] == members[1][1]:
            return False
        words = [checked_card(codes)[0] for _, _, codes in members]
        # The restored seed belongs only to this temporary operation.
        return restore(words, 0, 1) == expected
    except (MnemonicError, ValueError, KeyError):
        return False


def worker(pipe, original):
    try:
        device, own, backup = provision()
        if original:
            # Only the backup and independent public record survive this process.
            pipe.send((own, backup))
            return
        del backup
        pipe.send(own)
        before = (device.chip.slot, device.chip.meta.copy(), device.chip.writes)
        flash = deepcopy(device.flash)
        while True:
            request = pipe.recv()
            if request is None:
                break
            expected, pair = request
            require(expected != own)
            accepted = verify_pair(pair, expected)
            del request, pair
            device, current = reboot(device)
            require(current == own and device.flash == flash)
            require((device.chip.slot, device.chip.meta, device.chip.writes) == before)
            pipe.send(accepted)
        pipe.send(True)
    except Exception:
        # Never log exception details from card parsing or simulated chip calls.
        pipe.send(None)
    finally:
        pipe.close()


def receive(pipe):
    require(pipe.poll(30))
    result = pipe.recv()
    require(result is not None)
    return result


def session(original, exercise):
    ctx = mp.get_context("spawn")
    local, remote = ctx.Pipe()
    process = ctx.Process(target=worker, args=(remote, original))
    process.start()
    remote.close()
    try:
        result = exercise(local)
        process.join(10)
        require(process.exitcode == 0)
        return result
    finally:
        local.close()
        if process.is_alive():
            process.terminate()
            process.join()
        process.close()


def run():
    old, cards = session(True, receive)
    # The original process has exited before the replacement even starts.
    def exercise(pipe):
        new = receive(pipe)
        require(old[0] != new[0] and old[1] != new[1])
        def check(pair, expected, accept):
            pipe.send((expected, pair))
            require(receive(pipe) is accept)

        damaged = cards[0][:-1] + ("A" if cards[0][-1] != "A" else "B")
        check((damaged, cards[1]), old, False)
        check(cards[:1], old, False)
        check((cards[0], cards[0]), old, False)
        check(cards[:2], (old[0], new[1]), False)
        check(cards[:2], (new[0], old[1]), False)
        for i, j in permutations(range(3), 2):
            check((cards[i], cards[j]), old, True)
        pipe.send(None)
        require(receive(pipe) is True)
        return new

    new = session(False, exercise)
    return tuple(hashlib.sha256(wallet[1].encode()).hexdigest()[:12] for wallet in (old, new))


if __name__ == "__main__":
    original, replacement = run()
    print("Disposable Testnet address fingerprints", original, replacement)
    print("Both backups verified and both enrolled wallets survived simulated restarts.")
    print("Source process exited. Recovery passed AB BA AC CA BC CB with two cards per attempt.")
    print("Damaged, single, duplicate, wrong address and wrong public key rejected.")
    print("Replacement address, slot, policy and application record unchanged after 11 attempts.")

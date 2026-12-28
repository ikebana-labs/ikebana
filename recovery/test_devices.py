"""Two offline simulated Wedgies. No user input, hardware, files of shares or USB."""
import ctypes as c
import hashlib
import hmac
import io
import secrets
import sys
import unittest
from contextlib import redirect_stdout
from itertools import permutations
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from shamir_mnemonic import combine_mnemonics, generate_mnemonics

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "apps/signer"))
import bonsai_chip
import bonsai_key as key

libname = {"darwin": "libdemo_devices.dylib", "win32": "demo_devices.dll"}.get(
    sys.platform, "libdemo_devices.so")
lib = c.CDLL(str(ROOT / "target/release/examples" / libname))
Seed, Public, Address = (c.c_ubyte * n for n in (32, 40, 128))
lib.demo_identity.argtypes = [Seed, Public, Address]
lib.demo_sweep.argtypes = [Public, Public, Address, Seed]
lib.demo_identity.restype = lib.demo_sweep.restype = c.c_size_t


def identity(seed):
    public, address = Public(), Address()
    n = lib.demo_identity(Seed.from_buffer(seed), public, address)
    if not 0 < n <= len(address) or any(seed):
        raise RuntimeError("Derivation or input clearing failed")
    return bytes(public), bytes(address[:n]).decode("ascii")


def sweep(old, new):
    address, digest = Address(), Seed()
    n = lib.demo_sweep(Public.from_buffer_copy(old), Public.from_buffer_copy(new),
                       address, digest)
    if not 0 < n <= len(address):
        raise ValueError("Rejected migration")
    return bytes(address[:n]).decode("ascii"), bytes(digest)


class TrustM:
    """Only the command subset used by bonsai_chip.Chip for F1D8."""
    def __init__(self):
        self.meta = key.initial_metadata(b"\0")
        self.slot = bytes(100)
        self.writes = 0
        self.checks = 0

    def command(self, op, param, data):
        cmd = (op, param)
        if cmd == (1, 1) and data == b"\xf1\xd8":
            tags = b"".join(bytes([k, len(v)]) + v for k, v in self.meta.items())
            return bytes([32, len(tags)]) + tags
        if cmd == (0x30, 0xe2) and data == bytes.fromhex("110006f1d800000064"):
            if self.meta[0xd1] != b"\0" or len(self.slot) != 100:
                raise ValueError("Hash unavailable")
            self.checks += 1
            return b"\x01\x00\x20" + hashlib.sha256(self.slot).digest()
        if cmd == (12, 0) and data == b"\0@":
            return secrets.token_bytes(64)
        if cmd == (0x34, 1):
            label = b"wedgie bonsai testnet wallet seed v1"
            expected = (bytes.fromhex("010002f1d8030002002002") +
                        len(label).to_bytes(2, "big") + label + b"\x07\0\0")
            if data != expected or not key.sealed(self.meta):
                raise ValueError("Invalid derivation")
            # First 32 bytes of TLS 1.2 P_SHA256 with the signer's label.
            a = hmac.digest(self.slot, label, "sha256")
            return hmac.digest(self.slot, a + label, "sha256")
        if op != 2 or data[:4] != b"\xf1\xd8\0\0" or self.meta[0xc0] == b"\x07":
            raise ValueError("Unsupported or locked")
        if param == 1 and data[4:6] == bytes([32, len(data)-6]):
            i = 6
            while i < len(data):
                tag, size = data[i:i+2]
                self.meta[tag] = data[i+2:i+2+size]
                i += 2 + size
        elif param == 64 and len(data) == 68 and self.meta[0xd1] == b"\xff" and not self.writes:
            self.slot = bytes(data[4:])
            self.meta[0xc5] = b"@"
            self.writes += 1
        else:
            raise ValueError("Unsupported write")


class Device:
    def __init__(self):
        self.chip = TrustM()
        self.flash = {}

    def boot(self, enroll=False):
        return self._session(enroll, None)

    def _session(self, enroll, operation):
        # Fresh session on each boot. No connection to the real trustm driver.
        chip = self.chip
        trustm = SimpleNamespace(bus=lambda: None, Session=lambda: chip)
        save = SimpleNamespace(load=self.flash.get, store=self.flash.__setitem__)
        ui = SimpleNamespace(ask=lambda *args, **kw: enroll and kw.get("hold") == 3000)
        with patch.dict(sys.modules, trustm=trustm, save=save, ui=ui,
                        bonsai_chip=bonsai_chip):
            with redirect_stdout(io.StringIO()):
                seed = key.wallet_seed(None)
            if seed is None:
                return None
            try:
                if operation is not None:
                    record = key.record()
                    if enroll or not record or record.get("state") != "verified":
                        raise RuntimeError("Missing enrolled wallet")
                    return operation(seed, bytes.fromhex(record["public"]))
                cards = None
                if enroll:
                    (cards,) = generate_mnemonics(1, [(2, 3)], bytes(seed),
                                                  extendable=True, iteration_exponent=1)
                wallet = identity(seed)
                key.remember(wallet[0].hex())
                return wallet, cards
            finally:
                key.wipe(seed)


def restore(cards, i, j):
    seed = bytearray(combine_mnemonics([cards[i], cards[j]]))
    try:
        return identity(seed)
    finally:
        key.wipe(seed)


class Devices(unittest.TestCase):
    def test_migrate_after_loss(self):
        first = Device()
        old, backup = first.boot(enroll=True)
        self.assertEqual(first.boot()[0], old)
        self.assertEqual((first.chip.checks, first.chip.writes), (2, 1))
        del first
        second = Device()
        new, replacement_backup = second.boot(enroll=True)
        self.assertNotEqual(old[1], new[1])
        self.assertTrue(all(wallet[1].startswith("tutest1") for wallet in (old, new)))
        self.assertTrue(all(len(card.split()) == 33 for card in backup + replacement_backup))
        for i, j in permutations(range(3), 2):
            self.assertEqual(restore(replacement_backup, i, j), new)
        with self.assertRaises(ValueError):
            sweep(old[0], old[0])
        expected = sweep(old[0], new[0])
        self.assertEqual(expected[0], new[1])
        for i, j in permutations(range(3), 2):
            recovered = restore(backup, i, j)
            self.assertEqual(recovered, old)
            self.assertEqual(sweep(recovered[0], new[0]), expected)
        self.assertEqual(second.boot()[0], new)
        self.assertEqual((second.chip.checks, second.chip.writes), (2, 1))
        print("Demo identities (public address hashes only):",
              *(hashlib.sha256(w[1].encode()).hexdigest()[:12] for w in (old, new)))
        print("Both backups: 6/6 orders each. Unsigned sweeps: 6/6 identical. Replacement intact.")

    def test_slot_changes_before_provisioning(self):
        device = Device()
        send = device.chip.command

        def changed(op, param, data):
            if op == 0x30 and device.chip.checks == 1:
                device.chip.slot = b"x" + bytes(99)
            return send(op, param, data)

        device.chip.command = changed
        with self.assertRaises(key.SlotBlocked):
            device.boot(enroll=True)
        self.assertEqual((device.chip.checks, device.chip.writes), (2, 0))
        self.assertFalse(device.flash)

    def test_inconsistent_derivation_on_restart(self):
        device = Device()
        wallet, _ = device.boot(enroll=True)
        send = device.chip.command
        calls = 0

        def inconsistent(op, param, data):
            nonlocal calls
            result = send(op, param, data)
            if op == 0x34:
                calls += 1
                if calls == 2:
                    return bytes([result[0] ^ 1]) + result[1:]
            return result

        device.chip.command = inconsistent
        with self.assertRaisesRegex(RuntimeError, "derivation mismatch"):
            device.boot()
        self.assertEqual(device.boot()[0], wallet)
        self.assertEqual(device.chip.writes, 1)

    def test_declined_and_occupied(self):
        device = Device()
        self.assertIsNone(device.boot())
        device.chip.slot = bytes(99) + b"x"
        with self.assertRaises(key.SlotBlocked):
            device.boot(enroll=True)
        self.assertEqual(device.chip.writes, 0)
        self.assertFalse(device.flash)


if __name__ == "__main__":
    unittest.main(verbosity=2)

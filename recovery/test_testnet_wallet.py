"""Offline persistence checks. Optional synthetic ARM signing. No Keychain or network."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
import testnet_wallet as wallet
from test_devices import identity


class Wallet(unittest.TestCase):
    def test_transfer_refuses_existing_journal(self):
        txid = "11" * 32
        with tempfile.TemporaryDirectory() as tmp, patch.object(wallet, "HOME", Path(tmp)), \
                patch.object(wallet.subprocess, "check_output") as lookup, \
                patch.object(wallet.subprocess, "run") as rpc:
            (Path(tmp) / f"{txid}-0.txid").touch()
            with self.assertRaises(SystemExit):
                wallet.sign_test((bytes(40), ""), txid, "00", None, transfer=True)
            lookup.assert_not_called()
            rpc.assert_not_called()


class TrackedWallet(unittest.TestCase):
    def setUp(self):
        self.store = {}

        def item(name, data=None, *, update=False):
            if data is None:
                return self.store.get(name)
            self.assertEqual(name in self.store, update)
            self.store[name] = data

        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for change in (patch.object(wallet, "HOME", Path(tmp.name) / "demo"),
                       patch.object(wallet, "item", item)):
            change.start()
            self.addCleanup(change.stop)
        wallet.create()

    def test_restart_and_replacement(self):
        with self.assertRaises(FileExistsError):
            wallet.create()
        owner = wallet.boot()[1]
        self.assertEqual(wallet.recover(), owner)
        slot, meta, flash = json.loads(self.store["chip"])
        self.store["chip"] = json.dumps(["00" * 64, meta, flash]).encode()
        with self.assertRaises(RuntimeError):
            wallet.boot()
        del self.store["chip"]

        def verify(recovered, txid, index, session):
            self.assertEqual(recovered, owner)
            self.assertEqual(session(lambda seed, _: identity(seed)), owner)

        for pair in ("AB", "AC", "BC"):
            remaining = {k: v for k, v in self.store.items() if k in (*pair, "address", wallet.LEDGER)}
            with patch.dict(self.store, remaining, clear=True), patch.object(wallet, "sign_test", verify), \
                    patch.object(sys, "argv", ["demo", "sign-test", "00" * 32, "0", "--recover", pair]):
                wallet.main()

    def test_rotation(self):
        old = wallet.boot()[1]
        wallet.reserve(old[0])
        with patch.object(wallet.subprocess, "check_output", return_value="funded") as check:
            with self.assertRaises(RuntimeError):
                wallet.rotate(old)
            check.return_value = "No confirmed or pending outputs reported.\n"
            with patch.object(wallet, "recover", return_value=None), self.assertRaises(RuntimeError):
                wallet.rotate(old)
            self.assertEqual(wallet.boot()[1], old)
            self.assertEqual(len(wallet.ledger()), 1)
            new = wallet.rotate(old)
        rows = wallet.ledger()
        self.assertNotEqual(new, old)
        self.assertEqual(wallet.recover(rows[-1][0]), new)
        self.assertEqual(wallet.boot(rows[-1][0])[1], new)
        self.assertEqual([r[2] for r in rows], [1, 0])
        with self.assertRaises(RuntimeError):
            wallet.reserve(old[0])
        wallet.reserve(new[0])
        self.assertEqual([r[2] for r in wallet.ledger()], [1, 1])

    def test_signing_attempts_across_recovery(self):
        from isolated import check_wallet
        txid = "11" * 32
        record = bytes.fromhex(txid) + bytes(4) + (100000).to_bytes(4, "little") + bytes(104)
        args = SimpleNamespace(command="sign-test", txid=txid, index="0", recover=None)
        with patch.object(wallet.subprocess, "check_output", return_value=record.hex()), \
                patch.object(check_wallet, "arm", side_effect=TimeoutError) as arm, \
                patch.object(wallet, "LIMIT", 2):
            for pair in (None, "AC"):
                args.recover = pair
                with self.assertRaises(TimeoutError):
                    wallet.execute(args)
            self.assertEqual(wallet.ledger()[0][2], 2)
            with self.assertRaisesRegex(RuntimeError, "exhausted"):
                wallet.execute(args)
            self.assertEqual(arm.call_count, 2)

    @unittest.skipUnless(os.environ.get("PAYMENT_DYNAMIC") == "1", "needs dynamic ARM build")
    def test_arm_rotation(self):
        from isolated.check_wallet import arm
        device, old = wallet.boot()
        recipient = wallet.Device().boot(enroll=True)[0][1]

        def sign(seed, pk):
            return arm(seed, pk, recipient, 12345, "payment")

        wallet.reserve(old[0])
        first = device._session(False, sign)
        with patch.object(wallet.subprocess, "check_output",
                          return_value="No confirmed or pending outputs reported."):
            new = wallet.rotate(old)
        prefix = wallet.ledger()[-1][0]
        self.assertEqual(wallet.boot(prefix)[1], new)
        wallet.reserve(new[0])
        second = wallet.boot(prefix)[0]._session(False, sign)
        self.assertTrue(first and second and first != second)
        self.assertEqual([row[2] for row in wallet.ledger()], [1, 1])

    def prepare(self, sign, value=100000):
        from isolated import check_wallet
        txid = "22" * 32
        record = bytes.fromhex(txid) + bytes(4) + value.to_bytes(4, "little") + bytes(104)
        with patch.object(wallet.subprocess, "check_output", return_value=record.hex()) as lookup, \
                patch.object(check_wallet, "arm", sign):
            wallet.execute(SimpleNamespace(command="prepare-migration", txid=txid, index="0"))
            self.assertEqual(lookup.call_args.args[0][1], "sweep-input")

    def test_developer_profile_isolated(self):
        with patch.object(sys, "argv", ["demo", "--label-drill", "--second", "check"]), \
                patch("sys.stderr"), self.assertRaises(SystemExit):
            wallet.main()
        with patch.object(wallet, "HOST", wallet.LABEL_HOST):
            with self.assertRaisesRegex(RuntimeError, "label setting"):
                wallet.resume_migration("send-migration", [], {"count": 1})
        with self.assertRaisesRegex(RuntimeError, "label setting"):
            wallet.resume_migration("finish-migration", [], {"label": True})

    @unittest.skipUnless(os.environ.get("PAYMENT_LABEL") == "1", "needs developer emulator")
    def test_label_drill(self):
        from isolated.check_wallet import arm, DEV_OUTPUT

        def offline(seed, pk, recipient, amount, mode, outpoint, value, transfer, label):
            self.assertTrue(label and transfer)
            return arm(seed, pk, recipient, amount, "payment", transfer=True, label=label)

        with patch.object(wallet, "HOST", wallet.LABEL_HOST):
            with self.assertRaises(RuntimeError):
                wallet.packet_size(2)
            self.prepare(offline)
            _, pending = wallet.load()
            packet = self.store[pending["prefix"] + "sweep"]
            self.assertEqual(len(packet), 8068)
            self.assertEqual(packet[75:111], DEV_OUTPUT)
            self.assertEqual(packet.count(b"Ikebana | Wedgie Emulator"), 1)
            self.assertEqual(int.from_bytes(packet[153:161], "little"), 90000)
        # The ordinary sender must never accept this developer packet.
        with patch.object(wallet.subprocess, "run") as submit, self.assertRaises(RuntimeError):
            wallet.execute(SimpleNamespace(command="send-migration"))
        submit.assert_not_called()

    @unittest.skipUnless(os.environ.get("PAYMENT_DYNAMIC") == "1", "needs dynamic ARM build")
    def test_arm_migration(self):
        from isolated.check_wallet import arm
        old = wallet.boot()[1]

        def offline(seed, pk, recipient, amount, mode, outpoint, value, transfer):
            self.assertEqual((mode, outpoint, amount, value, transfer),
                             ("verified", ("22" * 32, "0"), 90000, 100000, True))
            return arm(seed, pk, recipient, amount, "payment", transfer=True)

        self.prepare(offline)
        rows, pending = wallet.load()
        self.assertEqual(rows, [["", old[0].hex(), 1]])
        new = wallet.recover(pending["prefix"])

        def submit(cmd, *, input, check):
            self.assertEqual(cmd[1:-1], ["submit-sweep", "22" * 32, "0", old[0].hex(), new[1]])
            wire = input[32:]
            self.assertEqual(len(wire), 8000)
            self.assertEqual(wire[44:80], bytes.fromhex("22" * 32) + bytes(4))
            self.assertEqual(int.from_bytes(wire[19:27], "little"), 10000)
            self.assertEqual(wire[84], 1)
            self.assertEqual(int.from_bytes(wire[85:93], "little"), 90000)
            cmd[-1].write_text(input[:32][::-1].hex() + "\n")
            raise TimeoutError

        send = SimpleNamespace(command="send-migration")
        with patch.object(wallet.subprocess, "run", side_effect=submit) as rpc:
            with self.assertRaises(TimeoutError):
                wallet.execute(send)
            for command in ("send-migration", "cancel-migration"):
                with self.assertRaises(RuntimeError):
                    wallet.execute(SimpleNamespace(command=command))
            rpc.assert_called_once()
        finish = SimpleNamespace(command="finish-migration")
        with patch.object(wallet.subprocess, "check_output", return_value="pending") as receipt:
            with self.assertRaises(RuntimeError):
                wallet.execute(finish)
            self.assertEqual(wallet.load(), (rows, pending))
            receipt.return_value = "Confirmed 4800000 " + "ab" * 32
            wallet.execute(finish)
            self.assertEqual(receipt.call_args.args[0][1:], ["migration-receipt", pending["id"],
                             new[0].hex(), old[0].hex(), "90000"])
        self.assertEqual(wallet.load(), (rows + [[pending["prefix"], new[0].hex(), 0]], None))
        self.assertEqual(wallet.boot(pending["prefix"])[1], new)
        with self.assertRaises(RuntimeError):
            wallet.reserve(old[0])

    def multi_records(self):
        import hashlib
        pk = wallet.boot()[1][0]
        owner = hashlib.blake2b(b"\x28" + pk + b"\xba", digest_size=32, person=b"ZcashIP273Script").digest()

        def record(i, value):
            return (bytes.fromhex("22" * 32) + i.to_bytes(4, "little") + value.to_bytes(4, "little")
                    + (4799900).to_bytes(4, "little") + owner + (4799800).to_bytes(4, "little") + b"M" * 32 + b"T" * 32)
        return [record(0, 100000), record(1, 7000)]

    @unittest.skipUnless(os.environ.get("PAYMENT_DYNAMIC") == "1", "needs dynamic ARM build")
    def test_arm_multi_migration(self):
        self.multi_migration(None)

    @unittest.skipUnless(os.environ.get("PAYMENT_DYNAMIC") == "1", "needs dynamic ARM build")
    def test_arm_lost_device(self):
        self.multi_migration("AC")

    def multi_migration(self, pair):
        from isolated import check_wallet
        old = wallet.boot()[1]
        records = self.multi_records()
        original = check_wallet.arm_sweep
        if pair:
            del self.store["chip"], self.store["B"]
            wallet.reserve(old[0])  # an earlier attempt must survive recovery

        def offline(seed, pk, recipient, amount, mode, point, inputs):
            self.assertEqual((mode, point, amount, inputs), ("verified", ("22" * 32, "0"), 87000, records))
            return original(seed, pk, recipient, amount, "payment", (), inputs)

        with patch.object(wallet.subprocess, "run") as discover:
            wallet.execute(SimpleNamespace(command="discover"))
            discover.assert_called_once_with([wallet.HOST, "discover", wallet.ledger()[-1][1],
                                             self.store["address"].decode(), "12345"], check=True)
        with patch.object(wallet.subprocess, "check_output", return_value="\n".join(r.hex() for r in records)), \
                patch.object(check_wallet, "arm_sweep", offline):
            wallet.execute(SimpleNamespace(command="prepare-migration", recover=pair, txid="22" * 32, index="0"))
        rows, pending = wallet.load()
        self.assertEqual(rows, [["", old[0].hex(), 3 if pair else 2]])
        new = wallet.recover(pending["prefix"])

        chip = self.store[pending["prefix"] + "chip"]
        if pair:
            del self.store["A"], self.store["C"]

        def submit(cmd, *, input, check):
            self.assertEqual(cmd[1:-1], ["submit-sweep", "22" * 32, "0", old[0].hex(), new[1]])
            wire = input[32:]
            self.assertEqual(len(wire), 15903)
            self.assertEqual(wire[43], 2)
            for i, r in enumerate(records):
                self.assertEqual(wire[44 + i * 40:80 + i * 40], r[:36])
            self.assertEqual(int.from_bytes(wire[19:27], "little"), 20000)
            self.assertEqual(wire[124], 1)
            self.assertEqual(int.from_bytes(wire[125:133], "little"), 87000)
            cmd[-1].write_text(input[:32][::-1].hex())

        with patch.object(wallet.subprocess, "run", side_effect=submit) as rpc:
            wallet.execute(SimpleNamespace(command="send-migration"))
            rpc.assert_called_once()
        self.assertEqual(wallet.load(), (rows, pending))
        with patch.object(wallet.subprocess, "check_output", return_value="Confirmed 4800000 " + "ab" * 32) as verify:
            wallet.execute(SimpleNamespace(command="finish-migration"))
            self.assertEqual(verify.call_args.args[0][-1], "87000")
        self.assertEqual(wallet.load(), (rows + [[pending["prefix"], new[0].hex(), 0]], None))

        self.assertEqual(wallet.boot(pending["prefix"])[1], new)
        self.assertEqual(self.store[pending["prefix"] + "chip"], chip)
        with self.assertRaises(RuntimeError):
            wallet.reserve(old[0])

    def test_lost_device_guards(self):
        records = self.multi_records()
        args = SimpleNamespace(command="prepare-migration", recover="AB", txid="22" * 32, index="0")
        del self.store["chip"], self.store["C"]
        with patch.object(wallet.subprocess, "check_output", return_value="\n".join(r.hex() for r in records)), \
                patch.object(wallet, "provision") as create:
            with patch.object(wallet, "LIMIT", 1), self.assertRaises(RuntimeError):
                wallet.execute(args)
            with patch.dict(self.store, {"address": b"wrong"}), self.assertRaises(RuntimeError):
                wallet.execute(args)
            with patch.dict(self.store, {"B": self.store["A"]}), self.assertRaisesRegex(RuntimeError, "Invalid recovery pair"):
                wallet.execute(args)
            create.assert_not_called()
        self.assertEqual(wallet.ledger()[0][2], 0)

    def test_interrupted_lost_device_signing(self):
        from isolated import check_wallet
        records = self.multi_records()
        del self.store["chip"], self.store["A"]
        args = SimpleNamespace(command="prepare-migration", recover="BC", txid="22" * 32, index="0")
        with patch.object(wallet.subprocess, "check_output", return_value="\n".join(r.hex() for r in records)), \
                patch.object(check_wallet, "arm_sweep", side_effect=TimeoutError) as sign:
            with self.assertRaises(TimeoutError):
                wallet.execute(args)
            self.assertEqual(sign.call_args.args[0], bytearray(32))
        rows, pending = wallet.load()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][2], 2)
        self.assertIsNone(pending)

    def test_multi_migration_guards(self):
        from isolated import check_wallet
        first, second = self.multi_records()
        args = SimpleNamespace(command="prepare-migration", txid="22" * 32, index="0")

        def attempt(records):
            with patch.object(wallet.subprocess, "check_output", return_value="\n".join(r.hex() for r in records)):
                wallet.execute(args)

        with patch.object(check_wallet, "arm_sweep", side_effect=TimeoutError) as sign:
            with patch.object(wallet, "LIMIT", 1), self.assertRaises(RuntimeError):
                attempt([first, second])
            for invalid in ([first, first], [first, second[:-1] + b"Z"],
                            [first, second[:36] + b"\xff" * 4 + second[40:]],
                            [first[:32] + i.to_bytes(4, "little") + first[36:] for i in range(6)]):
                with self.assertRaises(RuntimeError):
                    attempt(invalid)
            sign.assert_not_called()
            self.assertEqual(wallet.ledger()[0][2], 0)
            with self.assertRaises(TimeoutError):
                attempt([first, second])
            self.assertEqual(wallet.ledger()[0][2], 2)
            self.assertIsNone(wallet.load()[1])

    def test_migration_guards(self):
        old = wallet.boot()[1]
        with self.assertRaises(RuntimeError):
            self.prepare(None, 10056)
        self.assertEqual(wallet.ledger()[0][2], 0)
        self.prepare(lambda *a, **kw: b"x" * 8032)
        for command in ("prepare-migration", "check", "rotate", "sign-test"):
            with self.assertRaisesRegex(SystemExit, "pending"):
                wallet.execute(SimpleNamespace(command=command))
        with self.assertRaises(RuntimeError):
            wallet.reserve(old[0])
        journal = wallet.HOME / (("22" * 32) + "-0.txid")
        with patch.object(wallet.subprocess, "check_output") as lookup:
            for recorded in (None, "ab" * 32):
                if recorded:
                    journal.write_text(recorded)
                with self.assertRaisesRegex(RuntimeError, "journal"):
                    wallet.execute(SimpleNamespace(command="finish-migration"))
            lookup.assert_not_called()
        journal.unlink()
        self.store[wallet.load()[1]["prefix"] + "sweep"] = b"x" * 8031 + b"y"
        with self.assertRaises(RuntimeError):
            wallet.execute(SimpleNamespace(command="send-migration"))
        wallet.execute(SimpleNamespace(command="cancel-migration"))
        self.assertEqual(wallet.load(), ([["", old[0].hex(), 1]], None))

    def test_exclusive_writer(self):
        with wallet.lock(), (wallet.HOME / "id").open("rb") as other:
            with self.assertRaises(BlockingIOError):
                wallet.fcntl.flock(other, wallet.fcntl.LOCK_EX | wallet.fcntl.LOCK_NB)

    def test_missing_history_never_enrolls_existing_keys(self):
        del self.store[wallet.LEDGER]
        for command in ("sign-test", "send-to-second", "rotate", "prepare-migration", *wallet.RESUME):
            with self.assertRaisesRegex(SystemExit, "Read-only"):
                wallet.execute(SimpleNamespace(command=command))
        self.assertNotIn(wallet.LEDGER, self.store)

    def test_bad_history(self):
        public = wallet.boot()[1][0]
        with patch.object(wallet, "save", side_effect=OSError), self.assertRaises(OSError):
            wallet.reserve(public)
        self.assertEqual(wallet.ledger()[0][2], 0)
        for raw in (b"[]", b"broken", json.dumps([["", public.hex(), -1]]).encode(), None):
            self.store[wallet.LEDGER] = raw
            with self.assertRaises((RuntimeError, ValueError)):
                wallet.reserve(public)


if __name__ == "__main__":
    unittest.main()

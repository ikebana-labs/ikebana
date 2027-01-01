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

    def test_exclusive_writer(self):
        with wallet.lock(), (wallet.HOME / "id").open("rb") as other:
            with self.assertRaises(BlockingIOError):
                wallet.fcntl.flock(other, wallet.fcntl.LOCK_EX | wallet.fcntl.LOCK_NB)

    def test_missing_history_never_enrolls_existing_keys(self):
        del self.store[wallet.LEDGER]
        for command in ("sign-test", "send-to-second", "rotate"):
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

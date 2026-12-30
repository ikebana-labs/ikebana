"""Offline persistence checks. No Keychain, network or signing."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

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

    def test_restart_and_replacement(self):
        store = {}

        def item(name, data=None):
            if data is None:
                return store[name]
            self.assertNotIn(name, store)
            store[name] = data

        with tempfile.TemporaryDirectory() as tmp, patch.object(wallet, "item", item), \
                patch.object(wallet, "HOME", Path(tmp) / "demo"):
            wallet.create()
            with self.assertRaises(FileExistsError):
                wallet.create()
            owner = wallet.boot()[1]
            self.assertEqual(wallet.recover(), owner)
            slot, meta, flash = json.loads(store["chip"])
            store["chip"] = json.dumps(["00" * 64, meta, flash]).encode()
            with self.assertRaises(RuntimeError):
                wallet.boot()
            del store["chip"]

            def verify(recovered, txid, index, session):
                self.assertEqual(recovered, owner)
                self.assertEqual(session(lambda seed, _: identity(seed)), owner)

            for pair in ("AB", "AC", "BC"):
                remaining = {k: v for k, v in store.items() if k in (*pair, "address")}
                with patch.dict(store, remaining, clear=True), patch.object(wallet, "sign_test", verify), \
                        patch.object(sys, "argv", ["demo", "sign-test", "00" * 32, "0", "--recover", pair]):
                    wallet.main()


if __name__ == "__main__":
    unittest.main()

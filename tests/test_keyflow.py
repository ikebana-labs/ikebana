"""No hardware access: exercise slot isolation and fail-closed provisioning."""
import sys
import unittest
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import Mock, patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/signer"))
import bonsai_key as key


class Chip:
    def __init__(self):
        self.m = {0xC0: b'\x01', 0xD0: key.OPEN, 0xC5: b'\x64', 0xC4: b'\x8c', 0xD1: b'\0'}
        self.slot8_zero = Mock(return_value=True)
        self.writes = []
        self.derived = []
    def metadata(self, oid):
        assert oid == key.OID
        return dict(self.m)
    def random(self, n): return bytes(range(n))
    def write(self, oid, material, erase=False):
        assert self.m.get(0xD1) == b"\xff"
        self.writes.append((oid, len(material), erase))
        self.m[0xC5] = len(material).to_bytes(2, 'big')
    def set_metadata(self, oid, values):
        assert oid == key.OID
        self.m.update(values)
    def derive(self, oid, n, label, method):
        self.derived.append((oid, n, label, method))
        return bytes(range(n))
    def read(self, *args): raise AssertionError('Never read secret objects')


class KeyFlowTests(unittest.TestCase):
    def setUp(self):
        self.saved = {}
        self.c = Chip()
        self.ask = True
        self.patcher = patch.dict(sys.modules, {
            'save': SimpleNamespace(load=lambda n,d=None: self.saved.get(n,d),
                                    store=lambda n,v: self.saved.update({n:dict(v)})),
            'bonsai_chip': SimpleNamespace(Chip=lambda: self.c),
            'ui': SimpleNamespace(ask=lambda *a,**kw: self.ask),
        })
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
    def test_only_confirmed_zero_slot8_is_written_and_locked(self):
        seed = key.wallet_seed(None)
        self.assertEqual(self.c.writes, [(0xF1D8,64,True)])
        self.assertTrue(key.sealed(self.c.m))
        self.assertEqual(self.c.slot8_zero.call_count,2)
        self.assertEqual(len(seed),32)
        self.assertEqual(len(self.c.derived),2)
        self.assertNotIn('seed',self.saved['demo-key'])
    def test_cancel_never_creates_or_derives(self):
        self.ask=False
        self.assertIsNone(key.wallet_seed(None))
        self.assertFalse(self.c.writes or self.c.derived or self.saved)
    def test_occupied_slot_is_never_overwritten(self):
        self.c.m[0xC5]=b'\x40'
        with self.assertRaisesRegex(key.SlotBlocked,'metadata'):
            key.wallet_seed(None)
        self.assertFalse(self.c.writes or self.saved)
    def test_missing_occupancy_is_not_assumed_empty(self):
        del self.c.m[0xC5]
        with self.assertRaises(RuntimeError): key.wallet_seed(None)
        self.assertFalse(self.c.writes)
    def test_ignored_read_protection_stops_before_write(self):
        self.c.set_metadata = lambda oid, tags: None
        with self.assertRaisesRegex(RuntimeError, "read protection"):
            key.wallet_seed(None)
        self.assertFalse(self.c.writes)
        self.assertEqual(self.saved["demo-key"]["state"], "pending")

    def test_truncated_size_does_not_mean_empty(self):
        self.c.m[0xC5] = b""
        with self.assertRaises(RuntimeError):
            key.wallet_seed(None)
        self.assertFalse(self.c.writes or self.saved)

    def test_public_key_repeats_and_no_second_provision(self):
        key.wallet_seed(None)
        key.remember('aa'*40)
        key.wallet_seed(None)
        key.remember('aa'*40)
        self.assertEqual(len(self.c.writes),1)
        with self.assertRaisesRegex(RuntimeError,'changed'): key.remember('bb'*40)
    def test_interrupted_setup_is_not_reset(self):
        self.saved['demo-key']={'owner':key.OWNER,'oid':key.OID,'state':'pending'}
        with self.assertRaises(RuntimeError): key.wallet_seed(None)
        self.assertFalse(self.c.writes or self.c.derived)
    def test_unowned_record_is_rejected(self):
        self.saved['demo-key']={'owner':'someone else','oid':key.OID,'state':'verified'}
        with self.assertRaises(RuntimeError): key.wallet_seed(None)
        self.assertFalse(self.c.writes or self.c.derived)
    def test_external_update_rule_is_rejected(self):
        self.c.m[0xD8]=b'\0'
        with self.assertRaises(RuntimeError): key.wallet_seed(None)
        self.assertFalse(self.c.writes)
    def test_replaced_access_rule_stops_derivation(self):
        key.wallet_seed(None)
        self.c.derived=[]
        self.c.m[0xD0]=b'\0'
        with self.assertRaises(RuntimeError): key.wallet_seed(None)
        self.assertFalse(self.c.derived)
    def test_one_time_mode_never_touches_existing_key(self):
        self.c.m[0xC5]=b'\x40'
        before = dict(self.c.m)
        self.c.metadata = lambda oid: self.fail("No object access")
        self.assertEqual(key.wallet_seed(None, transient=True), bytearray(range(32)))
        self.c.slot8_zero.assert_not_called()
        self.assertEqual(self.c.m, before)
        self.assertFalse(self.c.writes or self.c.derived or self.saved)
    def test_cancel_transient_does_not_request_randomness(self):
        del self.c.m[0xC5]
        self.ask = False
        self.c.random = lambda n: self.fail("Cancelled before random")
        self.assertIsNone(key.wallet_seed(None, transient=True))
        self.assertFalse(self.c.writes or self.c.derived or self.saved)
    def test_stop_before_prompt_on_nonzero_or_check_error(self):
        prompt = Mock(side_effect=AssertionError("Must not ask to overwrite"))
        before = dict(self.c.m)
        with patch.object(sys.modules["ui"], "ask", prompt):
            for result in (False, None, 1, OSError("raw frame")):
                self.c.slot8_zero.side_effect = [result]
                with self.assertRaises(key.SlotBlocked) as exc:
                    key.wallet_seed(None)
                self.assertNotIn("raw frame", str(exc.exception))
                self.assertEqual(before, self.c.m)
                self.assertFalse(self.c.writes or self.saved or self.c.derived)

    def test_changed_after_hold_never_even_sets_read_lock(self):
        before = dict(self.c.m)
        self.c.random = lambda n: self.fail("No randomness")
        for result in (False, OSError("failed")):
            self.c.slot8_zero.side_effect = [True, result]
            with self.assertRaises(key.SlotBlocked):
                key.wallet_seed(None)
            self.assertEqual(before, self.c.m)
            self.assertFalse(self.c.writes or self.saved)

    def test_hold_and_recheck_metadata(self):
        def ask(*args, **kwargs):
            self.assertEqual(kwargs['hold'], 3000)
            self.c.m[0xD8] = b'\xff'
            return True
        with patch.object(sys.modules['ui'],'ask',ask):
            with self.assertRaises(key.SlotBlocked):
                key.wallet_seed(None)
        self.assertFalse(self.c.writes or self.saved)
        self.c.slot8_zero.assert_called_once()

    def test_only_expected_layout_can_be_hashed(self):
        for tag, value in [(0xC0,b'\x07'),(0xC4,b'\x64'),(0xC5,b'\x00'),
                           (0xC5,b'\x65'),(0xD1,b'\xff'),(0xE8,b'\x21'),(0xFE,b'')]:
            with patch.dict(self.c.m, {tag:value}), self.assertRaises(key.SlotBlocked):
                key.wallet_seed(None)
        self.c.slot8_zero.assert_not_called()
        self.assertFalse(self.c.writes or self.saved)

    def test_wipe_mutates_input(self):
        value=bytearray(range(32))
        key.wipe(value)
        self.assertEqual(value,bytes(32))

if __name__=='__main__': unittest.main()

"""Check restricted adapter APDUs against the stock OPTIGA encoding."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/signer"))
import bonsai_chip as chip


class AdapterTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.answer = b''
        def command(*args):
            self.calls.append(args)
            return self.answer
        with patch.dict(sys.modules, {'trustm': SimpleNamespace(
                bus=lambda: None, Session=lambda: SimpleNamespace(command=command))}):
            self.c = chip.Chip()

    def test_metadata_encoding_and_decode(self):
        self.answer = bytes.fromhex('2006c00101c50100')
        self.assertEqual(self.c.metadata(chip.OID), {0xC0: b'\1', 0xC5: b'\0'})
        self.assertEqual(self.calls, [(1, 1, b'\xf1\xd8')])

    def test_malformed_metadata_is_rejected(self):
        for raw in ['2005c00101c50100', '2003c00401', '2006c00101c00101', '2100']:
            self.answer = bytes.fromhex(raw)
            with self.assertRaises(RuntimeError): self.c.metadata(chip.OID)

    def test_fixed_on_chip_zero_check(self):
        import hashlib
        for i in range(101):
            data = bytearray(100)
            if i < 100:
                data[i] = 1
            self.answer = b'\x01\x00\x20' + hashlib.sha256(data).digest()
            self.assertIs(self.c.slot8_zero(), i == 100)
        self.assertEqual(self.calls, [(0x30, 0xe2, bytes.fromhex("110006f1d800000064"))]*101)
        for self.answer in [b"", bytes(35), self.answer[:-1], self.answer+b'x']:
            with self.assertRaises(RuntimeError):
                self.c.slot8_zero()

    def test_single_frame_write_and_metadata(self):
        self.c.write(chip.OID, bytes(range(64)), erase=True)
        self.assertEqual(self.calls[-1], (2, 0x40, b'\xf1\xd8\0\0' + bytes(range(64))))
        self.c.set_metadata(chip.OID, {0xD1: b'\xff', 0xC0: b'\x07'})
        self.assertEqual(self.calls[-1], (2, 1, bytes.fromhex('f1d800002006d101ffc00107')))

    def test_tls_prf_and_random_apdus(self):
        self.answer = bytes(range(64))
        self.assertEqual(self.c.random(64), self.answer)
        self.assertEqual(self.calls[-1], (0x0C, 0, b'\0\x40'))
        self.assertEqual(self.c.derive(chip.OID, 32, chip.LABEL, 'prf256'), bytes(range(32)))
        expected = (bytes.fromhex('010002f1d803000200200200') +
                    bytes([len(chip.LABEL)]) + chip.LABEL + bytes.fromhex('070000'))
        self.assertEqual(self.calls[-1], (0x34, 1, expected))

    def test_other_slots_and_origins_have_no_command(self):
        for call in [lambda: self.c.metadata(0xF1D9),
                     lambda: self.c.write(0xF1D9, bytes(64), erase=True),
                     lambda: self.c.set_metadata(0xF1D9, {0xC0: b'\7'}),
                     lambda: self.c.derive(0xF1D9, 32, chip.LABEL, 'prf256'),
                     lambda: self.c.derive(chip.OID, 32, b'other', 'prf256'),
                     lambda: self.c.random(32)]:
            with self.assertRaises(ValueError): call()
        self.assertFalse(self.calls)

    def test_no_general_reads_or_unbounded_writes(self):
        self.assertFalse(hasattr(self.c, 'read'))
        with self.assertRaises(ValueError): self.c.write(chip.OID, bytes(65), erase=True)
        with self.assertRaises(ValueError): self.c.set_metadata(chip.OID, {0xD8: b'\0'})
        self.assertFalse(self.calls)

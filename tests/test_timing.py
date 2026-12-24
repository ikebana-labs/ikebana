"""Timing arithmetic and acceptance must hold independently of the native timer."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/signer"))
from bonsai import exercise_timed

VECTOR = json.loads(Path(__file__).with_name("fixture.json").read_text())
SIGNATURE = bytes.fromhex(VECTOR["signature"])
PERIOD = 1 << 30


def ticks_diff(a, b):
    return ((a - b + PERIOD // 2) % PERIOD) - PERIOD // 2


class Backend:
    def __init__(self, marks, valid=True, corrupt=False, ui_ok=True, ui_us=0, phase_ui=(0, 0, 0)):
        self.marks, self.valid, self.corrupt = marks, valid, corrupt
        self.ui_ok, self.ui_us, self.phase_ui = ui_ok, ui_us, phase_ui

    def run_fixture_timed(self, signature, arena, on_stage, on_poll):
        signature[:] = SIGNATURE
        if self.corrupt:
            signature[0] ^= 1
        return (int(self.valid), *self.marks, int(self.ui_ok), self.ui_us, *self.phase_ui, 32308)


class TimingTests(unittest.TestCase):
    def run_case(self, marks, calls, **kw):
        clock = iter(calls)
        return exercise_timed(Backend(marks, **kw), lambda: next(clock), ticks_diff,
                              bytearray(7812), bytearray(40960))

    def test_real_stage_intervals_and_separate_hash_check(self):
        r = self.run_case((11000, 12000, 5012000, 5032000, 20032000, 20062000, 20162000, 20172000),
                          (10000, 20175000, 20178000), ui_us=92000, phase_ui=(10000, 20000, 1000))
        self.assertEqual(r, dict(ok=True, key_ms=4990, sign_ms=14980,
                                 verify_ms=99, hash_ms=3, total_ms=20076, wall_ms=20168,
                                 ui_ms=92, arena_used_bytes=32308))

    def test_device_ticks_wrap(self):
        r = self.run_case((PERIOD - 23000, PERIOD - 20000, PERIOD - 10000,
                           PERIOD - 8000, 5000, 6000, 9000, 10000),
                          (PERIOD - 25000, 12000, 14000), ui_us=7000)
        self.assertTrue(r["ok"])
        self.assertEqual([r[k] for k in ("key_ms", "sign_ms", "verify_ms", "hash_ms", "total_ms")],
                         [10, 13, 3, 2, 32])

    def test_native_failure_is_not_accepted_even_with_expected_signature(self):
        self.assertFalse(self.run_case((1000, 1000, 2000, 2000, 3000, 3000, 4000, 4000),
                                       (0, 5000, 6000), valid=False)["ok"])

    def test_corrupt_signature_is_not_accepted_even_if_native_says_ok(self):
        self.assertFalse(self.run_case((1000, 1000, 2000, 2000, 3000, 3000, 4000, 4000),
                                       (0, 5000, 6000), corrupt=True)["ok"])

    def test_invalid_stage_order_fails_closed(self):
        with self.assertRaises(RuntimeError):
            self.run_case((1000, 2000, 20000, 21000, 10000, 11000, 30000, 31000), (0, 32000, 33000))

    def test_view_failure_never_becomes_an_accepted_result(self):
        with self.assertRaisesRegex(RuntimeError, "Progress display failed"):
            self.run_case((0,) * 8, (0,), ui_ok=False)

    def test_impossible_ui_accounting_fails_closed(self):
        with self.assertRaises(RuntimeError):
            self.run_case((0, 0, 1000, 1000, 2000, 2000, 3000, 3000),
                          (0, 4000, 5000), phase_ui=(2000, 0, 0))


if __name__ == "__main__":
    unittest.main()

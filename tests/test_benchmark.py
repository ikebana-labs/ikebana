"""Synthetic logs exercise the validator only. Never used as measurements."""
import json
import unittest
from benchmark.report import capture, DIGEST


def sample():
    lines = ["M1_BEGIN "+DIGEST, "stack: 100 out of 8000"]
    for run in range(1,31):
        lines += ["M1_STAGE "+str(i) for i in range(4)]
        lines.append("M1_ROW "+json.dumps(dict(
            run=run, ok=True, key_ms=1,sign_ms=2,verify_ms=3,hash_ms=4,total_ms=10,
            wall_ms=13,ui_ms=3,arena_used_bytes=100,heap_before=2000,
            heap_min=500,heap_after_gc=1800,stack_max=600,samples=8,
            polls=2,cpu_hz=125000000,sig_bytes=7812)))
    return "\n".join(lines+["M1_DONE 30"])


class Benchmark(unittest.TestCase):
    def test_complete(self):
        rows,limit = capture(sample())
        self.assertEqual((len(rows),limit),(30,8000))

    def test_bad_capture(self):
        for old,new in [(DIGEST,"other"),("M1_DONE 30","M1_STOPPED 30"),
                        ('"run": 9','"run": 8'),("true","false"),("M1_STAGE 0","M1_STAGE 1"),
                        ("125000000","120000000"),("7812","8000"),('"wall_ms": 13','"wall_ms": 9'),
                        ('"stack_max": 600','"stack_max": 8100'),('"samples": 8','"samples": 7')]:
            with self.subTest(old=old), self.assertRaises(ValueError):
                capture(sample().replace(old,new,1))

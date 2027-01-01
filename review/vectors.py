"""Regenerate synthetic, unsigned test cases with the pinned ZIP 248 oracle."""
import hashlib
import struct
import argparse
from pathlib import Path

here = Path(__file__).resolve().parent
oracle = here.parent / ".build-tools/zcash-test-vectors/zcash_test_vectors/zip_0248_data/pq/oracle.py"
source = oracle.read_bytes()
if hashlib.sha256(source).hexdigest() != "9a2c736e93f7b5f4796b047f121b3a96f72d5d2347ef8d8e42bb821b77244084":
    raise ValueError("Expected zcash-test-vectors 6a879331667069e13b206aef42d8713fc9011ecf")
ref = {"__name__": "oracle"}
exec(compile(source, str(oracle), "exec", optimize=0), ref)
parser = argparse.ArgumentParser()
parser.add_argument("--dev-label", action="store_true")
legacy = bytes(8) + b"\x1b\x6a\x19Ikebana | Wedgie Emulator" if parser.parse_args().dev_label else b""
for change in (0, 40000):
    coin = (100000, 0, 1, hashlib.blake2b(b'\x28' + b'\x33'*40 + b'\xba', digest_size=32, person=b'ZcashIP273Script').digest())
    outputs = [(90000-change, 0, 1, b'\x55'*32)]
    if change:
        outputs.append((change, *coin[1:]))
    effects = (bytes([0, bool(legacy)]) + legacy + bytes([1]) + b'\x22'*32 + struct.pack('<IIB', 2, 0xffffffff, len(outputs))
               + b''.join(ref['pq_coin'](*o) for o in outputs) + bytes(4))
    prefix = (struct.pack('<IIII', 0x80000007, 0x8787a320, 0x42e13092, 4800020)
              + struct.pack('<BBBqBBqBBBB', 2, 0, 0, 10000, 5, 0, -10000, 1, 0, 0, len(effects))
              + effects)
    # Empty script solely for the oracle's framing. No valid authorization.
    stub = prefix + bytes([1, 0, 0, 3, 1, 0, 0])
    txid = ref['digests'](stub)[0]
    digest, = ref['pq_signature_digests'](stub, [], [], [coin])
    print(prefix.hex(), txid.hex(), digest.hex())

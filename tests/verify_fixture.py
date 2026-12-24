"""Validate an output using the published bytes AND upstream's independent Python verifier."""
import hashlib, json, sys
from pathlib import Path

if len(sys.argv) != 3:
    raise SystemExit("usage: python3 tests/verify_fixture.py SIGNATURE.bin UPSTREAM_BONSAI_CHECKOUT")
sys.path.insert(0, str(Path(sys.argv[2]).resolve() / "host"))
from verify import verify

fixture = json.loads((Path(__file__).parent / "fixture.json").read_text())
pk, msg, expected, context = (bytes.fromhex(fixture[key]) for key in
                               ("public_key", "message", "signature", "context"))
result = Path(sys.argv[1]).read_bytes()
assert len(result) == 7812
assert result == expected
assert verify(pk, msg, result, context)
bad = bytes([result[0] ^ 1]) + result[1:]
assert not verify(pk, msg, bad, context)
assert not verify(pk, msg, result, b"")
assert not verify(pk, bytes([msg[0] ^ 1]) + msg[1:], result, context)
assert hashlib.sha256(result).hexdigest() == fixture["sig_sha256"]
print("PASS: exact vector, independent verification, tampered signature/digest and wrong context rejected")

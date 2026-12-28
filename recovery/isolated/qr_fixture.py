"""Independent QR matrices for the RP2040 emulator's deterministic fixture only."""
import sys
from pathlib import Path
import qrcode
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from card_transfer import Trial, PREFIX, ALPHABET
from test_devices import identity

import hashlib
import hmac
expected = bytes(range(32))
if sys.argv[1:] == ["slot8"]:
    label = b"wedgie bonsai testnet wallet seed v1"
    def prf(data):
        return hmac.digest(bytes(range(64)), data, hashlib.sha256)
    expected = prf(prf(label) + label)

data = sys.stdin.buffer.read(199)
assert len(data) == 198
trial = Trial()
for offset in range(0,198,66):
    indices = [int.from_bytes(data[i:i+2], 'little') for i in range(offset,offset+66,2)]
    text = PREFIX + ''.join(ALPHABET[i>>5]+ALPHABET[i&31] for i in indices)
    trial.receive(text)
    symbol = qrcode.QRCode(version=3, error_correction=qrcode.constants.ERROR_CORRECT_L,
                           mask_pattern=0, border=0)
    symbol.add_data(text, optimize=0)
    symbol.make(fit=False)
    sys.stdout.buffer.write(bytes(x for row in symbol.get_matrix() for x in row))
assert trial.finish() == identity(bytearray(expected))[1]

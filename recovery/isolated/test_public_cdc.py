"""Exercise the serial client without a port or secrets."""
import unittest
import zlib
from unittest.mock import patch
import public_cdc as cdc


class Stub:
    in_waiting = 0

    def __init__(self, fault=None):
        self.writes = []
        self.fault = fault

    def write(self, data):
        self.writes.append(data)
        if len(self.writes) == 1:
            tag, nonce, case, length = cdc.HEADER.unpack_from(data)
            assert tag == b"IKP1" and length == len(data) - 27
            assert zlib.crc32(data[:-4]) == cdc.CRC.unpack(data[-4:])[0]
            if self.fault == "id":
                nonce = bytes(16)
            body = cdc.HEADER.pack(b"IKS1", nonce, case, cdc.SIG) + bytes(cdc.SIG)
            self.reply = body + cdc.CRC.pack(zlib.crc32(body) ^ int(self.fault == "crc"))
        return len(data)

    def read(self, size):
        n = min(61, size)
        part, self.reply = self.reply[:n], self.reply[n:]
        return part


class Client(unittest.TestCase):
    @patch("public_cdc.time.sleep")
    def test_fragmented(self, _sleep):
        for case in (0, 1):
            port = Stub()
            with patch.object(cdc, "oracle", side_effect=[
                    b"tutest1" + bytes(88 + (281, 322)[case]), b"test only"]) as verify:
                cdc.exchange(port, case)
                verify.assert_called_with("verify", case, bytes(cdc.SIG))
            self.assertEqual(port.writes[1], b"IKA1" + port.writes[0][4:20])

    def test_reject(self):
        for fault in ("id", "crc", "signature"):
            port = Stub(fault)
            with patch.object(cdc, "oracle", side_effect=[
                    b"tutest1" + bytes(88 + 281), ValueError("bad signature")]) as verify:
                with self.assertRaises(ValueError):
                    cdc.exchange(port, 0)
                self.assertEqual(verify.call_count, 2 if fault == "signature" else 1)
            self.assertEqual(len(port.writes), 1)


if __name__ == "__main__":
    unittest.main()

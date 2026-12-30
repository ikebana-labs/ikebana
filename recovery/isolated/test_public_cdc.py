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
                nonce = bytes([nonce[0] ^ 1]) + nonce[1:]
            tag = b"IKP1" if self.fault == "tag" else b"IKS1"
            case ^= int(self.fault == "case")
            length = cdc.SIG - int(self.fault == "length")
            body = cdc.HEADER.pack(tag, nonce, case, length) + bytes(cdc.SIG)
            self.reply = body + cdc.CRC.pack(zlib.crc32(body) ^ int(self.fault == "crc"))
            if self.fault == "extra":
                self.in_waiting = 1
            if self.fault == "truncated":
                self.reply = self.reply[:-1]
        if self.fault == ("short request" if len(self.writes) == 1 else "short ack"):
            return len(data) - 1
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
        for fault in ("id", "tag", "case", "length", "crc", "extra", "signature"):
            port = Stub(fault)
            with patch.object(cdc, "oracle", side_effect=[
                    b"tutest1" + bytes(88 + 281), ValueError("bad signature")]) as verify:
                with self.assertRaises(ValueError):
                    cdc.exchange(port, 0)
                self.assertEqual(verify.call_count, 2 if fault == "signature" else 1)
            self.assertEqual(len(port.writes), 1)

    def test_timeout_no_retry(self):
        port = Stub("truncated")
        def clock():
            return 281 if port.writes and not port.reply else 0

        with patch("public_cdc.time.monotonic", side_effect=clock), \
                patch.object(cdc, "oracle", return_value=b"tutest1" + bytes(88 + 281)) as oracle:
            with self.assertRaises(TimeoutError):
                cdc.exchange(port, 0)
            oracle.assert_called_once_with("frame", 0)
            self.assertFalse(port.reply)
        self.assertEqual(len(port.writes), 1)

    def test_late_bytes_no_ack(self):
        port = Stub()

        def oracle(operation, case, data=None):
            if operation == "frame":
                return b"tutest1" + bytes(88 + 281)
            port.in_waiting = 1
            return b"verified"

        with patch.object(cdc, "oracle", side_effect=oracle):
            with self.assertRaisesRegex(ValueError, "during verification"):
                cdc.exchange(port, 0)
        self.assertEqual(len(port.writes), 1)

    def test_short_writes_no_retry(self):
        for fault, count in (("short request", 1), ("short ack", 2)):
            port = Stub(fault)
            with patch.object(cdc, "oracle", side_effect=[
                    b"tutest1" + bytes(88 + 281), b"verified"]):
                with self.assertRaisesRegex(IOError, "Short write"):
                    cdc.exchange(port, 0)
            self.assertEqual(len(port.writes), count)


if __name__ == "__main__":
    unittest.main()

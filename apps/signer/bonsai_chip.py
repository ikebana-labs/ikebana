"""Small slot-8 adapter over the stock Wedgie Trust M Session.

APDU encoding follows optiga.py at Wedgie revision 423468f799969bee0f51f51830d42a4dccc3cb17.
All messages fit a single stock Session frame. No general object-read API.
"""
OID = 0xF1D8
LABEL = b"wedgie bonsai testnet wallet seed v1"


def _oid(oid):
    if oid != OID:
        raise ValueError("Demo slot 8 only")
    return oid.to_bytes(2, "big")


def _tlv(tag, value):
    return bytes([tag]) + len(value).to_bytes(2, "big") + value


class Chip:
    def __init__(self):
        import trustm
        trustm.bus()  # Stock physical chip permission, GP4/GP5.
        self.session = trustm.Session()

    def metadata(self, oid):
        raw = self.session.command(0x01, 0x01, _oid(oid))
        if len(raw) < 2 or raw[0] != 0x20 or raw[1] != len(raw) - 2:
            raise RuntimeError("Invalid chip metadata")
        out, i = {}, 2
        while i < len(raw):
            if i + 2 > len(raw) or i + 2 + raw[i + 1] > len(raw):
                raise RuntimeError("Truncated chip metadata")
            tag, n = raw[i], raw[i + 1]
            if tag in out:
                raise RuntimeError("Duplicate chip metadata")
            out[tag] = raw[i + 2:i + 2 + n]
            i += 2 + n
        return out

    def slot8_zero(self):
        """Hash exactly F1D8[0:100] inside Trust M. Never read object data."""
        import hashlib
        reply = self.session.command(0x30, 0xE2, b"\x11\x00\x06\xf1\xd8\x00\x00\x00\x64")
        if len(reply) != 35 or reply[1:3] != b"\x00\x20":
            raise RuntimeError("Slot 8 check failed")
        return reply[3:] == hashlib.sha256(bytes(100)).digest()

    def random(self, n):
        if n != 64:
            raise ValueError("Demo random size")
        return self.session.command(0x0C, 0x00, n.to_bytes(2, "big"))

    def write(self, oid, data, erase=False):
        if len(data) != 64 or not erase:
            raise ValueError("Demo secret write")
        self.session.command(0x02, 0x40, _oid(oid) + b"\x00\x00" + data)

    def set_metadata(self, oid, tags):
        payload = b""
        for tag, value in tags.items():
            if tag not in (0xC0, 0xD0, 0xD1, 0xD3, 0xE8) or len(value) > 3:
                raise ValueError("Demo metadata tag")
            payload += bytes([tag, len(value)]) + value
        self.session.command(0x02, 0x01,
            _oid(oid) + b"\x00\x00\x20" + bytes([len(payload)]) + payload)

    def derive(self, oid, n, label, method):
        if n != 32 or label != LABEL or method != "prf256":
            raise ValueError("Demo derivation only")
        data = (_tlv(1, _oid(oid)) + _tlv(3, b"\x00\x20") +
                _tlv(2, label) + _tlv(7, b""))
        return self.session.command(0x34, 0x01, data)[:32]

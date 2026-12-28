"""SLIP-0039 public fixture drill only. Never supply wallet or chip material."""
import hashlib
import os
from binascii import unhexlify

# ZIP 333 public fixture. One group, extendable, exponent 1, empty passphrase.
PUBLIC = bytes(range(32))
# Independent shamir-mnemonic 0.3.0 encryption of PUBLIC.
EXPECTED = unhexlify("df1446409b62ac6ab4610fdba879f064164278d3b3ed6b0bc1ae837351b8785e")
GEN = (0xe0e040, 0x1c1c080, 0x3838100, 0x7070200, 0xe0e0009,
       0x1c0c2412, 0x38086c24, 0x3090fc48, 0x21b1f890, 0x3f3f120)


def pads(key):
    if len(key) > 64:
        raise ValueError()
    k = key + bytes(64-len(key))
    return bytes(x ^ 54 for x in k), bytes(x ^ 92 for x in k)


def mac(p, data):
    return hashlib.sha256(p[1] + hashlib.sha256(p[0] + data).digest()).digest()


def crypt(data, reverse, poll):
    # Fixed SLIP-0039 profile. Each Feistel round needs one PBKDF2 block.
    left, right = data[:16], data[16:]
    for step in range(4):
        p = pads(bytes([3-step if reverse else step]))
        u = right + b"\0\0\0\1"
        block = bytearray(16)
        for n in range(5000):
            if n % 250 == 0:
                poll((20000 if reverse else 0) + step*5000 + n)
            u = mac(p, u)
            for j in range(16):
                block[j] ^= u[j]
        left, right = right, bytes(left[j] ^ block[j] for j in range(16))
    return right + left


def mul(a, b):
    result = 0
    while b:
        if b & 1:
            result ^= a
        a = (a << 1) ^ (0x11b if a & 128 else 0)
        b >>= 1
    return result


def point(x, a, y, b, target):
    # Linear interpolation for exactly two distinct indices.
    if x == y:
        raise ValueError()
    inv = 1
    for _ in range(254):
        inv = mul(inv, x ^ y)
    t = mul(target ^ x, inv)
    return bytes(u ^ mul(t, u ^ v) for u, v in zip(a, b))


def checksum(body):
    c = 1
    for word in list(b"shamir_extendable") + body + [0, 0, 0]:
        top = c >> 20
        c = ((c & 0xfffff) << 10) ^ word
        for i in range(10):
            if (top >> i) & 1:
                c ^= GEN[i]
    c ^= 1
    return [c >> 20, (c >> 10) & 1023, c & 1023]


def decode(words):
    if (len(words) != 33 or any(w < 0 or w > 1023 for w in words)
            or (words[1] & 31) != 17 or words[2] != 0 or words[3] not in (1, 17, 33)
            or words[4] >= 64 or checksum(words[:30]) != words[30:]):
        raise ValueError()
    value = 0
    for word in words[4:30]:
        value = (value << 10) | word
    return words[3] >> 4, value.to_bytes(32, "big")


def recover(first, second):
    if first[:2] != second[:2]:
        raise ValueError()
    i, a = decode(first)
    j, b = decode(second)
    encrypted = point(i, a, j, b, 255)
    digest = point(i, a, j, b, 254)
    if mac(pads(digest[4:]), encrypted)[:4] != digest[:4] or encrypted != EXPECTED:
        raise ValueError()
    return encrypted


def generate(poll):
    encrypted = crypt(PUBLIC, False, poll)
    if encrypted != EXPECTED:
        raise ValueError()
    raw = os.urandom(30)
    if len(raw) != 30:
        raise ValueError()
    header = ((int.from_bytes(raw[:2], "big") & 32767) << 5) | 17
    digest = mac(pads(raw[2:]), encrypted)[:4] + raw[2:]
    cards = []
    for i in range(3):
        value = int.from_bytes(point(254, digest, 255, encrypted, i), "big")
        body = [header >> 10, header & 1023, 0, (i << 4) | 1]
        body.extend((value >> shift) & 1023 for shift in range(250, -1, -10))
        cards.append(body + checksum(body))
    # Each pair must reconstruct the identical pinned ciphertext. Decrypt once.
    for i, j in ((0, 1), (0, 2), (1, 2)):
        if recover(cards[i], cards[j]) != encrypted:
            raise ValueError()
    if crypt(encrypted, True, poll) != PUBLIC:
        raise ValueError()
    return cards

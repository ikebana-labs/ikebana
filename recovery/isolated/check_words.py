"""Cross-check the host test's public card fingerprint against SLIP-0039."""
import hashlib
import hmac
from itertools import combinations
from pathlib import Path
import sys

from shamir_mnemonic import combine_mnemonics
from shamir_mnemonic.wordlist import WORDLIST

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backup'))
import ikbackup_cards as ref


def public_cards():
    assert len(set(word[:4] for word in WORDLIST)) == 1024
    assert hashlib.sha256('\n'.join(WORDLIST).encode()).hexdigest() == '0e3ea826bde1b1bc77e39a8d9b3682efb2c0946087d911ee6550f29bd12e87c6'
    salt = bytes(range(164, 192))
    digest = hmac.digest(salt, ref.EXPECTED, 'sha256')[:4] + salt
    cards = []
    fingerprint = hashlib.sha256()
    for i in range(3):
        value = int.from_bytes(ref.point(254, digest, 255, ref.EXPECTED, i), 'big')
        body = [257, 17, 0, (i << 4) | 1] + [(value >> n) & 1023 for n in range(250, -1, -10)]
        indices = body + ref.checksum(body)
        fingerprint.update(b''.join(n.to_bytes(2, 'big') for n in indices))
        cards.append(' '.join(WORDLIST[n] for n in indices))
    assert fingerprint.hexdigest() == '2087b219f1d31e2b2bd8ae77c321e8db6b2152410bc778bd4ef584226157eb6c'
    for pair in combinations(cards, 2):
        assert combine_mnemonics(list(pair)) == ref.PUBLIC
    return cards


if __name__ == "__main__":
    public_cards()
    print('Independent SLIP-0039 dictionary, card fingerprint and all three pairs passed')

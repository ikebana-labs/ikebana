"""Check emulator cards generated from the fixed, published Testnet vector only."""
from itertools import combinations
import sys
from shamir_mnemonic import combine_mnemonics
from shamir_mnemonic.share import Share
from shamir_mnemonic.wordlist import WORDLIST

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
words = [WORDLIST[int.from_bytes(data[i:i+2], "little")] for i in range(0,198,2)]
cards = [" ".join(words[i:i+33]) for i in (0,33,66)]
for i, card in enumerate(cards):
    s = Share.from_mnemonic(card)
    assert s.identifier == 0x3cbd and s.extendable and s.iteration_exponent == 1
    assert s.index == i and s.member_threshold == 2 and s.group_count == s.group_threshold == 1
for pair in combinations(cards, 2):
    assert combine_mnemonics(pair) == expected
print(" ".join(words))

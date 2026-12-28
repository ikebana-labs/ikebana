"""In-memory receiving side for the disposable Testnet demo. No file or network I/O."""
from pathlib import Path
import sys
from itertools import combinations
sys.path.insert(0, str(Path(__file__).resolve().parent))
from disposable_demo import checked_card, recover, WORDLIST

# 33 10-bit dictionary indices, high five bits first. No seed or address input.
ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
PREFIX = 'IKT1:'

def encode(card):
    words = [WORDLIST.index(w) for w in card.split()]
    return PREFIX + ''.join(ALPHABET[n>>5] + ALPHABET[n&31] for n in words)


def decode(text):
    if not text.startswith(PREFIX) or len(text) != len(PREFIX)+66:
        raise ValueError
    digits = [ALPHABET.index(c) for c in text[len(PREFIX):]]
    codes = [WORDLIST[32*a+b][:4] for a,b in zip(digits[::2], digits[1::2])]
    _, identifier, member = checked_card(codes)
    return identifier, member, codes


class Trial:
    def __init__(self):
        self.identifier = None
        self.members = {}

    def receive(self, text):
        identifier, member, codes = decode(text)
        if self.identifier is not None and identifier != self.identifier:
            raise ValueError
        if member in self.members and self.members[member] != codes:
            raise ValueError
        self.identifier = identifier
        self.members[member] = codes
        return member

    def finish(self):
        if set(self.members) != {0, 1, 2}:
            raise ValueError
        try:
            results = {recover(a,b) for a,b in combinations(self.members.values(), 2)}
            if len(results) != 1:
                raise ValueError
            return results.pop()
        finally:
            self.members.clear()
            self.identifier = None

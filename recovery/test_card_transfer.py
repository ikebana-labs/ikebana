"""Use published test inputs only. Never send card material to test logs."""
from pathlib import Path
import sys
import unittest
from itertools import permutations
sys.path.insert(0, str(Path(__file__).resolve().parent))
from card_transfer import ALPHABET, PREFIX, Trial, WORDLIST
from isolated.check_words import public_cards
from test_devices import identity
from shamir_mnemonic import MnemonicError
from shamir_mnemonic.share import Share
from dataclasses import replace

def encode(card):
    words = [WORDLIST.index(w) for w in card.split()]
    return PREFIX + ''.join(ALPHABET[n>>5] + ALPHABET[n&31] for n in words)


class TransferTest(unittest.TestCase):
    def test_all_orders(self):
        expected = identity(bytearray(range(32)))[1]
        for cards in permutations(public_cards()):
            trial = Trial()
            for card in cards:
                trial.receive(encode(card))
                trial.receive(encode(card))
            self.assertTrue(trial.finish() == expected)
            self.assertFalse(trial.members)

    def test_incomplete_and_mixed(self):
        a,b,_ = public_cards()
        trial = Trial()
        trial.receive(encode(a))
        with self.assertRaises(ValueError):
            trial.finish()
        s = Share.from_mnemonic(b)
        with self.assertRaises(ValueError):
            trial.receive(encode(replace(s,identifier=s.identifier^1).mnemonic()))
        with self.assertRaises(ValueError):
            trial.receive(encode(b)[:-1])
        with self.assertRaises(ValueError):
            trial.receive('other')
        t = encode(b)
        with self.assertRaises(MnemonicError):
            trial.receive(t[:-1]+('B' if t[-1]=='A' else 'A'))


if __name__ == '__main__':
    unittest.main()

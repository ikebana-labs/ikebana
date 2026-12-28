"""Public fixtures only. No words or addresses in test output."""
from itertools import permutations
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from disposable_demo import checked_card, recover
from isolated.check_words import public_cards
from test_devices import identity
from shamir_mnemonic import MnemonicError


class Demo(unittest.TestCase):
    def setUp(self):
        self.cards = [[word[:4] for word in c.split()] for c in public_cards()]

    def test_orders(self):
        address = identity(bytearray(range(32)))[1]
        for a, b in permutations(self.cards, 2):
            self.assertTrue(recover(a, b) == address)

    def test_rejection(self):
        first = self.cards[0]
        with self.assertRaises(ValueError):
            recover(first, first)
        with self.assertRaises(ValueError):
            checked_card(first[1:])
        with self.assertRaises(MnemonicError):
            checked_card(first[:-1] + ['acid' if first[-1] != 'acid' else 'acne'])


if __name__ == '__main__':
    unittest.main()

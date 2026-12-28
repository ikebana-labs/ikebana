import sys
import unittest
from pathlib import Path
from itertools import permutations
from unittest.mock import patch
from shamir_mnemonic import combine_mnemonics, generate_mnemonics
from shamir_mnemonic.wordlist import WORDLIST

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ikbackup_cards as cards


class TestCards(unittest.TestCase):
    def test_both_directions(self):
        progress = []
        generated = cards.generate(progress.append)
        self.assertEqual(progress, list(range(0, 40000, 250)))
        words = [" ".join(WORDLIST[w] for w in card) for card in generated]
        group, = generate_mnemonics(1, [(2, 3)], cards.PUBLIC,
                                    extendable=True, iteration_exponent=1)
        reference = [[WORDLIST.index(w) for w in s.split()] for s in group]
        for i, j in permutations(range(3), 2):
            self.assertEqual(combine_mnemonics([words[i], words[j]]), cards.PUBLIC)
            self.assertEqual(cards.recover(reference[i], reference[j]), cards.EXPECTED)

    def test_rejections(self):
        a, b, _ = cards.generate(lambda n: None)
        for pos in range(33):
            bad = b[:]
            bad[pos] ^= 1
            with self.assertRaises(ValueError):
                cards.recover(a, bad)
        for other in (a, b[:-1], b + [0]):
            with self.assertRaises(ValueError):
                cards.recover(a, other)
        for pos in (0, 2, 4, 16):
            bad = b[:30]
            bad[pos] ^= 1
            with self.assertRaises(ValueError):
                cards.recover(a, bad + cards.checksum(bad))

    def test_cancel(self):
        with self.assertRaises(InterruptedError):
            cards.generate(lambda n: (_ for _ in ()).throw(InterruptedError()))

    def test_random_failure(self):
        with patch.object(cards.os, "urandom", return_value=b""):
            with self.assertRaises(ValueError):
                cards.generate(lambda n: None)


if __name__ == "__main__":
    unittest.main(verbosity=2)

"""Offline public-vector experiment only. No wallet input or share output."""

import hmac
import subprocess
import unittest
from dataclasses import replace
from itertools import combinations
from pathlib import Path

from shamir_mnemonic import MnemonicError, Share, combine_mnemonics, generate_mnemonics


PUBLIC_VECTOR = bytes(range(32))
CHECKER = Path(__file__).resolve().parent / "target/release/bonsai-recovery-check"


def split_fixture():
    # One mandatory group, two of its three distinct members. No passphrase.
    (shares,) = generate_mnemonics(
        1, [(2, 3)], PUBLIC_VECTOR, passphrase=b"", extendable=True, iteration_exponent=1
    )
    return shares


def verified_migration(seed):
    # Only pass the published fixture through a private pipe, never the mnemonics.
    if not hmac.compare_digest(seed, PUBLIC_VECTOR):
        raise ValueError("restoration did not reproduce the public fixture")
    result = subprocess.run(
        [CHECKER], input=seed, capture_output=True, timeout=15, check=True
    )
    old, new, digest = result.stdout.decode("ascii").splitlines()
    return old, new, bytes.fromhex(digest)


class Recovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.shares = split_fixture()
        cls.migration = verified_migration(PUBLIC_VECTOR)

    def test_profile(self):
        self.assertEqual(len(self.shares), 3)
        old, new, digest = self.migration
        self.assertTrue(old.startswith("tutest1") and new.startswith("tutest1"))
        self.assertNotEqual(old, new)
        self.assertEqual(len(digest), 32)
        for i, words in enumerate(self.shares):
            self.assertEqual(len(words.split()), 33)
            share = Share.from_mnemonic(words)
            self.assertEqual(share.index, i)
            self.assertEqual(share.member_threshold, 2)
            self.assertEqual(share.group_count, 1)
            self.assertEqual(share.group_threshold, 1)
            self.assertEqual(share.iteration_exponent, 1)
            self.assertTrue(share.extendable)

    def verify_pair(self, first, second):
        for i, j in [(first, second), (second, first)]:
            seed = combine_mnemonics([self.shares[i], self.shares[j]])
            self.assertEqual(verified_migration(seed), self.migration)

    def test_AB(self):
        self.verify_pair(0, 1)

    def test_AC(self):
        self.verify_pair(0, 2)

    def test_BC(self):
        self.verify_pair(1, 2)

    def test_single_and_duplicate_shares_fail(self):
        for share in self.shares:
            for pair in [[share], [share, share]]:
                with self.assertRaises(MnemonicError):
                    combine_mnemonics(pair)

    def test_missing_word_and_bad_checksum_fail(self):
        for i, share in enumerate(self.shares):
            words = share.split()
            replacement = "academic" if words[-1] != "academic" else "acid"
            for damaged in (words[:-1], words[:-1] + [replacement]):
                with self.assertRaises(MnemonicError):
                    combine_mnemonics([" ".join(damaged), self.shares[(i + 1) % 3]])

    def test_mixed_backups_fail(self):
        # Independent split of the same seed. Avoid relying on a random ID never colliding.
        other = split_fixture()
        a = Share.from_mnemonic(self.shares[0])
        b = Share.from_mnemonic(other[1])
        if a.identifier == b.identifier:
            b = replace(b, identifier=b.identifier ^ 1)
        with self.assertRaises(MnemonicError):
            combine_mnemonics([self.shares[0], b.mnemonic()])

    def test_wrong_passphrase_fails_identity_check(self):
        # SLIP-0039 can return a different secret for a different passphrase.
        other = combine_mnemonics(self.shares[:2], passphrase=b"wrong")
        with self.assertRaises(ValueError):
            verified_migration(other)

    def test_checker_rejects_nonfixture_and_wrong_lengths(self):
        for invalid in [bytes(32), PUBLIC_VECTOR[:-1], PUBLIC_VECTOR + bytes(1)]:
            result = subprocess.run(
                [CHECKER], input=invalid, capture_output=True, timeout=15
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)

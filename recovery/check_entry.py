"""Measure a Wedgie keypad design. Public SLIP-0039 dictionary only, no user input."""
from collections import Counter
from statistics import mean

from shamir_mnemonic.wordlist import WORDLIST

GROUPS = ("abc", "def", "ghi", "jkl", "mno", "pqrs", "tuv", "wxyz")
KEYS = ("up", "right", "down", "left", "A", "B", "X", "Y")
LETTER_KEY = {letter: key for key, group in zip(KEYS, GROUPS) for letter in group}
PICKS = KEYS[4:]


def check():
    codes = {word: tuple(LETTER_KEY[c] for c in word[:4]) for word in WORDLIST}
    if len(codes) != 1024:
        raise ValueError("Unexpected dictionary size")
    paths = set()
    lengths = Counter()
    for target, code in codes.items():
        candidates = list(codes)
        for depth, key in enumerate(code, 1):
            candidates = [w for w in candidates if codes[w][depth - 1:depth] == (key,)]
            if len(candidates) <= len(PICKS):
                break
        if target not in candidates or len(candidates) > len(PICKS):
            raise ValueError("Unreachable dictionary entry")
        path = code[:depth] + (PICKS[candidates.index(target)],)
        if path in paths:
            raise ValueError("Duplicate input sequence")
        paths.add(path)
        lengths[depth] += 1
    print("Group presses before selection:", sorted(lengths.items()))
    print(f"Mean actions per word including selection: {mean(map(len, paths)):.3f}")
    print(f"Maximum actions for 66 words without corrections: {66 * max(map(len, paths))}")


if __name__ == "__main__":
    check()

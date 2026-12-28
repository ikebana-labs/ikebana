"""Generate only the three published-drill card input sequences in memory."""
from pathlib import Path
import json
import sys
from dataclasses import replace
from shamir_mnemonic.share import Share

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "isolated"))
from check_words import public_cards

def actions(card):
    result = ''
    for word in card.split():
        row = col = 0
        for letter in word[:4]:
            dest, x = divmod(ord(letter) - 97, 7)
            result += 'L' * col + ('D' if dest >= row else 'U') * abs(dest-row) + 'R' * x + 'P'
            row, col = dest, x
        result += 'A'
    return result

cards = public_cards()
second = Share.from_mnemonic(cards[1])
wrong_id = replace(second, identifier=second.identifier ^ 1)
damaged = replace(second, value=bytes([second.value[0] ^ 1]) + second.value[1:])
words = cards[1].split()
words[-1] = "acid" if words[-1] != "acid" else "acne"
print(json.dumps({
    "cards": [actions(c) for c in cards],
    "wrongId": actions(wrong_id.mnemonic()),
    "digest": actions(damaged.mnemonic()),
    "checksum": actions(" ".join(words)),
}))

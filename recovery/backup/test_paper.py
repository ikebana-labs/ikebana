"""Exercise the physical UI with synthetic keys and generated public cards."""
import runpy
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

here = Path(__file__).resolve().parent
sys.path[:0] = [str(here), str(here.parent / "drill")]
from test_drill import path
import ikbackup_cards as cards

words = SimpleNamespace(**runpy.run_path(str(here.parent / "target/backup-drill/ikbackup_words.py")))
ui = SimpleNamespace(WHITE=10, INK=1, MUTED=4, RED=13, GREEN_D=12)
with patch.dict(sys.modules, ui=ui, slot=SimpleNamespace(), ikbackup_words=words,
                lcd=SimpleNamespace(LCD=None, Keys=None)):
    import ikbackup as app


class Display:
    def fill(self, color):
        self.rows = []

    def center_text(self, text, y, color, scale=1):
        assert len(text)*scale*8 <= 240 and y+scale*8 <= 240
        self.rows.append(text)

    def show(self):
        pass

    def big_text(self, *args):
        pass

    def fill_rect(self, *args):
        pass


def events(group):
    for c, card in enumerate(group):
        for start in range(0, 33, 11):
            if c == start == 0:
                yield from ["A"]*11 + ["B"]  # review the hidden row
            yield from ["A"]*11
            for i in range(start, start+11):
                cursor = 0
                if i == c == 0:
                    yield "A"  # incomplete
                    yield "press"
                    yield "X"
                for ch in words.WORDS[card[i]][:4]:
                    end = ord(ch)-97
                    for direction in path(cursor, end):
                        yield ("up","right","down","left")[int(direction)]
                    yield "press"
                    cursor = end
                yield "A"


class TestPaper(unittest.TestCase):
    def test_every_row(self):
        group = cards.generate(lambda n: None)
        buttons = events(group)
        d = Display()
        with patch.object(app, "button", lambda *_: next(buttons)):
            app.paper(d, None, group)
        self.assertIsNone(next(buttons, None))
        self.assertIn("TEST / Card 3  Word 33", d.rows)

    def test_discard(self):
        group = cards.generate(lambda n: None)
        with patch.object(app, "generate", lambda _: group), patch.object(
                app, "button", side_effect=app.Cancel):
            with self.assertRaises(app.Cancel):
                app.session(Display(), None)
        self.assertFalse(any(any(card) for card in group))


if __name__ == "__main__":
    unittest.main(verbosity=2)

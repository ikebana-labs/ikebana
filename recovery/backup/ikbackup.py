"""Physical public-fixture drill. No wallet, Trust M, user seed or share import."""
import gc
import time
import ui
import slot
from lcd import LCD, Keys
from ikbackup_cards import generate
from ikbackup_words import WORDS, move

BUTTONS = ("A", "B", "X", "Y", "press", "left", "right", "up", "down")


class Cancel(Exception):
    pass


def screen(d, title, lines):
    d.fill(ui.WHITE)
    d.center_text("PUBLIC TEST / NEVER FUND", 12, ui.RED)
    d.center_text(title, 46, ui.GREEN_D, 2)
    for i, line in enumerate(lines):
        d.center_text(line, 92 + 26*i, ui.INK)
    d.show()


def button(keys, idle=False):
    armed = False
    start = time.ticks_ms()
    while True:
        if idle:
            slot.serve()
        elif time.ticks_diff(time.ticks_ms(), start) >= 120000:
            raise Cancel()
        pressed = keys.pressed()
        held = [k for k in BUTTONS if keys.held(k)]
        if not held:
            armed = True
        elif armed and len(held) == 1 and held[0] in pressed:
            if held[0] == "Y" and not idle:
                raise Cancel()
            return held[0]
        else:
            armed = False
        time.sleep_ms(20)


def check_word(d, keys, word, position):
    prefix = note = ""
    cursor = 0
    while True:
        # The dictionary has unique four-letter prefixes. Only allow the
        # displayed exercise word, without retaining any incorrect input.
        ready = len(prefix) >= min(4, len(word))
        d.fill(ui.WHITE)
        d.center_text("TEST / " + position, 6, ui.MUTED)
        d.center_text("Check paper", 24, ui.INK, 2)
        d.center_text(note or (word if ready else prefix + "_"), 48,
                      ui.RED if note else ui.GREEN_D, 2)
        for i in range(26):
            x, y = 8 + 32*(i % 7), 74 + 29*(i // 7)
            if i == cursor:
                d.fill_rect(x, y, 30, 27, ui.GREEN_D)
            d.big_text(chr(65+i), x+7, y+5, ui.WHITE if i == cursor else ui.INK)
        d.center_text("Click letter   A confirm", 200, ui.GREEN_D)
        d.center_text("B review  X delete  Y exit", 220, ui.INK)
        d.show()
        k = button(keys)
        note = ""
        if k == "B":
            return False
        if k == "A":
            if ready:
                return True
            note = "Keep typing"
        elif k == "X":
            prefix = prefix[:-1]
        elif k == "press":
            candidate = prefix + chr(97 + cursor)
            if word.startswith(candidate):
                prefix = candidate
            else:
                note = "Try again"
        else:
            cursor = move(cursor, k)


def paper(d, keys, cards):
    for c, card in enumerate(cards):
        for start in (0, 11, 22):
            while True:
                i = start
                while i < start + 11:
                    d.fill(ui.WHITE)
                    d.center_text("PUBLIC TEST / NEVER FUND", 12, ui.RED)
                    d.center_text("Card %d/3   Word %02d/33" % (c+1, i+1), 54, ui.INK)
                    d.center_text(WORDS[card[i]], 98, ui.GREEN_D, 3)
                    d.center_text("A check row" if i == start+10 else "A next word", 165, ui.INK)
                    d.center_text("B previous    Y exit", 206, ui.INK)
                    d.show()
                    k = button(keys)
                    if k == "A":
                        i += 1
                    elif k == "B":
                        i = max(start, i-1)
                for i in range(start, start+11):
                    if not check_word(d, keys, WORDS[card[i]], "Card %d  Word %02d" % (c+1, i+1)):
                        break
                else:
                    break


def session(d, keys):
    def poll(n):
        if keys.held("Y"):
            raise Cancel()
        if n % 1000 == 0:
            screen(d, "Generating" if n < 20000 else "Verifying",
                   ("%d%%" % (n//400), "Keep power connected", "Y cancel"))
    cards = generate(poll)
    try:
        screen(d, "3 pairs OK", ("AB  AC  BC", "Paper not checked", "A copy 3 cards", "Y discard"))
        while button(keys) != "A":
            pass
        paper(d, keys, cards)
    finally:
        for card in cards:
            for i in range(len(card)):
                card[i] = 0


def run():
    d, keys = LCD(), Keys(physical=True)
    while True:
        screen(d, "Backup drill", ("Public seed only", "No wallet or chip access",
                                    "3 cards / 33 words each", "A generate and verify"))
        while button(keys, True) != "A":
            pass
        try:
            session(d, keys)
            result = "Paper OK"
        except Cancel:
            result = "Discarded"
        except Exception:
            result = "Test failed"
        finally:
            d.fill(ui.WHITE)
            d.show()
            gc.collect()
        screen(d, result, ("Nothing saved", "A home"))
        while button(keys, True) != "A":
            pass

"""Standalone, public Testnet fixture drill. No payment or key operations."""
import gc
import micropython
import slot
import time
import ui
from lcd import LCD, Keys
from review_preview import preview, show
from review_vectors import FRAMES
import review_native


def checks():
    a, b = FRAMES
    bad = bytearray(b)
    bad[-1] ^= 1
    for frame, case in ((a[:-1], 0), (b + b'x', 1), (bytes(385), 0),
                        (a, 1), (b, 2), (bad, 1)):
        if review_native.check(frame, case) is not None:
            return False
    for frame, case, send, change in ((a, 0, 90000, 0), (b, 1, 50000, 40000)):
        expected = b'\x55' * 32
        for n in (send, 10000, change, 4800020):
            expected += n.to_bytes(4, 'little')
        if review_native.check(frame, case) != expected:
            return False
    return True


def button(keys):
    armed = False
    while True:
        slot.serve()
        pressed = keys.pressed()
        down = [k for k in "ABXY" if keys.held(k)]
        if not down:
            armed = True
        elif armed and len(down) == 1 and down[0] in pressed:
            return down[0]
        else:
            armed = False
        time.sleep_ms(20)


def run():
    d = LCD()
    keys = Keys(physical=True)
    gc.collect()
    ok = checks()
    print("REVIEW_CHECKS", ok)
    if not ok:
        show(d, ("Self-test failed", "Review disabled"))
        while True:
            slot.serve()
            time.sleep_ms(50)
    # Counts are volatile. Reprint them so reconnecting readers can recover
    # the outcomes even if a USB line was missed during the drill.
    counts = [0, 0, 0, 0]
    while True:
        show(d, ("Ikebana review", "A  No change", "B  With change",
                 "X  Altered request", "8 checks passed", "No signing"))
        while True:
            print("REVIEW_COUNTS", counts)
            key = button(keys)
            if key != "Y":
                break
        case = 0 if key == "A" else 1
        frame = FRAMES[case]
        if key == "X":
            frame = bytearray(frame)
            frame[-1] ^= 1
        gc.collect()
        print("REVIEW_START", key, gc.mem_free(), micropython.stack_use())
        result = preview(d, keys, frame, case, slot.serve, "Any button for menu")
        counts[{"complete": case, "cancelled": 2, "rejected": 3}[result]] += 1
        print("REVIEW_END", key, result, counts, gc.mem_free(), micropython.stack_use())
        button(keys)

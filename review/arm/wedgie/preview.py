"""Public fixture review only. The two synthetic recipients have the same commitment."""
import time
import ui
import review_native

ADDRESS = "tutest1mfurp8sw0knhf0ahks87nhszfqkrqkfj30g5lp6jz87y3esq7tztvqq7lkttrggexpd7gc4kqmmelegmqqm0kuhm"


def show(d, rows, action=""):
    d.fill(ui.WHITE)
    d.text("TESTNET / FIXTURE", 16, 14, ui.GREEN_D)
    for i, row in enumerate(rows):
        d.text(row, 16, 46 + 25 * i, ui.INK)
    d.text(action, 16, 210, ui.GREEN_D)
    d.show()
    print("REVIEW_SCREEN", rows[0])


def advance(keys, poll):
    armed = False
    while True:
        poll()
        pressed = keys.pressed()
        if "Y" in pressed or keys.held("Y"):
            return False
        if armed and "A" in pressed:
            return True
        if not keys.held("A"):
            armed = True
        time.sleep_ms(20)


def preview(d, keys, frame, case, poll=lambda: None, back=""):
    data = review_native.check(frame, case)
    if not data or data[:32] != b"\x55" * 32:
        show(d, ("Request rejected", "Nothing signed"), back)
        return "rejected"
    amount, fee, change, expiry = (int.from_bytes(data[i:i+4], "little") for i in (32, 36, 40, 44))
    show(d, ("1/2 Recipient",) + tuple(ADDRESS[i:i+24] for i in range(0, len(ADDRESS), 24)),
         "A Next    Y Cancel")
    if advance(keys, poll):
        show(d, ("2/2 Amounts in zatoshis", "Input   %d" % (amount + fee + change),
                 "Send    %d" % amount, "Fee     %d" % fee, "Change  %d" % change,
                 "Expiry  %d" % expiry), "A Finish  Y Cancel")
        if advance(keys, poll):
            show(d, ("Review complete", "Nothing signed"), back)
            return "complete"
    show(d, ("Cancelled", "Nothing signed"), back)
    return "cancelled"

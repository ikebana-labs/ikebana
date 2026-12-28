def ready(self):
    import lcd
    d = self.base()
    # MARK_TINTS
    d.big_text("Ikebana", 16, 44, ui.INK, 2)
    d.text("SIGNER / ZCASH", 16, 68, ui.MUTED)
    for y, row in enumerate(MARK):
        for x, c in enumerate(row):
            if c != ".":
                d.fill_rect(192+2*x, 42+2*y, 2, 2, 8 if c == "r" else 2)
    d.rect(16, 96, 208, 61, ui.GREY)
    d.text("A   Bonsai test", 28, 109, ui.INK)
    d.text("7812 bytes / ZcashT", 28, 132, ui.MUTED)
    d.text("Left: Recovery practice", 16, 165, 2)
    d.text("X: Slot 8 / Down: one-time", 16, 186, 2)
    d.text("Test keys. Never fund.", 16, 210, ui.MUTED)
    d.show()

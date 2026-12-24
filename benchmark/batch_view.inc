    def completed(self, n):
        # Exact completed tests. Called only outside exercise_timed().
        d = self.panel
        d.fill_rect(16, 174, 208, 48, ui.WHITE)
        d.rect(16, 174, 208, 18, ui.GREY)
        if n:
            d.fill_rect(18, 176, 204 * n // 30, 14, ui.GREEN_D)
        d.center_text("%d of 30 verified" % n, 203, ui.MUTED)
        d.show(174, 222)

    def measure(self, backend, signature, arena, i):
        self.stop = False
        self.poll_count = 0
        d = self.panel
        if i == 1:
            self.base()
            d.center_text("Hold Y to stop after run", 64, ui.MUTED)
            d.show()
            self.completed(0)
        d.fill_rect(0, 32, 240, 29, ui.WHITE)
        d.center_text("Run %02d / 30" % i, 40, ui.INK, 2)
        d.show(32, 61)

"""240px presentation using the stock Wedgie palette and physical-button hints."""
import ui
import time

_STAGES = ("1/4 Key setup", "2/4 Signing", "3/4 Verifying", "4/4 Fixture hash")
_LABELS = ("Key setup", "Sign", "Verify", "Hash check")
_TIMERS = ("key_ms", "sign_ms", "verify_ms", "hash_ms")
_ROW_TOP = 83
_ROW_GAP = 20


class _Bar:
    """Shared framebuffer and one 408-byte colour row, rather than a 3 KB asset."""
    F0 = 0
    F1 = 144

    def __init__(self, panel):
        import lcd
        self.panel = panel
        self.p = 0
        # One constant RGB565 row, not a 3 KB graphics asset. Stream it as the
        # upstream loader does; avoid deep framebuffer conversion on Rust's stack.
        self.lcd = lcd
        self.row = bytes(lcd._LUT[2 * ui.GREEN_D:2 * ui.GREEN_D + 2]) * 204

    def clock(self, y, tenths):
        # Two 240×4 strips fit the stock LCD scratch space. Avoid nested
        # show_rect calls during the deep native signing callback.
        d = self.panel
        lcd = self.lcd
        d.fill_rect(136, y, 88, 8, ui.WHITE)
        text = "%d.%d s" % (tenths // 10, tenths % 10)
        d.text(text, 224 - 8 * len(text), y, ui.GREEN_D)
        d._cmd(0x2A, [0, 0, 0, 239])
        d._cmd(0x2B, [0, y, 0, y + 7])
        d._cmd(0x2C)
        d.dc(1); d.cs(0)
        try:
            for line in (y, y + 4):
                lcd._pairs565(d.buffer, line * 120, lcd._ROWS, 480)
                d.spi.write(lcd._ROWS)
        finally:
            d.cs(1)

    def reset(self):
        self.p = 0
        self.panel.rect(16, 174, 208, 18, ui.GREY)
        self.panel.fill_rect(18, 176, 204, 14, ui.WHITE)
        self.panel.show(174, 192)

    def to(self, fraction):
        p = min(self.F1, max(self.p, int(self.F1 * fraction)))
        if p > self.p:
            d = self.panel
            width = 204 * p // self.F1
            d.fill_rect(18, 176, width, 14, ui.GREEN_D)
            d._cmd(0x2A, [0, 18, 0, 18 + width - 1])
            d._cmd(0x2B, [0, 176, 0, 189])
            d._cmd(0x2C)
            d.dc(1); d.cs(0)
            row = memoryview(self.row)[:width * 2]
            for _ in range(14):
                d.spi.write(row)
            d.cs(1)
            self.p = p


def seconds(ms):
    return "%d.%03d s" % (ms // 1000, ms % 1000)


class View:
    def __init__(self, panel):
        self.panel = panel
        self.bar = None
        # Fixed estimate for public and demo runs. Measured timings stay independent.
        self.expected_ms = 25000
        self.poll_count = 0
        self.cached_bar = _Bar(panel)

    def base(self):
        d = self.panel
        d.fill(ui.WHITE)
        ui.band(d, 10)
        return d

    def ready(self):
        d = self.base()
        d.big_text("Bonsai", 16, 42, ui.INK, 3)
        d.text("LAB / ZCASH PQ", 18, 74, ui.MUTED)
        # Pixel bonsai: the same rectangles as web/lcd.mjs, in the stock palette.
        import lcd
        # Temporary terracotta and copper. LCD.fill resets tints on the next screen.
        lcd.tint(2, 167, 87, 53)
        lcd.tint(8, 229, 135, 72)
        # Five bytes per rectangle (x,y,w,h,palette). No second framebuffer.
        sprite = (
            b'\x0f\x0f\x05\x02\x03\x11\r\x02\x0b\x03\x13\n\x02\x06\x03\x13\x10\x05\x02\x03\x0f\x16\x06\x02\x03'
            b'\x0b\x07\x10\x03\x0c\x0e\x05\x0b\x03\x0b\x11\x03\x07\x04\x0b\x13\x01\x04\x03\x0b\x15\x07\x04\x02\x0b'
            b'\x01\x0e\x0e\x04\x0c\x04\x0c\t\x04\x0b\x07\n\x04\x03\x0b\x01\x0f\x05\x02\x0b\t\x0f\x04\x01\x0b'
            b'\x15\x0e\r\x03\x0c\x17\x0c\x08\x03\x0b\x19\n\x04\x03\x0b\x1c\r\x05\x02\x0b\x19\x11\x03\x02\x0c'
            b'\x11\x16\x02\x02\x03\x08\x16\x04\x02\x05\x18\x16\x04\x02\x05\x08\x19\x04\x02\x05\x18\x19\x04\x02\x05'
            b'\x08\x1c\x04\x02\x05\x18\x1c\x04\x02\x05\x0b\x15\x0e\n\x02\x0b\x15\x0e\x02\x08\x0f\x17\x06\x06\x0c'
            b'\x10\x18\x04\x04\x0b\x0c\x16\x01\x01\n'
        )
        for i in range(0, len(sprite), 5):
            d.fill_rect(164 + 2*sprite[i], 36 + 2*sprite[i+1],
                        2*sprite[i+2], 2*sprite[i+3], sprite[i+4])
        d.rect(16, 100, 208, 68, ui.GREY)
        d.text("Public test vector", 28, 114, ui.INK)
        d.text("7812 bytes / ZcashT", 28, 136, ui.MUTED)
        d.text("X: Slot 8 / Down: one-time", 16, 182, ui.GREEN_D)
        d.text("Test keys. Never fund.", 16, 199, ui.MUTED)
        d.text("A test / X key", 16, 220, ui.MUTED)
        d.show()

    def busy(self, demo=False):
        self.live = not demo
        self.times = [None, None, None]
        self.stages = ("1/4 Key setup", "2/4 Signing", "3/4 Verifying", "4/4 Public key") if demo else _STAGES
        self.labels = ("Key setup", "Sign demo", "Verify", "Public key") if demo else _LABELS
        d = self.base()
        d.big_text("Bonsai Lab", 16, 42, ui.INK, 2)
        d.text("ESTIMATE / ~%d SECONDS" % ((self.expected_ms + 500) // 1000), 16, 64, ui.MUTED)
        d.show()
        self.bar = self.cached_bar
        self.bar.reset()
        self.start_us = time.ticks_us()
        self.poll_count = 0

    def progress_stage(self, stage, previous_us):
        self.stage = stage
        self.tenths = 0
        if self.live and stage:
            ms = previous_us // 1000
            self.times[stage - 1] = seconds(ms)
            print("BONSAI_TIME", stage, ms)
        self.status(self.stages[stage])
        d = self.panel
        d.fill_rect(0, 77, 240, 88, ui.WHITE)
        for i, label in enumerate(self.labels):
            y = _ROW_TOP + _ROW_GAP * i
            if i < stage:
                ui.check(d, 16, y - 2)
            else:
                d.rect(18, y - 1, 10, 10, ui.GREEN_D if i == stage else ui.GREY)
            active = self.live and i == stage
            d.text(label, 40, y, ui.GREEN_D if active else ui.INK if i <= stage else ui.MUTED)
            if self.live and i < stage:
                value = self.times[i]
                d.text(value, 224 - 8 * len(value), y, ui.INK)
            elif active:
                d.text("0.0 s", 184, y, ui.GREEN_D)
        d.show(77, 165)
        print("BONSAI_STAGE", self.stages[stage])
        self.stage_start_us = time.ticks_us()
        return True

    def status(self, label):
        self.panel.fill_rect(0, 207, 240, 23, ui.WHITE)
        self.panel.center_text("4/4 Hash check" if label == _STAGES[3] else label, 214, ui.MUTED)
        self.panel.show(207, 230)

    def progress_poll(self):
        self.poll_count += 1
        now = time.ticks_us()
        elapsed_us = time.ticks_diff(now, self.start_us)
        if self.live:
            tenths = time.ticks_diff(now, self.stage_start_us) // 100000
            if tenths != self.tenths:
                self.tenths = tenths
                self.bar.clock(_ROW_TOP + self.stage * _ROW_GAP, tenths)
        # Time-based forecast; never represent this as measured work completed.
        # The bar stays below full until native verification AND fixture match.
        fraction = min(143 / 144, max(0, elapsed_us) / (self.expected_ms * 1000))
        if self.bar:
            self.bar.to(fraction)
        # Keep the running stage clock close to the native, display-free time.
        if self.live:
            self.stage_start_us = time.ticks_add(self.stage_start_us, time.ticks_diff(time.ticks_us(), now))
        return True

    def result(self, result):
        # Keep the stage labels and stripes in the existing framebuffer.
        # Replace the estimate, checkboxes, bar and hint in one LCD refresh.
        self.bar = None
        d = self.panel
        d.fill_rect(0, 36, 240, 41, ui.WHITE)
        ui.check(d, 16, 44)
        d.big_text("Verified", 40, 42, ui.INK, 2)
        d.text("7812 bytes / matched", 16, 64, ui.MUTED)
        for i, key in enumerate(_TIMERS):
            y = _ROW_TOP + _ROW_GAP * i
            d.fill_rect(16, y - 2, 208, 14, ui.WHITE)
            d.text(_LABELS[i], 40, y, ui.INK)
            ui.check(d, 16, y - 2)
            value = seconds(result[key])
            d.text(value, 224 - 8 * len(value), y, ui.INK)
        d.fill_rect(0, 165, 240, 75, ui.WHITE)
        d.text("TOTAL", 16, 179, ui.MUTED)
        value = seconds(result["total_ms"])
        d.big_text(value, 224 - 16 * len(value), 175, ui.GREEN_D, 2)
        ui.say(d, "{g} again   {r} home", 214, ui.MUTED, 1)
        d.show()

    def demo_result(self, result):
        if self.bar:
            self.bar.to(1)
        self.bar = None
        d = self.base()
        ui.check(d, 16, 43)
        once = result["source"] == "one-time"
        d.big_text("One-time key" if once else "Demo key", 42, 42, ui.INK, 2)
        d.text("TRUST M / TESTNET ONLY", 16, 73, ui.MUTED)
        d.text("Public-key fingerprint", 16, 105, ui.MUTED)
        d.text(result["fingerprint"], 16, 125, ui.GREEN_D)
        d.text("Signature self-test passed", 16, 151, ui.INK)
        d.text("Not saved. No transactions." if once else "No backup. No transactions.", 16, 176, ui.MUTED)
        d.text("X: new one-time key" if once else "X: rederive / verify key", 16, 201, ui.MUTED)
        d.text("A test / X key / Y home", 16, 220, ui.MUTED)
        d.show()

    def blocked(self, reason):
        self.bar = None
        ui.page(self.panel, "Stopped", [(reason, ui.RED),
                ("Nothing written.", ui.INK)], "{r} home")

    def failed(self, unavailable=False, demo=False):
        self.bar = None
        if demo:
            ui.page(self.panel, "Key test failed",
                    [("Check your Trust M chip.", ui.MUTED),
                     ("No signature accepted", ui.RED)],
                    "{g} test   {r} home")
            return
        ui.page(self.panel, "Test unavailable" if unavailable else "Check failed",
                [("No signature accepted", ui.RED),
                 ("Try again when ready" if unavailable else "Public test failed", ui.MUTED)],
                "{g} retry   {r} home")

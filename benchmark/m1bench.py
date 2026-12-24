"""Public known-answer repetitions only. No chip, transport input or payment."""
import gc
import json
import machine
import micropython
import time
import ui
from lcd import Keys, LCD
from m1bench_core import exercise_timed, SIG_BYTES, POOL_BYTES, SIG_SHA256
from m1bench_view import View

COUNT = 30


class Trial(View):
    def sample(self):
        free = gc.mem_free()
        stack = micropython.stack_use()
        self.low = min(self.low, free)
        self.high = max(self.high, stack)
        self.samples += 1

    def progress_stage(self, stage, previous_us):
        self.sample()
        d = self.panel
        d.fill_rect(0,95,240,45,ui.WHITE)
        d.center_text(("Key setup","Signing","Verify","Hash check")[stage],105,ui.INK,2)
        d.show(95,140)
        print("M1_STAGE", stage)
        return True

    def progress_poll(self):
        # Signing runs close to the RP2040 stack limit. No nested Python
        # calls or LCD operations on this path.
        self.poll_count += 1
        self.samples += 1
        free = gc.mem_free()
        stack = micropython.stack_use()
        if free < self.low:
            self.low = free
        if stack > self.high:
            self.high = stack
        if not self.y_pin.value():
            self.stop = True
        return True

    def message(self, title, hint):
        d = self.base()
        d.center_text("BONSAI / PUBLIC VECTOR", 37, ui.MUTED)
        d.center_text(title, 82, ui.INK, 2)
        d.center_text(hint, 135, ui.GREEN_D)
        d.center_text("No keys or payments", 195, ui.MUTED)
        d.show()

    def measure(self, backend, signature, arena, i):
        self.stop = False
        self.busy()
        d = self.panel
        d.fill_rect(0, 32, 240, 29, ui.WHITE)
        d.center_text("Run %02d / 30" % i, 40, ui.INK, 2)
        d.fill_rect(0, 62, 240, 13, ui.WHITE)
        d.center_text("Hold Y to stop after run", 64, ui.MUTED)
        d.show(32, 76)
        self.high = self.samples = 0
        gc.collect()
        before = self.low = gc.mem_free()
        self.sample()
        r = exercise_timed(backend, time.ticks_us, time.ticks_diff, signature,
                           arena, self.progress_stage, self.progress_poll)
        self.sample()
        r["run"] = i
        r["cpu_hz"] = machine.freq()
        r["heap_before"] = before
        r["heap_min"] = self.low
        r["stack_max"] = self.high
        r["samples"] = self.samples
        r["polls"] = self.poll_count
        r["sig_bytes"] = SIG_BYTES
        gc.collect()
        r["heap_after_gc"] = gc.mem_free()
        print("M1_ROW", json.dumps(r))
        return r["ok"]


def run():
    import slot
    gc.collect()
    import m1bench_native as backend
    gc.collect()
    arena = tuple(bytearray(n) for n in POOL_BYTES)
    signature = bytearray(SIG_BYTES)
    v = Trial(LCD())
    keys = Keys(physical=True)
    v.y_pin = keys.pins["Y"]
    v.message("30 runs", "A starts  ~13 minutes")
    print("M1_READY")
    armed = False
    while True:
        slot.serve()
        keys.pressed()
        if not keys.held("A"):
            armed = True
        elif armed and not keys.held("Y"):
            armed = False
            try:
                print("M1_BEGIN", SIG_SHA256)
                micropython.mem_info()
                for i in range(1, COUNT + 1):
                    if not v.measure(backend, signature, arena, i):
                        v.message("Check failed", "A to retry")
                        print("M1_FAILED", i)
                        break
                    if v.stop or keys.held("Y"):
                        v.message("Stopped", "A to retry")
                        print("M1_STOPPED", i)
                        break
                else:
                    v.message("30 verified", "A to repeat")
                    print("M1_DONE", COUNT)
            except Exception as exc:
                print("M1_ERROR", type(exc).__name__, v.high, v.low, v.samples)
                v.message("Run failed", "A to retry")
            gc.collect()
        time.sleep_ms(40)

"""Frozen entry point for a dedicated, public-only RP2040 image."""
from machine import Pin
import time
import ikbackup
from lcd import LCD, Keys

# USB, serial, filesystem and chip access are absent from this workflow.
# Never use an app installed in the writable filesystem as the entry point.
d = LCD()
keys = Keys(physical=True)
led = Pin(25, Pin.OUT, value=0)
try:
    ikbackup.screen(d, "Isolated", ("Public backup drill", "USB data off / No wallet",
                                    "A start   Y exit", "Power off after exit"))
    led(1)
    while ikbackup.button(keys) != "A":
        pass
    led(0)
    ikbackup.session(d, keys)
    ikbackup.screen(d, "Paper OK", ("Public test only", "Power off after exit"))
    time.sleep_ms(2000)
except ikbackup.Cancel:
    ikbackup.screen(d, "Cancelled", ("Power off after exit",))
    time.sleep_ms(500)
finally:
    led(0)
    d.backlight(0)
    d.fill(0)
    d.show()
# The C caller unconditionally erases SRAM and halts, including on errors.

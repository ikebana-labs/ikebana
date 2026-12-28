"""Only public UI state lives in the interpreter."""
import time
import ui
from lcd import LCD, Keys, KEYS
from machine import Pin

d = LCD()
keys = Keys(physical=True)
led = Pin(25, Pin.OUT, value=0)


def screen(title, *lines):
    d.fill(ui.WHITE)
    d.center_text("PUBLIC TEST / NEVER FUND", 12, ui.RED)
    d.center_text(title, 46, ui.GREEN_D, 2)
    for i, line in enumerate(lines):
        d.center_text(line, 92 + 26*i, ui.INK)
    d.show()


screen("Word drill", "Native backup drill", "A start    Y exit", "USB data off / No wallet")
led(1)
start = time.ticks_ms()
armed = False
while True:
    held = [k for k in KEYS if keys.held(k)]
    if time.ticks_diff(time.ticks_ms(), start) >= 120000 or "Y" in held:
        raise SystemExit
    if armed and held == ["A"]:
        break
    armed = not held
    time.sleep_ms(20)
led(0)
screen("Testing", "Checking three pairs", "Then review test words", "Y cancels and wipes")

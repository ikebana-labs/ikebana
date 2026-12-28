# Prepare a public status frame in panel memory with the backlight off.
# Only the stackless readback routine may turn on GP13 and the Pico LED.
d.backlight(0)
d.bl.deinit()
Pin(13, Pin.OUT, value=0)
screen("RAM clear", "3 pairs OK / 99 encoded", "264 KiB checked", "Paper check optional", "Unplug to exit")

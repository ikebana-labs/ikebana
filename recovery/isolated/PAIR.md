# Integrated two-card recovery (emulator only)

Use the [isolated build dependencies](README.md) and the [ARM probe prerequisites](../pair/README.md)
including the cached Rust dependencies and thumbv6m-none-eabi target. Activate
the pinned recovery Python environment. From the repository root run

```sh
PAIR_DRILL=1 bash recovery/isolated/build.sh
bash recovery/isolated/check_pair.sh AB    # one complete LCD test
bash recovery/isolated/check_pair.sh       # six orders and nine negative cases
```

The separate pair-drill build boots MicroPython with a frozen public start
screen. A starts native recovery. It accepts only the three deterministic
public cards from the word drill. No card generator, original seed or
expected address is needed by the recovery firmware. Never use real words.

1. Move the stick to a letter and click to enter it. Enter the first four
   letters of each word and press A. X deletes a letter. B returns to the
   previous word. The cursor returns to the top left after confirmation.
2. Each 33-word card must pass header, padding, checksum and pinned public
   fixture checks. An unknown prefix stays editable. A rejected card or
   duplicate ends the session. Y cancels. Input times out after 120 seconds.
3. The chip reconstructs and validates the secret, then derives the regular
   Testnet account 0, external scope 0, index 0 Bonsai address. A falling
   edge on Y can stop key derivation. Rust uses a separate 64 KiB pool.
4. The firmware clears and checks the workspace and pool, verifies there
   are no outstanding allocations, and prepares the public address with
   the backlight off. The stackless final SRAM scan gates the LCD backlight
   and Pico LED. Read all four lines in order, omitting line breaks.
   Reboot the emulator for another session.

The tests drive the virtual GPIO pins and reconstruct the 240×240 LCD from
SPI window commands and RGB565 pixels. They decode all 95 characters from
glyphs and compare them with the host address derived from the ZIP 333
public vector. SAVE_RESULT=1 saves only the verified public final screen to
recovery/target/pair-drill/build/result.rgb565. The harness tracks stack
and allocation peaks, checks the LED gate, all 264 KiB of SRAM, reset bits,
USB activity and flash equality. Fault injection includes a residual SRAM
byte during shutdown, which must force another wipe without signaling
success. Simulated power loss is a VBUS signal transition with the CPU still
running. It cannot establish behavior on a real brownout.

This build exceeds the previous 0x54000-byte hardware trial window. Keep
it in simulation. No hardware installation or restoration path is included.

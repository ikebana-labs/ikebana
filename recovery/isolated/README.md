# USB-powered isolation experiment

**Experimental public fixtures only. Do not install on a wallet or use private data.**
This is a separate firmware image for testing the recovery boundary. It
cannot create or restore a private wallet. The ordinary Wedgie installer and web
demo do not use it.

The [RP2 startup sequence](https://github.com/micropython/micropython/blob/v1.29.0/ports/rp2/main.c)
can start USB before the installed app runs. This image replaces that startup
path with a frozen entry point. The firmware holds USBCTRL, both UARTs and
both I²C controllers in reset from its startup hook. It skips filesystem
startup, serial service, user scripts and the REPL. There is no Trust M access.

The [Pico VBUS input](https://github.com/raspberrypi/pico-sdk/blob/98a542c1a62fb549ffb5d66a3e5892b06276b670/src/boards/include/boards/pico.h)
on GP24 must be high. A power-only USB cable supplies power just fine.
GP24 cannot tell whether a cable has data wires. Isolation depends on
controller reset and the firmware build. A falling edge requests shutdown
while power remains. A sudden unplug may leave no time for software cleanup.

A fresh A press starts the public drill. Y cancels. Input waits expire after
120 seconds. Exit, NMI and HardFault use the same stackless shutdown routine
in flash. It drives LCD reset and backlight low, clears 264 KiB of SRAM
and reads every word back before halting. Startup also clears SRAM before C initialization.

## Build and test

Use a clean local checkout of MicroPython v1.29.0 with mpy-cross built and
these submodules initialized. Set ISOLATED_MP to its absolute path.

- lib/micropython-lib at ee4bb8ff139e24c42b739935fbd8ec7c4d061e02
- lib/mbedtls at 0bebf8b8c7f07abe3571ded48a11aa907a1ffb20
- lib/tinyusb at b549ac1d84cbbe550c9590951e2290098b3fb16c

Set ISOLATED_SDK to the absolute path of raspberrypi/pico-sdk at
98a542c1a62fb549ffb5d66a3e5892b06276b670. Use the project's prepared
.build-tools/wedgie-dev checkout and rp2040js dependency. The build uses
Python 3, CMake 3.31, Ninja, Arm GNU 14.3 with newlib and Node 24.
Run from the repository root with a clean recovery/target/isolated directory.

```sh
bash recovery/isolated/build.sh
node recovery/isolated/check.mjs
```

Only local build copies are patched. The harness boots the compiled binary,
checks the vector table and reset writes, watches for USB activity and
compares simulated flash and SRAM on exit. Clock advancement tests inactivity.
Fault tests inject exceptions through the emulator. These are short boundary
tests and do not complete a full paper backup.

The [integrated two-card recovery test](PAIR.md) runs the keyboard, derivation
and LCD code together in the RP2040 emulator.

## Native recovery word drill

Use the dependencies above, a host C compiler with ASan and UBSan, and
the pinned Python package from recovery/requirements.txt.

```sh
NATIVE_DRILL=1 bash recovery/isolated/build.sh
sh recovery/isolated/test_native.sh
python3 recovery/isolated/check_words.py
for mode in finish cancel timeout power; do
  NATIVE_DRILL=1 PANEL_EXIT=$mode node recovery/isolated/check.mjs
done
```

This build uses target/native-drill. MicroPython handles only public startup
and result prompts. The [native code](native.c) uses a fixed workspace and
Mbed TLS SHA-256 for the [SLIP-0039](https://github.com/satoshilabs/slips/blob/master/slip-0039.md)
public test profile. It encrypts bytes 0 through 31 and compares the result
against the existing independent ciphertext. The [card codec](mnemonic.h)
encodes three 33-word cards, erases the original binary shares, validates
the headers, padding and RS1024 checksums and decodes them again. It checks
all three pairs and decrypts once. The fixed identifier and deterministic
share data are public test fixtures. Never supply real secrets.

The host tests compare the 99 indices with a common fingerprint checked
independently using shamir-mnemonic 0.3.0. The dictionary comes from the
[existing licensed list](../drill/WORDLIST-LICENSE), checked by SHA-256.
The [native display](panel.h) renders directly over SPI from a bitmap and
one RGB565 scanline. Word strings and typed prefixes stay outside the VM.

- Tap A on Word drill to run the fixture. The first word appears after verification.
- On a word, B advances and a stick click goes back. A hides the word for
  a check. Use the stick to select each of its first four letters, clicking
  once per letter. X deletes, B reviews and A confirms. A wrong prefix
  clears the input for a retry. A match marks that position until exit.
- X on a word ends the drill. The result reports the automatic pair checks
  and SRAM check only. It makes no claim that every word was copied.
- Y cancels. A 120-second idle timeout cancels too. On normal exit from
  word review, the panel receives a solid white frame for 600 ms before
  shutdown or the public result. The emulator checks 115,200 white data
  bytes on the SPI bus. A power cut can prevent that transfer entirely.
  Each new boot clears and checks main SRAM before C startup and resets
  the display before enabling the backlight. No session is resumed.

A volatile byte wipe and readback cover the workspace on return, including
cancellation. Library and stack temporaries are covered by the terminal
SRAM pass. The CPU runs from flash without a stack and ORs all 67,584
32-bit words in the RP2040 main SRAM range into one register. On a nonzero
result it retries the wipe with success disabled. A successful run enables
both GP13 (LCD backlight) and GP25 (Pico LED) after the readback.
The public result frame is prepared with lighting off. Require a lit
“RAM clear” screen and the Pico LED together. Y, timeout and faults take
the dark shutdown path. The emulator also injects a nonzero word at
each end of the scan range to check the failure path.

This is a firmware self-check. It provides no independent physical
measurement of remanence, flash cache, USB DPRAM, panel memory, peripheral
state or other processor state. Abrupt removal of power can prevent the
routine from completing.

## Remaining gates

The simulator cannot establish electrical isolation, LCD memory erasure,
boot ROM behavior on hardware, resistance to debugging, or erasure on brownout.
A reviewed installation path with physical consent and a recovery route back
to stock firmware are required before a public-fixture hardware trial.
Verify startup, interruption, reset, display clearing and absence of USB
enumeration on hardware. Real enrollment additionally requires a reviewed
native secret-handling path, an approved Trust M operation and independent
recovery checks against the Testnet identity. The Python fixture uses
immutable objects and must never be given a private seed.

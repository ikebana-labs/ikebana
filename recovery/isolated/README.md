# USB-powered isolation experiment

**Emulator only. Public backup drill. Do not install or enter wallet data.**
This is a separate firmware image for testing the recovery boundary. It
cannot create or restore a wallet. The ordinary Wedgie installer and web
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
and halts. Startup also clears SRAM before C initialization.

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

# Offline QR recovery on macOS

Only for a fresh disposable Testnet wallet on an unfunded spare. The Mac
will have enough information to reconstruct the wallet. Never fund it or
use these tools for existing backups. Any camera that captures two different
codes can obtain the same wallet. Keep the display away from other cameras.

This separate build replaces word display with QR display. It leaves
USB data disabled and requires a second physical action to reveal codes.
Each version 3-L symbol contains an IKT1 prefix and the 33 word indices
encoded as 66 base32 characters. It is a private test format, not a
general-purpose SLIP-0039 QR interchange format.

## Build and rehearse

Use the [disposable prerequisites](../isolated/DISPOSABLE.md) plus Tk,
Swift and the Python qrcode package for the independent emulator comparison.
From the repository root, with the pinned Python environment active, run

```sh
sh recovery/check.sh
sh recovery/scanner/build.sh
DISPOSABLE_TESTNET=1 DISPOSABLE_QR=1 bash recovery/isolated/build.sh
DISPOSABLE_TESTNET=1 DISPOSABLE_QR=1 node recovery/isolated/check_disposable.mjs full
```

The firmware is staged separately in recovery/target/disposable-qr.
Use the exact size and hashes of that build for the guarded restoration.
No hardware installation commands are included.

## One-time transfer

1. Run `python3 -I -B recovery/scan_demo.py` locally. Camera access starts
   only on pressing **Start camera**. The helper uses the built-in video
   device and does not request microphone access.
2. After physical approval on Wedgie, wait for **3 pairs OK**. The same
   unattended timeouts and cancellation controls apply as in the word build.
3. Start the camera and allow access if prompted. Press A on Wedgie to
   show card A. Hold the display facing the camera. Wait for the local
   check mark before advancing with A. B goes back. Scan A, B and C.
4. When the demo reports all three pairs matched, press A after C to wipe
   the device and reveal its public address. Compare all four lines. A
   successful scan alone does not establish a match with the spare.
5. Close the window to exit the process. Restore the original firmware.

The helper decodes in memory and sends matching strings through a private
pipe. It has no file export, network, clipboard or image recording feature.
The app stops the camera after the third accepted card or three minutes.
The demo validates the profile, checksum and set, ignores identical repeats
and recovers all three pairs with the independent Python library. Only the
address is shown. Closing the demo discards the session. Host buffers, swap,
interpreter copies or monitoring software prevent any guarantee of secure
erasure on a general-purpose Mac.

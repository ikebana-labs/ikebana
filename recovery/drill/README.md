# Ikebana Drill for Wedgie

Standalone practice app for the 240 × 240 RP2040 Wedgie. It replaces the
active launcher entry while installed. It uses the public SLIP-0039 dictionary
from shamir-mnemonic 0.3.0 (see WORDLIST-LICENSE). Its 66 fixed prompts are
a sample of distinct dictionary words. There are no shares, secrets, signing
operations, Trust M calls or recovery features. Stock USB service is enabled.
**Never enter backup material here.**

## Offline computer keyboard demo

Run `make recovery-demo` in the repository root and open the printed HTML
file in your browser. The website also offers the drill under Tools →
Recovery practice. Both versions use the same scripts and fixed prompts.
The packaged signer opens practice with a left joystick movement from home.
The standalone hardware trial below remains available for measurement. Only copy the
displayed dummy prompts. No share decoding, device connection or storage
is involved. The demo uses the physical drill's unique prefix lengths and
rejects letters outside the prompt immediately.

Enter starts or confirms, Backspace deletes and Escape opens cancellation.
Press Escape again to stop or Enter to resume. A–Z always type letters.
Arrow keys move the cursor and Space selects the highlighted letter.
Keyboard times measure browser practice only.

To repeat the browser checks after building, run
`node recovery/drill/test_demo.cjs` with playwright-core available and
`CHROMIUM` set to the Chromium executable.

## Run a trial

Release all controls after installation. At the practice screen press and
release A. Type the word shown after Copy. Move the joystick around the
A–Z grid, hold to repeat and click to enter a letter. The cursor wraps
at edges and starts each word on A. When the prefix uniquely identifies
a dictionary word, the full word appears in green. Confirm it with A.
X deletes the last typed letter. Y opens cancellation, then Y ends
the trial and shows the elapsed time and completed word count or A resumes. Wrong confirmations never advance the trial.
A on the results screen starts another trial.

Timing begins when Start registers and ends when the final correct A
registers. Card 2 starts automatically after word 33. Pauses and corrections
count. The grid shows elapsed minutes and seconds above estimated time remaining (~). The summary includes tenths. The app prints only a
ready marker and a final or partial summary over serial, with total milliseconds,
first-card milliseconds (zero until complete), actions, invalid attempts and undos. Moves including
auto-repeat count as actions. There is no on-device history.

This measures copying on-screen prompts. A real paper-to-device test would
also involve looking back and forth, finding the next line, and validating
shares. Record the first attempt separately from repeats on the same prompts.

## Reproduce locally

From the repository root with the recovery Python environment, MicroPython
1.29.0 mpy-cross, and the existing Wedgie emulator checkout prepared, run

```sh
.build-tools/recovery-env/bin/python recovery/drill/build.py
.build-tools/recovery-env/bin/python recovery/drill/test_drill.py
node recovery/drill/emulate.mjs
```

The generator uses a fixed sampling seed for repeatable prompts. Only the
two compiled modules listed in wedgie.json go on the board. The emulator
runs all 66 words against the compiled logic using shortest joystick paths.
An instrumented emulator build tests GPIO and the display loop for the first
word and correction and cancellation controls. Neither measures human speed.

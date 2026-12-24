# RP2040 fixed-vector benchmark

This is a separate application with no chip driver imports. It signs the
same published zcash-digest-regular fixture in each iteration. No payment,
transaction, secret entry or USB-controlled start is supported. The stock
launcher remains available between batches. Stay on the 240 × 240 LCD model.

## Reproduce

Build the [native application](../CONTRIBUTING.md), run `python3 benchmark/build.py`
at the repository root and verify `dist/m1bench/SHA256SUMS.txt` from its
directory. The package contains the public runner, the unchanged timing
function from bonsai.py, display code and the byte-identical native module
from the clean application build. Its only signing call uses the fixed
fixture. The emulator test uses the Wedgie checkout in .build-tools and
exercises a held install button, host-independent start and Y stop.

```sh
node benchmark/emulate.mjs
```

Physical use requires a confirmed spare, stock physical install consent
and a separate A press after the recorder has verified the installed hashes.
An install changes which app starts. Never replace an unrelated app.
Use a single passive serial reader at 115200 baud. Capture board, firmware,
clock, app version and public file hashes. Keep USB connected, with no other
clients. The screen shows a run number and stage. Hold Y while signing to
end the series after the current run. Failed, aborted and mixed series
cannot be combined. Repeat the full batch after an interruption.

The report command expects a directory containing device.json (hello,
sums and apps from read-only preflight) and serial.log with the benchmark
events. It validates the local package against that recording. A successful
report assumes the operator checked physical provenance. Software cannot
prove that a text file came from a physical device.

```sh
python3 benchmark/report.py PATH_TO_CAPTURE
```

## Measurement definitions

- Count 30 consecutive repetitions, including the first. Separate key setup,
  signing, verification, SHA-256 comparison, total and wall time. Median is
  the mean of ranks 15 and 16. Nearest-rank p90 is rank 27. The input never
  changes. These statistics cannot characterize arbitrary messages.
- MicroPython ticks_us is differenced within each repetition. Stage callbacks
  use the native stage clocks. The interval starts after initial LCD setup
  and allocation and ends after byte count, native verification and SHA-256
  comparison. It includes native arena wiping. The UI field measures all
  in-call display and probe callback time including stage logging. Total
  subtracts those callbacks. Start screen, post-run JSON, inter-run GC and
  final screen are outside the timer. Each duration is truncated to ms.
- The dedicated allocator counts peak live requested bytes, excluding
  alignment and fragmentation. Its 11 buffers reserve 29,696 bytes. The
  separate 7,812-byte signature, LCD buffers and interpreter also use RAM.
  The allocator high-water mark must never be reported as total RAM.
- gc.mem_free measures free MicroPython heap bytes. Before and after-GC
  samples bracket the workload. The minimum includes samples at four
  stage boundaries, every native progress callback and before and after
  the timed call. A sample includes the observer's own impact. Available
  contiguous space can be smaller than the sum of free bytes.
- micropython.stack_use reports C stack usage at the same sampling points.
  Compare its largest sample with the stack check limit in mem_info.
  Shorter-lived peaks, interrupts and deeper frames can be missed. This is
  a sampled high-water mark, never a guaranteed safe stack margin.
- The first emulator build failed during signing with nested display
  callbacks. The revised program uses a lightweight polling callback and
  redraws only at stage transitions. No emulated result is a board timing.

## 23 December 2026 capture

[Results](RESULTS.md) can be regenerated from [serial events](physical/serial.log)
and [public preflight fields](physical/device.json). The recorder retained
only benchmark and memory events. The installer and device identifiers
are excluded. The operator reported the running count, including 15/30.
The serial completion marker follows the final display call. There was
no independent visual inspection of every transition.

A narrow sampled stack gap makes nested review callbacks risky. M2 must
complete review, retain the approved request binding and unwind the parser
before signing. Repeat memory measurements in the integrated firmware.

## Local testing after the single-test release

Use the dedicated benchmark above for 30 runs. The production signer only starts single tests. The former unified menu and batch display snippets remain here for reference. The USB batch reader and reference rows are in web/ under this directory, outside the deployed site. Run `node --test tests/web-lab.test.mjs` from the repository root to replay the archived capture and check invalid streams without hardware.

# Physical RP2040 fixed-vector results

Wedgie 0.3.92, MicroPython 1.29.0, 125 MHz, build `1ec097efe150`.
30 repeats of one public 7,812-byte signature on one board. Median uses ranks 15 and 16, p90 uses nearest rank 27. Times in ms, memory in bytes.

| Metric | Min | Median | p90 | Max |
|---|---:|---:|---:|---:|
| key_ms | 13428 | 13428.0 | 13428 | 13428 |
| sign_ms | 11181 | 11181.0 | 11181 | 11181 |
| verify_ms | 47 | 47.0 | 47 | 47 |
| hash_ms | 8 | 8.0 | 8 | 9 |
| total_ms | 24689 | 24689.0 | 24690 | 24690 |
| ui_ms | 2834 | 2834.0 | 2834 | 2835 |
| wall_ms | 27524 | 27524.0 | 27524 | 27525 |
| arena_used_bytes | 26912 | 26912.0 | 26912 | 26912 |
| heap_before | 46576 | 46576.0 | 46576 | 46576 |
| heap_min | 43936 | 43936.0 | 43936 | 43936 |
| heap_after_gc | 46384 | 46384.0 | 46384 | 46384 |
| stack_max | 7116 | 7116.0 | 7116 | 7116 |
| samples | 451 | 451.0 | 451 | 451 |

Stack check limit 7936 bytes. Smallest sampled gap 820 bytes.
Heap minima and stack maxima are sampled. Deeper transient use may occur.
The arena tracks requested live Rust bytes only. UI time includes resource probes.
The parser was absent from the measured path. The gap is not an allocation budget.

Fixture SHA-256 `931e54a3d21747cf6140cc5e88a3a07c2d11c09f8d81a971aa60acd850f530c3`.


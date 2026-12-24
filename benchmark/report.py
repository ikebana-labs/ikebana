"""Check one complete public-fixture capture. No device or network operations."""
import hashlib
import json
from pathlib import Path
import re
from statistics import median
import sys

ROOT = Path(__file__).resolve().parents[1]
DIGEST = hashlib.sha256((ROOT / "tests/host-vector.sig").read_bytes()).hexdigest()
METRICS = ("key_ms", "sign_ms", "verify_ms", "hash_ms", "total_ms", "ui_ms",
           "wall_ms", "arena_used_bytes", "heap_before", "heap_min", "heap_after_gc",
           "stack_max", "samples")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def capture(text):
    lines = text.splitlines()
    require(lines and lines[0] == "M1_BEGIN " + DIGEST and lines[-1] == "M1_DONE 30",
            "Missing fixture start or completion")
    require(sum(x.startswith("M1_BEGIN") for x in lines) == 1, "Multiple sessions")
    stack = [re.fullmatch(r"stack: (\d+) out of (\d+)", x) for x in lines if x.startswith("stack:")]
    require(len(stack) == 1 and stack[0], "Stack limit unavailable")
    limit = int(stack[0][2])
    rows, stages = [], []
    for line in lines[1:-1]:
        if line.startswith("M1_STAGE "):
            stages.append(line)
        elif line.startswith("M1_ROW "):
            r = json.loads(line[7:])
            require(stages == ["M1_STAGE " + str(i) for i in range(4)], "Stage sequence")
            stages = []
            require(r.get("ok") is True and r.get("run") == len(rows)+1, "Failed or unordered run")
            for key in METRICS + ("polls","cpu_hz","sig_bytes","run"):
                require(type(r.get(key)) is int and r[key] > 0, "Invalid measurement " + key)
            require(r["sig_bytes"] == 7812 and r["cpu_hz"] == 125000000, "Fixture or CPU")
            require(r["samples"] == r["polls"]+6, "Sample count")
            require(r["heap_min"] <= r["heap_before"] and r["stack_max"] < limit
                    and r["arena_used_bytes"] <= 29696, "Resource range")
            require(0 <= r["wall_ms"] - r["ui_ms"] - r["total_ms"] <= 1
                    and sum(r[k] for k in METRICS[:4]) <= r["total_ms"], "Clock accounting")
            rows.append(r)
        elif not line.startswith(("stack:", "GC:", " No. of")):
            raise ValueError("Unexpected event")
    require(len(rows) == 30 and not stages, "Need exactly 30 complete runs")
    return rows, limit


def report(folder):
    device = json.loads((folder/"device.json").read_text())
    h = device["hello"]
    require(h["running"] == "m1bench" and h["board"] == "RP2040 Pico" and
            h["sealed"] is True and h["open"] is False and h["version"] == "0.3.92"
            and h["micropython"] == "1.29.0", "Wrong board, firmware or launcher")
    bundle = ROOT/"dist/m1bench"
    app, = json.loads((bundle/"wedgie.json").read_text())["apps"]
    sums = device["sums"]
    hashes = []
    for name in sorted(app["files"]):
        digest = hashlib.sha256((bundle/name).read_bytes()).hexdigest()
        require(sums[name] == digest, "Benchmark file mismatch")
        hashes.append(digest)
    version = hashlib.sha256("\n".join(hashes).encode()).hexdigest()[:12]
    require(h["carts"] == [{"mod":"m1bench","v":version}], "Different build")
    rows, limit = capture((folder/"serial.log").read_text())
    out = ["# Physical RP2040 fixed-vector results", "",
           f"Wedgie {h['version']}, MicroPython {h['micropython']}, 125 MHz, build `{version}`.",
           "30 repeats of one public 7,812-byte signature on one board. "
           "Median uses ranks 15 and 16, p90 uses nearest rank 27. Times in ms, memory in bytes.",
           "", "| Metric | Min | Median | p90 | Max |", "|---|---:|---:|---:|---:|"]
    for key in METRICS:
        values = sorted(r[key] for r in rows)
        out.append(f"| {key} | {values[0]} | {median(values)} | {values[26]} | {values[-1]} |")
    gap = limit - max(r["stack_max"] for r in rows)
    out += ["", f"Stack check limit {limit} bytes. Smallest sampled gap {gap} bytes.",
            "Heap minima and stack maxima are sampled. Deeper transient use may occur.",
            "The arena tracks requested live Rust bytes only. UI time includes resource probes.",
            "The parser was absent from the measured path. The gap is not an allocation budget.",
            "", f"Fixture SHA-256 `{DIGEST}`.", ""]
    return "\n".join(out)


if __name__ == "__main__":
    print(report(Path(sys.argv[1])))

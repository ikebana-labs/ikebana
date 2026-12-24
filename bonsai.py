"""Bonsai Lab: public fixture plus a physical-only Trust M Testnet demo key.
No transactions, network, host-supplied messages/keys, or USB signing commands.
"""
import gc
import hashlib
from binascii import hexlify

from bonsai_fixture import SIG_BYTES, SIG_SHA256, ARENA_BYTES, POOL_BYTES

def exercise(backend, ticks_ms, ticks_diff, signature, arena):
    """Return (matches independent expected digest, elapsed ms); no inputs to sign."""
    start = ticks_ms()
    native_ok = backend.run_fixture(signature, arena) == 1
    elapsed = ticks_diff(ticks_ms(), start)
    ok = native_ok and len(signature) == SIG_BYTES
    if ok:
        ok = hexlify(hashlib.sha256(signature).digest()).decode() == SIG_SHA256
    return ok, elapsed


def exercise_timed(backend, ticks_us, ticks_diff, signature, arena, on_stage=None, on_poll=None):
    """Native stage boundaries use ticks_us; UI work is accounted separately.

    Total includes the native call, arena wipe and reference hash check. Display
    rendering and buffer allocation happen outside the measured interval.
    """
    start = ticks_us()
    (native_ok, b0, a0, b1, a1, b2, a2, b3, a3, ui_ok,
     ui_us, key_ui_us, sign_ui_us, verify_ui_us, arena_used) = backend.run_fixture_timed(
        signature, arena, on_stage, on_poll)
    if ui_ok != 1:
        raise RuntimeError("Progress display failed")
    hash_start = ticks_us()
    ok = native_ok == 1 and len(signature) == SIG_BYTES
    if ok:
        ok = hexlify(hashlib.sha256(signature).digest()).decode() == SIG_SHA256
    end = ticks_us()
    wall_us = ticks_diff(end, start)
    result = {
        "ok": ok,
        "key_ms": (ticks_diff(b1, a0) - key_ui_us) // 1000,
        "sign_ms": (ticks_diff(b2, a1) - sign_ui_us) // 1000,
        "verify_ms": (ticks_diff(b3, a2) - verify_ui_us) // 1000,
        "hash_ms": ticks_diff(end, hash_start) // 1000,
        "total_ms": (wall_us - ui_us) // 1000,
        "wall_ms": wall_us // 1000,
        "ui_ms": ui_us // 1000,
        "arena_used_bytes": arena_used,
    }
    if any(result[k] < 0 for k in ("key_ms", "sign_ms", "verify_ms", "hash_ms", "total_ms", "ui_ms")):
        raise RuntimeError("Invalid stage clock")
    return result

def run():
    import time
    import json
    import machine
    import slot
    from lcd import LCD, Keys
    # Allocate once before importing chip drivers. Native code wipes these
    # pools before it returns. No subsequent run needs a large free block.
    gc.collect()
    import bonsai_native as backend
    gc.collect()
    arena = tuple(bytearray(n) for n in POOL_BYTES)
    signature = bytearray(SIG_BYTES)
    from bonsai_view import View

    view = View(LCD())
    keys = Keys(physical=True)
    view.ready()
    print("BONSAI_SCREEN READY")
    # A held from the install confirmation must be released before a test.
    armed = False
    while True:
        # Cooperative firmware diagnostics while idle. Declaring usb:true avoids
        # a background Python timer entering on the native cryptographic stack.
        slot.serve()
        pressed = keys.pressed()
        if "B" in pressed or "Y" in pressed:
            # Back to the home screen without returning to the launcher.
            # Forget chip consent just as a restart of the app would (0.3.92).
            slot._chip = None
            armed = False
            view.ready()
            print("BONSAI_SCREEN READY")
            time.sleep_ms(30)
            continue
        if not keys.held("A") and not keys.held("X") and not keys.held("down"):
            armed = True
        if armed and ("X" in pressed or "down" in pressed):
            armed = False
            print("BONSAI_SCREEN DEMO KEY START")
            seed = None
            import bonsai_key
            try:
                transient = "down" in pressed
                seed = bonsai_key.wallet_seed(view.panel, transient)
                if seed is None:
                    view.ready()
                    print("BONSAI_SCREEN READY")
                    continue
                gc.collect()
                public = bytearray(40)
                view.busy(demo=True)
                start = time.ticks_us()
                values = backend.run_demo_timed(seed, public, signature, arena,
                                                view.progress_stage, view.progress_poll)
                gc.collect()
                if values[0] != 1 or values[9] != 1:
                    raise RuntimeError("Demo self-test failed")
                public_hex = hexlify(public).decode()
                if not transient:
                    bonsai_key.remember(public_hex)
                result = {"ok": True, "app": "bonsai-demo-key-1", "public_key": public_hex,
                          "fingerprint": hexlify(hashlib.sha256(public).digest()).decode()[:16],
                          "network": "testnet", "source": "one-time" if transient else "device", "wall_ms": time.ticks_diff(time.ticks_us(), start) // 1000,
                          "arena_used_bytes": values[14], "sig_bytes": SIG_BYTES,
                          "progress_updates": view.poll_count}
                print("BONSAI_DEMO_RESULT", json.dumps(result))
                view.demo_result(result)
                print("BONSAI_SCREEN DEMO KEY VERIFIED")
            except bonsai_key.SlotBlocked as error:
                view.blocked(str(error))
                print("BONSAI_SCREEN DEMO KEY UNAVAILABLE")
            except (ImportError, AttributeError, MemoryError, ValueError, RuntimeError, OSError) as error:
                # Driver I/O exceptions can include raw frames. Keep them off USB.
                print("Bonsai demo:", "chip or storage error" if isinstance(error, OSError) else error)
                view.failed(unavailable=True, demo=True)
                print("BONSAI_SCREEN DEMO KEY UNAVAILABLE")
            finally:
                bonsai_key.cleanup(seed)
                seed = public = values = result = public_hex = None
            continue
        if armed and "A" in pressed:
            armed = False
            try:
                gc.collect()
                view.busy()
                gc.collect()
                print("BONSAI_SCREEN SIGNING FIXTURE")
                result = exercise_timed(backend, time.ticks_us, time.ticks_diff,
                                        signature, arena, view.progress_stage, view.progress_poll)
                gc.collect()
                result["cpu_hz"] = machine.freq()
                result["sig_bytes"] = SIG_BYTES
                result["app"] = "bonsai-demo-key-1"
                result["progress_updates"] = view.poll_count
                print("BONSAI_RESULT", json.dumps(result))
                if result["ok"]:
                    view.result(result)
                    print("BONSAI_SCREEN SIGNATURE VERIFIED")
                else:
                    view.failed()
                    print("BONSAI_SCREEN CHECK FAILED")
            except (ImportError, AttributeError, MemoryError, ValueError, RuntimeError) as error:
                print("Bonsai lab:", error)
                view.failed(unavailable=True)
                print("BONSAI_SCREEN TEST UNAVAILABLE")
            finally:
                gc.collect()
        time.sleep_ms(30)

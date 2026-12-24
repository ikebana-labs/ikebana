# Inlined in run() to avoid an extra Python frame on the native signing stack.
if armed and "up" in pressed:
    armed = False
    slot._chip = None
    batch = True
    d = view.base()
    d.center_text("Ikebana", 43, ui.INK, 2)
    d.center_text("30 public tests", 82, ui.INK)
    d.center_text("About 14 min / No keys", 105, ui.MUTED)
    d.center_text("A starts / Y returns", 159, ui.GREEN_D)
    d.center_text("Hold Y to stop after run", 190, ui.MUTED)
    d.show()
    print("M1_READY")
    continue
if batch:
    if armed and "A" in pressed and not keys.held("Y"):
        armed = batch = False
        try:
            v = Trial(view.panel)
            v.y_pin = keys.pins["Y"]
            print("M1_BEGIN", SIG_SHA256)
            micropython.mem_info()
            for i in range(1, 31):
                if not v.measure(backend, signature, arena, i):
                    v.message("Check failed", "Y returns home")
                    print("M1_FAILED", i)
                    break
                if v.stop or keys.held("Y"):
                    v.message("Stopped", "Y returns home")
                    print("M1_STOPPED", i)
                    break
                time.sleep_ms(100)
            else:
                v.message("30 verified", "Y returns home")
                print("M1_DONE", 30)
        except Exception as exc:
            print("M1_ERROR", type(exc).__name__)
            view.failed(unavailable=True)
        finally:
            v = None
            gc.collect()
    time.sleep_ms(30)
    continue

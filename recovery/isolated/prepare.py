"""Stage an isolated public-only MicroPython build. Never edit the installed firmware."""
import os
import json
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
root = here.parents[1]
pair = os.environ.get("PAIR_DRILL") == "1"
native = pair or os.environ.get("NATIVE_DRILL") == "1"
out = here.parent / "target" / ("pair-drill" if pair else "native-drill" if native else "isolated")
replay = pair and os.environ.get("PAIR_REPLAY") == "1"
if replay:
    out = out.parent / "pair-replay"
rng = os.environ.get("RNG_DRILL") == "1"
if rng:
    if native or os.environ.get("PAIR_REPLAY") == "1":
        raise ValueError("Use RNG_DRILL alone")
    out = out.parent / "rng-drill"
disposable = os.environ.get("DISPOSABLE_TESTNET") == "1"
if disposable:
    if not pair or replay or rng or os.environ.get("NATIVE_DRILL") == "1":
        raise ValueError("Use DISPOSABLE_TESTNET alone")
    out = out.parent / "disposable"
qr = os.environ.get("DISPOSABLE_QR") == "1"
if qr:
    if not disposable:
        raise ValueError("QR requires DISPOSABLE_TESTNET")
    out = out.parent / "disposable-qr"
persistent = os.environ.get("PERSISTENT_TESTNET") == "1"
if persistent:
    if not qr:
        raise ValueError("Persistent trial needs separate QR target")
    out = out.parent / "persistent-testnet"
payment = os.environ.get("PAYMENT_DRILL") == "1"
if payment:
    if not pair or disposable or replay or rng:
        raise ValueError("Use PAYMENT_DRILL alone")
    out = out.parent / "payment-drill"
link = os.environ.get("PAYMENT_LINK") == "1"
if link:
    if not payment:
        raise ValueError("PAYMENT_LINK requires PAYMENT_DRILL")
    out = out.parent / "payment-link"
dynamic = os.environ.get("PAYMENT_DYNAMIC") == "1"
if dynamic:
    if not link:
        raise ValueError("PAYMENT_DYNAMIC requires PAYMENT_LINK")
    out = out.parent / "payment-dynamic"
label = os.environ.get("PAYMENT_LABEL") == "1"
if label:
    if not dynamic:
        raise ValueError("Developer label requires the dynamic emulator")
    out = out.parent / "payment-label"
if out.is_symlink() or out.parent.is_symlink():
    raise ValueError("Unsafe build directory")
out.mkdir(parents=True, exist_ok=True)
mp = out / "mp"
sdk = out / "sdk"
port = mp / "ports/rp2"
frozen = out / "frozen"
frozen.mkdir(exist_ok=True)


def replace(path, old, new):
    s = path.read_text()
    if s.count(old) != 1:
        raise ValueError("Incompatible source: " + str(path))
    path.write_text(s.replace(old, new))


# Keep the VM pin IRQ handler out of this image. It would acknowledge the
# power-loss edge before the dedicated safety handler could observe it.
# Only modify copies in the ignored build tree.
for env, dest in (("ISOLATED_MP", mp), ("ISOLATED_SDK", sdk)):
    src = Path(os.environ[env]).resolve(strict=True)
    if dest.is_symlink() or out.resolve() in src.parents:
        raise ValueError("Use a clean external dependency tree")
    shutil.copytree(src, dest, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git", "build-*"))

for name in ("lcd.py", "ui.py", "splash.py"):
    shutil.copy(root / ".build-tools/wedgie-dev/firmware" / name, frozen)
if rng:
    shutil.copy(here / "rng.h", port)
    shutil.copy(here / "rng_error.py", frozen)
    for name in ("ready.py", "result.py"):
        shutil.copy(here / name, frozen)
    replace(frozen / "ready.py", '"Word drill", "Native backup drill", "A start    Y exit"',
            '"Trust M RNG", "No slot access", "A allow RNG    Y exit"')
    replace(frozen / "ready.py", '"Checking three pairs", "Then review test words"',
            '"Checking Trust M", "Random output discarded"')
    replace(frozen / "result.py", '"3 pairs OK / 99 encoded", "264 KiB checked", "Paper check optional"',
            '"RNG samples OK", "264 KiB checked", "No slot access"')
    (out / "manifest.py").write_text('freeze("frozen", ("ready.py", "result.py", "rng_error.py", "lcd.py", "ui.py", "splash.py"))\n')
elif native:
    for name in ("ready.py", "result.py"):
        shutil.copy(here / name, frozen)
    for name in ("native.c", "threshold.h", "mnemonic.h", "panel.h"):
        shutil.copy(here / name, port)
    if pair:
        shutil.copy(here / "recovery.h", port)
        shutil.copy(here.parent / "pair/input.h", port)
        shutil.copy(root / "native/arena.h", port)
        replace(frozen / "ready.py", '"Word drill", "Native backup drill"', '"Recover", "Two public cards only"')
        replace(frozen / "ready.py", 'screen("Testing", "Checking three pairs", "Then review test words", "Y cancels and wipes")',
                'd.backlight(0)\nd.bl.deinit()\nPin(13, Pin.OUT, value=0)')
        if replay:
            replace(frozen / "ready.py", '"Recover", "Two public cards only"', '"Auto test", "Replay 2 public cards"')
            # Fixed public fixtures only. No caller-supplied cards or USB input.
            actions = subprocess.check_output([sys.executable, "-B", here.parent / "pair/actions.py"])
            events = "".join(json.loads(actions)["cards"][:2])
            if set(events) - set("LRUDPA") or events.count("A") != 66 or events.count("P") != 264:
                raise ValueError("Invalid public replay")
            # Two moves per byte keep the image within the 97-sector trial window.
            codes = ["LRUDPA".index(key) for key in events] + [0]
            packed = [codes[i] | codes[i+1] << 4 for i in range(0, len(events), 2)]
            (port / "replay.h").write_text(
                f"#define EVENT_COUNT {len(events)}\n"
                "static const uint8_t events[] = {" + ",".join(map(str, packed)) + "};\n")
            replace(port / "recovery.h", "#define PAIR_DRILL 1",
                    '#define PAIR_DRILL 1\n#define PAIR_REPLAY 1\n#include "replay.h"')
    sys.path.insert(0, str(here.parent / "drill"))
    from ikdrill_words import DATA
    words = DATA.strip(":").split(":")
    if hashlib.sha256("\n".join(words).encode()).hexdigest() != "0e3ea826bde1b1bc77e39a8d9b3682efb2c0946087d911ee6550f29bd12e87c6":
        raise ValueError("Unexpected SLIP-0039 dictionary")
    (port / "dictionary.h").write_text('static const char dictionary[1024][9] = {\n' +
        ''.join('    "' + word + '",\n' for word in words) + '};\n')
    (out / "manifest.py").write_text('freeze("frozen", ("ready.py", "result.py", "lcd.py", "ui.py", "splash.py"))\n')
else:
    subprocess.run([sys.executable, here.parent / "backup/build.py"], check=True)
    for name in ("ikbackup.py", "ikbackup_words.py", "ikbackup_cards.py"):
        shutil.copy(out.parent / "backup-drill" / name, frozen)
    shutil.copy(here / "entry.py", frozen)
    # Remove the stock idle launcher, serial servicing and persistent state.
    app = frozen / "ikbackup.py"
    body, marker, _ = app.read_text().partition("\ndef run():")
    if not marker:
        raise ValueError("Missing backup drill entry point")
    app.write_text(body)
    replace(app, "import slot\n", "")
    replace(app, "def button(keys, idle=False):", "def button(keys):")
    replace(app, "if idle:\n            slot.serve()\n        elif time.ticks_diff", "if time.ticks_diff")
    replace(app, 'if held[0] == "Y" and not idle:', 'if held[0] == "Y":')
    (out / "manifest.py").write_text('freeze("frozen", ("entry.py", "ikbackup.py", "ikbackup_words.py", '
                                     '"ikbackup_cards.py", "lcd.py", "ui.py", "splash.py"))\n')

if pair:
    replace(out / "manifest.py", '"ready.py", "result.py",', '"ready.py",')
    if disposable:
        for name in ("disposable.h", "rng.h"):
            shutil.copy(here / name, port)
        shutil.copy(here / "rng_error.py", frozen)
        if qr:
            shutil.copy(here / "card_qr.h", port)
            replace(port / "disposable.h", "#define DISPOSABLE_TESTNET 1",
                    "#define DISPOSABLE_TESTNET 1\n#define DISPOSABLE_QR 1")
        replace(frozen / "rng_error.py", 'screen("RNG failed"', 'Pin(13, Pin.OUT, value=1)\nscreen("RNG failed"')
        replace(out / "manifest.py", '"ready.py",', '"ready.py", "rng_error.py",')
        replace(frozen / "ready.py", "PUBLIC TEST / NEVER FUND", "TESTNET / NEVER FUND")
        replace(frozen / "ready.py", '"Recover", "Two public cards only", "A start    Y exit", "USB data off / No wallet"',
                '"Disposable", "A allow Trust M RNG", "New wallet / no storage", "Y exit / USB data off"')
        if persistent:
            shutil.copy(here / "slot8.h", port)
            replace(port / "disposable.h", "#define DISPOSABLE_QR 1",
                    "#define DISPOSABLE_QR 1\n#define PERSISTENT_TESTNET 1")
            replace(frozen / "ready.py", '"Disposable", "A allow Trust M RNG", "New wallet / no storage"',
                    '"Test slot 8", "A allow Trust M check", "New setup needs hold"')
    if payment:
        shutil.copy(here / "payment.h", port)
        if link:
            shutil.copy(here / "payment_link.h", port)
            shutil.copy(here / "link_config.h", mp / "shared/tinyusb/tusb_config.h")
            replace(port / "payment.h", "#define PAIR_DRILL 1",
                    "#define PAIR_DRILL 1\n#define PAYMENT_LINK 1")
        if dynamic:
            replace(port / "payment.h", "#define PAYMENT_LINK 1",
                    "#define PAYMENT_LINK 1\n#define PAYMENT_DYNAMIC 1")
        if label:
            replace(port / "payment.h", "#define PAYMENT_DYNAMIC 1",
                    "#define PAYMENT_DYNAMIC 1\n#define PAYMENT_LABEL 1")
        oracle = here.parent / "payment/target/release/examples/arm_oracle"
        frames = []
        for i, digest in enumerate((
            "dce82c797b3e969e22423a30946e813989be270ecb41197d3fc37e032244ea01",
            "0955641e142076393120611e760288855e63bd14d56eb627dcfe66d239837f38",
        )):
            frame = subprocess.check_output([oracle, "frame", str(i)])[95:]
            if hashlib.sha256(frame).hexdigest() != digest:
                raise ValueError("Unexpected public payment fixture")
            frames.append(f"static const uint8_t fixture{i}[] = {{{','.join(map(str, frame))}}};")
        (port / "payment_frames.h").write_text("\n".join(frames) + "\n")
        replace(frozen / "ready.py", '"Recover", "Two public cards only", "A start    Y exit", "USB data off / No wallet"',
                '"Payment", "Public Testnet fixture", "A review    Y exit", "Offline / never fund"')
        if link:
            replace(frozen / "ready.py", '"Payment", "Public Testnet fixture", "A review    Y exit"',
                    '"USB test", "Public fixtures only", "A start    Y exit"')
    rust_target = "target/payment-rust" if payment else "pair/target"
    if label:
        rust_target = "target/label-tools"
    lib = here.parent / rust_target / "thumbv6m-none-eabi/release/libikebana_pair_probe.a"
    replace(port / "CMakeLists.txt", "target_link_libraries(${MICROPY_TARGET} usermod)",
            'target_link_libraries(${MICROPY_TARGET} usermod "' + str(lib) + '")')

for name in ("guard.h", "erase.S"):
    shutil.copy(here / name, port)
if link:
    replace(port / "erase.S", ".syntax unified", "#define PAYMENT_LINK 1\n.syntax unified")
replace(port / "CMakeLists.txt", "add_executable(${MICROPY_TARGET})",
        "add_executable(${MICROPY_TARGET} erase.S)")
replace(port / "mpconfigport.h", "#ifndef MICROPY_HW_ENABLE_UART_REPL", """
#define MICROPY_HW_ENABLE_USBDEV 0
#define MICROPY_HW_ENABLE_USB_RUNTIME_DEVICE 0
#define MICROPY_HW_USB_CDC 0
#define MICROPY_HW_USB_MSC 0
#define MICROPY_PY_THREAD 0
#ifndef MICROPY_HW_ENABLE_UART_REPL""")
replace(port / "mpconfigport.h", "#define MICROPY_PY_WEBREPL              (1)",
        "#define MICROPY_PY_WEBREPL (0)")
main = port / "main.c"
replace(main, "int main(int argc, char **argv) {", '#include "guard.h"\nint main(int argc, char **argv) {')
s = main.read_text()
s = s[:s.index("        mp_obj_list_append(mp_sys_path")] + """
        offline_guard();
        pyexec_frozen_module("entry.py", false);
        offline_stop();
    }
}

""" + s[s.index("void gc_collect(void)"):]
s = s[:s.index("void nlr_jump_fail(")] + """void nlr_jump_fail(void *val) {
    offline_stop();
}
""" + s[s.index("#ifndef NDEBUG\nvoid MP_WEAK __assert_func"):]
if rng:
    s = s.replace('#include "guard.h"', '#include "guard.h"\n#include "rng.h"')
    s = s.replace('pyexec_frozen_module("entry.py", false);', """
        if (pyexec_frozen_module("ready.py", false) == 1) {
            rng_test();
            if (pyexec_frozen_module("result.py", false) == 1) offline_pass();
        }""")
elif payment:
    s = s.replace('#include "guard.h"', '#include "guard.h"\n#include "payment.h"')
    s = s.replace('pyexec_frozen_module("entry.py", false);',
                  'if (pyexec_frozen_module("ready.py", false) == 1) payment_enter();')
elif disposable:
    s = s.replace('#include "guard.h"', '#include "guard.h"\n#include "disposable.h"')
    s = s.replace('pyexec_frozen_module("entry.py", false);',
                  'if (pyexec_frozen_module("ready.py", false) == 1) disposable_wallet();')
elif pair:
    s = s.replace('#include "guard.h"', '#include "guard.h"\n#include "recovery.h"')
    s = s.replace('pyexec_frozen_module("entry.py", false);', """
        if (pyexec_frozen_module("ready.py", false) == 1) {
            recover_interactive();
        }""")
elif native:
    s = s.replace('#include "guard.h"', '#include "guard.h"\n#include "native.c"\n#include "panel.h"\n'
                  'extern void offline_pass(void) __attribute__((noreturn));\n'
                  'static bool cancelled(void) { return !gpio_get(21); }')
    s = s.replace('pyexec_frozen_module("entry.py", false);', """
        if (pyexec_frozen_module("ready.py", false) == 1 &&
            native_drill(cancelled, review_cards) && !cancelled() &&
            pyexec_frozen_module("result.py", false) == 1) {
            offline_pass();
        }""")
main.write_text(s)
hal = port / "mphalport.c"
s = hal.read_text()
s = s[:s.index("uintptr_t mp_hal_stdio_poll")] + """
uintptr_t mp_hal_stdio_poll(uintptr_t flags) { return 0; }
int mp_hal_stdin_rx_chr(void) { for (;;) { __wfi(); } }
mp_uint_t mp_hal_stdout_tx_strn(const char *str, mp_uint_t len) { return len; }

""" + s[s.index("void mp_hal_delay_us"):]
hal.write_text(s)
replace(sdk / "src/rp2_common/pico_crt0/crt0.S",
        "1:\n\n#if PICO_RP2040 && PICO_USE_XIP_CACHE_AS_RAM",
        "1:\n    bl offline_start\n\n#if PICO_RP2040 && PICO_USE_XIP_CACHE_AS_RAM")
# Do not let the Pico SDK release the sensitive peripherals at clock init.
replace(sdk / "src/rp2_common/pico_runtime_init/runtime_init.c",
        "unreset_block_mask_wait_blocking(RESETS_RESET_BITS);",
        "unreset_block_mask_wait_blocking(RESETS_RESET_BITS & ~0x01c00018u);")

replace(sdk / "src/rp2_common/pico_runtime_init/runtime_init.c",
        "unreset_block_mask_wait_blocking(RESETS_RESET_BITS & ~(",
        "unreset_block_mask_wait_blocking(RESETS_RESET_BITS & ~((1u << RESET_I2C0) | (1u << RESET_I2C1) |")

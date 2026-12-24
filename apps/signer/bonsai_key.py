"""Device-bound Testnet demo source. Never use Safe's DATA[9]/DATA[11]/KEY2.

Only public ownership/provisioning metadata is saved to Pico flash. No seed
export or reset command exists. The user must approve irreversible slot locking.
"""
import gc

OID = 0xF1D8  # DATA[8], only the confirmed 100-byte zero layout.
LABEL = b"wedgie bonsai testnet wallet seed v1"
OWNER = "bonsai-testnet-demo-v1"
OPEN = b"\xe1\xfc\x07"


def wipe(value):
    if value is not None:
        for i in range(len(value)):
            value[i] = 0


def record():
    import save
    r = save.load("demo-key", None)
    if r is not None and (not isinstance(r, dict) or r.get("owner") != OWNER or r.get("oid") != OID):
        raise RuntimeError("Unknown demo key record")
    return r


def sealed(m):
    return (m.get(0xC0) == b"\x07" and m.get(0xD0) in (OPEN, b"\xff")
            and m.get(0xD1) == b"\xff" and m.get(0xD3) == b"\x00"
            and m.get(0xE8) == b"\x21" and 0xD8 not in m
            and int.from_bytes(m.get(0xC5, b"\xff"), "big") == 64)


class SlotBlocked(RuntimeError):
    pass


def initial_metadata(read_rule):
    # Exact spare layout. Reject missing fields, other sizes and extra rules.
    return {0xC0: b"\x01", 0xC4: b"\x8c", 0xC5: b"\x64",
            0xD0: OPEN, 0xD1: read_rule}


def require_zero(chip):
    try:
        if chip.metadata(OID) != initial_metadata(b"\x00"):
            raise SlotBlocked("Unexpected slot 8 metadata")
        zero = chip.slot8_zero()
    except SlotBlocked:
        raise
    except Exception:
        # Driver exceptions can contain raw frames. Never log those.
        raise SlotBlocked("Slot 8 check failed")
    if zero is not True:
        raise SlotBlocked("Slot 8 is not all zero")


def temporary_seed(c, panel):
    import ui
    print("BONSAI_SCREEN ONE TIME")
    if not ui.ask(panel, "One-time key?", ["No slot access.", "New Testnet key each run.",
            "Nothing will be saved.", "Hold A 3s to test."],
            yes="test", hold=3000):
        return None
    material = bytearray(c.random(64))
    try:
        if len(material) != 64:
            raise RuntimeError("Chip random length")
        return material[:32]
    finally:
        wipe(material)



def provision(chip):
    """Called only after the physical hold. Fail closed on any occupied slot."""
    import save
    if record() is not None:
        raise RuntimeError("Existing demo record; no overwrite")
    require_zero(chip)
    # Persist intent before the single write. An interrupted setup is not reset.
    save.store("demo-key", {"owner": OWNER, "oid": OID, "state": "pending"})
    material = None
    try:
        # Deny reads before introducing secret material, even if power is lost
        # between the data write and the final lifecycle change.
        chip.set_metadata(OID, {0xD1: b"\xff"})
        if chip.metadata(OID) != initial_metadata(b"\xff"):
            raise RuntimeError("Demo read protection failed")
        material = bytearray(chip.random(64))
        if len(material) != 64:
            raise RuntimeError("Chip random length")
        chip.write(OID, material, erase=True)
        chip.set_metadata(OID, {0xE8: b"\x21", 0xD1: b"\xff", 0xD3: b"\x00", 0xD0: OPEN})
        m = chip.metadata(OID)
        if (int.from_bytes(m.get(0xC5, b"\xff"), "big") != 64
                or m.get(0xD1) != b"\xff" or m.get(0xD3) != b"\x00"
                or m.get(0xD0) != OPEN or m.get(0xE8) != b"\x21" or 0xD8 in m):
            raise RuntimeError("Secret access rules failed")
        chip.set_metadata(OID, {0xC0: b"\x07"})
        if not sealed(chip.metadata(OID)):
            raise RuntimeError("Secret lock failed")
        save.store("demo-key", {"owner": OWNER, "oid": OID, "state": "provisioned"})
    finally:
        wipe(material)


def wallet_seed(panel, transient=False):
    """Return a mutable seed, derived twice to detect inconsistent chip answers."""
    from bonsai_chip import Chip
    import ui
    c = Chip()  # Stock firmware may ask physical permission to use chip.
    if transient:
        return temporary_seed(c, panel)
    r = record()
    if r is None:
        require_zero(c)
        print("BONSAI_SCREEN CREATE DEMO KEY")
        if not ui.ask(panel, "Create demo key?", ["TESTNET ONLY. No backup.",
                "Locks slot 8 forever.", "Lost chip = lost demo key.",
                "All zero. Hold A 3s."], yes="hold to create", hold=3000):
            return None
        provision(c)
        r = record()
    if r.get("state") not in ("provisioned", "verified") or not sealed(c.metadata(OID)):
        raise RuntimeError("Interrupted/unknown key setup")
    a = b = None
    try:
        a = bytearray(c.derive(OID, 32, LABEL, method="prf256"))
        b = bytearray(c.derive(OID, 32, LABEL, method="prf256"))
        if len(a) != 32 or a != b:
            raise RuntimeError("Chip derivation mismatch")
        wipe(b)
        return a
    except Exception:
        wipe(a)
        raise
    finally:
        wipe(b)


def remember(public_hex):
    import save
    r = record()
    if not r or r.get("state") not in ("provisioned", "verified"):
        raise RuntimeError("Missing key ownership")
    if r.get("public") and r["public"] != public_hex:
        raise RuntimeError("Derived public key changed")
    if r.get("state") == "verified" and r.get("public") == public_hex:
        return
    r.update(state="verified", public=public_hex,
             origin="333h/1h/0h/0h/(0h,0100)", network="testnet", mode="regular")
    save.store("demo-key", r)


def cleanup(seed=None):
    wipe(seed)
    gc.collect()
    # Best effort for freed immutable driver copies; not a secure-memory claim.
    held = []
    for n in (2048, 256, 32, 16):
        try:
            while True:
                held.append(bytearray(n))
        except MemoryError:
            pass
    held = None
    gc.collect()

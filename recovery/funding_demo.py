"""Read-only Testnet funding rehearsal. The disposable wallet expires on exit."""
import argparse
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from replacement_demo import provision, require, verify_pair


def run(amount):
    print("Testnet preview only. Do not fund this address. No backup survives exit.", flush=True)
    device, wallet, cards = provision()
    require(verify_pair(cards[:2], wallet))
    public, address = wallet
    print("Restart and all three backup pairs matched.", flush=True)
    print("Two Testnet services will see this disposable address and your IP.", flush=True)
    while True:
        require(device.boot() == (wallet, None))
        result = subprocess.run(
            [ROOT.parent / "host/target/debug/bonsai-host", "discover",
             public.hex(), address, str(amount)], stdin=subprocess.DEVNULL)
        if result.returncode:
            print("Discovery failed. Funding status unknown.", file=sys.stderr)
        else:
            print("Disposable Testnet address", address, flush=True)
        if not sys.stdin.isatty() or input("Enter to recheck this wallet, q to discard > ").strip():
            return result.returncode


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--amount", type=int, default=12345, help="planned payment in zatoshis")
    try:
        sys.exit(run(parser.parse_args().amount))
    except (KeyboardInterrupt, EOFError):
        sys.exit("Disposable session closed.")

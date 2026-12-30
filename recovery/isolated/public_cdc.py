"""Exchange one public fixture with the dedicated CDC test build. No flashing."""
import argparse
import secrets
import struct
import subprocess
import time
import zlib
from pathlib import Path

ORACLE = Path(__file__).resolve().parents[1] / "payment/target/release/examples/arm_oracle"
HEADER = struct.Struct("<4s16sBH")
CRC = struct.Struct("<I")
SIG = 7812


def oracle(operation, case, data=b""):
    return subprocess.run([ORACLE, operation, str(case)], input=data, check=True,
                          stdout=subprocess.PIPE, timeout=8).stdout


def send(port, data):
    if port.write(data) != len(data):
        raise IOError("Short write. Do not retry automatically.")


def exchange(port, case):
    if case not in (0, 1):
        raise ValueError("Expected fixture 0 or 1")
    raw = oracle("frame", case)
    pczt = raw[95:]
    if not raw.startswith(b"tutest1") or len(pczt) != (281, 322)[case]:
        raise ValueError("Unexpected public fixture")
    nonce = secrets.token_bytes(16)
    request = HEADER.pack(b"IKP1", nonce, case, len(pczt)) + pczt
    send(port, request + CRC.pack(zlib.crc32(request)))
    print("Sent public fixture", "AB"[case], len(pczt), "PCZT bytes", flush=True)
    reply = bytearray()
    size = HEADER.size + SIG + CRC.size
    deadline = time.monotonic() + 280
    while len(reply) < size:
        if time.monotonic() >= deadline:
            raise TimeoutError("Incomplete response. Check the device before retrying.")
        reply.extend(port.read(size - len(reply)))
    if (HEADER.unpack_from(reply) != (b"IKS1", nonce, case, SIG)
            or CRC.unpack_from(reply, size - CRC.size)[0] != zlib.crc32(reply[:-CRC.size])
            or port.in_waiting):
        raise ValueError("Unexpected response")
    status = oracle("verify", case, reply[HEADER.size:-CRC.size])
    # Verification runs in a separate process. Reject bytes queued during it.
    if port.in_waiting:
        raise ValueError("Unexpected data during verification. Delivery uncertain.")
    print(status.decode().strip(), flush=True)
    send(port, b"IKA1" + nonce)
    # Keep DTR asserted while the device consumes the acknowledgment.
    time.sleep(0.5)
    print("Acknowledgment sent. Confirm Verified on the LCD.", flush=True)


def main():
    from serial import Serial
    from serial.tools.list_ports import comports
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", choices=["A", "B"])
    parser.add_argument("--location", required=True, help="Previously verified USB port location")
    args = parser.parse_args()
    deadline = time.monotonic() + 600
    print("Waiting for Ikebana Public Test", args.case, flush=True)
    while time.monotonic() < deadline:
        found = [p for p in comports() if (p.vid, p.pid) == (0xcafe, 0x4001)]
        if not found:
            time.sleep(0.3)
            continue
        if len(found) != 1 or (found[0].location, found[0].product, found[0].serial_number) != (
                args.location, "Ikebana Public Test", "IKTEST01"):
            raise RuntimeError("Unexpected CDC device or port")
        with Serial(found[0].device, 115200, timeout=0.5, write_timeout=3, exclusive=True) as port:
            exchange(port, "AB".index(args.case))
        return
    raise TimeoutError("Public test device did not appear")


if __name__ == "__main__":
    main()

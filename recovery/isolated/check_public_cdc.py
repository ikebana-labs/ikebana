"""Drive both simulated RP2040 fixtures with the actual Mac client, offline."""
import os
from pathlib import Path
import select
import socket
import subprocess

from public_cdc import exchange


class SimulatedPort:
    def __init__(self, stream):
        self.stream = stream

    def write(self, data):
        self.stream.sendall(data)
        return len(data)

    def read(self, size):
        if not select.select([self.stream], [], [], 0.5)[0]:
            return b""
        chunk = self.stream.recv(min(61, size))
        if not chunk:
            raise EOFError("Emulator disconnected")
        return chunk

    @property
    def in_waiting(self):
        return bool(select.select([self.stream], [], [], 0)[0])


def run(case, mode):
    client, device = socket.socketpair()
    with client, device:
        fd = device.fileno()
        env = dict(os.environ, PAYMENT_LINK="1", PAYMENT_DRILL="1", SIM_CDC_FD=str(fd))
        with subprocess.Popen(["node", Path(__file__).with_name("check_payment.mjs"), mode],
                              pass_fds=(fd,), env=env) as child:
            device.close()
            try:
                exchange(SimulatedPort(client), case)
                if child.wait(timeout=30):
                    raise RuntimeError("Emulated firmware checks failed")
            finally:
                if child.poll() is None:
                    child.kill()


if __name__ == "__main__":
    run(0, "sweep")
    run(1, "change")

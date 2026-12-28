"""macOS local disposable restore. Camera starts only from the Scan button."""
import os
from pathlib import Path
import subprocess
import sys
import tkinter as tk

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from card_transfer import Trial


class Scanner:
    def __init__(self, window, persistent=False):
        self.persistent = persistent
        self.window = window
        window.title("Ikebana  ·  Offline demo")
        window.configure(bg="#faf9f4", padx=30, pady=26)
        window.resizable(False, False)
        window.report_callback_exception = lambda *_: self.close()
        self.child = None
        self.fd = None
        self.pending = b""
        self.trial = Trial()
        self.closed = False
        self.label(("SLOT 8 TRIAL" if persistent else "DISPOSABLE TESTNET") +
                   "   /   NEVER FUND", 14, "#963818")
        self.title = self.label("Restore on demo device", 26)
        self.cards = self.label("A  ○       B  ○       C  ○", 22)
        self.note = self.label("Only scan fresh Ikebana test codes. Two cards give this Mac the seed.\nNo card files, pictures or clipboard are needed.", 15)
        self.action = tk.Button(window, text="Start camera", command=self.begin)
        self.action.pack(pady=14)
        self.label("Escape closes the demo. Camera stops after three cards or three minutes.", 13)
        window.bind("<Escape>", lambda _: self.close())
        window.protocol("WM_DELETE_WINDOW", self.close)
        window.lift()

    def label(self, text, size, color="#12392c"):
        widget = tk.Label(self.window, text=text, font=("Helvetica", size), fg=color, bg="#faf9f4")
        widget.pack(pady=7)
        return widget

    def stop(self):
        if self.child is not None:
            if self.child.poll() is None:
                self.child.terminate()
                try:
                    self.child.wait(2)
                except subprocess.TimeoutExpired:
                    self.child.kill()
                    self.child.wait()
            self.child = None
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None
        self.pending = b""

    def close(self):
        self.closed = True
        self.stop()
        self.trial.members.clear()
        self.window.destroy()

    def begin(self):
        if self.child is not None:
            return
        self.fd, out = os.pipe()
        os.set_blocking(self.fd, False)
        try:
            self.child = subprocess.Popen([ROOT / "target/Scanner.app/Contents/MacOS/Scan", str(out)],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                pass_fds=(out,))
        finally:
            os.close(out)
        self.action.configure(text="Cancel", command=self.close)
        self.note.configure(text="Allow camera access if prompted. Keep private papers out of view.")
        self.window.after(80, self.poll)

    def poll(self):
        if self.closed or self.child is None:
            return
        try:
            data = os.read(self.fd, 1024)
        except BlockingIOError:
            self.window.after(80, self.poll)
            return
        if not data:
            self.stop()
            self.trial = Trial()
            self.title.configure(text="Scanner stopped")
            self.cards.configure(text="No cards retained")
            self.note.configure(text="Check camera permission or restart after the timeout.")
            self.action.configure(text="Start camera", command=self.begin)
            return
        self.pending += data
        while b"\n" in self.pending:
            item, self.pending = self.pending.split(b"\n", 1)
            if item == b"READY":
                self.title.configure(text="Camera ready")
                self.note.configure(text="Center the Wedgie display in front of the Mac camera.\nHold steady until the card is checked.")
                continue
            try:
                self.trial.receive(item.decode("ascii"))
            except Exception:
                self.note.configure(text="Card rejected. Check that all codes are from this test.")
                continue
            members = self.trial.members
            self.cards.configure(text="       ".join(c+(" ✓" if i in members else " ○") for i,c in enumerate("ABC")))
            if len(members)<3:
                self.title.configure(text=f"{len(members)} of 3 cards received")
                self.note.configure(text="Press A on Wedgie for the next code. B goes back.")
                continue
            self.stop()
            self.action.configure(text="Close", command=self.close)
            try:
                address = self.trial.finish()
            except Exception:
                self.title.configure(text="Recovery failed")
                self.note.configure(text="Discard the test set. Never fund this wallet.")
                return
            self.title.configure(text="All three pairs matched")
            self.cards.configure(font=("Menlo", 21), text="\n".join(address[i:i+24] for i in range(0,95,24)))
            self.note.configure(text="Camera off. Press A after card C.\nCompare all four lines with Wedgie, then close this window.")
            if self.persistent:
                self.note.configure(text="Tap A after C. Compare all four lines before saving.\n"
                                         "If any differ, press Y. Compare again after power cycling.")
            self.window.after(600000 if self.persistent else 180000, self.close)
            return
        self.window.after(80, self.poll)


if __name__ == "__main__":
    root = tk.Tk()
    Scanner(root, persistent=sys.argv[1:] == ["--slot8"])
    root.mainloop()

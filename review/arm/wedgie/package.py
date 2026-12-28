"""Package only the public review drill, without touching a device."""
import hashlib
import json
from pathlib import Path
from shutil import copyfile

here = Path(__file__).resolve().parent
out = here.parent / "target" / "review-drill"
out.mkdir(parents=True, exist_ok=True)
frames = tuple(bytes.fromhex(line) for line in
               (here.parents[1] / "pczt-vectors.txt").read_text().splitlines())
if tuple(map(len, frames)) != (281, 322):
    raise ValueError("Unexpected public fixtures")
(out / "review_vectors.py").write_text("FRAMES = " + repr(frames) + "\n")
for src, dst in (("review.py", "review.py"), ("preview.py", "review_preview.py"),
                 ("review_native.mpy", "review_native.mpy")):
    copyfile(here / src, out / dst)
app = dict(mod="review", name="Ikebana Review", entry="run", usb=True,
           about="Public Testnet examples only. No signing or chip access.",
           files=["review.py", "review_native.mpy", "review_preview.py", "review_vectors.py"])
(out / "wedgie.json").write_text(json.dumps({"apps": [app]}, indent=2) + "\n")
for name in app["files"]:
    print(hashlib.sha256((out / name).read_bytes()).hexdigest(), name)

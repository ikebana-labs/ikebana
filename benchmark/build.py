"""Package the public benchmark with no reference to chip drivers or key UI."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import shutil

root = Path(__file__).resolve().parents[1]
cross = Path(os.environ.get("MPY_DIR", root / ".build-tools/micropython-1.29.0")).resolve() / "mpy-cross/build/mpy-cross"
out = root / "dist/m1bench"
out.mkdir(parents=True,exist_ok=True)
core = (root / "apps/signer/bonsai.py").read_text().split("def run():")[0]
core = core.replace("from bonsai_fixture import SIG_BYTES, SIG_SHA256, ARENA_BYTES, POOL_BYTES",
                    (root / "apps/signer/bonsai_fixture.py").read_text())
files = []
for name, source in (("m1bench", (root/"benchmark/m1bench.py").read_text()),
                     ("m1bench_core",core), ("m1bench_view",(root/"apps/signer/bonsai_view.py").read_text())):
    path = out / (name+".py")
    path.write_text(source)
    subprocess.run([cross,path.name],cwd=out,check=True)
    path.unlink()
    files.append(name+".mpy")
shutil.copyfile(root/"dist/native/bonsai_native.mpy",out/"m1bench_native.mpy")
files.append("m1bench_native.mpy")
files.sort()
app = dict(mod="m1bench",name="Bonsai Bench",entry="run",usb=True,
           about="30 public known-answer tests. No chip access.",files=files)
(out/"wedgie.json").write_text(json.dumps({"apps":[app]},indent=2)+"\n")
(out/"SHA256SUMS.txt").write_text("".join(hashlib.sha256((out/n).read_bytes()).hexdigest()+"  "+n+"\n" for n in files+["wedgie.json"]))

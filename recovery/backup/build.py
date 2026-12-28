"""Build the standalone public backup drill. No installer or chip calls."""
import inspect
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
root = here.parents[1]
sys.path.insert(0, str(here.parent / "drill"))
from ikdrill import DATA, move

out = root / "recovery/target/backup-drill"
out.mkdir(parents=True, exist_ok=True)
cross = os.environ.get("MPY_CROSS", root / ".build-tools/micropython-1.29.0/mpy-cross/build/mpy-cross")
words = tuple(DATA.strip(":").split(":"))
assert len(set(w[:4] for w in words)) == len(words) == 1024
(out / "ikbackup_words.py").write_text("WORDS = " + repr(words) + "\n" + inspect.getsource(move))
shutil.copy(here.parent / "drill/WORDLIST-LICENSE", out)
names = ["ikbackup", "ikbackup_cards", "ikbackup_words"]
for name in names:
    if name != "ikbackup_words":
        shutil.copy(here / (name + ".py"), out)
    subprocess.run([cross, name + ".py"], cwd=out, check=True)
entry = dict(mod="ikbackup", name="Ikebana Backup", entry="run", usb=True,
             about="Public fixture drill only. No wallet backup or chip access.",
             files=[name + ".mpy" for name in names])
(out / "wedgie.json").write_text(json.dumps({"apps": [entry]}, indent=2) + "\n")
print(out)

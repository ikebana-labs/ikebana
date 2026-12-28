"""Stage the signer's two device patches from verified, cached Rust crates."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile

here = Path(__file__).resolve().parent
cache = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo")) / "registry/cache"
dest = Path(sys.argv[1]).resolve()
patches = here.parents[1] / "native"
paths = []
for name, digest, patch in (
    ("blake2-0.10.6", "46502ad458c9a52b69d4d4d32775c788b7a1b85e8bc9d482d92250fc0e3f8efe",
     "blake2-inlining.patch"),
    ("zpq-blake2-160-0.4.0", "07ca987b8fa532bd7443a30e8fd5043617cf4ccbb2111ecf0e9137f13d100308",
     "stack-buffer.patch"),
):
    for src in cache.glob(f"*/{name}.crate"):
        with src.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                continue
            stream.seek(0)
            with tarfile.open(fileobj=stream, mode="r:gz") as archive:
                archive.extractall(dest, filter="data")
            break
    else:
        raise SystemExit(f"Missing verified {name}. Run cargo fetch for recovery/pair.")
    package = dest / name
    subprocess.run(["patch", "-s", "-p1", "-i", patches / patch], cwd=package, check=True)
    paths.append(str(package))
# Scope path overrides to one Cargo invocation. No edits to the registry or lock.
print("paths=" + json.dumps(paths))

"""Generate a lockfile inventory from checksum-verified local crate archives."""
import csv
import hashlib
import json
import os
from pathlib import Path
import tarfile
import tomllib

os.chdir(Path(__file__).resolve().parents[1])
registry = Path(os.environ.get("CARGO_HOME", Path.home()/".cargo"))/"registry/cache"
locks = ["native","native/browser","native/review-wasm","review","review/interop","review/arm","host","recovery","fixtures/nu8-testnet"]
rows = {}
for folder in locks:
    for p in tomllib.loads((Path(folder)/"Cargo.lock").read_text())["package"]:
        name, version = p["name"], p["version"]
        if "source" not in p:
            continue
        key = ("crate",name,version,p["checksum"])
        if key not in rows:
            base = f"{name}-{version}"
            path = next(registry.glob(f"*/{base}.crate"))
            if hashlib.sha256(path.read_bytes()).hexdigest()!=p["checksum"]:
                raise ValueError(base)
            with tarfile.open(path) as source:
                meta=tomllib.loads(source.extractfile(base+"/Cargo.toml").read().decode())["package"]
            rows[key]=[meta.get("license") or meta["license-file"],set()]
        rows[key][1].add(folder)
for folder in ["model","native/browser"]:
    for n,p in json.loads((Path(folder)/"package-lock.json").read_text())["packages"].items():
        if n:
            rows["npm",n.removeprefix("node_modules/"),p["version"],p["integrity"]]=[p["license"],{folder}]
for name, version, digest, lic, used in [
    ("zpq-blake2-160","0.4.0","07ca987b8fa532bd7443a30e8fd5043617cf4ccbb2111ecf0e9137f13d100308","Apache-2.0","native"),
    ("blake2","0.10.6","46502ad458c9a52b69d4d4d32775c788b7a1b85e8bc9d482d92250fc0e3f8efe","MIT OR Apache-2.0","native"),
    ("shamir-mnemonic","0.3.0","188c6b5bd00d5e756e12e2b186c3cb7c98ff7ff44df608d4c1d2077f6b6e730f","MIT","recovery")]:
    rows["pypi" if used=="recovery" else "patched-crate",name,version,digest]=[lic,{used}]
Path("dist").mkdir(exist_ok=True)
with open("dist/DEPENDENCIES.csv","w",newline="") as out:
    writer=csv.writer(out,lineterminator="\n")
    writer.writerow(["registry","name","version","integrity (SHA-256 unless prefixed)","license","components"])
    for key,(license_id,users) in sorted(rows.items()):
        writer.writerow([*key,license_id," ".join(sorted(users))])
print(len(rows),"dependency records")

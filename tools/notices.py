"""Collect browser review dependency notices from the checked Cargo cache."""
import hashlib,os,tarfile,tomllib
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[1])
registry=Path(os.getenv("CARGO_HOME",Path.home()/".cargo"))/"registry/cache"
notices=["Ikebana Lab · Testnet review module\n\nIncludes build and platform-specific dependencies from the locked graph.\nApache 2.0 text is included in NOTICES.txt."]
for pkg in tomllib.loads(Path("native/review-wasm/Cargo.lock").read_text())["package"]:
    if "source" not in pkg: continue
    name=pkg["name"]+"-"+pkg["version"]
    source=next(registry.glob("*/"+name+".crate"))
    assert hashlib.sha256(source.read_bytes()).hexdigest()==pkg["checksum"]
    with tarfile.open(source) as tar:
        def load(path):return tar.extractfile(name+"/"+path).read().decode()
        meta=tomllib.loads(load("Cargo.toml"))["package"]
        notices.append(name+" · "+meta["license"]+"\n"+pkg["checksum"])
        if 'Apache-2.0' in meta['license']:continue
        if pkg["name"]=="blake2b_simd":
            notices.append("Copyright (c) Jack O'Connor\n"+"Permission is hereby"+Path('LICENSE').read_text().split("Permission is hereby",1)[1])
        else:
            notices.append(load("LICENSE-MIT" if pkg["name"]=="bech32" else "LICENSE"))
Path('apps/web/dependencies.txt').write_text('\n\n'.join(notices)+'\n')

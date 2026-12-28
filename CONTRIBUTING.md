# Contributing to Ikebana

Start with the **public fixture**. Never supply a wallet seed, recovery share,
customer data or funds. Use a spare signer only after checking the locked
device, board, app and firmware. Keep hardware operations separate from local
checks. No test here requires an existing key or a Trust M write.

## Reproduce the native build

The reference environment is macOS on Apple Silicon, Rust and Cargo 1.98.1
with rustfmt and Clippy, thumbv6m-none-eabi, GNU Arm GCC 16.2.0 and binutils,
make, patch, curl, shasum, uv 0.14.0, Python 3.15, Node 24.12.0 and protoc
37.0. Use a Python with venv and pip. Run from a clean unpacked source tree.
The preparation step fetches pinned public inputs and fills dependency caches.
The native build also fetches two checksum-verified crate archives.

```sh
rustup toolchain install 1.98.1 --profile minimal --component rustfmt,clippy --target thumbv6m-none-eabi
export IKEBANA_RUST=1.98.1
tools/prepare.sh
tools/build.sh
tools/build.sh native-repeat
diff -r dist/native dist/native-repeat
(cd dist/native && shasum -a 256 -c SHA256SUMS.txt)
cp dist/native/*.mpy apps/signer/
(cd apps/signer && shasum -a 256 -c SHA256SUMS.txt)
python3 benchmark/build.py
tools/check.sh
```

A local stable toolchain with the exact same version works without IKEBANA_RUST.
The signer checksum manifest pins the original benchmark modules.
The reference signature must match all 7,812 bytes. The separate Python
verifier rejects alterations to the signature, message and context.

The review tests check the accepted no-change and change cases, validate
TXIDs and digests, and reject malformed, truncated or oversized frames.
The interop check also calls the independent pczt 0.11.0 Testnet signer’s
digest routine. It never signs. Testnet service queries are separate and
optional. See [host instructions](host/README.md).

## Optional emulator and browser builds

```sh
npm install --prefix .build-tools --ignore-scripts --no-save rp2040js@1.4.0
review/arm/check.sh
bash review/arm/wedgie/check.sh
git clone https://github.com/clawdbotatg/wedgie-dev.git .build-tools/wedgie-dev
git -C .build-tools/wedgie-dev checkout --detach 423468f799969bee0f51f51830d42a4dccc3cb17
node tests/emulate.mjs .build-tools/wedgie-dev release
node benchmark/emulate.mjs
.build-tools/recovery-env/bin/python recovery/drill/build.py
node recovery/drill/emulate.mjs
python3 recovery/backup/build.py
.build-tools/recovery-env/bin/python -I -B recovery/backup/test_cards.py
.build-tools/recovery-env/bin/python -I -B recovery/backup/test_paper.py
node recovery/backup/emulate.mjs
```

The upstream emulator uses uv to provision littlefs-python. Its GPIO events
are synthetic. Report those results separately from physical measurements.
The prebuilt web demo can be served from `apps/web` alone. To regenerate local web
assets, install the wasm32-unknown-unknown target for the pinned Rust release,
run `npm ci --prefix native/browser --ignore-scripts`, then
`bash native/browser/build.sh` and follow the [signer build steps](docs/lab.md) before packaging.
See [model notes](model/README.md) for the renderer. Do not deploy during tests.

## Changes and review

Keep the input limits and rejected shapes explicit. Add a failing regression
case before fixing a bug. Include tool versions, affected paths, test output
and remaining limitations. If changing dependencies, update lockfiles and
regenerate the inventory using `python3 tools/dependencies.py`. Preserve notices.
Submit original contributions under the [MIT license](LICENSE).

Never attach personal identifiers, raw device dumps or secrets to bug reports.
For a sensitive issue, contact the maintainer privately before sharing details.
Hardware changes need a separate operator and explicit physical consent.
Record the board, firmware, build digest, screen states and any failure.

## Local commit checks

Install Gitleaks 8 and run `git config core.hooksPath .githooks` in a new clone. The hooks check staged files and scan outgoing history. Review the staged diff yourself as well, especially binaries, photographs and generated assets. Keep operational records outside this repository.
